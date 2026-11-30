import {
  CABECERA_CLAVE_IDEMPOTENCIA,
  consentimientoImagenSchema,
  miMultimediaSchema,
  multimediaDelAlumnoSchema,
  respuestaConsentimientoImagenSchema,
  respuestaMultimediaSchema,
} from '@aquagestion/contratos';
import { enviarArchivoConRespuesta, enviarJson, enviarSinRespuesta, pedirJson } from '../../api/cliente';

/**
 * Llamadas de las fotos, el consentimiento de imagen y la galería (spec 014a). La academia y la persona salen de la sesión; las respuestas se validan
 * con los contratos. Los archivos no se piden por aquí: se muestran con `<img src>` y la cookie de la sesión viaja sola (`rutaDeFoto`).
 */

/** Quién pide la foto: el personal (administrador o entrenador) o el alumno de la sesión. Cada uno tiene su familia de rutas (criterio 3). */
export type OrigenDeFotos = 'personal' | 'propio';

/** La dirección de la foto o de su miniatura. Lleva el `id` de la foto y nada más: la API decide con la sesión si se sirve (criterios 6 y 19). */
export function rutaDeFoto(origen: OrigenDeFotos, id: string, tipo: 'archivo' | 'miniatura'): string {
  const base = origen === 'propio' ? '/api/mi-panel/multimedia' : '/api/multimedia';
  return `${base}/${encodeURIComponent(id)}/${tipo}`;
}

/** `GET /api/multimedia/alumnos/{id}`: las fotos que la sesión ve del alumno, el mes en curso y cuántas lleva este mes (criterio 17). */
export async function obtenerFotosDelAlumno(alumnoId: string) {
  return (await pedirJson(`/api/multimedia/alumnos/${encodeURIComponent(alumnoId)}`, multimediaDelAlumnoSchema)).datos;
}

/** `GET /api/mi-panel/multimedia`: la galería del alumno de la sesión; no lleva ningún id (criterio 18). */
export async function obtenerMisFotos() {
  return (await pedirJson('/api/mi-panel/multimedia', miMultimediaSchema)).datos;
}

/**
 * `POST /api/multimedia/alumnos/{id}`: la foto como cuerpo binario (`image/jpeg` o `image/png`) y la clave de idempotencia en su cabecera (criterio 9).
 * Responde 201 con la foto nueva, o 200 con la misma si esa clave ya la había subido.
 */
export async function subirFoto({ alumnoId, imagen, clave }: { alumnoId: string; imagen: Blob; clave: string }) {
  const ruta = `/api/multimedia/alumnos/${encodeURIComponent(alumnoId)}`;
  const respuesta = await enviarArchivoConRespuesta(
    'POST',
    ruta,
    imagen,
    imagen.type,
    { [CABECERA_CLAVE_IDEMPOTENCIA]: clave },
    respuestaMultimediaSchema,
  );
  return respuesta.datos.multimedia;
}

/** `DELETE /api/multimedia/{id}` (criterio 21): 204. Un segundo borrado de la misma foto responde 404. */
export async function borrarFoto(id: string): Promise<void> {
  await enviarSinRespuesta('DELETE', `/api/multimedia/${encodeURIComponent(id)}`);
}

/** `GET /api/alumnos/{id}/consentimiento-imagen`: el consentimiento de imagen vigente del alumno (criterio 23). */
export async function obtenerConsentimientoImagen(alumnoId: string) {
  return (
    await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/consentimiento-imagen`, consentimientoImagenSchema)
  ).datos;
}

/** `POST /api/alumnos/{id}/consentimiento-imagen`: registra la autorización o la revocación (criterio 24). 201 si escribió, 200 si ya estaba así. */
export async function registrarConsentimientoImagen({ alumnoId, aceptado }: { alumnoId: string; aceptado: boolean }) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/consentimiento-imagen`;
  return (await enviarJson('POST', ruta, { aceptado }, respuestaConsentimientoImagenSchema, [200, 201])).datos.vigente;
}
