import { type ReactNode, useEffect, useRef } from 'react';

const VARIABLE_ALTO = '--alto-barra-acciones';

/**
 * El alto de cada barra que está pegada ahora, por barra. La variable de `<html>` vale el mayor: con dos barras montadas (la de la caja
 * y la del formulario de apertura) o una que se desmonta mientras otra se monta, ninguna borra el margen de la que sigue a la vista.
 */
const barrasPegadas = new Map<symbol, number>();

function publicarAlto() {
  const raiz = document.documentElement;
  if (barrasPegadas.size === 0) raiz.style.removeProperty(VARIABLE_ALTO);
  else raiz.style.setProperty(VARIABLE_ALTO, `${Math.max(...barrasPegadas.values())}px`);
}

/**
 * Los botones principales de una pantalla (spec 021, criterio 18). En el celular quedan fijos abajo, sobre la barra inferior y al
 * alcance del pulgar; desde tablet vuelven a su lugar. Es `sticky`, no `fixed`: sigue en el flujo de la página, al final de su
 * contenido, así que no tapa nada y no cambia el orden del DOM.
 *
 * Una página que quiere la barra abajo en el celular, aunque sus botones estén arriba en el DOM, le pasa `max-sm:order-last` en un
 * contenedor `flex flex-col` (DT-27 de 021b). Mientras la barra está pegada (solo en el celular), registra su alto y `<html>` lleva la
 * variable `--alto-barra-acciones` con el mayor de las barras pegadas, para que `scroll-padding-bottom` (estilos.css) no deje el foco
 * con Tab debajo de ella. La variable solo se borra cuando ya no queda ninguna barra pegada.
 */
export function BarraDeAcciones({
  children,
  className = '',
  siempre = false,
}: {
  children: ReactNode;
  className?: string;
  /** También desde tablet queda pegada abajo: los botones de un formulario largo siempre a la vista (042, criterio 31). */
  siempre?: boolean;
}) {
  const barra = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const elemento = barra.current;
    if (!elemento) return;
    const clave = Symbol('barra-de-acciones');
    const medir = () => {
      const pegada = getComputedStyle(elemento).position === 'sticky';
      if (pegada) barrasPegadas.set(clave, elemento.offsetHeight + 8);
      else barrasPegadas.delete(clave);
      publicarAlto();
    };
    medir();
    window.addEventListener('resize', medir);
    const observador = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null;
    observador?.observe(elemento);
    return () => {
      window.removeEventListener('resize', medir);
      observador?.disconnect();
      barrasPegadas.delete(clave);
      publicarAlto();
    };
  }, []);

  return (
    <div
      ref={barra}
      className={`sticky bottom-[calc(var(--alto-barra-inferior)+env(safe-area-inset-bottom)+0.5rem)] z-20 flex flex-wrap items-center gap-3 rounded-tarjeta bg-superficie p-3 shadow-elevado print:hidden ${
        siempre ? 'sm:bottom-4' : 'sm:static sm:z-auto sm:rounded-none sm:bg-transparent sm:p-0 sm:shadow-none'
      } ${className}`}
    >
      {children}
    </div>
  );
}
