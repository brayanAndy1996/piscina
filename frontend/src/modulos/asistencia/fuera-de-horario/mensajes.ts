import { esErrorDeApi } from '../../../api/cliente';

/** Los textos de la autorización fuera de horario (spec 020, criterios 30 a 33), tal cual están en la especificación. */

export const TITULO_DEL_DIALOGO = 'Autorizar asistencia fuera de horario';
export const ETIQUETA_FUERA_DE_HORARIO = 'Autorizada fuera de horario';
export const MENSAJE_SIN_CLASES = 'No hay clases en curso en este momento.';
export const MENSAJE_ERROR_DE_LA_LISTA = 'No se pudieron cargar las clases en curso.';
export const MENSAJE_SIN_CLASE_ELEGIDA = 'Elige una clase.';
export const MENSAJE_MOTIVO_INVALIDO = 'Escribe el motivo (de 3 a 200 caracteres).';
export const AYUDA_DEL_MOTIVO = 'De 3 a 200 caracteres. Queda en la auditoría.';

/** «3 cupos libres» o «1 cupo libre». Una clase sin cupo no usa este texto: lleva la insignia «Sin cupo». */
export function textoDeCuposLibres(cuposLibres: number): string {
  return cuposLibres === 1 ? '1 cupo libre' : `${cuposLibres} cupos libres`;
}

export function avisoDeOtroNivel(nivelDeLaClase: string, nivelDelAlumno: string): string {
  return `Esta clase es de nivel ${nivelDeLaClase} y el alumno es de nivel ${nivelDelAlumno}. Se recomienda que asista a una clase de su mismo nivel.`;
}

/** Autorizar otra clase no quita la de su horario (045a, criterio 24): puede ir a las dos. */
export function avisoDeClaseNormalPendiente(horaInicio: string, horaFin: string): string {
  return `Hoy también tiene su clase de ${horaInicio} a ${horaFin}: puede ir a las dos, y cada una descuenta una clase.`;
}

const MENSAJE_GENERAL = 'No se pudo autorizar. Inténtalo de nuevo.';

/** El texto del error del envío (criterio 32). Los códigos 409 de los pasos a a e no llegan aquí: se muestran como la tarjeta del escaneo. */
export function mensajeDeAutorizacion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'SIN_CUPO')) return 'La piscina ya no tiene cupo a esta hora.';
  if (esErrorDeApi(error, 409, 'CLASE_NO_EN_CURSO')) return 'Esa clase ya no está en curso. Elige otra.';
  if (esErrorDeApi(error, 409, 'HORARIO_CERRADO')) return 'La piscina está cerrada en ese horario.';
  if (esErrorDeApi(error, 409, 'EN_SU_HORARIO'))
    return 'El alumno está en el horario de su clase: márcalo con el escaneo normal.';
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) return 'Este intento ya se usó. Vuelve a abrir la autorización.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para autorizar asistencias fuera de horario.';
  return MENSAJE_GENERAL;
}

/** Con estos errores la lista de clases ya no es la que se ve: se vuelve a pedir y se quita la clase elegida. */
export function pideVolverALeerLasClases(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'SIN_CUPO') || esErrorDeApi(error, 409, 'CLASE_NO_EN_CURSO');
}
