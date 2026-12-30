import type { ReactNode } from 'react';
import simboloMybraTech from '../assets/mybratech-simbolo.png';
import { CuadroDeLogo } from './Distintivo';

/**
 * La marca del marco (spec 021, criterio 31; DR-3, DR-10): un distintivo, el nombre de la academia y, debajo, «Mybra Tech». El
 * distintivo es `logo` (la dirección del logo ya cargado, `useLogoCargado`) y, sin él, el símbolo de Mybra Tech (046, criterio 5.1); el
 * nombre se sigue viendo siempre (PQ-6). Sin `nombre` (una academia que no existe o está suspendida) solo muestra «Mybra Tech».
 * `children` va debajo (el teléfono).
 */
export function MarcaAcademia({
  nombre,
  logo = null,
  children,
}: {
  nombre?: string;
  logo?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <CuadroDeLogo src={logo ?? simboloMybraTech} />
      <div className="min-w-0">
        {nombre ? (
          <>
            <p className="break-words text-lg leading-tight font-bold text-noche">{nombre}</p>
            <p className="text-etiqueta text-pizarra">Mybra Tech</p>
          </>
        ) : (
          <p className="text-lg leading-tight font-bold text-noche">Mybra Tech</p>
        )}
        {children}
      </div>
    </div>
  );
}
