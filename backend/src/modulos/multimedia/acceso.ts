import { sinPermiso } from '../autenticacion/errores-de-acceso';
import type { AudienciaConAcceso, AudienciaDeMultimedia } from './dominio/visibilidad';

/**
 * Falla cerrada (spec 014, DT-4): una audiencia `NINGUNO` (la celda del rol no es ninguna de las dos que atienden las rutas de `/api/multimedia`) es 403 `SIN_PERMISO`, nunca el
 * comportamiento del administrador. Lo usan los controladores y, por si alguien llama a un servicio sin pasar por ellos, los servicios.
 */
export function exigirAudiencia(audiencia: AudienciaDeMultimedia): AudienciaConAcceso {
  if (audiencia === 'ADMINISTRADOR' || audiencia === 'ENTRENADOR') return audiencia;
  throw sinPermiso();
}
