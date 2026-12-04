import { type Cierre, type EstadoCierre, type MotivoCierre, NOMBRE_DIA } from '@aquagestion/contratos';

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
