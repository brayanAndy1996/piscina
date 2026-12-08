import { type ReactNode, useEffect, useRef } from 'react';

const VARIABLE_ALTO = '--alto-barra-acciones';

/**
 * Los botones principales de una pantalla (spec 021, criterio 18). En el celular quedan fijos abajo, sobre la barra inferior y al
 * alcance del pulgar; desde tablet vuelven a su lugar. Es `sticky`, no `fixed`: sigue en el flujo de la página, al final de su
 * contenido, así que no tapa nada y no cambia el orden del DOM.
 *
 * Una página que quiere la barra abajo en el celular, aunque sus botones estén arriba en el DOM, le pasa `max-sm:order-last` en un
 * contenedor `flex flex-col` (DT-27 de 021b). Mientras la barra está pegada (solo en el celular), fija en `<html>` la variable
 * `--alto-barra-acciones` con su alto, para que `scroll-padding-bottom` (estilos.css) no deje el foco con Tab debajo de ella.
 */
export function BarraDeAcciones({ children, className = '' }: { children: ReactNode; className?: string }) {
  const barra = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const elemento = barra.current;
    if (!elemento) return;
    const raiz = document.documentElement;
    const medir = () => {
      const pegada = getComputedStyle(elemento).position === 'sticky';
      if (pegada) raiz.style.setProperty(VARIABLE_ALTO, `${elemento.offsetHeight + 8}px`);
      else raiz.style.removeProperty(VARIABLE_ALTO);
    };
    medir();
    window.addEventListener('resize', medir);
    const observador = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null;
    observador?.observe(elemento);
    return () => {
      window.removeEventListener('resize', medir);
      observador?.disconnect();
      raiz.style.removeProperty(VARIABLE_ALTO);
    };
  }, []);

  return (
    <div
      ref={barra}
      className={`sticky bottom-[calc(var(--alto-barra-inferior)+env(safe-area-inset-bottom)+0.5rem)] z-20 flex flex-wrap items-center gap-3 rounded-tarjeta bg-superficie p-3 shadow-elevado print:hidden sm:static sm:z-auto sm:rounded-none sm:bg-transparent sm:p-0 sm:shadow-none ${className}`}
    >
      {children}
    </div>
  );
}
