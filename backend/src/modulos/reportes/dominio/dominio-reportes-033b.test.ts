import type { PagoEntrenador } from '@aquagestion/contratos';
import { afterEach, describe, expect, it } from 'vitest';
import type { FilaDeCobroAjustado } from '../../caja';
import type { FilaDePagoPorVerificar } from '../../pagos';
import { armarAjustesDeMonto, totalesDeAjustes } from './ajustes';
import { fechaYHoraAIso, inicioDelDiaEnLima, instantesDelRangoEnLima } from './instantes';
import { armarPagosEntrenadores } from './pagos-entrenadores';
import { armarPagosYape } from './pagos-yape';

// Spec 033b (criterios 11, 27, 28 y 31) y 039 (criterios 12 y 13): los cálculos puros de R8, R9 (ajustes de monto) y R14 y los instantes de Lima del rango de envíos. Sin base de datos y con `Decimal`.

const zonaOriginal = process.env['TZ'];
afterEach(() => {
  if (zonaOriginal === undefined) delete process.env['TZ'];
  else process.env['TZ'] = zonaOriginal;
});

describe('los instantes del rango de envíos en Lima (criterio 27)', () => {
  it('el día empieza a las 00:00 de Lima (05:00 UTC) y el rango termina, excluido, en el primer instante del día siguiente a hasta', () => {
    expect(inicioDelDiaEnLima('2026-12-31').toISOString()).toBe('2026-12-31T05:00:00.000Z');
    const { inicio, finExclusivo } = instantesDelRangoEnLima('2026-12-31', '2026-12-31');

    expect(inicio.toISOString()).toBe('2026-12-31T05:00:00.000Z');
    expect(finExclusivo.toISOString()).toBe('2027-01-01T05:00:00.000Z');
    // 23:59:59.999 de Lima del 31/12 (04:59:59.999 UTC del 01/01) está dentro y las 00:00 del 01/01 de Lima, fuera.
    const fin = new Date('2027-01-01T04:59:59.999Z').getTime();
    expect(fin >= inicio.getTime() && fin < finExclusivo.getTime()).toBe(true);
    expect(new Date('2027-01-01T05:00:00.000Z').getTime() < finExclusivo.getTime()).toBe(false);
  });

  it('cruza el fin de mes y de año, y febrero bisiesto', () => {
    expect(instantesDelRangoEnLima('2026-01-01', '2026-01-31').finExclusivo.toISOString()).toBe(
      '2026-02-01T05:00:00.000Z',
    );
    expect(instantesDelRangoEnLima('2028-02-01', '2028-02-29').finExclusivo.toISOString()).toBe(
      '2028-03-01T05:00:00.000Z',
    );
    expect(instantesDelRangoEnLima('2026-02-01', '2026-02-28').finExclusivo.toISOString()).toBe(
      '2026-03-01T05:00:00.000Z',
    );
  });

  it('no depende de la zona del proceso: con TZ=Asia/Tokyo y con TZ=UTC da los mismos instantes', () => {
    const esperado = instantesDelRangoEnLima('2026-11-01', '2026-11-11');
    for (const zona of ['Asia/Tokyo', 'UTC', 'America/Los_Angeles']) {
      process.env['TZ'] = zona;

      const { inicio, finExclusivo } = instantesDelRangoEnLima('2026-11-01', '2026-11-11');

      expect([inicio.toISOString(), finExclusivo.toISOString()], zona).toEqual([
        esperado.inicio.toISOString(),
        esperado.finExclusivo.toISOString(),
      ]);
      expect(inicio.toISOString()).toBe('2026-11-01T05:00:00.000Z');
    }
  });

  it('un instante inválido de la base lanza en lugar de salir como texto', () => {
    expect(() => fechaYHoraAIso(new Date('no es una fecha'))).toThrow();
    expect(fechaYHoraAIso(new Date('2026-11-05T15:15:00.000Z'))).toBe('2026-11-05T15:15:00.000Z');
  });
});

