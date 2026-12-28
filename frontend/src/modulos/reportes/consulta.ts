import {
  consultaAsistenciaAlumnoSchema,
  consultaAsistenciaEntrenadoresSchema,
  consultaAsistenciaGeneralSchema,
  consultaCierresYRecuperacionesSchema,
  consultaClasesParticularesDeReporteSchema,
  consultaDeCajasSchema,
  consultaAjustesDeMontoSchema,
  consultaExcepcionesSchema,
  consultaIngresosSchema,
  consultaInscripcionesEnLineaSchema,
  consultaMensualidadesSchema,
  consultaOcupacionDeAforoSchema,
  consultaPagosEntrenadoresSchema,
  consultaPagosYapeTransferenciaSchema,
  errorDelRangoDeMesesDeReporte,
  errorDelRangoConFuturo,
  errorDelRangoDeReporte,
  MENSAJE_MES_FUTURO_DE_REPORTE,
  rangoConFuturo,
  rangoDeMesesDeReporte,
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
  /** R9: quién hizo el ajuste; vacío, todos. */
  ajustadoPorId: string;
  /** R8: `PENDIENTE_VERIFICACION` o `RECHAZADO`; vacío, los dos. R7: el estado de la mensualidad. R10: el estado de la clase particular. */
  estado: string;
  /** R13: el tipo de excepción; vacío, los cuatro. */
  tipo: string;
  /** R14, R4, R6, R10 y R11: el entrenador; vacío, todos. */
  entrenadorId: string;
  /** R4, R7 y R11: una clase (en R7, el «horario»); vacío, todas. */
  claseId: string;
  /** R4, R7 y R11: el nivel; vacío, todos. */
  nivel: string;
  /** R4 y R11: la hora de inicio de las clases `HH:MM`; vacío, todas. */
  horaInicio: string;
  /** R11: el día de `1` (lunes) a `6` (sábado); vacío, todos. */
  diaSemana: string;
  /** R5: el alumno elegido con el buscador (su id, nunca su DNI). */
  alumnoId: string;
  /** R7: el mes `AAAA-MM`; vacío, el mes de hoy. */
  mes: string;
}

export const CAMPOS_VACIOS: CamposDeFiltros = {
  desde: '',
  hasta: '',
  metodo: '',
  concepto: '',
  planId: '',
  personaId: '',
  ajustadoPorId: '',
  estado: '',
  tipo: '',
  entrenadorId: '',
  claseId: '',
  nivel: '',
  horaInicio: '',
  diaSemana: '',
  alumnoId: '',
  mes: '',
};

/** La consulta ya validada, lista para la dirección: solo los parámetros del reporte y solo los que tienen valor. */
export type ConsultaDeReporte = Readonly<Record<string, string>>;

/** Los campos de cada reporte. */
export const CAMPOS_POR_REPORTE: Readonly<Record<ReporteDeLaPantalla, readonly (keyof CamposDeFiltros)[]>> = {
  INGRESOS: ['desde', 'hasta', 'metodo', 'concepto', 'planId', 'personaId'],
  INGRESOS_DIARIOS: ['desde', 'hasta', 'personaId'],
  CIERRES_CAJA: ['desde', 'hasta', 'personaId'],
  PAGOS_YAPE_TRANSFERENCIA: ['desde', 'hasta', 'estado'],
  AJUSTES_DE_MONTO: ['desde', 'hasta', 'ajustadoPorId'],
  PAGOS_ENTRENADORES: ['desde', 'hasta', 'entrenadorId'],
  INSCRIPCIONES_EN_LINEA: ['desde', 'hasta'],
  ASISTENCIA_GENERAL: ['desde', 'hasta', 'claseId', 'nivel', 'horaInicio', 'entrenadorId'],
  ASISTENCIA_ALUMNO: ['alumnoId', 'desde', 'hasta'],
  MENSUALIDADES: ['mes', 'estado', 'planId', 'nivel', 'claseId'],
  CLASES_PARTICULARES: ['desde', 'hasta', 'entrenadorId', 'estado'],
  OCUPACION_AFORO: ['diaSemana', 'horaInicio'],
  EXCEPCIONES: ['desde', 'hasta', 'tipo'],
  CIERRES_RECUPERACIONES: ['desde', 'hasta'],
  ASISTENCIA_ENTRENADORES: ['desde', 'hasta', 'entrenadorId'],
};

const ESQUEMA_POR_REPORTE = {
  INGRESOS: consultaIngresosSchema,
  INGRESOS_DIARIOS: consultaDeCajasSchema,
  CIERRES_CAJA: consultaDeCajasSchema,
  PAGOS_YAPE_TRANSFERENCIA: consultaPagosYapeTransferenciaSchema,
  AJUSTES_DE_MONTO: consultaAjustesDeMontoSchema,
  PAGOS_ENTRENADORES: consultaPagosEntrenadoresSchema,
  INSCRIPCIONES_EN_LINEA: consultaInscripcionesEnLineaSchema,
  ASISTENCIA_GENERAL: consultaAsistenciaGeneralSchema,
  ASISTENCIA_ALUMNO: consultaAsistenciaAlumnoSchema,
  MENSUALIDADES: consultaMensualidadesSchema,
  CLASES_PARTICULARES: consultaClasesParticularesDeReporteSchema,
  OCUPACION_AFORO: consultaOcupacionDeAforoSchema,
  EXCEPCIONES: consultaExcepcionesSchema,
  CIERRES_RECUPERACIONES: consultaCierresYRecuperacionesSchema,
  ASISTENCIA_ENTRENADORES: consultaAsistenciaEntrenadoresSchema,
} as const;

