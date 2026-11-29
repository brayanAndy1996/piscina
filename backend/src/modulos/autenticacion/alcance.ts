import { type Alcance, MATRIZ_PERMISOS, type Permiso } from '@aquagestion/contratos';
import { sinPermiso } from './errores-de-acceso';
import type { SesionVerificada } from './tipos';

/**
 * El alcance de una ruta, de una vez para cualquier permiso (spec 013, criterio 3; DT-13). El guard de `@Permiso` ya comprobó que el rol tiene alguna celda en la fila del
 * permiso; aquí se exige que la celda sea la que la ruta atiende: por ejemplo `VER_FICHA_ALUMNO` con `TODO` (recepción) y no con `SUS_ALUMNOS` (el entrenador, que usa las
 * rutas de `/api/mis-alumnos`). Quien tiene otra celda recibe 403 `SIN_PERMISO`. Va en la primera línea del manejador, antes de leer el `{id}`, la consulta o el cuerpo. Lee la
 * celda de `MATRIZ_PERMISOS` con el rol de la sesión (leído de la base en cada petición), nunca de la petición.
 */
export function exigirCeldaDelPermiso(sesion: SesionVerificada, permiso: Permiso, alcance: Alcance): void {
  const fila = MATRIZ_PERMISOS[permiso];
  const celda = Object.hasOwn(fila, sesion.usuario.rol) ? fila[sesion.usuario.rol] : undefined;
  if (celda !== alcance) throw sinPermiso();
}
