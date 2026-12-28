import {
  type DetalleDeAuditoria,
  detalleDeAuditoriaSchema,
  type RespuestaAuditoria,
  respuestaAuditoriaSchema,
  type RespuestaDatosAnteriores,
  respuestaDatosAnterioresSchema,
  type RespuestaOpcionesDeAuditoria,
  respuestaOpcionesDeAuditoriaSchema,
} from '@aquagestion/contratos';
import { pedirArchivoConNombre, pedirJson } from '../../api/cliente';
import { TIPO_DEL_ARCHIVO } from '../reportes/api';
import { type ConsultaDeAuditoria, textoDeLaConsulta } from './consulta';

/** La lista de operaciones con sus filtros; con `despuesDe`, las siguientes 50 (spec 036, criterios 6 a 10). */
export async function obtenerAuditoria(consulta: ConsultaDeAuditoria): Promise<RespuestaAuditoria> {
  const texto = textoDeLaConsulta(consulta);
  return (await pedirJson(`/api/auditoria${texto === '' ? '' : `?${texto}`}`, respuestaAuditoriaSchema)).datos;
}

/** Los tipos y las personas del personal para los filtros (criterio 18). */
export async function obtenerOpciones(): Promise<RespuestaOpcionesDeAuditoria> {
  return (await pedirJson('/api/auditoria/opciones', respuestaOpcionesDeAuditoriaSchema)).datos;
}

/** El detalle de una operación, ya en palabras (criterios 11 a 16). */
export async function obtenerDetalle(id: string): Promise<DetalleDeAuditoria> {
  return (await pedirJson(`/api/auditoria/${encodeURIComponent(id)}`, detalleDeAuditoriaSchema)).datos;
}

/** El Excel con los filtros de la lista, sin páginas (036b, criterio 30): su contenido y el nombre que manda la API. */
export function obtenerExcel(consulta: ConsultaDeAuditoria, senal: AbortSignal) {
  const texto = textoDeLaConsulta(consulta);
  return pedirArchivoConNombre(`/api/auditoria/xlsx${texto === '' ? '' : `?${texto}`}`, TIPO_DEL_ARCHIVO.xlsx, senal);
}

/** Los valores de antes y de después de una edición de alumno. Cada pedido queda registrado (036b, criterios 23 y 24). */
export async function obtenerDatosAnteriores(id: string): Promise<RespuestaDatosAnteriores> {
  return (await pedirJson(`/api/auditoria/${encodeURIComponent(id)}/datos-anteriores`, respuestaDatosAnterioresSchema))
    .datos;
}
