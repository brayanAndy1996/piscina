// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { type Contexto, ejecutarComo, limpiarBase, type RolPruebas, urlAppPruebas } from '../../utilidades/base-datos';
import { crearAlumnoSolo } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 13 (crítico, D-23): `bloqueos_cuenta`. Como mucho un bloqueo abierto por alumno (23505); un bloqueo cerrado no cambia y no se cierra dos veces (23514); cerrar exige quién y cuándo; alumno o usuario de otra academia, 23503; la app tiene SELECT,
// INSERT y UPDATE solo de las columnas del cierre, sin DELETE; RLS activada y forzada.

interface Padres {
  academiaId: string;
  alumnoId: string;
  usuarioId: string;
}

async function prepararAcademia(): Promise<Padres> {
  const academiaId = (await crearAcademiaDePrueba()).id;
  const alumnoId = await crearAlumnoSolo(academiaId);
  const usuarioId = (await crearUsuarioDePrueba({ academiaId, rol: 'SECRETARIA' })).id;
  return { academiaId, alumnoId, usuarioId };
}

interface Fila {
  id?: string;
  academiaId?: string;
  alumnoId?: string;
  pagadoHasta?: string | null;
  reactivadaEn?: string | null;
  reactivadaPor?: string | null;
}

async function insertar(rol: RolPruebas, p: Padres, sobre: Fila = {}, contexto?: Contexto): Promise<string> {
  const id = sobre.id ?? randomUUID();
  await ejecutarComo(
    rol,
    `INSERT INTO bloqueos_cuenta (id, academia_id, alumno_id, bloqueada_desde, pagado_hasta, creado_en, reactivada_en, reactivada_por)
     VALUES ($1::uuid, $2::uuid, $3::uuid, '2027-02-16', $4, TIMESTAMPTZ '2027-02-20 10:00:00-05', $5, $6::uuid)`,
    [
      id,
      sobre.academiaId ?? p.academiaId,
      sobre.alumnoId ?? p.alumnoId,
      sobre.pagadoHasta === undefined ? '2027-01-31' : sobre.pagadoHasta,
      sobre.reactivadaEn ?? null,
      sobre.reactivadaPor ?? null,
    ],
    contexto ?? { academiaId: p.academiaId },
  );
  return id;
}

const CUANDO = '2027-02-22T15:00:00.000Z';

