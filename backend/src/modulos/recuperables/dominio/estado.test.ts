import { describe, expect, it } from 'vitest';
import { disponibles, estadoVisible } from './estado';

const h = (sobre: Partial<Parameters<typeof estadoVisible>[0]> = {}): Parameters<typeof estadoVisible>[0] => ({
  estado: 'VIGENTE',
  cantidad: 3,
  usadas: 0,
  fechaLimite: '2026-12-15',
  ...sobre,
});

describe('el estado visible y los disponibles (criterio 10)', () => {
  it('VIGENTE hasta el final de la fecha límite (hoy = fecha límite todavía vale) y VENCIDA desde el día siguiente', () => {
    expect(estadoVisible(h(), '2026-12-15')).toBe('VIGENTE');
    expect(estadoVisible(h(), '2026-12-16')).toBe('VENCIDA');
    expect(disponibles(h({ usadas: 1 }), '2026-12-15')).toBe(2);
    expect(disponibles(h({ usadas: 1 }), '2026-12-16')).toBe(0);
  });

  it('AGOTADA con todas usadas, pero VENCIDA gana a AGOTADA', () => {
    expect(estadoVisible(h({ usadas: 3 }), '2026-12-10')).toBe('AGOTADA');
    expect(estadoVisible(h({ usadas: 3 }), '2026-12-20')).toBe('VENCIDA');
    expect(disponibles(h({ usadas: 3 }), '2026-12-10')).toBe(0);
  });

  it('ANULADA gana a todo y no deja disponibles', () => {
    expect(estadoVisible(h({ estado: 'ANULADA' }), '2026-12-10')).toBe('ANULADA');
    expect(estadoVisible(h({ estado: 'ANULADA' }), '2026-12-20')).toBe('ANULADA');
    expect(disponibles(h({ estado: 'ANULADA' }), '2026-12-10')).toBe(0);
  });
});
