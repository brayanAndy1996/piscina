import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * El bloqueo consultivo de los cierres de una academia (spec 017a, DT-4, DT-16): una clave `cierres:{academia}` de la transacción.
 *
 * - **Exclusivo** (`bloquearCierresExclusivo`): registrar y anular un cierre (y, en la 017b, asignar una recuperación). Se toma justo después de `bloquearActorVigente` y no se bloquea ninguna
 *   fila después, salvo que registrar un cierre con agendadas en su franja (018b, criterio 35) toma sus alumnos y esas agendadas con `FOR UPDATE` antes de leer «ahora» (`recuperables/cancelar-por-cierre.ts`).
 * - **Compartido** (`bloquearCierresCompartido`): el marcado, el registro posterior, la tarea de faltas y las escrituras de clases particulares. Se toma justo después de `bloquearActorVigente`
 *   (la tarea, después de su `pg_try_advisory_xact_lock`) y antes de cualquier otra fila. Dos transacciones con el compartido no se esperan; una con el exclusivo espera a todas las que ya
 *   lo tienen y las que llegan después esperan a esta.
 *
 * Orden general: `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja.
 * Los cobros, las renovaciones, los cambios de horario y las cajas no lo toman. Es un bloqueo de transacción: se suelta solo al confirmar o revertir.
 */

export async function bloquearCierresExclusivo(tx: TransaccionAcademia): Promise<void> {
  // `$executeRaw` y no `$queryRaw`: la función devuelve `void`, que Prisma no sabe leer.
  await tx.cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`cierres:${tx.academiaId}`}::text, 0))`;
}

export async function bloquearCierresCompartido(tx: TransaccionAcademia): Promise<void> {
  await tx.cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(${`cierres:${tx.academiaId}`}::text, 0))`;
}
