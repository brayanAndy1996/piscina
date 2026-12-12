// El dimensionamiento del servidor (spec 026, criterio 49): de las cifras medidas en `mixto-pico`, `subidas` y `estres` y del perfil de carga (P-3), saca la
// demanda, el CPU por petición, la memoria, PostgreSQL y el disco de archivos, y propone dos perfiles de servidor (mínimo y recomendado). Todo es puro:
// recibe números y devuelve números y el texto de la sección «Dimensionamiento». No elige proveedor (D-21 es de Bryan).

/** Uso objetivo del CPU de la API: el 60 %. */
export const USO_OBJETIVO_DEL_CPU = 0.6;
/** Margen sobre la RSS máxima de `subidas` con 8 a la vez. */
export const MARGEN_DE_MEMORIA = 1.3;
/** La RAM que se reserva para el sistema operativo (MB). */
export const RAM_DEL_SISTEMA_MB = 512;
/** Los márgenes de cada perfil sobre la demanda (×3 ya incluye ráfagas y crecimiento). */
export const MARGENES = { minimo: 2, recomendado: 5 };
/** Las conexiones extra de PostgreSQL además del pool (migraciones, tareas, administración). */
export const CONEXIONES_EXTRA = 5;
/** Años de datos que el disco debe aguantar y holgura de índices, WAL y espacio libre. */
export const ANIOS_PREVISTOS = 3;
export const HOLGURA_DEL_DISCO = 2;
/** El factor de la demanda de la hora pico para ráfagas y crecimiento. */
export const FACTOR_DE_DEMANDA = 3;
/**
 * El margen que se pide a la capacidad medida en el estrés (plan de la 026, «Dimensionamiento»: capacidad ÷ demanda ×3 ≥ 5). La capacidad del estrés se da en
 * veces el perfil ×1; la demanda con que se dimensiona es ×3, así que hace falta una capacidad de al menos ×15 del perfil. La lectura «5 veces la carga ×1»
 * (capacidad ≥ ×5) era más laxa y no es la del plan.
 */
export const MARGEN_MINIMO_DE_CAPACIDAD = 5;
/** La capacidad mínima del estrés, en veces el perfil ×1: el margen por la demanda ×3 (×15). */
export const CAPACIDAD_MINIMA_DEL_ESTRES = MARGEN_MINIMO_DE_CAPACIDAD * FACTOR_DE_DEMANDA;

/**
 * ¿La capacidad medida (el último escalón del estrés que cumple, en veces el perfil ×1) es al menos 5 veces la demanda ×3? `null` (ni el primer escalón
 * cumple) no cumple.
 * @param {number | null | undefined} capacidad
 */
export function cumpleElMargenDeCapacidad(capacidad) {
  return typeof capacidad === 'number' && capacidad / FACTOR_DE_DEMANDA >= MARGEN_MINIMO_DE_CAPACIDAD;
}
/** Los minutos en que las corridas comprimen la hora pico del perfil (`mixto.js`): las peticiones por segundo medidas son las de una hora de 10 minutos. */
export const MINUTOS_DE_LA_HORA_COMPRIMIDA = 10;

/** Las cantidades por mes del perfil P-3 con 2 000 alumnos: lo que se guarda en el almacén de archivos. */
export const PERFIL_DE_ARCHIVOS_POR_MES = {
  /** 200 inscripciones al mes, el 50 % con foto. */
  fotos: 100,
  /** 200 inscripciones con 60 % de comprobante y 2 000 renovaciones con 60 %. */
  comprobantes: 1320,
  /** 1 foto por alumno por mes. */
  multimedia: 2000,
};

const TAMANOS_COMERCIALES_MB = [512, 1024, 2048, 4096, 8192, 16_384, 32_768, 65_536];

/** El tamaño comercial de RAM que alcanza (el primero de la lista que no es menor). */
export function ramComercial(mb) {
  return TAMANOS_COMERCIALES_MB.find((t) => t >= mb) ?? Math.ceil(mb / 1024) * 1024;
}

const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Demanda de la hora pico comprimida: las peticiones por segundo de `mixto-pico` ×1 (la hora pico del perfil comprimida en 10 minutos, así que es una cota alta
 * de la real: la hora real las reparte en 60), por el factor de ráfagas y crecimiento. La capacidad del estrés (escalones ×N del mismo perfil comprimido)
 * se compara con esta cifra en las mismas unidades.
 * @param {{ peticiones: number, segundos: number }} mixto
 */
