// Los umbrales de k6 del estrés (spec 026, criterio 38). Son funciones puras (reciben las metas), sin los módulos de k6, para poder probarlas con Vitest;
// `metas.js` las usa con las metas de `metas.json`.

/** Los códigos que el resumen cuenta por separado (el resto se suma en `http_reqs`). */
export const CODIGOS_DE_RESPUESTA = [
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

/** Los segundos de calentamiento de cada escalón antes de que sus umbrales puedan cortar la corrida. */
export const CALENTAMIENTO_DEL_ESCALON_SEGUNDOS = 30;

/**
 * El `delayAbortEval` de un escalón. k6 lo cuenta desde el inicio de la PRUEBA, no desde el del escenario (comprobado con k6 1.8.3): para que cada escalón
 * tenga sus propios segundos de calentamiento hay que sumarle el instante en que el escalón empieza (`inicioDelEscalonSegundos`).
 */
export function esperaDelEscalon(inicioDelEscalonSegundos, calentamiento = CALENTAMIENTO_DEL_ESCALON_SEGUNDOS) {
  return `${inicioDelEscalonSegundos + calentamiento}s`;
}

/**
 * Los umbrales de un escalón del estrés (`escalon:x5`): las metas de latencia y de errores de cada tipo, con corte inmediato al romperse (`abortOnFail`, tras
 * `espera`, que es un instante de la prueba y no una duración: ver `esperaDelEscalon`), para que la corrida pare en el primer escalón que no cumple. Excepción: los tipos de `metas.estres.tiposSinCorteInmediato`
 * (el QR) solo se observan, sin corte ni meta: tienen un tope de peticiones (cada alumno de la franja se escanea una vez) y en un escalón corto tienen muy
 * pocas muestras, y un p95 sobre unas decenas de peticiones no es una medida. El informe los juzga después y solo si el escalón tiene el mínimo de
 * muestras (`metas.estres.muestrasMinimasPorTipoEnEscalon`).
 */
export function umbralesDeEscalon(metas, tipos, escalon, espera = '30s') {
  const sinCorte = (metas.estres && metas.estres.tiposSinCorteInmediato) || [];
  const umbrales = {};
  for (const tipo of tipos) {
    const meta = metas.tipos[tipo];
    if (sinCorte.includes(tipo)) {
      umbrales[`http_req_duration{tipo:${tipo},escalon:${escalon}}`] = ['p(95)>=0'];
      umbrales[`http_req_failed{tipo:${tipo},escalon:${escalon}}`] = ['rate>=0'];
    } else {
      umbrales[`http_req_duration{tipo:${tipo},escalon:${escalon}}`] = [
        { threshold: `p(95)<=${meta.p95}`, abortOnFail: true, delayAbortEval: espera },
        { threshold: `p(99)<=${meta.p99}`, abortOnFail: true, delayAbortEval: espera },
      ];
      umbrales[`http_req_failed{tipo:${tipo},escalon:${escalon}}`] = [
        { threshold: `rate<=${metas.errores.tasaDeInesperadosMaxima}`, abortOnFail: true, delayAbortEval: espera },
      ];
    }
    umbrales[`http_reqs{tipo:${tipo},escalon:${escalon}}`] = ['count>=0'];
  }
  return umbrales;
}

/**
 * Los umbrales de solo observación de toda la corrida del estrés (sin meta ni corte): la latencia, los errores y la cuenta de cada tipo y la cuenta de cada
 * código de respuesta. Hacen que k6 deje esas métricas en el resumen; sin ellas, el informe del estrés tenía vacías las tablas por tipo y por código
 * (en el estrés las metas son por escalón y no hay ninguna global).
 */
export function umbralesDeObservacionDelEstres(tipos, escenario) {
  const umbrales = {};
  for (const tipo of tipos) {
    umbrales[`http_req_duration{tipo:${tipo}}`] = ['p(95)>=0'];
    umbrales[`http_req_failed{tipo:${tipo}}`] = ['rate>=0'];
    umbrales[`http_reqs{tipo:${tipo}}`] = ['count>=0'];
  }
  for (const codigo of CODIGOS_DE_RESPUESTA) umbrales[`respuestas_por_codigo{codigo:${codigo}}`] = ['count>=0'];
  umbrales[`http_reqs{escenario:${escenario}}`] = ['count>=0'];
  return umbrales;
}
