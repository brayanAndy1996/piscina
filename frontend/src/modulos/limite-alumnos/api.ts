import { respuestaConsumoDeAlumnosSchema } from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';

/** El consumo de la academia de la sesión (spec 049, criterio 19): la petición no lleva parámetros. */
export async function obtenerConsumoDeAlumnos() {
  return (await pedirJson('/api/limite-alumnos', respuestaConsumoDeAlumnosSchema)).datos;
}
