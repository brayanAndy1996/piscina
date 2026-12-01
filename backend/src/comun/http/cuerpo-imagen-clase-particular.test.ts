import { describe, expect, it } from 'vitest';
import { esSubidaDeComprobanteDeClaseParticular, esSubidaDeImagen } from './cuerpo-imagen';

// Spec 016a, criterio 21: el comprobante de una clase particular usa el lector binario, solo con `PUT /api/clases-particulares/{id}/comprobante`.

describe('esSubidaDeComprobanteDeClaseParticular', () => {
  it('reconoce PUT /clases-particulares/{id}/comprobante, con o sin barra final y sin distinguir mayúsculas', () => {
    expect(
      esSubidaDeComprobanteDeClaseParticular(
        'PUT',
        '/clases-particulares/5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11/comprobante',
      ),
    ).toBe(true);
    expect(esSubidaDeComprobanteDeClaseParticular('PUT', '/clases-particulares/abc/comprobante/')).toBe(true);
    expect(esSubidaDeComprobanteDeClaseParticular('PUT', '/Clases-Particulares/abc/Comprobante')).toBe(true);
    expect(esSubidaDeImagen('PUT', '/clases-particulares/abc/comprobante')).toBe(true);
  });

  it.each([
    ['GET', '/clases-particulares/abc/comprobante'],
    ['POST', '/clases-particulares/abc/comprobante'],
    ['PATCH', '/clases-particulares/abc/comprobante'],
    ['PUT', '/clases-particulares/comprobante'],
    ['PUT', '/clases-particulares//comprobante'],
    ['PUT', '/clases-particulares/abc'],
    ['PUT', '/clases-particulares/abc/otra/comprobante'],
    ['PUT', '/clases-particulares/abc/pago-efectivo'],
    ['PUT', '/alumnos/abc/comprobante'],
  ])('no reconoce %s %s', (metodo, ruta) => {
    expect(esSubidaDeComprobanteDeClaseParticular(metodo, ruta)).toBe(false);
    expect(esSubidaDeImagen(metodo, ruta)).toBe(false);
  });
});
