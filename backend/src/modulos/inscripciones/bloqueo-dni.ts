import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * El bloqueo consultivo de un DNI de la academia (hasta el final de la transacción). Ordena el envío de la inscripción, la creación de personal,
 * el cobro y la verificación de un pago, la renovación y la edición de los datos del alumno, para que dos personas nunca queden con el mismo
 * DNI (007, DT-16; 042, criterio 17). Con dos DNI (la edición) se toman ordenados por texto y sin repetir: así un intercambio entre dos
 * alumnos no se cruza. Sin Nest.
 */
export async function bloquearDnis(tx: TransaccionAcademia, dnis: readonly string[]): Promise<void> {
  for (const dni of [...new Set(dnis)].sort()) {
    await tx.cliente.$executeRaw`
      SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`inscripcion-dni:${tx.academiaId}:${dni}`}::text, 0))`;
  }
}
