import type { EscribirComentario } from '@aquagestion/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesComentarios } from './claves';

export function useComentariosDelEntrenador(alumnoId: string) {
  const claves = useClavesComentarios();
  return useQuery({
    queryKey: claves.delEntrenador(alumnoId),
    queryFn: () => api.obtenerComentariosDelEntrenador(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

export function useComentariosDelPersonal(alumnoId: string) {
  const claves = useClavesComentarios();
  return useQuery({
    queryKey: claves.delPersonal(alumnoId),
    queryFn: () => api.obtenerComentariosDelPersonal(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

export function useMisComentarios() {
  const claves = useClavesComentarios();
  return useQuery({
    queryKey: claves.mios,
    queryFn: api.obtenerMisComentarios,
    retry: false,
    refetchOnMount: 'always',
  });
}

export function useEscribirComentario(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesComentarios();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: EscribirComentario) => {
      await confirmarSesion();
      return api.escribirComentario(alumnoId, datos);
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: claves.todas }),
  });
}
