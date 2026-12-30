// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas, urlAppPruebas } from '../../utilidades/base-datos';
import { codigoDeError } from '../../utilidades/escenario-carnet';
import { type Escenario035, sembrarBase } from '../asistencia-entrenadores/utilidades';
import { exigirTablaDeFotos } from './utilidades';

// Criterios 1 y 6 (críticos; D-23, D-44.2): la tabla `fotos_entrenadores`. Una fila por entrenador con foto, todas las columnas obligatorias, llave
// primaria `(academia_id, entrenador_id)`, llaves compuestas a `usuarios` sin cascada, RLS activada y forzada con la política de la forma de la 001, el
// `CHECK` de la clave (también para el dueño) y los privilegios mínimos de la app (nunca `DELETE`). Se prueba como app y como dueño.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const ROL_APP = decodeURIComponent(new URL(urlAppPruebas()).username);
const COLUMNAS_QUE_LA_APP_PUEDE_CAMBIAR = ['clave', 'version', 'actualizado_en', 'actualizado_por'];

const claveDe = (academiaId: string, entrenadorId: string, version: string): string =>
  `academias/${academiaId}/entrenadores/${entrenadorId}/foto-${version}.jpg`;

interface Fila {
  academia_id: string | null;
  entrenador_id: string | null;
  clave: string | null;
  version: string | null;
  actualizado_en: string | null;
  actualizado_por: string | null;
}

function filaDe(academiaId: string, entrenadorId: string, sobre: Partial<Fila> = {}): Fila {
  const version = sobre.version === undefined ? randomUUID() : sobre.version;
  return {
    academia_id: academiaId,
    entrenador_id: entrenadorId,
    clave: claveDe(academiaId, entrenadorId, version ?? randomUUID()),
    version,
    actualizado_en: '2027-03-08T15:00:00.000Z',
    actualizado_por: entrenadorId,
    ...sobre,
  };
}

const insertar = (rol: RolPruebas, contexto: string, fila: Fila) =>
  ejecutarComo(
    rol,
    `INSERT INTO fotos_entrenadores (academia_id, entrenador_id, clave, version, actualizado_en, actualizado_por)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::timestamptz, $6::uuid)`,
    [fila.academia_id, fila.entrenador_id, fila.clave, fila.version, fila.actualizado_en, fila.actualizado_por],
    { academiaId: contexto },
  );

async function filas(academiaId: string): Promise<{ entrenador_id: string; clave: string }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT entrenador_id, clave FROM fotos_entrenadores WHERE academia_id = $1::uuid ORDER BY entrenador_id',
    [academiaId],
    { academiaId },
  );
  return rows as { entrenador_id: string; clave: string }[];
}

