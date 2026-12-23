import type { TipoDeAprobacion } from '@aquagestion/contratos';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesCarnet } from '../carnet/hooks';
import { useClavesComentarios } from '../comentarios/claves';
import { useClavesEvaluaciones } from '../evaluaciones/hooks';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/** Las claves llevan la academia y la persona de la sesión: la bandeja de otra persona o de otra academia nunca se reutiliza. */
export function useClavesAprobaciones() {
  const usuario = useUsuario();
  const base = ['aprobaciones', usuario.academia.nombreCorto, usuario.id] as const;
  return { todas: base, bandeja: (tipo: TipoDeAprobacion | null) => [...base, tipo ?? 'todas'] as const };
}

/**
 * La bandeja, con o sin filtro. Se vuelve a pedir al entrar y al volver a la ventana (otra persona pudo resolver algo, o el entrenador enviar otra versión). Al
 * cambiar de filtro conserva los totales de la anterior mientras llega la nueva.
 */
export function useBandeja(tipo: TipoDeAprobacion | null) {
  const claves = useClavesAprobaciones();
  return useQuery({
    queryKey: claves.bandeja(tipo),
    queryFn: () => api.obtenerBandeja(tipo),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

/** Vuelve a pedir todo lo que una resolución puede cambiar: la bandeja, el progreso, los comentarios y el carnet (el nivel). */
export function useRefrescarTrasResolver() {
  const cliente = useQueryClient();
  const aprobaciones = useClavesAprobaciones();
  const evaluaciones = useClavesEvaluaciones();
  const comentarios = useClavesComentarios();
  const carnet = useClavesCarnet();
  return () =>
    Promise.all(
      [aprobaciones.todas, evaluaciones.todas, comentarios.todas, carnet.todas].map((queryKey) =>
        cliente.invalidateQueries({ queryKey }),
      ),
    );
}

/**
 * Una resolución: antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002) y después, también si falla (un 409), vuelve a pedir lo que
 * pudo cambiar.
 */
export function useResolver<Entrada, Salida>(enviar: (entrada: Entrada) => Promise<Salida>) {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarTrasResolver();
  return useMutation({
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return enviar(entrada);
    },
    onSettled: refrescar,
  });
}
