import type { PagoEntrenador } from '@aquagestion/contratos';
import { afterEach, describe, expect, it } from 'vitest';
import type { FilaDeUsoDeDescuento } from '../../caja';
import type { FilaDePagoPorVerificar } from '../../pagos';
import { armarUsosDeDescuento } from './descuentos';
import { fechaYHoraAIso, inicioDelDiaEnLima, instantesDelRangoEnLima } from './instantes';
import { armarPagosEntrenadores } from './pagos-entrenadores';
import { armarPagosYape } from './pagos-yape';

// Spec 033b (criterios 11, 27 a 31): los cálculos puros de R8, R9 y R14 y los instantes de Lima del rango de envíos. Sin base de datos y con `Decimal`.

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

const uso = (cambios: Partial<FilaDeUsoDeDescuento> = {}): FilaDeUsoDeDescuento => ({
  fecha: '2026-11-03',
  monto: '102.00',
  monto_calculado: '120.00',
  monto_ajustado: null,
  precio_plan: '120.00',
  clases_por_mes_plan: 12,
  clases_totales: 12,
  descuento_codigo: 'VERANO26',
  descuento_tipo: 'PORCENTAJE',
  descuento_valor: '15.00',
  alumno_nombres: 'Cajera',
  alumno_apellidos: 'Del cobro',
  plan: 'Intermedio',
  mes: '2026-11',
  metodo: 'EFECTIVO',
  codigo_tipo: 'PORCENTAJE',
  codigo_valor: '15.00',
  ...cambios,
});

describe('R9: los usos, una fila por código y los totales (criterios 29 y 30)', () => {
  it('el total sin descuento y el monto descontado salen de la 015 y el total cobrado es el monto del ingreso: con un plan de S/ 100 de 12 clases, 5 clases y 10 %, 42, 38 y 4', () => {
    const armado = armarUsosDeDescuento([
      uso({
        monto: '38.00',
        monto_calculado: '42.00',
        precio_plan: '100.00',
        clases_totales: 5,
        descuento_valor: '10.00',
        codigo_valor: '10.00',
      }),
    ]);

    expect(armado.usos[0]).toMatchObject({
      totalSinDescuento: '42.00',
      montoDescontado: '4.00',
      totalCobrado: '38.00',
    });
    expect(armado.totales).toEqual({
      usos: 1,
      totalSinDescuento: '42.00',
      montoDescontado: '4.00',
      totalCobrado: '38.00',
    });
  });

  it('un ajuste del administrador es la base (D-03): 150 con 15 % da 128 y se descontaron 22', () => {
    const armado = armarUsosDeDescuento([uso({ monto: '128.00', monto_ajustado: '150.00' })]);

    expect(armado.usos[0]).toMatchObject({
      totalSinDescuento: '150.00',
      montoDescontado: '22.00',
      totalCobrado: '128.00',
    });
  });

  it('agrupa por código, ordenado por código, con sus usos y sus sumas; el total es la suma de todos', () => {
    const armado = armarUsosDeDescuento([
      uso(),
      uso({
        monto: '100.00',
        descuento_codigo: 'INVIERNO26',
        descuento_tipo: 'MONTO_FIJO',
        descuento_valor: '20.00',
        codigo_tipo: 'MONTO_FIJO',
        codigo_valor: '20.00',
      }),
      uso({ monto: '102.00', fecha: '2026-11-04' }),
    ]);

    expect(armado.codigos).toEqual([
      {
        codigo: 'INVIERNO26',
        tipo: 'MONTO_FIJO',
        valor: '20.00',
        usos: 1,
        totalSinDescuento: '120.00',
        montoDescontado: '20.00',
        totalCobrado: '100.00',
      },
      {
        codigo: 'VERANO26',
        tipo: 'PORCENTAJE',
        valor: '15.00',
        usos: 2,
        totalSinDescuento: '240.00',
        montoDescontado: '36.00',
        totalCobrado: '204.00',
      },
    ]);
    expect(armado.totales).toEqual({
      usos: 3,
      totalSinDescuento: '360.00',
      montoDescontado: '56.00',
      totalCobrado: '304.00',
    });
    expect(armado.usos.map((u) => u.fecha)).toEqual(['2026-11-03', '2026-11-03', '2026-11-04']);
  });

  it('sin usos, todo en cero y sin códigos', () => {
    expect(armarUsosDeDescuento([])).toEqual({
      codigos: [],
      usos: [],
      totales: { usos: 0, totalSinDescuento: '0.00', montoDescontado: '0.00', totalCobrado: '0.00' },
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
