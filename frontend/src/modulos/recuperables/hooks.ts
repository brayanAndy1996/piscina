import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesRecuperables } from './claves';

/** Las clases recuperables de un alumno (criterio 11). Se vuelve a pedir al entrar y no se reintenta: un 403 o un 404 no se arreglan pidiendo otra vez. */
export function useRecuperablesDelAlumno(alumnoId: string) {
  const claves = useClavesRecuperables();
  return useQuery({
    queryKey: claves.de(alumnoId),
    queryFn: () => api.leerRecuperablesDelAlumno(alumnoId),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Una escritura de las clases recuperables. Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir la ficha del
 * alumno: un 409 significa que lo que se veía ya no es lo que hay.
 */
function useEscrituraDeRecuperables<Entrada, Salida>(
  escribir: (entrada: Entrada) => Promise<Salida>,
  alumnoId: string,
) {
  const cliente = useQueryClient();
  const claves = useClavesRecuperables();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return escribir(entrada);
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
  });
}

/** «Habilitar» (criterio 5). */
export function useHabilitarRecuperables(alumnoId: string) {
  return useEscrituraDeRecuperables(api.habilitarRecuperables, alumnoId);
}

/** «Anular» (criterio 8). */
export function useAnularRecuperables(alumnoId: string) {
  return useEscrituraDeRecuperables(api.anularRecuperables, alumnoId);
}
