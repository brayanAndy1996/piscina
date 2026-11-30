import type { RolUsuario } from '@aquagestion/contratos';
import { alcanceDe } from '../../lib/permisos';

/**
 * Lo que cada rol puede hacer con las fotos, según `MATRIZ_PERMISOS` (sección 2.1; criterio 3 de 014). Solo muestra u oculta: la API vuelve a comprobarlo
 * con la sesión en cada petición.
 */

/** Ve la sección «Fotos» de un alumno: el administrador (todas) y el entrenador (las que subió). La secretaria y el alumno no. */
export function veFotosDelAlumno(rol: RolUsuario): boolean {
  const alcance = alcanceDe(rol, 'VER_MULTIMEDIA');
  return alcance === 'TODO' || alcance === 'LOS_QUE_SUBE';
}

/** Sube y borra fotos: el administrador (cualquier alumno) y el entrenador (sus alumnos). */
export function subeFotos(rol: RolUsuario): boolean {
  const alcance = alcanceDe(rol, 'SUBIR_MULTIMEDIA');
  return alcance === 'TODO' || alcance === 'SUS_ALUMNOS';
}

/** Ve las fotos de todos los que las subieron (el administrador): en la lista se dice quién subió cada una. */
export function veFotosDeTodos(rol: RolUsuario): boolean {
  return alcanceDe(rol, 'VER_MULTIMEDIA') === 'TODO';
}
