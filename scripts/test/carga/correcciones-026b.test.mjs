// Pruebas de las correcciones del arnés tras las corridas reales de la 026b (spec 026, criterios 34, 38 y 47): renovaciones que no repiten alumno, goteo de
// QR homogéneo entre tramos, escalones del estrés con muestras mínimas y tablas por tipo y por código en el estrés.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { umbralesDeEscalon, umbralesDeObservacionDelEstres } from '../../carga/k6/lib/escalones.js';
import { franjaDelTramo, indiceDeRenovacion, parte } from '../../carga/k6/lib/reparto.js';
import {
  armarInforme,
  describirCapacidad,
  hallazgosDe,
  MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON,
  resumirK6,
} from '../../carga/lib/informe.mjs';

const carpetaDeScripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'carga');
const leer = (...partes) => fs.readFileSync(path.join(carpetaDeScripts, ...partes), 'utf8');
const metasDelArchivo = JSON.parse(leer('metas.json'));

describe('indiceDeRenovacion: cada turno renueva a un alumno distinto', () => {
  it.each([1, 2, 3, 7, 10, 25, 100])('con %i alumnos por renovar, ningún alumno se usa en dos turnos', (largo) => {
    const usados = [];
    for (let turno = 0; turno < 3 * largo + 5; turno += 1) {
      const indice = indiceDeRenovacion(turno, largo);
      if (indice >= 0) usados.push(indice);
    }
    expect(new Set(usados).size).toBe(usados.length);
    expect(usados.every((i) => i >= 0 && i < largo)).toBe(true);
    // Todos los alumnos se pueden usar, si hay turnos para ellos.
    expect(usados.length).toBe(largo);
  });

  it('el turno par 2k y el impar 2k+1 no comparten alumno (el caso de los 409 falsos)', () => {
    for (let k = 0; k < 40; k += 1) {
      const par = indiceDeRenovacion(2 * k, 80);
      const impar = indiceDeRenovacion(2 * k + 1, 80);
      expect(par).not.toBe(impar);
    }
  });

  it('cuando se acaban los alumnos, el turno no tiene ninguno (-1) en lugar de repetir', () => {
    expect(indiceDeRenovacion(0, 0)).toBe(-1);
    expect(indiceDeRenovacion(1, 1)).toBe(-1);
    expect(indiceDeRenovacion(200, 10)).toBe(-1);
    expect(indiceDeRenovacion(201, 10)).toBe(-1);
  });
});

describe('franjaDelTramo: cada tramo del goteo de QR escanea a sus propios alumnos', () => {
  const franja = Array.from({ length: 301 }, (_, i) => ({ academia: 'carga-1', elemento: { id: `a${i}` } }));

  it('las partes de los 13 tramos no comparten ningún alumno y todas son de la franja', () => {
    const vistos = new Set();
    for (let tramo = 0; tramo < 13; tramo += 1) {
      const lista = franjaDelTramo(franja, tramo, 13);
      expect(lista.length).toBeGreaterThanOrEqual(23);
      for (const { elemento } of lista) {
        expect(vistos.has(elemento.id)).toBe(false);
        vistos.add(elemento.id);
      }
    }
    expect(vistos.size).toBe(301);
  });

  it('`parte` reparte sin perder ni repetir elementos', () => {
    const lista = Array.from({ length: 50 }, (_, i) => i);
    expect([0, 1, 2].flatMap((i) => parte(lista, i, 3))).toEqual(lista);
  });
});

describe('subidas.js usa el reparto', () => {
  const subidas = leer('k6', 'subidas.js');

  it('la renovación ya no usa el mismo índice para los turnos 2k y 2k+1', () => {
    expect(subidas).not.toContain('Math.floor(turno / 2)');
    expect(subidas).toContain('indiceDeRenovacion(turno, lista.length)');
  });

  it('el goteo de QR recorre la parte de la franja de su tramo, no la franja entera en cada tramo', () => {
    expect(subidas).toMatch(/franjaDelTramo\(franja, Number\(__ENV\.PARTE \|\| 0\), TRAMOS\.length\)/);
    expect(subidas).not.toContain('franja[indice % franja.length]');
    // La tasa del goteo es la de los alumnos que le tocan al tramo: ninguno se escanea dos veces.
    expect(subidas).toMatch(/rate: alumnosDelQr/);
  });
});

