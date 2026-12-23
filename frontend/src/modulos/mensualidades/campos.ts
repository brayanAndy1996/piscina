import { type ClaseDeLaOferta, type ClaseDeMensualidad, NOMBRE_DIA, type PlanPublico } from '@aquagestion/contratos';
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

/** Las filas unidas a una clase: las únicas que se pueden elegir y mandar en `claseIds`. */
export function conClase<T extends { id: string | null }>(clases: readonly T[]): (T & { id: string })[] {
  return clases.filter((clase): clase is T & { id: string } => clase.id !== null);
}

/** Las filas del horario sin clase con entrenador (038a, criterio 12). */
export function sinClase<T extends { id: string | null }>(clases: readonly T[]): T[] {
  return clases.filter((clase) => clase.id === null);
}

/**
 * Las clases de la oferta que sirven para un plan: las del nivel de la oferta (la API ya las filtra por el nivel del alumno) en los días y
 * franjas del plan, ordenadas por día y hora. Conserva `conPrioridad` y `cuposRestantes`. Las filas sin clase (038a) no se pueden elegir y no salen.
 */
export function clasesDelPlan(
  clases: readonly ClaseDeLaOferta[],
  plan: PlanPublico,
): (ClaseDeLaOferta & { id: string })[] {
  return conClase(clases)
    .filter(
      (clase) => plan.diasPermitidos.includes(clase.diaSemana) && plan.franjasPermitidas.includes(clase.horaInicio),
    )
    .sort(
      (a, b) => a.diaSemana - b.diaSemana || (a.horaInicio < b.horaInicio ? -1 : a.horaInicio > b.horaInicio ? 1 : 0),
    );
}

export function textoDeCupos(cupos: number): string {
  return cupos === 1 ? '1 cupo' : `${cupos} cupos`;
}
