import { useMutation, useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/** Las claves llevan la identidad de la sesión: lo de otra persona o de otra academia nunca se reutiliza (spec 012, criterios 23 y 24). */
export function useClavesPanelEntrenador() {
  const usuario = useUsuario();
  const base = ['panel-entrenador', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    horario: [...base, 'horario'] as const,
    miQr: [...base, 'qr'] as const,
    miAsistencia: (mes: string | null) => [...base, 'mi-asistencia', mes ?? 'este'] as const,
    asistenciaDeHoy: [...base, 'asistencia-de-hoy'] as const,
    clasesParticulares: [...base, 'clases-particulares'] as const,
    cierres: [...base, 'cierres'] as const,
    recuperaciones: [...base, 'recuperaciones'] as const,
    propuestas: [...base, 'propuestas'] as const,
    ficha: (alumnoId: string) => [...base, 'ficha', alumnoId] as const,
    asistencia: (alumnoId: string, mes: string) => [...base, 'asistencia', alumnoId, mes] as const,
  };
}

/** Su horario. Siempre se vuelve a pedir al entrar (los alumnos cambian con las renovaciones); no se reintenta. */
export function useMiHorario() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.horario,
    queryFn: api.obtenerMiHorario,
    retry: false,
    refetchOnMount: 'always',
  });
}

/**
 * Su QR (spec 035a, criterio 22 c). No se guarda al salir (`gcTime: 0`): el contenido no queda en la memoria más de lo que se ve. Se vuelve a
 * pedir al entrar y al volver a la ventana, porque recepción puede cambiarlo.
 */
export function useMiQr() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.miQr,
    queryFn: api.obtenerMiQr,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/**
 * Su propia asistencia (035b, criterio 28): `mes` `null` es el mes en curso según la API. Se vuelve a pedir al entrar y al volver a la ventana (una clase
 * recién terminada o una corrección de recepción cambian lo que se ve). Con `activa` en `false` no se pide.
 */
export function useMiAsistencia(mes: string | null, { activa = true }: { activa?: boolean } = {}) {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.miAsistencia(mes),
    queryFn: () => api.obtenerMiAsistencia(mes),
    enabled: activa,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/**
 * Busca alumnos por nombre (041a, criterio 6). Viaja por `POST` y no pasa por la caché de consultas: el texto buscado no queda en la dirección ni en el
 * almacenamiento del navegador. Un resultado de una búsqueda anterior que llega tarde se descarta (la mutación solo atiende a la última).
 */
export function useBuscarMisAlumnos() {
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: Parameters<typeof api.buscarMisAlumnos>[0]) => {
      await confirmarSesion();
      return api.buscarMisAlumnos(datos);
    },
  });
}

/** «Mis propuestas» (041a, criterio 29). Se vuelve a pedir al entrar y al volver a la ventana: recepción las resuelve en otro lugar. */
export function useMisPropuestas() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.propuestas,
    queryFn: api.obtenerMisPropuestas,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** La ficha de un alumno visible. Un 404 (no está en la academia o ya no es alumno) no se arregla pidiendo otra vez. */
export function useFichaDelEntrenador(alumnoId: string) {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.ficha(alumnoId),
    queryFn: () => api.obtenerFichaDelEntrenador(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** La asistencia de sus clases en un mes que dio la API (`mesesDeAsistencia`), no el reloj del navegador. */
export function useAsistenciaDelEntrenador(alumnoId: string, mes: string) {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.asistencia(alumnoId, mes),
    queryFn: () => api.obtenerAsistenciaDelEntrenador(alumnoId, mes),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Sus clases particulares (016b). Se vuelve a pedir al entrar y al volver a la ventana: recepción las cobra y las registra en otro lugar. */
export function useMisClasesParticulares() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.clasesParticulares,
    queryFn: api.obtenerMisClasesParticulares,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** Los cierres que afectan a sus clases y sus recuperaciones (017b). Se vuelve a pedir al entrar y al volver a la ventana: el administrador las asigna en otro lugar. */
export function useMisCierresDelEntrenador() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.cierres,
    queryFn: api.obtenerMisCierres,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** Las recuperaciones agendadas en sus clases (018b). Se vuelve a pedir al entrar y al volver a la ventana: recepción las agenda y las cancela en otro lugar. */
export function useMisRecuperacionesEnMisClases() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.recuperaciones,
    queryFn: api.obtenerMisRecuperacionesEnMisClases,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/**
 * Quién llegó hoy a cada una de sus clases de hoy (025b, criterio 38; P16). Se vuelve a pedir al entrar y al volver a la pestaña: la secretaria registra las
 * asistencias en otro lugar; «Actualizar» la pide cuando se quiere. Es informativa: si falla, las listas se ven como siempre con un aviso.
 */
export function useAsistenciaDeHoy() {
  const claves = useClavesPanelEntrenador();
  return useQuery({
    queryKey: claves.asistenciaDeHoy,
    queryFn: api.obtenerAsistenciaDeHoy,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}
