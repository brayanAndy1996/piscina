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
 * Demanda de la hora pico: las peticiones por segundo de `mixto-pico` ×1 (la hora pico comprimida en 10 minutos, así que ya es una cota alta de la real),
 * por el factor de ráfagas y crecimiento.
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
  return {
    demandaPorSegundo: redondear(demanda, 2),
    cpuPorPeticionMs: redondear(cpuMs, 2),
    ramApiMb: Math.round(ramApi),
    ramPostgresMb: Math.round(ramPostgres),
    base: entrada.base,
    archivosPorAnioMb: Math.round(archivosAnio),
    capacidadMedida: capacidad,
    capacidadSobreLaDemanda: capacidad === null ? null : redondear(capacidad / FACTOR_DE_DEMANDA, 1),
    cumpleX5: capacidad !== null && capacidad >= 5,
    perfiles,
  };
}

/** La sección «Dimensionamiento» del informe final (Markdown). */
export function seccionDeDimensionamiento(resultado) {
  const fila = (celdas) => `| ${celdas.join(' | ')} |`;
  const { minimo, recomendado } = resultado.perfiles;
  const lineas = [
    '## Dimensionamiento',
    '',
    'Método (plan de la 026): demanda de la hora pico del perfil ×3, CPU por petición medido en `mixto-pico` ×3, vCPU = demanda × CPU por petición × margen ÷ 0,6 (uso objetivo del 60 %), RAM = RSS máxima de `subidas` con 8 a la vez × 1,3 más 512 MB de sistema, PostgreSQL con pool + 5 conexiones, RAM = 256 MB + 25 % de la base tras 12 meses y disco = base a 12 meses × 3 años × 2. No elige proveedor (D-21).',
    '',
    fila(['Dato', 'Valor']),
    fila(['---', '---']),
    fila(['Demanda de la hora pico del perfil ×3', `${resultado.demandaPorSegundo} peticiones por segundo`]),
    fila(['CPU por petición', `${resultado.cpuPorPeticionMs} ms de un núcleo`]),
    fila(['Memoria máxima de la API (8 subidas a la vez ×1,3)', `${resultado.ramApiMb} MB`]),
    fila([
      'Base tras 12 meses',
      `${resultado.base.tamano12MesesMb} MB (crece ${resultado.base.crecimientoPorAnioMb} MB por año)`,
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
        nombre,
        `${p.api.vcpu} / ${p.api.ramMb} MB`,
        `${p.postgres.vcpu} / ${p.postgres.ramMb} MB / ${p.postgres.discoGb} GB (${p.postgres.conexiones} conexiones)`,
        `${p.archivos.discoGb} GB`,
        `×${p.margenReal}`,
      ]),
    ),
    '',
    resultado.cumpleX5
      ? 'La capacidad medida en el estrés llega al menos a ×5 del perfil.'
      : 'La capacidad medida en el estrés no llega a ×5 del perfil: el servidor recomendado debe tener más CPU que el equipo de la medición.',
    '',
  ];
  return lineas.join('\n');
}
