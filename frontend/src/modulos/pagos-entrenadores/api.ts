import {
  type AnularPagoEntrenador,
  type FiltroPagosEntrenadores,
  type RegistrarPagoEntrenador,
  respuestaListaPagosEntrenadoresSchema,
  respuestaMisPagosSchema,
  respuestaPagoEntrenadorSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de los pagos a entrenadores (spec 019). La academia sale de la sesión: ninguna ruta la lleva. */

const base = '/api/pagos-entrenadores';

/** `GET /api/pagos-entrenadores` (criterio 19): solo viajan los filtros que se eligieron; sin meses, la API aplica de M−11 a M+1. */
export async function listarPagos(filtro: FiltroPagosEntrenadores) {
  const parametros = new URLSearchParams();
  if (filtro.entrenadorId) parametros.set('entrenadorId', filtro.entrenadorId);
  if (filtro.desde) parametros.set('desde', filtro.desde);
  if (filtro.hasta) parametros.set('hasta', filtro.hasta);
  const texto = parametros.toString();
  return (await pedirJson(texto ? `${base}?${texto}` : base, respuestaListaPagosEntrenadoresSchema)).datos;
}

/** 201 al registrar; 200 si es el reintento de la misma clave (criterio 14). */
export async function registrarPago(datos: RegistrarPagoEntrenador) {
  return (await enviarJson('POST', base, datos, respuestaPagoEntrenadorSchema, [200, 201])).datos.pagoEntrenador;
}

/** 200 con el pago como quedó (criterio 18); anular dos veces responde lo mismo. */
export async function anularPago({ id, datos }: { id: string; datos: AnularPagoEntrenador }) {
  const ruta = `${base}/${encodeURIComponent(id)}/anulacion`;
  return (await enviarJson('POST', ruta, datos, respuestaPagoEntrenadorSchema, [200])).datos.pagoEntrenador;
}

/** `GET /api/mis-pagos` (criterio 20): los pagos del entrenador de la sesión. */
export async function listarMisPagos() {
  return (await pedirJson('/api/mis-pagos', respuestaMisPagosSchema)).datos.pagos;
}
