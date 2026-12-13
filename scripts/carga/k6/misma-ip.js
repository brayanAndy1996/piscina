// Escenario `misma-ip` (spec 026, criterios 36 y 44; spec 027, criterios 27 a 29): lo que pasa cuando muchos usuarios salen por una sola IP (el wifi de la
// academia) y cuando todos llegan detrás del proxy del hosting. Un solo usuario virtual, sin `K6_LOCAL_IPS`. Lo que se espera de cada fase vive en
// `scripts/carga/lib/informe.mjs` (`FASES_DE_MISMA_IP`), que el informe compara con lo medido.
//
// Corrida directa (sin `DETRAS_DE_PROXY`; la API de carga arranca sin `PROXIES_DE_CONFIANZA`, como en la PC):
//   D1: 30 ingresos con éxito en 60 s desde una IP, sin cabeceras: los 30 pasan.
//   D2: 12 ingresos con clave equivocada (DNI sin cuenta), cada uno con una `X-Forwarded-For` distinta: 10 × 401 y 2 × 429 (la cabecera se ignora).
//   D3: 14 envíos del formulario público seguidos (cuerpo vacío): 10 × 400 y 4 × 429 (10 por hora).
//   D4: 70 lecturas públicas en 30 s: 60 × 200 y 10 × 429 (60 por minuto).
// Corrida detrás del proxy (`DETRAS_DE_PROXY=1`; la API de carga arranca con `PROXIES_DE_CONFIANZA=loopback` y k6 hace de proxy en loopback):
//   P1: 30 ingresos con éxito en 60 s, todos con `X-Forwarded-For: 203.0.113.10`: los 30 pasan.
//   P2: 30 ingresos con éxito, cada uno con una `X-Forwarded-For` distinta: los 30 pasan.
//   P3: 12 ingresos con clave equivocada con `X-Forwarded-For: <IP distinta>, 203.0.113.20` (lo de la izquierda es falsificado): 10 × 401 y 2 × 429.
//   P4: 12 ingresos con clave equivocada, cada uno con una sola `X-Forwarded-For` distinta: 12 × 401.
//   P5: 14 envíos del formulario con `X-Forwarded-For: 203.0.113.50` (10 × 400 y 4 × 429) y uno más con `203.0.113.51` (400).
// Los ingresos con clave equivocada usan DNI que no están en la siembra (no bloquean a ningún alumno sembrado). Los códigos de cada fase son lo
// medido: si no coinciden con lo esperado, es un hallazgo del informe (alto, y cuenta para el código de salida).
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, CARPETA, DETRAS_DE_PROXY.
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import './lib/aislamiento.js';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { umbrales } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { ingresar } from './lib/sesion.js';
import { BASE, ESCENARIO, llamar } from './lib/comun.js';

const DETRAS_DE_PROXY = __ENV.DETRAS_DE_PROXY === '1';
const FASES = DETRAS_DE_PROXY ? ['P1', 'P2', 'P3', 'P4', 'P5'] : ['D1', 'D2', 'D3', 'D4'];
const CODIGOS = ['200', '400', '401', '429', 'otro'];
const respuestasDeLaFase = new Counter('misma_ip_respuestas');

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const academia = meta.academias[0].nombreCorto;
const delaAcademia = alumnosPorAcademia(meta, alumnos)[academia];
const CLAVE_EQUIVOCADA = 'clave-equivocada-de-carga';

