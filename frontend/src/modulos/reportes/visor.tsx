import { useEffect, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearHora, formatearMes } from '../../lib/fechas';
import { type PedidoDeReporte, type RespuestaDeReporte } from './api';
import { CATALOGO, type ReporteDeLaPantalla } from './catalogo';
import { CAMPOS_POR_REPORTE, type CamposDeFiltros, textoDeLaConsulta } from './consulta';
import { DescargasPorPartes } from './DescargasPorPartes';
import { mesesEnPalabras, rangoEnPalabras } from './formato';
import { useDescargarReporte, useReporte } from './hooks';
import { mensajeDeDescarga, mensajeDelReporte } from './mensajes';
import { ResultadoAjustesDeMonto } from './ResultadoAjustesDeMonto';
import { ResultadoAsistenciaAlumno } from './ResultadoAsistenciaAlumno';
import { ResultadoAsistenciaEntrenadores } from './ResultadoAsistenciaEntrenadores';
import { ResultadoAsistenciaGeneral } from './ResultadoAsistenciaGeneral';
import { ResultadoCierres } from './ResultadoCierres';
import { ResultadoCierresYRecuperaciones } from './ResultadoCierresYRecuperaciones';
import { ResultadoClasesParticulares } from './ResultadoClasesParticulares';
import { ResultadoExcepciones } from './ResultadoExcepciones';
import { ResultadoIngresos } from './ResultadoIngresos';
import { ResultadoIngresosDiarios } from './ResultadoIngresosDiarios';
import { ResultadoInscripcionesEnLinea } from './ResultadoInscripcionesEnLinea';
import { ResultadoMensualidades } from './ResultadoMensualidades';
import { ResultadoOcupacionDeAforo } from './ResultadoOcupacionDeAforo';
import { ResultadoPagosAEntrenadores } from './ResultadoPagosAEntrenadores';
import { ResultadoPagosYapeTransferencia } from './ResultadoPagosYapeTransferencia';

/**
 * Lo que comparten la pantalla «Reportes» (033 y 034) y «Asistencia de mis clases» del entrenador (034, criterio 38): el reporte que se está viendo, su
 * lectura y su descarga, y el resultado con sus descargas a Excel y PDF («Inscripciones en línea», solo Excel y por partes). Todas las cifras las calcula la API;
 * aquí solo se muestran.
 */

export type ErroresDeCampos = Partial<Record<keyof CamposDeFiltros, string>>;

/** Los mensajes de un 400 de la API para los campos de este reporte (el primero de cada campo). */
export function erroresDeLosCampos(reporte: ReporteDeLaPantalla, ...errores: unknown[]): ErroresDeCampos {
  const propios: readonly string[] = CAMPOS_POR_REPORTE[reporte];
  const salida: ErroresDeCampos = {};
  for (const error of errores) {
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      if (propios.includes(campo)) salida[campo as keyof CamposDeFiltros] ??= mensaje;
    }
  }
  return salida;
}

/**
 * El reporte que se está viendo: los filtros ya validados con el botón «Ver reporte» (`pedido`), su lectura y su descarga. Las descargas usan el pedido y
 * no lo que se escribe después. Al ver un reporte, la pantalla baja hasta su resultado.
 */
