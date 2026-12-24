import type { NivelNatacion } from '@aquagestion/contratos';

/**
 * Validación del horario elegido (spec 005, criterio 15 b; HU-02, RN-07, RN-08, D-15, DR-2 de 004; 038b, criterios 23 y 25). Funciones puras. El horario es de día y hora: el cupo y las clases no las
 * deciden. Que no haya dos días iguales y que sean de lunes a sábado en un bloque lo exige el contrato (400).
 */

export interface PlanParaSeleccion {
  vecesPorSemana: number;
  diasPermitidos: readonly number[];
  franjasPermitidas: readonly string[];
  nivelesAplicables: readonly NivelNatacion[];
}

export interface DiaYHoraElegidos {
  diaSemana: number;
  horaInicio: string;
}

export interface ErrorDeSeleccion {
  campo: string;
  mensaje: string;
}

export const MENSAJE_UNA_SOLA_HORA = 'Elige una sola hora para todos los días.';

/** ¿El plan se ofrece para ese nivel? (El estado del plan —activo y vigente hoy— lo decide `estadoDelPlan`.) */
export function planAplicaAlNivel(plan: Pick<PlanParaSeleccion, 'nivelesAplicables'>, nivel: NivelNatacion): boolean {
  return plan.nivelesAplicables.includes(nivel);
}

/**
 * Los errores del horario, o una lista vacía si es válido: exactamente `vecesPorSemana` días, cada uno en `diasPermitidos` y su hora en `franjasPermitidas`. `campo` es el campo de la lista en la
 * petición (`inscripcion.horario` en el envío y `horario` en las demás); los errores de un elemento llevan su posición (`horario.2`). Con `unaSolaHora` (el formulario público sin sesión de recepción,
 * criterio 25), además todos los días deben ser a la misma hora.
 */
export function validarHorario(
  plan: PlanParaSeleccion,
  horario: readonly DiaYHoraElegidos[],
  campo: string,
  { unaSolaHora = false }: { unaSolaHora?: boolean } = {},
): ErrorDeSeleccion[] {
  const errores: ErrorDeSeleccion[] = [];
  if (horario.length !== plan.vecesPorSemana) {
    errores.push({
      campo,
      mensaje:
        plan.vecesPorSemana === 1 ? 'Elige exactamente 1 día.' : `Elige exactamente ${plan.vecesPorSemana} días.`,
    });
  }
  horario.forEach((fila, posicion) => {
    if (!plan.diasPermitidos.includes(fila.diaSemana)) {
      errores.push({ campo: `${campo}.${posicion}`, mensaje: 'El plan no permite clases ese día.' });
    }
    if (!plan.franjasPermitidas.includes(fila.horaInicio)) {
      errores.push({ campo: `${campo}.${posicion}`, mensaje: 'El plan no permite clases a esa hora.' });
    }
  });
  if (unaSolaHora && new Set(horario.map((fila) => fila.horaInicio)).size > 1) {
    errores.push({ campo, mensaje: MENSAJE_UNA_SOLA_HORA });
  }
  return errores;
}
