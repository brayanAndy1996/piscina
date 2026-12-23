import { type DiaYHora, detallesSinCupoSchema } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { textoDeDiaYHora } from './horario';

/** Los días y horas sin lugar de un 409 `SIN_CUPO` (038b, criterio 23), o una lista vacía. */
export function horasSinCupo(error: unknown): DiaYHora[] {
  if (!esErrorDeApi(error, 409, 'SIN_CUPO')) return [];
  const detalles = detallesSinCupoSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data.horas : [];
}

/** Lo que se dice ante `SIN_CUPO`: qué día y hora se llenaron (criterio 42). */
export function mensajeDeHorasLlenas(horas: readonly DiaYHora[]): string {
  return horas.length > 0
    ? `Se llenó: ${horas.map(textoDeDiaYHora).join(', ')}. Elige otra opción.`
    : 'Alguna de las horas elegidas se llenó. Elige otra opción.';
}
