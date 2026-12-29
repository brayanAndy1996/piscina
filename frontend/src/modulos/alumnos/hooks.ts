import type {
  CambiarNivel,
  ConsultaListaAlumnosEntrada,
  EditarDatosAlumnoEntrada,
  NivelNatacion,
} from '@aquagestion/contratos';
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as apiCarnet from '../carnet/api';
import * as apiFicha from './api';
import { useClavesCarnet } from '../carnet/hooks';
import { useClavesAsistenciaDelMes } from '../asistencia/hooks';
import { useClavesClases } from '../clases/hooks';
import { useClavesEvaluaciones } from '../evaluaciones/hooks';
import { useClavesMensualidades } from '../mensualidades/hooks';
import { useClavesClasesExtra } from '../recuperables/claves';

/** La clave de la mutación de regenerar el QR: quien mira sus fallas (la lista de alumnos) las separa de las de otras mutaciones. */
export const CLAVE_REGENERAR_QR = ['carnet', 'regenerar-qr'] as const;

/**
 * Regenera el QR de un alumno (HU-13, criterio 13). Antes confirma que la sesión sigue siendo la de la página. Con el 200 deja el carnet nuevo
 * en la caché (el QR anterior ya no sirve y no debe verse), y de todos modos vuelve a pedirlo al terminar.
 */
export function useRegenerarQr() {
  const cliente = useQueryClient();
  const claves = useClavesCarnet();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationKey: CLAVE_REGENERAR_QR,
    mutationFn: async (entrada: Parameters<typeof apiCarnet.regenerarQr>[0]) => {
      await confirmarSesion();
      return apiCarnet.regenerarQr(entrada);
    },
    onSuccess: (carnet, { alumnoId }) => {
      cliente.setQueryData(claves.de(alumnoId), carnet);
    },
    onSettled: (_datos, _error, { alumnoId }) => cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
  });
}

/**
 * Busca alumnos por DNI o nombre (criterio 16). Es una consulta que viaja por `POST` para que el texto no vaya en la dirección; no escribe
 * nada, por eso no pasa por la caché de consultas: el DNI buscado no se guarda en ninguna parte. Un resultado de una búsqueda anterior que
 * llega tarde se descarta (la mutación solo atiende a la última).
 */
export function useBuscarAlumnos() {
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: Parameters<typeof apiCarnet.buscarAlumnos>[0]) => {
      await confirmarSesion();
      return apiCarnet.buscarAlumnos(datos);
    },
  });
}

/** La ficha de recepción de un alumno (spec 012, criterio 26). La clave lleva la identidad de la sesión: la ficha de otra persona o academia nunca se reutiliza. */
export function useFichaDelPersonal(alumnoId: string) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['ficha-del-personal', usuario.academia.nombreCorto, usuario.id, alumnoId] as const,
    queryFn: () => apiFicha.obtenerFichaDelPersonal(alumnoId),
    retry: false,
    refetchOnMount: 'always',
  });
}

/** Las claves de la lista de alumnos llevan la identidad de la sesión: la lista de otra academia o de otra persona nunca se reutiliza (criterio 17). */
export function useClavesListaAlumnos() {
  const usuario = useUsuario();
  const nombreCorto = usuario.academia.nombreCorto;
  const usuarioId = usuario.id;
  return useMemo(() => {
    const base = ['alumnos', 'lista', nombreCorto, usuarioId] as const;
    return { todas: base, de: (consulta: ConsultaListaAlumnosEntrada) => [...base, consulta] as const };
  }, [nombreCorto, usuarioId]);
}

/**
 * Una página de la lista de alumnos (criterios 15 a 17). Siempre se vuelve a pedir al entrar; no se reintenta (un 400 o un 403 no se arreglan
 * pidiendo otra vez). Mientras llega la página de otros filtros se sigue viendo la anterior (`isPlaceholderData`). El texto buscado está en la clave
 * de la consulta, que solo vive en la memoria de la página: nunca en la dirección ni en el almacenamiento del navegador.
 */
