import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, CampoSelect, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearHora } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { useHoyEnLima } from '../caja/hooks';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { type PedidoDeReporte, type RespuestaDeReporte } from './api';
import { CATALOGO, esReporteDeLaPantalla, type ReporteDeLaPantalla } from './catalogo';
import { CAMPOS_POR_REPORTE, type CamposDeFiltros, textoDeLaConsulta } from './consulta';
import { FiltrosDeReporte } from './FiltrosDeReporte';
import { mesesEnPalabras, rangoEnPalabras } from './formato';
import { useDescargarReporte, useOpcionesDeReportes, useReporte } from './hooks';
import { esSinAcceso, MENSAJE_SIN_ACCESO, mensajeDeDescarga, mensajeDelReporte } from './mensajes';
import { ResultadoCierres } from './ResultadoCierres';
import { ResultadoIngresos } from './ResultadoIngresos';
import { ResultadoIngresosDiarios } from './ResultadoIngresosDiarios';
import { ResultadoPagosAEntrenadores } from './ResultadoPagosAEntrenadores';
import { ResultadoPagosYapeTransferencia } from './ResultadoPagosYapeTransferencia';
import { ResultadoUsoDeDescuentos } from './ResultadoUsoDeDescuentos';

/**
 * `/panel/reportes`: los reportes de dinero (spec 033, criterios 41 a 44; DT-18). Quien tiene `VER_REPORTES_FINANCIEROS`: el administrador ve todas las cajas
 * y la secretaria, las suyas. Una sola pantalla con un selector de reporte, su formulario de filtros, los resultados y las descargas a Excel y PDF; la 033b
 * suma R8, R9 y R14 al catálogo (R9 y R14 solo para el administrador, y R14 se pide por meses). Todas las cifras las calcula la API; aquí solo se muestran.
 */
export function PaginaReportes() {
  return (
    <RequierePermiso permiso="VER_REPORTES_FINANCIEROS">
      <ContenidoDeReportes />
    </RequierePermiso>
  );
}

type ErroresDeCampos = Partial<Record<keyof CamposDeFiltros, string>>;

/** Los mensajes de un 400 de la API para los campos de este reporte (el primero de cada campo). */
function erroresDeLosCampos(reporte: ReporteDeLaPantalla, ...errores: unknown[]): ErroresDeCampos {
  const propios: readonly string[] = CAMPOS_POR_REPORTE[reporte];
  const salida: ErroresDeCampos = {};
  for (const error of errores) {
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      if (propios.includes(campo)) salida[campo as keyof CamposDeFiltros] ??= mensaje;
    }
  }
  return salida;
}

