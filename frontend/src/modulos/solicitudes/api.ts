import {
  type AjustarMonto,
  type AplicarDescuento,
  CABECERA_DATOS_PAGO,
  type CancelarSolicitud,
  type CobrarEnEfectivo,
  type DatosComprobante,
  type FiltroEstadoSolicitudes,
  respuestaCobroSchema,
  respuestaListaSolicitudesSchema,
  respuestaSolicitudPanelSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';
import { jsonParaCabecera } from '../../lib/cabecera-json';

/** Llamadas del panel de solicitudes. La academia sale de la sesión: ninguna ruta la lleva (criterios 38 y 39 de 005). */

/** `buscar` ya viene validado y recortado (`buscarSolicitudesSchema`); sin él, la dirección es la de siempre. */
export async function listarSolicitudes(estado: FiltroEstadoSolicitudes, buscar?: string) {
  const ruta = `/api/solicitudes?estado=${encodeURIComponent(estado)}${buscar ? `&buscar=${encodeURIComponent(buscar)}` : ''}`;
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

/**
 * `PUT /api/solicitudes/{id}/comprobante` (023, criterio 1): recepción registra el Yape o la transferencia con la imagen como cuerpo binario y los
 * datos en `X-Pago-Datos` (JSON ASCII, como el seguimiento). 201 con el pago nuevo; 200 con lo mismo si repite la clave. El pago queda en «Pagos
 * por verificar».
 */
export async function registrarComprobante({
  id,
  datos,
  archivo,
}: {
  id: string;
  datos: DatosComprobante;
  archivo: File;
}) {
  const ruta = `/api/solicitudes/${encodeURIComponent(id)}/comprobante`;
  const respuesta = await subirArchivoConRespuesta(
    ruta,
    archivo,
    archivo.type,
    { [CABECERA_DATOS_PAGO]: jsonParaCabecera(datos) },
    respuestaCobroSchema,
  );
  return { ...respuesta.datos, repetida: respuesta.estado === 200 };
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
