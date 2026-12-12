// El costo de la seguridad por fila (spec 026, criterio 45 y T12): compara `GET /api/salud` (sin transacción), `GET /api/sesion` (una transacción
// con el contexto de la academia) y `GET /api/mi-academia`. Corre en tres tramos seguidos, cada uno a la misma tasa, con la sesión de una
// secretaria. No escanea QR, así que corre a cualquier hora.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): BASE_URL, MANIFIESTO, METAS, CARPETA, TASA (por segundo, por defecto 40) y
// SEGUNDOS (por tramo, por defecto 30).
import { check } from 'k6';
import http from 'k6/http';
import { comprobarPersona } from './lib/aislamiento.js';
import { cargarManifiesto } from './lib/manifiesto.js';
import { umbrales } from './lib/metas.js';
import { ESTADISTICAS, mapaDeResumen } from './lib/resumen.js';
import { contarRechazos, iniciarSesion } from './lib/sesion.js';

const ESCENARIO = 'salud';
const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const TASA = Number(__ENV.TASA || 40);
const SEGUNDOS = Number(__ENV.SEGUNDOS || 30);
const TRAMOS = ['salud', 'sesion', 'mi-academia'];

const { meta } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const academia = meta.academias[0];

const escenarios = {};
TRAMOS.forEach((tramo, i) => {
  escenarios[tramo.replace('-', '_')] = {
    executor: 'constant-arrival-rate',
    exec: 'consultar',
    rate: TASA,
    timeUnit: '1s',
    duration: `${SEGUNDOS}s`,
    startTime: `${i * (SEGUNDOS + 2)}s`,
    preAllocatedVUs: 10,
    maxVUs: 100,
    env: { TRAMO: tramo },
  };
});

const extra = {};
for (const tramo of TRAMOS) {
  extra[`http_req_duration{endpoint:${tramo}}`] = ['p(95)>=0'];
  extra[`http_reqs{endpoint:${tramo}}`] = ['count>=0'];
}

export const options = {
  scenarios: escenarios,
  thresholds: { ...umbrales(['lectura', 'ingreso'], ESCENARIO), ...extra },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

export function setup() {
  const cookie = iniciarSesion(BASE, academia.nombreCorto, academia.secretarias[0], meta.claveDeCarga, {
    escenario: ESCENARIO,
  });
  if (!cookie) throw new Error(`No se pudo iniciar la sesión en ${academia.nombreCorto}.`);
  return { cookie };
}

export function consultar(datos) {
  const tramo = __ENV.TRAMO;
  const ruta = tramo === 'salud' ? '/api/salud' : tramo === 'sesion' ? '/api/sesion' : '/api/mi-academia';
  const respuesta = http.get(`${BASE}${ruta}`, {
    headers: tramo === 'salud' ? {} : { Cookie: datos.cookie },
    tags: { tipo: 'lectura', escenario: ESCENARIO, academia: academia.nombreCorto, endpoint: tramo },
    responseCallback: http.expectedStatuses(200),
  });
  contarRechazos(respuesta, { academia: academia.nombreCorto });
  check(respuesta, { [`${tramo} 200`]: (r) => r.status === 200 }, { escenario: ESCENARIO });
  if (tramo === 'sesion' && respuesta.status === 200) {
    comprobarPersona(respuesta.json('usuario'), academia.apellidosMaternos, {
      academia: academia.nombreCorto,
      escenario: ESCENARIO,
    });
  }
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
