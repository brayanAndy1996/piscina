import { type CambiarClasesExtra, clasesExtraDelAlumnoSchema, ofertaDeClasesExtraSchema } from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../../api/cliente';

/** Llamadas de las clases extra (spec 045a). La academia sale de la sesión: ninguna ruta la lleva. */

const ruta = (alumnoId: string) => `/api/alumnos/${encodeURIComponent(alumnoId)}/clases-extra`;

/** `GET /api/alumnos/{id}/clases-extra`: cuántas faltan programar del mes en curso y sus clases extra. */
export async function leerClasesExtra(alumnoId: string) {
  return (await pedirJson(ruta(alumnoId), clasesExtraDelAlumnoSchema)).datos;
}

/** `GET /api/alumnos/{id}/clases-extra/oferta`: las clases que se pueden asignar hasta fin de mes, con sus lugares por fecha. */
export async function leerOfertaDeClasesExtra(alumnoId: string) {
  return (await pedirJson(`${ruta(alumnoId)}/oferta`, ofertaDeClasesExtraSchema)).datos;
}

/** `POST /api/alumnos/{id}/clases-extra`: asigna y quita en un solo paso, todo o nada. 201 si asignó; 200 si solo quitó o repite las claves. */
export async function cambiarClasesExtra({ alumnoId, datos }: { alumnoId: string; datos: CambiarClasesExtra }) {
  return (await enviarJson('POST', ruta(alumnoId), datos, clasesExtraDelAlumnoSchema, [200, 201])).datos;
}
