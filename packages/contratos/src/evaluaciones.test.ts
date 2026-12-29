import { describe, expect, it } from 'vitest';
import {
  aprobarCambioNivelSchema,
  bandejaCambiosDeNivelSchema,
  ESTILOS,
  evaluacionSchema,
  formatearTiempo,
  guardarEvaluacionSchema,
  miProgresoSchema,
  nivelesPorEstilo,
  progresoDelEntrenadorSchema,
  progresoDelPersonalSchema,
  rechazarCambioNivelSchema,
  recomendarNivelSchema,
  tiempoDesdeTexto,
  tiempoEnCentesimasSchema,
} from './index';

// Spec 013, criterios 13 y 26 (pruebas obligatorias): los niveles por estilo, los tiempos y los contratos de las evaluaciones y del cambio de nivel.

const ID_1 = '5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11';
const ID_2 = '6c6d2c1f-1e4a-4d54-8eab-1c408f5b7b22';

const SIN_ESTILOS = { crol: null, espalda: null, pecho: null, mariposa: null };
const evaluacion = (mes: string, actualizadaEn: string, sobre: Record<string, unknown> = {}) => ({
  mes,
  actualizadaEn,
  ...SIN_ESTILOS,
  ...sobre,
});

describe('nivelesPorEstilo (criterio 13)', () => {
  it('sin evaluaciones, los cuatro estilos son null', () => {
    expect(nivelesPorEstilo([])).toEqual(SIN_ESTILOS);
  });

  it('un estilo evaluado en octubre y «Sin evaluar» en noviembre conserva el de octubre (DR-5)', () => {
    const niveles = nivelesPorEstilo([
      evaluacion('2026-10', '2026-10-20T15:00:00.000Z', { crol: 'BASICO', espalda: 'INTERMEDIO' }),
      evaluacion('2026-11', '2026-11-10T15:00:00.000Z', { crol: 'INTERMEDIO', espalda: null }),
    ]);

    expect(niveles).toEqual({ crol: 'INTERMEDIO', espalda: 'INTERMEDIO', pecho: null, mariposa: null });
  });

  it('dos evaluaciones del mismo mes de dos entrenadores: gana la de actualizadaEn mayor, en cualquier orden de la lista', () => {
    const vieja = evaluacion('2026-11', '2026-11-10T15:00:00.000Z', { crol: 'BASICO', pecho: 'AVANZADO' });
    const nueva = evaluacion('2026-11', '2026-11-12T15:00:00.000Z', { crol: 'INTERMEDIO' });

    const esperado = { crol: 'INTERMEDIO', espalda: null, pecho: 'AVANZADO', mariposa: null };
    expect(nivelesPorEstilo([vieja, nueva])).toEqual(esperado);
    expect(nivelesPorEstilo([nueva, vieja])).toEqual(esperado);
  });

  it('el mes manda sobre actualizadaEn: una de octubre corregida después no gana a una de noviembre', () => {
    const octubreCorregida = evaluacion('2026-10', '2026-11-20T15:00:00.000Z', { crol: 'AVANZADO' });
    const noviembre = evaluacion('2026-11', '2026-11-05T15:00:00.000Z', { crol: 'BASICO' });

    expect(nivelesPorEstilo([octubreCorregida, noviembre]).crol).toBe('BASICO');
    expect(nivelesPorEstilo([noviembre, octubreCorregida]).crol).toBe('BASICO');
  });

  it('el año cuenta: diciembre de 2025 es anterior a enero de 2026', () => {
    const niveles = nivelesPorEstilo([
      evaluacion('2025-12', '2026-01-30T15:00:00.000Z', { crol: 'AVANZADO' }),
      evaluacion('2026-01', '2026-01-02T15:00:00.000Z', { crol: 'BASICO' }),
    ]);

    expect(niveles.crol).toBe('BASICO');
  });

  it('el nivel general no interviene (D-15): solo se miran los cuatro estilos', () => {
    const conGeneral = {
      ...evaluacion('2026-11', '2026-11-10T15:00:00.000Z', { mariposa: 'AVANZADO' }),
      nivel: 'BASICO',
    };

    expect(nivelesPorEstilo([conGeneral])).toEqual({ ...SIN_ESTILOS, mariposa: 'AVANZADO' });
  });

  it('no cambia la lista recibida', () => {
    const lista = [
      evaluacion('2026-10', '2026-10-20T15:00:00.000Z', { crol: 'BASICO' }),
      evaluacion('2026-11', '2026-11-10T15:00:00.000Z', { crol: 'AVANZADO' }),
    ];
    const copia = structuredClone(lista);

    nivelesPorEstilo(lista);

    expect(lista).toEqual(copia);
  });
});

