// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): los bloques van de 06:00 a 20:00 y los días, de 1 a 6; el lote lleva de 1 a 6 días.
import { describe, expect, it } from 'vitest';
import {
  actualizarClaseSchema,
  claseSchema,
  crearClaseSchema,
  crearClasesLoteSchema,
  detallesChoqueDeLoteSchema,
  respuestaClasesLoteSchema,
} from './clases';

const ENTRENADOR = '3f2b8f0e-6a6c-4c1e-9a53-0d1c2b3a4e5f';
const CLASE = { nivel: 'BASICO', diaSemana: 1, horaInicio: '08:00', entrenadorId: ENTRENADOR, aforo: 30 };

describe('crearClaseSchema (spec 004, criterios 16, 17 y 18)', () => {
  it('acepta una clase válida, también la del último bloque', () => {
    expect(crearClaseSchema.safeParse(CLASE).success).toBe(true);
    expect(crearClaseSchema.safeParse({ ...CLASE, horaInicio: '20:00', diaSemana: 6 }).success).toBe(true);
    expect(crearClaseSchema.safeParse({ ...CLASE, horaInicio: '06:00' }).success).toBe(true);
  });

  it.each([
    ['horaInicio 05:00', { horaInicio: '05:00' }],
    ['horaInicio 21:00', { horaInicio: '21:00' }],
    ['diaSemana 7', { diaSemana: 7 }],
    ['horaInicio 08:30', { horaInicio: '08:30' }],
    ['horaInicio 8:00', { horaInicio: '8:00' }],
    ['horaInicio 08:00:00', { horaInicio: '08:00:00' }],
    ['horaInicio 24:00', { horaInicio: '24:00' }],
    ['diaSemana 0', { diaSemana: 0 }],
    ['diaSemana 8', { diaSemana: 8 }],
    ['diaSemana "1"', { diaSemana: '1' }],
    ['nivel desconocido', { nivel: 'EXPERTO' }],
    ['entrenadorId que no es UUID', { entrenadorId: 'no-es-un-uuid' }],
    ['horaFin enviada', { horaFin: '09:00' }],
    ['activo enviado', { activo: false }],
    ['academiaId', { academiaId: ENTRENADOR }],
  ])('rechaza %s', (_nombre, cambio) => {
    expect(crearClaseSchema.safeParse({ ...CLASE, ...cambio }).success).toBe(false);
  });
});

describe('actualizarClaseSchema (spec 004, criterio 21)', () => {
  it('acepta entrenadorId, aforo y activo, juntos o por separado', () => {
    expect(actualizarClaseSchema.safeParse({ aforo: 20 }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ activo: false }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ entrenadorId: ENTRENADOR }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ entrenadorId: ENTRENADOR, aforo: 50, activo: true }).success).toBe(true);
  });

  it('rechaza {}, el nivel, el día, la hora y cualquier otro campo', () => {
    for (const cuerpo of [
      {},
      { nivel: 'AVANZADO' },
      { diaSemana: 2 },
      { horaInicio: '09:00' },
      { aforo: 30, horaFin: '10:00' },
      { aforo: 30, academiaId: ENTRENADOR },
      { entrenadorId: 'x' },
      { activo: 1 },
    ]) {
      expect(actualizarClaseSchema.safeParse(cuerpo).success, JSON.stringify(cuerpo)).toBe(false);
    }
  });
});

describe('claseSchema', () => {
  it('describe la respuesta de la API, con la hora de fin de las 19:00 a las 20:00', () => {
    const resultado = claseSchema.safeParse({
      id: ENTRENADOR,
      nivel: 'INTERMEDIO',
      diaSemana: 3,
      horaInicio: '19:00',
      horaFin: '20:00',
      aforo: 25,
      activo: true,
      vigenciaInicio: null,
      vigenciaFin: null,
      entrenador: { id: ENTRENADOR, nombres: 'Ana', apellidos: 'Pérez', activo: true },
    });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });
});

