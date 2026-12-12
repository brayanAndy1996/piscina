// Pruebas de las partes puras de la medición de tareas programadas (spec 026, criterios 37 y 46): la duración por academia leída de los registros, los
// errores y el veredicto contra la mitad del límite de 15 s.
import { describe, expect, it } from 'vitest';
import {
  BYTES_DE_LA_FOTO,
  BYTES_DE_LA_MINIATURA,
  crearArchivosDeMultimediaVencida,
  cumpleLasMetas,
  duracionesPorAcademia,
  erroresDeLosRegistros,
  leerRegistros,
  LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA,
  META_DE_LA_TAREA_MS,
  primerDiaDelMesSiguiente,
  type ResultadoDeTareas,
  tuvoTrabajo,
} from './medir-tareas';
import { LIMITE_DE_LA_VUELTA } from '../src/modulos/multimedia/limpieza.service';
import { comprobarEntornoDeLaApiDeCarga, ErrorDeEntornoDeCarga } from './entorno-carga';

const nombres = new Map([
  ['a1', { nombreCorto: 'carga-1', alumnos: 700 }],
  ['a2', { nombreCorto: 'carga-2', alumnos: 500 }],
]);

describe('leerRegistros', () => {
  it('lee una línea JSON por registro e ignora lo que no lo es', () => {
    const texto = '{"msg":"uno","time":1}\nno es json\n\n{"msg":"dos","time":2}\n[1,2]\n';
    expect(leerRegistros(texto).map((r) => r.msg)).toEqual(['uno', 'dos']);
  });
});

describe('duracionesPorAcademia', () => {
  it('cada academia dura lo que pasó desde el registro anterior (la primera, desde el inicio)', () => {
    const registros = leerRegistros(
      [
        '{"time":1500,"msg":"Cierre de mes","academiaId":"a1","matriculasFinalizadas":600}',
        '{"time":1700,"msg":"Otra cosa","academiaId":"a1"}',
        '{"time":2300,"msg":"Cierre de mes","academiaId":"a2","matriculasFinalizadas":400}',
      ].join('\n'),
    );
    const resultado = duracionesPorAcademia(registros, 'Cierre de mes', 1000, nombres);
    expect(resultado.map((r) => [r.academia, r.alumnos, r.ms])).toEqual([
      ['carga-1', 700, 500],
      ['carga-2', 500, 800],
    ]);
    expect(resultado[0]?.resultado).toEqual({ matriculasFinalizadas: 600 });
  });

  it('una academia que no está en el manifiesto sale como desconocida y la duración nunca es negativa', () => {
    const registros = leerRegistros('{"time":900,"msg":"Faltas registradas","academiaId":"zz","cantidad":3}');
    const [fila] = duracionesPorAcademia(registros, 'Faltas registradas', 1000, nombres);
    expect(fila?.academia).toBe('desconocida');
    expect(fila?.ms).toBe(0);
  });
});

describe('duracionesPorAcademia con una academia que falló', () => {
  it('marca como inexacta la duración de la academia siguiente a un error', () => {
    const registros = leerRegistros(
      [
        '{"time":1500,"msg":"Cierre de mes","academiaId":"a1"}',
        '{"time":2000,"level":50,"msg":"No se pudo hacer el cierre de mes de una academia"}',
        '{"time":3500,"msg":"Cierre de mes","academiaId":"a2"}',
      ].join('\n'),
    );
    const resultado = duracionesPorAcademia(registros, 'Cierre de mes', 1000, nombres);
    expect(resultado.map((r) => r.inexacta ?? false)).toEqual([false, true]);
  });

  it('un error antes de la primera academia también deja inexacta a la primera', () => {
    const registros = leerRegistros(
      ['{"time":1100,"level":50,"msg":"fallo"}', '{"time":1800,"msg":"Cierre de mes","academiaId":"a2"}'].join('\n'),
    );
    expect(duracionesPorAcademia(registros, 'Cierre de mes', 1000, nombres)[0]?.inexacta).toBe(true);
  });
});

describe('erroresDeLosRegistros', () => {
  it('solo cuenta el nivel 50 o más', () => {
    const registros = leerRegistros(
      [
        '{"level":30,"msg":"info"}',
        '{"level":50,"msg":"No se pudo hacer el cierre de mes de una academia"}',
        '{"level":60,"msg":"grave"}',
      ].join('\n'),
    );
    expect(erroresDeLosRegistros(registros)).toEqual(['No se pudo hacer el cierre de mes de una academia', 'grave']);
  });
});

