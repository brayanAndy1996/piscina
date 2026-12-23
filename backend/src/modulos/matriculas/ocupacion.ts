import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { type Fragmento, sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { sumarDias } from '../cierres/dominio/calendario';

/**
 * Ocupación de las clases (spec 005, criterios 6, 17, 20, 41 y 42; RN-11, RN-28). Una matrícula ocupa cupo en el mes M si es de M y
 * está `VIGENTE`, o `RESERVADA` con `reserva_vence_en` nula (pago en verificación, sin vencimiento) o posterior a "ahora". La reserva
 * que ya venció no ocupa nada: se calcula al leer, sin tarea programada (D1 de 005), con el "ahora" del reloj inyectable y nunca con
 * `now()`.
 *
 * Son funciones sin Nest (como `bloquearClasesParaCupo`): cuentan sin bloquear. Quien llama ya bloqueó las clases con
 * `bloquearClasesParaCupo` (en una sola llamada, antes de contar o escribir): toda escritura que cambia la ocupación de una clase pasa
 * por ese mismo bloqueo, así que la cuenta no se mueve mientras se decide.
 *
 * Desde la 018b (criterio 21, DT-7) la ocupación es por día: la recuperación agendada (`AGENDADA`) ocupa un lugar en su clase solo ese día. Para que nunca haya más alumnos que el aforo, `contarOcupacion` y
 * `contarInscritos` suman a las matrículas del mes el mayor número de agendadas en un mismo día de ese mes, contado desde hoy de Lima (una agendada de un día pasado ya no ocupa).
 *
 * Desde la 020 (criterio 22, DT-7) ese «día con más» suma, de cada día, las agendadas **y** las asistencias autorizadas en otro horario (`FUERA_HORARIO`) de la clase: una autorizada ocupa un lugar en la clase ese día,
 * en todas las operaciones de cupo. Las de días pasados no cuentan. `contarOcupacionDelDia` es la ocupación de una clase en una fecha concreta (matrículas del mes de esa fecha, agendadas y autorizadas de ese día).
 */

function idsValidos(claseIds: readonly string[]): string[] {
  return [...new Set(claseIds.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
}

interface FilaOcupacion {
  clase_id: string;
  ocupacion: number;
}

interface FilaPorMes {
  clase_id: string;
  anio: number;
  mes: number;
  ocupacion: number;
}

/** Cuántas excepciones al horario normal (agendadas y autorizadas) tiene una clase en una fecha. */
interface FilaDeExcepcionesDelDia {
  clase_id: string;
  fecha: string;
  excepciones: number;
}

interface FilaDeAgendadasDelDia {
  clase_id: string;
  fecha: string;
  agendadas: number;
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** El primer día de un mes, `AAAA-MM-DD`. */
function primerDia(mes: { anio: number; mes: number }): string {
  return `${String(mes.anio).padStart(4, '0')}-${dos(mes.mes)}-01`;
}

/** El primer día del mes siguiente, `AAAA-MM-DD` (el límite superior, sin incluir, de un mes). */
function primerDiaDelSiguiente(mes: { anio: number; mes: number }): string {
  return mes.mes === 12 ? primerDia({ anio: mes.anio + 1, mes: 1 }) : primerDia({ anio: mes.anio, mes: mes.mes + 1 });
}

/**
 * El «de qué matrículas hablamos» de la ocupación, en un solo lugar (spec 025b, DT-7): las filas de `horarios_con_clase` unidas a las clases dadas (038a), de las matrículas del mes `mes` que ocupan cupo. Lo usan el conteo
 * (`contarMatriculasQueOcupan`) y la lista de personas (`leerMatriculasQueOcupan`): al compartir este fragmento, el total de una clase y las personas que se muestran no pueden diferir. Va con los alias `mc` y `m`.
 */
function matriculasQueOcupan(
  tx: TransaccionAcademia,
  ids: readonly string[],
  mes: { anio: number; mes: number },
  ahora: Date,
): Fragmento {
  return sql`
      FROM horarios_con_clase mc
      JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
     WHERE mc.academia_id = ${tx.academiaId}::uuid AND mc.clase_id = ANY(${[...ids]}::uuid[])
       AND ${ocupaCupoEnElMes(mes, ahora)}`;
}

/** La matrícula `m` es del mes `mes` y ocupa cupo con «ahora»: `VIGENTE`, o `RESERVADA` sin vencer. */
function ocupaCupoEnElMes(mes: { anio: number; mes: number }, ahora: Date): Fragmento {
  return sql`m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint
       AND (m.estado = 'VIGENTE'::estado_matricula
            OR (m.estado = 'RESERVADA'::estado_matricula
                AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))`;
}

/**
 * Las personas con una matrícula que ocupa cupo en el mes `mes` y un horario de ese nivel, día y hora, tengan clase o no (038a, DT-13): la lista por clase de una clase **inactiva**, a la que la
 * vista ya no une ninguna fila. Una fila por persona, como `leerMatriculasQueOcupan`.
 */
export async function leerMatriculasQueOcupanElBloque(
  tx: TransaccionAcademia,
  bloque: { nivel: string; diaSemana: number; horaInicio: string },
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<{ alumnoId: string; reservada: boolean }[]> {
  const filas = await tx.cliente.$queryRaw<{ alumno_id: string; reservada: boolean }[]>`
    SELECT m.alumno_id::text AS alumno_id, (m.estado = 'RESERVADA'::estado_matricula) AS reservada
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.nivel = ${bloque.nivel}::nivel_natacion
       AND h.dia_semana = ${bloque.diaSemana}::smallint AND h.hora_inicio = ${bloque.horaInicio}::time(0)
       AND ${ocupaCupoEnElMes(mes, ahora)}
     ORDER BY m.alumno_id`;
  return filas.map((fila) => ({ alumnoId: fila.alumno_id, reservada: fila.reservada }));
}

/**
 * Cuántas matrículas que ocupan cupo en el mes `mes` incluyen a cada clase (sin las recuperaciones agendadas): la parte de «matrículas» de la ocupación, la que usa también la agenda para decidir el cupo de un día
 * (criterio 21). Devuelve una entrada por cada id válido de la academia de `tx` (0 si no tiene matrículas).
 */
export async function contarMatriculasQueOcupan(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const mapa = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<FilaOcupacion[]>`
    SELECT mc.clase_id::text AS clase_id, count(*)::int AS ocupacion
      ${matriculasQueOcupan(tx, ids, mes, ahora)}
     GROUP BY mc.clase_id`;
  for (const fila of filas) mapa.set(fila.clase_id, fila.ocupacion);
  return mapa;
}

/** Una persona con una matrícula que ocupa cupo en una clase: `reservada` si la matrícula está `RESERVADA` (el pago está pendiente, RN-28) y `false` si está `VIGENTE`. */
export interface MatriculaQueOcupa {
  readonly claseId: string;
  readonly alumnoId: string;
  readonly reservada: boolean;
}

interface FilaDeMatriculaQueOcupa {
  clase_id: string;
  alumno_id: string;
  reservada: boolean;
}

/**
 * Las personas detrás de `contarMatriculasQueOcupan` (spec 025b, criterios 25 y 29; DT-7): una fila por (clase, persona) con la misma condición, el mismo mes y el mismo «ahora», porque comparten el fragmento SQL
 * `matriculasQueOcupan`. Hay como mucho una matrícula que ocupa cupo por persona y mes (`matriculas_alumno_mes_ocupa_cupo_key`), así que el número de filas de una clase es su `contarMatriculasQueOcupan`.
 * No filtra por el estado de la persona (sale el `CLIENTE` de una inscripción nueva y el `INACTIVO` con matrícula). Solo lectura, sin bloqueos; los ids que no son UUID o son de otra academia no devuelven nada.
 */
export async function leerMatriculasQueOcupan(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<MatriculaQueOcupa[]> {
  const ids = idsValidos(claseIds);
  if (ids.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeMatriculaQueOcupa[]>`
    SELECT mc.clase_id::text AS clase_id, m.alumno_id::text AS alumno_id, (m.estado = 'RESERVADA'::estado_matricula) AS reservada
      ${matriculasQueOcupan(tx, ids, mes, ahora)}
     ORDER BY mc.clase_id, m.alumno_id`;
  return filas.map((fila) => ({ claseId: fila.clase_id, alumnoId: fila.alumno_id, reservada: fila.reservada }));
}

/**
 * Cuántas excepciones tiene cada clase en cada fecha entre `desde` (incluida) y `hasta` (excluida; sin tope si es `null`): las recuperaciones agendadas (`AGENDADA`, asistidas o no, 018b) más las asistencias
 * autorizadas en otro horario (`FUERA_HORARIO`, 020). Las fechas son `AAAA-MM-DD` de Lima, como texto: ni la zona del proceso ni la de la base intervienen.
 */
async function contarExcepcionesPorFecha(
  tx: TransaccionAcademia,
  ids: readonly string[],
  desde: string,
  hasta: string | null,
): Promise<FilaDeExcepcionesDelDia[]> {
  return tx.cliente.$queryRaw<FilaDeExcepcionesDelDia[]>`
    SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, count(*)::int AS excepciones
      FROM (SELECT clase_id, fecha FROM recuperaciones_agendadas
             WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ANY(${ids}::uuid[]) AND estado = 'AGENDADA'::estado_recuperacion_agendada
               AND fecha >= ${desde}::date AND (${hasta}::date IS NULL OR fecha < ${hasta}::date)
            UNION ALL
            SELECT clase_id, fecha FROM asistencias
             WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ANY(${ids}::uuid[]) AND tipo = 'FUERA_HORARIO'::tipo_asistencia
               AND fecha >= ${desde}::date AND (${hasta}::date IS NULL OR fecha < ${hasta}::date)) AS excepciones
     GROUP BY clase_id, fecha`;
}

/**
 * Cuántas recuperaciones agendadas tiene cada clase en `fecha` (criterio 21): las `AGENDADA` de ese día, asistidas o no. Devuelve una entrada por cada id válido de la academia de `tx` (0 si no tiene).
 * Cuenta sin bloquear: quien llama ya bloqueó las clases con `bloquearClasesParaCupo`.
 */
export async function contarAgendadasDelDia(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  fecha: string,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const mapa = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<FilaDeAgendadasDelDia[]>`
    SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, count(*)::int AS agendadas
      FROM recuperaciones_agendadas
     WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ANY(${ids}::uuid[]) AND estado = 'AGENDADA'::estado_recuperacion_agendada
       AND fecha = ${fecha}::date
     GROUP BY clase_id, fecha`;
  for (const fila of filas) mapa.set(fila.clase_id, fila.agendadas);
  return mapa;
}

/**
 * La ocupación de cada clase en la fecha `fecha` (spec 020, criterio 4 paso i y definición «Ocupación de la clase C el día D»): las matrículas que ocupan cupo en el mes de `fecha` (`contarMatriculasQueOcupan`, con `ahora`
 * para las reservas sin vencer) más las recuperaciones agendadas `AGENDADA` de ese día y las asistencias autorizadas (`FUERA_HORARIO`) de ese día. No descuenta a nadie que esté ausente. Devuelve una entrada por cada id válido
 * de la academia de `tx` (0 si no tiene). Cuenta sin bloquear: quien llama ya bloqueó las clases con `bloquearClasesParaCupo`.
 */
export async function contarOcupacionDelDia(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  fecha: string,
  ahora: Date,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const [anio = 0, mes = 0] = fecha.split('-').map(Number);
  const mapa = await contarMatriculasQueOcupan(tx, ids, { anio, mes }, ahora);
  if (ids.length === 0) return mapa;
  const excepciones = await contarExcepcionesPorFecha(tx, ids, fecha, sumarDias(fecha, 1));
  for (const fila of excepciones) mapa.set(fila.clase_id, (mapa.get(fila.clase_id) ?? 0) + fila.excepciones);
  return mapa;
}

/**
 * La ocupación de cada clase en el mes `mes` (spec 005, criterios 6, 17, 20, 41 y 42; 018b, criterio 21): las matrículas que ocupan cupo en ese mes más el mayor número de recuperaciones agendadas y de asistencias autorizadas en un mismo día de
 * ese mes, desde hoy de Lima (con `ahora`). Devuelve una entrada por cada id válido de la academia de `tx` (0 si no tiene); los ids de otra academia o que no son UUID no cuentan nada.
 */
export async function contarOcupacion(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const mapa = await contarMatriculasQueOcupan(tx, ids, mes, ahora);
  if (ids.length === 0) return mapa;
  const hoy = hoyEnLima(ahora);
  const inicio = primerDia(mes);
  const desde = hoy > inicio ? hoy : inicio;
  const excepciones = await contarExcepcionesPorFecha(tx, ids, desde, primerDiaDelSiguiente(mes));
  const mayores = new Map<string, number>();
  for (const fila of excepciones) {
    mayores.set(fila.clase_id, Math.max(mayores.get(fila.clase_id) ?? 0, fila.excepciones));
  }
  for (const [claseId, mayor] of mayores) mapa.set(claseId, (mapa.get(claseId) ?? 0) + mayor);
  return mapa;
}

/**
 * La ocupación de cada clase en cada mes desde el mes en curso (el de la fecha de Lima de `ahora`) en adelante, con la de cada mes calculada como en
 * `contarOcupacion` (matrículas que ocupan cupo más el mayor número de agendadas y autorizadas en un mismo día de ese mes, desde hoy). Los meses
 * pasados no cuentan y solo salen los meses con ocupación mayor que 0: `clase -> ('AAAA-MM' -> ocupación)`. Es lo que comparten `contarInscritos`
 * (DR-5 de 004) y `mesesConOcupacion` (031a), para que no haya dos formas de decir qué meses tienen gente. Cuenta sin bloquear.
 */
async function contarOcupacionPorMes(
  tx: TransaccionAcademia,
  ids: readonly string[],
  ahora: Date,
): Promise<Map<string, Map<string, number>>> {
  const porClase = new Map<string, Map<string, number>>();
  if (ids.length === 0) return porClase;
  const { anio, mes } = anioYMesEnLima(ahora);
  const filas = await tx.cliente.$queryRaw<FilaPorMes[]>`
    SELECT mc.clase_id::text AS clase_id, m.anio::int AS anio, m.mes::int AS mes, count(*)::int AS ocupacion
      FROM horarios_con_clase mc
      JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
     WHERE mc.academia_id = ${tx.academiaId}::uuid AND mc.clase_id = ANY(${[...ids]}::uuid[])
       AND (m.anio::int, m.mes::int) >= (${anio}::int, ${mes}::int)
       AND (m.estado = 'VIGENTE'::estado_matricula
            OR (m.estado = 'RESERVADA'::estado_matricula
                AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))
     GROUP BY mc.clase_id, m.anio, m.mes`;
  // La ocupación de cada (clase, mes): las matrículas más el mayor número de agendadas y autorizadas de un mismo día de ese mes.
  const sumar = (claseId: string, texto: string, cantidad: number): void => {
    const meses = porClase.get(claseId) ?? new Map<string, number>();
    meses.set(texto, (meses.get(texto) ?? 0) + cantidad);
    porClase.set(claseId, meses);
  };
  for (const fila of filas) sumar(fila.clase_id, `${fila.anio}-${dos(fila.mes)}`, fila.ocupacion);
  const excepciones = await contarExcepcionesPorFecha(tx, ids, hoyEnLima(ahora), null);
  const mayoresPorMes = new Map<string, { claseId: string; texto: string; mayor: number }>();
  for (const fila of excepciones) {
    const texto = fila.fecha.slice(0, 7);
    const llave = `${fila.clase_id}|${texto}`;
    const actual = mayoresPorMes.get(llave);
    mayoresPorMes.set(llave, {
      claseId: fila.clase_id,
      texto,
      mayor: Math.max(actual?.mayor ?? 0, fila.excepciones),
    });
  }
  for (const { claseId, texto, mayor } of mayoresPorMes.values()) sumar(claseId, texto, mayor);
  return porClase;
}

/**
 * Los inscritos de cada clase para DR-5 de 004: la mayor ocupación de la clase entre el mes en curso (el de la fecha de Lima de `ahora`)
 * y los meses siguientes, con la de cada mes calculada como en `contarOcupacion` (matrículas más el mayor número de agendadas y autorizadas en un mismo día de ese mes, desde hoy). Los meses pasados no cuentan.
 */
export async function contarInscritos(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  ahora: Date,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const mapa = new Map<string, number>(ids.map((id) => [id, 0]));
  const porClase = await contarOcupacionPorMes(tx, ids, ahora);
  for (const [claseId, meses] of porClase) {
    for (const ocupacion of meses.values()) mapa.set(claseId, Math.max(mapa.get(claseId) ?? 0, ocupacion));
  }
  return mapa;
}

/**
 * Los meses `AAAA-MM`, en orden, en los que la clase tiene ocupación (spec 031a, definición «Meses con ocupación»): los meses X ≥ M (el mes en curso de
 * Lima) en los que `contarOcupacion(clase, X)` es mayor que 0, es decir, con matrículas `VIGENTE` o `RESERVADA` sin vencer, o con recuperaciones agendadas
 * o asistencias autorizadas desde hoy. Los meses anteriores a M no cuentan. Es la misma cuenta que `contarInscritos` (comparten `contarOcupacionPorMes`).
 * Cuenta sin bloquear: quien llama ya bloqueó la clase con `bloquearClasesParaCupo`. Un id que no es UUID o es de otra academia devuelve una lista vacía.
 */
export async function mesesConOcupacion(tx: TransaccionAcademia, claseId: string, ahora: Date): Promise<string[]> {
  const ids = idsValidos([claseId]);
  const porClase = await contarOcupacionPorMes(tx, ids, ahora);
  const meses = porClase.get(ids[0] ?? '');
  return meses === undefined ? [] : [...meses.keys()].sort();
}

/**
 * Cuántos titulares de prioridad tiene cada clase (spec 010a, criterios 9 y 45 y definición «Reservas de prioridad»; D-06, DT-3, DT-4): los alumnos
 * (no `CLIENTE`) con una matrícula del mes en curso `mesEnCurso` que incluye la clase y que está `VIGENTE` (pago confirmado, DR-12 y
 * criterio 45: una matrícula `RESERVADA`, con su pago en verificación o con una reserva de 24 horas, no da prioridad), y que todavía **no** tienen una matrícula del mes siguiente que ocupe cupo
 * (`VIGENTE`, o `RESERVADA` sin vencer con «ahora»). Son los lugares apartados para el mes siguiente: no se guardan, se calculan al leer, y el
 * día 1 (cuando el mes siguiente pasa a ser el mes en curso) dejan de existir solos (D-06: «el día 1 se liberan»).
 *
 * Como `contarOcupacion`, cuenta sin bloquear: quien llama ya bloqueó las clases con `bloquearClasesParaCupo`. Devuelve una entrada por cada id
 * válido de la academia de `tx` (0 si no tiene titulares); los ids de otra academia o que no son UUID no cuentan nada.
 */
export async function contarReservasDePrioridad(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  mesEnCurso: { anio: number; mes: number },
  ahora: Date,
): Promise<Map<string, number>> {
  const ids = idsValidos(claseIds);
  const mapa = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return mapa;
  const siguiente =
    mesEnCurso.mes === 12 ? { anio: mesEnCurso.anio + 1, mes: 1 } : { anio: mesEnCurso.anio, mes: mesEnCurso.mes + 1 };
  const filas = await tx.cliente.$queryRaw<FilaOcupacion[]>`
    SELECT mc.clase_id::text AS clase_id, count(DISTINCT m.alumno_id)::int AS ocupacion
      FROM horarios_con_clase mc
      JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE mc.academia_id = ${tx.academiaId}::uuid AND mc.clase_id = ANY(${ids}::uuid[])
       AND m.anio = ${mesEnCurso.anio}::smallint AND m.mes = ${mesEnCurso.mes}::smallint
       AND m.estado = 'VIGENTE'::estado_matricula
       AND a.estado <> 'CLIENTE'::estado_alumno
       AND NOT EXISTS (
             SELECT 1 FROM matriculas s
              WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id
                AND s.anio = ${siguiente.anio}::smallint AND s.mes = ${siguiente.mes}::smallint
                AND (s.estado = 'VIGENTE'::estado_matricula
                     OR (s.estado = 'RESERVADA'::estado_matricula
                         AND (s.reserva_vence_en IS NULL OR s.reserva_vence_en > ${ahora}::timestamptz))))
     GROUP BY mc.clase_id`;
  for (const fila of filas) mapa.set(fila.clase_id, fila.ocupacion);
  return mapa;
}
