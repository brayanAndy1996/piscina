// Pruebas de lo que el informe agregó en la 026b (spec 026, criterios 36, 37, 44, 46, 47 y 52): contadores, capacidad del estrés, subidas en paralelo, IP
// compartida, tareas programadas y los comandos para repetir.
import { describe, expect, it } from 'vitest';
import { contadoresDeK6 } from '../../carga/correr.mjs';
import {
  armarInforme,
  armarInformeDeTareas,
  comandoParaReproducir,
  crecimientoEnElTiempo,
  datosProhibidos,
  filasDeLaCorrida,
  hallazgosDe,
  resumirK6,
} from '../../carga/lib/informe.mjs';

const metas = {
  tipos: { qr: { p95: 300, p99: 1000 }, lectura: { p95: 500, p99: 1500 }, ingreso: { p95: 1000, p99: 2000 } },
  errores: { tasaDeInesperadosMaxima: 0.001, respuestas5xxMaximas: 0, cruceDeAcademiasMaximo: 0, deadlocksMaximos: 0 },
  recursos: { retrasoDelEventLoopP99Ms: 100, rssMb: 512, rssMbConSubidas: 1024 },
};

const trend = (n, p95, p99) => ({
  tipo: 'trend',
  valores: { count: n, med: 10, 'p(90)': 20, 'p(95)': p95, 'p(99)': p99, max: p99 + 5, avg: 12, min: 1 },
  umbrales: {},
});
const contador = (n) => ({ tipo: 'counter', valores: { count: n, rate: 1 }, umbrales: {} });
const tasa = (r) => ({ tipo: 'rate', valores: { rate: r }, umbrales: {} });

function resumen(metricas) {
  return { version: 1, escenario: 'x', duracionMs: 60_000, metricas };
}

const parametrosBase = {
  escenario: 'mixto-pico',
  semilla: 2026,
  academias: 5,
  alumnos: 600,
  mesesDeHistoria: 2,
  pool: 10,
};

describe('resumirK6: lo nuevo de la 026b', () => {
  it('suma los contadores por academia y no cuenta los de siempre', () => {
    const k6 = resumirK6(
      resumen({
        'pagos_efectivo{academia:carga-1}': contador(3),
        'pagos_efectivo{academia:carga-2}': contador(4),
        'creados{academia:carga-1}': contador(9),
        respuestas_5xx: contador(0),
      }),
      metas,
    );
    expect(k6.contadores).toEqual({ pagos_efectivo: 7 });
  });

  it('arma los escalones del estrés y da la capacidad: el último que cumple, con todos los anteriores cumpliendo', () => {
    const k6 = resumirK6(
      resumen({
        'http_req_duration{tipo:lectura,escalon:x1}': trend(50, 100, 200),
        'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
        'http_req_duration{tipo:lectura,escalon:x3}': trend(50, 400, 900),
        'http_req_failed{tipo:lectura,escalon:x3}': tasa(0),
        'http_req_duration{tipo:lectura,escalon:x5}': trend(50, 900, 2000),
        'http_req_failed{tipo:lectura,escalon:x5}': tasa(0),
        'http_req_duration{tipo:lectura,escalon:x10}': trend(50, 100, 200),
        'http_req_failed{tipo:lectura,escalon:x10}': tasa(0),
      }),
      metas,
    );
    expect(k6.escalones.map((e) => [e.multiplicador, e.cumple])).toEqual([
      [1, true],
      [3, true],
      [5, false],
      [10, true],
    ]);
    expect(k6.capacidad).toBe(3);
    expect(k6.primeroQueRompe).toBe(5);
  });

  it('si ni el primer escalón cumple, no hay capacidad', () => {
    const k6 = resumirK6(
      resumen({
        'http_req_duration{tipo:lectura,escalon:x1}': trend(50, 900, 2000),
        'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
      }),
      metas,
    );
    expect(k6.capacidad).toBeNull();
    expect(k6.primeroQueRompe).toBe(1);
  });

  it('lee los tramos de las subidas y las respuestas de misma-ip', () => {
    const k6 = resumirK6(
      resumen({
        'http_req_duration{tipo:subida,vus:8,imagen:foto-celular}': trend(40, 700, 900),
        'http_req_duration{tipo:ingreso,vus:0,imagen:ninguna}': trend(10, 40, 50),
        'misma_ip_respuestas{fase:1,codigo:200}': contador(10),
        'misma_ip_respuestas{fase:1,codigo:429}': contador(20),
        'misma_ip_respuestas{fase:2,codigo:429}': contador(0),
      }),
      metas,
    );
    expect(k6.tramos.map((t) => [t.vus, t.imagen, t.tipo])).toEqual([
      [0, 'ninguna', 'ingreso'],
      [8, 'foto-celular', 'subida'],
    ]);
    expect(k6.mismaIp).toEqual({ 1: { 200: 10, 429: 20 } });
  });
});

