// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`. No cambia lo que comprueban las pruebas que la usan.
import type { ClientBase } from 'pg';
import { conClienteComo, ejecutarComo, type RolPruebas } from './base-datos';
import type { Columnas } from './escenario-asistencia';
import { conSesionDeSuClase } from './horarios';

/**
 * Utilidades de las pruebas protegidas de la ronda 1 de la 017b (criterios 41 y 42, D-33 y M-2). Solo usan SQL y el catálogo de PostgreSQL: no importan nada de la implementación.
 * Cada comprobación de «existe la migración» falla con un mensaje claro cuando falta la funcionalidad, para que ninguna prueba pase o falle por casualidad con el esquema anterior.
 */

/** Falla con un mensaje claro si la migración `<marca>_recuperacion_fuera_de_una_por_dia` (criterio 41) no está aplicada. */
export async function exigirMigracionDeUnaPorDia(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relname = 'asistencias_una_por_recuperacion_key' AND c.relkind = 'i')::int AS indice,
            (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE t.tgname = 'asistencias_recuperacion_coherente' AND NOT t.tgisinternal)::int AS disparador`,
  );
  const fila = rows[0] as { indice: number; disparador: number };
  if (fila.indice === 0 || fila.disparador === 0) {
    throw new Error(
      'Falta la funcionalidad del criterio 41 (ronda 1 de la 017b): la migración `<marca>_recuperacion_fuera_de_una_por_dia` no está aplicada (el índice `asistencias_una_por_recuperacion_key` o el trigger `asistencias_recuperacion_coherente`).',
    );
  }
}

/** Falla con un mensaje claro si la migración `<marca>_recuperaciones_cierre_vigente` (criterio 42) no está aplicada. */
export async function exigirMigracionDeVigente(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT (SELECT count(*) FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = 'public.recuperaciones_cierre'::regclass AND a.attname = 'vigente' AND NOT a.attisdropped)::int AS columna,
            (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE t.tgname = 'recuperaciones_cierre_al_anular' AND NOT t.tgisinternal)::int AS disparador`,
  );
  const fila = rows[0] as { columna: number; disparador: number };
  if (fila.columna === 0 || fila.disparador === 0) {
    throw new Error(
      'Falta la funcionalidad del criterio 42 (ronda 1 de la 017b): la migración `<marca>_recuperaciones_cierre_vigente` no está aplicada (la columna `vigente` o el trigger `recuperaciones_cierre_al_anular`).',
    );
  }
}

export interface VigenciaDeRecuperacion {
  id: string;
  cierre_id: string;
  clase_id: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  vigente: boolean;
  cierre_estado: string;
}

/** Las recuperaciones de una academia con su `vigente` y el estado de su cierre (como dueño), de la más antigua a la más nueva. */
export async function leerVigencias(academiaId: string): Promise<VigenciaDeRecuperacion[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT r.id, r.cierre_id, r.clase_id, to_char(r.fecha, 'YYYY-MM-DD') AS fecha, r.vigente, z.estado::text AS cierre_estado
       FROM recuperaciones_cierre r JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
      WHERE r.academia_id = $1::uuid ORDER BY r.asignada_en, r.fecha, r.hora_inicio, r.id`,
    [academiaId],
    { academiaId },
  );
  return rows as VigenciaDeRecuperacion[];
}

/** El invariante del criterio 42: en toda la base, `vigente` es verdadero si y solo si el cierre de la recuperación está `VIGENTE`. Devuelve las filas que lo incumplen. */
export async function recuperacionesQueIncumplenLaInvariante(): Promise<string[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT r.id FROM recuperaciones_cierre r JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
      WHERE r.vigente IS DISTINCT FROM (z.estado = 'VIGENTE'::estado_cierre)`,
  );
  return (rows as { id: string }[]).map((fila) => fila.id);
}

const TIPO_DE_COLUMNA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  matricula_id: 'uuid',
  clase_id: 'uuid',
  nivel: 'nivel_natacion',
  hora_inicio: 'time',
  fecha: 'date',
  llegada_en: 'timestamptz',
  registrado_en: 'timestamptz',
  metodo: 'metodo_asistencia',
  tipo: 'tipo_asistencia',
  estado_llegada: 'estado_llegada',
  registrado_por: 'uuid',
  registro_posterior: 'boolean',
  motivo: 'text',
  clave_idempotencia: 'uuid',
};

/**
 * `INSERT` directo en `asistencias` como `rol`, con el contexto de la academia y la sesión de la base en `zona` (por ejemplo `Asia/Tokyo`): el error de PostgreSQL (con su `code` y su `constraint`) se
 * propaga tal cual. Sirve a las pruebas que exigen que la base juzgue «la ventana en Lima» sin depender de la zona de la sesión.
 */
export async function insertarAsistenciaEnZona(
  rol: RolPruebas,
  academiaId: string,
  zona: string,
  columnas: Columnas,
): Promise<void> {
  const todas: Columnas = await conSesionDeSuClase(academiaId, { academia_id: academiaId, ...columnas });
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => {
    const tipo = TIPO_DE_COLUMNA[nombre];
    if (tipo === undefined) throw new Error(`Columna desconocida en la utilidad de la ronda 1: ${nombre}`);
    return `$${i + 1}::${tipo}`;
  });
  await conClienteComo(rol, async (cliente: ClientBase) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
      await cliente.query(`SET LOCAL TIME ZONE '${zona.replace(/'/g, '')}'`);
      await cliente.query(
        `INSERT INTO asistencias (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
        Object.values(todas),
      );
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

/**
 * Anula un cierre como `rol` (con el contexto de la academia) y, en la MISMA transacción, lee el `vigente` de todas las recuperaciones de la academia. Si `confirmar` es falso, revierte
 * al final (la prueba solo mira lo que se ve dentro de la transacción). Devuelve lo leído dentro y, después de terminar, lo leído fuera.
 */
export async function anularYLeerVigencias(
  rol: RolPruebas,
  academiaId: string,
  cierreId: string,
  actorId: string,
  confirmar: boolean,
): Promise<{ dentro: VigenciaDeRecuperacion[]; fuera: VigenciaDeRecuperacion[] }> {
  const dentro = await conClienteComo(rol, async (cliente: ClientBase) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
      await cliente.query(
        `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = $3::uuid, anulado_en = TIMESTAMPTZ '2026-11-10 12:00:00-05', motivo_anulacion = 'Se anuló por una prueba',
                            actualizado_en = TIMESTAMPTZ '2026-11-10 12:00:00-05'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [academiaId, cierreId, actorId],
      );
      const { rows } = await cliente.query(
        `SELECT r.id, r.cierre_id, r.clase_id, to_char(r.fecha, 'YYYY-MM-DD') AS fecha, r.vigente, z.estado::text AS cierre_estado
           FROM recuperaciones_cierre r JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
          WHERE r.academia_id = $1::uuid ORDER BY r.asignada_en, r.fecha, r.hora_inicio, r.id`,
        [academiaId],
      );
      await cliente.query(confirmar ? 'COMMIT' : 'ROLLBACK');
      return rows as VigenciaDeRecuperacion[];
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
  return { dentro, fuera: await leerVigencias(academiaId) };
}
