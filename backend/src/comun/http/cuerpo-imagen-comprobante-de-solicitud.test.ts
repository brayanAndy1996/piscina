// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import {
  esSubidaDeComprobante,
  esSubidaDeComprobanteDeClaseParticular,
  esSubidaDeComprobanteDeRenovacion,
  esSubidaDeFoto,
  esSubidaDeFotoDelPanel,
  esSubidaDeImagen,
} from './cuerpo-imagen';
import * as cuerpoImagen from './cuerpo-imagen';

/** La función nueva de la 023a, leída del módulo con su firma esperada: mientras no exista, cada prueba falla con un mensaje claro (no con un error de tipos). */
function esSubidaDeComprobanteDeSolicitudDelPanel(metodo: string, ruta: string): boolean {
  const { esSubidaDeComprobanteDeSolicitudDelPanel: funcion } = cuerpoImagen as unknown as {
    esSubidaDeComprobanteDeSolicitudDelPanel?: (metodo: string, ruta: string) => boolean;
  };
  if (typeof funcion !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 023a: cuerpo-imagen.ts no exporta esSubidaDeComprobanteDeSolicitudDelPanel.',
    );
  }
  return funcion(metodo, ruta);
}

// Criterio 4 (crítico, D-21; criterio 34 de 005; DT-11 del plan): el comprobante que recepción registra para una solicitud usa el lector binario con una
// función propia, `esSubidaDeComprobanteDeSolicitudDelPanel`: solo `PUT /solicitudes/{id}/comprobante` (regex `^/solicitudes/[^/]+/comprobante/?$`, sin
// distinguir mayúsculas), y `esSubidaDeImagen` también la reconoce. `esSubidaDeFotoDelPanel` no cambia: `/solicitudes/abc/comprobante` sigue sin ser la foto
// del panel. La ruta pública (`/a/{nombreCorto}/solicitudes/comprobante`), la de la renovación y la de la clase particular tampoco cambian.

describe('esSubidaDeComprobanteDeSolicitudDelPanel (023a, criterio 4)', () => {
  it.each([
    '/solicitudes/5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11/comprobante',
    '/solicitudes/abc/comprobante',
    '/solicitudes/abc/comprobante/',
    '/Solicitudes/ABC/Comprobante',
    '/SOLICITUDES/abc/COMPROBANTE/',
  ])('PUT %s es la subida del comprobante de la solicitud y una subida de imagen', (ruta) => {
    expect(esSubidaDeComprobanteDeSolicitudDelPanel('PUT', ruta)).toBe(true);
    expect(esSubidaDeImagen('PUT', ruta)).toBe(true);
  });

  it.each(['GET', 'POST', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'put'])(
    '%s sobre la dirección del comprobante de la solicitud no es la subida',
    (metodo) => {
      expect(esSubidaDeComprobanteDeSolicitudDelPanel(metodo, '/solicitudes/abc/comprobante')).toBe(false);
      expect(esSubidaDeImagen(metodo, '/solicitudes/abc/comprobante')).toBe(false);
    },
  );

  it.each([
    '/solicitudes/comprobante',
    '/solicitudes//comprobante',
    '/solicitudes/abc',
    '/solicitudes/abc/',
    '/solicitudes/abc/comprobante/otra',
    '/solicitudes/abc/otra/comprobante',
    '/solicitudes/abc/comprobantes',
    '/solicitudes/abc/pago-efectivo',
    '/solicitudes/abc/foto',
    '/solicitudes/abc/cancelar',
    '/solicitudes/a/b/comprobante',
    '/alumnos/abc/comprobante',
    '/pagos/abc/comprobante',
    '/clases-particulares/abc/comprobante',
    '/a/delfines/solicitudes/abc/comprobante',
    '/a/delfines/solicitudes/comprobante',
    '/solicitudes/abc/compro%62ante',
    '/comprobante',
    '',
  ])('PUT %j no es la subida del comprobante de la solicitud', (ruta) => {
    expect(esSubidaDeComprobanteDeSolicitudDelPanel('PUT', ruta)).toBe(false);
  });
});

describe('lo que no cambia con la ruta nueva (023a, criterio 4 y DT-11)', () => {
  it('esSubidaDeFotoDelPanel no reconoce /solicitudes/abc/comprobante (la foto del panel es /alumnos/{id}/foto)', () => {
    expect(esSubidaDeFotoDelPanel('PUT', '/solicitudes/abc/comprobante')).toBe(false);
    expect(esSubidaDeFotoDelPanel('PUT', '/solicitudes/abc/comprobante/')).toBe(false);
  });

  it('esSubidaDeFotoDelPanel sigue reconociendo la foto del alumno', () => {
    expect(esSubidaDeFotoDelPanel('PUT', '/alumnos/abc/foto')).toBe(true);
    expect(esSubidaDeFotoDelPanel('PUT', '/alumnos/abc/foto/')).toBe(true);
    expect(esSubidaDeComprobanteDeSolicitudDelPanel('PUT', '/alumnos/abc/foto')).toBe(false);
  });

  it('la ruta del panel no se confunde con la pública, la de la foto pública, la de la renovación ni la de la clase particular', () => {
    expect(esSubidaDeComprobante('PUT', '/solicitudes/abc/comprobante')).toBe(false);
    expect(esSubidaDeFoto('PUT', '/solicitudes/abc/comprobante')).toBe(false);
    expect(esSubidaDeComprobanteDeRenovacion('PUT', '/solicitudes/abc/comprobante')).toBe(false);
    expect(esSubidaDeComprobanteDeClaseParticular('PUT', '/solicitudes/abc/comprobante')).toBe(false);
  });

  it('las otras rutas del lector binario siguen siendo subidas de imagen y no son la de la solicitud del panel', () => {
    for (const ruta of [
      '/a/delfines/solicitudes/comprobante',
      '/a/delfines/solicitudes/foto',
      '/alumnos/abc/foto',
      '/clases-particulares/abc/comprobante',
    ]) {
      expect(esSubidaDeImagen('PUT', ruta), ruta).toBe(true);
      expect(esSubidaDeComprobanteDeSolicitudDelPanel('PUT', ruta), ruta).toBe(false);
    }
  });
});
