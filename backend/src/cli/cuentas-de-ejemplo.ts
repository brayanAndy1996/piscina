/**
 * El calendario de las tres cuentas de ejemplo de pagos pendientes de la semilla (spec 043a, criterio 21): con aviso, bloqueada y por reactivar. Puro y calculado desde «hoy» en Lima, así las tres quedan en su estado
 * sea cual sea el día en que se siembre; después avanzan solas con el reloj, como cualquier cuenta. La semilla solo agrega lo que falta, así que repetirla no mueve estas fechas.
 */
import { hoyEnLima } from '../comun/fechas';
import { diaIsoEnLima } from '../modulos/asistencia/dominio/ventana';
import { sumarDias } from '../modulos/cierres/dominio/calendario';
import { DIAS_DE_PLAZO } from '../modulos/cuentas/dominio/cuenta';
import {
  ultimoDiaDelMes,
  type MesDeCalendario,
  mesAnterior,
  mesDeTexto,
  mesSiguiente,
} from '../modulos/mensualidades/dominio/ventana';

const UN_DIA_EN_MS = 24 * 60 * 60 * 1000;

export interface CalendarioDeLasCuentas {
  /**
   * Con aviso: con un mes pagado, el aviso solo existe del día 1 al 15 de un mes. Por eso no tiene ningún mes pagado: pagó el mes siguiente y se le liberó ayer (criterio 4 b, DT-10), así que hoy es su día 1
   * de deuda (`RENUEVA`) cualquier día del año, y se bloquea 15 días después.
   */
  readonly conAviso: { readonly mes: MesDeCalendario; readonly liberadaEn: Date };
  /** Bloqueada: pagó solo el mes de hace dos meses, así que ya pasó de sobra el plazo. No tiene bloqueo guardado: se calcula en cada petición. */
  readonly bloqueada: { readonly mes: MesDeCalendario };
  /** Por reactivar: estuvo bloqueada por el mes de hace dos meses (bloqueo guardado) y ya pagó el mes en curso. */
  readonly porReactivar: {
    readonly mesAnteriorAlBloqueo: MesDeCalendario;
    readonly bloqueadaDesde: string;
    readonly pagadoHasta: string;
    readonly mesPagado: MesDeCalendario;
  };
}

export function calendarioDeLasCuentas(ahora: Date): CalendarioDeLasCuentas {
  const enCurso = mesDeTexto(hoyEnLima(ahora).slice(0, 7));
  const haceDosMeses = mesAnterior(mesAnterior(enCurso));
  const pagadoHasta = ultimoDiaDelMes(haceDosMeses);
  return {
    // Lima no cambia de hora: 24 horas antes es «ayer» en Lima.
    conAviso: { mes: mesSiguiente(enCurso), liberadaEn: new Date(ahora.getTime() - UN_DIA_EN_MS) },
    bloqueada: { mes: haceDosMeses },
    porReactivar: {
      mesAnteriorAlBloqueo: haceDosMeses,
      bloqueadaDesde: sumarDias(pagadoHasta, DIAS_DE_PLAZO + 1),
      pagadoHasta,
      mesPagado: enCurso,
    },
  };
}

/** Cuántas clases puede asistir sin pagar la alumna de ejemplo con permiso, y cuántas asistencias sin pago se le siembran como mucho. */
export const TOPE_DE_EJEMPLO = 4;
export const ASISTENCIAS_SIN_PAGO_DE_EJEMPLO = 2;

/**
 * Las fechas ya pasadas del mes en curso (de Lima) en las que la alumna con permiso habría asistido sin pagar (spec 043b, criterio 39): las últimas de su horario (`dias`, ISO), de la más antigua a la más
 * nueva, sin las `cerradas`. Solo días anteriores a hoy, así su clase ya terminó a cualquier hora en que se siembre; a comienzos de mes puede no haber ninguna.
 */
export function fechasDeAsistenciaSinPago(
  ahora: Date,
  dias: readonly number[],
  cerradas: readonly string[] = [],
): string[] {
  const hoy = hoyEnLima(ahora);
  const fechas: string[] = [];
  for (let fecha = `${hoy.slice(0, 7)}-01`; fecha < hoy; fecha = sumarDias(fecha, 1)) {
    if (dias.includes(diaIsoEnLima(fecha)) && !cerradas.includes(fecha)) fechas.push(fecha);
  }
  return fechas.slice(-ASISTENCIAS_SIN_PAGO_DE_EJEMPLO);
}
