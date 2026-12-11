// Los escenarios que el lanzador conoce (spec 026, tabla «Escenarios y perfiles»). Cada uno dice qué script de k6 lo corre y qué necesita:
// QR (hora de clase), caja (medianoche y fin de mes) o muchas IPs (rango de loopback). Los de la 026b aún no están.

/**
 * @typedef {{
 *   archivo: string,
 *   entrega: string,
 *   descripcion: string,
 *   usaQr: boolean,
 *   usaCaja: boolean,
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
});

/**
 * El multiplicador de carga que se usa: el que pidió `--multiplicador` o, si no se pidió, el del escenario (`qr-pico` es ×3, los demás ×1).
 * @param {Escenario} escenario
 * @param {number | string | undefined} pedido
 */
export function multiplicadorDe(escenario, pedido) {
  return pedido === undefined ? escenario.multiplicador : Number(pedido);
}

/** Los escenarios que son de la 026b y todavía no existen: el mensaje del lanzador los distingue de un nombre mal escrito. */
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
  const escenario = ESCENARIOS[nombre];
  if (escenario) return { escenario };
  if (ESCENARIOS_DE_LA_026B.includes(nombre)) {
    return {
      problema: `El escenario ${nombre} es de la entrega 026b y todavía no está disponible. Disponibles: ${Object.keys(ESCENARIOS).join(', ')}.`,
    };
  }
  return { problema: `No existe el escenario ${nombre}. Disponibles: ${Object.keys(ESCENARIOS).join(', ')}.` };
}
