import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesCarnet } from '../carnet/hooks';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/**
 * Las claves llevan la academia y la persona de la sesión: el progreso o la bandeja de otra persona o de otra academia nunca se reutilizan
 * (spec 013, criterio 27; regla de 003). `todas` cubre todo lo de evaluaciones y cambios de nivel de esta sesión.
 */
export function useClavesEvaluaciones() {
  const usuario = useUsuario();
  const base = ['evaluaciones', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    delEntrenador: (alumnoId: string) => [...base, 'entrenador', alumnoId] as const,
    delPersonal: (alumnoId: string) => [...base, 'personal', alumnoId] as const,
    mio: [...base, 'mio'] as const,
    bandeja: [...base, 'bandeja'] as const,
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

/** La bandeja de cambios de nivel. Se vuelve a pedir al entrar y al volver a la ventana (otra persona pudo resolver una); no se reintenta. */
export function useCambiosDeNivel() {
  const claves = useClavesEvaluaciones();
  return useQuery({
    queryKey: claves.bandeja,
    queryFn: api.listarCambiosDeNivel,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** Vuelve a pedir lo de evaluaciones y cambios de nivel de esta sesión. */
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

/** Vuelve a pedir lo que muestra el nivel del alumno al aprobar: la bandeja, el progreso y el carnet. */
function useRefrescarTrasResolver() {
  const cliente = useQueryClient();
  const claves = useClavesEvaluaciones();
  const clavesCarnet = useClavesCarnet();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: claves.todas }),
      cliente.invalidateQueries({ queryKey: clavesCarnet.todas }),
    ]);
}

/** Aprueba una recomendación (criterio 17). */
export function useAprobarCambioDeNivel() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarTrasResolver();
  return useMutation({
    mutationFn: async (id: string) => {
      await confirmarSesion();
      return api.aprobarCambioDeNivel(id);
    },
    onSettled: refrescar,
  });
}

/** Rechaza una recomendación con un motivo (criterio 18). */
export function useRechazarCambioDeNivel() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarTrasResolver();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.rechazarCambioDeNivel>[0]) => {
      await confirmarSesion();
      return api.rechazarCambioDeNivel(entrada);
    },
    onSettled: refrescar,
  });
}
