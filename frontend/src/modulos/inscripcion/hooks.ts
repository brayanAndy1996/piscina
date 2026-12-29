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
 * La oferta del formulario de una racha (o la del mes en curso, con `null`): los planes con sus meses, el aviso del mes en curso, las horas con
 * cupo de esos meses (lo único que depende de la racha) y los textos de consentimiento. Cupos y precios cambian: no se guarda entre visitas (la
 * clave lleva el identificador de la visita) y cada racha tiene la suya. Las claves no llevan sesión: la página es pública y la academia es la de
 * la dirección. Con `activa` en `false` no pide nada.
 */
export function useFormularioInscripcion(nombreCorto: string, racha: api.RachaPedida | null, activa = true) {
  const visita = useIdDeVisita();
  return useQuery({
    queryKey: ['inscripcion', nombreCorto, 'oferta', racha?.mes ?? null, racha?.meses ?? null, visita],
    queryFn: () => api.obtenerFormulario(nombreCorto, racha),
    enabled: activa,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * El total de lo elegido en el paso del plan (039, criterio 49): la misma cotización de la API que confirma «Siguiente», en cuanto están el plan,
 * el mes, la cantidad, los días y la hora. La web no calcula el monto. Si la API no puede cotizar, no muestra nada: lo dirá «Siguiente».
 * Se guarda unos segundos para que volver a la misma selección no gaste el límite de cotizaciones por minuto; el envío manda el monto que se
 * vio y el servidor decide.
 */
const VIDA_DEL_TOTAL_MS = 30_000;

/** La clave de todos los totales de la academia: para olvidarlos cuando la API dice que algo cambió. */
export const claveDeLosTotales = (nombreCorto: string) => ['inscripcion', nombreCorto, 'total'] as const;

export function useTotalDeLaInscripcion(nombreCorto: string, datos: Parameters<typeof api.cotizar>[1] | null) {
  const visita = useIdDeVisita();
  return useQuery({
    queryKey: [...claveDeLosTotales(nombreCorto), datos, visita],
    queryFn: () => (datos ? api.cotizar(nombreCorto, datos) : Promise.reject(new Error('Sin selección.'))),
    enabled: datos !== null,
    retry: false,
    gcTime: VIDA_DEL_TOTAL_MS,
    staleTime: VIDA_DEL_TOTAL_MS,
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
