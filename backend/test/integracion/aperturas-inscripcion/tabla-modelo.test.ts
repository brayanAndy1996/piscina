// spec: 031-inscripcion-anticipada (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { PRIVILEGIOS_APP } from '../../../src/infraestructura/prisma/privilegios-app';
import {
  actualizarApertura,
  codigoDeErrorSql,
  conZonaDeSesion,
  exigirTablaDeAperturas,
  filaDeApertura,
  insertarApertura,
  leerAperturas,
  sembrarAperturaDeCatalogo,
} from '../../utilidades/aperturas-inscripcion';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { type PoliticaLeida, problemasDeLaPolitica } from '../../utilidades/politicas';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 14 (crítico, D-23, D-40): la migración `<marca>_aperturas_inscripcion` crea `aperturas_inscripcion`: `id`, `academia_id`, `anio` (`smallint`), `mes` (`smallint`, de 1 a 12), `abre_el` (`date`, nula: sin apertura), `actualizado_por` (usuario de la academia), `creado_en` y `actualizado_en`. Tiene una fila por academia y
// mes (`UNIQUE (academia_id, anio, mes)`), y el `CHECK aperturas_abre_el_mes_anterior` exige que `abre_el`, si no es nula, sea un día del mes anterior a (`anio`, `mes`). Las llaves foráneas son compuestas con `academia_id`, con `RESTRICT`. RLS activada y forzada, de la forma de 001. El rol `aquagestion_app` tiene `SELECT`, `INSERT` y
// `UPDATE (abre_el, actualizado_por, actualizado_en)`, sin `DELETE`. Hay un sembrador para las pruebas de catálogo de la 001. Pruebas como app y como dueño: un `abre_el` del mismo mes o de dos meses antes responde 23514; una segunda fila del mismo mes, 23505; como app, una fila de otra academia no se ve ni se escribe.
// Lecturas elegidas: (1) se exigen las ocho columnas con sus tipos y que solo `abre_el` sea nula entre las de negocio; no se asume si `actualizado_por` es obligatoria ni los valores por defecto; (2) solo el CHECK `aperturas_abre_el_mes_anterior` se busca por nombre; el de `mes` de 1 a 12 se prueba por su efecto (23514 con el mes 0 y 13); (3) las llaves foráneas se comprueban
// por el catálogo (todas con `RESTRICT`; la de `actualizado_por` es compuesta con `academia_id` hacia `usuarios (academia_id, id)`; ninguna otra va sin la academia) y por su efecto (un `actualizado_por` de otra academia responde 23503); (4) el CHECK y el UNIQUE se prueban como dueño y como app, y con la zona de la sesión en America/Lima y Asia/Tokyo (el CHECK trabaja con `date`, no con la hora);
// (5) la RLS en ejecución sigue la forma de la prueba de `logos_academia` (022): contexto de A, de B, de plataforma, sin contexto y con la academia vacía; (6) los privilegios se fijan en el catálogo y en las dos listas, `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`; (7) el sembrador de catálogo (`sembrarAperturaDeCatalogo`) deja una fila de la academia cada vez que se llama.
// Aviso al backend: las listas exactas de `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs` y `migraciones.test.mjs` y los sembradores de `sembradores.ts` (pruebas protegidas anteriores) necesitan una actualización A1 por esta tabla.

const ROL_APP = 'aquagestion_app';
const ROLES = ['propietario', 'app'] as const;
const ZONAS = ['America/Lima', 'Asia/Tokyo'] as const;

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
      WHERE a.attrelid = 'public.aperturas_inscripcion'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
  );
  return new Map((rows as ColumnaLeida[]).map((fila) => [fila.columna, fila]));
}