describe('la tabla fotos_entrenadores (criterio 1)', () => {
  let esc: Escenario035;

  beforeEach(async () => {
    await exigirTablaDeFotos();
    esc = await sembrarBase({ conAlumnos: false });
  });

  it('criterio 1: tiene exactamente las columnas de la spec, todas obligatorias, con `version` como UUID', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT column_name AS nombre, is_nullable, udt_name AS tipo FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'fotos_entrenadores' ORDER BY column_name`,
    );
    const columnas = rows as { nombre: string; is_nullable: string; tipo: string }[];

    expect(columnas.map((c) => c.nombre)).toEqual([
      'academia_id',
      'actualizado_en',
      'actualizado_por',
      'clave',
      'entrenador_id',
      'version',
    ]);
    expect(columnas.filter((c) => c.is_nullable !== 'NO')).toEqual([]);
    const tipos = Object.fromEntries(columnas.map((c) => [c.nombre, c.tipo]));
    expect(tipos['version']).toBe('uuid');
    expect(tipos['academia_id']).toBe('uuid');
    expect(tipos['entrenador_id']).toBe('uuid');
    expect(tipos['actualizado_por']).toBe('uuid');
    expect(tipos['actualizado_en']).toBe('timestamptz');
  });

  it.each(['academia_id', 'entrenador_id', 'clave', 'version', 'actualizado_en', 'actualizado_por'] as const)(
    'criterio 1: %s nulo se rechaza',
    async (columna) => {
      const fila = { ...filaDe(esc.A.id, esc.e1.id), [columna]: null };

      const codigo = await codigoDeError(() => insertar('propietario', esc.A.id, fila));

      expect(['23502', '23514', '42501']).toContain(codigo);
      expect(await filas(esc.A.id)).toEqual([]);
    },
  );

  it('criterio 1: la llave primaria es (academia_id, entrenador_id): no hay dos fotos del mismo entrenador', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(oid) AS definicion FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.fotos_entrenadores'::regclass AND contype = 'p'`,
    );
    expect((rows as { definicion: string }[]).map((f) => f.definicion)).toEqual([
      'PRIMARY KEY (academia_id, entrenador_id)',
    ]);

    await insertar('propietario', esc.A.id, filaDe(esc.A.id, esc.e1.id));
    const codigo = await codigoDeError(() => insertar('propietario', esc.A.id, filaDe(esc.A.id, esc.e1.id)));
    expect(codigo).toBe('23505');
  });

  it('criterio 1: las llaves a usuarios son compuestas (empiezan por academia_id) y ninguna borra ni cambia en cascada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(oid) AS definicion, confdeltype::text AS al_borrar, confupdtype::text AS al_cambiar
         FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.fotos_entrenadores'::regclass AND contype = 'f' AND confrelid = 'public.usuarios'::regclass`,
    );
    const llaves = rows as { definicion: string; al_borrar: string; al_cambiar: string }[];
    const columnas = llaves.map((l) => /FOREIGN KEY \(([^)]*)\)/.exec(l.definicion)?.[1]).sort();

    expect(columnas).toEqual(['academia_id, actualizado_por', 'academia_id, entrenador_id']);
    for (const llave of llaves) {
      expect(llave.definicion).toContain('REFERENCES usuarios(academia_id, id)');
      expect(['a', 'r'], `al borrar: ${llave.definicion}`).toContain(llave.al_borrar);
    }
  });

  it('criterio 1: un entrenador o un autor de otra academia (o que no existen) no se pueden escribir (23503)', async () => {
    const casos: Fila[] = [
      // La clave cumple el CHECK: lo que lo detiene es la llave compuesta.
      filaDe(esc.A.id, esc.e1B.id),
      filaDe(esc.A.id, randomUUID()),
      filaDe(esc.A.id, esc.e1.id, { actualizado_por: esc.secretariaB.id }),
    ];

    for (const fila of casos) {
      expect(await codigoDeError(() => insertar('propietario', esc.A.id, fila)), JSON.stringify(fila)).toBe('23503');
    }
    expect(await filas(esc.A.id)).toEqual([]);
  });

  it.each(ROLES)('criterio 1 (%s): la fila con la clave exacta se escribe', async (rol) => {
    await insertar(rol, esc.A.id, filaDe(esc.A.id, esc.e1.id));

    expect(await filas(esc.A.id)).toHaveLength(1);
  });

  const clavesMalas = (): [string, (version: string) => string][] => [
    ['la carpeta de la academia B', (v) => claveDe(esc.B.id, esc.e1.id, v)],
    ['la carpeta de B con su entrenador', (v) => claveDe(esc.B.id, esc.e1B.id, v)],
    ['la carpeta de otro entrenador', (v) => claveDe(esc.A.id, esc.e2.id, v)],
    ['la carpeta de un alumno', (v) => `academias/${esc.A.id}/alumnos/${esc.e1.id}/foto-${v}.jpg`],
    ['otra versión', () => claveDe(esc.A.id, esc.e1.id, randomUUID())],
    ['otra extensión', (v) => claveDe(esc.A.id, esc.e1.id, v).replace('.jpg', '.png')],
    ['algo de más al final', (v) => `${claveDe(esc.A.id, esc.e1.id, v)}.bak`],
    ['una barra delante', (v) => `/${claveDe(esc.A.id, esc.e1.id, v)}`],
    ['un tramo de más', (v) => claveDe(esc.A.id, esc.e1.id, v).replace('/foto-', '/x/foto-')],
    ['un salto de carpeta', (v) => `academias/${esc.A.id}/entrenadores/${esc.e1.id}/../${esc.e2.id}/foto-${v}.jpg`],
    ['mayúsculas', (v) => claveDe(esc.A.id, esc.e1.id, v).toUpperCase()],
    ['vacía', () => ''],
  ];

  it.each(ROLES)(
    'criterio 1 (%s): al insertar, cualquier clave que no sea la exacta se rechaza (23514)',
    async (rol) => {
      for (const [nombre, armar] of clavesMalas()) {
        const version = randomUUID();
        const fila = filaDe(esc.A.id, esc.e1.id, { version, clave: armar(version) });

        expect(await codigoDeError(() => insertar(rol, esc.A.id, fila)), nombre).toBe('23514');
      }
      expect(await filas(esc.A.id)).toEqual([]);
    },
  );

  it.each(ROLES)('criterio 1 (%s): tampoco al cambiar la clave o la versión de una fila que ya existe', async (rol) => {
    const fila = filaDe(esc.A.id, esc.e1.id);
    await insertar('propietario', esc.A.id, fila);
    const cambiar = (columna: 'clave' | 'version', valor: string) =>
      ejecutarComo(
        rol,
        `UPDATE fotos_entrenadores SET ${columna} = $3 WHERE academia_id = $1::uuid AND entrenador_id = $2::uuid`,
        [esc.A.id, esc.e1.id, valor],
        { academiaId: esc.A.id },
      );

    for (const [nombre, armar] of clavesMalas()) {
      expect(await codigoDeError(() => cambiar('clave', armar(fila.version as string))), nombre).toBe('23514');
    }
    expect(await codigoDeError(() => cambiar('version', randomUUID())), 'solo la versión').toBe('23514');
    expect(await filas(esc.A.id)).toEqual([{ entrenador_id: esc.e1.id, clave: fila.clave }]);
  });

  it('criterio 1: la app tiene SELECT, INSERT y UPDATE solo de clave, version, actualizado_en y actualizado_por; nunca DELETE ni TRUNCATE', async () => {
    const { rows: deTabla } = await ejecutarComo(
      'propietario',
      `SELECT p AS privilegio, pg_catalog.has_table_privilege($1, 'public.fotos_entrenadores', p) AS tiene
         FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p`,
      [ROL_APP],
    );
    const deLaTabla = (deTabla as { privilegio: string; tiene: boolean }[])
      .filter((f) => f.tiene)
      .map((f) => f.privilegio)
      .sort();
    const { rows: deColumna } = await ejecutarComo(
      'propietario',
      `SELECT c.column_name AS columna FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.table_name = 'fotos_entrenadores'
          AND pg_catalog.has_column_privilege($1, 'public.fotos_entrenadores', c.column_name, 'UPDATE')`,
      [ROL_APP],
    );

    expect(deLaTabla).toEqual(['INSERT', 'SELECT']);
    expect((deColumna as { columna: string }[]).map((f) => f.columna).sort()).toEqual(
      [...COLUMNAS_QUE_LA_APP_PUEDE_CAMBIAR].sort(),
    );
  });

  it('criterio 1: como app, cambiar el entrenador o la academia y borrar se rechazan (42501)', async () => {
    const fila = filaDe(esc.A.id, esc.e1.id);
    await insertar('propietario', esc.A.id, fila);
    const como = (sql: string, valores: unknown[]) => () => ejecutarComo('app', sql, valores, { academiaId: esc.A.id });

    expect(await codigoDeError(como('UPDATE fotos_entrenadores SET entrenador_id = $1::uuid', [esc.e2.id]))).toBe(
      '42501',
    );
    expect(await codigoDeError(como('UPDATE fotos_entrenadores SET academia_id = $1::uuid', [esc.B.id]))).toBe('42501');
    expect(await codigoDeError(como('DELETE FROM fotos_entrenadores', []))).toBe('42501');
    expect(await filas(esc.A.id)).toEqual([{ entrenador_id: esc.e1.id, clave: fila.clave }]);
  });
});

