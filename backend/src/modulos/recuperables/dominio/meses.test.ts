import { afterEach, describe, expect, it } from 'vitest';
import { haceDoceMeses, mesesDeLaHabilitacion, textoDeMes } from './meses';

const TZ_ORIGINAL = process.env['TZ'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

describe.each(['UTC', 'Asia/Tokyo', 'America/Lima', 'Pacific/Kiritimati'])(
  'los meses de la habilitación (criterios 5 y 6), con el proceso en TZ=%s',
  (zona) => {
    it('el 9/12/2026: el origen es noviembre y la fecha límite va de hoy al 31/12/2026 (045b, criterio 27)', () => {
      process.env['TZ'] = zona;

      expect(mesesDeLaHabilitacion('2026-12-09')).toMatchObject({
        origenTexto: '2026-11',
        desde: '2026-12-09',
        hasta: '2026-12-31',
      });
    });

    it('el 30/11/2026 el origen es octubre y el tope es ese mismo día; el 1/12/2026, noviembre y el 31/12/2026', () => {
      process.env['TZ'] = zona;

      expect(mesesDeLaHabilitacion('2026-11-30')).toMatchObject({ origenTexto: '2026-10', hasta: '2026-11-30' });
      expect(mesesDeLaHabilitacion('2026-12-01')).toMatchObject({ origenTexto: '2026-11', hasta: '2026-12-31' });
    });

    it('cruza el año: el 5/1/2027 el origen es diciembre de 2026 y el tope, el 31/1/2027', () => {
      process.env['TZ'] = zona;

      expect(mesesDeLaHabilitacion('2027-01-05')).toMatchObject({ origenTexto: '2026-12', hasta: '2027-01-31' });
    });

    it('en un año bisiesto el tope llega al 29/2', () => {
      process.env['TZ'] = zona;

      expect(mesesDeLaHabilitacion('2028-02-10').hasta).toBe('2028-02-29');
    });
  },
);

describe('textoDeMes y haceDoceMeses', () => {
  it('textoDeMes completa el mes con un cero', () => {
    expect(textoDeMes(2026, 3)).toBe('2026-03');
    expect(textoDeMes(2026, 12)).toBe('2026-12');
  });

  it('haceDoceMeses conserva el día y ajusta el 29/2 al último día del mes', () => {
    expect(haceDoceMeses('2026-12-09')).toBe('2025-12-09');
    expect(haceDoceMeses('2028-02-29')).toBe('2027-02-28');
    expect(haceDoceMeses('2026-03-31')).toBe('2025-03-31');
  });
});
