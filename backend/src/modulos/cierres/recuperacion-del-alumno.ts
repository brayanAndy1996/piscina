import { type Fragmento, sql } from '../../infraestructura/prisma';

/**
 * «Esta recuperación de un día de cierre es del alumno» (spec 017b, DT-3 y DT-23; 038a, criterio 13 b, DT-15): la **única** definición, que usan todas las lecturas (marcado y registro posterior, faltas,
 * detalle y conteos de cierres, panel del alumno y agenda). Sin Nest; es una condición para el `WHERE` de quien consulta.
 *
 * 1. La ocurrencia cerrada está incluida en su mensualidad: empieza después de que se creó la matrícula y de que el día y la hora entraron a ella (010c).
 * 2. Si además empezó antes del último cambio de nivel de la fila (`nivel_desde`), la recuperación de su clase de ahora es suya solo si empieza **después** de `nivel_desde` (estricto) y todavía no recuperó ese
 *    cierre: no tiene una asistencia ni una falta de la recuperación de ese mismo cierre con otra clase de ese día y hora. Sin recuperación asignada (`r` sin fila) solo se mira lo segundo.
 */

/** Los alias con que la consulta llama a sus tablas: el horario es la vista `horarios_con_clase` y la recuperación puede no tener fila (`LEFT JOIN`). */
const COLUMNAS_POR_ALIAS = {
  // La consulta principal: `h` (horario), `m` (matrícula), `z` (cierre) y `r` (recuperación).
  principal: {
    academiaId: sql`h.academia_id`,
    diaSemana: sql`h.dia_semana`,
    horaInicio: sql`h.hora_inicio`,
    claseId: sql`h.clase_id`,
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
    diaSemana: sql`mo.dia_semana`,
    horaInicio: sql`mo.hora_inicio`,
    claseId: sql`mo.clase_id`,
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

export function recuperacionEsDelAlumnoSql(alias: AliasDeLaRecuperacion): Fragmento {
  const c = COLUMNAS_POR_ALIAS[alias];
  const ocurrencia = sql`((${c.cierreFecha} + ${c.horaInicio}) AT TIME ZONE 'America/Lima')`;
  return sql`(${ocurrencia} > ${c.creadoEn}
    AND (${c.agregadaEn} IS NULL OR ${ocurrencia} > ${c.agregadaEn})
    AND (${c.nivelDesde} IS NULL OR ${ocurrencia} >= ${c.nivelDesde}
         OR ((${c.recuperacionFecha} IS NULL OR ((${c.recuperacionFecha} + ${c.recuperacionHora}) AT TIME ZONE 'America/Lima') > ${c.nivelDesde})
             AND NOT EXISTS (
                   SELECT 1 FROM recuperaciones_cierre rp
                     JOIN clases cp ON cp.academia_id = rp.academia_id AND cp.id = rp.clase_id
                    WHERE rp.academia_id = ${c.academiaId} AND rp.cierre_id = ${c.cierreId} AND rp.clase_id IS DISTINCT FROM ${c.claseId}
                      AND cp.dia_semana = ${c.diaSemana} AND cp.hora_inicio = ${c.horaInicio}
                      AND (EXISTS (SELECT 1 FROM asistencias sp
                                    WHERE sp.academia_id = rp.academia_id AND sp.alumno_id = ${c.alumnoId} AND sp.clase_id = rp.clase_id AND sp.fecha = rp.fecha
                                      AND sp.tipo = 'RECUPERACION')
                           OR EXISTS (SELECT 1 FROM inasistencias ip
                                       WHERE ip.academia_id = rp.academia_id AND ip.alumno_id = ${c.alumnoId} AND ip.clase_id = rp.clase_id AND ip.fecha = rp.fecha
                                         AND ip.hora_inicio = rp.hora_inicio))))))`;
}
