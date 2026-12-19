import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Lo que se dice ante cada error del cambio de nivel directo (lote 029, criterios 2.2 a 2.4 y 2.10). Textos en español y sin códigos. */

export function mensajeDeCambioDeNivel(error: unknown): string {
  if (esErrorDeApi(error, 409, 'NIVEL_DESACTUALIZADO')) {
    return 'El nivel del alumno cambió mientras tanto. Actualizamos su ficha: cierra esta ventana y vuelve a elegir con el nivel de ahora.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) return 'El alumno está inactivo: no se le puede cambiar el nivel.';
  if (esErrorDeApi(error, 409, 'MATRICULA_NO_MODIFICABLE')) {
    return 'Esa mensualidad ya no se puede cambiar: terminó, se canceló o no es del mes en curso ni del siguiente. Actualizamos las opciones: elige otra vez.';
  }
  if (esErrorDeApi(error, 409, 'PLAN_NO_APLICA_AL_NIVEL')) {
    return 'El plan de esa mensualidad no es para el nivel elegido: sus clases se cambian al renovar. Actualizamos las opciones.';
  }
  if (esErrorDeApi(error, 409, 'SELECCION_NO_VALIDA')) {
    return 'Las clases elegidas no sirven para este plan y nivel. Revisa que sean una por día y de los horarios del plan.';
  }
  if (esErrorDeApi(error, 409, 'SIN_CUPO')) {
    return 'Alguna de las clases elegidas se llenó mientras elegías. Las marcamos «Sin cupo» y las quitamos de lo elegido: elige otra opción.';
  }
  if (esErrorDeApi(error, 404)) return 'El alumno ya no existe o no es de tu academia. Actualizamos la página.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para cambiar el nivel de un alumno.';
  return mensajeGeneral(error);
}

/** Un cambio al que no tiene sentido volver a enviar desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esCambioDeNivelSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'NIVEL_DESACTUALIZADO') ||
    esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')
  );
}

/** Lo que se dice si la lectura de las opciones no cargó. */
export function mensajeDeOpcionesDeNivel(error: unknown): string {
  if (esErrorDeApi(error, 409, 'NIVEL_IGUAL_AL_ACTUAL')) {
    return 'Ese ya es el nivel del alumno: elige otro. Si lo acaban de cambiar, cierra esta ventana y vuelve a abrirla.';
  }
  if (esErrorDeApi(error, 404)) return 'El alumno ya no existe o no es de tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para cambiar el nivel de un alumno.';
  return `No pudimos cargar las opciones. ${mensajeGeneral(error)}`;
}
