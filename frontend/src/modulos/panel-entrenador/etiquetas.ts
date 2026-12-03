import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Los textos del panel del entrenador (spec 012, criterios 23 a 25). Todo en español y sin códigos. */

export const TEXTO_SOLO_LECTURA = 'Para corregir un dato del alumno, avisa a recepción.';
export const TEXTO_SIN_CLASES_HOY = 'Hoy no tienes clases';
export const TEXTO_SIN_CLASES_ASIGNADAS = 'Todavía no tienes clases asignadas';
export const TEXTO_SIN_ALUMNOS = 'Esta clase no tiene alumnos este mes.';
export const TEXTO_SIN_CLASES_PARTICULARES = 'No tienes clases particulares programadas.';
export const TEXTO_NO_ES_SU_ALUMNO = 'No encontramos a este alumno entre los tuyos.';

/** «1 alumno», «2 alumnos», «0 alumnos». */
export function textoDeAlumnos(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'alumno' : 'alumnos'}`;
}

export function mensajeDelHorario(error: unknown): string {
  return mensajeGeneral(error);
}

export function mensajeDeLaFicha(error: unknown): string {
  if (esErrorDeApi(error, 404)) return TEXTO_NO_ES_SU_ALUMNO;
  return mensajeGeneral(error);
}
