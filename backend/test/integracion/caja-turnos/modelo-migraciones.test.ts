// spec: 030-caja-por-turnos (pruebas protegidas)
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';

// Criterio 1 (crítico, D-39, D-17, D-23): dos migraciones nuevas, sin editar las aplicadas: `<marca>_concepto_ajuste` (solo `ALTER TYPE concepto_movimiento_caja ADD VALUE
// 'AJUSTE'`) y `<marca>_caja_por_turnos` (índices, `caja_corregida_id` con su llave compuesta, CHECK, triggers y privilegios). Los índices y los triggers los prueban
// `modelo-indices`, `modelo-trigger-dueno`, `modelo-no-reabre` y `modelo-checks-ajuste`; aquí, el catálogo: el valor del tipo, la columna y su llave, las migraciones y los privilegios.
// Criterio 6 (crítico, D-23): sin cambios en RLS ni en el resto: las políticas, `UNIQUE (academia_id, id)`, la clave por academia, un movimiento por pago y un cierre vigente por caja.

const RAIZ = path.resolve(__dirname, '..', '..', '..', 'prisma', 'migrations');

describe('criterio 1: las dos migraciones', () => {
  it('criterio 1: hay una migración *_concepto_ajuste y otra *_caja_por_turnos, en ese orden, y la primera solo agrega el valor AJUSTE al tipo', () => {
    const carpetas = fs
      .readdirSync(RAIZ, { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory())
      .map((entrada) => entrada.name)
      .sort();
    const ajuste = carpetas.filter((nombre) => /^\d{14}_concepto_ajuste$/.test(nombre));
    const turnos = carpetas.filter((nombre) => /^\d{14}_caja_por_turnos$/.test(nombre));

    expect(ajuste, 'falta la migración <marca>_concepto_ajuste').toHaveLength(1);
    expect(turnos, 'falta la migración <marca>_caja_por_turnos').toHaveLength(1);
    expect(carpetas.indexOf(ajuste[0] as string)).toBeLessThan(carpetas.indexOf(turnos[0] as string));

    const sinComentarios = (texto: string) =>
      texto
        .split('\n')
        .filter((linea) => !linea.trim().startsWith('--'))
        .join('\n');
    const primera = sinComentarios(fs.readFileSync(path.join(RAIZ, ajuste[0] as string, 'migration.sql'), 'utf8'));
    const segunda = sinComentarios(fs.readFileSync(path.join(RAIZ, turnos[0] as string, 'migration.sql'), 'utf8'));
    expect(primera).toMatch(/ALTER TYPE\s+"?concepto_movimiento_caja"?\s+ADD VALUE\s+'AJUSTE'/);
    expect(
      primera.replaceAll(/ALTER TYPE\s+"?concepto_movimiento_caja"?\s+ADD VALUE\s+'AJUSTE'\s*;/g, '').trim(),
      'la primera migración no hace nada más',
    ).toBe('');
    expect(segunda, 'el valor nuevo no se usa en la misma transacción que lo crea').not.toMatch(/ADD VALUE/);
  });

  it('criterio 1: concepto_movimiento_caja tiene el valor AJUSTE y conserva los demás', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = 'public.concepto_movimiento_caja'::pg_catalog.regtype ORDER BY e.enumlabel`,
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual([
      'AJUSTE',
      'CLASE_PARTICULAR',
      'EGRESO_MENOR',
      'INSCRIPCION',
      'MENSUALIDAD',
      'PAGO_ENTRENADOR',
    ]);
  });

  it('criterio 1: movimientos_caja.caja_corregida_id es uuid, admite nulos y tiene la llave compuesta (academia_id, caja_corregida_id) hacia cajas (academia_id, id) con RESTRICT', async () => {
    const columna = await ejecutarComo(
      'propietario',
      `SELECT a.attname::text AS nombre, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, NOT a.attnotnull AS admite_nulos
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = 'public.movimientos_caja'::pg_catalog.regclass AND a.attname = 'caja_corregida_id' AND NOT a.attisdropped`,
    );
    expect(columna.rows, 'falta la columna caja_corregida_id').toEqual([
      { nombre: 'caja_corregida_id', tipo: 'uuid', admite_nulos: true },
    ]);

    const llave = await ejecutarComo(
      'propietario',
      `SELECT k.conname::text AS nombre, k.confdeltype::text AS al_borrar, k.confupdtype::text AS al_cambiar,
              ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(k.conkey) WITH ORDINALITY AS c(n, ord)
                      JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = c.n ORDER BY c.ord) AS columnas,
              k.confrelid::pg_catalog.regclass::text AS destino,
              ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(k.confkey) WITH ORDINALITY AS c(n, ord)
                      JOIN pg_catalog.pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = c.n ORDER BY c.ord) AS columnas_destino
         FROM pg_catalog.pg_constraint k
        WHERE k.conrelid = 'public.movimientos_caja'::pg_catalog.regclass AND k.contype = 'f'
          AND k.conkey @> ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute a
                                  WHERE a.attrelid = 'public.movimientos_caja'::pg_catalog.regclass AND a.attname = 'caja_corregida_id')]`,
    );
    expect(llave.rows, 'falta la llave compuesta de caja_corregida_id').toHaveLength(1);
    expect(llave.rows[0]).toMatchObject({
      al_borrar: 'r',
      al_cambiar: 'r',
      columnas: ['academia_id', 'caja_corregida_id'],
      destino: 'cajas',
      columnas_destino: ['academia_id', 'id'],
    });
  });

  it('criterio 1: la app no puede cambiar caja_corregida_id (los movimientos no cambian) pero sí inserta y lee la tabla; y no puede cambiar las columnas de la reapertura de un cierre', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_column_privilege('aquagestion_app', 'public.movimientos_caja', 'caja_corregida_id', 'UPDATE') AS actualiza_corregida,
              pg_catalog.has_table_privilege('aquagestion_app', 'public.movimientos_caja', 'INSERT') AS inserta,
              pg_catalog.has_table_privilege('aquagestion_app', 'public.movimientos_caja', 'SELECT') AS lee,
              pg_catalog.has_column_privilege('aquagestion_app', 'public.cierres_caja', 'reabierto_por', 'UPDATE') AS actualiza_reabierto_por,
              pg_catalog.has_column_privilege('aquagestion_app', 'public.cierres_caja', 'reabierto_en', 'UPDATE') AS actualiza_reabierto_en,
              pg_catalog.has_column_privilege('aquagestion_app', 'public.cierres_caja', 'motivo_reapertura', 'UPDATE') AS actualiza_motivo,
              pg_catalog.has_column_privilege('aquagestion_app', 'public.cajas', 'estado', 'UPDATE') AS actualiza_estado,
              pg_catalog.has_column_privilege('aquagestion_app', 'public.cajas', 'actualizado_en', 'UPDATE') AS actualiza_actualizado_en`,
    );

    expect(rows).toEqual([
      {
        actualiza_corregida: false,
        inserta: true,
        lee: true,
        actualiza_reabierto_por: false,
        actualiza_reabierto_en: false,
        actualiza_motivo: false,
        actualiza_estado: true,
        actualiza_actualizado_en: true,
      },
    ]);
  });
});