export function useVisorDeReporte() {
  const [pedido, setPedido] = useState<PedidoDeReporte | null>(null);
  const lectura = useReporte(pedido);
  const descarga = useDescargarReporte();
  // Una descarga en camino al cambiar de reporte o de filtros: si falla después, su mensaje no es de lo que se está viendo.
  const [ajena, setAjena] = useState<PedidoDeReporte | undefined>(undefined);
  const zonaDelResultado = useRef<HTMLDivElement>(null);
  const { reiniciar: reiniciarDescarga } = descarga;
  useEffect(() => {
    if (pedido !== null) zonaDelResultado.current?.scrollIntoView?.({ block: 'start' });
  }, [pedido]);

  const verReporte = (nuevo: PedidoDeReporte) => {
    reiniciarDescarga();
    if (
      pedido !== null &&
      pedido.reporte === nuevo.reporte &&
      textoDeLaConsulta(pedido.consulta) === textoDeLaConsulta(nuevo.consulta)
    ) {
      // Con los mismos filtros la clave de la consulta no cambia y no se volvería a pedir: «Ver reporte» lee de nuevo.
      void lectura.refetch();
    } else {
      setAjena(descarga.pedido);
      setPedido(nuevo);
    }
  };
  /** Deja de ver el reporte (se eligió otro). */
  const dejarDeVer = () => {
    setAjena(descarga.pedido);
    setPedido(null);
    reiniciarDescarga();
  };
  const descargaDeEsteReporte = descarga.pedido !== ajena && descarga.pedido?.reporte === pedido?.reporte;
  const errorDeLaDescarga = descargaDeEsteReporte ? descarga.error : null;
  return {
    pedido,
    lectura,
    descarga,
    descargaDeEsteReporte,
    errorDeLaDescarga,
    zonaDelResultado,
    verReporte,
    dejarDeVer,
  };
}

export type Visor = ReturnType<typeof useVisorDeReporte>;

/** El periodo que dice la línea de estado: días, meses (R5, R14) o el mes de R7 y R11. */
function periodoEnPalabras(pedido: PedidoDeReporte, desde: string, hasta: string): string {
  const definicion = CATALOGO[pedido.reporte];
  if (definicion.unMes === true || definicion.sinPeriodo === true) return `Del mes de ${formatearMes(desde)}.`;
  if (definicion.porMeses === true) return `De ${mesesEnPalabras(desde, hasta)}.`;
  return `Del ${rangoEnPalabras(desde, hasta)}.`;
}

