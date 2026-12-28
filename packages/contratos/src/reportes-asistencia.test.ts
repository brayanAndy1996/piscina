import { describe, expect, it } from 'vitest';
import {
  alumnoConMensualidadSchema,
  consultaAsistenciaAlumnoSchema,
  consultaAsistenciaGeneralSchema,
  consultaMensualidadesSchema,
  consultaOpcionesDeAsistenciaSchema,
  NOMBRES_DE_REPORTE_DE_ASISTENCIA,
  NOMBRES_DE_REPORTE,
  respuestaAsistenciaGeneralSchema,
  respuestaOpcionesDeAsistenciaSchema,
} from './index';

// Spec 034 (criterios 4, 11, 13, 15, 19, 21 y 34): las consultas estrictas de R4, R5, R7 y las opciones, y la forma de las respuestas.

const campos = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.success ? [] : (resultado.error?.issues.map((issue) => String(issue.path[0] ?? '')) ?? []);

const UUID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';

describe('los nombres de los reportes de asistencia (DT-1)', () => {
  it('son ocho (la 035b suma R6 al final), en el orden de la tabla del criterio 1, y los de dinero son aparte (seis de la 033 y uno de la 044)', () => {
    expect(NOMBRES_DE_REPORTE_DE_ASISTENCIA).toEqual([
      'ASISTENCIA_GENERAL',
      'ASISTENCIA_ALUMNO',
      'MENSUALIDADES',
      'CLASES_PARTICULARES',
      'OCUPACION_AFORO',
      'EXCEPCIONES',
      'CIERRES_RECUPERACIONES',
      'ASISTENCIA_ENTRENADORES',
    ]);
    expect(NOMBRES_DE_REPORTE).toHaveLength(7);
  });
});

describe('R4: la consulta (criterios 4, 11 y 15)', () => {
  it('acepta el rango y los cuatro filtros, todos opcionales', () => {
    expect(consultaAsistenciaGeneralSchema.safeParse({}).success).toBe(true);
    expect(
      consultaAsistenciaGeneralSchema.safeParse({
        desde: '2026-10-01',
        hasta: '2026-11-11',
        claseId: UUID,
        nivel: 'BASICO',
        horaInicio: '18:00',
        entrenadorId: UUID,
      }).success,
    ).toBe(true);
  });

  it('rechaza un parámetro de más (también academiaId), repetido o con forma inválida, con su campo', () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ academiaId: UUID }, ''],
      [{ x: '1' }, ''],
      [{ desde: ['2026-11-01', '2026-11-02'] }, 'desde'],
      [{ desde: '2026-11' }, 'desde'],
      [{ hasta: 'basura' }, 'hasta'],
      [{ desde: '1999-12-31' }, 'desde'],
      [{ claseId: 'no-es-uuid' }, 'claseId'],
      [{ claseId: '' }, 'claseId'],
      [{ nivel: 'basico' }, 'nivel'],
      [{ nivel: 'EXPERTO' }, 'nivel'],
      [{ horaInicio: '25:00' }, 'horaInicio'],
      [{ horaInicio: '18' }, 'horaInicio'],
      [{ horaInicio: '18:00:00' }, 'horaInicio'],
      [{ horaInicio: ['18:00', '19:00'] }, 'horaInicio'],
      [{ entrenadorId: 'no-es-uuid' }, 'entrenadorId'],
      [{ estado: 'AL_DIA' }, ''],
      [{ alumnoId: UUID }, ''],
      [{ mes: '2026-11' }, ''],
    ];
    for (const [consulta, campo] of casos) {
      const resultado = consultaAsistenciaGeneralSchema.safeParse(consulta);
      expect(resultado.success, JSON.stringify(consulta)).toBe(false);
      if (campo !== '') expect(campos(resultado), JSON.stringify(consulta)).toContain(campo);
    }
  });

  it('con los dos extremos, el rango invertido o de más de 12 meses es un error en desde', () => {
    expect(campos(consultaAsistenciaGeneralSchema.safeParse({ desde: '2026-11-11', hasta: '2026-11-01' }))).toEqual([
      'desde',
    ]);
    expect(campos(consultaAsistenciaGeneralSchema.safeParse({ desde: '2025-11-01', hasta: '2026-11-01' }))).toEqual([
      'desde',
    ]);
    expect(consultaAsistenciaGeneralSchema.safeParse({ desde: '2025-11-12', hasta: '2026-11-11' }).success).toBe(true);
    expect(consultaAsistenciaGeneralSchema.safeParse({ desde: '2026-11-11', hasta: '2026-11-11' }).success).toBe(true);
  });
});

