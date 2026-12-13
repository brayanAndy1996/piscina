// Los escenarios que el lanzador conoce (spec 026, tabla «Escenarios y perfiles»). Cada uno dice qué script de k6 lo corre y qué necesita:
// QR (hora de clase), caja (medianoche y fin de mes), muchas IPs (rango de loopback), imágenes de prueba o una duración propia.

import { ESCALONES_DEL_ESTRES } from './corte.mjs';

/**
 * @typedef {{
 *   archivo: string,
 *   entrega: string,
 *   descripcion: string,
 *   usaQr: boolean,
 *   qrOpcional?: boolean,
 *   usaCaja: boolean,
 *   usaImagenes?: boolean,
 *   usaSubidas?: boolean,
 *   gastaSiembra?: boolean,
 *   minutos?: number,
 *   sinK6?: boolean,
 *   necesitaIps: boolean,
 *   multiplicador: number,
 *   escribe: boolean,
 *   tipos: string[],
 *   parametrosDeK6: Record<string, string>
 * }} Escenario
 */

/** @type {Readonly<Record<string, Escenario>>} */
export const ESCENARIOS = Object.freeze({
  'qr-nominal': {
    archivo: 'qr.js',
    entrega: '026a',
    descripcion: 'la franja pico: 80 % de sus alumnos en 10 minutos y 20 % en los 20 siguientes',
    usaQr: true,
    usaCaja: false,
    necesitaIps: false,
    multiplicador: 1,
    escribe: true,
    tipos: ['qr', 'ingreso'],
    parametrosDeK6: {},
  },
  'qr-pico': {
    archivo: 'qr.js',
    entrega: '026a',
    descripcion: 'qr-nominal a ×3 durante 10 minutos',
    usaQr: true,
    usaCaja: false,
    necesitaIps: false,
    multiplicador: 3,
    escribe: true,
    tipos: ['qr', 'ingreso'],
    parametrosDeK6: {},
  },
  'qr-spike': {
    archivo: 'qr.js',
    entrega: '026a',
    descripcion: 'todos los alumnos de la franja pico de las academias en 30 segundos',
    usaQr: true,
    usaCaja: false,
    necesitaIps: false,
    multiplicador: 1,
    escribe: true,
    tipos: ['qr', 'ingreso'],
    parametrosDeK6: {},
  },
  salud: {
    archivo: 'salud.js',
    entrega: '026a',
    descripcion: 'el costo de la seguridad por fila: GET /api/salud frente a /api/sesion y /api/mi-academia',
    usaQr: false,
    usaCaja: false,
    necesitaIps: false,
    multiplicador: 1,
    escribe: false,
    tipos: ['lectura', 'ingreso'],
    parametrosDeK6: {},
  },
  // ---- 026b ----
  cobros: {
    archivo: 'cobros.js',
    entrega: '026b',
    descripcion:
      'la hora pico del día pico de renovaciones: efectivo, comprobante, aprobación y rechazo, con la caja abierta',
    usaQr: false,
    usaCaja: true,
    usaImagenes: true,
    gastaSiembra: true,
    minutos: 10,
    necesitaIps: false,
    multiplicador: 1,
    escribe: true,
    tipos: ['lectura', 'escritura', 'subida'],
    parametrosDeK6: {},
  },
  inscripciones: {
    archivo: 'inscripciones.js',
    entrega: '026b',
    descripcion:
      'el día pico de inscripciones públicas (formulario, foto y comprobante) y renovaciones, cada una desde su IP',
    usaQr: false,
    usaCaja: true,
    usaImagenes: true,
    gastaSiembra: true,
    minutos: 10,
    necesitaIps: true,
    multiplicador: 1,
    escribe: true,
    tipos: ['lectura', 'escritura', 'subida'],
    parametrosDeK6: {},
  },
  subidas: {
    archivo: 'subidas.js',
    entrega: '026b',
    descripcion:
      'subidas de imágenes (fotos, multimedia, comprobantes y fotos de inscripción) de 1, 4, 8 y 16 a la vez, con un goteo de escaneos de QR e ingresos',
    usaQr: false,
    qrOpcional: true,
    usaCaja: true,
    usaImagenes: true,
    usaSubidas: true,
    gastaSiembra: true,
    minutos: 24,
    necesitaIps: true,
    multiplicador: 1,
    escribe: true,
    tipos: ['subida', 'qr', 'ingreso', 'lectura'],
    parametrosDeK6: {},
  },
  paneles: {
    archivo: 'paneles.js',
    entrega: '026b',
    descripcion: 'la hora pico del panel del alumno y de los entrenadores de la franja',
    usaQr: false,
    usaCaja: false,
    minutos: 10,
    necesitaIps: true,
    multiplicador: 1,
    escribe: false,
    tipos: ['lectura', 'ingreso'],
    parametrosDeK6: {},
  },
  'ingreso-masivo': {
    archivo: 'ingreso.js',
    entrega: '026b',
    descripcion:
      'el primer ingreso de los alumnos (con cambio de clave el 10 %) y el ingreso del resto, cada uno desde su IP',
    usaQr: false,
    usaCaja: false,
    gastaSiembra: true,
    minutos: 10,
    necesitaIps: true,
    multiplicador: 1,
    escribe: false,
    tipos: ['ingreso'],
    parametrosDeK6: {},
  },
  'misma-ip': {
    archivo: 'misma-ip.js',
    entrega: '026b',
    descripcion:
      'el wifi de una academia y la falsificación de la IP: ingresos, formulario y lecturas desde una sola conexión; con --detras-de-proxy, detrás del proxy del hosting',
    usaQr: false,
    usaCaja: false,
    minutos: 3,
    necesitaIps: false,
    multiplicador: 1,
    escribe: false,
    tipos: ['ingreso'],
    parametrosDeK6: {},
  },
  tareas: {
    archivo: '',
    sinK6: true,
    gastaSiembra: true,
    entrega: '026b',
    descripcion:
      'las tareas programadas (faltas, cierre de mes y limpieza) con todas las academias, llamando a los servicios con un `ahora`',
    usaQr: false,
    usaCaja: false,
    necesitaIps: false,
    multiplicador: 1,
    escribe: false,
    tipos: [],
    parametrosDeK6: {},
  },
  'mixto-pico': {
    archivo: 'mixto.js',
    entrega: '026b',
    descripcion: 'todo a la vez: QR, cobros, verificación, inscripciones, paneles y subidas',
    usaQr: false,
    qrOpcional: true,
    usaCaja: true,
    usaImagenes: true,
    usaSubidas: true,
    gastaSiembra: true,
    minutos: 10,
    necesitaIps: true,
    multiplicador: 1,
    escribe: true,
    tipos: ['qr', 'lectura', 'escritura', 'subida', 'ingreso'],
    parametrosDeK6: {},
  },
  resistencia: {
    archivo: 'mixto.js',
    entrega: '026b',
    descripcion: 'mixto-pico ×2 durante 30 minutos',
    usaQr: false,
    qrOpcional: true,
    usaCaja: true,
    usaImagenes: true,
    usaSubidas: true,
    gastaSiembra: true,
    minutos: 30,
    necesitaIps: true,
    multiplicador: 2,
    escribe: true,
    tipos: ['qr', 'lectura', 'escritura', 'subida', 'ingreso'],
    parametrosDeK6: {},
  },
  estres: {
    archivo: 'mixto.js',
    entrega: '026b',
    descripcion: 'mixto-pico en escalones de 2 minutos (×1, ×3, ×5, ×10, ×20, ×40…) hasta romper una meta',
    usaQr: false,
    qrOpcional: true,
    usaCaja: true,
    usaImagenes: true,
    usaSubidas: true,
    gastaSiembra: true,
    minutos: 2,
    necesitaIps: true,
    multiplicador: 1,
    escribe: true,
    tipos: ['qr', 'lectura', 'escritura', 'subida', 'ingreso'],
    parametrosDeK6: {},
  },
});

