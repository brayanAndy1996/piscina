import {
  asistenciasSinPagoSchema,
  type AvisarAsistenciasSinPago,
  avisoDeAsistenciasSinPagoSchema,
  type CambiarPermisoSinPago,
  permisoSinPagoSchema,
  retiroDePermisoSinPagoSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../../api/cliente';

/** Llamadas de la asistencia sin pago (spec 043b). La academia sale de la sesión: ninguna ruta la lleva. */

const base = (alumnoId: string) => `/api/alumnos/${encodeURIComponent(alumnoId)}`;

/** `PUT …/permiso-sin-pago`: cuántas clases puede asistir sin pagar este mes (criterio 23). */
export async function cambiarPermisoSinPago(alumnoId: string, datos: CambiarPermisoSinPago) {
  return (await enviarJson('PUT', `${base(alumnoId)}/permiso-sin-pago`, datos, permisoSinPagoSchema, [200])).datos;
}

/** `DELETE …/permiso-sin-pago`, sin cuerpo (criterio 24). */
export async function quitarPermisoSinPago(alumnoId: string) {
  const ruta = `${base(alumnoId)}/permiso-sin-pago`;
  return (await enviarJson('DELETE', ruta, undefined, retiroDePermisoSinPagoSchema, [200])).datos;
}

/** `GET /api/asistencias/sin-pago`: a quién falta avisar (criterio 31). */
export async function obtenerAsistenciasSinPago() {
  return (await pedirJson('/api/asistencias/sin-pago', asistenciasSinPagoSchema)).datos;
}

/** `POST …/asistencias-sin-pago/aviso`: exactamente las asistencias que se vieron (criterio 32). */
export async function avisarAsistenciasSinPago(alumnoId: string, datos: AvisarAsistenciasSinPago) {
  const ruta = `${base(alumnoId)}/asistencias-sin-pago/aviso`;
  return (await enviarJson('POST', ruta, datos, avisoDeAsistenciasSinPagoSchema, [200])).datos;
}
