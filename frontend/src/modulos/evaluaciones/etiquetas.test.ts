import { NIVELES } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { posicionDelNivel } from './etiquetas';

// Prueba unitaria de la 021c (criterio 91; DT-47). No es protegida.
describe('posicionDelNivel', () => {
  it('Básico es 1, Intermedio 2 y Avanzado 3', () => {
    expect(posicionDelNivel('BASICO')).toBe(1);
    expect(posicionDelNivel('INTERMEDIO')).toBe(2);
    expect(posicionDelNivel('AVANZADO')).toBe(3);
  });

  it('sigue el orden de NIVELES', () => {
    expect(NIVELES.map(posicionDelNivel)).toEqual([1, 2, 3]);
  });
});
