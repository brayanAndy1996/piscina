// Lo que comparten los escenarios de la 026b (spec 026): las llamadas con sus etiquetas, la clave de idempotencia, la lectura del cuerpo y el
// reparto de trabajo entre academias. Las llamadas llevan siempre `tipo` (qr, lectura, escritura, subida o ingreso), `escenario`, `academia` y
// `endpoint`; el código esperado lo decide cada llamada (`esperados`), y todo lo demás cuenta como error inesperado.
import http from 'k6/http';
import { iteracionesPedidas } from './reparto.js';
import { contarRechazos } from './sesion.js';

export const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3100';
export const ESCENARIO = __ENV.ESCENARIO || 'desconocido';

/** El multiplicador de carga (`--multiplicador`) y la duración de la corrida en minutos (`--minutos`), que pone el lanzador. */
export const MULTIPLICADOR = Number(__ENV.MULTIPLICADOR || 1);
export const MINUTOS = Number(__ENV.MINUTOS || 10);

export function uuid() {
  const hex = '0123456789abcdef';
  let texto = '';
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) texto += '-';
    else if (i === 14) texto += '4';
    else if (i === 19) texto += hex[8 + Math.floor(Math.random() * 4)];
    else texto += hex[Math.floor(Math.random() * 16)];
  }
  return texto;
}

/** El cuerpo JSON de una respuesta, o `null` si no lo es. */
export function cuerpoDe(respuesta) {
  try {
    return respuesta.json();
  } catch {
    return null;
  }
}

/**
 * Una llamada a la API con sus etiquetas. `json` es el cuerpo JSON y `binario` un `ArrayBuffer` (las subidas son cuerpos binarios, no multipart).
 * `esperados` son los códigos que el escenario espera; un 5xx nunca lo es.
 * @param {string} metodo
 * @param {string} ruta
 * @param {{ cookie?: string, json?: unknown, binario?: ArrayBuffer, cabeceras?: Record<string,string>, tipo: string, academia: string,
 *   endpoint: string, esperados?: number[], escenario?: string, etiquetas?: Record<string,string> }} opciones
 */
export function llamar(metodo, ruta, opciones) {
  const cabeceras = Object.assign({}, opciones.cabeceras || {});
  if (opciones.cookie) cabeceras.Cookie = opciones.cookie;
  let cuerpo = null;
  if (opciones.json !== undefined) {
    cabeceras['Content-Type'] = 'application/json';
    cuerpo = JSON.stringify(opciones.json);
  } else if (opciones.binario !== undefined) {
    cuerpo = opciones.binario;
  }
  const etiquetas = Object.assign(
    {
      tipo: opciones.tipo,
      escenario: opciones.escenario || ESCENARIO,
      academia: opciones.academia,
      endpoint: opciones.endpoint,
    },
    opciones.etiquetas || {},
  );
  const respuesta = http.request(metodo, `${BASE}${ruta}`, cuerpo, {
    headers: cabeceras,
    tags: etiquetas,
    responseCallback: http.expectedStatuses(...(opciones.esperados || [200])),
  });
  contarRechazos(respuesta, { academia: opciones.academia });
  return respuesta;
}

/** Un elemento al azar de una lista. */
export function alAzar(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

/**
 * Reparte los elementos de varias listas de forma proporcional a su tamaño (el orden en que se van a usar): una academia de 700 alumnos aparece 7
 * veces por cada 1 de la de 100. Cada elemento lleva `academia`.
 * @param {Record<string, unknown[]>} listas academia -> elementos
 */
export function intercalar(listas) {
  const claves = [];
  for (const academia of Object.keys(listas)) {
    const lista = listas[academia];
    for (let i = 0; i < lista.length; i += 1)
      claves.push({ clave: (i + 0.5) / lista.length, academia, elemento: lista[i] });
  }
  claves.sort((a, b) => a.clave - b.clave || (a.academia < b.academia ? -1 : 1));
  return claves.map((c) => ({ academia: c.academia, elemento: c.elemento }));
}

/** Cuántas iteraciones por segundo da una cantidad por hora de una hora pico comprimida en `MINUTOS` minutos y multiplicada por `MULTIPLICADOR`. */
export function tasaPorSegundo(eventosPorHora) {
  return (eventosPorHora * MULTIPLICADOR) / (MINUTOS * 60);
}

/**
 * Un escenario de llegadas: `constant-arrival-rate` con `eventosPorHora × multiplicador` iteraciones por cada hora pico comprimida en `minutosDeLaHora`
 * (por defecto `MINUTOS`; k6 pide una tasa entera, así que se usa la unidad de tiempo). Opciones:
 * - `multiplicador`: el de este tramo (por defecto `MULTIPLICADOR`; en el estrés, el del escalón).
 * - `ventana`: los segundos que dura como máximo (por defecto, los de la hora comprimida: así son `eventosPorHora × multiplicador` iteraciones).
 * - `tope`: lo que hay para hacer (por ejemplo, los alumnos que pueden renovar). Si es menos de lo pedido, el tramo se acorta en la misma
 *   proporción: la tasa por segundo es la que se pidió.
 * - `porVu`: las iteraciones por minuto que como mucho debe hacer cada usuario virtual (cada uno sale de su IP: el ingreso admite 10 por minuto por
 *   IP). k6 reparte las iteraciones entre los usuarios virtuales en orden, así que basta con preasignar los suficientes.
 * - `vusPrevistos`, `vusMaximos`, `extra` (otras opciones del escenario: `startTime`, `tags`, `env`).
 */
export function llegadas(exec, eventosPorHora, opciones = {}) {
  const multiplicador = opciones.multiplicador === undefined ? MULTIPLICADOR : opciones.multiplicador;
  const minutosDeLaHora = opciones.minutosDeLaHora === undefined ? MINUTOS : opciones.minutosDeLaHora;
  const compresion = minutosDeLaHora * 60 * (opciones.fraccionDeTiempo || 1);
  const tasa = (eventosPorHora * multiplicador) / compresion;
  const ventana = opciones.ventana === undefined ? compresion : opciones.ventana;
  const pedido = iteracionesPedidas(eventosPorHora, {
    multiplicador,
    minutosDeLaHora,
    fraccionDeTiempo: opciones.fraccionDeTiempo,
    ventana,
  });
  const total = Math.max(1, Math.min(opciones.tope === undefined ? Infinity : opciones.tope, pedido));
  const segundos = Math.max(1, Math.round(ventana * (total / pedido)));
  let previstos = opciones.vusPrevistos || 20;
  let maximos = opciones.vusMaximos || 200;
  if (opciones.porVu) {
    const hacen = Math.ceil((tasa * 60) / opciones.porVu);
    previstos = Math.max(previstos, hacen);
    maximos = Math.max(maximos, previstos);
  }
  return Object.assign(
    {
      executor: 'constant-arrival-rate',
      exec,
      rate: total,
      timeUnit: `${segundos}s`,
      duration: `${segundos}s`,
      preAllocatedVUs: previstos,
      maxVUs: maximos,
    },
    opciones.extra || {},
  );
}

/** La fecha de hoy (`AAAA-MM-DD`) tal como la sembró la siembra, y el mes en curso (`AAAA-MM`). */
export function mesDe(fecha) {
  return String(fecha).slice(0, 7);
}
