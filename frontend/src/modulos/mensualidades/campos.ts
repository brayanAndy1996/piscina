import { type ClaseDeMensualidad, NOMBRE_DIA } from '@aquagestion/contratos';
import { SIN_ENTRENADOR } from '../../lib/entrenador';

/** «Lunes 18:00 a 19:00»: el día y la hora de una fila del horario. */
export function textoDeHorario(clase: Pick<ClaseDeMensualidad, 'diaSemana' | 'horaInicio' | 'horaFin'>): string {
  return `${NOMBRE_DIA[clase.diaSemana]} ${clase.horaInicio} a ${clase.horaFin}`;
}

/** Igual que `textoDeHorario`, avisando cuando ese día y hora no tienen clase con entrenador (038a, criterio 12). */
export function textoDeClase(clase: ClaseDeMensualidad): string {
  const texto = textoDeHorario(clase);
  return clase.id === null ? `${texto} (${SIN_ENTRENADOR.toLowerCase()})` : texto;
}
