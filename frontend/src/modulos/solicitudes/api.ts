import {
  type AjustarMonto,
  type AplicarDescuento,
  type CancelarSolicitud,
  type CobrarEnEfectivo,
  type FiltroEstadoSolicitudes,
  respuestaCobroSchema,
  respuestaListaSolicitudesSchema,
  respuestaSolicitudPanelSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas del panel de solicitudes. La academia sale de la sesión: ninguna ruta la lleva (criterios 38 y 39 de 005). */

export async function listarSolicitudes(estado: FiltroEstadoSolicitudes) {
  const ruta = `/api/solicitudes?estado=${encodeURIComponent(estado)}`;
  return (await pedirJson(ruta, respuestaListaSolicitudesSchema)).datos.solicitudes;
}

export async function cancelarSolicitud({ id, datos }: { id: string; datos: CancelarSolicitud }) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/cancelar`;
  return (await enviarJson('POST', ruta, datos, respuestaSolicitudPanelSchema, [200])).datos.solicitud;
}

/** 201 con el pago nuevo; 200 con el mismo resultado si es el reintento de la misma clave (criterio 17). */
export async function cobrarEnEfectivo({ id, datos }: { id: string; datos: CobrarEnEfectivo }) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/pago-efectivo`;
  return (await enviarJson('POST', ruta, datos, respuestaCobroSchema, [200, 201])).datos;
}

/** Solo el administrador (RN-25). Repetir el mismo monto y motivo responde 200 sin cambiar nada (criterio 11). */
export async function ajustarMonto({ id, datos }: { id: string; datos: AjustarMonto }) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/ajuste-monto`;
  return (await enviarJson('POST', ruta, datos, respuestaSolicitudPanelSchema, [200])).datos.solicitud;
}

/** Aplica (o reemplaza) el código de descuento de una solicitud sin pagar (015, criterio 21). Responde la solicitud con su monto nuevo y su `descuento`. */
export async function aplicarDescuento({ id, datos }: { id: string; datos: AplicarDescuento }) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/descuento`;
  return (await enviarJson('PUT', ruta, datos, respuestaSolicitudPanelSchema, [200])).datos.solicitud;
}

/** Quita el código de descuento de una solicitud sin pagar (015, criterio 21). Sin cuerpo. */
export async function quitarDescuento({ id }: { id: string }) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/descuento`;
  return (await enviarJson('DELETE', ruta, undefined, respuestaSolicitudPanelSchema, [200])).datos.solicitud;
}
