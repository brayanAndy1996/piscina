import type { EstadoClaseParticular } from '@aquagestion/contratos';

/**
 * Qué admite cada estado de una clase particular (spec 016, criterios 11 a 14 y 20; sección 8.8). Funciones puras que responden el 409 antes de escribir: son el espejo del
 * trigger `clases_particulares_transiciones`, que es el que lo impide de verdad. El estado decide antes que el pago: una `PAGADA` no se cancela aunque su pago no esté pendiente.
 */

/** Editar la persona, el precio y el horario: solo mientras está `CREADA` (criterio 11). */
export function sePuedeEditar(estado: EstadoClaseParticular): boolean {
  return estado === 'CREADA';
}

export type DecisionDeAutorizacion = 'AUTORIZAR' | 'YA_AUTORIZADA' | 'NO_AUTORIZABLE';

/** Autorizar (criterio 12): una `CREADA` se autoriza; una `AUTORIZADA`, `PAGADA` o `REALIZADA` responde 200 sin escribir; una `CANCELADA`, 409. */
export function decidirAutorizacion(estado: EstadoClaseParticular): DecisionDeAutorizacion {
  if (estado === 'CREADA') return 'AUTORIZAR';
  return estado === 'CANCELADA' ? 'NO_AUTORIZABLE' : 'YA_AUTORIZADA';
}

/** Reprogramar (criterio 13): solo una `AUTORIZADA` (también con un pago en verificación) o una `PAGADA`. */
export function sePuedeReprogramar(estado: EstadoClaseParticular): boolean {
  return estado === 'AUTORIZADA' || estado === 'PAGADA';
}

export type DecisionDeCancelacion = 'CANCELAR' | 'YA_CANCELADA' | 'NO_CANCELABLE' | 'PAGO_EN_VERIFICACION';

/**
 * Cancelar (criterio 14): una `CREADA` o una `AUTORIZADA` sin pago pendiente se cancela; con un pago pendiente, `PAGO_EN_VERIFICACION` (primero se rechaza el comprobante);
 * `PAGADA` o `REALIZADA`, `NO_CANCELABLE`; una `CANCELADA`, 200 sin escribir.
 */
export function decidirCancelacion(estado: EstadoClaseParticular, hayPagoPendiente: boolean): DecisionDeCancelacion {
  switch (estado) {
    case 'CANCELADA':
      return 'YA_CANCELADA';
    case 'PAGADA':
    case 'REALIZADA':
      return 'NO_CANCELABLE';
    case 'AUTORIZADA':
      return hayPagoPendiente ? 'PAGO_EN_VERIFICACION' : 'CANCELAR';
    default:
      return 'CANCELAR';
  }
}

export type DecisionDeCobro = 'COBRAR' | 'YA_PAGADA' | 'NO_COBRABLE' | 'PAGO_EN_VERIFICACION';

/**
 * Cobrar (criterio 20): `PAGADA` o `REALIZADA` ya están pagadas; `CREADA` o `CANCELADA` no se cobran (RN-13: solo lo autorizado); una `AUTORIZADA` con un pago pendiente está en
 * verificación; una `AUTORIZADA` sin pago abierto se cobra.
 */
export function decidirCobro(estado: EstadoClaseParticular, hayPagoPendiente: boolean): DecisionDeCobro {
  switch (estado) {
    case 'PAGADA':
    case 'REALIZADA':
      return 'YA_PAGADA';
    case 'CREADA':
    case 'CANCELADA':
      return 'NO_COBRABLE';
    default:
      return hayPagoPendiente ? 'PAGO_EN_VERIFICACION' : 'COBRAR';
  }
}