const pago = (cambios: Partial<FilaDePagoPorVerificar> = {}): FilaDePagoPorVerificar => ({
  enviado_en: new Date('2026-11-05T15:15:00.000Z'),
  metodo: 'YAPE',
  estado: 'PENDIENTE_VERIFICACION',
  monto: '42.00',
  alumno_nombres: 'Alicia',
  alumno_apellidos: 'Pendiente Uno',
  concepto: 'INSCRIPCION',
  mes: '2026-11',
  meses: 1,
  numero_operacion: 'ya-00-7101',
  fecha_operacion: '2026-11-05',
  verificado_por_nombres: null,
  verificado_por_apellidos: null,
  verificado_en: null,
  motivo_rechazo: null,
  ...cambios,
});

describe('R8: los pagos y los totales de pendientes y rechazados (criterios 27 y 28)', () => {
  it('suma pendientes y rechazados por separado con Decimal (0.10 + 0.20 es 0.30) y cuenta cada uno', () => {
    const armado = armarPagosYape([
      pago({ monto: '0.10' }),
      pago({ monto: '0.20' }),
      pago({
        estado: 'RECHAZADO',
        monto: '61.05',
        verificado_por_nombres: 'Lucia',
        verificado_por_apellidos: 'Benites',
        verificado_en: new Date('2026-11-06T14:00:00.000Z'),
        motivo_rechazo: 'Imagen borrosa',
      }),
    ]);

    expect(armado.totales).toEqual({
      pendientes: { cantidad: 2, monto: '0.30' },
      rechazados: { cantidad: 1, monto: '61.05' },
    });
    expect(armado.pagos).toHaveLength(3);
  });

  it('un pendiente no trae quién ni cuándo lo resolvió; un rechazado trae las dos personas solo con nombres y apellidos', () => {
    const [pendiente, rechazado] = armarPagosYape([
      pago(),
      pago({
        estado: 'RECHAZADO',
        verificado_por_nombres: 'Lucia',
        verificado_por_apellidos: 'Benites',
        verificado_en: new Date('2026-11-06T14:00:00.000Z'),
        motivo_rechazo: 'Imagen borrosa',
      }),
    ]).pagos;

    expect(pendiente).toMatchObject({ verificadoPor: null, verificadoEn: null, motivoRechazo: null });
    expect(rechazado).toMatchObject({
      verificadoPor: { nombres: 'Lucia', apellidos: 'Benites' },
      verificadoEn: '2026-11-06T14:00:00.000Z',
      motivoRechazo: 'Imagen borrosa',
    });
    expect(Object.keys(rechazado?.persona ?? {})).toEqual(['nombres', 'apellidos']);
  });

  it('sin pagos, todo en cero', () => {
    expect(armarPagosYape([])).toEqual({
      pagos: [],
      totales: { pendientes: { cantidad: 0, monto: '0.00' }, rechazados: { cantidad: 0, monto: '0.00' } },
    });
  });
});

const cobro = (cambios: Partial<FilaDeCobroAjustado> = {}): FilaDeCobroAjustado => ({
  fecha: '2026-11-03',
  concepto: 'MENSUALIDAD',
  metodo: 'EFECTIVO',
  monto: '180.00',
  monto_calculado: '210.00',
  alumno_nombres: 'Cajera',
  alumno_apellidos: 'Del cobro',
  plan: 'Intermedio',
  mes: '2026-11',
  meses: 1,
  motivo: 'Rebaja por hermanos',
  ajustado_por_id: 's1',
  ajustado_por_nombres: 'Lucia',
  ajustado_por_apellidos: 'Benites',
  ...cambios,
});

