import { describe, expect, it } from 'vitest';
import {
  cierreDeReporteDeAsistenciaSchema,
  claseParticularDeReporteSchema,
  consultaCierresYRecuperacionesSchema,
  consultaClasesParticularesDeReporteSchema,
  consultaExcepcionesSchema,
  consultaOcupacionDeAforoSchema,
  errorDelRangoConFuturo,
  excepcionDeReporteSchema,
  ocupacionPorHoraDeReporteSchema,
  rangoConFuturo,
  respuestaCierresYRecuperacionesSchema,
  respuestaClasesParticularesDeReporteSchema,
  respuestaOcupacionDeAforoSchema,
  ultimoDiaDelMesDeHoy,
} from './index';

// Spec 034b (criterios 4, 11, 23, 25, 27 y 29): las consultas estrictas de R10, R11, R13 y R15, el periodo con futuro acotado y la forma de las respuestas.

const campos = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.success ? [] : (resultado.error?.issues.map((issue) => String(issue.path[0] ?? '')) ?? []);

const UUID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const persona = { nombres: 'Ana', apellidos: 'Zapata' };
const clase = { id: UUID, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' };

describe('el periodo de R10 y R15 con el futuro acotado (criterio 11 d)', () => {
  it('sin hasta, el último día del mes de hoy; sin desde, el día 1 del mes de hasta', () => {
    expect(ultimoDiaDelMesDeHoy('2026-11-11')).toBe('2026-11-30');
    expect(ultimoDiaDelMesDeHoy('2028-02-10')).toBe('2028-02-29');
    expect(ultimoDiaDelMesDeHoy('2026-12-31')).toBe('2026-12-31');
    expect(rangoConFuturo({}, '2026-11-11')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(rangoConFuturo({ hasta: '2026-12-31' }, '2026-11-11')).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(rangoConFuturo({ desde: '2026-11-05' }, '2026-11-11')).toEqual({ desde: '2026-11-05', hasta: '2026-11-30' });
  });

  it('hasta puede ser futuro, como mucho hoy + 12 meses − 1 día', () => {
    const hoy = '2026-11-11';
    expect(errorDelRangoConFuturo({ desde: '2027-11-01', hasta: '2027-11-10' }, hoy)).toBeNull();
    expect(errorDelRangoConFuturo({ desde: '2026-11-01', hasta: '2027-11-10' }, hoy)?.campo).toBe('desde');
    expect(errorDelRangoConFuturo({ desde: '2026-11-11', hasta: '2027-11-10' }, hoy)).toBeNull();
    expect(errorDelRangoConFuturo({ desde: '2027-01-01', hasta: '2027-11-11' }, hoy)?.campo).toBe('hasta');
    expect(errorDelRangoConFuturo({ desde: '2026-12-15', hasta: '2026-11-30' }, hoy)?.campo).toBe('desde');
    expect(errorDelRangoConFuturo({ desde: '2025-11-01', hasta: '2026-11-01' }, hoy)?.campo).toBe('desde');
  });
});

describe('R10 y R15: las consultas (criterios 4, 11 y 23)', () => {
  it('R10 acepta el rango, el entrenador y el estado, todos opcionales, y un hasta futuro (lo acota la API con el reloj)', () => {
    expect(consultaClasesParticularesDeReporteSchema.safeParse({}).success).toBe(true);
    expect(
      consultaClasesParticularesDeReporteSchema.safeParse({
        desde: '2026-11-01',
        hasta: '2027-10-31',
        entrenadorId: UUID,
        estado: 'PAGADA',
      }).success,
    ).toBe(true);
  });

  it('R10 rechaza lo que no es de su contrato, repetido o con forma inválida, con su campo', () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ academiaId: UUID }, ''],
      [{ claseId: UUID }, ''],
      [{ tipo: 'RECUPERABLE' }, ''],
      [{ estado: 'pagada' }, 'estado'],
      [{ estado: 'BITCOIN' }, 'estado'],
      [{ estado: ['CREADA', 'PAGADA'] }, 'estado'],
      [{ entrenadorId: 'no-es-uuid' }, 'entrenadorId'],
      [{ desde: 'basura' }, 'desde'],
      [{ desde: '1999-12-31' }, 'desde'],
      [{ desde: '2026-11-11', hasta: '2026-11-01' }, 'desde'],
      [{ desde: '2025-11-01', hasta: '2026-11-01' }, 'desde'],
    ];
    for (const [consulta, campo] of casos) {
      const resultado = consultaClasesParticularesDeReporteSchema.safeParse(consulta);
      expect(resultado.success, JSON.stringify(consulta)).toBe(false);
      if (campo !== '') expect(campos(resultado), JSON.stringify(consulta)).toContain(campo);
    }
  });

  it('R15 acepta solo desde y hasta', () => {
    expect(consultaCierresYRecuperacionesSchema.safeParse({ desde: '2026-11-01', hasta: '2026-11-30' }).success).toBe(
      true,
    );
    for (const consulta of [
      { estado: 'VIGENTE' },
      { claseId: UUID },
      { mes: '2026-11' },
      { desde: ['2026-11-01', '2026-11-02'] },
    ]) {
      expect(consultaCierresYRecuperacionesSchema.safeParse(consulta).success, JSON.stringify(consulta)).toBe(false);
    }
  });
});

