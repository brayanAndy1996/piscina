import {
  type DetalleDeAuditoria,
  detalleDeAuditoriaSchema,
  type RespuestaAuditoria,
  respuestaAuditoriaSchema,
  type RespuestaOpcionesDeAuditoria,
  respuestaOpcionesDeAuditoriaSchema,
} from '@aquagestion/contratos';
import { pedirJson } from '../../api/cliente';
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
