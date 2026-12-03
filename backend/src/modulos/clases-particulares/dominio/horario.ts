import {
  DIAS_MAXIMOS_ADELANTE,
  esHorarioDeClaseParticularPermitido,
  horaFinDeClaseParticular,
} from '@aquagestion/contratos';
import { hoyEnLima } from '../../../comun/fechas';
import { instanteEnLima } from '../../asistencia/dominio/ventana';

/**
 * El horario de una clase particular en America/Lima (spec 016, criterios 1, 9 y 10; DR-4, RNF-12). Funciones puras, sin base de datos ni Nest: nada depende de la zona del
 * proceso ni de la de la base. La `fecha` es `AAAA-MM-DD` de Lima y las horas son `HH:MM` de Lima, sin zona.
 */

/** `true` si la hora de inicio y la duración cumplen el horario permitido (DR-4). */
export const horarioPermitido = esHorarioDeClaseParticularPermitido;

/** La hora en que termina la clase: `horaInicio` más la duración, `HH:MM`. */
export const horaFinDe = horaFinDeClaseParticular;

/** El inicio y el fin de la clase como instantes: `fecha` a `horaInicio` y a `horaInicio` más la duración, en Lima. */
export function instantesDeLaClase(
  fecha: string,
  horaInicio: string,
  duracionMinutos: number,
): { readonly inicio: Date; readonly fin: Date } {
  return {
    inicio: instanteEnLima(fecha, horaInicio),
    fin: instanteEnLima(fecha, horaFinDe(horaInicio, duracionMinutos)),
  };
}

/** La primera y la última fecha que PostgreSQL y `fechaSchema` aceptan (años 0001 a 9999). */
export const FECHA_MINIMA = '0001-01-01';
export const FECHA_MAXIMA = '9999-12-31';

const MILISEGUNDOS_POR_DIA = 86_400_000;

/** El instante UTC de la medianoche de `AAAA-MM-DD`, sin zona: sirve solo para contar días del calendario (`setUTCFullYear` no desplaza los años 0 a 99). */
function medianocheUtc(fecha: string, dias = 0): Date {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const resultado = new Date(0);
  resultado.setUTCFullYear(anio, mes - 1, dia + dias);
  return resultado;
}

/** `AAAA-MM-DD` de `fecha` más `dias` días del calendario (sin zona: la aritmética es de calendario, no de instantes). */
export function sumarDias(fecha: string, dias: number): string {
  const resultado = medianocheUtc(fecha, dias);
  return `${String(resultado.getUTCFullYear()).padStart(4, '0')}-${String(resultado.getUTCMonth() + 1).padStart(2, '0')}-${String(resultado.getUTCDate()).padStart(2, '0')}`;
}

/** Como `sumarDias`, pero sin salirse del calendario que acepta la API: antes del año 0001 da `FECHA_MINIMA` y después del 9999, `FECHA_MAXIMA` (DT-43). */
export function sumarDiasAcotado(fecha: string, dias: number): string {
  const anio = medianocheUtc(fecha, dias).getUTCFullYear();
  if (anio < 1) return FECHA_MINIMA;
  if (anio > 9999) return FECHA_MAXIMA;
  return sumarDias(fecha, dias);
}

/**
 * Los días del calendario de `desde` a `hasta` (negativo si `hasta` es anterior). Se cuentan como diferencia de días y no comparando textos: con años de cinco cifras
 * (`"10000-01-02"`) el texto es menor que `"9999-12-31"` (F-1 de la ronda 1 de 016a).
 */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((medianocheUtc(hasta).getTime() - medianocheUtc(desde).getTime()) / MILISEGUNDOS_POR_DIA);
}

/** Por qué un horario no se acepta (criterio 9, DT-17): ya empezó o está a más de 366 días de hoy. */
export type MotivoDeHorario = 'PASADO' | 'DEMASIADO_LEJOS';

/**
 * Decide si el inicio de la clase es válido con «ahora» (criterio 9): debe ser **posterior** a «ahora» (a la hora exacta del inicio ya es `PASADO`) y su fecha, como mucho 366
 * días después de hoy en Lima. `null` si es válido.
 */
export function motivoDeHorarioNoPermitido(fecha: string, horaInicio: string, ahora: Date): MotivoDeHorario | null {
  if (instanteEnLima(fecha, horaInicio).getTime() <= ahora.getTime()) return 'PASADO';
  if (diasEntre(hoyEnLima(ahora), fecha) > DIAS_MAXIMOS_ADELANTE) return 'DEMASIADO_LEJOS';
  return null;
}
