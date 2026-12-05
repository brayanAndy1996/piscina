import { type Cierre, type EstadoCierre, type MotivoCierre, NOMBRE_DIA } from '@aquagestion/contratos';
import { diaDeLaSemanaDeFecha } from '../../lib/fechas';

/** Cómo se dicen y se pintan los motivos y los estados de un cierre (sección 9.1, `DIA_CIERRE`). */

export const ETIQUETA_MOTIVO: Readonly<Record<MotivoCierre, string>> = {
  FERIADO: 'Feriado',
  MANTENIMIENTO: 'Mantenimiento',
  OTRO: 'Otro',
};

export const INSIGNIA_ESTADO: Readonly<Record<EstadoCierre, { color: 'verde' | 'gris'; texto: string }>> = {
  VIGENTE: { color: 'verde', texto: 'Vigente' },
  ANULADO: { color: 'gris', texto: 'Anulado' },
};

/** Qué horas cierra: «Todo el día» o «De 10:00 a 12:00». */
export function horarioDelCierre(cierre: Pick<Cierre, 'todoElDia' | 'horaInicio' | 'horaFin'>): string {
  return cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
    ? 'Todo el día'
    : `De ${cierre.horaInicio} a ${cierre.horaFin}`;
}

/** «1 clase afectada» o «3 clases afectadas». */
export function clasesAfectadasEnTexto(cantidad: number): string {
  return cantidad === 1 ? '1 clase afectada' : `${cantidad} clases afectadas`;
}

/** Las horas de inicio (08:00 a 19:00) y de fin (09:00 a 20:00) que se pueden elegir, en punto (RN-09). */
export function horasEnPunto(desde: number, hasta: number): string[] {
  return Array.from({ length: hasta - desde + 1 }, (_, i) => `${String(desde + i).padStart(2, '0')}:00`);
}

/** El nombre del día de la semana (1 lunes a 7 domingo) de una clase afectada; la API lo manda como número. */
export function nombreDelDia(dia: number): string {
  return Object.entries(NOMBRE_DIA).find(([numero]) => Number(numero) === dia)?.[1] ?? '';
}

/** El día y el mes de una fecha `AAAA-MM-DD` como «7/12» o «10/1» (día y mes sin ceros a la izquierda). Es texto: no pasa por zona horaria. */
export function diaYMesCorto(fecha: string): string {
  const [, mes, dia] = fecha.split('-');
  return mes && dia ? `${Number(dia)}/${Number(mes)}` : fecha;
}

/** «sábado 12/12»: el día de la semana en minúscula y el día y mes de una fecha `AAAA-MM-DD`. */
export function diaYFechaCorta(fecha: string): string {
  return `${NOMBRE_DIA[diaDeLaSemanaDeFecha(fecha)].toLowerCase()} ${diaYMesCorto(fecha)}`;
}

/** «sábado 12/12 de 10:00 a 11:00»: cuándo es una recuperación (017b). */
export function recuperacionEnTexto(recuperacion: { fecha: string; horaInicio: string; horaFin: string }): string {
  return `${diaYFechaCorta(recuperacion.fecha)} de ${recuperacion.horaInicio} a ${recuperacion.horaFin}`;
}

/** Cómo se llama el motivo de un cierre dentro de una frase: «feriado», «mantenimiento», «otro motivo». */
export const MOTIVO_EN_FRASE: Readonly<Record<MotivoCierre, string>> = {
  FERIADO: 'feriado',
  MANTENIMIENTO: 'mantenimiento',
  OTRO: 'otro motivo',
};

/** «sin recuperación» para la tarjeta de la lista: «1 sin recuperación» o «2 sin recuperación». */
export function sinRecuperacionEnTexto(cantidad: number): string {
  return `${cantidad} sin recuperación`;
}