export function demandaPorSegundo({ peticiones, segundos }) {
  if (!(segundos > 0)) throw new Error('La duración de la corrida debe ser mayor que 0.');
  return (peticiones / segundos) * FACTOR_DE_DEMANDA;
}

/**
 * CPU por petición, en milisegundos de un núcleo: el CPU medio de la API (en % de un núcleo) de `mixto-pico` por su duración, entre las peticiones atendidas.
 * @param {{ cpuMediaPct: number, segundos: number, peticiones: number }} corrida
 */
export function cpuPorPeticionMs({ cpuMediaPct, segundos, peticiones }) {
  if (!(peticiones > 0)) throw new Error('La corrida no atendió ninguna petición.');
  return ((cpuMediaPct / 100) * segundos * 1000) / peticiones;
}

/** vCPU de la API para un margen: `ceil(D × c × margen / 0,6)`, al menos 1. */
export function vcpuDeLaApi({ demanda, cpuMs, margen }) {
  // Se redondea antes de `ceil`: 6 × 0,05 × 2 / 0,6 da 1,0000000000000002 en coma flotante y pediría un vCPU de más.
  return Math.max(1, Math.ceil(redondear((demanda * (cpuMs / 1000) * margen) / USO_OBJETIVO_DEL_CPU, 6)));
}

/**
 * A qué tipo pertenece un archivo del almacén por su ruta real (`AlmacenArchivos`, claves relativas a la carpeta del almacén, con `/` o `\\`):
 * - la foto del alumno: `academias/{academia}/alumnos/{alumno}/foto-{uuid}.jpg`;
 * - la foto de multimedia: `academias/{academia}/alumnos/{alumno}/multimedia/foto-{sufijo}.jpg` y su miniatura, `.../multimedia/miniatura-{sufijo}.jpg`;
 * - el comprobante de un pago: `academias/{academia}/pagos/{pago}/comprobante-{uuid}.jpg`.
 * Devuelve `'foto'`, `'multimedia'`, `'miniatura'`, `'comprobante'` o `null` si la ruta no es de ninguno (un archivo ajeno no cuenta).
 * @param {string} rutaRelativa
 * @returns {'foto' | 'multimedia' | 'miniatura' | 'comprobante' | null}
 */
export function clasificarArchivoDelAlmacen(rutaRelativa) {
  const partes = String(rutaRelativa)
    .split(/[\\/]+/)
    .filter(Boolean);
  const nombre = partes[partes.length - 1] ?? '';
  if (partes.includes('pagos') && nombre.startsWith('comprobante-')) return 'comprobante';
  if (partes.includes('multimedia')) {
    if (nombre.startsWith('miniatura-')) return 'miniatura';
    if (nombre.startsWith('foto-')) return 'multimedia';
    return null;
  }
  if (partes.includes('alumnos') && nombre.startsWith('foto-')) return 'foto';
  return null;
}

/**
 * El tamaño de la base de 12 meses de los `informe.json` de las corridas: el de una corrida sembrada con 12 meses de historia o más, al inicio de la corrida
 * (antes de que escriba). Si ninguna lo es, `null` (hay que pasarlo a mano: no se extrapola).
 * @param {Array<{ nombre: string, informe: { parametros?: { mesesDeHistoria?: number }, postgres?: { tamanoInicialMb?: number | null } | null } }>} informes
 * @returns {{ mb: number, de: string } | null}
 */
export function tamanoDeLaBaseDe12Meses(informes) {
  for (const { nombre, informe } of informes) {
    const meses = informe.parametros?.mesesDeHistoria;
    const mb = informe.postgres?.tamanoInicialMb;
    if (typeof meses === 'number' && meses >= 12 && typeof mb === 'number' && mb > 0) return { mb, de: nombre };
  }
  return null;
}

/** Lo que cada carpeta de `carga:dimensionar` debe ser: el escenario y, si importa, el multiplicador de su `informe.json`. */
export const CORRIDAS_ESPERADAS = Object.freeze([
  { opcion: 'mixto', escenario: 'mixto-pico', multiplicador: 1, nombre: 'mixto-pico ×1' },
  { opcion: 'mixto-x3', escenario: 'mixto-pico', multiplicador: 3, nombre: 'mixto-pico ×3' },
  { opcion: 'subidas', escenario: 'subidas', nombre: 'subidas' },
  { opcion: 'estres', escenario: 'estres', nombre: 'estrés' },
]);

