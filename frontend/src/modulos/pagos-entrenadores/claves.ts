import { useUsuario } from '../sesion/contexto';

/**
 * Las claves de los pagos a entrenadores llevan la identidad de la sesión: la lista de otra academia o de otra persona nunca se reutiliza
 * (criterio 28 de 003).
 */
export function useClavesPagosEntrenadores() {
  const usuario = useUsuario();
  const base = ['pagos-entrenadores', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    lista: (entrenadorId: string | null, desde: string | null, hasta: string | null) =>
      [...base, 'lista', entrenadorId, desde, hasta] as const,
    delPeriodo: (entrenadorId: string, periodo: string) => [...base, 'del-periodo', entrenadorId, periodo] as const,
    entrenadores: [...base, 'entrenadores'] as const,
    misPagos: ['mis-pagos', usuario.academia.nombreCorto, usuario.id] as const,
  };
}
