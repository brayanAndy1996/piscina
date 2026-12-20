import { ErrorNegocio } from '../../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../../comun/validacion';

/** 409 (criterio 15): el mes no es el mes siguiente ni el que le sigue. `mesesPermitidos`, en orden cronológico. */
export function mesNoPermitidoParaApertura(mesesPermitidos: readonly string[]): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'MES_NO_PERMITIDO',
    'Solo se puede programar la apertura del mes siguiente y del que le sigue.',
    {
      mesesPermitidos,
    },
  );
}

/** 400 (criterio 15): `abreEl` no es un día del mes anterior al que se abre. */
export function aperturaFueraDelMesAnterior(): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
    errores: [{ campo: 'abreEl', mensaje: 'La fecha debe ser un día del mes anterior al que se abre.' }],
  });
}
