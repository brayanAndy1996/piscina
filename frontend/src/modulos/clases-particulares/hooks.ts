import type { ConsultaClasesParticulares } from '@aquagestion/contratos';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesCaja } from '../caja/hooks';
import { useClavesPagos } from '../pagos/hooks';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesClasesParticulares } from './claves';

/**
 * La lista del administrador (criterio 16). Se vuelve a pedir al entrar y no se reintenta; mientras llega la de otro filtro se sigue viendo
 * la anterior (`isPlaceholderData`).
 */
export function useListaDeClasesParticulares(consulta: ConsultaClasesParticulares, activa = true) {
  const claves = useClavesClasesParticulares();
  return useQuery({
    queryKey: claves.lista(consulta.desde ?? null, consulta.hasta ?? null, consulta.estado ?? null),
    queryFn: () => api.listarClases(consulta),
    enabled: activa,
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** «Por cobrar» (criterio 17): se vuelve a pedir al entrar y al volver a la ventana (otra persona pudo cobrar o aprobar un pago). */
export function useClasesPorCobrar() {
  const claves = useClavesClasesParticulares();
  return useQuery({
    queryKey: claves.porCobrar,
    queryFn: api.listarPorCobrar,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** «Por registrar» (016b, criterio 35): igual que «Por cobrar», se vuelve a pedir al entrar y al volver a la ventana. */
export function useClasesPorRegistrar() {
  const claves = useClavesClasesParticulares();
  return useQuery({
    queryKey: claves.porRegistrar,
    queryFn: api.listarPorRegistrar,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** Buscar a la persona (criterio 7). Una mutación y no una consulta: el texto no queda en ninguna clave ni en la caché. */
export function useBuscarPersonas() {
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: Parameters<typeof api.buscarPersonas>[0]) => {
      await confirmarSesion();
      return api.buscarPersonas(datos);
    },
  });
}

/**
 * Una escritura de la gestión. Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir las listas: un 409
 * significa que lo que se veía ya no es lo que hay.
 */
function useEscrituraDeGestion<Entrada, Salida>(escribir: (entrada: Entrada) => Promise<Salida>) {
  const cliente = useQueryClient();
  const claves = useClavesClasesParticulares();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return escribir(entrada);
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: claves.todas }),
  });
}

export function useCrearClaseParticular() {
  return useEscrituraDeGestion(api.crearClase);
}

export function useEditarClaseParticular() {
  return useEscrituraDeGestion(api.editarClase);
}

export function useAutorizarClaseParticular() {
  return useEscrituraDeGestion(api.autorizarClase);
}

export function useReprogramarClaseParticular() {
  return useEscrituraDeGestion(api.reprogramarClase);
}

export function useCancelarClaseParticular() {
  return useEscrituraDeGestion(api.cancelarClase);
}

/**
 * Lo que cambia con un cobro: las listas de clases, la caja (el efectivo entra) y la bandeja de pagos (un comprobante queda por verificar).
 * Se vuelve a pedir pase lo que pase.
 */
function useCobro<Entrada, Salida>(cobrar: (entrada: Entrada) => Promise<Salida>) {
  const cliente = useQueryClient();
  const claves = useClavesClasesParticulares();
  const clavesCaja = useClavesCaja();
  const clavesPagos = useClavesPagos();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return cobrar(entrada);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.todas }),
        cliente.invalidateQueries({ queryKey: clavesCaja.actual }),
        cliente.invalidateQueries({ queryKey: clavesCaja.historialTodos }),
        cliente.invalidateQueries({ queryKey: clavesCaja.detalleTodos }),
        cliente.invalidateQueries({ queryKey: clavesPagos.pendientes }),
      ]),
  });
}

export function useCobrarClaseEnEfectivo() {
  return useCobro(api.cobrarEnEfectivo);
}

export function useCobrarClaseConComprobante() {
  return useCobro(api.subirComprobante);
}

/**
 * Registrar que la sesión se dio (criterio 30). Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir
 * las listas de clases: un 409 significa que lo que se veía ya no es lo que hay.
 */
export function useRegistrarAsistenciaParticular() {
  return useEscrituraDeGestion(api.registrarAsistencia);
}
