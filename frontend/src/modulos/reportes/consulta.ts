import {
  consultaDeCajasSchema,
  consultaIngresosSchema,
  errorDelRangoDeReporte,
  rangoDeReporte,
} from '@aquagestion/contratos';
import { mensajesPorCampo } from '../caja/campos';
import { CATALOGO, type ReporteDeLaPantalla } from './catalogo';

/**
 * Lo que la persona escribe en el formulario de filtros de un reporte (todo texto; vacío es «sin filtro») y su paso a la consulta de la API. La web valida con
 * los mismos esquemas y funciones del contrato que la API (criterios 4, 10 y 22): un error se dice junto a su campo y no se pide nada. Nada de negocio se
 * recalcula aquí.
 */

export interface CamposDeFiltros {
  desde: string;
  hasta: string;
  metodo: string;
  concepto: string;
  planId: string;
  personaId: string;
  codigo: string;
}

export const CAMPOS_VACIOS: CamposDeFiltros = {
  desde: '',
  hasta: '',
  metodo: '',
  concepto: '',
  planId: '',
  personaId: '',
  codigo: '',
};

/** La consulta ya validada, lista para la dirección: solo los parámetros del reporte y solo los que tienen valor. */
export type ConsultaDeReporte = Readonly<Record<string, string>>;

/** Los campos de cada reporte. */
export const CAMPOS_POR_REPORTE: Readonly<Record<ReporteDeLaPantalla, readonly (keyof CamposDeFiltros)[]>> = {
  INGRESOS: ['desde', 'hasta', 'metodo', 'concepto', 'planId', 'personaId', 'codigo'],
  INGRESOS_DIARIOS: ['desde', 'hasta', 'personaId'],
  CIERRES_CAJA: ['desde', 'hasta', 'personaId'],
};

/** Los valores por omisión del criterio 10 a: el mes en curso hasta hoy, o solo hoy en R2. */
export function camposPorOmision(reporte: ReporteDeLaPantalla, hoy: string): CamposDeFiltros {
  const { desde, hasta } = rangoDeReporte({}, hoy, { unSoloDia: CATALOGO[reporte].unSoloDia });
  return { ...CAMPOS_VACIOS, desde, hasta };
}

export type ResultadoDeLaConsulta =
  { ok: true; consulta: ConsultaDeReporte } | { ok: false; errores: Partial<Record<keyof CamposDeFiltros, string>> };

/**
 * Valida lo escrito: el esquema del reporte (forma de las fechas, fechas que existen, código, orden y tope de 12 meses cuando están las dos) y después el rango que
 * la API va a aplicar con sus valores por omisión (una sola fecha puede quedar posterior a hoy o a más de 12 meses). `hoy` es el de Lima.
 */
export function consultaDeCampos(
  reporte: ReporteDeLaPantalla,
  campos: CamposDeFiltros,
  hoy: string,
): ResultadoDeLaConsulta {
  const crudos: Record<string, string> = {};
  for (const nombre of CAMPOS_POR_REPORTE[reporte]) {
    const valor = campos[nombre].trim();
    if (valor !== '') crudos[nombre] = valor;
  }
  const esquema = reporte === 'INGRESOS' ? consultaIngresosSchema : consultaDeCajasSchema;
  const resultado = esquema.safeParse(crudos);
  if (!resultado.success) {
    return { ok: false, errores: mensajesPorCampo(resultado.error) };
  }
  const datos: Record<string, string | undefined> = { ...resultado.data };
  const rango = rangoDeReporte({ desde: datos['desde'], hasta: datos['hasta'] }, hoy, {
    unSoloDia: CATALOGO[reporte].unSoloDia,
  });
  const problema = errorDelRangoDeReporte(rango, hoy);
  if (problema) return { ok: false, errores: { [problema.campo]: problema.mensaje } };
  const consulta: Record<string, string> = {};
  for (const [nombre, valor] of Object.entries(datos)) {
    if (valor !== undefined) consulta[nombre] = valor;
  }
  return { ok: true, consulta };
}

/** Los parámetros de la dirección, siempre en el mismo orden (así dos consultas iguales tienen la misma clave). */
export function textoDeLaConsulta(consulta: ConsultaDeReporte): string {
  const parametros = new URLSearchParams();
  for (const nombre of Object.keys(consulta).sort()) parametros.set(nombre, consulta[nombre] as string);
  return parametros.toString();
}
