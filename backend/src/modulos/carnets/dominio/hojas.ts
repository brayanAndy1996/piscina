/**
 * Qué tarjeta va en qué sitio de cada hoja del archivo de «descargar todos» (spec 047b, criterios 39 y 40; DT-14): 3 × 3 rectángulos de corte pegados, una hoja de
 * frentes y, con dorso, la de los dorsos de esas mismas tarjetas con las columnas en espejo, para que a doble cara por el borde largo cada dorso caiga detrás de su
 * frente. Función pura.
 */
export const COLUMNAS = 3;
export const FILAS = 3;
export const TARJETAS_POR_HOJA = COLUMNAS * FILAS;

export interface Posicion {
  /** El número de la tarjeta en el archivo, desde 0. */
  readonly indice: number;
  readonly fila: number;
  readonly columna: number;
}

export interface Hoja {
  readonly cara: 'FRENTE' | 'DORSO';
  readonly posiciones: readonly Posicion[];
}

export function hojasDe(cantidad: number, conDorso: boolean): Hoja[] {
  const hojas: Hoja[] = [];
  for (let inicio = 0; inicio < cantidad; inicio += TARJETAS_POR_HOJA) {
    const frentes = Array.from({ length: Math.min(TARJETAS_POR_HOJA, cantidad - inicio) }, (_, i) => ({
      indice: inicio + i,
      fila: Math.floor(i / COLUMNAS),
      columna: i % COLUMNAS,
    }));
    hojas.push({ cara: 'FRENTE', posiciones: frentes });
    if (conDorso) {
      hojas.push({
        cara: 'DORSO',
        posiciones: frentes.map((p) => ({ ...p, columna: COLUMNAS - 1 - p.columna })),
      });
    }
  }
  return hojas;
}