describe('umbrales del estrés', () => {
  it('metas.json define el mínimo de muestras (100) y que el QR no corta la corrida', () => {
    expect(metasDelArchivo.estres.muestrasMinimasPorTipoEnEscalon).toBe(100);
    expect(MUESTRAS_MINIMAS_POR_TIPO_EN_ESCALON).toBe(100);
    expect(metasDelArchivo.estres.tiposSinCorteInmediato).toContain('qr');
  });

  it('el QR de un escalón solo se observa; los demás tipos cortan la corrida al romper su meta', () => {
    const u = umbralesDeEscalon(metasDelArchivo, ['qr', 'lectura'], 'x5');
    expect(u['http_req_duration{tipo:qr,escalon:x5}']).toEqual(['p(95)>=0']);
    expect(u['http_req_failed{tipo:qr,escalon:x5}']).toEqual(['rate>=0']);
    expect(u['http_reqs{tipo:qr,escalon:x5}']).toEqual(['count>=0']);
    expect(u['http_req_duration{tipo:lectura,escalon:x5}']).toEqual([
      { threshold: 'p(95)<=500', abortOnFail: true, delayAbortEval: '30s' },
      { threshold: 'p(99)<=1500', abortOnFail: true, delayAbortEval: '30s' },
    ]);
    expect(u['http_req_failed{tipo:lectura,escalon:x5}'][0].abortOnFail).toBe(true);
  });

  it('sin la sección `estres` en las metas todos los tipos cortan', () => {
    const sinEstres = { ...metasDelArchivo, estres: undefined };
    const u = umbralesDeEscalon(sinEstres, ['qr'], 'x1');
    expect(u['http_req_duration{tipo:qr,escalon:x1}'][0].abortOnFail).toBe(true);
  });

  it('el estrés deja en el resumen la latencia por tipo y la cuenta por código, sin ninguna meta', () => {
    const u = umbralesDeObservacionDelEstres(['qr', 'lectura'], 'estres');
    expect(Object.keys(u)).toEqual(
      expect.arrayContaining([
        'http_req_duration{tipo:qr}',
        'http_req_failed{tipo:lectura}',
        'http_reqs{tipo:lectura}',
        'respuestas_por_codigo{codigo:201}',
        'respuestas_por_codigo{codigo:409}',
        'respuestas_por_codigo{codigo:429}',
        'http_reqs{escenario:estres}',
      ]),
    );
    // Solo observación: ningún umbral puede fallar ni cortar.
    for (const expresiones of Object.values(u)) {
      for (const e of expresiones) expect(typeof e === 'string' && /(>=0)$/.test(e)).toBe(true);
    }
  });

  it('mixto.js agrega esa observación al estrés', () => {
    const mixto = leer('k6', 'mixto.js');
    expect(mixto).toContain('umbralesDeObservacionDelEstres(TIPOS, ESCENARIO)');
  });
});

