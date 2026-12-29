import { MULTIMEDIA_MAXIMO_POR_MES } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { alumnoNoEncontrado } from '../alumnos';

export { alumnoNoEncontrado };

/**
 * Los errores de negocio de las fotos y del consentimiento de imagen (spec 014, «Contrato»). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`:
 * nada en la respuesta distingue casos que deben ser indistinguibles. Ninguno lleva nombres, claves del almacén ni el DNI de nadie.
 */

/**
 * 404 de una foto que no es UUID, no existe, es de otra academia o que la sesión no puede ver (criterio 5 de la 014 y 38 de la 041b): una `PENDIENTE` que no es suya ni es del
 * personal, una `RECHAZADA` (sin imagen), una `ELIMINADA`, `SUBIENDO` o `DESCARTADA`. El mismo cuerpo que el 404 de la 008.
 */
export function fotoNoEncontrada(): ErrorNegocio {
  return alumnoNoEncontrado();
}

/** 409 (criterio 11, DR-5): el alumno no tiene autorización vigente de uso de imagen. */
export function sinConsentimientoDeImagen(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'SIN_CONSENTIMIENTO_DE_IMAGEN',
    'El alumno no tiene autorización de uso de imagen. Pide a recepción que la registre.',
  );
}

/** 409 (criterio 12): el alumno ya tiene `maximo` fotos este mes. */
export function limiteDeMultimedia(maximo: number = MULTIMEDIA_MAXIMO_POR_MES): ErrorNegocio {
  return new ErrorNegocio(409, 'LIMITE_DE_MULTIMEDIA', 'El alumno ya tiene el máximo de fotos de este mes.', {
    maximo,
  });
}

/**
 * 409 (criterio 13 de la 014 y 39 de la 041b): la clave de idempotencia ya se usó con otro alumno o con una foto que se rechazó o se borró (con la suya `PENDIENTE` o `VISIBLE` la
 * subida responde 200). El mismo código de 009.
 */
export function claveYaUsada(): ErrorNegocio {
  return new ErrorNegocio(409, 'CLAVE_YA_USADA', 'La clave de este intento ya se usó en otro registro.');
}

/** 409 (criterio 13): la misma clave de idempotencia está subiendo otra foto en este momento. */
export function subidaEnCurso(): ErrorNegocio {
  return new ErrorNegocio(409, 'SUBIDA_EN_CURSO', 'Esta foto ya se está subiendo. Espera un momento.');
}

/** 409 (criterio 10 d): un alumno `INACTIVO` no recibe fotos nuevas. El mismo código de 009, 010a y 013. */
export function alumnoInactivo(): ErrorNegocio {
  return new ErrorNegocio(409, 'ALUMNO_INACTIVO', 'El alumno está inactivo.');
}

/** 400 (criterio 10 d): `X-Clave-Idempotencia` falta, viene repetida o no es un UUID. El campo del error es el nombre de la cabecera. */
export function claveDeIdempotenciaInvalida(): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
    errores: [{ campo: 'X-Clave-Idempotencia', mensaje: 'La clave del envío no es válida.' }],
  });
}
