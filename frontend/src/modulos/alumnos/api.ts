import {
  type CambiarNivel,
  type ConsultaListaAlumnosEntrada,
  type EditarDatosAlumnoEntrada,
  type NivelNatacion,
  clasesDeLaListaSchema,
  datosDelAlumnoSchema,
  fichaDelPersonalSchema,
  listaAlumnosSchema,
  opcionesCambioDeNivelSchema,
  respuestaCambiarNivelSchema,
  respuestaEdicionDatosSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** `GET /api/alumnos/{id}/ficha` (spec 012, criterio 21; DR-6): la ficha completa para el administrador y la secretaria. */
export async function obtenerFichaDelPersonal(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/ficha`, fichaDelPersonalSchema)).datos;
}

/**
 * `POST /api/alumnos/lista` (spec 025a, criterios 1 y 4): una página de la lista de alumnos con los filtros. Es un `POST` para que lo buscado (un DNI o
 * un nombre) viaje en el cuerpo y no en la dirección, que queda en los registros del servidor y en el historial.
 */
export async function listarAlumnos(consulta: ConsultaListaAlumnosEntrada) {
  return (await enviarJson('POST', '/api/alumnos/lista', consulta, listaAlumnosSchema, [200])).datos;
}

/**
 * `GET /api/alumnos/clases` (spec 025b, criterio 29): las clases activas con cuántas personas ocupan cupo en el mes en curso y cuántas con el pago
 * pendiente. Sirve al filtro «Clase» de la lista y al enlace «Ver alumnos (N)» de Clases.
 */
export async function listarClasesDeLaLista() {
  return (await pedirJson('/api/alumnos/clases', clasesDeLaListaSchema)).datos;
}

/**
 * `GET /api/alumnos/{id}/cambio-de-nivel?nivel=N` (lote 029, criterio 2.1): lo que necesita la pantalla «Cambiar nivel»: las matrículas que se pueden cambiar con
 * `planAplica`, las clases del nivel nuevo con su cupo y si hay una recomendación pendiente. No escribe nada.
 */
export async function obtenerOpcionesCambioDeNivel(alumnoId: string, nivel: NivelNatacion) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/cambio-de-nivel?nivel=${encodeURIComponent(nivel)}`;
  return (await pedirJson(ruta, opcionesCambioDeNivelSchema)).datos;
}

/** `POST /api/alumnos/{id}/cambio-de-nivel` (lote 029, criterio 2.2): cambia el nivel y, si va `horario`, las clases de una matrícula, todo o nada. */
export async function cambiarNivel(alumnoId: string, datos: CambiarNivel) {
  return (
    await enviarJson(
      'POST',
      `/api/alumnos/${encodeURIComponent(alumnoId)}/cambio-de-nivel`,
      datos,
      respuestaCambiarNivelSchema,
      [200],
    )
  ).datos;
}

/** `GET /api/alumnos/{id}/datos` (spec 042, criterio 5): todos los datos editables de un alumno, con su versión y la `hoy` de Lima. */
export async function obtenerDatosDelAlumno(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/datos`, datosDelAlumnoSchema)).datos;
}

/** `PUT /api/alumnos/{id}/datos` (spec 042, criterios 8 a 11): el cuerpo completo. Responde los datos como quedaron y qué campos cambiaron. */
export async function editarDatosDelAlumno(alumnoId: string, datos: EditarDatosAlumnoEntrada) {
  return (
    await enviarJson(
      'PUT',
      `/api/alumnos/${encodeURIComponent(alumnoId)}/datos`,
      datos,
      respuestaEdicionDatosSchema,
      [200],
    )
  ).datos;
}
