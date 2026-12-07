import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearDiaDeCaja } from './formato';

/** Lo que se dice ante cada error de los pagos a entrenadores (criterios 12 a 14 y 18 de 019). Los textos van en español y sin códigos. */

const detallesSchema = z.looseObject({
  fecha: z.string().optional(),
  disponible: z.string().optional(),
});

function detallesDe(error: unknown): { fecha?: string | undefined; disponible?: string | undefined } {
  if (!esErrorDeApi(error, 409)) return {};
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data : {};
}

export const MENSAJE_ENTRENADOR_NO_VALIDO =
  'Ese usuario ya no es un entrenador de tu academia. Elige otro de la lista.';
export const MENSAJE_SIN_CAJA_ABIERTA =
  'No hay caja abierta. Abre la caja del día para pagar desde caja o registra el pago como «Externo».';
export const MENSAJE_PAGO_YA_REGISTRADO =
  'Ese envío ya se había registrado con otros datos. Actualizamos la lista: revisa cómo quedó.';

/** Un error que ya no tiene salida desde el mismo diálogo: la clave del envío ya se usó con otros datos. La página se actualiza y lo dice. */
export function esErrorQueCierraElRegistro(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'CLAVE_YA_USADA');
}

/** El mensaje general de `POST /api/pagos-entrenadores`. Los 400 con campo se muestran en su campo (`erroresPorCampo`). */
export function mensajeDeRegistroDePago(error: unknown): string {
  const { fecha, disponible } = detallesDe(error);
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) return MENSAJE_PAGO_YA_REGISTRADO;
  if (esErrorDeApi(error, 409, 'ENTRENADOR_NO_VALIDO')) return MENSAJE_ENTRENADOR_NO_VALIDO;
  if (esErrorDeApi(error, 409, 'SIN_CAJA_ABIERTA')) return MENSAJE_SIN_CAJA_ABIERTA;
  if (esErrorDeApi(error, 409, 'CAJA_DE_OTRO_DIA')) {
    const dia = fecha ? ` del ${formatearDiaDeCaja(fecha)}` : ' de otro día';
    return `La caja abierta es${dia}: solo se puede cerrar. Ciérrala y abre la de hoy para pagar desde caja, o registra el pago como «Externo».`;
  }
  if (esErrorDeApi(error, 409, 'EFECTIVO_INSUFICIENTE')) {
    return disponible
      ? `No hay tanto efectivo en la caja: solo hay ${formatearSoles(disponible)}. Baja el monto o registra el pago como «Externo».`
      : 'No hay tanto efectivo en la caja. Baja el monto o registra el pago como «Externo».';
  }
  if (esErrorDeApi(error, 403, 'SIN_PERMISO')) return 'No tienes permiso para registrar pagos a entrenadores.';
  return mensajeGeneral(error);
}

export const MENSAJE_PAGO_NO_ENCONTRADO = 'Ese pago ya no existe o no es de tu academia. Actualizamos la lista.';

/** Si anular ya no tiene salida desde el diálogo: el pago no existe. */
export function esAnulacionSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 404);
}

/** El mensaje general de `POST /api/pagos-entrenadores/{id}/anulacion`. El motivo inválido se muestra en su campo. */
export function mensajeDeAnulacionDePago(error: unknown): string {
  if (esErrorDeApi(error, 404)) return MENSAJE_PAGO_NO_ENCONTRADO;
  if (esErrorDeApi(error, 403, 'SIN_PERMISO')) return 'No tienes permiso para anular pagos a entrenadores.';
  return mensajeGeneral(error);
}

/** Lo que se dice si la lista no carga. */
export function mensajeDeLaLista(error: unknown): string {
  return `No se pudieron cargar los pagos. ${mensajeGeneral(error)}`;
}
