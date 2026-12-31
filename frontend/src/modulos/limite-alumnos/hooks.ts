import { useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import * as api from './api';

/** La clave lleva la identidad de la sesión: nunca se reutiliza el consumo de otra academia o persona. */
export function useClavesConsumoDeAlumnos() {
  const usuario = useUsuario();
  return { actual: ['limite-alumnos', usuario.academia.nombreCorto, usuario.id] as const };
}

/** El consumo se pide cada vez que se entra a la pantalla; lo que lo cambia sin salir de ella (renovar desde la lista de alumnos) lo invalida. */
export function useConsumoDeAlumnos() {
  const claves = useClavesConsumoDeAlumnos();
  return useQuery({
    queryKey: claves.actual,
    queryFn: api.obtenerConsumoDeAlumnos,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}
