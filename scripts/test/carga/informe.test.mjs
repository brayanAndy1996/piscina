// Pruebas del informe de la carga (spec 026, criterios 26 a 28, 52 y 54): metas y veredictos, hallazgos, código de salida y que el informe no
// lleve datos prohibidos.
import { describe, expect, it } from 'vitest';
import {
  armarInforme,
  codigoDeSalida,
  comandoParaReproducir,
  datosProhibidos,
  factorDeCompresion,
  filasDeFranja,
  hallazgosDe,
  leerJsonl,
  resumirK6,
  resumirPostgres,
  resumirProceso,
} from '../../carga/lib/informe.mjs';

const metas = {
  tipos: { qr: { p95: 300, p99: 1000 }, lectura: { p95: 500, p99: 1500 } },
  errores: { tasaDeInesperadosMaxima: 0.001, respuestas5xxMaximas: 0, cruceDeAcademiasMaximo: 0, deadlocksMaximos: 0 },
  recursos: { retrasoDelEventLoopP99Ms: 100, rssMb: 512, rssMbConSubidas: 1024 },
};

function metricaDeTipo(tipo, { n = 100, p95 = 50, p99 = 90, inesperados = 0 } = {}) {
  return {
    [`http_req_duration{tipo:${tipo}}`]: {
      tipo: 'trend',
      valores: { count: n, med: 20, 'p(90)': 40, 'p(95)': p95, 'p(99)': p99, max: p99 + 10, avg: 25, min: 5 },
      umbrales: {},
    },
    [`http_req_failed{tipo:${tipo}}`]: { tipo: 'rate', valores: { rate: inesperados }, umbrales: {} },
  };
}

function resumenDeK6(extra = {}, escenario = 'qr-nominal') {
  return {
    version: 1,
    escenario,
    duracionMs: 60_000,
    metricas: {
      ...metricaDeTipo('qr'),
      cruce_academia: { tipo: 'counter', valores: { count: 0 }, umbrales: {} },
      respuestas_5xx: { tipo: 'counter', valores: { count: 0 }, umbrales: {} },
      rechazos_429: { tipo: 'counter', valores: { count: 0 }, umbrales: {} },
      checks: { tipo: 'rate', valores: { rate: 1, passes: 100, fails: 0 }, umbrales: {} },
      'respuestas_por_codigo{codigo:201}': { tipo: 'counter', valores: { count: 100 }, umbrales: {} },
      'respuestas_por_codigo{codigo:409}': { tipo: 'counter', valores: { count: 0 }, umbrales: {} },
      'creados{academia:carga-1}': { tipo: 'counter', valores: { count: 100 }, umbrales: {} },
      ...extra,
    },
  };
}

const parametros = {
  escenario: 'qr-nominal',
  inicio: '2026-12-11T15:05:00.000Z',
  semilla: 2026,
  academias: 5,
  alumnos: 2000,
  mesesDeHistoria: 12,
  pool: 10,
  hilos: null,
  multiplicador: 1,
  entorno: {
    sistema: 'Linux 6',
    arquitectura: 'x64',
    modeloDeCpu: 'Procesador de prueba',
    nucleos: 4,
    ramMb: 16000,
    node: 'v22.0.0',
    postgres: '16.4',
    k6: '1.8.3',
    commit: 'abc1234',
  },
};

function entrada(k6, extra = {}) {
  return { parametros, k6: resumirK6(k6, metas), proceso: null, postgres: null, verificacion: null, metas, ...extra };
}

