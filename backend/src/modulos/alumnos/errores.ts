import type { DuenoDeUnDni } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

/**
 * El 404 de las rutas de alumnos y del carnet (spec 008a, criterio 5): el mismo para un id que no es UUID, que no existe, que es de otra
 * academia o que es de un `CLIENTE` (RN-05). Sin el id en el mensaje.
 */
export function alumnoNoEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/** 409 de la edición de los datos (042, criterio 11): alguien los cambió después de que se abrieron. Sin `detalles`: nunca dice qué. */
export function datosCambiaron(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'DATOS_CAMBIARON',
    'Otra persona cambió estos datos mientras los editabas. Vuelve a abrirlos.',
  );
}

/** 409 de la edición (042, criterio 16): el DNI ya es de alguien de la academia. `en` dice dónde está y nunca quién. */
export function dniEnUsoAlEditar(en: DuenoDeUnDni): ErrorNegocio {
  return new ErrorNegocio(409, 'DNI_EN_USO', 'Ya existe otra persona con ese DNI en la academia.', { en });
}
