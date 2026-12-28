import { errorDelRangoDeReporte, rangoDeReporte } from '@aquagestion/contratos';
import type { ZodType } from 'zod';
import { hoyEnLima } from '../../comun/fechas';
import { ValidarCon } from '../../comun/validacion';
import { consultaInvalida } from '../reportes/errores';

/**
 * Los parámetros de la lista y del Excel (spec 036, criterios 7 y 25): el esquema estricto de cada ruta y, con el reloj de Lima, el rango por omisión y sus
 * límites (criterio 10 de la 033). No lee la base: el Excel lo usa antes de ocupar la cola.
 */
export function resolverConsultaDeAuditoria<T extends { desde?: string | undefined; hasta?: string | undefined }>(
  esquema: ZodType<T>,
  cruda: Record<string, string | string[]>,
  ahora: Date,
): T & { readonly desde: string; readonly hasta: string } {
  const consulta = new ValidarCon(esquema).transform(cruda);
  const hoy = hoyEnLima(ahora);
  const rango = rangoDeReporte(consulta, hoy);
  const error = errorDelRangoDeReporte(rango, hoy);
  if (error !== null) throw consultaInvalida(error.campo, error.mensaje);
  return { ...consulta, ...rango };
}
