import { useUsuario } from '../sesion/contexto';

/** Las claves llevan la academia y la persona de la sesión: los comentarios que ve otra persona o de otra academia nunca se reutilizan. */
export function useClavesComentarios() {
  const usuario = useUsuario();
  const base = ['comentarios', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    delEntrenador: (alumnoId: string) => [...base, 'entrenador', alumnoId] as const,
    delPersonal: (alumnoId: string) => [...base, 'personal', alumnoId] as const,
    mios: [...base, 'mios'] as const,
  };
}
