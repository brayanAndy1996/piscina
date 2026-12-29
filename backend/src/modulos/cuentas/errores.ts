import type { MotivoSinReactivacion } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

/** 409 `REACTIVACION_SIN_PAGO` (criterio 12): no hay un pago confirmado después del bloqueo que abra la cuenta. No se escribe nada. */
export function reactivacionSinPago(motivo: MotivoSinReactivacion): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'REACTIVACION_SIN_PAGO',
    motivo === 'PAGO_EN_REVISION'
      ? 'El pago todavía está en revisión. Apruébalo antes de reactivar la cuenta.'
      : 'Para reactivar la cuenta, primero hay que registrar el pago.',
    { motivo },
  );
}