describe('R11 y R13: las consultas (criterios 4, 11 c y 25)', () => {
  it('R11 no tiene periodo: mes, desde y hasta son errores; acepta el día y la hora', () => {
    expect(consultaOcupacionDeAforoSchema.parse({ diaSemana: '3', horaInicio: '18:00' })).toEqual({
      diaSemana: 3,
      horaInicio: '18:00',
    });
    for (const consulta of [
      { mes: '2026-11' },
      { desde: '2026-11-01' },
      { hasta: '2026-11-11' },
      { horaInicio: '25:00' },
      { diaSemana: '7' },
      { claseId: UUID },
      { nivel: 'BASICO' },
      { entrenadorId: UUID },
    ]) {
      expect(consultaOcupacionDeAforoSchema.safeParse(consulta).success, JSON.stringify(consulta)).toBe(false);
    }
  });

  it('R13 acepta el rango y el tipo, y rechaza un tipo que no existe', () => {
    for (const tipo of ['RECUPERABLE', 'RECUPERACION', 'FUERA_HORARIO', 'AJUSTE_MONTO']) {
      expect(consultaExcepcionesSchema.safeParse({ tipo }).success, tipo).toBe(true);
    }
    for (const consulta of [
      { tipo: 'recuperable' },
      { tipo: 'BITCOIN' },
      { tipo: ['RECUPERABLE', 'RECUPERACION'] },
      { estado: 'X' },
    ]) {
      expect(consultaExcepcionesSchema.safeParse(consulta).success, JSON.stringify(consulta)).toBe(false);
    }
  });
});

