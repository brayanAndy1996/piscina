import { ALUMNOS_POR_PAGINA, type AlumnoDeLaLista, type ConsultaListaAlumnos } from '@aquagestion/contratos';
import { normalizarPalabra } from '../../../comun/busqueda/normalizar';

/**
 * La lista de alumnos de recepción (spec 025a, criterios 7, 8 y 11 a 14; DT-3, DT-4, DT-5, DT-18): funciones puras, sin base de datos ni Nest. El servicio lee
 * a todos los alumnos de la academia con su estado de mensualidad ya calculado y estas funciones filtran, ordenan y cortan la página en memoria.
 */

/** Cuántas palabras del texto cuentan en la búsqueda por nombre; las demás se ignoran (no es un 400). */
export const PALABRAS_MAXIMAS_DEL_TEXTO = 5;

const PATRON_DNI_BUSCADO = /^[0-9]{8}$/;

/** El texto buscado si son exactamente 8 dígitos (un DNI); si no, `null`. No hay coincidencia parcial de DNI (criterio 11). */
export function dniBuscado(texto: string | undefined): string | null {
  if (texto === undefined) return null;
  const recortado = texto.trim();
  return PATRON_DNI_BUSCADO.test(recortado) ? recortado : null;
}

/** Las primeras 5 palabras del texto, normalizadas (NFC, minúsculas, sin tildes). Vacío si no hay texto. */
export function palabrasDelTexto(texto: string | undefined): string[] {
  if (texto === undefined) return [];
  return texto
    .trim()
    .split(/\s+/)
    .filter((palabra) => palabra !== '')
    .slice(0, PALABRAS_MAXIMAS_DEL_TEXTO)
    .map(normalizarPalabra);
}

/** Un alumno de la lectura, con lo que hace falta para filtrarlo: el DNI nunca está aquí, solo si coincide con el buscado (DT-5). */
export interface AlumnoParaLista extends AlumnoDeLaLista {
  readonly coincideDni: boolean;
}

/** `true` si todas las palabras (normalizadas) están dentro de «nombres apellidos» normalizado. Sin palabras, `true`. */
export function coincidePorNombre(nombres: string, apellidos: string, palabras: readonly string[]): boolean {
  if (palabras.length === 0) return true;
  const completo = normalizarPalabra(`${nombres} ${apellidos}`);
  return palabras.every((palabra) => completo.includes(palabra));
}

/** Los filtros de la consulta (sin la página). `texto` ya está recortado. */
export type FiltrosDeLaLista = Pick<ConsultaListaAlumnos, 'texto' | 'estado' | 'nivel' | 'conFoto' | 'mensualidad'>;

/** Deja solo a los alumnos que cumplen todos los filtros (criterios 11 a 14 y 27); `SIN_MENSUALIDAD` es `mensualidad: null`. */
export function filtrarAlumnos<T extends AlumnoParaLista>(alumnos: readonly T[], filtros: FiltrosDeLaLista): T[] {
  const buscaDni = dniBuscado(filtros.texto);
  const palabras = palabrasDelTexto(filtros.texto);
  const hayTexto = palabras.length > 0;
  return alumnos.filter((alumno) => {
    if (
      hayTexto &&
      !(buscaDni !== null && alumno.coincideDni) &&
      !coincidePorNombre(alumno.nombres, alumno.apellidos, palabras)
    ) {
      return false;
    }
    // Un `CLIENTE` (solo en la vista por clase, 025b) no tiene estado de alumno ni mensualidad: con cualquiera de los dos filtros no pasa (criterio 27).
    if (alumno.estado === 'CLIENTE' && (filtros.estado !== undefined || filtros.mensualidad !== undefined))
      return false;
    if (filtros.estado !== undefined && alumno.estado !== filtros.estado) return false;
    if (filtros.nivel !== undefined && alumno.nivel !== filtros.nivel) return false;
    if (filtros.conFoto !== undefined && alumno.tieneFoto !== filtros.conFoto) return false;
    if (filtros.mensualidad !== undefined) {
      const estado = filtros.mensualidad === 'SIN_MENSUALIDAD' ? null : filtros.mensualidad;
      if (alumno.mensualidad !== estado) return false;
    }
    return true;
  });
}

const COMPARADOR = new Intl.Collator('es');

/** El orden de la lista (criterio 7, DT-4): apellidos, después nombres, con `Intl.Collator('es')`, y por `id` si empatan. No modifica la entrada. */
export function ordenarAlumnos<T extends Pick<AlumnoDeLaLista, 'id' | 'nombres' | 'apellidos'>>(
  alumnos: readonly T[],
): T[] {
  return [...alumnos].sort(
    (a, b) =>
      COMPARADOR.compare(a.apellidos, b.apellidos) ||
      COMPARADOR.compare(a.nombres, b.nombres) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** La página `pagina` (desde 1) de 50: las posiciones `50·(p−1)` a `50·p − 1`; más allá de la última, vacía (criterio 8, DT-18). */
export function paginar<T>(alumnos: readonly T[], pagina: number): T[] {
  const desde = ALUMNOS_POR_PAGINA * (pagina - 1);
  return alumnos.slice(desde, desde + ALUMNOS_POR_PAGINA);
}
