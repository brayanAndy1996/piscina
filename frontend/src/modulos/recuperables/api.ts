import {
  type AgendarRecuperacion,
  type AnularRecuperables,
  type CancelarRecuperacion,
  detalleClaseRecuperableSchema,
  type HabilitarRecuperables,
  ofertaDeRecuperacionSchema,
  recuperablesDelAlumnoSchema,
  respuestaClaseRecuperableSchema,
  respuestaRecuperacionAgendadaSchema,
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

// 018b · agenda de recuperación (criterios 24 a 26).

/** `GET /api/clases-recuperables/{id}` (criterio 24): la habilitación con sus recuperaciones agendadas. */
export async function leerDetalleRecuperable(id: string) {
  return (await pedirJson(`/api/clases-recuperables/${encodeURIComponent(id)}`, detalleClaseRecuperableSchema)).datos
    .claseRecuperable;
}

/** `GET /api/clases-recuperables/{id}/oferta?fecha=` (criterio 24): las clases en que se puede agendar ese día, con sus cupos. */
export async function leerOfertaDeRecuperacion({ id, fecha }: { id: string; fecha: string }) {
  const ruta = `/api/clases-recuperables/${encodeURIComponent(id)}/oferta?fecha=${encodeURIComponent(fecha)}`;
  return (await pedirJson(ruta, ofertaDeRecuperacionSchema)).datos;
}

/** `POST /api/clases-recuperables/{id}/recuperaciones` (criterio 25): 201 con la agendada, o 200 con la misma si repite la clave. */
export async function agendarRecuperacion({ id, datos }: { id: string; datos: AgendarRecuperacion }) {
  const ruta = `/api/clases-recuperables/${encodeURIComponent(id)}/recuperaciones`;
  return (await enviarJson('POST', ruta, datos, respuestaRecuperacionAgendadaSchema, [200, 201])).datos
    .recuperacionAgendada;
}

/** `POST /api/recuperaciones-agendadas/{id}/cancelacion` (criterio 26): 200 con la agendada cancelada (también si ya lo estaba). */
export async function cancelarRecuperacion({ id, datos }: { id: string; datos: CancelarRecuperacion }) {
  const ruta = `/api/recuperaciones-agendadas/${encodeURIComponent(id)}/cancelacion`;
  return (await enviarJson('POST', ruta, datos, respuestaRecuperacionAgendadaSchema, [200])).datos.recuperacionAgendada;
}
