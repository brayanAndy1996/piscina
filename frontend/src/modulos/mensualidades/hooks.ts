import type {
  CambiarHorario,
  ConsultaListadoMensualidades,
  CotizarRenovacion,
  DatosRenovacionComprobante,
  LiberarMeses,
  RenovarEnEfectivo,
} from '@aquagestion/contratos';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClavesAsistenciaDelMes } from '../asistencia/hooks';
import { useClavesCaja } from '../caja/hooks';
import { useClavesCarnet } from '../carnet/hooks';
import { useClavesClases } from '../clases/hooks';
import { useClavesConsumoDeAlumnos } from '../limite-alumnos/hooks';
import { useClavesPagos } from '../pagos/hooks';
import { useClavesClasesExtra } from '../recuperables/claves';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';
import { claveDeHorario } from '../horario/horario';

/** Las claves llevan la identidad de la sesión: lo de otra academia o de otra persona nunca se reutiliza (criterio 20). */
export function useClavesMensualidades() {
  const usuario = useUsuario();
  const base = ['mensualidades', usuario.academia.nombreCorto, usuario.id] as const;
  return {
    todas: base,
    de: (alumnoId: string) => [...base, alumnoId] as const,
    /** Todos los listados de `/panel/mensualidades` y los estados de las fichas: cambian con una renovación. */
    listados: [...base, 'listado'] as const,
    listado: (filtro: ConsultaListadoMensualidades) =>
      [
        ...base,
        'listado',
        filtro.mes ?? null,
        filtro.estado ?? null,
        filtro.planId ?? null,
        filtro.nivel ?? null,
        filtro.claseId ?? null,
      ] as const,
    estadoDe: (alumnoId: string) => [...base, alumnoId, 'estado'] as const,
    horarioDe: (alumnoId: string) => [...base, alumnoId, 'horario'] as const,
    oferta: (alumnoId: string, mes: string | null, meses: number) => [...base, alumnoId, 'oferta', mes, meses] as const,
    cotizacion: (alumnoId: string, datos: CotizarRenovacion) =>
      [
        ...base,
        alumnoId,
        'cotizacion',
        datos.mes,
        datos.meses,
        datos.planId,
        datos.horario.map(claveDeHorario).sort(),
      ] as const,
  };
}

/** La oferta de renovación de un alumno (criterio 2). Siempre se vuelve a pedir al entrar (los cupos cambian); no se reintenta. */
export function useOfertaRenovacion(alumnoId: string, mes: string | null, meses = 1) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: claves.oferta(alumnoId, mes, meses),
    queryFn: () => api.obtenerOferta(alumnoId, mes ?? undefined, meses),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** La cotización de lo elegido (criterio 5). Solo se pide con una selección completa; nunca se reutiliza una vieja. */
export function useCotizacionDeRenovacion(alumnoId: string, datos: CotizarRenovacion | null) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: datos ? claves.cotizacion(alumnoId, datos) : [...claves.de(alumnoId), 'cotizacion', null],
    queryFn: () => (datos ? api.cotizarRenovacion(alumnoId, datos) : Promise.reject(new Error('Sin selección.'))),
    enabled: datos !== null,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * El listado de mensualidades (criterio 25). Se vuelve a pedir al entrar y no se reintenta; mientras llega el de otro filtro se sigue viendo el
 * anterior (`isPlaceholderData`), que la página marca como «Actualizando».
 */
export function useListadoMensualidades(filtro: ConsultaListadoMensualidades) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: claves.listado(filtro),
    queryFn: () => api.listarMensualidades(filtro),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * «Por empezar» y «Por reactivar» (043a, criterio 19). La clave cuelga de los listados: renovar, liberar meses o reactivar la vuelven a pedir. Solo se
 * pide cuando `activa` (el mes en curso).
 */
export function useMensualidadesAparte(activa: boolean) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: [...claves.listados, 'aparte'],
    queryFn: api.obtenerMensualidadesAparte,
    enabled: activa,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * El estado de la mensualidad de un alumno para su ficha (criterio 31): `GET /api/mensualidades?alumnoId=…` del mes en curso. La respuesta trae
 * como mucho su fila; una lista vacía significa que no tiene mensualidad pagada ni por verificar en el mes ni en el anterior. `activo` es `false`
 * para un alumno inactivo, que el listado nunca trae.
 */
export function useEstadoDeMensualidadDelAlumno(alumnoId: string, activo: boolean) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: claves.estadoDe(alumnoId),
    queryFn: async () => {
      const listado = await api.listarMensualidades({ alumnoId });
      return { fila: listado.alumnos.find((alumno) => alumno.alumnoId === alumnoId) ?? null };
    },
    enabled: activo,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Lo que cambia con una renovación: la oferta y la sección, el carnet (su matrícula), la asistencia del mes, la ocupación de las clases, la
 * caja (el efectivo entra), la bandeja de pagos (un comprobante queda por verificar) y el consumo del límite de alumnos (se renueva desde la
 * lista de alumnos, que lo muestra). Se vuelve a pedir pase lo que pase: un 409 significa que lo que se veía ya no es lo que hay.
 */