/**
 * Comprueba que cada carpeta es del escenario que su opción pide (con `informe.escenario` y `informe.parametros.multiplicador`): pasar la corrida de ×3 como
 * `--mixto`, o un informe de otro escenario, dimensionaría con cifras que no son. Devuelve un mensaje por cada carpeta que no coincide.
 * @param {Record<string, { escenario?: string, parametros?: { multiplicador?: number } }>} informes por opción (`mixto`, `mixto-x3`, `subidas`, `estres`)
 * @returns {string[]}
 */
export function problemasDeLasCorridas(informes) {
  const problemas = [];
  for (const esperada of CORRIDAS_ESPERADAS) {
    const informe = informes[esperada.opcion];
    const pedido = `--${esperada.opcion} debe ser una corrida de ${esperada.nombre}`;
    if (informe?.escenario !== esperada.escenario) {
      problemas.push(`${pedido}, pero su informe es del escenario ${JSON.stringify(informe?.escenario ?? null)}.`);
    } else if (esperada.multiplicador !== undefined && informe.parametros?.multiplicador !== esperada.multiplicador) {
      problemas.push(
        `${pedido}, pero se corrió con el multiplicador ×${informe.parametros?.multiplicador ?? '?'} (se pide ×${esperada.multiplicador}).`,
      );
    }
  }
  return problemas;
}

/**
 * Lo que el responsable debe saber antes de usar la sección: las corridas sin QR (su meta no se verificó, DT-43) y si la capacidad del estrés es «al menos»
 * (el arnés la limitó o ningún escalón rompió una meta: el servidor aguanta más de lo medido).
 * @param {Record<string, { metaDelQr?: string, motivoDelQr?: string, capacidad?: { ultimoEscalonQueCumple?: number | null, primeroQueRompe?: number | null, limitadaPorElArnes?: boolean } | null }>} informes
 * @returns {string[]}
 */
export function avisosDeLasCorridas(informes) {
  const avisos = [];
  const sinQr = CORRIDAS_ESPERADAS.filter((c) => informes[c.opcion]?.metaDelQr === 'no verificada');
  if (sinQr.length > 0) {
    // El motivo de cada corrida (sin clase en curso, clase sin tiempo suficiente o QR de hoy gastado) lo anota su informe; los informes antiguos no lo traen.
    const motivos = sinQr
      .filter((c) => informes[c.opcion]?.motivoDelQr)
      .map((c) => `${c.nombre}: ${informes[c.opcion].motivoDelQr}`);
    const porQue =
      motivos.length > 0
        ? `: ${motivos.join('; ')}`
        : '; el motivo puede ser que no hubiera una clase en curso, que la clase no tuviera tiempo suficiente o que el QR de hoy ya estuviera gastado';
    avisos.push(
      `La meta del QR no se verificó en: ${sinQr.map((c) => c.nombre).join(', ')} (corrieron sin QR${porQue}): sus cifras no incluyen el QR.`,
    );
  }
  const capacidad = informes.estres?.capacidad;
  if (capacidad && capacidad.limitadaPorElArnes === true) {
    avisos.push(
      `La capacidad del estrés es «al menos ×${capacidad.ultimoEscalonQueCumple ?? '?'}»: el arnés (los topes de usuarios virtuales de k6) limitó el escalón siguiente, no el servidor. Subir los topes y repetir.`,
    );
  } else if (capacidad && (capacidad.primeroQueRompe ?? null) === null) {
    avisos.push(
      `La capacidad del estrés es «al menos ×${capacidad.ultimoEscalonQueCumple ?? '?'}»: ningún escalón rompió una meta, así que el servidor aguanta más de lo medido.`,
    );
  }
  return avisos;
}

/** El tamaño de los archivos guardados en un año (MB) con el perfil de archivos y los tamaños medios (bytes). */
export function archivosPorAnioMb(
  { tamanoFoto, tamanoComprobante, tamanoMultimedia },
  perfil = PERFIL_DE_ARCHIVOS_POR_MES,
) {
  const bytes =
    12 * (perfil.fotos * tamanoFoto + perfil.comprobantes * tamanoComprobante + perfil.multimedia * tamanoMultimedia);
  return bytes / (1024 * 1024);
}

/**
 * El dimensionamiento completo.
 * @param {{
 *   mixto: { peticiones: number, segundos: number },
 *   mixtoX3: { cpuMediaPct: number, segundos: number, peticiones: number },
 *   subidas: { rssMaximaMb: number },
 *   estres: { capacidad: number | null },
 *   pool: number,
 *   base: { tamano12MesesMb: number, crecimientoPorAnioMb: number },
 *   archivos: { tamanoFoto: number, tamanoComprobante: number, tamanoMultimedia: number },
 * }} entrada
 */
