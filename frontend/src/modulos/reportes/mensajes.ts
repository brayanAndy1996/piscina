import { MENSAJE_REPORTE_DEMASIADO_GRANDE } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { DescargaCanceladaError } from '../../lib/descargas-en-curso';
import { mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion } from '../sesion/hooks';
import { type ReporteDeLaPantalla } from './catalogo';

/** Lo que se dice ante cada error de los reportes (criterio 43). Los textos van en español y sin códigos. */

export const MENSAJE_MUCHAS_DESCARGAS = 'Hay muchas descargas en curso. Intenta en unos segundos.';
export const MENSAJE_DESCARGA_FALLIDA = 'No se pudo descargar el archivo';
/** «Inscripciones en línea»: entre ver y descargar entraron pagos y la parte pedida ya no cabe en un archivo (044, criterio 16). */
export const MENSAJE_INSCRIPCIONES_NUEVAS = 'Hay inscripciones nuevas en estas fechas. Vuelve a ver el reporte.';
export const MENSAJE_SIN_ACCESO = 'No se pueden mostrar los reportes.';
const MENSAJE_PERIODO_MAS_CORTO = 'El reporte tiene más de 5 000 inscripciones. Elige un periodo más corto.';

/** R5: un alumno que no existe, es de otra academia o es un cliente responde el mismo 404 (034, criterio 8). */
export const MENSAJE_ALUMNO_NO_ENCONTRADO = 'No se encontró al alumno';

/** 401 y 403: la sesión ya no vale o el rol ya no tiene el permiso. No queda ninguna cifra a la vista (criterio 43). */
export function esSinAcceso(...errores: unknown[]): boolean {
  return errores.some((error) => esErrorDeApi(error, 401) || esErrorDeApi(error, 403));
}

/**
 * Lo que se dice cuando falla un archivo. `null` si no hay nada que decir aquí: la descarga se canceló, la sesión cambió (la web ya lleva a la página que
 * corresponde), o es un 400 (sus mensajes van junto a cada campo) o un 401 o 403 (la pantalla se vacía).
 */
export function mensajeDeDescarga(error: unknown, reporte: ReporteDeLaPantalla): string | null {
  if (error === null || error === undefined) return null;
  if (error instanceof DescargaCanceladaError || esErrorDeCambioDeSesion(error) || esSinAcceso(error)) return null;
  if (esErrorDeApi(error, 400)) return null;
  if (esErrorDeApi(error, 404)) return MENSAJE_ALUMNO_NO_ENCONTRADO;
  if (esErrorDeApi(error, 422, 'REPORTE_DEMASIADO_GRANDE')) {
    return reporte === 'INSCRIPCIONES_EN_LINEA' ? MENSAJE_INSCRIPCIONES_NUEVAS : MENSAJE_REPORTE_DEMASIADO_GRANDE;
  }
  if (esErrorDeApi(error, 429, 'DEMASIADAS_SOLICITUDES')) return MENSAJE_MUCHAS_DESCARGAS;
  return MENSAJE_DESCARGA_FALLIDA;
}

/** Lo que se dice cuando falla la lectura de un reporte en pantalla (el 400 va junto a los campos y el 401 y el 403 vacían la pantalla). */
export function mensajeDelReporte(error: unknown, reporte: ReporteDeLaPantalla): string | null {
  if (error === null || error === undefined) return null;
  if (esErrorDeApi(error, 400) || esSinAcceso(error)) return null;
  if (esErrorDeApi(error, 404)) return MENSAJE_ALUMNO_NO_ENCONTRADO;
  if (esErrorDeApi(error, 422, 'REPORTE_DEMASIADO_GRANDE')) {
    // Este reporte solo ofrece sus partes después de verlo: no se sugiere descargarlo.
    return reporte === 'INSCRIPCIONES_EN_LINEA' ? MENSAJE_PERIODO_MAS_CORTO : MENSAJE_REPORTE_DEMASIADO_GRANDE;
  }
  return `No se pudo cargar el reporte. ${mensajeGeneral(error)}`;
}
