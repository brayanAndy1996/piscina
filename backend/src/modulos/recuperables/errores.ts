import type { ClaseRecuperable } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import type { MotivoSinClasesNoUsadas } from './dominio/habilitacion';

export { solicitudInvalida } from '../inscripciones/errores';
export { claveYaUsada, noEncontrado } from '../pagos/errores';

/**
 * Los errores de negocio de las clases recuperables (spec 018a, «Errores nuevos»). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`: nada en la respuesta distingue
 * casos que deben ser indistinguibles. Ninguno lleva el DNI ni datos de otros alumnos.
 */

/** 409: el alumno está inactivo: no se le habilitan clases (criterio 5). */
export function alumnoInactivo(): ErrorNegocio {
  return new ErrorNegocio(409, 'ALUMNO_INACTIVO', 'El alumno está inactivo.');
}

/** 409: el alumno no tiene clases no usadas del mes anterior para habilitar (criterio 5). `detalles.motivo` dice por qué. */
export function sinClasesNoUsadas(motivo: MotivoSinClasesNoUsadas): ErrorNegocio {
  const mensajes: Record<MotivoSinClasesNoUsadas, string> = {
    SIN_MATRICULA: 'El alumno no tiene una mensualidad del mes anterior de la que habilitar clases.',
    MES_NO_CERRADO: 'El mes anterior todavía no se cerró. Vuelve a intentarlo en unos minutos.',
    TODAS_USADAS: 'El alumno usó todas las clases del mes anterior.',
  };
  return new ErrorNegocio(409, 'SIN_CLASES_NO_USADAS', mensajes[motivo], { motivo });
}

/** 409: las clases del mes anterior ya están habilitadas (criterio 5). `detalles.claseRecuperable` es la habilitación vigente. */
export function yaHabilitadas(claseRecuperable: ClaseRecuperable): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'YA_HABILITADAS',
    'Las clases no usadas de ese mes ya están habilitadas. Anula la habilitación para hacer otra.',
    { claseRecuperable },
  );
}

/** 409: se pidieron más clases que las no usadas (criterio 5). `detalles.noUsadas` es el máximo. */
export function cantidadMayorQueNoUsadas(noUsadas: number): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CANTIDAD_MAYOR_QUE_NO_USADAS',
    'La cantidad es mayor que las clases no usadas del mes anterior.',
    { noUsadas },
  );
}

/** 409: la fecha límite está fuera del rango permitido (criterio 5). `detalles` son el primer y el último día permitidos. */
export function fechaLimiteNoPermitida(desde: string, hasta: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'FECHA_LIMITE_NO_PERMITIDA',
    'La fecha límite debe ser desde hoy hasta el último día del mes siguiente.',
    { desde, hasta },
  );
}

/** 409: la habilitación tiene clases usadas (o, desde la 018b, recuperaciones agendadas pendientes): no se anula (criterio 8). */
export function recuperablesConUso(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'RECUPERABLES_CON_USO',
    'La habilitación ya tiene clases usadas o agendadas y no se puede anular.',
  );
}
