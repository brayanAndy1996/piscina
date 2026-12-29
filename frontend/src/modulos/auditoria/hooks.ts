import type { RespuestaDatosAnteriores } from '@aquagestion/contratos';
import { useInfiniteQuery, useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDescargaDeArchivo } from '../reportes/hooks';
import { esSinAcceso } from '../reportes/mensajes';
import { useUsuario } from '../sesion/contexto';
import {
  CLAVE_CERRAR_SESION,
  esErrorDeCambioDeSesion,
  useConfirmarSesion,
  useVigilanteDeLaSesion,
} from '../sesion/hooks';
import * as api from './api';
import { type ConsultaDeAuditoria, textoDeLaConsulta } from './consulta';

/** Las claves llevan la identidad de la sesión: lo leído de otra academia o de otra persona nunca se reutiliza. */
function useIdentidad() {
  const usuario = useUsuario();
  return [usuario.academia.nombreCorto, usuario.id] as const;
}

/** Sin copia en memoria al dejar de mirar ni recargas solas: cada lectura es de la base en ese momento. */
const SIN_MEMORIA = {
  retry: false,
  staleTime: 0,
  gcTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export function useOpcionesDeAuditoria() {
  const identidad = useIdentidad();
  return useQuery({ queryKey: ['auditoria', 'opciones', ...identidad], queryFn: api.obtenerOpciones, ...SIN_MEMORIA });
}

/** Lo que se está viendo: los filtros aplicados. `numero` cambia con cada «Ver operaciones», para leer de nuevo aunque los filtros no cambien. */
export interface PedidoDeAuditoria {
  numero: number;
  consulta: ConsultaDeAuditoria;
}

interface Siguiente {
  desde: string;
  hasta: string;
  despuesDe: string;
}

/**
 * La lista por páginas (spec 036, criterio 8). Las siguientes se piden con el rango que aplicó la primera respuesta: si el día o el mes cambia con la pantalla
 * abierta, «Ver más» sigue la misma lista.
 */
export function useListaDeAuditoria(pedido: PedidoDeAuditoria) {
  const identidad = useIdentidad();
  return useInfiniteQuery({
    queryKey: ['auditoria', 'lista', ...identidad, pedido.numero, textoDeLaConsulta(pedido.consulta)],
    queryFn: ({ pageParam }) => api.obtenerAuditoria({ ...pedido.consulta, ...pageParam }),
    initialPageParam: null as Siguiente | null,
    getNextPageParam: (ultima): Siguiente | undefined => {
      const id = ultima.operaciones.at(-1)?.id;
      return ultima.hayMas && id !== undefined
        ? { desde: ultima.desde, hasta: ultima.hasta, despuesDe: id }
        : undefined;
    },
    ...SIN_MEMORIA,
  });
}

export function useDetalleDeAuditoria(id: string | null) {
  const identidad = useIdentidad();
  return useQuery({
    queryKey: ['auditoria', 'detalle', ...identidad, id],
    queryFn: () => api.obtenerDetalle(id as string),
    enabled: id !== null,
    ...SIN_MEMORIA,
  });
}

const nombreDeRespaldoDelExcel = ({ desde, hasta }: ConsultaDeAuditoria) => `auditoria-${desde}-al-${hasta}.xlsx`;

/** «Descargar Excel» (036b, criterio 30), con las reglas de las descargas de los reportes. */
export function useDescargarAuditoria() {
  return useDescargaDeArchivo(api.obtenerExcel, nombreDeRespaldoDelExcel);
}

export type EstadoDeLosAnteriores =
  | { paso: 'sin-pedir' }
  | { paso: 'pidiendo' }
  | { paso: 'visto'; datos: RespuestaDatosAnteriores }
  | { paso: 'error'; error: unknown };

const SIN_PEDIR: EstadoDeLosAnteriores = { paso: 'sin-pedir' };

/**
 * «Ver datos anteriores» (036b, criterios 23, 24 y 30). No es una consulta de TanStack Query a propósito: cada pedido queda registrado, así que solo sale al
 * pulsar el botón (nunca al pintar, al recuperar el foco ni como reintento) y lo recibido vive únicamente en el estado de quien lo muestra, sin caché,
 * historial ni almacenamiento. Desaparece al desmontarse (cerrar el detalle), al cerrar sesión, al perder la sesión y si la sesión pasa a ser de otra persona.
 * Un 401 o un 403 avisa a la pantalla para que no deje nada a la vista.
 */
export function useDatosAnteriores(id: string, alPerderAcceso: (error: unknown) => void) {
  const cliente = useQueryClient();
  const confirmarSesion = useConfirmarSesion();
  const vigilarLaSesion = useVigilanteDeLaSesion();
  const cerrandoLaSesion = useIsMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0;
  const [estado, setEstado] = useState(SIN_PEDIR);
  // Cada vez que se descarta lo pedido cambia el turno: una respuesta de un turno anterior no se guarda.
  const turno = useRef(0);
  const enCurso = useRef(false);
  const dejarDeVigilar = useRef<(() => void) | null>(null);

  const descartar = useCallback(() => {
    turno.current += 1;
    enCurso.current = false;
    dejarDeVigilar.current?.();
    dejarDeVigilar.current = null;
  }, []);
  const olvidar = useCallback(() => {
    descartar();
    setEstado(SIN_PEDIR);
  }, [descartar]);
  useEffect(() => descartar, [descartar]);

  if (cerrandoLaSesion && estado.paso !== 'sin-pedir') setEstado(SIN_PEDIR);

  const pedir = async () => {
    const seEstaCerrando = () => cliente.isMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0;
    // Un doble clic no puede pedirlos dos veces.
    if (enCurso.current || seEstaCerrando()) return;
    descartar();
    enCurso.current = true;
    const mio = turno.current;
    const { sigue, vigilar } = vigilarLaSesion();
    dejarDeVigilar.current = vigilar(olvidar);
    setEstado({ paso: 'pidiendo' });
    try {
      await confirmarSesion();
      if (mio !== turno.current || seEstaCerrando()) return;
      const datos = await api.obtenerDatosAnteriores(id);
      if (mio !== turno.current) return;
      if (!sigue() || seEstaCerrando()) olvidar();
      else setEstado({ paso: 'visto', datos });
    } catch (error) {
      if (mio !== turno.current) return;
      if (esErrorDeCambioDeSesion(error)) olvidar();
      else if (esSinAcceso(error)) {
        olvidar();
        alPerderAcceso(error);
      } else setEstado({ paso: 'error', error });
    } finally {
      if (mio === turno.current) enCurso.current = false;
    }
  };

  return { estado, pedir: () => void pedir() };
}
