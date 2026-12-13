// El informe de una corrida (spec 026, criterios 26 a 28 y 52). Todo aquí es puro: recibe lo que dejaron k6, el medidor de la API, el
// muestreo de PostgreSQL y la verificación posterior, y devuelve el informe en JSON y en Markdown, los hallazgos H-n y el código de
// salida. El informe no lleva el nombre del equipo ni del usuario, rutas absolutas, IPs, DNIs, tokens, nombres de personas ni URLs
// (`datosProhibidos` lo comprueba antes de escribirlo).

import {
  CAPACIDAD_MINIMA_DEL_ESTRES,
  cumpleElMargenDeCapacidad,
  FACTOR_DE_DEMANDA,
  MARGEN_MINIMO_DE_CAPACIDAD,
} from './dimensionamiento.mjs';
import { MARGEN_DEL_QR_MINUTOS } from './hora.mjs';

/** Códigos de salida de `carga:correr` (criterio 28). */
export const CODIGO_CUMPLE = 0;
export const CODIGO_NO_CUMPLE = 1;
export const CODIGO_INVALIDA = 2;

const MB = 1024 * 1024;

/**
 * Las peticiones mínimas de un tipo en un escalón del estrés para juzgarlo (DT-36): con menos, un p95 o un p99 no es una medida (el QR tiene un tope de
 * peticiones, porque cada alumno de la franja se escanea una vez, y desde ×3 se agota en segundos). Ese tipo no rompe el escalón y el informe dice «muestras
 * insuficientes». El valor viene de `metas.json` (`estres.muestrasMinimasPorTipoEnEscalon`); este es el de respaldo.
 */
export const MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON = 100;
const redondear = (numero, decimales = 1) => {
  const factor = 10 ** decimales;
  return Math.round(numero * factor) / factor;
};

/** Las líneas de un archivo JSON por línea; ignora las vacías y las que no se pueden leer. */
export function leerJsonl(texto) {
  const lineas = [];
  for (const linea of String(texto).split('\n')) {
    if (linea.trim() === '') continue;
    try {
      lineas.push(JSON.parse(linea));
    } catch {
      // Una línea cortada al final del archivo (la API se detuvo a media escritura) no invalida el resto.
    }
  }
  return lineas;
}

/** Resumen del medidor de la API (criterio 24). `ventana` (opcional) recorta a las muestras de la ejecución de k6. */
export function resumirProceso(lineas, ventana) {
  const dentro = lineas.filter((l) => !ventana || (l.t >= ventana.desde && l.t <= ventana.hasta));
  const muestras = dentro.length > 0 ? dentro : lineas;
  if (muestras.length === 0) return null;
  const cpu = muestras.map((m) => m.cpuUsuario + m.cpuSistema);
  const media = (valores) => valores.reduce((a, b) => a + b, 0) / valores.length;
  return {
    muestras: muestras.length,
    cpuMediaPct: redondear(media(cpu)),
    cpuMaximaPct: redondear(Math.max(...cpu)),
    rssMaximaMb: redondear(Math.max(...muestras.map((m) => m.rss)) / MB),
    heapMaximoMb: redondear(Math.max(...muestras.map((m) => m.heapUsed)) / MB),
    externaMaximaMb: redondear(Math.max(...muestras.map((m) => m.external)) / MB),
    retrasoP99MaximoMs: redondear(Math.max(...muestras.map((m) => m.retrasoP99))),
    retrasoP50MedioMs: redondear(media(muestras.map((m) => m.retrasoP50))),
    retrasoMaximoMs: redondear(Math.max(...muestras.map((m) => m.retrasoMax))),
  };
}

/**
 * Si la memoria o las conexiones crecen sin límite (criterio 38, `resistencia`): el máximo de los últimos 5 minutos frente al de los minutos 5 a 10.
 * Si la corrida dura menos de 10 minutos (una versión corta), los tramos son el segundo y el tercer tercio de la corrida. Los tiempos son los de las muestras
 * (`t`, en milisegundos); `desde` y `hasta` son los de k6.
 * @param {{ procesos: Array<{ t: number, rss: number }>, postgres: Array<{ t: number, total: number }>, desde: number, hasta: number }} entrada
 * @returns {{ tramos: string, rssBaseMb: number | null, rssFinalMb: number | null, factorDeRss: number | null, conexionesBase: number | null, conexionesFinales: number | null } | null}
 */
export function crecimientoEnElTiempo({ procesos, postgres, desde, hasta }) {
  const total = hasta - desde;
  if (!(total > 0)) return null;
  const MINUTO = 60_000;
  const larga = total >= 10 * MINUTO;
  const base = larga ? [desde + 5 * MINUTO, desde + 10 * MINUTO] : [desde + total / 3, desde + (2 * total) / 3];
  const final = larga ? [hasta - 5 * MINUTO, hasta] : [desde + (2 * total) / 3, hasta];
  const maximo = (muestras, tramo, campo) => {
    const valores = muestras.filter((m) => m.t >= tramo[0] && m.t <= tramo[1]).map((m) => m[campo]);
    return valores.length === 0 ? null : Math.max(...valores);
  };
  const rssBase = maximo(procesos, base, 'rss');
  const rssFinal = maximo(procesos, final, 'rss');
  return {
    tramos: larga
      ? 'últimos 5 minutos frente a los minutos 5 a 10'
      : 'último tercio frente al segundo tercio (corrida de menos de 10 minutos)',
    rssBaseMb: rssBase === null ? null : redondear(rssBase / MB),
    rssFinalMb: rssFinal === null ? null : redondear(rssFinal / MB),
    factorDeRss: rssBase && rssFinal !== null ? redondear(rssFinal / rssBase, 2) : null,
    conexionesBase: maximo(postgres, base, 'total'),
    conexionesFinales: maximo(postgres, final, 'total'),
  };
}

/** Resumen del muestreo de PostgreSQL (criterio 25). */
export function resumirPostgres(lineas) {
  const muestras = lineas.filter((l) => l.tipo === 'muestra');
  const tamanos = lineas.filter((l) => l.tipo === 'tamano');
  const consultas = lineas.find((l) => l.tipo === 'consultas');
  if (muestras.length === 0) return null;
  const maximoPorEstado = { active: 0, idle: 0, 'idle in transaction': 0, otro: 0, desconocido: 0 };
  for (const muestra of muestras) {
    const sumas = { active: 0, idle: 0, 'idle in transaction': 0, otro: 0, desconocido: 0 };
    for (const estados of Object.values(muestra.conexiones ?? {})) {
      for (const [estado, n] of Object.entries(estados)) sumas[estado] = (sumas[estado] ?? 0) + n;
    }
    for (const estado of Object.keys(maximoPorEstado)) {
      maximoPorEstado[estado] = Math.max(maximoPorEstado[estado], sumas[estado] ?? 0);
    }
  }
  const primera = muestras[0];
  const ultima = muestras[muestras.length - 1];
  const tamano = (momento) => tamanos.find((t) => t.momento === momento)?.bytes;
  return {
    muestras: muestras.length,
    conexionesMaximas: Math.max(...muestras.map((m) => m.total)),
    conexionesMaximasPorEstado: maximoPorEstado,
    veElEstadoDeLasConexiones: lineas.find((l) => l.tipo === 'capacidades')?.veEstados === true,
    bloqueosEnEsperaMaximos: Math.max(...muestras.map((m) => m.bloqueosEnEspera)),
    deadlocks: Math.max(0, ultima.deadlocks - primera.deadlocks),
    transaccionesConfirmadas: Math.max(0, ultima.xactCommit - primera.xactCommit),
    transaccionesRevertidas: Math.max(0, ultima.xactRollback - primera.xactRollback),
    tamanoInicialMb: tamano('inicio') === undefined ? null : redondear(tamano('inicio') / MB),
    tamanoFinalMb: tamano('fin') === undefined ? null : redondear(tamano('fin') / MB),
    estadisticasDeConsultas: consultas?.disponible === true,
    consultasMasPesadas: consultas?.top ?? [],
    recursos: resumirRecursosDePostgres(lineas),
  };
}

/**
 * La memoria (PSS) y la CPU de los procesos de PostgreSQL de una corrida (`tipo: 'recursos'` del muestreo). Siempre devuelve algo: sin la línea de capacidades (una
 * corrida de antes de la 026c) dice que no se midió, y si no se pudo medir (Windows, Mac, PostgreSQL en Docker, sin permiso) da el motivo.
 * @returns {{ disponible: boolean, motivo: string | null, pssDisponible: boolean, motivoDeLaPss: string | null, muestras: number, procesosMaximos: number | null,
 *   pssMaximoMb: number | null, cpuMediaPct: number | null, cpuMaximaPct: number | null }}
 */
export function resumirRecursosDePostgres(lineas) {
  const capacidades = lineas.find((l) => l.tipo === 'capacidades')?.recursosDelSistema;
  const vacio = {
    disponible: false,
    motivo: null,
    pssDisponible: false,
    motivoDeLaPss: null,
    muestras: 0,
    procesosMaximos: null,
    pssMaximoMb: null,
    cpuMediaPct: null,
    cpuMaximaPct: null,
  };
  if (!capacidades) return { ...vacio, motivo: 'no se midió en esta corrida (es de una versión anterior del arnés)' };
  if (capacidades.disponible !== true) {
    return { ...vacio, motivo: capacidades.motivo ?? 'no disponible' };
  }
  const muestras = lineas.filter((l) => l.tipo === 'recursos');
  const conPss = muestras.filter((m) => typeof m.pssKb === 'number');
  const cpu = muestras.map((m) => m.cpuPct).filter((c) => typeof c === 'number');
  return {
    disponible: muestras.length > 0,
    motivo: muestras.length > 0 ? null : 'el muestreo no dejó ninguna lectura de los procesos',
    pssDisponible: conPss.length > 0,
    motivoDeLaPss: conPss.length > 0 ? null : (capacidades.motivoDeLaPss ?? 'no se pudo leer'),
    muestras: muestras.length,
    procesosMaximos: muestras.length > 0 ? Math.max(...muestras.map((m) => m.procesos ?? 0)) : null,
    pssMaximoMb: conPss.length > 0 ? redondear(Math.max(...conPss.map((m) => m.pssKb)) / 1024) : null,
    cpuMediaPct: cpu.length > 0 ? redondear(cpu.reduce((a, b) => a + b, 0) / cpu.length) : null,
    cpuMaximaPct: cpu.length > 0 ? redondear(Math.max(...cpu)) : null,
  };
}

/**
 * La clasificación de las rutas de la API en los cinco tipos del arnés (`qr`, `lectura`, `escritura`, `subida` e `ingreso`): la misma etiqueta `tipo` que ponen los
 * scripts de k6 (`k6/lib/*.js`, `k6/qr.js`, `k6/salud.js`), para poder comparar las latencias de k6 (desde el cliente) con las del servidor (`api.log`). Una ruta
 * que el arnés no pide devuelve `null` y no cuenta. En `misma-ip` las rutas públicas de inscripción se piden con el tipo `ingreso`, como en su script.
 * @param {string} metodo
 * @param {string} url con o sin parámetros de consulta
 * @param {string} [escenario]
 * @returns {string | null}
 */
export function clasificarRuta(metodo, url, escenario) {
  const ruta = String(url).split('?')[0].replace(/\/+$/, '');
  const verbo = String(metodo).toUpperCase();
  if (escenario === 'misma-ip' && /^\/api\/a\/[^/]+\/inscripcion(?:\/meses)?$/.test(ruta)) return 'ingreso';
  for (const [metodoDeLaRegla, patron, tipo] of REGLAS_DE_RUTAS) {
    if (metodoDeLaRegla === verbo && patron.test(ruta)) return tipo;
  }
  return null;
}

