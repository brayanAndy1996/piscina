import type { NombreDeReporte } from '@aquagestion/contratos';

/**
 * Los reportes que la pantalla `/panel/reportes` sabe mostrar (spec 033, DT-18). La 033a trae R1, R2 y R3; la 033b suma R8, R9 y R14: cada reporte es una
 * entrada de `CATALOGO` (con su filtro en `consulta.ts` y su resultado en `PaginaReportes.tsx`). Lo que llega de `opciones.reportes` y no está
 * en el catálogo no se ofrece.
 */
export type ReporteDeLaPantalla = Extract<
  NombreDeReporte,
  'INGRESOS' | 'INGRESOS_DIARIOS' | 'CIERRES_CAJA' | 'PAGOS_YAPE_TRANSFERENCIA' | 'DESCUENTOS' | 'PAGOS_ENTRENADORES'
>;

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
  /** El rango es de meses `AAAA-MM` y no de días (R14, criterio 10 d). */
  porMeses?: boolean;
}

export const CATALOGO: Readonly<Record<ReporteDeLaPantalla, DefinicionDeReporte>> = {
  INGRESOS: {
    nombre: 'INGRESOS',
    titulo: 'Ingresos y finanzas',
    descripcion:
      'Cuánto entró por día, semana y mes, por método y por concepto, con los descuentos, los egresos y el neto.',
    ruta: 'ingresos',
    unSoloDia: false,
  },
  INGRESOS_DIARIOS: {
    nombre: 'INGRESOS_DIARIOS',
    titulo: 'Ingresos diarios',
    descripcion: 'Cada cobro del periodo con su hora, método, alumno y plan, y el total de cada día.',
    ruta: 'ingresos-diarios',
    unSoloDia: true,
  },
  CIERRES_CAJA: {
    nombre: 'CIERRES_CAJA',
    titulo: 'Cierres de caja',
    descripcion: 'Una fila por caja: lo que entró, lo que se esperaba, lo que se contó y la diferencia.',
    ruta: 'cierres-caja',
    unSoloDia: false,
  },
  PAGOS_YAPE_TRANSFERENCIA: {
    nombre: 'PAGOS_YAPE_TRANSFERENCIA',
    titulo: 'Pagos por Yape y transferencia',
    descripcion:
      'Los pagos que siguen sin confirmar: los pendientes de verificar y los rechazados, con su número de operación.',
    ruta: 'pagos-yape-transferencia',
    unSoloDia: false,
  },
  DESCUENTOS: {
    nombre: 'DESCUENTOS',
    titulo: 'Uso de descuentos',
    descripcion: 'Cuánto se descontó con cada código y cada vez que se usó, con el total sin descuento y el cobrado.',
    ruta: 'descuentos',
    unSoloDia: false,
  },
  PAGOS_ENTRENADORES: {
    nombre: 'PAGOS_ENTRENADORES',
    titulo: 'Pagos a entrenadores',
    descripcion: 'Los pagos ya cancelados a los entrenadores por mes, con su origen y el total de cada uno.',
    ruta: 'pagos-entrenadores',
    unSoloDia: false,
    porMeses: true,
  },
};

export function esReporteDeLaPantalla(nombre: string): nombre is ReporteDeLaPantalla {
  return Object.hasOwn(CATALOGO, nombre);
}