describe('los tiempos (criterio 26)', () => {
  it('formatearTiempo: 1845 es «18,45 s» y 6530 es «1:05,30»', () => {
    expect(formatearTiempo(1845)).toBe('18,45 s');
    expect(formatearTiempo(6530)).toBe('1:05,30');
  });

  it.each([
    [100, '1,00 s'],
    [101, '1,01 s'],
    [5999, '59,99 s'],
    [6000, '1:00,00'],
    [6001, '1:00,01'],
    [59_999, '9:59,99'],
  ])('formatearTiempo(%i) es %s', (centesimas, texto) => {
    expect(formatearTiempo(centesimas)).toBe(texto);
  });

  it('el esquema acepta de 100 a 59 999 centésimas enteras y rechaza el resto', () => {
    for (const valor of [100, 1845, 59_999])
      expect(tiempoEnCentesimasSchema.safeParse(valor).success, String(valor)).toBe(true);
    for (const valor of [99, 0, -1, 60_000, 18.45, Number.NaN, '1845', null]) {
      expect(tiempoEnCentesimasSchema.safeParse(valor).success, String(valor)).toBe(false);
    }
  });

  it.each([
    ['18,45', 1845],
    ['18.45', 1845],
    ['18,4', 1840],
    ['18', 1800],
    ['1:05,30', 6530],
    ['1:05', 6500],
    ['0:59,99', 5999],
    [' 18,45 ', 1845],
  ])('tiempoDesdeTexto(%s) es %i', (texto, esperado) => {
    expect(tiempoDesdeTexto(texto)).toBe(esperado);
  });

  it.each(['', 'abc', '18,456', '1:75', '1:2:3', '-5', '18,', ',45', '1e3'])(
    'tiempoDesdeTexto(%s) es null',
    (texto) => {
      expect(tiempoDesdeTexto(texto)).toBeNull();
    },
  );

  it('tiempoDesdeTexto y formatearTiempo son inversos en los tiempos válidos', () => {
    for (const centesimas of [100, 1845, 5999, 6000, 6530, 59_999]) {
      const texto = formatearTiempo(centesimas).replace(' s', '');
      expect(tiempoDesdeTexto(texto), texto).toBe(centesimas);
    }
  });
});

const cuerpoValido = {
  mes: '2026-11',
  crol: 'INTERMEDIO',
  espalda: 'BASICO',
  pecho: null,
  mariposa: null,
  resistencia: 'INTERMEDIO',
  respiracion: null,
  tiempo25m: 1845,
  tiempo50m: null,
  observaciones: 'Mejoró la patada en crol',
};

