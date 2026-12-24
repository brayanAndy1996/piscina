import type { EstadoDeFoto, RolUsuario, UsuarioSesion } from '@aquagestion/contratos';
import { alcanceDe } from '../../lib/permisos';

/**
 * Lo que cada rol puede hacer con las fotos, según `MATRIZ_PERMISOS` (sección 2.1; criterio 3 de 014). Solo muestra u oculta: la API vuelve a comprobarlo
 * con la sesión en cada petición.
 */

/** Ve la sección «Fotos» de un alumno (041b, criterio 37): el administrador y la secretaria (todas) y el entrenador (las aprobadas y las suyas). El alumno no. */
export function veFotosDelAlumno(rol: RolUsuario): boolean {
  const alcance = alcanceDe(rol, 'VER_MULTIMEDIA');
  return alcance === 'TODO' || alcance === 'APROBADAS_Y_SUYAS';
}

/** Sube fotos: el administrador (quedan aprobadas) y el entrenador (quedan pendientes), de cualquier alumno. La secretaria no sube ni borra. */
export function subeFotos(rol: RolUsuario): boolean {
  const alcance = alcanceDe(rol, 'SUBIR_MULTIMEDIA');
  return alcance === 'TODO' || alcance === 'CON_APROBACION';
}

/** Lo que sube queda pendiente hasta que recepción lo apruebe. */
export function subeConAprobacion(rol: RolUsuario): boolean {
  return alcanceDe(rol, 'SUBIR_MULTIMEDIA') === 'CON_APROBACION';
}

/** Ve las fotos de todos (administrador y secretaria), incluidas las pendientes: sabe cuántas se borran al revocar el uso de imagen. */
export function veFotosDeTodos(rol: RolUsuario): boolean {
  return alcanceDe(rol, 'VER_MULTIMEDIA') === 'TODO';
}

/**
 * Si se ofrece «Borrar» en esa foto (041b, criterio 44): el administrador, en cualquiera; el entrenador, en las que subió él; la secretaria, en ninguna.
 * La lista no trae el id del autor: una pendiente que ve un entrenador es suya, y una aprobada se reconoce por su nombre. La API vuelve a comprobarlo.
 */
export function puedeBorrarFoto(
  usuario: Pick<UsuarioSesion, 'rol' | 'nombres' | 'apellidos'>,
  foto: { estado?: EstadoDeFoto | undefined; subidoPor: { nombres: string; apellidos: string } },
): boolean {
  if (!subeFotos(usuario.rol) || foto.estado === 'RECHAZADA') return false;
  if (!subeConAprobacion(usuario.rol)) return true;
  return (
    foto.estado === 'PENDIENTE' ||
    (foto.subidoPor.nombres === usuario.nombres && foto.subidoPor.apellidos === usuario.apellidos)
  );
}
