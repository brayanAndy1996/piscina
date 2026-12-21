import { describe, expect, it } from 'vitest';
import {
  consultaCierresCajaSchema,
  consultaDescuentosSchema,
  consultaIngresosDiariosSchema,
  consultaIngresosSchema,
  consultaOpcionesSchema,
  consultaPagosEntrenadoresSchema,
  consultaPagosYapeTransferenciaSchema,
  errorDelRangoDeMesesDeReporte,
  errorDelRangoDeReporte,
  MENSAJE_FECHA_FUTURA_DE_REPORTE,
  MENSAJE_PERIODO_DE_12_MESES,
  mensajeDelRangoDeMeses,
  mensajeDelRangoDeReporte,
  rangoDeMesesDeReporte,
  rangoDeReporte,
  respuestaOpcionesDeReportesSchema,
  respuestaPagosEntrenadoresSchema,
  respuestaPagosYapeTransferenciaSchema,
  respuestaUsoDeDescuentosSchema,
  sumarMesesAUnaFecha,
  TOPE_DE_FILAS_DE_REPORTE,
  ultimoDiaDelPeriodo,
} from './index';

// Spec 033 (criterios 4, 10 y 22): el rango de fechas con su tope de 12 meses, los filtros estrictos de R1, R2 y R3 y las opciones.

const campos = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.success ? [] : (resultado.error?.issues.map((issue) => String(issue.path[0] ?? '')) ?? []);

