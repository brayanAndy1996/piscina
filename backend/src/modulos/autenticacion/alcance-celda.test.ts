import { MATRIZ_PERMISOS, ROLES_USUARIO } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { celdaDelPermiso } from './alcance';
import type { SesionVerificada } from './tipos';

// Spec 014, DT-4: la celda del rol de la sesión en la fila de un permiso, o `undefined`.

const sesionDe = (rol: string) => ({ usuario: { rol } }) as unknown as SesionVerificada;

describe('celdaDelPermiso', () => {
  it.each(ROLES_USUARIO)(
    'para %s devuelve la celda de SUBIR_MULTIMEDIA y de VER_MULTIMEDIA de la matriz, o undefined',
    (rol) => {
      const subir = MATRIZ_PERMISOS.SUBIR_MULTIMEDIA as Readonly<Record<string, string>>;
      const ver = MATRIZ_PERMISOS.VER_MULTIMEDIA as Readonly<Record<string, string>>;
      expect(celdaDelPermiso(sesionDe(rol), 'SUBIR_MULTIMEDIA')).toBe(subir[rol]);
      expect(celdaDelPermiso(sesionDe(rol), 'VER_MULTIMEDIA')).toBe(ver[rol]);
    },
  );

  it('el administrador tiene TODO; el entrenador CON_APROBACION al subir y APROBADAS_Y_SUYAS al ver; la secretaria solo ve (041b)', () => {
    expect(celdaDelPermiso(sesionDe('ADMIN'), 'SUBIR_MULTIMEDIA')).toBe('TODO');
    expect(celdaDelPermiso(sesionDe('ENTRENADOR'), 'SUBIR_MULTIMEDIA')).toBe('CON_APROBACION');
    expect(celdaDelPermiso(sesionDe('ENTRENADOR'), 'VER_MULTIMEDIA')).toBe('APROBADAS_Y_SUYAS');
    expect(celdaDelPermiso(sesionDe('SECRETARIA'), 'VER_MULTIMEDIA')).toBe('TODO');
    expect(celdaDelPermiso(sesionDe('SECRETARIA'), 'SUBIR_MULTIMEDIA')).toBeUndefined();
  });

  it('un rol que no existe, o con el nombre de una propiedad del prototipo, no tiene celda', () => {
    for (const rol of ['SUPERADMIN', 'toString', '__proto__', 'constructor']) {
      expect(celdaDelPermiso(sesionDe(rol), 'SUBIR_MULTIMEDIA')).toBeUndefined();
    }
  });
});
