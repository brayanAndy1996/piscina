import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los bloqueos que comparten la tarea, lo pendiente antes de un cambio y la anulación (spec 035a, DT-19). El orden es el mismo en todos: consultivo `faltas-entrenadores:{academia}` → las filas de `usuarios`, por `id`
 * → el consultivo de los cierres → `asistencias_entrenador`. El marcado y el registro a mano no toman el primero: toman sus filas de `usuarios` en el mismo orden por `id`.
 */

/** El consultivo de la academia. Sin esperar, devuelve `false` si otra transacción lo tiene (la tarea se salta la academia). */
export async function bloquearPendientes(tx: TransaccionAcademia, esperar: boolean): Promise<boolean> {
  const llave = `faltas-entrenadores:${tx.academiaId}`;
  if (esperar) {
    // `$executeRaw` y no `$queryRaw`: la función devuelve `void`, que Prisma no sabe leer.
    await tx.cliente
      .$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${llave}::text, 0))`;
    return true;
  }
  const filas = await tx.cliente.$queryRaw<{ tomado: boolean }[]>`
    SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(${llave}::text, 0)) AS tomado`;
  return filas[0]?.tomado === true;
}

/**
 * Las filas de `usuarios` que va a tocar la transacción, **en orden de `id`** (una por una si son de dos tipos): `FOR UPDATE` las de `paraActualizar` (quien pide y el objetivo, que `bloquearActorVigente` vuelve a pedir después) y
 * `FOR KEY SHARE` las demás, que solo nombran las llaves foráneas de lo que se inserta. Si ese `KEY SHARE` se tomara al insertar, llegaría fuera de orden y habría interbloqueo con una marca (`40P01`).
 */
export async function bloquearUsuariosEnOrden(
  tx: TransaccionAcademia,
  usuarios: { readonly paraActualizar?: readonly string[]; readonly soloLlaves: readonly string[] },
): Promise<void> {
  const fuertes = new Set((usuarios.paraActualizar ?? []).map((id) => id.toLowerCase()));
  const todos = [...new Set([...fuertes, ...usuarios.soloLlaves.map((id) => id.toLowerCase())])].sort();
  // Todas del mismo tipo (la tarea puede nombrar a todos los entrenadores): una sola sentencia, que bloquea en el orden en que ordena.
  if (fuertes.size === 0) {
    await tx.cliente.$queryRaw`
      SELECT id FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${todos}::uuid[]) ORDER BY id FOR KEY SHARE`;
    return;
  }
  for (const id of todos) {
    if (fuertes.has(id)) {
      await tx.cliente.$queryRaw`
        SELECT id FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    } else {
      await tx.cliente.$queryRaw`
        SELECT id FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid FOR KEY SHARE`;
    }
  }
}
