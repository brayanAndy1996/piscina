import { type Fragmento, sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { primerDiaDelMes } from '../mensualidades/dominio/ventana';
import { type MesDeVigencia, type VigenciaEnFechas, vigenciaCubreElMes } from './dominio/vigencia';

/**
 * Vigencia de las clases en SQL (spec 031a, DT-3 y DT-6 del plan). Sin Nest, como `bloquearClase`.
 *
 * - `claseVigenteEnMesSql(alias, mes)` es la misma regla que `claseVigenteEnMes` (`dominio/vigencia.ts`) escrita como condición de una consulta:
 *   `c.activo AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= $dia1) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= $dia1)`.
 * - `leerVigenciaDeClases(tx, ids)` lee la vigencia de las clases que la transacción ya bloqueó con `bloquearClase` (que no cambia su
 *   resultado, DT-3). Es un `SELECT` sin bloqueo: con la fila bloqueada, la vigencia no cambia mientras se decide.
 */

/**
 * Los alias con que las consultas llaman a `clases`. El punto autorizado de SQL no admite texto de SQL (ni un nombre de tabla) como parámetro, así que
 * cada alias admitido tiene su fragmento escrito; un alias nuevo se agrega aquí.
 */
const CONDICION_POR_ALIAS = {
  c: (dia1: string): Fragmento =>
    sql`(c.activo AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= ${dia1}::date) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= ${dia1}::date))`,
  clases: (dia1: string): Fragmento =>
    sql`(clases.activo AND (clases.vigencia_inicio IS NULL OR clases.vigencia_inicio <= ${dia1}::date) AND (clases.vigencia_fin IS NULL OR clases.vigencia_fin >= ${dia1}::date))`,
} as const satisfies Record<string, (dia1: string) => Fragmento>;

export type AliasDeClases = keyof typeof CONDICION_POR_ALIAS;

/** La misma regla para quien tiene el día 1 del mes como expresión de la consulta (un mes distinto por fila): `claseVigenteElDiaSql('c', sql\`make_date(…)\`)`. */
export function claseVigenteElDiaSql(dia1: Fragmento): Fragmento {
  return sql`(c.activo AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= ${dia1}) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= ${dia1}))`;
}

/** El fragmento SQL de «la clase `alias` está vigente en el mes»: la misma regla que `claseVigenteEnMes`, probada con los mismos casos. */
export function claseVigenteEnMesSql(alias: AliasDeClases, mes: MesDeVigencia): Fragmento {
  if (!Object.hasOwn(CONDICION_POR_ALIAS, alias)) {
    throw new TypeError(`Alias de clases no admitido en claseVigenteEnMesSql: ${String(alias)}.`);
  }
  return CONDICION_POR_ALIAS[alias](primerDiaDelMes(mes));
}

interface FilaDeVigencia {
  id: string;
  vigencia_inicio: string | null;
  vigencia_fin: string | null;
}

/**
 * La vigencia (en fechas `AAAA-MM-DD`) de las clases de `tx.academiaId` que estén en `claseIds`, por id. Los ids de otra academia, que no existen o que no
 * son UUID no devuelven nada; sin ids válidos no ejecuta ninguna sentencia. Quien llama ya bloqueó la clase con `bloquearClase`.
 */
export async function leerVigenciaDeClases(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
): Promise<Map<string, VigenciaEnFechas>> {
  const ids = [...new Set(claseIds.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
  const mapa = new Map<string, VigenciaEnFechas>();
  if (ids.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<FilaDeVigencia[]>`
    SELECT clases.id::text AS id, to_char(clases.vigencia_inicio, 'YYYY-MM-DD') AS vigencia_inicio,
           to_char(clases.vigencia_fin, 'YYYY-MM-DD') AS vigencia_fin
      FROM clases
     WHERE clases.academia_id = ${tx.academiaId}::uuid AND clases.id = ANY(${ids}::uuid[])`;
  for (const fila of filas) {
    mapa.set(fila.id, { vigenciaInicio: fila.vigencia_inicio, vigenciaFin: fila.vigencia_fin });
  }
  return mapa;
}

/**
 * Los ids (de los dados, ya bloqueados) cuya clase **no** se dicta en el mes: lo que las escrituras (inscripción, renovación, horario, pago tras un
 * rechazo) tratan como una clase no disponible (DT-3 y DT-7). Una clase que no se ve (no existe, otra academia) no es «no vigente»: de eso ya se ocupa
 * quien llama. Solo mira las fechas; `activo` lo decide quien ya lee la fila bloqueada.
 */
export async function clasesFueraDeVigencia(
  tx: TransaccionAcademia,
  claseIds: readonly string[],
  mes: MesDeVigencia,
): Promise<Set<string>> {
  const vigencias = await leerVigenciaDeClases(tx, claseIds);
  const fuera = new Set<string>();
  for (const [id, vigencia] of vigencias) if (!vigenciaCubreElMes(vigencia, mes)) fuera.add(id);
  return fuera;
}

/**
 * Las mismas clases, con `activo: false` las que no se dictan en el mes (031a, DT-3 y DT-7): así `validarSeleccion` (inscripción, renovación, cambio de
 * horario) responde el mismo `SELECCION_NO_VALIDA` que con una clase inactiva, sin cambiar la función pura ni distinguir los casos. Lee la vigencia de las
 * clases ya bloqueadas con `bloquearClase`; no cambia el orden ni las demás claves.
 */
export async function marcarClasesNoVigentes<T extends { id: string; activo: boolean }>(
  tx: TransaccionAcademia,
  clases: readonly T[],
  mes: MesDeVigencia,
): Promise<T[]> {
  const fuera = await clasesFueraDeVigencia(
    tx,
    clases.map((clase) => clase.id),
    mes,
  );
  return clases.map((clase) => (fuera.has(clase.id) ? { ...clase, activo: false } : clase));
}
