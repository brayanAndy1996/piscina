// El resumen de fin de la corrida (spec 026, criterio 26): `handleSummary` escribe el resumen crudo (todas las métricas con sus valores y el
// resultado de cada umbral) para `informe.mjs`, y una versión corta en la consola. No guarda peticiones sueltas ni datos de personas.

/** Las estadísticas de las tendencias que pide el criterio 26. `count` da el número de peticiones por tipo. */
export const ESTADISTICAS = ['min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max', 'avg', 'count'];

function lineaDeTipo(nombre, metrica) {
  const v = metrica.values;
  const redondear = (n) => (typeof n === 'number' ? n.toFixed(1) : '-');
  return `  ${nombre}: n=${v.count} p50=${redondear(v.med)} p95=${redondear(v['p(95)'])} p99=${redondear(v['p(99)'])} max=${redondear(v.max)} ms`;
}

/**
 * @param {object} data lo que k6 pasa a `handleSummary`
 * @param {string} escenario
 * @param {object} [extra] datos propios del escenario que el informe necesita (por ejemplo, cuándo termina cada flujo con tope)
 */
export function armarResumen(data, escenario, extra) {
  const salida = {
    version: 1,
    escenario,
    duracionMs: data.state ? data.state.testRunDurationMs : null,
    metricas: {},
  };
  if (extra) salida.extra = extra;
  for (const [nombre, metrica] of Object.entries(data.metrics)) {
    const umbrales = {};
    if (metrica.thresholds) {
      for (const [expresion, resultado] of Object.entries(metrica.thresholds)) {
        umbrales[expresion] = resultado.ok === true;
      }
    }
    salida.metricas[nombre] = { tipo: metrica.type, valores: metrica.values, umbrales };
  }
  const lineas = [`Escenario ${escenario}:`];
  for (const [nombre, metrica] of Object.entries(data.metrics)) {
    if (/^http_req_duration\{tipo:[a-z]+\}$/.test(nombre)) lineas.push(lineaDeTipo(nombre, metrica));
  }
  const cruces = data.metrics.cruce_academia ? data.metrics.cruce_academia.values.count : 0;
  const cincoXX = data.metrics.respuestas_5xx ? data.metrics.respuestas_5xx.values.count : 0;
  lineas.push(`  cruces entre academias: ${cruces}; respuestas 5xx: ${cincoXX}`);
  return { salida, texto: `${lineas.join('\n')}\n` };
}

/** El mapa que `handleSummary` devuelve: el JSON en la carpeta de la corrida y el texto corto en la consola. */
export function mapaDeResumen(data, escenario, carpeta, extra) {
  const { salida, texto } = armarResumen(data, escenario, extra);
  const archivos = { stdout: texto };
  if (carpeta) archivos[`${carpeta}/k6-resumen.json`] = JSON.stringify(salida);
  return archivos;
}