export function dimensionar(entrada) {
  const demanda = demandaPorSegundo(entrada.mixto);
  const minutosComprimidos = entrada.minutosDeLaHora ?? MINUTOS_DE_LA_HORA_COMPRIMIDA;
  // La hora real reparte lo mismo en 60 minutos: la demanda comprimida es `60 / minutosComprimidos` veces la real.
  const compresion = 60 / minutosComprimidos;
  const cpuMs = cpuPorPeticionMs(entrada.mixtoX3);
  const ramApi = entrada.subidas.rssMaximaMb * MARGEN_DE_MEMORIA;
  const ramPostgres = 256 + 0.25 * entrada.base.tamano12MesesMb;
  const discoBase = entrada.base.tamano12MesesMb * ANIOS_PREVISTOS * HOLGURA_DEL_DISCO;
  const archivosAnio = archivosPorAnioMb(entrada.archivos);
  const perfiles = {};
  for (const [nombre, margen] of Object.entries(MARGENES)) {
    const vcpu = vcpuDeLaApi({ demanda, cpuMs, margen });
    perfiles[nombre] = {
      margen,
      api: { vcpu, ramMb: ramComercial(ramApi + RAM_DEL_SISTEMA_MB) },
      postgres: {
        // Sin cifra de CPU de PostgreSQL medida por separado: la mitad de los de la API, al menos 1 (supuesto, a revisar en la 026c).
        vcpu: Math.max(1, Math.ceil(vcpu / 2)),
        ramMb: ramComercial(ramPostgres + RAM_DEL_SISTEMA_MB),
        discoGb: redondear(Math.max(1, discoBase / 1024), 1),
        conexiones: entrada.pool + CONEXIONES_EXTRA,
      },
      archivos: { discoGb: redondear(Math.max(1, (archivosAnio * ANIOS_PREVISTOS * HOLGURA_DEL_DISCO) / 1024), 1) },
      // Cuántas veces la demanda ×3 cabe en esos vCPU al 60 %: el margen real del perfil.
      margenReal: redondear((vcpu * USO_OBJETIVO_DEL_CPU) / (demanda * (cpuMs / 1000)), 1),
    };
  }
  const capacidad = entrada.estres.capacidad;
  const cumpleX5 = cumpleElMargenDeCapacidad(capacidad);
  // Si la capacidad del estrés no llega a 5 veces la demanda ×3 (×15 del perfil), el perfil recomendado no está respaldado por la medición: el perfil lo dice.
  perfiles.recomendado.validadoPorElEstres = cumpleX5;
  perfiles.recomendado.nota = cumpleX5
    ? null
    : `no validado por la medición: el estrés llegó a ${capacidad === null ? 'menos de ×1' : `×${capacidad} (${redondear(capacidad / FACTOR_DE_DEMANDA, 1)} veces la demanda ×${FACTOR_DE_DEMANDA})`} y se pide al menos ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil); con este margen se debe repetir el estrés en un equipo con más CPU`;
  return {
    demandaPorSegundo: redondear(demanda, 2),
    minutosDeLaHora: minutosComprimidos,
    demandaRealPorSegundo: redondear(demanda / compresion, 2),
    compresion,
    cpuPorPeticionMs: redondear(cpuMs, 2),
    ramApiMb: Math.round(ramApi),
    ramPostgresMb: Math.round(ramPostgres),
    base: entrada.base,
    archivosPorAnioMb: Math.round(archivosAnio),
    capacidadMedida: capacidad,
    capacidadSobreLaDemanda: capacidad === null ? null : redondear(capacidad / FACTOR_DE_DEMANDA, 1),
    cumpleX5,
    perfiles,
  };
}

