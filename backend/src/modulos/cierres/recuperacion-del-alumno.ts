import { type Fragmento, sql } from '../../infraestructura/prisma';

/**
 * «Esta recuperación de un día de cierre es del alumno» (spec 017b, DT-3 y DT-23; 038a, criterio 13 b, DT-15): la **única** definición, que usan todas las lecturas (marcado y registro posterior, faltas,
 * detalle y conteos de cierres, panel del alumno y agenda). Sin Nest; es una condición para el `WHERE` de quien consulta.
 *
 * 1. La ocurrencia cerrada es posterior a la creación de la matrícula y a que el día y la hora entraran a ella (010c).
 * 2. La recuperación empieza después (estricto) de que el día y la hora entraran y del último cambio de nivel de la fila (`nivel_desde`).
 * 3. No tiene ya una asistencia o una falta de la recuperación de ese mismo cierre con una clase que no es de su horario actual: cada cierre se recupera una sola vez.
 *
 * Sin recuperación asignada (`r` sin fila) no se mira la 2.
 */

/** Los alias con que la consulta llama a sus tablas: el horario es la vista `horarios_con_clase` y la recuperación puede no tener fila (`LEFT JOIN`). */
const COLUMNAS_POR_ALIAS = {
  // La consulta principal: `h` (horario), `m` (matrícula), `z` (cierre) y `r` (recuperación).
  principal: {
    academiaId: sql`h.academia_id`,
    matriculaId: sql`h.matricula_id`,
    horaInicio: sql`h.hora_inicio`,
    agregadaEn: sql`h.agregada_en`,
    nivelDesde: sql`h.nivel_desde`,
    creadoEn: sql`m.creado_en`,
    alumnoId: sql`m.alumno_id`,
    cierreId: sql`z.id`,
    cierreFecha: sql`z.fecha`,
    recuperacionFecha: sql`r.fecha`,
    recuperacionHora: sql`r.hora_inicio`,
  },
  // Una subconsulta dentro de otra que ya usa los alias principales: `mo` (horario), `mm` (matrícula), `zo` (cierre) y `ro` (recuperación).
  interior: {
    academiaId: sql`mo.academia_id`,
    matriculaId: sql`mo.matricula_id`,
    horaInicio: sql`mo.hora_inicio`,
    agregadaEn: sql`mo.agregada_en`,
    nivelDesde: sql`mo.nivel_desde`,
    creadoEn: sql`mm.creado_en`,
    alumnoId: sql`mm.alumno_id`,
    cierreId: sql`zo.id`,
    cierreFecha: sql`zo.fecha`,
    recuperacionFecha: sql`ro.fecha`,
    recuperacionHora: sql`ro.hora_inicio`,
  },
} as const satisfies Record<string, Record<string, Fragmento>>;

export type AliasDeLaRecuperacion = keyof typeof COLUMNAS_POR_ALIAS;

/**
 * La condición 1 sola: la ocurrencia cerrada está incluida en su mensualidad. Con ella el panel del alumno decide qué cierres muestra, también cuando la recuperación no es suya.
 */
export function ocurrenciaEsDeSuMensualidadSql(alias: AliasDeLaRecuperacion): Fragmento {
  const c = COLUMNAS_POR_ALIAS[alias];
  return sql`((${c.cierreFecha} + ${c.horaInicio}) AT TIME ZONE 'America/Lima') > GREATEST(${c.creadoEn}, ${c.agregadaEn})`;
}

/**
 * `horariosConClase` es de dónde sale, en la condición 3, «la clase es de su horario actual»: por defecto, la vista. Quien mira a toda una academia pasa sus propios pasos (con las columnas `academia_id`,
 * `matricula_id` y `clase_id`, y **las mismas filas que la vista para las matrículas que consulta**): PostgreSQL calcula la vista entera, y con una academia que las estadísticas no conocen tarda casi un minuto.
 */
export function recuperacionEsDelAlumnoSql(
  alias: AliasDeLaRecuperacion,
  horariosConClase: Fragmento = sql`horarios_con_clase`,
): Fragmento {
  const c = COLUMNAS_POR_ALIAS[alias];
  // `GREATEST` ignora los nulos; sin ninguno de los dos, o sin recuperación, la comparación es nula y `IS NOT FALSE` la deja pasar.
  return sql`(${ocurrenciaEsDeSuMensualidadSql(alias)}
    AND (((${c.recuperacionFecha} + ${c.recuperacionHora}) AT TIME ZONE 'America/Lima') > GREATEST(${c.agregadaEn}, ${c.nivelDesde})) IS NOT FALSE
    AND NOT EXISTS (
          SELECT 1 FROM recuperaciones_cierre rp
           WHERE rp.academia_id = ${c.academiaId} AND rp.cierre_id = ${c.cierreId}
             AND NOT EXISTS (SELECT 1 FROM ${horariosConClase} hp
                              WHERE hp.academia_id = rp.academia_id AND hp.matricula_id = ${c.matriculaId} AND hp.clase_id = rp.clase_id)
             AND (EXISTS (SELECT 1 FROM asistencias sp
                           WHERE sp.academia_id = rp.academia_id AND sp.alumno_id = ${c.alumnoId} AND sp.clase_id = rp.clase_id AND sp.fecha = rp.fecha
                             AND sp.tipo = 'RECUPERACION')
                  OR EXISTS (SELECT 1 FROM inasistencias ip
                              WHERE ip.academia_id = rp.academia_id AND ip.alumno_id = ${c.alumnoId} AND ip.clase_id = rp.clase_id AND ip.fecha = rp.fecha
                                AND ip.hora_inicio = rp.hora_inicio))))`;
}
