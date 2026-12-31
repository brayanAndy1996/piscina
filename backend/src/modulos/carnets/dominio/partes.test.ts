import { describe, expect, it } from 'vitest';
import { nombreDelArchivo, partesDe, tramoDeParte } from './partes';

describe('las partes de la descarga de todos (047b, criterio 36)', () => {
  it('sin carnets no hay partes; 180 justos son una y 181 son dos', () => {
    expect(partesDe(0, 180)).toEqual([]);
    expect(partesDe(1, 180)).toEqual([{ parte: 1, cantidad: 1 }]);
    expect(partesDe(180, 180)).toEqual([{ parte: 1, cantidad: 180 }]);
    expect(partesDe(181, 180)).toEqual([
      { parte: 1, cantidad: 180 },
      { parte: 2, cantidad: 1 },
    ]);
  });

  it('los tramos cubren la lista entera sin repetir', () => {
    expect([1, 2, 3].map((parte) => tramoDeParte(367, parte, 180))).toEqual([
      { desde: 0, hasta: 180 },
      { desde: 180, hasta: 360 },
      { desde: 360, hasta: 367 },
    ]);
  });

  it('una parte que no existe no tiene tramo', () => {
    expect(tramoDeParte(10, 2, 180)).toBeNull();
    expect(tramoDeParte(0, 1, 180)).toBeNull();
    expect(tramoDeParte(10, 999999999, 180)).toBeNull();
  });

  it('el nombre del archivo solo lleva la parte cuando hay varias', () => {
    expect(nombreDelArchivo(1, 1)).toBe('carnets.pdf');
    expect(nombreDelArchivo(2, 3)).toBe('carnets-2-de-3.pdf');
  });
});
