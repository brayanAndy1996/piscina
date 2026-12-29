import {
  asistenciaDelMesSchema,
  miPanelSchema,
  misClasesPorProgramarSchema,
  misCierresSchema,
  misRecuperablesSchema,
  misRecuperacionesSchema,
} from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';

/** Llamadas del panel del alumno (spec 011). No llevan ningún id: el alumno sale de la sesión (criterio 2). Las respuestas se validan con los contratos. */

export async function obtenerMiPanel() {
  return (await pedirJson('/api/mi-panel', miPanelSchema)).datos;
}

/** La asistencia de un mes `AAAA-MM`: el mismo cuerpo que ve recepción en la ficha del alumno (criterio 12). */
export async function obtenerMiAsistencia(mes: string) {
  return (await pedirJson(`/api/mi-panel/asistencias?mes=${encodeURIComponent(mes)}`, asistenciaDelMesSchema)).datos;
}

/** `GET /api/mi-panel/cierres` (017b, criterio 36): las clases cerradas de sus mensualidades con su recuperación o «por definir». Solo lectura. */
export async function obtenerMisCierres() {
  return (await pedirJson('/api/mi-panel/cierres', misCierresSchema)).datos;
}

/** `GET /api/mi-panel/clases-recuperables` (018a, criterio 13): las clases recuperables de la sesión, sin ids ni quién las autorizó. Solo lectura. */
export async function obtenerMisRecuperables() {
  return (await pedirJson('/api/mi-panel/clases-recuperables', misRecuperablesSchema)).datos;
}

/** `GET /api/mi-panel/recuperaciones-agendadas` (018b, criterio 36): las recuperaciones agendadas de la sesión, sin ids ni quién las agendó. Solo lectura. */
export async function obtenerMisRecuperaciones() {
  return (await pedirJson('/api/mi-panel/recuperaciones-agendadas', misRecuperacionesSchema)).datos;
}

/** `GET /api/mi-panel/clases-por-programar` (045b, criterio 32): cuántas clases del mes le faltan programar y hasta qué día puede usarlas. */
export async function obtenerMisClasesPorProgramar() {
  return (await pedirJson('/api/mi-panel/clases-por-programar', misClasesPorProgramarSchema)).datos;
}
