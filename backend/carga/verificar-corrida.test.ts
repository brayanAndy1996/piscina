// Pruebas de las comparaciones puras de la verificación posterior de una corrida (spec 026, criterio 41): lo que k6 contó contra lo que quedó en la base.
import { describe, expect, it } from 'vitest';
import { compararCobros, compararCreados, montosIguales } from './verificar-corrida';

const base = {
  pagosEfectivo: 5,
  cobradoEfectivo: 557,
  movimientosEfectivo: 557,
  comprobantes: 8,
  aprobados: 7,
  cobradoAprobado: 900,
  movimientosAprobados: 900,
  rechazados: 1,
  inscripciones: 3,
};

const k6 = {
  pagos_efectivo: 5,
  cobrado_efectivo: 557,
  pagos_comprobante: 8,
  pagos_aprobados: 7,
  cobrado_yape: 900,
  pagos_rechazados: 1,
  inscripciones_creadas: 3,
};

describe('montosIguales', () => {
  it('son iguales si difieren menos de medio céntimo', () => {
    expect(montosIguales(100, 100.004)).toBe(true);
    expect(montosIguales(100, 100.01)).toBe(false);
  });
});

describe('compararCreados', () => {
  it('no da problema si coinciden y lo da si no', () => {
    expect(compararCreados('carga-1', 4, 4)).toEqual([]);
    expect(compararCreados('carga-1', 4, 5)).toHaveLength(1);
  });
});

describe('compararCobros', () => {
  it('con todo igual hace todas las comparaciones y no da problemas', () => {
    const r = compararCobros('carga-1', base, k6);
    expect(r.problemas).toEqual([]);
    expect(r.comprobaciones).toHaveLength(9);
  });

  it('el efectivo cobrado se compara con los pagos y con los movimientos de caja', () => {
    const r = compararCobros('carga-1', { ...base, movimientosEfectivo: 500 }, k6);
    expect(r.problemas).toEqual(['carga-1: movimientos de caja en efectivo (S/): la base tiene 500 y k6 contó 557']);
  });

  it('un pago duplicado en la base (más pagos que los contados) es un problema', () => {
    const r = compararCobros('carga-1', { ...base, pagosEfectivo: 6 }, k6);
    expect(r.problemas).toEqual(['carga-1: pagos en efectivo: la base tiene 6 y k6 contó 5']);
  });

  it('con un corte de k6 acepta que la base tenga de más (lo que estaba en vuelo) pero no de menos', () => {
    const deMas = compararCobros(
      'carga-1',
      { ...base, pagosEfectivo: 6, cobradoEfectivo: 655, movimientosEfectivo: 655 },
      k6,
      true,
    );
    expect(deMas.problemas).toEqual([]);
    const deMenos = compararCobros('carga-1', { ...base, pagosEfectivo: 4 }, k6, true);
    expect(deMenos.problemas).toEqual(['carga-1: pagos en efectivo: la base tiene 4 y k6 contó 5']);
    expect(compararCreados('carga-1', 4, 5, true)).toEqual([]);
    expect(compararCreados('carga-1', 4, 3, true)).toHaveLength(1);
  });

  it('solo compara los contadores que k6 contó (un escenario sin inscripciones no las compara)', () => {
    const sinInscripciones: Record<string, number> = { ...k6 };
    delete sinInscripciones['inscripciones_creadas'];
    const r = compararCobros('carga-1', base, sinInscripciones);
    expect(r.comprobaciones.map((c) => c.concepto)).not.toContain('inscripciones creadas');
    expect(r.problemas).toEqual([]);
  });
});
