import { useUsuario } from '../sesion/contexto';

/** Las claves llevan la identidad de la sesión: lo de otra academia o de otra persona nunca se reutiliza (criterio 4 de 017, igual aquí). */
export function useClavesRecuperables() {
  const usuario = useUsuario();
  const base = ['clases-recuperables', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    de: (alumnoId: string) => [...base, alumnoId] as const,
    /** Cuelgan de `de(alumnoId)`: invalidar al alumno invalida también sus detalles y ofertas (018b). */
    detalle: (alumnoId: string, id: string) => [...base, alumnoId, 'detalle', id] as const,
    oferta: (alumnoId: string, id: string, fecha: string) => [...base, alumnoId, 'oferta', id, fecha] as const,
  };
}
