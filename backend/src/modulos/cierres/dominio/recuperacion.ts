import { diaIsoEnLima, instanteEnLima } from '../../asistencia/dominio/ventana';

/**
 * La recuperación de una clase cerrada (spec 017b, «Definiciones», criterios 23 y 26; DR-7, DR-8). Funciones puras, exactas en America/Lima: nada depende de la zona del proceso ni de la de la base.
 * La `fecha` es `AAAA-MM-DD` de Lima y las horas son `HH:MM` de Lima, sin zona.
 */

/** La hora en que termina una recuperación que empieza en `horaInicio` (una hora de duración): `HH:MM`. La hora de inicio es en punto de 06:00 a 20:00, así que el resultado nunca pasa de 21:00. */
export function horaFinDeLaRecuperacion(horaInicio: string): string {
  const hora = Number(horaInicio.slice(0, 2)) + 1;
  return `${String(hora).padStart(2, '0')}:${horaInicio.slice(3, 5)}`;
}

/** La ventana de la recuperación como instantes `[inicio, fin)`. */
export function ventanaDeLaRecuperacion(fecha: string, horaInicio: string): { inicio: Date; fin: Date } {
  return {
    inicio: instanteEnLima(fecha, horaInicio),
    fin: instanteEnLima(fecha, horaFinDeLaRecuperacion(horaInicio)),
  };
}

/** ¿La ventana de la recuperación ya empezó con «ahora»? Su inicio no es posterior a «ahora» (a la hora exacta del inicio ya empezó). */
export function recuperacionYaEmpezo(fecha: string, horaInicio: string, ahora: Date): boolean {
  return instanteEnLima(fecha, horaInicio).getTime() <= ahora.getTime();
}

/** Por qué una fecha y una hora no valen para la recuperación (criterio 26): ya empezó, es domingo (038a, criterio 14), es de otro mes que el cierre o cae en el día de la semana de la clase. */
export type MotivoDeRecuperacionNoPermitida = 'PASADO' | 'DOMINGO' | 'OTRO_MES' | 'DIA_DE_LA_CLASE';

/**
 * Las decisiones de la fecha, en este orden (criterio 26): `PASADO` si el inicio no es posterior a «ahora»; `DOMINGO` si la fecha es un domingo (038a, criterio 14); `OTRO_MES` si no es del mismo mes que la fecha del cierre; `DIA_DE_LA_CLASE`
 * si cae en el día de la semana de la clase (una clase se dicta como mucho una vez por día). `null` si se permite. La hora en punto de 06:00 a 20:00 ya la garantiza el esquema.
 */
export function motivoDeRecuperacionNoPermitida(
  entrada: { fechaDelCierre: string; diaDeLaClase: number; fecha: string; horaInicio: string },
  ahora: Date,
): MotivoDeRecuperacionNoPermitida | null {
  if (recuperacionYaEmpezo(entrada.fecha, entrada.horaInicio, ahora)) return 'PASADO';
  if (diaIsoEnLima(entrada.fecha) === 7) return 'DOMINGO';
  if (entrada.fecha.slice(0, 7) !== entrada.fechaDelCierre.slice(0, 7)) return 'OTRO_MES';
  if (diaIsoEnLima(entrada.fecha) === entrada.diaDeLaClase) return 'DIA_DE_LA_CLASE';
  return null;
}
