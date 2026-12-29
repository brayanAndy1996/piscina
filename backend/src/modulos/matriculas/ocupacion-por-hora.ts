import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';
import { sumarDias } from '../cierres/dominio/calendario';
import { recuperacionEsDelAlumnoSql } from '../cierres/recuperacion-del-alumno';
import { claseVigenteElDiaSql } from '../clases/vigencia';
import { cupoLibre } from '../mensualidades/dominio/cupo';
import { indiceDeMes, mesDeIndice } from '../mensualidades/dominio/meses';
import { mesSiguiente, primerDiaDelMes, textoDelMes, type MesDeCalendario } from '../mensualidades/dominio/ventana';
import { ocupaCupo } from './ocupacion';

/**
 * La ocupación por **día y hora** (spec 038b, criterios 21, 22 y 35 a 39; 039c, criterios 31 a 35, 37 y 44; D-43 puntos 6 y 9, D-06, P-1). El cupo es de toda la piscina en esa hora: cuentan las
 * matrículas de cualquier nivel y plan, tengan o no clase, y los «extras» de cada día:
 *
 * - las recuperaciones agendadas `AGENDADA` de ese día (018b) y las asistencias `FUERA_HORARIO` (020) y `SIN_PAGO` (043b) de ese día, de clases o sesiones que empiezan a esa hora; la `SIN_PAGO` de quien ya ocupa esa
 *   fecha y hora con su matrícula no se repite, y en la renovación o el cambio de un alumno tampoco cuentan las suyas (se le mide como la matrícula que va a tener);
 * - por cada recuperación de cierre vigente de ese día a esa hora, los afectados de su clase (017b, P-1, 30 b). Su única definición está en `extrasSql`, y la usan todas las vías y lecturas.
 *
 * Un alumno cuenta una sola vez por fecha y hora (criterio 30 b).
 *
 * Las clases particulares no cuentan. La ocupación de (día d, hora h) en el mes X es el número de matrículas que ocupan de X con ese día y hora, más el mayor número de extras de un mismo día de X que cae
 * en d, desde hoy de Lima. Sin Nest y sin bloquear: quien escribe ya llamó a `bloquearHorasParaCupo`, en una sola llamada (una fila por hora vale para todos los meses).
 *
 * Matrículas, reservas y extras de **todos los meses pedidos** se leen en **una sola sentencia** (`leerLugares`, criterio 30 b de 038 y 35 de 039): quien pasa de una cuenta a otra en ese instante (se
 * rechaza su pago, renueva) no queda fuera de todas. Las reservas de un mes futuro son los titulares de ese mes (`titularesDelMesSql`) que no tienen una matrícula de ese mes que ocupe.
 */

/** Un día (1 lunes a 6 sábado) y una hora de inicio `HH:MM`. */
export interface DiaYHoraDeCupo {
  readonly diaSemana: number;
  readonly horaInicio: string;
}

export const claveDeDiaYHora = (diaSemana: number, horaInicio: string): string => `${diaSemana}@${horaInicio}`;

/** Lo que ocupa un día y una hora: matrículas pagadas (`VIGENTE`), reservadas (`RESERVADA` que ocupa) y los extras del día con más. */
export interface OcupacionDeDiaYHora {
  readonly pagados: number;
  readonly reservados: number;
  readonly extras: number;
  /** Los extras del día con más sin contar las recuperaciones de cierre: lo que le ocupa a un titular que renueva su propio día y hora (criterio 30 b). */
  readonly extrasSinCierres: number;
  /** Los titulares de prioridad del día y la hora (D-06), que no son ocupación; 0 si el mes no es posterior a M. */
  readonly reservas: number;
}

export const ocupadosDe = (ocupacion: OcupacionDeDiaYHora | undefined): number =>
  ocupacion === undefined ? 0 : ocupacion.pagados + ocupacion.reservados + ocupacion.extras;

/** La ocupación que cuenta contra un titular que **renueva** su propio día y hora (criterio 30 b): sin los afectados de las recuperaciones de cierre, con todo lo demás. */
export const ocupadosSinCierresDe = (ocupacion: OcupacionDeDiaYHora | undefined): number =>
  ocupacion === undefined ? 0 : ocupacion.pagados + ocupacion.reservados + ocupacion.extrasSinCierres;

type Mes = MesDeCalendario;

/** Restringe `columna` a las horas dadas; `null` (todas las horas) no restringe nada. */
function enLasHoras(columna: Fragmento, horas: readonly string[] | null): Fragmento {
  return horas === null ? vacio : sql`AND ${columna} = ANY(${[...horas]}::time(0)[])`;
}

/** Los extras de un día concreto a una hora. */
export interface ExtrasDeUnDia {
  readonly fecha: string;
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly extras: number;
  /** Los de ese día que no son de una recuperación de cierre. */
  readonly extrasSinCierres: number;
}

/** La recuperación de cierre que se quiere asignar, medida como si ya estuviera en su destino (criterio 30). */
export interface RecuperacionSimulada {
  readonly cierreId: string;
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
}

