/**
 * Montos en soles (D-03: los precios ya incluyen IGV). La API los entrega como texto (`"120.00"`) y la web los trabaja siempre como
 * texto: nunca se convierten a `number`, para que no pasen por coma flotante (criterio 10 de 004).
 */

const PATRON_MONTO = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;

/** El monto con dos decimales (`"120"` es `"120.00"`, `"120.5"` es `"120.50"`), o `null` si el texto no es un monto. Solo texto. */
export function normalizarMonto(texto: string): string | null {
  const partes = PATRON_MONTO.exec(texto);
  if (!partes) return null;
  const entera = (partes[1] ?? '').replace(/^0+(?=[0-9])/, '');
  return `${entera}.${(partes[2] ?? '').padEnd(2, '0')}`;
}

/** Si dos textos son el mismo monto (`"120"` y `"120.00"`). Un texto que no es un monto solo es igual a sí mismo. */
export function sonMismoMonto(a: string, b: string): boolean {
  const normalA = normalizarMonto(a);
  const normalB = normalizarMonto(b);
  return normalA === null || normalB === null ? a === b : normalA === normalB;
}

/** `"120.00"` como `S/ 120.00`, con coma de millares (`S/ 1,200.00`). Vive en los contratos: la usan también el PDF del cierre y la API (PQ10 de 006). */
export { formatearSoles } from '@aquagestion/contratos';

/**
 * Un monto de lectura: la parte entera sin tope de cifras ni ceros a la izquierda (salvo `0`) y uno o dos decimales, sin negativos. No hay
 * tope de cifras porque una suma de montos grandes (tres de `9999999999.99`) se vuelve a pasar como total: `bigint` no se desborda y el
 * límite de lo que llega lo pone la API.
 */
const PATRON_MONTO_DE_SUMA = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/;

function centimosDe(texto: string): bigint {
  if (typeof texto !== 'string' || !PATRON_MONTO_DE_SUMA.test(texto)) {
    throw new RangeError('Un monto no tiene el formato de un monto en soles.');
  }
  const [enteros = '0', decimales = ''] = texto.split('.');
  return BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0') || '0');
}

function centimosATexto(centimos: bigint): string {
  return `${(centimos / 100n).toString()}.${(centimos % 100n).toString().padStart(2, '0')}`;
}

/**
 * La suma de montos de texto, con dos decimales, hecha en céntimos enteros (`bigint`): `"0.10"` más `"0.20"` da `"0.30"` y nunca
 * `0.30000000000000004` (DT-20 de 021b). Sin montos da `"0.00"`. Un texto que no es un monto lanza `RangeError`, como `restarMontos`.
 */
export function sumarMontos(...montos: string[]): string {
  return centimosATexto(montos.reduce((total, monto) => total + centimosDe(monto), 0n));
}

/**
 * Qué parte del total es `parte`, como entero de 0 a 100 redondeado al más cercano (`(parte × 100 + total / 2) / total` en `bigint`). Con
 * total cero da 0. Sirve para el relleno de una barra: las partes pueden no sumar 100 por el redondeo y cada barra lleva su monto en texto.
 */
export function parteDelTotal(parte: string, total: string): number {
  const centimosParte = centimosDe(parte);
  const centimosTotal = centimosDe(total);
  if (centimosTotal === 0n) return 0;
  const porcentaje = (centimosParte * 100n + centimosTotal / 2n) / centimosTotal;
  return Number(porcentaje > 100n ? 100n : porcentaje);
}
