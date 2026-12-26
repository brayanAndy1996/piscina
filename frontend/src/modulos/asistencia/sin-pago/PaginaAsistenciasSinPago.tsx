import { type AlumnoConAsistenciasSinPago, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia } from '../../../componentes/ui';
import { capitalizar, formatearFechaLarga } from '../../../lib/fechas';
import { mensajeGeneral } from '../../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { RequierePermiso } from '../../sesion/RequierePermiso';
import { useAsistenciasSinPago, useAvisarAsistenciasSinPago } from './hooks';
import { mensajeDeAviso, textoDeAvisadas } from './mensajes';

/**
 * `/panel/asistencias-sin-pago` (043b, criterios 31, 32 y 38): quién asistió sin pagar y todavía falta avisar a sus padres. El sistema no envía ningún
 * mensaje (D-08): «Ya avisé» marca justo las asistencias que se ven. Solo con `REGISTRAR_INSCRIPCION_Y_COBRO`.
 */
export function PaginaAsistenciasSinPago() {
  return (
    <RequierePermiso permiso="REGISTRAR_INSCRIPCION_Y_COBRO">
      <Contenido />
    </RequierePermiso>
  );
}

function Contenido() {
  const consulta = useAsistenciasSinPago();
  const avisar = useAvisarAsistenciasSinPago();
  useAlPerderSesion(consulta.error, avisar.error);
  const [hecho, setHecho] = useState<string | null>(null);
  const zonaDeHecho = useRef<HTMLParagraphElement>(null);
  const enCurso = useRef(false);
  const datos = consulta.data;

  // La tarjeta se va de la lista y con ella el botón: el foco pasa al resultado.
  useEffect(() => {
    if (hecho !== null) zonaDeHecho.current?.focus();
  }, [hecho]);

  const marcar = (alumno: AlumnoConAsistenciasSinPago) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setHecho(null);
    const nombre = `${alumno.nombres} ${alumno.apellidos}`;
    avisar.mutate(
      // Los ids de lo que hay en pantalla, ni uno más: una asistencia que llegó después sigue pendiente.
      { alumnoId: alumno.alumnoId, nombre, asistenciaIds: alumno.asistencias.map((asistencia) => asistencia.id) },
      {
        onSuccess: ({ avisadas }) => setHecho(textoDeAvisadas(avisadas, nombre)),
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorDeAviso =
    avisar.isError && !esErrorDeApi(avisar.error, 401) && !esErrorDeCambioDeSesion(avisar.error)
      ? mensajeDeAviso(avisar.error)
      : null;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Asistencias sin pago</h1>
      <p className="text-pizarra">
        Quien asistió sin pagar y a cuyos padres todavía falta avisar. El sistema no envía mensajes: avísales tú y marca
        «Ya avisé».
      </p>

      {hecho ? (
        <p
          ref={zonaDeHecho}
          role="status"
          tabIndex={-1}
          className="rounded-control border border-exito/30 bg-exito-fondo px-3 py-2 font-semibold text-exito"
        >
          {hecho}
        </p>
      ) : null}
      {errorDeAviso ? <Alerta>{errorDeAviso}</Alerta> : null}

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.alumnos.length === 0 ? (
            <p className="tarjeta p-4 text-pizarra sm:p-6">No hay asistencias sin pago por avisar.</p>
          ) : (
            <ul aria-label="Alumnos por avisar" className="grid items-start gap-3 lg:grid-cols-2">
              {datos.alumnos.map((alumno) => (
                <li key={alumno.alumnoId}>
                  <Tarjeta
                    alumno={alumno}
                    deshabilitado={avisar.isPending}
                    enviando={avisar.isPending && avisar.variables.alumnoId === alumno.alumnoId}
                    alAvisar={() => marcar(alumno)}
                  />
                </li>
              ))}
            </ul>
          )}
          {datos.hayMas ? (
            <p className="text-sm text-pizarra">
              Se muestran los primeros {datos.alumnos.length}. Al avisar, aparecen los siguientes.
            </p>
          ) : null}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>
              {esErrorDeApi(consulta.error, 403)
                ? 'No tienes permiso para ver esta lista.'
                : mensajeGeneral(consulta.error)}
            </Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando la lista…" />
      )}
    </div>
  );
}

function Tarjeta({
  alumno,
  deshabilitado,
  enviando,
  alAvisar,
}: {
  alumno: AlumnoConAsistenciasSinPago;
  deshabilitado: boolean;
  enviando: boolean;
  alAvisar: () => void;
}) {
  const idTitulo = useId();
  const nombre = `${alumno.nombres} ${alumno.apellidos}`;
  const { asistencias, permiso } = alumno;
  return (
    <article aria-labelledby={idTitulo} className="tarjeta flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={idTitulo} className="titulo-tarjeta break-words">
            {alumno.apellidos}, {alumno.nombres}
          </h2>
          <p className="text-sm text-pizarra">Nivel {NOMBRE_NIVEL[alumno.nivel]}</p>
        </div>
        <Insignia color="ambar">
          {asistencias.length === 1 ? '1 sin avisar' : `${asistencias.length} sin avisar`}
        </Insignia>
      </div>
      <ul aria-label={`Asistencias sin avisar de ${nombre}`} className="hundido space-y-1 p-3">
        {asistencias.map((asistencia) => (
          <li key={asistencia.id} className="text-noche tabular-nums">
            {capitalizar(formatearFechaLarga(asistencia.fecha))} · clase de las {asistencia.horaInicio}
          </li>
        ))}
      </ul>
      {permiso ? (
        <p className="text-sm text-pizarra">
          Permiso de este mes: usó {permiso.usadas} de {permiso.tope}.
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={alAvisar}
          disabled={deshabilitado}
          aria-label={`Ya avisé a los padres de ${nombre}`}
          className={ESTILO_BOTON.primario}
        >
          {enviando ? 'Guardando…' : 'Ya avisé'}
        </button>
        <Link
          to={`/panel/alumnos/${encodeURIComponent(alumno.alumnoId)}#mensualidad`}
          aria-label={`Ver ficha de ${nombre}`}
          className={`${ESTILO_ENLACE} self-center`}
        >
          Ver ficha
        </Link>
      </div>
    </article>
  );
}
