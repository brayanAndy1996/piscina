import { anioYMesEnLima } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { ocupaCupo } from '../matriculas';
import { mesSiguiente } from '../mensualidades/dominio/ventana';
import { estaLlena } from './dominio/aviso';

/**
 * El conteo del límite de alumnos (spec 049, «Definiciones» y criterios 6 a 9). Funciones sin Nest: cuentan sin bloquear; quien decide con ellas ya tomó el bloqueo de `bloqueo.ts`.
 * «Ahora» es el del reloj inyectable y M, el mes en curso de Lima: nunca `now()` de la base ni la zona del proceso.
 */

export interface ConsumoDeAlumnos {
  /** Alumnos activos: personas no inactivas con una matrícula `VIGENTE` de M o de M+1. Es lo único que se muestra. */
  readonly activos: number;
  /** Lugares tomados: además, las reservas vigentes de personas nuevas (`CLIENTE`) y los meses pagados posteriores a M+1 (D-47.1). Solo sirve para bloquear. */
  readonly tomados: number;
}

/** Cuenta por persona y no por matrícula, con una sola sentencia: quien tiene varios meses o pasa de reserva a pagado nunca cuenta dos veces. */
export async function contarParaElLimite(tx: TransaccionAcademia, ahora: Date): Promise<ConsumoDeAlumnos> {
  const enCurso = anioYMesEnLima(ahora);
  const siguiente = mesSiguiente(enCurso);
  const filas = await tx.cliente.$queryRaw<ConsumoDeAlumnos[]>`
    SELECT count(DISTINCT m.alumno_id) FILTER (
             WHERE m.estado = 'VIGENTE'::estado_matricula
               AND (m.anio, m.mes) <= (${siguiente.anio}::smallint, ${siguiente.mes}::smallint))::int AS activos,
           count(DISTINCT m.alumno_id) FILTER (
             WHERE m.estado = 'VIGENTE'::estado_matricula
                OR (a.estado = 'CLIENTE'::estado_alumno AND ${ocupaCupo(ahora)}))::int AS tomados
      FROM matriculas m
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND a.estado <> 'INACTIVO'::estado_alumno
       AND (m.anio, m.mes) >= (${enCurso.anio}::smallint, ${enCurso.mes}::smallint)`;
  return { activos: filas[0]?.activos ?? 0, tomados: filas[0]?.tomados ?? 0 };
}

/** El límite guardado de la academia de `tx`; sin fila o con `limite` nulo, `null` (sin límite). */
export async function leerLimite(tx: TransaccionAcademia): Promise<number | null> {
  const filas = await tx.cliente.$queryRaw<{ limite: number | null }[]>`
    SELECT limite FROM limites_alumnos WHERE academia_id = ${tx.academiaId}::uuid`;
  return filas[0]?.limite ?? null;
}

/** La única regla de «llena»: la usan el formulario y el envío, para que nunca digan cosas distintas. Sin límite no cuenta. */
export async function academiaLlena(tx: TransaccionAcademia, ahora: Date): Promise<boolean> {
  const limite = await leerLimite(tx);
  if (limite === null) return false;
  return estaLlena(limite, (await contarParaElLimite(tx, ahora)).tomados);
}
