import { diaDeLaSemanaDeFecha } from '../../../lib/fechas';
import { diaYMesCorto } from '../../cierres/etiquetas';

/** Las semanas (de lunes a domingo) de unas fechas `AAAA-MM-DD`, para mostrar la oferta. Es texto: no usa el reloj ni la zona del navegador. */

function sumarDias(fecha: string, dias: number): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

/** El lunes de la semana de una fecha. */
export function lunesDe(fecha: string): string {
  return sumarDias(fecha, 1 - diaDeLaSemanaDeFecha(fecha));
}

/** Agrupa por semana, conservando el orden en que vienen. */
export function porSemanas<T extends { fecha: string }>(dias: readonly T[]): { lunes: string; dias: T[] }[] {
  const semanas: { lunes: string; dias: T[] }[] = [];
  for (const dia of dias) {
    const lunes = lunesDe(dia.fecha);
    const ultima = semanas[semanas.length - 1];
    if (ultima?.lunes === lunes) ultima.dias.push(dia);
    else semanas.push({ lunes, dias: [dia] });
  }
  return semanas;
}

/** «Semana del 22/3 al 28/3». */
export function tituloDeSemana(lunes: string): string {
  return `Semana del ${diaYMesCorto(lunes)} al ${diaYMesCorto(sumarDias(lunes, 6))}`;
}