describe('R5: la consulta (criterios 8, 11 a y 19)', () => {
  it('exige alumnoId y acepta el rango de meses; un alumnoId que no es UUID no es un 400 (es el 404 del alumno)', () => {
    expect(consultaAsistenciaAlumnoSchema.safeParse({ alumnoId: UUID }).success).toBe(true);
    expect(consultaAsistenciaAlumnoSchema.safeParse({ alumnoId: 'no-es-un-uuid' }).success).toBe(true);
    expect(
      consultaAsistenciaAlumnoSchema.safeParse({ alumnoId: UUID, desde: '2026-10', hasta: '2026-11' }).success,
    ).toBe(true);
    expect(campos(consultaAsistenciaAlumnoSchema.safeParse({ desde: '2026-10' }))).toContain('alumnoId');
    expect(campos(consultaAsistenciaAlumnoSchema.safeParse({ alumnoId: [UUID, UUID] }))).toContain('alumnoId');
  });

  it('rechaza lo que no es de su contrato y los meses mal escritos o pasados de 12', () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ alumnoId: UUID, claseId: UUID }, ''],
      [{ alumnoId: UUID, nivel: 'BASICO' }, ''],
      [{ alumnoId: UUID, mes: '2026-11' }, ''],
      [{ alumnoId: UUID, desde: '2026-11-01' }, 'desde'],
      [{ alumnoId: UUID, desde: '2026-13' }, 'desde'],
      [{ alumnoId: UUID, hasta: '2026-1' }, 'hasta'],
      [{ alumnoId: UUID, desde: '1999-12' }, 'desde'],
      [{ alumnoId: UUID, desde: '2026-11', hasta: '2026-10' }, 'desde'],
      [{ alumnoId: UUID, desde: '2025-11', hasta: '2026-11' }, 'desde'],
    ];
    for (const [consulta, campo] of casos) {
      const resultado = consultaAsistenciaAlumnoSchema.safeParse(consulta);
      expect(resultado.success, JSON.stringify(consulta)).toBe(false);
      if (campo !== '') expect(campos(resultado), JSON.stringify(consulta)).toContain(campo);
    }
    expect(
      consultaAsistenciaAlumnoSchema.safeParse({ alumnoId: UUID, desde: '2025-12', hasta: '2026-11' }).success,
    ).toBe(true);
  });
});

describe('R7: la consulta (criterios 11 b y 21)', () => {
  it('acepta el mes y los cuatro filtros, todos opcionales', () => {
    expect(consultaMensualidadesSchema.safeParse({}).success).toBe(true);
    expect(
      consultaMensualidadesSchema.safeParse({
        mes: '2026-11',
        estado: 'VENCIDO',
        planId: UUID,
        nivel: 'BASICO',
        claseId: UUID,
      }).success,
    ).toBe(true);
    expect(consultaMensualidadesSchema.safeParse({ mes: '2000-01' }).success).toBe(true);
  });

  it('rechaza lo que no es de su contrato, repetido o con forma inválida, con su campo', () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ mes: 'basura' }, 'mes'],
      [{ mes: '2026-13' }, 'mes'],
      [{ mes: '1999-12' }, 'mes'],
      [{ mes: '2026-11-01' }, 'mes'],
      [{ mes: ['2026-11', '2026-10'] }, 'mes'],
      [{ estado: 'BITCOIN' }, 'estado'],
      [{ estado: 'al_dia' }, 'estado'],
      [{ estado: '' }, 'estado'],
      [{ planId: 'no-es-uuid' }, 'planId'],
      [{ nivel: 'EXPERTO' }, 'nivel'],
      [{ claseId: 'no-es-uuid' }, 'claseId'],
      [{ desde: '2026-11-01' }, ''],
      [{ hasta: '2026-11-11' }, ''],
      [{ alumnoId: UUID }, ''],
      [{ entrenadorId: UUID }, ''],
    ];
    for (const [consulta, campo] of casos) {
      const resultado = consultaMensualidadesSchema.safeParse(consulta);
      expect(resultado.success, JSON.stringify(consulta)).toBe(false);
      if (campo !== '') expect(campos(resultado), JSON.stringify(consulta)).toContain(campo);
    }
  });
});

