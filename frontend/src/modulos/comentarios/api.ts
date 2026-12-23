import {
  comentariosDelEntrenadorSchema,
  comentariosDelPanelSchema,
  comentariosDelPersonalSchema,
  type EscribirComentario,
  respuestaComentarioSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de los comentarios de los entrenadores (spec 041a, criterios 19, 26 a 28). El autor, el alumno de la sesión y la academia salen de la sesión. */

const rutaDelEntrenador = (alumnoId: string) => `/api/mis-alumnos/${encodeURIComponent(alumnoId)}/comentarios`;

export async function obtenerComentariosDelEntrenador(alumnoId: string) {
  return (await pedirJson(rutaDelEntrenador(alumnoId), comentariosDelEntrenadorSchema)).datos;
}

/** 201 si lo crea, 200 si la clave ya se usó con el mismo texto (un reintento). */
export async function escribirComentario(alumnoId: string, datos: EscribirComentario) {
  const esquema = respuestaComentarioSchema;
  return (await enviarJson('POST', rutaDelEntrenador(alumnoId), datos, esquema, [200, 201])).datos.comentario;
}

export async function obtenerComentariosDelPersonal(alumnoId: string) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/comentarios`;
  return (await pedirJson(ruta, comentariosDelPersonalSchema)).datos;
}

/** `GET /api/mi-panel/comentarios`: solo lo confirmado; no lleva ningún id. */
export async function obtenerMisComentarios() {
  return (await pedirJson('/api/mi-panel/comentarios', comentariosDelPanelSchema)).datos;
}
