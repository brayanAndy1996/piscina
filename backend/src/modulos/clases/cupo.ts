import { BLOQUES, type NivelNatacion } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * El cupo de la piscina por hora (spec 038b, D-43 punto 9, DT-3). Una fila de `cupos_por_hora` por academia y hora es a la vez el dato y el bloqueo. Sin Nest, con la `tx` de quien llama.
 */

/** Las horas pedidas que son un bloque de 06:00 a 20:00, sin repetir y en orden ascendente. */
function bloquesValidos(horas: readonly string[]): string[] {
  const bloques: readonly string[] = BLOQUES;
  return [...new Set(horas.filter((hora) => bloques.includes(hora)))].sort();
}

/**
 * Bloquea (`FOR UPDATE`) con **una** sola sentencia, ordenada por hora, las filas de cupo de `tx.academiaId` de las horas pedidas y devuelve el cupo de cada una: 0 si la hora no tiene fila o está cerrada
 * (criterio 20). Toda operación que ocupa, libera o mueve cupo la llama una sola vez, con todas las horas que toca, antes de contar y de leer «ahora»; en el orden de bloqueos va después de
 * `clases_recuperables` y antes de `clases` (criterio 33). Todas toman las filas en el mismo orden, así que dos operaciones que piden `[07, 18]` y `[18, 07]` no se esperan en cruz.
 *
 * Una hora sin fila no tiene nada que bloquear y vale 0: nadie puede pasar por ella. Si el `PUT` la abre a la vez, quien no ve la fila confirmada recibe `SIN_CUPO`, y quien sí la ve la toma ya
 * con su cupo nuevo (las filas nunca se borran: cerrar una hora deja `cupo` en nulo, y quien esperaba ese bloqueo lee el valor nuevo). Las horas repetidas no cambian nada; una lista sin horas no ejecuta
 * ninguna sentencia.
 */
export async function bloquearHorasParaCupo(
  tx: TransaccionAcademia,
  horas: readonly string[],
): Promise<Map<string, number>> {
  const pedidas = bloquesValidos(horas);
  const cupos = new Map<string, number>(pedidas.map((hora) => [hora, 0]));
  if (pedidas.length === 0) return cupos;
  const filas = await tx.cliente.$queryRaw<{ hora: string; cupo: number | null }[]>`
    SELECT to_char(hora_inicio, 'HH24:MI') AS hora, cupo::int AS cupo
      FROM cupos_por_hora
     WHERE academia_id = ${tx.academiaId}::uuid AND hora_inicio = ANY(${pedidas}::time(0)[])
     ORDER BY hora_inicio
       FOR UPDATE`;
  for (const fila of filas) cupos.set(fila.hora, fila.cupo ?? 0);
  return cupos;
}

/** El cupo escrito de cada hora de la academia (`null` si está cerrada; una hora sin fila no está en el mapa). Sin bloquear: para las lecturas. */
export async function leerCuposPorHora(tx: TransaccionAcademia): Promise<Map<string, number | null>> {
  const filas = await tx.cliente.$queryRaw<{ hora: string; cupo: number | null }[]>`
    SELECT to_char(hora_inicio, 'HH24:MI') AS hora, cupo::int AS cupo
      FROM cupos_por_hora
     WHERE academia_id = ${tx.academiaId}::uuid
     ORDER BY hora_inicio`;
  return new Map(filas.map((fila) => [fila.hora, fila.cupo]));
}

/** Las horas abiertas (con cupo escrito) de la academia, en orden, con su cupo. Sin bloquear. */
export async function leerHorasAbiertas(tx: TransaccionAcademia): Promise<Map<string, number>> {
  const abiertas = new Map<string, number>();
  for (const [hora, cupo] of await leerCuposPorHora(tx)) if (cupo !== null) abiertas.set(hora, cupo);
  return abiertas;
}

/** Una clase bloqueada, en el formato de la API (horas `HH:MM` locales de Lima, sin zona). */
export interface ClaseBloqueada {
  id: string;
  nivel: NivelNatacion;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  activo: boolean;
  entrenadorId: string;
}

/**
 * La hora de inicio de una clase de la academia, sin bloquear (`undefined` si `claseId` no es un UUID, no existe o es de otra academia). La hora de una clase no cambia nunca, así que sirve para
 * bloquear primero la hora y después la clase (criterio 33).
 */
export async function leerHoraDeClase(tx: TransaccionAcademia, claseId: string): Promise<string | undefined> {
  if (!PATRON_UUID.test(claseId)) return undefined;
  const filas = await tx.cliente.$queryRaw<{ hora: string }[]>`
    SELECT to_char(hora_inicio, 'HH24:MI') AS hora FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId.toLowerCase()}::uuid`;
  return filas[0]?.hora;
}

/**
 * La clase `claseId` de la academia con `FOR UPDATE`, o `undefined` si no existe, es de otra academia o no es un UUID. La usan la agenda, la asistencia en otro horario y el `PATCH`, **después** de
 * `bloquearHorasParaCupo` con su hora.
 */
export async function bloquearClase(tx: TransaccionAcademia, claseId: string): Promise<ClaseBloqueada | undefined> {
  if (!PATRON_UUID.test(claseId)) return undefined;
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      nivel: NivelNatacion;
      dia_semana: number;
      hora_inicio: string;
      hora_fin: string;
      activo: boolean;
      entrenador_id: string;
    }[]
  >`
    SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(hora_fin, 'HH24:MI') AS hora_fin, activo, entrenador_id::text AS entrenador_id
      FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId.toLowerCase()}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  if (!fila) return undefined;
  return {
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    activo: fila.activo,
    entrenadorId: fila.entrenador_id,
  };
}

/**
 * Las clases de la academia de `claseIds` que existen, con `FOR UPDATE` en **una** sola sentencia ordenada por `id` (045a: varias clases extra a la vez), después de `bloquearHorasParaCupo` con sus horas. Las que no
 * existen, son de otra academia o no son un UUID no aparecen.
 */
export async function bloquearClases(tx: TransaccionAcademia, claseIds: readonly string[]): Promise<ClaseBloqueada[]> {
  const ids = [...new Set(claseIds.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
  if (ids.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      nivel: NivelNatacion;
      dia_semana: number;
      hora_inicio: string;
      hora_fin: string;
      activo: boolean;
      entrenador_id: string;
    }[]
  >`
    SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(hora_fin, 'HH24:MI') AS hora_fin, activo, entrenador_id::text AS entrenador_id
      FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${ids}::uuid[])
     ORDER BY id
       FOR UPDATE`;
  return filas.map((fila) => ({
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    activo: fila.activo,
    entrenadorId: fila.entrenador_id,
  }));
}

/** La hora de inicio de cada una de esas clases de la academia, sin bloquear (la hora de una clase no cambia nunca). Las que no existen no aparecen. */
export async function leerHorasDeClases(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(claseIds.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
  if (ids.length === 0) return new Map();
  const filas = await tx.cliente.$queryRaw<{ id: string; hora: string }[]>`
    SELECT id::text AS id, to_char(hora_inicio, 'HH24:MI') AS hora FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${ids}::uuid[])`;
  return new Map(filas.map((fila) => [fila.id, fila.hora]));
}