describe('criterio 14: la tabla aperturas_inscripcion (catálogo)', () => {
  beforeEach(exigirTablaDeAperturas);

  it('criterio 14: tiene exactamente las ocho columnas del modelo con sus tipos; solo abre_el es nula entre las de negocio', async () => {
    const leidas = await columnas();

    expect([...leidas.keys()].sort()).toEqual(
      ['abre_el', 'academia_id', 'actualizado_en', 'actualizado_por', 'anio', 'creado_en', 'id', 'mes'].sort(),
    );
    expect(leidas.get('id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('academia_id')).toMatchObject({ tipo: 'uuid', obligatoria: true });
    expect(leidas.get('anio')).toMatchObject({ tipo: 'smallint', obligatoria: true });
    expect(leidas.get('mes')).toMatchObject({ tipo: 'smallint', obligatoria: true });
    expect(leidas.get('abre_el')).toMatchObject({ tipo: 'date', obligatoria: false });
    expect(leidas.get('actualizado_por')?.tipo).toBe('uuid');
    expect(leidas.get('creado_en')).toMatchObject({ obligatoria: true });
    expect(leidas.get('creado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
    expect(leidas.get('actualizado_en')).toMatchObject({ obligatoria: true });
    expect(leidas.get('actualizado_en')?.tipo).toMatch(/^timestamp(\(\d\))? with time zone$/);
  });

  it('criterio 14: la llave primaria es id y hay un índice único sobre (academia_id, anio, mes)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT i.indisprimary AS primaria, i.indisunique AS unico,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS columnas
         FROM pg_catalog.pg_index i WHERE i.indrelid = 'public.aperturas_inscripcion'::regclass`,
    );
    const indices = rows as { primaria: boolean; unico: boolean; columnas: string[] }[];

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(
      indices.some((indice) => indice.unico && indice.columnas.join() === 'academia_id,anio,mes'),
      JSON.stringify(indices),
    ).toBe(true);
  });

  it('criterio 14: el CHECK aperturas_abre_el_mes_anterior existe en la tabla', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT conname FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.aperturas_inscripcion'::regclass AND contype = 'c' AND conname = 'aperturas_abre_el_mes_anterior'`,
    );

    expect(rows).toHaveLength(1);
  });

  it('criterio 14: las llaves foráneas son compuestas con academia_id (la de actualizado_por va a usuarios (academia_id, id)) y todas con RESTRICT', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.conname AS nombre, c.confdeltype::text AS al_borrar, c.confrelid::regclass::text AS destino,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
              (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS destinos
         FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.aperturas_inscripcion'::regclass AND c.contype = 'f'`,
    );
    const llaves = rows as {
      nombre: string;
      al_borrar: string;
      destino: string;
      columnas: string[];
      destinos: string[];
    }[];

    expect(llaves.length).toBeGreaterThan(0);
    for (const llave of llaves) expect(llave.al_borrar, `${llave.nombre}: ON DELETE RESTRICT`).toBe('r');
    expect(
      llaves.some(
        (llave) =>
          llave.destino.replace(/^public\./, '') === 'usuarios' &&
          llave.columnas.join() === 'academia_id,actualizado_por' &&
          llave.destinos.join() === 'academia_id,id',
      ),
      JSON.stringify(llaves),
    ).toBe(true);
    for (const llave of llaves.filter((fila) => fila.destino.replace(/^public\./, '') !== 'academias')) {
      expect(llave.columnas[0], `${llave.nombre} debe empezar por academia_id`).toBe('academia_id');
    }
    expect(
      llaves.some(
        (llave) => llave.destino.replace(/^public\./, '') === 'academias' && llave.columnas.join() === 'academia_id',
      ),
      'academia_id apunta a academias',
    ).toBe(true);
  });

  it('criterio 14: la RLS está activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
        WHERE oid = 'public.aperturas_inscripcion'::regclass`,
    );

    expect(rows).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 14: tiene políticas de SELECT, INSERT y UPDATE con la forma de la 001 (academia_id = app_academia_actual()) y ninguna de DELETE', async () => {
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
          WHERE n.nspname = 'public' AND c.relname = 'aperturas_inscripcion'`,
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

describe('criterio 14: los privilegios de aquagestion_app sobre aperturas_inscripcion', () => {
  beforeEach(exigirTablaDeAperturas);

  it('criterio 14: tiene SELECT e INSERT de la tabla entera y ni DELETE, TRUNCATE, REFERENCES ni TRIGGER; el UPDATE no es de la tabla entera', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'SELECT') AS "SELECT",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'INSERT') AS "INSERT",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'UPDATE') AS "UPDATE",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'DELETE') AS "DELETE",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'TRUNCATE') AS "TRUNCATE",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'REFERENCES') AS "REFERENCES",
              pg_catalog.has_table_privilege($1::name, 'public.aperturas_inscripcion', 'TRIGGER') AS "TRIGGER"`,
      [ROL_APP],
    );

    expect(rows).toEqual([
      { SELECT: true, INSERT: true, UPDATE: false, DELETE: false, TRUNCATE: false, REFERENCES: false, TRIGGER: false },
    ]);
  });

  it('criterio 14: el UPDATE por columna es solo de abre_el, actualizado_por y actualizado_en', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname::text AS columna
         FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        WHERE c.oid = 'public.aperturas_inscripcion'::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND pg_catalog.has_column_privilege($1::name, c.oid, a.attnum, 'UPDATE')
        ORDER BY 1`,
      [ROL_APP],
    );

    expect((rows as { columna: string }[]).map((fila) => fila.columna)).toEqual([
      'abre_el',
      'actualizado_en',
      'actualizado_por',
    ]);
  });

  it('criterio 14: ninguna columna tiene REFERENCES para la app', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname AS columna
         FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        WHERE c.oid = 'public.aperturas_inscripcion'::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND pg_catalog.has_column_privilege($1::name, c.oid, a.attnum, 'REFERENCES')`,
      [ROL_APP],
    );

    expect(rows).toEqual([]);
  });

  const ESPERADO = ['*|INSERT', '*|SELECT', 'abre_el|UPDATE', 'actualizado_en|UPDATE', 'actualizado_por|UPDATE'];

  it('criterio 14: PRIVILEGIOS_APP suma aperturas_inscripcion con SELECT, INSERT y el UPDATE de abre_el, actualizado_por y actualizado_en, y nada más', () => {
    const deLaTabla = PRIVILEGIOS_APP.filter((privilegio) => privilegio.tabla === 'aperturas_inscripcion');

    expect(deLaTabla.map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`).sort()).toEqual(
      ESPERADO,
    );
  });

  it('criterio 14: scripts/lib/rol-app.mjs tiene la misma lista de privilegios de aperturas_inscripcion que la API', async () => {
    const ruta = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'lib', 'rol-app.mjs');
    const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as {
      PRIVILEGIOS_APP: readonly { tabla: string; columna: string | null; privilegio: string }[];
    };
    const texto = (lista: readonly { tabla: string; columna: string | null; privilegio: string }[]) =>
      lista
        .filter((privilegio) => privilegio.tabla === 'aperturas_inscripcion')
        .map((privilegio) => `${privilegio.columna ?? '*'}|${privilegio.privilegio}`)
        .sort();

    expect(texto(modulo.PRIVILEGIOS_APP)).toEqual(ESPERADO);
    expect(texto(modulo.PRIVILEGIOS_APP)).toEqual(texto(PRIVILEGIOS_APP));
  });
});

