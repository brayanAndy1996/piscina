// spec: 040-cierre-caja (pruebas protegidas)
import { expect } from 'vitest';
import {
  CLAVES_DESGLOSE,
  COLUMNAS_DE_DESGLOSE,
  type Desglose,
  DESGLOSE_CERO,
  type FilaCierre,
  leerCierres,
  type Objeto,
} from './caja';

/**
 * Ayudantes de las pruebas protegidas de la 040 (criterios 6, 10 a 14 y 17 a 21), sobre los de `caja.ts`: el desglose escrito
 * denominación por denominación, el cierre de una respuesta y los cierres guardados con su desglose. Solo SQL y contratos
 * públicos: nada de la implementación.
 */

/** Las once denominaciones, en cero salvo las indicadas. */
export const desglose = (parcial: Partial<Desglose> = {}): Desglose => ({ ...DESGLOSE_CERO, ...parcial });

export type ResultadoDeCierre = 'CUADRA' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO';

/** El cierre de la 040: el de siempre más el desglose (no en las listas), los declarados, las diferencias y quién recibió. */
export interface Cierre040 extends Objeto {
  montoDeclarado: string;
  diferencia: string;
  resultado: ResultadoDeCierre;
  desglose?: Desglose;
  declaradoYape: string;
  declaradoTransferencia: string;
  diferenciaYape: string;
  diferenciaTransferencia: string;
  diferenciaTotal: string;
  recibidoPor: string;
}

/** Los campos que el cierre suma en todas las lecturas (criterios 17, 18 y 20), sin el desglose. */
export const CAMPOS_DE_LOS_TRES_METODOS = [
  'montoDeclarado',
  'diferencia',
  'resultado',
  'declaradoYape',
  'declaradoTransferencia',
  'diferenciaYape',
  'diferenciaTransferencia',
  'diferenciaTotal',
  'recibidoPor',
] as const;

export function camposDeLosTres(cierre: unknown): Objeto {
  expect(cierre, 'falta el cierre en la respuesta').toBeTruthy();
  const objeto = cierre as Objeto;
  return Object.fromEntries(CAMPOS_DE_LOS_TRES_METODOS.map((campo) => [campo, objeto[campo]]));
}

/** El último cierre de la `caja` de una respuesta `{ caja }`. */
export function ultimoCierreDe(respuesta: { status: number; texto: string; body: Objeto | null }): Cierre040 {
  const caja = respuesta.body?.['caja'] as { cierres?: Cierre040[] } | undefined;
  const cierre = caja?.cierres?.at(-1);
  expect(cierre, `la respuesta (HTTP ${respuesta.status}) no trae un cierre: ${respuesta.texto}`).toBeTruthy();
  return cierre as Cierre040;
}

export type FilaCierreConDesglose = FilaCierre & { desglose: Desglose };

/** Los cierres de la academia, con las once columnas juntas en `desglose` (como las devuelve la API). */
export async function leerCierresConDesglose(academiaId: string): Promise<FilaCierreConDesglose[]> {
  const filas = await leerCierres(academiaId);
  return filas.map((fila) => ({
    ...fila,
    desglose: Object.fromEntries(
      CLAVES_DESGLOSE.map((clave) => [clave, (fila as unknown as Objeto)[COLUMNAS_DE_DESGLOSE[clave]]]),
    ) as Desglose,
  }));
}