describe('las opciones (criterio 34)', () => {
  it('no reciben ningún parámetro', () => {
    expect(consultaOpcionesDeAsistenciaSchema.safeParse({}).success).toBe(true);
    expect(consultaOpcionesDeAsistenciaSchema.safeParse({ desde: '2026-11-01' }).success).toBe(false);
    expect(consultaOpcionesDeAsistenciaSchema.safeParse({ x: ['1', '2'] }).success).toBe(false);
  });

  it('la respuesta es estricta: sin DNI ni alumnos', () => {
    const base = {
      reportes: ['ASISTENCIA_GENERAL'],
      clases: [
        {
          id: UUID,
          nivel: 'BASICO',
          diaSemana: 1,
          horaInicio: '18:00',
          horaFin: '19:00',
          activa: true,
          entrenador: { nombres: 'Mario', apellidos: 'Castro' },
        },
      ],
      entrenadores: [{ id: UUID, nombres: 'Mario', apellidos: 'Castro' }],
      planes: [{ id: UUID, nombre: 'Plan', activo: true }],
    };
    expect(respuestaOpcionesDeAsistenciaSchema.safeParse(base).success).toBe(true);
    expect(
      respuestaOpcionesDeAsistenciaSchema.safeParse({
        ...base,
        entrenadores: [{ id: UUID, nombres: 'Mario', apellidos: 'Castro', dni: '12345678' }],
      }).success,
    ).toBe(false);
  });
});

describe('las respuestas son estrictas (criterios 9, 15 y 21)', () => {
  const sesion = {
    fecha: '2026-11-02',
    tipo: 'NORMAL',
    clase: { id: UUID, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
    horaInicio: '18:00',
    horaFin: '19:00',
    entrenador: { nombres: 'Mario', apellidos: 'Castro' },
    asistentes: 3,
    puntuales: 2,
    tardes: 1,
    deOtroHorario: 1,
    recuperando: 0,
    faltas: 1,
  };
  const cabecera = {
    reporte: 'ASISTENCIA_GENERAL',
    desde: '2026-10-01',
    hasta: '2026-11-11',
    generadoEn: '2026-11-11T15:00:00.000Z',
    alcance: 'TODO',
    filtros: null,
  };
  const totales = {
    sesiones: 1,
    asistentes: 3,
    puntuales: 2,
    tardes: 1,
    deOtroHorario: 1,
    recuperando: 0,
    faltas: 1,
    promedioPorSesion: '3.0',
    porcentajeOcupacion: '15.0',
  };

  it('R4 acepta su forma y rechaza una sesión con el nombre de un alumno o un porcentaje con coma flotante larga', () => {
    const hora = {
      diaSemana: 1,
      horaInicio: '18:00',
      fechas: 2,
      cupo: 50,
      asistentes: 50,
      promedioPorFecha: '25.0',
      porcentajeOcupacion: '50.0',
    };
    const respuesta = { ...cabecera, sesiones: [sesion], porClase: [], porHora: [hora], totales };
    expect(respuestaAsistenciaGeneralSchema.safeParse(respuesta).success).toBe(true);
    expect(
      respuestaAsistenciaGeneralSchema.safeParse({ ...respuesta, sesiones: [{ ...sesion, alumno: 'Ana Zapata' }] })
        .success,
    ).toBe(false);
    expect(
      respuestaAsistenciaGeneralSchema.safeParse({
        ...respuesta,
        porHora: [{ ...hora, porcentajeOcupacion: '50.000000001' }],
      }).success,
    ).toBe(false);
    expect(respuestaAsistenciaGeneralSchema.safeParse({ ...respuesta, porHora: null }).success).toBe(true);
    expect(respuestaAsistenciaGeneralSchema.safeParse({ ...respuesta, alcance: 'PROPIO' }).success).toBe(false);
  });

  it('R7: un alumno lleva solo alumnoId, nombres, apellidos, nivel, estado, mesPagado, su mensualidad y la siguiente; sin montos ni DNI', () => {
    const alumno = {
      alumnoId: UUID,
      nombres: 'Ana',
      apellidos: 'Zapata',
      nivel: 'BASICO',
      estado: 'POR_VENCER',
      mesPagado: true,
      mensualidad: {
        mes: '2026-11',
        plan: { nombre: 'Plan 3 por semana' },
        clases: [{ diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
        clasesUsadas: 3,
        clasesTotales: 12,
      },
      siguiente: null,
    };
    expect(alumnoConMensualidadSchema.safeParse(alumno).success).toBe(true);
    expect(alumnoConMensualidadSchema.safeParse({ ...alumno, monto: '120.00' }).success).toBe(false);
    expect(alumnoConMensualidadSchema.safeParse({ ...alumno, dni: '12345678' }).success).toBe(false);
  });
});
