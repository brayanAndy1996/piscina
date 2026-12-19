import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { claseVigenteEnMesSql } from '../clases';
import { cuposParaInscripcionNueva } from '../matriculas';
import { sinCupo } from './errores';
import type { FilasDelCobro } from './bloqueos';

/**
 * Cada clase de la matrícula debe tener lugar para esta matrícula, que no ocupa cupo mientras está cancelada (criterios 18 c y 41 de 007): se
 * usa al cobrar o subir un comprobante de una solicitud `PAGO_RECHAZADO`; el lugar es el de una inscripción nueva en el mes de la matrícula
 * (`cuposParaInscripcionNueva`: con las reservas de prioridad si es de M+1, 010d, criterio 10). Con las clases ya bloqueadas (`bloquearClasesParaCupo`). Si alguna
 * está llena, 409 `SIN_CUPO` con las clases sin cupo, en el orden de la matrícula. Una clase que no está vigente en el mes de la matrícula (031a, criterio 8 y 8 b, DT-3) cuenta como
 * sin cupo, igual que una llena: la regla completa de `claseVigenteEnMes` (activa y con el mes dentro de sus fechas) se lee de la fila ya bloqueada.
 */
export async function exigirCupoDeLaMatricula(
  tx: TransaccionAcademia,
  filas: FilasDelCobro,
  ahora: Date,
): Promise<void> {
  const mes = { anio: filas.matricula.anio, mes: filas.matricula.mes };
  const leidas = await tx.cliente.$queryRaw<{ id: string; aforo: number; vigente: boolean }[]>`
    SELECT id::text AS id, aforo::int AS aforo, ${claseVigenteEnMesSql('clases', mes)} AS vigente FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${[...filas.claseIds]}::uuid[])`;
  const clases = leidas.map(({ id, aforo }) => ({ id, aforo }));
  const fueraDeVigencia = new Set(leidas.filter((clase) => !clase.vigente).map((clase) => clase.id));
  // El cupo libre para una inscripción nueva en el mes de la matrícula (010d, DT-8 y DT-9): con las reservas de prioridad si es de M+1 respecto de
  // «ahora». La matrícula está `CANCELADA`, así que no cuenta en su propia ocupación.
  const cupos = await cuposParaInscripcionNueva(tx, clases, mes, ahora);
  const llenas = clases
    .filter((clase) => fueraDeVigencia.has(clase.id) || (cupos.get(clase.id) ?? 0) < 1)
    .map((clase) => clase.id);
  if (llenas.length > 0) throw sinCupo(filas.claseIds.filter((id) => llenas.includes(id)));
}
