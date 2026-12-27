import type { RecuperacionAgendada } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { recuperacionEsDelAlumnoSql } from '../cierres';
import { primerDiaDelMes, ultimoDiaDelMes } from '../mensualidades/dominio/ventana';
import { claveDeSesion, clasesPorAsignar } from './dominio/extras';
import type { TipoDeSesionDelDia } from './dominio/agenda';
import { aRecuperacionAgendada, type FilaDeAgendada } from './lectura-agenda';
import type { ExtraDeAuditoria } from './quitar-extras';

/**
 * Las lecturas y escrituras de las clases extra (spec 045a). Todas filtran por la academia de `tx` (y la RLS lo repite en la base); las fechas y horas son de Lima, como texto.
 */

/** Una sesión pendiente o el mes sin ninguna, por matrícula. */
export interface ClasesDelMes {
  readonly matriculaId: string;
  readonly alumnoId: string;
  readonly clasesTotales: number;
  readonly clasesUsadas: number;
  readonly restantes: number;
  readonly enSuHorario: number;
  readonly extras: number;
  readonly porAsignar: number;
  readonly fechaFin: string;
}

interface FilaDeClasesDelMes {
  matricula_id: string;
  alumno_id: string;
  clases_totales: number;
  clases_usadas: number;
  fecha_fin: string;
  en_su_horario: number;
  extras: number;
}

/**
 * La **única** definición de cuántas clases faltan programar (criterio 4): por cada matrícula `VIGENTE` del mes `mes` que cubre hoy (de un alumno o de todos), sus sesiones pendientes de hoy a fin de la
 * matrícula: las de su horario (ocurrencias incluidas), las recuperaciones de cierre suyas y las extras `AGENDADA`; sin las cerradas, las que ya terminaron ni las que ya tienen asistencia suya a esa hora, y
 * sin repetir fecha y hora (una extra a la misma hora que otra sesión no cuenta aparte). Las clases pasadas y las particulares no cuentan. En una sola sentencia.
 * Sirve igual para un alumno y para toda la academia, así que cada tabla se busca por la matrícula o por la lista de ids (`MATERIALIZED`, `LATERAL` y `= ANY (ARRAY(…))`): sin eso, con una academia que las
 * estadísticas de PostgreSQL todavía no conocen, se cruzaban todas las filas entre sí y con 600 alumnos tardaba minutos.
 */
