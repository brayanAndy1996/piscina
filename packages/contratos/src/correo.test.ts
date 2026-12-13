import { describe, expect, it } from 'vitest';
import { estadoCorreoSchema, type EstadoCorreo } from './index';

describe('estadoCorreoSchema (spec 028, criterio 10)', () => {
  it.each([true, false])('acepta { activo: %s }', (activo) => {
    const cuerpo: EstadoCorreo = { activo };
    expect(estadoCorreoSchema.parse(cuerpo)).toEqual(cuerpo);
  });

  it.each([
    ['sin campos', {}],
    ['activo como texto', { activo: 'si' }],
    ['activo como número', { activo: 1 }],
    ['activo nulo', { activo: null }],
    ['no es un objeto', true],
    ['nulo', null],
  ])('rechaza %s', (_caso, valor) => {
    expect(estadoCorreoSchema.safeParse(valor).success).toBe(false);
  });
});
