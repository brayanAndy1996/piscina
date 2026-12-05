import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesCierres } from './claves';

/**
 * La lista de cierres (criterio 11). Se vuelve a pedir al entrar y no se reintenta; mientras llega la de otro rango se sigue viendo la anterior.
 * Un rango vacío (`''`) deja que la API elija el suyo.
 */
export function useListaDeCierres(desde: string, hasta: string) {
  const claves = useClavesCierres();
  return useQuery({
    queryKey: claves.lista(desde || null, hasta || null),
    queryFn: () => api.listarCierres({ desde, hasta }),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** El detalle de un cierre con sus clases afectadas (criterio 12): los alumnos de una clase cambian solos, así que siempre se vuelve a pedir. */
export function useDetalleDelCierre(id: string) {
  const claves = useClavesCierres();
  return useQuery({
    queryKey: claves.detalle(id),
    queryFn: () => api.leerCierre(id),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Una escritura de los cierres. Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir la lista y el detalle:
 * un 409 significa que lo que se veía ya no es lo que hay.
 */
function useEscrituraDeCierre<Entrada, Salida>(escribir: (entrada: Entrada) => Promise<Salida>) {
  const cliente = useQueryClient();
  const claves = useClavesCierres();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return escribir(entrada);
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: claves.todas }),
  });
}

export function useRegistrarCierre() {
  return useEscrituraDeCierre(api.registrarCierre);
}

export function useAnularCierre() {
  return useEscrituraDeCierre(api.anularCierre);
}

/** «Asignar recuperación» o «Cambiar recuperación» de una clase del cierre (017b, criterio 26). */
export function useAsignarRecuperacion() {
  return useEscrituraDeCierre(api.asignarRecuperacion);
}
