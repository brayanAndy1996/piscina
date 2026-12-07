import { LIMITES_PAGO_ENTRENADOR } from '@aquagestion/contratos';
import { hoyEnLima } from '../../../comun/fechas';

/**
 * El periodo y las fechas de un pago a un entrenador (spec 019, criterios 10 y 12; DR-4, DR-5; RNF-12). El periodo es `AAAA-MM` en la API y el primer día del mes en la base. Con «ahora»
 * (`RELOJ.ahora()`), hoy es el de America/Lima (`hoyEnLima`), M es su mes y M+1 el siguiente. Funciones puras: ni la zona del proceso ni la de la base intervienen. Los textos de entrada ya pasaron
 * `mesSchema` (`AAAA-MM`) y `fechaSchema` (`AAAA-MM-DD`); aquí solo se decide frente a hoy.
 */

export interface MesDeCalendario {
  readonly anio: number;
  /** De 1 a 12. */
  readonly mes: number;
}

const dos = (n: number): string => String(n).padStart(2, '0');
const cuatro = (n: number): string => String(n).padStart(4, '0');

/** `AAAA-MM` de un año y un mes (de 1 a 12). */
export function textoDelMes({ anio, mes }: MesDeCalendario): string {
  return `${cuatro(anio)}-${dos(mes)}`;
}

/** El año y el mes de un `AAAA-MM` (o de los siete primeros caracteres de una fecha `AAAA-MM-DD`). */
export function mesDeTexto(texto: string): MesDeCalendario {
  return { anio: Number(texto.slice(0, 4)), mes: Number(texto.slice(5, 7)) };
}

/** El mes que está `meses` meses después de `texto` (negativo, antes): `sumarMeses('2026-12', 1)` es `'2027-01'`. Sin fechas ni zona: aritmética de enteros. */
export function sumarMeses(texto: string, meses: number): string {
  const { anio, mes } = mesDeTexto(texto);
  const indice = anio * 12 + (mes - 1) + meses;
  return textoDelMes({ anio: Math.floor(indice / 12), mes: (((indice % 12) + 12) % 12) + 1 });
}

/** La fecha de la base de un periodo: `'2026-11'` es `'2026-11-01'`. */
export function primerDiaDelPeriodo(periodo: string): string {
  return `${periodo}-01`;
}

/** El periodo de una fecha de la base: `'2026-11-01'` (o cualquier día del mes) es `'2026-11'`. */
export function periodoDeFecha(fecha: string): string {
  return fecha.slice(0, 7);
}

export interface MesesDeHoy {
  /** Hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** M: el mes de hoy en Lima, `AAAA-MM`. */
  readonly mesActual: string;
  /** M+1: el mes siguiente, `AAAA-MM`. */
  readonly mesSiguiente: string;
}

/** Hoy, M y M+1 en America/Lima para el instante `ahora`. Lanza `RangeError` con una fecha inválida. */
export function mesesDeHoy(ahora: Date): MesesDeHoy {
  const hoy = hoyEnLima(ahora);
  const mesActual = periodoDeFecha(hoy);
  return { hoy, mesActual, mesSiguiente: sumarMeses(mesActual, 1) };
}

export const MENSAJE_PERIODO_FUTURO = 'El periodo no puede ser posterior al mes siguiente al actual.';
export const MENSAJE_PERIODO_ANTIGUO = 'El periodo no puede ser anterior a enero de 2000.';
export const MENSAJE_FECHA_FUTURA = 'La fecha de pago no puede ser posterior a hoy.';
export const MENSAJE_FECHA_ANTIGUA = 'La fecha de pago no puede ser anterior al 01/01/2000.';

/**
 * El mensaje de error del periodo (`AAAA-MM`) frente a hoy en Lima, o `null` si vale: desde `2000-01` hasta M+1 (el mes siguiente, para un adelanto; DR-4). A las `2026-12-01T04:59:59.999Z`
 * (23:59:59.999 del 30/11 en Lima) M es `2026-11` y `2027-01` no vale; a las `05:00:00Z` M es `2026-12` y sí.
 */
export function errorDelPeriodo(periodo: string, ahora: Date): string | null {
  if (periodo < LIMITES_PAGO_ENTRENADOR.primerPeriodo) return MENSAJE_PERIODO_ANTIGUO;
  if (periodo > mesesDeHoy(ahora).mesSiguiente) return MENSAJE_PERIODO_FUTURO;
  return null;
}

/**
 * El mensaje de error de la fecha de un pago externo (`AAAA-MM-DD`) frente a hoy en Lima, o `null` si vale: desde `2000-01-01` hasta hoy, nunca futura (DR-5). Una fecha de Lima, no del servidor: a las
 * `2026-12-01T04:59:59.999Z` hoy es el 30/11 y `2026-12-01` no vale; a las `05:00:00Z` hoy es el 1/12.
 */
export function errorDeLaFechaDePago(fechaPago: string, ahora: Date): string | null {
  if (fechaPago < LIMITES_PAGO_ENTRENADOR.primeraFecha) return MENSAJE_FECHA_ANTIGUA;
  if (fechaPago > hoyEnLima(ahora)) return MENSAJE_FECHA_FUTURA;
  return null;
}
