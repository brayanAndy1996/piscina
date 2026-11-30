import type { MotivoDescuentoNoAplicable } from '@aquagestion/contratos';
import { type VigenciaDelDescuento, vigenteEn } from './vigencia';

/** Lo que la validación necesita de un código (una fila de `descuentos`, ya leída con su bloqueo si quien llama va a escribir). */
export interface DatosParaValidar extends VigenciaDelDescuento {
  readonly usosMaximos: number;
  readonly usosPorAlumno: number | null;
  /** Los planes del código, o `null` si vale para todos. */
  readonly planIds: readonly string[] | null;
}

/** El contexto de la validación: hoy de Lima, el plan de la matrícula, los usos del código y, si se conoce al alumno, los suyos. */
export interface ContextoDeValidacion {
  readonly hoy: string;
  readonly planId: string;
  /** Usos del código en la academia (definición «Uso» de la spec 015). */
  readonly usos: number;
  /** Usos del alumno; `null` si no se conoce al alumno (la cotización pública no comprueba `LIMITE_DEL_ALUMNO`). */
  readonly usosDelAlumno: number | null;
}

/**
 * Los motivos de rechazo de un código, en su orden (spec 015, definiciones; criterio 14): el primero que falla, o `null` si se acepta.
 *   1. `NO_EXISTE`: el código no está `activo` (uno inactivo responde igual que uno inexistente, DR-10). Que el texto no sea válido o no exista en la academia lo decide quien lo busca.
 *   2. `NO_VIGENTE`: la fecha de hoy de Lima está fuera de sus fechas.
 *   3. `NO_APLICA_AL_PLAN`: el plan elegido no está en sus planes (con `planIds` nulo aplica a todos).
 *   4. `AGOTADO`: los usos del código llegaron a `usos_maximos`.
 *   5. `LIMITE_DEL_ALUMNO`: los usos del alumno llegaron a `usos_por_alumno` (solo si se conoce al alumno y el código tiene límite por alumno).
 * Pura: no lee la base ni el reloj.
 */
export function decidirDescuento(
  fila: DatosParaValidar,
  contexto: ContextoDeValidacion,
): MotivoDescuentoNoAplicable | null {
  if (!fila.activo) return 'NO_EXISTE';
  if (!vigenteEn(fila, contexto.hoy)) return 'NO_VIGENTE';
  if (fila.planIds !== null && !fila.planIds.includes(contexto.planId)) return 'NO_APLICA_AL_PLAN';
  if (contexto.usos >= fila.usosMaximos) return 'AGOTADO';
  if (contexto.usosDelAlumno !== null && fila.usosPorAlumno !== null && contexto.usosDelAlumno >= fila.usosPorAlumno) {
    return 'LIMITE_DEL_ALUMNO';
  }
  return null;
}
