import {
  type AnularRecuperables,
  type HabilitarRecuperables,
  recuperablesDelAlumnoSchema,
  respuestaClaseRecuperableSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de las clases recuperables (spec 018a). La academia sale de la sesión: ninguna ruta la lleva. */

/** `GET /api/alumnos/{id}/clases-recuperables` (criterio 11): el mes anterior y las habilitaciones de los últimos 12 meses. */
export async function leerRecuperablesDelAlumno(alumnoId: string) {
  return (
    await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/clases-recuperables`, recuperablesDelAlumnoSchema)
  ).datos;
}

/** `POST /api/alumnos/{id}/clases-recuperables` (criterio 5): 201 con la habilitación, o 200 con la misma si repite la clave. */
export async function habilitarRecuperables({ alumnoId, datos }: { alumnoId: string; datos: HabilitarRecuperables }) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/clases-recuperables`;
  return (await enviarJson('POST', ruta, datos, respuestaClaseRecuperableSchema, [200, 201])).datos.claseRecuperable;
}

/** `POST /api/clases-recuperables/{id}/anulacion` (criterio 8): 200 con la habilitación anulada (también si ya lo estaba). */
export async function anularRecuperables({ id, datos }: { id: string; datos: AnularRecuperables }) {
  const ruta = `/api/clases-recuperables/${encodeURIComponent(id)}/anulacion`;
  return (await enviarJson('POST', ruta, datos, respuestaClaseRecuperableSchema, [200])).datos.claseRecuperable;
}
