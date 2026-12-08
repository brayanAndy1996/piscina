import { describe, expect, it } from 'vitest';
import { formatearFechaLarga } from './fechas';

// spec 021b, criterio 52: la fecha de hoy del inicio de recepción.
describe('formatearFechaLarga', () => {
  it('dice el día de la semana, el día, el mes y el año', () => {
    expect(formatearFechaLarga('2026-12-07')).toBe('lunes 7 de diciembre de 2026');
    expect(formatearFechaLarga('2027-01-01')).toBe('viernes 1 de enero de 2027');
    expect(formatearFechaLarga('2026-12-13')).toBe('domingo 13 de diciembre de 2026');
    expect(formatearFechaLarga('2028-02-29')).toBe('martes 29 de febrero de 2028');
  });

  it('rechaza con RangeError una fecha que no existe en el calendario', () => {
    for (const imposible of ['2026-02-31', '2026-02-29', '2026-04-31', '2026-06-31', '2100-02-29']) {
      expect(() => formatearFechaLarga(imposible), imposible).toThrow(RangeError);
    }
    // Los bordes que sí existen: fin de mes y año bisiesto.
    expect(formatearFechaLarga('2026-04-30')).toBe('jueves 30 de abril de 2026');
    expect(formatearFechaLarga('2026-02-28')).toBe('sábado 28 de febrero de 2026');
    expect(formatearFechaLarga('2000-02-29')).toBe('martes 29 de febrero de 2000');
  });

  it('si no es una fecha, la devuelve tal cual', () => {
    expect(formatearFechaLarga('07/12/2026')).toBe('07/12/2026');
    expect(formatearFechaLarga('')).toBe('');
  });
});
