import type { ReactNode } from 'react';

/**
 * Los botones principales de una pantalla (spec 021, criterio 18). En el celular quedan fijos abajo, sobre la barra inferior y al
 * alcance del pulgar; desde tablet vuelven a su lugar. Es `sticky`, no `fixed`: sigue en el flujo de la página, al final de su
 * contenido, así que no tapa nada y no cambia el orden del DOM.
 */
export function BarraDeAcciones({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`sticky bottom-[calc(var(--alto-barra-inferior)+env(safe-area-inset-bottom)+0.5rem)] z-20 flex flex-wrap items-center gap-3 rounded-tarjeta bg-superficie p-3 shadow-elevado print:hidden sm:static sm:z-auto sm:rounded-none sm:bg-transparent sm:p-0 sm:shadow-none ${className}`}
    >
      {children}
    </div>
  );
}