describe('criterio 6: sin cambios en RLS ni en el resto', () => {
  it('criterio 6: las tres tablas siguen con la RLS activada y forzada y con las mismas políticas', async () => {
    const tablas = await ejecutarComo(
      'propietario',
      `SELECT c.relname::text AS tabla, c.relrowsecurity AS activada, c.relforcerowsecurity AS forzada
         FROM pg_catalog.pg_class c
        WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relname IN ('cajas', 'movimientos_caja', 'cierres_caja')
        ORDER BY c.relname`,
    );
    expect(tablas.rows).toEqual([
      { tabla: 'cajas', activada: true, forzada: true },
      { tabla: 'cierres_caja', activada: true, forzada: true },
      { tabla: 'movimientos_caja', activada: true, forzada: true },
    ]);

    const politicas = await ejecutarComo(
      'propietario',
      `SELECT p.tablename::text AS tabla, p.policyname::text AS politica, p.cmd::text AS orden
         FROM pg_catalog.pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename IN ('cajas', 'movimientos_caja', 'cierres_caja')
        ORDER BY p.tablename, p.policyname`,
    );
    expect(politicas.rows).toEqual([
      { tabla: 'cajas', politica: 'cajas_crear', orden: 'INSERT' },
      { tabla: 'cajas', politica: 'cajas_leer', orden: 'SELECT' },
      { tabla: 'cajas', politica: 'cajas_modificar', orden: 'UPDATE' },
      { tabla: 'cierres_caja', politica: 'cierres_caja_crear', orden: 'INSERT' },
      { tabla: 'cierres_caja', politica: 'cierres_caja_leer', orden: 'SELECT' },
      { tabla: 'cierres_caja', politica: 'cierres_caja_modificar', orden: 'UPDATE' },
      { tabla: 'movimientos_caja', politica: 'movimientos_caja_crear', orden: 'INSERT' },
      { tabla: 'movimientos_caja', politica: 'movimientos_caja_leer', orden: 'SELECT' },
    ]);
  });

  it('criterio 6: siguen las restricciones únicas de siempre (llave compuesta, clave por academia, un movimiento por pago, un cierre vigente por caja)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT i.indexname::text AS nombre FROM pg_catalog.pg_indexes i
        WHERE i.schemaname = 'public' AND i.indexname = ANY($1::text[]) ORDER BY i.indexname`,
      [
        [
          'cajas_academia_id_id_key',
          'cajas_academia_id_clave_idempotencia_key',
          'movimientos_caja_academia_id_id_key',
          'movimientos_caja_academia_id_caja_id_numero_key',
          'movimientos_caja_academia_id_pago_id_key',
          'movimientos_caja_academia_id_clave_idempotencia_key',
          'cierres_caja_academia_id_id_key',
          'cierres_caja_academia_id_clave_idempotencia_key',
          'cierres_caja_un_vigente_por_caja',
        ],
      ],
    );

    expect((rows as { nombre: string }[]).map((fila) => fila.nombre)).toEqual([
      'cajas_academia_id_clave_idempotencia_key',
      'cajas_academia_id_id_key',
      'cierres_caja_academia_id_clave_idempotencia_key',
      'cierres_caja_academia_id_id_key',
      'cierres_caja_un_vigente_por_caja',
      'movimientos_caja_academia_id_caja_id_numero_key',
      'movimientos_caja_academia_id_clave_idempotencia_key',
      'movimientos_caja_academia_id_id_key',
      'movimientos_caja_academia_id_pago_id_key',
    ]);
  });
});
