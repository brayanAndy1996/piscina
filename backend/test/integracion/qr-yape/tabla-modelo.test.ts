// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { type PoliticaLeida, problemasDeLaPolitica } from '../../utilidades/politicas';
import { PRIVILEGIOS_APP } from '../../../src/infraestructura/prisma/privilegios-app';

// Criterio 6.1 (crítico, D-23), el catálogo: la tabla `qrs_yape_academia` tiene la forma de `logos_academia` (criterios 1 y 2 de 022) más `sha256`: una fila por academia (`academia_id`, llave primaria y foránea a `academias`), `clave`, `version`, `ancho`, `alto`, `bytes`, `sha256`,
// `actualizado_en` y `actualizado_por` (llave compuesta `(academia_id, actualizado_por)` → `usuarios (academia_id, id)`); RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` (ninguna de `DELETE`) de la forma de la 001; y `aquagestion_app` con solo `SELECT`, `INSERT`
// y `UPDATE`, iguales en `PRIVILEGIOS_APP` y en `scripts/lib/rol-app.mjs`. Todo con el catálogo.
// Lectura estricta elegida: se exigen las nueve columnas; no se prohíben columnas extra. `sha256` es de texto (`text`, `character(64)` o `character varying(64)`).

const ROL = 'aquagestion_app';
const TABLA = 'qrs_yape_academia';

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
      WHERE a.attrelid = 'public.qrs_yape_academia'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
  );
  return new Map((rows as ColumnaLeida[]).map((fila) => [fila.columna, fila]));
}

describe('criterio 6.1: la tabla qrs_yape_academia', () => {
  it('criterio 6.1: tiene las nueve columnas con sus tipos; las del QR admiten nulos', async () => {
    const leidas = await columnas();

    expect([...leidas.keys()]).toEqual(
      expect.arrayContaining([
        'academia_id',
        'clave',
        'version',
        'ancho',
        'alto',
        'bytes',
        'sha256',
        'actualizado_en',
        'actualizado_por',
      ]),
    );
    expect(leidas.get('academia_id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('clave')).toMatchObject({ tipo: 'text', obligatoria: false });
    expect(leidas.get('version')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(leidas.get('ancho')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('alto')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('bytes')).toMatchObject({ tipo: 'integer', obligatoria: false });
    expect(leidas.get('sha256')?.tipo).toMatch(/^(text|character\(64\)|character varying\(64\))$/);
    expect(leidas.get('sha256')?.obligatoria).toBe(false);
    expect(leidas.get('actualizado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
    expect(leidas.get('actualizado_por')).toMatchObject({ tipo: 'uuid', obligatoria: false });
  });

  it('criterio 6.1: la llave primaria es academia_id y nada más (una fila por academia como mucho)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columnas
         FROM pg_catalog.pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = 'public.qrs_yape_academia'::regclass AND i.indisprimary`,
    );

    expect((rows[0] as { columnas: string[] | null }).columnas).toEqual(['academia_id']);
  });

  it('criterio 6.1: llaves foráneas a academias y, compuesta, a usuarios de la misma academia', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.conname AS nombre, c.confrelid::regclass::text AS destino,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS destinos
         FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.qrs_yape_academia'::regclass AND c.contype = 'f'`,
    );
    const llaves = (rows as { nombre: string; destino: string; columnas: string[]; destinos: string[] }[]).map(
      (llave) => `${llave.columnas.join()} -> ${llave.destino.replace(/^public\./, '')}(${llave.destinos.join()})`,
    );

    expect(llaves.sort()).toEqual(
      ['academia_id -> academias(id)', 'academia_id,actualizado_por -> usuarios(academia_id,id)'].sort(),
    );
  });

  it('criterio 6.1: la RLS está activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
        WHERE oid = 'public.qrs_yape_academia'::regclass`,
    );

    expect(rows).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 6.1: políticas de SELECT, INSERT y UPDATE con la forma de la 001 y ninguna de DELETE', async () => {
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
          WHERE n.nspname = 'public' AND c.relname = 'qrs_yape_academia'`,
      );
      return rows as PoliticaLeida[];
    });

    // a = INSERT, r = SELECT, w = UPDATE, d = DELETE.
    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
  });
});

describe('criterio 6.1: los privilegios sobre qrs_yape_academia', () => {
  it('criterio 6.1: la app tiene SELECT, INSERT y UPDATE de la tabla, y ni DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'SELECT') AS "SELECT",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'INSERT') AS "INSERT",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'UPDATE') AS "UPDATE",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'DELETE') AS "DELETE",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'TRUNCATE') AS "TRUNCATE",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'REFERENCES') AS "REFERENCES",
              pg_catalog.has_table_privilege($1::name, 'public.qrs_yape_academia', 'TRIGGER') AS "TRIGGER"`,
      [ROL],
    );

    expect(rows).toEqual([
      { SELECT: true, INSERT: true, UPDATE: true, DELETE: false, TRUNCATE: false, REFERENCES: false, TRIGGER: false },
    ]);
  });

  it('criterio 6.1: PRIVILEGIOS_APP y scripts/lib/rol-app.mjs suman la tabla con esos tres privilegios', async () => {
    const ruta = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'lib', 'rol-app.mjs');
    const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as {
      PRIVILEGIOS_APP: readonly { tabla: string; columna: string | null; privilegio: string }[];
    };
    const texto = (lista: readonly { tabla: string; columna: string | null; privilegio: string }[]) =>
      lista
        .filter((privilegio) => privilegio.tabla === TABLA)
        .map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`)
        .sort();

    expect(texto(PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
    expect(texto(modulo.PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
  });
});
