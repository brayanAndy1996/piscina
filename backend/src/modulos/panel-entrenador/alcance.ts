import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import type { SesionVerificada } from '../autenticacion/tipos';

/**
 * El alcance de las rutas del entrenador (spec 012, criterio 4; DT-2; 041a, criterio 1): `VER_FICHA_ALUMNO` con alcance `DATOS_LIMITADOS` (el horario, la ficha y el buscador) y `VER_REPORTES_ASISTENCIA` con
 * alcance `SUS_CLASES` (la asistencia), que hoy son solo del `ENTRENADOR`. El guard ya comprobó que el rol tiene la celda; aquí se exige que sea la del entrenador: el `ADMIN` y la
 * `SECRETARIA` (`TODO`) y el `ALUMNO` (`PROPIO`) reciben 403 `SIN_PERMISO`; ven al alumno por sus propias rutas. Va antes de cualquier lectura, del `mes` y del `{id}`.
 */
export function exigirAlcanceDelEntrenador(
  sesion: SesionVerificada,
  permiso: 'VER_FICHA_ALUMNO' | 'VER_REPORTES_ASISTENCIA',
): void {
  const fila = MATRIZ_PERMISOS[permiso];
  const celda = Object.hasOwn(fila, sesion.usuario.rol) ? fila[sesion.usuario.rol] : undefined;
  const esperada = permiso === 'VER_FICHA_ALUMNO' ? 'DATOS_LIMITADOS' : 'SUS_CLASES';
  if (celda !== esperada) throw sinPermiso();
}
