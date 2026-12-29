import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Lo que dice la web cuando `POST …/cuenta/reactivacion` falla (043a, criterio 12): el motivo del 409 dice qué falta. */
export function mensajeDeReactivacion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'REACTIVACION_SIN_PAGO')) {
    const motivo = (error.detalles as { motivo?: unknown } | null | undefined)?.motivo;
    if (motivo === 'PAGO_EN_REVISION') {
      return 'Su pago todavía está en revisión. Apruébalo en «Pagos por verificar» y vuelve a intentarlo.';
    }
    return 'No hay un pago confirmado después del bloqueo. Registra el pago y vuelve a intentarlo.';
  }
  if (esErrorDeApi(error, 404)) return 'No encontramos a este alumno.';
  return `No se pudo reactivar la cuenta. ${mensajeGeneral(error)}`;
}