export interface CambioDeRecuperacion {
  /** La recuperación que se está cambiando: sus afectados no cuentan. */
  readonly excluirRecuperacionId?: string | null;
  readonly simulada?: RecuperacionSimulada | null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// La prioridad (spec 039c, «Definiciones», DT-6 y DT-15)
// ---------------------------------------------------------------------------------------------------------------------------------

/** El índice de mes (`anio * 12 + mes − 1`) de una fecha de la consulta. */
const indiceDeFechaSql = (fecha: Fragmento): Fragmento =>
  sql`(EXTRACT(YEAR FROM ${fecha})::int * 12 + EXTRACT(MONTH FROM ${fecha})::int - 1)`;

/** El día 1 del mes de índice `indice`. */
const primerDiaDelIndiceSql = (indice: Fragmento): Fragmento => sql`make_date(${indice} / 12, ${indice} % 12 + 1, 1)`;

/** La subconsulta de una columna `indice` con estos meses. */
const mesesSql = (indices: readonly number[]): Fragmento =>
  sql`SELECT u AS indice FROM unnest(${[...indices]}::int[]) AS u`;

/**
 * La **única** definición de titular de prioridad (039c, «Definiciones»; D-06, P5, P-1, P-2 y P-4): las filas `(alumno_id, base_id, indice, ocupado)` de quienes son titulares en los meses de `meses` (una subconsulta de
 * una columna `indice`, todos posteriores a M). La base de un alumno para el mes X es su última matrícula `VIGENTE` anterior a X, y solo si además tiene M `VIGENTE`; es titular en X si no es `CLIENTE`, el plan de
 * la base es elegible en X (para M+1 el plan no se mira; desde M+2, activo y vigente el día 1 de X) y no se le liberó después de crearse la base un mes posterior a la base y no posterior a X (la marca sale del
 * mismo reloj que `creado_en`; a igual instante cuenta como posterior). El horario por el que lo es, el de la base; `ocupado` dice si ya tiene una matrícula de ese mes que ocupa (entonces no es reserva). No se guardan: se calculan en cada lectura (el día 1 quien no pagó el mes que empieza deja de
 * serlo en todos). Con `alumnoId`, solo las de ese alumno.
 */
export function titularesDelMesSql(
  tx: TransaccionAcademia,
  meses: Fragmento,
  ahora: Date,
  alumnoId: string | null = null,
): Fragmento {
  const enCurso = anioYMesEnLima(ahora);
  const indiceEnCurso = indiceDeMes(enCurso);
  const soloElAlumno = alumnoId === null ? vacio : sql`AND m.alumno_id = ${alumnoId}::uuid`;
  // Todo sale de una pasada por las matrículas desde M: de paso, los meses que cada alumno ya ocupa. La búsqueda del plan va con `LATERAL … OFFSET 0` porque, sin estadísticas en la base (recién cargada o
  // restaurada), PostgreSQL estima una fila en todo y cruzaría las tablas enteras. Las liberaciones, que son pocas, van como una tabla aparte (un anti-join): como subconsulta por fila, el costo estimado pasaba del
  // umbral de JIT y compilar tardaba más que la consulta.
  return sql`
    SELECT b.alumno_id, b.matricula_id AS base_id, x.indice, (x.indice = ANY(b.ocupados)) AS ocupado
      FROM (SELECT q.*, lead(q.indice) OVER (PARTITION BY q.alumno_id ORDER BY q.indice) AS hasta,
                   bool_or(q.indice = ${indiceEnCurso}::int) OVER (PARTITION BY q.alumno_id) AS con_actual
              FROM (SELECT m.alumno_id, m.id AS matricula_id, m.plan_id, m.creado_en, m.estado, (m.anio::int * 12 + m.mes::int - 1) AS indice,
                           array_agg(m.anio::int * 12 + m.mes::int - 1) FILTER (WHERE ${ocupaCupo(ahora)}) OVER (PARTITION BY m.alumno_id) AS ocupados
                      FROM matriculas m
                     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.estado IN ('VIGENTE'::estado_matricula, 'RESERVADA'::estado_matricula)
                       AND (m.anio, m.mes) >= (${enCurso.anio}::smallint, ${enCurso.mes}::smallint) ${soloElAlumno}
                       AND EXISTS (SELECT 1 FROM (${meses}) AS hay)) AS q
             WHERE q.estado = 'VIGENTE'::estado_matricula) AS b
      JOIN (${meses}) AS x ON x.indice > b.indice AND (b.hasta IS NULL OR x.indice <= b.hasta)
      LEFT JOIN (SELECT l.alumno_id, (l.anio::int * 12 + l.mes::int - 1) AS indice, l.liberada_en
                   FROM matriculas l
                  WHERE l.academia_id = ${tx.academiaId}::uuid AND l.liberada_en IS NOT NULL OFFSET 0) AS libre
        ON libre.alumno_id = b.alumno_id AND libre.indice > b.indice AND libre.indice <= x.indice AND libre.liberada_en >= b.creado_en
     CROSS JOIN LATERAL (SELECT 1 AS es FROM planes pl
                          WHERE pl.academia_id = ${tx.academiaId}::uuid AND pl.id = b.plan_id
                            AND (x.indice = ${indiceEnCurso + 1}::int
                                 OR (pl.activo
                                     AND (pl.vigencia_inicio IS NULL OR pl.vigencia_inicio <= ${primerDiaDelIndiceSql(sql`x.indice`)})
                                     AND (pl.vigencia_fin IS NULL OR pl.vigencia_fin >= ${primerDiaDelIndiceSql(sql`x.indice`)})))
                          OFFSET 0) AS plan_elegible
     WHERE b.con_actual AND libre.alumno_id IS NULL
       -- Los CLIENTE, contra una tabla hash: se leen una vez, elija PostgreSQL el índice que elija.
       AND b.alumno_id NOT IN (SELECT a.id FROM alumnos a WHERE a.academia_id = ${tx.academiaId}::uuid AND a.estado = 'CLIENTE'::estado_alumno)`;
}

/** Los titulares de cada mes de `meses` que todavía no tienen una matrícula de ese mes que ocupe cupo: sus reservas. */
function reservasSql(tx: TransaccionAcademia, meses: Fragmento, ahora: Date): Fragmento {
  return sql`SELECT t.alumno_id, t.base_id, t.indice FROM (${titularesDelMesSql(tx, meses, ahora)}) AS t WHERE NOT t.ocupado`;
}

/**
 * Los días y horas en los que `alumnoId` es titular en cada uno de los `meses` posteriores a M (las claves de los demás no aparecen). Sin bloquear.
 */
export async function leerTitularidadDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  meses: readonly Mes[],
  ahora: Date,
): Promise<Map<number, Set<string>>> {
  const enCurso = indiceDeMes(anioYMesEnLima(ahora));
  const indices = meses.map(indiceDeMes).filter((indice) => indice > enCurso);
  const salida = new Map<number, Set<string>>(meses.map((mes) => [indiceDeMes(mes), new Set<string>()]));
  if (indices.length === 0) return salida;
  const filas = await tx.cliente.$queryRaw<{ indice: number; dia: number; hora: string }[]>`
    SELECT t.indice::int AS indice, h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora
      FROM (${titularesDelMesSql(tx, mesesSql(indices), ahora, alumnoId)}) AS t
      JOIN matricula_horarios h ON h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = t.base_id`;
  for (const fila of filas) salida.get(fila.indice)?.add(claveDeDiaYHora(fila.dia, fila.hora));
  return salida;
}