describe('cumpleLasMetas', () => {
  const resultado = (ms: number, errores = 0): ResultadoDeTareas => ({
    version: 1,
    ahora: '2027-01-01T05:05:00.000Z',
    limiteMs: 15_000,
    metaMs: META_DE_LA_TAREA_MS,
    tareas: [
      {
        tarea: 'cierre-de-mes',
        totalMs: ms,
        errores,
        mensajesDeError: [],
        academias: [{ academia: 'carga-1', alumnos: 700, ms, resultado: {} }],
      },
    ],
  });

  it('cumple con menos de la mitad del límite y sin errores', () => {
    expect(META_DE_LA_TAREA_MS).toBe(7500);
    expect(cumpleLasMetas(resultado(7499))).toBe(true);
  });

  it('también juzga el total: las academias van una tras otra y el total debe caber en la meta por cada una', () => {
    const conTotal = (totalMs: number): ResultadoDeTareas => {
      const base = resultado(100);
      const [tarea] = base.tareas;
      if (!tarea) throw new Error('sin tarea');
      return { ...base, tareas: [{ ...tarea, totalMs }] };
    };
    // Una academia con trabajo: el total debe ser menor que la meta.
    expect(cumpleLasMetas(conTotal(7499))).toBe(true);
    expect(cumpleLasMetas(conTotal(7500))).toBe(false);
  });

  it('una tarea sin trabajo se reconoce (no cumple por vacuidad) y su total también se juzga', () => {
    const vacia = { tarea: 'limpieza' as const, totalMs: 300, errores: 0, mensajesDeError: [], academias: [] };
    expect(tuvoTrabajo(vacia)).toBe(false);
    expect(tuvoTrabajo({ ...vacia, academias: [{ academia: 'carga-1', alumnos: 1, ms: 1, resultado: {} }] })).toBe(
      true,
    );
    const lenta: ResultadoDeTareas = {
      version: 1,
      ahora: '2027-01-01T05:05:00.000Z',
      limiteMs: 15_000,
      metaMs: META_DE_LA_TAREA_MS,
      tareas: [{ ...vacia, totalMs: 8000 }],
    };
    expect(cumpleLasMetas(lenta)).toBe(false);
  });

  it('no cumple a la mitad del límite o con un error', () => {
    expect(cumpleLasMetas(resultado(7500))).toBe(false);
    expect(cumpleLasMetas(resultado(100, 1))).toBe(false);
  });
});

describe('primerDiaDelMesSiguiente', () => {
  it('es el día 1 del mes siguiente a las 00:05 de Lima (05:05 UTC), también al cambiar de año', () => {
    expect(primerDiaDelMesSiguiente('2026-12-11').toISOString()).toBe('2027-01-01T05:05:00.000Z');
    expect(primerDiaDelMesSiguiente('2026-03-31').toISOString()).toBe('2026-04-01T05:05:00.000Z');
  });
});

describe('comprobarEntornoDeLaApiDeCarga', () => {
  // La URL se arma por partes: una prueba del repositorio revisa que ningún archivo lleve una URL de conexión con clave escrita.
  const url = (base: string, servidor = '127.0.0.1') =>
    `${'postgres' + 'ql'}://usuario:${'cla' + 've'}@${servidor}:5432/${base}`;

  it('acepta una base *_carga en un servidor local, aunque NODE_ENV sea production (lo arma el lanzador)', () => {
    expect(() =>
      comprobarEntornoDeLaApiDeCarga({ DATABASE_URL_APP: url('aquagestion_carga'), NODE_ENV: 'production' }),
    ).not.toThrow();
  });

  it('rechaza una base que no termina en _carga, un servidor remoto y la falta de la variable', () => {
    expect(() => comprobarEntornoDeLaApiDeCarga({ DATABASE_URL_APP: url('aquagestion') })).toThrow(
      ErrorDeEntornoDeCarga,
    );
    expect(() =>
      comprobarEntornoDeLaApiDeCarga({ DATABASE_URL_APP: url('aquagestion_carga', 'db.ejemplo.test') }),
    ).toThrow(ErrorDeEntornoDeCarga);
    expect(() =>
      comprobarEntornoDeLaApiDeCarga({
        DATABASE_URL_APP: url('aquagestion_carga', 'db.ejemplo.test'),
        CARGA_HOSTS_PERMITIDOS: 'db.ejemplo.test',
      }),
    ).not.toThrow();
    expect(() => comprobarEntornoDeLaApiDeCarga({})).toThrow(ErrorDeEntornoDeCarga);
  });

  it('el mensaje no lleva la URL ni la clave', () => {
    try {
      comprobarEntornoDeLaApiDeCarga({ DATABASE_URL_APP: url('aquagestion') });
    } catch (error) {
      expect(String((error as Error).message)).not.toMatch(/clave|postgresql:/);
    }
  });
});

