import { COMENTARIOS_PENDIENTES_MAXIMOS } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { alumnoNoEncontrado } from '../alumnos/errores';

export { claveYaUsada } from '../caja/errores';
export { alumnoNoEncontrado };

/** Los errores de negocio de los comentarios (spec 041a, «Errores nuevos»). Sin textos, nombres ni datos de nadie. */

/** 409 (criterio 19): el entrenador ya tiene demasiados comentarios pendientes sobre ese alumno. */
export function limiteDeComentarios(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'LIMITE_DE_COMENTARIOS',
    `Ya tienes ${COMENTARIOS_PENDIENTES_MAXIMOS} comentarios pendientes de este alumno: espera a que recepción los revise.`,
  );
}
