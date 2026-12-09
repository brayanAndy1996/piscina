import {
  type EstadoRecomendacion,
  NIVELES,
  NOMBRE_NIVEL,
  type NivelNatacion,
  formatearTiempo,
} from '@aquagestion/contratos';
import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';
import { capitalizar, formatearMes } from '../../lib/fechas';

/** Los textos de las evaluaciones y los cambios de nivel (spec 013, criterios 27 a 29). Todo en español y sin códigos. */

export const TEXTO_SIN_EVALUAR = 'Sin evaluar';
export const TEXTO_NO_ES_SU_ALUMNO = 'No encontramos a este alumno entre los tuyos.';
export const TEXTO_SIN_EVALUACIONES_ALUMNO = 'Tu entrenador todavía no registró evaluaciones.';
export const TEXTO_SIN_EVALUACIONES = 'Todavía no hay evaluaciones de este alumno.';
export const TEXTO_MES_TERMINO = 'El mes terminó: esta evaluación ya no se puede guardar.';
export const TEXTO_YA_RESUELTA = 'Otra persona ya la resolvió.';
export const TEXTO_SIN_PENDIENTES = 'No hay recomendaciones de cambio de nivel por resolver.';

/** «Intermedio» o «Sin evaluar». */
export function textoDeNivel(nivel: NivelNatacion | null): string {
  return nivel === null ? TEXTO_SIN_EVALUAR : NOMBRE_NIVEL[nivel];
}

/** La posición del nivel entre los tres, en el orden de `NIVELES`: Básico 1, Intermedio 2, Avanzado 3 (spec 021c, criterio 91; DT-47). */
export function posicionDelNivel(nivel: NivelNatacion): number {
  return NIVELES.indexOf(nivel) + 1;
}

/** «Noviembre de 2026»: un mes `AAAA-MM` con mayúscula inicial, para un título. */
export function tituloDelMes(mes: string): string {
  return capitalizar(formatearMes(mes));
}

/** Un tiempo en centésimas como se escribe en el campo: `1845` → «18,45» y `6530` → «1:05,30». */
export function tiempoParaEscribir(centesimas: number): string {
  return formatearTiempo(centesimas).replace(/ s$/, '');
}

export const ETIQUETA_ESTADO_RECOMENDACION: Readonly<Record<EstadoRecomendacion, string>> = {
  PENDIENTE: 'Pendiente',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
};

export const COLOR_ESTADO_RECOMENDACION = {
  PENDIENTE: 'ambar',
  APROBADA: 'verde',
  RECHAZADA: 'rojo',
} as const satisfies Readonly<Record<EstadoRecomendacion, string>>;

const detallesSchema = z.looseObject({ mes: z.string().optional(), estado: z.string().optional() });

function detallesDeError(error: unknown) {
  if (!esErrorDeApi(error, 409)) return {};
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data : {};
}

/** El mes en curso que trae un 409 `MES_CAMBIO`, si lo trae. */
export function mesDeMesCambio(error: unknown): string | null {
  return esErrorDeApi(error, 409, 'MES_CAMBIO') ? (detallesDeError(error).mes ?? null) : null;
}

export function mensajeDelProgreso(error: unknown): string {
  if (esErrorDeApi(error, 404)) return TEXTO_NO_ES_SU_ALUMNO;
  return mensajeGeneral(error);
}

export function mensajeDelProgresoDelPersonal(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos el progreso de este alumno.';
  return mensajeGeneral(error);
}

export function mensajeDeMiProgreso(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos tu progreso. Acércate a recepción.';
  return mensajeGeneral(error);
}

/** Lo que se dice si guardar la evaluación falla por algo que no es de un campo. */
export function mensajeDeGuardarEvaluacion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'MES_CAMBIO')) return TEXTO_MES_TERMINO;
  if (esErrorDeApi(error, 404)) return TEXTO_NO_ES_SU_ALUMNO;
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede guardar evaluaciones.';
  return mensajeGeneral(error);
}

/** Un error que ya no se arregla volviendo a intentar: el mes terminó o el alumno ya no es suyo. */
export function esGuardadoSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'MES_CAMBIO') || esErrorDeApi(error, 404) || esErrorDeApi(error, 403);
}

export function mensajeDeRecomendar(error: unknown): string {
  if (esErrorDeApi(error, 409, 'RECOMENDACION_PENDIENTE')) {
    return 'Este alumno ya tiene una recomendación pendiente. Recepción la resolverá antes de que puedas hacer otra.';
  }
  if (esErrorDeApi(error, 409, 'NIVEL_IGUAL_AL_ACTUAL')) return 'El alumno ya está en ese nivel. Elige otro.';
  if (esErrorDeApi(error, 404)) return TEXTO_NO_ES_SU_ALUMNO;
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede recomendar cambios de nivel.';
  return mensajeGeneral(error);
}

/** Un error de la recomendación que no se arregla volviendo a enviar. */
export function esRecomendacionSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'RECOMENDACION_PENDIENTE') || esErrorDeApi(error, 404) || esErrorDeApi(error, 403);
}

/** Si la recomendación ya la resolvió otra persona (409 `SOLICITUD_YA_RESUELTA`) o ya no existe (404): la web recarga la bandeja. */
export function esResolucionYaHecha(error: unknown): boolean {
  return esErrorDeApi(error, 409, 'SOLICITUD_YA_RESUELTA') || esErrorDeApi(error, 404);
}

export function mensajeDeResolver(error: unknown): string {
  if (esErrorDeApi(error, 409, 'SOLICITUD_YA_RESUELTA')) return TEXTO_YA_RESUELTA;
  if (esErrorDeApi(error, 404)) return 'Esta recomendación ya no existe.';
  if (esErrorDeApi(error, 409, 'NIVEL_DESACTUALIZADO')) {
    return 'El nivel del alumno cambió desde que el entrenador hizo la recomendación. Recházala y pídele que haga otra.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) {
    return 'El alumno está inactivo, así que no se puede cambiar su nivel. Puedes rechazar la recomendación.';
  }
  if (esErrorDeApi(error, 403)) return 'Tu rol no puede resolver cambios de nivel.';
  return mensajeGeneral(error);
}

/** El aviso al aprobar (criterio 29). */
export function avisoDeAprobacion(nombre: string, nivel: NivelNatacion): string {
  return `El nivel de ${nombre} ahora es ${NOMBRE_NIVEL[nivel]}. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.`;
}
