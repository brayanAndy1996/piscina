import { useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import * as api from './api';

/** El consumo se pide cada vez que se entra a la pantalla. La clave lleva la identidad de la sesión: nunca se reutiliza el de otra academia o persona. */
export function useConsumoDeAlumnos() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['limite-alumnos', usuario.academia.nombreCorto, usuario.id],
    queryFn: api.obtenerConsumoDeAlumnos,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}
