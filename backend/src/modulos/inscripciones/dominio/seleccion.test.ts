import { describe, expect, it } from 'vitest';
import { MENSAJE_UNA_SOLA_HORA, planAplicaAlNivel, validarHorario } from './seleccion';

const PLAN = {
  vecesPorSemana: 3,
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['17:00', '18:00', '19:00'],
  nivelesAplicables: ['BASICO', 'INTERMEDIO'] as const,
};
const dia = (diaSemana: number, horaInicio = '18:00') => ({ diaSemana, horaInicio });

describe('validarHorario (criterio 15 b; 038b, criterios 23 y 25)', () => {
  const validar = (horario: ReturnType<typeof dia>[], unaSolaHora = false) =>
    validarHorario(PLAN, horario, 'inscripcion.horario', { unaSolaHora });

  it('un horario válido no tiene errores', () => {
    expect(validar([dia(1), dia(3), dia(5)])).toEqual([]);
  });

  it('exige exactamente las veces por semana del plan', () => {
    expect(validar([dia(1), dia(3)])[0]).toMatchObject({ campo: 'inscripcion.horario' });
    expect(validar([dia(1), dia(3), dia(5), dia(2)]).length).toBeGreaterThan(0);
  });

  it('rechaza un día o una franja que el plan no permite, con su posición', () => {
    expect(validar([dia(1), dia(3), dia(2)])).toEqual([
      { campo: 'inscripcion.horario.2', mensaje: 'El plan no permite clases ese día.' },
    ]);
    expect(validar([dia(1), dia(3), dia(5, '08:00')])).toEqual([
      { campo: 'inscripcion.horario.2', mensaje: 'El plan no permite clases a esa hora.' },
    ]);
  });

  it('horas distintas por día valen, salvo que se exija una sola hora', () => {
    const distintas = [dia(1, '17:00'), dia(3), dia(5)];
    expect(validar(distintas)).toEqual([]);
    expect(validar(distintas, true)).toEqual([{ campo: 'inscripcion.horario', mensaje: MENSAJE_UNA_SOLA_HORA }]);
  });

  it('el plan aplica al nivel solo si lo lista', () => {
    expect(planAplicaAlNivel(PLAN, 'BASICO')).toBe(true);
    expect(planAplicaAlNivel(PLAN, 'AVANZADO')).toBe(false);
  });
});
