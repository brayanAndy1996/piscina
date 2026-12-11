// La sesión desde k6 (spec 026, DT-6): el ingreso es `POST /api/a/{academia}/sesion` y la cookie `aq_sesion` es `Secure` en producción, así
// que el almacén de cookies de k6 no la manda por `http`: se lee de la respuesta y se manda a mano en la cabecera `Cookie`.
import http from 'k6/http';
import { Counter } from 'k6/metrics';

export const rechazos429 = new Counter('rechazos_429');
export const respuestas5xx = new Counter('respuestas_5xx');
export const respuestasPorCodigo = new Counter('respuestas_por_codigo');

/** Cuenta cada respuesta por su código (criterio 26) y aparte los 429 y los 5xx; si el código es el esperado lo juzga cada escenario. */
export function contarRechazos(respuesta, etiquetas) {
  respuestasPorCodigo.add(1, { codigo: String(respuesta.status) });
  if (respuesta.status === 429) rechazos429.add(1, etiquetas);
  if (respuesta.status >= 500) respuestas5xx.add(1, etiquetas);
}

/**
 * Inicia sesión y devuelve la cabecera `Cookie` lista (`aq_sesion=…`), o `null` si falla. El ingreso es de tipo `ingreso`.
 * @param {string} base
 * @param {string} academia nombre corto
 * @param {string} dni
 * @param {string} clave
 * @param {Record<string, string>} etiquetas
 */
export function iniciarSesion(base, academia, dni, clave, etiquetas = {}) {
  const respuesta = http.post(`${base}/api/a/${academia}/sesion`, JSON.stringify({ usuario: dni, clave }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { tipo: 'ingreso', academia, ...etiquetas },
    responseCallback: http.expectedStatuses(200),
  });
  contarRechazos(respuesta, { academia });
  const cookie = respuesta.cookies.aq_sesion;
  if (respuesta.status !== 200 || !cookie || cookie.length === 0) return null;
  return `aq_sesion=${cookie[0].value}`;
}
