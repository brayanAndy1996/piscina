import { LIMITES_PAGO_ENTRENADOR, mensajeDelRangoDePagosEntrenadores } from '@aquagestion/contratos';
import { mesesDeHoy, sumarMeses } from './periodo';

/**
 * El rango del listado de pagos del administrador (spec 019, criterio 19; DT-14), en periodos `AAAA-MM`. Sin `desde` ni `hasta`, de M−11 a M+1 (M es el mes de hoy en Lima); con uno solo, el otro se completa
 * para conservar esos 13 meses (sin `hasta`, M+1; sin `desde`, 12 meses antes de `hasta`, sin bajar de `2000-01`). El rango final no puede ser invertido ni pasar de 36 meses contando los dos extremos: el
 * error se informa en el campo `desde`, como el de `filtroPagosEntrenadoresSchema`. Función pura.
 */

export type RangoDelListado =
  | { readonly ok: true; readonly desde: string; readonly hasta: string }
  | { readonly ok: false; readonly campo: 'desde'; readonly mensaje: string };

export function rangoDelListado(
  filtro: { readonly desde?: string | undefined; readonly hasta?: string | undefined },
  ahora: Date,
): RangoDelListado {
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
