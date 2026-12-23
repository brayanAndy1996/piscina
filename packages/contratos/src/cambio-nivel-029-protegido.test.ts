// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 43; D-43 punto 9, aprobada por Bryan el 22/12/2026): `horario` lleva `{ matriculaId, horario }` (día y hora) en vez de `claseIds`.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 2.2 (crítico) del lote 029: `cambiarNivelSchema` (cuerpo de `POST /api/alumnos/{id}/cambio-de-nivel`) es estricto: `nivelActual` (el que vio quien cambia), `nivel` (distinto de `nivelActual`), `motivo` (3 a 200 caracteres con 3 visibles, como `cambiarHorarioSchema`) y `horario` opcional `{ matriculaId (uuid), claseIds (claseIdsSchema) }`, para una sola matrícula. La academia, el alumno y el estado no se aceptan del cliente.
// La prueba carga el esquema por nombre para que, mientras no exista, falle con un mensaje claro y no por un error de importación.

interface EsquemaDePrueba {
  safeParse(valor: unknown): { success: boolean };
}

function cargar(): EsquemaDePrueba {
  const esquema = (contratos as Record<string, unknown>)['cambiarNivelSchema'];
  if (esquema === undefined) {
    throw new Error('Falta la funcionalidad del lote 029: @aquagestion/contratos no exporta cambiarNivelSchema.');
  }
  return esquema as EsquemaDePrueba;
}

const valido = { nivelActual: 'BASICO', nivel: 'INTERMEDIO', motivo: 'Aprobó la evaluación' };
const elegido = [
  { diaSemana: 1, horaInicio: '07:00' },
  { diaSemana: 3, horaInicio: '07:00' },
  { diaSemana: 5, horaInicio: '18:00' },
];
const horario = { matriculaId: randomUUID(), horario: elegido };
const acepta = (valor: unknown): boolean => cargar().safeParse(valor).success;

describe('cambiarNivelSchema (lote 029, criterio 2.2)', () => {
  it('acepta el cuerpo mínimo (sin horario) y el cuerpo con horario de una matrícula', () => {
    expect(acepta(valido)).toBe(true);
    expect(acepta({ ...valido, horario })).toBe(true);
  });

  it.each([
    ['BASICO', 'INTERMEDIO'],
    ['BASICO', 'AVANZADO'],
    ['INTERMEDIO', 'BASICO'],
    ['INTERMEDIO', 'AVANZADO'],
    ['AVANZADO', 'BASICO'],
    ['AVANZADO', 'INTERMEDIO'],
  ])('acepta pasar de %s a %s', (nivelActual, nivel) => {
    expect(acepta({ ...valido, nivelActual, nivel })).toBe(true);
  });

  it.each(['BASICO', 'INTERMEDIO', 'AVANZADO'])('rechaza un nivel igual a nivelActual (%s)', (nivel) => {
    expect(acepta({ ...valido, nivelActual: nivel, nivel })).toBe(false);
  });

  it('exige los niveles de la escala, en mayúsculas', () => {
    for (const malo of ['EXPERTO', 'basico', 'Intermedio', '', null, 1]) {
      expect(acepta({ ...valido, nivel: malo }), `nivel ${String(malo)}`).toBe(false);
      expect(acepta({ ...valido, nivelActual: malo }), `nivelActual ${String(malo)}`).toBe(false);
    }
  });

  it('exige nivelActual, nivel y motivo', () => {
    for (const clave of ['nivelActual', 'nivel', 'motivo']) {
      const sin: Record<string, unknown> = { ...valido };
      delete sin[clave];
      expect(acepta(sin), `sin ${clave}`).toBe(false);
    }
    expect(acepta({})).toBe(false);
  });

  it('el motivo lleva de 3 a 200 caracteres con 3 visibles', () => {
    expect(acepta({ ...valido, motivo: 'abc' })).toBe(true);
    expect(acepta({ ...valido, motivo: 'x'.repeat(200) })).toBe(true);
    expect(acepta({ ...valido, motivo: 'ab' })).toBe(false);
    expect(acepta({ ...valido, motivo: 'x'.repeat(201) })).toBe(false);
    expect(acepta({ ...valido, motivo: '       ' })).toBe(false);
    expect(acepta({ ...valido, motivo: '   a' })).toBe(false);
    expect(acepta({ ...valido, motivo: 123 })).toBe(false);
  });

  it('es estricto: ninguna clave de más (academia, alumno, estado, matrícula o clases fuera del horario)', () => {
    for (const extra of [
      { campoDeMas: true },
      { academiaId: randomUUID() },
      { alumnoId: randomUUID() },
      { estado: 'INACTIVO' },
      { matriculaId: randomUUID() },
      { claseIds: [randomUUID()] },
    ]) {
      expect(acepta({ ...valido, ...extra }), JSON.stringify(Object.keys(extra))).toBe(false);
    }
  });

  it('el horario es de una sola matrícula: matriculaId UUID y horario según horarioElegidoSchema, sin claves de más', () => {
    expect(acepta({ ...valido, horario: { horario: elegido } }), 'sin matriculaId').toBe(false);
    expect(acepta({ ...valido, horario: { matriculaId: horario.matriculaId } }), 'sin horario').toBe(false);
    expect(acepta({ ...valido, horario: { ...horario, matriculaId: 'no-es-uuid' } }), 'matriculaId inválida').toBe(
      false,
    );
    expect(acepta({ ...valido, horario: { ...horario, horario: [] } }), 'horario vacío').toBe(false);
    expect(acepta({ ...valido, horario: { ...horario, horario: [randomUUID()] } }), 'ids de clase').toBe(false);
    expect(
      acepta({ ...valido, horario: { ...horario, horario: [elegido[0], { diaSemana: 1, horaInicio: '08:00' }] } }),
      'dos del mismo día',
    ).toBe(false);
    expect(
      acepta({ ...valido, horario: { matriculaId: horario.matriculaId, claseIds: [randomUUID()] } }),
      'claseIds ya no existe',
    ).toBe(false);
    expect(acepta({ ...valido, horario: { ...horario, motivo: 'otro' } }), 'clave de más').toBe(false);
    expect(acepta({ ...valido, horario: [horario] }), 'una lista de matrículas').toBe(false);
    expect(acepta({ ...valido, horario: [] }), 'una lista vacía').toBe(false);
  });
});
