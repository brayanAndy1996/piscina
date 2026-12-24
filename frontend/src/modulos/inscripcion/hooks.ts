import { useMutation, useQuery } from '@tanstack/react-query';
import { puede } from '@aquagestion/contratos';
import { useIdDeVisita } from '../../lib/visita';
import { useSesionAcademia } from '../sesion/hooks';
import * as api from './api';

/**
 * ¿Hay una sesión de recepción (`ADMIN` o `SECRETARIA`) de esta academia? Es la señal de la spec 007a (criterio 34): con ella se ofrece ir a cobrar y,
 * desde la 038b, «Horas distintas por día» (criterio 25). La API la comprueba con la cookie: aquí solo decide qué se muestra.
 */
export function useEsRecepcion(nombreCorto: string): boolean {
  const usuario = useSesionAcademia().data?.usuario;
  return (
    usuario !== undefined &&
    usuario.academia.nombreCorto === nombreCorto &&
    !usuario.debeCambiarClave &&
    puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO')
  );
}

/**
 * Los meses para los que se puede inscribir hoy (010d, criterio 1). Cambian con el día y con la configuración: no se guardan entre visitas
 * (la clave lleva el identificador de la visita).
 */
export function useMesesInscripcion(nombreCorto: string) {
  const visita = useIdDeVisita();
  return useQuery({
    queryKey: ['inscripcion', nombreCorto, 'meses', visita],
    queryFn: () => api.obtenerMeses(nombreCorto),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * La oferta del formulario pedida con un mes: los planes vigentes y programados, las horas con cupo (lo único que depende del mes) y los textos
 * de consentimiento. Cupos y precios cambian:
 * no se guarda entre visitas (la clave lleva el identificador de la visita) y cada mes tiene la suya. Las claves no llevan sesión: la página es
 * pública y la academia es la de la dirección. Sin mes elegido todavía (`null`), no pide nada.
 */
export function useFormularioInscripcion(nombreCorto: string, mes: string | null) {
  const visita = useIdDeVisita();
  return useQuery({
    queryKey: ['inscripcion', nombreCorto, 'oferta', mes, visita],
    queryFn: () => api.obtenerFormulario(nombreCorto, mes ?? ''),
    enabled: mes !== null,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** La cotización (no escribe ni reserva nada, criterio 11). */
export function useCotizar(nombreCorto: string) {
  return useMutation({ mutationFn: (datos: Parameters<typeof api.cotizar>[1]) => api.cotizar(nombreCorto, datos) });
}

/** El envío. La clave de idempotencia viaja en el cuerpo y es la misma en cada reintento del mismo formulario. */
export function useEnviarInscripcion(nombreCorto: string) {
  return useMutation({
    mutationFn: (datos: Parameters<typeof api.enviarInscripcion>[1]) => api.enviarInscripcion(nombreCorto, datos),
  });
}