/** La sección «Dimensionamiento» del informe final (Markdown). */
export function seccionDeDimensionamiento(resultado) {
  const fila = (celdas) => `| ${celdas.join(' | ')} |`;
  const { minimo, recomendado } = resultado.perfiles;
  const minutos = resultado.minutosDeLaHora ?? MINUTOS_DE_LA_HORA_COMPRIMIDA;
  const lineas = [
    '## Dimensionamiento',
    '',
    `Método (plan de la 026): la hora pico del perfil va **comprimida en ${minutos} minutos** en las corridas (es ${resultado.compresion ?? 60 / minutos} veces más intensa que una hora real), así que la demanda medida es una cota alta de la real y se da con las dos cifras. Demanda de la hora pico comprimida ×3 (ráfagas y crecimiento); CPU por petición medido en \`mixto-pico\` ×3; vCPU de la API = demanda × CPU por petición × margen ÷ 0,6 (uso objetivo del 60 %), con la demanda comprimida (conservador); RAM de la API = RSS máxima de \`subidas\` con 8 a la vez × 1,3 más 512 MB de sistema; PostgreSQL con pool + 5 conexiones, **vCPU de PostgreSQL = ceil(vCPU de la API ÷ 2), al menos 1 (supuesto: el CPU de PostgreSQL no se midió por separado; a revisar en la 026c)**, RAM = 256 MB + 25 % de la base tras 12 meses; disco = base a 12 meses × 3 años × 2; disco de archivos = lo medido por tipo de archivo en el almacén (foto, multimedia con su miniatura y comprobante) × el perfil mensual de P-3 × 3 años × 2. No elige proveedor (D-21).`,
    '',
    fila(['Dato', 'Valor']),
    fila(['---', '---']),
    fila([
      `Demanda de la hora pico comprimida en ${minutos} minutos, ×3`,
      `${resultado.demandaPorSegundo} peticiones por segundo`,
    ]),
    fila([
      'La misma demanda repartida en una hora real (60 minutos), ×3',
      `${resultado.demandaRealPorSegundo ?? '-'} peticiones por segundo (la comprimida ÷ ${resultado.compresion ?? 60 / minutos}: el margen que el servidor tiene de más al dimensionar con la comprimida)`,
    ]),
    fila(['CPU por petición', `${resultado.cpuPorPeticionMs} ms de un núcleo`]),
    fila(['Memoria máxima de la API (8 subidas a la vez ×1,3)', `${resultado.ramApiMb} MB`]),
    fila([
      'Base tras 12 meses',
      `${resultado.base.tamano12MesesMb} MB (crece ${resultado.base.crecimientoPorAnioMb} MB por año)${resultado.base.de ? `; tomado del informe de ${resultado.base.de}` : ''}`,
    ]),
    fila(['Archivos guardados por año (perfil P-3)', `${resultado.archivosPorAnioMb} MB`]),
    fila([
      'Capacidad medida en el estrés',
      resultado.capacidadMedida === null
        ? 'ningún escalón cumple todas las metas'
        : `×${resultado.capacidadMedida} del perfil (${resultado.capacidadSobreLaDemanda} veces la demanda ×3)`,
    ]),
    '',
    fila([
      'Perfil',
      'API (vCPU / RAM)',
      'PostgreSQL (vCPU / RAM / disco)',
      'Disco de archivos',
      'Margen sobre la demanda ×3',
    ]),
    fila(['---', '---', '---', '---', '---']),
    ...[
      ['Mínimo (margen ×2)', minimo],
      ['Recomendado (margen ×5)', recomendado],
    ].map(([nombre, p]) =>
      fila([
        nombre === 'Mínimo (margen ×2)' || recomendado.nota === null || recomendado.nota === undefined
          ? nombre
          : `${nombre}, no validado por el estrés`,
        `${p.api.vcpu} / ${p.api.ramMb} MB`,
        `${p.postgres.vcpu} / ${p.postgres.ramMb} MB / ${p.postgres.discoGb} GB (${p.postgres.conexiones} conexiones)`,
        `${p.archivos.discoGb} GB`,
        `×${p.margenReal}`,
      ]),
    ),
    '',
    resultado.cumpleX5
      ? `La capacidad medida en el estrés (×${resultado.capacidadMedida} del perfil) es ${resultado.capacidadSobreLaDemanda} veces la demanda ×${FACTOR_DE_DEMANDA}, al menos las ${MARGEN_MINIMO_DE_CAPACIDAD} veces que pide el plan (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil): el perfil recomendado está respaldado por la medición.`
      : `La capacidad medida en el estrés no llega a ${MARGEN_MINIMO_DE_CAPACIDAD} veces la demanda ×${FACTOR_DE_DEMANDA} (×${CAPACIDAD_MINIMA_DEL_ESTRES} del perfil): el perfil recomendado queda **${recomendado.nota ?? 'no validado por la medición'}**; debe tener más CPU que el equipo de la medición.`,
    '',
  ];
  return lineas.join('\n');
}
