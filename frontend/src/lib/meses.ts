import { periodoDeMeses } from '@aquagestion/contratos';

/**
 * Los meses (`AAAA-MM`) que se pueden pagar juntos (039, criterio 29): los dice la API y la web solo arma rachas de meses seguidos de esa lista.
 * No usa el reloj del navegador.
 */

export const MESES_DE_UNA_VEZ = 12;

/** Cuántos meses seguidos de `disponibles` hay desde `desde` (incluido), hasta 12; 0 si `desde` no está. */
export function mesesSeguidos(disponibles: readonly string[], desde: string): number {
  const lista = new Set(disponibles);
  let cantidad = 0;
  while (cantidad < MESES_DE_UNA_VEZ && lista.has(periodoDeMeses(desde, cantidad + 1).hasta)) cantidad += 1;
  return cantidad;
}
