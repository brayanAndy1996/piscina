import { MENSAJE_AUDITORIA_DEMASIADO_GRANDE } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { DescargaCanceladaError } from '../../lib/descargas-en-curso';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { esSinAcceso, MENSAJE_DESCARGA_FALLIDA, MENSAJE_MUCHAS_DESCARGAS } from '../reportes/mensajes';
import { esErrorDeCambioDeSesion } from '../sesion/hooks';

/** Los filtros que tienen un sitio para su mensaje de error. */
const CAMPOS_DE_LOS_FILTROS = ['desde', 'hasta', 'tipo', 'quien', 'alumnoId'];

/**
 * Lo que se dice cuando falla «Descargar Excel» (036b, criterio 30). `null` si no hay nada que decir aquí: la descarga se canceló, la sesión cambió, es un 401
 * o un 403 (la pantalla se vacía) o un 400 de un filtro (va junto a su campo).
 */
export function mensajeDeLaDescarga(error: unknown): string | null {
  if (error === null || error === undefined) return null;
  if (error instanceof DescargaCanceladaError || esErrorDeCambioDeSesion(error) || esSinAcceso(error)) return null;
  if (esErrorDeApi(error, 400)) {
    const conSitio = erroresPorCampo(error).some(({ campo }) => CAMPOS_DE_LOS_FILTROS.includes(campo));
    return conSitio ? null : mensajeGeneral(error);
  }
  if (esErrorDeApi(error, 422, 'REPORTE_DEMASIADO_GRANDE')) return MENSAJE_AUDITORIA_DEMASIADO_GRANDE;
  if (esErrorDeApi(error, 429, 'DEMASIADAS_SOLICITUDES')) return MENSAJE_MUCHAS_DESCARGAS;
  return MENSAJE_DESCARGA_FALLIDA;
}
