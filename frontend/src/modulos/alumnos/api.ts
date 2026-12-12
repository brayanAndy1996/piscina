import {
  type ConsultaListaAlumnosEntrada,
  clasesDeLaListaSchema,
  fichaDelPersonalSchema,
  listaAlumnosSchema,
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
