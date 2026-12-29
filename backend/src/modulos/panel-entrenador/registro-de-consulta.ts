import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { hoyEnLima } from '../../comun/fechas';
import type { Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { instantesDelRangoEnLima } from '../reportes/dominio/instantes';

export const ACCION_FICHA_CONSULTADA = 'FICHA_CONSULTADA';

/**
 * Deja constancia de que un entrenador abrió la ficha de un alumno que no es de sus clases (spec 041a, criterio 8; P-2): como mucho una entrada por entrenador, alumno y día de Lima, también
 * con peticiones a la vez (un bloqueo consultivo por los tres serializa la comprobación y el `INSERT`). Sin datos del alumno. La transacción es `READ COMMITTED`, para ver lo que
 * confirmó quien tenía el bloqueo. Si falla, la ficha no se entrega.
 */
export async function registrarConsultaDeFicha(
  tx: TransaccionAcademia,
  reloj: Reloj,
  datos: { readonly entrenadorId: string; readonly alumnoId: string; readonly ip: string | null },
): Promise<void> {
  const { entrenadorId, alumnoId, ip } = datos;
  await tx.cliente.$queryRaw`
    SELECT pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(${`ficha-consultada:${tx.academiaId}:${entrenadorId}:${alumnoId}`}::text, 0))::text AS tomado`;
  const ahora = reloj.ahora();
  const hoy = hoyEnLima(ahora);
  const delDia = instantesDelRangoEnLima(hoy, hoy);
  const previas = await tx.cliente.$queryRaw<{ uno: number }[]>`
    SELECT 1 AS uno FROM auditoria
     WHERE academia_id = ${tx.academiaId}::uuid AND accion = ${ACCION_FICHA_CONSULTADA} AND actor_id = ${entrenadorId}::uuid
       AND entidad = 'alumno' AND entidad_id = ${alumnoId}
       AND fecha_hora >= ${delDia.inicio}::timestamptz AND fecha_hora < ${delDia.finExclusivo}::timestamptz
     LIMIT 1`;
  if (previas.length > 0) return;
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: entrenadorId,
    accion: ACCION_FICHA_CONSULTADA,
    entidad: 'alumno',
    entidadId: alumnoId,
    ip,
  });
}