describe('las respuestas de R10, R11, R13 y R15 (criterios 9, 23, 25, 27 y 29)', () => {
  const cabecera = (reporte: string) => ({
    reporte,
    desde: '2026-11-01',
    hasta: '2026-11-30',
    generadoEn: '2026-11-11T15:00:00.000Z',
    alcance: 'TODO',
    filtros: null,
  });

  it('R10: una clase lleva el último pago solo con método, estado y monto, y los montos son texto con dos decimales', () => {
    const fila = {
      fecha: '2026-11-05',
      horaInicio: '10:00',
      horaFin: '11:00',
      duracionMinutos: 60,
      alumno: persona,
      entrenador: persona,
      estado: 'REALIZADA',
      precio: '50.00',
      pago: { metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: '50.00' },
    };
    expect(claseParticularDeReporteSchema.safeParse(fila).success).toBe(true);
    expect(claseParticularDeReporteSchema.safeParse({ ...fila, pago: null }).success).toBe(true);
    expect(claseParticularDeReporteSchema.safeParse({ ...fila, precio: 50 }).success).toBe(false);
    expect(claseParticularDeReporteSchema.safeParse({ ...fila, precio: '50' }).success).toBe(false);
    expect(
      claseParticularDeReporteSchema.safeParse({ ...fila, pago: { ...fila.pago, numeroOperacion: '123456' } }).success,
    ).toBe(false);
    expect(claseParticularDeReporteSchema.safeParse({ ...fila, alumno: { ...persona, dni: '12345678' } }).success).toBe(
      false,
    );
    const cero = {
      generadas: 0,
      autorizadas: 0,
      cobradas: 0,
      realizadas: 0,
      canceladas: 0,
      montoCobrado: '0.00',
    };
    expect(
      respuestaClasesParticularesDeReporteSchema.safeParse({
        ...cabecera('CLASES_PARTICULARES'),
        clases: [fila],
        porEntrenador: [{ entrenador: persona, ...cero }],
        totales: cero,
      }).success,
    ).toBe(true);
  });

  it('R11: una hora lleva sus cifras y un porcentaje con un decimal; el reporte es de un mes', () => {
    const fila = {
      diaSemana: 1,
      horaInicio: '18:00',
      horaFin: '19:00',
      cupo: 20,
      pagados: 4,
      reservados: 2,
      extras: 0,
      ocupados: 6,
      libres: 14,
      porcentajeOcupacion: '30.0',
    };
    expect(ocupacionPorHoraDeReporteSchema.safeParse(fila).success).toBe(true);
    expect(ocupacionPorHoraDeReporteSchema.safeParse({ ...fila, porcentajeOcupacion: '30' }).success).toBe(false);
    expect(ocupacionPorHoraDeReporteSchema.safeParse({ ...fila, libres: -1 }).success).toBe(false);
    const respuesta = {
      ...cabecera('OCUPACION_AFORO'),
      desde: '2026-11',
      hasta: '2026-11',
      horas: [fila],
      totales: { horas: 1, cupo: 20, ocupados: 6, libres: 14, porcentajeOcupacion: '30.0' },
    };
    expect(respuestaOcupacionDeAforoSchema.safeParse(respuesta).success).toBe(true);
    expect(respuestaOcupacionDeAforoSchema.safeParse({ ...respuesta, desde: '2026-11-01' }).success).toBe(false);
  });

  it('R13: el detalle depende del tipo y no admite campos de otro tipo', () => {
    const base = {
      fecha: '2026-11-03',
      hora: '10:00',
      alumno: persona,
      registradoPor: persona,
      motivo: 'Por enfermedad',
    };
    const recuperable = {
      ...base,
      tipo: 'RECUPERABLE',
      detalle: { mesOrigen: '2026-10', cantidad: 2, usadas: 1, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
    };
    const ajuste = {
      ...base,
      tipo: 'AJUSTE_MONTO',
      detalle: {
        mes: '2026-11',
        plan: { nombre: 'Plan 3 por semana' },
        montoCalculado: '120.00',
        montoAnterior: null,
        montoAjustado: '100.00',
      },
    };
    expect(excepcionDeReporteSchema.safeParse(recuperable).success).toBe(true);
    expect(excepcionDeReporteSchema.safeParse(ajuste).success).toBe(true);
    expect(excepcionDeReporteSchema.safeParse({ ...ajuste, detalle: recuperable.detalle }).success).toBe(false);
    expect(excepcionDeReporteSchema.safeParse({ ...recuperable, tipo: 'RECUPERACION' }).success).toBe(false);
    expect(
      excepcionDeReporteSchema.safeParse({
        ...base,
        motivo: null,
        tipo: 'RECUPERACION',
        detalle: { clase, fecha: '2026-11-16', estado: 'PENDIENTE' },
      }).success,
    ).toBe(true);
    expect(
      excepcionDeReporteSchema.safeParse({
        ...base,
        tipo: 'FUERA_HORARIO',
        detalle: { clase, horaLlegada: '18:05' },
      }).success,
    ).toBe(true);
    expect(
      excepcionDeReporteSchema.safeParse({ ...ajuste, detalle: { ...ajuste.detalle, montoAjustado: 100 } }).success,
    ).toBe(false);
    expect(excepcionDeReporteSchema.safeParse({ ...ajuste, alumno: { ...persona, dni: '12345678' } }).success).toBe(
      false,
    );
  });

  it('R15: un cierre anulado lleva su anulación y la lista de clases vacía; las clases afectadas llevan solo la cantidad de alumnos', () => {
    const afectada = {
      clase,
      entrenador: persona,
      alumnosAfectados: 3,
      recuperacion: { fecha: '2026-11-21', horaInicio: '10:00', horaFin: '11:00' },
    };
    const cierre = {
      fecha: '2026-11-16',
      todoElDia: true,
      horaInicio: null,
      horaFin: null,
      motivo: 'FERIADO',
      detalle: null,
      estado: 'VIGENTE',
      anulacion: null,
      clases: [afectada, { ...afectada, recuperacion: null }],
    };
    expect(cierreDeReporteDeAsistenciaSchema.safeParse(cierre).success).toBe(true);
    expect(
      cierreDeReporteDeAsistenciaSchema.safeParse({
        ...cierre,
        estado: 'ANULADO',
        anulacion: { en: '2026-11-08T15:00:00.000Z', motivo: 'Se anuló' },
        clases: [],
      }).success,
    ).toBe(true);
    expect(
      cierreDeReporteDeAsistenciaSchema.safeParse({ ...cierre, clases: [{ ...afectada, alumnos: [persona] }] }).success,
    ).toBe(false);
    expect(
      respuestaCierresYRecuperacionesSchema.safeParse({
        ...cabecera('CIERRES_RECUPERACIONES'),
        cierres: [cierre],
        totales: { cierres: 1, anulados: 0, clasesAfectadas: 2, conRecuperacion: 1, sinRecuperacion: 1 },
      }).success,
    ).toBe(true);
  });
});