describe('resumirK6: metas y veredictos por tipo', () => {
  it('cumple cuando p95, p99 y la tasa de inesperados están dentro de la meta', () => {
    const r = resumirK6(resumenDeK6(), metas);
    expect(r.tipos).toHaveLength(1);
    expect(r.tipos[0]).toMatchObject({ tipo: 'qr', peticiones: 100, cumple: true, metaP95: 300, metaP99: 1000 });
    expect(r.tipos[0].porSegundo).toBeCloseTo(100 / 60, 1);
  });

  it('no cumple si el p95 pasa la meta, si el p99 la pasa o si hay más de 0,1 % de inesperados', () => {
    expect(resumirK6(resumenDeK6(metricaDeTipo('qr', { p95: 301 })), metas).tipos[0].cumple).toBe(false);
    expect(resumirK6(resumenDeK6(metricaDeTipo('qr', { p99: 1001 })), metas).tipos[0].cumple).toBe(false);
    expect(resumirK6(resumenDeK6(metricaDeTipo('qr', { inesperados: 0.002 })), metas).tipos[0].cumple).toBe(false);
  });

  it('cumple justo en el borde de la meta (≤)', () => {
    expect(
      resumirK6(resumenDeK6(metricaDeTipo('qr', { p95: 300, p99: 1000, inesperados: 0.001 })), metas).tipos[0].cumple,
    ).toBe(true);
  });

  it('no inventa tipos sin peticiones y reúne los códigos y lo creado por academia', () => {
    const r = resumirK6(resumenDeK6(metricaDeTipo('lectura', { n: 0 })), metas);
    expect(r.tipos.map((t) => t.tipo)).toEqual(['qr']);
    expect(r.codigos).toEqual({ 201: 100 });
    expect(r.creados).toEqual({ 'carga-1': 100 });
  });
});

describe('hallazgos y código de salida (criterios 28 y 52)', () => {
  it('sin incumplimientos: ningún hallazgo y código 0', () => {
    const informe = armarInforme(entrada(resumenDeK6()));
    expect(informe.hallazgos).toEqual([]);
    expect(informe.codigo).toBe(0);
    expect(informe.json.veredicto).toBe('cumple');
  });

  it('una meta incumplida da un hallazgo con escenario, cifra, meta, gravedad y cómo reproducirlo, y código 1', () => {
    const informe = armarInforme(entrada(resumenDeK6(metricaDeTipo('qr', { p95: 400, p99: 900 }))));
    expect(informe.codigo).toBe(1);
    expect(informe.hallazgos).toHaveLength(1);
    const [h] = informe.hallazgos;
    expect(h).toMatchObject({ id: 'H-1', gravedad: 'media' });
    expect(h.medido).toContain('400');
    expect(h.meta).toContain('300');
    expect(h.reproducir).toContain('qr-nominal');
    expect(h.reproducir).toContain('--semilla 2026');
  });

  it('una latencia de más del doble de la meta es de gravedad alta', () => {
    const [h] = hallazgosDe({ ...entrada(resumenDeK6(metricaDeTipo('qr', { p95: 700 }))), verificacion: null });
    expect(h.gravedad).toBe('alta');
  });

  it('un cruce entre academias es crítico, un 5xx alto, y los dos cuentan para el código', () => {
    const k6 = resumenDeK6({
      cruce_academia: { tipo: 'counter', valores: { count: 1 }, umbrales: {} },
      respuestas_5xx: { tipo: 'counter', valores: { count: 2 }, umbrales: {} },
    });
    const informe = armarInforme(entrada(k6));
    expect(informe.hallazgos.map((h) => h.gravedad)).toEqual(['crítica', 'alta']);
    expect(informe.hallazgos[0].id).toBeDefined();
    expect(informe.codigo).toBe(1);
  });

  it('los deadlocks y una verificación posterior con diferencias son hallazgos altos', () => {
    const postgres = resumirPostgres([
      {
        tipo: 'muestra',
        t: 1,
        conexiones: {},
        total: 1,
        bloqueosEnEspera: 0,
        deadlocks: 0,
        xactCommit: 1,
        xactRollback: 0,
      },
      {
        tipo: 'muestra',
        t: 2,
        conexiones: {},
        total: 1,
        bloqueosEnEspera: 0,
        deadlocks: 2,
        xactCommit: 5,
        xactRollback: 0,
      },
    ]);
    const informe = armarInforme(
      entrada(resumenDeK6(), { postgres, verificacion: { problemas: ['carga-1: 3 de más'], academias: {} } }),
    );
    expect(informe.hallazgos.map((h) => h.titulo)).toEqual(
      expect.arrayContaining(['Deadlocks en PostgreSQL', 'Las escrituras de k6 no coinciden con la base']),
    );
    expect(informe.codigo).toBe(1);
  });

  it('los recursos orientativos (event loop, RSS) son hallazgos pero no cambian el código de salida', () => {
    const proceso = resumirProceso([
      {
        t: 1,
        cpuUsuario: 10,
        cpuSistema: 5,
        rss: 600 * 1024 * 1024,
        heapUsed: 1,
        external: 1,
        arrayBuffers: 1,
        retrasoP50: 1,
        retrasoP99: 150,
        retrasoMax: 200,
      },
    ]);
    const informe = armarInforme(entrada(resumenDeK6(), { proceso }));
    expect(informe.hallazgos).toHaveLength(2);
    expect(informe.codigo).toBe(0);
    expect(codigoDeSalida(informe.hallazgos)).toBe(0);
  });

  it('el comando para reproducir lleva escenario, semilla y parámetros, sin la base ni rutas', () => {
    const comando = comandoParaReproducir({ ...parametros, pool: 20, hilos: 8 });
    expect(comando).toContain('npm run carga:correr -- qr-nominal');
    expect(comando).toContain('--pool 20');
    expect(comando).toContain('--hilos 8');
    expect(comando).toContain('<base de carga>');
  });
});