export async function leerClasesDelMes(
  tx: TransaccionAcademia,
  entrada: { mes: { anio: number; mes: number }; ahora: Date; hoy: string; alumnoId: string | null },
): Promise<ClasesDelMes[]> {
  const { mes, ahora, hoy, alumnoId } = entrada;
  const soloElAlumno = alumnoId === null ? vacio : sql`AND alumno_id = ${alumnoId}::uuid`;
  const primeroDelMes = primerDiaDelMes(mes);
  const ultimoDelMes = ultimoDiaDelMes(mes);
  const cerrada = (fecha: ReturnType<typeof sql>, inicio: ReturnType<typeof sql>, fin: ReturnType<typeof sql>) =>
    sql`EXISTS (SELECT 1 FROM cerrados x WHERE x.fecha = ${fecha} AND (x.todo_el_dia OR (x.hora_inicio < ${fin} AND ${inicio} < x.hora_fin)))`;
  const filas = await tx.cliente.$queryRaw<FilaDeClasesDelMes[]>`
    WITH m AS MATERIALIZED (
      SELECT id, alumno_id, clases_totales, clases_usadas, creado_en, fecha_fin
        FROM matriculas
       WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'VIGENTE'::estado_matricula AND anio = ${mes.anio}::smallint AND mes = ${mes.mes}::smallint
         AND fecha_inicio <= ${hoy}::date AND fecha_fin >= ${hoy}::date ${soloElAlumno}
    ), cerrados AS MATERIALIZED (
      SELECT fecha, todo_el_dia, hora_inicio, hora_fin FROM cierres
       WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'VIGENTE'::estado_cierre AND fecha >= ${hoy}::date
    ), asistidas AS MATERIALIZED (
      -- De hoy en adelante (no hay sesiones pendientes anteriores) y solo de esas matrículas: se leen una vez, no una por cada sesión.
      SELECT t.alumno_id, t.fecha, t.hora_inicio FROM asistencias t
       WHERE t.academia_id = ${tx.academiaId}::uuid AND t.fecha BETWEEN ${hoy}::date AND ${ultimoDelMes}::date AND t.tipo <> 'PARTICULAR'::tipo_asistencia
         AND t.alumno_id = ANY (ARRAY(SELECT x.alumno_id FROM m x))
    ), horarios AS MATERIALIZED (
      SELECT academia_id, matricula_id, dia_semana, hora_inicio, nivel, agregada_en, nivel_desde FROM matricula_horarios
       WHERE academia_id = ${tx.academiaId}::uuid AND matricula_id = ANY (ARRAY(SELECT y.id FROM m y))
    ), recups AS MATERIALIZED (
      SELECT academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin FROM recuperaciones_cierre
       WHERE academia_id = ${tx.academiaId}::uuid AND vigente AND fecha >= ${hoy}::date
    ), con_clase AS MATERIALIZED (
      -- La vista horarios_con_clase, solo de esas matrículas y solo si hay alguna recuperación: la clase activa de su nivel, día y hora, vigente en el mes de la matrícula (aquí siempre M). La vista no se usa
      -- porque PostgreSQL la calcula entera y su unión interna no aguanta una academia desconocida.
      SELECT h.academia_id, h.matricula_id, h.hora_inicio, h.agregada_en, h.nivel_desde, c.id AS clase_id
        FROM horarios h
        JOIN clases c ON c.academia_id = h.academia_id AND c.activo AND c.nivel = h.nivel AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio
         AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= ${primeroDelMes}::date) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= ${primeroDelMes}::date)
       WHERE EXISTS (SELECT 1 FROM recups)
    ), por_clase AS MATERIALIZED (
      -- Cada recuperación con las filas del horario de su clase, antes de mirar de quién es: si no, PostgreSQL cruzaba cada recuperación con todas las matrículas y evaluaba la condición millones de veces.
      SELECT x.academia_id, x.matricula_id, x.hora_inicio, x.agregada_en, x.nivel_desde, r.cierre_id, r.fecha AS fecha_de_recuperacion, r.hora_inicio AS inicio_de_recuperacion,
             r.hora_fin AS fin_de_recuperacion
        FROM recups r
        JOIN con_clase x ON x.academia_id = r.academia_id AND x.clase_id = r.clase_id
    ), sesiones AS (
      -- Su horario: cada día de hoy a fin de la matrícula que cae en un día del horario, con la ocurrencia incluida en la mensualidad (010c).
      SELECT h.matricula_id, h.alumno_id, ${hoy}::date + d.n AS fecha, h.hora_inicio, h.hora_inicio + INTERVAL '1 hour' AS hora_fin, false AS es_extra
        FROM (SELECT m.id AS matricula_id, m.alumno_id, m.creado_en, m.fecha_fin, x.dia_semana, x.hora_inicio, x.agregada_en
                FROM horarios x
                JOIN m ON m.id = x.matricula_id
              OFFSET 0) AS h
       CROSS JOIN LATERAL generate_series(0, h.fecha_fin - ${hoy}::date) AS d(n)
       WHERE h.dia_semana = EXTRACT(ISODOW FROM ${hoy}::date + d.n)::int
         AND ((${hoy}::date + d.n + h.hora_inicio) AT TIME ZONE 'America/Lima') > h.creado_en
         AND (h.agregada_en IS NULL OR ((${hoy}::date + d.n + h.hora_inicio) AT TIME ZONE 'America/Lima') > h.agregada_en)
         AND NOT ${cerrada(sql`${hoy}::date + d.n`, sql`h.hora_inicio`, sql`h.hora_inicio + INTERVAL '1 hour'`)}
      UNION ALL
      -- Las recuperaciones de cierre que son suyas (un cierre no cruza una recuperación asignada). h es la fila del horario y r, la recuperación, como los pide recuperacionEsDelAlumnoSql.
      SELECT m.id, m.alumno_id, r.fecha, r.hora_inicio, r.hora_fin, false
        FROM por_clase h
       CROSS JOIN LATERAL (SELECT h.fecha_de_recuperacion AS fecha, h.inicio_de_recuperacion AS hora_inicio, h.fin_de_recuperacion AS hora_fin) AS r
        JOIN cierres z ON z.academia_id = h.academia_id AND z.id = h.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
        JOIN m ON m.id = h.matricula_id AND r.fecha <= m.fecha_fin
       WHERE ${recuperacionEsDelAlumnoSql('principal', sql`con_clase`)}
      UNION ALL
      -- Sus clases extra.
      SELECT m.id, m.alumno_id, a.fecha, c.hora_inicio, c.hora_fin, true
        FROM recuperaciones_agendadas a
        JOIN m ON m.id = a.matricula_id
        JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
       WHERE a.academia_id = ${tx.academiaId}::uuid AND a.matricula_id = ANY (ARRAY(SELECT y.id FROM m y))
         AND a.estado = 'AGENDADA'::estado_recuperacion_agendada AND a.fecha >= ${hoy}::date
         AND NOT ${cerrada(sql`a.fecha`, sql`c.hora_inicio`, sql`c.hora_fin`)}
    ), pendientes AS (
      SELECT s.matricula_id, s.fecha, s.hora_inicio, bool_and(s.es_extra) AS solo_extra
        FROM sesiones s
       WHERE ((s.fecha + s.hora_fin) AT TIME ZONE 'America/Lima') > ${ahora}::timestamptz
         -- NOT IN y no NOT EXISTS: se resuelve con una tabla hash sea cual sea la estimación; ninguna de las tres columnas es nula.
         AND (s.alumno_id, s.fecha, s.hora_inicio) NOT IN (SELECT t.alumno_id, t.fecha, t.hora_inicio FROM asistidas t WHERE t.hora_inicio IS NOT NULL)
       GROUP BY s.matricula_id, s.fecha, s.hora_inicio
    )
    SELECT m.id::text AS matricula_id, m.alumno_id::text AS alumno_id, m.clases_totales::int AS clases_totales, m.clases_usadas::int AS clases_usadas,
           to_char(m.fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
           (count(p.matricula_id) FILTER (WHERE NOT p.solo_extra))::int AS en_su_horario, (count(p.matricula_id) FILTER (WHERE p.solo_extra))::int AS extras
      FROM m
      LEFT JOIN pendientes p ON p.matricula_id = m.id
     GROUP BY m.id, m.alumno_id, m.clases_totales, m.clases_usadas, m.fecha_fin`;
  return filas.map((fila) => {
    const restantes = Math.max(0, fila.clases_totales - fila.clases_usadas);
    return {
      matriculaId: fila.matricula_id,
      alumnoId: fila.alumno_id,
      clasesTotales: fila.clases_totales,
      clasesUsadas: fila.clases_usadas,
      restantes,
      enSuHorario: fila.en_su_horario,
      extras: fila.extras,
      porAsignar: clasesPorAsignar(restantes, fila.en_su_horario + fila.extras),
      fechaFin: fila.fecha_fin,
    };
  });
}

