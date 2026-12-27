import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorDeApi } from '../../../api/cliente';
import { useConfirmarSesion } from '../../sesion/hooks';
import { useClavesClasesExtra } from '../claves';
import * as api from './api';

/** Las clases del mes de un alumno. Se vuelve a pedir al entrar y no se reintenta: un 403 o un 404 no se arreglan pidiendo otra vez. */
export function useClasesExtraDelAlumno(alumnoId: string) {
  const claves = useClavesClasesExtra();
  return useQuery({
    queryKey: claves.de(alumnoId),
    queryFn: () => api.leerClasesExtra(alumnoId),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * La oferta de clases que se pueden asignar: solo con el diálogo abierto. Los lugares cambian, así que no se reutiliza de una apertura a otra. Tampoco se
 * vuelve a pedir sola al recuperar la conexión: tras un envío cortado, la clase ya asignada saldría de la oferta y el reintento perdería lo elegido.
 */
export function useOfertaDeClasesExtra(alumnoId: string) {
  const claves = useClavesClasesExtra();
  return useQuery({
    queryKey: claves.oferta(alumnoId),
    queryFn: () => api.leerOfertaDeClasesExtra(alumnoId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/**
 * Asigna, cambia o quita. Antes confirma que la sesión sigue siendo la de la página. Con éxito se queda con lo que responde la API; un rechazo (4xx) vuelve a
 * pedir el mes y la oferta, porque lo que se veía ya no es lo que hay. Un corte o un 5xx no vuelve a pedir nada: el reintento es el mismo envío.
 */
export function useCambiarClasesExtra(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesClasesExtra();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: Parameters<typeof api.cambiarClasesExtra>[0]['datos']) => {
      await confirmarSesion();
      return api.cambiarClasesExtra({ alumnoId, datos });
    },
    // La oferta no se vuelve a pedir: el diálogo se cierra, y al volver a abrirlo se pide de nuevo (`gcTime: 0`).
    onSuccess: (respuesta) => void cliente.setQueryData(claves.de(alumnoId), respuesta),
    onError: (error) => {
      if (error instanceof ErrorDeApi && error.estado < 500)
        return cliente.invalidateQueries({ queryKey: claves.de(alumnoId) });
      return undefined;
    },
  });
}