describe.each(ROLES)('criterio 14: el CHECK y el UNIQUE como %s', (rol) => {
  let e: Escenario;

  beforeEach(async () => {
    await exigirTablaDeAperturas();
    e = await crearEscenario();
  });

  const INVALIDAS: [string, number, number, string][] = [
    ['un abre_el del mismo mes (2027-01-15 para enero)', 2027, 1, '2027-01-15'],
    ['un abre_el del primer día del mismo mes (2027-01-01 para enero)', 2027, 1, '2027-01-01'],
    ['un abre_el de dos meses antes (2026-11-30 para enero)', 2027, 1, '2026-11-30'],
    ['un abre_el del mes siguiente (2027-02-01 para enero)', 2027, 1, '2027-02-01'],
    ['un abre_el de otro año (2025-12-15 para enero de 2027)', 2027, 1, '2025-12-15'],
    ['un abre_el de diciembre para febrero (2026-12-31)', 2027, 2, '2026-12-31'],
    ['un abre_el de enero para enero del año siguiente (2027-01-31 para enero de 2028)', 2028, 1, '2027-01-31'],
  ];
  const VALIDAS: [string, number, number, string | null][] = [
    ['el último día del mes anterior (2026-12-31 para enero)', 2027, 1, '2026-12-31'],
    ['el primer día del mes anterior (2026-12-01 para enero)', 2027, 1, '2026-12-01'],
    ['un día intermedio del mes anterior (2026-12-10 para enero)', 2027, 1, '2026-12-10'],
    ['el último día de enero para febrero (2027-01-31)', 2027, 2, '2027-01-31'],
    ['el 29 de febrero de un año bisiesto para marzo (2028-02-29)', 2028, 3, '2028-02-29'],
    ['ningún día (null: sin apertura)', 2027, 1, null],
  ];

  describe.each(ZONAS)('con la zona de la sesión en %s', (zona) => {
    const insertar = (anio: number, mes: number, abreEl: string | null) => {
      const fila = filaDeApertura(e.A.id, e.adminA.id, { anio, mes, abre_el: abreEl });
      return conZonaDeSesion(
        rol,
        e.A.id,
        zona,
        `INSERT INTO aperturas_inscripcion (id, academia_id, anio, mes, abre_el, actualizado_por, creado_en, actualizado_en)
         VALUES ($1::uuid, $2::uuid, $3::smallint, $4::smallint, $5::date, $6::uuid, $7::timestamptz, $8::timestamptz)`,
        [
          fila['id'],
          fila['academia_id'],
          fila['anio'],
          fila['mes'],
          fila['abre_el'],
          fila['actualizado_por'],
          fila['creado_en'],
          fila['actualizado_en'],
        ],
      );
    };

    it.each(INVALIDAS)('criterio 14: %s responde 23514 y no se escribe nada', async (_nombre, anio, mes, abreEl) => {
      await expect(insertar(anio, mes, abreEl)).rejects.toMatchObject({ code: '23514' });

      expect(await leerAperturas(e.A.id)).toEqual([]);
    });

    it.each(VALIDAS)('criterio 14: %s se acepta', async (_nombre, anio, mes, abreEl) => {
      await insertar(anio, mes, abreEl);

      const filas = await leerAperturas(e.A.id);
      expect(filas.map((fila) => [fila.anio, fila.mes, fila.abre_el])).toEqual([[anio, mes, abreEl]]);
    });

    it.each([0, 13, -1])('criterio 14: el mes %i (fuera de 1 a 12) responde 23514', async (mes) => {
      await expect(insertar(2027, mes, null)).rejects.toMatchObject({ code: '23514' });
    });

    it('criterio 14: una segunda fila del mismo mes de la misma academia responde 23505', async () => {
      await insertar(2027, 1, '2026-12-10');

      await expect(insertar(2027, 1, '2026-12-20')).rejects.toMatchObject({ code: '23505' });

      expect((await leerAperturas(e.A.id)).map((fila) => fila.abre_el)).toEqual(['2026-12-10']);
    });
  });

  it('criterio 14: el mismo mes de otra academia sí se acepta (una fila por academia y mes)', async () => {
    await insertarApertura(rol, filaDeApertura(e.A.id, e.adminA.id));
    await insertarApertura(rol, filaDeApertura(e.B.id, e.adminB.id));

    expect((await leerAperturas(e.A.id)).length).toBe(1);
    expect((await leerAperturas(e.B.id)).length).toBe(1);
  });

  it('criterio 14: otro mes de la misma academia sí se acepta (enero y febrero conviven)', async () => {
    await insertarApertura(rol, filaDeApertura(e.A.id, e.adminA.id));
    await insertarApertura(rol, filaDeApertura(e.A.id, e.adminA.id, { mes: 2, abre_el: '2027-01-15' }));

    expect((await leerAperturas(e.A.id)).map((fila) => fila.mes)).toEqual([1, 2]);
  });

  it('criterio 14: un actualizado_por de un usuario de otra academia responde 23503 (la llave es compuesta con academia_id)', async () => {
    await expect(insertarApertura(rol, filaDeApertura(e.A.id, e.adminB.id))).rejects.toMatchObject({ code: '23503' });

    expect(await leerAperturas(e.A.id)).toEqual([]);
  });

  it('criterio 14: actualizar abre_el a un valor de otro mes responde 23514 y deja la fila como estaba', async () => {
    await insertarApertura(rol, filaDeApertura(e.A.id, e.adminA.id));

    const codigo = await codigoDeErrorSql(() => actualizarApertura(rol, e.A.id, { abre_el: '2027-01-02' }));

    expect(codigo).toBe('23514');
    expect((await leerAperturas(e.A.id)).map((fila) => fila.abre_el)).toEqual(['2026-12-10']);
  });

  it('criterio 14: abre_el puede volver a null (quitar la apertura) y la fila sigue', async () => {
    await insertarApertura(rol, filaDeApertura(e.A.id, e.adminA.id));

    const afectadas = await actualizarApertura(rol, e.A.id, { abre_el: null });

    expect(afectadas).toBe(1);
    expect((await leerAperturas(e.A.id)).map((fila) => fila.abre_el)).toEqual([null]);
  });
});

