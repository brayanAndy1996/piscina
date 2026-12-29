// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { exigirTablaDeCuposCreada, filasDeCupo } from './ayudantes';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 16 (crítico, D-43 punto 9, D-23): la tabla `cupos_por_hora` en la base: una fila por academia y hora; `cupo` de 1 a 500 o nulo (cerrada); 23514 con un cupo fuera de rango o una hora que no es un bloque; 23505 con la hora repetida;
// 23503 con `actualizado_por` de otra academia; RLS activada y forzada; la app con `SELECT`, `INSERT` y `UPDATE (cupo, actualizado_por, actualizado_en)`, sin `DELETE`; `clases` sin la columna `aforo`.

const INSERTAR = `INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por, creado_en, actualizado_en)
  VALUES ($1::uuid, $2::time(0), $3::int, $4::uuid, now(), now())`;

describe('cupos_por_hora en la base (criterio 16)', () => {
  let e: Escenario;

  beforeEach(async () => {
    await exigirTablaDeCuposCreada();
    e = await crearEscenario();
  });

  const insertar = (hora: string, cupo: number | null, academiaId = e.A.id, por = e.adminA.id) =>
    ejecutarComo('propietario', INSERTAR, [academiaId, hora, cupo, por], { academiaId });
  const codigoDe = async (trabajo: Promise<unknown>): Promise<string | undefined> => {
    try {
      await trabajo;
      return undefined;
    } catch (error) {
      return (error as { code?: string }).code;
    }
  };

  it('acepta los cupos 1, 500 y nulo, y las horas de 06:00 a 20:00; una fila por academia y hora', async () => {
    await insertar('06:00', 1);
    await insertar('07:00', 500);
    await insertar('20:00', null);
    await insertar('06:00', 7, e.B.id, e.adminB.id);

    expect(await filasDeCupo(e.A.id)).toEqual({ '06:00': 1, '07:00': 500, '20:00': null });
    expect(await filasDeCupo(e.B.id)).toEqual({ '06:00': 7 });
  });

  it.each([0, -1, 501])('23514 con el cupo %i', async (cupo) => {
    expect(await codigoDe(insertar('07:00', cupo))).toBe('23514');
  });

  it.each(['05:00', '21:00', '07:30', '07:00:30', '00:00'])(
    '23514 con la hora %s, que no es un bloque',
    async (hora) => {
      expect(await codigoDe(insertar(hora, 10))).toBe('23514');
    },
  );

  it('23505 con la hora repetida en la misma academia', async () => {
    await insertar('07:00', 10);

    expect(await codigoDe(insertar('07:00', 11))).toBe('23505');
  });

  it('23503 con un `actualizado_por` de otra academia o que no existe', async () => {
    expect(await codigoDe(insertar('07:00', 10, e.A.id, e.adminB.id))).toBe('23503');
    expect(await codigoDe(insertar('08:00', 10, e.A.id, randomUUID()))).toBe('23503');
  });

  it('la seguridad a nivel de fila está activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.cupos_por_hora'::regclass`,
    );

    expect(rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
  });

  it('como la app: solo se ven las filas de la academia del contexto; sin contexto, ninguna; y no se escribe una fila de otra academia', async () => {
    await insertar('07:00', 10);
    await insertar('07:00', 20, e.B.id, e.adminB.id);
    const SQL = 'SELECT cupo::int AS cupo FROM cupos_por_hora';

    expect((await ejecutarComo('app', SQL, [], { academiaId: e.A.id })).rows).toEqual([{ cupo: 10 }]);
    expect((await ejecutarComo('app', SQL, [], { academiaId: e.B.id })).rows).toEqual([{ cupo: 20 }]);
    expect((await ejecutarComo('app', SQL)).rows).toEqual([]);
    const tocadas = await ejecutarComo(
      'app',
      'UPDATE cupos_por_hora SET cupo = 99 WHERE academia_id = $1::uuid',
      [e.B.id],
      { academiaId: e.A.id },
    );
    expect(tocadas.rowCount).toBe(0);
    expect(
      await codigoDe(ejecutarComo('app', INSERTAR, [e.B.id, '08:00', 5, e.adminB.id], { academiaId: e.A.id })),
    ).toBe('42501');
    expect(await filasDeCupo(e.B.id)).toEqual({ '07:00': 20 });
  });

  it('como la app: inserta y cambia `cupo`, `actualizado_por` y `actualizado_en`', async () => {
    await conTransaccionRevertida('app', { academiaId: e.A.id }, async (cliente) => {
      await cliente.query(INSERTAR, [e.A.id, '07:00', 10, e.adminA.id]);
      const r = await cliente.query(
        'UPDATE cupos_por_hora SET cupo = NULL, actualizado_por = $1::uuid, actualizado_en = now()',
        [e.adminA.id],
      );
      expect(r.rowCount).toBe(1);
    });
  });

  it.each([
    ['borrar', 'DELETE FROM cupos_por_hora'],
    ['cambiar la hora', `UPDATE cupos_por_hora SET hora_inicio = '09:00'`],
    ['cambiar la academia', 'UPDATE cupos_por_hora SET academia_id = academia_id'],
    ['cambiar creado_en', 'UPDATE cupos_por_hora SET creado_en = now()'],
    ['vaciar', 'TRUNCATE cupos_por_hora'],
  ])('como la app: %s es 42501', async (_nombre, sql) => {
    await insertar('07:00', 10);

    expect(await codigoDe(ejecutarComo('app', sql, [], { academiaId: e.A.id }))).toBe('42501');
    expect(await filasDeCupo(e.A.id)).toEqual({ '07:00': 10 });
  });

  it('`clases` pierde la columna `aforo`, su CHECK y su privilegio', async () => {
    const columnas = await ejecutarComo(
      'propietario',
      `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clases' AND column_name = 'aforo'`,
    );
    const restricciones = await ejecutarComo(
      'propietario',
      `SELECT count(*)::int AS n FROM pg_catalog.pg_constraint WHERE conrelid = 'public.clases'::regclass AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%aforo%'`,
    );

    expect(columnas.rows).toEqual([{ n: 0 }]);
    expect(restricciones.rows).toEqual([{ n: 0 }]);
  });
});
