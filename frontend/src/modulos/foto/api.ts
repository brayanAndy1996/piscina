import { CABECERA_TOKEN_SOLICITUD } from '@aquagestion/contratos';
import { subirArchivo } from '../../api/cliente';

/**
 * `PUT /api/a/{nombreCorto}/solicitudes/foto` (criterio 34 de 005): la imagen como cuerpo binario, su tipo en `Content-Type` y el token de
 * la solicitud en `X-Token-Solicitud`. El token solo viaja en la cabecera: nunca en la dirección.
 */
export async function subirFoto(nombreCorto: string, token: string, archivo: File): Promise<void> {
  const ruta = `/api/a/${encodeURIComponent(nombreCorto)}/solicitudes/foto`;
  await subirArchivo(ruta, archivo, archivo.type, { [CABECERA_TOKEN_SOLICITUD]: token });
}

/**
 * A quién se le pone la foto desde el panel: un alumno o la solicitud de un alumno (criterios 22 y 23 de 008), un entrenador elegido por el
 * personal o el propio entrenador, que no lleva id porque la API usa la sesión (spec 047a, criterios 9 y 10).
 */
export type DestinoDeFoto = { tipo: 'alumno' | 'solicitud' | 'entrenador'; id: string } | { tipo: 'mi-carnet' };

function rutaDeLaFoto(destino: DestinoDeFoto): string {
  if (destino.tipo === 'mi-carnet') return '/api/mi-carnet-entrenador/foto';
  const base = { alumno: 'alumnos', solicitud: 'solicitudes', entrenador: 'carnets/entrenadores' }[destino.tipo];
  return `/api/${base}/${encodeURIComponent(destino.id)}/foto`;
}

/**
 * `PUT` de la foto (008b y 047a): la imagen como cuerpo binario (`image/jpeg` o `image/png`), sin más cabeceras. La academia sale de la sesión.
 * Responde 204; 400 `IMAGEN_NO_VALIDA`, 413 `CARGA_EXCESIVA`, 404 y 409 son `ErrorDeApi`.
 */
export async function subirFotoDelPanel(destino: DestinoDeFoto, imagen: Blob): Promise<void> {
  await subirArchivo(rutaDeLaFoto(destino), imagen, imagen.type);
}