describe('fotos_entrenadores solo dentro de su academia (criterios 1 y 6)', () => {
  let esc: Escenario035;

  beforeEach(async () => {
    await exigirTablaDeFotos();
    esc = await sembrarBase({ conAlumnos: false });
    await insertar('propietario', esc.A.id, filaDe(esc.A.id, esc.e1.id));
    await insertar('propietario', esc.B.id, filaDe(esc.B.id, esc.e1B.id));
  });

  it('criterio 1: la seguridad a nivel de fila está activada y forzada, con una sola política de la forma de las demás tablas', async () => {
    const { rows: tabla } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
        WHERE oid = 'public.fotos_entrenadores'::regclass`,
    );
    expect(tabla).toEqual([{ activada: true, forzada: true }]);

    const politicas = async (nombre: string) =>
      (
        await ejecutarComo(
          'propietario',
          `SELECT permissive, roles::text AS roles, cmd, qual, with_check FROM pg_catalog.pg_policies
            WHERE schemaname = 'public' AND tablename = $1`,
          [nombre],
        )
      ).rows as Record<string, unknown>[];
    const deLaFoto = await politicas('fotos_entrenadores');

    expect(deLaFoto).toHaveLength(1);
    expect(deLaFoto).toEqual(await politicas('qr_entrenadores'));
  });

  it('criterio 6: con una transacción de A la app no lee, no cambia ni inserta filas de B', async () => {
    const conA = { academiaId: esc.A.id };
    const { rows: visibles } = await ejecutarComo('app', 'SELECT entrenador_id FROM fotos_entrenadores', [], conA);
    expect((visibles as { entrenador_id: string }[]).map((f) => f.entrenador_id)).toEqual([esc.e1.id]);

    const { rows: cambiadas } = await ejecutarComo(
      'app',
      `UPDATE fotos_entrenadores SET actualizado_en = actualizado_en WHERE entrenador_id = $1::uuid RETURNING entrenador_id`,
      [esc.e1B.id],
      conA,
    );
    expect(cambiadas).toEqual([]);

    const antes = await filas(esc.B.id);
    const otra = filaDe(esc.B.id, esc.e1B.id);
    expect(await codigoDeError(() => insertar('app', esc.A.id, otra))).toBe('42501');
    expect(await filas(esc.B.id)).toEqual(antes);
  });

  it('criterio 6: sin academia en la transacción, la app no ve ninguna fila', async () => {
    const { rows } = await ejecutarComo('app', 'SELECT entrenador_id FROM fotos_entrenadores');

    expect(rows).toEqual([]);
  });
});
