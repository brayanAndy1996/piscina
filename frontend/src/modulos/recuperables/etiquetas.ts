import type { EstadoVisibleRecuperable } from '@aquagestion/contratos';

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

/** «1 disponible» o «2 disponibles». */
export function disponiblesEnTexto(cantidad: number): string {
  return cantidad === 1 ? '1 disponible' : `${cantidad} disponibles`;
}

/** La fecha límite en una frase: «Vence el 15/12/2026» o, si ya pasó, «Venció el 15/12/2026». */
export function textoDelVencimiento(estado: EstadoVisibleRecuperable, fechaFormateada: string): string {
  return estado === 'VENCIDA' ? `Venció el ${fechaFormateada}` : `Vence el ${fechaFormateada}`;
}
