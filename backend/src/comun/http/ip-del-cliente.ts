import type { Request } from 'express';

/**
 * Clave con la que cuentan los límites de peticiones (spec 027, criterios 8 y 16): la clave de conexión de la IP del cliente
 * (`solicitud.ip`) o `sin-ip-valida` si no es una IP. Solo el contrato público: la implementación llega con la historia 027.
 */
export function claveDeLimite(solicitud: Request): string {
  throw new Error(`Sin implementar (027)${solicitud.method === undefined ? '' : ''}`);
}
