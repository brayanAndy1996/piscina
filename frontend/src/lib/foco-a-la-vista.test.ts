import { describe, expect, it } from 'vitest';
import { desplazamientoParaVerEntero } from './foco-a-la-vista';

// Entre 16 y 784 px de una ventana de 800 px (el margen de `scroll-padding`).
const ver = (top: number, bottom: number) =>
  desplazamientoParaVerEntero({ top, bottom, height: bottom - top }, 16, 784);

describe('desplazamientoParaVerEntero (DT-34 y DT-55 de 021c)', () => {
  it('no mueve nada si el control ya se ve entero', () => {
    expect(ver(100, 200)).toBe(0);
    expect(ver(16, 784)).toBe(0);
  });

  it('un control cortado por abajo se baja lo justo para verlo entero', () => {
    expect(ver(727, 823)).toBe(39);
  });

  it('un control cortado por arriba se sube lo justo', () => {
    expect(ver(-20, 60)).toBe(-36);
  });

  it('un control más alto que lo visible se alinea por arriba', () => {
    expect(ver(-100, 900)).toBe(-116);
    expect(ver(300, 1300)).toBe(284);
  });
});
