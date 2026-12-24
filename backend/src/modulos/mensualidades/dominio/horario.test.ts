import { describe, expect, it } from 'vitest';
import {
  diferenciaDeHorario,
  horarioOrdenado,
  type MatriculaParaCambiar,
  mismoHorario,
  sePuedeCambiarElHorario,
} from './horario';

const NOVIEMBRE = { anio: 2026, mes: 11 };
const matricula = (cambios: Partial<MatriculaParaCambiar> = {}): MatriculaParaCambiar => ({
  anio: 2026,
  mes: 11,
  estado: 'VIGENTE',
  reservaVenceEn: null,
  ...cambios,
});

describe('sePuedeCambiarElHorario (criterio 35)', () => {
  it.each([
    ['la VIGENTE del mes en curso', matricula(), true],
    ['la VIGENTE del mes siguiente', matricula({ mes: 12 }), true],
    ['la RESERVADA sin vencimiento (en verificación)', matricula({ estado: 'RESERVADA' }), true],
    [
      'una reserva de 24 horas',
      matricula({ estado: 'RESERVADA', reservaVenceEn: new Date('2026-11-27T10:00:00Z') }),
      false,
    ],
    ['la FINALIZADA', matricula({ estado: 'FINALIZADA' }), false],
    ['la CANCELADA', matricula({ estado: 'CANCELADA' }), false],
    ['la de octubre', matricula({ mes: 10 }), false],
    ['la de enero, dos meses adelante (039c, criterio 42)', matricula({ anio: 2027, mes: 1 }), true],
    ['la de noviembre del año siguiente (039c)', matricula({ anio: 2027 }), true],
  ])('%s', (_nombre, entrada, esperado) => {
    expect(sePuedeCambiarElHorario(entrada, NOVIEMBRE)).toBe(esperado);
  });

  it('en diciembre, el mes siguiente es enero del año siguiente', () => {
    const diciembre = { anio: 2026, mes: 12 };
    expect(sePuedeCambiarElHorario(matricula({ anio: 2027, mes: 1 }), diciembre)).toBe(true);
    expect(sePuedeCambiarElHorario(matricula({ anio: 2026, mes: 1 }), diciembre)).toBe(false);
  });
});

describe('diferenciaDeHorario (criterio 37)', () => {
  const h = (diaSemana: number, horaInicio = '18:00') => ({ diaSemana, horaInicio });

  it('separa lo que sale, lo que entra y lo que se queda', () => {
    expect(diferenciaDeHorario([h(1), h(3), h(5)], [h(1, '17:00'), h(3), h(5)])).toEqual({
      salen: [h(1)],
      entran: [h(1, '17:00')],
      seQuedan: [h(3), h(5)],
    });
  });

  it('el mismo horario en otro orden no tiene diferencias', () => {
    expect(diferenciaDeHorario([h(1), h(3)], [h(3), h(1)])).toEqual({
      salen: [],
      entran: [],
      seQuedan: [h(3), h(1)],
    });
    expect(mismoHorario([h(1), h(3)], [h(3), h(1)])).toBe(true);
    expect(mismoHorario([h(1)], [h(1), h(3)])).toBe(false);
  });

  it('horarioOrdenado ordena por día y hora sin modificar la lista', () => {
    const lista = [h(3), h(1, '19:00'), h(1, '07:00')];
    expect(horarioOrdenado(lista)).toEqual([h(1, '07:00'), h(1, '19:00'), h(3)]);
    expect(lista[0]).toEqual(h(3));
  });
});
