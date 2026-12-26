import { detallesValidacionSchema } from '@aquagestion/contratos';
import { ErrorDeApi, esErrorDeApi } from '../api/cliente';

export const MENSAJE_SIN_SERVIDOR = 'No se pudo contactar al servidor. Revisa tu conexión e inténtalo de nuevo.';

/** Un 404 al pedir algo de un alumno: no está en la academia o ya no es alumno. */
export const TEXTO_ALUMNO_NO_ENCONTRADO = 'No encontramos a este alumno.';

/** Error de red o del servidor sin un caso propio. */
export function mensajeGeneral(error: unknown): string {
  return error instanceof ErrorDeApi && error.estado < 500 ? error.message : MENSAJE_SIN_SERVIDOR;
}

/** Errores por campo de un 400 `SOLICITUD_INVALIDA` (`detalles.errores`), o una lista vacía. */
export function erroresPorCampo(error: unknown): { campo: string; mensaje: string }[] {
  if (!esErrorDeApi(error, 400)) return [];
  const detalles = detallesValidacionSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data.errores : [];
}

/** El mensaje del total de varios meses en los `detalles` de un `SELECCION_NO_VALIDA` (campo `meses` o `inscripcion.meses`), o `null`. */
export function errorDeMesesDe(detalles: unknown): string | null {
  const resultado = detallesValidacionSchema.safeParse(detalles);
  if (!resultado.success) return null;
  return resultado.data.errores.find((error) => error.campo.endsWith('meses'))?.mensaje ?? null;
}
