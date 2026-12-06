import type { EstadoClaseRecuperable, EstadoVisibleRecuperable } from '@aquagestion/contratos';

/**
 * El estado visible y los disponibles de una habilitación (spec 018a, criterio 10; DT-2). Se calculan al leer con «hoy» de Lima (`AAAA-MM-DD`): no hay tarea programada ni estados que sincronizar.
 * Funciones puras.
 */

export interface DatosDeHabilitacion {
  readonly estado: EstadoClaseRecuperable;
  readonly cantidad: number;
  readonly usadas: number;
  /** `AAAA-MM-DD`. */
  readonly fechaLimite: string;
}

/**
 * `ANULADA` si está anulada; si no, `VENCIDA` si `hoy > fecha_limite` (la fecha límite de hoy todavía vale); si no, `AGOTADA` si `usadas = cantidad`; si no, `VIGENTE`. Las fechas `AAAA-MM-DD` se comparan
 * como texto (años de cuatro cifras).
 */
export function estadoVisible(habilitacion: DatosDeHabilitacion, hoy: string): EstadoVisibleRecuperable {
  if (habilitacion.estado === 'ANULADA') return 'ANULADA';
  if (hoy > habilitacion.fechaLimite) return 'VENCIDA';
  if (habilitacion.usadas >= habilitacion.cantidad) return 'AGOTADA';
  return 'VIGENTE';
}

/**
 * `cantidad − usadas − apartadas` si el estado visible es `VIGENTE`; en cualquier otro, 0 (nunca negativo). `apartadas` son las agendadas que apartan una unidad (018b); en la 018a, 0.
 */
export function disponibles(habilitacion: DatosDeHabilitacion, hoy: string, apartadas = 0): number {
  return estadoVisible(habilitacion, hoy) === 'VIGENTE'
    ? Math.max(0, habilitacion.cantidad - habilitacion.usadas - apartadas)
    : 0;
}
