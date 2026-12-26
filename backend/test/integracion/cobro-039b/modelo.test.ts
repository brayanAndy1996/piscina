// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { conTransaccionRevertida, ejecutarComo } from '../../utilidades/base-datos';
import { sembrarCobro } from '../../utilidades/cobros';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { problemasDeLaPolitica, type PoliticaLeida } from '../../utilidades/politicas';
import { alumnoNuevo, cuantos, type FilaDeCobro, filaDeCobro, insertarCobro, mesesDe, pasoDeCobro } from './filas';

// Criterio 15 (crítico, D-23): `cobros`, con las columnas de «Cambios al modelo», RLS activada y forzada con la forma de 001; la app tiene `SELECT`, `INSERT` y `UPDATE` solo del ajuste y de `actualizado_en`, sin `DELETE`.
// Rechaza con 23514 `meses` fuera de 1 a 12, un monto calculado que no es el precio por los meses hacia arriba, y un ajuste incompleto o fuera de 1 a 99999. Una solicitud tiene como mucho un cobro. En el contexto de A no se
// leen ni escriben filas de B. (La lista exacta de privilegios está además en `privilegios-app` y `rol-app`.)

const ROLES = ['propietario', 'app'] as const;

describe('039b, criterio 15: la tabla cobros', () => {
  let e: EscenarioPagos;
  let alumnoId: string;

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    alumnoId = await alumnoNuevo(e.A.id);
  });

  const fila = (sobre: Partial<FilaDeCobro> = {}) =>
    filaDeCobro({ academiaId: e.A.id, alumnoId, planId: e.plan.id }, sobre);

  it('tiene exactamente las columnas de «Cambios al modelo», con sus tipos y su nulabilidad', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname AS columna, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = 'public.cobros'::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
    );
    const columnas = Object.fromEntries(
      (rows as { columna: string; tipo: string; obligatoria: boolean }[]).map((c) => [
        c.columna,
        `${c.tipo.replace('(3)', '')}${c.obligatoria ? '' : ' nula'}`,
      ]),
    );

    expect(columnas).toEqual({
      id: 'uuid',
      academia_id: 'uuid',
      alumno_id: 'uuid',
      plan_id: 'uuid',
      solicitud_id: 'uuid nula',
      anio: 'smallint',
      mes: 'smallint',
      meses: 'smallint',
      precio_plan: 'numeric(10,2)',
      monto_calculado: 'numeric(10,2)',
      monto_ajustado: 'numeric(10,2) nula',
      motivo_ajuste: 'text nula',
      ajustado_por: 'uuid nula',
      ajustado_en: 'timestamp with time zone nula',
      creado_en: 'timestamp with time zone',
      actualizado_en: 'timestamp with time zone',
    });
  });

  it('sus referencias son llaves compuestas (academia_id, …) y es única por (academia_id, id) y por solicitud', async () => {
    const llaves = await ejecutarComo(
      'propietario',
      `SELECT (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
              c.confrelid::regclass::text AS destino, c.confdeltype::text AS al_borrar
         FROM pg_constraint c WHERE c.conrelid = 'public.cobros'::regclass AND c.contype = 'f'`,
    );
    const unicos = await ejecutarComo(
      'propietario',
      `SELECT (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS columnas
         FROM pg_index i WHERE i.indrelid = 'public.cobros'::regclass AND i.indisunique`,
    );

    expect(
      (llaves.rows as { columnas: string; destino: string; al_borrar: string }[])
        .map((l) => `${l.columnas}->${l.destino}:${l.al_borrar}`)
        .sort(),
    ).toEqual(
      [
        'academia_id->academias:r',
        'academia_id,alumno_id->alumnos:r',
        'academia_id,plan_id->planes:r',
        'academia_id,solicitud_id->solicitudes_inscripcion:r',
        'academia_id,ajustado_por->usuarios:r',
      ].sort(),
    );
    expect((unicos.rows as { columnas: string }[]).map((u) => u.columnas)).toEqual(
      expect.arrayContaining(['academia_id,id', 'academia_id,solicitud_id']),
    );
  });

  it('tiene la RLS activada y forzada, con políticas de SELECT, INSERT y UPDATE de la forma de 001 y sin DELETE', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_class WHERE oid = 'public.cobros'::regclass`,
    );
    const politicas = await conTransaccionRevertida('propietario', undefined, async (cliente) => {
      await cliente.query('SET LOCAL search_path = pg_catalog, public');
      const leidas = await cliente.query(
        `SELECT n.nspname AS esquema, c.relname AS tabla, p.polname AS nombre, p.polcmd::text AS comando, p.polpermissive AS permisiva,
                pg_get_expr(p.polqual, p.polrelid) AS usando, pg_get_expr(p.polwithcheck, p.polrelid) AS comprobando
           FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'cobros'`,
      );
      return leidas.rows as PoliticaLeida[];
    });

    expect(rows).toEqual([{ activada: true, forzada: true }]);
    expect(politicas.map((p) => p.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
  });

  it.each([
    'id = gen_random_uuid()',
    'academia_id = gen_random_uuid()',
    'alumno_id = gen_random_uuid()',
    'plan_id = gen_random_uuid()',
    'solicitud_id = NULL',
    'anio = 2028',
    'mes = 2',
    'meses = 2',
    'precio_plan = 1',
    'monto_calculado = 1',
    'creado_en = now()',
  ])('la app no puede cambiar `%s` (42501)', async (cambio) => {
    await insertarCobro('propietario', e.A.id, fila());

    await expect(ejecutarComo('app', `UPDATE cobros SET ${cambio}`, [], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('la app no puede borrar ni vaciar cobros (42501), y sí cambiar el ajuste, quién, cuándo y actualizado_en', async () => {
    await insertarCobro('app', e.A.id, fila());
    const comoApp = (sql: string, parametros: unknown[] = []) =>
      ejecutarComo('app', sql, parametros, { academiaId: e.A.id });

    await expect(comoApp('DELETE FROM cobros')).rejects.toMatchObject({ code: '42501' });
    await expect(comoApp('TRUNCATE cobros CASCADE')).rejects.toMatchObject({ code: '42501' });
    const ajuste = await comoApp(
      `UPDATE cobros SET monto_ajustado = 250, motivo_ajuste = 'Rebaja', ajustado_por = $1::uuid, ajustado_en = now(),
              actualizado_en = now()`,
      [e.secretariaA.id],
    );
    expect(ajuste.rowCount).toBe(1);
  });

  it.each([0, 13, -1])('meses = %i falla con 23514, como dueño y como app', async (meses) => {
    for (const rol of ROLES) {
      const cobro = fila({ meses, monto_calculado: '100.00' });
      await expect(insertarCobro(rol, e.A.id, cobro, mesesDe(cobro)), rol).rejects.toMatchObject({ code: '23514' });
    }
    expect(await cuantos('cobros', e.A.id)).toBe(0);
  });

  it.each([
    ['100.00', 1, '100.00', true],
    ['120.50', 1, '121.00', true],
    ['120.50', 3, '362.00', true],
    ['120.50', 3, '361.50', false],
    ['120.50', 3, '363.00', false],
    ['100.00', 12, '1200.00', true],
    ['0.10', 1, '1.00', true],
    ['0.10', 1, '0.10', false],
    ['100.00', 3, '299.00', false],
    ['100.00', 3, '301.00', false],
  ])('precio %s por %i meses con monto calculado %s: aceptado = %s', async (precio, meses, calculado, aceptado) => {
    const cobro = fila({ precio_plan: precio, meses, monto_calculado: calculado });

    const escrito = insertarCobro('app', e.A.id, cobro);

    if (aceptado) await expect(escrito).resolves.toBeUndefined();
    else await expect(escrito).rejects.toMatchObject({ code: '23514' });
  });

  const AJUSTE = {
    monto_ajustado: '250',
    motivo_ajuste: 'Rebaja por hermanos',
    ajustado_por: 'ADMIN',
    ajustado_en: '2026-12-28T15:00:00.000Z',
  };
  const ajusteCon = (sobre: Partial<Record<keyof typeof AJUSTE, string | null>>) => {
    const completo = { ...AJUSTE, ...sobre };
    return fila({ ...completo, ajustado_por: completo.ajustado_por === 'ADMIN' ? e.adminA.id : completo.ajustado_por });
  };

  it.each(['monto_ajustado', 'motivo_ajuste', 'ajustado_por', 'ajustado_en'] as const)(
    'un ajuste sin `%s` falla con 23514',
    async (campo) => {
      for (const rol of ROLES) {
        await expect(insertarCobro(rol, e.A.id, ajusteCon({ [campo]: null })), rol).rejects.toMatchObject({
          code: '23514',
        });
      }
    },
  );

  it.each(['0', '-1', '100000', '150.50', 'NaN'])('un monto ajustado de %s falla con 23514', async (monto) => {
    await expect(insertarCobro('app', e.A.id, ajusteCon({ monto_ajustado: monto }))).rejects.toMatchObject({
      code: '23514',
    });
  });

  it.each(['1', '99999'])('un monto ajustado de %s se acepta', async (monto) => {
    await expect(insertarCobro('app', e.A.id, ajusteCon({ monto_ajustado: monto }))).resolves.toBeUndefined();
  });

  it('una solicitud tiene como mucho un cobro (23505); las renovaciones, sin solicitud, pueden ser varias', async () => {
    const sembrado = await sembrarCobro({
      academiaId: e.A.id,
      planId: e.plan.id,
      claseIds: [e.lunes.id],
      desde: { anio: 2027, mes: 1 },
      meses: 3,
    });
    const otro = filaDeCobro(
      { academiaId: e.A.id, alumnoId: sembrado.alumnoId, planId: e.plan.id },
      { solicitud_id: sembrado.solicitudId, mes: 6 },
    );

    await expect(insertarCobro('propietario', e.A.id, otro)).rejects.toMatchObject({ code: '23505' });
    await expect(insertarCobro('app', e.A.id, fila())).resolves.toBeUndefined();
    await expect(insertarCobro('app', e.A.id, fila({ mes: 6 }))).resolves.toBeUndefined();
  });

  describe('aislamiento', () => {
    let deB: FilaDeCobro;
    let deA: FilaDeCobro;

    beforeEach(async () => {
      deA = fila();
      await insertarCobro('propietario', e.A.id, deA);
      const alumnoB = await alumnoNuevo(e.B.id);
      deB = filaDeCobro({ academiaId: e.B.id, alumnoId: alumnoB, planId: e.planB.id });
      await insertarCobro('propietario', e.B.id, deB);
    });

    const ids = async (contexto: { academiaId?: string; plataforma?: boolean }) =>
      (await ejecutarComo('app', 'SELECT id::text AS id FROM cobros', [], contexto)).rows.map(
        (r: { id: string }) => r.id,
      );

    it('en el contexto de A se ven solo los de A; en plataforma o sin contexto, ninguno', async () => {
      expect(await ids({ academiaId: e.A.id })).toEqual([deA.id]);
      expect(await ids({ academiaId: e.B.id })).toEqual([deB.id]);
      expect(await ids({ plataforma: true })).toEqual([]);
      expect(await ids({})).toEqual([]);
    });

    it('en el contexto de A no se inserta en B (42501) ni se cambia una fila de B (0 filas)', async () => {
      const alumnoB = await alumnoNuevo(e.B.id);
      const nuevo = filaDeCobro({ academiaId: e.B.id, alumnoId: alumnoB, planId: e.planB.id });

      await expect(insertarCobro('app', e.A.id, nuevo)).rejects.toMatchObject({ code: '42501' });
      const cambio = await ejecutarComo(
        'app',
        'UPDATE cobros SET actualizado_en = now() WHERE id = $1::uuid',
        [deB.id],
        { academiaId: e.A.id },
      );
      expect(cambio.rowCount).toBe(0);
      expect(await cuantos('cobros', e.B.id)).toBe(1);
    });

    it.each(['alumno_id', 'plan_id', 'solicitud_id', 'ajustado_por'] as const)(
      'un cobro de A con el `%s` de B (o que no existe) falla con 23503, también para el dueño',
      async (campo) => {
        const solicitudB = await sembrarCobro({
          academiaId: e.B.id,
          planId: e.planB.id,
          claseIds: [e.lunesB.id],
          desde: { anio: 2027, mes: 6 },
          meses: 1,
        });
        const ajeno = {
          alumno_id: solicitudB.alumnoId,
          plan_id: e.planB.id,
          solicitud_id: solicitudB.solicitudId,
          ajustado_por: e.adminB.id,
        }[campo];
        for (const valor of [ajeno, randomUUID()]) {
          const cobro = fila({
            ...(campo === 'ajustado_por'
              ? { monto_ajustado: '250', motivo_ajuste: 'Rebaja', ajustado_en: '2026-12-28T15:00:00.000Z' }
              : {}),
            mes: 6,
            [campo]: valor,
          });
          // Sin meses: la llave del cobro falla antes que la regla de completitud.
          await expect(
            ejecutarComo('propietario', pasoDeCobro(cobro).sql, pasoDeCobro(cobro).valores, { academiaId: e.A.id }),
          ).rejects.toMatchObject({ code: '23503' });
        }
      },
    );
  });
});
