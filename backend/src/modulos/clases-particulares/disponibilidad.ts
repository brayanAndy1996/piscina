import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { diaIsoEnLima, instanteEnLima } from '../asistencia/dominio/ventana';
import { seCruzan } from './dominio/choque';
import { instantesDeLaClase } from './dominio/horario';
import type { ChoqueDelEntrenador } from './errores';

/**
 * El choque del entrenador (spec 016, criterio 10, DR-5): otra clase particular del mismo entrenador, no `CANCELADA`, ese mismo día, o una clase grupal `activo` suya con el mismo
 * día de la semana (ISO) de la fecha, con un horario que se cruza. Se consulta **después** de bloquear la fila del entrenador (con `bloquearActorVigente` y su `objetivoId`): dos
 * transacciones que asignan al mismo entrenador se ordenan ahí, y la 004 bloquea esa misma fila al crear o editar una clase grupal (DT-10). Una lectura: no bloquea las clases.
 * Desde la 017b también choca con la recuperación vigente de una clase `activo` suya (criterio 27). Devuelve el primer choque por hora de inicio, o `null`. `excluirClaseId` es la clase que se edita, autoriza o reprograma: no choca consigo misma.
 */
export async function buscarChoque(
  tx: TransaccionAcademia,
  entrada: {
    entrenadorId: string;
    fecha: string;
    horaInicio: string;
    duracionMinutos: number;
    excluirClaseId?: string;
    /** La recuperación que se está cambiando (spec 017b): no choca consigo misma. */
    excluirRecuperacionId?: string;
  },
): Promise<ChoqueDelEntrenador | null> {
  const nueva = instantesDeLaClase(entrada.fecha, entrada.horaInicio, entrada.duracionMinutos);
  const excluir = entrada.excluirClaseId?.toLowerCase() ?? null;
  const particulares = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
    SELECT to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_inicio + make_interval(mins => duracion_minutos::int), 'HH24:MI') AS hora_fin
      FROM clases_particulares
     WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrada.entrenadorId.toLowerCase()}::uuid
       AND fecha = ${entrada.fecha}::date AND estado <> 'CANCELADA'::estado_clase_particular
       AND (${excluir}::uuid IS NULL OR id <> ${excluir}::uuid)`;
  const grupales = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
    SELECT to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrada.entrenadorId.toLowerCase()}::uuid
       AND activo AND dia_semana = ${diaIsoEnLima(entrada.fecha)}::smallint`;
  // 017b (criterio 27): la recuperación vigente (de un cierre `VIGENTE`) de una clase `activo` del entrenador ese día.
  const excluirRecuperacion = entrada.excluirRecuperacionId?.toLowerCase() ?? null;
  const recuperaciones = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
    SELECT to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin
      FROM recuperaciones_cierre r
      JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE r.academia_id = ${tx.academiaId}::uuid AND c.entrenador_id = ${entrada.entrenadorId.toLowerCase()}::uuid AND c.activo
       AND r.fecha = ${entrada.fecha}::date AND z.estado = 'VIGENTE'::estado_cierre
       AND (${excluirRecuperacion}::uuid IS NULL OR r.id <> ${excluirRecuperacion}::uuid)`;
  const candidatos: ChoqueDelEntrenador[] = [
    ...particulares.map((fila) => ({
      tipo: 'CLASE_PARTICULAR' as const,
      fecha: entrada.fecha,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
    })),
    ...grupales.map((fila) => ({
      tipo: 'CLASE' as const,
      fecha: entrada.fecha,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
    })),
    ...recuperaciones.map((fila) => ({
      tipo: 'RECUPERACION' as const,
      fecha: entrada.fecha,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
    })),
  ]
    .filter((candidato) =>
      seCruzan(nueva, {
        inicio: instanteEnLima(entrada.fecha, candidato.horaInicio),
        fin: instanteEnLima(entrada.fecha, candidato.horaFin),
      }),
    )
    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  return candidatos[0] ?? null;
}