export function useListaAlumnos(consulta: ConsultaListaAlumnosEntrada) {
  const claves = useClavesListaAlumnos();
  return useQuery({
    queryKey: claves.de(consulta),
    queryFn: () => apiFicha.listarAlumnos(consulta),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Las clases activas con su conteo de personas (025b, criterio 29), para el filtro «Clase» y «Ver alumnos (N)». Es informativa: si no llega, el filtro
 * queda con «Todas» y el enlace sin número. La clave lleva la identidad de la sesión; siempre se vuelve a pedir al entrar y no se reintenta.
 */
export function useClasesDeLaLista() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['alumnos', 'clases', usuario.academia.nombreCorto, usuario.id] as const,
    queryFn: apiFicha.listarClasesDeLaLista,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Las opciones del cambio de nivel (lote 029, criterio 2.1): las matrículas que se pueden cambiar con las clases del nivel nuevo y sus cupos. Se pide al elegir el nivel
 * (`nivel` `null` = todavía no hay nada que pedir) y siempre se vuelve a pedir al entrar: los cupos cambian. La clave cuelga de las de la mensualidad del alumno, así que
 * cualquier cambio de horario o renovación la invalida.
 */
export function useOpcionesCambioDeNivel(alumnoId: string, nivel: NivelNatacion | null) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: [...claves.de(alumnoId), 'cambio-de-nivel', nivel] as const,
    queryFn: () => apiFicha.obtenerOpcionesCambioDeNivel(alumnoId, nivel as NivelNatacion),
    enabled: nivel !== null,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Cambia el nivel de un alumno, con las clases de una matrícula si se quiere (lote 029, criterio 2.2). Antes confirma que la sesión sigue siendo la de la página. Pase lo
 * que pase vuelve a pedir lo que cambia: la ficha, el carnet, la lista de alumnos, la mensualidad y el horario con los cupos, las evaluaciones y la bandeja de cambios de
 * nivel, la asistencia del mes y la ocupación de las clases (un 409 significa que lo que se veía ya no es lo que hay).
 */
export function useCambiarNivel(alumnoId: string, { refrescarLista = true }: { refrescarLista?: boolean } = {}) {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const clavesMensualidades = useClavesMensualidades();
  const clavesCarnet = useClavesCarnet();
  const clavesLista = useClavesListaAlumnos();
  const clavesAsistencia = useClavesAsistenciaDelMes();
  const clavesClases = useClavesClases();
  const clavesEvaluaciones = useClavesEvaluaciones();
  const clavesExtras = useClavesClasesExtra();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: CambiarNivel) => {
      await confirmarSesion();
      return apiFicha.cambiarNivel(alumnoId, datos);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({
          queryKey: ['ficha-del-personal', usuario.academia.nombreCorto, usuario.id, alumnoId],
        }),
        cliente.invalidateQueries({ queryKey: clavesMensualidades.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: clavesMensualidades.listados }),
        cliente.invalidateQueries({ queryKey: clavesCarnet.de(alumnoId) }),
        ...(refrescarLista ? [cliente.invalidateQueries({ queryKey: clavesLista.todas })] : []),
        cliente.invalidateQueries({ queryKey: clavesAsistencia.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: clavesClases.ocupacion }),
        cliente.invalidateQueries({ queryKey: clavesEvaluaciones.todas }),
        cliente.invalidateQueries({ queryKey: clavesExtras.de(alumnoId) }),
      ]),
  });
}

/**
 * Los datos editables de un alumno (spec 042, criterio 5). Se piden al abrir la página y solo se vuelven a pedir si la persona lo pide: el
 * formulario no debe cambiar mientras se escribe. No se conservan al salir (son datos de salud y de menores).
 */
export function useDatosDelAlumno(alumnoId: string) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['datos-del-alumno', usuario.academia.nombreCorto, usuario.id, alumnoId] as const,
    queryFn: () => apiFicha.obtenerDatosDelAlumno(alumnoId),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Lo que no cambia con los datos de un alumno: la sesión y lo de la academia. */
const NO_DEPENDEN_DEL_ALUMNO: readonly unknown[] = ['sesion', 'mi-academia', 'configuracion', 'datos-del-alumno'];

/**
 * Guarda los datos (spec 042). Antes confirma que la sesión sigue siendo la de la página. Al guardar descarta lo que había en memoria (ficha,
 * carnet, lista, mensualidades, solicitudes, pagos, reportes…): todo muestra los datos nuevos y nada enseña los de antes mientras llegan. También
 * cuando la API responde que no cambió nada: es lo que dice al repetir un guardado cuya respuesta se perdió.
 */
export function useEditarDatosDelAlumno(alumnoId: string) {
  const cliente = useQueryClient();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    gcTime: 0,
    mutationFn: async (datos: EditarDatosAlumnoEntrada) => {
      await confirmarSesion();
      return apiFicha.editarDatosDelAlumno(alumnoId, datos);
    },
    onSuccess: () => {
      cliente.removeQueries({ predicate: (consulta) => !NO_DEPENDEN_DEL_ALUMNO.includes(consulta.queryKey[0]) });
    },
  });
}

/** Lo que la ficha avisa después de guardar (spec 042, criterio 32). Vive solo en la memoria de la página: ni en la dirección ni en el navegador. */
export interface AvisoDeDatos {
  /** El DNI nuevo, si cambió. */
  dni: string | null;
  /** Todavía tenía pendiente cambiar su contraseña inicial al abrir la página y cambió el DNI. */
  claveInicial: boolean;
  /** Cambió algo que se imprime en el carnet. */
  carnet: boolean;
}

function useClaveDelAviso(alumnoId: string) {
  const usuario = useUsuario();
  return useMemo(
    () => ['aviso-de-datos', usuario.academia.nombreCorto, usuario.id, alumnoId] as const,
    [usuario.academia.nombreCorto, usuario.id, alumnoId],
  );
}

/** Deja el aviso para la ficha. */
export function useDejarAvisoDeDatos(alumnoId: string) {
  const cliente = useQueryClient();
  const clave = useClaveDelAviso(alumnoId);
  return (aviso: AvisoDeDatos) => cliente.setQueryData(clave, aviso);
}

/** El aviso que dejó la página de edición, una sola vez: al volver a entrar a la ficha ya no está. */
export function useAvisoDeDatos(alumnoId: string): AvisoDeDatos | null {
  const cliente = useQueryClient();
  const clave = useClaveDelAviso(alumnoId);
  const [aviso] = useState(() => cliente.getQueryData<AvisoDeDatos>(clave) ?? null);
  useEffect(() => {
    cliente.removeQueries({ queryKey: clave, exact: true });
  }, [cliente, clave]);
  return aviso;
}
