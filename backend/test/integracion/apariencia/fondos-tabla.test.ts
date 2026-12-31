// spec: 048-apariencia-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { PRIVILEGIOS_APP } from '../../../src/infraestructura/prisma/privilegios-app';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { type Contexto, conTransaccionRevertida, ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { claveDeFondo, type Forma, leerFondo, SQL_INSERTAR_FONDO } from '../../utilidades/escenario-fondos';
import { type PoliticaLeida, problemasDeLaPolitica } from '../../utilidades/politicas';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 21 (crítico, D-23, D-29) y «Cambios al modelo de datos»: tabla `fondos_academia` con llave primaria `(academia_id, forma)`, `clave`, `version`, `ancho`, `alto`, `bytes` y `actualizado_en`. La base exige, también al dueño de las tablas:
// la forma es `escritorio` o `celular`; los datos de la imagen están todos o ninguno; la clave es exactamente `academias/{academia_id}/fondos/{forma}-{version}.jpg` de esa misma fila; `ancho` y `alto`, de 1 a 1920; `bytes`, mayor que 0. RLS activada
// y forzada con la forma de la 001, sin política de borrado, y el rol de la API con `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`.

const ROL = 'aquagestion_app';
const TABLA = 'public.fondos_academia';

describe('criterio 21: el catálogo de fondos_academia', () => {
  it('tiene academia_id y forma obligatorias, los datos de la imagen anulables y actualizado_en con zona', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname AS columna, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = '${TABLA}'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
    );
    const leidas = new Map(
      (rows as { columna: string; tipo: string; obligatoria: boolean }[]).map((fila) => [fila.columna, fila]),
    );

    expect(leidas.get('academia_id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('forma')?.obligatoria).toBe(true);
    for (const columna of ['clave', 'version', 'ancho', 'alto', 'bytes']) {
      expect(leidas.get(columna), columna).toMatchObject({ obligatoria: false });
    }
    expect(leidas.get('actualizado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
  });

  it('la llave primaria es (academia_id, forma)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columnas
         FROM pg_catalog.pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = '${TABLA}'::regclass AND i.indisprimary`,
    );

    expect((rows[0] as { columnas: string[] | null }).columnas).toEqual(['academia_id', 'forma']);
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
    for (const llave of llaves) expect(['a', 'r']).toContain(llave.al_borrar);
  });

  it('la RLS está activada y forzada, con políticas de SELECT, INSERT y UPDATE de la forma de la 001 y ninguna de DELETE', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class WHERE oid = '${TABLA}'::regclass`,
    );
    expect(rows).toEqual([{ activada: true, forzada: true }]);

    const politicas = await conTransaccionRevertida('propietario', undefined, async (cliente) => {
      await cliente.query('SET LOCAL search_path = pg_catalog, public');
      const resultado = await cliente.query(
        `SELECT n.nspname AS esquema, c.relname AS tabla, p.polname AS nombre, p.polcmd::text AS comando,
                p.polpermissive AS permisiva,
                pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS usando,
                pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS comprobando
           FROM pg_catalog.pg_policy p
           JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'fondos_academia'`,
      );
      return resultado.rows as PoliticaLeida[];
    });

    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });

  it('el rol de la API tiene SELECT, INSERT y UPDATE, y ni DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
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
    const enLaTabla = (lista: readonly { tabla: string; columna: string | null; privilegio: string }[]) =>
      lista
        .filter((privilegio) => privilegio.tabla === 'fondos_academia')
        .map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`)
        .sort();

    expect(enLaTabla(PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
    expect(enLaTabla(modulo.PRIVILEGIOS_APP)).toEqual(['*|INSERT', '*|SELECT', '*|UPDATE']);
  });
});

/** Las columnas de una fila válida (con imagen), en el orden de `SQL_INSERTAR_FONDO`. */
interface Columnas {
  academiaId: string;
  forma: string;
  clave: string | null;
  version: string | null;
  ancho: number | null;
  alto: number | null;
  bytes: number | null;
}

function filaValida(academiaId: string, forma: Forma, sobre: Partial<Columnas> = {}): Columnas {
  const version = sobre.version === undefined ? randomUUID() : sobre.version;
  return {
    academiaId,
    forma,
    clave: version === null ? null : claveDeFondo(academiaId, forma, version),
    version,
    ancho: 1920,
    alto: 1080,
    bytes: 4096,
    ...sobre,
  };
}

const valores = (c: Columnas) => [c.academiaId, c.forma, c.clave, c.version, c.ancho, c.alto, c.bytes];
const insertar = (rol: RolPruebas, c: Columnas, contexto: Contexto = { academiaId: c.academiaId }) =>
  ejecutarComo(rol, SQL_INSERTAR_FONDO, valores(c), contexto);
const VACIA = { clave: null, version: null, ancho: null, alto: null, bytes: null };

describe('criterio 21: lo que la base exige, también al dueño de las tablas', () => {
  let e: Escenario;

  beforeEach(async () => {
    e = await crearEscenario();
  });

  const rechaza = async (c: Columnas, codigos: readonly string[] = ['23514']) => {
    for (const rol of ['propietario', 'app'] as const) {
      const error = await insertar(rol, c).then(
        () => undefined,
        (e: { code?: string }) => e,
      );
      expect(error, `${rol}: la base aceptó ${JSON.stringify(c)}`).toBeDefined();
      expect(codigos, `${rol}: ${JSON.stringify(c)}`).toContain((error as { code: string }).code);
    }
  };

  it('acepta una fila con todos los datos y otra sin ninguno, y las dos formas de la misma academia', async () => {
    await insertar('app', filaValida(e.A.id, 'escritorio'));
    await insertar('app', filaValida(e.A.id, 'celular', VACIA));

    expect((await leerFondo(e.A.id, 'escritorio'))?.ancho).toBe(1920);
    expect((await leerFondo(e.A.id, 'celular'))?.clave).toBeNull();
  });

  it('no hay dos filas de la misma academia y forma', async () => {
    await insertar('app', filaValida(e.A.id, 'escritorio'));

    await expect(insertar('app', filaValida(e.A.id, 'escritorio'))).rejects.toMatchObject({ code: '23505' });
  });

  it.each(['tablet', 'ESCRITORIO', 'Celular', 'escritorio ', ''])('rechaza la forma %j', async (forma) => {
    const version = randomUUID();

    await rechaza(filaValida(e.A.id, 'escritorio', { forma, version, clave: claveDeFondo(e.A.id, forma, version) }), [
      '23514',
      '22P02',
    ]);
  });

  it.each(['clave', 'version', 'ancho', 'alto', 'bytes'] as const)(
    'los datos de la imagen están todos o ninguno: sin %s (con los demás) se rechaza',
    async (columna) => {
      await rechaza({ ...filaValida(e.A.id, 'escritorio'), [columna]: null });
    },
  );

  it.each(['clave', 'version', 'ancho', 'alto', 'bytes'] as const)('ni solo %s sin los demás', async (columna) => {
    const completa = filaValida(e.A.id, 'escritorio');

    await rechaza({ ...completa, ...VACIA, [columna]: completa[columna] });
  });

  it('la clave es exactamente la de la academia, la forma y la versión de la misma fila', async () => {
    const version = randomUUID();
    const buena = claveDeFondo(e.A.id, 'escritorio', version);
    const malas = [
      claveDeFondo(e.B.id, 'escritorio', version),
      claveDeFondo(e.A.id, 'celular', version),
      claveDeFondo(e.A.id, 'escritorio', randomUUID()),
      buena.replace(/\.jpg$/, '.png'),
      buena.replace(/\.jpg$/, ''),
      `${buena}x`,
      `x${buena}`,
      `/${buena}`,
      `../${buena}`,
      `academias/${e.A.id}/fondos/../../${e.B.id}/fondos/escritorio-${version}.jpg`,
      `academias/${e.A.id}/logo/escritorio-${version}.jpg`,
      `academias/${e.A.id}/fondos/escritorio-.jpg`,
      buena.toUpperCase(),
      `${buena}\n`,
    ];

    for (const clave of malas) await rechaza(filaValida(e.A.id, 'escritorio', { version, clave }));
  });

  it.each([
    ['ancho', 0],
    ['ancho', 1921],
    ['ancho', -1],
    ['alto', 0],
    ['alto', 1921],
    ['bytes', 0],
    ['bytes', -1],
  ] as const)('rechaza %s = %i', async (columna, valor) => {
    await rechaza({ ...filaValida(e.A.id, 'escritorio'), [columna]: valor });
  });

  it('acepta los bordes: 1 y 1920 en ancho y alto, y 1 byte', async () => {
    await insertar('propietario', filaValida(e.A.id, 'escritorio', { ancho: 1, alto: 1920, bytes: 1 }));
    await insertar('propietario', filaValida(e.A.id, 'celular', { ancho: 1920, alto: 1 }));

    expect((await leerFondo(e.A.id, 'escritorio'))?.alto).toBe(1920);
    expect((await leerFondo(e.A.id, 'celular'))?.ancho).toBe(1920);
  });

  it('un UPDATE tampoco puede dejar la fila incumpliendo (la clave de otra academia)', async () => {
    const fila = filaValida(e.A.id, 'escritorio');
    await insertar('app', fila);

    await expect(
      ejecutarComo(
        'app',
        'UPDATE fondos_academia SET clave = $2 WHERE academia_id = $1::uuid',
        [e.A.id, claveDeFondo(e.B.id, 'escritorio', fila.version as string)],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

describe('criterio 21: RLS de fondos_academia', () => {
  let e: Escenario;
  let C: AcademiaDePrueba;

  beforeEach(async () => {
    e = await crearEscenario();
    C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    await insertar('propietario', filaValida(e.A.id, 'escritorio'));
    await insertar('propietario', filaValida(e.B.id, 'escritorio'));
  });

  const idsDe = async (contexto: Contexto) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM fondos_academia ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };
  const cambiar = async (academiaId: string, contexto: Contexto) =>
    (
      await ejecutarComo(
        'app',
        'UPDATE fondos_academia SET clave = NULL, version = NULL, ancho = NULL, alto = NULL, bytes = NULL WHERE academia_id = $1::uuid',
        [academiaId],
        contexto,
      )
    ).rowCount;

  it('en el contexto de A se lee solo la fila de A; en el de B, solo la de B', async () => {
    expect(await idsDe({ academiaId: e.A.id })).toEqual([e.A.id]);
    expect(await idsDe({ academiaId: e.B.id })).toEqual([e.B.id]);
  });

  it('en el contexto de plataforma, sin contexto o con la academia vacía no se ve ninguna', async () => {
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);
  });

  it('en el contexto de A no se crea la fila de otra academia, ni en el de plataforma o sin contexto', async () => {
    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      await expect(
        insertar('app', filaValida(C.id, 'escritorio'), contexto),
        JSON.stringify(contexto),
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFondo(C.id, 'escritorio')).toBeUndefined();
  });

  it('en el contexto de A, de plataforma o sin contexto, cambiar la fila de B afecta 0 filas; la propia sí se cambia', async () => {
    const antes = JSON.stringify(await leerFondo(e.B.id, 'escritorio'));

    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      expect(await cambiar(e.B.id, contexto), JSON.stringify(contexto)).toBe(0);
    }
    expect(JSON.stringify(await leerFondo(e.B.id, 'escritorio'))).toBe(antes);
    expect(await cambiar(e.A.id, { academiaId: e.A.id })).toBe(1);
  });

  it('la API nunca puede borrar ni vaciar la tabla', async () => {
    for (const sql of ['DELETE FROM fondos_academia', 'TRUNCATE fondos_academia']) {
      await expect(ejecutarComo('app', sql, [], { academiaId: e.A.id }), sql).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFondo(e.A.id, 'escritorio')).toBeDefined();
    expect(await leerFondo(e.B.id, 'escritorio')).toBeDefined();
  });
});