describe('hallazgos de la 026b', () => {
  const k6Vacio = {
    tipos: [],
    cruceAcademia: 0,
    respuestas5xx: 0,
    rechazos429: 0,
    escalones: [],
    capacidad: null,
    primeroQueRompe: null,
    tramos: [],
    mismaIp: {},
  };
  const entrada = (k6, parametros = parametrosBase) => ({
    k6: { ...k6Vacio, ...k6 },
    proceso: null,
    postgres: null,
    verificacion: null,
    metas,
    parametros,
  });

  it('misma-ip muestra el límite como hallazgo de uso, sin tocar el código de salida', () => {
    const hallazgos = hallazgosDe(
      entrada(
        {
          rechazos429: 54,
          mismaIp: {
            1: { 200: 10, 429: 20 },
            2: { 200: 10, 429: 20 },
            3: { 400: 10, 429: 4 },
            4: { 200: 60, 429: 10 },
          },
        },
        { ...parametrosBase, escenario: 'misma-ip' },
      ),
    );
    expect(hallazgos).toHaveLength(1);
    expect(hallazgos[0].titulo).toContain('hallazgo de uso');
    expect(hallazgos[0].medido).toContain('pasan 10 de 30');
    expect(hallazgos[0].cuentaParaElCodigo).toBe(false);
  });

  it('el estrés no da hallazgos de latencia ni de 5xx, pero sí si la capacidad no llega a ×5', () => {
    const peticion = {
      tipo: 'lectura',
      cumpleP95: false,
      cumpleP99: false,
      cumpleErrores: false,
      p95: 900,
      p99: 2000,
      metaP95: 500,
      metaP99: 1500,
      tasaDeInesperados: 0.5,
    };
    const hallazgos = hallazgosDe(
      entrada(
        { tipos: [peticion], respuestas5xx: 12, escalones: [{ multiplicador: 1 }], capacidad: 3, primeroQueRompe: 5 },
        { ...parametrosBase, escenario: 'estres' },
      ),
    );
    expect(hallazgos.map((h) => h.titulo)).toEqual(['Capacidad por debajo de ×5 del perfil']);
    const bien = hallazgosDe(
      entrada(
        { escalones: [{ multiplicador: 1 }], capacidad: 20, primeroQueRompe: 40 },
        { ...parametrosBase, escenario: 'estres' },
      ),
    );
    expect(bien).toEqual([]);
  });

  it('subidas: marca si el ingreso con 8 subidas pasa de 2 veces su p99 sin subidas', () => {
    const tramos = [
      { tipo: 'ingreso', vus: 0, imagen: 'ninguna', p99: 40 },
      { tipo: 'ingreso', vus: 8, imagen: 'foto-peor-caso', p99: 300 },
    ];
    expect(hallazgosDe(entrada({ tramos }, { ...parametrosBase, escenario: 'subidas' })).map((h) => h.titulo)).toEqual([
      'Las subidas en paralelo frenan el ingreso',
    ]);
    tramos[1].p99 = 70;
    expect(hallazgosDe(entrada({ tramos }, { ...parametrosBase, escenario: 'subidas' }))).toEqual([]);
  });
});

