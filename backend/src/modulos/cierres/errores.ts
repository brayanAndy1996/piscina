import { ErrorNegocio } from '../../comun/errores';
import type { MotivoDeCierreNoPermitido } from './dominio/permitido';
import type { MotivoDeRecuperacionNoPermitida } from './dominio/recuperacion';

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

/** Una recuperación como la muestran los errores (017b): lo que hace falta para ubicarla; sin personas. */
export interface RecuperacionDelError {
  readonly cierreId: string;
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** 409: el cierre que se quiere registrar se cruza con la ventana de una recuperación vigente (017b, criterio 7). `detalles.recuperaciones` son las que se cruzan. */
export function recuperacionEnElCierre(recuperaciones: readonly RecuperacionDelError[]): ErrorNegocio {
  return new ErrorNegocio(409, 'RECUPERACION_EN_EL_CIERRE', 'El cierre se cruza con una recuperación ya asignada.', {
    recuperaciones,
  });
}

/** 409: la ventana de una recuperación ya empezó: ni se cambia ni se anula su cierre (017b, criterios 9 y 26). */
export function recuperacionYaEmpezo(): ErrorNegocio {
  return new ErrorNegocio(409, 'RECUPERACION_YA_EMPEZO', 'La recuperación ya empezó y no se puede cambiar.');
}

/** 409: el cierre está anulado: sus clases ya no se recuperan (017b, criterio 26). */
export function cierreAnulado(): ErrorNegocio {
  return new ErrorNegocio(409, 'CIERRE_ANULADO', 'El cierre está anulado.');
}

/** 409: cambiar una recuperación necesita un motivo (017b, criterio 26). */
export function motivoObligatorioDeLaRecuperacion(): ErrorNegocio {
  return new ErrorNegocio(409, 'MOTIVO_OBLIGATORIO', 'Para cambiar la recuperación hace falta un motivo.');
}

/** 409: la fecha o la hora de la recuperación no valen (017b, criterio 26). `detalles.motivo` dice por qué. */
export function recuperacionNoPermitida(motivo: MotivoDeRecuperacionNoPermitida): ErrorNegocio {
  const mensajes: Record<MotivoDeRecuperacionNoPermitida, string> = {
    PASADO: 'La recuperación debe empezar después de este momento.',
    DOMINGO: 'No hay clases en domingo: elige otro día.',
    OTRO_MES: 'La recuperación debe ser en el mismo mes que el cierre.',
    DIA_DE_LA_CLASE: 'La clase ya se dicta ese día: la recuperación debe ser otro día de la semana.',
  };
  return new ErrorNegocio(409, 'HORARIO_NO_PERMITIDO', mensajes[motivo], { motivo });
}

/** 409: algún alumno de la clase ya tiene otra clase o recuperación ese día (017b, criterio 26, DR-9). `detalles.alumnos` son sus nombres, sin DNI ni otros datos. */
export function alumnosConClaseEseDia(alumnos: readonly { nombres: string; apellidos: string }[]): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'ALUMNOS_CON_CLASE_ESE_DIA',
    'Algunos alumnos ya tienen una clase ese día; para no programar choques, elige otro día.',
    { alumnos },
  );
}
