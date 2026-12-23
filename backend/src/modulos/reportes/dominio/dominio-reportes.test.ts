import { afterEach, describe, expect, it } from 'vitest';
import type {
  FilaDeCajaDelRango,
  FilaDeCobro,
  FilaDeEgresoAgregado,
  FilaDeIngresoAgregado,
  FilaDeIngresoConCodigo,
} from '../../caja';
import { armarCierresDeCaja } from './cajas';
import { armarIngresosDiarios, cobroDeLaFila } from './cobros';
import { armarDescuentos, armarEgresos, armarIngresos, calcularNeto, losEgresosAplican } from './ingresos';
import { diasDelRango, mesesDelRango, semanasDelRango } from './periodos';

// Spec 033 (criterios 11, 13, 17 a 20, 23 y 25): los cálculos puros de los reportes de dinero. Sin base de datos y con `Decimal`.

const zonaOriginal = process.env['TZ'];
afterEach(() => {
  if (zonaOriginal === undefined) delete process.env['TZ'];
  else process.env['TZ'] = zonaOriginal;
});

describe('los días, las semanas y los meses del rango (criterio 17)', () => {
  it('una fila por cada día, los dos extremos incluidos', () => {
    expect(diasDelRango('2026-11-09', '2026-11-11')).toEqual(['2026-11-09', '2026-11-10', '2026-11-11']);
    expect(diasDelRango('2026-02-27', '2026-03-01')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
    expect(diasDelRango('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(diasDelRango('2026-11-11', '2026-11-11')).toEqual(['2026-11-11']);
  });

  it('del 01/12/2026 (martes) al 31/12/2026, las semanas son 01–06, 07–13, 14–20, 21–27 y 28–31', () => {
    expect(semanasDelRango('2026-12-01', '2026-12-31').map((s) => [s.desde, s.hasta])).toEqual([
      ['2026-12-01', '2026-12-06'],
      ['2026-12-07', '2026-12-13'],
      ['2026-12-14', '2026-12-20'],
      ['2026-12-21', '2026-12-27'],
      ['2026-12-28', '2026-12-31'],
    ]);
  });

  it('un lunes empieza una semana; un solo domingo es una semana de un día', () => {
    expect(semanasDelRango('2026-11-09', '2026-11-09')).toEqual([{ desde: '2026-11-09', hasta: '2026-11-09' }]);
    expect(semanasDelRango('2026-11-08', '2026-11-09').map((s) => [s.desde, s.hasta])).toEqual([
      ['2026-11-08', '2026-11-08'],
      ['2026-11-09', '2026-11-09'],
    ]);
  });

  it('del 15/01 al 10/03, los meses son 15–31 de enero, febrero completo y 01–10 de marzo', () => {
    expect(mesesDelRango('2026-01-15', '2026-03-10')).toEqual([
      { mes: '2026-01', desde: '2026-01-15', hasta: '2026-01-31' },
      { mes: '2026-02', desde: '2026-02-01', hasta: '2026-02-28' },
      { mes: '2026-03', desde: '2026-03-01', hasta: '2026-03-10' },
    ]);
  });

  it('con el proceso en Asia/Tokyo o en UTC da lo mismo (solo usa el calendario)', () => {
    const referencia = semanasDelRango('2026-12-01', '2026-12-31');
    for (const zona of ['Asia/Tokyo', 'UTC', 'America/Lima']) {
      process.env['TZ'] = zona;
      expect(semanasDelRango('2026-12-01', '2026-12-31'), zona).toEqual(referencia);
      expect(diasDelRango('2026-10-31', '2026-11-02'), zona).toEqual(['2026-10-31', '2026-11-01', '2026-11-02']);
    }
  });
});

const fila = (fecha: string, concepto: string, metodo: string, monto: string, cantidad = 1): FilaDeIngresoAgregado =>
  ({ fecha, concepto, metodo, monto, cantidad }) as FilaDeIngresoAgregado;

describe('R1: los ingresos por día, semana, mes y concepto (criterios 17, 18 y 21 c)', () => {
  const filas = [
    fila('2026-11-03', 'MENSUALIDAD', 'EFECTIVO', '0.10'),
    fila('2026-11-03', 'MENSUALIDAD', 'EFECTIVO', '0.20'),
    fila('2026-11-04', 'INSCRIPCION', 'YAPE', '30.50', 2),
    fila('2026-11-10', 'AJUSTE', 'EFECTIVO', '20.00'),
  ];

  it('suma con céntimos exactos: 0.10 y 0.20 dan 0.30', () => {
    const { ingresos } = armarIngresos(filas, '2026-11-01', '2026-11-11');

    expect(ingresos.total).toEqual({
      efectivo: '20.30',
      yape: '30.50',
      transferencia: '0.00',
      total: '50.80',
      cantidad: 5,
    });
  });

  it('trae siempre los cuatro conceptos, en su orden, también en cero', () => {
    const { ingresos } = armarIngresos(filas, '2026-11-01', '2026-11-11');

    expect(ingresos.porConcepto.map((f) => f.concepto)).toEqual([
      'INSCRIPCION',
      'MENSUALIDAD',
      'CLASE_PARTICULAR',
      'AJUSTE',
    ]);
    expect(ingresos.porConcepto[2]).toMatchObject({ total: '0.00', cantidad: 0 });
    expect(ingresos.porConcepto[1]).toMatchObject({ efectivo: '0.30', total: '0.30', cantidad: 2 });
  });

  it('trae una fila por cada día del rango (también los días en cero) y las semanas y meses suman lo mismo que el total', () => {
    const r = armarIngresos(filas, '2026-10-30', '2026-11-11');

    expect(r.porDia).toHaveLength(13);
    expect(r.porDia[0]).toMatchObject({ fecha: '2026-10-30', total: '0.00', cantidad: 0 });
    for (const serie of [r.porDia, r.porSemana, r.porMes]) {
      expect(serie.reduce((s, f) => s + Number(f.cantidad), 0)).toBe(5);
      expect(
        serie
          .map((f) => f.total)
          .reduce((s, t) => (BigInt(s.replace('.', '')) + BigInt(t.replace('.', ''))).toString().padStart(3, '0'), '0'),
      ).toBe('5080');
    }
    expect(r.porMes.map((m) => [m.mes, m.desde, m.hasta])).toEqual([
      ['2026-10', '2026-10-30', '2026-10-31'],
      ['2026-11', '2026-11-01', '2026-11-11'],
    ]);
  });

  it('5 000 ingresos de 0.01 suman 50.00', () => {
    const { ingresos } = armarIngresos(
      [fila('2026-11-08', 'MENSUALIDAD', 'EFECTIVO', '50.00', 5000)],
      '2026-11-08',
      '2026-11-08',
    );

    expect(ingresos.total).toMatchObject({ efectivo: '50.00', total: '50.00', cantidad: 5000 });
  });
});

describe('R1: los descuentos otorgados (criterio 19)', () => {
  const conCodigo = (monto: string, extra: Partial<FilaDeIngresoConCodigo> = {}): FilaDeIngresoConCodigo => ({
    monto,
    monto_calculado: '41.67',
    monto_ajustado: null,
    precio_plan: '100.00',
    clases_por_mes_plan: 12,
    clases_totales: 5,
    descuento_codigo: 'VERANO26',
    descuento_tipo: 'PORCENTAJE',
    descuento_valor: '10.00',
    ...extra,
  });

  it('con un plan de S/ 100 de 12 clases, 5 clases y 10 %: total sin descuento 42, cobrado 38, descontado 4', () => {
    expect(armarDescuentos([conCodigo('38.00')])).toEqual({
      cantidad: 1,
      totalSinDescuento: '42.00',
      montoDescontado: '4.00',
      totalCobrado: '38.00',
    });
  });

  it('suma varios y, sin ninguno, todo en cero; montoDescontado es totalSinDescuento menos totalCobrado', () => {
    const dos = armarDescuentos([conCodigo('38.00'), conCodigo('38.00')]);

    expect(dos).toEqual({ cantidad: 2, totalSinDescuento: '84.00', montoDescontado: '8.00', totalCobrado: '76.00' });
    expect(armarDescuentos([])).toEqual({
      cantidad: 0,
      totalSinDescuento: '0.00',
      montoDescontado: '0.00',
      totalCobrado: '0.00',
    });
  });

  it('un ajuste del administrador cuenta como base: con un ajuste de 60 y 10 %, el total sin descuento es 60 y el cobrado, 54', () => {
    const f = armarDescuentos([conCodigo('54.00', { monto_ajustado: '60.00' })]);

    expect(f).toMatchObject({ totalSinDescuento: '60.00', totalCobrado: '54.00', montoDescontado: '6.00' });
  });
});

describe('R1: egresos y neto (criterio 20)', () => {
  const egreso = (concepto: string, monto: string, cantidad = 1): FilaDeEgresoAgregado =>
    ({ concepto, monto, cantidad }) as FilaDeEgresoAgregado;

  it('los egresos traen siempre sus tres conceptos y el neto lleva signo', () => {
    const egresos = armarEgresos([egreso('EGRESO_MENOR', '12.00'), egreso('AJUSTE', '4.00')]);
    const { ingresos } = armarIngresos(
      [fila('2026-11-03', 'MENSUALIDAD', 'EFECTIVO', '10.00')],
      '2026-11-03',
      '2026-11-03',
    );

    expect(egresos).toEqual({
      total: '16.00',
      porConcepto: [
        { concepto: 'EGRESO_MENOR', monto: '12.00', cantidad: 1 },
        { concepto: 'PAGO_ENTRENADOR', monto: '0.00', cantidad: 0 },
        { concepto: 'AJUSTE', monto: '4.00', cantidad: 1 },
      ],
    });
    expect(calcularNeto(ingresos, egresos)).toBe('-6.00');
    expect(calcularNeto(ingresos, armarEgresos([]))).toBe('10.00');
  });

  it('los egresos no aplican con un plan, un código, un método distinto de efectivo o un concepto que solo es de ingreso', () => {
    expect(losEgresosAplican({})).toBe(true);
    expect(losEgresosAplican({ metodo: 'EFECTIVO' })).toBe(true);
    expect(losEgresosAplican({ concepto: 'AJUSTE' })).toBe(true);
    expect(losEgresosAplican({ concepto: 'EGRESO_MENOR' })).toBe(true);
    expect(losEgresosAplican({ planId: 'x' })).toBe(false);
    expect(losEgresosAplican({ codigo: 'VERANO26' })).toBe(false);
    expect(losEgresosAplican({ metodo: 'YAPE' })).toBe(false);
    expect(losEgresosAplican({ concepto: 'MENSUALIDAD' })).toBe(false);
    expect(losEgresosAplican({ concepto: 'INSCRIPCION' })).toBe(false);
  });
});

describe('R2: los cobros y sus totales por día (criterio 23)', () => {
  const cobro = (fecha: string, registrado: string, metodo: string, monto: string): FilaDeCobro =>
    ({
      fecha,
      hora: registrado,
      numero: 1,
      persona_nombres: 'Rosa',
      persona_apellidos: 'Alvarez',
      concepto: 'MENSUALIDAD',
      metodo,
      monto,
      alumno_nombres: null,
      alumno_apellidos: null,
      plan: null,
      mes: null,
      numero_operacion: null,
      detalle: null,
    }) as FilaDeCobro;

  it('la hora que trae la lectura (HH:MM de Lima) pasa tal cual a la respuesta', () => {
    expect(cobroDeLaFila(cobro('2026-11-10', '21:30', 'EFECTIVO', '5.00')).hora).toBe('21:30');
  });

  it('suma por día y el total del rango, con un día en cero', () => {
    const r = armarIngresosDiarios(
      [cobro('2026-11-10', '10:00', 'EFECTIVO', '0.10'), cobro('2026-11-10', '11:00', 'EFECTIVO', '0.20')],
      '2026-11-09',
      '2026-11-11',
    );

    expect(r.porDia.map((d) => [d.fecha, d.total, d.cantidad])).toEqual([
      ['2026-11-09', '0.00', 0],
      ['2026-11-10', '0.30', 2],
      ['2026-11-11', '0.00', 0],
    ]);
    expect(r.totales).toEqual({ efectivo: '0.30', yape: '0.00', transferencia: '0.00', total: '0.30', cantidad: 2 });
    expect(r.cobros).toHaveLength(2);
  });
});

describe('R3: las cajas y sus totales (criterio 25)', () => {
  const caja = (extra: Partial<FilaDeCajaDelRango>): FilaDeCajaDelRango => ({
    id: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
    estado: 'ABIERTA',
    fecha: '2026-11-10',
    abierta_en: new Date('2026-11-10T13:00:00Z'),
    monto_inicial: '100.00',
    persona_nombres: 'Rosa',
    persona_apellidos: 'Alvarez',
    ingresos_efectivo: '0.10',
    ingresos_yape: '0.20',
    ingresos_transferencia: '0.00',
    egresos_efectivo: '0.05',
    cierre_monto_declarado: null,
    cierre_esperado_efectivo: null,
    cierre_ingresos_yape: null,
    cierre_ingresos_transferencia: null,
    cierre_declarado_yape: null,
    cierre_declarado_transferencia: null,
    cierre_recibido_por: null,
    cierre_tardio: null,
    cierre_observacion: null,
    cierre_cerrado_por_nombres: null,
    cierre_cerrado_por_apellidos: null,
    cierre_cerrado_en: null,
    ...extra,
  });

  it('una caja abierta sale con su esperado y sin cierre; una cerrada, con su cierre vigente y su resultado', () => {
    const r = armarCierresDeCaja([
      caja({}),
      caja({
        estado: 'CERRADA',
        cierre_monto_declarado: '99.00',
        cierre_esperado_efectivo: '100.05',
        cierre_ingresos_yape: '0.20',
        cierre_ingresos_transferencia: '0.00',
        cierre_declarado_yape: '1.20',
        cierre_declarado_transferencia: '0.00',
        cierre_recibido_por: 'Marta Huaman',
        cierre_tardio: false,
        cierre_observacion: 'Faltó un sol',
        cierre_cerrado_por_nombres: 'Lucia',
        cierre_cerrado_por_apellidos: 'Benites',
        cierre_cerrado_en: new Date('2026-11-10T22:00:00Z'),
      }),
    ]);

    expect(r.cajas[0]).toMatchObject({
      estado: 'ABIERTA',
      cierre: null,
      egresos: '0.05',
      esperado: { efectivo: '100.05', yape: '0.20', transferencia: '0.00' },
    });
    expect(r.cajas[1]?.cierre).toMatchObject({
      montoDeclarado: '99.00',
      diferencia: '-1.05',
      declaradoYape: '1.20',
      diferenciaYape: '1.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '-0.05',
      resultado: 'MIXTO',
      recibidoPor: 'Marta Huaman',
      cerradoPor: { nombres: 'Lucia', apellidos: 'Benites' },
      observacion: 'Faltó un sol',
    });
    expect(r.totales).toMatchObject({
      cajas: 2,
      abiertas: 1,
      cerradas: 1,
      montoInicial: '200.00',
      declarado: '99.00',
      diferencia: '-1.05',
      declaradoYape: '1.20',
      declaradoTransferencia: '0.00',
      diferenciaYape: '1.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '-0.05',
      cajasConDiferencia: 1,
      egresos: '0.10',
    });
    expect(r.totales.ingresos).toEqual({ efectivo: '0.20', yape: '0.40', transferencia: '0.00' });
  });

  it('sin cajas, todo en cero', () => {
    expect(armarCierresDeCaja([]).totales).toMatchObject({
      cajas: 0,
      abiertas: 0,
      cerradas: 0,
      montoInicial: '0.00',
      declarado: '0.00',
      diferencia: '0.00',
    });
  });
});
