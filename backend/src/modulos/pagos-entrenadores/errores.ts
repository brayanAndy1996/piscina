import { ErrorNegocio } from '../../comun/errores';
import { solicitudInvalida } from '../inscripciones/errores';

export { claveYaUsada, noEncontrado } from '../caja/errores';
export { solicitudInvalida };

/**
 * Los errores de negocio de los pagos a entrenadores (spec 019, «Errores»: ninguno nuevo; DT-16). `CLAVE_YA_USADA`, `NO_ENCONTRADO`, `SIN_CAJA_ABIERTA`, `CAJA_DE_OTRO_DIA` y `EFECTIVO_INSUFICIENTE` son
 * los de la caja (006) y salen de ella; `SOLICITUD_INVALIDA`, el de siempre. Ningún mensaje lleva datos del pago ni del entrenador.
 */

/**
 * 409: el entrenador no existe en la academia o no es un `ENTRENADOR` (criterio 11). El mismo cuerpo, byte a byte, para un id que no existe, el de otra academia y el de un usuario con otro rol. Un
 * entrenador `INACTIVO` sí vale (DR-9), por eso el mensaje no dice «activo».
 */
export function entrenadorNoValido(): ErrorNegocio {
  return new ErrorNegocio(409, 'ENTRENADOR_NO_VALIDO', 'El entrenador debe ser un entrenador de la academia.');
}

/** 400 con el periodo o la fecha de pago que no valen frente a hoy en Lima (criterio 10): `campo` es `periodo` o `fechaPago`. */
export function periodoOFechaNoValidos(
  errores: readonly { campo: 'periodo' | 'fechaPago'; mensaje: string }[],
): ErrorNegocio {
  return solicitudInvalida(errores);
}
