import {
  respuestaAsistenciaAlumnoSchema,
  respuestaAsistenciaEntrenadoresSchema,
  respuestaAsistenciaGeneralSchema,
  respuestaCierresCajaSchema,
  respuestaCierresYRecuperacionesSchema,
  respuestaClasesParticularesDeReporteSchema,
  respuestaExcepcionesSchema,
  respuestaIngresosDiariosSchema,
  respuestaIngresosSchema,
  respuestaInscripcionesEnLineaSchema,
  respuestaMensualidadesSchema,
  respuestaOcupacionDeAforoSchema,
  respuestaOpcionesDeAsistenciaSchema,
  respuestaOpcionesDeReportesSchema,
  respuestaPagosEntrenadoresSchema,
  respuestaPagosYapeTransferenciaSchema,
  respuestaAjustesDeMontoSchema,
} from '@aquagestion/contratos';
import { z } from 'zod';
import { pedirArchivoConNombre, pedirJson } from '../../api/cliente';
import { CATALOGO, type ReporteDeLaPantalla } from './catalogo';
import { type ConsultaDeReporte, textoDeLaConsulta } from './consulta';

/** Llamadas de los reportes de dinero (spec 033) y de asistencia y operación (spec 034). La academia sale de la sesión: ninguna ruta la lleva (criterio 4). */

/** La respuesta de cualquiera de los reportes que muestra la pantalla; el campo `reporte` dice cuál es. */
export const respuestaDeReporteSchema = z.discriminatedUnion('reporte', [
  respuestaIngresosSchema,
  respuestaIngresosDiariosSchema,
  respuestaCierresCajaSchema,
  respuestaPagosYapeTransferenciaSchema,
  respuestaAjustesDeMontoSchema,
  respuestaPagosEntrenadoresSchema,
  respuestaInscripcionesEnLineaSchema,
  respuestaAsistenciaGeneralSchema,
  respuestaAsistenciaAlumnoSchema,
  respuestaMensualidadesSchema,
  respuestaClasesParticularesDeReporteSchema,
  respuestaOcupacionDeAforoSchema,
  respuestaExcepcionesSchema,
  respuestaCierresYRecuperacionesSchema,
  respuestaAsistenciaEntrenadoresSchema,
]);
export type RespuestaDeReporte = z.infer<typeof respuestaDeReporteSchema>;

export interface PedidoDeReporte {
  reporte: ReporteDeLaPantalla;
  consulta: ConsultaDeReporte;
}

export const TIPO_DEL_ARCHIVO = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;
export type FormatoDeArchivo = keyof typeof TIPO_DEL_ARCHIVO;

/** La dirección de un reporte (o de su archivo) con la consulta ya validada. */
export function rutaDelReporte({ reporte, consulta }: PedidoDeReporte, formato?: FormatoDeArchivo): string {
  const base = `/api/reportes/${CATALOGO[reporte].ruta}${formato ? `/${formato}` : ''}`;
  const texto = textoDeLaConsulta(consulta);
  return texto === '' ? base : `${base}?${texto}`;
}

/** Lo que cada alcance puede elegir en los filtros (criterio 40). */
export async function obtenerOpciones() {
  return (await pedirJson('/api/reportes/opciones', respuestaOpcionesDeReportesSchema)).datos;
}

/** Lo que cada alcance puede elegir en los filtros de los reportes de asistencia (034, criterio 34): los reportes que puede ver, sus clases, entrenadores y planes. */
export async function obtenerOpcionesDeAsistencia() {
  return (await pedirJson('/api/reportes/opciones-asistencia', respuestaOpcionesDeAsistenciaSchema)).datos;
}

export async function obtenerReporte(pedido: PedidoDeReporte) {
  return (await pedirJson(rutaDelReporte(pedido), respuestaDeReporteSchema)).datos;
}

/** El archivo de un reporte con los mismos filtros que el JSON (criterio 32): su contenido y el nombre que manda la API. */
export async function obtenerArchivoDelReporte(
  pedido: PedidoDeReporte,
  formato: FormatoDeArchivo,
  senal?: AbortSignal,
) {
  return pedirArchivoConNombre(rutaDelReporte(pedido, formato), TIPO_DEL_ARCHIVO[formato], senal);
}

/** El nombre del archivo si la API no manda uno: `ingresos-2026-12-01-al-2026-12-20.xlsx`. */
export function nombreDeRespaldo(pedido: PedidoDeReporte, formato: FormatoDeArchivo): string {
  const { desde, hasta, mes } = pedido.consulta;
  const periodo =
    mes !== undefined ? `-${mes}` : desde !== undefined && hasta !== undefined ? `-${desde}-al-${hasta}` : '';
  return `${CATALOGO[pedido.reporte].ruta}${periodo}.${formato}`;
}
