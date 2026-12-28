import {
  asistenciaDeHoySchema,
  asistenciaDelMesSchema,
  type BuscarMisAlumnos,
  cierresDelEntrenadorSchema,
  fichaDelEntrenadorSchema,
  miAsistenciaDeEntrenadorSchema,
  miHorarioSchema,
  miQrDeEntrenadorSchema,
  misClasesParticularesSchema,
  misPropuestasSchema,
  recuperacionesDelEntrenadorSchema,
  resultadoDeMisAlumnosSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas del panel del entrenador (specs 012 y 041a). Solo lecturas; el entrenador sale de la sesión y las respuestas se validan con los contratos. */

/** `GET /api/mi-horario`: sus clases con los alumnos de este mes, y `hoy`, `diaSemanaHoy` y `mes` del reloj de la API. */
export async function obtenerMiHorario() {
  return (await pedirJson('/api/mi-horario', miHorarioSchema)).datos;
}

/** `GET /api/mi-horario/qr`: su nombre y su QR, o `qr: null` si todavía no tiene (spec 035a, criterio 4). */
export async function obtenerMiQr() {
  return (await pedirJson('/api/mi-horario/qr', miQrDeEntrenadorSchema)).datos;
}

/** `GET /api/mi-horario/mi-asistencia?mes=AAAA-MM` (035b, criterio 28): sus registros y totales; sin `mes`, el mes en curso según la API. */
export async function obtenerMiAsistencia(mes: string | null) {
  const consulta = mes === null ? '' : `?mes=${encodeURIComponent(mes)}`;
  return (await pedirJson(`/api/mi-horario/mi-asistencia${consulta}`, miAsistenciaDeEntrenadorSchema)).datos;
}

/** `POST /api/mis-alumnos/buscar`: alumnos visibles de la academia por nombre (041a, criterio 6). Va por `POST` para que el texto no quede en la dirección. */
export async function buscarMisAlumnos(datos: BuscarMisAlumnos) {
  return (await enviarJson('POST', '/api/mis-alumnos/buscar', datos, resultadoDeMisAlumnosSchema, [200])).datos;
}

/** `GET /api/mis-propuestas`: lo suyo pendiente y lo rechazado en los últimos 30 días (041a, criterio 29). */
export async function obtenerMisPropuestas() {
  return (await pedirJson('/api/mis-propuestas', misPropuestasSchema)).datos;
}

/** `GET /api/mis-alumnos/{id}`: la ficha limitada de un alumno visible (404 si no lo es; 041a, criterios 2 y 3). */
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
