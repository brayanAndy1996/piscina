import { MENSAJE_REPORTE_DEMASIADO_GRANDE, TOPE_DE_FILAS_DE_REPORTE } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';

/** El 400 de una consulta de un reporte cuyo error sale de comparar con el reloj (un `hasta` futuro, un periodo de más de 12 meses): el mismo formato de los esquemas. */
export function consultaInvalida(campo: string, mensaje: string): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, { errores: [{ campo, mensaje }] });
}

/** El 422 de un reporte con más de `TOPE_DE_FILAS_DE_REPORTE` filas de detalle (criterio 12): nunca se corta en silencio. */
export function reporteDemasiadoGrande(): ErrorNegocio {
  return new ErrorNegocio(422, 'REPORTE_DEMASIADO_GRANDE', MENSAJE_REPORTE_DEMASIADO_GRANDE, {
    tope: TOPE_DE_FILAS_DE_REPORTE,
  });
}
