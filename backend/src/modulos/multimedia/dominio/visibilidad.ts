import type { Alcance } from '@aquagestion/contratos';

/**
 * Quién sube, quién ve y quién borra una foto (spec 014, definiciones «Quién ve un archivo» y «Quién borra un archivo»; RN-19, sección 2.1, DR-4, DR-9). Dominio puro: decide a partir
 * de la celda de la matriz del rol de la sesión (DT-4), del autor de la foto y de si el alumno es «suyo» (de `leerAlumnoDelEntrenador`, que consulta la base). No lee la base ni el reloj.
 *
 * Las rutas de `/api/multimedia` atienden al administrador (celda `TODO`) y al entrenador (`SUS_ALUMNOS` para subir y borrar, `LOS_QUE_SUBE` para ver); cualquier otra celda (la
 * secretaria no tiene fila; el alumno tiene `PROPIO` y usa `/api/mi-panel/multimedia`) no pasa: 403 `SIN_PERMISO` del manejador.
 */

/** Cómo se comporta una ruta de `/api/multimedia` con esa celda: `ADMINISTRADOR` es el administrador (todo), `ENTRENADOR` solo lo suyo, `NINGUNO` es 403. */
export type AudienciaDeMultimedia = 'ADMINISTRADOR' | 'ENTRENADOR' | 'NINGUNO';

/** Las audiencias que pueden hacer algo: todo lo que no es `NINGUNO`. Los servicios solo aceptan estas (falla cerrada, M-1 de la revisión). */
export type AudienciaConAcceso = Exclude<AudienciaDeMultimedia, 'NINGUNO'>;

/** Las celdas que aceptan subir y borrar: `TODO` (administrador) y `SUS_ALUMNOS` (entrenador). */
export function audienciaParaEscribir(celda: Alcance | undefined): AudienciaDeMultimedia {
  if (celda === 'TODO') return 'ADMINISTRADOR';
  if (celda === 'SUS_ALUMNOS') return 'ENTRENADOR';
  return 'NINGUNO';
}

/** Las celdas que aceptan ver: `TODO` (administrador) y `LOS_QUE_SUBE` (entrenador). La `PROPIO` del alumno es de `/api/mi-panel/multimedia`. */
export function audienciaParaVer(celda: Alcance | undefined): AudienciaDeMultimedia {
  if (celda === 'TODO') return 'ADMINISTRADOR';
  if (celda === 'LOS_QUE_SUBE') return 'ENTRENADOR';
  return 'NINGUNO';
}

export interface FotoParaDecidir {
  /** Quién la subió. */
  readonly subidoPor: string;
}

/**
 * ¿La sesión ve la foto (suponiendo que está `VISIBLE` y es de su academia)? El administrador, cualquiera; el entrenador, las que subió él y mientras el alumno sea suyo en el mes en curso
 * (DR-9); nadie más.
 */
export function puedeVer(
  audiencia: AudienciaDeMultimedia,
  actorId: string,
  foto: FotoParaDecidir,
  alumnoEsDelEntrenador: boolean,
): boolean {
  if (audiencia === 'ADMINISTRADOR') return true;
  if (audiencia === 'ENTRENADOR') return foto.subidoPor === actorId && alumnoEsDelEntrenador;
  return false;
}

/** ¿La sesión borra la foto? El administrador, cualquiera; el entrenador, las que ve (DR-4): las suyas, mientras el alumno sea suyo. Nadie más. */
export function puedeBorrar(
  audiencia: AudienciaDeMultimedia,
  actorId: string,
  foto: FotoParaDecidir,
  alumnoEsDelEntrenador: boolean,
): boolean {
  return puedeVer(audiencia, actorId, foto, alumnoEsDelEntrenador);
}