describe('el informe completo con lo nuevo', () => {
  it('muestra los contadores, la capacidad y las subidas, y no lleva datos prohibidos', () => {
    const k6 = resumirK6(
      resumen({
        'pagos_efectivo{academia:carga-1}': contador(3),
        'http_req_duration{tipo:lectura}': trend(100, 50, 90),
        'http_req_duration{tipo:lectura,escalon:x1}': trend(50, 100, 200),
        'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
        'http_req_duration{tipo:subida,vus:4,imagen:captura-yape}': trend(40, 200, 300),
      }),
      metas,
    );
    const informe = armarInforme({
      parametros: { ...parametrosBase, escenario: 'estres', minutos: 2, qr: false },
      k6,
      proceso: {
        cpuMediaPct: 5,
        cpuMaximaPct: 20,
        rssMaximaMb: 300,
        heapMaximoMb: 100,
        retrasoP99MaximoMs: 5,
        retrasoP50MedioMs: 1,
      },
      postgres: null,
      verificacion: {
        problemas: [],
        academias: {},
        comprobaciones: [{ academia: 'carga-1', concepto: 'pagos en efectivo', enLaBase: 3, segunK6: 3 }],
      },
      metas,
    });
    expect(informe.markdown).toContain('## Lo que hizo la corrida');
    expect(informe.markdown).toContain('## Capacidad (estrés)');
    expect(informe.markdown).toContain('**×1**');
    expect(informe.markdown).toContain('## Subidas en paralelo');
    expect(informe.markdown).toContain('| carga-1 | pagos en efectivo | 3 | 3 |');
    expect(informe.markdown).toContain('Minutos de cada escalón');
    expect(informe.markdown).toContain('no había una clase en curso');
    expect(datosProhibidos(informe.markdown)).toEqual([]);
    expect(informe.json.capacidad.ultimoEscalonQueCumple).toBe(1);
  });
});

describe('filasDeLaCorrida y comandoParaReproducir', () => {
  it('el QR solo se anota en los escenarios que lo tienen opcional', () => {
    expect(filasDeLaCorrida({ escenario: 'qr-pico', qr: true })).toEqual([]);
    expect(filasDeLaCorrida({ escenario: 'subidas', qr: true, minutos: 24 }).map((f) => f[0])).toEqual([
      'Minutos de la corrida',
      'Goteo de QR',
    ]);
    expect(filasDeLaCorrida({ escenario: 'misma-ip', qr: false, minutos: 3 })).toEqual([]);
  });

  it('el comando lleva --minutos y --mes-anterior-abierto', () => {
    const comando = comandoParaReproducir({ escenario: 'tareas', semilla: 1, minutos: 5, mesAnteriorAbierto: true });
    expect(comando).toContain('--minutos 5');
    expect(comando).toContain('--mes-anterior-abierto');
  });
});

describe('armarInformeDeTareas', () => {
  const tareas = (ms, errores = 0) => ({
    ahora: '2027-01-01T05:05:00.000Z',
    limiteMs: 15_000,
    metaMs: 7500,
    tareas: [
      {
        tarea: 'faltas',
        totalMs: 900,
        errores: 0,
        mensajesDeError: [],
        academias: [{ academia: 'carga-1', alumnos: 700, ms: 400, resultado: { cantidad: 12 } }],
      },
      {
        tarea: 'cierre-de-mes',
        totalMs: ms + 100,
        errores,
        mensajesDeError: errores > 0 ? ['No se pudo hacer el cierre de mes de una academia'] : [],
        academias: [{ academia: 'carga-1', alumnos: 700, ms, resultado: { alumnosAfectados: 600 } }],
      },
    ],
  });
  const parametros = {
    escenario: 'tareas',
    semilla: 2026,
    academias: 5,
    alumnos: 2000,
    mesesDeHistoria: 12,
    pool: 10,
    inicio: '2026-12-11T06:00:00.000Z',
  };

  it('cumple si ninguna academia llega a la mitad del límite y no hay errores', () => {
    const informe = armarInformeDeTareas({ parametros, tareas: tareas(2000) });
    expect(informe.codigo).toBe(0);
    expect(informe.markdown).toContain('## Duración por tarea');
    expect(informe.markdown).toContain('| cierre-de-mes | 2100 | carga-1 | 700 | 2000 | 0 | cumple |');
    expect(datosProhibidos(informe.markdown)).toEqual([]);
  });

  it('una academia a la mitad del límite o más es un hallazgo; al límite, crítico', () => {
    const lenta = armarInformeDeTareas({ parametros, tareas: tareas(8000) });
    expect(lenta.codigo).toBe(1);
    expect(lenta.hallazgos[0].gravedad).toBe('alta');
    const alLimite = armarInformeDeTareas({ parametros, tareas: tareas(15_000) });
    expect(alLimite.hallazgos[0].gravedad).toBe('crítica');
  });

  it('un error en una tarea es un hallazgo alto', () => {
    const informe = armarInformeDeTareas({ parametros, tareas: tareas(1000, 1) });
    expect(informe.codigo).toBe(1);
    expect(informe.hallazgos[0].titulo).toContain('dejó errores');
  });
});

