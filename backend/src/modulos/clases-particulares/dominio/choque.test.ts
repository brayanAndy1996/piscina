import { describe, expect, it } from 'vitest';
import { seCruzan } from './choque';
import { instantesDeLaClase } from './horario';

const clase = (hora: string, duracion: number) => instantesDeLaClase('2026-12-15', hora, duracion);

describe('dos horarios se cruzan si [inicio, fin) tiene un instante en común (criterio 10, DR-5)', () => {
  it.each([
    ['10:00', 60, '10:30', 60, true],
    ['10:00', 60, '10:00', 60, true],
    ['10:00', 60, '09:30', 60, true],
    ['10:00', 120, '10:30', 30, true],
    ['10:00', 60, '10:45', 30, true],
    ['10:00', 60, '11:00', 60, false],
    ['11:00', 60, '10:00', 60, false],
    ['10:00', 60, '12:00', 30, false],
    ['10:00', 60, '08:00', 60, false],
  ])('%s (%i min) y %s (%i min): %s', (horaA, duracionA, horaB, duracionB, esperado) => {
    expect(seCruzan(clase(horaA, duracionA), clase(horaB, duracionB))).toBe(esperado);
    expect(seCruzan(clase(horaB, duracionB), clase(horaA, duracionA))).toBe(esperado);
  });
});
