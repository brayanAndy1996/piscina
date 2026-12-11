// Pruebas de la parte pura de la verificación de aislamiento de la siembra de carga (spec 026, criterio 20).
import { describe, expect, it } from 'vitest';
import { compararConteos } from './verificar-aislamiento';

describe('compararConteos', () => {
  it('no encuentra problemas cuando lo visible es lo sembrado', () => {
    expect(compararConteos('carga-1', { alumnos: 3, pagos: 2 }, { alumnos: 3, pagos: 2, otra: 9 })).toEqual([]);
  });

  it('avisa cuando una tabla muestra más o menos filas de las sembradas', () => {
    const problemas = compararConteos('carga-2', { alumnos: 3 }, { alumnos: 4 });
    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toContain('carga-2');
    expect(problemas[0]).toContain('alumnos');
  });

  it('avisa cuando una tabla sembrada no se pudo contar', () => {
    expect(compararConteos('carga-3', { alumnos: 3 }, {})).toHaveLength(1);
  });
});
