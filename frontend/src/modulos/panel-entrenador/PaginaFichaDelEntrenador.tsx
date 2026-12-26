import { NOMBRE_DIA, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { Link, useLocation, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { DatosMedicos } from '../alumnos/DatosMedicos';
import { ComentariosDelEntrenador } from '../comentarios/ComentariosDelEntrenador';
import { ProgresoDelEntrenador } from '../evaluaciones/ProgresoDelEntrenador';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { SeccionFotos } from '../multimedia/SeccionFotos';
import { veFotosDelAlumno } from '../multimedia/permisos';
import { useUsuario } from '../sesion/contexto';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { AsistenciaDelAlumno } from './AsistenciaDelAlumno';
import { TEXTO_EMERGENCIA, TEXTO_SOLO_LECTURA, mensajeDeLaFicha } from './etiquetas';
import { useFichaDelEntrenador } from './hooks';

const ESTILO_SECCION = 'space-y-3 seccion p-4 sm:p-6';

/**
 * `/panel/mis-alumnos/{id}`: la ficha limitada de un alumno para el entrenador (spec 012, criterio 24, y 041a, criterios 3 y 32; D-43). Arriba, alergias,
 * enfermedades y medicamentos, y qué hacer en una emergencia; después el alumno, el nombre de su apoderado, su progreso, los comentarios y las fotos (041b: de cualquier alumno). Las
 * clases y la asistencia se muestran solo si el alumno es de sus clases (`clases` no vacío): con uno que no lo es no se pide la asistencia. Todo lo que
 * escribe queda pendiente hasta que recepción lo confirme. Si el alumno no es visible, la API responde 404 y se dice «No encontramos a este alumno.».
 */
export function PaginaFichaDelEntrenador() {
  return (
    <RequierePermiso permiso="VER_FICHA_ALUMNO" alcance="DATOS_LIMITADOS">
      <ContenidoFicha />
    </RequierePermiso>
  );
}

function ContenidoFicha() {
  const { id = '' } = useParams();
  const usuario = useUsuario();
  const consulta = useFichaDelEntrenador(id);
  useAlPerderSesion(consulta.error);
  const ficha = consulta.data;
  const ubicacion = useLocation();
  const desdeMisAlumnos = (ubicacion.state as { desdeMisAlumnos?: unknown } | null)?.desdeMisAlumnos === true;

  return (
    <div className="flex flex-col gap-4">
      <Link to={desdeMisAlumnos ? '/panel/mis-alumnos' : '/panel/mi-horario'} className={ESTILO_ENLACE}>
        {desdeMisAlumnos ? '← Volver a Alumnos' : '← Volver a mi horario'}
      </Link>
      <h1 className="titulo-pagina break-words">
        {ficha ? `${ficha.alumno.nombres} ${ficha.alumno.apellidos}` : 'Ficha del alumno'}
      </h1>

      {ficha ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la ficha. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}

          <DatosMedicos
            ficha={ficha.fichaMedica}
            pie={<p className="font-semibold text-noche">{TEXTO_EMERGENCIA}</p>}
          />

          <section aria-label="Datos del alumno" className={ESTILO_SECCION}>
            <div className="flex items-start gap-4">
              {ficha.alumno.foto ? (
                <img
                  src={ficha.alumno.foto}
                  alt={`Foto de ${ficha.alumno.nombres} ${ficha.alumno.apellidos}`}
                  className="h-28 w-24 shrink-0 rounded-control border border-borde-suave object-cover"
                />
              ) : (
                <div
                  role="img"
                  aria-label="Foto pendiente"
                  className="flex h-28 w-24 shrink-0 items-center justify-center rounded-control border border-borde-suave bg-hundido p-2 text-center text-sm font-medium text-pizarra"
                >
                  Foto pendiente
                </div>
              )}
              <ul className="min-w-0 space-y-1 text-noche">
                <li>{textoDeEdad(ficha.alumno.edad)}</li>
                <li>Nivel: {NOMBRE_NIVEL[ficha.alumno.nivel]}</li>
              </ul>
            </div>
          </section>

          {ficha.apoderado ? (
            <section aria-label="Apoderado" className={ESTILO_SECCION}>
              <h2 className="titulo-seccion">Apoderado</h2>
              <p className="break-words text-noche">
                {ficha.apoderado.nombres} {ficha.apoderado.apellidos}
              </p>
            </section>
          ) : null}

          {ficha.clases.length > 0 ? (
            <section aria-label="Tus clases con este alumno" className={ESTILO_SECCION}>
              <h2 className="titulo-seccion">Tus clases con este alumno</h2>
              <ul className="space-y-1 text-noche">
                {ficha.clases.map((clase) => (
                  <li key={clase.id}>
                    {NOMBRE_DIA[clase.diaSemana]} {clase.horaInicio} a {clase.horaFin} · {NOMBRE_NIVEL[clase.nivel]}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <ProgresoDelEntrenador alumnoId={ficha.alumno.id} />

          <ComentariosDelEntrenador
            alumnoId={ficha.alumno.id}
            nombre={`${ficha.alumno.nombres} ${ficha.alumno.apellidos}`}
            mesEnCurso={ficha.hoy.slice(0, 7)}
          />

          {veFotosDelAlumno(usuario.rol) ? <SeccionFotos alumnoId={ficha.alumno.id} /> : null}

          {ficha.clases.length > 0 ? (
            <AsistenciaDelAlumno alumnoId={ficha.alumno.id} mesesDeAsistencia={ficha.mesesDeAsistencia} />
          ) : null}

          <p className="text-sm text-pizarra">{TEXTO_SOLO_LECTURA}</p>
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeLaFicha(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando la ficha…" />
      )}
    </div>
  );
}
