import { instanteEnLima } from '../../asistencia/dominio/ventana';
import { sumarDias } from './calendario';

/**
 * La franja de un cierre en America/Lima (spec 017a, «Definiciones»; RN-09, RNF-12, DT-12). Funciones puras, sin base de datos ni Nest: nada depende de la zona del proceso ni de la de la base.
 * La `fecha` es `AAAA-MM-DD` de Lima y las horas son `HH:MM` de Lima, sin zona.
 */

/** Un cierre tal como lo necesita el dominio: su fecha y, si no es de todo el día, su franja. */
export interface FranjaDeCierre {
  readonly fecha: string;
  readonly todoElDia: boolean;
  readonly horaInicio: string | null;
  readonly horaFin: string | null;
}

/** Un intervalo `[inicio, fin)` de instantes. */
export interface Intervalo {
  readonly inicio: Date;
  readonly fin: Date;
}

/** `true` si los dos intervalos `[inicio, fin)` tienen algún instante en común: 10:00–11:00 y 11:00–12:00 no se cruzan. */
export function seCruzan(a: Intervalo, b: Intervalo): boolean {
  return a.inicio.getTime() < b.fin.getTime() && b.inicio.getTime() < a.fin.getTime();
}

/** Cuándo empieza el cierre: `fecha 00:00` si es de todo el día, o `fecha + horaInicio`, en Lima. */
export function inicioDelCierre(cierre: FranjaDeCierre): Date {
  if (cierre.todoElDia || cierre.horaInicio === null) return instanteEnLima(cierre.fecha, '00:00');
  return instanteEnLima(cierre.fecha, cierre.horaInicio);
}

/** El intervalo cerrado: `[fecha 00:00, fecha+1 00:00)` si es de todo el día, o `[fecha + horaInicio, fecha + horaFin)`. */
export function intervaloDelCierre(cierre: FranjaDeCierre): Intervalo {
  if (cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null) {
    return { inicio: instanteEnLima(cierre.fecha, '00:00'), fin: instanteEnLima(sumarDias(cierre.fecha, 1), '00:00') };
  }
  return { inicio: instanteEnLima(cierre.fecha, cierre.horaInicio), fin: instanteEnLima(cierre.fecha, cierre.horaFin) };
}
