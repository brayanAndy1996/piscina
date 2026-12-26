import { type Alcance, MATRIZ_PERMISOS, type Permiso } from '@aquagestion/contratos';
import { sinPermiso } from './errores-de-acceso';
import type { SesionVerificada } from './tipos';

/**
 * La celda del rol de la sesión en la fila de un permiso (spec 014, DT-4), o `undefined` si el rol no tiene celda. Es la forma de decidir el alcance en un manejador que atiende
 * a más de un rol con alcances distintos (las rutas de `/api/multimedia`: `TODO` del personal y `CON_APROBACION` o `APROBADAS_Y_SUYAS` del entrenador). Lee `MATRIZ_PERMISOS` con el rol
 * de la sesión (leído de la base en cada petición), nunca de la petición.
 */
export function celdaDelPermiso(sesion: SesionVerificada, permiso: Permiso): Alcance | undefined {
  const fila: Readonly<Partial<Record<string, Alcance>>> = MATRIZ_PERMISOS[permiso];
  return Object.hasOwn(fila, sesion.usuario.rol) ? fila[sesion.usuario.rol] : undefined;
}

/**
 * El alcance de una ruta, de una vez para cualquier permiso (spec 013, criterio 3; DT-13). El guard de `@Permiso` ya comprobó que el rol tiene alguna celda en la fila del
 * permiso; aquí se exige que la celda sea la que la ruta atiende: por ejemplo `VER_FICHA_ALUMNO` con `TODO` (recepción) y no con `DATOS_LIMITADOS` (el entrenador, que usa las
 * rutas de `/api/mis-alumnos`). Quien tiene otra celda recibe 403 `SIN_PERMISO`. Va en la primera línea del manejador, antes de leer el `{id}`, la consulta o el cuerpo. Lee la
 * celda de `MATRIZ_PERMISOS` con el rol de la sesión (leído de la base en cada petición), nunca de la petición.
 */
export function exigirCeldaDelPermiso(sesion: SesionVerificada, permiso: Permiso, alcance: Alcance): void {
  if (celdaDelPermiso(sesion, permiso) !== alcance) throw sinPermiso();
}