/**
 * Las fechas y horas en las que el alumno ya tiene algo de `desde` a `hasta` (`claveDeSesion`): su horario (matrícula `matriculaId`), las recuperaciones de cierre suyas y sus agendadas `AGENDADA` (las de la
 * 018 y las extras). Es lo que impide una extra a la misma hora (criterio 6), esté terminada, asistida o no.
 */
export async function leerSesionesOcupadas(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; matriculaId: string; desde: string; hasta: string },
): Promise<Map<string, TipoDeSesionDelDia>> {
  const { alumnoId, matriculaId, desde, hasta } = entrada;
  const filas = await tx.cliente.$queryRaw<{ tipo: TipoDeSesionDelDia; fecha: string; hora: string }[]>`
    SELECT s.tipo, to_char(s.fecha, 'YYYY-MM-DD') AS fecha, to_char(s.hora_inicio, 'HH24:MI') AS hora
      FROM (
        SELECT 'NORMAL' AS tipo, ${desde}::date + d.n AS fecha, h.hora_inicio
          FROM generate_series(0, ${hasta}::date - ${desde}::date) AS d(n)
          JOIN matricula_horarios h ON h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid
           AND h.dia_semana = EXTRACT(ISODOW FROM ${desde}::date + d.n)::int
        UNION ALL
        SELECT 'RECUPERACION', r.fecha, r.hora_inicio
          FROM matriculas m
          JOIN horarios_con_clase h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
          JOIN recuperaciones_cierre r ON r.academia_id = h.academia_id AND r.clase_id = h.clase_id AND r.vigente AND r.fecha >= ${desde}::date AND r.fecha <= ${hasta}::date
          JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
         WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = ${matriculaId}::uuid AND ${recuperacionEsDelAlumnoSql('principal')}
        UNION ALL
        SELECT 'AGENDADA', a.fecha, c.hora_inicio
          FROM recuperaciones_agendadas a
          JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.alumno_id = ${alumnoId}::uuid AND a.estado = 'AGENDADA'::estado_recuperacion_agendada
           AND a.fecha >= ${desde}::date AND a.fecha <= ${hasta}::date
      ) AS s`;
  const sesiones = new Map<string, TipoDeSesionDelDia>();
  const orden: Record<TipoDeSesionDelDia, number> = { NORMAL: 0, RECUPERACION: 1, AGENDADA: 2 };
  for (const fila of filas) {
    const clave = claveDeSesion(fila.fecha, fila.hora);
    const previa = sesiones.get(clave);
    if (previa === undefined || orden[fila.tipo] < orden[previa]) sesiones.set(clave, fila.tipo);
  }
  return sesiones;
}

