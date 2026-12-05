import type { EstadoClaseParticular } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import type { MotivoDeHorario } from './dominio/horario';

export { horarioCerrado } from '../cierres';
export { solicitudInvalida } from '../inscripciones/errores';
export {
  claveYaUsada,
  montoCambioDelCobro,
  montoDistinto,
  noEncontrado,
  numeroOperacionYaUsado,
  pagoEnVerificacion,
} from '../pagos/errores';

/**
 * Los errores de negocio de las clases particulares (spec 016, «Errores nuevos»; DT-15). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`: nada en la
 * respuesta distingue casos que deben ser indistinguibles (una persona que no existe, una de otra academia y una `INACTIVA`). Ninguno lleva el DNI ni datos de la persona.
 */

/** 409: la persona no existe en la academia o está `INACTIVA` (criterio 8). El mismo cuerpo en los tres casos. */
export function personaNoValida(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'PERSONA_NO_VALIDA',
    'La persona debe ser un alumno o un cliente registrado en la academia.',
  );
}

/** 409: el entrenador no existe, es de otra academia, no es entrenador o está inactivo (el mismo error de la 004). */
export function entrenadorNoValido(): ErrorNegocio {
  return new ErrorNegocio(409, 'ENTRENADOR_NO_VALIDO', 'El entrenador debe ser un entrenador activo de la academia.');
}

/** 409: el inicio de la clase ya pasó o está a más de 366 días de hoy (criterio 9). `detalles.motivo` dice cuál. */
export function horarioNoPermitido(motivo: MotivoDeHorario): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'HORARIO_NO_PERMITIDO',
    motivo === 'PASADO'
      ? 'La clase debe empezar después de este momento.'
      : 'La clase no puede programarse con más de 366 días de anticipación.',
    { motivo },
  );
}

/** El choque que se muestra (criterio 10): la otra clase del entrenador o, desde la 017b (criterio 27), la recuperación vigente de una de sus clases. */
export interface ChoqueDelEntrenador {
  readonly tipo: 'CLASE' | 'CLASE_PARTICULAR' | 'RECUPERACION';
  readonly fecha: string;
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** 409: el entrenador ya tiene otra clase a esa hora (criterio 10). `detalles.choque` es la otra clase. */
export function entrenadorOcupado(choque: ChoqueDelEntrenador): ErrorNegocio {
  return new ErrorNegocio(409, 'ENTRENADOR_OCUPADO', 'El entrenador ya tiene otra clase en ese horario.', { choque });
}

/** 409: solo una clase `CREADA` se edita (criterio 11). */
export function claseParticularNoEditable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_EDITABLE', 'La clase ya no se puede editar.', { estado });
}

/** 409: una clase cancelada no se autoriza (criterio 12). */
export function claseParticularNoAutorizable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_AUTORIZABLE', 'La clase ya no se puede autorizar.', { estado });
}

/** 409: solo una clase autorizada o pagada se reprograma (criterio 13). */
export function claseParticularNoReprogramable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_REPROGRAMABLE', 'La clase ya no se puede reprogramar.', { estado });
}

/** 409: una clase pagada o realizada no se cancela (criterio 14, DR-7): no hay devoluciones en el sistema. */
export function claseParticularNoCancelable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_CANCELABLE', 'La clase ya no se puede cancelar.', { estado });
}

/** 409: una clase creada sin autorizar o cancelada no se cobra (criterio 20, RN-13). */
export function claseParticularNoCobrable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_COBRABLE', 'La clase no está autorizada para cobrarse.', {
    estado,
  });
}

/** 409: la clase ya está pagada (criterio 20). */
export function claseParticularYaPagada(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_YA_PAGADA', 'La clase ya está pagada.', { estado });
}

/** 409: la fecha de la operación es posterior a hoy o anterior al día en que se creó la clase (criterio 21). Sin `detalles`. */
export function fechaOperacionNoValida(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'FECHA_OPERACION_NO_VALIDA',
    'La fecha de la operación no puede ser futura ni anterior al día en que se creó la clase.',
  );
}

// 016b: la sesión realizada (criterios 30 y 31). Cada uno lleva siempre el mismo mensaje y, si depende del estado, `detalles.estado`.

/** 409: la clase ya tiene su asistencia (criterio 30). Es el mismo código que el de la 009, con otro mensaje: aquí no hay alumno ni «hoy». */
export function asistenciaYaRegistrada(): ErrorNegocio {
  return new ErrorNegocio(409, 'ASISTENCIA_YA_REGISTRADA', 'La asistencia de esta clase ya está registrada.');
}

/** 409: la clase está autorizada pero no pagada: solo se registra una clase pagada (criterio 30, RN-13). */
export function claseParticularNoPagada(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_PARTICULAR_NO_PAGADA', 'La clase todavía no está pagada.', { estado });
}

/** 409: una clase creada sin autorizar o cancelada no se registra (criterio 30). */
export function claseParticularNoRegistrable(estado: EstadoClaseParticular): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CLASE_PARTICULAR_NO_REGISTRABLE',
    'La asistencia de esta clase no se puede registrar.',
    {
      estado,
    },
  );
}

/** 409: la clase todavía no empieza (criterio 31). */
export function claseNoIniciada(): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_NO_INICIADA', 'La clase todavía no empieza.');
}

/** 409: después de la clase, el registro necesita un motivo (criterio 31, D-16). */
export function motivoObligatorio(): ErrorNegocio {
  return new ErrorNegocio(409, 'MOTIVO_OBLIGATORIO', 'Después de la clase, el registro necesita un motivo.');
}

/** 409: la hora de llegada falta o no cae dentro de la clase (criterio 31). El mismo código que el del registro posterior de la 009. */
export function horaFueraDeLaClase(): ErrorNegocio {
  return new ErrorNegocio(409, 'HORA_FUERA_DE_LA_CLASE', 'La hora de llegada no está dentro de la clase.');
}
