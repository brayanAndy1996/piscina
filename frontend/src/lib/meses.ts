import { MESES_MAXIMOS_DE_COBRO, periodoDeMeses } from '@aquagestion/contratos';

/**
 * Los meses (`AAAA-MM`) que se pueden pagar juntos (039, criterio 29): los dice la API y la web solo arma rachas de meses seguidos de esa lista.
 * No usa el reloj del navegador.
 */

/** Cuántos meses seguidos de `disponibles` hay desde `desde` (incluido), hasta `MESES_MAXIMOS_DE_COBRO`; 0 si `desde` no está. */
export function mesesSeguidos(disponibles: readonly string[], desde: string): number {
  const lista = new Set(disponibles);
  let cantidad = 0;
  while (cantidad < MESES_MAXIMOS_DE_COBRO && lista.has(periodoDeMeses(desde, cantidad + 1).hasta)) cantidad += 1;
  return cantidad;
}
