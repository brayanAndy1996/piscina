import type { AvisoDeLimite } from '@aquagestion/contratos';

/** «Academia llena» (spec 049, «Definiciones»): tiene límite y sus lugares tomados son iguales o mayores que el límite. */
export function estaLlena(limite: number | null, tomados: number): boolean {
  return limite !== null && tomados >= limite;
}

/**
 * El aviso del consumo (criterio 19, DR-6): `COMPLETO` se mide con los lugares tomados, que es lo que de verdad bloquea; `CERCA`, con los alumnos activos que se ven: llegan al 90 % del límite.
 * La comparación es con enteros (`activos × 10 ≥ limite × 9`): sin coma flotante.
 */
export function avisoDeLimite(consumo: { limite: number | null; activos: number; tomados: number }): AvisoDeLimite {
  const { limite, activos, tomados } = consumo;
  if (limite === null) return 'NINGUNO';
  if (estaLlena(limite, tomados)) return 'COMPLETO';
  return activos * 10 >= limite * 9 ? 'CERCA' : 'NINGUNO';
}
