// spec: 049-limite-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { type Contexto, ejecutarComo } from '../../utilidades/base-datos';
import { exigirTabla049, leerFilaDelLimite, ponerLimite } from '../../utilidades/escenario-limite-alumnos';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterios 2 y 5 d (críticos, D-23, D-29) y «Cambios al modelo de datos»: la base en ejecución. Como el rol de la API (`aquagestion_app`): con el contexto de A no lee,
// crea ni cambia la fila de B; sin contexto o con el de plataforma no ve ninguna; nunca puede borrar; solo actualiza `limite` y `actualizado_en`. La base rechaza un
// límite fuera de 1 a 100 000, también al dueño de las tablas.

const SQL_INSERTAR = `INSERT INTO limites_alumnos (academia_id, limite, creado_en, actualizado_en) VALUES ($1::uuid, $2::int, now(), now())`;

describe('criterio 5 d: RLS y privilegios de limites_alumnos', () => {
  let e: Escenario;
  let C: AcademiaDePrueba;

  beforeEach(async () => {
    await exigirTabla049();
    e = await crearEscenario();
    C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    await ponerLimite(e.A.id, 10);
    await ponerLimite(e.B.id, 20);
  });

  const idsDe = async (contexto: Contexto) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM limites_alumnos ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };
  const insertar = (academiaId: string, contexto: Contexto) =>
    ejecutarComo('app', SQL_INSERTAR, [academiaId, 5], contexto);
  const cambiar = async (academiaId: string, contexto: Contexto) =>
    (
      await ejecutarComo(
        'app',
        'UPDATE limites_alumnos SET limite = 3, actualizado_en = now() WHERE academia_id = $1::uuid',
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

  it('en el contexto de A, pedir la fila de B por su id no devuelve nada', async () => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT limite FROM limites_alumnos WHERE academia_id = $1::uuid',
      [e.B.id],
      {
        academiaId: e.A.id,
      },
    );

    expect(rows).toEqual([]);
  });

  it('no se crea la fila de otra academia en el contexto de A, ni con el de plataforma o sin contexto', async () => {
    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      await expect(insertar(C.id, contexto), JSON.stringify(contexto)).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFilaDelLimite(C.id)).toBeUndefined();
  });

  it('la propia academia sí crea y cambia su fila (control)', async () => {
    await insertar(C.id, { academiaId: C.id });

    expect(await cambiar(C.id, { academiaId: C.id })).toBe(1);
    expect((await leerFilaDelLimite(C.id))?.limite).toBe(3);
  });

  it('en el contexto de A, de plataforma o sin contexto, cambiar la fila de B afecta 0 filas', async () => {
    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      expect(await cambiar(e.B.id, contexto), JSON.stringify(contexto)).toBe(0);
    }
    expect((await leerFilaDelLimite(e.B.id))?.limite).toBe(20);
  });

  it.each([
    'UPDATE limites_alumnos SET creado_en = now() WHERE academia_id = $1::uuid',
    'UPDATE limites_alumnos SET academia_id = $1::uuid WHERE academia_id = $1::uuid',
  ])('el rol de la API solo actualiza `limite` y `actualizado_en`: %s falla con 42501', async (sql) => {
    await expect(ejecutarComo('app', sql, [e.A.id], { academiaId: e.A.id })).rejects.toMatchObject({ code: '42501' });
  });

  it.each(['DELETE FROM limites_alumnos', 'TRUNCATE limites_alumnos'])(
    'la API nunca puede borrar ni vaciar la tabla: %s',
    async (sql) => {
      await expect(ejecutarComo('app', sql, [], { academiaId: e.A.id })).rejects.toMatchObject({ code: '42501' });
      expect(await leerFilaDelLimite(e.A.id)).toBeDefined();
      expect(await leerFilaDelLimite(e.B.id)).toBeDefined();
    },
  );

  it('la tabla tiene RLS activada y forzada, y no hay política de borrado', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_class WHERE oid = 'public.limites_alumnos'::regclass`,
    );
    expect(rows[0]).toEqual({ activada: true, forzada: true });
    const politicas = await ejecutarComo(
      'propietario',
      `SELECT cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'limites_alumnos'`,
    );
    const comandos = (politicas.rows as { cmd: string }[]).map((fila) => fila.cmd);
    expect(comandos).not.toContain('DELETE');
    expect(comandos).not.toContain('ALL');
  });
});

describe('criterio 2 y modelo: la base solo acepta de 1 a 100 000, o nulo, y una fila por academia sin borrado en cascada', () => {
  let e: Escenario;

  beforeEach(async () => {
    await exigirTabla049();
    e = await crearEscenario();
    await ponerLimite(e.A.id, 10);
  });

  const escribir = (rol: 'propietario' | 'app', limite: number | null) =>
    ejecutarComo(rol, 'UPDATE limites_alumnos SET limite = $2::int WHERE academia_id = $1::uuid', [e.A.id, limite], {
      academiaId: e.A.id,
    });

  it.each([1, 100_000, null])('acepta %s', async (limite) => {
    await escribir('app', limite);

    expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(limite);
  });

  it.each([0, -1, 100_001])('rechaza %i con 23514, también al dueño de las tablas', async (limite) => {
    for (const rol of ['propietario', 'app'] as const) {
      await expect(escribir(rol, limite), rol).rejects.toMatchObject({ code: '23514' });
    }
    expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(10);
  });

  it('una segunda fila de la misma academia falla con 23505', async () => {
    await expect(ejecutarComo('propietario', SQL_INSERTAR, [e.A.id, 5], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('una fila de una academia que no existe falla con 23503', async () => {
    const id = randomUUID();

    await expect(ejecutarComo('propietario', SQL_INSERTAR, [id, 5], { academiaId: id })).rejects.toMatchObject({
      code: '23503',
    });
  });

  it('la llave foránea a `academias` es la única y no borra en cascada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT confrelid::regclass::text AS destino, confdeltype::text AS al_borrar
         FROM pg_constraint WHERE conrelid = 'public.limites_alumnos'::regclass AND contype = 'f'`,
    );

    expect(rows).toHaveLength(1);
    expect((rows[0] as { destino: string }).destino).toBe('academias');
    expect(['a', 'r']).toContain((rows[0] as { al_borrar: string }).al_borrar);
  });
});
