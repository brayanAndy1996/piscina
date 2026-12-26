import { ErrorNegocio } from '../../comun/errores';
import { alumnoNoEncontrado } from '../alumnos/errores';
import { alumnoInactivo } from '../evaluaciones/errores';
import { sinConsentimientoDeImagen } from '../multimedia';

export { alumnoInactivo, sinConsentimientoDeImagen };

/**
 * Los errores de las resoluciones de la bandeja (spec 041a, criterios 14, 20, 21 y 23). Sin textos, motivos, nombres ni datos de nadie.
 */

/** 404 de un id que no es UUID, no existe, es de otra academia o es de otro tipo: el mismo cuerpo que el 404 de la 008. */
export function propuestaNoEncontrada(): ErrorNegocio {
  return alumnoNoEncontrado();
}

/** 409 (criterio 23): ya no está pendiente (o, al anular, no está confirmada). `estado`: el estado en que está, para que la web diga por qué. */
export function propuestaYaResuelta(estado: string): ErrorNegocio {
  return new ErrorNegocio(409, 'SOLICITUD_YA_RESUELTA', 'Ya fue resuelta.', { estado });
}
