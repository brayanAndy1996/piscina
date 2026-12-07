import type { FiltroPagosEntrenadores } from '@aquagestion/contratos';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesCaja } from '../caja/hooks';
import { listarEntrenadores } from '../clases/api';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesPagosEntrenadores } from './claves';

/** La lista de pagos del filtro (criterio 19). Se vuelve a pedir al entrar y no se reintenta; mientras llega otra lista se sigue viendo la anterior. */
export function useListaDePagos(filtro: FiltroPagosEntrenadores, habilitada = true) {
  const claves = useClavesPagosEntrenadores();
  return useQuery({
    queryKey: claves.lista(filtro.entrenadorId ?? null, filtro.desde ?? null, filtro.hasta ?? null),
    queryFn: () => api.listarPagos(filtro),
    enabled: habilitada,
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Los entrenadores de la academia para filtrar y elegir, de `GET /api/usuarios` (DT-13). */
export function useEntrenadoresDePagos() {
  const claves = useClavesPagosEntrenadores();
  return useQuery({
    queryKey: claves.entrenadores,
    queryFn: listarEntrenadores,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Los pagos de un entrenador en un periodo, para el aviso de DR-6. Solo se pide con un entrenador elegido y un periodo con forma de `AAAA-MM`. */
export function usePagosDelPeriodo(entrenadorId: string, periodo: string, habilitada: boolean) {
  const claves = useClavesPagosEntrenadores();
  return useQuery({
    queryKey: claves.delPeriodo(entrenadorId, periodo),
    queryFn: () => api.listarPagos({ entrenadorId, desde: periodo, hasta: periodo }),
    enabled: habilitada,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Los pagos del entrenador de la sesión (criterio 20). Siempre se vuelve a pedir al entrar; no se reintenta. */
export function useMisPagos() {
  const claves = useClavesPagosEntrenadores();
  return useQuery({
    queryKey: claves.misPagos,
    queryFn: api.listarMisPagos,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Registrar un pago. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002). Pase lo que pase vuelve a pedir las
 * listas, y también la caja: un pago desde caja es un egreso nuevo en ella.
 */
export function useRegistrarPago() {
  const cliente = useQueryClient();
  const claves = useClavesPagosEntrenadores();
  const clavesCaja = useClavesCaja();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: Parameters<typeof api.registrarPago>[0]) => {
      await confirmarSesion();
      return api.registrarPago(datos);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.todas }),
        cliente.invalidateQueries({ queryKey: clavesCaja.actual }),
        cliente.invalidateQueries({ queryKey: clavesCaja.historialTodos }),
        cliente.invalidateQueries({ queryKey: clavesCaja.detalleTodos }),
      ]),
  });
}

/** Anular un pago (criterio 18): no toca la caja. */
export function useAnularPago() {
  const cliente = useQueryClient();
  const claves = useClavesPagosEntrenadores();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.anularPago>[0]) => {
      await confirmarSesion();
      return api.anularPago(entrada);
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: claves.todas }),
  });
}