/** Las rutas que piden los escenarios, por método y patrón (los ids y la academia, como `[^/]+`). El orden no importa: los patrones no se solapan. */
const REGLAS_DE_RUTAS = [
  ['POST', /^\/api\/a\/[^/]+\/sesion$/, 'ingreso'],
  ['POST', /^\/api\/sesion\/clave$/, 'ingreso'],
  ['POST', /^\/api\/asistencias\/qr$/, 'qr'],
  ['GET', /^\/api\/(?:salud|sesion|mi-academia)$/, 'lectura'],
  ['GET', /^\/api\/a\/[^/]+\/inscripcion(?:\/meses)?$/, 'lectura'],
  ['POST', /^\/api\/a\/[^/]+\/inscripcion\/cotizacion$/, 'lectura'],
  ['POST', /^\/api\/a\/[^/]+\/inscripcion$/, 'escritura'],
  ['PUT', /^\/api\/a\/[^/]+\/solicitudes\/(?:foto|comprobante)$/, 'subida'],
  ['GET', /^\/api\/cajas\/actual$/, 'lectura'],
  ['POST', /^\/api\/cajas$/, 'escritura'],
  ['GET', /^\/api\/alumnos\/[^/]+\/renovacion$/, 'lectura'],
  ['POST', /^\/api\/alumnos\/[^/]+\/renovacion\/cotizacion$/, 'lectura'],
  ['POST', /^\/api\/alumnos\/[^/]+\/renovacion\/efectivo$/, 'escritura'],
  ['PUT', /^\/api\/alumnos\/[^/]+\/renovacion\/comprobante$/, 'subida'],
  ['GET', /^\/api\/pagos\/pendientes$/, 'lectura'],
  ['POST', /^\/api\/pagos\/[^/]+\/(?:aprobacion|rechazo)$/, 'escritura'],
  ['GET', /^\/api\/(?:mi-panel|mi-carnet|mi-horario)(?:\/[^/]+)*$/, 'lectura'],
  ['GET', /^\/api\/mis-alumnos\/[^/]+(?:\/asistencias)?$/, 'lectura'],
  ['POST', /^\/api\/alumnos\/[^/]+\/consentimiento-imagen$/, 'escritura'],
  ['PUT', /^\/api\/alumnos\/[^/]+\/foto$/, 'subida'],
  ['POST', /^\/api\/multimedia\/alumnos\/[^/]+$/, 'subida'],
];

/** El percentil `p` (0 a 100) de una lista ordenada, con interpolación lineal (como los percentiles de k6). */
function percentil(ordenados, p) {
  if (ordenados.length === 0) return 0;
  const posicion = (p / 100) * (ordenados.length - 1);
  const abajo = Math.floor(posicion);
  const arriba = Math.ceil(posicion);
  return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (posicion - abajo);
}

/**
 * Las latencias por tipo medidas en el servidor, desde el registro de la API (`api.log`, una línea de pino por petición con `req.method`, `req.url` y
 * `responseTime`, en milisegundos enteros). Se llama con cada línea; `resumen()` da el resultado. Solo cuenta las peticiones de la ventana de k6
 * (`ventana.desde` y `ventana.hasta`, milisegundos) y las clasifica con `clasificarRuta`; no guarda rutas ni cabeceras, solo los tiempos por tipo.
 * @param {{ desde: number, hasta: number } | undefined} ventana
 * @param {string} [escenario]
 */
export function acumuladorDeApiLog(ventana, escenario) {
  const tiempos = {};
  let sinClasificar = 0;
  return {
    agregar(linea) {
      if (!linea.includes('"responseTime"')) return;
      let registro;
      try {
        registro = JSON.parse(linea);
      } catch {
        return;
      }
      if (typeof registro.responseTime !== 'number' || typeof registro.req?.url !== 'string') return;
      if (ventana && !(registro.time >= ventana.desde && registro.time <= ventana.hasta)) return;
      const tipo = clasificarRuta(registro.req.method, registro.req.url, escenario);
      if (tipo === null) {
        sinClasificar += 1;
        return;
      }
      (tiempos[tipo] ??= []).push(registro.responseTime);
    },
    resumen() {
      const tipos = Object.entries(tiempos)
        .map(([tipo, lista]) => {
          const ordenados = [...lista].sort((a, b) => a - b);
          return {
            tipo,
            peticiones: ordenados.length,
            p50: redondear(percentil(ordenados, 50)),
            p90: redondear(percentil(ordenados, 90)),
            p95: redondear(percentil(ordenados, 95)),
            p99: redondear(percentil(ordenados, 99)),
            max: redondear(ordenados[ordenados.length - 1]),
          };
        })
        .sort((a, b) => (a.tipo < b.tipo ? -1 : 1));
      return tipos.length === 0 ? null : { tipos, sinClasificar };
    },
  };
}

/**
 * Pone al lado de cada tipo de k6 el del servidor: de cuánto es mayor la latencia del cliente (k6) que la del servidor, en % del p95 y del p99. k6 mide desde el
 * cliente, así que incluye la espera antes de que Node empiece a atender la petición (la cola del event loop) y el CPU que k6 mismo le quita al equipo.
 * @param {Array<{ tipo: string, p95: number, p99: number }>} tiposDeK6
 * @param {{ tipos: Array<{ tipo: string, peticiones: number, p50: number, p95: number, p99: number, max: number }> } | null} servidor
 */
export function compararConElServidor(tiposDeK6, servidor) {
  if (!servidor) return [];
  const diferencia = (cliente, srv) => (srv > 0 ? redondear((cliente / srv - 1) * 100, 0) : null);
  return servidor.tipos.map((s) => {
    const k = tiposDeK6.find((t) => t.tipo === s.tipo);
    return {
      ...s,
      p95DeK6: k?.p95 ?? null,
      p99DeK6: k?.p99 ?? null,
      p95MayorEnK6Pct: k ? diferencia(k.p95, s.p95) : null,
      p99MayorEnK6Pct: k ? diferencia(k.p99, s.p99) : null,
    };
  });
}

/** Un valor de una métrica de k6 en el resumen crudo, o `undefined`. */
function valor(resumen, nombre, estadistica) {
  return resumen.metricas?.[nombre]?.valores?.[estadistica];
}

/**
 * Resumen de k6 (criterio 26) con el veredicto de cada tipo contra las metas.
 * @param {object} resumen el `k6-resumen.json`
 * @param {object} metas `metas.json`
 */
