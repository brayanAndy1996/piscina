// Las metas por tipo de petición, de `scripts/carga/metas.json` (spec 026, DT-15): la misma tabla que lee `informe.mjs`. En k6 son `thresholds`.
// El lanzador pasa la ruta absoluta en `METAS`; sin ella, se busca junto a los escenarios.
import { rutaParaOpen } from './ruta.js';

const ruta = rutaParaOpen(__ENV.METAS || '../../metas.json');
/** Los códigos que el resumen cuenta por separado (el resto se suma en `http_reqs`). */
export const CODIGOS = [
  '200',
  '201',
  '204',
  '400',
  '401',
  '403',
  '404',
  '409',
  '422',
  '429',
  '500',
  '502',
  '503',
  '504',
];

export const metas = JSON.parse(open(ruta));

/**
 * Los `thresholds` de k6 para los tipos que un escenario usa: latencias p95 y p99 por tipo, la tasa de errores inesperados y los
 * contadores que el resumen necesita (peticiones por tipo, 5xx y cruces entre academias).
 */
export function umbrales(tipos, escenario, academias = []) {
  const umbrales = {
    cruce_academia: [`count<=${metas.errores.cruceDeAcademiasMaximo}`],
    respuestas_5xx: [`count<=${metas.errores.respuestas5xxMaximas}`],
    rechazos_429: ['count>=0'],
    checks: ['rate>=0'],
    // Las iteraciones que k6 no pudo lanzar por falta de usuarios virtuales: el informe las marca como límite del arnés.
    dropped_iterations: ['count>=0'],
  };
  for (const tipo of tipos) {
    const meta = metas.tipos[tipo];
    umbrales[`http_req_duration{tipo:${tipo}}`] = [`p(95)<=${meta.p95}`, `p(99)<=${meta.p99}`];
    umbrales[`http_req_failed{tipo:${tipo}}`] = [`rate<=${metas.errores.tasaDeInesperadosMaxima}`];
    umbrales[`http_reqs{tipo:${tipo}}`] = ['count>=0'];
  }
  for (const codigo of CODIGOS) umbrales[`respuestas_por_codigo{codigo:${codigo}}`] = ['count>=0'];
  for (const academia of academias) {
    umbrales[`creados{academia:${academia}}`] = ['count>=0'];
  }
  umbrales[`http_reqs{escenario:${escenario}}`] = ['count>=0'];
  return umbrales;
}

/** Los `thresholds` que hacen que k6 deje en el resumen cada contador por academia. */
export function umbralesDeContadores(nombres, academias) {
  const umbrales = {};
  for (const nombre of nombres) {
    for (const academia of academias) umbrales[`${nombre}{academia:${academia}}`] = ['count>=0'];
  }
  return umbrales;
}

/** Los `thresholds` que hacen que k6 deje en el resumen la latencia y la cuenta de cada ruta (etiqueta `endpoint`). */
export function umbralesDeRutas(rutas) {
  const umbrales = {};
  for (const ruta of rutas) {
    umbrales[`http_req_duration{endpoint:${ruta}}`] = ['p(95)>=0'];
    umbrales[`http_reqs{endpoint:${ruta}}`] = ['count>=0'];
  }
  return umbrales;
}

/**
 * Los `thresholds` de un escalón del estrés (`escalon:x5`): las metas de latencia y de errores de cada tipo, con corte inmediato al romperse
 * (`abortOnFail`, tras `espera` de calentamiento), para que la corrida pare en el primer escalón que no cumple (criterio 38).
 */
export function umbralesDeEscalon(tipos, escalon, espera = '30s') {
  const umbrales = {};
  for (const tipo of tipos) {
    const meta = metas.tipos[tipo];
    umbrales[`http_req_duration{tipo:${tipo},escalon:${escalon}}`] = [
      { threshold: `p(95)<=${meta.p95}`, abortOnFail: true, delayAbortEval: espera },
      { threshold: `p(99)<=${meta.p99}`, abortOnFail: true, delayAbortEval: espera },
    ];
    umbrales[`http_req_failed{tipo:${tipo},escalon:${escalon}}`] = [
      { threshold: `rate<=${metas.errores.tasaDeInesperadosMaxima}`, abortOnFail: true, delayAbortEval: espera },
    ];
    umbrales[`http_reqs{tipo:${tipo},escalon:${escalon}}`] = ['count>=0'];
  }
  return umbrales;
}
