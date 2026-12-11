import { ALFABETO_CROCKFORD, LARGO_CODIGO } from '@aquagestion/contratos';

/**
 * La búsqueda de la lista de solicitudes (023b, criterios 32 y 33; DT-9 y DT-14 del plan): funciones puras, sin base de datos. Del texto ya
 * validado (2 a 60 caracteres, recortado, sin controles) salen hasta tres alternativas, y una solicitud coincide si se cumple cualquiera:
 *
 * - el código: el texto en mayúsculas y sin espacios es `AQ-XXXXXX`, `AQXXXXXX` o `XXXXXX`;
 * - el DNI: el texto son 8 dígitos;
 * - el nombre: cada palabra (hasta 5) aparece en «nombres apellidos», sin distinguir mayúsculas ni tildes.
 */

/** Cuántas palabras cuentan en la búsqueda por nombre; las demás se ignoran (DT-14: no es un 400). */
export const PALABRAS_MAXIMAS_DE_LA_BUSQUEDA = 5;

const PATRON_CODIGO_BUSCADO = new RegExp(`^(?:AQ-?)?([${ALFABETO_CROCKFORD}]{${LARGO_CODIGO}})$`);
const PATRON_DNI_BUSCADO = /^[0-9]{8}$/;

/** Letras con tilde (y la ñ) que se comparan como su letra base, en minúsculas. */
const CON_TILDE = 'áéíóúüñ';
const SIN_TILDE = 'aeiouun';

/**
 * Las mismas letras en SQL, en mayúsculas y minúsculas: `translate(…)` las pasa a la letra base en cualquier configuración de la base (un
 * `lower` solo no convertiría una `Ñ` en una base con otra ordenación). Se usan en `panel-solicitudes.ts`.
 */
export const SQL_CON_TILDE = `${CON_TILDE.toUpperCase()}${CON_TILDE}`;
export const SQL_SIN_TILDE = `${SIN_TILDE.toUpperCase()}${SIN_TILDE}`;

/** Una palabra en minúsculas y sin tildes: lo mismo que `lower(translate(…))` hace con el nombre en la base. */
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

export interface BusquedaDeSolicitudes {
  /** El código `AQ-XXXXXX` completo si el texto lo es. */
  readonly codigo: string | null;
  /** El DNI si el texto son 8 dígitos. */
  readonly dni: string | null;
  /** Los patrones de `LIKE` (`%palabra%`, normalizada y escapada) de las primeras 5 palabras: todas deben aparecer en el nombre. */
  readonly patronesDeNombre: readonly string[];
}

/** Descompone el texto de la búsqueda (ya validado) en sus alternativas. */
export function descomponerBusqueda(texto: string): BusquedaDeSolicitudes {
  const recortado = texto.trim();
  const sinEspacios = recortado.replace(/\s+/g, '').toUpperCase();
  const sufijo = PATRON_CODIGO_BUSCADO.exec(sinEspacios)?.[1];
  const palabras = recortado
    .split(/\s+/)
    .filter((palabra) => palabra !== '')
    .slice(0, PALABRAS_MAXIMAS_DE_LA_BUSQUEDA);
  return {
    codigo: sufijo === undefined ? null : `AQ-${sufijo}`,
    dni: PATRON_DNI_BUSCADO.test(recortado) ? recortado : null,
    patronesDeNombre: palabras.map((palabra) => `%${escaparParaLike(normalizarPalabra(palabra))}%`),
  };
}
