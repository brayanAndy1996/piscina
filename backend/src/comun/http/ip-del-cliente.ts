import { isIP } from 'node:net';
import type { Request } from 'express';
import { claveDeConexion } from './conexion';

/** La clave compartida de las peticiones cuya dirección no es una IP (spec 027, criterio 8, DT-8). */
export const SIN_IP_VALIDA = 'sin-ip-valida';

/**
 * Clave con la que cuentan los límites de peticiones (spec 027, criterios 8 y 16): la clave de conexión de la IP del cliente
 * (`solicitud.ip`, que Express resuelve con `trust proxy`, criterios 3 a 7) o `sin-ip-valida` si esa dirección no es una IPv4 ni una IPv6.
 * Nunca devuelve el texto recibido: así nadie crea contadores nuevos a voluntad. Lee solo `solicitud.ip`; ningún módulo lee `X-Forwarded-For`.
 */
export function claveDeLimite(solicitud: Request): string {
  const ip: unknown = solicitud.ip;
  if (typeof ip !== 'string' || ip === '') return SIN_IP_VALIDA;
  const zona = ip.indexOf('%');
  const sinZona = zona === -1 ? ip : ip.slice(0, zona);
  // La zona solo la tiene una IPv6 de enlace local; un `%` tras una IPv4 no es una IP.
  if (isIP(sinZona) === 0 || (zona !== -1 && isIP(sinZona) !== 6)) return SIN_IP_VALIDA;
  return claveDeConexion(ip);
}