describe('guardarEvaluacionSchema (criterios 7, 9 y 26)', () => {
  it('acepta un cuerpo válido y recorta las observaciones', () => {
    const resultado = guardarEvaluacionSchema.safeParse({ ...cuerpoValido, observaciones: '  Mejoró  ' });

    expect(resultado.success).toBe(true);
    expect(resultado.data?.observaciones).toBe('Mejoró');
  });

  it.each(['entrenadorId', 'alumnoId', 'academiaId', 'anio', 'id'])('rechaza la clave de más %s', (clave) => {
    expect(guardarEvaluacionSchema.safeParse({ ...cuerpoValido, [clave]: ID_1 }).success).toBe(false);
  });

  it('rechaza una evaluación con los nueve campos en null, con el campo evaluacion', () => {
    const vacia = {
      ...cuerpoValido,
      crol: null,
      espalda: null,
      resistencia: null,
      tiempo25m: null,
      observaciones: null,
    };

    const resultado = guardarEvaluacionSchema.safeParse(vacia);

    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues.map((problema) => problema.path.join('.'))).toEqual(['evaluacion']);
  });

  it.each(ESTILOS)('con solo %s evaluado, basta', (estilo) => {
    const solo = {
      mes: '2026-11',
      crol: null,
      espalda: null,
      pecho: null,
      mariposa: null,
      resistencia: null,
      respiracion: null,
      tiempo25m: null,
      tiempo50m: null,
      observaciones: null,
      [estilo]: 'BASICO',
    };

    expect(guardarEvaluacionSchema.safeParse(solo).success).toBe(true);
  });

  it.each([
    ['un estilo fuera de la escala', { crol: 'EXPERTO' }, 'crol'],
    ['un nivel en minúsculas', { espalda: 'basico' }, 'espalda'],
    ['la resistencia fuera de la escala', { resistencia: 'ALTA' }, 'resistencia'],
    ['la respiración fuera de la escala', { respiracion: 3 }, 'respiracion'],
    ['un tiempo de 99 centésimas', { tiempo25m: 99 }, 'tiempo25m'],
    ['un tiempo de 60 000 centésimas', { tiempo50m: 60_000 }, 'tiempo50m'],
    ['un tiempo con decimales', { tiempo25m: 18.45 }, 'tiempo25m'],
    ['un tiempo como texto', { tiempo25m: '1845' }, 'tiempo25m'],
    ['observaciones de 1 001 caracteres', { observaciones: 'a'.repeat(1001) }, 'observaciones'],
    ['observaciones solo con espacios', { observaciones: '    ' }, 'observaciones'],
    ['observaciones con un salto de línea', { observaciones: 'Una\nlínea' }, 'observaciones'],
    ['un mes mal formado', { mes: '2026-13' }, 'mes'],
    ['un mes sin cero', { mes: '2026-1' }, 'mes'],
    ['sin mes', { mes: undefined }, 'mes'],
  ])('rechaza %s, con su campo', (_nombre, sobre, campo) => {
    const resultado = guardarEvaluacionSchema.safeParse({ ...cuerpoValido, ...sobre });

    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues.map((problema) => problema.path[0])).toContain(campo);
  });

  it('acepta observaciones de 1 y de 1 000 caracteres y tiempos de 100 y de 59 999', () => {
    for (const sobre of [
      { observaciones: 'x' },
      { observaciones: 'a'.repeat(1000) },
      { tiempo25m: 100, tiempo50m: 59_999 },
    ]) {
      expect(guardarEvaluacionSchema.safeParse({ ...cuerpoValido, ...sobre }).success).toBe(true);
    }
  });

  describe('el tiempo de 50 m es mayor que el de 25 m (D-32)', () => {
    it.each([
      ['igual al de 25 m', { tiempo25m: 1845, tiempo50m: 1845 }],
      ['menor que el de 25 m', { tiempo25m: 4020, tiempo50m: 1845 }],
      ['una centésima menor', { tiempo25m: 2000, tiempo50m: 1999 }],
    ])('rechaza un tiempo de 50 m %s, con el campo tiempo50m', (_nombre, tiempos) => {
      const resultado = guardarEvaluacionSchema.safeParse({ ...cuerpoValido, ...tiempos });

      expect(resultado.success).toBe(false);
      expect(resultado.error?.issues.map((problema) => problema.path.join('.'))).toEqual(['tiempo50m']);
      expect(resultado.error?.issues[0]?.message).toBe('El tiempo de 50 m debe ser mayor que el de 25 m.');
    });

    it.each([
      ['mayor que el de 25 m', { tiempo25m: 1845, tiempo50m: 4020 }],
      ['una centésima mayor', { tiempo25m: 2000, tiempo50m: 2001 }],
      ['sin el de 25 m', { tiempo25m: null, tiempo50m: 1000 }],
      ['sin el de 50 m', { tiempo25m: 4020, tiempo50m: null }],
      ['sin ninguno de los dos', { tiempo25m: null, tiempo50m: null }],
    ])('acepta los tiempos %s', (_nombre, tiempos) => {
      expect(guardarEvaluacionSchema.safeParse({ ...cuerpoValido, ...tiempos }).success).toBe(true);
    });

    it('con un tiempo fuera de rango da el error de rango y no el de orden', () => {
      const resultado = guardarEvaluacionSchema.safeParse({ ...cuerpoValido, tiempo25m: 2000, tiempo50m: 99 });

      expect(resultado.error?.issues.map((problema) => problema.message)).toEqual([
        'El tiempo debe ser de al menos 1,00 segundo.',
      ]);
    });
  });
});

