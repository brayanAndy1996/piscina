import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerLimite } from './conteo';

/**
 * El bloqueo consultivo del límite de alumnos de una academia (spec 049, criterios 13 y 16). Ordena los envíos de una academia con límite entre sí y con el cambio del límite: cada uno se decide
 * completo después del anterior (en `READ COMMITTED`, las sentencias posteriores al bloqueo ven lo que confirmó quien lo tenía). Es por academia: no frena a otra.
 *
 * Orden de bloqueos: `usuarios` → conexión → DNI → **límite** → filas. Solo lo toman el envío de la inscripción y el `PUT` del límite.
 */
export async function bloquearCambioDeLimite(tx: TransaccionAcademia): Promise<void> {
  // `$executeRaw` y no `$queryRaw`: la función devuelve `void`, que Prisma no sabe leer.
  await tx.cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`limite-alumnos:${tx.academiaId}`}::text, 0))`;
}

/** Para el envío: solo si la academia tiene límite, para que las academias sin él no se hagan de uno en uno. */
export async function bloquearLimiteDeAlumnos(tx: TransaccionAcademia): Promise<void> {
  if ((await leerLimite(tx)) !== null) await bloquearCambioDeLimite(tx);
}
