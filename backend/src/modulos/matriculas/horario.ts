import type { Bloque, DiaSemana, NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * El horario de una matrícula (spec 038a, D-43, P4): un día, una hora y un nivel por fila (`matricula_horarios`). La clase unida no se guarda: la calcula la vista `horarios_con_clase` (la clase
 * activa del mismo nivel, día y hora, vigente en el mes de la matrícula), que es la única definición de «clase unida»; aquí ninguna consulta la repite. Una fila sin clase (`claseId: null`) es un
 * horario «sin entrenador asignado» y nunca se pierde en una lectura. Sin Nest, con la `tx` de quien llama (academia y RLS) y sin bloquear: quien escribe ya tomó sus bloqueos.
 */
export interface FilaDelHorario {
  /** La clase unida, o `null` si todavía no existe (o no se dicta en el mes). */
  readonly claseId: string | null;
  readonly nivel: NivelNatacion;
  readonly diaSemana: DiaSemana;
  /** `HH:MM`. */
  readonly horaInicio: Bloque;
  readonly horaFin: string;
}

interface FilaLeida {
  clase_id: string | null;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
}

/** Las filas del horario de una matrícula, por día y hora, con su clase unida o sin ella. */
export async function leerHorarioDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
): Promise<FilaDelHorario[]> {
  const filas = await tx.cliente.$queryRaw<FilaLeida[]>`
    SELECT h.clase_id::text AS clase_id, h.nivel::text AS nivel, h.dia_semana::int AS dia_semana,
           to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(h.hora_fin, 'HH24:MI') AS hora_fin
      FROM horarios_con_clase h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid
     ORDER BY h.dia_semana, h.hora_inicio`;
  return filas.map((fila) => ({
    claseId: fila.clase_id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana as DiaSemana,
    horaInicio: fila.hora_inicio as Bloque,
    horaFin: fila.hora_fin,
  }));
}

/** Un día y una hora de un horario: lo que ocupa cupo. */
export interface DiaYHoraDelHorario {
  readonly diaSemana: number;
  readonly horaInicio: string;
}

/**
 * Los días y horas de estas matrículas (spec 038b, criterio 20), sin repetir y por día y hora: lo que ocupa cupo, con clase o sin ella. Lo usan el cobro, el comprobante, la aprobación, el rechazo y la
 * cancelación (sus horas se bloquean con `bloquearHorasParaCupo`) y la comparación de idempotencia.
 */
