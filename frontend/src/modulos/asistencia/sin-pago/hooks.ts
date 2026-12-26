import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesMensualidades } from '../../mensualidades/hooks';
import { useUsuario } from '../../sesion/contexto';
import { useConfirmarSesion } from '../../sesion/hooks';
import * as api from './api';

/** La clave de «Asistencias sin pago» lleva la identidad de la sesión: lo de otra academia o de otra persona nunca se reutiliza. */
function useClaveDePendientes() {
  const usuario = useUsuario();
  return ['asistencias-sin-pago', usuario.academia.nombreCorto, usuario.id] as const;
}

/**
 * A quién falta avisar. No se guarda al salir ni se vuelve a pedir solo al volver a la pestaña: «Ya avisé» manda lo que se está viendo, y la lista no
 * debe cambiar bajo el dedo de quien lo va a pulsar (criterio 32).
 */
export function useAsistenciasSinPago() {
  return useQuery({
    queryKey: useClaveDePendientes(),
    queryFn: api.obtenerAsistenciasSinPago,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Lo que cambia al dar o quitar un permiso: la ficha (cuenta y mensualidad), los listados y los pendientes. */
function useRefrescarPermiso(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const clavePendientes = useClaveDePendientes();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
      cliente.invalidateQueries({ queryKey: claves.listados }),
      cliente.invalidateQueries({ queryKey: clavePendientes }),
    ]);
}

/** «Permitir asistir sin pago» y «Cambiar». Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir lo que cambia. */
export function useCambiarPermisoSinPago(alumnoId: string) {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarPermiso(alumnoId);
  return useMutation({
    mutationFn: async (tope: number) => {
      await confirmarSesion();
      return api.cambiarPermisoSinPago(alumnoId, { tope });
    },
    onSettled: refrescar,
  });
}

export function useQuitarPermisoSinPago(alumnoId: string) {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarPermiso(alumnoId);
  return useMutation({
    mutationFn: async () => {
      await confirmarSesion();
      return api.quitarPermisoSinPago(alumnoId);
    },
    onSettled: refrescar,
  });
}

/** «Ya avisé»: marca los `asistenciaIds` que se le pasan y ninguno más, y vuelve a pedir la lista. */
export function useAvisarAsistenciasSinPago() {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const clavePendientes = useClaveDePendientes();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async ({ alumnoId, asistenciaIds }: { alumnoId: string; nombre: string; asistenciaIds: string[] }) => {
      await confirmarSesion();
      return api.avisarAsistenciasSinPago(alumnoId, { asistenciaIds });
    },
    onSettled: (_resultado, _error, { alumnoId }) =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: clavePendientes }),
        cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
      ]),
  });
}