describe('R9: los cobros ajustados, la suma por persona y los totales (039, criterios 12 y 13)', () => {
  it('210 → 180 y 100 → 130: rebajas 30, recargos 30 y cobrado 310, con la diferencia de cada cobro con su signo', () => {
    const armado = armarAjustesDeMonto([
      cobro(),
      cobro({ monto: '130.00', monto_calculado: '100.00', ajustado_por_id: 'a1', ajustado_por_apellidos: 'Alvarez' }),
    ]);

    expect(armado.cobros.map((c) => c.diferencia)).toEqual(['-30.00', '30.00']);
    expect(armado.totales).toEqual({
      cantidad: 2,
      montoCalculado: '310.00',
      rebajas: '30.00',
      recargos: '30.00',
      montoCobrado: '310.00',
    });
    expect(armado.porPersona.map((p) => [p.ajustadoPor.apellidos, p.cantidad, p.rebajas, p.recargos])).toEqual([
      ['Alvarez', 1, '0.00', '30.00'],
      ['Benites', 1, '30.00', '0.00'],
    ]);
  });

  it('dos personas con el mismo nombre no se juntan: la suma es por quién ajustó', () => {
    const armado = armarAjustesDeMonto([cobro(), cobro({ ajustado_por_id: 's2' }), cobro()]);

    expect(armado.porPersona.map((p) => p.cantidad).sort()).toEqual([1, 2]);
    expect(armado.porPersona.map((p) => p.montoCobrado).sort()).toEqual(['180.00', '360.00']);
  });

  it('un ajuste igual al calculado no es rebaja ni recargo, y las sumas salen exactas con Decimal', () => {
    expect(
      totalesDeAjustes([
        { monto: '120.00', monto_calculado: '120.00' },
        { monto: '1.00', monto_calculado: '2.00' },
      ]),
    ).toEqual({ cantidad: 2, montoCalculado: '122.00', rebajas: '1.00', recargos: '0.00', montoCobrado: '121.00' });
  });

  it('sin cobros, todo en cero', () => {
    expect(armarAjustesDeMonto([])).toEqual({
      cobros: [],
      porPersona: [],
      totales: { cantidad: 0, montoCalculado: '0.00', rebajas: '0.00', recargos: '0.00', montoCobrado: '0.00' },
    });
  });
});

const persona = (id: string, nombres: string, apellidos: string) => ({ id, nombres, apellidos, activo: true });

const pagoAEntrenador = (cambios: Partial<PagoEntrenador> = {}): PagoEntrenador => ({
  id: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
  entrenador: persona('e1', 'Mario', 'Castro Vega'),
  periodo: '2026-11',
  monto: '1200.00',
  fechaPago: '2026-11-10',
  concepto: 'Sueldo de noviembre',
  origen: 'EXTERNO',
  estado: 'CANCELADO',
  movimientoCaja: null,
  registradoPor: { id: 'u1', nombres: 'Rosa', apellidos: 'Alvarez' },
  registradoEn: '2026-11-10T15:00:00.000Z',
  anulacion: null,
  ...cambios,
});

describe('R14: los pagos, el total por entrenador y los totales (criterio 31)', () => {
  it('separa lo pagado desde la caja de lo externo, con Decimal, y trae la fecha de la caja solo si salió de caja', () => {
    const armado = armarPagosEntrenadores([
      pagoAEntrenador({ monto: '0.10' }),
      pagoAEntrenador({
        monto: '0.20',
        origen: 'DESDE_CAJA',
        movimientoCaja: { cajaId: 'c1', fecha: '2026-11-10', numero: 3 },
      }),
    ]);

    expect(armado.totales).toEqual({ cantidad: 2, monto: '0.30', desdeCaja: '0.20', externo: '0.10' });
    expect(armado.pagos.map((p) => p.cajaFecha)).toEqual([null, '2026-11-10']);
    expect(JSON.stringify(armado)).not.toContain('c1');
  });

  it('una fila por entrenador, por apellidos y nombres, con su cantidad y su monto', () => {
    const armado = armarPagosEntrenadores([
      pagoAEntrenador({ entrenador: persona('e2', 'Gonzalo', 'Salazar Rojas'), monto: '1000.00' }),
      pagoAEntrenador({ monto: '1200.00' }),
      pagoAEntrenador({ monto: '300.50', periodo: '2026-10' }),
    ]);

    expect(armado.porEntrenador).toEqual([
      { entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' }, cantidad: 2, monto: '1500.50' },
      { entrenador: { nombres: 'Gonzalo', apellidos: 'Salazar Rojas' }, cantidad: 1, monto: '1000.00' },
    ]);
  });

  it('dos entrenadores con el mismo nombre se cuentan por separado (por id)', () => {
    const armado = armarPagosEntrenadores([
      pagoAEntrenador({ entrenador: persona('e1', 'Mario', 'Castro Vega') }),
      pagoAEntrenador({ entrenador: persona('e9', 'Mario', 'Castro Vega') }),
    ]);

    expect(armado.porEntrenador.map((fila) => fila.cantidad)).toEqual([1, 1]);
  });

  it('sin pagos, todo en cero', () => {
    expect(armarPagosEntrenadores([])).toEqual({
      pagos: [],
      porEntrenador: [],
      totales: { cantidad: 0, monto: '0.00', desdeCaja: '0.00', externo: '0.00' },
    });
  });
});
