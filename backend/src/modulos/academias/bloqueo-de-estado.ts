import {
  ErrorAcademiaSuspendida,
  type ClienteTransaccion,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';

/**
 * El bloqueo consultivo del estado de una academia (spec 048b, criterio 26 y caso límite «se suspende mientras se sube»). La academia no se puede bloquear con `FOR SHARE` desde su propio
 * contexto (sus políticas solo admiten `UPDATE` en el de la plataforma), así que quien escribe algo que una suspensión no debe dejar pasar toma este bloqueo en modo compartido y vuelve
 * a leer el estado, y quien suspende lo toma en exclusiva. Así una suspensión confirmada nunca deja confirmar esa escritura después: o espera a que termine o la escritura ve la
 * academia suspendida. Se toma antes que cualquier fila, en los dos lados.
 */
const clave = 'academia-estado:';

/** La suspensión, en exclusiva: espera a las escrituras en curso y no deja empezar otras hasta confirmar. */
export async function bloquearEstadoDeAcademiaExclusivo(
  cliente: ClienteTransaccion,
  academiaId: string,
): Promise<void> {
  // `$executeRaw` y no `$queryRaw`: la función devuelve `void`, que Prisma no sabe leer.
  await cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${clave} || (${academiaId}::uuid)::text, 0))`;
}

/**
 * Para quien escribe: bloqueo compartido (las escrituras no se esperan entre sí) y el estado releído después de tomarlo. Con la academia suspendida, 403 `ACADEMIA_SUSPENDIDA`.
 */
export async function exigirAcademiaActivaHastaConfirmar(tx: TransaccionAcademia): Promise<void> {
  await tx.cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(${clave} || (${tx.academiaId}::uuid)::text, 0))`;
  const filas = await tx.cliente.$queryRaw<{ estado: string }[]>`
    SELECT estado::text AS estado FROM academias WHERE id = ${tx.academiaId}::uuid`;
  if (filas[0]?.estado !== 'ACTIVA') throw new ErrorAcademiaSuspendida();
}
