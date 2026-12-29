import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/**
 * Las claves llevan la academia y la persona de la sesión: el progreso o la bandeja de otra persona o de otra academia nunca se reutilizan
 * (spec 013, criterio 27; regla de 003). `todas` cubre todo lo de evaluaciones de esta sesión.
 */
export function useClavesEvaluaciones() {
  const usuario = useUsuario();
  const base = ['evaluaciones', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    delEntrenador: (alumnoId: string) => [...base, 'entrenador', alumnoId] as const,
    delPersonal: (alumnoId: string) => [...base, 'personal', alumnoId] as const,
    mio: [...base, 'mio'] as const,
  };
}

/** El progreso de un alumno del entrenador. Siempre se vuelve a pedir al entrar; un 404 (no es su alumno) no se arregla pidiendo otra vez. */
export function useProgresoDelEntrenador(alumnoId: string) {
  const claves = useClavesEvaluaciones();
  return useQuery({
    queryKey: claves.delEntrenador(alumnoId),
    queryFn: () => api.obtenerProgresoDelEntrenador(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** El progreso de un alumno para recepción (solo lectura). */
export function useProgresoDelPersonal(alumnoId: string) {
  const claves = useClavesEvaluaciones();
  return useQuery({
    queryKey: claves.delPersonal(alumnoId),
    queryFn: () => api.obtenerProgresoDelPersonal(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** El progreso de la propia persona (alumno o apoderado). No lleva ningún id: el alumno sale de la sesión. */
export function useMiProgreso() {
  const claves = useClavesEvaluaciones();
  return useQuery({
    queryKey: claves.mio,
    queryFn: api.obtenerMiProgreso,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Vuelve a pedir lo de evaluaciones de esta sesión. */
function useRefrescarEvaluaciones() {
  const cliente = useQueryClient();
  const claves = useClavesEvaluaciones();
  return () => cliente.invalidateQueries({ queryKey: claves.todas });
}

/** Guarda la evaluación del mes. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002). */
export function useGuardarEvaluacion() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarEvaluaciones();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.guardarEvaluacion>[0]) => {
      await confirmarSesion();
      return api.guardarEvaluacion(entrada);
    },
    onSettled: refrescar,
  });
}

/** Recomienda un cambio de nivel. */
export function useRecomendarNivel() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarEvaluaciones();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.recomendarNivel>[0]) => {
      await confirmarSesion();
      return api.recomendarNivel(entrada);
    },
    onSettled: refrescar,
  });
}
