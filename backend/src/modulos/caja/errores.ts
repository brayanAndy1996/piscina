import { MENSAJE_EXPLICA_LA_DIFERENCIA } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';

/**
 * Los errores de negocio de la caja (spec 006, "Códigos de error nuevos"). Los 409 llevan en `detalles` solo lo que la web necesita para
 * mostrar el mensaje (la caja en conflicto, el último movimiento o el efectivo disponible): nunca datos de otra academia.
 */

/** El 404 de la caja: el mismo para un id que no existe, que es de otra academia o que no es un UUID (criterio 8). */
export function noEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/** Los detalles de un 409 de la caja: `{ cajaId, fecha }`, o ninguno si no se pudo releer la caja del choque. */
const detallesDeCaja = (cajaId: string | undefined, fecha: string | undefined) =>
  cajaId === undefined || fecha === undefined ? undefined : { cajaId, fecha };

export function cajaYaAbierta(cajaId?: string, fecha?: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CAJA_YA_ABIERTA',
    'Ya tienes una caja abierta. Úsala o ciérrala antes de abrir otra.',
    detallesDeCaja(cajaId, fecha),
  );
}

export function cajaPendienteDeCierre(cajaId: string, fecha: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CAJA_PENDIENTE_DE_CIERRE',
    `Tu caja del ${fecha} sigue abierta. Ciérrala antes de abrir la de hoy.`,
    { cajaId, fecha },
  );
}

/** Una caja cerrada no se reabre (D-39): se abre una nueva y, si hay que corregir algo, el administrador registra un ajuste. */
export function cajaCerrada(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CAJA_CERRADA',
    'La caja está cerrada. Abre una caja nueva para seguir; si hay que corregir algo, el administrador registra un ajuste.',
  );
}

/**
 * Del ajuste (spec 030, criterio 26): la caja que se corrige no existe en la academia (o es de otra: la misma respuesta, para no revelar cajas ajenas), no está
 * cerrada o es la misma donde se registra.
 */
export function cajaCorregidaNoValida(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CAJA_CORREGIDA_NO_VALIDA',
    'La caja que quieres corregir no es válida: elige una caja cerrada, distinta de la tuya.',
  );
}

export function cajaDeOtroDia(cajaId: string, fecha: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CAJA_DE_OTRO_DIA',
    `La caja del ${fecha} sigue abierta y ya no admite movimientos. Ciérrala y abre la de hoy.`,
    { cajaId, fecha },
  );
}

/** El mensaje de `SIN_CAJA_ABIERTA` de un pago a un entrenador desde caja (spec 019, criterio 13 a). */
export const MENSAJE_SIN_CAJA_PARA_PAGAR = 'Abre la caja antes de pagar desde caja';

/**
 * De las interfaces de la caja (`registrarIngresoEnCaja` de la 007, `registrarEgresoEnCajaAbierta` de la 019): ninguna operación de dinero sin la caja
 * abierta (RN-17). Sin `mensaje`, el del cobro («Abre la caja antes de cobrar»); el pago desde caja pasa el suyo.
 */
export function sinCajaAbierta(mensaje: string = 'Abre la caja antes de cobrar'): ErrorNegocio {
  return new ErrorNegocio(409, 'SIN_CAJA_ABIERTA', mensaje);
}

export function efectivoInsuficiente(disponible: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'EFECTIVO_INSUFICIENTE',
    `No hay tanto efectivo en la caja: disponible S/ ${disponible}.`,
    {
      disponible,
    },
  );
}

export function cajaCambio(ultimoMovimiento: number): ErrorNegocio {
  return new ErrorNegocio(409, 'CAJA_CAMBIO', 'Entró un movimiento nuevo: revisa el conteo.', { ultimoMovimiento });
}

export function claveYaUsada(): ErrorNegocio {
  return new ErrorNegocio(409, 'CLAVE_YA_USADA', 'Esta operación ya se registró con otros datos.');
}

/** El 400 de un cierre con diferencia y sin observación (criterio 30): sigue al `CAJA_CAMBIO`, así que no sale del esquema. */
export function observacionObligatoria(): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
    errores: [{ campo: 'observacion', mensaje: MENSAJE_EXPLICA_LA_DIFERENCIA }],
  });
}

/** El 400 de una consulta de lectura (la lista del historial y el resumen del día): el mismo formato de los esquemas (`detalles.errores[].campo`). */
export function consultaInvalida(campo: string, mensaje: string): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, { errores: [{ campo, mensaje }] });
}
