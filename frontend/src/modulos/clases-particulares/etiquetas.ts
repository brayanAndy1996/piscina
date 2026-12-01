import type { ClaseParticular, EstadoClaseParticular } from '@aquagestion/contratos';
import { formatearFechaCalendario } from '../../lib/fechas';

/** Cómo se dicen y se pintan los estados de una clase particular (sección 8.8). */

type Color = 'verde' | 'azul' | 'ambar' | 'gris' | 'rojo';

const INSIGNIA_ESTADO: Readonly<Record<EstadoClaseParticular, { color: Color; texto: string }>> = {
  CREADA: { color: 'gris', texto: 'Creada' },
  AUTORIZADA: { color: 'azul', texto: 'Autorizada' },
  PAGADA: { color: 'verde', texto: 'Pagada' },
  REALIZADA: { color: 'verde', texto: 'Realizada' },
  CANCELADA: { color: 'rojo', texto: 'Cancelada' },
};

export const ETIQUETA_ESTADO: Readonly<Record<EstadoClaseParticular, string>> = {
  CREADA: 'Creada',
  AUTORIZADA: 'Autorizada',
  PAGADA: 'Pagada',
  REALIZADA: 'Realizada',
  CANCELADA: 'Cancelada',
};

/** «En verificación» no es un estado guardado: es una `AUTORIZADA` cuyo último pago está pendiente de verificar. */
export function estaEnVerificacion(clase: ClaseParticular): boolean {
  return clase.estado === 'AUTORIZADA' && clase.ultimoPago?.estado === 'PENDIENTE_VERIFICACION';
}

export function insigniaDeEstado(clase: ClaseParticular): { color: Color; texto: string } {
  return estaEnVerificacion(clase) ? { color: 'ambar', texto: 'Pago en verificación' } : INSIGNIA_ESTADO[clase.estado];
}

/** El motivo del rechazo del último pago, si la clase volvió a «Por cobrar» por un comprobante rechazado. */
export function motivoDeRechazo(clase: ClaseParticular): string | null {
  const pago = clase.ultimoPago;
  return clase.estado === 'AUTORIZADA' && pago?.estado === 'RECHAZADO' ? (pago.motivoRechazo ?? 'Sin motivo') : null;
}

export function nombreDeLaPersona(clase: ClaseParticular): string {
  return `${clase.alumno.nombres} ${clase.alumno.apellidos}`;
}

export function nombreDelEntrenador(clase: ClaseParticular): string {
  return `${clase.entrenador.nombres} ${clase.entrenador.apellidos}`;
}

/** «15/12/2026, 10:00 a 11:00». */
export function fechaYHoraDeLaClase(clase: Pick<ClaseParticular, 'fecha' | 'horaInicio' | 'horaFin'>): string {
  return `${formatearFechaCalendario(clase.fecha)}, ${clase.horaInicio} a ${clase.horaFin}`;
}