/**
 * Los extras entre `desde` (incluida) y `hasta` (excluida; `null` = sin tope), una fila `(fecha, hora_inicio, alumno_id, de_cierre)` por cada lugar que un alumno toma fuera de su horario. Lee la tabla común
 * `reservas` de `leerLugares` (los titulares sin matrícula de cada mes).
 *
 * **Los afectados de una recuperación de cierre** (criterios 30 y 30 b de 038 y 44 de 039; la única definición) son:
 *
 * - los de la clase cerrada con matrícula del mes del cierre que ocupa cupo, si la recuperación es suya (`recuperacionEsDelAlumnoSql`);
 * - y, si el cierre es de un mes posterior a M (aún no empieza) y la clase sigue activa y vigente ese mes, los titulares de ese mes que todavía no tienen su matrícula, con su día y hora en el horario y cuyo
 *   nivel actual (`alumnos.nivel`) es el de la clase.
 *
 * No se repite a quien ya cuenta en esa fecha y hora por su matrícula o, en los `mesesConReserva`, por su reserva de ese mes. Las fechas son `AAAA-MM-DD` de Lima: ni la zona del proceso ni la de la base
 * intervienen.
 */
function extrasSql(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  desde: string,
  hasta: string | null,
  ahora: Date,
  opciones: CambioDeRecuperacion & {
    readonly mesesConReserva: readonly number[];
    readonly sinPagoDeAlumno?: string | null;
  },
): Fragmento {
  const { excluirRecuperacionId = null, simulada = null, mesesConReserva, sinPagoDeAlumno = null } = opciones;
  const indiceEnCurso = indiceDeMes(anioYMesEnLima(ahora));
  const enElRango = (fecha: Fragmento): Fragmento =>
    sql`${fecha} >= ${desde}::date AND (${hasta}::date IS NULL OR ${fecha} < ${hasta}::date)`;
  // Quien ya tiene apartado ese día y hora en su mes como reserva no se repite como extra. `NOT IN` contra una tabla hash: el costo no depende de las estadísticas.
  const sinRepetirReserva =
    mesesConReserva.length === 0
      ? vacio
      : sql`AND (e.alumno_id, ${indiceDeFechaSql(sql`e.destino_fecha`)}, EXTRACT(ISODOW FROM e.destino_fecha)::int, e.destino_hora) NOT IN (
             SELECT rh.alumno_id, rh.indice, rh.dia_semana::int, rh.hora_inicio FROM reservas_horario rh WHERE rh.indice = ANY(${[...mesesConReserva]}::int[]))`;
  return sql`
    WITH rec AS (
      -- destino_fecha y destino_hora son cuando se recupera; fecha y hora_inicio, lo guardado, que mira recuperacionEsDelAlumnoSql (la simulada no tiene nada guardado).
      SELECT r.cierre_id, r.clase_id, r.fecha AS destino_fecha, r.hora_inicio AS destino_hora, r.fecha, r.hora_inicio
        FROM recuperaciones_cierre r
       WHERE r.academia_id = ${tx.academiaId}::uuid AND r.vigente AND (${excluirRecuperacionId}::uuid IS NULL OR r.id <> ${excluirRecuperacionId}::uuid)
      UNION ALL
      SELECT ${simulada?.cierreId ?? null}::uuid, ${simulada?.claseId ?? null}::uuid, ${simulada?.fecha ?? null}::date, ${simulada?.horaInicio ?? null}::time(0), NULL::date, NULL::time(0)
       WHERE ${simulada !== null}::boolean
    ), afectados AS (
      SELECT r.destino_fecha, r.destino_hora, m.alumno_id
        FROM rec r
        JOIN cierres z ON z.academia_id = ${tx.academiaId}::uuid AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
        JOIN horarios_con_clase h ON h.academia_id = z.academia_id AND h.clase_id = r.clase_id
        JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
          AND m.anio = EXTRACT(YEAR FROM z.fecha)::int AND m.mes = EXTRACT(MONTH FROM z.fecha)::int
       -- Sin recuperaciones (lo normal) no se cruza nada, elija PostgreSQL el plan que elija.
       WHERE EXISTS (SELECT 1 FROM rec) AND ${enElRango(sql`r.destino_fecha`)} ${enLasHoras(sql`r.destino_hora`, horas)} AND ${ocupaCupo(ahora)}
         AND ${recuperacionEsDelAlumnoSql('principal')}
      UNION ALL
      SELECT r.destino_fecha, r.destino_hora, t.alumno_id
        FROM rec r
        JOIN cierres z ON z.academia_id = ${tx.academiaId}::uuid AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
          AND ${indiceDeFechaSql(sql`z.fecha`)} > ${indiceEnCurso}::int
        JOIN clases c ON c.academia_id = z.academia_id AND c.id = r.clase_id
          AND ${claseVigenteElDiaSql(primerDiaDelIndiceSql(indiceDeFechaSql(sql`z.fecha`)))}
        JOIN reservas_horario t ON t.indice = ${indiceDeFechaSql(sql`z.fecha`)} AND t.dia_semana = c.dia_semana AND t.hora_inicio = c.hora_inicio
        JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = t.alumno_id AND a.nivel = c.nivel
       WHERE EXISTS (SELECT 1 FROM rec) AND ${enElRango(sql`r.destino_fecha`)} ${enLasHoras(sql`r.destino_hora`, horas)}
    )
    SELECT e.destino_fecha AS fecha, e.destino_hora AS hora_inicio, e.alumno_id, true AS de_cierre
      FROM afectados e
     WHERE (SELECT true FROM matriculas m
              JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
             WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = e.alumno_id AND ${ocupaCupo(ahora)}
               AND m.anio = EXTRACT(YEAR FROM e.destino_fecha)::int AND m.mes = EXTRACT(MONTH FROM e.destino_fecha)::int
               AND h.dia_semana = EXTRACT(ISODOW FROM e.destino_fecha)::int AND h.hora_inicio = e.destino_hora
             LIMIT 1) IS NULL
       ${sinRepetirReserva}
    UNION ALL
    SELECT ag.fecha, c.hora_inicio, ag.alumno_id, false
      FROM recuperaciones_agendadas ag
      JOIN clases c ON c.academia_id = ag.academia_id AND c.id = ag.clase_id
     WHERE ag.academia_id = ${tx.academiaId}::uuid AND ag.estado = 'AGENDADA'::estado_recuperacion_agendada
       AND ${enElRango(sql`ag.fecha`)} ${enLasHoras(sql`c.hora_inicio`, horas)}
    UNION ALL
    SELECT s.fecha, s.hora_inicio, s.alumno_id, false
      FROM asistencias s
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.tipo IN ('FUERA_HORARIO'::tipo_asistencia, 'SIN_PAGO'::tipo_asistencia)
       AND ${enElRango(sql`s.fecha`)} ${enLasHoras(sql`s.hora_inicio`, horas)}
       AND CASE WHEN s.tipo = 'SIN_PAGO'::tipo_asistencia THEN
             s.alumno_id IS DISTINCT FROM ${sinPagoDeAlumno}::uuid
             AND (SELECT true FROM matriculas m
                    JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
                   WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = s.alumno_id AND ${ocupaCupo(ahora)}
                     AND m.anio = EXTRACT(YEAR FROM s.fecha)::int AND m.mes = EXTRACT(MONTH FROM s.fecha)::int
                     AND h.dia_semana = EXTRACT(ISODOW FROM s.fecha)::int AND h.hora_inicio = s.hora_inicio
                   LIMIT 1) IS NULL
           ELSE true END`;
}

