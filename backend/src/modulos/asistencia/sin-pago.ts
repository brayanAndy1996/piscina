import type { NivelNatacion } from '@aquagestion/contratos';
import { sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { claseVigenteElDiaSql } from '../clases/vigencia';
import { ocupaCupo } from '../matriculas/ocupacion';

/**
 * Lecturas y escrituras de la asistencia sin pago (spec 043b, D-43 punto 19 y P9). Sin Nest, con la `tx` de quien llama. Las usan el marcado, el permiso, la cuenta, la renovación y la
 * confirmación del pago. Los meses son `anio` y `mes` de Lima, que ya vienen calculados.
 */

export interface MesDelPermiso {
  readonly anio: number;
  readonly mes: number;
}

export interface PermisoDelMes {
  readonly id: string;
  readonly tope: number;
  readonly usadas: number;
  readonly retirado: boolean;
  /** El alumno tiene ese mes pagado (matrícula `VIGENTE` o `FINALIZADA`): el permiso no tiene efecto. */
  readonly mesPagado: boolean;
}

/** ¿Vale el permiso? Vigente: sin retirar, con clases por usar y sin el mes pagado (quien llama ya comprobó que es de M). */
export function permisoVigente(permiso: PermisoDelMes): boolean {
  return !permiso.retirado && !permiso.mesPagado && permiso.usadas < permiso.tope;
}

/** El permiso del alumno de ese mes, o `null`. Con `bloquear`, con `FOR UPDATE`: el punto de orden del tope (criterio 29). */
export async function leerPermisoDelMes(
  tx: TransaccionAcademia,
  alumnoId: string,
  { anio, mes }: MesDelPermiso,
  { bloquear = false }: { bloquear?: boolean } = {},
): Promise<PermisoDelMes | null> {
  const filas = await tx.cliente.$queryRaw<
    { id: string; tope: number; usadas: number; retirado: boolean; mes_pagado: boolean }[]
  >`
    SELECT p.id::text AS id, p.tope::int AS tope, p.usadas::int AS usadas, (p.retirado_en IS NOT NULL) AS retirado,
           EXISTS (SELECT 1 FROM matriculas m
                    WHERE m.academia_id = p.academia_id AND m.alumno_id = p.alumno_id AND m.anio = p.anio AND m.mes = p.mes
                      AND m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)) AS mes_pagado
      FROM permisos_sin_pago p
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.alumno_id = ${alumnoId}::uuid AND p.anio = ${anio}::smallint AND p.mes = ${mes}::smallint
     ${bloquear ? sql`FOR UPDATE OF p` : vacio}`;
  const fila = filas[0];
  if (!fila) return null;
  return {
    id: fila.id,
    tope: fila.tope,
    usadas: fila.usadas,
    retirado: fila.retirado,
    mesPagado: fila.mes_pagado,
  };
}

/**
 * La matrícula de la que sale el horario de quien asiste sin pagar (criterio 26): la del mes en verificación si la tiene (`RESERVADA` con un pago pendiente); si no, la de su último mes pagado, también si
 * es futuro. Es una subconsulta que da como mucho una fila con su `id`.
 */
function matriculaDeReferenciaSql(tx: TransaccionAcademia, alumnoId: string, { anio, mes }: MesDelPermiso) {
  return sql`
    SELECT m.id
      FROM matriculas m
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid
       AND (m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
            OR (m.estado = 'RESERVADA'::estado_matricula AND m.anio = ${anio}::smallint AND m.mes = ${mes}::smallint
                AND EXISTS (SELECT 1 FROM pagos p WHERE p.academia_id = m.academia_id AND p.cobro_id = m.cobro_id
                              AND p.estado = 'PENDIENTE_VERIFICACION'::estado_pago)))
     ORDER BY (m.estado = 'RESERVADA'::estado_matricula) DESC, m.anio DESC, m.mes DESC, m.creado_en DESC, m.id
     LIMIT 1`;
}

/** ¿Tiene un horario anterior del que salga el de quien asiste sin pagar? (criterio 23, `SIN_HORARIO_PREVIO`). */
export async function tieneHorarioPrevio(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: MesDelPermiso,
): Promise<boolean> {
  const filas = await tx.cliente.$queryRaw<{ existe: boolean }[]>`
    SELECT EXISTS (${matriculaDeReferenciaSql(tx, alumnoId, mes)}) AS existe`;
  return filas[0]?.existe === true;
}

/** Un día y hora del horario de referencia que cae ese día, con la clase vigente en M del nivel actual del alumno (`id` nulo si no hay: «Sin entrenador asignado»). */
export interface HoraConPermiso {
  id: string | null;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
}

export async function leerHorasConPermiso(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; nivel: NivelNatacion; mes: MesDelPermiso; diaIso: number },
): Promise<HoraConPermiso[]> {
  const { alumnoId, nivel, mes, diaIso } = entrada;
  const primerDiaDelMes = sql`make_date(${mes.anio}::int, ${mes.mes}::int, 1)`;
  return tx.cliente.$queryRaw<HoraConPermiso[]>`
    SELECT c.id::text AS id, ${nivel}::text AS nivel, h.dia_semana::int AS dia_semana,
           to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(h.hora_inicio + INTERVAL '1 hour', 'HH24:MI') AS hora_fin
      FROM matricula_horarios h
      LEFT JOIN clases c ON c.academia_id = h.academia_id AND c.nivel = ${nivel}::nivel_natacion AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio
       AND ${claseVigenteElDiaSql(primerDiaDelMes)}
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.dia_semana = ${diaIso}::smallint
       AND h.matricula_id = (${matriculaDeReferenciaSql(tx, alumnoId, mes)})
     ORDER BY h.hora_inicio`;
}

