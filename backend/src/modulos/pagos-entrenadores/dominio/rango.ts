import {
  LIMITES_PAGO_ENTRENADOR,
  MENSAJE_MES_DEL_LISTADO_ANTIGUO,
  mensajeDelRangoDePagosEntrenadores,
} from '@aquagestion/contratos';
import { mesesDeHoy, sumarMeses } from './periodo';

/**
 * El rango del listado de pagos del administrador (spec 019, criterio 19; DT-14), en periodos `AAAA-MM`. Sin `desde` ni `hasta`, de M−11 a M+1 (M es el mes de hoy en Lima); con uno solo, el otro se completa
 * para conservar esos 13 meses (sin `hasta`, M+1; sin `desde`, 12 meses antes de `hasta`, sin bajar de `2000-01`). El rango final no puede ser invertido ni pasar de 36 meses contando los dos extremos: el
 * error se informa en el campo `desde`, como el de `filtroPagosEntrenadoresSchema`. Un extremo recibido anterior a `2000-01` (R1-1) se informa en su propio campo; el esquema del contrato ya lo
 * rechaza, y esta comprobación evita que un `0000-01` llegue a la base si alguien llama a la función sin pasar por él. Función pura.
 */

export type RangoDelListado =
  | { readonly ok: true; readonly desde: string; readonly hasta: string }
  | { readonly ok: false; readonly campo: 'desde' | 'hasta'; readonly mensaje: string };

export function rangoDelListado(
  filtro: { readonly desde?: string | undefined; readonly hasta?: string | undefined },
  ahora: Date,
): RangoDelListado {
  const primero = LIMITES_PAGO_ENTRENADOR.primerPeriodo;
  if (filtro.desde !== undefined && filtro.desde < primero) {
    return { ok: false, campo: 'desde', mensaje: MENSAJE_MES_DEL_LISTADO_ANTIGUO };
  }
  if (filtro.hasta !== undefined && filtro.hasta < primero) {
    return { ok: false, campo: 'hasta', mensaje: MENSAJE_MES_DEL_LISTADO_ANTIGUO };
  }
  const { mesActual } = mesesDeHoy(ahora);
  const { mesesAtrasPorOmision, mesesAdelantePorOmision } = LIMITES_PAGO_ENTRENADOR;
  const hasta = filtro.hasta ?? sumarMeses(mesActual, mesesAdelantePorOmision);
  const desdeOmitido = sumarMeses(hasta, -(mesesAtrasPorOmision + mesesAdelantePorOmision));
  const desde =
    filtro.desde ??
    (desdeOmitido < LIMITES_PAGO_ENTRENADOR.primerPeriodo ? LIMITES_PAGO_ENTRENADOR.primerPeriodo : desdeOmitido);
  const mensaje = mensajeDelRangoDePagosEntrenadores(desde, hasta);
  return mensaje === null ? { ok: true, desde, hasta } : { ok: false, campo: 'desde', mensaje };
}
