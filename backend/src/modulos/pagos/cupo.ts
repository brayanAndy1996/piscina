import { sinCupoEnHoras } from '../../comun/errores';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { claveDeDiaYHora, cuposParaInscripcionNueva } from '../matriculas';
import type { FilasDelCobro } from './bloqueos';

/**
 * Cada día y hora de cada mes del cobro debe tener lugar para su matrícula, que no ocupa cupo mientras está cancelada (criterios 18 c y 41 de 007; 038b, criterio 26; 039b, criterio 21): se usa al cobrar o subir un
 * comprobante de una solicitud `PAGO_RECHAZADO`; el lugar de cada mes es el de una inscripción nueva en ese mes, con el horario de ESE mes (`cuposParaInscripcionNueva`: con las reservas de prioridad si es de M+1,
 * 010d, criterio 10). Con las horas de todos los meses ya bloqueadas (`cupos` son los que devolvió `bloquearHorasParaCupo`). Si alguno está lleno o su hora cerrada, 409 `SIN_CUPO` con los que no tienen lugar,
 * por día y hora y, en un cobro de dos meses o más, con los meses de cada uno: es todo o nada. Que la clase esté inactiva o fuera de vigencia no lo impide: queda sin entrenador.
 */
export async function exigirCupoDelCobro(
  tx: TransaccionAcademia,
  filas: FilasDelCobro,
  cupos: ReadonlyMap<string, number>,
  ahora: Date,
): Promise<void> {
  const llenas = new Map<string, { diaSemana: number; horaInicio: string; meses: string[] }>();
  for (const matricula of filas.matriculas) {
    const mes = { anio: matricula.anio, mes: matricula.mes };
    // La matrícula está `CANCELADA`, así que no cuenta en su propia ocupación.
    const libres = await cuposParaInscripcionNueva(tx, { horario: matricula.horario, meses: [mes], cupos }, ahora);
    for (const fila of matricula.horario) {
      const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
      if ((libres.get(clave) ?? 0) >= 1) continue;
      const llena = llenas.get(clave) ?? { diaSemana: fila.diaSemana, horaInicio: fila.horaInicio, meses: [] };
      llena.meses.push(`${String(mes.anio).padStart(4, '0')}-${String(mes.mes).padStart(2, '0')}`);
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