export const options = {
  scenarios: {
    una_ip: { executor: 'per-vu-iterations', exec: 'unaIp', vus: 1, iterations: 1, maxDuration: '600s' },
  },
  thresholds: {
    ...umbrales(['ingreso']),
    ...Object.fromEntries(
      FASES.flatMap((fase) =>
        CODIGOS.map((codigo) => [`misma_ip_respuestas{fase:${fase},codigo:${codigo}}`, ['count>=0']]),
      ),
    ),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

function contar(fase, estado) {
  const codigo = ['200', '400', '401', '429'].includes(String(estado)) ? String(estado) : 'otro';
  respuestasDeLaFase.add(1, { fase, codigo });
}

/** Un DNI de 8 dígitos que no existe en la siembra (la siembra usa de 10 000 000 en adelante): empieza con 0, así que nunca bloquea a un alumno. */
function dniSinCuenta(numero) {
  return `0700${String(numero).padStart(4, '0')}`;
}

/**
 * 30 ingresos con éxito de los alumnos `desde` a `desde + 29` de la academia, uno cada `pausa` segundos. `cabecera(i)` es la `X-Forwarded-For` del
 * ingreso `i` (o `null` para ninguna).
 */
function ingresosConExito(fase, desde, cabecera, pausa) {
  for (let i = 0; i < 30; i += 1) {
    const alumno = delaAcademia[(desde + i) % delaAcademia.length];
    const valor = cabecera(i);
    const { estado } = ingresar(BASE, academia, alumno.dni, meta.claveDeCarga, {
      etiquetas: { escenario: ESCENARIO, fase },
      esperados: [200, 429],
      cabeceras: valor === null ? {} : { 'X-Forwarded-For': valor },
    });
    contar(fase, estado);
    sleep(pausa);
  }
}

/** 12 ingresos con clave equivocada de DNI sin cuenta; `cabecera(i)` es la `X-Forwarded-For` del ingreso `i` (o `null`). */
function ingresosConClaveEquivocada(fase, primerDni, cabecera) {
  for (let i = 0; i < 12; i += 1) {
    const valor = cabecera(i);
    const { estado } = ingresar(BASE, academia, dniSinCuenta(primerDni + i), CLAVE_EQUIVOCADA, {
      etiquetas: { escenario: ESCENARIO, fase },
      esperados: [401, 429],
      cabeceras: valor === null ? {} : { 'X-Forwarded-For': valor },
    });
    contar(fase, estado);
  }
}

/** `n` envíos del formulario público con cuerpo vacío (400 mientras no se alcance el límite de 10 por hora, 429 después); `cabecera` es la `X-Forwarded-For` o `null`. */
function envios(fase, n, cabecera) {
  for (let i = 0; i < n; i += 1) {
    const respuesta = llamar('POST', `/api/a/${academia}/inscripcion`, {
      json: {},
      tipo: 'ingreso',
      academia,
      endpoint: 'envio-formulario',
      esperados: [400, 429],
      etiquetas: { fase },
      cabeceras: cabecera === null ? {} : { 'X-Forwarded-For': cabecera },
    });
    contar(fase, respuesta.status);
  }
}

/** Una IP distinta por número (documentación, 198.51.100.0/24 y 203.0.113.0/24: nunca una IP real). */
function ipDistinta(numero) {
  return `198.51.100.${(numero % 250) + 1}`;
}

/** Las fases de la corrida directa: la API no tiene proxies de confianza y toda cabecera se ignora. */
function corridaDirecta() {
  ingresosConExito('D1', 0, () => null, 2);
  ingresosConClaveEquivocada('D2', 1, (i) => ipDistinta(i));
  envios('D3', 14, null);
  for (let i = 0; i < 70; i += 1) {
    const respuesta = llamar('GET', `/api/a/${academia}/inscripcion/meses`, {
      tipo: 'ingreso',
      academia,
      endpoint: 'lectura-publica',
      esperados: [200, 429],
      etiquetas: { fase: 'D4' },
    });
    contar('D4', respuesta.status);
    sleep(0.4);
  }
}

/** Las fases detrás del proxy: la API confía en loopback (k6 hace de proxy) y la IP del cliente sale de `X-Forwarded-For`. */
function corridaDetrasDelProxy() {
  ingresosConExito('P1', 0, () => '203.0.113.10', 2);
  ingresosConExito('P2', 30, (i) => `203.0.113.${100 + i}`, 0.5);
  ingresosConClaveEquivocada('P3', 1, (i) => `${ipDistinta(i)}, 203.0.113.20`);
  ingresosConClaveEquivocada('P4', 101, (i) => `203.0.113.${150 + i}`);
  envios('P5', 14, '203.0.113.50');
  envios('P5', 1, '203.0.113.51');
}

export function unaIp() {
  if (DETRAS_DE_PROXY) corridaDetrasDelProxy();
  else corridaDirecta();
  check(null, { 'la corrida terminó': () => true });
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
