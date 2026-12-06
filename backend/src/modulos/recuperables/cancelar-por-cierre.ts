import { sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import type { AuditoriaService } from '../auditoria';

/**
 * La cancelación de las recuperaciones agendadas por un cierre (spec 018b, criterio 35, DT-25; ataque ronda 1 de la 018b, F1 (a)). Este archivo no importa nada de `cierres`: `cierres.service.ts` lo importa
 * desde aquí (y no desde `index.ts`, que importa `cierres`, DT-13), así que la franja y el cierre se describen con tipos propios.
 *
 * Se usa en dos tiempos dentro de la transacción del registro de un cierre, después de la clave y antes de «ahora» (orden de bloqueos del criterio 35, DT-8):
 * 1. `bloquearAgendadasDeLaFranja`: las agendadas `AGENDADA` sin asistencia de la franja leídas sin bloquear (para saber sus alumnos, DT-19) → esos alumnos con `FOR UPDATE` en una sentencia ordenada por `id` →
 *    esas agendadas con `FOR UPDATE` por `id`, filtrando otra vez `AGENDADA` sin asistencia. Sin agendadas en la franja no toma ninguna fila.
 * 2. `cancelarAgendadasPorElCierre`: después del `INSERT` del cierre, las pasa a `CANCELADA` (`cancelada_en` es el mayor entre «ahora» y `agendada_en`) y deja una `RECUPERACION_AGENDADA_CANCELADA` por cada una.
 */

/** La franja de un cierre (la misma que lleva el cierre): una fecha de Lima, y todo el día o una hora de inicio y una de fin (`HH:MM`). */
export interface FranjaDeCierre {
  readonly fecha: string;
  readonly todoElDia: boolean;
  readonly horaInicio: string | null;
  readonly horaFin: string | null;
}

/** Una agendada tomada con `FOR UPDATE`: lo que hace falta para cancelarla y auditarla. */
export interface AgendadaDeLaFranja {
  readonly id: string;
  readonly habilitacionId: string;
  readonly claseId: string;
  readonly fecha: string;
}

/** El cierre que cancela: su id, su fecha y su motivo (el del cierre, sin su detalle). */
export interface CierreQueCancela {
  readonly id: string;
  readonly fecha: string;
  readonly motivo: 'FERIADO' | 'MANTENIMIENTO' | 'OTRO';
}

/** La condición de «la ocurrencia de la clase `c` en la fecha de la franja queda cerrada por ella»: todo el día, o la ventana de la clase se cruza con `[horaInicio, horaFin)`. */
function seCruzaConLaFranja(franja: FranjaDeCierre) {
  return franja.todoElDia
    ? sql`TRUE`
    : sql`(${franja.horaInicio}::time < c.hora_fin AND c.hora_inicio < ${franja.horaFin}::time)`;
}

const TEXTO_DEL_MOTIVO: Record<CierreQueCancela['motivo'], string> = {
  FERIADO: 'feriado',
  MANTENIMIENTO: 'mantenimiento',
  OTRO: 'otro motivo',
};

/** «Cierre del DD/MM/AAAA: feriado» (de 30 a 36 caracteres, dentro del `CHECK` de la cancelación). Sin el detalle del cierre. */
export function motivoDeCancelacionPorCierre(cierre: Pick<CierreQueCancela, 'fecha' | 'motivo'>): string {
  const [anio = '', mes = '', dia = ''] = cierre.fecha.split('-');
  return `Cierre del ${dia}/${mes}/${anio}: ${TEXTO_DEL_MOTIVO[cierre.motivo]}`;
}

/**
 * Toma, en el orden del criterio 35, los alumnos y las agendadas de la franja, y devuelve las agendadas bloqueadas (por `id`). Sin agendadas en la franja no bloquea ninguna fila y devuelve una lista vacía. Una
 * agendada que otra transacción canceló o asistió mientras se esperaba el bloqueo ya no entra: se vuelve a filtrar `AGENDADA` sin asistencia con lo confirmado.
 */
export async function bloquearAgendadasDeLaFranja(
  tx: TransaccionAcademia,
  franja: FranjaDeCierre,
): Promise<AgendadaDeLaFranja[]> {
  // 1. Los alumnos de esas agendadas, sin bloquear (DT-19).
  const alumnos = await tx.cliente.$queryRaw<{ alumno_id: string }[]>(
    sql`SELECT DISTINCT a.alumno_id::text AS alumno_id
          FROM recuperaciones_agendadas a
          JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.fecha = ${franja.fecha}::date
           AND a.estado = 'AGENDADA'::estado_recuperacion_agendada AND a.asistencia_id IS NULL
           AND ${seCruzaConLaFranja(franja)}
         ORDER BY 1`,
  );
  if (alumnos.length === 0) return [];
  // 2. Los alumnos con `FOR UPDATE`, en una sentencia ordenada por `id`: el orden `alumnos` → `recuperaciones_agendadas` de DT-8.
  await tx.cliente.$queryRaw`
    SELECT 1 AS bloqueado FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${alumnos.map((fila) => fila.alumno_id)}::uuid[])
     ORDER BY id
       FOR UPDATE`;
  // 3. Las agendadas con `FOR UPDATE` por `id`, filtrando otra vez con lo confirmado mientras se esperaba.
  const agendadas = await tx.cliente.$queryRaw<
    { id: string; habilitacion_id: string; clase_id: string; fecha: string }[]
  >(
    sql`SELECT a.id::text AS id, a.clase_recuperable_id::text AS habilitacion_id, a.clase_id::text AS clase_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha
          FROM recuperaciones_agendadas a
          JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.fecha = ${franja.fecha}::date
           AND a.estado = 'AGENDADA'::estado_recuperacion_agendada AND a.asistencia_id IS NULL
           AND ${seCruzaConLaFranja(franja)}
         ORDER BY a.id
           FOR UPDATE OF a`,
  );
  return agendadas.map((fila) => ({
    id: fila.id,
    habilitacionId: fila.habilitacion_id,
    claseId: fila.clase_id,
    fecha: fila.fecha,
  }));
}

/**
 * Pasa a `CANCELADA` las agendadas que `bloquearAgendadasDeLaFranja` tomó, con el motivo automático, el actor del cierre y `GREATEST(ahora, agendada_en)`, y deja en la misma transacción una
 * `RECUPERACION_AGENDADA_CANCELADA` por cada una (con el actor, la IP, el motivo y `cierreId`; sin DNI). Las que ya no están `AGENDADA` sin asistencia no se tocan ni se auditan. Devuelve cuántas canceló.
 */
export async function cancelarAgendadasPorElCierre(
  tx: TransaccionAcademia,
  auditoria: Pick<AuditoriaService, 'registrarEnAcademia'>,
  datos: {
    readonly agendadas: readonly AgendadaDeLaFranja[];
    readonly cierre: CierreQueCancela;
    readonly actorId: string;
    readonly ahora: Date;
    readonly ip: string | null;
  },
): Promise<number> {
  if (datos.agendadas.length === 0) return 0;
  const motivo = motivoDeCancelacionPorCierre(datos.cierre);
  const canceladas = await tx.cliente.$queryRaw<{ id: string }[]>`
    UPDATE recuperaciones_agendadas
       SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = ${datos.actorId}::uuid, cancelada_en = GREATEST(${datos.ahora}::timestamptz, agendada_en),
           motivo_cancelacion = ${motivo}::text, actualizado_en = ${datos.ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${datos.agendadas.map((agendada) => agendada.id)}::uuid[])
       AND estado = 'AGENDADA'::estado_recuperacion_agendada AND asistencia_id IS NULL
    RETURNING id::text AS id`;
  const ids = new Set(canceladas.map((fila) => fila.id));
  for (const agendada of datos.agendadas) {
    if (!ids.has(agendada.id)) continue;
    await auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: datos.actorId,
      accion: 'RECUPERACION_AGENDADA_CANCELADA',
      entidad: 'clase_recuperable',
      entidadId: agendada.habilitacionId,
      motivo,
      datosAntes: { estado: 'AGENDADA' },
      datosDespues: {
        estado: 'CANCELADA',
        recuperacionAgendadaId: agendada.id,
        claseId: agendada.claseId,
        fecha: agendada.fecha,
        cierreId: datos.cierre.id,
      },
      ip: datos.ip,
    });
  }
  return ids.size;
}