interface PedidoDeLugares extends CambioDeRecuperacion {
  /** `null` = todas las horas. */
  readonly horas: readonly string[] | null;
  /** Qué matrículas (`m`) se cuentan. */
  readonly meses: Fragmento;
  /** Los extras, de `desde` (incluida) a `hasta` (excluida; `null` = sin tope). */
  readonly desde: string;
  readonly hasta: string | null;
  /** Los meses (índices, posteriores a M) de los que se cuentan las reservas de prioridad (y un afectado que además es reserva de esa hora no se repite como extra). */
  readonly mesesConReserva: readonly number[];
  /** Pide también, para estos meses (índices), los días y horas que reciben, entre `desde` y `hasta`, la recuperación de un cierre de ese mes. */
  readonly cierresDeLosMeses?: readonly number[];
  /** Las asistencias sin pago de este alumno no cuentan: es quien renueva o cambia su horario (043b, criterio 27). */
  readonly sinPagoDeAlumno?: string | null;
}

interface Lugares {
  readonly matriculas: readonly { mes: string; clave: string; hora: string; pagados: number; reservados: number }[];
  /** `AAAA-MM|día@HH:MM` → reservas. */
  readonly reservas: ReadonlyMap<string, number>;
  readonly extras: readonly ExtrasDeUnDia[];
  /** `AAAA-MM|día@HH:MM`. */
  readonly conRecuperacionDeCierre: ReadonlySet<string>;
}

