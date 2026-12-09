import type { ReactNode } from 'react';
import { Distintivo } from './Distintivo';

/**
 * La marca del marco (spec 021, criterio 31; DR-3, DR-10): un distintivo genérico (cuadro aqua profundo con una ola), el nombre de la
 * academia y, debajo, «AquaGestión». El lugar del logo queda preparado: la historia 022 lo mostrará en el distintivo. Sin `nombre` (una
 * academia que no existe o está suspendida) solo muestra «AquaGestión». `children` va debajo (el teléfono).
 */
export function MarcaAcademia({ nombre, children }: { nombre?: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Distintivo />
      <div className="min-w-0">
        {nombre ? (
          <>
            <p className="break-words text-lg leading-tight font-bold text-noche">{nombre}</p>
            <p className="text-etiqueta text-pizarra">AquaGestión</p>
          </>
        ) : (
          <p className="text-lg leading-tight font-bold text-noche">AquaGestión</p>
        )}
        {children}
      </div>
    </div>
  );
}
