import { describe, expect, it } from 'vitest';
import { motivoDeCancelacionPorCierre, type MotivoDeCierre } from './motivo-cancelacion';

describe('motivoDeCancelacionPorCierre (018b, criterio 35)', () => {
  it.each([
    ['FERIADO', 'Cierre del 09/12/2026: feriado'],
    ['MANTENIMIENTO', 'Cierre del 09/12/2026: mantenimiento'],
    ['OTRO', 'Cierre del 09/12/2026: otro motivo'],
  ] as const)('con el motivo %s dice «%s»', (motivo, esperado) => {
    expect(motivoDeCancelacionPorCierre({ fecha: '2026-12-09', motivo })).toBe(esperado);
  });

  it('escribe la fecha como DD/MM/AAAA, con ceros, a partir de AAAA-MM-DD', () => {
    expect(motivoDeCancelacionPorCierre({ fecha: '2027-01-05', motivo: 'FERIADO' })).toBe(
      'Cierre del 05/01/2027: feriado',
    );
  });

  it('queda de 30 a 36 caracteres para cualquier motivo, dentro del CHECK de 3 a 200 de motivo_cancelacion', () => {
    const motivos: MotivoDeCierre[] = ['FERIADO', 'MANTENIMIENTO', 'OTRO'];
    for (const motivo of motivos) {
      const texto = motivoDeCancelacionPorCierre({ fecha: '2026-12-31', motivo });
      expect(texto.length).toBeGreaterThanOrEqual(30);
      expect(texto.length).toBeLessThanOrEqual(36);
      expect(texto.length).toBeGreaterThanOrEqual(3);
      expect(texto.length).toBeLessThanOrEqual(200);
      expect(texto.trim().length).toBeGreaterThan(0);
    }
  });
});
