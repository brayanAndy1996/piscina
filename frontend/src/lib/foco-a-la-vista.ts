import { type FocusEvent, useRef } from 'react';

/** Cuánto tiempo después de un clic o un toque se considera que el foco llegó por el puntero y no por el teclado. */
const MS_DESPUES_DEL_PUNTERO = 300;

/**
 * Cuánto hay que desplazar un contenedor para ver `caja` entera entre `arriba` y `abajo` (todo en coordenadas de la ventana). Positivo baja
 * el contenido (hay que desplazar hacia abajo); negativo, lo sube; 0 si ya se ve. Si `caja` es más alta que lo visible, se alinea por arriba
 * para ver su comienzo. Un campo de texto con el cursor a la vista no se desplaza solo al enfocarlo con Tab aunque su borde quede cortado
 * (DT-34 y DT-55 de 021c): esta cuenta lo lleva entero a la vista.
 */
export function desplazamientoParaVerEntero(
  caja: { top: number; bottom: number; height: number },
  arriba: number,
  abajo: number,
): number {
  if (caja.height > abajo - arriba) return caja.top - arriba;
  if (caja.bottom > abajo) return caja.bottom - abajo;
  if (caja.top < arriba) return caja.top - arriba;
  return 0;
}

/**
 * Dice si el foco llegó con el teclado: el control coincide con `:focus-visible` y no hubo un clic o un toque en los últimos 300 ms (en ese caso
 * el usuario ya está mirando el control). `alPulsarPuntero` va en `onPointerDown` del mismo contenedor que usa `esFocoDeTeclado`.
 */
export function useFocoDeTeclado() {
  const ultimoPuntero = useRef(0);
  return {
    alPulsarPuntero: () => {
      ultimoPuntero.current = Date.now();
    },
    esFocoDeTeclado: (evento: FocusEvent<HTMLElement>): boolean =>
      Date.now() - ultimoPuntero.current >= MS_DESPUES_DEL_PUNTERO && evento.target.matches(':focus-visible'),
  };
}

/** Una longitud en píxeles de un valor calculado de CSS; 0 si no hay valor (por ejemplo, en jsdom). */
function pixeles(valor: string): number {
  const numero = Number.parseFloat(valor);
  return Number.isFinite(numero) ? numero : 0;
}

/**
 * Lleva a la vista, entero, el control que acaba de recibir el foco del teclado en la ventana (no dentro de un contenedor con su propio
 * desplazamiento): deja libre el `scroll-padding` de `<html>` arriba y abajo, que incluye la barra inferior del celular y la barra de acciones
 * pegada. No actúa si el control está dentro de un contenedor fijo, pegado o con desplazamiento propio (esos se manejan por su cuenta, por
 * ejemplo el `Modal`) ni si ya se ve.
 */
export function llevarALaVistaEnLaVentana(control: HTMLElement): void {
  const raiz = document.documentElement;
  for (let nodo: HTMLElement | null = control; nodo && nodo !== raiz; nodo = nodo.parentElement) {
    const estilo = getComputedStyle(nodo);
    if (estilo.position === 'fixed' || estilo.position === 'sticky') return;
    // El propio control (un `textarea` con desplazamiento) no cuenta: lo que importa es su contenedor.
    const conDesplazamiento = nodo !== control && nodo !== document.body && /auto|scroll/.test(estilo.overflowY);
    if (conDesplazamiento && nodo.scrollHeight > nodo.clientHeight) return;
  }
  const estiloRaiz = getComputedStyle(raiz);
  const arriba = pixeles(estiloRaiz.scrollPaddingTop);
  const abajo = window.innerHeight - pixeles(estiloRaiz.scrollPaddingBottom);
  const desplazamiento = desplazamientoParaVerEntero(control.getBoundingClientRect(), arriba, abajo);
  if (Math.abs(desplazamiento) < 1) return;
  window.scrollBy({ top: desplazamiento, behavior: 'instant' });
}

/**
 * Al llegar el foco de un acceso con ancla (`/panel#mi-asistencia`), deja el borde superior de la sección justo debajo del `scroll-padding-top`,
 * aunque la sección sea más alta que la ventana: el navegador la alinearía mal. Es un cálculo manual con `getBoundingClientRect` y
 * `window.scrollBy` (sin `scrollIntoView`, que jsdom no tiene), instantáneo, así que respeta también el movimiento reducido.
 */
export function alinearPorArribaEnLaVentana(elemento: HTMLElement): void {
  const arriba = pixeles(getComputedStyle(document.documentElement).scrollPaddingTop);
  const desplazamiento = elemento.getBoundingClientRect().top - arriba;
  if (Math.abs(desplazamiento) < 1) return;
  window.scrollBy({ top: desplazamiento, behavior: 'instant' });
}