function useRefrescarTrasRenovar(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const clavesCarnet = useClavesCarnet();
  const clavesAsistencia = useClavesAsistenciaDelMes();
  const clavesClases = useClavesClases();
  const clavesCaja = useClavesCaja();
  const clavesPagos = useClavesPagos();
  const clavesExtras = useClavesClasesExtra();
  const clavesConsumo = useClavesConsumoDeAlumnos();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: clavesConsumo.actual }),
      cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
      cliente.invalidateQueries({ queryKey: claves.listados }),
      cliente.invalidateQueries({ queryKey: clavesCarnet.de(alumnoId) }),
      cliente.invalidateQueries({ queryKey: clavesAsistencia.de(alumnoId) }),
      cliente.invalidateQueries({ queryKey: clavesClases.ocupacion }),
      cliente.invalidateQueries({ queryKey: clavesCaja.actual }),
      cliente.invalidateQueries({ queryKey: clavesCaja.historialTodos }),
      cliente.invalidateQueries({ queryKey: clavesCaja.detalleTodos }),
      cliente.invalidateQueries({ queryKey: clavesPagos.pendientes }),
      cliente.invalidateQueries({ queryKey: clavesExtras.de(alumnoId) }),
    ]);
}

/**
 * Renueva en efectivo (criterio 6). Antes confirma que la sesión sigue siendo la de la página. La clave de idempotencia la pone quien llama
 * y no cambia entre intentos: un doble clic o un reintento no cobra dos veces (criterio 12).
 */
export function useRenovarEnEfectivo(alumnoId: string) {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarTrasRenovar(alumnoId);
  return useMutation({
    mutationFn: async (datos: RenovarEnEfectivo) => {
      await confirmarSesion();
      return api.renovarEnEfectivo(alumnoId, datos);
    },
    onSettled: refrescar,
  });
}

/** Renueva con el comprobante de Yape o transferencia (criterio 7): queda en verificación. Misma clave estable que el efectivo. */
export function useRenovarConComprobante(alumnoId: string) {
  const confirmarSesion = useConfirmarSesion();
  const refrescar = useRefrescarTrasRenovar(alumnoId);
  return useMutation({
    mutationFn: async ({ datos, archivo }: { datos: DatosRenovacionComprobante; archivo: File }) => {
      await confirmarSesion();
      return api.subirComprobanteDeRenovacion(alumnoId, datos, archivo);
    },
    onSettled: refrescar,
  });
}

/** Las matrículas de un alumno cuyo horario se puede cambiar (010c, criterio 46). Siempre se vuelve a pedir al entrar: los cupos cambian. */
export function useHorarioDelAlumno(alumnoId: string) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: claves.horarioDe(alumnoId),
    queryFn: () => api.obtenerHorario(alumnoId),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Cambia el horario de una matrícula (010c, criterio 35). Antes confirma que la sesión sigue siendo la de la página. Pase lo que pase vuelve a
 * pedir lo que cambia: el horario y los cupos, la oferta y el estado de la ficha, los listados, el carnet, la asistencia del mes y la ocupación de las
 * clases (un 409 significa que lo que se veía ya no es lo que hay). El dinero y la caja no cambian.
 */
export function useCambiarHorario(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const clavesCarnet = useClavesCarnet();
  const clavesAsistencia = useClavesAsistenciaDelMes();
  const clavesClases = useClavesClases();
  const clavesExtras = useClavesClasesExtra();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async ({ matriculaId, datos }: { matriculaId: string; datos: CambiarHorario }) => {
      await confirmarSesion();
      return api.cambiarHorario(matriculaId, datos);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: claves.listados }),
        cliente.invalidateQueries({ queryKey: clavesCarnet.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: clavesAsistencia.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: clavesClases.ocupacion }),
        cliente.invalidateQueries({ queryKey: clavesExtras.de(alumnoId) }),
      ]),
  });
}

/**
 * «Liberar meses» (039, criterio 45). Antes confirma que la sesión sigue siendo la de la página. Pase lo que pase vuelve a pedir lo que cambia:
 * la oferta, el horario, el estado y los listados, el carnet y la ocupación de las clases. El dinero y la caja no cambian.
 */
export function useLiberarMeses(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const clavesCarnet = useClavesCarnet();
  const clavesClases = useClavesClases();
  const clavesExtras = useClavesClasesExtra();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: LiberarMeses) => {
      await confirmarSesion();
      return api.liberarMeses(alumnoId, datos);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: claves.listados }),
        cliente.invalidateQueries({ queryKey: clavesCarnet.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: clavesClases.ocupacion }),
        cliente.invalidateQueries({ queryKey: clavesExtras.de(alumnoId) }),
      ]),
  });
}
