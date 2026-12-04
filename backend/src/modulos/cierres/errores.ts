import { ErrorNegocio } from '../../comun/errores';
import type { MotivoDeCierreNoPermitido } from './dominio/permitido';

export { solicitudInvalida } from '../inscripciones/errores';
export { claveYaUsada, noEncontrado } from '../pagos/errores';

/**
 * Los errores de negocio de los cierres (spec 017, «Errores nuevos»; DT-14). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`: nada en la respuesta distingue
 * casos que deben ser indistinguibles. Ninguno lleva el DNI ni datos de alumnos.
 */

/** Un cierre como lo muestran los errores: lo que hace falta para ubicarlo (criterios 7 y 17). */
export interface CierreDelError {
  readonly id: string;
  readonly fecha: string;
  readonly todoElDia: boolean;
  readonly horaInicio: string | null;
  readonly horaFin: string | null;
}

/** 409: el cierre ya empezó o está a más de 366 días de hoy (criterio 7). `detalles.motivo` dice cuál. */
export function cierreNoPermitido(motivo: MotivoDeCierreNoPermitido): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CIERRE_NO_PERMITIDO',
    motivo === 'PASADO'
      ? 'El cierre debe empezar después de este momento.'
      : 'El cierre no puede registrarse con más de 366 días de anticipación.',
    { motivo },
  );
}

/** 409: el cierre se cruza con otro cierre vigente de ese día (criterio 7). `detalles.cierre` es el que se cruza. */
export function cierreSuperpuesto(cierre: CierreDelError): ErrorNegocio {
  return new ErrorNegocio(409, 'CIERRE_SUPERPUESTO', 'El cierre se cruza con otro cierre de ese día.', { cierre });
}

/** 409: el cierre ya empezó: no se anula (criterio 9, DR-4). */
export function cierreYaEmpezo(): ErrorNegocio {
  return new ErrorNegocio(409, 'CIERRE_YA_EMPEZO', 'El cierre ya empezó y no se puede anular.');
}

/** 409: la clase particular cae en una franja cerrada (criterio 17, DR-6). `detalles.cierre` es el cierre que la cierra. */
export function horarioCerrado(cierre: CierreDelError): ErrorNegocio {
  return new ErrorNegocio(409, 'HORARIO_CERRADO', 'La piscina está cerrada en ese horario.', { cierre });
}
