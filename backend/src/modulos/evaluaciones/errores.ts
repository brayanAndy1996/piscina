import { type NivelNatacion } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

import { alumnoNoEncontrado } from '../alumnos/errores';

export { alumnoNoEncontrado };

/**
 * Los errores de negocio de las evaluaciones y del cambio de nivel (spec 013, «Contrato»). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`:
 * nada en la respuesta distingue casos que deben ser indistinguibles. Ninguno lleva nombres, observaciones, motivos ni el DNI de nadie.
 */

/** 409 (criterio 8, DT-4): el mes pedido no es el mes en curso de Lima. `mes` es el mes en curso (`AAAA-MM`). El mismo código de la 010d. */
export function mesCambio(mes: string): ErrorNegocio {
  return new ErrorNegocio(409, 'MES_CAMBIO', 'Cambió el mes: esta evaluación ya no se puede guardar.', { mes });
}

/** 409 (criterio 14): el alumno ya tiene una recomendación pendiente (de este entrenador con otro nivel, o de otro entrenador). `nivelPropuesto`: el de la pendiente. */
export function recomendacionPendiente(nivelPropuesto: NivelNatacion): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'RECOMENDACION_PENDIENTE',
    'Este alumno ya tiene una recomendación de cambio de nivel pendiente.',
    {
      nivelPropuesto,
    },
  );
}

/** 409 (criterio 14): el nivel que se propone es el que el alumno ya tiene. */
export function nivelIgualAlActual(): ErrorNegocio {
  return new ErrorNegocio(409, 'NIVEL_IGUAL_AL_ACTUAL', 'El alumno ya está en ese nivel.');
}

/** 409 (criterios 17 a 19, DT-15): la recomendación ya no está pendiente. `estado`: el estado en que quedó (`APROBADA` o `RECHAZADA`). */
export function solicitudYaResuelta(estado: string): ErrorNegocio {
  return new ErrorNegocio(409, 'SOLICITUD_YA_RESUELTA', 'Esta recomendación ya fue resuelta.', { estado });
}

/** 409 (criterio 17): el nivel del alumno cambió desde que se hizo la recomendación. */
export function nivelDesactualizado(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'NIVEL_DESACTUALIZADO',
    'El nivel del alumno cambió desde que se hizo la recomendación.',
  );
}

/** 409 (criterio 17): un alumno `INACTIVO` no cambia de nivel. El mismo código de la asistencia (009) y la renovación (010a). */
export function alumnoInactivo(): ErrorNegocio {
  return new ErrorNegocio(409, 'ALUMNO_INACTIVO', 'El alumno está inactivo.');
}

/** 404 de una recomendación que no es UUID, no existe o es de otra academia (criterio 19): el mismo código y el mismo cuerpo que el 404 de la 008. */
export function recomendacionNoEncontrada(): ErrorNegocio {
  return alumnoNoEncontrado();
}

/**
 * 409 (criterio 2.4 del lote 029): el plan de la matrícula no se ofrece para el nivel nuevo, así que sus clases no se pueden cambiar junto con el nivel. Sin `detalles`:
 * el mismo cuerpo para cualquier plan y cualquier matrícula.
 */
export function planNoAplicaAlNivel(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'PLAN_NO_APLICA_AL_NIVEL',
    'El plan de esta mensualidad no es para el nivel nuevo: sus clases se cambian al renovar.',
  );
}