/** La única lectura de la ocupación: matrículas, reservas, extras y horas que reciben una recuperación, en **una sola sentencia** (la misma foto de la base para todo). */
async function leerLugares(tx: TransaccionAcademia, pedido: PedidoDeLugares, ahora: Date): Promise<Lugares> {
  const { horas, desde, hasta, mesesConReserva, cierresDeLosMeses = [], simulada = null } = pedido;
  const indiceEnCurso = indiceDeMes(anioYMesEnLima(ahora));
  // Los meses de los que hacen falta las reservas: los pedidos y, para los afectados de un cierre futuro, los meses de los cierres con recuperación (y el de la simulada).
  const mesesDeLasReservas = sql`
    SELECT u AS indice FROM unnest(${[...mesesConReserva]}::int[]) AS u
    UNION
    SELECT ${indiceDeFechaSql(sql`z.fecha`)} AS indice
      FROM cierres z
     WHERE z.academia_id = ${tx.academiaId}::uuid AND z.estado = 'VIGENTE'::estado_cierre AND ${indiceDeFechaSql(sql`z.fecha`)} > ${indiceEnCurso}::int
       AND (z.id = ${simulada?.cierreId ?? null}::uuid
            OR EXISTS (SELECT 1 FROM recuperaciones_cierre r WHERE r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.vigente
                          AND r.fecha >= ${desde}::date AND (${hasta}::date IS NULL OR r.fecha < ${hasta}::date)))`;
  const filas = await tx.cliente.$queryRaw<
    { tipo: 'M' | 'R' | 'E' | 'C'; fecha: string | null; dia: number; hora: string; n: number; otro: number }[]
  >`
    WITH meses_de_reservas AS MATERIALIZED (${mesesDeLasReservas}),
    reservas AS MATERIALIZED (${reservasSql(tx, sql`SELECT indice FROM meses_de_reservas`, ahora)}),
    -- El horario se une una vez por matrícula base (no una por cada mes en que se reserva) y después se abre por mes. Se une por hash, como las matrículas de abajo; sin reservas, los horarios no se leen.
    reservas_horario AS MATERIALIZED (
      SELECT t.alumno_id, i.indice, t.dia_semana, t.hora_inicio
        FROM (SELECT r.alumno_id, r.indices, h.dia_semana, h.hora_inicio
                FROM (SELECT alumno_id, base_id, array_agg(indice) AS indices FROM reservas GROUP BY alumno_id, base_id) AS r
                FULL JOIN (SELECT ho.matricula_id, ho.dia_semana, ho.hora_inicio FROM matricula_horarios ho
                            WHERE ho.academia_id = ${tx.academiaId}::uuid AND EXISTS (SELECT 1 FROM reservas)) AS h
                  ON h.matricula_id = r.base_id
              OFFSET 0) AS t
       CROSS JOIN LATERAL unnest(t.indices) AS i(indice)
       WHERE t.alumno_id IS NOT NULL AND t.dia_semana IS NOT NULL)
    -- Las matrículas y los horarios se leen una vez cada uno y se unen por hash (FULL JOIN dentro de OFFSET 0 no admite otra forma de unir). Con estadísticas que no conocen todavía a la academia (recién cargada o
    -- restaurada), PostgreSQL estima una fila en todo: cruzaba las tablas enteras o buscaba «por llave» con un índice que solo filtra por academia, y con 1 500 alumnos tardaba más de un minuto.
    SELECT 'M' AS tipo, t.anio::text || '-' || lpad(t.mes::text, 2, '0') AS fecha, t.dia_semana::int AS dia, to_char(t.hora_inicio, 'HH24:MI') AS hora,
           (count(*) FILTER (WHERE t.estado = 'VIGENTE'::estado_matricula))::int AS n, (count(*) FILTER (WHERE t.estado = 'RESERVADA'::estado_matricula))::int AS otro
      FROM (SELECT m.id, m.anio, m.mes, m.estado, h.matricula_id, h.dia_semana, h.hora_inicio
              FROM (SELECT m.id, m.anio, m.mes, m.estado FROM matriculas m
                     WHERE m.academia_id = ${tx.academiaId}::uuid AND ${pedido.meses} AND ${ocupaCupo(ahora)} OFFSET 0) AS m
              FULL JOIN (SELECT ho.matricula_id, ho.dia_semana, ho.hora_inicio FROM matricula_horarios ho
                          WHERE ho.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`ho.hora_inicio`, horas)}) AS h
                ON h.matricula_id = m.id
            OFFSET 0) AS t
     WHERE t.id IS NOT NULL AND t.matricula_id IS NOT NULL
     GROUP BY t.anio, t.mes, t.dia_semana, t.hora_inicio
    UNION ALL
    -- Cada alumno tiene una sola base por mes y un día y hora por fila: contar filas es contar alumnos, sin ordenar.
    SELECT 'R', to_char(${primerDiaDelIndiceSql(sql`r.indice`)}, 'YYYY-MM'), r.dia_semana::int, to_char(r.hora_inicio, 'HH24:MI'), count(*)::int, 0
      FROM reservas_horario r
     WHERE r.indice = ANY(${[...mesesConReserva]}::int[]) ${enLasHoras(sql`r.hora_inicio`, horas)}
     GROUP BY r.indice, r.dia_semana, r.hora_inicio
    UNION ALL
    SELECT 'E', to_char(x.fecha, 'YYYY-MM-DD'), EXTRACT(ISODOW FROM x.fecha)::int, to_char(x.hora_inicio, 'HH24:MI'),
           count(DISTINCT x.alumno_id)::int, (count(DISTINCT x.alumno_id) FILTER (WHERE NOT x.de_cierre))::int
      FROM (${extrasSql(tx, horas, desde, hasta, ahora, pedido)}) AS x
     GROUP BY x.fecha, x.hora_inicio
    UNION ALL
    SELECT 'C', to_char(r.fecha, 'YYYY-MM'), EXTRACT(ISODOW FROM r.fecha)::int, to_char(r.hora_inicio, 'HH24:MI'), 0, 0
      FROM recuperaciones_cierre r
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
     WHERE ${cierresDeLosMeses.length > 0}::boolean AND r.academia_id = ${tx.academiaId}::uuid AND r.vigente ${enLasHoras(sql`r.hora_inicio`, horas)}
       AND r.fecha >= ${desde}::date AND (${hasta}::date IS NULL OR r.fecha < ${hasta}::date)
       AND ${indiceDeFechaSql(sql`z.fecha`)} = ${indiceDeFechaSql(sql`r.fecha`)} AND ${indiceDeFechaSql(sql`z.fecha`)} = ANY(${[...cierresDeLosMeses]}::int[])
     GROUP BY to_char(r.fecha, 'YYYY-MM'), EXTRACT(ISODOW FROM r.fecha), r.hora_inicio`;

  const matriculas: { mes: string; clave: string; hora: string; pagados: number; reservados: number }[] = [];
  const reservas = new Map<string, number>();
  const extras: ExtrasDeUnDia[] = [];
  const conRecuperacionDeCierre = new Set<string>();
  for (const fila of filas) {
    const clave = claveDeDiaYHora(fila.dia, fila.hora);
    if (fila.tipo === 'M') {
      matriculas.push({ mes: fila.fecha ?? '', clave, hora: fila.hora, pagados: fila.n, reservados: fila.otro });
    } else if (fila.tipo === 'R') {
      reservas.set(`${fila.fecha}|${clave}`, fila.n);
    } else if (fila.tipo === 'C') {
      conRecuperacionDeCierre.add(`${fila.fecha}|${clave}`);
    } else {
      extras.push({
        fecha: fila.fecha ?? '',
        diaSemana: fila.dia,
        horaInicio: fila.hora,
        extras: fila.n,
        extrasSinCierres: fila.otro,
      });
    }
  }
  return { matriculas, reservas, extras, conRecuperacionDeCierre };
}

