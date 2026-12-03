/**
 * El choque del entrenador (spec 016, criterio 10, DR-5): dos horarios se cruzan si `[inicio, fin)` de uno y del otro tienen un instante en común, así que 10:00–11:00 y
 * 11:00–12:00 no se cruzan. Función pura sobre instantes.
 */

export interface Intervalo {
  readonly inicio: Date;
  readonly fin: Date;
}

/** `true` si los dos intervalos `[inicio, fin)` tienen algún instante en común. */
export function seCruzan(a: Intervalo, b: Intervalo): boolean {
  return a.inicio.getTime() < b.fin.getTime() && b.inicio.getTime() < a.fin.getTime();
}