export function resumirK6(resumen, metas) {
  const segundos = Math.max(1, (resumen.duracionMs ?? 0) / 1000);
  const tipos = [];
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^http_req_duration\{tipo:([a-z]+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    const tipo = coincidencia[1];
    const meta = metas.tipos[tipo];
    const n = valor(resumen, nombre, 'count') ?? 0;
    if (n === 0) continue;
    const p95 = valor(resumen, nombre, 'p(95)');
    const p99 = valor(resumen, nombre, 'p(99)');
    // `http_req_failed` es una tasa de fallos (1 = todos fallaron): las respuestas que el escenario no esperaba.
    const inesperados = valor(resumen, `http_req_failed{tipo:${tipo}}`, 'rate') ?? 0;
    const cumpleP95 = meta ? p95 <= meta.p95 : true;
    const cumpleP99 = meta ? p99 <= meta.p99 : true;
    tipos.push({
      tipo,
      peticiones: n,
      porSegundo: redondear(n / segundos, 2),
      p50: redondear(valor(resumen, nombre, 'med')),
      p90: redondear(valor(resumen, nombre, 'p(90)')),
      p95: redondear(p95),
      p99: redondear(p99),
      max: redondear(valor(resumen, nombre, 'max')),
      tasaDeInesperados: redondear(inesperados, 4),
      metaP95: meta?.p95 ?? null,
      metaP99: meta?.p99 ?? null,
      cumpleP95,
      cumpleP99,
      cumpleErrores: inesperados <= metas.errores.tasaDeInesperadosMaxima,
      cumple: cumpleP95 && cumpleP99 && inesperados <= metas.errores.tasaDeInesperadosMaxima,
    });
  }
  const codigos = {};
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^respuestas_por_codigo\{codigo:(\d+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    const n = valor(resumen, nombre, 'count') ?? 0;
    if (n > 0) codigos[coincidencia[1]] = n;
  }
  const endpoints = [];
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^http_req_duration\{endpoint:([a-z-]+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    endpoints.push({
      endpoint: coincidencia[1],
      peticiones: valor(resumen, nombre, 'count') ?? 0,
      p50: redondear(valor(resumen, nombre, 'med')),
      p95: redondear(valor(resumen, nombre, 'p(95)')),
      p99: redondear(valor(resumen, nombre, 'p(99)')),
    });
  }
  const creados = {};
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^creados\{academia:([a-z0-9-]+)\}$/.exec(nombre);
    if (coincidencia) creados[coincidencia[1]] = valor(resumen, nombre, 'count') ?? 0;
  }
  // Los contadores por academia de la 026b (`pagos_efectivo{academia:carga-1}`…), sumados.
  const contadores = {};
  for (const [nombre, metrica] of Object.entries(resumen.metricas ?? {})) {
    const coincidencia = /^([a-z_0-9]+)\{academia:[a-z0-9-]+\}$/.exec(nombre);
    if (!coincidencia || coincidencia[1] === 'creados' || metrica.tipo !== 'counter') continue;
    if (/^(http_|cruce_|rechazos_|respuestas_|checks)/.test(coincidencia[1])) continue;
    contadores[coincidencia[1]] = (contadores[coincidencia[1]] ?? 0) + (metrica.valores?.count ?? 0);
  }
  // Los escalones del estrés (`http_req_duration{tipo:qr,escalon:x5}`): el veredicto de cada tipo en cada escalón.
  const porEscalon = {};
  const minimoDeMuestras = metas.estres?.muestrasMinimasPorTipoEnEscalon ?? MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON;
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^http_req_duration\{tipo:([a-z]+),escalon:x(\d+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    const n = valor(resumen, nombre, 'count') ?? 0;
    if (n === 0) continue;
    const tipo = coincidencia[1];
    const multiplicador = Number(coincidencia[2]);
    const meta = metas.tipos[tipo];
    const p95 = valor(resumen, nombre, 'p(95)');
    const p99 = valor(resumen, nombre, 'p(99)');
    const inesperados = valor(resumen, `http_req_failed{tipo:${tipo},escalon:x${multiplicador}}`, 'rate') ?? 0;
    const maximoDeInesperados = metas.errores.tasaDeInesperadosMaxima;
    // Si k6 cortó la corrida en este escalón por una meta de este tipo, el escalón rompe aunque tenga pocas peticiones: la corrida ya se cortó ahí.
    const cortadoPorK6 = [nombre, `http_req_failed{tipo:${tipo},escalon:x${multiplicador}}`].some((m) =>
      Object.values(resumen.metricas?.[m]?.umbrales ?? {}).some((ok) => ok === false),
    );
    // Con pocas peticiones el tipo no se juzga y no rompe el escalón (ni por la latencia ni por los errores: con una decena de peticiones, una sola vale un 10 %).
    const muestrasInsuficientes = n < minimoDeMuestras && !cortadoPorK6;
    // La excepción de DT-36: k6 cortó la corrida en este escalón por una meta de este tipo aunque tenga menos peticiones que el mínimo. Se da por roto (la corrida
    // ya se cortó ahí), pero el valor que lo rompió sale de pocas muestras y es indicativo: el informe lo dice.
    const cortadoConPocasMuestras = n < minimoDeMuestras && cortadoPorK6;
    // Qué meta rompe y con qué valor (el dato de capacidad del escalón que rompe).
    const causas = [];
    if (!muestrasInsuficientes) {
      if (meta && !(p95 <= meta.p95)) causas.push(`p95 de ${tipo}: ${redondear(p95)} ms (meta ≤ ${meta.p95} ms)`);
      if (meta && !(p99 <= meta.p99)) causas.push(`p99 de ${tipo}: ${redondear(p99)} ms (meta ≤ ${meta.p99} ms)`);
      if (!(inesperados <= maximoDeInesperados)) {
        causas.push(
          `respuestas inesperadas de ${tipo}: ${redondear(inesperados * 100, 2)} % (meta ≤ ${redondear(maximoDeInesperados * 100, 2)} %)`,
        );
      }
      if (cortadoPorK6 && causas.length === 0) causas.push(`k6 cortó la corrida por una meta de ${tipo}`);
    }
    (porEscalon[multiplicador] ??= []).push({
      tipo,
      peticiones: n,
      p95: redondear(p95),
      p99: redondear(p99),
      tasaDeInesperados: redondear(inesperados, 4),
      muestrasInsuficientes,
      cortadoConPocasMuestras,
      cumple: causas.length === 0,
      causas,
    });
  }
  const escalones = Object.entries(porEscalon)
    .map(([multiplicador, tiposDelEscalon]) => ({
      multiplicador: Number(multiplicador),
      tipos: tiposDelEscalon.sort((a, b) => (a.tipo < b.tipo ? -1 : 1)),
      cumple: tiposDelEscalon.every((t) => t.cumple),
      causas: tiposDelEscalon.flatMap((t) => t.causas),
      // Los tipos con menos peticiones que el mínimo en este escalón: no se juzgaron.
      sinMuestras: tiposDelEscalon.filter((t) => t.muestrasInsuficientes).map((t) => t.tipo),
      // Los tipos por los que k6 cortó la corrida en este escalón con menos peticiones que el mínimo (excepción de DT-36).
      cortadoConPocasMuestras: tiposDelEscalon
        .filter((t) => t.cortadoConPocasMuestras)
        .map((t) => ({ tipo: t.tipo, peticiones: t.peticiones })),
      // Las iteraciones que k6 no pudo lanzar en ese escalón (faltaron usuarios virtuales): la carga que llegó fue menor que la pedida.
      noLanzadas: valor(resumen, `dropped_iterations{escalon:x${multiplicador}}`, 'count') ?? 0,
    }))
    .sort((a, b) => a.multiplicador - b.multiplicador);
  for (const e of escalones) e.noRepresentativo = e.noLanzadas > 0;
  // La capacidad es el último escalón que cumple todas las metas con todos los anteriores cumpliéndolas, y representativo: si un escalón que cumple
  // quedó sin lanzar iteraciones, el límite es del arnés y la capacidad es "al menos" el escalón anterior.
  let capacidad = null;
  let limitadaPorElArnes = false;
  for (const escalon of escalones) {
    if (!escalon.cumple) break;
    if (escalon.noRepresentativo) {
      limitadaPorElArnes = true;
      break;
    }
    capacidad = escalon.multiplicador;
  }
  const escalonQueRompe = escalones.find((e) => !e.cumple) ?? null;
  const primeroQueRompe = escalonQueRompe?.multiplicador ?? null;
  // Los tramos de `subidas` (`http_req_duration{tipo:subida,vus:8,imagen:foto-celular}`).
  const tramos = [];
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^http_req_duration\{tipo:([a-z]+),vus:(\d+),imagen:([a-z-]+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    const n = valor(resumen, nombre, 'count') ?? 0;
    if (n === 0) continue;
    tramos.push({
      tipo: coincidencia[1],
      vus: Number(coincidencia[2]),
      imagen: coincidencia[3],
      peticiones: n,
      p50: redondear(valor(resumen, nombre, 'med')),
      p95: redondear(valor(resumen, nombre, 'p(95)')),
      p99: redondear(valor(resumen, nombre, 'p(99)')),
    });
  }
  tramos.sort((a, b) => a.vus - b.vus || (a.imagen < b.imagen ? -1 : 1) || (a.tipo < b.tipo ? -1 : 1));
  // Lo que pasó con una sola IP (`misma-ip`): por fase, cuántas respuestas de cada código.
  const mismaIp = {};
  for (const nombre of Object.keys(resumen.metricas ?? {})) {
    const coincidencia = /^misma_ip_respuestas\{fase:([A-Z]?\d),codigo:([a-z0-9]+)\}$/.exec(nombre);
    if (!coincidencia) continue;
    const n = valor(resumen, nombre, 'count') ?? 0;
    if (n > 0) (mismaIp[coincidencia[1]] ??= {})[coincidencia[2]] = n;
  }
  return {
    escenario: resumen.escenario,
    duracionSegundos: redondear(segundos, 1),
    muestrasMinimasPorTipoEnEscalon: minimoDeMuestras,
    tipos,
    codigos,
    endpoints,
    creados,
    contadores,
    escalones,
    capacidad,
    primeroQueRompe,
    causasDeLaRotura: escalonQueRompe?.causas ?? [],
    limitadaPorElArnes,
    noLanzadas: valor(resumen, 'dropped_iterations', 'count') ?? 0,
    flujos: resumen.extra?.flujos ?? [],
    tramos,
    mismaIp,
    cruceAcademia: valor(resumen, 'cruce_academia', 'count') ?? 0,
    respuestas5xx: valor(resumen, 'respuestas_5xx', 'count') ?? 0,
    rechazos429: valor(resumen, 'rechazos_429', 'count') ?? 0,
    checks: {
      tasa: redondear(valor(resumen, 'checks', 'rate') ?? 1, 4),
      pasan: valor(resumen, 'checks', 'passes') ?? 0,
      fallan: valor(resumen, 'checks', 'fails') ?? 0,
    },
  };
}

/** El comando para repetir la corrida (criterio 52): comando, semilla y parámetros. Sin la base ni rutas. */
export function comandoParaReproducir(parametros) {
  const partes = ['npm run carga:correr --', parametros.escenario, '--confirmar <base de carga>'];
  for (const [clave, opcion] of [
    ['semilla', '--semilla'],
    ['academias', '--academias'],
    ['alumnos', '--alumnos'],
    ['mesesDeHistoria', '--meses-historia'],
    ['pool', '--pool'],
    ['hilos', '--hilos'],
    ['multiplicador', '--multiplicador'],
    ['minutos', '--minutos'],
  ]) {
    if (parametros[clave] !== undefined && parametros[clave] !== null) partes.push(`${opcion} ${parametros[clave]}`);
  }
  if (parametros.mesAnteriorAbierto === true) partes.push('--mes-anterior-abierto');
  if (parametros.detrasDeProxy === true) partes.push('--detras-de-proxy');
  return partes.join(' ');
}

/**
 * La capacidad medida en el estrés, dicha explícitamente (puro): el último escalón que cumple, el primero que rompe con qué meta y qué valor, cuántas veces
 * la demanda ×3 es esa capacidad y si cumple el criterio (al menos 5 veces esa demanda: ×15 del perfil). El escalón que rompe es un dato de capacidad, no un «todo cumple».
 * @param {{ capacidad: number | null, primeroQueRompe: number | null, causasDeLaRotura?: string[], limitadaPorElArnes?: boolean,
 *   escalones?: Array<{ multiplicador: number, noLanzadas?: number }> }} k6
 * @returns {{ capacidad: number | null, primeroQueRompe: number | null, causas: string[], vecesLaDemanda: number | null, cumpleX5: boolean,
 *   limitadaPorElArnes: boolean, lineas: string[], titular: string }}
 */
export function describirCapacidad(k6) {
  const capacidad = k6.capacidad ?? null;
  const primeroQueRompe = k6.primeroQueRompe ?? null;
  const causas = k6.causasDeLaRotura ?? [];
  const limitadaPorElArnes = k6.limitadaPorElArnes === true;
  // El plan pide capacidad ÷ demanda ×3 ≥ 5 (no «al menos ×5 del perfil», que sería una lectura más laxa): ×15 del perfil.
  const vecesLaDemanda = capacidad === null ? null : redondear(capacidad / FACTOR_DE_DEMANDA, 1);
  const cumpleX5 = cumpleElMargenDeCapacidad(capacidad);
  const lineas = [];
  lineas.push(
    capacidad === null
      ? 'La capacidad medida es **menor que ×1**: ni el primer escalón cumple todas las metas.'
      : `La capacidad medida es **×${capacidad}** del perfil: el último escalón en que todos los tipos cumplen sus metas${limitadaPorElArnes ? ' (como mínimo: el escalón siguiente no es representativo, ver más abajo)' : ''}.`,
  );
  lineas.push(
    primeroQueRompe === null
      ? 'Ningún escalón rompió una meta con los que corrió: la capacidad no se alcanzó a medir y es al menos la del último escalón.'
      : `El primer escalón que rompe una meta es **×${primeroQueRompe}**${causas.length > 0 ? `: ${causas.join('; ')}` : ''}.`,
  );
  if (vecesLaDemanda !== null) {
    lineas.push(
      `La demanda ×${FACTOR_DE_DEMANDA} (la del dimensionamiento) cabe **${vecesLaDemanda} veces** en esa capacidad (×${capacidad} ÷ ${FACTOR_DE_DEMANDA}).`,
    );
  }
  lineas.push(
    cumpleX5
      ? `Cumple el criterio de capacidad: al menos ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil).`
      : `**No cumple** el criterio de capacidad: se pide al menos ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil).`,
  );
  if (limitadaPorElArnes) {
    const sinLanzar = (k6.escalones ?? []).find((e) => (e.noLanzadas ?? 0) > 0 && e.multiplicador !== primeroQueRompe);
    lineas.push(
      `Límite del arnés: en el escalón ×${sinLanzar?.multiplicador ?? '?'} k6 dejó ${sinLanzar?.noLanzadas ?? '?'} iteraciones sin lanzar (faltaron usuarios virtuales), así que ese escalón no es representativo y la capacidad real puede ser mayor.`,
    );
  }
  const minimoDeMuestras = k6.muestrasMinimasPorTipoEnEscalon ?? MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON;
  for (const e of (k6.escalones ?? []).filter((x) => (x.cortadoConPocasMuestras ?? []).length > 0)) {
    lineas.push(
      `Excepción de DT-36 en el escalón ×${e.multiplicador}: k6 cortó la corrida por una meta de ${e.cortadoConPocasMuestras
        .map((t) => `${t.tipo} con solo ${t.peticiones} peticiones`)
        .join(
          ' y de ',
        )} (menos de ${minimoDeMuestras}). Un tipo con tan pocas muestras no suele romper un escalón, pero si k6 ya cortó la corrida por él se da por roto: la capacidad es el escalón anterior, y el valor que lo rompió sale de pocas muestras y es indicativo.`,
    );
  }
  const sinJuzgar = (k6.escalones ?? []).filter((e) => (e.sinMuestras ?? []).length > 0);
  if (sinJuzgar.length > 0) {
    lineas.push(
      `Muestras insuficientes: un tipo con menos de ${minimoDeMuestras} peticiones en un escalón no se juzga ni rompe el escalón (un p95 sobre tan pocas peticiones no es una medida). ${sinJuzgar
        .map((e) => `×${e.multiplicador}: ${e.sinMuestras.join(', ')}`)
        .join('; ')}.`,
    );
  }
  const titular =
    `Capacidad medida: ${capacidad === null ? 'menor que ×1' : `×${capacidad}`}; ` +
    `${primeroQueRompe === null ? 'ningún escalón rompió una meta' : `rompe en ×${primeroQueRompe}${causas.length > 0 ? ` (${causas[0]})` : ''}`}; ` +
    `${vecesLaDemanda === null ? 'sin cifra sobre la demanda ×3' : `${vecesLaDemanda} veces la demanda ×${FACTOR_DE_DEMANDA}`}; ` +
    `${cumpleX5 ? `cumple` : `no cumple`} el criterio de al menos ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil).`;
  return { capacidad, primeroQueRompe, causas, vecesLaDemanda, cumpleX5, limitadaPorElArnes, lineas, titular };
}

const GRAVEDADES = ['crítica', 'alta', 'media', 'baja'];

/**
 * La capacidad que se pide al servidor recomendado (spec 026, «Metas», y plan, «Dimensionamiento»): capacidad ÷ demanda ×3 ≥ 5, o sea, al menos ×15 del perfil
 * en el estrés. `margenSobreLaDemanda` es el 5 y `minimaDelEstres`, los ×15 del perfil.
 */
export const METAS_DE_CAPACIDAD = {
  margenSobreLaDemanda: MARGEN_MINIMO_DE_CAPACIDAD,
  minimaDelEstres: CAPACIDAD_MINIMA_DEL_ESTRES,
};

/**
 * Lo que se espera de cada fase de `misma-ip` (spec 027, criterios 27 y 28) según la corrida: directa (la API sin proxies de confianza, fases `D`) o detrás
 * del proxy (`--detras-de-proxy`, fases `P`). `esperado` es la cantidad de respuestas por código; cualquier otro código (y cualquier 5xx) es una diferencia.
 */
export const FASES_DE_MISMA_IP = {
  directa: [
    { fase: 'D1', nombre: '30 ingresos con éxito en 60 s desde una IP, sin cabeceras', esperado: { 200: 30 } },
    {
      fase: 'D2',
      nombre: '12 ingresos con clave equivocada, cada uno con una X-Forwarded-For distinta (la cabecera se ignora)',
      esperado: { 401: 10, 429: 2 },
    },
    { fase: 'D3', nombre: '14 envíos del formulario público (límite 10 por hora)', esperado: { 400: 10, 429: 4 } },
    { fase: 'D4', nombre: '70 lecturas públicas en 30 s (límite 60 por minuto)', esperado: { 200: 60, 429: 10 } },
  ],
  proxy: [
    {
      fase: 'P1',
      nombre: '30 ingresos con éxito en 60 s, todos con X-Forwarded-For: 203.0.113.10',
      esperado: { 200: 30 },
    },
    { fase: 'P2', nombre: '30 ingresos con éxito, cada uno con una X-Forwarded-For distinta', esperado: { 200: 30 } },
    {
      fase: 'P3',
      nombre: '12 ingresos con clave equivocada con X-Forwarded-For: <IP distinta>, 203.0.113.20 (falsificación)',
      esperado: { 401: 10, 429: 2 },
    },
    {
      fase: 'P4',
      nombre: '12 ingresos con clave equivocada, cada uno con una sola X-Forwarded-For distinta',
      esperado: { 401: 12 },
    },
    {
      fase: 'P5',
      nombre: '14 envíos del formulario con 203.0.113.50 (límite 10 por hora) y uno con 203.0.113.51',
      esperado: { 400: 11, 429: 4 },
    },
  ],
};

const textoDeCodigos = (porCodigo) =>
  Object.keys(porCodigo).length === 0
    ? 'sin respuestas'
    : Object.entries(porCodigo)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([codigo, n]) => `${n} × ${codigo}`)
        .join(', ');

/**
 * Compara lo medido en `misma-ip` con lo esperado (spec 027, criterio 29). `mismaIp` es `{ fase: { codigo: cantidad } }` de `resumirK6`.
 * @returns {{ coincide: boolean, filas: Array<{ fase: string, nombre: string, esperado: Record<string, number>, obtenido: Record<string, number>,
 *   esperadoTexto: string, obtenidoTexto: string, coincide: boolean }> }}
 */
export function compararMismaIp(mismaIp, detrasDeProxy) {
  const filas = (detrasDeProxy ? FASES_DE_MISMA_IP.proxy : FASES_DE_MISMA_IP.directa).map(
    ({ fase, nombre, esperado }) => {
      const obtenido = mismaIp[fase] ?? {};
      const codigos = new Set([...Object.keys(esperado), ...Object.keys(obtenido)]);
      const coincide = [...codigos].every((codigo) => (obtenido[codigo] ?? 0) === (esperado[codigo] ?? 0));
      return {
        fase,
        nombre,
        esperado,
        obtenido,
        esperadoTexto: textoDeCodigos(esperado),
        obtenidoTexto: textoDeCodigos(obtenido),
        coincide,
      };
    },
  );
  return { coincide: filas.every((fila) => fila.coincide), filas };
}

/**
 * Los hallazgos H-n (criterio 52): una meta incumplida, un error inesperado o un límite que el perfil supera.
 * @returns {Array<{ id: string, titulo: string, gravedad: string, medido: string, meta: string, causaProbable: string, reproducir: string, cuentaParaElCodigo: boolean }>}
 */
export function hallazgosDe(entrada) {
  const { k6, proceso, postgres, verificacion, metas, parametros, usaSubidas = false } = entrada;
  const lista = [];
  const reproducir = comandoParaReproducir(parametros);
  const agregar = (titulo, gravedad, medido, meta, causaProbable, cuentaParaElCodigo = true) =>
    lista.push({ id: '', titulo, gravedad, medido, meta, causaProbable, reproducir, cuentaParaElCodigo });
  if (k6.cruceAcademia > metas.errores.cruceDeAcademiasMaximo) {
    agregar(
      'Datos de otra academia en una respuesta',
      'crítica',
      `${k6.cruceAcademia} respuestas con personas de otra academia`,
      `${metas.errores.cruceDeAcademiasMaximo}`,
      'Un fallo del aislamiento entre academias (RLS o filtro de la API): revisar la ruta que devolvió la persona.',
    );
  }
  const esEstres = parametros.escenario === 'estres';
  if (k6.respuestas5xx > metas.errores.respuestas5xxMaximas && !esEstres) {
    agregar(
      'Respuestas 5xx',
      'alta',
      `${k6.respuestas5xx} respuestas 5xx`,
      `${metas.errores.respuestas5xxMaximas}`,
      'Errores del servidor bajo carga: ver `api.log` de la corrida (agotamiento del pool, tiempos de espera o un error de la base).',
    );
  }
  // En el estrés las metas se rompen a propósito: el resultado es la capacidad, que se juzga más abajo.
  for (const t of esEstres ? [] : k6.tipos) {
    if (!t.cumpleP95 || !t.cumpleP99) {
      const factor = Math.max(t.metaP95 ? t.p95 / t.metaP95 : 0, t.metaP99 ? t.p99 / t.metaP99 : 0);
      agregar(
        `Latencia de ${t.tipo} fuera de la meta`,
        factor >= 2 ? 'alta' : 'media',
        `p95 ${t.p95} ms y p99 ${t.p99} ms`,
        `p95 ≤ ${t.metaP95} ms y p99 ≤ ${t.metaP99} ms`,
        'Mirar el CPU de la API y las conexiones de PostgreSQL durante la corrida; si el event loop se retrasa, es el CPU de Node.',
      );
    }
    if (!t.cumpleErrores) {
      agregar(
        `Errores inesperados en ${t.tipo}`,
        t.tasaDeInesperados >= 0.01 ? 'alta' : 'media',
        `${redondear(t.tasaDeInesperados * 100, 2)} % de respuestas inesperadas`,
        `≤ ${redondear(metas.errores.tasaDeInesperadosMaxima * 100, 2)} %`,
        'Un código distinto del que espera el escenario: ver la tabla de respuestas por código.',
      );
    }
  }
  // El límite del arnés: k6 no pudo lanzar todas las iteraciones (faltaron usuarios virtuales), así que la carga que llegó fue menor que la pedida y la
  // corrida (o el escalón) no es representativa. En el estrés solo cuenta si ocurre en un escalón que cumple, porque el que rompe es el final esperado.
  if (!esEstres && (k6.noLanzadas ?? 0) > 0) {
    agregar(
      'Límite del arnés: k6 dejó iteraciones sin lanzar (corrida no representativa)',
      'media',
      `${k6.noLanzadas} iteraciones sin lanzar por falta de usuarios virtuales`,
      '0',
      'Los topes de usuarios virtuales del escenario (o la memoria de k6 con imágenes) no alcanzaron para el ritmo pedido: la carga que llegó a la API fue menor y las latencias de esta corrida no son representativas. Repetir con menos carga, con más usuarios virtuales o en una máquina con más memoria.',
    );
  }
  if (esEstres && k6.limitadaPorElArnes === true) {
    const e = (k6.escalones ?? []).find((x) => x.noRepresentativo === true && x.cumple);
    agregar(
      `Límite del arnés en el escalón ×${e?.multiplicador ?? '?'} del estrés (no representativo)`,
      'media',
      `${e?.noLanzadas ?? '?'} iteraciones sin lanzar por falta de usuarios virtuales en un escalón que cumple las metas`,
      '0',
      'La capacidad real es al menos la medida: los topes de usuarios virtuales de k6 impidieron llevar ese escalón a la carga pedida. Subirlos (o usar más memoria) y repetir.',
    );
  }
  if (postgres && postgres.deadlocks > metas.errores.deadlocksMaximos) {
    agregar(
      'Deadlocks en PostgreSQL',
      'alta',
      `${postgres.deadlocks} deadlocks`,
      `${metas.errores.deadlocksMaximos}`,
      'Dos transacciones se bloquean entre sí: ver el orden en que toman filas (aforo y caja).',
    );
  }
  if (verificacion && verificacion.problemas.length > 0) {
    agregar(
      'Las escrituras de k6 no coinciden con la base',
      'alta',
      `${verificacion.problemas.length} diferencia(s) en la verificación posterior`,
      'ninguna',
      'Una escritura duplicada o perdida: ver `verificacion.json` de la corrida.',
    );
  }
  if (proceso) {
    if (proceso.retrasoP99MaximoMs > metas.recursos.retrasoDelEventLoopP99Ms) {
      agregar(
        'Retraso del event loop de la API',
        'media',
        `p99 máximo ${proceso.retrasoP99MaximoMs} ms`,
        `≤ ${metas.recursos.retrasoDelEventLoopP99Ms} ms`,
        'El proceso de Node está saturado (CPU o trabajo síncrono).',
        false,
      );
    }
    const limiteRss = usaSubidas ? metas.recursos.rssMbConSubidas : metas.recursos.rssMb;
    if (proceso.rssMaximaMb > limiteRss) {
      agregar(
        'Memoria de la API',
        'media',
        `RSS máxima ${proceso.rssMaximaMb} MB`,
        `≤ ${limiteRss} MB`,
        'Crecimiento de memoria bajo carga.',
        false,
      );
    }
  }
  if (entrada.crecimiento && parametros.escenario === 'resistencia') {
    const c = entrada.crecimiento;
    if (c.factorDeRss !== null && c.factorDeRss > 1.2) {
      agregar(
        'La memoria de la API crece durante la resistencia',
        'alta',
        `RSS máxima ${c.rssFinalMb} MB (${c.tramos}) frente a ${c.rssBaseMb} MB: ×${c.factorDeRss}`,
        'no más de ×1,2',
        'Posible fuga de memoria (buffers de imágenes, cachés o listeners): repetir con una corrida más larga y mirar el heap.',
      );
    }
    if (
      c.conexionesBase !== null &&
      c.conexionesFinales !== null &&
      c.conexionesFinales >= c.conexionesBase + 3 &&
      c.conexionesFinales > c.conexionesBase * 1.2
    ) {
      agregar(
        'Las conexiones a PostgreSQL crecen durante la resistencia',
        'media',
        `máximo ${c.conexionesFinales} conexiones (${c.tramos}) frente a ${c.conexionesBase}`,
        'sin crecimiento sostenido (menos de 3 conexiones más y no más de ×1,2)',
        'Conexiones que no se devuelven al pool: revisar transacciones largas o abandonadas.',
        true,
      );
    }
  }
  if (esEstres && (k6.escalones ?? []).length > 0) {
    const capacidad = k6.capacidad ?? 0;
    if (!cumpleElMargenDeCapacidad(k6.capacidad)) {
      agregar(
        `Capacidad por debajo de ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA}`,
        capacidad === 0 ? 'alta' : 'media',
        k6.capacidad === null
          ? 'ni el primer escalón (×1) cumple todas las metas'
          : `el último escalón que cumple todas las metas es ×${capacidad} (${redondear(capacidad / FACTOR_DE_DEMANDA, 1)} veces la demanda ×${FACTOR_DE_DEMANDA})`,
        `≥ ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (≥ ×${METAS_DE_CAPACIDAD.minimaDelEstres} del perfil)`,
        `El primer escalón que rompe una meta es ×${k6.primeroQueRompe}: ver el tipo y la meta en la tabla de capacidad, y el CPU y las conexiones de ese tramo.`,
      );
    }
  }
  if (parametros.escenario === 'misma-ip') {
    // Spec 027, criterio 29: lo medido en cada fase se compara con lo esperado. Si algo no coincide es un hallazgo alto que sí cuenta para el código de
    // salida (deja de aplicar DT-50 de la 026); si todo coincide, H-5 queda resuelto por la 027 y no hay hallazgo.
    const comparacion = compararMismaIp(k6.mismaIp ?? {}, parametros.detrasDeProxy === true);
    if (!comparacion.coincide) {
      const distintas = comparacion.filas.filter((fila) => !fila.coincide);
      agregar(
        'Una sola IP no se comporta como se espera (H-5)',
        'alta',
        distintas
          .map((fila) => `${fila.fase}: se obtuvo ${fila.obtenidoTexto}, se esperaba ${fila.esperadoTexto}`)
          .join('; '),
        'cada fase responde exactamente lo esperado (tabla de «IP compartida»)',
        'El límite por conexión, la lectura de `X-Forwarded-For` con `PROXIES_DE_CONFIANZA` o los valores de los límites cambiaron: revisar la historia 027 (criterios 3 a 20) y los límites de `limite-inicio-sesion.ts`.',
      );
    }
  }
  const tramosDeSubidas = k6.tramos ?? [];
  const baseDeIngreso = tramosDeSubidas.find((t) => t.tipo === 'ingreso' && t.vus === 0);
  const conOcho = tramosDeSubidas.filter((t) => t.tipo === 'ingreso' && t.vus === 8);
  if (baseDeIngreso && conOcho.length > 0 && baseDeIngreso.p99 > 0) {
    const peor = conOcho.reduce((a, b) => (b.p99 > a.p99 ? b : a));
    if (peor.p99 > 2 * baseDeIngreso.p99) {
      agregar(
        'Las subidas en paralelo frenan el ingreso',
        'media',
        `p99 del ingreso con 8 subidas a la vez (${peor.imagen}): ${peor.p99} ms; sin subidas: ${baseDeIngreso.p99} ms`,
        'no más de 2 veces el valor sin subidas',
        '`sharp` ocupa el pool de hilos de libuv que también usa argon2 (criterio 48): probar con `--hilos` 8 o limitar las subidas en paralelo (F-2).',
      );
    }
  }
  const baseDeQr = tramosDeSubidas.find((t) => t.tipo === 'qr' && t.vus === 0);
  const qrConOcho = tramosDeSubidas.filter((t) => t.tipo === 'qr' && t.vus === 8);
  if (baseDeQr && qrConOcho.length > 0 && baseDeQr.p99 > 0) {
    const peor = qrConOcho.reduce((a, b) => (b.p99 > a.p99 ? b : a));
    if (peor.p99 > 2 * baseDeQr.p99) {
      agregar(
        'Las subidas en paralelo frenan el QR',
        'alta',
        // Cada tramo escanea a alumnos distintos (todos 201), pero son pocos escaneos por tramo: con menos muestras que el mínimo, el p99 es casi el máximo.
        `p99 del QR con 8 subidas a la vez (${peor.imagen}): ${peor.p99} ms con ${peor.peticiones} escaneos; sin subidas: ${baseDeQr.p99} ms con ${baseDeQr.peticiones}${Math.min(peor.peticiones, baseDeQr.peticiones) < MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON ? ` (pocas muestras, menos de ${MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON}: indicativo)` : ''}`,
        'no más de 2 veces el valor sin subidas',
        '`sharp` y el CPU de la API compiten con el QR: ver el retraso del event loop de la corrida.',
      );
    }
  }
  if (k6.rechazos429 > 0 && !['misma-ip', 'estres'].includes(parametros.escenario)) {
    agregar(
      'Límite de peticiones alcanzado (429)',
      'media',
      `${k6.rechazos429} respuestas 429`,
      '0 con IPs distintas',
      'El límite por IP de `@nestjs/throttler` se alcanzó: ver si varios clientes comparten dirección.',
      false,
    );
  }
  lista.forEach((hallazgo, i) => {
    hallazgo.id = `H-${i + 1}`;
  });
  // Ordena de más a menos grave sin cambiar los números ya dados.
  return lista.sort((a, b) => GRAVEDADES.indexOf(a.gravedad) - GRAVEDADES.indexOf(b.gravedad));
}

/** El código de salida de una corrida válida (criterio 28): 0 si todas las metas se cumplen, 1 si alguna no. */
export function codigoDeSalida(hallazgos) {
  return hallazgos.some((h) => h.cuentaParaElCodigo) ? CODIGO_NO_CUMPLE : CODIGO_CUMPLE;
}

/**
 * Lo que un informe no puede llevar (criterio 27). Devuelve los nombres de lo encontrado, sin el contenido.
 * @param {string} texto
 * @param {{ nombreDelEquipo?: string, usuario?: string }} sistema
 */
export function datosProhibidos(texto, sistema = {}) {
  const encontrados = [];
  const prueba = (nombre, expresion) => {
    if (expresion.test(texto)) encontrados.push(nombre);
  };
  prueba('url', /\b[a-z][a-z0-9+.-]*:\/\/\S+/i);
  prueba('ip', /\b\d{1,3}(?:\.\d{1,3}){3}\b/);
  prueba('dni', /(?<![\d.,])\d{8}(?![\d.,])/);
  prueba('token', /[A-Za-z0-9_-]{32,}/);
  prueba('ruta absoluta', /(?:\b[A-Za-z]:\\|(?:^|[\s"'(`])\/(?:home|Users|root|tmp|var|etc|usr|opt|mnt|srv)\/)/m);
  const palabras = [sistema.nombreDelEquipo, sistema.usuario].filter(
    (p) => typeof p === 'string' && p.trim().length >= 3,
  );
  for (const palabra of palabras) {
    const escapada = palabra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![A-Za-z0-9])${escapada}(?![A-Za-z0-9])`, 'i').test(texto)) {
      encontrados.push('nombre del equipo o del usuario');
      break;
    }
  }
  return encontrados;
}

const fila = (celdas) => `| ${celdas.join(' | ')} |`;
const tabla = (encabezado, filas) =>
  [fila(encabezado), fila(encabezado.map(() => '---')), ...filas.map(fila)].join('\n');
const siNo = (booleano) => (booleano ? 'cumple' : 'no cumple');
const numero = (n, vacio = '-') => (n === null || n === undefined ? vacio : String(n));

const MARGEN_DE_LA_FRANJA_MIN = 3;

/**
 * Cuánto se comprimió la llegada de `qr-nominal` y `qr-pico` por los minutos que quedaban de la franja (la misma cuenta que `k6/qr.js`):
 * 1 es el perfil nominal completo (30 minutos, o 10 en `qr-pico`) y menos de 1 es una corrida comprimida. `null` si el escenario no es de
 * llegada por QR o no hay dato.
 * @param {string} escenario
 * @param {number | null | undefined} minutosDisponibles
 * @returns {number | null}
 */
export function factorDeCompresion(escenario, minutosDisponibles) {
  if (typeof minutosDisponibles !== 'number' || !Number.isFinite(minutosDisponibles)) return null;
  if (escenario === 'qr-nominal') return Math.max(5, Math.min(30, minutosDisponibles - MARGEN_DE_LA_FRANJA_MIN)) / 30;
  if (escenario === 'qr-pico') return Math.max(2, Math.min(10, minutosDisponibles - MARGEN_DE_LA_FRANJA_MIN)) / 10;
  return null;
}

/** Las filas de la tabla de entorno que dicen si la corrida se comprimió para caber en la franja de clase. */
export function filasDeFranja(parametros) {
  const factor = factorDeCompresion(parametros.escenario, parametros.minutosDisponibles);
  if (factor === null) return [];
  const comprimida = factor < 1;
  return [
    ['Minutos disponibles de la franja', `${numero(parametros.minutosDisponibles)} min`],
    [
      'Compresión de la franja',
      comprimida
        ? `**comprimida a ${Math.round(factor * 100)} % de la duración nominal** (no es el perfil nominal completo: la llegada se hizo más rápida)`
        : 'ninguna (duración nominal)',
    ],
  ];
}

/**
 * DT-43: la corrida de estos escenarios fue sin QR: la meta del QR no se verificó. Son tres casos distintos (`motivoSinQr` de los parámetros): sin clase en curso, clase
 * sin tiempo suficiente (DT-45) y QR de hoy ya gastado.
 */
export const AVISO_DE_QR_NO_VERIFICADA = 'Meta del QR: no verificada en esta corrida (sin QR).';
const ESCENARIOS_CON_QR_OPCIONAL = ['subidas', 'mixto-pico', 'resistencia', 'estres'];
const corridaSinQr = (parametros) =>
  parametros.qr === false && ESCENARIOS_CON_QR_OPCIONAL.includes(parametros.escenario);

/**
 * Por qué la corrida fue sin QR, en una frase (sin punto final). Los tres casos de DT-43 y DT-45; una corrida antigua sin el motivo anotado lo dice.
 * @param {{ motivoSinQr?: string, minutosDeLaFranja?: number, minutosNecesariosDelQr?: number }} parametros
 */
export function motivoDelQrSinVerificar(parametros) {
  switch (parametros.motivoSinQr) {
    case 'sin-clase-en-curso':
      return 'no había una clase en curso en Lima (la de la franja pico sembrada)';
    case 'clase-sin-tiempo':
      return `había una clase en curso, pero sin tiempo suficiente para la corrida: a la franja le quedaban ${numero(parametros.minutosDeLaFranja, '?')} minutos y la corrida necesitaba ${numero(parametros.minutosNecesariosDelQr, '?')} (su duración más ${MARGEN_DEL_QR_MINUTOS} de margen, DT-45)`;
    case 'qr-de-hoy-gastado':
      return 'la siembra ya había gastado el QR de hoy (los alumnos de la franja ya tenían su asistencia)';
    default:
      return 'el motivo no quedó anotado en esta corrida (sin clase en curso, clase sin tiempo suficiente o QR de hoy gastado)';
  }
}

/** Las filas de la tabla de entorno de los escenarios de la 026b: cuánto duró la hora pico comprimida y si hubo QR. */
export function filasDeLaCorrida(parametros) {
  const filas = [];
  if (typeof parametros.minutos === 'number' && parametros.escenario !== 'misma-ip') {
    filas.push(
      parametros.escenario === 'estres'
        ? [
            'Minutos de cada escalón',
            `${parametros.minutos} por escalón (aquí \`--minutos\` es lo que dura cada escalón; en \`mixto-pico\` y \`resistencia\` es la duración de toda la corrida). La hora pico del perfil va comprimida en 10 minutos de llegadas: las cifras por segundo son las de esa hora comprimida, una cota alta de la real`,
          ]
        : [
            'Minutos de la corrida',
            `${parametros.minutos} (\`--minutos\` es aquí la duración de toda la corrida; en \`estres\` es la de cada escalón). La hora pico del perfil va comprimida en 10 minutos de llegadas y se repite el tiempo que dure la corrida: las cifras por segundo son las de esa hora comprimida, una cota alta de la real`,
          ],
    );
  }
  if (corridaSinQr(parametros)) {
    filas.push(['Goteo de QR', `no: ${motivoDelQrSinVerificar(parametros)}; la corrida no incluye el QR`]);
  } else if (
    parametros.qr === true &&
    parametros.escenario !== undefined &&
    !String(parametros.escenario).startsWith('qr-')
  ) {
    filas.push(['Goteo de QR', 'sí']);
  }
  return filas;
}

/**
 * Los tramos en que el goteo de QR no se ejerció al multiplicador pedido porque su tope lo limitó: cada alumno de la franja pico se escanea una sola vez al día
 * (un segundo escaneo es un 409), así que con 301 alumnos en la franja el QR no crece con el multiplicador y a ×3 o más se queda en esos 301 escaneos. `pedidas` es lo
 * que pedía el multiplicador del tramo y `hechas`, lo que se hizo: las peticiones de tipo qr que k6 midió (en el estrés, las del escalón) o, si no las separó,
 * las que lanzó. Los resúmenes sin `pedidas` (de antes de la 026c) no dicen nada.
 * @param {{ flujos?: Array<{ flujo: string, escalon: string, pedidas?: number, lanzadas?: number }>, tipos?: Array<{ tipo: string, peticiones: number }>,
 *   escalones?: Array<{ multiplicador: number, tipos: Array<{ tipo: string, peticiones: number }> }> }} k6
 * @returns {Array<{ tramo: string, multiplicador: number, pedidas: number, hechas: number, porcentaje: number }>}
 */
export function qrLimitadoPorElTope(k6) {
  const filas = [];
  for (const f of k6.flujos ?? []) {
    if (
      f.flujo !== 'qr' ||
      typeof f.pedidas !== 'number' ||
      typeof f.lanzadas !== 'number' ||
      !(f.pedidas > f.lanzadas)
    )
      continue;
    const multiplicador = Number(String(f.escalon).replace(/^x/, ''));
    const delEscalon = (k6.escalones ?? [])
      .find((e) => e.multiplicador === multiplicador)
      ?.tipos.find((t) => t.tipo === 'qr');
    const sinEscalones = (k6.escalones ?? []).length === 0;
    const medidas =
      delEscalon?.peticiones ?? (sinEscalones ? k6.tipos?.find((t) => t.tipo === 'qr')?.peticiones : undefined);
    const hechas = medidas ?? f.lanzadas;
    filas.push({
      tramo: f.escalon,
      multiplicador,
      pedidas: f.pedidas,
      hechas,
      porcentaje: redondear((hechas / f.pedidas) * 100, 1),
    });
  }
  return filas;
}

/**
 * Los avisos de una corrida, para la consola del lanzador (y la de `carga:informe`): lo que el informe dice y el que lanza la corrida no debe pasar por alto. Son
 * frases sueltas, sin rutas ni datos: el QR que no se ejerció al multiplicador pedido, los tipos con menos peticiones que el mínimo en un escalón del estrés (no se
 * juzgan, DT-36) y la excepción de DT-36 (k6 cortó por un tipo con pocas muestras).
 * @param {object} k6 el resumen de `resumirK6`
 * @param {Array<{ tramo: string, multiplicador: number, pedidas: number, hechas: number }>} qrLimitado
 * @returns {string[]}
 */
export function avisosDeLaCorrida(k6, qrLimitado = qrLimitadoPorElTope(k6)) {
  const avisos = [];
  const minimo = k6.muestrasMinimasPorTipoEnEscalon ?? MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON;
  for (const e of k6.escalones ?? []) {
    const cortados = e.cortadoConPocasMuestras ?? [];
    if (cortados.length > 0) {
      avisos.push(
        `Escalón ×${e.multiplicador}: k6 cortó la corrida por ${cortados.map((t) => `${t.tipo} con solo ${t.peticiones} peticiones`).join(' y por ')} (menos de ${minimo}): excepción de DT-36, el escalón se da por roto y el valor que lo rompió es indicativo.`,
      );
    }
    const sin = e.sinMuestras ?? [];
    if (sin.length > 0) {
      const detalle = e.tipos
        .filter((t) => t.muestrasInsuficientes)
        .map((t) => `${t.tipo} ${t.peticiones}`)
        .join(', ');
      avisos.push(
        `Escalón ×${e.multiplicador}: menos de ${minimo} peticiones de ${detalle}: muestras insuficientes, no se juzgan.`,
      );
    }
  }
  if (qrLimitado.length > 0) {
    const pedidas = qrLimitado.reduce((suma, f) => suma + f.pedidas, 0);
    const hechas = qrLimitado.reduce((suma, f) => suma + f.hechas, 0);
    const donde = qrLimitado.length === 1 ? `×${qrLimitado[0].multiplicador}` : `${qrLimitado.length} escalones`;
    avisos.push(
      `El QR no se ejerció al multiplicador pedido (${donde}): se pidieron ${pedidas} escaneos y se hicieron ${hechas}, porque cada alumno de la franja se escanea una sola vez al día.`,
    );
  }
  return avisos;
}

/** Las filas de la memoria y la CPU de PostgreSQL de la tabla de PostgreSQL (o por qué no hay). */
export function filasDeRecursosDePostgres(recursos) {
  if (!recursos) return [];
  const noDisponible = (motivo) => `no disponible: ${motivo ?? 'sin dato'}`;
  return [
    [
      'Memoria de PostgreSQL, PSS máxima (MB)',
      recursos.pssDisponible ? recursos.pssMaximoMb : noDisponible(recursos.motivo ?? recursos.motivoDeLaPss),
    ],
    [
      'CPU de PostgreSQL, media y máxima (% de un núcleo)',
      recursos.cpuMediaPct !== null
        ? `${recursos.cpuMediaPct} y ${recursos.cpuMaximaPct}`
        : noDisponible(recursos.motivo),
    ],
    ...(recursos.disponible ? [['Procesos de PostgreSQL (máximo)', recursos.procesosMaximos]] : []),
  ];
}

/**
 * Arma el informe.
 * @param {{
 *   parametros: object, k6: object, proceso: object | null, postgres: object | null, verificacion: object | null,
 *   metas: object, usaSubidas?: boolean
 * }} entrada
 */
export function armarInforme(entrada) {
  const { parametros, k6, proceso, postgres, verificacion, crecimiento } = entrada;
  const servidor = compararConElServidor(k6.tipos ?? [], entrada.servidor ?? null);
  const qrLimitado = qrLimitadoPorElTope(k6);
  const avisos = avisosDeLaCorrida(k6, qrLimitado);
  const hallazgos = hallazgosDe(entrada);
  const codigo = codigoDeSalida(hallazgos);
  const entorno = parametros.entorno ?? {};
  // En el estrés el resultado es la capacidad medida, no un «todo cumple»: se dice explícitamente.
  const capacidadDelEstres =
    parametros.escenario === 'estres' && (k6.escalones ?? []).length > 0 ? describirCapacidad(k6) : null;
  const sinQr = corridaSinQr(parametros);
  const json = {
    version: 1,
    escenario: parametros.escenario,
    fecha: parametros.inicio,
    codigoDeSalida: codigo,
    veredicto: codigo === CODIGO_CUMPLE ? 'cumple' : 'no cumple',
    ...(capacidadDelEstres ? { veredictoDeCapacidad: capacidadDelEstres.titular } : {}),
    ...(sinQr
      ? {
          metaDelQr: 'no verificada',
          avisoDelQr: AVISO_DE_QR_NO_VERIFICADA,
          motivoDelQr: motivoDelQrSinVerificar(parametros),
          ...(parametros.motivoSinQr ? { motivoSinQr: parametros.motivoSinQr } : {}),
        }
      : {}),
    entorno,
    parametros: {
      semilla: parametros.semilla,
      academias: parametros.academias,
      alumnos: parametros.alumnos,
      mesesDeHistoria: parametros.mesesDeHistoria,
      pool: parametros.pool,
      hilos: parametros.hilos ?? null,
      multiplicador: parametros.multiplicador ?? 1,
      minutos: parametros.minutos ?? null,
      minutosDisponibles: parametros.minutosDisponibles ?? null,
    },
    duracionDeK6Segundos: k6.duracionSegundos,
    tipos: k6.tipos,
    // Las latencias de `tipos` son las de k6, medidas desde el cliente; `latenciasDelServidor` son las de `api.log` con la misma clasificación de rutas.
    latenciasDeK6: 'medidas por k6, desde el cliente',
    latenciasDelServidor: servidor.length > 0 ? servidor : null,
    respuestasPorCodigo: k6.codigos,
    endpoints: k6.endpoints,
    cruceAcademia: k6.cruceAcademia,
    respuestas5xx: k6.respuestas5xx,
    rechazos429: k6.rechazos429,
    checks: k6.checks,
    proceso,
    postgres,
    crecimiento: crecimiento ?? null,
    contadores: k6.contadores ?? {},
    capacidad:
      (k6.escalones ?? []).length > 0
        ? {
            ultimoEscalonQueCumple: k6.capacidad,
            primeroQueRompe: k6.primeroQueRompe,
            causasDeLaRotura: capacidadDelEstres?.causas ?? [],
            vecesLaDemandaX3: capacidadDelEstres?.vecesLaDemanda ?? null,
            cumpleX5: capacidadDelEstres?.cumpleX5 ?? false,
            limitadaPorElArnes: k6.limitadaPorElArnes === true,
            escalones: k6.escalones,
          }
        : null,
    noLanzadas: k6.noLanzadas ?? 0,
    flujosConTope: k6.flujos ?? [],
    qrFrenteAlMultiplicador: qrLimitado.length > 0 ? qrLimitado : null,
    avisos,
    subidas: (k6.tramos ?? []).length > 0 ? k6.tramos : null,
    ipCompartida: Object.keys(k6.mismaIp ?? {}).length > 0 ? k6.mismaIp : null,
    ipCompartidaComparada:
      parametros.escenario === 'misma-ip' ? compararMismaIp(k6.mismaIp ?? {}, parametros.detrasDeProxy === true) : null,
    verificacion: verificacion
      ? {
          problemas: verificacion.problemas,
          academias: verificacion.academias,
          comprobaciones: verificacion.comprobaciones ?? [],
        }
      : null,
    hallazgos,
  };

  const lineas = [];
  lineas.push(`# Informe de carga: ${parametros.escenario}`, '');
  lineas.push(
    `Fecha: ${numero(parametros.inicio)}. Resultado: **${json.veredicto}** (${hallazgos.length} hallazgo(s), código de salida ${codigo}).`,
    '',
  );
  if (capacidadDelEstres) lineas.push(`**${capacidadDelEstres.titular}**`, '');
  if (sinQr) lineas.push(`**${AVISO_DE_QR_NO_VERIFICADA}** Motivo: ${motivoDelQrSinVerificar(parametros)}.`, '');
  lineas.push('## Entorno', '');
  lineas.push(
    tabla(
      ['Dato', 'Valor'],
      [
        ['Sistema', `${numero(entorno.sistema)} ${numero(entorno.arquitectura, '')}`.trim()],
        ['Procesador', `${numero(entorno.modeloDeCpu)} (${numero(entorno.nucleos)} núcleos)`],
        ['RAM', `${numero(entorno.ramMb)} MB`],
        ['Node', numero(entorno.node)],
        ['PostgreSQL', numero(entorno.postgres)],
        ['k6', numero(entorno.k6)],
        ['Commit', numero(entorno.commit)],
        ['Pool de conexiones', numero(parametros.pool)],
        ['Hilos de libuv (UV_THREADPOOL_SIZE)', parametros.hilos ? String(parametros.hilos) : 'por defecto (4)'],
        ['Semilla', numero(parametros.semilla)],
        [
          'Volumen',
          `${numero(parametros.academias)} academias, ${numero(parametros.alumnos)} alumnos, ${numero(parametros.mesesDeHistoria)} meses de historia`,
        ],
        ['Multiplicador', numero(parametros.multiplicador ?? 1)],
        ...filasDeFranja(parametros),
        ...filasDeLaCorrida(parametros),
        ['Duración de k6', `${k6.duracionSegundos} s`],
      ],
    ),
    '',
  );
  lineas.push('## Latencias por tipo (ms, medidas por k6 desde el cliente)', '');
  lineas.push(
    'Las mide k6 en el mismo equipo, desde el lado del cliente: incluyen la espera de la petición antes de que la API la atienda y el CPU que k6 mismo usa, así que son mayores que las que ve el servidor' +
      (servidor.length > 0 ? ' (la comparación está debajo, con las del registro de la API).' : '.'),
    '',
  );
  if (k6.tipos.length === 0) {
    lineas.push(
      (k6.escalones ?? []).length > 0
        ? 'El resumen de k6 no trae las latencias de toda la corrida por tipo: ver la tabla por escalón de la capacidad.'
        : 'k6 no registró peticiones.',
      '',
    );
  } else {
    if (capacidadDelEstres) {
      lineas.push(
        'Son las de toda la corrida, con todos los escalones juntos: el veredicto de cada tipo se da por escalón, en la sección de capacidad.',
        '',
      );
    }
    lineas.push(
      tabla(
        [
          'Tipo',
          'Peticiones',
          'por s',
          'p50',
          'p90',
          'p95',
          'p99',
          'máx',
          'Inesperados',
          'Meta p95',
          'Meta p99',
          'Veredicto',
        ],
        k6.tipos.map((t) => [
          t.tipo,
          t.peticiones,
          t.porSegundo,
          t.p50,
          t.p90,
          t.p95,
          t.p99,
          t.max,
          `${redondear(t.tasaDeInesperados * 100, 2)} %`,
          numero(t.metaP95),
          numero(t.metaP99),
          capacidadDelEstres ? 'por escalón' : siNo(t.cumple),
        ]),
      ),
      '',
    );
  }
  if (servidor.length > 0) {
    lineas.push(
      '### Las mismas latencias en el servidor (registro de la API, ms)',
      '',
      'Salen de `api.log` de la corrida (el tiempo de respuesta de cada petición que registra la API, en milisegundos enteros), solo de las peticiones de la ventana de k6 y con la misma clasificación de rutas que el arnés. Las peticiones pueden diferir un poco de las de k6 (las de `setup` y `teardown` o las que caen en el borde de la ventana). «k6 mayor» es cuánto más alta es la latencia de k6 (cliente) que la del servidor.',
      '',
      tabla(
        [
          'Tipo',
          'Peticiones',
          'p50',
          'p95',
          'p99',
          'máx',
          'p95 de k6',
          'p99 de k6',
          'k6 mayor (p95)',
          'k6 mayor (p99)',
        ],
        servidor.map((t) => [
          t.tipo,
          t.peticiones,
          t.p50,
          t.p95,
          t.p99,
          t.max,
          numero(t.p95DeK6),
          numero(t.p99DeK6),
          t.p95MayorEnK6Pct === null ? '-' : `${t.p95MayorEnK6Pct} %`,
          t.p99MayorEnK6Pct === null ? '-' : `${t.p99MayorEnK6Pct} %`,
        ]),
      ),
      '',
    );
  }
  if (k6.endpoints.length > 0) {
    lineas.push('### Por ruta', '');
    lineas.push(
      tabla(
        ['Ruta', 'Peticiones', 'p50', 'p95', 'p99'],
        k6.endpoints.map((e) => [e.endpoint, e.peticiones, e.p50, e.p95, e.p99]),
      ),
      '',
    );
  }
  lineas.push('## Respuestas por código', '');
  const codigos = Object.entries(k6.codigos);
  lineas.push(
    codigos.length === 0
      ? 'Sin datos: el resumen de k6 no trae la cuenta por código.'
      : tabla(
          ['Código', 'Cantidad'],
          codigos.map(([c, n]) => [c, n]),
        ),
    '',
    `Respuestas 5xx: ${k6.respuestas5xx}. Respuestas 429: ${k6.rechazos429}. Personas de otra academia (cruces): ${k6.cruceAcademia}. Comprobaciones de k6: ${k6.checks.pasan} bien y ${k6.checks.fallan} mal.`,
    '',
  );
  const contadoresDeLaCorrida = Object.entries(k6.contadores ?? {});
  if (contadoresDeLaCorrida.length > 0) {
    lineas.push(
      '## Lo que hizo la corrida',
      '',
      tabla(
        ['Contador', 'Total'],
        contadoresDeLaCorrida.map(([nombre, total]) => [nombre, total]),
      ),
      '',
    );
  }
  if (capacidadDelEstres) {
    lineas.push('## Capacidad (estrés)', '');
    lineas.push(
      ...capacidadDelEstres.lineas.flatMap((l) => [l, '']),
      tabla(
        ['Escalón', 'Tipo', 'Peticiones', 'p95', 'p99', 'Inesperados', 'Veredicto'],
        k6.escalones.flatMap((e) =>
          e.tipos.map((t) => [
            `×${e.multiplicador}`,
            t.tipo,
            t.peticiones,
            t.p95,
            t.p99,
            `${redondear(t.tasaDeInesperados * 100, 2)} %`,
            `${t.muestrasInsuficientes ? `muestras insuficientes (menos de ${k6.muestrasMinimasPorTipoEnEscalon ?? MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON})` : siNo(t.cumple)}${t.cortadoConPocasMuestras ? ' (k6 cortó con pocas muestras: excepción de DT-36, valor indicativo)' : ''}${e.noRepresentativo ? ' (no representativo: iteraciones sin lanzar)' : ''}`,
          ]),
        ),
      ),
      '',
    );
  }
  if (['resistencia', 'estres'].includes(parametros.escenario) && (k6.flujos ?? []).length > 0) {
    const nombres = { cobros: 'Renovaciones (cobros)', qr: 'Goteo de QR', inscripciones: 'Inscripciones' };
    const filasDeFlujos = k6.flujos
      .filter((f) => f.terminaAntes)
      .map((f) => [
        nombres[f.flujo] ?? f.flujo,
        parametros.escenario === 'estres' ? `escalón ${f.escalon.replace('x', '×')}` : 'toda la corrida',
        `${f.segundos} s de ${f.ventana} s`,
      ]);
    lineas.push(
      '## Flujos que terminaron antes',
      '',
      filasDeFlujos.length === 0
        ? 'Todos los flujos duraron toda la ventana: no se acabaron los alumnos por renovar ni los de la franja.'
        : 'Estos flujos tienen un tope (los alumnos por renovar y los de la franja se gastan) y terminaron antes de la ventana; desde entonces el resto de la carga siguió sola.',
      '',
      ...(filasDeFlujos.length === 0 ? [] : [tabla(['Flujo', 'Tramo', 'Duró'], filasDeFlujos), '']),
    );
  }
  if (qrLimitado.length > 0) {
    lineas.push(
      '## El QR no se ejerció al multiplicador pedido',
      '',
      'El goteo de QR tiene un tope: cada alumno de la franja pico se escanea una sola vez al día (un segundo escaneo es un 409), así que el QR no crece con el multiplicador y, cuando el tope lo limita, **la meta del QR se midió con menos carga de la pedida**. Pedidos son los escaneos que pedía el multiplicador del tramo; hechos, los que se hicieron (los de tipo qr que k6 midió).',
      '',
      tabla(
        ['Tramo', 'Pedidos', 'Hechos', 'Hechos sobre pedidos'],
        qrLimitado.map((f) => [`×${f.multiplicador}`, f.pedidas, f.hechas, `${f.porcentaje} %`]),
      ),
      '',
    );
  }
  if ((k6.tramos ?? []).length > 0) {
    lineas.push('## Subidas en paralelo', '');
    lineas.push(
      'Cada fila es un tramo con ese número de subidas a la vez y esa imagen; el tramo con 0 subidas es la base para comparar el ingreso y el QR (criterio 47).',
      '',
      tabla(
        ['Subidas a la vez', 'Imagen', 'Tipo', 'Peticiones', 'p50', 'p95', 'p99'],
        k6.tramos.map((t) => [t.vus, t.imagen, t.tipo, t.peticiones, t.p50, t.p95, t.p99]),
      ),
      '',
      proceso ? `RSS máxima de la API en toda la corrida: ${proceso.rssMaximaMb} MB.` : '',
      '',
      ...(k6.contadores?.capturas_como_foto_del_panel > 0
        ? [
            `De las subidas de la captura de Yape (PNG), ${k6.contadores.pagos_comprobante ?? 0} fueron comprobantes (de renovaciones y de inscripciones públicas) y ${k6.contadores.capturas_como_foto_del_panel} fueron la foto del panel, porque ya no quedaban alumnos sin mensualidad ni cupo de inscripciones por conexión (10 envíos por hora): esas miden \`sharp\` sobre un PNG, no la ruta del comprobante.`,
            '',
          ]
        : []),
    );
  }
  if (parametros.escenario === 'misma-ip') {
    const comparacion = compararMismaIp(k6.mismaIp ?? {}, parametros.detrasDeProxy === true);
    lineas.push(
      '## IP compartida',
      '',
      parametros.detrasDeProxy === true
        ? 'Corrida detrás del proxy: la API de carga arrancó con `PROXIES_DE_CONFIANZA=loopback` y k6 hizo de proxy en loopback (`X-Forwarded-For`).'
        : 'Corrida directa: la API de carga arrancó sin `PROXIES_DE_CONFIANZA` (como en la PC): toda cabecera se ignora y el socket es la IP del cliente.',
      '',
      tabla(
        ['Fase', 'Prueba', 'Esperado', 'Obtenido', 'Coincide'],
        comparacion.filas.map((fila) => [
          fila.fase,
          fila.nombre,
          fila.esperadoTexto,
          fila.obtenidoTexto,
          fila.coincide ? 'sí' : 'NO',
        ]),
      ),
      '',
      comparacion.coincide
        ? '**H-5 (una sola IP no admite el ingreso de una academia entera): resuelto por la 027.** Todas las fases responden lo esperado.'
        : '**H-5: no resuelto.** Alguna fase no responde lo esperado (ver los hallazgos): es un hallazgo de gravedad alta que cuenta para el código de salida.',
      '',
    );
  }
  if (crecimiento) {
    lineas.push(
      '## Crecimiento en el tiempo (resistencia)',
      '',
      `Se compara ${crecimiento.tramos}.`,
      '',
      tabla(
        ['Dato', 'Antes', 'Al final', 'Factor'],
        [
          [
            'RSS máxima (MB)',
            numero(crecimiento.rssBaseMb),
            numero(crecimiento.rssFinalMb),
            numero(crecimiento.factorDeRss),
          ],
          [
            'Conexiones máximas a PostgreSQL',
            numero(crecimiento.conexionesBase),
            numero(crecimiento.conexionesFinales),
            '-',
          ],
        ],
      ),
      '',
    );
  }
  lineas.push('## Recursos de la API', '');
  if (!proceso) lineas.push('No hay datos del medidor.', '');
  else {
    lineas.push(
      tabla(
        ['Dato', 'Valor'],
        [
          ['CPU media (% de un núcleo)', proceso.cpuMediaPct],
          ['CPU máxima (% de un núcleo)', proceso.cpuMaximaPct],
          ['RSS máxima (MB)', proceso.rssMaximaMb],
          ['Heap máximo (MB)', proceso.heapMaximoMb],
          ['Retraso del event loop p99, máximo (ms)', proceso.retrasoP99MaximoMs],
          ['Retraso del event loop p50, medio (ms)', proceso.retrasoP50MedioMs],
        ],
      ),
      '',
    );
  }
  lineas.push('## PostgreSQL', '');
  if (!postgres) lineas.push('No hay datos del muestreo.', '');
  else {
    lineas.push(
      tabla(
        ['Dato', 'Valor'],
        [
          ['Conexiones máximas', postgres.conexionesMaximas],
          ...(postgres.veElEstadoDeLasConexiones
            ? [
                ['Máximo en estado active', postgres.conexionesMaximasPorEstado.active],
                ['Máximo en estado idle', postgres.conexionesMaximasPorEstado.idle],
                ['Máximo en estado idle in transaction', postgres.conexionesMaximasPorEstado['idle in transaction']],
              ]
            : [['Estado de las conexiones', 'no visible: el usuario de la base no es miembro de pg_read_all_stats']]),
          ['Bloqueos en espera (máximo)', postgres.bloqueosEnEsperaMaximos],
          ['Deadlocks', postgres.deadlocks],
          ['Transacciones confirmadas', postgres.transaccionesConfirmadas],
          ['Transacciones revertidas', postgres.transaccionesRevertidas],
          ['Tamaño de la base al inicio (MB)', numero(postgres.tamanoInicialMb)],
          ['Tamaño de la base al final (MB)', numero(postgres.tamanoFinalMb)],
          ...filasDeRecursosDePostgres(postgres.recursos),
        ],
      ),
      '',
    );
    lineas.push(
      postgres.estadisticasDeConsultas
        ? `Consultas con más tiempo total: ${postgres.consultasMasPesadas.map((c) => `${c.llamadas} llamadas, ${c.totalMs} ms`).join('; ')}.`
        : '`pg_stat_statements` no está disponible en esta base: no hay detalle por consulta.',
      '',
    );
  }
  lineas.push('## Escrituras de la corrida', '');
  if (!verificacion) lineas.push('Este escenario no escribe en la base o no se pudo verificar.', '');
  else {
    const comprobaciones = verificacion.comprobaciones;
    if (Array.isArray(comprobaciones) && comprobaciones.length > 0) {
      lineas.push(
        verificacion.problemas.length === 0
          ? parametros.escenario === 'estres'
            ? 'La caja cuadra, no hay duplicados y ninguna clase pasa su aforo. Como el estrés se corta a media iteración, la base puede tener algo más de lo que k6 alcanzó a contar (lo que estaba en vuelo), nunca menos.'
            : 'Lo que k6 contó es lo que quedó en la base: sin duplicados, la caja cuadra y ninguna clase pasa su aforo.'
          : `La verificación posterior encontró ${verificacion.problemas.length} diferencia(s).`,
        '',
        tabla(
          ['Academia', 'Concepto', 'En la base', 'Contadas por k6'],
          comprobaciones.map((c) => [
            c.academia,
            c.concepto,
            c.enLaBase,
            c.segunK6 === undefined || c.segunK6 === null ? '-' : c.segunK6,
          ]),
        ),
        '',
      );
    } else {
      lineas.push(
        verificacion.problemas.length === 0
          ? 'Las asistencias creadas coinciden con las que k6 contó (201), sin duplicados.'
          : `La verificación posterior encontró ${verificacion.problemas.length} diferencia(s).`,
        '',
        tabla(
          ['Academia', 'Creadas en la base', 'Contadas por k6'],
          Object.entries(verificacion.academias).map(([a, v]) => [a, v.asistenciasCreadas, v.creadasSegunK6]),
        ),
        '',
      );
    }
  }
  lineas.push('## Hallazgos', '');
  if (hallazgos.length === 0) {
    lineas.push(
      capacidadDelEstres
        ? 'Ninguno de incumplimiento: lo que rompe el escalón señalado arriba es el dato de capacidad, no un fallo.'
        : sinQr
          ? 'Ninguno: las metas medidas se cumplen, salvo la del QR, que no se verificó en esta corrida (sin QR).'
          : 'Ninguno: todas las metas del escenario se cumplen.',
      '',
    );
  }
  for (const h of hallazgos) {
    lineas.push(
      `### ${h.id} · ${h.titulo} (gravedad ${h.gravedad})`,
      '',
      `- Escenario: ${parametros.escenario}.`,
      `- Medido: ${h.medido}. Meta: ${h.meta}.`,
      `- Causa probable: ${h.causaProbable}`,
      ...(h.cuentaParaElCodigo
        ? []
        : ['- No cuenta para el código de salida: es un dato orientativo o un límite conocido.']),
      `- Cómo reproducirlo: \`${h.reproducir}\``,
      '',
    );
  }
  const titularBase = capacidadDelEstres
    ? capacidadDelEstres.titular
    : codigo === CODIGO_CUMPLE
      ? sinQr
        ? 'Las metas medidas del escenario se cumplen.'
        : 'Todas las metas del escenario se cumplen.'
      : 'Alguna meta del escenario no se cumple (ver el informe).';
  const titular = sinQr ? `${titularBase} ${AVISO_DE_QR_NO_VERIFICADA}` : titularBase;
  return { json, markdown: `${lineas.join('\n').trimEnd()}\n`, hallazgos, codigo, titular, avisos };
}

/**
 * El informe de `tareas` (spec 026, criterios 37 y 46): la duración de cada tarea programada (faltas, cierre de mes, limpieza), en total y por academia,
 * contra la mitad del límite de 15 s de una transacción.
 * @param {{ parametros: object, tareas: { ahora: string, limiteMs: number, metaMs: number, tareas: Array<{ tarea: string, totalMs: number, errores: number, mensajesDeError: string[], academias: Array<{ academia: string, alumnos: number, ms: number, resultado: Record<string, number> }> }> } }} entrada
 */
export function armarInformeDeTareas({ parametros, tareas }) {
  const hallazgos = [];
  const reproducir = comandoParaReproducir(parametros);
  for (const t of tareas.tareas) {
    if (t.errores > 0) {
      hallazgos.push({
        id: '',
        titulo: `La tarea ${t.tarea} dejó errores`,
        gravedad: 'alta',
        medido: `${t.errores} registro(s) de error: ${t.mensajesDeError.join('; ')}`,
        meta: '0',
        causaProbable:
          'Una academia falló o su transacción pasó el límite de 15 s y se deshizo: ver el registro de la tarea.',
        reproducir,
        cuentaParaElCodigo: true,
      });
    }
    for (const a of t.academias) {
      if (a.ms >= tareas.metaMs) {
        hallazgos.push({
          id: '',
          titulo: `La tarea ${t.tarea} tarda demasiado en ${a.academia}`,
          gravedad: a.ms >= tareas.limiteMs ? 'crítica' : 'alta',
          medido: `${a.ms} ms con ${a.alumnos} alumnos`,
          meta: `< ${tareas.metaMs} ms (la mitad del límite de ${tareas.limiteMs} ms de una transacción)`,
          causaProbable:
            'Una transacción por academia que crece con los alumnos: revisar sus consultas y si conviene partirla en lotes.',
          reproducir,
          cuentaParaElCodigo: true,
        });
      }
    }
    // Las academias van una tras otra: el total de la tarea debe caber en la meta por cada academia que hizo trabajo (al menos una).
    const metaDelTotal = tareas.metaMs * Math.max(1, t.academias.length);
    if (t.totalMs >= metaDelTotal) {
      hallazgos.push({
        id: '',
        titulo: `La tarea ${t.tarea} tarda demasiado en total`,
        gravedad: t.totalMs >= tareas.limiteMs * Math.max(1, t.academias.length) ? 'alta' : 'media',
        medido: `${t.totalMs} ms en total con ${t.academias.length} academia(s) con trabajo`,
        meta: `< ${metaDelTotal} ms (${tareas.metaMs} ms por academia con trabajo)`,
        causaProbable:
          'El tiempo fuera de las transacciones de cada academia (consultas previas, el recorrido de todas las academias) crece con el volumen.',
        reproducir,
        cuentaParaElCodigo: true,
      });
    }
  }
  hallazgos.forEach((h, i) => {
    h.id = `H-${i + 1}`;
  });
  const codigo = codigoDeSalida(hallazgos);
  const entorno = parametros.entorno ?? {};
  const mayor = (t) => t.academias.reduce((m, a) => (a.ms > m.ms ? a : m), { ms: 0, academia: '-', alumnos: 0 });
  // Una tarea que no dejó ni un registro por academia no tuvo trabajo: no cumple por vacuidad, su duración no se puede medir.
  const veredictoDeLaTarea = (t) => {
    if (t.errores > 0) return 'no cumple';
    if (t.totalMs >= tareas.metaMs * Math.max(1, t.academias.length)) return 'no cumple';
    if (t.academias.length === 0) return 'sin trabajo, duración no medible';
    return siNo(t.academias.every((a) => a.ms < tareas.metaMs));
  };
  const json = {
    version: 1,
    escenario: 'tareas',
    fecha: parametros.inicio,
    codigoDeSalida: codigo,
    veredicto: codigo === CODIGO_CUMPLE ? 'cumple' : 'no cumple',
    entorno,
    parametros: {
      semilla: parametros.semilla,
      academias: parametros.academias,
      alumnos: parametros.alumnos,
      mesesDeHistoria: parametros.mesesDeHistoria,
      pool: parametros.pool,
      mesAnteriorAbierto: parametros.mesAnteriorAbierto === true,
    },
    ahora: tareas.ahora,
    archivosDeMultimediaVencida: tareas.archivosDeMultimediaVencida ?? 0,
    limiteMs: tareas.limiteMs,
    metaMs: tareas.metaMs,
    tareas: tareas.tareas,
    veredictoPorTarea: Object.fromEntries(tareas.tareas.map((t) => [t.tarea, veredictoDeLaTarea(t)])),
    hallazgos,
  };
  const lineas = [`# Informe de carga: tareas`, ''];
  lineas.push(
    `Fecha: ${numero(parametros.inicio)}. Resultado: **${json.veredicto}** (${hallazgos.length} hallazgo(s), código de salida ${codigo}).`,
    '',
    '## Entorno',
    '',
    tabla(
      ['Dato', 'Valor'],
      [
        ['Sistema', `${numero(entorno.sistema)} ${numero(entorno.arquitectura, '')}`.trim()],
        ['Procesador', `${numero(entorno.modeloDeCpu)} (${numero(entorno.nucleos)} núcleos)`],
        ['RAM', `${numero(entorno.ramMb)} MB`],
        ['Node', numero(entorno.node)],
        ['PostgreSQL', numero(entorno.postgres)],
        ['Commit', numero(entorno.commit)],
        ['Pool de conexiones', numero(parametros.pool)],
        ['Semilla', numero(parametros.semilla)],
        [
          'Volumen',
          `${numero(parametros.academias)} academias, ${numero(parametros.alumnos)} alumnos, ${numero(parametros.mesesDeHistoria)} meses de historia`,
        ],
        [
          'Mes anterior sin cerrar',
          parametros.mesAnteriorAbierto ? 'sí (las matrículas del mes anterior siguen vigentes)' : 'no',
        ],
        ['«Ahora» de las tareas', tareas.ahora],
        [
          'Multimedia vencida',
          tareas.archivosDeMultimediaVencida > 0
            ? `${tareas.archivosDeMultimediaVencida} archivos creados en el almacén de la corrida para que la limpieza los borre`
            : 'ninguna: la limpieza no tuvo trabajo',
        ],
        ['Límite de una transacción / meta', `${tareas.limiteMs} ms / menos de ${tareas.metaMs} ms`],
      ],
    ),
    '',
    '## Duración por tarea',
    '',
    tabla(
      ['Tarea', 'Total (ms)', 'Academia más lenta', 'Alumnos', 'Su duración (ms)', 'Errores', 'Veredicto'],
      tareas.tareas.map((t) => {
        const m = mayor(t);
        return [t.tarea, t.totalMs, m.academia, m.alumnos, m.ms, t.errores, veredictoDeLaTarea(t)];
      }),
    ),
    '',
    '## Duración por academia (ms)',
    '',
    tabla(
      ['Tarea', 'Academia', 'Alumnos', 'Duración', 'Lo que devolvió'],
      tareas.tareas.flatMap((t) =>
        t.academias.map((a) => [
          t.tarea,
          a.academia,
          a.alumnos,
          a.inexacta ? `${a.ms} (inexacta: la academia anterior falló y su tiempo se suma a esta)` : a.ms,
          Object.entries(a.resultado)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ') || '-',
        ]),
      ),
    ),
    '',
    'La limpieza de multimedia solo deja un registro por academia si encontró algo que limpiar; sobre una siembra sin nada que limpiar queda «sin trabajo, duración no medible»: no se dice que cumple, porque no se midió. El «Total» de cada tarea también se juzga: debe caber en la meta por cada academia con trabajo.',
    '',
    '## Hallazgos',
    '',
  );
  if (hallazgos.length === 0) lineas.push('Ninguno: todas las metas del escenario se cumplen.', '');
  for (const h of hallazgos) {
    lineas.push(
      `### ${h.id} · ${h.titulo} (gravedad ${h.gravedad})`,
      '',
      `- Escenario: tareas.`,
      `- Medido: ${h.medido}. Meta: ${h.meta}.`,
      `- Causa probable: ${h.causaProbable}`,
      `- Cómo reproducirlo: \`${h.reproducir}\``,
      '',
    );
  }
  return { json, markdown: `${lineas.join('\n').trimEnd()}\n`, hallazgos, codigo };
}
