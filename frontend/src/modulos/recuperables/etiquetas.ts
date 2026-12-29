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

/** El aviso al pasar clases (045b, criterio 33): «Se habilitaron 2 clases recuperables, hasta el 30/04/2027.» (con una, en singular). */
export function textoDeClasesPasadas(cantidad: number, hasta: string): string {
  return cantidad === 1
    ? `Se habilitó 1 clase recuperable, hasta el ${hasta}. El alumno y su apoderado ya la ven en su panel.`
    : `Se habilitaron ${cantidad} clases recuperables, hasta el ${hasta}. El alumno y su apoderado ya las ven en su panel.`;
}

/** El aviso al anular una habilitación: «Se anularon las 2 clases recuperables de marzo de 2027.» (con una, en singular). */
export function textoDeClasesAnuladas(cantidad: number, mes: string): string {
  return cantidad === 1
    ? `Se anuló la clase recuperable de ${mes}.`
    : `Se anularon las ${cantidad} clases recuperables de ${mes}.`;
}