export async function leerDiasYHorasDeMatriculas(
  tx: TransaccionAcademia,
  matriculaIds: readonly string[],
): Promise<DiaYHoraDelHorario[]> {
  if (matriculaIds.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<{ dia: number; hora: string }[]>`
    SELECT DISTINCT h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora
      FROM matricula_horarios h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${[...matriculaIds]}::uuid[])
     ORDER BY 1, 2`;
  return filas.map((fila) => ({ diaSemana: fila.dia, horaInicio: fila.hora }));
}

/** Los días y horas de cada una de estas matrículas (la clave es su id), por día y hora. Lo usan quienes deciden el cupo mes por mes (039b, criterio 21). */
export async function leerHorariosPorMatricula(
  tx: TransaccionAcademia,
  matriculaIds: readonly string[],
): Promise<Map<string, DiaYHoraDelHorario[]>> {
  const horarios = new Map<string, DiaYHoraDelHorario[]>(matriculaIds.map((id) => [id, []]));
  if (matriculaIds.length === 0) return horarios;
  const filas = await tx.cliente.$queryRaw<{ matricula_id: string; dia: number; hora: string }[]>`
    SELECT h.matricula_id::text AS matricula_id, h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora
      FROM matricula_horarios h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${[...matriculaIds]}::uuid[])
     ORDER BY 1, 2, 3`;
  for (const fila of filas) horarios.get(fila.matricula_id)?.push({ diaSemana: fila.dia, horaInicio: fila.hora });
  return horarios;
}

/** El horario de una matrícula recién creada (inscripción y renovación): un día, una hora y el `nivel` por fila, con `agregada_en` nula. */
export async function insertarHorario(
  tx: TransaccionAcademia,
  matriculaId: string,
  horario: readonly DiaYHoraDelHorario[],
  nivel: NivelNatacion,
): Promise<void> {
  const dias = horario.map((fila) => fila.diaSemana);
  const horas = horario.map((fila) => fila.horaInicio);
  const filas = await tx.cliente.$executeRaw`
    INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
    SELECT ${tx.academiaId}::uuid, ${matriculaId}::uuid, f.dia, f.hora, ${nivel}::nivel_natacion
      FROM unnest(${dias}::smallint[], ${horas}::time(0)[]) AS f(dia, hora)`;
  if (filas !== horario.length) throw new Error('No se escribió una fila de horario por cada día elegido.');
}

/**
 * Deja el horario de la matrícula con estos días y horas y el `nivel` dado (cambio de horario y de nivel con horario, criterios 13 y 28): las filas cuyo día y hora no siguen se borran; las que se conservan
 * solo cambian `nivel` (nunca `agregada_en`, así no pierden ninguna clase del mes) y, si de verdad cambia, `nivel_desde` queda en «ahora» (criterio 13 b); las nuevas entran con `agregada_en` = «ahora».
 */
export async function reemplazarHorario(
  tx: TransaccionAcademia,
  matriculaId: string,
  horario: readonly DiaYHoraDelHorario[],
  nivel: NivelNatacion,
  ahora: Date,
): Promise<void> {
  const dias = horario.map((fila) => fila.diaSemana);
  const horas = horario.map((fila) => fila.horaInicio);
  await tx.cliente.$executeRaw`
    DELETE FROM matricula_horarios h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid
       AND NOT EXISTS (SELECT 1 FROM unnest(${dias}::smallint[], ${horas}::time(0)[]) AS f(dia, hora)
                        WHERE f.dia = h.dia_semana AND f.hora = h.hora_inicio)`;
  await tx.cliente.$executeRaw`
    UPDATE matricula_horarios h SET nivel = ${nivel}::nivel_natacion, nivel_desde = ${ahora}::timestamptz
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid AND h.nivel <> ${nivel}::nivel_natacion`;
  await tx.cliente.$executeRaw`
    INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel, agregada_en)
    SELECT ${tx.academiaId}::uuid, ${matriculaId}::uuid, f.dia, f.hora, ${nivel}::nivel_natacion, ${ahora}::timestamptz
      FROM unnest(${dias}::smallint[], ${horas}::time(0)[]) AS f(dia, hora)
    ON CONFLICT (academia_id, matricula_id, dia_semana, hora_inicio) DO NOTHING`;
}

/**
 * Deja en `nivel` las filas del horario de las matrículas del alumno **posteriores al mes en curso** (039c, criterio 43; P-5): al cambiar de nivel, los meses pagados (o en verificación) pasan solos. Las de M
 * siguen la regla de hoy (038, criterio 13). La fila que de verdad cambia lleva `nivel_desde` = «ahora»; no toca días, horas ni `agregada_en`, ni pide cupo.
 */
export async function pasarElNivelALosMesesFuturos(
  tx: TransaccionAcademia,
  alumnoId: string,
  nivel: NivelNatacion,
  mesEnCurso: { readonly anio: number; readonly mes: number },
  ahora: Date,
): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE matricula_horarios h SET nivel = ${nivel}::nivel_natacion, nivel_desde = ${ahora}::timestamptz
      FROM matriculas m
     WHERE h.academia_id = ${tx.academiaId}::uuid AND m.academia_id = h.academia_id AND m.id = h.matricula_id AND m.alumno_id = ${alumnoId}::uuid
       AND (m.anio, m.mes) > (${mesEnCurso.anio}::smallint, ${mesEnCurso.mes}::smallint) AND m.estado IN ('VIGENTE', 'RESERVADA') AND h.nivel <> ${nivel}::nivel_natacion`;
}