describe('resumirProceso y resumirPostgres', () => {
  it('suman usuario y sistema, toman máximos y recortan a la ventana de k6', () => {
    const lineas = [
      {
        t: 1000,
        cpuUsuario: 90,
        cpuSistema: 10,
        rss: 100 * 1024 * 1024,
        heapUsed: 1,
        external: 1,
        arrayBuffers: 1,
        retrasoP50: 1,
        retrasoP99: 2,
        retrasoMax: 3,
      },
      {
        t: 2000,
        cpuUsuario: 20,
        cpuSistema: 10,
        rss: 200 * 1024 * 1024,
        heapUsed: 1,
        external: 1,
        arrayBuffers: 1,
        retrasoP50: 1,
        retrasoP99: 5,
        retrasoMax: 9,
      },
      {
        t: 3000,
        cpuUsuario: 10,
        cpuSistema: 0,
        rss: 150 * 1024 * 1024,
        heapUsed: 1,
        external: 1,
        arrayBuffers: 1,
        retrasoP50: 1,
        retrasoP99: 4,
        retrasoMax: 6,
      },
    ];
    const todo = resumirProceso(lineas);
    expect(todo.cpuMaximaPct).toBe(100);
    expect(todo.rssMaximaMb).toBe(200);
    const recortado = resumirProceso(lineas, { desde: 1500, hasta: 3500 });
    expect(recortado.cpuMaximaPct).toBe(30);
    expect(recortado.cpuMediaPct).toBe(20);
    expect(recortado.retrasoP99MaximoMs).toBe(5);
    expect(resumirProceso([])).toBeNull();
  });

  it('cuenta las conexiones por estado, los deadlocks como diferencia y el tamaño de la base', () => {
    const lineas = [
      { tipo: 'capacidades', veEstados: true, estadisticasDeConsultas: false },
      { tipo: 'tamano', momento: 'inicio', bytes: 10 * 1024 * 1024 },
      {
        tipo: 'muestra',
        t: 1,
        conexiones: { app: { active: 2, idle: 3 } },
        total: 5,
        bloqueosEnEspera: 0,
        deadlocks: 1,
        xactCommit: 10,
        xactRollback: 1,
      },
      {
        tipo: 'muestra',
        t: 2,
        conexiones: { app: { 'idle in transaction': 1, idle: 6 } },
        total: 7,
        bloqueosEnEspera: 2,
        deadlocks: 1,
        xactCommit: 30,
        xactRollback: 2,
      },
      { tipo: 'tamano', momento: 'fin', bytes: 12 * 1024 * 1024 },
      { tipo: 'consultas', disponible: false, top: [] },
    ];
    const r = resumirPostgres(lineas);
    expect(r.conexionesMaximas).toBe(7);
    expect(r.conexionesMaximasPorEstado).toMatchObject({ active: 2, idle: 6, 'idle in transaction': 1 });
    expect(r.bloqueosEnEsperaMaximos).toBe(2);
    expect(r.deadlocks).toBe(0);
    expect(r.transaccionesConfirmadas).toBe(20);
    expect(r.tamanoInicialMb).toBe(10);
    expect(r.tamanoFinalMb).toBe(12);
    expect(r.veElEstadoDeLasConexiones).toBe(true);
    expect(r.estadisticasDeConsultas).toBe(false);
  });

  it('ignora las líneas cortadas del final de un archivo JSON por línea', () => {
    expect(leerJsonl('{"a":1}\n{"a":2}\n{"a":')).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe('el informe no lleva datos prohibidos (criterio 27)', () => {
  it('un informe completo y normal no tiene nada prohibido', () => {
    const informe = armarInforme(entrada(resumenDeK6(metricaDeTipo('qr', { p95: 400 }))));
    expect(
      datosProhibidos(informe.markdown, { nombreDelEquipo: 'equipo-de-prueba', usuario: 'usuario-de-prueba' }),
    ).toEqual([]);
    expect(
      datosProhibidos(JSON.stringify(informe.json), {
        nombreDelEquipo: 'equipo-de-prueba',
        usuario: 'usuario-de-prueba',
      }),
    ).toEqual([]);
  });

  it.each([
    ['una URL', 'ver https://ejemplo.com/ruta', 'url'],
    ['una IP', 'desde 127.0.1.15 se pidió', 'ip'],
    ['un DNI', 'el alumno 47811902 entró', 'dni'],
    ['un token', 'AQ1:abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP', 'token'],
    ['una ruta absoluta de Linux', 'en /home/alguien/proyecto/resultados', 'ruta absoluta'],
    ['una ruta absoluta de Windows', 'en C:\\Users\\alguien\\proyecto', 'ruta absoluta'],
  ])('detecta %s', (_nombre, texto, esperado) => {
    expect(datosProhibidos(texto)).toContain(esperado);
  });

  it('detecta el nombre del equipo y el del usuario, sin distinguir mayúsculas y sin partir palabras', () => {
    expect(datosProhibidos('corrido en MiEquipo-01', { nombreDelEquipo: 'miequipo-01' })).toContain(
      'nombre del equipo o del usuario',
    );
    expect(datosProhibidos('usuario: maria', { usuario: 'maria' })).toContain('nombre del equipo o del usuario');
    expect(datosProhibidos('mariana', { usuario: 'maria' })).toEqual([]);
  });

  it('no confunde cifras normales con un DNI, una IP o una versión', () => {
    expect(datosProhibidos('Node v22.23.5, PostgreSQL 16.4, k6 1.8.3, 12345678.5 ms, 1,234,567 filas')).toEqual([]);
  });
});

describe('la franja disponible en el informe (una corrida comprimida no se lee como nominal)', () => {
  it('calcula el factor como k6/qr.js: nominal sobre 30 minutos y pico sobre 10, con 3 de margen', () => {
    expect(factorDeCompresion('qr-nominal', 40)).toBe(1);
    expect(factorDeCompresion('qr-nominal', 33)).toBe(1);
    expect(factorDeCompresion('qr-nominal', 18)).toBe(0.5);
    expect(factorDeCompresion('qr-nominal', 4)).toBeCloseTo(5 / 30);
    expect(factorDeCompresion('qr-pico', 20)).toBe(1);
    expect(factorDeCompresion('qr-pico', 8)).toBe(0.5);
    expect(factorDeCompresion('qr-pico', 3)).toBe(0.2);
  });

  it('no aplica a los demás escenarios ni sin el dato', () => {
    expect(factorDeCompresion('salud', 20)).toBeNull();
    expect(factorDeCompresion('qr-spike', 20)).toBeNull();
    expect(factorDeCompresion('qr-nominal', undefined)).toBeNull();
    expect(factorDeCompresion('qr-nominal', null)).toBeNull();
  });

  it('la tabla de entorno muestra los minutos y avisa si la corrida está comprimida', () => {
    const comprimida = armarInforme(
      entrada(resumenDeK6(), { parametros: { ...parametros, minutosDisponibles: 18 } }),
    ).markdown;
    expect(comprimida).toContain('Minutos disponibles de la franja | 18 min');
    expect(comprimida).toContain('comprimida a 50 %');
    const nominal = armarInforme(
      entrada(resumenDeK6(), { parametros: { ...parametros, minutosDisponibles: 40 } }),
    ).markdown;
    expect(nominal).toContain('Minutos disponibles de la franja | 40 min');
    expect(nominal).toContain('ninguna (duración nominal)');
  });

  it('en un escenario sin franja no agrega filas', () => {
    expect(filasDeFranja({ ...parametros, escenario: 'salud', minutosDisponibles: 30 })).toEqual([]);
  });
});