describe('el rango de un reporte (criterio 10)', () => {
  it('el tope es de 12 meses contando los dos extremos: del 01/01 llega al 31/12 y del 31/01 al 30/01 del año siguiente', () => {
    expect(ultimoDiaDelPeriodo('2026-01-01')).toBe('2026-12-31');
    expect(ultimoDiaDelPeriodo('2026-01-31')).toBe('2027-01-30');
    expect(ultimoDiaDelPeriodo('2026-03-15')).toBe('2027-03-14');
    expect(ultimoDiaDelPeriodo('2024-02-29')).toBe('2025-02-27');
    expect(ultimoDiaDelPeriodo('2026-12-31')).toBe('2027-12-30');
  });

  it('suma meses ajustando al último día del mes, también con años bisiestos', () => {
    expect(sumarMesesAUnaFecha('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMesesAUnaFecha('2024-01-31', 1)).toBe('2024-02-29');
    expect(sumarMesesAUnaFecha('2026-11-30', 3)).toBe('2027-02-28');
    expect(sumarMesesAUnaFecha('2026-12-15', 1)).toBe('2027-01-15');
    expect(sumarMesesAUnaFecha('2026-01-15', -2)).toBe('2025-11-15');
  });

  it('el borde: el último día vale y el siguiente, no (y el mensaje es el del periodo)', () => {
    expect(mensajeDelRangoDeReporte('2026-01-01', '2026-12-31')).toBeNull();
    expect(mensajeDelRangoDeReporte('2026-01-01', '2027-01-01')).toBe(MENSAJE_PERIODO_DE_12_MESES);
    expect(mensajeDelRangoDeReporte('2026-01-31', '2027-01-30')).toBeNull();
    expect(mensajeDelRangoDeReporte('2026-01-31', '2027-01-31')).toBe(MENSAJE_PERIODO_DE_12_MESES);
    expect(mensajeDelRangoDeReporte('2026-05-05', '2026-05-05')).toBeNull();
  });

  it('un rango invertido tiene su mensaje', () => {
    expect(mensajeDelRangoDeReporte('2026-11-11', '2026-11-01')).toBe(
      'La fecha inicial no puede ser posterior a la final.',
    );
  });

  it('los valores por omisión: sin hasta, hoy; sin desde, el día 1 del mes de hasta (o el mismo día en R2)', () => {
    expect(rangoDeReporte({}, '2026-11-11')).toEqual({ desde: '2026-11-01', hasta: '2026-11-11' });
    expect(rangoDeReporte({ hasta: '2026-10-20' }, '2026-11-11')).toEqual({ desde: '2026-10-01', hasta: '2026-10-20' });
    expect(rangoDeReporte({ desde: '2026-10-05' }, '2026-11-11')).toEqual({ desde: '2026-10-05', hasta: '2026-11-11' });
    expect(rangoDeReporte({}, '2026-11-11', { unSoloDia: true })).toEqual({ desde: '2026-11-11', hasta: '2026-11-11' });
    expect(rangoDeReporte({ hasta: '2026-11-10' }, '2026-11-11', { unSoloDia: true })).toEqual({
      desde: '2026-11-10',
      hasta: '2026-11-10',
    });
  });

  it('el rango ya resuelto: un hasta futuro es un error en hasta y el tope de 12 meses, en desde', () => {
    expect(errorDelRangoDeReporte({ desde: '2026-11-01', hasta: '2026-11-11' }, '2026-11-11')).toBeNull();
    expect(errorDelRangoDeReporte({ desde: '2026-11-01', hasta: '2026-11-12' }, '2026-11-11')).toEqual({
      campo: 'hasta',
      mensaje: MENSAJE_FECHA_FUTURA_DE_REPORTE,
    });
    expect(errorDelRangoDeReporte({ desde: '2025-11-11', hasta: '2026-11-11' }, '2026-11-11')?.campo).toBe('desde');
    expect(errorDelRangoDeReporte({ desde: '2026-11-12', hasta: '2026-11-11' }, '2026-11-11')?.campo).toBe('desde');
  });

  it('los meses de R14: como mucho 12 contando los dos, y los valores por omisión', () => {
    expect(mensajeDelRangoDeMeses('2026-01', '2026-12')).toBeNull();
    expect(mensajeDelRangoDeMeses('2026-01', '2027-01')).toBe(MENSAJE_PERIODO_DE_12_MESES);
    expect(mensajeDelRangoDeMeses('2026-03', '2026-02')).not.toBeNull();
    expect(rangoDeMesesDeReporte({}, '2026-11')).toEqual({ desde: '2026-11', hasta: '2026-11' });
    expect(rangoDeMesesDeReporte({ hasta: '2026-08' }, '2026-11')).toEqual({ desde: '2026-08', hasta: '2026-08' });
    expect(errorDelRangoDeMesesDeReporte({ desde: '2026-11', hasta: '2026-12' }, '2026-11')?.campo).toBe('hasta');
  });

  it('el tope de filas es de 5 000', () => {
    expect(TOPE_DE_FILAS_DE_REPORTE).toBe(5000);
  });
});

describe('la consulta de R1 (criterios 4, 10 y 22)', () => {
  const valida = (consulta: Record<string, unknown>) => consultaIngresosSchema.safeParse(consulta);

  it('acepta una consulta vacía y todos los filtros a la vez, y normaliza el código', () => {
    expect(valida({}).success).toBe(true);
    const completa = valida({
      desde: '2026-11-01',
      hasta: '2026-11-11',
      metodo: 'YAPE',
      concepto: 'MENSUALIDAD',
      planId: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
      personaId: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a12',
      codigo: ' verano26 ',
    });
    expect(completa.success).toBe(true);
    expect(completa.data?.codigo).toBe('VERANO26');
  });

  it('rechaza un parámetro de más (también academiaId), repetido o con forma inválida, con su campo', () => {
    expect(valida({ academiaId: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11' }).success).toBe(false);
    expect(valida({ x: '1' }).success).toBe(false);
    expect(campos(valida({ desde: ['2026-11-01', '2026-11-02'] }))).toEqual(['desde']);
    expect(campos(valida({ metodo: ['YAPE', 'EFECTIVO'] }))).toEqual(['metodo']);
    expect(campos(valida({ metodo: 'BITCOIN' }))).toEqual(['metodo']);
    expect(campos(valida({ concepto: 'XYZ' }))).toEqual(['concepto']);
    expect(campos(valida({ planId: 'no-es-uuid' }))).toEqual(['planId']);
    expect(campos(valida({ personaId: 'no-es-uuid' }))).toEqual(['personaId']);
  });

  it('las fechas: que no existen, mal escritas, anteriores al 2000 o vacías son un error en su campo, con un solo error por campo', () => {
    for (const desde of ['2026-02-30', '2026-1-1', 'basura', '', '1999-12-31']) {
      expect(campos(valida({ desde })), desde).toEqual(['desde']);
    }
    expect(campos(valida({ hasta: 'basura' }))).toEqual(['hasta']);
    expect(valida({ desde: '2000-01-01' }).success).toBe(true);
  });

  it('con los dos extremos, el rango invertido o de más de 12 meses es un error en desde', () => {
    expect(campos(valida({ desde: '2026-11-11', hasta: '2026-11-01' }))).toEqual(['desde']);
    expect(campos(valida({ desde: '2025-11-01', hasta: '2026-11-01' }))).toEqual(['desde']);
    expect(valida({ desde: '2025-11-01', hasta: '2026-10-31' }).success).toBe(true);
  });

  it('el código solo admite A-Z y 0-9, de 4 a 20; un código con símbolos o corto es un error en codigo', () => {
    for (const codigo of ['ab', 'ABC$%', 'A'.repeat(21), 'ñandu26', '']) {
      expect(campos(valida({ codigo })), codigo).toEqual(['codigo']);
    }
    expect(valida({ codigo: 'verano-26' }).data?.codigo).toBe('VERANO26');
    expect(valida({ codigo: ['VERANO26', 'VERANO26'] }).success).toBe(false);
  });
});

describe('las consultas de R2, R3 y las opciones', () => {
  it('R2 y R3 aceptan solo el rango y la persona; los filtros de R1 y los desconocidos son un 400', () => {
    for (const esquema of [consultaIngresosDiariosSchema, consultaCierresCajaSchema]) {
      expect(esquema.safeParse({}).success).toBe(true);
      expect(
        esquema.safeParse({
          desde: '2026-11-01',
          hasta: '2026-11-11',
          personaId: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
        }).success,
      ).toBe(true);
      for (const sobra of [
        { metodo: 'YAPE' },
        { concepto: 'MENSUALIDAD' },
        { planId: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11' },
        { codigo: 'VERANO26' },
        { estado: 'X' },
      ]) {
        expect(esquema.safeParse(sobra).success, JSON.stringify(sobra)).toBe(false);
      }
      expect(campos(esquema.safeParse({ personaId: 'x' }))).toEqual(['personaId']);
    }
  });

  it('las opciones no aceptan ningún parámetro', () => {
    expect(consultaOpcionesSchema.safeParse({}).success).toBe(true);
    expect(consultaOpcionesSchema.safeParse({ x: '1' }).success).toBe(false);
    expect(consultaOpcionesSchema.safeParse({ x: ['1', '2'] }).success).toBe(false);
  });

  it('la respuesta de las opciones es estricta y sin DNI', () => {
    const base = { reportes: ['INGRESOS'], personas: [], planes: [], entrenadores: [], codigos: [] };
    expect(respuestaOpcionesDeReportesSchema.safeParse(base).success).toBe(true);
    expect(
      respuestaOpcionesDeReportesSchema.safeParse({
        ...base,
        personas: [{ id: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11', nombres: 'A', apellidos: 'B', dni: '12345678' }],
      }).success,
    ).toBe(false);
    expect(respuestaOpcionesDeReportesSchema.safeParse({ ...base, reportes: ['OTRO'] }).success).toBe(false);
  });
});

describe('las consultas de R8, R9 y R14 (033b: criterios 4, 10, 22 y 27 a 31)', () => {
  const UUID = '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11';

  it('R8 acepta el rango de días y el estado (uno de los dos), y nada más', () => {
    const esquema = consultaPagosYapeTransferenciaSchema;
    expect(esquema.safeParse({}).success).toBe(true);
    expect(esquema.safeParse({ desde: '2026-11-01', hasta: '2026-11-11', estado: 'RECHAZADO' }).success).toBe(true);
    expect(esquema.safeParse({ estado: 'PENDIENTE_VERIFICACION' }).success).toBe(true);
    for (const sobra of [
      { estado: 'CONFIRMADO' },
      { estado: 'rechazado' },
      { estado: '' },
      { estado: ['RECHAZADO', 'PENDIENTE_VERIFICACION'] },
      { academiaId: UUID },
      { personaId: UUID },
      { codigo: 'VERANO26' },
      { desde: '2026-11' },
    ]) {
      expect(esquema.safeParse(sobra).success, JSON.stringify(sobra)).toBe(false);
    }
    expect(campos(esquema.safeParse({ estado: 'X' }))).toEqual(['estado']);
  });

  it('R8 y R9 comprueban el tope de 12 meses y el orden de las fechas en desde, como R1', () => {
    for (const esquema of [consultaPagosYapeTransferenciaSchema, consultaDescuentosSchema]) {
      expect(esquema.safeParse({ desde: '2026-01-01', hasta: '2026-12-31' }).success).toBe(true);
      expect(campos(esquema.safeParse({ desde: '2026-01-01', hasta: '2027-01-01' }))).toEqual(['desde']);
      expect(campos(esquema.safeParse({ desde: '2026-11-11', hasta: '2026-11-01' }))).toEqual(['desde']);
      expect(campos(esquema.safeParse({ hasta: '2026-02-30' }))).toEqual(['hasta']);
    }
  });

  it('R9 normaliza el código como la 015 (mayúsculas, sin espacios) y rechaza uno de largo o caracteres inválidos', () => {
    expect(consultaDescuentosSchema.parse({ codigo: ' verano26 ' })).toEqual({ codigo: 'VERANO26' });
    for (const codigo of ['ab', 'ABC$%', 'A'.repeat(21), '']) {
      expect(campos(consultaDescuentosSchema.safeParse({ codigo })), codigo).toEqual(['codigo']);
    }
    expect(consultaDescuentosSchema.safeParse({ codigo: ['VERANO26', 'INVIERNO26'] }).success).toBe(false);
    expect(consultaDescuentosSchema.safeParse({ estado: 'RECHAZADO' }).success).toBe(false);
  });

  it('R14 recibe meses AAAA-MM: hasta 12 contando los dos, sin días y con el entrenador como UUID', () => {
    const esquema = consultaPagosEntrenadoresSchema;
    expect(esquema.safeParse({}).success).toBe(true);
    expect(esquema.safeParse({ desde: '2026-01', hasta: '2026-12', entrenadorId: UUID }).success).toBe(true);
    expect(campos(esquema.safeParse({ desde: '2026-01', hasta: '2027-01' }))).toEqual(['desde']);
    expect(campos(esquema.safeParse({ desde: '2026-10', hasta: '2026-09' }))).toEqual(['desde']);
    expect(campos(esquema.safeParse({ desde: '2026-11-01' }))).toEqual(['desde']);
    expect(campos(esquema.safeParse({ hasta: '2026-13' }))).toEqual(['hasta']);
    expect(campos(esquema.safeParse({ desde: '1999-12' }))).toEqual(['desde']);
    expect(campos(esquema.safeParse({ entrenadorId: 'no-es-uuid' }))).toEqual(['entrenadorId']);
    expect(esquema.safeParse({ entrenadorId: [UUID, UUID] }).success).toBe(false);
    expect(esquema.safeParse({ academiaId: UUID }).success).toBe(false);
    expect(esquema.safeParse({ codigo: 'VERANO26' }).success).toBe(false);
  });

  const CABECERA = { desde: '2026-11-01', hasta: '2026-11-11', generadoEn: '2026-11-11T15:00:00.000Z' } as const;

  it('la respuesta de R8 es estricta: nombres y apellidos, sin DNI ni datos del comprobante', () => {
    const pago = {
      enviadoEn: '2026-11-05T15:15:00.000Z',
      metodo: 'YAPE',
      estado: 'PENDIENTE_VERIFICACION',
      monto: '42.00',
      persona: { nombres: 'Alicia', apellidos: 'Pendiente Uno' },
      concepto: 'INSCRIPCION',
      mes: '2026-11',
      numeroOperacion: 'ya-00-7101',
      fechaOperacion: '2026-11-05',
      verificadoPor: null,
      verificadoEn: null,
      motivoRechazo: null,
    };
    const base = {
      reporte: 'PAGOS_YAPE_TRANSFERENCIA',
      ...CABECERA,
      alcance: 'TODO',
      filtros: null,
      pagos: [pago],
      totales: { pendientes: { cantidad: 1, monto: '42.00' }, rechazados: { cantidad: 0, monto: '0.00' } },
    };
    expect(respuestaPagosYapeTransferenciaSchema.safeParse(base).success).toBe(true);
    expect(
      respuestaPagosYapeTransferenciaSchema.safeParse({
        ...base,
        pagos: [{ ...pago, persona: { ...pago.persona, dni: '12345678' } }],
      }).success,
    ).toBe(false);
    expect(
      respuestaPagosYapeTransferenciaSchema.safeParse({ ...base, pagos: [{ ...pago, estado: 'CONFIRMADO' }] }).success,
    ).toBe(false);
    expect(respuestaPagosYapeTransferenciaSchema.safeParse({ ...base, pagos: [{ ...pago, monto: 42 }] }).success).toBe(
      false,
    );
  });

  it('la respuesta de R9 trae una fila por código y los totales con montos en texto', () => {
    const base = {
      reporte: 'DESCUENTOS',
      ...CABECERA,
      alcance: 'TODO',
      filtros: { codigo: 'VERANO26' },
      codigos: [
        {
          codigo: 'VERANO26',
          tipo: 'PORCENTAJE',
          valor: '15.00',
          usos: 1,
          totalSinDescuento: '120.00',
          montoDescontado: '18.00',
          totalCobrado: '102.00',
        },
      ],
      usos: [
        {
          fecha: '2026-11-03',
          codigo: 'VERANO26',
          alumno: { nombres: 'Cajera', apellidos: 'Del cobro' },
          plan: 'Intermedio',
          mes: '2026-11',
          metodo: 'EFECTIVO',
          totalSinDescuento: '120.00',
          montoDescontado: '18.00',
          totalCobrado: '102.00',
        },
      ],
      totales: { usos: 1, totalSinDescuento: '120.00', montoDescontado: '18.00', totalCobrado: '102.00' },
    };
    expect(respuestaUsoDeDescuentosSchema.safeParse(base).success).toBe(true);
    expect(respuestaUsoDeDescuentosSchema.safeParse({ ...base, totales: { ...base.totales, usos: '1' } }).success).toBe(
      false,
    );
    expect(respuestaUsoDeDescuentosSchema.safeParse({ ...base, reporte: 'INGRESOS' }).success).toBe(false);
  });

  it('la respuesta de R14 lleva los meses como rango y los totales como montos', () => {
    const base = {
      reporte: 'PAGOS_ENTRENADORES',
      desde: '2026-09',
      hasta: '2026-11',
      generadoEn: CABECERA.generadoEn,
      alcance: 'TODO',
      filtros: null,
      pagos: [],
      porEntrenador: [],
      totales: { cantidad: 0, monto: '0.00', desdeCaja: '0.00', externo: '0.00' },
    };
    expect(respuestaPagosEntrenadoresSchema.safeParse(base).success).toBe(true);
    expect(respuestaPagosEntrenadoresSchema.safeParse({ ...base, desde: '2026-09-01' }).success).toBe(false);
    expect(
      respuestaPagosEntrenadoresSchema.safeParse({ ...base, totales: { ...base.totales, externo: 0 } }).success,
    ).toBe(false);
  });
});
