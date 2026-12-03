import { useUsuario } from '../sesion/contexto';

/**
 * Las claves de las clases particulares llevan la identidad de la sesión: la lista de otra academia o de otra persona nunca se reutiliza
 * (criterio 38 de 016). Viven aparte de los hooks para que la bandeja de pagos las pueda invalidar sin importar un ciclo.
 */
export function useClavesClasesParticulares() {
  const usuario = useUsuario();
  const base = ['clases-particulares', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    listas: [...base, 'lista'] as const,
    lista: (desde: string | null, hasta: string | null, estado: string | null) =>
      [...base, 'lista', desde, hasta, estado] as const,
    porCobrar: [...base, 'por-cobrar'] as const,
    porRegistrar: [...base, 'por-registrar'] as const,
  };
}
