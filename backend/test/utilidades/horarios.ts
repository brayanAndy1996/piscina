// spec: 038-cupo-por-hora (pruebas protegidas)
import { ejecutarComo, type RolPruebas } from './base-datos';

/**
 * Ayudas de la 038a para el horario de una matrícula (`matricula_horarios`: día, hora y nivel; criterios 1 y 5). Las utilidades de
 * las historias anteriores siguen recibiendo ids de clase y siembran con esto el día, la hora y el nivel de cada clase, así el cuerpo
 * de las pruebas no cambia. No importa nada de la implementación.
 */

/**
 * Siembra, como `rol`, una fila de horario por cada clase dada, con el día, la hora y el nivel de esa clase (de la misma academia).
 * Dos clases del mismo día y hora chocan con la clave primaria (23505), como antes chocaba la misma clase dos veces.
 */
export async function insertarHorariosDeClases(
  academiaId: string,
  matriculaId: string,
  claseIds: readonly string[],
  opciones: { agregadaEn?: Date | string | null; rol?: RolPruebas } = {},
): Promise<void> {
  if (claseIds.length === 0) return;
  const { rowCount } = await ejecutarComo(
    opciones.rol ?? 'propietario',
    `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel, agregada_en)
     SELECT $1::uuid, $2::uuid, c.dia_semana, c.hora_inicio, c.nivel, $4::timestamptz
       FROM unnest($3::uuid[]) AS x(clase)
       JOIN clases c ON c.academia_id = $1::uuid AND c.id = x.clase`,
    [academiaId, matriculaId, [...claseIds], opciones.agregadaEn ?? null],
    { academiaId },
  );
  if (rowCount !== claseIds.length) {
    throw new Error(`No existen en la academia ${academiaId} todas las clases pedidas: ${claseIds.join(', ')}`);
  }
}

/** `SELECT` del nivel de una clase; `clase` es la expresión SQL de su id. Con un id de ninguna clase (pruebas de llaves), `BASICO`. */
export const sqlNivelDeSesion = (clase: string): string =>
  `coalesce((SELECT cs.nivel FROM public.clases cs WHERE cs.id = ${clase}::uuid), 'BASICO'::nivel_natacion)`;

/**
 * `SELECT` de la hora de la sesión (criterio 6): la de la recuperación de un cierre vigente de esa clase en esa fecha y, si no,
 * la de la clase. `clase` y `fecha` son expresiones SQL. Con un id de ninguna clase (pruebas de llaves), `18:00`.
 */
export const sqlHoraDeSesion = (clase: string, fecha: string): string =>
  `coalesce((SELECT rc.hora_inicio FROM public.recuperaciones_cierre rc WHERE rc.clase_id = ${clase}::uuid AND rc.fecha = ${fecha}::date AND rc.vigente LIMIT 1),
            (SELECT cs.hora_inicio FROM public.clases cs WHERE cs.id = ${clase}::uuid), '18:00'::time)`;

/**
 * Completa `nivel` y `hora_inicio` de una asistencia o falta de grupo que se va a insertar a mano (criterio 6), tomados de su clase.
 * No toca las filas sin matrícula o sin clase (las de una clase particular no las tienen) ni las que ya traen la columna (aunque sea
 * `null`). Una fila de `tipo` `PARTICULAR` con matrícula y clase es, para la base, una de grupo: se completa igual.
 */
export async function conSesionDeSuClase(
  academiaId: string,
  columnas: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { clase_id: clase, matricula_id: matricula, fecha } = columnas;
  if (typeof clase !== 'string' || typeof matricula !== 'string') return columnas;
  if ('nivel' in columnas && 'hora_inicio' in columnas) return columnas;
  const dueño = typeof columnas['academia_id'] === 'string' ? columnas['academia_id'] : academiaId;
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${sqlNivelDeSesion('$1')}::text AS nivel, to_char(${sqlHoraDeSesion('$1', '$2')}, 'HH24:MI') AS hora_inicio`,
    [clase, typeof fecha === 'string' ? fecha : null],
    { academiaId: dueño },
  );
  const sesion = rows[0] as { nivel: string; hora_inicio: string };
  return { ...sesion, ...columnas };
}