/**
 * El multiplicador de carga que se usa: el que pidió `--multiplicador` o, si no se pidió, el del escenario (`qr-pico` es ×3, los demás ×1).
 * @param {Escenario} escenario
 * @param {number | string | undefined} pedido
 */
export function multiplicadorDe(escenario, pedido) {
  return pedido === undefined ? escenario.multiplicador : Number(pedido);
}

/** Los escenarios que trajo la 026b (todos están disponibles desde esa entrega). */
export const ESCENARIOS_DE_LA_026B = Object.freeze([
  'cobros',
  'inscripciones',
  'subidas',
  'paneles',
  'ingreso-masivo',
  'misma-ip',
  'tareas',
  'mixto-pico',
  'resistencia',
  'estres',
]);

/**
 * @param {string | undefined} nombre
 * @returns {{ escenario: Escenario } | { problema: string }}
 */
export function buscarEscenario(nombre) {
  if (!nombre) {
    return { problema: `Indica el escenario: ${Object.keys(ESCENARIOS).join(', ')}.` };
  }
  if (Object.hasOwn(ESCENARIOS, nombre)) return { escenario: ESCENARIOS[nombre] };
  return { problema: `No existe el escenario ${nombre}. Disponibles: ${Object.keys(ESCENARIOS).join(', ')}.` };
}

/** Los tramos de `subidas.js` (uno sin subidas y 1, 4, 8 y 16 a la vez de cada una de las 3 imágenes) y los escalones de `mixto.js` en el estrés. */
export const TRAMOS_DE_SUBIDAS = 13;
/** Cuántos escalones tiene el estrés: los de la lista `ESCALONES_DEL_ESTRES` de `corte.mjs` (la misma de `k6/mixto.js`, que una prueba compara). */
export const NUMERO_DE_ESCALONES_DEL_ESTRES = ESCALONES_DEL_ESTRES.length;

/**
 * Cuánto dura la corrida de k6 de un escenario, en minutos (sin el `setup` ni el `teardown`): lo que tiene que caber en la franja de clase para que el goteo
 * de QR valga. `minutos` es `--minutos`: la duración de toda la corrida, salvo en `estres`, donde es la de cada escalón. `subidas` reparte `minutos` en
 * `TRAMOS_DE_SUBIDAS` tramos de al menos 20 s, como `subidas.js`.
 * @param {string} nombre
 * @param {number} minutos
 */
export function duracionDeLaCorridaMinutos(nombre, minutos) {
  if (nombre === 'estres') return minutos * NUMERO_DE_ESCALONES_DEL_ESTRES;
  if (nombre === 'subidas')
    return (Math.max(20, Math.floor((minutos * 60) / TRAMOS_DE_SUBIDAS)) * TRAMOS_DE_SUBIDAS) / 60;
  return minutos;
}
