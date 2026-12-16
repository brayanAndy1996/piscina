import type { ReactNode } from 'react';
import { Distintivo } from './Distintivo';

/**
 * La marca del marco (spec 021, criterio 31; DR-3, DR-10): un distintivo (cuadro aqua profundo con una ola), el nombre de la academia
 * y, debajo, «AquaGestión». Con `nombreCorto` el distintivo es el logo de la academia en cuanto carga (spec 022a, criterios 24 y 25); el
 * nombre se sigue viendo siempre (PQ-6). Sin `nombre` (una academia que no existe o está suspendida) solo muestra «AquaGestión».
 * `children` va debajo (el teléfono).
 */
export function MarcaAcademia({
  nombre,
  nombreCorto,
  children,
}: {
  nombre?: string;
  nombreCorto?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Distintivo {...(nombreCorto ? { nombreCorto } : {})} />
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
