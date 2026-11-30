import { describe, expect, it } from 'vitest';
import { esSubidaDeImagen, esSubidaDeMultimedia } from './cuerpo-imagen';

// Spec 014, criterio 10: la subida de multimedia usa el lector binario, solo con `POST /api/multimedia/alumnos/{id}`.

describe('esSubidaDeMultimedia', () => {
  it('reconoce POST /multimedia/alumnos/{id}, con o sin barra final y sin distinguir mayúsculas', () => {
    expect(esSubidaDeMultimedia('POST', '/multimedia/alumnos/5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11')).toBe(true);
    expect(esSubidaDeMultimedia('POST', '/multimedia/alumnos/abc/')).toBe(true);
    expect(esSubidaDeMultimedia('POST', '/Multimedia/Alumnos/abc')).toBe(true);
    expect(esSubidaDeImagen('POST', '/multimedia/alumnos/abc')).toBe(true);
  });

  it.each([
    ['GET', '/multimedia/alumnos/abc'],
    ['PUT', '/multimedia/alumnos/abc'],
    ['PATCH', '/multimedia/alumnos/abc'],
    ['DELETE', '/multimedia/alumnos/abc'],
    ['POST', '/multimedia/alumnos'],
    ['POST', '/multimedia/alumnos/'],
    ['POST', '/multimedia/alumnos/abc/otra'],
    ['POST', '/multimedia/abc'],
    ['POST', '/multimedia/abc/archivo'],
    ['POST', '/alumnos/abc/consentimiento-imagen'],
    ['POST', '/mi-panel/multimedia'],
  ])('no reconoce %s %s', (metodo, ruta) => {
    expect(esSubidaDeMultimedia(metodo, ruta)).toBe(false);
    expect(esSubidaDeImagen(metodo, ruta)).toBe(false);
  });
});