/** Las matrículas de estos meses (comparando el par, para usar el índice). */
function deLosMesesSql(meses: readonly Mes[]): Fragmento {
  const anios = meses.map((mes) => mes.anio);
  const numeros = meses.map((mes) => mes.mes);
  return sql`(m.anio, m.mes) IN (SELECT u.anio, u.mes FROM unnest(${anios}::smallint[], ${numeros}::smallint[]) AS u(anio, mes))`;
}

export interface OcupacionDeUnMes {
  /** La ocupación y las reservas de cada día y hora (`día@HH:MM`). */
  readonly ocupacion: ReadonlyMap<string, OcupacionDeDiaYHora>;
  /** Con `conCierresDelMes`: los días y horas que reciben, en ese mes y desde hoy, la recuperación de un cierre de ese mes (criterio 30 b). */
  readonly conRecuperacionDeCierre: ReadonlySet<string>;
}

/**
 * La ocupación de cada (día, hora) de cada uno de los `meses` (la clave es `AAAA-MM`): matrículas más el mayor número de extras de un mismo día de ese mes que cae en ese día de la semana, desde hoy de Lima; y,
 * en los meses posteriores a M, sus reservas. Todo en **una sola sentencia**. `horas` `null` = todas.
 */
export async function leerOcupacionDeMeses(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  meses: readonly Mes[],
  ahora: Date,
  opciones: { readonly conCierresDelMes?: boolean; readonly sinPagoDeAlumno?: string } = {},
): Promise<Map<string, OcupacionDeUnMes>> {
  if (meses.length === 0) return new Map();
  const hoy = hoyEnLima(ahora);
  const indiceEnCurso = indiceDeMes(anioYMesEnLima(ahora));
  const indices = meses.map(indiceDeMes);
  const primero = mesDeIndice(Math.min(...indices));
  const ultimo = mesDeIndice(Math.max(...indices));
  const inicio = primerDiaDelMes(primero);
  const lugares = await leerLugares(
    tx,
    {
      horas,
      meses: deLosMesesSql(meses),
      desde: hoy > inicio ? hoy : inicio,
      hasta: primerDiaDelMes(mesSiguiente(ultimo)),
      mesesConReserva: indices.filter((indice) => indice > indiceEnCurso),
      cierresDeLosMeses: opciones.conCierresDelMes === true ? indices : [],
      sinPagoDeAlumno: opciones.sinPagoDeAlumno ?? null,
    },
    ahora,
  );
  return new Map(meses.map((mes) => [textoDelMes(mes), ocupacionDelMes(lugares, textoDelMes(mes))]));
}

