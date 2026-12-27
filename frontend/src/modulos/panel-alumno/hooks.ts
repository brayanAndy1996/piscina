import { useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import * as api from './api';

/** Las claves llevan la identidad de la sesión: lo de otra persona o de otra academia nunca se reutiliza (spec 011, criterio 18). */
export function useClavesMiPanel() {
  const usuario = useUsuario();
  const base = ['mi-panel', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    resumen: [...base, 'resumen'] as const,
    asistencia: (mes: string) => [...base, 'asistencia', mes] as const,
    cierres: [...base, 'cierres'] as const,
    recuperables: [...base, 'clases-recuperables'] as const,
    recuperaciones: [...base, 'recuperaciones-agendadas'] as const,
    porProgramar: [...base, 'clases-por-programar'] as const,
  };
}

/** El resumen del panel. Siempre se vuelve a pedir al entrar; no se reintenta (un 404 no se arregla pidiendo otra vez). */
export function useMiPanel() {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.resumen,
    queryFn: api.obtenerMiPanel,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** La asistencia de un mes de la propia persona. El mes lo eligió ella de la lista que dio la API (no del reloj del navegador, DT-7). */
export function useMiAsistencia(mes: string) {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.asistencia(mes),
    queryFn: () => api.obtenerMiAsistencia(mes),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Los cierres y las recuperaciones de sus clases (017b). Siempre se vuelve a pedir al entrar: el administrador asigna recuperaciones en cualquier momento. */
export function useMisCierres() {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.cierres,
    queryFn: api.obtenerMisCierres,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Las clases recuperables del alumno (018a). Siempre se vuelve a pedir al entrar: el administrador o la secretaria las pasan en cualquier momento y vencen con el día. */
export function useMisRecuperables() {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.recuperables,
    queryFn: api.obtenerMisRecuperables,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Las recuperaciones agendadas del alumno (018b). Siempre se vuelve a pedir al entrar: recepción las agenda y las cancela en otro lugar, y su estado cambia con la hora. */
export function useMisRecuperaciones() {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.recuperaciones,
    queryFn: api.obtenerMisRecuperaciones,
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Las clases del mes que aún no programó (045b). Se vuelve a pedir al entrar: recepción las programa en otro lugar. */
export function useMisClasesPorProgramar() {
  const claves = useClavesMiPanel();
  return useQuery({
    queryKey: claves.porProgramar,
    queryFn: api.obtenerMisClasesPorProgramar,
    retry: false,
    refetchOnMount: 'always',
  });
}
