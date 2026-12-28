import type { NombreDeReporte, NombreDeReporteDeAsistencia } from '@aquagestion/contratos';

/**
 * Los reportes que la pantalla `/panel/reportes` sabe mostrar (spec 033, DT-18). La 033a trae R1, R2 y R3; la 033b suma R8, R9 y R14; la 034a suma R4, R5 y R7 en el
 * grupo «Asistencia y operación» y la 034b, R10, R11, R13 y R15; la 035b, R6; la 044, «Inscripciones en línea» (R17): cada reporte es una entrada de `CATALOGO` (con su filtro en `consulta.ts` y su resultado en
 * `visor.tsx`). Lo que llega de `opciones.reportes` y no está en el catálogo no se ofrece.
 */
export type ReporteDeDinero = Extract<
  NombreDeReporte,
  | 'INGRESOS'
  | 'INGRESOS_DIARIOS'
  | 'CIERRES_CAJA'
  | 'PAGOS_YAPE_TRANSFERENCIA'
  | 'AJUSTES_DE_MONTO'
  | 'PAGOS_ENTRENADORES'
  | 'INSCRIPCIONES_EN_LINEA'
>;
export type ReporteDeAsistencia = Extract<
  NombreDeReporteDeAsistencia,
  | 'ASISTENCIA_GENERAL'
  | 'ASISTENCIA_ALUMNO'
  | 'MENSUALIDADES'
  | 'CLASES_PARTICULARES'
  | 'OCUPACION_AFORO'
  | 'EXCEPCIONES'
  | 'CIERRES_RECUPERACIONES'
  | 'ASISTENCIA_ENTRENADORES'
>;
export type ReporteDeLaPantalla = ReporteDeDinero | ReporteDeAsistencia;

/** El grupo del selector: «Dinero» (033) o «Asistencia y operación» (034). */
export type GrupoDeReporte = 'DINERO' | 'ASISTENCIA';

export const TITULO_DEL_GRUPO: Readonly<Record<GrupoDeReporte, string>> = {
  DINERO: 'Dinero',
  ASISTENCIA: 'Asistencia y operación',
};

export interface DefinicionDeReporte {
  nombre: ReporteDeLaPantalla;
  /** El nombre que se ve en el selector y en los títulos. */
  titulo: string;
  /** Una línea que dice qué responde el reporte. */
  descripcion: string;
  /** La parte de la dirección tras `/api/reportes/` (`ingresos`, `ingresos-diarios`, `cierres-caja`…). */
  ruta: string;
  /** Sin fechas, el rango es solo hoy (R2) y no el mes en curso (criterio 10 a). */
  unSoloDia: boolean;
  /** El rango es de meses `AAAA-MM` y no de días (R14, criterio 10 d; R5, criterio 11 a de la 034). */
  porMeses?: boolean;
  /** El periodo es un solo mes `mes=AAAA-MM` (R7, criterio 11 b de la 034). */
  unMes?: boolean;
  /** R10 y R15: `hasta` puede ser futuro (hasta hoy + 12 meses − 1 día) y, sin él, es el último día del mes de hoy (034, criterio 11 d). */
  conFuturo?: boolean;
  /** R11: no tiene periodo, siempre es el mes de hoy (034, criterio 11 c). */
  sinPeriodo?: boolean;
  /** «Inscripciones en línea» (044): no hay PDF y el Excel se descarga desde sus partes (`DescargasPorPartes`). */
  soloExcel?: boolean;
  grupo: GrupoDeReporte;
}

