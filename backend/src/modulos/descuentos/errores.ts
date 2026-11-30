import type { MotivoDescuentoNoAplicable } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

export { noEncontrado } from '../inscripciones/errores';

/**
 * Los errores de negocio de los códigos de descuento (spec 015, «Errores nuevos»). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`: un código
 * inactivo y uno inexistente responden byte a byte lo mismo (criterio 14). Ninguno lleva el id del código, sus usos ni quién lo creó.
 */

/** Lo que dice cada motivo (DR-10). Sin datos del código. */
const MENSAJES: Readonly<Record<MotivoDescuentoNoAplicable, string>> = {
  NO_EXISTE: 'El código de descuento no existe.',
  NO_VIGENTE: 'El código de descuento está fuera de su fecha de vigencia.',
  NO_APLICA_AL_PLAN: 'El código de descuento no aplica al plan elegido.',
  AGOTADO: 'El código de descuento ya no tiene usos disponibles.',
  LIMITE_DEL_ALUMNO: 'El alumno ya usó este código el máximo de veces.',
};

/** 409: el código no se puede aplicar (criterio 14, DT-8). `detalles.motivo` dice por qué. */
export function descuentoNoAplicable(motivo: MotivoDescuentoNoAplicable): ErrorNegocio {
  return new ErrorNegocio(409, 'DESCUENTO_NO_APLICABLE', MENSAJES[motivo], { motivo });
}

/** 409: el texto del código ya lo usa otro de la academia, también uno inactivo (criterio 6). */
export function codigoDescuentoDuplicado(): ErrorNegocio {
  return new ErrorNegocio(409, 'CODIGO_DESCUENTO_DUPLICADO', 'Ya existe un código con ese texto en la academia.');
}

/** 409: los usos máximos no pueden ser menos que los usos actuales (criterio 9). `usos` es cuántos tiene hoy. */
export function usosMenoresQueLosUsados(usos: number): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'USOS_MENORES_QUE_LOS_USADOS',
    'Los usos máximos no pueden ser menos que los usos actuales del código.',
    { usos },
  );
}

/** 409: algún plan elegido no es de la academia (criterios 6 y 9). `planIds` son los que faltan, en el orden pedido. */
export function planesNoEncontrados(planIds: readonly string[]): ErrorNegocio {
  return new ErrorNegocio(409, 'PLANES_NO_ENCONTRADOS', 'Alguno de los planes elegidos no existe en la academia.', {
    planIds,
  });
}
