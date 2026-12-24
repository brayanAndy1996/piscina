import { randomUUID } from 'node:crypto';
import type { NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { primerDiaDelMes, ultimoDiaDelMes, type MesDeCalendario } from '../mensualidades/dominio/ventana';
import { type DiaYHoraDelHorario, insertarHorario } from './horario';

export interface MatriculasDelCobro {
  readonly cobroId: string;
  readonly alumnoId: string;
  readonly planId: string;
  /** Los meses de la racha, en orden. */
  readonly meses: readonly MesDeCalendario[];
  /** La fecha de inicio de la primera: hoy si es el mes en curso, el día 1 si no. Las demás empiezan el día 1 de su mes. */
  readonly inicioDelPrimero: string;
  /** Las clases de UN mes: cada matrícula nace con todas. */
  readonly clasesTotales: number;
  /** Con valor, la reserva sin pagar vence entonces; `null` en una renovación (sin plazo). */
  readonly reservaVenceEn: Date | null;
  readonly horario: readonly DiaYHoraDelHorario[];
  readonly nivel: NivelNatacion;
  readonly ahora: Date;
}

/**
 * Las matrículas `RESERVADA` de un cobro, una por mes (039b y 039c, criterio 38): todas con el mismo vencimiento, el mismo horario y las clases completas del plan. El cobro ya debe estar escrito; el disparador diferido
 * comprueba al confirmar que están todas. Devuelve sus ids en el orden de los meses (el primero, el de la primera). Sin Nest ni bloqueos: quien escribe ya tomó sus horas.
 */
export async function insertarMatriculasDelCobro(
  tx: TransaccionAcademia,
  datos: MatriculasDelCobro,
): Promise<string[]> {
  // Los ids van en orden creciente con los meses: con el mismo `creado_en`, ordenar por id es ordenar por mes.
  const ids = datos.meses.map(() => randomUUID()).sort();
  const inicios = datos.meses.map((mes, i) => (i === 0 ? datos.inicioDelPrimero : primerDiaDelMes(mes)));
  const filas = await tx.cliente.$executeRaw`
    INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado, reserva_vence_en,
                            creado_en, actualizado_en)
    SELECT f.id, ${tx.academiaId}::uuid, ${datos.alumnoId}::uuid, ${datos.planId}::uuid, ${datos.cobroId}::uuid, f.anio, f.mes, f.inicio, f.fin, ${datos.clasesTotales}::smallint, 0,
           'RESERVADA'::estado_matricula, ${datos.reservaVenceEn}::timestamptz, ${datos.ahora}::timestamptz, ${datos.ahora}::timestamptz
      FROM unnest(${ids}::uuid[], ${datos.meses.map((m) => m.anio)}::smallint[], ${datos.meses.map((m) => m.mes)}::smallint[], ${inicios}::date[],
                  ${datos.meses.map(ultimoDiaDelMes)}::date[]) AS f(id, anio, mes, inicio, fin)`;
  if (filas !== ids.length) throw new Error('No se escribió una matrícula por cada mes del cobro.');
  for (const id of ids) await insertarHorario(tx, id, datos.horario, datos.nivel);
  return ids;
}