describe('estrés: escalones con muestras insuficientes y tablas por tipo y por código', () => {
  const metas = metasDelArchivo;
  const trend = (n, p95, p99) => ({
    tipo: 'trend',
    valores: { count: n, med: 10, 'p(90)': 20, 'p(95)': p95, 'p(99)': p99, max: p99 + 5, avg: 12, min: 1 },
    umbrales: {},
  });
  const tasa = (r) => ({ tipo: 'rate', valores: { rate: r }, umbrales: {} });
  const contador = (n) => ({ tipo: 'counter', valores: { count: n, rate: 1 }, umbrales: {} });
  const resumen = (metricas) => ({ version: 1, escenario: 'estres', duracionMs: 120_000, metricas });
  const parametros = {
    escenario: 'estres',
    semilla: 2026,
    academias: 5,
    alumnos: 2000,
    mesesDeHistoria: 2,
    pool: 10,
    hilos: 4,
    multiplicador: 1,
    minutos: 2,
    qr: true,
  };

  const qrYLectura = (m, qr, lectura) => ({
    [`http_req_duration{tipo:qr,escalon:x${m}}`]: trend(qr.n, qr.p95, qr.p99 ?? qr.p95),
    [`http_req_failed{tipo:qr,escalon:x${m}}`]: tasa(qr.fallos ?? 0),
    [`http_req_duration{tipo:lectura,escalon:x${m}}`]: trend(lectura.n, lectura.p95, lectura.p99 ?? lectura.p95),
    [`http_req_failed{tipo:lectura,escalon:x${m}}`]: tasa(0),
  });

  it('el QR con 23 peticiones y un p95 roto no rompe el escalón: «muestras insuficientes»', () => {
    const k6 = resumirK6(
      resumen({
        ...qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 }),
        ...qrYLectura(20, { n: 23, p95: 2500, p99: 4000, fallos: 0.2 }, { n: 800, p95: 120 }),
      }),
      metas,
    );
    const e20 = k6.escalones.find((e) => e.multiplicador === 20);
    expect(e20.cumple).toBe(true);
    expect(e20.sinMuestras).toEqual(['qr']);
    expect(e20.tipos.find((t) => t.tipo === 'qr')).toMatchObject({
      muestrasInsuficientes: true,
      cumple: true,
      causas: [],
    });
    expect(k6.capacidad).toBe(20);
    expect(k6.primeroQueRompe).toBeNull();
    expect(k6.muestrasMinimasPorTipoEnEscalon).toBe(100);
  });

  it('el mismo QR con 100 peticiones sí se juzga y rompe el escalón', () => {
    const k6 = resumirK6(
      resumen({
        ...qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 }),
        ...qrYLectura(3, { n: 100, p95: 2500, p99: 4000 }, { n: 800, p95: 120 }),
      }),
      metas,
    );
    expect(k6.capacidad).toBe(1);
    expect(k6.primeroQueRompe).toBe(3);
    expect(k6.causasDeLaRotura.join(' ')).toContain('p95 de qr: 2500 ms');
  });

  it('un tipo que no es el QR también espera el mínimo: con 99 peticiones no rompe, con 100 sí', () => {
    const con = (n) =>
      resumirK6(
        resumen({
          'http_req_duration{tipo:lectura,escalon:x1}': trend(n, 900, 2000),
          'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
        }),
        metas,
      );
    expect(con(99).capacidad).toBe(1);
    expect(con(100).capacidad).toBeNull();
  });

  it('si k6 cortó la corrida por una meta de ese tipo, el escalón rompe aunque tenga pocas peticiones', () => {
    const k6 = resumirK6(
      resumen({
        'http_req_duration{tipo:lectura,escalon:x1}': { ...trend(30, 900, 2000), umbrales: { 'p(95)<=500': false } },
        'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
      }),
      metas,
    );
    expect(k6.capacidad).toBeNull();
    expect(k6.primeroQueRompe).toBe(1);
    expect(k6.escalones[0].tipos[0].muestrasInsuficientes).toBe(false);
  });

  it('el mínimo de metas.json manda sobre el de respaldo', () => {
    const k6 = resumirK6(
      resumen({
        'http_req_duration{tipo:lectura,escalon:x1}': trend(40, 900, 2000),
        'http_req_failed{tipo:lectura,escalon:x1}': tasa(0),
      }),
      { ...metas, estres: { ...metas.estres, muestrasMinimasPorTipoEnEscalon: 30 } },
    );
    expect(k6.primeroQueRompe).toBe(1);
  });

  it('el informe dice «muestras insuficientes» para ese tipo y escalón, y lo explica en la capacidad', () => {
    const k6 = resumirK6(
      resumen({
        ...qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 }),
        ...qrYLectura(20, { n: 23, p95: 2500, p99: 4000 }, { n: 800, p95: 120 }),
      }),
      metas,
    );
    expect(describirCapacidad(k6).lineas.join('\n')).toContain('×20: qr');
    const informe = armarInforme({ parametros, k6, proceso: null, postgres: null, verificacion: null, metas });
    expect(informe.markdown).toMatch(/\| ×20 \| qr \| 23 \|.*muestras insuficientes/);
    expect(informe.markdown).toMatch(/\| ×1 \| qr \| 301 \|.*\| cumple/);
    expect(informe.markdown).toContain('Muestras insuficientes: un tipo con menos de 100 peticiones');
  });

  it('el informe del estrés muestra las tablas por tipo y por código con lo que k6 dejó en el resumen', () => {
    const k6 = resumirK6(
      resumen({
        ...qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 }),
        'http_req_duration{tipo:lectura}': trend(500, 100, 150),
        'http_req_failed{tipo:lectura}': tasa(0),
        'http_req_duration{tipo:qr}': trend(301, 100, 120),
        'http_req_failed{tipo:qr}': tasa(0),
        'respuestas_por_codigo{codigo:200}': contador(500),
        'respuestas_por_codigo{codigo:201}': contador(301),
      }),
      metas,
    );
    expect(k6.tipos.map((t) => t.tipo)).toEqual(['lectura', 'qr']);
    expect(k6.codigos).toEqual({ 200: 500, 201: 301 });
    const informe = armarInforme({ parametros, k6, proceso: null, postgres: null, verificacion: null, metas });
    expect(informe.markdown).not.toContain('k6 no registró peticiones');
    expect(informe.markdown).not.toContain('Sin datos');
    expect(informe.markdown).toContain('| lectura | 500 |');
    expect(informe.markdown).toContain('| 201 | 301 |');
    expect(informe.markdown).toContain('por escalón');
  });

  it('un resumen de estrés sin las métricas globales no dice que k6 no registró peticiones: remite a la tabla por escalón', () => {
    const k6 = resumirK6(resumen(qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 })), metas);
    const informe = armarInforme({ parametros, k6, proceso: null, postgres: null, verificacion: null, metas });
    expect(informe.markdown).not.toContain('k6 no registró peticiones');
    expect(informe.markdown).toContain('ver la tabla por escalón');
  });

  it('un escalón con un tipo sin muestras no genera hallazgos de latencia', () => {
    const k6 = resumirK6(
      resumen({
        ...qrYLectura(1, { n: 301, p95: 100 }, { n: 500, p95: 100 }),
        ...qrYLectura(20, { n: 23, p95: 2500 }, { n: 800, p95: 120 }),
      }),
      metas,
    );
    expect(hallazgosDe({ k6, metas, parametros })).toEqual([]);
  });

  it('la nota del QR con subidas dice cuántos escaneos hubo y avisa de las pocas muestras', () => {
    const tramo = (vus, imagen, tipo, peticiones, p99) => ({ tipo, vus, imagen, peticiones, p50: 10, p95: p99, p99 });
    const hallazgos = hallazgosDe({
      k6: {
        ...resumirK6(resumen({}), metas),
        tramos: [tramo(0, 'ninguna', 'qr', 23, 40), tramo(8, 'foto-celular', 'qr', 23, 400)],
      },
      metas,
      parametros: { ...parametros, escenario: 'subidas' },
    });
    const h = hallazgos.find((x) => x.titulo === 'Las subidas en paralelo frenan el QR');
    expect(h.evidencia ?? h.medido ?? JSON.stringify(h)).toContain('23 escaneos');
    expect(JSON.stringify(h)).toContain('pocas muestras');
  });
});
