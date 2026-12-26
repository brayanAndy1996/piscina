import { cuentaDelAlumnoSchema, miCuentaSchema, reactivacionDeCuentaSchema } from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de la cuenta y la falta de pago (spec 043a). La academia sale de la sesión y ninguna respuesta lleva montos ni quién. */

/** `GET /api/mi-cuenta`: la cuenta del alumno de la sesión. Responde también con la cuenta bloqueada. */
export async function obtenerMiCuenta() {
  return (await pedirJson('/api/mi-cuenta', miCuentaSchema)).datos;
}

/** `GET /api/alumnos/{id}/cuenta`: la cuenta de un alumno para recepción. */
export async function obtenerCuentaDelAlumno(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/cuenta`, cuentaDelAlumnoSchema)).datos;
}

/** `POST /api/alumnos/{id}/cuenta/reactivacion`, sin cuerpo (criterio 12). */
export async function reactivarCuenta(alumnoId: string) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/cuenta/reactivacion`;
  return (await enviarJson('POST', ruta, undefined, reactivacionDeCuentaSchema, [200])).datos;
}
