import type { Caja } from '@aquagestion/contratos';

/**
 * Si la caja es de un día anterior al de hoy en Lima. "Hoy" es el de la web (`useHoyEnLima`): una página que sigue abierta pasada la
 * medianoche no llama "de hoy" a la caja de ayer, aunque la API haya respondido antes. La usan la caja del día y el inicio de recepción.
 */
export function esCajaDeOtroDia(caja: Caja, hoy: string): boolean {
  return caja.deOtroDia || caja.fecha < hoy;
}

/** Una caja ya cerrada de un día anterior: para la pantalla es lo mismo que no tener caja de hoy (hay que abrir la de hoy). */
export function esCajaCerradaDeOtroDia(caja: Caja, hoy: string): boolean {
  return caja.estado === 'CERRADA' && esCajaDeOtroDia(caja, hoy);
}

/** El estado de una caja en las listas (historial y resumen del día): "Abierta" solo si es de hoy; una abierta de un día anterior se avisa. */
export function etiquetaDelEstado(
  caja: { estado: Caja['estado']; deOtroDia: boolean; fecha: string },
  hoy: string,
): { texto: string; color: 'verde' | 'ambar' | 'gris' } {
  if (caja.estado === 'CERRADA') return { texto: 'Cerrada', color: 'gris' };
  return caja.deOtroDia || caja.fecha !== hoy
    ? { texto: 'Abierta de otro día', color: 'ambar' }
    : { texto: 'Abierta', color: 'verde' };
}
