import { describe, expect, it } from 'vitest';
import { hojasDe } from './hojas';

const sitios = (hoja: { posiciones: readonly { fila: number; columna: number }[] }) =>
  hoja.posiciones.map(({ fila, columna }) => `${fila},${columna}`);

describe('las hojas del archivo (047b, criterios 39 y 40)', () => {
  it('con 1 carnet: el frente arriba a la izquierda y el dorso arriba a la derecha', () => {
    const hojas = hojasDe(1, true);

    expect(hojas.map((h) => h.cara)).toEqual(['FRENTE', 'DORSO']);
    expect(hojas.map(sitios)).toEqual([['0,0'], ['0,2']]);
  });

  it('con 9 carnets: una hoja de frentes llena y la de sus dorsos en espejo por fila', () => {
    const [frente, dorso] = hojasDe(9, true);

    expect(sitios(frente!)).toEqual(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2', '2,0', '2,1', '2,2']);
    expect(sitios(dorso!)).toEqual(['0,2', '0,1', '0,0', '1,2', '1,1', '1,0', '2,2', '2,1', '2,0']);
    expect(dorso!.posiciones.map((p) => p.indice)).toEqual(frente!.posiciones.map((p) => p.indice));
  });

  it('con 10 carnets: 4 hojas', () => {
    const hojas = hojasDe(10, true);

    expect(hojas.map((h) => [h.cara, h.posiciones.length])).toEqual([
      ['FRENTE', 9],
      ['DORSO', 9],
      ['FRENTE', 1],
      ['DORSO', 1],
    ]);
    expect(hojas.slice(2).map(sitios)).toEqual([['0,0'], ['0,2']]);
  });

  it('con 180 carnets: 20 hojas de frentes, cada tarjeta una vez', () => {
    const hojas = hojasDe(180, false);

    expect(hojas).toHaveLength(20);
    expect(hojas.every((h) => h.cara === 'FRENTE')).toBe(true);
    expect(hojas.flatMap((h) => h.posiciones.map((p) => p.indice))).toEqual(Array.from({ length: 180 }, (_, i) => i));
    expect(hojasDe(180, true)).toHaveLength(40);
  });

  it('sin carnets no hay hojas', () => {
    expect(hojasDe(0, true)).toEqual([]);
  });
});
