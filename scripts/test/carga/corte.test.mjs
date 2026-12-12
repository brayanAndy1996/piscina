// Pruebas de la clasificación del código 99 de k6 en el estrés (spec 026, criterio 38): un corte por una meta de latencia o de errores se tolera en la
// verificación posterior; un cruce entre academias nunca.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clasificarCorteDelEstres, ESCALONES_DEL_ESTRES } from '../../carga/lib/corte.mjs';

const carpetaDeScripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'carga');
const OPCIONES = { minutosPorEscalon: 2 };

const rota = (nombre) => ({ [nombre]: { valores: { 'p(95)': 900 }, umbrales: { 'p(95)<=500': false } } });

describe('clasificarCorteDelEstres', () => {
  it('una meta de latencia rota en un escalón y la corrida más corta que todos los escalones es un corte real: se tolera', () => {
    const r = clasificarCorteDelEstres(
      {
        duracionMs: 13 * 60 * 1000,
        metricas: {
          cruce_academia: { valores: { count: 0 }, umbrales: { 'count<=0': true } },
          ...rota('http_req_duration{tipo:lectura,escalon:x40}'),
        },
      },
      OPCIONES,
    );
    expect(r).toEqual({ cruce: false, metaRota: true, cortada: true, toleraCorte: true });
  });

  it('una meta de errores rota también es un corte real', () => {
    const r = clasificarCorteDelEstres(
      { duracionMs: 1000, metricas: rota('http_req_failed{tipo:escritura,escalon:x20}') },
      OPCIONES,
    );
    expect(r.toleraCorte).toBe(true);
  });

  it('un cruce entre academias nunca se tolera, aunque también se haya roto una meta', () => {
    const conCruce = clasificarCorteDelEstres(
      {
        duracionMs: 60_000,
        metricas: {
          cruce_academia: { valores: { count: 2 }, umbrales: { 'count<=0': false } },
          ...rota('http_req_duration{tipo:lectura,escalon:x3}'),
        },
      },
      OPCIONES,
    );
    expect(conCruce.cruce).toBe(true);
    expect(conCruce.toleraCorte).toBe(false);
    // Solo el umbral roto, sin el contador, también es un cruce.
    const soloUmbral = clasificarCorteDelEstres(
      { duracionMs: 60_000, metricas: { cruce_academia: { valores: {}, umbrales: { 'count<=0': false } } } },
      OPCIONES,
    );
    expect(soloUmbral.cruce).toBe(true);
    expect(soloUmbral.toleraCorte).toBe(false);
  });

  it('una salida 99 sin ningún umbral de meta roto no es un corte real: no se tolera nada', () => {
    const r = clasificarCorteDelEstres(
      {
        duracionMs: 16 * 60 * 1000,
        metricas: { respuestas_5xx: { valores: { count: 0 }, umbrales: { 'count>=0': true } } },
      },
      OPCIONES,
    );
    expect(r.toleraCorte).toBe(false);
    expect(r.cortada).toBe(false);
  });

  it('sin resumen no hay corte', () => {
    expect(clasificarCorteDelEstres(undefined, OPCIONES).toleraCorte).toBe(false);
  });
});

describe('el escenario mixto.js y el lanzador', () => {
  const mixto = fs.readFileSync(path.join(carpetaDeScripts, 'k6', 'mixto.js'), 'utf8');

  it('los escalones del lanzador son los de mixto.js', () => {
    const m = /const ESCALONES_DEL_ESTRES = \[([^\]]+)\]/.exec(mixto);
    expect(m).not.toBeNull();
    expect(m[1].split(',').map((n) => Number(n.trim()))).toEqual(ESCALONES_DEL_ESTRES);
  });

  it('en el estrés, el cruce entre academias corta la corrida de inmediato', () => {
    expect(mixto).toMatch(/cruce_academia: \[\{ threshold: 'count<=0', abortOnFail: true \}\]/);
  });

  it('el lanzador solo activa --tolera-corte con lo que clasifica el resumen, no con cualquier código 99', () => {
    const correr = fs.readFileSync(path.join(carpetaDeScripts, 'correr.mjs'), 'utf8');
    expect(correr).toContain('clasificarCorteDelEstres');
    expect(correr).not.toMatch(/codigoDeK6 === CODIGO_DE_K6_UMBRALES && nombre === 'estres' \? \['--tolera-corte'\]/);
  });

  it('mixto.js lee las iteraciones sin lanzar (dropped_iterations), en total y por escalón', () => {
    expect(mixto).toContain('dropped_iterations');
    expect(mixto).toContain('dropped_iterations{escalon:');
  });
});
