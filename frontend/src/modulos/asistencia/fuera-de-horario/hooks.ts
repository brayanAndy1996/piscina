import type { AutorizarAsistencia } from '@aquagestion/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUsuario } from '../../sesion/contexto';
import { useConfirmarSesion } from '../../sesion/hooks';
import { useClavesAsistenciaDelMes } from '../hooks';
import * as api from './api';

/**
 * Las clases en curso para autorizar a un alumno (criterio 20). Solo se piden con el diálogo abierto y no se guardan (`gcTime: 0`): los cupos
 * cambian de un minuto a otro y la foto de la lista no debe sobrevivir al diálogo. La clave lleva la identidad de la sesión.
 */
export function useClasesParaAutorizar(alumnoId: string, abierto: boolean) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['asistencia-fuera-de-horario', usuario.academia.nombreCorto, usuario.id, alumnoId],
    queryFn: () => api.obtenerClasesParaAutorizar(alumnoId),
    enabled: abierto,
    gcTime: 0,
    retry: false,
  });
}

/**
 * Autoriza la asistencia (criterio 2). Antes confirma que la sesión sigue siendo la de la página. Con éxito vuelve a pedir la asistencia de ese
 * alumno, como el registro posterior. No guarda nada en la caché de mutaciones (`gcTime: 0`).
 */
export function useAutorizarAsistencia() {
  const cliente = useQueryClient();
  const claves = useClavesAsistenciaDelMes();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: AutorizarAsistencia) => {
      await confirmarSesion();
      return api.autorizarAsistencia(datos);
    },
    onSuccess: (salida) => {
      if (salida.tipo === 'REGISTRADA') {
        void cliente.invalidateQueries({ queryKey: claves.de(salida.resultado.alumno.id) });
      }
    },
  });
}
