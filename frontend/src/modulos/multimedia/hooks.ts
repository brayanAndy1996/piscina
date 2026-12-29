import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/**
 * Las claves llevan la academia y la persona de la sesión: las fotos o el consentimiento de otra persona o de otra academia nunca se reutilizan
 * (spec 014, criterios 28 a 30; regla de 003). `todas` cubre todo lo de multimedia de esta sesión.
 */
export function useClavesMultimedia() {
  const usuario = useUsuario();
  const base = ['multimedia', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    delAlumno: (alumnoId: string) => [...base, 'alumno', alumnoId] as const,
    mias: [...base, 'mias'] as const,
    consentimiento: (alumnoId: string) => [...base, 'consentimiento', alumnoId] as const,
  };
}

/** Las fotos de un alumno que la sesión ve (administrador y secretaria: aprobadas y pendientes; entrenador: las aprobadas y las suyas). Siempre se vuelve a pedir al entrar; un 404 no se arregla pidiendo otra vez. */
export function useFotosDelAlumno(alumnoId: string) {
  const claves = useClavesMultimedia();
  return useQuery({
    queryKey: claves.delAlumno(alumnoId),
    queryFn: () => api.obtenerFotosDelAlumno(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** La galería de la propia persona (alumno o apoderado). No lleva ningún id: el alumno sale de la sesión. */
export function useMisFotos() {
  const claves = useClavesMultimedia();
  return useQuery({
    queryKey: claves.mias,
    queryFn: api.obtenerMisFotos,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** El consentimiento de imagen vigente del alumno, para recepción. */
export function useConsentimientoImagen(alumnoId: string) {
  const claves = useClavesMultimedia();
  return useQuery({
    queryKey: claves.consentimiento(alumnoId),
    queryFn: () => api.obtenerConsentimientoImagen(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Vuelve a pedir lo de multimedia de esta sesión: las listas y el consentimiento. */
function useRefrescarMultimedia() {
  const cliente = useQueryClient();
  const claves = useClavesMultimedia();
  return () => cliente.invalidateQueries({ queryKey: claves.todas });
}

/**
 * Sube una foto. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002). No vuelve a pedir la lista en cada foto: lo hace
 * quien sube, al terminar el lote (`SubirFotos`), para que la pantalla no parpadee con cada archivo.
 */
export function useSubirFoto() {
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.subirFoto>[0]) => {
      await confirmarSesion();
      return api.subirFoto(entrada);
    },
  });
}

/** Borra una foto. Pase lo que pase vuelve a pedir las listas: un 404 dice que lo que se veía ya no es lo que hay. */
export function useBorrarFoto() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarMultimedia();
  return useMutation({
    mutationFn: async (id: string) => {
      await confirmarSesion();
      return api.borrarFoto(id);
    },
    onSettled: refrescar,
  });
}

/** Registra la autorización o la revocación del uso de imagen. Las fotos de un alumno que se revoca desaparecen: se vuelve a pedir todo. */
export function useRegistrarConsentimientoImagen() {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarMultimedia();
  return useMutation({
    mutationFn: async (entrada: Parameters<typeof api.registrarConsentimientoImagen>[0]) => {
      await confirmarSesion();
      return api.registrarConsentimientoImagen(entrada);
    },
    onSettled: refrescar,
  });
}

/** Para quien sube un lote: vuelve a pedir lo de multimedia. */
export function useRefrescarFotos() {
  return useRefrescarMultimedia();
}
