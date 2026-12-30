import { ErrorNegocio } from '../../comun/errores';

/**
 * El 404 del carnet de un entrenador (spec 047a, criterio 5): el mismo para un id que no es UUID, que no existe, que es de otra academia, que no es de un entrenador o que es de un entrenador
 * desactivado. Sin el id en el mensaje.
 */
export function entrenadorNoEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}
