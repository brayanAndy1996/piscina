import { describe, expect, it } from 'vitest';
import { INICIALES_DE_LA_SEMANA, semanasDelMes } from './calendario';

// Pruebas unitarias de la 021c (criterios 90 y 117; DT-39). No son protegidas.
describe('semanasDelMes', () => {
  it('un mes que empieza en lunes no tiene huecos al inicio (junio de 2026)', () => {
    const semanas = semanasDelMes('2026-06');
    expect(semanas[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(semanas).toHaveLength(5);
    expect(semanas[4]).toEqual([29, 30, null, null, null, null, null]);
  });

  it('un mes que empieza en domingo tiene seis huecos y seis semanas (noviembre de 2026)', () => {
    const semanas = semanasDelMes('2026-11');
    expect(semanas[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(semanas).toHaveLength(6);
    expect(semanas[5]).toEqual([30, null, null, null, null, null, null]);
  });

  it('febrero de un año bisiesto tiene 29 días (febrero de 2028)', () => {
    const dias = semanasDelMes('2028-02')
      .flat()
      .filter((d) => d !== null);
    expect(dias).toHaveLength(29);
    expect(dias.at(-1)).toBe(29);
  });

  it('febrero de un año común tiene 28 días (febrero de 2026, que empieza en domingo)', () => {
    const semanas = semanasDelMes('2026-02');
    expect(semanas.flat().filter((d) => d !== null)).toHaveLength(28);
    expect(semanas[0]?.[6]).toBe(1);
  });

  it('un mes de 31 días que empieza en sábado ocupa seis semanas (agosto de 2026)', () => {
    const semanas = semanasDelMes('2026-08');
    expect(semanas).toHaveLength(6);
    expect(semanas[0]).toEqual([null, null, null, null, null, 1, 2]);
    expect(semanas[5]).toEqual([31, null, null, null, null, null, null]);
  });

  it('cada semana tiene siete celdas y los días van en orden', () => {
    for (const mes of ['2026-01', '2026-12', '2027-03', '2028-02']) {
      const semanas = semanasDelMes(mes);
      expect(semanas.every((s) => s.length === 7)).toBe(true);
      const dias = semanas.flat().filter((d): d is number => d !== null);
      expect(dias).toEqual(dias.map((_, i) => i + 1));
    }
  });

  it('el resultado no depende de la zona del equipo: diciembre de 2026 empieza en martes', () => {
    expect(semanasDelMes('2026-12')[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
  });

  it('un texto que no es AAAA-MM lanza RangeError', () => {
    for (const malo of ['', '2026', '2026-13', '2026-00', '2026-1', '2026-12-01', 'junio']) {
      expect(() => semanasDelMes(malo)).toThrow(RangeError);
    }
  });

  it('las iniciales van de lunes a domingo', () => {
    expect(INICIALES_DE_LA_SEMANA.join('')).toBe('LMMJVSD');
  });
});