export const CATALOGO: Readonly<Record<ReporteDeLaPantalla, DefinicionDeReporte>> = {
  INGRESOS: {
    nombre: 'INGRESOS',
    titulo: 'Ingresos y finanzas',
    descripcion:
      'Cuánto entró por día, semana y mes, por método y por concepto, con los ajustes de monto, los egresos y el neto.',
    ruta: 'ingresos',
    unSoloDia: false,
    grupo: 'DINERO',
  },
  INGRESOS_DIARIOS: {
    nombre: 'INGRESOS_DIARIOS',
    titulo: 'Ingresos diarios',
    descripcion: 'Cada cobro del periodo con su hora, método, alumno y plan, y el total de cada día.',
    ruta: 'ingresos-diarios',
    unSoloDia: true,
    grupo: 'DINERO',
  },
  CIERRES_CAJA: {
    nombre: 'CIERRES_CAJA',
    titulo: 'Cierres de caja',
    descripcion: 'Una fila por caja: lo que entró, lo que se esperaba, lo declarado y qué método sobra o falta.',
    ruta: 'cierres-caja',
    unSoloDia: false,
    grupo: 'DINERO',
  },
  PAGOS_YAPE_TRANSFERENCIA: {
    nombre: 'PAGOS_YAPE_TRANSFERENCIA',
    titulo: 'Pagos por Yape y transferencia',
    descripcion:
      'Los pagos que siguen sin confirmar: los pendientes de verificar y los rechazados, con su número de operación.',
    ruta: 'pagos-yape-transferencia',
    unSoloDia: false,
    grupo: 'DINERO',
  },
  AJUSTES_DE_MONTO: {
    nombre: 'AJUSTES_DE_MONTO',
    titulo: 'Ajustes de monto',
    descripcion: 'Los cobros en los que se cambió el monto: cuánto se rebajó o recargó, quién lo hizo y por qué.',
    ruta: 'ajustes-de-monto',
    unSoloDia: false,
    grupo: 'DINERO',
  },
  PAGOS_ENTRENADORES: {
    nombre: 'PAGOS_ENTRENADORES',
    titulo: 'Pagos a entrenadores',
    descripcion: 'Los pagos ya cancelados a los entrenadores por mes, con su origen y el total de cada uno.',
    ruta: 'pagos-entrenadores',
    unSoloDia: false,
    porMeses: true,
    grupo: 'DINERO',
  },
  INSCRIPCIONES_EN_LINEA: {
    nombre: 'INSCRIPCIONES_EN_LINEA',
    titulo: 'Inscripciones en línea',
    descripcion:
      'Quiénes se inscribieron por la página web y pagaron por Yape o transferencia. El Excel lleva además su voucher y su foto.',
    ruta: 'inscripciones-en-linea',
    unSoloDia: false,
    soloExcel: true,
    grupo: 'DINERO',
  },
  ASISTENCIA_GENERAL: {
    nombre: 'ASISTENCIA_GENERAL',
    titulo: 'Asistencia general',
    descripcion:
      'Cuántos alumnos asistieron a cada clase, cuántos faltaron y qué tan llena estuvo cada hora frente a su cupo.',
    ruta: 'asistencia-general',
    unSoloDia: false,
    grupo: 'ASISTENCIA',
  },
  ASISTENCIA_ALUMNO: {
    nombre: 'ASISTENCIA_ALUMNO',
    titulo: 'Asistencia por alumno',
    descripcion: 'La asistencia de un alumno mes por mes: cada clase a la que vino y cada falta, con sus totales.',
    ruta: 'asistencia-alumno',
    unSoloDia: false,
    porMeses: true,
    grupo: 'ASISTENCIA',
  },
  MENSUALIDADES: {
    nombre: 'MENSUALIDADES',
    titulo: 'Mensualidades',
    descripcion: 'Quién está al día, por vencer, vencido o con el pago en verificación en un mes.',
    ruta: 'mensualidades',
    unSoloDia: false,
    unMes: true,
    grupo: 'ASISTENCIA',
  },
  CLASES_PARTICULARES: {
    nombre: 'CLASES_PARTICULARES',
    titulo: 'Clases particulares',
    descripcion:
      'Cuántas clases particulares se generaron, autorizaron, cobraron y realizaron, con lo cobrado y el detalle de cada una.',
    ruta: 'clases-particulares',
    unSoloDia: false,
    conFuturo: true,
    grupo: 'ASISTENCIA',
  },
  OCUPACION_AFORO: {
    nombre: 'OCUPACION_AFORO',
    titulo: 'Ocupación por hora',
    descripcion: 'Cuántos lugares están ocupados y cuántos libres en cada día y hora del mes de hoy frente a su cupo.',
    ruta: 'ocupacion-aforo',
    unSoloDia: false,
    sinPeriodo: true,
    grupo: 'ASISTENCIA',
  },
  EXCEPCIONES: {
    nombre: 'EXCEPCIONES',
    titulo: 'Excepciones del administrador',
    descripcion:
      'Las clases recuperables, recuperaciones agendadas, asistencias en otro horario y ajustes de monto, con quién los hizo y por qué.',
    ruta: 'excepciones',
    unSoloDia: false,
    grupo: 'ASISTENCIA',
  },
  CIERRES_RECUPERACIONES: {
    nombre: 'CIERRES_RECUPERACIONES',
    titulo: 'Cierres y recuperaciones',
    descripcion: 'Los días de cierre del periodo, las clases que afectaron y cuáles ya tienen su recuperación.',
    ruta: 'cierres-recuperaciones',
    unSoloDia: false,
    conFuturo: true,
    grupo: 'ASISTENCIA',
  },
  ASISTENCIA_ENTRENADORES: {
    nombre: 'ASISTENCIA_ENTRENADORES',
    titulo: 'Asistencia de entrenadores',
    descripcion:
      'Qué clases dictó cada entrenador, cuándo llegó tarde o faltó y quién lo reemplazó. Control de puntualidad: no calcula pagos.',
    ruta: 'asistencia-entrenadores',
    unSoloDia: false,
    grupo: 'ASISTENCIA',
  },
};

/** Los reportes del catálogo de un grupo que están en la lista que mandó la API, en el orden de la API. Lo que no está en el catálogo se ignora. */
export function reportesDelGrupo(nombres: readonly string[], grupo: GrupoDeReporte): ReporteDeLaPantalla[] {
  return nombres.filter(esReporteDeLaPantalla).filter((nombre) => CATALOGO[nombre].grupo === grupo);
}

/** Si el reporte es de «Asistencia y operación» (034): sus filtros salen de `opciones-asistencia`. */
export function esReporteDeAsistencia(nombre: ReporteDeLaPantalla): nombre is ReporteDeAsistencia {
  return CATALOGO[nombre].grupo === 'ASISTENCIA';
}

export function esReporteDeLaPantalla(nombre: string): nombre is ReporteDeLaPantalla {
  return Object.hasOwn(CATALOGO, nombre);
}