/** El resultado del reporte pedido: cargando, el error con su «Reintentar», o las cifras con las dos descargas. */
export function ResultadoDelReporte({
  visor,
  alCambiarFiltro,
}: {
  visor: Visor;
  /** R7: cambia el filtro de estado desde los totales y vuelve a pedir el reporte. */
  alCambiarFiltro?: (cambios: Readonly<Record<string, string | undefined>>) => void;
}) {
  const { pedido, lectura, descarga, descargaDeEsteReporte, errorDeLaDescarga } = visor;
  if (pedido === null) return null;
  const datos = lectura.data;
  if (datos !== undefined) {
    const mensajeDeLaDescarga = mensajeDeDescarga(errorDeLaDescarga, pedido.reporte);
    const errorSinCampo =
      esErrorDeApi(errorDeLaDescarga, 400) &&
      Object.keys(erroresDeLosCampos(pedido.reporte, errorDeLaDescarga)).length === 0;
    return (
      <section aria-label="Resultado" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div>
            <h2 className="titulo-seccion">{CATALOGO[pedido.reporte].titulo}</h2>
            <p role="status" className="text-noche">
              {periodoEnPalabras(pedido, datos.desde, datos.hasta)}{' '}
              <span className="text-sm tabular-nums text-pizarra">Datos de las {formatearHora(datos.generadoEn)}</span>
            </p>
          </div>
          {CATALOGO[pedido.reporte].soloExcel === true ? null : (
            <div className="flex flex-col gap-2 max-sm:w-full sm:flex-row">
              {(['xlsx', 'pdf'] as const).map((formato) => (
                <button
                  key={formato}
                  type="button"
                  disabled={descarga.isPending || descarga.cerrandoLaSesion}
                  onClick={() => descarga.descargar(pedido, formato)}
                  className={ESTILO_BOTON.secundario}
                >
                  {descarga.isPending && descargaDeEsteReporte && descarga.formato === formato
                    ? 'Preparando el archivo…'
                    : formato === 'xlsx'
                      ? 'Descargar Excel'
                      : 'Descargar PDF'}
                </button>
              ))}
            </div>
          )}
        </div>
        {mensajeDeLaDescarga ? <Alerta>{mensajeDeLaDescarga}</Alerta> : null}
        {errorSinCampo ? <Alerta>{mensajeGeneral(errorDeLaDescarga)}</Alerta> : null}
        {lectura.isError &&
        mensajeDelReporte(lectura.error, pedido.reporte) !== null &&
        !esErrorDeApi(lectura.error, 422) ? (
          <Alerta>No pudimos actualizar el reporte. Lo que ves puede estar desactualizado.</Alerta>
        ) : null}
        {datos.reporte === 'INSCRIPCIONES_EN_LINEA' ? (
          <DescargasPorPartes archivos={datos.archivos} descarga={descarga} />
        ) : null}
        <CuerpoDelReporte datos={datos} pedido={pedido} alCambiarFiltro={alCambiarFiltro} />
      </section>
    );
  }
  if (lectura.isError) {
    const mensaje = mensajeDelReporte(lectura.error, pedido.reporte);
    const errorSinCampo =
      esErrorDeApi(lectura.error, 400) && Object.keys(erroresDeLosCampos(pedido.reporte, lectura.error)).length === 0;
    return (
      <section aria-label="Resultado" className="space-y-3">
        {mensaje !== null ? <Alerta>{mensaje}</Alerta> : null}
        {errorSinCampo ? <Alerta>{mensajeGeneral(lectura.error)}</Alerta> : null}
        {esErrorDeApi(lectura.error, 422) || esErrorDeApi(lectura.error, 404) ? null : (
          <button type="button" onClick={() => void lectura.refetch()} className={ESTILO_BOTON.secundario}>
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
function CuerpoDelReporte({
  datos,
  pedido,
  alCambiarFiltro,
}: {
  datos: RespuestaDeReporte;
  pedido: PedidoDeReporte;
  alCambiarFiltro: ((cambios: Readonly<Record<string, string | undefined>>) => void) | undefined;
}) {
  switch (datos.reporte) {
    case 'INGRESOS':
      return <ResultadoIngresos key={datos.generadoEn} datos={datos} />;
    case 'INGRESOS_DIARIOS':
      return <ResultadoIngresosDiarios key={datos.generadoEn} datos={datos} />;
    case 'CIERRES_CAJA':
      return <ResultadoCierres key={datos.generadoEn} datos={datos} />;
    case 'PAGOS_YAPE_TRANSFERENCIA':
      return <ResultadoPagosYapeTransferencia key={datos.generadoEn} datos={datos} />;
    case 'AJUSTES_DE_MONTO':
      return <ResultadoAjustesDeMonto key={datos.generadoEn} datos={datos} />;
    case 'PAGOS_ENTRENADORES':
      return <ResultadoPagosAEntrenadores key={datos.generadoEn} datos={datos} />;
    case 'INSCRIPCIONES_EN_LINEA':
      return <ResultadoInscripcionesEnLinea key={datos.generadoEn} datos={datos} />;
    case 'ASISTENCIA_GENERAL':
      return <ResultadoAsistenciaGeneral key={datos.generadoEn} datos={datos} />;
    case 'ASISTENCIA_ALUMNO':
      return <ResultadoAsistenciaAlumno key={datos.generadoEn} datos={datos} />;
    case 'MENSUALIDADES':
      return (
        <ResultadoMensualidades
          key={datos.generadoEn}
          datos={datos}
          estadoElegido={pedido.consulta['estado']}
          alElegirEstado={alCambiarFiltro ? (estado) => alCambiarFiltro({ estado }) : undefined}
        />
      );
    case 'CLASES_PARTICULARES':
      return <ResultadoClasesParticulares key={datos.generadoEn} datos={datos} />;
    case 'OCUPACION_AFORO':
      return <ResultadoOcupacionDeAforo key={datos.generadoEn} datos={datos} />;
    case 'EXCEPCIONES':
      return <ResultadoExcepciones key={datos.generadoEn} datos={datos} />;
    case 'CIERRES_RECUPERACIONES':
      return <ResultadoCierresYRecuperaciones key={datos.generadoEn} datos={datos} />;
    case 'ASISTENCIA_ENTRENADORES':
      return <ResultadoAsistenciaEntrenadores key={datos.generadoEn} datos={datos} />;
  }
}
