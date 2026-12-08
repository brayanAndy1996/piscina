import { createContext, useContext, useEffect } from 'react';

/**
 * El ancho de la columna de contenido del panel (spec 021, criterio 29; DT-9). `normal` conserva los 56 rem de hoy, pensados para las
 * pantallas que aún no se migraron; una página migrada puede pedir `amplio` para usar todo el ancho que deja el menú.
 */
export type AnchoDePagina = 'normal' | 'amplio';

/** Lo provee `LayoutPanel`: la función que cambia el ancho del contenido. Fuera del marco no hace nada. */
export const ContextoAnchoDePagina = createContext<(ancho: AnchoDePagina) => void>(() => undefined);

/** Pide el ancho de la página mientras está montada; al desmontarse vuelve al normal. */
export function useAnchoDePagina(ancho: AnchoDePagina): void {
  const fijar = useContext(ContextoAnchoDePagina);
  useEffect(() => {
    fijar(ancho);
    return () => fijar('normal');
  }, [ancho, fijar]);
}
