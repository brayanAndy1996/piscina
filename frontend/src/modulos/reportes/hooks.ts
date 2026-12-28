import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { DescargaCanceladaError, iniciarDescarga } from '../../lib/descargas-en-curso';
import { entregarArchivo } from '../caja/descarga';
import { useUsuario } from '../sesion/contexto';
import { CLAVE_CERRAR_SESION, useConfirmarSesion, useVigilanteDeLaSesion } from '../sesion/hooks';
import * as api from './api';
import { textoDeLaConsulta } from './consulta';

/** Las claves llevan la identidad de la sesión: las cifras de otra academia o de otra persona nunca se reutilizan (criterio 5). */
function useIdentidad() {
  const usuario = useUsuario();
  return [usuario.academia.nombreCorto, usuario.id] as const;
}

/** Lo que cada alcance puede elegir en los filtros. Se pide al entrar y no se reintenta. */
export function useOpcionesDeReportes() {
  const identidad = useIdentidad();
  return useQuery({
    queryKey: ['reportes', 'opciones', ...identidad],
    queryFn: api.obtenerOpciones,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Lo que cada alcance puede elegir en los filtros de los reportes de asistencia y operación (034, criterio 34). Se pide al entrar y no se reintenta. */
export function useOpcionesDeAsistencia() {
  const identidad = useIdentidad();
  return useQuery({
    queryKey: ['reportes', 'opciones-asistencia', ...identidad],
    queryFn: api.obtenerOpcionesDeAsistencia,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/**
 * Un reporte con sus filtros. Solo se pide cuando hay un pedido (al pulsar «Ver reporte», no al escribir). Sin copia en la memoria al dejar de
 * mirarlo (`gcTime: 0`): una cifra que ya no se ve no se reutiliza, y cada «Ver reporte» lee la base de nuevo.
 */
export function useReporte(pedido: api.PedidoDeReporte | null) {
  const identidad = useIdentidad();
  return useQuery({
    queryKey: ['reportes', 'reporte', ...identidad, pedido?.reporte ?? null, textoDeLaConsulta(pedido?.consulta ?? {})],
    queryFn: () => api.obtenerReporte(pedido as api.PedidoDeReporte),
    enabled: pedido !== null,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

interface DescargaEnCamino<P> {
  pedido: P;
  controlador: AbortController;
  sigue: () => boolean;
  soltar: () => void;
}

/** Cómo se pide un archivo: con la señal que cancela la petición. */
export type ObtenerArchivo<P> = (pedido: P, senal: AbortSignal) => Promise<{ contenido: Blob; nombre: string | null }>;

/**
 * La descarga de un archivo que arma la API, como la del PDF del cierre (006b, criterio 54): antes confirma que la sesión sigue siendo la de la página, pide el
 * archivo con la misma cookie y se lo entrega al navegador con el nombre que manda la API (o, si no manda uno, con `nombreDeRespaldo`). Una descarga a la vez
 * desde la pantalla; se cancela si la persona pulsa «Cerrar sesión», si la sesión se pierde o cambia de identidad o si la página se desmonta, y entonces no
 * entrega nada ni dice nada (`DescargaCanceladaError`). El archivo nunca se guarda en el almacenamiento local. La usan los reportes y la auditoría.
 */
export function useDescargaDeArchivo<P>(obtener: ObtenerArchivo<P>, nombreDeRespaldo: (pedido: P) => string) {
  const cliente = useQueryClient();
  const confirmarSesion = useConfirmarSesion();
  const vigilarLaSesion = useVigilanteDeLaSesion();
  const propias = useRef(new Map<AbortController, () => void>());
  useEffect(() => {
    const descargas = propias.current;
    return () => {
      for (const [controlador, soltar] of descargas) {
        controlador.abort();
        soltar();
      }
      descargas.clear();
    };
  }, []);
  const seEstaCerrandoLaSesion = useCallback(
    () => cliente.isMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0,
    [cliente],
  );
  // Una descarga a la vez: se marca en el mismo paso del clic, antes de que el botón se pinte desactivado.
  const enCurso = useRef(false);
  const mutacion = useMutation({
    mutationFn: async ({ pedido, controlador, sigue, soltar }: DescargaEnCamino<P>) => {
      const cancelada = () => {
        if (seEstaCerrandoLaSesion()) controlador.abort();
        return controlador.signal.aborted;
      };
      try {
        if (cancelada()) throw new DescargaCanceladaError();
        await confirmarSesion();
        if (cancelada()) throw new DescargaCanceladaError();
        const { contenido, nombre } = await obtener(pedido, controlador.signal);
        // Comprobación final: la respuesta ya llegó, pero ya no corresponde si se canceló, si se cierra la sesión o si la identidad cambió.
        if (cancelada() || !sigue()) throw new DescargaCanceladaError();
        entregarArchivo(contenido, nombre ?? nombreDeRespaldo(pedido));
      } catch (error) {
        if (controlador.signal.aborted || error instanceof DescargaCanceladaError) throw new DescargaCanceladaError();
        throw error;
      } finally {
        soltar();
        propias.current.delete(controlador);
        enCurso.current = false;
      }
    },
  });
  const { mutate, reset } = mutacion;
  const descargar = useCallback(
    (pedido: P) => {
      if (seEstaCerrandoLaSesion()) return;
      if (enCurso.current) return;
      enCurso.current = true;
      const { sigue, vigilar } = vigilarLaSesion();
      const { controlador, terminar } = iniciarDescarga();
      const dejarDeVigilar = vigilar(() => controlador.abort());
      const soltar = () => {
        dejarDeVigilar();
        terminar();
      };
      propias.current.set(controlador, soltar);
      mutate({ pedido, controlador, sigue, soltar });
    },
    [mutate, vigilarLaSesion, seEstaCerrandoLaSesion],
  );
  const cerrandoLaSesion = useIsMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0;
  // Volver a ver un reporte limpia el resultado de la última descarga, pero no el de una que sigue en camino (puede tardar, 044): si se soltara, los
  // botones parecerían libres sin estarlo y un 401 o un 403 de esa descarga ya no vaciaría la pantalla.
  const reiniciar = useCallback(() => {
    if (!enCurso.current) reset();
  }, [reset]);
  return {
    descargar,
    reiniciar,
    cerrandoLaSesion,
    isPending: mutacion.isPending,
    isError: mutacion.isError,
    error: mutacion.error,
    /** Lo que se está descargando (o se descargó por última vez). */
    pedido: mutacion.variables?.pedido,
  };
}

interface DescargaDeReporte {
  pedido: api.PedidoDeReporte;
  formato: api.FormatoDeArchivo;
}

const obtenerArchivoDeReporte: ObtenerArchivo<DescargaDeReporte> = ({ pedido, formato }, senal) =>
  api.obtenerArchivoDelReporte(pedido, formato, senal);

const nombreDeRespaldoDeReporte = ({ pedido, formato }: DescargaDeReporte) => api.nombreDeRespaldo(pedido, formato);

/** Descarga el Excel o el PDF de un reporte (criterio 43), con las reglas de `useDescargaDeArchivo`. */
export function useDescargarReporte() {
  const { descargar, pedido, ...descarga } = useDescargaDeArchivo(obtenerArchivoDeReporte, nombreDeRespaldoDeReporte);
  return {
    ...descarga,
    descargar: useCallback(
      (reporte: api.PedidoDeReporte, formato: api.FormatoDeArchivo) => descargar({ pedido: reporte, formato }),
      [descargar],
    ),
    /** El reporte y los filtros de lo que se está descargando (o se descargó por última vez). */
    pedido: pedido?.pedido,
    /** Lo que se está descargando (o se descargó por última vez): el botón que se pulsó dice «Preparando el archivo…». */
    formato: pedido?.formato,
  };
}
