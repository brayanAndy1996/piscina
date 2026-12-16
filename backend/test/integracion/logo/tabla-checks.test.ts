// spec: 022-logo-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RolPruebas } from '../../utilidades/base-datos';
import {
  actualizarFilaDeLogo,
  type ColumnasLogo,
  filaDeLogoValida,
  filaDeLogoVacia,
  insertarFilaDeLogo,
  leerFilaLogo,
} from '../../utilidades/escenario-logo';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 2 (crítico, DT-1), las invariantes en la base, que valen también para el dueño de las tablas (se prueban con `propietario` y con `app`):
//  - `CHECK` en bloque: o `clave`, `version`, `ancho`, `alto` y `bytes` son todas nulas, o ninguna lo es (23514);
//  - `clave` es exactamente `'academias/' || academia_id || '/logo/logo-' || version || '.png'`: una fila que apunte al archivo de otra academia, a una foto o a un comprobante de la misma, o a otra versión, no se puede escribir (23514);
//  - `ancho` y `alto` van de 1 a 512 y `bytes` es mayor que 0 (23514), con los bordes incluidos;
//  - una fila por academia (23505), la academia existe (23503) y `actualizado_por` es un usuario de la misma academia (23503).
// Lectura estricta elegida: «los bordes incluidos» son ancho = 1, ancho = 512, alto = 1, alto = 512 y bytes = 1; y la clave con la versión en mayúsculas no coincide con la versión (que PostgreSQL normaliza a minúsculas): se rechaza.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 2: los CHECK y las llaves de logos_academia', () => {
  let e: Escenario;

  beforeEach(async () => {
    e = await crearEscenario();
  });

  const claveDe = (academiaId: string, version: string): string => `academias/${academiaId}/logo/logo-${version}.png`;

  describe.each(ROLES)('con el rol %s: filas que sí se aceptan', (rol) => {
    it('criterio 2: una fila con todas las columnas del logo y una fila con todas nulas se aceptan', async () => {
      await insertarFilaDeLogo(rol, filaDeLogoValida(e.A.id, { actualizado_por: e.adminA.id }));
      await insertarFilaDeLogo(rol, filaDeLogoVacia(e.B.id));

      expect((await leerFilaLogo(e.A.id))?.ancho).toBe(300);
      expect((await leerFilaLogo(e.B.id))?.clave).toBeNull();
    });

    it.each([
      ['ancho 1', { ancho: 1 }],
      ['ancho 512', { ancho: 512 }],
      ['alto 1', { alto: 1 }],
      ['alto 512', { alto: 512 }],
      ['bytes 1', { bytes: 1 }],
      ['512 × 512', { ancho: 512, alto: 512 }],
    ])('criterio 2: el borde %s se acepta', async (_nombre, sobre) => {
      await insertarFilaDeLogo(rol, filaDeLogoValida(e.A.id, sobre));

      expect(await leerFilaLogo(e.A.id)).toBeDefined();
    });
  });

  describe.each(ROLES)('con el rol %s: filas que no se pueden escribir (23514)', (rol) => {
    const invalidas = (): [string, ColumnasLogo][] => {
      const version = randomUUID();
      const otra = randomUUID();
      return [
        ['solo la clave', filaDeLogoValida(e.A.id, { version: null, ancho: null, alto: null, bytes: null })],
        ['solo la versión', filaDeLogoValida(e.A.id, { clave: null, ancho: null, alto: null, bytes: null })],
        ['sin bytes', filaDeLogoValida(e.A.id, { bytes: null })],
        ['sin ancho', filaDeLogoValida(e.A.id, { ancho: null })],
        ['sin alto', filaDeLogoValida(e.A.id, { alto: null })],
        ['sin clave', filaDeLogoValida(e.A.id, { clave: null })],
        ['sin versión', filaDeLogoValida(e.A.id, { version: null })],
        [
          'la clave del archivo de otra academia',
          filaDeLogoValida(e.A.id, { version, clave: claveDe(e.B.id, version) }),
        ],
        [
          'la clave de la foto de un alumno de la misma academia',
          filaDeLogoValida(e.A.id, {
            clave: `academias/${e.A.id}/alumnos/${randomUUID()}/foto-${version}.jpg`,
            version,
          }),
        ],
        [
          'la clave de un comprobante de la misma academia',
          filaDeLogoValida(e.A.id, {
            clave: `academias/${e.A.id}/comprobantes/${randomUUID()}/comprobante-${version}.jpg`,
            version,
          }),
        ],
        [
          'la clave de un archivo de multimedia de la misma academia',
          filaDeLogoValida(e.A.id, { clave: `academias/${e.A.id}/multimedia/${randomUUID()}/${version}.jpg`, version }),
        ],
        ['una clave con la versión de otro logo', filaDeLogoValida(e.A.id, { version, clave: claveDe(e.A.id, otra) })],
        [
          'una clave con la versión en mayúsculas',
          filaDeLogoValida(e.A.id, { version, clave: claveDe(e.A.id, version.toUpperCase()) }),
        ],
        [
          'una clave con otra extensión (.jpg)',
          filaDeLogoValida(e.A.id, { version, clave: `academias/${e.A.id}/logo/logo-${version}.jpg` }),
        ],
        [
          'una clave con otra extensión (.PNG)',
          filaDeLogoValida(e.A.id, { version, clave: `academias/${e.A.id}/logo/logo-${version}.PNG` }),
        ],
        [
          'una clave con otra carpeta',
          filaDeLogoValida(e.A.id, { version, clave: `academias/${e.A.id}/logos/logo-${version}.png` }),
        ],
        [
          'una clave con una carpeta de más',
          filaDeLogoValida(e.A.id, { version, clave: `academias/${e.A.id}/logo/x/logo-${version}.png` }),
        ],
        [
          'una clave con un prefijo de más',
          filaDeLogoValida(e.A.id, { version, clave: `x/${claveDe(e.A.id, version)}` }),
        ],
        [
          'una clave con un sufijo de más',
          filaDeLogoValida(e.A.id, { version, clave: `${claveDe(e.A.id, version)}.bak` }),
        ],
        [
          'una clave con un recorrido',
          filaDeLogoValida(e.A.id, { version, clave: `academias/${e.A.id}/logo/../logo/logo-${version}.png` }),
        ],
        ['ancho 0', filaDeLogoValida(e.A.id, { ancho: 0 })],
        ['ancho 513', filaDeLogoValida(e.A.id, { ancho: 513 })],
        ['ancho negativo', filaDeLogoValida(e.A.id, { ancho: -1 })],
        ['alto 0', filaDeLogoValida(e.A.id, { alto: 0 })],
        ['alto 513', filaDeLogoValida(e.A.id, { alto: 513 })],
        ['alto negativo', filaDeLogoValida(e.A.id, { alto: -1 })],
        ['bytes 0', filaDeLogoValida(e.A.id, { bytes: 0 })],
        ['bytes negativo', filaDeLogoValida(e.A.id, { bytes: -5 })],
      ];
    };

    it('criterio 2: ninguna de las filas inválidas se puede insertar y no queda nada', async () => {
      for (const [nombre, fila] of invalidas()) {
        await expect(insertarFilaDeLogo(rol, fila), nombre).rejects.toMatchObject({ code: '23514' });
      }

      expect(await leerFilaLogo(e.A.id)).toBeUndefined();
    });

    it('criterio 2: ninguna de las filas inválidas se puede escribir con un UPDATE sobre una fila válida, y la fila no cambia', async () => {
      await insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id));
      const antes = JSON.stringify(await leerFilaLogo(e.A.id));

      for (const [nombre, fila] of invalidas()) {
        const cambios = {
          clave: fila['clave'],
          version: fila['version'],
          ancho: fila['ancho'],
          alto: fila['alto'],
          bytes: fila['bytes'],
        };
        await expect(actualizarFilaDeLogo(rol, e.A.id, cambios), nombre).rejects.toMatchObject({ code: '23514' });
      }

      expect(JSON.stringify(await leerFilaLogo(e.A.id))).toBe(antes);
    });

    it('criterio 2: dejar solo la clave en nulo (sin las demás columnas) no se puede; dejarlas todas en nulo sí', async () => {
      await insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id));

      await expect(actualizarFilaDeLogo(rol, e.A.id, { clave: null })).rejects.toMatchObject({ code: '23514' });
      const afectadas = await actualizarFilaDeLogo(rol, e.A.id, {
        clave: null,
        version: null,
        ancho: null,
        alto: null,
        bytes: null,
      });

      expect(afectadas).toBe(1);
      expect((await leerFilaLogo(e.A.id))?.version).toBeNull();
    });
  });

  describe('llaves', () => {
    it('criterio 2: una sola fila por academia: la segunda con la misma academia_id falla con 23505 (también con el dueño)', async () => {
      await insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id));

      for (const rol of ROLES) {
        await expect(insertarFilaDeLogo(rol, filaDeLogoValida(e.A.id)), rol).rejects.toMatchObject({ code: '23505' });
      }
    });

    it('criterio 2: la academia tiene que existir (23503)', async () => {
      const inexistente = randomUUID();

      await expect(insertarFilaDeLogo('propietario', filaDeLogoVacia(inexistente))).rejects.toMatchObject({
        code: '23503',
      });
    });

    it('criterio 2: actualizado_por es un usuario de la misma academia: el de otra academia falla con 23503 y el propio o el nulo se aceptan', async () => {
      await expect(
        insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id, { actualizado_por: e.adminB.id })),
      ).rejects.toMatchObject({ code: '23503' });
      await expect(
        insertarFilaDeLogo('app', filaDeLogoValida(e.A.id, { actualizado_por: randomUUID() })),
      ).rejects.toMatchObject({ code: '23503' });

      await insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id, { actualizado_por: e.adminA.id }));
      expect((await leerFilaLogo(e.A.id))?.actualizado_por).toBe(e.adminA.id);
      await expect(actualizarFilaDeLogo('propietario', e.A.id, { actualizado_por: e.adminB.id })).rejects.toMatchObject(
        {
          code: '23503',
        },
      );
    });
  });
});