const actualizar = (rol: RolPruebas, p: Padres, id: string, asignaciones: string, valores: unknown[] = []) =>
  ejecutarComo(
    rol,
    `UPDATE bloqueos_cuenta SET ${asignaciones} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [p.academiaId, id, ...valores],
    { academiaId: p.academiaId },
  );

const cerrar = (rol: RolPruebas, p: Padres, id: string) =>
  actualizar(rol, p, id, 'reactivada_en = $3, reactivada_por = $4::uuid', [CUANDO, p.usuarioId]);

/**
 * Las filas que ve ese rol. El propietario de la base puede ser superusuario (en la integración continua lo es) y saltarse la RLS, así que su lectura filtra
 * por academia; la de la app no filtra, para que solo la RLS la limite.
 */
const filas = async (academiaId: string, rol: RolPruebas = 'propietario', contexto?: Contexto) =>
  (
    await ejecutarComo(
      rol,
      `SELECT id::text AS id, reactivada_por::text AS reactivada_por, (reactivada_en IS NOT NULL) AS cerrada, (pagado_hasta IS NULL) AS sin_pago
         FROM bloqueos_cuenta ${rol === 'propietario' ? 'WHERE academia_id = $1::uuid' : ''} ORDER BY creado_en, id`,
      rol === 'propietario' ? [academiaId] : [],
      contexto ?? { academiaId },
    )
  ).rows as { id: string; reactivada_por: string | null; cerrada: boolean; sin_pago: boolean }[];

const rechazaCon = (promesa: Promise<unknown>, codigo: string) =>
  expect(promesa).rejects.toMatchObject({ code: codigo });

describe('043a: la tabla bloqueos_cuenta (criterio 13)', () => {
  let A: Padres;
  let B: Padres;

  beforeAll(async () => {
    await limpiarBase();
  });
  beforeEach(async () => {
    A = await prepararAcademia();
    B = await prepararAcademia();
  });

  it('tiene las columnas de la spec, y solo pagado_hasta, reactivada_en y reactivada_por pueden ser nulas', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT column_name AS columna, is_nullable = 'YES' AS nula FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'bloqueos_cuenta' ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { columna: 'academia_id', nula: false },
      { columna: 'alumno_id', nula: false },
      { columna: 'bloqueada_desde', nula: false },
      { columna: 'creado_en', nula: false },
      { columna: 'id', nula: false },
      { columna: 'pagado_hasta', nula: true },
      { columna: 'reactivada_en', nula: true },
      { columna: 'reactivada_por', nula: true },
    ]);
  });

  it('pagado_hasta puede ser nulo (no tenía meses pagados)', async () => {
    await insertar('app', A, { pagadoHasta: null });

    expect(await filas(A.academiaId)).toMatchObject([{ sin_pago: true, cerrada: false }]);
  });

  describe('como mucho un bloqueo abierto por alumno (23505)', () => {
    it.each(['propietario', 'app'] as const)('como %s, un segundo bloqueo abierto se rechaza', async (rol) => {
      await insertar(rol, A);

      await rechazaCon(insertar(rol, A), '23505');

      expect(await filas(A.academiaId)).toHaveLength(1);
    });

    it('cerrado el primero, puede haber otro abierto, y los cerrados no cuentan', async () => {
      const primero = await insertar('app', A);
      await cerrar('app', A, primero);
      const segundo = await insertar('app', A);
      await cerrar('app', A, segundo);
      await insertar('app', A);

      expect((await filas(A.academiaId)).map((f) => f.cerrada).sort()).toEqual([false, true, true]);
    });

    it('otro alumno de la academia y el de otra academia tienen el suyo', async () => {
      const otro = await crearAlumnoSolo(A.academiaId);
      await insertar('app', A);
      await insertar('app', A, { alumnoId: otro });
      await insertar('app', B);

      expect(await filas(A.academiaId)).toHaveLength(2);
      expect(await filas(B.academiaId)).toHaveLength(1);
    });
  });

  describe('cerrar exige quién y cuándo, una sola vez (23514)', () => {
    it.each(['propietario', 'app'] as const)('como %s, se cierra con quién y cuándo', async (rol) => {
      const id = await insertar(rol, A);

      const resultado = await cerrar(rol, A, id);

      expect(resultado.rowCount).toBe(1);
      expect(await filas(A.academiaId)).toMatchObject([{ id, cerrada: true, reactivada_por: A.usuarioId }]);
    });

    it.each(['propietario', 'app'] as const)('como %s, no se cierra sin quién ni sin cuándo', async (rol) => {
      const id = await insertar('propietario', A);

      await rechazaCon(actualizar(rol, A, id, 'reactivada_en = $3', [CUANDO]), '23514');
      await rechazaCon(actualizar(rol, A, id, 'reactivada_por = $3::uuid', [A.usuarioId]), '23514');

      expect(await filas(A.academiaId)).toMatchObject([{ cerrada: false, reactivada_por: null }]);
    });

    it.each(['propietario', 'app'] as const)('como %s, no se cierra dos veces', async (rol) => {
      const id = await insertar('propietario', A);
      await cerrar(rol, A, id);
      const otro = (await crearUsuarioDePrueba({ academiaId: A.academiaId, rol: 'ADMIN' })).id;

      await rechazaCon(cerrar(rol, A, id), '23514');
      await rechazaCon(
        actualizar(rol, A, id, 'reactivada_en = $3, reactivada_por = $4::uuid', ['2027-03-01T15:00:00.000Z', otro]),
        '23514',
      );

      expect(await filas(A.academiaId)).toMatchObject([{ cerrada: true, reactivada_por: A.usuarioId }]);
    });

    it('un bloqueo cerrado no cambia, tampoco para el dueño de la tabla', async () => {
      const id = await insertar('propietario', A);
      await cerrar('propietario', A, id);
      const antes = await filas(A.academiaId);

      await rechazaCon(actualizar('propietario', A, id, "bloqueada_desde = '2027-03-16'"), '23514');
      await rechazaCon(actualizar('propietario', A, id, "pagado_hasta = '2027-02-28'"), '23514');
      await rechazaCon(actualizar('propietario', A, id, 'reactivada_en = NULL, reactivada_por = NULL'), '23514');

      expect(await filas(A.academiaId)).toEqual(antes);
    });
  });

  describe('llaves foráneas compuestas (23503)', () => {
    it.each(['propietario', 'app'] as const)('como %s, el alumno de otra academia', async (rol) => {
      await rechazaCon(insertar(rol, A, { alumnoId: B.alumnoId }), '23503');
      await rechazaCon(insertar(rol, A, { alumnoId: randomUUID() }), '23503');
      expect(await filas(A.academiaId)).toEqual([]);
    });

    it.each(['propietario', 'app'] as const)('como %s, quien reactiva es un usuario de otra academia', async (rol) => {
      const id = await insertar('propietario', A);

      await rechazaCon(
        actualizar(rol, A, id, 'reactivada_en = $3, reactivada_por = $4::uuid', [CUANDO, B.usuarioId]),
        '23503',
      );

      expect(await filas(A.academiaId)).toMatchObject([{ cerrada: false }]);
    });
  });

  describe('privilegios de la app', () => {
    const rolDeLaApp = () => decodeURIComponent(new URL(urlAppPruebas()).username);

    it('SELECT e INSERT de la tabla, UPDATE solo de las columnas del cierre, sin DELETE ni TRUNCATE', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT has_table_privilege($1, 'public.bloqueos_cuenta', 'SELECT') AS seleccionar,
                has_table_privilege($1, 'public.bloqueos_cuenta', 'INSERT') AS insertar,
                has_table_privilege($1, 'public.bloqueos_cuenta', 'DELETE') AS borrar,
                has_table_privilege($1, 'public.bloqueos_cuenta', 'TRUNCATE') AS vaciar,
                (SELECT array_agg(column_name::text ORDER BY column_name) FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'bloqueos_cuenta'
                    AND has_column_privilege($1, 'public.bloqueos_cuenta', column_name, 'UPDATE')) AS actualizables`,
        [rolDeLaApp()],
      );
      expect(rows[0]).toEqual({
        seleccionar: true,
        insertar: true,
        borrar: false,
        vaciar: false,
        actualizables: ['reactivada_en', 'reactivada_por'],
      });
    });

    it('la app no puede borrar ni cambiar la fecha, lo pagado, el alumno o la academia (42501)', async () => {
      const id = await insertar('app', A);

      await rechazaCon(
        ejecutarComo('app', 'DELETE FROM bloqueos_cuenta WHERE id = $1::uuid', [id], { academiaId: A.academiaId }),
        '42501',
      );
      await rechazaCon(actualizar('app', A, id, "bloqueada_desde = '2027-03-16'"), '42501');
      await rechazaCon(actualizar('app', A, id, "pagado_hasta = '2027-02-28'"), '42501');
      await rechazaCon(actualizar('app', A, id, 'alumno_id = $3::uuid', [randomUUID()]), '42501');
      await rechazaCon(actualizar('app', A, id, 'academia_id = $3::uuid', [B.academiaId]), '42501');

      expect(await filas(A.academiaId)).toHaveLength(1);
    });
  });

  describe('seguridad a nivel de fila', () => {
    it('está activada y forzada, con políticas de lectura, creación y modificación, y ninguna de borrado', async () => {
      const tabla = await ejecutarComo(
        'propietario',
        "SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_class WHERE oid = 'public.bloqueos_cuenta'::regclass",
      );
      expect(tabla.rows[0]).toEqual({ activada: true, forzada: true });
      const politicas = await ejecutarComo(
        'propietario',
        "SELECT cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bloqueos_cuenta' ORDER BY cmd",
      );
      expect(politicas.rows.map((f: { cmd: string }) => f.cmd)).toEqual(['INSERT', 'SELECT', 'UPDATE']);
    });

    it('la app solo ve y modifica las filas de su academia, y sin contexto ninguna', async () => {
      const deA = await insertar('app', A);
      await insertar('app', B);

      expect((await filas(A.academiaId, 'app')).map((f) => f.id)).toEqual([deA]);
      expect(await filas(A.academiaId, 'app', {})).toEqual([]);
      expect(await filas(A.academiaId, 'app', { plataforma: true })).toEqual([]);
      const desdeB = await ejecutarComo(
        'app',
        'UPDATE bloqueos_cuenta SET reactivada_en = $2, reactivada_por = $3::uuid WHERE id = $1::uuid',
        [deA, CUANDO, B.usuarioId],
        { academiaId: B.academiaId },
      );
      expect(desdeB.rowCount).toBe(0);
      expect((await filas(A.academiaId))[0]).toMatchObject({ cerrada: false });
    });

    it('la app en la academia A no crea un bloqueo de B (42501)', async () => {
      await rechazaCon(insertar('app', B, {}, { academiaId: A.academiaId }), '42501');

      expect(await filas(B.academiaId)).toEqual([]);
    });
  });
});
