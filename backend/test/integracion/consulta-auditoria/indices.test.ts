import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';

// Spec 036, criterio 2 (prueba no protegida): la migración crea los índices de la consulta sin tocar ninguna fila ni perder los que ya existen.

const MIGRACION = path.resolve(
  __dirname,
  '../../../prisma/migrations/20261230120000_auditoria_inalterable/migration.sql',
);

/** Por tabla, `nombre del índice` -> columnas tal como las dice PostgreSQL. */
async function indicesDe(tabla: string): Promise<Map<string, string>> {
  const { rows } = await ejecutarComo(
    'propietario',
    "SELECT indexname, indexdef FROM pg_catalog.pg_indexes WHERE schemaname = 'public' AND tablename = $1",
    [tabla],
  );
  return new Map(
    (rows as { indexname: string; indexdef: string }[]).map((fila) => [
      fila.indexname,
      fila.indexdef.slice(fila.indexdef.indexOf('(')),
    ]),
  );
}

describe('criterio 2: los índices de la auditoría', () => {
  it('cada filtro tiene el suyo, por academia y en el orden de la lista; el de fecha sin id se reemplaza', async () => {
    const indices = await indicesDe('auditoria');
    expect(Object.fromEntries(indices)).toEqual({
      auditoria_pkey: '(id)',
      auditoria_academia_id_id_key: '(academia_id, id)',
      auditoria_academia_id_fecha_hora_id_idx: '(academia_id, fecha_hora DESC, id DESC)',
      auditoria_academia_id_actor_id_fecha_hora_id_idx: '(academia_id, actor_id, fecha_hora DESC, id DESC)',
      auditoria_academia_id_accion_fecha_hora_id_idx: '(academia_id, accion, fecha_hora DESC, id DESC)',
      auditoria_academia_id_entidad_entidad_id_fecha_hora_id_idx:
        '(academia_id, entidad, entidad_id, fecha_hora DESC, id DESC)',
    });
  });

  it('las clases particulares de un alumno tienen índice y conservan los que tenían', async () => {
    const nombres = [...(await indicesDe('clases_particulares')).keys()].sort();
    expect(nombres).toEqual([
      'clases_particulares_academia_id_alumno_id_idx',
      'clases_particulares_academia_id_clave_idempotencia_key',
      'clases_particulares_academia_id_entrenador_id_fecha_idx',
      'clases_particulares_academia_id_fecha_hora_inicio_idx',
      'clases_particulares_academia_id_id_alumno_id_key',
      'clases_particulares_academia_id_id_key',
      'clases_particulares_pkey',
    ]);
  });

  it('las fotos de un alumno, también las borradas, tienen índice', async () => {
    const indices = await indicesDe('multimedia');
    expect(indices.get('multimedia_academia_id_alumno_id_todas_idx')).toBe('(academia_id, alumno_id)');
    expect(indices.has('multimedia_academia_id_alumno_id_idx')).toBe(true);
  });

  it('la migración no escribe, cambia ni borra filas', () => {
    const sentencias = fs
      .readFileSync(MIGRACION, 'utf8')
      .split('\n')
      .filter((linea) => !linea.trimStart().startsWith('--'))
      .join('\n');
    expect(sentencias).not.toMatch(/\b(INSERT\s+INTO|DELETE\s+FROM|TRUNCATE|UPDATE\s+")/i);
  });
});
