import { MULTIMEDIA_MAXIMO_POR_MES } from '@aquagestion/contratos';
import { z } from 'zod';
import { esErrorDeApi, ErrorDeApi } from '../../api/cliente';
import { mensajeGeneral, TEXTO_ALUMNO_NO_ENCONTRADO } from '../../lib/errores';
import { FOTO_MEGABYTES_MAXIMOS } from '../foto/validacion';

/** Los textos de las fotos, el consentimiento de imagen y la galería (spec 014a, criterios 28 a 30). Todo en español y sin códigos. */

export const TEXTO_SIN_FOTOS = 'Todavía no hay fotos.';
export const TEXTO_SIN_FOTOS_DEL_ALUMNO = 'Todavía no hay fotos de este alumno.';
export const TEXTO_FOTOS_PENDIENTES =
  'Las fotos que subas quedan pendientes: la familia las verá cuando recepción las apruebe.';
export const TEXTO_FOTO_RECHAZADA = 'La foto se borró.';
export const TEXTO_FOTO_BORRADA = 'Se borró la foto.';
export const TEXTO_FOTO_YA_NO_ESTABA = 'Esa foto ya no estaba. Actualizamos la lista.';
/** El 404 al borrar de un entrenador: la API no distingue una foto que ya no está de una que subió otra persona (041b, criterio 44). */
export const TEXTO_NO_SE_PUDO_BORRAR_AJENA =
  'No se pudo borrar: la foto ya no está o la subió otra persona. Actualizamos la lista.';
export const TEXTO_AUTORIZAR_EN_RECEPCION =
  'Para que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.';
export const TEXTO_FOTO_NO_CARGA = 'No se pudo cargar la foto.';
export const TEXTO_SOLO_JPG_PNG = 'La foto debe ser un archivo JPG o PNG.';
export const TEXTO_NO_SE_PUDO_ACHICAR = `No pudimos achicar la foto por debajo de ${FOTO_MEGABYTES_MAXIMOS} MB. Elige otra.`;

/** Sin autorización de uso de imagen no se puede subir (criterio 11). Quien puede registrarla (recepción, administrador) la tiene en la misma página. */
export function textoSinConsentimiento(nombre: string, puedeRegistrar: boolean): string {
  return puedeRegistrar
    ? `${nombre} no tiene autorización de uso de imagen. Regístrala en la sección «Uso de imagen» de esta página.`
    : `${nombre} no tiene autorización de uso de imagen. Pide a recepción que la registre.`;
}

/** «3 de 20 este mes». */
export function textoDeSubidasDelMes(usadas: number, maximo: number): string {
  return `${usadas} de ${maximo} este mes`;
}

export function mensajeDeLasFotos(error: unknown): string {
  if (esErrorDeApi(error, 404)) return TEXTO_ALUMNO_NO_ENCONTRADO;
  return mensajeGeneral(error);
}

export function mensajeDeMisFotos(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos tus fotos. Acércate a recepción.';
  return mensajeGeneral(error);
}

const detallesLimiteSchema = z.looseObject({ maximo: z.number().int().positive().optional() });

function maximoDe(error: unknown): number {
  if (!(error instanceof ErrorDeApi)) return MULTIMEDIA_MAXIMO_POR_MES;
  const detalles = detallesLimiteSchema.safeParse(error.detalles);
  return (detalles.success ? detalles.data.maximo : undefined) ?? MULTIMEDIA_MAXIMO_POR_MES;
}

/** Lo que se dice si una foto no se pudo subir (criterios 9 a 13). */
export function mensajeDeSubida(error: unknown, nombre: string, puedeRegistrar: boolean): string {
  if (esErrorDeApi(error, 409, 'LIMITE_DE_MULTIMEDIA')) {
    return `${nombre} ya tiene las ${maximoDe(error)} fotos de este mes. Borra alguna para subir otra.`;
  }
  if (esErrorDeApi(error, 409, 'SIN_CONSENTIMIENTO_DE_IMAGEN')) return textoSinConsentimiento(nombre, puedeRegistrar);
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) return `${nombre} está inactivo: no se pueden subir fotos.`;
  if (esErrorDeApi(error, 409, 'SUBIDA_EN_CURSO'))
    return 'Esta foto todavía se está guardando. Vuelve a intentar en un momento.';
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) return 'Esta foto ya se había subido antes. Actualizamos la lista.';
  if (esErrorDeApi(error, 400, 'IMAGEN_NO_VALIDA')) return 'La imagen no es válida. Elige otra foto JPG o PNG.';
  if (esErrorDeApi(error, 413)) return `La foto pesa más de ${FOTO_MEGABYTES_MAXIMOS} MB. Elige una más liviana.`;
  if (esErrorDeApi(error, 404)) return `No encontramos a ${nombre}. Actualizamos la lista.`;
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede subir fotos.';
  return mensajeGeneral(error);
}

/** Un error que no se arregla volviendo a enviar la misma foto: se quita de la cola. Los demás (red, servidor, subida en curso) sí se pueden reintentar con la misma clave. */
export function esSubidaSinReintento(error: unknown): boolean {
  return (
    esErrorDeApi(error, 400) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 413) ||
    (esErrorDeApi(error, 409) && !esErrorDeApi(error, 409, 'SUBIDA_EN_CURSO'))
  );
}

/** Un error que vale para todo el lote (el alumno, el permiso, el consentimiento o el límite): las demás fotos tampoco se subirían, así que se corta. */
export function esSubidaQueCortaElLote(error: unknown): boolean {
  return (
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 409, 'LIMITE_DE_MULTIMEDIA') ||
    esErrorDeApi(error, 409, 'SIN_CONSENTIMIENTO_DE_IMAGEN') ||
    esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')
  );
}

/** Lo que se dice si no se pudo borrar. Un 404 no es un error: la foto ya no estaba (criterio 21; DT-17). */
export function mensajeDeBorrar(error: unknown): string {
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede borrar fotos.';
  return mensajeGeneral(error);
}

/** Lo que se dice si no se pudo registrar el consentimiento. */
export function mensajeDeConsentimiento(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos a este alumno. Actualizamos la página.';
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede registrar el uso de imagen.';
  return mensajeGeneral(error);
}

export function mensajeDeLaConsulta(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos el uso de imagen de este alumno.';
  return mensajeGeneral(error);
}

/** Las descargas de «Mis fotos» (lote 037, criterios 8.1 a 8.3). */
export function mensajeDeDescarga(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'Esta foto ya no está disponible: puede que la hayan borrado.';
  return 'No se pudo descargar la foto. Inténtalo de nuevo.';
}

export function mensajeDeDescargaDeTodas(): string {
  return 'No se pudo preparar la descarga. Inténtalo de nuevo o descarga las fotos una por una.';
}

export function textoDeFotosOmitidas(cantidad: number): string {
  return `No se pudo incluir ${cantidad} foto(s): puede que las hayan borrado.`;
}
