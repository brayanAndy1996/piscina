import {
  type GuardarEvaluacion,
  miProgresoSchema,
  progresoDelEntrenadorSchema,
  progresoDelPersonalSchema,
  type RecomendarNivel,
  respuestaEvaluacionSchema,
  respuestaRecomendacionSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de las evaluaciones y las recomendaciones de cambio de nivel (spec 013). Recepción las resuelve en `aprobaciones` (041a). El entrenador, el alumno y la academia salen de la sesión; las respuestas se validan con los contratos. */

/** `GET /api/mis-alumnos/{id}/evaluaciones`: el progreso de un alumno suyo (404 si no lo es). */
export async function obtenerProgresoDelEntrenador(alumnoId: string) {
  return (await pedirJson(`/api/mis-alumnos/${encodeURIComponent(alumnoId)}/evaluaciones`, progresoDelEntrenadorSchema))
    .datos;
}

/** `PUT /api/mis-alumnos/{id}/evaluacion`: crea o corrige la evaluación propia del mes en curso (criterio 7). */
export async function guardarEvaluacion({ alumnoId, datos }: { alumnoId: string; datos: GuardarEvaluacion }) {
  const ruta = `/api/mis-alumnos/${encodeURIComponent(alumnoId)}/evaluacion`;
  return (await enviarJson('PUT', ruta, datos, respuestaEvaluacionSchema, [200])).datos.evaluacion;
}

/** `POST /api/mis-alumnos/{id}/recomendacion-nivel`: 201 si la crea, 200 si ya estaba (criterio 14). */
export async function recomendarNivel({ alumnoId, datos }: { alumnoId: string; datos: RecomendarNivel }) {
  const ruta = `/api/mis-alumnos/${encodeURIComponent(alumnoId)}/recomendacion-nivel`;
  return (await enviarJson('POST', ruta, datos, respuestaRecomendacionSchema, [200, 201])).datos.recomendacion;
}

/** `GET /api/mi-panel/progreso`: el progreso de la propia persona; no lleva ningún id (criterio 21). */
export async function obtenerMiProgreso() {
  return (await pedirJson('/api/mi-panel/progreso', miProgresoSchema)).datos;
}

/** `GET /api/alumnos/{id}/progreso`: el progreso de un alumno para el personal, en solo lectura (criterio 24). */
export async function obtenerProgresoDelPersonal(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/progreso`, progresoDelPersonalSchema)).datos;
}
