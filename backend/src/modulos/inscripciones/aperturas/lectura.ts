import type { TransaccionAcademia } from '../../../infraestructura/prisma';
import { anioYMesEnLima } from '../../../comun/fechas';
import { type MesDeCalendario, mesSiguiente, textoDelMes } from '../../mensualidades/dominio/ventana';

/**
 * Lecturas de las aperturas anticipadas de la inscripción (spec 031b, criterio 14). Sin Nest: cualquier módulo las usa dentro de la transacción de su operación.
 * `abre_el` sale como texto `AAAA-MM-DD` (una fecha de Lima, sin zona). Una fila con `abre_el` nula equivale a no tener apertura.
 */

/**
 * La fecha de apertura del mes dado (`abre_el`, `AAAA-MM-DD`) de la academia de la transacción, o `null` si no hay fila o la fila no tiene apertura. Sin bloqueo (DT-11): la apertura
 * se lee en la misma transacción que la configuración, y un cambio confirmado vale para la petición siguiente.
 */
export async function leerAperturaDe(tx: TransaccionAcademia, mes: MesDeCalendario): Promise<string | null> {
  const filas = await tx.cliente.$queryRaw<{ abre_el: string | null }[]>`
    SELECT to_char(abre_el, 'YYYY-MM-DD') AS abre_el
      FROM aperturas_inscripcion
     WHERE academia_id = ${tx.academiaId}::uuid AND anio = ${mes.anio}::smallint AND mes = ${mes.mes}::smallint`;
  return filas[0]?.abre_el ?? null;
}

/**
 * La apertura de M+1 con «ahora» (el mes que sigue al mes de Lima de `ahora`), o `null`. Es la que deciden `mesSiguienteAbierto`, `inicioInscripcionMesSiguiente` y `mesesPermitidos`: una apertura de
 * otro mes no abre nada (031b, criterio 16). Sin bloqueo y en la transacción de la operación (DT-11).
 */
export function leerAperturaDelMesSiguiente(tx: TransaccionAcademia, ahora: Date): Promise<string | null> {
  return leerAperturaDe(tx, mesSiguiente(anioYMesEnLima(ahora)));
}

/** Las aperturas de varios meses de la academia de la transacción, por `AAAA-MM`, solo las que tienen fecha. Una sola consulta, sin bloqueo. */
export async function leerAperturasDe(
  tx: TransaccionAcademia,
  meses: readonly MesDeCalendario[],
): Promise<Map<string, string>> {
  const claves = meses.map(({ anio, mes }) => anio * 12 + mes);
  const filas = await tx.cliente.$queryRaw<{ anio: number; mes: number; abre_el: string }[]>`
    SELECT anio::int AS anio, mes::int AS mes, to_char(abre_el, 'YYYY-MM-DD') AS abre_el
      FROM aperturas_inscripcion
     WHERE academia_id = ${tx.academiaId}::uuid AND abre_el IS NOT NULL AND (anio::int * 12 + mes::int) = ANY(${claves}::int[])`;
  return new Map(filas.map((fila) => [textoDelMes(fila), fila.abre_el]));
}