describe('contadoresDeK6', () => {
  it('separa las asistencias creadas de los contadores de cobros e inscripciones', () => {
    const r = contadoresDeK6(
      resumen({
        'creados{academia:carga-1}': contador(5),
        'pagos_efectivo{academia:carga-1}': contador(2),
        'pagos_efectivo{academia:carga-2}': contador(3),
        otra_cosa: contador(9),
      }),
    );
    expect(r.creados).toEqual({ 'carga-1': 5 });
    expect(r.contadores).toEqual({ pagos_efectivo: { 'carga-1': 2, 'carga-2': 3 } });
  });
});

describe('crecimientoEnElTiempo (resistencia)', () => {
  const MB = 1024 * 1024;
  const minuto = 60_000;
  const serie = (rssPorMinuto) => rssPorMinuto.map((mb, i) => ({ t: i * minuto + 1000, rss: mb * MB }));
  const conexiones = (porMinuto) => porMinuto.map((total, i) => ({ t: i * minuto + 1000, total }));

  it('compara los últimos 5 minutos con los minutos 5 a 10 en una corrida larga', () => {
    const rss = serie([
      300, 300, 300, 300, 300, 400, 400, 400, 400, 400, 410, 410, 410, 410, 420, 480, 480, 480, 480, 480,
    ]);
    const r = crecimientoEnElTiempo({
      procesos: rss,
      postgres: conexiones(new Array(20).fill(8)),
      desde: 0,
      hasta: 20 * minuto,
    });
    expect(r.tramos).toContain('minutos 5 a 10');
    expect(r.rssBaseMb).toBe(400);
    expect(r.rssFinalMb).toBe(480);
    expect(r.factorDeRss).toBeCloseTo(1.2, 2);
    expect(r.conexionesBase).toBe(8);
    expect(r.conexionesFinales).toBe(8);
  });

  it('en una corrida de menos de 10 minutos compara el último tercio con el segundo', () => {
    const r = crecimientoEnElTiempo({
      procesos: serie([300, 300, 300, 400, 400, 400, 500, 500, 500]),
      postgres: conexiones([5, 5, 5, 5, 5, 5, 9, 9, 9]),
      desde: 0,
      hasta: 9 * minuto,
    });
    expect(r.tramos).toContain('tercio');
    expect(r.factorDeRss).toBeCloseTo(1.25, 2);
    expect(r.conexionesFinales).toBe(9);
  });

  it('un crecimiento de más de 1,2 es un hallazgo alto y el de las conexiones, uno medio', () => {
    const crecimiento = {
      tramos: 'x',
      rssBaseMb: 400,
      rssFinalMb: 500,
      factorDeRss: 1.25,
      conexionesBase: 5,
      conexionesFinales: 9,
    };
    const hallazgos = hallazgosDe({
      k6: { tipos: [], cruceAcademia: 0, respuestas5xx: 0, rechazos429: 0 },
      proceso: null,
      postgres: null,
      verificacion: null,
      metas,
      parametros: { ...parametrosBase, escenario: 'resistencia' },
      crecimiento,
    });
    expect(hallazgos.map((h) => h.gravedad)).toEqual(['alta', 'media']);
    const bien = hallazgosDe({
      k6: { tipos: [], cruceAcademia: 0, respuestas5xx: 0, rechazos429: 0 },
      proceso: null,
      postgres: null,
      verificacion: null,
      metas,
      parametros: { ...parametrosBase, escenario: 'resistencia' },
      crecimiento: { ...crecimiento, factorDeRss: 1.1, conexionesFinales: 5 },
    });
    expect(bien).toEqual([]);
  });
});
