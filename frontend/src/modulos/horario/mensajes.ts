import { type DetallesSinCupo, detallesSinCupoSchema } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { formatearMes, nombreDelMes } from '../../lib/fechas';
import { textoDeDiaYHora } from './horario';

/** Un día y hora sin lugar; `meses` solo llega cuando lo que se paga tiene dos meses o más (039, criterio 21). */
export type HoraSinCupo = DetallesSinCupo['horas'][number];

/** Los días y horas sin lugar de un 409 `SIN_CUPO` (038b, criterio 23), o una lista vacía. */
export function horasSinCupo(error: unknown): HoraSinCupo[] {
  if (!esErrorDeApi(error, 409, 'SIN_CUPO')) return [];
  const detalles = detallesSinCupoSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data.horas : [];
}

/** «febrero de 2027», «febrero y marzo de 2027» o, si cruza el año, «diciembre de 2026 y enero de 2027». Los meses pueden no ser seguidos. */
function mesesEnLista(meses: readonly string[]): string {
  const mismoAnio = new Set(meses.map((mes) => mes.slice(0, 4))).size === 1;
  const textos = meses.map((mes, indice) =>
    mismoAnio && indice < meses.length - 1 ? nombreDelMes(mes) : formatearMes(mes),
  );
  const ultimo = textos.pop() ?? '';
  return textos.length > 0 ? `${textos.join(', ')} y ${ultimo}` : ultimo;
}

/** «Lunes 07:00 a 08:00», y con sus meses sin lugar si vienen: «Lunes 07:00 a 08:00 (febrero de 2027)». */
function textoDeHoraSinCupo(hora: HoraSinCupo): string {
  return hora.meses ? `${textoDeDiaYHora(hora)} (${mesesEnLista(hora.meses)})` : textoDeDiaYHora(hora);
}

/** Lo que se dice ante `SIN_CUPO`: qué día y hora se llenaron (criterio 42) y, en un pago de varios meses, en cuáles. */
export function mensajeDeHorasLlenas(horas: readonly HoraSinCupo[]): string {
  return horas.length > 0
    ? `Se llenó: ${horas.map(textoDeHoraSinCupo).join(', ')}. Elige otra opción.`
    : 'Alguna de las horas elegidas se llenó. Elige otra opción.';
}

/**
 * Para quien paga algo que ya tiene sus días y horas (cobrar o volver a enviar el comprobante, 039, criterio 21): en qué día, hora y meses
 * no hay lugar, con un espacio delante para añadirlo al mensaje. Con un solo mes la API no manda `meses` y no se añade nada.
 */
export function detalleDeMesesSinCupo(error: unknown): string {
  const horas = horasSinCupo(error).filter((hora) => hora.meses);
  return horas.length > 0 ? ` Sin lugar: ${horas.map(textoDeHoraSinCupo).join(', ')}.` : '';
}
