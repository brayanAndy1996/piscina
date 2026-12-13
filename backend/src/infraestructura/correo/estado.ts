import type { Entorno } from '../entorno';

/** ¿La instalación manda correos? El simulado cuenta como activo (spec 028, DT-9): no llega a producción. */
export function correoActivo(entorno: Pick<Entorno, 'CORREO_PROVEEDOR'>): boolean {
  return entorno.CORREO_PROVEEDOR !== 'ninguno';
}
