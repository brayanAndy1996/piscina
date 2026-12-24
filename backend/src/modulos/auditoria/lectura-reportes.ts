import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Las dos lecturas acotadas de `auditoria` que usa el reporte R13 «Excepciones del administrador» (spec 034b, DT-13): los ajustes de monto de un cobro (039b: la acción conserva su nombre) y las autorizaciones de
 * asistencia en otro horario. Cada una lee una sola acción, con su academia (`tx.academiaId` y la RLS); la consulta general de la bitácora es de la 036. Sin bloquear. Los montos de
 * `datos_antes` y `datos_despues` se leen como texto (`->>`), nunca como número de coma flotante.
 */

/** Un ajuste de monto (`MATRICULA_MONTO_AJUSTADO`, 007): cuándo, quién, por qué y el monto ajustado antes y después, como texto. */
export interface AjusteDeMontoAuditado {
  readonly id: string;
  readonly fechaHora: Date;
  readonly cobroId: string;
  readonly actor: { readonly nombres: string; readonly apellidos: string } | null;
  readonly motivo: string | null;
  /** El ajuste previo (`datos_antes.montoAjustado`), o `null` si no había. */
  readonly montoAnterior: string | null;
  /** El monto ajustado que quedó (`datos_despues.montoAjustado`). */
  readonly montoAjustado: string | null;
}

interface FilaDeAjuste {
  id: string;
  fecha_hora: Date;
  cobro_id: string;
  actor_nombres: string | null;
  actor_apellidos: string | null;
  motivo: string | null;
  monto_anterior: string | null;
  monto_ajustado: string | null;
}

/**
 * Los ajustes de monto con la fecha de Lima de `fecha_hora` en `[desde, hasta]`, por instante e id: como mucho `limite` (quien llama pide uno más que su tope para saber si se pasó).
 * Cada vez que se ajusta es una fila (un ajuste repetido de la misma matrícula sale una vez por cada vez que se hizo, criterio 27).
 */
export async function leerAjustesDeMontoAuditados(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  limite: number,
): Promise<AjusteDeMontoAuditado[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeAjuste[]>`
    SELECT a.id::text AS id, a.fecha_hora, a.entidad_id AS cobro_id, u.nombres AS actor_nombres, u.apellidos AS actor_apellidos, a.motivo,
           a.datos_antes ->> 'montoAjustado' AS monto_anterior, a.datos_despues ->> 'montoAjustado' AS monto_ajustado
      FROM auditoria a
      LEFT JOIN usuarios u ON u.academia_id = a.academia_id AND u.id = a.actor_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.accion = 'MATRICULA_MONTO_AJUSTADO' AND a.entidad = 'cobro'
       AND (a.fecha_hora AT TIME ZONE 'America/Lima')::date BETWEEN ${rango.desde}::date AND ${rango.hasta}::date
     ORDER BY a.fecha_hora, a.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    id: fila.id,
    fechaHora: fila.fecha_hora,
    cobroId: fila.cobro_id,
    actor:
      fila.actor_nombres === null || fila.actor_apellidos === null
        ? null
        : { nombres: fila.actor_nombres, apellidos: fila.actor_apellidos },
    motivo: fila.motivo,
    montoAnterior: fila.monto_anterior,
    montoAjustado: fila.monto_ajustado,
  }));
}

/** Quién autorizó una asistencia en otro horario (`ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA`, 020) y con qué motivo. */
export interface AutorizacionDeOtroHorarioAuditada {
  readonly actor: { readonly nombres: string; readonly apellidos: string } | null;
  readonly motivo: string | null;
}

/**
 * La autorización de cada asistencia en otro horario de `asistenciaIds` (el `entidad_id` de la acción), por id de la asistencia. Una asistencia sin fila de auditoría no está en el mapa. Si
 * hubiera más de una fila para la misma asistencia, la más antigua.
 */
export async function leerAutorizacionesDeOtroHorario(
  tx: TransaccionAcademia,
  asistenciaIds: readonly string[],
): Promise<Map<string, AutorizacionDeOtroHorarioAuditada>> {
  const mapa = new Map<string, AutorizacionDeOtroHorarioAuditada>();
  if (asistenciaIds.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<
    { asistencia_id: string; actor_nombres: string | null; actor_apellidos: string | null; motivo: string | null }[]
  >`
    SELECT a.entidad_id AS asistencia_id, u.nombres AS actor_nombres, u.apellidos AS actor_apellidos, a.motivo
      FROM auditoria a
      LEFT JOIN usuarios u ON u.academia_id = a.academia_id AND u.id = a.actor_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.accion = 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA' AND a.entidad = 'asistencia'
       AND a.entidad_id = ANY(${[...asistenciaIds]}::text[])
     ORDER BY a.fecha_hora DESC, a.id DESC`;
  // De la más nueva a la más antigua, y gana la última que se escribe: la más antigua.
  for (const fila of filas) {
    mapa.set(fila.asistencia_id, {
      actor:
        fila.actor_nombres === null || fila.actor_apellidos === null
          ? null
          : { nombres: fila.actor_nombres, apellidos: fila.actor_apellidos },
      motivo: fila.motivo,
    });
  }
  return mapa;
}
