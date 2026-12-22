import { Link } from 'react-router';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { useHoyEnLima } from '../caja/hooks';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { FiltrosDeAsistencia } from './FiltrosDeAsistencia';
import { useOpcionesDeAsistencia } from './hooks';
import { esSinAcceso, MENSAJE_SIN_ACCESO } from './mensajes';
import { erroresDeLosCampos, ResultadoDelReporte, useVisorDeReporte } from './visor';

/**
 * `/panel/asistencia-de-mis-clases`: la asistencia general (R4) de las clases del entrenador (spec 034, criterio 38; D-42 punto 2). Solo para quien tiene
 * `VER_REPORTES_ASISTENCIA` con alcance `SUS_CLASES`. Fechas y clase (solo las suyas), los resultados por clase y por sesión, sin nombres de alumnos, y las dos
 * descargas. La API recorta todo a sus clases de ahora; la pantalla solo lo muestra.
 */
export function PaginaAsistenciaDeMisClases() {
  return (
    <RequierePermiso permiso="VER_REPORTES_ASISTENCIA" alcance="SUS_CLASES">
      <ContenidoDeMisClases />
    </RequierePermiso>
  );
}

function ContenidoDeMisClases() {
  useAnchoDePagina('amplio');
  const hoy = useHoyEnLima();
  const opciones = useOpcionesDeAsistencia();
  const visor = useVisorDeReporte();
  const { lectura, descarga, zonaDelResultado } = visor;
  useAlPerderSesion(opciones.error, lectura.error, descarga.error);
  const sinAcceso = esSinAcceso(opciones.error, lectura.error, descarga.error);
  const puedeVerla = opciones.data?.reportes.includes('ASISTENCIA_GENERAL') ?? false;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Asistencia de mis clases</h1>

      {sinAcceso ? (
        <p className="seccion p-5 text-pizarra">{MENSAJE_SIN_ACCESO}</p>
      ) : opciones.isError ? (
        <div className="space-y-3">
          <Alerta>No se pudo cargar la asistencia. {mensajeGeneral(opciones.error)}</Alerta>
          <button type="button" onClick={() => void opciones.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : opciones.data === undefined ? (
        <Cargando texto="Cargando la asistencia…" textoVisible />
      ) : !puedeVerla ? (
        <p className="tarjeta p-6 text-center text-pizarra">No tienes reportes disponibles.</p>
      ) : (
        <>
          <Aviso>Ves solo las clases que tienes asignadas ahora. El reporte no lleva los nombres de los alumnos.</Aviso>
          <FiltrosDeAsistencia
            reporte="ASISTENCIA_GENERAL"
            opciones={opciones.data}
            alcance="SUS_CLASES"
            hoy={hoy}
            erroresDelServidor={erroresDeLosCampos('ASISTENCIA_GENERAL', lectura.error, descarga.error)}
            alVer={(consulta) => visor.verReporte({ reporte: 'ASISTENCIA_GENERAL', consulta })}
          />
          <div ref={zonaDelResultado} className="scroll-mt-4">
            <ResultadoDelReporte visor={visor} />
          </div>
        </>
      )}
    </div>
  );
}
