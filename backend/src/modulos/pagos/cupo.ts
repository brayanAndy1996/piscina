import { sinCupoEnHoras } from '../../comun/errores';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { claveDeDiaYHora, cuposParaInscripcionNueva } from '../matriculas';
import type { FilasDelCobro } from './bloqueos';

/**
 * Cada día y hora de cada mes del cobro debe tener lugar para su matrícula, que no ocupa cupo mientras está cancelada (criterios 18 c y 41 de 007; 038b, criterio 26; 039b, criterio 21): se usa al cobrar o subir un
 * comprobante de una solicitud `PAGO_RECHAZADO`; el lugar de cada mes es el de una inscripción nueva en ese mes, con el horario de ESE mes (`cuposParaInscripcionNueva`: en un mes futuro, con las reservas de
 * prioridad, 010d, criterio 10; 039c). Todos los meses se leen en una sola sentencia. Con las horas de todos los meses ya bloqueadas (`cupos` son los que devolvió `bloquearHorasParaCupo`). Si alguno está lleno o su
 * hora cerrada, 409 `SIN_CUPO` con los que no tienen lugar, por día y hora y, en un cobro de dos meses o más, con los meses de cada uno: es todo o nada. Que la clase esté inactiva o fuera de vigencia no lo impide:
 * queda sin entrenador.
 */
export async function exigirCupoDelCobro(
  tx: TransaccionAcademia,
  filas: FilasDelCobro,
  cupos: ReadonlyMap<string, number>,
  ahora: Date,
): Promise<void> {
  const horario = new Map(
    filas.matriculas
      .flatMap((matricula) => matricula.horario)
      .map((fila) => [claveDeDiaYHora(fila.diaSemana, fila.horaInicio), fila]),
  );
  const meses = filas.matriculas.map((matricula) => ({ anio: matricula.anio, mes: matricula.mes }));
  // Las matrículas están `CANCELADA`, así que no cuentan en su propia ocupación.
  const libres = await cuposParaInscripcionNueva(tx, { horario: [...horario.values()], meses, cupos }, ahora);
  const llenas = new Map<string, { diaSemana: number; horaInicio: string; meses: string[] }>();
  for (const [i, matricula] of filas.matriculas.entries()) {
    for (const fila of matricula.horario) {
      const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
      if ((libres.get(clave)?.[i] ?? 0) >= 1) continue;
      const llena = llenas.get(clave) ?? { diaSemana: fila.diaSemana, horaInicio: fila.horaInicio, meses: [] };
      llena.meses.push(`${String(matricula.anio).padStart(4, '0')}-${String(matricula.mes).padStart(2, '0')}`);
      llenas.set(clave, llena);
    }
  }
  if (llenas.size === 0) return;
  const horas = [...llenas.values()].sort(
    (a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio),
  );
  throw sinCupoEnHoras(
    filas.cobro.meses >= 2 ? horas : horas.map(({ diaSemana, horaInicio }) => ({ diaSemana, horaInicio })),
  );
}
