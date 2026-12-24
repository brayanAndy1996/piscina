import { NOMBRE_NIVEL, type NivelNatacion, type TipoDeAprobacion } from '@aquagestion/contratos';
import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Los textos de la bandeja de aprobaciones (spec 041a, criterio 33). */

export const TEXTO_YA_RESUELTA = 'Otra persona ya la resolvió.';
export const TEXTO_OTRA_VERSION = 'El entrenador envió otra versión: revísala.';

export const TEXTO_SIN_PENDIENTES: Readonly<Record<TipoDeAprobacion | 'TODAS', string>> = {
  TODAS: 'No hay nada por aprobar.',
  NIVEL: 'No hay recomendaciones de cambio de nivel por resolver.',
  EVALUACION: 'No hay evaluaciones por aprobar.',
  COMENTARIO: 'No hay comentarios por aprobar.',
  FOTO: 'No hay fotos por aprobar.',
};

export const TEXTO_FOTO_YA_BORRADA = 'Ya la habían borrado.';

const detallesSchema = z.looseObject({ estado: z.string().optional() });

/** El estado que trae un 409 `SOLICITUD_YA_RESUELTA`, si lo trae. */
function estadoDelConflicto(error: unknown): string | null {
  if (!esErrorDeApi(error, 409, 'SOLICITUD_YA_RESUELTA')) return null;
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? (detalles.data.estado ?? null) : null;
}

/** Ya la resolvió otra persona, el entrenador envió otra versión (409) o ya no existe (404): volver a enviar no sirve. */
export function esResolucionYaHecha(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'SOLICITUD_YA_RESUELTA') || esErrorDeApi(error, 404);
}

/** Lo que se dice si aprobar, rechazar o anular falla. */
export function mensajeDeResolver(error: unknown, tipo: TipoDeAprobacion): string {
  if (esErrorDeApi(error, 409, 'SOLICITUD_YA_RESUELTA')) {
    const estado = estadoDelConflicto(error);
    if (estado === 'ELIMINADA') return TEXTO_FOTO_YA_BORRADA;
    return estado === 'REEMPLAZADA' ? TEXTO_OTRA_VERSION : TEXTO_YA_RESUELTA;
  }
  if (esErrorDeApi(error, 404)) {
    if (tipo === 'FOTO') return 'Esta foto ya no existe.';
    return tipo === 'NIVEL' ? 'Esta recomendación ya no existe.' : 'Esto ya no existe.';
  }
  if (esErrorDeApi(error, 409, 'SIN_CONSENTIMIENTO_DE_IMAGEN')) {
    return 'El alumno ya no tiene autorización de uso de imagen: la foto no se puede aprobar.';
  }
  if (esErrorDeApi(error, 409, 'NIVEL_DESACTUALIZADO')) {
    return 'El nivel del alumno cambió desde que el entrenador hizo la recomendación. Recházala y pídele que haga otra.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) {
    if (tipo === 'FOTO') return 'El alumno está inactivo, así que no se puede aprobar la foto. Puedes rechazarla.';
    return tipo === 'NIVEL'
      ? 'El alumno está inactivo, así que no se puede cambiar su nivel. Puedes rechazar la recomendación.'
      : 'El alumno está inactivo, así que no se puede confirmar. Solo puedes rechazarlo.';
  }
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede aprobar ni rechazar.';
  return mensajeGeneral(error);
}

const fotosEnPalabras = (n: number) => (n === 1 ? '1 foto' : `${n} fotos`);

/** El aviso de «Aprobar las {n}» con las que sí se aprobaron (041b, criterio 48). */
export function avisoDeFotosAprobadas(nombre: string, cantidad: number): string {
  return `Aprobaste ${fotosEnPalabras(cantidad)} de ${nombre}. La familia ya ${cantidad === 1 ? 'la' : 'las'} ve.`;
}

/** El encabezado de las que no se pudieron aprobar, antes de la lista con cada motivo. */
export function avisoDeFotosSinAprobar(nombre: string, cantidad: number, total: number): string {
  return `No se ${cantidad === 1 ? 'pudo' : 'pudieron'} aprobar ${cantidad} de ${total} fotos de ${nombre}:`;
}

/** El aviso al aprobar un cambio de nivel (013, criterio 29). */
export function avisoDeAprobacion(nombre: string, nivel: NivelNatacion): string {
  return `El nivel de ${nombre} ahora es ${NOMBRE_NIVEL[nivel]}. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.`;
}
