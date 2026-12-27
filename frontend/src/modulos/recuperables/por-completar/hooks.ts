import { useQuery } from '@tanstack/react-query';
import { useUsuario } from '../../sesion/contexto';
import * as api from './api';

/**
 * Las listas de «Clases por completar». La clave lleva la identidad de la sesión: lo de otra academia o de otra persona nunca se reutiliza. No se guardan
 * al salir: al volver de una ficha se piden de nuevo, porque recepción acaba de cambiar lo que dicen.
 */
export function useClasesPorCompletar() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['clases-por-completar', usuario.academia.nombreCorto, usuario.id],
    queryFn: api.obtenerClasesPorCompletar,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}
