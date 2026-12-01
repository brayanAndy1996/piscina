import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { consultaCruda } from './parametro-crudo';

const solicitud = (consulta: string): Request => ({ originalUrl: `/api/algo${consulta}` }) as unknown as Request;

describe('consultaCruda (DT-45 de 016)', () => {
  it('sin consulta es un objeto vacío', () => {
    expect(consultaCruda(solicitud(''))).toEqual({});
    expect(consultaCruda(solicitud('?'))).toEqual({});
  });

  it('un parámetro una vez es su texto (también vacío)', () => {
    expect(consultaCruda(solicitud('?desde=2026-12-01&estado='))).toEqual({ desde: '2026-12-01', estado: '' });
  });

  it('un parámetro repetido es un arreglo con todos sus valores, en orden', () => {
    expect(consultaCruda(solicitud('?desde=a&desde=b&desde=c'))).toEqual({ desde: ['a', 'b', 'c'] });
  });

  it('un parámetro con corchetes es un arreglo del nombre sin corchetes, aunque venga una sola vez', () => {
    expect(consultaCruda(solicitud('?desde[]=a'))).toEqual({ desde: ['a'] });
    expect(consultaCruda(solicitud('?hasta[x]=a&hasta=b'))).toEqual({ hasta: ['a', 'b'] });
  });

  it('un nombre como __proto__ o constructor es un nombre más, sin tocar el prototipo', () => {
    const consulta = consultaCruda(solicitud('?__proto__=1&constructor=2'));

    expect(Object.keys(consulta).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.getPrototypeOf(consulta)).toBe(Object.prototype);
  });
});
