// El mes que renueva el arnés de carga: a fin de mes pide el siguiente, para no chocar con `SIN_CLASES_EN_EL_MES` (spec 026).
import { describe, expect, it } from 'vitest';
import { mesARenovar, mesSiguiente } from '../../carga/k6/lib/mes.js';

describe('mesARenovar', () => {
  it('renueva el mes en curso si después de hoy quedan 7 días o más', () => {
    expect(mesARenovar('2026-12-01')).toBe('2026-12');
    expect(mesARenovar('2026-12-24')).toBe('2026-12');
  });

  it('renueva el mes siguiente si quedan menos de 7 días, también al cambiar de año', () => {
    expect(mesARenovar('2026-12-25')).toBe('2027-01');
    expect(mesARenovar('2026-12-29')).toBe('2027-01');
    expect(mesARenovar('2026-12-31')).toBe('2027-01');
  });

  it('cuenta los días que tiene cada mes, también en año bisiesto', () => {
    expect(mesARenovar('2027-02-21')).toBe('2027-02');
    expect(mesARenovar('2027-02-22')).toBe('2027-03');
    expect(mesARenovar('2028-02-22')).toBe('2028-02');
    expect(mesARenovar('2027-04-24')).toBe('2027-05');
  });
});

describe('mesSiguiente', () => {
  it('avanza un mes', () => {
    expect(mesSiguiente('2027-09')).toBe('2027-10');
    expect(mesSiguiente('2027-12')).toBe('2028-01');
  });
});