/** Junta las matrículas, los extras y las reservas de un mes de lo leído. */
function ocupacionDelMes(lugares: Lugares, mes: string): OcupacionDeUnMes {
  const mayores = new Map<string, number>();
  const mayoresSinCierres = new Map<string, number>();
  for (const fila of lugares.extras) {
    if (!fila.fecha.startsWith(mes)) continue;
    const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
    mayores.set(clave, Math.max(mayores.get(clave) ?? 0, fila.extras));
    mayoresSinCierres.set(clave, Math.max(mayoresSinCierres.get(clave) ?? 0, fila.extrasSinCierres));
  }
  const matriculas = new Map(lugares.matriculas.filter((fila) => fila.mes === mes).map((fila) => [fila.clave, fila]));
  const reservas = new Map<string, number>();
  const conRecuperacionDeCierre = new Set<string>();
  const prefijo = `${mes}|`;
  for (const [llave, n] of lugares.reservas)
    if (llave.startsWith(prefijo)) reservas.set(llave.slice(prefijo.length), n);
  for (const llave of lugares.conRecuperacionDeCierre) {
    if (llave.startsWith(prefijo)) conRecuperacionDeCierre.add(llave.slice(prefijo.length));
  }
  const ocupacion = new Map<string, OcupacionDeDiaYHora>();
  for (const clave of new Set([...matriculas.keys(), ...mayores.keys(), ...reservas.keys()])) {
    ocupacion.set(clave, {
      pagados: matriculas.get(clave)?.pagados ?? 0,
      reservados: matriculas.get(clave)?.reservados ?? 0,
      extras: mayores.get(clave) ?? 0,
      extrasSinCierres: mayoresSinCierres.get(clave) ?? 0,
      reservas: reservas.get(clave) ?? 0,
    });
  }
  return { ocupacion, conRecuperacionDeCierre };
}

/** `leerOcupacionDeMeses` de un solo mes. */
export async function leerOcupacionDeUnMes(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  mes: Mes,
  ahora: Date,
  opciones: { readonly conCierresDelMes?: boolean } = {},
): Promise<OcupacionDeUnMes> {
  const leido = (await leerOcupacionDeMeses(tx, horas, [mes], ahora, opciones)).get(textoDelMes(mes));
  return leido ?? { ocupacion: new Map(), conRecuperacionDeCierre: new Set() };
}

/** Lo que ocupa cada hora un día concreto. */
export interface LugaresDelDia {
  readonly matriculas: number;
  readonly extras: number;
  /** Las reservas de prioridad de ese día de la semana y esa hora; 0 si el día no es de un mes posterior a M. */
  readonly reservas: number;
}

/**
 * La ocupación del día `fecha` a cada una de las `horas` (definición «Ocupación del día D a la hora h»): las matrículas que ocupan del mes de `fecha` con (su día de la semana, la hora), los extras de ese día
 * y, si `fecha` es de un mes posterior a M, las reservas de prioridad. En una sola sentencia.
 */
export async function leerOcupacionDelDia(
  tx: TransaccionAcademia,
  horas: readonly string[],
  fecha: string,
  ahora: Date,
  cambio: CambioDeRecuperacion = {},
): Promise<Map<string, LugaresDelDia>> {
  const [anio = 0, mes = 0] = fecha.split('-').map(Number);
  const dia = diaIsoEnLima(fecha);
  const delMes = { anio, mes };
  const esFuturo = indiceDeMes(delMes) > indiceDeMes(anioYMesEnLima(ahora));
  const lugares = await leerLugares(
    tx,
    {
      ...cambio,
      horas,
      meses: deLosMesesSql([delMes]),
      desde: fecha,
      hasta: sumarDias(fecha, 1),
      mesesConReserva: esFuturo ? [indiceDeMes(delMes)] : [],
    },
    ahora,
  );
  const texto = textoDelMes(delMes);
  return new Map(
    horas.map((hora) => {
      const clave = claveDeDiaYHora(dia, hora);
      const matriculas = lugares.matriculas.find((fila) => fila.clave === clave);
      return [
        hora,
        {
          matriculas: (matriculas?.pagados ?? 0) + (matriculas?.reservados ?? 0),
          extras: lugares.extras.find((fila) => fila.horaInicio === hora)?.extras ?? 0,
          reservas: lugares.reservas.get(`${texto}|${clave}`) ?? 0,
        },
      ];
    }),
  );
}

/** Todo lo que toma lugar el día `fecha` a la hora `horaInicio`: `leerOcupacionDelDia` de una sola hora, sumado (con las reservas si el día es de un mes futuro). */
export async function contarOcupacionDeLaHoraElDia(
  tx: TransaccionAcademia,
  horaInicio: string,
  fecha: string,
  ahora: Date,
  cambio: CambioDeRecuperacion = {},
): Promise<number> {
  const lugares = (await leerOcupacionDelDia(tx, [horaInicio], fecha, ahora, cambio)).get(horaInicio);
  return lugares === undefined ? 0 : lugares.matriculas + lugares.extras + lugares.reservas;
}

/**
 * Lo que ocupa cada (fecha, hora) de un rango de días (045a: la oferta y la asignación de clases extra miran varios días de una vez), en **una sola sentencia**: matrículas del mes de la fecha con ese día y hora,
 * extras de ese día y, en un mes posterior a M, las reservas de prioridad. La misma cuenta que `leerOcupacionDelDia`.
 */