type FilaDeExtra = Pick<
  FilaDeAgendada,
  'id' | 'fecha' | 'estado' | 'asistencia_id' | 'hora_inicio' | 'hora_fin' | 'nivel'
>;

/** Las extras de una matrícula, de todos los estados, por fecha, hora e id, con su estado visible a «ahora». */
export async function leerExtrasDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
  ahora: Date,
): Promise<RecuperacionAgendada[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeExtra[]>`
    SELECT a.id::text AS id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.estado::text AS estado, a.asistencia_id::text AS asistencia_id,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.nivel::text AS nivel
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.matricula_id = ${matriculaId}::uuid
     ORDER BY a.fecha, c.hora_inicio, a.id`;
  return filas.map((fila) => aRecuperacionAgendada(fila, ahora));
}

/** Una agendada leída por su clave de idempotencia, para saber si el pedido es el mismo. */
export interface ExtraPorClave {
  readonly clave: string;
  readonly alumnoId: string;
  readonly claseId: string;
  readonly fecha: string;
  /** `false` en una agendada de la 018. */
  readonly esExtra: boolean;
}

export async function leerAgendadasPorClaves(
  tx: TransaccionAcademia,
  claves: readonly string[],
): Promise<ExtraPorClave[]> {
  return tx.cliente.$queryRaw<ExtraPorClave[]>`
    SELECT a.clave_idempotencia::text AS clave, a.alumno_id::text AS "alumnoId", a.clase_id::text AS "claseId", to_char(a.fecha, 'YYYY-MM-DD') AS fecha,
           (a.matricula_id IS NOT NULL) AS "esExtra"
      FROM recuperaciones_agendadas a
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.clave_idempotencia = ANY(${[...claves]}::uuid[])`;
}

/** Una extra bloqueada para quitarla. */
export interface ExtraBloqueada extends ExtraDeAuditoria {
  readonly matriculaId: string;
  readonly estado: 'AGENDADA' | 'CANCELADA';
  readonly asistida: boolean;
}

/**
 * Las extras del alumno de `ids` con `FOR UPDATE`, por id. Una que no existe, de otro alumno, de otra academia, que no es un UUID o que es una agendada de la 018 (sin matrícula) no aparece: quien llama compara
 * la cantidad y responde el mismo 404.
 */
export async function bloquearExtras(
  tx: TransaccionAcademia,
  alumnoId: string,
  ids: readonly string[],
): Promise<ExtraBloqueada[]> {
  const validos = ids.filter((id) => PATRON_UUID.test(id));
  if (validos.length === 0) return [];
  return tx.cliente.$queryRaw<ExtraBloqueada[]>`
    SELECT a.id::text AS id, a.clase_id::text AS "claseId", to_char(a.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora_inicio, 'HH24:MI') AS "horaInicio",
           a.matricula_id::text AS "matriculaId", a.estado::text AS estado, (a.asistencia_id IS NOT NULL) AS asistida
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.alumno_id = ${alumnoId}::uuid AND a.matricula_id IS NOT NULL AND a.id = ANY(${validos}::uuid[])
     ORDER BY a.id
       FOR UPDATE OF a`;
}

/** Inserta la extra `AGENDADA` de la matrícula y devuelve su id. */
export async function insertarExtra(
  tx: TransaccionAcademia,
  datos: {
    matriculaId: string;
    alumnoId: string;
    claseId: string;
    fecha: string;
    agendadaPor: string;
    ahora: Date;
    clave: string;
  },
): Promise<string> {
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    INSERT INTO recuperaciones_agendadas (id, academia_id, matricula_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
    VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.matriculaId}::uuid, ${datos.alumnoId}::uuid, ${datos.claseId}::uuid, ${datos.fecha}::date,
            'AGENDADA'::estado_recuperacion_agendada, ${datos.agendadaPor}::uuid, ${datos.ahora}::timestamptz, ${datos.clave}::uuid, ${datos.ahora}::timestamptz)
    RETURNING id::text AS id`;
  const fila = filas[0];
  if (!fila) throw new Error('La inserción de la clase extra no devolvió ninguna fila.');
  return fila.id;
}
