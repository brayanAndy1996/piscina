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

/**
 * Las clases que las filas de estas matrículas ocupan a efectos del cupo y de sus bloqueos (cobro, comprobante, aprobación y cancelación), por id y sin repetir: la clase unida de cada fila o, si
 * la fila se quedó sin ella (la clase se desactivó o dejó de dictarse en el mes), la última clase de ese nivel, día y hora. Así un nuevo pago tras un rechazo sigue respondiendo `SIN_CUPO` con
 * esa clase (031a, criterios 8 y 8 b) hasta que la 038b mueva el cupo a la hora. Una fila sin ninguna clase de su bloque no cuenta.
 */
export async function leerClaseIdsParaElCupo(
  tx: TransaccionAcademia,
  matriculaIds: readonly string[],
): Promise<string[]> {
  if (matriculaIds.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<{ clase_id: string }[]>`
    SELECT DISTINCT coalesce(h.clase_id, ultima.id)::text AS clase_id
      FROM horarios_con_clase h
      LEFT JOIN LATERAL (
             SELECT c.id
               FROM clases c
              WHERE h.clase_id IS NULL AND c.academia_id = h.academia_id AND c.nivel = h.nivel
                AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio
              ORDER BY c.activo DESC, c.actualizado_en DESC, c.id
              LIMIT 1) AS ultima ON true
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${[...matriculaIds]}::uuid[])
       AND coalesce(h.clase_id, ultima.id) IS NOT NULL
     ORDER BY 1`;
  return filas.map((fila) => fila.clase_id);
}

/**
 * Las filas de horario de una matrícula recién creada (inscripción y renovación, criterio 5): el día, la hora y el nivel de cada clase elegida, con `agregada_en` nula. Las clases ya están
 * validadas (una por día, del nivel elegido) y bloqueadas.
 */
export async function insertarHorarioDeClases(
  tx: TransaccionAcademia,
  matriculaId: string,
  claseIds: readonly string[],
): Promise<void> {
  const filas = await tx.cliente.$executeRaw`
    INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
    SELECT ${tx.academiaId}::uuid, ${matriculaId}::uuid, c.dia_semana, c.hora_inicio, c.nivel
      FROM clases c
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ANY(${[...claseIds]}::uuid[])`;
  if (filas !== claseIds.length) throw new Error('No se escribió una fila de horario por cada clase elegida.');
}

/**
 * Deja el horario de la matrícula con los días y horas de estas clases (cambio de horario y de nivel con horario, criterios 5 y 13): las filas cuyo día y hora no siguen se borran; las que se
 * conservan solo cambian `nivel` (nunca `agregada_en`, así no pierden ninguna clase del mes) y, si de verdad cambia, `nivel_desde` queda en «ahora» (criterio 13 b); las nuevas entran con `agregada_en` = «ahora».
 */
export async function reemplazarHorarioPorClases(
  tx: TransaccionAcademia,
  matriculaId: string,
  claseIds: readonly string[],
  ahora: Date,
): Promise<void> {
  const ids = [...claseIds];
  await tx.cliente.$executeRaw`
    DELETE FROM matricula_horarios h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid
       AND NOT EXISTS (SELECT 1 FROM clases c
                        WHERE c.academia_id = h.academia_id AND c.id = ANY(${ids}::uuid[])
                          AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio)`;
  await tx.cliente.$executeRaw`
    UPDATE matricula_horarios h SET nivel = c.nivel, nivel_desde = ${ahora}::timestamptz
      FROM clases c
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid
       AND c.academia_id = h.academia_id AND c.id = ANY(${ids}::uuid[])
       AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio AND c.nivel <> h.nivel`;
  await tx.cliente.$executeRaw`
    INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel, agregada_en)
    SELECT ${tx.academiaId}::uuid, ${matriculaId}::uuid, c.dia_semana, c.hora_inicio, c.nivel, ${ahora}::timestamptz
      FROM clases c
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ANY(${ids}::uuid[])
    ON CONFLICT (academia_id, matricula_id, dia_semana, hora_inicio) DO NOTHING`;
}
