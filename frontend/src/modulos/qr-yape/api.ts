import { CABECERA_TOKEN_SOLICITUD, respuestaQrYapeSchema } from '@aquagestion/contratos';
import { enviarSinRespuesta, pedirArchivo, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';

/** Llamadas del QR de Yape de la academia (lote 037b, cambio 6). La imagen guardada es siempre un PNG. */

const TIPO_DEL_QR = 'image/png';

/** `GET /api/configuracion/qr-yape`: las medidas y la fecha del QR vigente, o `null` sin QR. Solo el administrador. */
export async function obtenerQrYape() {
  return (await pedirJson('/api/configuracion/qr-yape', respuestaQrYapeSchema)).datos.qrYape;
}

/** `PUT /api/configuracion/qr-yape`: la imagen (`image/jpeg` o `image/png`) como cuerpo binario. */
export async function subirQrYape(imagen: File) {
  const respuesta = await subirArchivoConRespuesta(
    '/api/configuracion/qr-yape',
    imagen,
    imagen.type,
    {},
    respuestaQrYapeSchema,
    [200],
  );
  return respuesta.datos.qrYape;
}

/** `DELETE /api/configuracion/qr-yape`: responde 204, haya o no QR. */
export async function quitarQrYape(): Promise<void> {
  await enviarSinRespuesta('DELETE', '/api/configuracion/qr-yape');
}

/** La imagen para el personal que cobra (criterio 6.5): la de la academia de la sesión. */
export function pedirQrDelPersonal(senal: AbortSignal): Promise<Blob> {
  return pedirArchivo('/api/qr-yape', TIPO_DEL_QR, senal);
}

/** La imagen para quien paga (criterio 6.6): el token de su solicitud viaja solo en la cabecera, nunca en la dirección. */
export function pedirQrDeSolicitud(nombreCorto: string, token: string, senal: AbortSignal): Promise<Blob> {
  const ruta = `/api/a/${encodeURIComponent(nombreCorto)}/solicitudes/qr-yape`;
  return pedirArchivo(ruta, TIPO_DEL_QR, senal, { [CABECERA_TOKEN_SOLICITUD]: token });
}
