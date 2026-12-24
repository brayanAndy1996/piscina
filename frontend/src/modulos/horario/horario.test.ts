import type { DiaSemana, DiaYHora } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import {
  alternarDia,
  cambiarModo,
  conUnicaHora,
  horarioCompleto,
  horarioDe,
  horasParaDias,
  mismoHorario,
  type PlanParaElegir,
  quitarHoras,
  seleccionDeHorario,
  seleccionNueva,
  SIN_SELECCION,
  sinHorasLlenas,
  type HoraDisponible,
} from './horario';

// Spec 038b, criterio 42: primero los días del plan y después una sola hora (o una por día en recepción). La web solo decide qué se puede marcar con
// los cupos que dio la API.

const PLAN: PlanParaElegir = { vecesPorSemana: 2, diasPermitidos: [1, 3, 5], franjasPermitidas: ['07:00', '18:00'] };

const hora = (diaSemana: DiaSemana, horaInicio: HoraDisponible['horaInicio'], cuposRestantes: number) => ({
  diaSemana,
  horaInicio,
  cuposRestantes,
});

const HORAS = [
  hora(1, '07:00', 5),
  hora(3, '07:00', 2),
  hora(5, '07:00', 0),
  hora(1, '18:00', 8),
  hora(3, '18:00', 8),
  hora(5, '18:00', 8),
  // Fuera de las franjas del plan.
  hora(1, '09:00', 3),
];

const fila = (diaSemana: DiaSemana, horaInicio: DiaYHora['horaInicio']): DiaYHora => ({ diaSemana, horaInicio });
const elegir = (dias: DiaSemana[], h = '') => ({ ...SIN_SELECCION, dias, hora: h, porDia: {} });

describe('las horas para los días elegidos', () => {
  it('son las abiertas de las franjas del plan, con el menor cupo de esos días', () => {
    expect(horasParaDias(HORAS, PLAN, [1, 3]).map((o) => [o.horaInicio, o.cuposRestantes, o.llena])).toEqual([
      ['07:00', 2, false],
      ['18:00', 8, false],
    ]);
  });

  it('una hora sin lugar, o cerrada, en cualquiera de los días está llena', () => {
    expect(horasParaDias(HORAS, PLAN, [1, 5])[0]).toMatchObject({ horaInicio: '07:00', llena: true });
    expect(horasParaDias([hora(1, '07:00', 4)], PLAN, [1, 3])[0]).toMatchObject({ llena: true });
    // Sin ninguna hora abierta, no hay nada que mostrar.
    expect(horasParaDias([], PLAN, [1, 3])).toEqual([]);
  });

  it('lo que ya es su horario no pide lugar, aunque la hora esté cerrada o llena', () => {
    const opciones = horasParaDias(HORAS, PLAN, [5], [fila(5, '07:00')]);
    expect(opciones[0]).toMatchObject({ llena: false, cuposRestantes: null, suya: true });
    expect(horasParaDias([], PLAN, [1], [fila(1, '18:00')])).toMatchObject([{ horaInicio: '18:00', llena: false }]);
  });

  it('«Su horario» también con el lugar apartado en todos los días', () => {
    const conPrioridad = HORAS.map((h) => ({ ...h, conPrioridad: h.horaInicio === '18:00' && h.diaSemana === 1 }));
    expect(horasParaDias(conPrioridad, PLAN, [1])[1]?.suya).toBe(true);
    expect(horasParaDias(conPrioridad, PLAN, [1, 3])[1]?.suya).toBe(false);
  });
});

describe('la elección', () => {
  it('empieza con los días marcados solo si el plan permite exactamente tantos como veces por semana', () => {
    expect(seleccionNueva(PLAN).dias).toEqual([]);
    expect(seleccionNueva({ vecesPorSemana: 3, diasPermitidos: [5, 1, 3] }).dias).toEqual([1, 3, 5]);
  });

  it('marca hasta las veces por semana del plan, en orden', () => {
    const dos = alternarDia(alternarDia(SIN_SELECCION, 3, 2), 1, 2);
    expect(dos.dias).toEqual([1, 3]);
    expect(alternarDia(dos, 5, 2)).toBe(dos);
    expect(alternarDia(dos, 1, 2).dias).toEqual([3]);
  });

  it('cambiar un día conserva la hora si sigue libre; si no, la quita y dice cuál', () => {
    const elegida = elegir([1, 3], '07:00');
    expect(sinHorasLlenas(elegida, PLAN, HORAS).seleccion).toBe(elegida);
    const conViernes = sinHorasLlenas(elegir([1, 5], '07:00'), PLAN, HORAS);
    expect(conViernes.seleccion.hora).toBe('');
    expect(conViernes.quitadas).toEqual([fila(5, '07:00')]);
    // Un día que el plan ya no permite sale de la elección.
    expect(sinHorasLlenas(elegir([1, 2], '18:00'), PLAN, HORAS).seleccion.dias).toEqual([1]);
  });

  it('el horario lleva un día y una hora por día, y solo está completo con todos', () => {
    expect(horarioDe(elegir([3, 1], '18:00'))).toEqual([fila(1, '18:00'), fila(3, '18:00')]);
    expect(horarioCompleto(elegir([1], '18:00'), 2)).toBeNull();
    expect(horarioCompleto(elegir([1, 3]), 2)).toBeNull();
    expect(horarioCompleto(elegir([1, 3], '18:00'), 2)).toHaveLength(2);
  });

  it('con horas distintas por día, cada día lleva la suya; sin permiso de recepción no cuentan', () => {
    const distintas = { ...cambiarModo(elegir([1, 3], '07:00'), true), porDia: { '1': '07:00', '3': '18:00' } };
    expect(horarioDe(distintas)).toEqual([fila(1, '07:00'), fila(3, '18:00')]);
    expect(horarioDe(distintas, false)).toEqual([fila(1, '07:00'), fila(3, '07:00')]);
    expect(cambiarModo(distintas, false)).toMatchObject({ distintas: false, hora: '' });
    expect(quitarHoras(distintas, [fila(3, '18:00')]).porDia).toEqual({ '1': '07:00' });
  });

  it('con una sola hora abierta en el plan, la marca al completar los días; con dos, o llena, no', () => {
    const una = [hora(1, '18:00', 3), hora(3, '18:00', 1)];
    expect(conUnicaHora(elegir([1, 3]), PLAN, una).hora).toBe('18:00');
    expect(conUnicaHora(elegir([1]), PLAN, una).hora).toBe('');
    expect(conUnicaHora(elegir([1, 5]), PLAN, una).hora).toBe('');
    expect(conUnicaHora(elegir([1, 3]), PLAN, HORAS).hora).toBe('');
  });

  it('parte del horario actual: una sola hora o una por día, y solo lo que el plan permite', () => {
    expect(seleccionDeHorario([fila(3, '18:00'), fila(1, '18:00')], PLAN)).toEqual(elegir([1, 3], '18:00'));
    expect(seleccionDeHorario([fila(1, '07:00'), fila(3, '18:00')], PLAN)).toMatchObject({
      distintas: true,
      porDia: { '1': '07:00', '3': '18:00' },
    });
    expect(seleccionDeHorario([fila(1, '18:00'), fila(2, '18:00')], PLAN).dias).toEqual([1]);
    expect(mismoHorario([fila(1, '07:00'), fila(3, '18:00')], [fila(3, '18:00'), fila(1, '07:00')])).toBe(true);
    expect(mismoHorario([fila(1, '07:00')], [fila(1, '18:00')])).toBe(false);
  });
});
