import { NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId } from 'react';
import { Link } from 'react-router';
import { Cargando, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { capitalizar, formatearFechaLarga } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { TEXTO_SIN_CLASES_ASIGNADAS, TEXTO_SIN_CLASES_HOY, textoDeAlumnos } from './etiquetas';
import { useMiHorario } from './hooks';

const RUTA_DEL_HORARIO = '/panel/mi-horario';

/**
 * El inicio del entrenador (spec 021c, criterios 95 y 96; PQ-C3, DT-41): «Tus clases de hoy» con la hora, el nivel y cuántos alumnos tiene cada una,
 * y un enlace al horario completo. Usa `useMiHorario`, el mismo hook y la misma clave de «Mi horario», y solo muestra la respuesta pedida al entrar.
 * Sin nombres de alumnos ni avisos médicos (Ley 29733) y sin botones. La fecha y el día salen de la API, nunca del reloj del navegador. La carga y el
 * error no llevan `role="status"` ni `role="alert"`: `/panel` no los tiene para el Entrenador con la API caída (DT-21, DT-41).
 */
export function InicioDelEntrenador() {
  const id = useId();
  const consulta = useMiHorario();
  useAlPerderSesion(consulta.error);
  // Solo con la respuesta pedida al entrar: nunca un instante de la caché del paso anterior.
  const horario = useRecienPedida(consulta) ? consulta.data : undefined;
  const deHoy = horario?.clases.filter((clase) => clase.diaSemana === horario.diaSemanaHoy) ?? [];

  return (
    <section
      aria-labelledby={id}
      className="seccion flex animate-entrar flex-col gap-4 p-5 sm:p-6"
      style={retrasoEscalonado(1)}
    >
      <h2 id={id} className="titulo-seccion">
        Tus clases de hoy
      </h2>

      {horario ? (
        <>
          <p className="text-pizarra">{capitalizar(formatearFechaLarga(horario.hoy))}</p>
          {deHoy.length === 0 ? (
            <p className="text-noche">
              {horario.clases.length === 0 ? TEXTO_SIN_CLASES_ASIGNADAS : TEXTO_SIN_CLASES_HOY}
            </p>
          ) : (
            <ul aria-label="Clases de hoy" className="grid gap-3 sm:grid-cols-2">
              {deHoy.map((clase, indice) => (
                <li
                  key={clase.id}
                  className="tarjeta flex animate-entrar flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4"
                  style={retrasoEscalonado(indice)}
                >
                  <span className="titulo-tarjeta tabular-nums">
                    {clase.horaInicio} a {clase.horaFin}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-noche">
                    <Insignia color="aqua">{NOMBRE_NIVEL[clase.nivel]}</Insignia>
                    <span className="font-medium tabular-nums">{textoDeAlumnos(clase.inscritos)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : consulta.isError ? (
        <p className="text-pizarra">No se pudo cargar.</p>
      ) : (
        <Cargando texto="Cargando tus clases de hoy…" rol={null} />
      )}

      <Link to={RUTA_DEL_HORARIO} className={`${ESTILO_BOTON.secundario} self-start`}>
        Ver el horario completo
      </Link>
    </section>
  );
}
