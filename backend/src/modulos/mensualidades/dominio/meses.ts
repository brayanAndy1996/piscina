import type { AvisoDelMesEnCurso, MesEnCurso } from '@aquagestion/contratos';
import { fechaEnLima, hoyEnLima } from '../../../comun/fechas';
import { estadoDelPlan, type DatosDePlan } from '../../planes/dominio/plan';
import {
  mesAnterior,
  mesDeTexto,
  mesSiguiente,
  primerDiaDelMes,
  textoDelMes,
  ultimoDiaDelMes,
  type MesDeCalendario,
} from './ventana';

/**
 * Los meses que se pueden pagar y lo que ya está pagado (spec 039c, criterios 28 a 30 y 46; D-43 puntos 6, 7 y 20, P-3). Funciones puras: sin base de datos ni Nest, en
 * America/Lima y sin depender de la zona del proceso. «M» es el mes de Lima de «ahora».
 */

/** Cuántos meses futuros se pueden elegir además de M (P-3): de M a M+12. */
export const MESES_DE_ANTICIPACION = 12;

/** El día del mes desde el que M ya no se elige en línea (criterio 30). */
const DIA_EN_QUE_SE_CIERRA_EL_MES_EN_LINEA = 15;
/** Desde este día el aviso dice que falta una semana. */
const DIA_DE_LA_ULTIMA_SEMANA = 22;

/** El número de mes desde el año 0 (`anio * 12 + mes − 1`): sirve para comparar y sumar meses. */
export const indiceDeMes = ({ anio, mes }: MesDeCalendario): number => anio * 12 + mes - 1;

export function mesDeIndice(indice: number): MesDeCalendario {
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

export const sumarMeses = (mes: MesDeCalendario, cantidad: number): MesDeCalendario =>
  mesDeIndice(indiceDeMes(mes) + cantidad);

/** La racha: `cantidad` meses seguidos desde `desde` (`AAAA-MM`), por meses de calendario y en orden. */
export function rachaDeMeses(desde: string, cantidad: number): MesDeCalendario[] {
  const primero = mesDeTexto(desde);
  return Array.from({ length: cantidad }, (_, i) => sumarMeses(primero, i));
}

/** El mes en curso de Lima, `AAAA-MM`. */
const mesDeHoy = (ahora: Date): MesDeCalendario => mesDeTexto(hoyEnLima(ahora).slice(0, 7));

/** ¿`mes` (`AAAA-MM`) está entre M y M+12? */
export function estaEnElRango(mes: string, ahora: Date): boolean {
  const indice = indiceDeMes(mesDeTexto(mes));
  const enCurso = indiceDeMes(mesDeHoy(ahora));
  return indice >= enCurso && indice <= enCurso + MESES_DE_ANTICIPACION;
}

/** Los meses de M a M+12, `AAAA-MM`, en orden. */
export function mesesDelRango(ahora: Date): string[] {
  const enCurso = mesDeHoy(ahora);
  return Array.from({ length: MESES_DE_ANTICIPACION + 1 }, (_, i) => textoDelMes(sumarMeses(enCurso, i)));
}

/**
 * Los meses elegibles de un plan, en orden (criterio 28): de M a M+12 con el plan activo y vigente ese mes, hoy para M y el día 1 para los demás.
 */
export function mesesElegibles(
  plan: Pick<DatosDePlan, 'activo' | 'vigenciaInicio' | 'vigenciaFin'>,
  ahora: Date,
): string[] {
  const hoy = hoyEnLima(ahora);
  const enCurso = hoy.slice(0, 7);
  return mesesDelRango(ahora).filter((mes) => {
    const fecha = mes === enCurso ? hoy : primerDiaDelMes(mesDeTexto(mes));
    return estadoDelPlan(plan, fecha) === 'VIGENTE';
  });
}

/**
 * El mes en curso tal como lo ve el formulario (criterio 30): se elige en línea hasta el día 14; desde el 15 solo en recepción, con el aviso «faltan dos semanas» hasta el 21
 * y «falta una semana» del 22 a fin de mes.
 */
export function mesEnCursoEnLinea(ahora: Date): MesEnCurso {
  const { anio, mes, dia } = fechaEnLima(ahora);
  const enLinea = dia < DIA_EN_QUE_SE_CIERRA_EL_MES_EN_LINEA;
  const aviso: AvisoDelMesEnCurso | null = enLinea
    ? null
    : dia < DIA_DE_LA_ULTIMA_SEMANA
      ? 'DOS_SEMANAS'
      : 'UNA_SEMANA';
  return { mes: textoDelMes({ anio, mes }), enLinea, aviso };
}

/**
 * Los meses de la racha en que el plan no se puede elegir para ese nivel (criterio 29), o `null` si el plan no se ofrece en absoluto (no existe, inactivo o de otro nivel): quien llama no distingue esos casos.
 */
export function mesesSinPlan(
  plan:
    | (Pick<DatosDePlan, 'activo' | 'vigenciaInicio' | 'vigenciaFin'> & {
        readonly nivelesAplicables: readonly string[];
      })
    | null,
  nivel: string,
  racha: readonly string[],
  ahora: Date,
): string[] | null {
  if (plan === null || !plan.activo || !plan.nivelesAplicables.includes(nivel)) return null;
  const elegibles = new Set(mesesElegibles(plan, ahora));
  return racha.filter((mes) => !elegibles.has(mes));
}

export interface CoberturaPagada {
  /** El último día del último mes pagado de la racha seguida que incluye M; sin M pagado, el del último pagado antes de M; si no hay, `null`. */
  readonly pagadoHasta: string | null;
  /** El día 1 del primer mes pagado posterior que no está en esa racha, o `null`. */
  readonly proximoInicio: string | null;
}

/**
 * «Pagado hasta» y «próximo inicio» (criterio 46) de los meses pagados (`AAAA-MM`, en cualquier orden) con la fecha de hoy de Lima (`AAAA-MM-DD`). Un mes liberado o en
 * verificación no es un mes pagado: quien llama no lo pasa.
 */
export function coberturaPagada(mesesPagados: readonly string[], hoy: string): CoberturaPagada {
  const enCurso = mesDeTexto(hoy.slice(0, 7));
  const pagados = new Set(mesesPagados);
  const ordenados = [...pagados].sort();
  let ultimo: string | null;
  if (pagados.has(textoDelMes(enCurso))) {
    let mes = enCurso;
    while (pagados.has(textoDelMes(mesSiguiente(mes)))) mes = mesSiguiente(mes);
    ultimo = textoDelMes(mes);
  } else {
    ultimo = ordenados.filter((mes) => mes < textoDelMes(enCurso)).at(-1) ?? null;
  }
  // El primer mes pagado después de la racha (o de M, si M no está pagado): los de antes de `ultimo` ya están contados.
  const desde = ultimo !== null && ultimo >= textoDelMes(enCurso) ? ultimo : textoDelMes(mesAnterior(enCurso));
  const siguiente = ordenados.find((mes) => mes > desde) ?? null;
  return {
    pagadoHasta: ultimo === null ? null : ultimoDiaDelMes(mesDeTexto(ultimo)),
    proximoInicio: siguiente === null ? null : primerDiaDelMes(mesDeTexto(siguiente)),
  };
}