describe('crearClasesLoteSchema (spec 024, criterios 2, 3 y 4)', () => {
  const LOTE = { nivel: 'BASICO', diasSemana: [1, 3, 5], horaInicio: '08:00', entrenadorId: ENTRENADOR, aforo: 30 };
  const camposConError = (cuerpo: unknown): string[] => {
    const resultado = crearClasesLoteSchema.safeParse(cuerpo);
    return resultado.success ? [] : resultado.error.issues.map((problema) => problema.path.map(String).join('.'));
  };

  it('acepta un lote válido, con un día, con los seis y desordenado', () => {
    expect(crearClasesLoteSchema.safeParse(LOTE).success).toBe(true);
    expect(crearClasesLoteSchema.safeParse({ ...LOTE, diasSemana: [4] }).success).toBe(true);
    expect(crearClasesLoteSchema.safeParse({ ...LOTE, diasSemana: [1, 2, 3, 4, 5, 6] }).success).toBe(true);
    expect(crearClasesLoteSchema.safeParse({ ...LOTE, diasSemana: [6, 1, 4] }).success).toBe(true);
    expect(crearClasesLoteSchema.safeParse({ ...LOTE, horaInicio: '19:00', aforo: 50 }).success).toBe(true);
  });

  it.each([
    ['falta', undefined],
    ['un número', 1],
    ['un texto', '1,3'],
    ['null', null],
    ['un objeto', {}],
    ['vacía', []],
    ['con repetidos', [1, 1]],
    ['con un repetido no contiguo', [3, 5, 3]],
    ['con más de 6', [1, 2, 3, 4, 5, 6, 1]],
  ])('rechaza diasSemana %s, con el error en "diasSemana"', (_nombre, diasSemana) => {
    const sinDias: Record<string, unknown> = { ...LOTE };
    delete sinDias['diasSemana'];
    const cuerpo = diasSemana === undefined ? sinDias : { ...LOTE, diasSemana };
    expect(camposConError(cuerpo)).toEqual(['diasSemana']);
  });

  it.each([
    ['0', [0], 'diasSemana.0'],
    ['7', [1, 7], 'diasSemana.1'],
    ['8', [1, 8], 'diasSemana.1'],
    ['-1', [-1], 'diasSemana.0'],
    ['1.5', [1.5], 'diasSemana.0'],
    ['"1"', ['1'], 'diasSemana.0'],
    ['null', [3, null], 'diasSemana.1'],
    ['una lista', [[1]], 'diasSemana.0'],
  ])('rechaza un elemento %s, con el error en "%s"', (_nombre, diasSemana, campo) => {
    expect(camposConError({ ...LOTE, diasSemana })).toContain(campo);
  });

  it('da el mensaje de la lista vacía y el de los repetidos', () => {
    const mensaje = (diasSemana: unknown) =>
      crearClasesLoteSchema.safeParse({ ...LOTE, diasSemana }).error?.issues.map((problema) => problema.message);
    expect(mensaje([])).toEqual(['Elige al menos un día.']);
    expect(mensaje([2, 2])).toEqual(['Los días no pueden repetirse.']);
    expect(mensaje([1, 2, 3, 4, 5, 6, 1])).toContain('Elige como mucho 6 días.');
  });

  it.each([
    ['horaInicio 05:00', { horaInicio: '05:00' }, 'horaInicio'],
    ['horaInicio 21:00', { horaInicio: '21:00' }, 'horaInicio'],
    ['horaInicio 08:30', { horaInicio: '08:30' }, 'horaInicio'],
    ['horaInicio 8:00', { horaInicio: '8:00' }, 'horaInicio'],
    ['horaInicio 08:00:00', { horaInicio: '08:00:00' }, 'horaInicio'],
    ['nivel desconocido', { nivel: 'EXPERTO' }, 'nivel'],
    ['entrenadorId que no es UUID', { entrenadorId: 'no-es-un-uuid' }, 'entrenadorId'],
    ['aforo 19', { aforo: 19 }, 'aforo'],
    ['aforo 51', { aforo: 51 }, 'aforo'],
    ['aforo "30"', { aforo: '30' }, 'aforo'],
  ])('rechaza %s, con el error en su campo', (_nombre, cambio, campo) => {
    expect(camposConError({ ...LOTE, ...cambio })).toEqual([campo]);
  });

  it.each([
    ['diaSemana en singular', { diaSemana: 1 }],
    ['horasInicio', { horasInicio: ['08:00'] }],
    ['activo', { activo: true }],
    ['academiaId', { academiaId: ENTRENADOR }],
  ])('es estricto: rechaza %s', (_nombre, cambio) => {
    expect(crearClasesLoteSchema.safeParse({ ...LOTE, ...cambio }).success).toBe(false);
  });
});

describe('respuestaClasesLoteSchema y detallesChoqueDeLoteSchema (spec 024)', () => {
  const clase = (diaSemana: number) => ({
    id: ENTRENADOR,
    nivel: 'BASICO',
    diaSemana,
    horaInicio: '19:00',
    horaFin: '20:00',
    aforo: 30,
    activo: true,
    vigenciaInicio: null,
    vigenciaFin: null,
    entrenador: { id: ENTRENADOR, nombres: 'Rosa', apellidos: 'Quispe', activo: true },
  });

  it('la respuesta lleva de 1 a 6 clases y nada más', () => {
    expect(respuestaClasesLoteSchema.safeParse({ clases: [clase(1)] }).success).toBe(true);
    expect(respuestaClasesLoteSchema.safeParse({ clases: [1, 2, 3, 4, 5, 6].map(clase) }).success).toBe(true);
    expect(respuestaClasesLoteSchema.safeParse({ clases: [] }).success).toBe(false);
    expect(respuestaClasesLoteSchema.safeParse({ clases: [1, 2, 3, 4, 5, 6, 1, 2].map(clase) }).success).toBe(false);
    expect(respuestaClasesLoteSchema.safeParse({ clases: [clase(1)], otro: 1 }).success).toBe(false);
  });

  it('los detalles del 409 son exactamente { diaSemana } de 1 a 6', () => {
    expect(detallesChoqueDeLoteSchema.safeParse({ diaSemana: 3 }).success).toBe(true);
    for (const detalles of [
      {},
      { diaSemana: 0 },
      { diaSemana: 7 },
      { diaSemana: 8 },
      { diaSemana: '3' },
      { diaSemana: 3, otro: 1 },
      null,
    ]) {
      expect(detallesChoqueDeLoteSchema.safeParse(detalles).success, JSON.stringify(detalles)).toBe(false);
    }
  });
});
