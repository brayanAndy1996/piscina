import type { EstadoVisibleAgendada, EstadoVisibleRecuperable } from '@aquagestion/contratos';

/** Cómo se dicen y se pintan los estados de una habilitación de clases recuperables (criterio 10). El texto lleva el significado; el color solo lo refuerza. */
export const INSIGNIA_ESTADO_RECUPERABLE: Readonly<
  Record<EstadoVisibleRecuperable, { color: 'verde' | 'gris' | 'ambar' | 'rojo'; texto: string }>
> = {
  VIGENTE: { color: 'verde', texto: 'Vigente' },
  AGOTADA: { color: 'gris', texto: 'Agotada' },
  VENCIDA: { color: 'ambar', texto: 'Vencida' },
  ANULADA: { color: 'rojo', texto: 'Anulada' },
};

/** «1 clase» o «3 clases». */
export function clasesEnTexto(cantidad: number): string {
  return cantidad === 1 ? '1 clase' : `${cantidad} clases`;
}

/** La fecha límite en una frase: «Vence el 15/12/2026» o, si ya pasó, «Venció el 15/12/2026». */
export function textoDelVencimiento(estado: EstadoVisibleRecuperable, fechaFormateada: string): string {
  return estado === 'VENCIDA' ? `Venció el ${fechaFormateada}` : `Vence el ${fechaFormateada}`;
}

/** Cómo se dicen y se pintan los estados de una recuperación agendada (criterio 24 de 018b). El texto lleva el significado; el color solo lo refuerza. */
export const INSIGNIA_ESTADO_AGENDADA: Readonly<
  Record<EstadoVisibleAgendada, { color: 'verde' | 'gris' | 'azul' | 'rojo'; texto: string }>
> = {
  PENDIENTE: { color: 'azul', texto: 'Pendiente' },
  ASISTIDA: { color: 'verde', texto: 'Asistida' },
  FALTA: { color: 'rojo', texto: 'Falta' },
  CANCELADA: { color: 'gris', texto: 'Cancelada' },
};

/** «1 cupo» o «20 cupos». */
export function cuposEnTexto(cupos: number): string {
  return cupos === 1 ? '1 cupo' : `${cupos} cupos`;
}