export const MENSAJE_ELEGIR_ALUMNO = 'Elige al alumno.';

/**
 * Los valores por omisión del criterio 10 a: el mes en curso hasta hoy, solo hoy en R2 y el mes de hoy en R14 (criterio 10 d). En R10 y R15 (034, criterio 11 d) el
 * mes en curso entero, con el futuro; R11 no tiene fechas.
 */
export function camposPorOmision(reporte: ReporteDeLaPantalla, hoy: string): CamposDeFiltros {
  if (CATALOGO[reporte].unMes === true) return { ...CAMPOS_VACIOS, mes: hoy.slice(0, 7) };
  if (CATALOGO[reporte].sinPeriodo === true) return CAMPOS_VACIOS;
  if (CATALOGO[reporte].conFuturo === true) {
    const { desde, hasta } = rangoConFuturo({}, hoy);
    return { ...CAMPOS_VACIOS, desde, hasta };
  }
  if (CATALOGO[reporte].porMeses === true) {
    const { desde, hasta } = rangoDeMesesDeReporte({}, hoy.slice(0, 7));
    return { ...CAMPOS_VACIOS, desde, hasta };
  }
  const { desde, hasta } = rangoDeReporte({}, hoy, { unSoloDia: CATALOGO[reporte].unSoloDia });
  return { ...CAMPOS_VACIOS, desde, hasta };
}

export type ResultadoDeLaConsulta =
  { ok: true; consulta: ConsultaDeReporte } | { ok: false; errores: Partial<Record<keyof CamposDeFiltros, string>> };

/**
 * Valida lo escrito: el esquema del reporte (forma de las fechas, fechas que existen, orden y tope de 12 meses cuando están las dos) y después el rango que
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
  // R5 es de un solo alumno: sin él no hay nada que pedir (el contrato lo pide como texto; aquí se dice con palabras, junto a las demás fallas).
  if (reporte === 'ASISTENCIA_ALUMNO' && crudos['alumnoId'] === undefined) {
    const otras = ESQUEMA_POR_REPORTE[reporte].safeParse({ ...crudos, alumnoId: 'pendiente' });
    return {
      ok: false,
      errores: { ...(otras.success ? {} : mensajesPorCampo(otras.error)), alumnoId: MENSAJE_ELEGIR_ALUMNO },
    };
  }
  const resultado = ESQUEMA_POR_REPORTE[reporte].safeParse(crudos);
  if (!resultado.success) {
    return { ok: false, errores: mensajesPorCampo(resultado.error) };
  }
  // El esquema puede devolver números (el día de R11): la dirección lleva texto.
  const datos: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(resultado.data).map(([nombre, valor]) => [nombre, valor === undefined ? undefined : String(valor)]),
  );
  if (CATALOGO[reporte].unMes === true) {
    // R7: un solo mes; sin él, el de hoy. Uno posterior al de hoy lo rechaza la API; aquí se dice antes de pedir.
    const mes = datos['mes'];
    if (mes !== undefined && mes > hoy.slice(0, 7)) {
      return { ok: false, errores: { mes: MENSAJE_MES_FUTURO_DE_REPORTE } };
    }
    return { ok: true, consulta: soloLosConValor(datos) };
  }
  // R11 no tiene periodo: nada que comprobar.
  if (CATALOGO[reporte].sinPeriodo === true) return { ok: true, consulta: soloLosConValor(datos) };
  const filtro = { desde: datos['desde'], hasta: datos['hasta'] };
  const problema =
    CATALOGO[reporte].porMeses === true
      ? errorDelRangoDeMesesDeReporte(rangoDeMesesDeReporte(filtro, hoy.slice(0, 7)), hoy.slice(0, 7))
      : CATALOGO[reporte].conFuturo === true
        ? errorDelRangoConFuturo(rangoConFuturo(filtro, hoy), hoy)
        : errorDelRangoDeReporte(rangoDeReporte(filtro, hoy, { unSoloDia: CATALOGO[reporte].unSoloDia }), hoy);
  if (problema) return { ok: false, errores: { [problema.campo]: problema.mensaje } };
  return { ok: true, consulta: soloLosConValor(datos) };
}

function soloLosConValor(datos: Record<string, string | undefined>): ConsultaDeReporte {
  const consulta: Record<string, string> = {};
  for (const [nombre, valor] of Object.entries(datos)) {
    if (valor !== undefined) consulta[nombre] = valor;
  }
  return consulta;
}

/** Los parámetros de la dirección, siempre en el mismo orden (así dos consultas iguales tienen la misma clave). */
export function textoDeLaConsulta(consulta: ConsultaDeReporte): string {
  const parametros = new URLSearchParams();
  for (const nombre of Object.keys(consulta).sort()) parametros.set(nombre, consulta[nombre] as string);
  return parametros.toString();
}