describe('recomendarNivelSchema, rechazarCambioNivelSchema y aprobarCambioNivelSchema (criterios 14, 17 y 18)', () => {
  it('recomendar: acepta nivel y motivo de 3 a 300 caracteres; rechaza claves de más, un nivel inválido y un motivo corto o largo', () => {
    expect(recomendarNivelSchema.safeParse({ nivelPropuesto: 'INTERMEDIO', motivo: 'abc' }).success).toBe(true);
    expect(recomendarNivelSchema.safeParse({ nivelPropuesto: 'INTERMEDIO', motivo: 'a'.repeat(300) }).success).toBe(
      true,
    );
    for (const malo of [
      { nivelPropuesto: 'EXPERTO', motivo: 'abc' },
      { nivelPropuesto: 'INTERMEDIO', motivo: 'ab' },
      { nivelPropuesto: 'INTERMEDIO', motivo: '  ab  ' },
      { nivelPropuesto: 'INTERMEDIO', motivo: 'a'.repeat(301) },
      { nivelPropuesto: 'INTERMEDIO', motivo: 'abc', alumnoId: ID_1 },
      { nivelPropuesto: 'INTERMEDIO', motivo: 'abc', nivelActual: 'BASICO' },
      { motivo: 'abc' },
    ]) {
      expect(recomendarNivelSchema.safeParse(malo).success, JSON.stringify(malo)).toBe(false);
    }
  });

  it('rechazar: motivo de 3 a 200 caracteres y ninguna clave más', () => {
    expect(rechazarCambioNivelSchema.safeParse({ motivo: 'nop' }).success).toBe(true);
    expect(rechazarCambioNivelSchema.safeParse({ motivo: 'a'.repeat(200) }).success).toBe(true);
    for (const malo of [{}, { motivo: 'ab' }, { motivo: 'a'.repeat(201) }, { motivo: 'abc', estado: 'APROBADA' }]) {
      expect(rechazarCambioNivelSchema.safeParse(malo).success, JSON.stringify(malo)).toBe(false);
    }
  });

  it('aprobar: sin cuerpo o {} se acepta; cualquier clave es un error', () => {
    expect(aprobarCambioNivelSchema.safeParse(undefined).success).toBe(true);
    expect(aprobarCambioNivelSchema.safeParse({}).success).toBe(true);
    expect(aprobarCambioNivelSchema.safeParse({ nivel: 'AVANZADO' }).success).toBe(false);
  });
});

const evaluacionGuardada = { ...cuerpoValido, actualizadaEn: '2026-11-15T15:00:00.000Z' };
const alumno = { id: ID_1, nombres: 'Ana', apellidos: 'Prueba', nivel: 'AVANZADO' };
const estilos = { crol: 'INTERMEDIO', espalda: null, pecho: null, mariposa: 'BASICO' };
const entrenador = { nombres: 'Elena', apellidos: 'Coach' };
const recomendacion = {
  estado: 'PENDIENTE',
  nivelActual: 'AVANZADO',
  nivelPropuesto: 'INTERMEDIO',
  motivo: 'Domina los cuatro estilos',
  motivoRechazo: null,
  creadaEn: '2026-11-10T15:00:00.000Z',
  resueltaEn: null,
};

