import { describe, expect, it } from 'vitest';
import { avisoDeLimite, estaLlena } from './aviso';

describe('estaLlena (049, «Definiciones»)', () => {
  it('sin límite nunca está llena', () => {
    expect(estaLlena(null, 1_000_000)).toBe(false);
  });

  it('está llena cuando los lugares tomados llegan al límite o lo pasan', () => {
    expect([estaLlena(3, 2), estaLlena(3, 3), estaLlena(3, 4)]).toEqual([false, true, true]);
  });
});

describe('avisoDeLimite (049, criterio 19)', () => {
  it('sin límite es NINGUNO', () => {
    expect(avisoDeLimite({ limite: null, activos: 500, tomados: 500 })).toBe('NINGUNO');
  });

  it.each([
    [150, 134, 'NINGUNO'],
    [150, 135, 'CERCA'],
    [10, 8, 'NINGUNO'],
    [10, 9, 'CERCA'],
    [11, 9, 'NINGUNO'],
    [11, 10, 'CERCA'],
    [1, 0, 'NINGUNO'],
    [1, 1, 'COMPLETO'],
    [150, 152, 'COMPLETO'],
    [100_000, 89_999, 'NINGUNO'],
    [100_000, 90_000, 'CERCA'],
  ])('con límite %i y %i activos sin reservas es %s', (limite, activos, aviso) => {
    expect(avisoDeLimite({ limite, activos, tomados: activos })).toBe(aviso);
  });

  it('las reservas completan la academia aunque el consumo no llegue', () => {
    expect(avisoDeLimite({ limite: 150, activos: 140, tomados: 150 })).toBe('COMPLETO');
  });

  it('las reservas que no la completan no acercan el aviso', () => {
    expect(avisoDeLimite({ limite: 10, activos: 8, tomados: 9 })).toBe('NINGUNO');
  });
});
