import { type MesDeCalendario, mesSiguiente } from './ventana';

/**
 * Las decisiones puras del cambio de horario de una matrícula (spec 010c, criterios 35 y 37; HU-03, RN-08, DT-15, DT-16). Sin base de datos ni reloj
 * propio: reciben lo que la transacción ya leyó con los bloqueos tomados.
 */

/** Lo que importa de la matrícula para saber si su horario se puede cambiar. */
export interface MatriculaParaCambiar {
  readonly anio: number;
  readonly mes: number;
  readonly estado: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  /** Nula en una matrícula pagada y en una renovación en verificación; con valor, es la reserva de 24 horas de la inscripción pública. */
  readonly reservaVenceEn: Date | null;
}

/**
 * ¿Se puede cambiar el horario de esta matrícula? Es de M (el mes en curso de Lima) o de M+1, y está `VIGENTE` o en verificación (`RESERVADA` sin
 * vencimiento). Una `FINALIZADA`, una `CANCELADA`, la de otro mes y una reserva de 24 horas no (criterio 35).
 */
export function sePuedeCambiarElHorario(matricula: MatriculaParaCambiar, mesEnCurso: MesDeCalendario): boolean {
  const siguiente = mesSiguiente(mesEnCurso);
  const esDeMesPermitido =
    (matricula.anio === mesEnCurso.anio && matricula.mes === mesEnCurso.mes) ||
    (matricula.anio === siguiente.anio && matricula.mes === siguiente.mes);
  if (!esDeMesPermitido) return false;
  if (matricula.estado === 'VIGENTE') return true;
  return matricula.estado === 'RESERVADA' && matricula.reservaVenceEn === null;
}

/** Un día y una hora de un horario. */
export interface DiaYHoraDeHorario {
  readonly diaSemana: number;
  readonly horaInicio: string;
}

export interface DiferenciaDeHorario {
  /** Los días y horas que la matrícula tiene y el pedido ya no incluye. */
  readonly salen: readonly DiaYHoraDeHorario[];
  /** Los del pedido que la matrícula todavía no tiene, en el orden pedido: son los que necesitan cupo. */
  readonly entran: readonly DiaYHoraDeHorario[];
  /** Los que están en los dos lados. */
  readonly seQuedan: readonly DiaYHoraDeHorario[];
}

const clave = (fila: DiaYHoraDeHorario): string => `${fila.diaSemana}@${fila.horaInicio}`;

/** Compara el horario actual con el pedido como conjuntos de día y hora (el orden no cuenta, DT-16). */
export function diferenciaDeHorario(
  actual: readonly DiaYHoraDeHorario[],
  pedido: readonly DiaYHoraDeHorario[],
): DiferenciaDeHorario {
  const antes = new Set(actual.map(clave));
  const despues = new Set(pedido.map(clave));
  const limpio = ({ diaSemana, horaInicio }: DiaYHoraDeHorario): DiaYHoraDeHorario => ({ diaSemana, horaInicio });
  return {
    salen: actual.filter((fila) => !despues.has(clave(fila))).map(limpio),
    entran: pedido.filter((fila) => !antes.has(clave(fila))).map(limpio),
    seQuedan: pedido.filter((fila) => antes.has(clave(fila))).map(limpio),
  };
}

/** El horario actual como lo guarda la auditoría del cambio (criterio 34): día, hora y nivel, por día y hora. */
export function horarioParaAuditar<T extends DiaYHoraDeHorario & { readonly nivel: string }>(
  horario: readonly T[],
): { diaSemana: number; horaInicio: string; nivel: string }[] {
  return horarioOrdenado(horario).map(({ diaSemana, horaInicio, nivel }) => ({ diaSemana, horaInicio, nivel }));
}

/** El horario por día y hora (el orden de las auditorías y de las comparaciones, criterio 23). Devuelve una copia. */
export function horarioOrdenado<T extends DiaYHoraDeHorario>(horario: readonly T[]): T[] {
  return [...horario].sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio));
}

/** ¿Dos horarios son el mismo conjunto de días y horas? */
export function mismoHorario(a: readonly DiaYHoraDeHorario[], b: readonly DiaYHoraDeHorario[]): boolean {
  const diferencia = diferenciaDeHorario(a, b);
  return diferencia.salen.length === 0 && diferencia.entran.length === 0 && a.length === b.length;
}
