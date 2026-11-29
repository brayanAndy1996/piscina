import { fichaDelPersonalSchema } from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';

/** `GET /api/alumnos/{id}/ficha` (spec 012, criterio 21; DR-6): la ficha completa para el administrador y la secretaria. */
export async function obtenerFichaDelPersonal(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/ficha`, fichaDelPersonalSchema)).datos;
}
