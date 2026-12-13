import {
  asistenciaDeHoySchema,
  asistenciaDelMesSchema,
  cierresDelEntrenadorSchema,
  fichaDelEntrenadorSchema,
  miHorarioSchema,
  misClasesParticularesSchema,
  recuperacionesDelEntrenadorSchema,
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

/** `GET /api/mi-horario/cierres` (017b, criterio 37): los cierres que afectan a sus clases, con el número de alumnos afectados y la recuperación de cada una. */
export async function obtenerMisCierres() {
  return (await pedirJson('/api/mi-horario/cierres', cierresDelEntrenadorSchema)).datos;
}

/** `GET /api/mi-horario/recuperaciones` (018b, criterio 37): las recuperaciones agendadas desde hoy en sus clases, con el nombre de quien recupera; sin ficha ni contacto. */
export async function obtenerMisRecuperacionesEnMisClases() {
  return (await pedirJson('/api/mi-horario/recuperaciones', recuperacionesDelEntrenadorSchema)).datos;
}

/** `GET /api/mi-horario/asistencia-de-hoy` (025b, criterio 33): quién llegó hoy a cada una de sus clases de hoy, solo con ids y estados; los nombres vienen de `obtenerMiHorario`. */
export async function obtenerAsistenciaDeHoy() {
  return (await pedirJson('/api/mi-horario/asistencia-de-hoy', asistenciaDeHoySchema)).datos;
}
