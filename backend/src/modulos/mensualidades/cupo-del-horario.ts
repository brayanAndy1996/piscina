import type { TransaccionAcademia } from '../../infraestructura/prisma';
import {
  claveDeDiaYHora,
  leerOcupacionDeUnMes,
  type DiaYHoraDeCupo,
  ocupadosDe,
  ocupadosSinCierresDe,
} from '../matriculas';
import { cupoLibre } from './dominio/cupo';
import { horarioDeLaTitularidad } from './lectura';

/**
 * El cupo libre de unos días y horas para el alumno que renueva o cambia el horario de una matrícula (spec 010c, criterios 36 y 46; 038b, criterio 27; D-06, DT-4, DT-38). Lo usan el registro y la oferta
 * de la renovación, el cambio (que exige 1 o más en las horas que entran) y la lectura que alimenta la pantalla (que muestra el cupo recortado a 0): una sola cuenta, para que lo que la pantalla muestra y
 * lo que se decide no puedan diverger.
 *
 * Sin bloquear nada: quien escribe ya llamó a `bloquearHorasParaCupo` antes de contar. El cupo libre es el de la definición «Cupo libre» sin contar la matrícula que se cambia: en los días y horas que la
 * matrícula ya tiene (`propias`), su propio lugar se resta de la ocupación. En el mes siguiente, las reservas de prioridad restan a quien no es titular de ese día y hora y no a quien sí lo es (la
 * matrícula de M `VIGENTE` que lo incluye). Solo al **renovar**, al titular no le ocupan lugar en su propio día y hora los afectados de una recuperación de cierre (criterio 30 b); en un cambio de
 * horario o de nivel de una matrícula que ya tiene, sí, y hacia una hora que recibe la recuperación de un cierre de ese mes se le restan las reservas como a alguien nuevo.
 */

export interface EntradaDelCupoDelHorario {
  readonly alumnoId: string;
  /** El mes de la matrícula que se renueva o se cambia. */
  readonly mesDeLaMatricula: { readonly anio: number; readonly mes: number };
  /** El mes en curso de Lima (M) con el «ahora» de la operación. */
  readonly mesEnCurso: { readonly anio: number; readonly mes: number };
  readonly ahora: Date;
  /** Los días y horas que se miran. */
  readonly horario: readonly DiaYHoraDeCupo[];
  /** El cupo de cada una de esas horas (leído con bloqueo al escribir, sin él en las lecturas); sin él, la hora está cerrada. */
  readonly cupos: ReadonlyMap<string, number>;
  /** `true` en la renovación (su oferta y su registro); `false` en un cambio de horario o de nivel. */
  readonly renovacion: boolean;
  /** Las claves (`día@HH:MM`) que la matrícula que se cambia ya tiene: su propio lugar no cuenta. */
  readonly propias: ReadonlySet<string>;
}

export interface CuposDelHorario {
  /** El cupo libre de cada día y hora (`día@HH:MM`), que puede ser menor que 0 si el cupo bajó por debajo de los inscritos (DR-5 de 004). */
  readonly cupoLibrePorClave: ReadonlyMap<string, number>;
  /** ¿El mes de la matrícula es el mes siguiente a M? */
  readonly esMesSiguiente: boolean;
  /** Las claves en las que el alumno es titular de prioridad; vacío si la matrícula no es del mes siguiente. */
  readonly titulares: ReadonlySet<string>;
}

export async function cuposDelHorario(
  tx: TransaccionAcademia,
  entrada: EntradaDelCupoDelHorario,
): Promise<CuposDelHorario> {
  const { mesDeLaMatricula, mesEnCurso, ahora } = entrada;
  const esMesSiguiente = mesDeLaMatricula.anio !== mesEnCurso.anio || mesDeLaMatricula.mes !== mesEnCurso.mes;
  const titulares = esMesSiguiente ? await horarioDeLaTitularidad(tx, entrada.alumnoId, mesEnCurso) : new Set<string>();
  const cupoLibrePorClave = new Map<string, number>();
  if (entrada.horario.length === 0) return { cupoLibrePorClave, esMesSiguiente, titulares };
  const horas = [...new Set(entrada.horario.map((fila) => fila.horaInicio))];
  const { ocupacion, conRecuperacionDeCierre } = await leerOcupacionDeUnMes(tx, horas, mesDeLaMatricula, ahora, {
    conCierresDelMes: !entrada.renovacion && esMesSiguiente,
  });
  // En un cambio de horario o de nivel, quien va hacia una hora que recibe la recuperación de un cierre de ese mes se mide como alguien nuevo (criterio 30 b): también se le restan las reservas.
  const titularidad = new Set(
    [...titulares].filter((clave) => entrada.propias.has(clave) || !conRecuperacionDeCierre.has(clave)),
  );
  for (const fila of entrada.horario) {
    const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
    const esTitular = titularidad.has(clave);
    const ocupados =
      entrada.renovacion && esTitular ? ocupadosSinCierresDe(ocupacion.get(clave)) : ocupadosDe(ocupacion.get(clave));
    cupoLibrePorClave.set(
      clave,
      cupoLibre({
        cupo: entrada.cupos.get(fila.horaInicio) ?? 0,
        ocupacion: ocupados - (entrada.propias.has(clave) ? 1 : 0),
        reservas: ocupacion.get(clave)?.reservas ?? 0,
        esTitular,
        esMesSiguiente,
      }),
    );
  }
  return { cupoLibrePorClave, esMesSiguiente, titulares: titularidad };
}
