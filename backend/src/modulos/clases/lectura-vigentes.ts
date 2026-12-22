import type { NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { sql, vacio } from '../../infraestructura/prisma';
import { claseVigenteEnMesSql } from './vigencia';
import type { MesDeVigencia } from './dominio/vigencia';

/**
 * Las clases de la grilla de un mes (spec 032 y 034b, DT-15): las vigentes en ese mes (`claseVigenteEnMesSql`: activas y dentro de su vigencia, D-40), con su aforo de ahora y los
 * nombres de su entrenador. La usan el dashboard (sin filtros) y el reporte R11 «Ocupación de aforo» (con ellos), para que las dos pantallas hablen de las mismas clases. Sin ordenar
 * (quien llama aplica `ordenDeClases`), sin bloquear y sin DNI ni datos de contacto del entrenador.
 */

export interface ClaseVigenteDelMes {
  readonly id: string;
  readonly nivel: NivelNatacion;
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly aforo: number;
  readonly entrenador: { readonly nombres: string; readonly apellidos: string };
}

/** Los filtros opcionales de la clase (R11): se combinan con «y»; `horaInicio` es `HH:MM`. */
export interface FiltrosDeClasesVigentes {
  readonly claseId?: string | undefined;
  readonly nivel?: NivelNatacion | undefined;
  readonly horaInicio?: string | undefined;
  readonly entrenadorId?: string | undefined;
}

interface FilaDeClaseVigente {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  aforo: number;
  nombres: string;
  apellidos: string;
}

export async function leerClasesVigentesDelMes(
  tx: TransaccionAcademia,
  mes: MesDeVigencia,
  filtros: FiltrosDeClasesVigentes = {},
): Promise<ClaseVigenteDelMes[]> {
  const porClase = filtros.claseId === undefined ? vacio : sql`AND c.id = ${filtros.claseId.toLowerCase()}::uuid`;
  const porNivel = filtros.nivel === undefined ? vacio : sql`AND c.nivel::text = ${filtros.nivel}::text`;
  const porHora =
    filtros.horaInicio === undefined ? vacio : sql`AND to_char(c.hora_inicio, 'HH24:MI') = ${filtros.horaInicio}::text`;
  const porEntrenador =
    filtros.entrenadorId === undefined ? vacio : sql`AND c.entrenador_id = ${filtros.entrenadorId.toLowerCase()}::uuid`;
  const filas = await tx.cliente.$queryRaw<FilaDeClaseVigente[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
           c.aforo::int AS aforo, u.nombres, u.apellidos
      FROM clases c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND ${claseVigenteEnMesSql('c', mes)} ${porClase} ${porNivel} ${porHora} ${porEntrenador}`;
  return filas.map((fila) => ({
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    aforo: fila.aforo,
    entrenador: { nombres: fila.nombres, apellidos: fila.apellidos },
  }));
}
