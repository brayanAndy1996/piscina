import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';

/**
 * Las clases extra que quita la academia o el sistema (spec 045a, criterios 16, 21 y 22; DT-5 y DT-6): quitar es cancelar la fila (nunca se borra), siempre con su causa o su motivo y auditado en la misma
 * transacción (`CLASES_EXTRA_QUITADAS`, entidad `matricula`). Este archivo no importa otros módulos del negocio: lo usan la asistencia, las mensualidades, los cierres y las extras sin formar ciclos.
 *
 * No toma bloqueos propios: quien escribe extras (asignar, cierre, cambio de horario) tiene al alumno `FOR UPDATE`, y quien completa un plan (marcado y autorización) lo tiene `FOR SHARE` y se ordena por la
 * matrícula. El `UPDATE` bloquea las filas que cambia.
 */

export const ACCION_CLASES_EXTRA_ASIGNADAS = 'CLASES_EXTRA_ASIGNADAS';
export const ACCION_CLASES_EXTRA_QUITADAS = 'CLASES_EXTRA_QUITADAS';

/** Las causas fijas de lo que quita el sistema y el motivo de lo que quita una persona (DT-6: quitar no pide motivo). */
export const CAUSA_PLAN_COMPLETO = 'Completó las clases del plan';
export const CAUSA_CAMBIO_DE_HORARIO = 'Cambio de horario: ese día y hora ya son de su horario';
export const MOTIVO_QUITADA_A_MANO = 'La quitó la academia';

/** Una extra para la auditoría y para quitarla: su fila, su clase, su fecha y su hora. */
export interface ExtraDeAuditoria {
  readonly id: string;
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
}

/** Lo que se audita de una extra: sin DNI ni nombres. */
export function clasesParaAuditar(extras: readonly ExtraDeAuditoria[]) {
  return extras
    .map(({ id, claseId, fecha, horaInicio }) => ({ recuperacionAgendadaId: id, claseId, fecha, horaInicio }))
    .sort((a, b) => `${a.fecha} ${a.horaInicio}`.localeCompare(`${b.fecha} ${b.horaInicio}`));
}

/** Una `CLASES_EXTRA_QUITADAS` de una matrícula: quién, cuándo, la IP, el alumno, cada fecha y clase y, si las quitó el sistema, la causa. */
export async function auditarExtrasQuitadas(
  tx: TransaccionAcademia,
  datos: {
    readonly matriculaId: string;
    readonly alumnoId: string;
    readonly extras: readonly ExtraDeAuditoria[];
    readonly actorId: string;
    readonly ahora: Date;
    readonly ip: string | null;
    /** La causa, si las quitó el sistema. */
    readonly causa?: string;
    readonly cierreId?: string;
  },
): Promise<void> {
  if (datos.extras.length === 0) return;
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, datos.ahora, {
    actorTipo: 'USUARIO',
    actorId: datos.actorId,
    accion: ACCION_CLASES_EXTRA_QUITADAS,
    entidad: 'matricula',
    entidadId: datos.matriculaId,
    motivo: datos.causa ?? null,
    datosAntes: { estado: 'AGENDADA' },
    datosDespues: {
      estado: 'CANCELADA',
      alumnoId: datos.alumnoId,
      clases: clasesParaAuditar(datos.extras),
      ...(datos.causa === undefined ? {} : { causa: datos.causa }),
      ...(datos.cierreId === undefined ? {} : { cierreId: datos.cierreId }),
    },
    ip: datos.ip,
  });
}

interface FilaQuitada {
  id: string;
  clase_id: string;
  fecha: string;
  hora_inicio: string;
}

const aExtraDeAuditoria = (fila: FilaQuitada): ExtraDeAuditoria => ({
  id: fila.id,
  claseId: fila.clase_id,
  fecha: fila.fecha,
  horaInicio: fila.hora_inicio,
});

interface DatosDeQuienQuita {
  readonly matriculaId: string;
  readonly alumnoId: string;
  readonly actorId: string;
  readonly ahora: Date;
  readonly ip: string | null;
}

/**
 * Al usar la última clase del plan (criterio 16): quita las extras de esa matrícula que aún no terminan (sin asistencia; las que ya faltó no cambian), liberando su lugar, y las audita. Sin ninguna, no escribe
 * nada.
 */
export async function quitarExtrasAlCompletar(tx: TransaccionAcademia, datos: DatosDeQuienQuita): Promise<void> {
  const filas = await tx.cliente.$queryRaw<FilaQuitada[]>`
    UPDATE recuperaciones_agendadas a
       SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = ${datos.actorId}::uuid,
           cancelada_en = GREATEST(${datos.ahora}::timestamptz, a.agendada_en), motivo_cancelacion = ${CAUSA_PLAN_COMPLETO}::text, actualizado_en = ${datos.ahora}::timestamptz
      FROM clases c
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.matricula_id = ${datos.matriculaId}::uuid AND a.estado = 'AGENDADA'::estado_recuperacion_agendada
       AND a.asistencia_id IS NULL AND c.academia_id = a.academia_id AND c.id = a.clase_id
       AND ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima') > ${datos.ahora}::timestamptz
    RETURNING a.id::text AS id, a.clase_id::text AS clase_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio`;
  await auditarExtrasQuitadas(tx, { ...datos, extras: filas.map(aExtraDeAuditoria), causa: CAUSA_PLAN_COMPLETO });
}

/**
 * Cuando un cambio de horario (o de nivel con horario) agrega un día y hora (criterio 22 b): quita las extras de esa matrícula en ese día de la semana y hora que todavía no empiezan (la que ya empezó no está
 * incluida en el horario nuevo y sigue). Se llama antes de contar el cupo, para que no cuenten contra el alumno; si el cambio se rechaza, la transacción se revierte.
 */
export async function quitarExtrasPorCambioDeHorario(
  tx: TransaccionAcademia,
  datos: DatosDeQuienQuita & { readonly entran: readonly { diaSemana: number; horaInicio: string }[] },
): Promise<void> {
  if (datos.entran.length === 0) return;
  const dias = datos.entran.map((fila) => fila.diaSemana);
  const horas = datos.entran.map((fila) => fila.horaInicio);
  const filas = await tx.cliente.$queryRaw<FilaQuitada[]>`
    UPDATE recuperaciones_agendadas a
       SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = ${datos.actorId}::uuid,
           cancelada_en = GREATEST(${datos.ahora}::timestamptz, a.agendada_en), motivo_cancelacion = ${CAUSA_CAMBIO_DE_HORARIO}::text, actualizado_en = ${datos.ahora}::timestamptz
      FROM clases c
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.matricula_id = ${datos.matriculaId}::uuid AND a.estado = 'AGENDADA'::estado_recuperacion_agendada
       AND a.asistencia_id IS NULL AND c.academia_id = a.academia_id AND c.id = a.clase_id
       AND (EXTRACT(ISODOW FROM a.fecha)::int, c.hora_inicio) IN (SELECT u.dia, u.hora FROM unnest(${dias}::int[], ${horas}::time(0)[]) AS u(dia, hora))
       AND ((a.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > ${datos.ahora}::timestamptz
    RETURNING a.id::text AS id, a.clase_id::text AS clase_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio`;
  await auditarExtrasQuitadas(tx, { ...datos, extras: filas.map(aExtraDeAuditoria), causa: CAUSA_CAMBIO_DE_HORARIO });
}
