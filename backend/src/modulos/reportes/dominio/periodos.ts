/**
 * Los días, las semanas y los meses de un rango de reporte (spec 033, criterio 17; DT-12). Funciones puras sobre fechas `AAAA-MM-DD` de calendario: usan solo UTC sobre el
 * calendario, así que no dependen de la zona del proceso (también con `TZ=Asia/Tokyo`) ni de la de la base.
 */

const MS_POR_DIA = 86_400_000;

const instanteDe = (fecha: string): number => Date.parse(`${fecha}T00:00:00Z`);
const fechaDe = (instante: number): string => new Date(instante).toISOString().slice(0, 10);

/** El día siguiente de `fecha`. */
export function diaSiguiente(fecha: string): string {
  return fechaDe(instanteDe(fecha) + MS_POR_DIA);
}

/** El día de la semana de `fecha` con lunes = 1 y domingo = 7. */
function diaDeLaSemana(fecha: string): number {
  const dia = new Date(instanteDe(fecha)).getUTCDay();
  return dia === 0 ? 7 : dia;
}

/** Los días `AAAA-MM-DD` de `desde` a `hasta`, los dos incluidos, uno por día (también los que no tienen datos). Vacío si `desde` es posterior a `hasta`. */
export function diasDelRango(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let instante = instanteDe(desde); instante <= instanteDe(hasta); instante += MS_POR_DIA)
    dias.push(fechaDe(instante));
  return dias;
}

/** Un tramo del rango: una semana o un mes recortados al rango. */
export interface Tramo {
  readonly desde: string;
  readonly hasta: string;
}

/**
 * Las semanas de lunes a domingo recortadas al rango (DT-12): la primera empieza en `desde` aunque no sea lunes y la última termina en `hasta` aunque no sea domingo.
 * Del 01/12/2026 (martes) al 31/12/2026: 01–06, 07–13, 14–20, 21–27 y 28–31.
 */
export function semanasDelRango(desde: string, hasta: string): Tramo[] {
  const semanas: { desde: string; hasta: string }[] = [];
  for (const dia of diasDelRango(desde, hasta)) {
    const ultima = semanas[semanas.length - 1];
    if (ultima !== undefined && diaDeLaSemana(dia) !== 1) ultima.hasta = dia;
    else semanas.push({ desde: dia, hasta: dia });
  }
  return semanas;
}

/** Un mes calendario recortado al rango. */
export interface TramoDeMes extends Tramo {
  /** `AAAA-MM`. */
  readonly mes: string;
}

/** Los meses calendario recortados al rango: del 15/01 al 10/03, 15–31 de enero, febrero completo y 01–10 de marzo. */
export function mesesDelRango(desde: string, hasta: string): TramoDeMes[] {
  const meses: { mes: string; desde: string; hasta: string }[] = [];
  for (const dia of diasDelRango(desde, hasta)) {
    const mes = dia.slice(0, 7);
    const ultimo = meses[meses.length - 1];
    if (ultimo !== undefined && ultimo.mes === mes) ultimo.hasta = dia;
    else meses.push({ mes, desde: dia, hasta: dia });
  }
  return meses;
}