/** ¿Ya ocupa ese día de la semana y esa hora del mes con una matrícula suya (la que está en verificación)? Entonces no pide otro lugar (criterio 27). */
export async function yaOcupaLaHora(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; mes: MesDelPermiso; diaIso: number; horaInicio: string },
  ahora: Date,
): Promise<boolean> {
  const { alumnoId, mes, diaIso, horaInicio } = entrada;
  const filas = await tx.cliente.$queryRaw<{ existe: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
        FROM matriculas m
        JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
       WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid AND m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint
         AND ${ocupaCupo(ahora)} AND h.dia_semana = ${diaIso}::smallint AND h.hora_inicio = ${horaInicio}::time(0)) AS existe`;
  return filas[0]?.existe === true;
}

/** El permiso de una asistencia sin pago, para repetir su respuesta. */
export async function leerUsoDelPermisoDeLaAsistencia(
  tx: TransaccionAcademia,
  asistenciaId: string,
): Promise<{ usadas: number; tope: number } | null> {
  const filas = await tx.cliente.$queryRaw<{ usadas: number; tope: number }[]>`
    SELECT p.usadas::int AS usadas, p.tope::int AS tope
      FROM asistencias_sin_pago s
      JOIN permisos_sin_pago p ON p.academia_id = s.academia_id AND p.id = s.permiso_id
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.asistencia_id = ${asistenciaId}::uuid`;
  return filas[0] ?? null;
}

/** El primer día de ese mes y el del siguiente, `AAAA-MM-DD`. */
function rangoDelMes({ anio, mes }: MesDelPermiso): { desde: string; hasta: string } {
  const texto = (a: number, m: number): string => `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  return { desde: texto(anio, mes), hasta: mes === 12 ? texto(anio + 1, 1) : texto(anio, mes + 1) };
}

/** Cuántas asistencias sin pago de ese mes todavía no se descontaron de una mensualidad. */
export async function contarSinDescontarDelMes(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: MesDelPermiso,
): Promise<number> {
  const { desde, hasta } = rangoDelMes(mes);
  const filas = await tx.cliente.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n
      FROM asistencias_sin_pago s
      JOIN asistencias a ON a.academia_id = s.academia_id AND a.id = s.asistencia_id
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.alumno_id = ${alumnoId}::uuid AND s.descontada_en IS NULL
       AND a.fecha >= ${desde}::date AND a.fecha < ${hasta}::date`;
  return filas[0]?.n ?? 0;
}

/**
 * Descuenta las asistencias sin pago de las matrículas de este cobro, ya `VIGENTE` (criterio 33): de cada mes, las más antiguas sin descontar, hasta completar las clases del plan; las que sobran
 * siguen sin descontar y pendientes. Devuelve cuántas. Quien llama tiene al alumno con `FOR UPDATE`, así que ni el escáner ni otro pago están a la vez (criterio 34).
 */
export async function descontarAsistenciasSinPago(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; cobroId: string },
  ahora: Date,
): Promise<number> {
  const filas = await tx.cliente.$queryRaw<{ n: number }[]>`
    WITH pendientes AS (
      SELECT s.asistencia_id, m.id AS matricula_id, (m.clases_totales - m.clases_usadas)::int AS quedan,
             (row_number() OVER (PARTITION BY m.id ORDER BY a.fecha, a.llegada_en, a.id))::int AS orden
        FROM asistencias_sin_pago s
        JOIN asistencias a ON a.academia_id = s.academia_id AND a.id = s.asistencia_id
        JOIN matriculas m ON m.academia_id = s.academia_id AND m.alumno_id = s.alumno_id AND m.cobro_id = ${entrada.cobroId}::uuid
         AND m.anio = EXTRACT(YEAR FROM a.fecha)::int AND m.mes = EXTRACT(MONTH FROM a.fecha)::int
       WHERE s.academia_id = ${tx.academiaId}::uuid AND s.alumno_id = ${entrada.alumnoId}::uuid AND s.descontada_en IS NULL
    ), descontadas AS (
      UPDATE asistencias_sin_pago s SET matricula_id = p.matricula_id, descontada_en = ${ahora}::timestamptz
        FROM pendientes p
       WHERE s.academia_id = ${tx.academiaId}::uuid AND s.asistencia_id = p.asistencia_id AND p.orden <= p.quedan
      RETURNING s.matricula_id
    ), sumadas AS (
      UPDATE matriculas m SET clases_usadas = m.clases_usadas + d.n, actualizado_en = ${ahora}::timestamptz
        FROM (SELECT matricula_id, count(*)::int AS n FROM descontadas GROUP BY matricula_id) AS d
       WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = d.matricula_id
      RETURNING d.n
    )
    SELECT COALESCE(sum(n), 0)::int AS n FROM sumadas`;
  return filas[0]?.n ?? 0;
}
