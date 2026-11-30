import type { EstadoDescuento } from '@aquagestion/contratos';
import type { VigenciaDelDescuento } from './vigencia';

/** Lo que el estado de un código necesita de él. */
export interface DatosParaElEstado extends VigenciaDelDescuento {
  readonly usosMaximos: number;
}

/**
 * El estado de un código (spec 015, definiciones; DT-11): se calcula al leer con hoy de Lima y no se guarda. El primero que se cumpla: `INACTIVO` (no `activo`), `VENCIDO` (hoy
 * es posterior a `fecha_fin`), `PROGRAMADO` (hoy es anterior a `fecha_inicio`), `AGOTADO` (usos del código ≥ `usos_maximos`) o `VIGENTE`. Puro.
 */
export function estadoDelDescuento(fila: DatosParaElEstado, usos: number, hoy: string): EstadoDescuento {
  if (!fila.activo) return 'INACTIVO';
  if (hoy > fila.fechaFin) return 'VENCIDO';
  if (hoy < fila.fechaInicio) return 'PROGRAMADO';
  if (usos >= fila.usosMaximos) return 'AGOTADO';
  return 'VIGENTE';
}
