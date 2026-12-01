import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { diaIsoEnLima, instanteEnLima } from '../asistencia/dominio/ventana';
import { seCruzan } from './dominio/choque';
import { instantesDeLaClase } from './dominio/horario';
import type { ChoqueDelEntrenador } from './errores';

/**
 * El choque del entrenador (spec 016, criterio 10, DR-5): otra clase particular del mismo entrenador, no `CANCELADA`, ese mismo día, o una clase grupal `activo` suya con el mismo
 * día de la semana (ISO) de la fecha, con un horario que se cruza. Se consulta **después** de bloquear la fila del entrenador (con `bloquearActorVigente` y su `objetivoId`): dos
 * transacciones que asignan al mismo entrenador se ordenan ahí, y la 004 bloquea esa misma fila al crear o editar una clase grupal (DT-10). Una lectura: no bloquea las clases.
 * Devuelve el primer choque por hora de inicio, o `null`. `excluirClaseId` es la clase que se edita, autoriza o reprograma: no choca consigo misma.
 */
export async function buscarChoque(
  tx: TransaccionAcademia,
  entrada: {
    entrenadorId: string;
    fecha: string;
    horaInicio: string;
    duracionMinutos: number;
    excluirClaseId?: string;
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
