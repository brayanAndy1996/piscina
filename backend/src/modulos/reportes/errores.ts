import { MENSAJE_REPORTE_DEMASIADO_GRANDE, TOPE_DE_FILAS_DE_REPORTE } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';

/** El 400 de una consulta de un reporte cuyo error sale de comparar con el reloj (un `hasta` futuro, un periodo de más de 12 meses): el mismo formato de los esquemas. */
export function consultaInvalida(campo: string, mensaje: string): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, { errores: [{ campo, mensaje }] });
}

/**
 * El 422 de un reporte con más filas que su tope (criterio 12): nunca se corta en silencio. Por omisión, las 5 000 filas de detalle; el archivo de «Inscripciones en
 * línea» (044) tiene el suyo, de 200, con su mensaje y el mismo código.
 */
export function reporteDemasiadoGrande(
  tope: number = TOPE_DE_FILAS_DE_REPORTE,
  mensaje: string = MENSAJE_REPORTE_DEMASIADO_GRANDE,
): ErrorNegocio {
  return new ErrorNegocio(422, 'REPORTE_DEMASIADO_GRANDE', mensaje, { tope });
}