function ContenidoDeReportes() {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const alcance = alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS');
  const hoy = useHoyEnLima();
  const opciones = useOpcionesDeReportes();
  const [elegido, setElegido] = useState<ReporteDeLaPantalla | null>(null);
  // Lo que se está viendo: los filtros ya validados con el botón «Ver reporte». Las descargas usan estos y no lo que se escribe después.
  const [pedido, setPedido] = useState<PedidoDeReporte | null>(null);
  const lectura = useReporte(pedido);
  const descarga = useDescargarReporte();
  useAlPerderSesion(opciones.error, lectura.error, descarga.error);
  const zonaDelResultado = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pedido !== null) zonaDelResultado.current?.scrollIntoView?.({ block: 'start' });
  }, [pedido]);

  // Ante un 401 o un 403 no queda ninguna cifra a la vista, ni siquiera la de una lectura anterior (criterio 43).
  const sinAcceso = esSinAcceso(opciones.error, lectura.error, descarga.error);
  const disponibles = opciones.data?.reportes.filter(esReporteDeLaPantalla) ?? [];
  const reporte = elegido !== null && disponibles.includes(elegido) ? elegido : disponibles[0];

  const elegirReporte = (nuevo: ReporteDeLaPantalla) => {
    setElegido(nuevo);
    setPedido(null);
    descarga.reiniciar();
  };

  const verReporte = (nuevo: PedidoDeReporte) => {
    descarga.reiniciar();
    if (
      pedido !== null &&
      pedido.reporte === nuevo.reporte &&
      textoDeLaConsulta(pedido.consulta) === textoDeLaConsulta(nuevo.consulta)
    ) {
      // Con los mismos filtros la clave de la consulta no cambia y no se volvería a pedir: «Ver reporte» lee de nuevo.
      void lectura.refetch();
    } else {
      setPedido(nuevo);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Reportes</h1>

      {sinAcceso ? (
        <p className="seccion p-5 text-pizarra">{MENSAJE_SIN_ACCESO}</p>
      ) : opciones.isError ? (
        <div className="space-y-3">
          <Alerta>No se pudieron cargar los reportes. {mensajeGeneral(opciones.error)}</Alerta>
          <button type="button" onClick={() => void opciones.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : opciones.data === undefined ? (
        <Cargando texto="Cargando los reportes…" textoVisible />
      ) : reporte === undefined ? (
        <p className="tarjeta p-6 text-center text-pizarra">No tienes reportes disponibles.</p>
      ) : (
        <>
          {alcance === 'SU_CAJA' ? (
            reporte === 'PAGOS_YAPE_TRANSFERENCIA' ? (
              <Aviso>Ves todos los pagos pendientes de verificar y solo los rechazados por ti.</Aviso>
            ) : (
              <Aviso>Ves solo tus cajas.</Aviso>
            )
          ) : null}
          <section className="seccion space-y-2 p-4 sm:p-6">
            <div className="max-w-md">
              <CampoSelect
                etiqueta="Reporte"
                value={reporte}
                onChange={(evento) => elegirReporte(evento.target.value as ReporteDeLaPantalla)}
              >
                {disponibles.map((nombre) => (
                  <option key={nombre} value={nombre}>
                    {CATALOGO[nombre].titulo}
                  </option>
                ))}
              </CampoSelect>
            </div>
            <p className="text-sm text-pizarra">{CATALOGO[reporte].descripcion}</p>
          </section>

          <FiltrosDeReporte
            key={reporte}
            reporte={reporte}
            opciones={opciones.data}
            alcance={alcance}
            hoy={hoy}
            erroresDelServidor={erroresDeLosCampos(reporte, lectura.error, descarga.error)}
            alVer={(consulta) => verReporte({ reporte, consulta })}
          />

          <div ref={zonaDelResultado} className="scroll-mt-4">
            {pedido === null ? null : (
              <Resultado
                pedido={pedido}
                lectura={lectura}
                descarga={descarga}
                alReintentar={() => void lectura.refetch()}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Resultado({
  pedido,
  lectura,
  descarga,
  alReintentar,
}: {
  pedido: PedidoDeReporte;
  lectura: ReturnType<typeof useReporte>;
  descarga: ReturnType<typeof useDescargarReporte>;
  alReintentar: () => void;
}) {
  const datos = lectura.data;
  if (datos !== undefined) {
    const mensajeDeLaDescarga = mensajeDeDescarga(descarga.error);
    const errorSinCampo =
      esErrorDeApi(descarga.error, 400) && Object.keys(erroresDeLosCampos(pedido.reporte, descarga.error)).length === 0;
    return (
      <section aria-label="Resultado" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div>
            <h2 className="titulo-seccion">{CATALOGO[pedido.reporte].titulo}</h2>
            <p role="status" className="text-noche">
              {datos.reporte === 'PAGOS_ENTRENADORES'
                ? `De ${mesesEnPalabras(datos.desde, datos.hasta)}.`
                : `Del ${rangoEnPalabras(datos.desde, datos.hasta)}.`}{' '}
              <span className="text-sm tabular-nums text-pizarra">Datos de las {formatearHora(datos.generadoEn)}</span>
            </p>
          </div>
          <div className="flex flex-col gap-2 max-sm:w-full sm:flex-row">
            {(['xlsx', 'pdf'] as const).map((formato) => (
              <button
                key={formato}
                type="button"
                disabled={descarga.isPending || descarga.cerrandoLaSesion}
                onClick={() => descarga.descargar(pedido, formato)}
                className={ESTILO_BOTON.secundario}
              >
                {descarga.isPending && descarga.formato === formato
                  ? 'Preparando el archivo…'
                  : formato === 'xlsx'
                    ? 'Descargar Excel'
                    : 'Descargar PDF'}
              </button>
            ))}
          </div>
        </div>
        {mensajeDeLaDescarga ? <Alerta>{mensajeDeLaDescarga}</Alerta> : null}
        {errorSinCampo ? <Alerta>{mensajeGeneral(descarga.error)}</Alerta> : null}
        {lectura.isError && mensajeDelReporte(lectura.error) !== null && !esErrorDeApi(lectura.error, 422) ? (
          <Alerta>No pudimos actualizar el reporte. Lo que ves puede estar desactualizado.</Alerta>
        ) : null}
        <CuerpoDelReporte datos={datos} />
      </section>
    );
  }
  if (lectura.isError) {
    const mensaje = mensajeDelReporte(lectura.error);
    const errorSinCampo =
      esErrorDeApi(lectura.error, 400) && Object.keys(erroresDeLosCampos(pedido.reporte, lectura.error)).length === 0;
    return (
      <section aria-label="Resultado" className="space-y-3">
        {mensaje !== null ? <Alerta>{mensaje}</Alerta> : null}
        {errorSinCampo ? <Alerta>{mensajeGeneral(lectura.error)}</Alerta> : null}
        {esErrorDeApi(lectura.error, 422) ? null : (
          <button type="button" onClick={alReintentar} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        )}
      </section>
    );
  }
  return (
    <section aria-label="Resultado" className="seccion p-5">
      <Cargando texto="Cargando el reporte…" textoVisible />
    </section>
  );
}

/** La respuesta de cada reporte, con su pantalla; `key` hace que las páginas de las tablas vuelvan a la primera con cada lectura nueva. */
function CuerpoDelReporte({ datos }: { datos: RespuestaDeReporte }) {
  switch (datos.reporte) {
    case 'INGRESOS':
      return <ResultadoIngresos key={datos.generadoEn} datos={datos} />;
    case 'INGRESOS_DIARIOS':
      return <ResultadoIngresosDiarios key={datos.generadoEn} datos={datos} />;
    case 'CIERRES_CAJA':
      return <ResultadoCierres key={datos.generadoEn} datos={datos} />;
    case 'PAGOS_YAPE_TRANSFERENCIA':
      return <ResultadoPagosYapeTransferencia key={datos.generadoEn} datos={datos} />;
    case 'DESCUENTOS':
      return <ResultadoUsoDeDescuentos key={datos.generadoEn} datos={datos} />;
    case 'PAGOS_ENTRENADORES':
      return <ResultadoPagosAEntrenadores key={datos.generadoEn} datos={datos} />;
  }
}
