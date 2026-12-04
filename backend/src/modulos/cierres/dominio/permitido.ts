import { DIAS_MAXIMOS_ADELANTE_DE_UN_CIERRE } from '@aquagestion/contratos';
import { hoyEnLima } from '../../../comun/fechas';
import { diasEntre } from './calendario';
import { type FranjaDeCierre, inicioDelCierre } from './franja';

/**
 * Las decisiones de registrar y anular un cierre (spec 017a, criterios 7 a 9; DR-3, DR-4). Funciones puras: reciben «ahora» y no leen el reloj.
 */

/** Por qué un cierre no se puede registrar (criterio 7): ya empezó o está a más de 366 días de hoy. */
export type MotivoDeCierreNoPermitido = 'PASADO' | 'DEMASIADO_LEJOS';

/**
 * Solo hacia adelante y hasta 366 días (DR-3): el inicio del cierre debe ser **posterior** a «ahora» (a la hora exacta del inicio ya es `PASADO`; un cierre de todo el día empieza a las 00:00 de
 * su fecha) y su fecha, como mucho 366 días después de hoy en Lima. `null` si se permite.
 */
export function motivoDeCierreNoPermitido(cierre: FranjaDeCierre, ahora: Date): MotivoDeCierreNoPermitido | null {
  if (inicioDelCierre(cierre).getTime() <= ahora.getTime()) return 'PASADO';
  if (diasEntre(hoyEnLima(ahora), cierre.fecha) > DIAS_MAXIMOS_ADELANTE_DE_UN_CIERRE) return 'DEMASIADO_LEJOS';
  return null;
}

/** ¿El cierre ya empezó con «ahora»? Entonces ya no se anula (DR-4): su inicio no es posterior a «ahora». */
export function cierreYaEmpezo(cierre: FranjaDeCierre, ahora: Date): boolean {
  return inicioDelCierre(cierre).getTime() <= ahora.getTime();
}
