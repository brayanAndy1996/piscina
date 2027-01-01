import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Mensaje del ingreso según la respuesta de la API (textos de la especificación, criterio 68). */
export function mensajeDeIngreso(error: unknown): string {
  if (esErrorDeApi(error, 401)) return 'Correo o contraseña incorrectos.';
  if (esErrorDeApi(error, 423)) {
    return 'La cuenta está bloqueada por varios intentos fallidos. Intenta de nuevo en 15 minutos.';
  }
  if (esErrorDeApi(error, 429)) return 'Hiciste demasiados intentos. Espera un minuto.';
  if (esErrorDeApi(error, 400)) return 'Revisa el correo y la contraseña.';
  return mensajeGeneral(error);
}

/** Mensaje de las acciones sobre academias (suspender y reactivar). */
export function mensajeDeAccion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'ACADEMIA_YA_SUSPENDIDA')) return 'La academia ya estaba suspendida.';
  if (esErrorDeApi(error, 409, 'ACADEMIA_YA_ACTIVA')) return 'La academia ya estaba activa.';
  if (esErrorDeApi(error, 404)) return 'La academia no existe.';
  if (esErrorDeApi(error, 400)) return 'Revisa los datos e inténtalo de nuevo.';
  return mensajeGeneral(error);
}

/** Mensaje de las acciones sobre los administradores de una academia (listar, crear y restablecer). */
export function mensajeDeAdministradores(error: unknown): string {
  if (esErrorDeApi(error, 403, 'ACADEMIA_SUSPENDIDA')) {
    return 'La academia está suspendida. Reactívala para gestionar a sus administradores.';
  }
  if (esErrorDeApi(error, 404, 'ACADEMIA_NO_ENCONTRADA')) return 'La academia no existe.';
  if (esErrorDeApi(error, 404)) return 'El administrador ya no existe.';
  return mensajeGeneral(error);
}

/** Mensaje de las acciones sobre la apariencia de una academia (048a). */
export function mensajeDeApariencia(error: unknown): string {
  if (esErrorDeApi(error, 403, 'ACADEMIA_SUSPENDIDA')) {
    return 'La academia está suspendida. Reactívala para cambiar su apariencia.';
  }
  if (esErrorDeApi(error, 404, 'ACADEMIA_NO_ENCONTRADA')) return 'La academia no existe.';
  if (esErrorDeApi(error, 400)) return 'Revisa los colores e inténtalo de nuevo.';
  return mensajeGeneral(error);
}

export const MENSAJE_FONDO_TIPO = 'Elige una imagen JPG o PNG.';
export const MENSAJE_FONDO_PESO = 'La imagen pesa más de 5 MB.';

/** Mensaje al guardar o quitar una imagen de fondo (048b). */
export function mensajeDeFondo(error: unknown): string {
  if (esErrorDeApi(error, 400, 'IMAGEN_NO_VALIDA')) {
    return 'La imagen no es válida. Sube un JPG o PNG de 100 a 8000 píxeles por lado.';
  }
  if (esErrorDeApi(error, 413)) return MENSAJE_FONDO_PESO;
  return mensajeDeApariencia(error);
}

/** Mensaje al ver o cambiar el límite de alumnos de una academia (049). */
export function mensajeDeLimite(error: unknown): string {
  if (esErrorDeApi(error, 403, 'ACADEMIA_SUSPENDIDA')) {
    return 'La academia está suspendida. Reactívala para cambiar su límite.';
  }
  if (esErrorDeApi(error, 404, 'ACADEMIA_NO_ENCONTRADA')) return 'La academia no existe.';
  if (esErrorDeApi(error, 400)) return 'Revisa el límite e inténtalo de nuevo.';
  return mensajeGeneral(error);
}
