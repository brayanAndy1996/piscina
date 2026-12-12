/**
 * Normalización de texto para buscar por nombre (spec 023b, criterios 32 y 33; spec 025a, criterio 11; DT-5): funciones puras, sin base de datos. La comparten
 * la búsqueda de solicitudes y la lista de alumnos.
 */

/** Letras con tilde (y la ñ) que se comparan como su letra base, en minúsculas. */
export const CON_TILDE = 'áéíóúüñ';
export const SIN_TILDE = 'aeiouun';

/** Una palabra en minúsculas y sin tildes, con el texto en NFC (un nombre guardado en NFD también se encuentra): lo mismo que `lower(translate(…))` hace en la base. */
export function normalizarPalabra(palabra: string): string {
  let resultado = '';
  for (const letra of palabra.normalize('NFC').toLowerCase()) {
    const posicion = CON_TILDE.indexOf(letra);
    resultado += posicion === -1 ? letra : SIN_TILDE.charAt(posicion);
  }
  return resultado;
}

/** Escapa `\`, `%` y `_` para que el `LIKE` (con `ESCAPE '\'`) los busque como texto. */
export function escaparParaLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (caracter) => `\\${caracter}`);
}