describe('criterio 14: la RLS de aperturas_inscripcion en ejecución, como aquagestion_app', () => {
  let e: Escenario;

  beforeEach(async () => {
    await exigirTablaDeAperturas();
    e = await crearEscenario();
    await insertarApertura('propietario', filaDeApertura(e.A.id, e.adminA.id));
    await insertarApertura('propietario', filaDeApertura(e.B.id, e.adminB.id, { abre_el: '2026-12-05' }));
  });

  const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM aperturas_inscripcion ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };

  it('criterio 14: en contexto de A devuelve solo la fila de A; en el de B, solo la de B', async () => {
    expect(await idsDe({ academiaId: e.A.id })).toEqual([e.A.id]);
    expect(await idsDe({ academiaId: e.B.id })).toEqual([e.B.id]);
  });

  it('criterio 14: en contexto de plataforma, sin contexto o con la academia vacía devuelve 0 filas (el Superadmin no ve las aperturas, D-29)', async () => {
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);
  });

  it('criterio 14: en contexto de A, pedir la fila de B por su academia_id no devuelve nada', async () => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id FROM aperturas_inscripcion WHERE academia_id = $1::uuid',
      [e.B.id],
      { academiaId: e.A.id },
    );

    expect(rows).toEqual([]);
  });

  it('criterio 14: un INSERT con la academia_id de otra academia en contexto de A falla con 42501 y la otra academia no recibe nada', async () => {
    await expect(
      insertarApertura('app', filaDeApertura(e.B.id, e.adminB.id, { mes: 2, abre_el: '2027-01-15' }), {
        academiaId: e.A.id,
      }),
    ).rejects.toMatchObject({ code: '42501' });

    expect((await leerAperturas(e.B.id)).map((fila) => fila.mes)).toEqual([1]);
  });

  it('criterio 14: en contexto de plataforma o sin contexto, un INSERT falla con 42501', async () => {
    for (const contexto of [{ plataforma: true }, {}] as const) {
      await expect(
        insertarApertura('app', filaDeApertura(e.A.id, e.adminA.id, { mes: 2, abre_el: '2027-01-15' }), contexto),
        JSON.stringify(contexto),
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect((await leerAperturas(e.A.id)).map((fila) => fila.mes)).toEqual([1]);
  });

  it('criterio 14: desde el contexto de A, quitar la apertura de B afecta 0 filas y la fila de B sigue igual', async () => {
    const antes = JSON.stringify(await leerAperturas(e.B.id));

    const afectadas = await actualizarApertura('app', e.B.id, { abre_el: null }, { contexto: { academiaId: e.A.id } });

    expect(afectadas).toBe(0);
    expect(JSON.stringify(await leerAperturas(e.B.id))).toBe(antes);
  });

  it('criterio 14: en contexto de plataforma o sin contexto, un UPDATE de la fila de A afecta 0 filas', async () => {
    const antes = JSON.stringify(await leerAperturas(e.A.id));

    for (const contexto of [{ plataforma: true }, {}] as const) {
      const afectadas = await actualizarApertura('app', e.A.id, { abre_el: null }, { contexto });
      expect(afectadas, JSON.stringify(contexto)).toBe(0);
    }
    expect(JSON.stringify(await leerAperturas(e.A.id))).toBe(antes);
  });

  it('criterio 14: la app cambia abre_el, actualizado_por y actualizado_en de su propia fila (afecta 1 fila)', async () => {
    const afectadas = await actualizarApertura('app', e.A.id, {
      abre_el: '2026-12-20',
      actualizado_por: e.adminA.id,
      actualizado_en: new Date('2026-12-18T15:00:00.000Z'),
    });

    expect(afectadas).toBe(1);
    expect((await leerAperturas(e.A.id)).map((fila) => fila.abre_el)).toEqual(['2026-12-20']);
  });

  it.each([
    ['academia_id', 'B'],
    ['anio', 2028],
    ['mes', 2],
    ['id', 'nuevo'],
    ['creado_en', new Date('2026-01-01T00:00:00.000Z')],
  ] as const)(
    'criterio 14: la app no puede cambiar %s (sin privilegio de UPDATE en esa columna): 42501',
    async (columna, valor) => {
      const nuevo =
        columna === 'academia_id' ? e.B.id : columna === 'id' ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : valor;

      await expect(actualizarApertura('app', e.A.id, { [columna]: nuevo })).rejects.toMatchObject({ code: '42501' });
    },
  );

  it('criterio 14: la app no puede borrar una fila ni vaciar la tabla (sin privilegio): 42501, y las filas siguen', async () => {
    for (const sql of [
      'DELETE FROM aperturas_inscripcion WHERE academia_id = $1::uuid',
      'DELETE FROM aperturas_inscripcion',
    ]) {
      await expect(
        ejecutarComo('app', sql, sql.includes('$1') ? [e.A.id] : [], { academiaId: e.A.id }),
        sql,
      ).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      ejecutarComo('app', 'TRUNCATE aperturas_inscripcion', [], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });

    expect((await leerAperturas(e.A.id)).length).toBe(1);
    expect((await leerAperturas(e.B.id)).length).toBe(1);
  });
});

describe('criterio 14: el sembrador de catálogo de la 001', () => {
  let e: Escenario;

  beforeEach(async () => {
    await exigirTablaDeAperturas();
    e = await crearEscenario();
  });

  it('criterio 14: sembrarAperturaDeCatalogo deja una fila de la academia y se puede llamar otra vez (una fila por academia y mes)', async () => {
    await sembrarAperturaDeCatalogo(e.A.id);
    await sembrarAperturaDeCatalogo(e.A.id);

    const filas = await leerAperturas(e.A.id);
    expect(filas.length).toBeGreaterThanOrEqual(1);
    expect(filas.every((fila) => fila.academia_id === e.A.id)).toBe(true);
    expect(await leerAperturas(e.B.id)).toEqual([]);
  });
});
