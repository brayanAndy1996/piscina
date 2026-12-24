import { puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alerta, Aviso, Cargando, CampoSelect, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { alcanceDe } from '../../lib/permisos';
import { useHoyEnLima } from '../caja/hooks';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import {
  CATALOGO,
  esReporteDeAsistencia,
  reportesDelGrupo,
  type ReporteDeLaPantalla,
  TITULO_DEL_GRUPO,
} from './catalogo';
import { FiltrosDeAsistencia } from './FiltrosDeAsistencia';
import { FiltrosDeReporte } from './FiltrosDeReporte';
import { useOpcionesDeAsistencia, useOpcionesDeReportes } from './hooks';
import { esSinAcceso, MENSAJE_SIN_ACCESO } from './mensajes';
import { erroresDeLosCampos, ResultadoDelReporte, useVisorDeReporte } from './visor';

/**
 * `/panel/reportes`: los reportes de dinero (spec 033, criterios 41 a 44; DT-18) y los de asistencia y operación (spec 034, criterios 35 a 39). Quien tiene
 * `VER_REPORTES_FINANCIEROS`: el administrador ve todas las cajas y la secretaria, las suyas. Una sola pantalla con un selector de reporte en dos grupos
 * («Dinero» y «Asistencia y operación»), su formulario de filtros, los resultados y las descargas a Excel y PDF. Cada grupo sale de su propia lista de opciones:
 * si una falla, la otra se sigue mostrando. Todas las cifras las calcula la API; aquí solo se muestran.
 */
export function PaginaReportes() {
  return (
    <RequierePermiso permiso="VER_REPORTES_FINANCIEROS">
      <ContenidoDeReportes />
    </RequierePermiso>
  );
}

function ContenidoDeReportes() {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const alcance = alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS');
  const alcanceDeAsistencia =
    alcanceDe(usuario.rol, 'VER_REPORTES_ASISTENCIA') === 'SUS_CLASES' ? 'SUS_CLASES' : 'TODO';
  const hoy = useHoyEnLima();
  const opciones = useOpcionesDeReportes();
  const opcionesDeAsistencia = useOpcionesDeAsistencia();
  const [elegido, setElegido] = useState<ReporteDeLaPantalla | null>(null);
  const visor = useVisorDeReporte();
  const { pedido, lectura, descarga, zonaDelResultado } = visor;
  useAlPerderSesion(opciones.error, opcionesDeAsistencia.error, lectura.error, descarga.error);

  // Ante un 401 o un 403 no queda ninguna cifra a la vista, ni siquiera la de una lectura anterior (034, criterio 39; 033, criterio 43).
  const sinAcceso = esSinAcceso(opciones.error, opcionesDeAsistencia.error, lectura.error, descarga.error);
  const deDinero = reportesDelGrupo(opciones.data?.reportes ?? [], 'DINERO');
  // R13 pide su propio permiso (039, criterio 8): la API ya no lo ofrece a quien no lo tiene, y aquí tampoco se muestra.
  const veExcepciones = puede(usuario.rol, 'EXCEPCIONES_ADMINISTRADOR');
  const deAsistencia = reportesDelGrupo(opcionesDeAsistencia.data?.reportes ?? [], 'ASISTENCIA').filter(
    (nombre) => nombre !== 'EXCEPCIONES' || veExcepciones,
  );
  const disponibles = [...deDinero, ...deAsistencia];
  const reporte = elegido !== null && disponibles.includes(elegido) ? elegido : disponibles[0];

  const elegirReporte = (nuevo: ReporteDeLaPantalla) => {
    setElegido(nuevo);
    visor.dejarDeVer();
  };

  /** R7: los totales por estado piden el reporte de nuevo con ese estado (o sin él). */
  const cambiarFiltro = (cambios: Readonly<Record<string, string | undefined>>) => {
    if (pedido === null) return;
    const consulta: Record<string, string> = { ...pedido.consulta };
    for (const [nombre, valor] of Object.entries(cambios)) {
      if (valor === undefined) delete consulta[nombre];
      else consulta[nombre] = valor;
    }
    visor.verReporte({ reporte: pedido.reporte, consulta });
  };

  const fallaron = [
    opciones.isError ? { nombre: 'de dinero', error: opciones.error, volver: () => void opciones.refetch() } : null,
    opcionesDeAsistencia.isError
      ? {
          nombre: 'de asistencia y operación',
          error: opcionesDeAsistencia.error,
          volver: () => void opcionesDeAsistencia.refetch(),
        }
      : null,
  ].filter((falla) => falla !== null);

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Reportes</h1>

      {sinAcceso ? (
        <p className="seccion p-5 text-pizarra">{MENSAJE_SIN_ACCESO}</p>
      ) : fallaron.length === 2 ? (
        <div className="space-y-3">
          <Alerta>No se pudieron cargar los reportes. {mensajeGeneral(opciones.error)}</Alerta>
          <button
            type="button"
            onClick={() => {
              void opciones.refetch();
              void opcionesDeAsistencia.refetch();
            }}
            className={ESTILO_BOTON.secundario}
          >
            Reintentar
          </button>
        </div>
      ) : opciones.isPending || opcionesDeAsistencia.isPending ? (
        <Cargando texto="Cargando los reportes…" textoVisible />
      ) : (
        <>
          {fallaron.map((falla) => (
            <div key={falla.nombre} className="space-y-3">
              <Alerta>
                No se pudieron cargar los reportes {falla.nombre}. {mensajeGeneral(falla.error)}
              </Alerta>
              <button type="button" onClick={falla.volver} className={ESTILO_BOTON.secundario}>
                Reintentar
              </button>
            </div>
          ))}
          {reporte === undefined ? (
            <p className="tarjeta p-6 text-center text-pizarra">No tienes reportes disponibles.</p>
          ) : (
            <>
              {alcance === 'SU_CAJA' && !esReporteDeAsistencia(reporte) ? (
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
                    {(
                      [
                        ['DINERO', deDinero],
                        ['ASISTENCIA', deAsistencia],
                      ] as const
                    ).map(([grupo, nombres]) =>
                      nombres.length === 0 ? null : (
                        <optgroup key={grupo} label={TITULO_DEL_GRUPO[grupo]}>
                          {nombres.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {CATALOGO[nombre].titulo}
                            </option>
                          ))}
                        </optgroup>
                      ),
                    )}
                  </CampoSelect>
                </div>
                <p className="text-sm text-pizarra">{CATALOGO[reporte].descripcion}</p>
              </section>

              {esReporteDeAsistencia(reporte) ? (
                opcionesDeAsistencia.data ? (
                  <FiltrosDeAsistencia
                    key={reporte}
                    reporte={reporte}
                    opciones={opcionesDeAsistencia.data}
                    alcance={alcanceDeAsistencia}
                    hoy={hoy}
                    erroresDelServidor={erroresDeLosCampos(reporte, lectura.error, descarga.error)}
                    estadoDelReporte={
                      pedido?.reporte === 'MENSUALIDADES' ? (pedido.consulta['estado'] ?? '') : undefined
                    }
                    alVer={(consulta) => visor.verReporte({ reporte, consulta })}
                  />
                ) : null
              ) : opciones.data ? (
                <FiltrosDeReporte
                  key={reporte}
                  reporte={reporte}
                  opciones={opciones.data}
                  alcance={alcance}
                  hoy={hoy}
                  erroresDelServidor={erroresDeLosCampos(reporte, lectura.error, descarga.error)}
                  alVer={(consulta) => visor.verReporte({ reporte, consulta })}
                />
              ) : null}

              <div ref={zonaDelResultado} className="scroll-mt-4">
                <ResultadoDelReporte visor={visor} alCambiarFiltro={cambiarFiltro} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
