// spec: 022-logo-academia (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { type PoliticaLeida, problemasDeLaPolitica } from '../../utilidades/politicas';
import { PRIVILEGIOS_APP } from '../../../src/infraestructura/prisma/privilegios-app';

// Criterio 1 (crítico, D-23, DT-1), el catálogo: la migración `<marca>_logos_academia` crea la tabla `logos_academia` con `academia_id` (llave primaria y llave foránea a `academias`), `clave` (texto, nulo), `version` (uuid, nulo), `ancho`,
// `alto` y `bytes` (enteros, nulos), `actualizado_en` (fecha y hora con zona) y `actualizado_por` (nulo; llave compuesta `(academia_id, actualizado_por)` → `usuarios (academia_id, id)`); la RLS activada y forzada con políticas de `SELECT`, `INSERT`
// y `UPDATE` de la forma de la 001 (`academia_id = app_academia_actual()`, sin `DELETE`); y `aquagestion_app` con solo `SELECT`, `INSERT` y `UPDATE` (sin `DELETE`, `TRUNCATE`, `REFERENCES` ni `TRIGGER`). `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`
// suman la tabla con esos mismos tres privilegios y la misma lista en los dos. Todo con el catálogo: no depende de qué rol es el dueño de las tablas.
// Lectura estricta elegida: se exige que existan las ocho columnas y sus tipos; no se prohíben columnas extra, salvo que ninguna otra llave foránea sea no compuesta (toda llave foránea es compuesta y empieza por `academia_id`, como en las demás tablas), con la
// excepción de la llave a `academias`.
// Aviso al backend: las listas exactas de `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs` y `migraciones.test.mjs` y los sembradores de `sembradores.ts` (pruebas protegidas anteriores) necesitan una actualización A1 por esta tabla.

const ROL = 'aquagestion_app';

interface ColumnaLeida {
  columna: string;
  tipo: string;
  obligatoria: boolean;
}

async function columnas(): Promise<Map<string, ColumnaLeida>> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT a.attname AS columna, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria
       FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = 'public.logos_academia'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
  );
  return new Map((rows as ColumnaLeida[]).map((fila) => [fila.columna, fila]));
}

