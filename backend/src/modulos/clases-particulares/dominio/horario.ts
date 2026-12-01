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

/** `AAAA-MM-DD` de `fecha` más `dias` días del calendario (sin zona: la aritmética es de calendario, no de instantes). */
export function sumarDias(fecha: string, dias: number): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const resultado = new Date(0);
  resultado.setUTCFullYear(anio, mes - 1, dia + dias);
  return `${String(resultado.getUTCFullYear()).padStart(4, '0')}-${String(resultado.getUTCMonth() + 1).padStart(2, '0')}-${String(resultado.getUTCDate()).padStart(2, '0')}`;
}

/** Por qué un horario no se acepta (criterio 9, DT-17): ya empezó o está a más de 366 días de hoy. */
export type MotivoDeHorario = 'PASADO' | 'DEMASIADO_LEJOS';

/**
 * Decide si el inicio de la clase es válido con «ahora» (criterio 9): debe ser **posterior** a «ahora» (a la hora exacta del inicio ya es `PASADO`) y su fecha, como mucho 366
 * días después de hoy en Lima. `null` si es válido.
 */
export function motivoDeHorarioNoPermitido(fecha: string, horaInicio: string, ahora: Date): MotivoDeHorario | null {
  if (instanteEnLima(fecha, horaInicio).getTime() <= ahora.getTime()) return 'PASADO';
  if (fecha > sumarDias(hoyEnLima(ahora), DIAS_MAXIMOS_ADELANTE)) return 'DEMASIADO_LEJOS';
  return null;
}
