/** Las partes de «descargar todos» (spec 047b, criterio 36): cuántas son y qué tramo de la lista ordenada lleva cada una. Funciones puras. */
export interface Parte {
  readonly parte: number;
  readonly cantidad: number;
}

/** Las partes de `total` carnets con `tope` por archivo. Sin carnets no hay ninguna. */
export function partesDe(total: number, tope: number): Parte[] {
  return Array.from({ length: Math.ceil(total / tope) }, (_, indice) => ({
    parte: indice + 1,
    cantidad: Math.min(tope, total - indice * tope),
  }));
}

/** El tramo `[desde, hasta)` de la lista que lleva esa parte, o `null` si no existe. */
export function tramoDeParte(total: number, parte: number, tope: number): { desde: number; hasta: number } | null {
  const elegida = partesDe(total, tope)[parte - 1];
  if (!elegida) return null;
  const desde = (parte - 1) * tope;
  return { desde, hasta: desde + elegida.cantidad };
}

/** El nombre del archivo: sin nombres ni DNI. */
export function nombreDelArchivo(parte: number, partes: number): string {
  return partes === 1 ? 'carnets.pdf' : `carnets-${parte}-de-${partes}.pdf`;
}
