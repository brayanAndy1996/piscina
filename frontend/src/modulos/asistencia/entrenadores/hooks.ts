import type { RegenerarQrEntrenador, RegistrarAsistenciaEntrenadorManual } from '@aquagestion/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useUsuario } from '../../sesion/contexto';
import { useConfirmarSesion } from '../../sesion/hooks';
import * as api from './api';

/** Las claves llevan la identidad de la sesión: el día de una academia o de una persona nunca se reutiliza en otra. */
function useClaveDeLosDias() {
  const usuario = useUsuario();
  return ['asistencia-entrenadores', usuario.academia.nombreCorto, usuario.id] as const;
}

/** Vuelve a pedir los días: marcar, registrar o anular cambia lo que muestran. */
export function useActualizarElDia() {
  const cliente = useQueryClient();
  const [modulo, academia, usuario] = useClaveDeLosDias();
  return useCallback(
    () => cliente.invalidateQueries({ queryKey: [modulo, academia, usuario] }),
    [cliente, modulo, academia, usuario],
  );
}

/** El día de los entrenadores (criterio 21); `null` es hoy. Se vuelve a pedir al entrar y no se reintenta. */
export function useDiaDeEntrenadores(fecha: string | null) {
  const base = useClaveDeLosDias();
  return useQuery({
    queryKey: [...base, fecha ?? 'hoy'],
    queryFn: () => api.obtenerDiaDeEntrenadores(fecha),
    retry: false,
    refetchOnMount: 'always',
  });
}

/**
 * Lee el QR de un entrenador (criterio 6). Antes confirma que la sesión sigue siendo la de la página. No guarda nada en la caché
 * (`gcTime: 0`): lo leído no debe quedar en la memoria de la página. Reintentar con el mismo intento usa la misma clave.
 */
export function useMarcarEntrenadorPorQr() {
  const confirmarSesion = useConfirmarSesion();
  const actualizar = useActualizarElDia();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: { contenido: string; claveIdempotencia: string }) => {
      await confirmarSesion();
      return api.marcarEntrenadorPorQr(datos);
    },
    onSettled: () => actualizar(),
  });
}

export function useRegistrarEntrenador() {
  const confirmarSesion = useConfirmarSesion();
  const actualizar = useActualizarElDia();
  return useMutation({
    mutationFn: async (datos: RegistrarAsistenciaEntrenadorManual) => {
      await confirmarSesion();
      return api.registrarEntrenadorAMano(datos);
    },
    onSettled: () => actualizar(),
  });
}

export function useAnularAsistenciaDeEntrenador() {
  const confirmarSesion = useConfirmarSesion();
  const actualizar = useActualizarElDia();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) => {
      await confirmarSesion();
      return api.anularAsistenciaDeEntrenador(id, motivo);
    },
    onSettled: () => actualizar(),
  });
}

export function useCambiarQrDeEntrenador() {
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async ({ id, datos }: { id: string; datos: RegenerarQrEntrenador }) => {
      await confirmarSesion();
      return api.cambiarQrDeEntrenador(id, datos);
    },
  });
}
