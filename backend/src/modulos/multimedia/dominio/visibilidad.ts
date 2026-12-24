import type { Alcance } from '@aquagestion/contratos';

/**
 * Quién sube, quién ve y quién borra una foto (specs 014 y 041b, criterios 37, 38 y 44; RN-19, D-43, sección 2.1). Dominio puro: decide a partir de la celda de la matriz del rol de la
 * sesión (DT-4), del estado y el autor de la foto y de si su alumno es visible para el entrenador (de `leerAlumnoVisible`, que consulta la base). No lee la base ni el reloj.
 *
 * Las rutas de `/api/multimedia` atienden al personal (celda `TODO`: el administrador, y la secretaria solo para ver) y al entrenador (`CON_APROBACION` para subir y borrar,
 * `APROBADAS_Y_SUYAS` para ver); cualquier otra celda (la secretaria no tiene la de subir; el alumno tiene `PROPIO` y usa `/api/mi-panel/multimedia`) no pasa: 403 `SIN_PERMISO` del
 * manejador.
 */

/** Cómo se comporta una ruta de `/api/multimedia` con esa celda: `ADMINISTRADOR` es la celda `TODO` (todo), `ENTRENADOR` la suya, `NINGUNO` es 403. */
export type AudienciaDeMultimedia = 'ADMINISTRADOR' | 'ENTRENADOR' | 'NINGUNO';

/** Las audiencias que pueden hacer algo: todo lo que no es `NINGUNO`. Los servicios solo aceptan estas (falla cerrada, M-1 de la revisión). */
export type AudienciaConAcceso = Exclude<AudienciaDeMultimedia, 'NINGUNO'>;

/** Los estados de una fila de `multimedia` (041b, criterio 36). */
export type EstadoDeLaFila = 'SUBIENDO' | 'PENDIENTE' | 'VISIBLE' | 'RECHAZADA' | 'ELIMINADA' | 'DESCARTADA';

/** Las celdas que aceptan subir y borrar: `TODO` (administrador) y `CON_APROBACION` (entrenador). */
export function audienciaParaEscribir(celda: Alcance | undefined): AudienciaDeMultimedia {
  if (celda === 'TODO') return 'ADMINISTRADOR';
  if (celda === 'CON_APROBACION') return 'ENTRENADOR';
  return 'NINGUNO';
}

/** Las celdas que aceptan ver: `TODO` (administrador y secretaria) y `APROBADAS_Y_SUYAS` (entrenador). La `PROPIO` del alumno es de `/api/mi-panel/multimedia`. */
export function audienciaParaVer(celda: Alcance | undefined): AudienciaDeMultimedia {
  if (celda === 'TODO') return 'ADMINISTRADOR';
  if (celda === 'APROBADAS_Y_SUYAS') return 'ENTRENADOR';
  return 'NINGUNO';
}

/** Cómo termina una subida (criterio 39): la del entrenador espera la aprobación de recepción; la del administrador queda visible al instante. */
export function estadoAlSubir(audiencia: AudienciaConAcceso): 'PENDIENTE' | 'VISIBLE' {
  return audiencia === 'ADMINISTRADOR' ? 'VISIBLE' : 'PENDIENTE';
}

export interface FotoParaDecidir {
  /** Quién la subió. */
  readonly subidoPor: string;
  readonly estado: EstadoDeLaFila;
}

/**
 * ¿La sesión ve la imagen (suponiendo que es de su academia)? La tabla del criterio 38: el personal, las `VISIBLE` y las `PENDIENTE`; el entrenador, con el alumno visible, las `VISIBLE`
 * de cualquier autor y las `PENDIENTE` que subió él; nadie más. Ningún otro estado tiene imagen para nadie (la `RECHAZADA` sale en la lista de su autor, sin imagen).
 */
export function puedeVer(
  audiencia: AudienciaDeMultimedia,
  actorId: string,
  foto: FotoParaDecidir,
  alumnoEsVisible: boolean,
): boolean {
  if (audiencia === 'ADMINISTRADOR') return foto.estado === 'VISIBLE' || foto.estado === 'PENDIENTE';
  if (audiencia !== 'ENTRENADOR' || !alumnoEsVisible) return false;
  return foto.estado === 'VISIBLE' || (foto.estado === 'PENDIENTE' && foto.subidoPor === actorId);
}

/**
 * ¿La sesión borra la foto? Solo una `VISIBLE` o una `PENDIENTE` (criterio 44): el administrador, cualquiera; el entrenador, las que subió él, mientras el alumno sea visible (014 DR-4).
 * Nadie más.
 */
export function puedeBorrar(
  audiencia: AudienciaDeMultimedia,
  actorId: string,
  foto: FotoParaDecidir,
  alumnoEsVisible: boolean,
): boolean {
  if (foto.estado !== 'VISIBLE' && foto.estado !== 'PENDIENTE') return false;
  if (audiencia === 'ADMINISTRADOR') return true;
  return audiencia === 'ENTRENADOR' && foto.subidoPor === actorId && alumnoEsVisible;
}
