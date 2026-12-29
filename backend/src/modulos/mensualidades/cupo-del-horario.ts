import type { TransaccionAcademia } from '../../infraestructura/prisma';
import {
  claveDeDiaYHora,
  type DiaYHoraDeCupo,
  leerOcupacionDeMeses,
  leerTitularidadDelAlumno,
  ocupadosDe,
  ocupadosSinCierresDe,
} from '../matriculas';
import { cupoLibre } from './dominio/cupo';
import { indiceDeMes } from './dominio/meses';
import { textoDelMes, type MesDeCalendario } from './dominio/ventana';

/**
 * El cupo libre de unos días y horas, en uno o varios meses, para el alumno que renueva o cambia el horario de una matrícula (spec 010c, criterios 36 y 46; 038b, criterio 27; 039c, criterios 31, 34, 37 y 42;
 * D-06, DT-4, DT-38). Lo usan el registro y la oferta de la renovación, el cambio (que exige 1 o más en las horas que entran) y la lectura que alimenta la pantalla (que muestra el cupo recortado a 0): una
 * sola cuenta, para que lo que la pantalla muestra y lo que se decide no puedan diverger. Todos los meses se leen en una sentencia.
 *
 * Sin bloquear nada: quien escribe ya llamó a `bloquearHorasParaCupo` antes de contar. El cupo libre es el de la definición «Cupo libre» sin contar la matrícula que se cambia: en los días y horas que la
 * matrícula ya tiene (`propias`), su propio lugar se resta de la ocupación. En un mes futuro, las reservas de prioridad restan a quien no es titular de ese día y hora en ese mes y no a quien sí lo es. Solo al
 * **renovar**, al titular no le ocupan lugar en su propio día y hora los afectados de una recuperación de cierre (criterio 30 b); en un cambio de horario o de nivel de una matrícula que ya tiene, sí, y hacia
 * una hora que recibe la recuperación de un cierre de ese mes se le restan las reservas como a alguien nuevo.
 */

export interface EntradaDelCupoDelHorario {
  readonly alumnoId: string;
  /** Los meses de las matrículas que se renuevan o se cambian. */
  readonly meses: readonly MesDeCalendario[];
  /** El mes en curso de Lima (M) con el «ahora» de la operación. */
  readonly mesEnCurso: MesDeCalendario;
  readonly ahora: Date;
  /** Los días y horas que se miran. */
  readonly horario: readonly DiaYHoraDeCupo[];
  /** El cupo de cada una de esas horas (leído con bloqueo al escribir, sin él en las lecturas); sin él, la hora está cerrada. */
  readonly cupos: ReadonlyMap<string, number>;
  /** `true` en la renovación (su oferta y su registro); `false` en un cambio de horario o de nivel. */
  readonly renovacion: boolean;
  /** Por índice de mes (`indiceDeMes`), las claves (`día@HH:MM`) que la matrícula que se cambia ya tiene: su propio lugar no cuenta. */
  readonly propias: ReadonlyMap<number, ReadonlySet<string>>;
}

export interface CuposDelHorario {
  /** El cupo libre de cada día y hora (`día@HH:MM`) en cada mes, en el orden de `meses`; puede ser menor que 0 si el cupo bajó por debajo de los inscritos (DR-5 de 004). */
  readonly libres: ReadonlyMap<string, readonly number[]>;
  /** Las claves en las que el alumno es titular de prioridad en cada mes, en el orden de `meses`. */
  readonly titulares: readonly ReadonlySet<string>[];
}

export async function cuposDelHorario(
  tx: TransaccionAcademia,
  entrada: EntradaDelCupoDelHorario,
): Promise<CuposDelHorario> {
  const { meses, mesEnCurso, ahora } = entrada;
  const indiceEnCurso = indiceDeMes(mesEnCurso);
  const libres = new Map<string, number[]>();
  if (entrada.horario.length === 0) return { libres, titulares: meses.map(() => new Set<string>()) };
  const titularidad = await leerTitularidadDelAlumno(tx, entrada.alumnoId, meses, ahora);
  const horas = [...new Set(entrada.horario.map((fila) => fila.horaInicio))];
  // Las asistencias sin pago del propio alumno no le quitan el lugar (043b, criterio 27): contará como su matrícula, una sola vez.
  const ocupaciones = await leerOcupacionDeMeses(tx, horas, meses, ahora, {
    conCierresDelMes: !entrada.renovacion,
    sinPagoDeAlumno: entrada.alumnoId,
  });
  const titulares: Set<string>[] = [];
  for (const mes of meses) {
    const indice = indiceDeMes(mes);
    const delMes = ocupaciones.get(textoDelMes(mes));
    const propias = entrada.propias.get(indice) ?? new Set<string>();
    // En un cambio de horario o de nivel, quien va hacia una hora que recibe la recuperación de un cierre de ese mes se mide como alguien nuevo (criterio 30 b): también se le restan las reservas.
    const esTitularEn = new Set(
      [...(titularidad.get(indice) ?? [])].filter(
        (clave) => entrada.renovacion || propias.has(clave) || !delMes?.conRecuperacionDeCierre.has(clave),
      ),
    );
    titulares.push(esTitularEn);
    for (const fila of entrada.horario) {
      const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
      const esTitular = esTitularEn.has(clave);
      const ocupacion = delMes?.ocupacion.get(clave);
      const ocupados = entrada.renovacion && esTitular ? ocupadosSinCierresDe(ocupacion) : ocupadosDe(ocupacion);
      const porMes = libres.get(clave) ?? [];
      porMes.push(
        cupoLibre({
          cupo: entrada.cupos.get(fila.horaInicio) ?? 0,
          ocupacion: ocupados - (propias.has(clave) ? 1 : 0),
          reservas: ocupacion?.reservas ?? 0,
          esTitular,
          esMesFuturo: indice > indiceEnCurso,
        }),
      );
      libres.set(clave, porMes);
    }
  }
  return { libres, titulares };
}

/** Los meses (`AAAA-MM`) sin lugar (cupo libre menor que 1) de un día y una hora, en el orden de `meses`. */
export function mesesSinLugar(porMes: readonly number[] | undefined, meses: readonly MesDeCalendario[]): string[] {
  return meses.filter((_mes, i) => (porMes?.[i] ?? 0) < 1).map(textoDelMes);
}