export async function leerOcupacionDeDias(
  tx: TransaccionAcademia,
  horas: readonly string[],
  desde: string,
  hasta: string,
  ahora: Date,
): Promise<(fecha: string, horaInicio: string) => number> {
  const meses: Mes[] = [];
  const primero = indiceDeMes({ anio: Number(desde.slice(0, 4)), mes: Number(desde.slice(5, 7)) });
  const ultimo = indiceDeMes({ anio: Number(hasta.slice(0, 4)), mes: Number(hasta.slice(5, 7)) });
  for (let indice = primero; indice <= ultimo; indice++) meses.push(mesDeIndice(indice));
  const enCurso = indiceDeMes(anioYMesEnLima(ahora));
  const lugares = await leerLugares(
    tx,
    {
      horas,
      meses: deLosMesesSql(meses),
      desde,
      hasta: sumarDias(hasta, 1),
      mesesConReserva: meses.map(indiceDeMes).filter((indice) => indice > enCurso),
    },
    ahora,
  );
  const matriculas = new Map(
    lugares.matriculas.map((fila) => [`${fila.mes}|${fila.clave}`, fila.pagados + fila.reservados]),
  );
  const extras = new Map(lugares.extras.map((fila) => [`${fila.fecha}|${fila.horaInicio}`, fila.extras]));
  return (fecha, horaInicio) => {
    const llave = `${fecha.slice(0, 7)}|${claveDeDiaYHora(diaIsoEnLima(fecha), horaInicio)}`;
    return (
      (matriculas.get(llave) ?? 0) + (extras.get(`${fecha}|${horaInicio}`) ?? 0) + (lugares.reservas.get(llave) ?? 0)
    );
  };
}

/** El cupo de cada día y hora del horario en cada mes pedido (en el orden de `meses`), para una inscripción nueva. */
export type CuposPorMes = ReadonlyMap<string, readonly number[]>;

/**
 * El cupo libre de cada (día, hora) del `horario` en cada uno de los `meses` para una **inscripción nueva** (010d, DT-8; D-06): quien se inscribe nunca es titular de prioridad, así que en un mes futuro
 * restan las reservas. `cupos` son los de esas horas (leídos con `bloquearHorasParaCupo` al escribir, sin bloqueo en el formulario); una hora sin cupo da 0 o menos. Es la función común del formulario, del
 * envío y del nuevo intento tras un rechazo: lo que se muestra y lo que se decide no pueden divergir. Todos los meses se leen en una sentencia.
 */
export async function cuposParaInscripcionNueva(
  tx: TransaccionAcademia,
  entrada: {
    readonly horario: readonly DiaYHoraDeCupo[];
    readonly meses: readonly Mes[];
    readonly cupos: ReadonlyMap<string, number>;
  },
  ahora: Date,
): Promise<CuposPorMes> {
  const libres = new Map<string, number[]>();
  if (entrada.horario.length === 0) return libres;
  const horas = [...new Set(entrada.horario.map((fila) => fila.horaInicio))];
  const indiceEnCurso = indiceDeMes(anioYMesEnLima(ahora));
  const ocupaciones = await leerOcupacionDeMeses(tx, horas, entrada.meses, ahora);
  for (const fila of entrada.horario) {
    const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
    libres.set(
      clave,
      entrada.meses.map((mes) => {
        const ocupacion = ocupaciones.get(textoDelMes(mes))?.ocupacion.get(clave);
        return cupoLibre({
          cupo: entrada.cupos.get(fila.horaInicio) ?? 0,
          ocupacion: ocupadosDe(ocupacion),
          reservas: ocupacion?.reservas ?? 0,
          esTitular: false,
          esMesFuturo: indiceDeMes(mes) > indiceEnCurso,
        });
      }),
    );
  }
  return libres;
}

/**
 * Los inscritos de cada hora (definición «Inscritos de la hora h», criterio 17): la mayor ocupación de (d, h) entre los seis días y los meses desde el mes en curso de Lima. `horas` `null` = todas.
 * Devuelve las horas con gente; las demás valen 0.
 */
export async function contarInscritosPorHora(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  ahora: Date,
): Promise<Map<string, number>> {
  const enCurso = anioYMesEnLima(ahora);
  const lugares = await leerLugares(
    tx,
    {
      horas,
      meses: sql`(m.anio, m.mes) >= (${enCurso.anio}::smallint, ${enCurso.mes}::smallint)`,
      desde: hoyEnLima(ahora),
      hasta: null,
      mesesConReserva: [],
    },
    ahora,
  );
  const porMesDiaYHora = new Map<string, { hora: string; n: number }>();
  for (const fila of lugares.matriculas) {
    porMesDiaYHora.set(`${fila.mes}|${fila.clave}`, { hora: fila.hora, n: fila.pagados + fila.reservados });
  }
  const mayores = new Map<string, { hora: string; n: number }>();
  for (const fila of lugares.extras) {
    const llave = `${fila.fecha.slice(0, 7)}|${claveDeDiaYHora(fila.diaSemana, fila.horaInicio)}`;
    mayores.set(llave, { hora: fila.horaInicio, n: Math.max(mayores.get(llave)?.n ?? 0, fila.extras) });
  }
  for (const [llave, { hora, n }] of mayores) {
    porMesDiaYHora.set(llave, { hora, n: (porMesDiaYHora.get(llave)?.n ?? 0) + n });
  }
  const inscritos = new Map<string, number>();
  for (const { hora, n } of porMesDiaYHora.values()) inscritos.set(hora, Math.max(inscritos.get(hora) ?? 0, n));
  return inscritos;
}
