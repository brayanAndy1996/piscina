import {
  BLOQUES,
  type Bloque,
  DIAS_SEMANA,
  type DiaSemana,
  horaFinDe,
  type NivelNatacion,
} from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerCuposPorHora } from '../clases/cupo';
import { ocupaCupo } from './ocupacion';
import { claveDeDiaYHora, contarOcupacionPorHora, ocupadosDe } from './ocupacion-por-hora';

/** Un día y una hora de la semana del mes (spec 038b, criterios 35, 37 y 38): la única lectura del dashboard, R11 y la ocupación de la semana, para que las tres pantallas digan lo mismo. */
export interface HoraDeLaSemana {
  readonly diaSemana: DiaSemana;
  readonly horaInicio: Bloque;
  readonly horaFin: string;
  /** `null` si está cerrada. */
  readonly cupo: number | null;
  readonly pagados: number;
  readonly reservados: number;
  readonly extras: number;
  readonly ocupados: number;
  readonly libres: number;
}

/**
 * Cada día y hora abierta (los seis días) y las horas cerradas que tienen gente, por día y hora, con su ocupación del mes `mes`. `libres` nunca es negativo y en una hora cerrada es 0. Sin bloquear.
 */
export async function leerOcupacionDeLaSemana(
  tx: TransaccionAcademia,
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<HoraDeLaSemana[]> {
  const cupos = await leerCuposPorHora(tx);
  const ocupacion = await contarOcupacionPorHora(tx, null, mes, ahora);
  const filas: HoraDeLaSemana[] = [];
  for (const diaSemana of DIAS_SEMANA) {
    for (const horaInicio of BLOQUES) {
      const cupo = cupos.get(horaInicio) ?? null;
      const delDia = ocupacion.get(claveDeDiaYHora(diaSemana, horaInicio));
      const ocupados = ocupadosDe(delDia);
      if (cupo === null && ocupados === 0) continue;
      filas.push({
        diaSemana,
        horaInicio,
        horaFin: horaFinDe(horaInicio),
        cupo,
        pagados: delDia?.pagados ?? 0,
        reservados: delDia?.reservados ?? 0,
        extras: delDia?.extras ?? 0,
        ocupados,
        libres: cupo === null ? 0 : Math.max(0, cupo - ocupados),
      });
    }
  }
  return filas;
}

/** Los alumnos con una matrícula que ocupa en un mes y un horario sin clase con entrenador (038a: la vista), por nivel, día, hora y mes. */
export interface HorarioSinClaseDelMes {
  readonly nivel: NivelNatacion;
  readonly diaSemana: DiaSemana;
  readonly horaInicio: Bloque;
  readonly horaFin: string;
  /** `AAAA-MM`. */
  readonly mes: string;
  readonly alumnos: number;
  /** Cuántos tienen el pago pendiente (matrícula `RESERVADA`). */
  readonly pagoPendiente: number;
}

/**
 * Los horarios «sin entrenador asignado» desde el mes `desde` (038b, criterios 38 y 39; P4), por día, hora, nivel y mes. Lo usan la ocupación de la semana y los grupos de la lista de alumnos. Sin bloquear.
 */
export async function leerHorariosSinClase(
  tx: TransaccionAcademia,
  desde: { anio: number; mes: number },
  ahora: Date,
): Promise<HorarioSinClaseDelMes[]> {
  const filas = await tx.cliente.$queryRaw<
    {
      nivel: NivelNatacion;
      dia: number;
      hora: string;
      hora_fin: string;
      mes: string;
      alumnos: number;
      pendientes: number;
    }[]
  >`
    SELECT h.nivel::text AS nivel, h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora, to_char(h.hora_fin, 'HH24:MI') AS hora_fin,
           m.anio::text || '-' || lpad(m.mes::text, 2, '0') AS mes, count(*)::int AS alumnos,
           (count(*) FILTER (WHERE m.estado = 'RESERVADA'::estado_matricula))::int AS pendientes
      FROM horarios_con_clase h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.clase_id IS NULL
       AND (m.anio::int, m.mes::int) >= (${desde.anio}::int, ${desde.mes}::int) AND ${ocupaCupo(ahora)}
     GROUP BY h.nivel, h.dia_semana, h.hora_inicio, h.hora_fin, m.anio, m.mes
     ORDER BY h.dia_semana, h.hora_inicio, h.nivel, m.anio, m.mes`;
  return filas.map((fila) => ({
    nivel: fila.nivel,
    diaSemana: fila.dia as DiaSemana,
    horaInicio: fila.hora as Bloque,
    horaFin: fila.hora_fin,
    mes: fila.mes,
    alumnos: fila.alumnos,
    pagoPendiente: fila.pendientes,
  }));
}
