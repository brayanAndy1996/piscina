// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { type RolPruebas } from '../../utilidades/base-datos';
import {
  type ColumnasQr,
  filaDeQrVacia,
  filaDeQrValida,
  insertarFilaDeQr,
  leerFilaQr,
} from '../../utilidades/escenario-qr-yape';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 6.1 (crítico, D-23), las invariantes en la base, que valen también para el dueño de las tablas: `clave`, `version`, `ancho`, `alto`, `bytes` y `sha256` son todas nulas o ninguna; `clave` es exactamente `academias/{academia_id}/qr-yape/qr-yape-{version}.png`; `ancho` y
// `alto` van de 1 a 1600 (`QR_YAPE_LADO_GUARDADO`); `bytes` es mayor que 0; `sha256` son 64 hexadecimales (23514). Una fila por academia (23505), la academia existe (23503) y `actualizado_por` es un usuario de la misma academia (23503).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 6.1: los CHECK y las llaves de qrs_yape_academia', () => {
  let e: Escenario;

  beforeEach(async () => {
    e = await crearEscenario();
  });

  const claveDe = (academiaId: string, version: string): string =>
    `academias/${academiaId}/qr-yape/qr-yape-${version}.png`;

  describe.each(ROLES)('con el rol %s: filas que sí se aceptan', (rol) => {
    it('criterio 6.1: una fila completa y una con todas las columnas del QR nulas', async () => {
      await insertarFilaDeQr(rol, filaDeQrValida(e.A.id, { actualizado_por: e.adminA.id }));
      await insertarFilaDeQr(rol, filaDeQrVacia(e.B.id));

      expect((await leerFilaQr(e.A.id))?.ancho).toBe(800);
      expect((await leerFilaQr(e.B.id))?.clave).toBeNull();
    });

    it.each([
      ['ancho 1', { ancho: 1 }],
      ['alto 1', { alto: 1 }],
      ['ancho 1600', { ancho: 1600 }],
      ['alto 1600', { alto: 1600 }],
      ['bytes 1', { bytes: 1 }],
    ])('criterio 6.1: el borde %s se acepta', async (_nombre, sobre) => {
      await insertarFilaDeQr(rol, filaDeQrValida(e.A.id, sobre));

      expect(await leerFilaQr(e.A.id)).toBeDefined();
    });
  });

  describe.each(ROLES)('con el rol %s: filas que no se pueden escribir (23514)', (rol) => {
    const invalidas = (): [string, ColumnasQr][] => {
      const version = randomUUID();
      return [
        ['sin clave', filaDeQrValida(e.A.id, { clave: null })],
        ['sin versión', filaDeQrValida(e.A.id, { version: null })],
        ['sin ancho', filaDeQrValida(e.A.id, { ancho: null })],
        ['sin alto', filaDeQrValida(e.A.id, { alto: null })],
        ['sin bytes', filaDeQrValida(e.A.id, { bytes: null })],
        ['sin sha256', filaDeQrValida(e.A.id, { sha256: null })],
        ['solo el sha256', filaDeQrVacia(e.A.id, { sha256: 'a'.repeat(64) })],
        ['la clave de otra academia', filaDeQrValida(e.A.id, { version, clave: claveDe(e.B.id, version) })],
        [
          'la clave del logo de la misma academia',
          filaDeQrValida(e.A.id, { version, clave: `academias/${e.A.id}/logo/logo-${version}.png` }),
        ],
        [
          'la clave de un comprobante de la misma academia',
          filaDeQrValida(e.A.id, {
            version,
            clave: `academias/${e.A.id}/comprobantes/${randomUUID()}/comprobante-${version}.jpg`,
          }),
        ],
        ['la clave de otra versión', filaDeQrValida(e.A.id, { version, clave: claveDe(e.A.id, randomUUID()) })],
        [
          'una clave con otra extensión',
          filaDeQrValida(e.A.id, { version, clave: `academias/${e.A.id}/qr-yape/qr-yape-${version}.jpg` }),
        ],
        [
          'una clave con un recorrido',
          filaDeQrValida(e.A.id, {
            version,
            clave: `academias/${e.A.id}/qr-yape/../qr-yape/qr-yape-${version}.png`,
          }),
        ],
        ['una clave con un sufijo', filaDeQrValida(e.A.id, { version, clave: `${claveDe(e.A.id, version)}.bak` })],
        ['ancho 0', filaDeQrValida(e.A.id, { ancho: 0 })],
        ['alto 0', filaDeQrValida(e.A.id, { alto: 0 })],
        ['ancho 1601', filaDeQrValida(e.A.id, { ancho: 1601 })],
        ['alto 1601', filaDeQrValida(e.A.id, { alto: 1601 })],
        ['bytes 0', filaDeQrValida(e.A.id, { bytes: 0 })],
        ['bytes negativos', filaDeQrValida(e.A.id, { bytes: -1 })],
        ['sha256 vacío', filaDeQrValida(e.A.id, { sha256: '' })],
        ['sha256 de 63 caracteres', filaDeQrValida(e.A.id, { sha256: 'a'.repeat(63) })],
        ['sha256 con un carácter que no es hexadecimal', filaDeQrValida(e.A.id, { sha256: `${'a'.repeat(63)}g` })],
      ];
    };

    it('criterio 6.1: cada fila inválida responde 23514 y no queda nada', async () => {
      for (const [nombre, columnas] of invalidas()) {
        await expect(insertarFilaDeQr(rol, columnas), nombre).rejects.toMatchObject({ code: '23514' });
      }

      expect(await leerFilaQr(e.A.id)).toBeUndefined();
    });

    it('criterio 6.1: un sha256 de 65 caracteres tampoco entra (23514, o 22001 si la columna mide 64)', async () => {
      await expect(insertarFilaDeQr(rol, filaDeQrValida(e.A.id, { sha256: 'a'.repeat(65) }))).rejects.toMatchObject({
        code: expect.stringMatching(/^(23514|22001)$/) as unknown,
      });
    });
  });

  it('criterio 6.1: una segunda fila de la misma academia responde 23505', async () => {
    await insertarFilaDeQr('propietario', filaDeQrValida(e.A.id));

    await expect(insertarFilaDeQr('propietario', filaDeQrValida(e.A.id))).rejects.toMatchObject({ code: '23505' });
  });

  it('criterio 6.1: actualizado_por de otra academia o inexistente responde 23503', async () => {
    for (const actor of [e.adminB.id, randomUUID()]) {
      await expect(
        insertarFilaDeQr('propietario', filaDeQrValida(e.A.id, { actualizado_por: actor })),
      ).rejects.toMatchObject({ code: '23503' });
    }
  });

  it('criterio 6.1: una academia que no existe responde 23503', async () => {
    await expect(insertarFilaDeQr('propietario', filaDeQrValida(randomUUID()))).rejects.toMatchObject({
      code: '23503',
    });
  });
});
