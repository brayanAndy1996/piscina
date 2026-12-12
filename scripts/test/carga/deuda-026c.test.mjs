// Pruebas de la deuda del arnés de la 026b que cierra la 026c (T30; spec 026, criterios 26, 27, 28, 36, 38, 42 y 49; H-4 a H-6 del plan).
import { describe, expect, it } from 'vitest';
import * as perfiles from '../../carga/lib/perfiles.mjs';
import * as corte from '../../carga/lib/corte.mjs';
import { armarInforme, CODIGO_CUMPLE, resumirK6 } from '../../carga/lib/informe.mjs';

const metas = {
  tipos: { qr: { p95: 300, p99: 1000 }, lectura: { p95: 500, p99: 1500 }, ingreso: { p95: 1000, p99: 2000 } },
  errores: { tasaDeInesperadosMaxima: 0.001, respuestas5xxMaximas: 0, cruceDeAcademiasMaximo: 0, deadlocksMaximos: 0 },
  estres: { muestrasMinimasPorTipoEnEscalon: 100 },
  recursos: { retrasoDelEventLoopP99Ms: 100, rssMb: 512, rssMbConSubidas: 1024 },
};

const contador = (n) => ({ tipo: 'counter', valores: { count: n, rate: 1 }, umbrales: {} });
const resumen = (metricas) => ({ version: 1, escenario: 'x', duracionMs: 60_000, metricas });

const parametrosBase = {
  escenario: 'mixto-pico',
  semilla: 2026,
  academias: 5,
  alumnos: 600,
  mesesDeHistoria: 2,
  pool: 10,
};
const armar = (parametros, metricas, extra = {}) =>
  armarInforme({
    parametros: { ...parametrosBase, ...parametros },
    k6: resumirK6(resumen(metricas), metas),
    proceso: null,
    postgres: null,
    verificacion: null,
    metas,
    ...extra,
  });

describe('9: el número de escalones del estrés ya no se llama como la lista', () => {
  it('perfiles.mjs exporta el número con otro nombre y corte.mjs conserva la lista', () => {
    expect(perfiles.NUMERO_DE_ESCALONES_DEL_ESTRES).toBe(8);
    expect(perfiles.ESCALONES_DEL_ESTRES).toBeUndefined();
    expect(Array.isArray(corte.ESCALONES_DEL_ESTRES)).toBe(true);
    expect(perfiles.NUMERO_DE_ESCALONES_DEL_ESTRES).toBe(corte.ESCALONES_DEL_ESTRES.length);
  });
});

describe('7: H-5 (una sola IP) es alta y no cuenta para el código de salida', () => {
  const metricas = {
    'misma_ip_respuestas{fase:1,codigo:200}': contador(10),
    'misma_ip_respuestas{fase:1,codigo:429}': contador(20),
    'misma_ip_respuestas{fase:2,codigo:200}': contador(10),
    'misma_ip_respuestas{fase:2,codigo:429}': contador(20),
    'misma_ip_respuestas{fase:3,codigo:400}': contador(10),
    'misma_ip_respuestas{fase:4,codigo:200}': contador(60),
    rechazos_429: contador(54),
  };

  it('el hallazgo tiene gravedad alta, sigue sin contar para el código y el informe lo dice', () => {
    const informe = armar({ escenario: 'misma-ip' }, metricas);
    expect(informe.hallazgos).toHaveLength(1);
    expect(informe.hallazgos[0].gravedad).toBe('alta');
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(false);
    expect(informe.codigo).toBe(CODIGO_CUMPLE);
    expect(informe.markdown).toContain('(gravedad alta)');
    expect(informe.markdown).toContain('No cuenta para el código de salida');
  });

  it('un hallazgo que sí cuenta para el código no lleva esa línea', () => {
    const informe = armar({ escenario: 'mixto-pico' }, { respuestas_5xx: contador(3) });
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(true);
    expect(informe.markdown).not.toContain('No cuenta para el código de salida');
  });
});