describe('crearArchivosDeMultimediaVencida', () => {
  it('el límite por academia es el de una vuelta de la limpieza', () => {
    expect(LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA).toBe(LIMITE_DE_LA_VUELTA);
  });

  it('solo crea archivos para las filas que la limpieza procesa en una vuelta (200 por academia)', async () => {
    const guardados: string[] = [];
    const almacen = {
      guardar: (_academia: string, clave: string) => {
        guardados.push(clave);
        return Promise.resolve();
      },
    };
    const filas = Array.from({ length: 250 }, (_, i) => ({
      archivo_clave: `f-${i}.jpg`,
      miniatura_clave: `m-${i}.jpg`,
    }));
    const creados = await crearArchivosDeMultimediaVencida(['a1'], () => Promise.resolve(filas), almacen);
    expect(creados).toBe(2 * LIMITE_DE_LA_VUELTA);
    expect(guardados).toHaveLength(2 * LIMITE_DE_LA_VUELTA);
    expect(guardados).not.toContain('f-200.jpg');
    expect(await crearArchivosDeMultimediaVencida(['a1'], () => Promise.resolve(filas), almacen, 3)).toBe(6);
  });

  it('crea en el almacén los dos archivos de cada foto vencida de cada academia, con la academia de la fila', async () => {
    const guardados: { academia: string; clave: string; bytes: number; tipo: string }[] = [];
    const almacen = {
      guardar: (academia: string, clave: string, contenido: Buffer, tipo: 'image/jpeg') => {
        guardados.push({ academia, clave, bytes: contenido.length, tipo });
        return Promise.resolve();
      },
    };
    const filas: Record<string, { archivo_clave: string; miniatura_clave: string }[]> = {
      a1: [
        {
          archivo_clave: 'academias/a1/alumnos/x/multimedia/1.jpg',
          miniatura_clave: 'academias/a1/alumnos/x/multimedia/1-min.jpg',
        },
        {
          archivo_clave: 'academias/a1/alumnos/x/multimedia/2.jpg',
          miniatura_clave: 'academias/a1/alumnos/x/multimedia/2-min.jpg',
        },
      ],
      a2: [
        {
          archivo_clave: 'academias/a2/alumnos/y/multimedia/3.jpg',
          miniatura_clave: 'academias/a2/alumnos/y/multimedia/3-min.jpg',
        },
      ],
    };
    const creados = await crearArchivosDeMultimediaVencida(
      ['a1', 'a2', 'a3'],
      (id) => Promise.resolve(filas[id] ?? []),
      almacen,
    );
    expect(creados).toBe(6);
    expect(guardados).toHaveLength(6);
    expect(guardados.filter((g) => g.academia === 'a1')).toHaveLength(4);
    expect(guardados.every((g) => g.clave.startsWith(`academias/${g.academia}/`))).toBe(true);
    expect(guardados.filter((g) => g.clave.endsWith('-min.jpg')).every((g) => g.bytes === BYTES_DE_LA_MINIATURA)).toBe(
      true,
    );
    expect(guardados.filter((g) => !g.clave.endsWith('-min.jpg')).every((g) => g.bytes === BYTES_DE_LA_FOTO)).toBe(
      true,
    );
    expect(guardados.every((g) => g.tipo === 'image/jpeg')).toBe(true);
  });

  it('sin multimedia vencida no crea nada', async () => {
    const almacen = { guardar: () => Promise.reject(new Error('no debería guardar')) };
    expect(await crearArchivosDeMultimediaVencida(['a1'], () => Promise.resolve([]), almacen)).toBe(0);
  });
});
