import {
  type CampoDeLaEvaluacion,
  type Evaluacion,
  type EvaluacionParaNiveles,
  type NivelesPorEstilo,
  nivelesPorEstilo,
  type Recomendacion,
} from '@aquagestion/contratos';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import type { EvaluacionLeida, RecomendacionLeida } from './lectura';

/** Del modelo leído a lo que dicen los contratos: el mes como `AAAA-MM` y las fechas en ISO 8601 UTC. Sin ids. */

/** Los nueve campos como se leen de una evaluación confirmada o de una versión pendiente. */
export type CamposLeidos = Pick<EvaluacionLeida, CampoDeLaEvaluacion>;

/** Los nueve campos de la evaluación (los que el entrenador guarda), sin el mes ni quién la hizo. */
export function camposDeLaEvaluacion(fila: CamposLeidos) {
  return {
    crol: fila.crol,
    espalda: fila.espalda,
    pecho: fila.pecho,
    mariposa: fila.mariposa,
    resistencia: fila.resistencia,
    respiracion: fila.respiracion,
    tiempo25m: fila.tiempo25m,
    tiempo50m: fila.tiempo50m,
    observaciones: fila.observaciones,
  };
}

/** La evaluación como la devuelve el `PUT` y la lista (`evaluacionSchema`). */
export function aEvaluacion(fila: EvaluacionLeida): Evaluacion {
  return { mes: textoDelMes(fila), ...camposDeLaEvaluacion(fila), actualizadaEn: fila.actualizadaEn.toISOString() };
}

/** Los campos de la recomendación que comparten todas las respuestas. */
export function camposDeLaRecomendacion(fila: RecomendacionLeida) {
  return {
    estado: fila.estado,
    nivelActual: fila.nivelActual,
    nivelPropuesto: fila.nivelPropuesto,
    motivo: fila.motivo,
    motivoRechazo: fila.motivoRechazo,
    creadaEn: fila.creadaEn.toISOString(),
    resueltaEn: fila.resueltaEn === null ? null : fila.resueltaEn.toISOString(),
  };
}

/** La recomendación de las respuestas del `POST` y de la resolución (`recomendacionSchema`): con su id. */
export function aRecomendacion(fila: RecomendacionLeida): Recomendacion {
  return { id: fila.id, ...camposDeLaRecomendacion(fila) };
}

/** El nivel actual de cada estilo (criterio 13) con las evaluaciones leídas. */
export function estilosDe(evaluaciones: readonly EvaluacionLeida[]): NivelesPorEstilo {
  const paraNiveles: EvaluacionParaNiveles[] = evaluaciones.map((fila) => ({
    mes: textoDelMes(fila),
    actualizadaEn: fila.actualizadaEn.toISOString(),
    crol: fila.crol,
    espalda: fila.espalda,
    pecho: fila.pecho,
    mariposa: fila.mariposa,
  }));
  return nivelesPorEstilo(paraNiveles);
}
