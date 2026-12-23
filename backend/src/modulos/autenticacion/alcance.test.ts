import { MATRIZ_PERMISOS, ROLES_USUARIO, type RolUsuario } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { ErrorNegocio } from '../../comun/errores';
import { exigirCeldaDelPermiso } from './alcance';
import type { SesionVerificada } from './tipos';

// Spec 013, criterio 3 (DT-13), sin base de datos: `exigirCeldaDelPermiso` deja pasar solo al rol cuya celda de la matriz es el alcance pedido y responde 403 `SIN_PERMISO` a los demás.

function sesionDe(rol: RolUsuario): SesionVerificada {
  return {
    usuario: { id: 'u', academiaId: 'a', rol, nombres: 'N', apellidos: 'A', debeCambiarClave: false },
    versionToken: 0,
    academia: { nombreCorto: 'academia-a', nombre: 'Academia A' },
  };
}

function resultado(
  rol: RolUsuario,
  permiso: keyof typeof MATRIZ_PERMISOS,
  alcance: Parameters<typeof exigirCeldaDelPermiso>[2],
) {
  try {
    exigirCeldaDelPermiso(sesionDe(rol), permiso, alcance);
    return 'pasa';
  } catch (error) {
    return error instanceof ErrorNegocio ? [error.estado, error.codigo] : error;
  }
}

describe('exigirCeldaDelPermiso (criterio 3, DT-13)', () => {
  it.each([
    ['EDITAR_RENDIMIENTO', 'CON_APROBACION', ['ENTRENADOR']],
    ['MODIFICAR_HORARIO_ALUMNO', 'TODO', ['ADMIN', 'SECRETARIA']],
    ['VER_FICHA_ALUMNO', 'TODO', ['ADMIN', 'SECRETARIA']],
    ['VER_FICHA_ALUMNO', 'DATOS_LIMITADOS', ['ENTRENADOR']],
    ['APROBAR_PROPUESTAS', 'TODO', ['ADMIN', 'SECRETARIA']],
    ['VER_CARNET', 'PROPIO', ['ALUMNO']],
    ['VER_CARNET', 'TODO', ['ADMIN', 'SECRETARIA']],
  ] as const)('%s con alcance %s: solo pasan %j, y el resto recibe 403 SIN_PERMISO', (permiso, alcance, quienes) => {
    for (const rol of ROLES_USUARIO) {
      expect(resultado(rol, permiso, alcance), `${rol}`).toEqual(
        (quienes as readonly string[]).includes(rol) ? 'pasa' : [403, 'SIN_PERMISO'],
      );
    }
  });

  it('un rol que no existe en la matriz (por ejemplo, uno heredado del prototipo) no pasa', () => {
    for (const rol of ['constructor', '__proto__', 'toString', 'SUPERADMIN']) {
      expect(resultado(rol as RolUsuario, 'EDITAR_RENDIMIENTO', 'CON_APROBACION'), rol).toEqual([403, 'SIN_PERMISO']);
    }
  });
});
