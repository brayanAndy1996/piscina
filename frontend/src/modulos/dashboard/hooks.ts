import { useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import * as api from './api';

/** La clave lleva la identidad de la sesión: las cifras de otra academia o de otra persona nunca se reutilizan (criterio 16, DT-6). */
export function useClavesDashboard() {
  const usuario = useUsuario();
  return { indicadores: ['dashboard', usuario.academia.nombreCorto, usuario.id] as const };
}

/**
 * Los indicadores de la academia. Se piden una sola vez al entrar y con «Actualizar»: sin intervalo ni nueva petición al volver a la ventana
 * (DT-6), y sin reintentos automáticos.
 */
export function useDashboard() {
  const claves = useClavesDashboard();
  return useQuery({
    queryKey: claves.indicadores,
    queryFn: api.obtenerDashboard,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
