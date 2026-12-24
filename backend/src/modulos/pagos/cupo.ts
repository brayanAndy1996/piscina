import { sinCupoEnHoras } from '../../comun/errores';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { claveDeDiaYHora, cuposParaInscripcionNueva } from '../matriculas';
import type { FilasDelCobro } from './bloqueos';

/**
 * Cada día y hora de la matrícula debe tener lugar para esta matrícula, que no ocupa cupo mientras está cancelada (criterios 18 c y 41 de 007; 038b, criterio 26): se usa al cobrar o subir un comprobante de
 * una solicitud `PAGO_RECHAZADO`; el lugar es el de una inscripción nueva en el mes de la matrícula (`cuposParaInscripcionNueva`: con las reservas de prioridad si es de M+1, 010d, criterio 10). Con las horas
 * ya bloqueadas (`cupos` son los que devolvió `bloquearHorasParaCupo`). Si alguno está lleno o su hora cerrada, 409 `SIN_CUPO` con los que no tienen lugar, en el orden de la matrícula. Que la clase esté
 * inactiva o fuera de vigencia no lo impide: queda sin entrenador.
 */
export async function exigirCupoDeLaMatricula(
  tx: TransaccionAcademia,
  filas: FilasDelCobro,
  cupos: ReadonlyMap<string, number>,
  ahora: Date,
): Promise<void> {
  const mes = { anio: filas.matricula.anio, mes: filas.matricula.mes };
  // La matrícula está `CANCELADA`, así que no cuenta en su propia ocupación.
  const libres = await cuposParaInscripcionNueva(tx, { horario: filas.horario, meses: [mes], cupos }, ahora);
  const llenas = filas.horario.filter(
    (fila) => (libres.get(claveDeDiaYHora(fila.diaSemana, fila.horaInicio)) ?? 0) < 1,
  );
  if (llenas.length > 0) throw sinCupoEnHoras(llenas);
}
