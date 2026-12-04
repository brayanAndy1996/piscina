import { useUsuario } from '../sesion/contexto';

/**
 * Las claves de los cierres llevan la identidad de la sesión: la lista de otra academia o de otra persona nunca se reutiliza (criterio 4 de 017).
 */
export function useClavesCierres() {
  const usuario = useUsuario();
  const base = ['cierres', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    lista: (desde: string | null, hasta: string | null) => [...base, 'lista', desde, hasta] as const,
    detalle: (id: string) => [...base, 'detalle', id] as const,
  };
}
