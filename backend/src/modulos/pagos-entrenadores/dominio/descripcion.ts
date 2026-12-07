import { LIMITES_CAJA } from '@aquagestion/contratos';

/**
 * La descripción del egreso de un pago a un entrenador desde caja (spec 019, criterio 12; DT-7): `Pago a entrenador: {nombres} {apellidos} ({MM}/{AAAA})`. La secretaria sabe así a quién salió el dinero.
 * La descripción de un egreso tiene como mucho 200 unidades UTF-16 (`LIMITES_CAJA.descripcion.max`): si el nombre no cabe, se corta sin partir un par sustituto y se termina en `…` antes del periodo. Los
 * nombres ya pasaron las reglas de texto de 002, así que el corte no deja caracteres inválidos. Función pura.
 */

const PREFIJO = 'Pago a entrenador: ';
const ELIPSIS = '…';

/** `'2026-11'` es `'11/2026'`. */
function periodoParaMostrar(periodo: string): string {
  return `${periodo.slice(5, 7)}/${periodo.slice(0, 4)}`;
}

/** ¿La unidad es la primera mitad de un par sustituto (un emoji, por ejemplo)? */
function esSustitutoAlto(unidad: number): boolean {
  return unidad >= 0xd800 && unidad <= 0xdbff;
}

/** Corta `texto` a como mucho `unidades` unidades UTF-16 sin dejar un sustituto alto al final (el par se quita entero). */
function cortarSinPartir(texto: string, unidades: number): string {
  if (texto.length <= unidades) return texto;
  let fin = Math.max(0, unidades);
  if (fin > 0 && esSustitutoAlto(texto.charCodeAt(fin - 1))) fin -= 1;
  return texto.slice(0, fin);
}

/**
 * La descripción del egreso para el entrenador (`nombres` y `apellidos`, tal como están guardados) y el periodo (`AAAA-MM`). Con un nombre que no cabe en 200 unidades, el nombre completo se acorta a lo que
 * quede (sin partir un par sustituto ni dejar un espacio antes de los puntos suspensivos) y se agrega `…`.
 */
export function descripcionDelEgreso(entrenador: { nombres: string; apellidos: string }, periodo: string): string {
  const sufijo = ` (${periodoParaMostrar(periodo)})`;
  const nombre = `${entrenador.nombres} ${entrenador.apellidos}`;
  const completa = `${PREFIJO}${nombre}${sufijo}`;
  if (completa.length <= LIMITES_CAJA.descripcion.max) return completa;
  const disponible = LIMITES_CAJA.descripcion.max - PREFIJO.length - sufijo.length - ELIPSIS.length;
  return `${PREFIJO}${cortarSinPartir(nombre, disponible).trimEnd()}${ELIPSIS}${sufijo}`;
}
