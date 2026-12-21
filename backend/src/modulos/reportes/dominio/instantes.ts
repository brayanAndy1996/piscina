import { TZDate } from '@date-fns/tz';
import { fechaDeBase } from '../../../comun/fechas';
import { ZONA_LIMA } from '../../../comun/fechas';

/**
 * Los instantes de los reportes (spec 033b, criterio 27): el rango de días de Lima como instantes `[inicio, fin)`, y un instante de la base como ISO 8601. Puras: no dependen
 * de la zona del proceso (también con `TZ=Asia/Tokyo`) ni de la de la base.
 */

/** El primer instante del día `AAAA-MM-DD` en America/Lima. */
export function inicioDelDiaEnLima(dia: string): Date {
  const [anio = 0, mes = 1, numero = 1] = dia.split('-').map(Number);
  return new Date(new TZDate(anio, mes - 1, numero, 0, 0, 0, 0, ZONA_LIMA).getTime());
}

/**
 * El rango de días `desde` a `hasta` (los dos incluidos) en Lima como instantes: `inicio` es el primero de `desde` y `finExclusivo`, el primero del día siguiente a `hasta`
 * (un envío del 31/12 a las 23:59:59.999 de Lima es del 31; uno del 01/01 a las 00:00, del 1).
 */
export function instantesDelRangoEnLima(desde: string, hasta: string): { inicio: Date; finExclusivo: Date } {
  const [anio = 0, mes = 1, numero = 1] = hasta.split('-').map(Number);
  return {
    inicio: inicioDelDiaEnLima(desde),
    finExclusivo: new Date(new TZDate(anio, mes - 1, numero + 1, 0, 0, 0, 0, ZONA_LIMA).getTime()),
  };
}

/** Un instante leído de la base como ISO 8601 (lanza si no es una fecha válida). */
export function fechaYHoraAIso(instante: Date): string {
  return fechaDeBase(instante).toISOString();
}
