import type { ResultadoDeSesionDeEntrenador } from '@aquagestion/contratos';
import type { ComponentProps } from 'react';
import { Insignia } from '../../../componentes/ui';

/** El resultado de una clase ya terminada de un entrenador, como lo dicen R6 y «Mi asistencia» (spec 035b, criterios 25 y 28). */
export const ETIQUETA_RESULTADO: Readonly<Record<ResultadoDeSesionDeEntrenador, string>> = {
  DICTADA: 'Dictada',
  REEMPLAZO: 'Reemplazo',
  FALTA: 'Falta',
};

const COLOR_DEL_RESULTADO: Readonly<Record<ResultadoDeSesionDeEntrenador, ComponentProps<typeof Insignia>['color']>> = {
  DICTADA: 'verde',
  REEMPLAZO: 'azul',
  FALTA: 'rojo',
};

export function InsigniaDeResultado({ resultado }: { resultado: ResultadoDeSesionDeEntrenador }) {
  return <Insignia color={COLOR_DEL_RESULTADO[resultado]}>{ETIQUETA_RESULTADO[resultado]}</Insignia>;
}
