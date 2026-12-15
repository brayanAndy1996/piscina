// El escaneo de QR desde k6 para los escenarios mixtos (spec 026, criterios 31 y 34): un alumno de la franja pico se escanea con `POST /api/asistencias/qr`
// desde la sesión de una secretaria (el dispositivo de recepción), con una clave de idempotencia nueva. Aquí es un goteo dentro de otra carga: por defecto se
// aceptan 201 (asistencia nueva) y 409 (ya marcada o fuera de la clase), pero nunca un 5xx, y cada persona de la respuesta debe ser de la academia.
// `subidas` pasa `esperados: [201]`: allí un 409 (la clase ya terminó) falsearía la comparación de la interferencia y no puede pasar por válido.
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { comprobarPersona } from './aislamiento.js';
import { cuerpoDe, llamar, uuid } from './comun.js';

export const creados = new Counter('creados');

/** Los códigos que un escaneo da por buenos si el escenario no pide otros. */
export const ESPERADOS_DEL_ESCANEO = [201, 409];

/**
 * Un escaneo. Devuelve el código de la respuesta.
 * @param {{ cookie: string, academia: string, alumno: { qr: string }, apellidosMaternos: string[], etiquetas?: Record<string, string>,
 *   esperados?: number[] }} contexto `esperados`: los códigos válidos (por defecto 201 y 409)
 */
export function escanear(contexto) {
  const { cookie, academia, alumno, apellidosMaternos } = contexto;
  const esperados = contexto.esperados || ESPERADOS_DEL_ESCANEO;
  const etiquetas = { academia };
  const respuesta = llamar('POST', '/api/asistencias/qr', {
    cookie,
    json: { contenido: alumno.qr, claveIdempotencia: uuid() },
    tipo: 'qr',
    academia,
    endpoint: 'qr',
    esperados,
    etiquetas: contexto.etiquetas,
  });
  const cuerpo = cuerpoDe(respuesta);
  check(respuesta, { [`escaneo ${esperados.join(' o ')}`]: (r) => esperados.includes(r.status) }, etiquetas);
  if (respuesta.status === 201) {
    creados.add(1, { academia, tipo: 'asistencia' });
    if (cuerpo && cuerpo.alumno) comprobarPersona(cuerpo.alumno, apellidosMaternos, etiquetas);
  } else if (respuesta.status === 409 && cuerpo && cuerpo.detalles && cuerpo.detalles.alumno) {
    comprobarPersona(cuerpo.detalles.alumno, apellidosMaternos, etiquetas);
  }
  return respuesta.status;
}
