// El informe de una corrida (spec 026, criterios 26 a 28 y 52). Todo aquí es puro: recibe lo que dejaron k6, el medidor de la API, el
// muestreo de PostgreSQL y la verificación posterior, y devuelve el informe en JSON y en Markdown, los hallazgos H-n y el código de
// salida. El informe no lleva el nombre del equipo ni del usuario, rutas absolutas, IPs, DNIs, tokens, nombres de personas ni URLs
// (`datosProhibidos` lo comprueba antes de escribirlo).

/** Códigos de salida de `carga:correr` (criterio 28). */
export const CODIGO_CUMPLE = 0;
export const CODIGO_NO_CUMPLE = 1;
export const CODIGO_INVALIDA = 2;

const MB = 1024 * 1024;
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
  };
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
  return {
    escenario: resumen.escenario,
    duracionSegundos: redondear(segundos, 1),
    tipos,
    codigos,
    endpoints,
    creados,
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
  ]) {
    if (parametros[clave] !== undefined && parametros[clave] !== null) partes.push(`${opcion} ${parametros[clave]}`);
  }
  return partes.join(' ');
}

const GRAVEDADES = ['crítica', 'alta', 'media', 'baja'];

/**
 * Los hallazgos H-n (criterio 52): una meta incumplida, un error inesperado o un límite que el perfil supera.
 * @returns {Array<{ id: string, titulo: string, gravedad: string, medido: string, meta: string, causaProbable: string, reproducir: string, cuentaParaElCodigo: boolean }>}
 */
export function hallazgosDe({ k6, proceso, postgres, verificacion, metas, parametros, usaSubidas = false }) {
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
  if (k6.respuestas5xx > metas.errores.respuestas5xxMaximas) {
    agregar(
      'Respuestas 5xx',
      'alta',
      `${k6.respuestas5xx} respuestas 5xx`,
      `${metas.errores.respuestas5xxMaximas}`,
      'Errores del servidor bajo carga: ver `api.log` de la corrida (agotamiento del pool, tiempos de espera o un error de la base).',
    );
  }
  for (const t of k6.tipos) {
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
 * Arma el informe.
 * @param {{
 *   parametros: object, k6: object, proceso: object | null, postgres: object | null, verificacion: object | null,
 *   metas: object, usaSubidas?: boolean
 * }} entrada
 */
export function armarInforme(entrada) {
  const { parametros, k6, proceso, postgres, verificacion } = entrada;
  const hallazgos = hallazgosDe(entrada);
  const codigo = codigoDeSalida(hallazgos);
  const entorno = parametros.entorno ?? {};
  const json = {
    version: 1,
    escenario: parametros.escenario,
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
      hilos: parametros.hilos ?? null,
      multiplicador: parametros.multiplicador ?? 1,
      minutosDisponibles: parametros.minutosDisponibles ?? null,
    },
    tipos: k6.tipos,
    respuestasPorCodigo: k6.codigos,
    endpoints: k6.endpoints,
    cruceAcademia: k6.cruceAcademia,
    respuestas5xx: k6.respuestas5xx,
    rechazos429: k6.rechazos429,
    checks: k6.checks,
    proceso,
    postgres,
    verificacion: verificacion ? { problemas: verificacion.problemas, academias: verificacion.academias } : null,
    hallazgos,
  };

  const lineas = [];
  lineas.push(`# Informe de carga: ${parametros.escenario}`, '');
  lineas.push(
    `Fecha: ${numero(parametros.inicio)}. Resultado: **${json.veredicto}** (${hallazgos.length} hallazgo(s), código de salida ${codigo}).`,
    '',
  );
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
        ['Duración de k6', `${k6.duracionSegundos} s`],
      ],
    ),
    '',
  );
  lineas.push('## Latencias por tipo (ms, medidas en el servidor)', '');
  if (k6.tipos.length === 0) lineas.push('k6 no registró peticiones.', '');
  else {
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
          siNo(t.cumple),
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
      ? 'Sin datos.'
      : tabla(
          ['Código', 'Cantidad'],
          codigos.map(([c, n]) => [c, n]),
        ),
    '',
    `Respuestas 5xx: ${k6.respuestas5xx}. Respuestas 429: ${k6.rechazos429}. Personas de otra academia (cruces): ${k6.cruceAcademia}. Comprobaciones de k6: ${k6.checks.pasan} bien y ${k6.checks.fallan} mal.`,
    '',
  );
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
  lineas.push('## Hallazgos', '');
  if (hallazgos.length === 0) lineas.push('Ninguno: todas las metas del escenario se cumplen.', '');
  for (const h of hallazgos) {
    lineas.push(
      `### ${h.id} · ${h.titulo} (gravedad ${h.gravedad})`,
      '',
      `- Escenario: ${parametros.escenario}.`,
      `- Medido: ${h.medido}. Meta: ${h.meta}.`,
      `- Causa probable: ${h.causaProbable}`,
      `- Cómo reproducirlo: \`${h.reproducir}\``,
      '',
    );
  }
  return { json, markdown: `${lineas.join('\n').trimEnd()}\n`, hallazgos, codigo };
}