describe('los esquemas de respuesta son estrictos (criterio 26)', () => {
  it('evaluacionSchema: acepta una evaluación guardada y rechaza una clave de más', () => {
    expect(evaluacionSchema.safeParse(evaluacionGuardada).success).toBe(true);
    expect(evaluacionSchema.safeParse({ ...evaluacionGuardada, id: ID_1 }).success).toBe(false);
    expect(evaluacionSchema.safeParse({ ...evaluacionGuardada, actualizadaEn: 'ayer' }).success).toBe(false);
  });

  it('progresoDelEntrenadorSchema: acepta lo del criterio 12 y rechaza ids o datos de más', () => {
    const progreso = {
      mesEnCurso: '2026-11',
      alumno,
      estilos,
      miEvaluacionDelMes: { ...evaluacionGuardada, estado: 'RECHAZADA', motivoRechazo: 'Revisar la respiración' },
      evaluaciones: [{ ...evaluacionGuardada, entrenador, esMia: true }],
      recomendacion: { ...recomendacion, esMia: true },
      pendienteDeOtro: { nivelPropuesto: 'BASICO' },
    };

    expect(progresoDelEntrenadorSchema.safeParse(progreso).success).toBe(true);
    expect(
      progresoDelEntrenadorSchema.safeParse({
        ...progreso,
        miEvaluacionDelMes: null,
        recomendacion: null,
        pendienteDeOtro: null,
      }).success,
    ).toBe(true);
    expect(
      progresoDelEntrenadorSchema.safeParse({
        ...progreso,
        pendienteDeOtro: { nivelPropuesto: 'BASICO', motivo: 'De otro entrenador' },
      }).success,
    ).toBe(false);
    expect(progresoDelEntrenadorSchema.safeParse({ ...progreso, miEvaluacionDelMes: evaluacionGuardada }).success).toBe(
      false,
    );
    expect(progresoDelEntrenadorSchema.safeParse({ ...progreso, alumno: { ...alumno, dni: '12345678' } }).success).toBe(
      false,
    );
    expect(
      progresoDelEntrenadorSchema.safeParse({
        ...progreso,
        evaluaciones: [{ ...evaluacionGuardada, entrenador: { ...entrenador, id: ID_2 }, esMia: true }],
      }).success,
    ).toBe(false);
    expect(
      progresoDelEntrenadorSchema.safeParse({
        ...progreso,
        recomendacion: { ...recomendacion, esMia: false, id: ID_2 },
      }).success,
    ).toBe(false);
  });

  it('miProgresoSchema: rechaza un id en una evaluación, recomendaciones y actualizadaEn', () => {
    const delAlumno = { ...cuerpoValido, entrenador };
    const progreso = { mesEnCurso: '2026-11', nivel: 'AVANZADO', estilos, evaluaciones: [delAlumno] };

    expect(miProgresoSchema.safeParse(progreso).success).toBe(true);
    expect(miProgresoSchema.safeParse({ ...progreso, evaluaciones: [{ ...delAlumno, id: ID_1 }] }).success).toBe(false);
    expect(
      miProgresoSchema.safeParse({
        ...progreso,
        evaluaciones: [{ ...delAlumno, actualizadaEn: '2026-11-15T15:00:00.000Z' }],
      }).success,
    ).toBe(false);
    expect(miProgresoSchema.safeParse({ ...progreso, recomendaciones: [] }).success).toBe(false);
    expect(
      miProgresoSchema.safeParse({
        ...progreso,
        evaluaciones: [{ ...delAlumno, entrenador: { ...entrenador, id: ID_2 } }],
      }).success,
    ).toBe(false);
  });

  it('bandejaCambiosDeNivelSchema: acepta las pendientes con hayMas y rechaza el DNI del alumno', () => {
    const pendiente = {
      id: ID_2,
      alumno,
      nivelActual: 'AVANZADO',
      nivelPropuesto: 'INTERMEDIO',
      motivo: 'Domina los cuatro estilos',
      entrenador,
      creadaEn: '2026-11-10T15:00:00.000Z',
    };

    expect(bandejaCambiosDeNivelSchema.safeParse({ pendientes: [pendiente], hayMas: false }).success).toBe(true);
    expect(bandejaCambiosDeNivelSchema.safeParse({ pendientes: [], hayMas: false }).success).toBe(true);
    expect(
      bandejaCambiosDeNivelSchema.safeParse({ pendientes: [{ ...pendiente, dni: '12345678' }], hayMas: false }).success,
    ).toBe(false);
    expect(bandejaCambiosDeNivelSchema.safeParse({ pendientes: [pendiente] }).success).toBe(false);
  });

  it('progresoDelPersonalSchema: acepta recomendaciones con resueltaPor por nombre y rechaza el id de quien resolvió', () => {
    const resuelta = {
      id: ID_2,
      ...recomendacion,
      estado: 'RECHAZADA',
      motivoRechazo: 'Todavía no',
      resueltaEn: '2026-11-11T15:00:00.000Z',
      entrenador,
      resueltaPor: { nombres: 'Sara', apellidos: 'Recepción' },
    };
    const progreso = {
      mesEnCurso: '2026-11',
      alumno,
      estilos,
      evaluaciones: [{ ...evaluacionGuardada, entrenador }],
      recomendaciones: [
        resuelta,
        { ...resuelta, id: ID_1, estado: 'PENDIENTE', motivoRechazo: null, resueltaEn: null, resueltaPor: null },
      ],
    };

    expect(progresoDelPersonalSchema.safeParse(progreso).success).toBe(true);
    expect(
      progresoDelPersonalSchema.safeParse({
        ...progreso,
        recomendaciones: [{ ...resuelta, resueltaPor: { nombres: 'Sara', apellidos: 'Recepción', id: ID_1 } }],
      }).success,
    ).toBe(false);
    expect(
      progresoDelPersonalSchema.safeParse({
        ...progreso,
        evaluaciones: [{ ...evaluacionGuardada, entrenador, esMia: true }],
      }).success,
    ).toBe(false);
  });
});
