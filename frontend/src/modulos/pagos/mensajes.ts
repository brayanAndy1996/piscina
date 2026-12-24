import type { PagoPendiente } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearPeriodo } from '../../lib/fechas';
import { detallesDeError } from '../solicitudes/mensajes';

/** Lo que se dice ante cada error de la verificación de pagos (criterios 46 a 49 de 007b). Textos en español y sin códigos. */

/** Los 409 que dicen que la caja no está lista: la aprobación se puede reintentar cuando quien verifica la abra. */
export function esErrorDeCajaAlAprobar(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'SIN_CAJA_ABIERTA') || esErrorDeApi(error, 409, 'CAJA_DE_OTRO_DIA');
}

export function mensajeDeAprobacion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'SIN_CAJA_ABIERTA')) return 'Abre tu caja antes de aprobar el pago.';
  if (esErrorDeApi(error, 409, 'CAJA_DE_OTRO_DIA')) {
    const { fecha } = detallesDeError(error);
    return fecha
      ? `Tu caja abierta es del ${formatearFechaCalendario(fecha)}. Ciérrala y abre la de hoy antes de aprobar el pago.`
      : 'Tu caja abierta es de otro día. Ciérrala y abre la de hoy antes de aprobar el pago.';
  }
  if (esErrorDeApi(error, 409, 'PAGO_YA_RECHAZADO')) {
    return 'Este comprobante ya se había rechazado, así que no se puede aprobar. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'DNI_DEL_PERSONAL')) {
    return 'Ya existe un usuario de la academia con el DNI de esta persona. Consulta con el administrador antes de aprobar.';
  }
  if (esErrorDeApi(error, 404)) return 'Este pago ya no existe o no es de tu academia. Actualizamos la lista.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para verificar pagos.';
  return mensajeGeneral(error);
}

/** Una aprobación a la que no tiene sentido volver a pedir desde el mismo diálogo: el pago ya no se puede aprobar o no existe. */
export function esAprobacionSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    ['PAGO_YA_RECHAZADO', 'DNI_DEL_PERSONAL'].some((codigo) => esErrorDeApi(error, 409, codigo))
  );
}

export function mensajeDeRechazo(error: unknown): string {
  if (esErrorDeApi(error, 409, 'PAGO_YA_CONFIRMADO')) {
    return 'Este pago ya se había confirmado, así que no se puede rechazar. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 404)) return 'Este pago ya no existe o no es de tu academia. Actualizamos la lista.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para verificar pagos.';
  return mensajeGeneral(error);
}

/** Un rechazo al que no tiene sentido volver a pedir: el pago ya se confirmó o no existe. */
export function esRechazoSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'PAGO_YA_CONFIRMADO') || esErrorDeApi(error, 404) || esErrorDeApi(error, 403);
}

/** Lo que se dice cuando la imagen del comprobante no llegó. */
export function mensajeDeImagen(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos la imagen de este comprobante. Actualiza la lista.';
  return `No pudimos cargar la imagen del comprobante. ${mensajeGeneral(error)}`;
}

/** El pago de una clase particular (016, criterio 22): la bandeja lo reconoce por su clave `claseParticular`; no tiene solicitud ni mes de matrícula. */
export function esClaseParticular(pago: PagoPendiente): boolean {
  return pago.claseParticular !== undefined;
}

/** Una renovación no tiene solicitud (010a, DT-10, criterio 22): la bandeja la reconoce por `solicitud: null` y porque no es de una clase particular. */
export function esRenovacion(pago: PagoPendiente): boolean {
  return pago.solicitud === null && !esClaseParticular(pago);
}

/** «15/12/2026, 10:00 a 11:00» de la clase de un pago, o `''` si el pago no es de una clase. */
export function horarioDeLaClase(pago: PagoPendiente): string {
  const clase = pago.claseParticular;
  return clase ? `${formatearFechaCalendario(clase.fecha)}, ${clase.horaInicio} a ${clase.horaFin}` : '';
}

/** El rótulo corto del pago: el código de la solicitud, «Renovación de diciembre de 2026» o «Clase particular · 15/12/2026, 10:00 a 11:00». */
export function rotuloDelPago(pago: PagoPendiente): string {
  if (esClaseParticular(pago)) return `Clase particular · ${horarioDeLaClase(pago)}`;
  return pago.solicitud?.codigo ?? `Renovación de ${formatearPeriodo(pago.periodo)}`;
}

/**
 * Cómo se nombra el pago en las etiquetas de los botones: «la solicitud AQ-7F3K9X», «la renovación de diciembre de 2026 de Mario Rojas
 * Díaz» o «la clase particular del 15/12/2026 de Mario Rojas Díaz» (con el nombre, porque dos personas pueden tener el mismo mes o día).
 */
export function descripcionDelPago(pago: PagoPendiente): string {
  const nombre = `${pago.cliente.nombres} ${pago.cliente.apellidos}`;
  if (pago.claseParticular) {
    return `la clase particular del ${formatearFechaCalendario(pago.claseParticular.fecha)} de ${nombre}`;
  }
  return pago.solicitud
    ? `la solicitud ${pago.solicitud.codigo}`
    : `la renovación de ${formatearPeriodo(pago.periodo)} de ${nombre}`;
}
