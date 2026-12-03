import {
  asistenciaDelMesSchema,
  fichaDelEntrenadorSchema,
  miHorarioSchema,
  misClasesParticularesSchema,
} from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';

/** Llamadas del panel del entrenador (spec 012). Solo lecturas; el entrenador sale de la sesión y las respuestas se validan con los contratos. */

/** `GET /api/mi-horario`: sus clases con los alumnos de este mes, y `hoy`, `diaSemanaHoy` y `mes` del reloj de la API. */
export async function obtenerMiHorario() {
  return (await pedirJson('/api/mi-horario', miHorarioSchema)).datos;
}

/** `GET /api/mis-alumnos/{id}`: la ficha de un alumno suyo (404 si no lo es). */
export async function obtenerFichaDelEntrenador(alumnoId: string) {
  return (await pedirJson(`/api/mis-alumnos/${encodeURIComponent(alumnoId)}`, fichaDelEntrenadorSchema)).datos;
}

/** `GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM`: la asistencia de un mes, solo de sus clases. */
export async function obtenerAsistenciaDelEntrenador(alumnoId: string, mes: string) {
  const ruta = `/api/mis-alumnos/${encodeURIComponent(alumnoId)}/asistencias?mes=${encodeURIComponent(mes)}`;
  return (await pedirJson(ruta, asistenciaDelMesSchema)).datos;
}

/** `GET /api/mi-horario/clases-particulares` (016b, criterio 36): sus clases particulares desde hoy, sin precio ni pago; `hoy` sale del reloj de la API. */
export async function obtenerMisClasesParticulares() {
  return (await pedirJson('/api/mi-horario/clases-particulares', misClasesParticularesSchema)).datos;
}
