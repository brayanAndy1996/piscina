import {
  type MesDeCalendario,
  mesAnterior,
  mesDeTexto,
  textoDelMes,
  ultimoDiaDelMes,
} from '../../mensualidades/dominio/ventana';

/**
 * Los meses de las clases recuperables (spec 018a, criterios 5 y 6; DR-1; spec 045b, criterio 27). Con «hoy» de Lima (`AAAA-MM-DD`, de `hoyEnLima(reloj.ahora())`): M es su mes y M−1 el anterior (de donde
 * salen las no usadas). El último día de M es el tope de la fecha límite de un pase nuevo (un pase ya guardado con otra más lejana la conserva). Funciones puras: ni la zona del proceso ni la de la base
 * intervienen.
 */

export interface MesesDeLaHabilitacion {
  /** M−1: el mes de la matrícula de origen. */
  readonly origen: MesDeCalendario;
  /** M−1 como `AAAA-MM`. */
  readonly origenTexto: string;
  /** La fecha límite más temprana: hoy. */
  readonly desde: string;
  /** La fecha límite más tardía: el último día de M. */
  readonly hasta: string;
}

export function mesesDeLaHabilitacion(hoy: string): MesesDeLaHabilitacion {
  const enCurso = mesDeTexto(hoy.slice(0, 7));
  const origen = mesAnterior(enCurso);
  return {
    origen,
    origenTexto: textoDelMes(origen),
    desde: hoy,
    hasta: ultimoDiaDelMes(enCurso),
  };
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** `AAAA-MM` de un año y un mes. */
export function textoDeMes(anio: number, mes: number): string {
  return `${anio}-${dos(mes)}`;
}

/** La fecha de hace 12 meses (el mismo día, o el último del mes si no existe, como el 29/2): el comienzo de «los últimos 12 meses» de la ficha. */
export function haceDoceMeses(hoy: string): string {
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  const anioAnterior = anio - 1;
  const ultimo = new Date(Date.UTC(anioAnterior, mes, 0)).getUTCDate();
  return `${String(anioAnterior).padStart(4, '0')}-${dos(mes)}-${dos(Math.min(dia, ultimo))}`;
}
