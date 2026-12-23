import { type AperturasInscripcion, type Clase, type CrearClasesLote, NIVELES } from '@aquagestion/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/** Las claves llevan la identidad de la sesión: lo de otra academia o de otra persona nunca se reutiliza (criterios 28 de 003 y 29 de 004). */
export function useClavesClases() {
  const usuario = useUsuario();
  return {
    clases: ['clases', usuario.academia.nombreCorto, usuario.id] as const,
    entrenadores: ['entrenadores', usuario.academia.nombreCorto, usuario.id] as const,
    ocupacion: ['ocupacion', usuario.academia.nombreCorto, usuario.id] as const,
    aperturas: ['aperturas-inscripcion', usuario.academia.nombreCorto, usuario.id] as const,
  };
}

const POSICION_NIVEL = new Map<string, number>(NIVELES.map((nivel, posicion) => [nivel, posicion]));

/** El mismo orden que la API: día, hora de inicio, nivel (Básico, Intermedio, Avanzado) y, a igualdad, id (criterio 24). */
export function ordenarClases(clases: readonly Clase[]): Clase[] {
  return [...clases].sort(
    (a, b) =>
      a.diaSemana - b.diaSemana ||
      (a.horaInicio < b.horaInicio ? -1 : a.horaInicio > b.horaInicio ? 1 : 0) ||
      (POSICION_NIVEL.get(a.nivel) ?? 99) - (POSICION_NIVEL.get(b.nivel) ?? 99) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Las clases de la academia. Siempre se vuelve a pedir al entrar a la página; no se reintenta ni se pide al enfocar. */
export function useClases() {
  const claves = useClavesClases();
  return useQuery({
    queryKey: claves.clases,
    queryFn: api.listarClases,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * La ocupación de la semana (038b, criterio 38). Es informativa: si no llega, la grilla muestra solo las clases. Siempre se vuelve a pedir
 * al entrar; no se reintenta ni se pide al enfocar.
 */
export function useOcupacion() {
  const claves = useClavesClases();
  return useQuery({
    queryKey: claves.ocupacion,
    queryFn: api.obtenerOcupacion,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Los entrenadores para elegir en el formulario (DT-4 de 004). */
export function useEntrenadores() {
  const claves = useClavesClases();
  return useQuery({
    queryKey: claves.entrenadores,
    queryFn: api.listarEntrenadores,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Crea o edita una clase. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002). `alGuardar` recibe la
 * respuesta antes de que se actualice la caché y no se espera ninguna otra consulta (criterios 27 y 31 de 003).
 */
function useGuardarClase<Entrada>(escribir: (entrada: Entrada) => Promise<Clase>, alGuardar?: (clase: Clase) => void) {
  const cliente = useQueryClient();
  const claves = useClavesClases();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    onMutate: () => cliente.cancelQueries({ queryKey: claves.clases }),
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return escribir(entrada);
    },
    onSuccess: async (clase) => {
      await cliente.cancelQueries({ queryKey: claves.clases });
      alGuardar?.(clase);
      cliente.setQueryData<Clase[]>(claves.clases, (lista) =>
        lista ? ordenarClases([...lista.filter((otra) => otra.id !== clase.id), clase]) : lista,
      );
      // Un estado o una vigencia nueva cambia quién queda sin entrenador: se vuelve a pedir, sin esperarlo.
      void cliente.invalidateQueries({ queryKey: claves.ocupacion });
      void cliente.invalidateQueries({ queryKey: ['alumnos', 'clases'] });
    },
  });
}

/**
 * Crea una clase por cada día elegido (spec 024). Como `useGuardarClase`, pero con varias clases en la respuesta. Ante un 409 vuelve a
 * pedir la lista sin esperarla: sin clave de idempotencia (DT-3), un reintento tras perder la respuesta da 409 aunque las clases ya
 * existan, y la grilla debe mostrarlas.
 */
export function useCrearClasesEnLote(alGuardar?: (clases: Clase[]) => void) {
  const cliente = useQueryClient();
  const claves = useClavesClases();
  const confirmarSesion = useConfirmarSesion();
  // Guarda síncrona contra el doble envío: `isPending` es el del render anterior y no ve un segundo envío del mismo ciclo.
  const enCurso = useRef(false);
  const mutacion = useMutation({
    onMutate: () => cliente.cancelQueries({ queryKey: claves.clases }),
    mutationFn: async (entrada: CrearClasesLote) => {
      await confirmarSesion();
      return api.crearClasesEnLote(entrada);
    },
    onSuccess: async (nuevas) => {
      await cliente.cancelQueries({ queryKey: claves.clases });
      alGuardar?.(nuevas);
      cliente.setQueryData<Clase[]>(claves.clases, (lista) => {
        if (!lista) return lista;
        const ids = new Set(nuevas.map((clase) => clase.id));
        return ordenarClases([...lista.filter((otra) => !ids.has(otra.id)), ...nuevas]);
      });
      void cliente.invalidateQueries({ queryKey: claves.ocupacion });
      void cliente.invalidateQueries({ queryKey: ['alumnos', 'clases'] });
    },
    onError: (error) => {
      if (esErrorDeApi(error, 409)) {
        void cliente.invalidateQueries({ queryKey: claves.clases });
        void cliente.invalidateQueries({ queryKey: claves.ocupacion });
      }
    },
  });
  const { mutate } = mutacion;
  const enviar = useCallback<typeof mutate>(
    (entrada, opciones) => {
      if (enCurso.current) return;
      enCurso.current = true;
      mutate(entrada, {
        ...opciones,
        onSettled: (...argumentos) => {
          enCurso.current = false;
          opciones?.onSettled?.(...argumentos);
        },
      });
    },
    [mutate],
  );
  return { ...mutacion, mutate: enviar };
}

export function useActualizarClase(alGuardar?: (clase: Clase) => void) {
  return useGuardarClase(api.actualizarClase, alGuardar);
}

/** Las aperturas anticipadas de M+1 y M+2 (031b). Siempre se vuelven a pedir al entrar; no se reintenta ni se pide al enfocar. */
export function useAperturas() {
  const claves = useClavesClases();
  return useQuery({
    queryKey: claves.aperturas,
    queryFn: api.obtenerAperturas,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Programa o quita la apertura de un mes. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002). La respuesta
 * es el `GET` completo: reemplaza la caché. Ante un 409 (el mes dejó de ser M+1 o M+2) vuelve a pedir la lista sin esperarla.
 */
export function useProgramarApertura() {
  const cliente = useQueryClient();
  const claves = useClavesClases();
  const confirmarSesion = useConfirmarSesion();
  // Guarda síncrona contra el doble clic: `isPending` es el del render anterior y no ve un segundo envío del mismo ciclo.
  const enCurso = useRef(false);
  const mutacion = useMutation({
    mutationFn: async (entrada: { mes: string; abreEl: string | null }) => {
      await confirmarSesion();
      return api.programarApertura(entrada);
    },
    onSuccess: async (aperturas) => {
      await cliente.cancelQueries({ queryKey: claves.aperturas });
      cliente.setQueryData<AperturasInscripcion>(claves.aperturas, aperturas);
    },
    onError: (error) => {
      if (esErrorDeApi(error, 409)) void cliente.invalidateQueries({ queryKey: claves.aperturas });
    },
  });
  const { mutate } = mutacion;
  const enviar = useCallback<typeof mutate>(
    (entrada, opciones) => {
      if (enCurso.current) return;
      enCurso.current = true;
      mutate(entrada, {
        ...opciones,
        onSettled: (...argumentos) => {
          enCurso.current = false;
          opciones?.onSettled?.(...argumentos);
        },
      });
    },
    [mutate],
  );
  return { ...mutacion, mutate: enviar };
}
