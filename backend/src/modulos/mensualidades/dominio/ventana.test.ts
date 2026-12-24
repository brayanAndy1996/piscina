import { afterEach, describe, expect, it } from 'vitest';
import { estaPorVencer, inicioDelMesEnLima, mesSiguiente, textoDelMes, ultimoDiaDelMes } from './ventana';

// Criterios 3 y 21 de la 010a: el calendario de los meses y «por vencer», con los bordes de Lima, febrero de 28 y 29 días y el cambio de año, también con `TZ=Asia/Tokyo`.
// La ventana de renovación se retiró en la 039c: los meses elegibles están en `meses.test.ts`.

const TZ_ORIGINAL = process.env['TZ'];
afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

describe.each(['UTC', 'Asia/Tokyo'])('con el proceso en TZ=%s', (zona) => {
  const fijar = () => {
    process.env['TZ'] = zona;
  };

  describe('estaPorVencer', () => {
    it('con N = 5, desde el 26/11 (inclusive) hasta el 30/11; el 25/11 todavía no', () => {
      fijar();
      expect(estaPorVencer('2026-11-25', 5)).toBe(false);
      expect(estaPorVencer('2026-11-26', 5)).toBe(true);
      expect(estaPorVencer('2026-11-30', 5)).toBe(true);
      expect(estaPorVencer('2026-12-01', 5)).toBe(false);
    });

    it('febrero de 28 y de 29 días', () => {
      fijar();
      expect(estaPorVencer('2027-02-24', 5)).toBe(true);
      expect(estaPorVencer('2027-02-23', 5)).toBe(false);
      expect(estaPorVencer('2028-02-25', 5)).toBe(true);
      expect(estaPorVencer('2028-02-24', 5)).toBe(false);
    });
  });
});

describe('los meses', () => {
  it('el siguiente de diciembre es enero del año siguiente y el texto lleva dos cifras', () => {
    expect(mesSiguiente({ anio: 2026, mes: 12 })).toEqual({ anio: 2027, mes: 1 });
    expect(mesSiguiente({ anio: 2026, mes: 2 })).toEqual({ anio: 2026, mes: 3 });
    expect(textoDelMes({ anio: 2027, mes: 1 })).toBe('2027-01');
  });

  it('el último día de cada mes, con febrero de 28 y de 29 días', () => {
    expect(ultimoDiaDelMes({ anio: 2027, mes: 2 })).toBe('2027-02-28');
    expect(ultimoDiaDelMes({ anio: 2028, mes: 2 })).toBe('2028-02-29');
    expect(ultimoDiaDelMes({ anio: 2026, mes: 12 })).toBe('2026-12-31');
  });

  it.each(['UTC', 'Asia/Tokyo'])(
    'las 00:00 de Lima del día 1 son las 05:00 en UTC, con el proceso en TZ=%s',
    (zona) => {
      process.env['TZ'] = zona;
      expect(inicioDelMesEnLima({ anio: 2026, mes: 12 }).toISOString()).toBe('2026-12-01T05:00:00.000Z');
      expect(inicioDelMesEnLima({ anio: 2027, mes: 1 }).toISOString()).toBe('2027-01-01T05:00:00.000Z');
    },
  );
});
