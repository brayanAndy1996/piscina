import { respuestaDashboardSchema } from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';

/** Llamada del dashboard del administrador (spec 032). No lleva parámetros: la academia sale de la sesión (criterio 3). */

export async function obtenerDashboard() {
  return (await pedirJson('/api/dashboard', respuestaDashboardSchema)).datos;
}
