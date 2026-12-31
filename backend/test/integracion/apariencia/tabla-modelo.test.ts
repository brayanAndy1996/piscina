// spec: 048-apariencia-academia (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRIVILEGIOS_APP } from '../../../src/infraestructura/prisma/privilegios-app';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { type PoliticaLeida, problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 9 y «Cambios al modelo de datos» (crítico, D-23, DR-4), el catálogo: la tabla `apariencias_academia` con `academia_id` (llave primaria y foránea a `academias`, sin borrado en cascada), `color_botones` y `color_encabezados` (texto nulo),
// `creado_en` y `actualizado_en`; la RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de la 001 (`academia_id = app_academia_actual()`), sin `DELETE`; y el rol de la API con `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`,
// en `PRIVILEGIOS_APP` y en `scripts/lib/rol-app.mjs`. Todo con el catálogo de PostgreSQL: no depende de qué rol es el dueño.

const ROL = 'aquagestion_app';
const TABLA = 'public.apariencias_academia';

interface Columna {
  columna: string;
  tipo: string;
  obligatoria: boolean;
}

describe('criterio 9: la tabla apariencias_academia', () => {
  it('tiene academia_id, los dos colores (texto, nulos) y las dos fechas con zona', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname AS columna, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = '${TABLA}'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
    );
    const leidas = new Map((rows as Columna[]).map((fila) => [fila.columna, fila]));

    expect(leidas.get('academia_id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('color_botones')).toMatchObject({ tipo: 'text', obligatoria: false });
    expect(leidas.get('color_encabezados')).toMatchObject({ tipo: 'text', obligatoria: false });
    expect(leidas.get('creado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
    expect(leidas.get('actualizado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
  });

  it('la llave primaria es academia_id y nada más (una fila por academia)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columnas
         FROM pg_catalog.pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = '${TABLA}'::regclass AND i.indisprimary`,
    );

    expect((rows[0] as { columnas: string[] | null }).columnas).toEqual(['academia_id']);
  });

  it('academia_id es llave foránea a academias, sin borrado en cascada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.confrelid::regclass::text AS destino, c.confdeltype::text AS al_borrar
         FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = '${TABLA}'::regclass AND c.contype = 'f'`,
    );
    const llaves = rows as { destino: string; al_borrar: string }[];

    expect(llaves.map((llave) => llave.destino.replace(/^public\./, ''))).toContain('academias');
    // 'c' = cascada, 'n' = pone nulo, 'd' = pone el valor por defecto.
    for (const llave of llaves) expect(['a', 'r']).toContain(llave.al_borrar);
  });

  it('la RLS está activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class WHERE oid = '${TABLA}'::regclass`,
    );

    expect(rows).toEqual([{ activada: true, forzada: true }]);
  });

  it('tiene políticas de SELECT, INSERT y UPDATE con la forma de la 001 y ninguna de DELETE', async () => {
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
          WHERE n.nspname = 'public' AND c.relname = 'apariencias_academia'`,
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

describe('criterio 9: los privilegios del rol de la API', () => {
  const enLaTabla = (lista: readonly { tabla: string; columna: string | null; privilegio: string }[]) =>
    lista
      .filter((privilegio) => privilegio.tabla === 'apariencias_academia')
      .map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`)
      .sort();

  it('tiene SELECT, INSERT y UPDATE, y ni DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_table_privilege($1::name, '${TABLA}', 'SELECT') AS "SELECT",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'INSERT') AS "INSERT",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'UPDATE') AS "UPDATE",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'DELETE') AS "DELETE",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'TRUNCATE') AS "TRUNCATE",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'REFERENCES') AS "REFERENCES",
              pg_catalog.has_table_privilege($1::name, '${TABLA}', 'TRIGGER') AS "TRIGGER"`,
      [ROL],
    );

    expect(rows).toEqual([
      { SELECT: true, INSERT: true, UPDATE: true, DELETE: false, TRUNCATE: false, REFERENCES: false, TRIGGER: false },
    ]);
  });

  it('PRIVILEGIOS_APP y scripts/lib/rol-app.mjs suman la tabla con los mismos tres privilegios', async () => {
    const ruta = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'lib', 'rol-app.mjs');
    const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as {
      PRIVILEGIOS_APP: readonly { tabla: string; columna: string | null; privilegio: string }[];
    };

    expect(enLaTabla(PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
    expect(enLaTabla(modulo.PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
  });
});
