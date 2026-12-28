import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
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