describe('criterio 1: la tabla logos_academia', () => {
  it('criterio 1: tiene las ocho columnas del contrato con sus tipos; solo academia_id es obligatoria entre las del logo', async () => {
    const leidas = await columnas();

    for (const nombre of [
      'academia_id',
      'clave',
      'version',
      'ancho',
      'alto',
      'bytes',
      'actualizado_en',
      'actualizado_por',
    ]) {
      expect(leidas.has(nombre), `falta la columna ${nombre}`).toBe(true);
    }
    expect(leidas.get('academia_id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('clave')).toMatchObject({ tipo: 'text', obligatoria: false });
    expect(leidas.get('version')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(leidas.get('ancho')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('alto')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('bytes')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('actualizado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
    expect(leidas.get('actualizado_por')).toMatchObject({ tipo: 'uuid', obligatoria: false });
  });

  it('criterio 1: la llave primaria es academia_id y nada más (una fila por academia como mucho)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columnas
         FROM pg_catalog.pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = 'public.logos_academia'::regclass AND i.indisprimary`,
    );

    expect((rows[0] as { columnas: string[] | null }).columnas).toEqual(['academia_id']);
  });

  it('criterio 1: academia_id es llave foránea a academias (id) y (academia_id, actualizado_por) lo es a usuarios (academia_id, id)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.conname AS nombre, c.confrelid::regclass::text AS destino,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS destinos
         FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.logos_academia'::regclass AND c.contype = 'f'`,
    );
    const llaves = rows as { nombre: string; destino: string; columnas: string[]; destinos: string[] }[];

    expect(
      llaves.some(
        (llave) =>
          llave.destino.replace(/^public\./, '') === 'academias' &&
          llave.columnas.join() === 'academia_id' &&
          llave.destinos.join() === 'id',
      ),
      `llaves foráneas: ${JSON.stringify(llaves)}`,
    ).toBe(true);
    expect(
      llaves.some(
        (llave) =>
          llave.destino.replace(/^public\./, '') === 'usuarios' &&
          llave.columnas.join() === 'academia_id,actualizado_por' &&
          llave.destinos.join() === 'academia_id,id',
      ),
      `llaves foráneas: ${JSON.stringify(llaves)}`,
    ).toBe(true);
    // Ninguna otra llave sin la academia: toda llave a otra tabla del negocio es compuesta y empieza por academia_id.
    for (const llave of llaves.filter((fila) => fila.destino.replace(/^public\./, '') !== 'academias')) {
      expect(llave.columnas[0], `${llave.nombre} debe empezar por academia_id`).toBe('academia_id');
    }
  });

  it('criterio 1: la RLS está activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
        WHERE oid = 'public.logos_academia'::regclass`,
    );

    expect(rows).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: tiene políticas de SELECT, INSERT y UPDATE con la forma de la 001 (academia_id = app_academia_actual()) y ninguna de DELETE', async () => {
    const politicas = await conTransaccionRevertida('propietario', undefined, async (cliente) => {
      await cliente.query('SET LOCAL search_path = pg_catalog, public');
      const { rows } = await cliente.query(
        `SELECT n.nspname AS esquema, c.relname AS tabla, p.polname AS nombre, p.polcmd::text AS comando,
                p.polpermissive AS permisiva,
                pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS usando,
                pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS comprobando
           FROM pg_catalog.pg_policy p
           JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'logos_academia'`,
      );
      return rows as PoliticaLeida[];
    });

    // a = INSERT, r = SELECT, w = UPDATE, d = DELETE.
    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });
});

describe('criterio 1: los privilegios de aquagestion_app sobre logos_academia', () => {
  it('criterio 1: tiene SELECT, INSERT y UPDATE de la tabla entera, y ni DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'SELECT') AS "SELECT",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'INSERT') AS "INSERT",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'UPDATE') AS "UPDATE",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'DELETE') AS "DELETE",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'TRUNCATE') AS "TRUNCATE",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'REFERENCES') AS "REFERENCES",
              pg_catalog.has_table_privilege($1::name, 'public.logos_academia', 'TRIGGER') AS "TRIGGER"`,
      [ROL],
    );

    expect(rows).toEqual([
      { SELECT: true, INSERT: true, UPDATE: true, DELETE: false, TRUNCATE: false, REFERENCES: false, TRIGGER: false },
    ]);
  });

  it('criterio 1: ninguna columna tiene REFERENCES para la app', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname AS columna
         FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        WHERE c.oid = 'public.logos_academia'::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND pg_catalog.has_column_privilege($1::name, c.oid, a.attnum, 'REFERENCES')`,
      [ROL],
    );

    expect(rows).toEqual([]);
  });

  it('criterio 1: PRIVILEGIOS_APP suma logos_academia con SELECT, INSERT y UPDATE de la tabla entera y nada más', () => {
    const deLaTabla = PRIVILEGIOS_APP.filter((privilegio) => privilegio.tabla === 'logos_academia');

    expect(deLaTabla.map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`).sort()).toEqual([
      '*|INSERT',
      '*|SELECT',
      '*|UPDATE',
    ]);
  });

  it('criterio 1: scripts/lib/rol-app.mjs tiene la misma lista de privilegios de logos_academia que la API', async () => {
    const ruta = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'lib', 'rol-app.mjs');
    const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as {
      PRIVILEGIOS_APP: readonly { tabla: string; columna: string | null; privilegio: string }[];
    };
    const texto = (lista: readonly { tabla: string; columna: string | null; privilegio: string }[]) =>
      lista
        .filter((privilegio) => privilegio.tabla === 'logos_academia')
        .map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`)
        .sort();

    expect(texto(modulo.PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
    expect(texto(modulo.PRIVILEGIOS_APP)).toEqual(texto(PRIVILEGIOS_APP));
  });
});
