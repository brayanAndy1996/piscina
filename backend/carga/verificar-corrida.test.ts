// Pruebas de las comparaciones puras de la verificación posterior de una corrida (spec 026, criterio 41): lo que k6 contó contra lo que quedó en la base.
import { describe, expect, it } from 'vitest';
import { compararCobros, compararCobrosInternos, compararCreados, montosIguales } from './verificar-corrida';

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

  it('un contador que k6 no emitió vale 0: lo que la base tenga de ese tipo es de más', () => {
    const sinInscripciones: Record<string, number> = { ...k6 };
    delete sinInscripciones['inscripciones_creadas'];
    const r = compararCobros('carga-1', base, sinInscripciones);
    expect(r.comprobaciones.map((c) => c.concepto)).toContain('inscripciones creadas');
    expect(r.problemas).toEqual(['carga-1: inscripciones creadas: la base tiene 3 y k6 contó 0']);
    // Con corte de k6 la base puede tener de más (lo que estaba en vuelo).
    expect(compararCobros('carga-1', base, sinInscripciones, true).problemas).toEqual([]);
  });

  it('con todos los contadores ausentes (un escenario que no cobra) y la base vacía no hay problemas', () => {
    const vacia = {
      pagosEfectivo: 0,
      cobradoEfectivo: 0,
      movimientosEfectivo: 0,
      comprobantes: 0,
      aprobados: 0,
      cobradoAprobado: 0,
      movimientosAprobados: 0,
      rechazados: 0,
      inscripciones: 0,
    };
    expect(compararCobros('carga-1', vacia, {}).problemas).toEqual([]);
  });

  it('sin contadores de k6 (el formato de la 026a) no compara los cobros', () => {
    const r = compararCobros('carga-1', base, undefined);
    expect(r.comprobaciones).toEqual([]);
    expect(r.problemas).toEqual([]);
  });

  it('con corte de k6, una caja descuadrada (movimientos distintos de lo cobrado) no pasa por tener más que k6', () => {
    // La base tiene más que k6 (tolerable), pero la caja no cuadra consigo misma: lo detectan las comprobaciones internas.
    const descuadrada = { ...base, cobradoEfectivo: 557, movimientosEfectivo: 600 };
    expect(compararCobros('carga-1', descuadrada, k6, true).problemas).toEqual([]);
    const internos = compararCobrosInternos('carga-1', {
      porCaja: [
        {
          cajaId: 'c1',
          metodo: 'EFECTIVO',
          movimientos: descuadrada.movimientosEfectivo,
          pagos: descuadrada.cobradoEfectivo,
        },
      ],
      pagosConVariosMovimientos: 0,
      ingresosSinPagoConfirmado: 0,
      pagosSinMovimiento: 0,
      pagosDuplicados: 0,
    });
    expect(internos).toEqual(['carga-1: caja c1, EFECTIVO: los ingresos suman S/ 600 y los pagos confirmados S/ 557']);
  });
});

describe('compararCobrosInternos', () => {
  const limpia = {
    porCaja: [
      { cajaId: 'c1', metodo: 'EFECTIVO', movimientos: 557, pagos: 557 },
      { cajaId: 'c1', metodo: 'YAPE', movimientos: 900, pagos: 900 },
    ],
    pagosConVariosMovimientos: 0,
    ingresosSinPagoConfirmado: 0,
    pagosSinMovimiento: 0,
    pagosDuplicados: 0,
  };

  it('una caja que cuadra, sin duplicados, no da problemas', () => {
    expect(compararCobrosInternos('carga-1', limpia)).toEqual([]);
  });

  it('un pago con dos movimientos, un ingreso sin pago, un pago sin movimiento y pagos duplicados son problemas', () => {
    const problemas = compararCobrosInternos('carga-1', {
      ...limpia,
      pagosConVariosMovimientos: 1,
      ingresosSinPagoConfirmado: 2,
      pagosSinMovimiento: 3,
      pagosDuplicados: 4,
    });
    expect(problemas).toHaveLength(4);
  });

  it('una diferencia por método en una caja es un problema aunque la suma total cuadre', () => {
    const problemas = compararCobrosInternos('carga-1', {
      ...limpia,
      porCaja: [
        { cajaId: 'c1', metodo: 'EFECTIVO', movimientos: 600, pagos: 557 },
        { cajaId: 'c1', metodo: 'YAPE', movimientos: 857, pagos: 900 },
      ],
    });
    expect(problemas).toHaveLength(2);
  });
});
