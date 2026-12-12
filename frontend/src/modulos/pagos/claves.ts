import { useUsuario } from '../sesion/contexto';

/** Las claves llevan la identidad de la sesión: el ticket o la bandeja de otra academia o de otra persona nunca se reutilizan (criterio 54 de 007). Viven aparte de los hooks para que las solicitudes las puedan invalidar sin importar un ciclo (023). */
export function useClavesPagos() {
  const usuario = useUsuario();
  const base = ['pagos', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    ticket: (id: string) => [...base, 'ticket', id] as const,
    pendientes: [...base, 'pendientes'] as const,
  };
}
