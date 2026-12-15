import { isIPv4, isIPv6 } from 'node:net';
import express from 'express';

/**
 * Lectura y validación de `PROXIES_DE_CONFIANZA` (spec 027, criterios 1 y 2): la lista de direcciones, rangos o nombres que Express acepta
 * como proxies de confianza (`app.set('trust proxy', lista)`). Es pura. El mensaje de error nombra la variable y nunca repite el valor.
 *
 * Nunca se confía en todo (DT-3): ni `true`, ni una cantidad de saltos, ni un rango más amplio que /8 (IPv4), /16 (IPv6) o `::ffff:0:0/104`
 * (IPv6 mapeada a IPv4, que se mide como IPv4, DT-11).
 */

export const PROBLEMA_PROXIES_DE_CONFIANZA =
  'La variable PROXIES_DE_CONFIANZA debe ser una lista de direcciones IP, rangos CIDR o los nombres loopback, linklocal o uniquelocal, separados por comas.';

const NOMBRES = new Set(['loopback', 'linklocal', 'uniquelocal']);
const PREFIJO_IPV4_MINIMO = 8;
const PREFIJO_IPV6_MINIMO = 16;
const PREFIJO_IPV6_MAPEADA_MINIMO = 104;
/** `::ffff:0:0`, el bloque de las IPv4 escritas como IPv6, como número de 128 bits. */
const BLOQUE_MAPEADO = 0xffffn << 32n;

/** Una IPv6 ya validada con `net.isIPv6` (con `::` o IPv4 al final), sin zona, como número de 128 bits. */
function ipv6ANumero(texto: string): bigint {
  let cuerpo = texto;
  const ultimo = cuerpo.lastIndexOf(':');
  const cola = cuerpo.slice(ultimo + 1);
  if (cola.includes('.')) {
    const [a = 0, b = 0, c = 0, d = 0] = cola.split('.').map((octeto) => Number(octeto));
    cuerpo = `${cuerpo.slice(0, ultimo + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [izquierda = '', derecha = ''] = cuerpo.split('::');
  const grupos = (parte: string): string[] => (parte === '' ? [] : parte.split(':'));
  const cabeza = grupos(izquierda);
  const resto = cuerpo.includes('::') ? grupos(derecha) : [];
  const medio = cuerpo.includes('::') ? new Array<string>(8 - cabeza.length - resto.length).fill('0') : [];
  return [...cabeza, ...medio, ...resto].reduce(
    (acumulado, grupo) => (acumulado << 16n) | BigInt(parseInt(grupo, 16)),
    0n,
  );
}

/** ¿La dirección `ip/n` es válida y no deja confiar en (casi) todo? */
function esRangoAceptable(direccion: string, prefijoTexto: string): boolean {
  if (!/^(0|[1-9]\d{0,2})$/.test(prefijoTexto)) return false;
  const prefijo = Number(prefijoTexto);
  if (isIPv4(direccion)) return prefijo >= PREFIJO_IPV4_MINIMO && prefijo <= 32;
  if (!isIPv6(direccion)) return false;
  if (prefijo > 128) return false;
  const numero = ipv6ANumero(direccion);
  if (numero >> 32n === 0xffffn) return prefijo >= PREFIJO_IPV6_MAPEADA_MINIMO;
  if (prefijo < PREFIJO_IPV6_MINIMO) return false;
  // Un bloque IPv6 que contiene el bloque mapeado (`::/16`) confiaría en toda IPv4: se mide igual que `::ffff:0:0/96`.
  if (prefijo < 96 && (numero ^ BLOQUE_MAPEADO) >> BigInt(128 - prefijo) === 0n) return false;
  return true;
}

/**
 * ¿Lo acepta `trust proxy` de Express (`proxy-addr` e `ipaddr.js`)? Algunas formas válidas para `net` (`::1.2.3.4`, `64:ff9b::192.0.2.1/96`) las
 * rechaza esa librería con un `TypeError` que repetiría el valor: se prueban aquí para que la API se niegue a arrancar con el mensaje del criterio 1.
 */
function loAceptaExpress(elemento: string): boolean {
  try {
    express().set('trust proxy', [elemento]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Una IPv6 con una IPv4 con puntos al final solo se acepta mapeada (`::ffff:a.b.c.d`, DT-14): `ipaddr.js` no entiende `::1.2.3.4` ni
 * `64:ff9b::192.0.2.1` y es mejor no depender de qué otras formas entiende. Las mismas direcciones en hexadecimal no tienen este problema.
 */
function tieneIpv4IncrustadaNoMapeada(direccion: string): boolean {
  if (!isIPv6(direccion) || !direccion.includes('.')) return false;
  const mapeada = /^::ffff:(.+)$/i.exec(direccion);
  return mapeada === null || !isIPv4(mapeada[1] ?? '');
}

function esElementoValido(elemento: string): boolean {
  if (NOMBRES.has(elemento)) return true;
  if (elemento.includes('%')) return false;
  if (tieneIpv4IncrustadaNoMapeada(elemento.split('/')[0] ?? '')) return false;
  if (isIPv4(elemento) || isIPv6(elemento)) return loAceptaExpress(elemento);
  const partes = elemento.split('/');
  return partes.length === 2 && esRangoAceptable(partes[0] ?? '', partes[1] ?? '') && loAceptaExpress(elemento);
}

/** La lista de proxies de confianza de `PROXIES_DE_CONFIANZA` (vacía si falta o está en blanco) o el problema que impide arrancar. */
export function leerProxiesDeConfianza(texto: string | undefined): { lista: readonly string[] } | { problema: string } {
  const recortado = texto?.trim() ?? '';
  if (recortado === '') return { lista: [] };
  const elementos = recortado.split(',').map((elemento) => elemento.trim());
  if (!elementos.every(esElementoValido)) return { problema: PROBLEMA_PROXIES_DE_CONFIANZA };
  return { lista: elementos };
}
