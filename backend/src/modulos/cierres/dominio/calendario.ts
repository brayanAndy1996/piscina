/**
 * Aritmética de calendario de los cierres (spec 017a). Las fechas son `AAAA-MM-DD` de Lima, sin zona: se cuentan como días del calendario y nunca con instantes, así que ni la zona del
 * proceso ni la de la base las mueven. Funciones puras.
 */

const MILISEGUNDOS_POR_DIA = 86_400_000;

/** El instante UTC de la medianoche de `AAAA-MM-DD`, sin zona (`setUTCFullYear` no desplaza los años 0 a 99). */
function medianocheUtc(fecha: string, dias = 0): Date {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const resultado = new Date(0);
  resultado.setUTCFullYear(anio, mes - 1, dia + dias);
  return resultado;
}

/** `AAAA-MM-DD` de `fecha` más `dias` días del calendario. */
export function sumarDias(fecha: string, dias: number): string {
  const resultado = medianocheUtc(fecha, dias);
  return `${String(resultado.getUTCFullYear()).padStart(4, '0')}-${String(resultado.getUTCMonth() + 1).padStart(2, '0')}-${String(resultado.getUTCDate()).padStart(2, '0')}`;
}

/** Los días del calendario de `desde` a `hasta` (negativo si `hasta` es anterior). Se cuentan como diferencia de días y no comparando textos. */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((medianocheUtc(hasta).getTime() - medianocheUtc(desde).getTime()) / MILISEGUNDOS_POR_DIA);
}

/** La primera y la última fecha que PostgreSQL y `fechaSchema` aceptan (años 0001 a 9999). */
export const FECHA_MINIMA = '0001-01-01';
export const FECHA_MAXIMA = '9999-12-31';

/** Como `sumarDias`, pero sin salirse del calendario que acepta la API: antes del año 0001 da `FECHA_MINIMA` y después del 9999, `FECHA_MAXIMA`. */
export function sumarDiasAcotado(fecha: string, dias: number): string {
  const anio = medianocheUtc(fecha, dias).getUTCFullYear();
  if (anio < 1) return FECHA_MINIMA;
  if (anio > 9999) return FECHA_MAXIMA;
  return sumarDias(fecha, dias);
}
