import type { Cotizacion } from '@aquagestion/contratos';
import { cotizarInscripcion, type PlanParaCotizar } from '../../inscripciones/dominio/cotizacion';
import type { ClaseElegida } from '../../matriculas/dominio/cobro';
import { inicioDelMesEnLima, mesDeTexto, mesEnCurso } from './ventana';

/**
 * La cotización de una renovación (spec 010a, criterios 5 y 21, y spec 039, criterios 2 y 4; RN-25, HU-34, D-03, DR-3): la misma cuenta de la inscripción (el precio del plan y
 * todas sus clases), de uno o varios meses (039c), con el «desde» del primer mes pedido: «ahora» para el mes en curso (la clase de hoy cuenta si todavía no empezó) y las 00:00 de Lima del día 1 para cualquier otro
 * (`clasesRestantes` y `SIN_CLASES_EN_EL_MES`). Pura, con `Decimal` y sin `number` con coma flotante.
 */
export function cotizarRenovacion(
  plan: PlanParaCotizar,
  clases: readonly ClaseElegida[],
  mes: string,
  ahora: Date,
  meses = 1,
): Cotizacion {
  const desde = mes === mesEnCurso(ahora) ? ahora : inicioDelMesEnLima(mesDeTexto(mes));
  return cotizarInscripcion(plan, clases, desde, meses);
}
