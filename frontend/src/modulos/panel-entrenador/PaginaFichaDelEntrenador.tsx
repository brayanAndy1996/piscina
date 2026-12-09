import { NOMBRE_DIA, NOMBRE_NIVEL, NOMBRE_PARENTESCO } from '@aquagestion/contratos';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { enlaceTelefono } from '../../componentes/Telefono';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia } from '../../componentes/ui';
import { DatosMedicos } from '../alumnos/DatosMedicos';
import { ProgresoDelEntrenador } from '../evaluaciones/ProgresoDelEntrenador';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { SeccionFotos } from '../multimedia/SeccionFotos';
import { veFotosDelAlumno } from '../multimedia/permisos';
import { useUsuario } from '../sesion/contexto';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { AsistenciaDelAlumno } from './AsistenciaDelAlumno';
import { TEXTO_SOLO_LECTURA, mensajeDeLaFicha } from './etiquetas';
import { useFichaDelEntrenador } from './hooks';

const ESTILO_SECCION = 'space-y-3 seccion p-4 sm:p-6';

/**
 * `/panel/mis-alumnos/{id}`: la ficha de un alumno del entrenador (spec 012, criterio 24; HU-20, RN-21, DR-1). Arriba, los datos médicos; después el
 * alumno, su apoderado para una emergencia, sus clases con este entrenador y la asistencia de esas clases. Es de solo lectura: sus únicas
 * acciones son el selector de mes y «Volver a mi horario», salvo las de la sección «Progreso» (spec 013, criterio 27): «Evaluar {mes}» y «Recomendar
 * cambio de nivel», y las de la sección «Fotos» (spec 014a, criterio 28): subir y borrar las fotos que subió él. Si no es su alumno, la API responde 404 y se dice «No encontramos a este alumno entre los tuyos.».
 */
export function PaginaFichaDelEntrenador() {
  return (
    <RequierePermiso permiso="VER_FICHA_ALUMNO" alcance="SUS_ALUMNOS">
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

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel/mi-horario" className={ESTILO_ENLACE}>
        ← Volver a mi horario
      </Link>
      <h1 className="titulo-pagina break-words">
        {ficha ? `${ficha.alumno.nombres} ${ficha.alumno.apellidos}` : 'Ficha del alumno'}
      </h1>

      {ficha ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la ficha. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}

          <DatosMedicos ficha={ficha.fichaMedica} />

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
                {ficha.alumno.esMenor ? (
                  <li>
                    <Insignia color="azul">Menor de edad</Insignia>
                  </li>
                ) : null}
              </ul>
            </div>
          </section>

          {ficha.apoderado ? (
            <section aria-label="Apoderado" className={ESTILO_SECCION}>
              <h2 className="titulo-seccion">Apoderado</h2>
              <p className="break-words text-noche">
                {ficha.apoderado.nombres} {ficha.apoderado.apellidos} · {NOMBRE_PARENTESCO[ficha.apoderado.parentesco]}
              </p>
              <p>
                <a href={enlaceTelefono(ficha.apoderado.telefono)} className={`${ESTILO_ENLACE} tabular-nums`}>
                  {ficha.apoderado.telefono}
                </a>
              </p>
            </section>
          ) : null}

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

          <ProgresoDelEntrenador alumnoId={ficha.alumno.id} />

          {veFotosDelAlumno(usuario.rol) ? <SeccionFotos alumnoId={ficha.alumno.id} /> : null}

          <AsistenciaDelAlumno alumnoId={ficha.alumno.id} mesesDeAsistencia={ficha.mesesDeAsistencia} />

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
