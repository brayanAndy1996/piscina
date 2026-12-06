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

/** La habilitación con sus recuperaciones agendadas (018b, criterio 24). Se vuelve a pedir al entrar: el estado de cada una (asistida, falta) lo da la API con la hora de hoy. */
export function useDetalleRecuperable(alumnoId: string, id: string, activa = true) {
  const claves = useClavesRecuperables();
  return useQuery({
    queryKey: claves.detalle(alumnoId, id),
    queryFn: () => api.leerDetalleRecuperable(id),
    enabled: activa,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Si la fecha es completa y cae entre `hoy` y la fecha límite de la habilitación, ambos inclusive: los mismos `min` y `max` del campo de fecha. Las fechas
 * `AAAA-MM-DD` se ordenan como texto. Solo evita consultas inútiles (al teclear el año salen fechas como 0002-12-14); decide la API (DT-27).
 */
export function fechaDeOfertaEnRango(fecha: string, hoy: string, fechaLimite: string): boolean {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(fecha) && fecha >= hoy && fecha <= fechaLimite;
}

/** La oferta de clases de una fecha (018b, criterio 24). Solo se pide con una fecha completa dentro de la habilitación; los cupos cambian, así que no se reutilizan de una apertura a otra. */
export function useOfertaDeRecuperacion(alumnoId: string, id: string, fecha: string, hoy: string, fechaLimite: string) {
  const claves = useClavesRecuperables();
  return useQuery({
    queryKey: claves.oferta(alumnoId, id, fecha),
    queryFn: () => api.leerOfertaDeRecuperacion({ id, fecha }),
    enabled: fechaDeOfertaEnRango(fecha, hoy, fechaLimite),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** «Agendar» (criterio 25). */
export function useAgendarRecuperacion(alumnoId: string) {
  return useEscrituraDeRecuperables(api.agendarRecuperacion, alumnoId);
}

/** «Cancelar» una recuperación agendada (criterio 26). */
export function useCancelarRecuperacion(alumnoId: string) {
  return useEscrituraDeRecuperables(api.cancelarRecuperacion, alumnoId);
}
