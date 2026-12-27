import { clasesPorCompletarSchema } from '@aquagestion/contratos';
import { pedirJson } from '../../../api/cliente';

/** `GET /api/clases-por-completar` (045b, criterio 31): las dos listas. La academia sale de la sesión: la ruta no la lleva. */
export async function obtenerClasesPorCompletar() {
  return (await pedirJson('/api/clases-por-completar', clasesPorCompletarSchema)).datos;
}
