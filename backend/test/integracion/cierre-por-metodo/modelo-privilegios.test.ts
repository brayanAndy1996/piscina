// spec: 040-cierre-caja (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  actualizarFilasCaja,
  COLUMNAS_DE_DESGLOSE,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  filaCierreValida,
  insertarFilaCaja,
  leerCierres,
  RECIBIDO_POR_SEMBRADO,
} from '../../utilidades/caja';

// Criterio 3 (crítico, D-23, D-39 punto 3): las políticas de `cierres_caja`, la llave compuesta y los índices no cambian (siguen probándose en
// `caja/rls-llaves`, `caja/indices-unicos` y `caja-turnos/modelo-migraciones`). El rol de la app conserva solo `SELECT` e `INSERT`: un `UPDATE` de
// cualquiera de las columnas nuevas falla con 42501. Desde B no se leen ni se crean cierres de A.

const COLUMNAS_NUEVAS: readonly (readonly [string, unknown])[] = [
  ...Object.values(COLUMNAS_DE_DESGLOSE).map((columna) => [columna, 0] as const),
  ['declarado_yape', '1.00'],
  ['declarado_transferencia', '1.00'],
  ['diferencia_yape', '0.00'],
  ['diferencia_transferencia', '0.00'],
  ['recibido_por', 'Otra Persona'],
];

describe('criterio 3: RLS y privilegios de las columnas nuevas de cierres_caja', () => {
  let e: EscenarioCaja;
  let cajaId: string;
  let cierreId: string;

  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
    cajaId = (await crearCajaDePrueba(e.A.id, e.secretariaA.id)).id;
    const fila = filaCierreValida(cajaId, e.secretariaA.id);
    cierreId = fila['id'] as string;
    await insertarFilaCaja('propietario', 'cierres_caja', e.A.id, fila);
  });

  it.each(COLUMNAS_NUEVAS)(
    'criterio 3: un UPDATE de %s con el rol de la app falla con 42501 y no cambia nada',
    async (columna, valor) => {
      const antes = await leerCierres(e.A.id);

      await expect(
        actualizarFilasCaja('app', 'cierres_caja', e.A.id, { id: cierreId }, { [columna]: valor }),
      ).rejects.toMatchObject({ code: '42501' });

      expect(await leerCierres(e.A.id)).toEqual(antes);
    },
  );

  it('criterio 3: el rol de la app sigue con SELECT e INSERT en la tabla, sin UPDATE de ninguna de las dieciséis columnas nuevas ni DELETE', async () => {
    const tabla = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.has_table_privilege('aquagestion_app', 'public.cierres_caja', 'SELECT') AS lee,
              pg_catalog.has_table_privilege('aquagestion_app', 'public.cierres_caja', 'INSERT') AS inserta,
              pg_catalog.has_table_privilege('aquagestion_app', 'public.cierres_caja', 'UPDATE') AS actualiza,
              pg_catalog.has_table_privilege('aquagestion_app', 'public.cierres_caja', 'DELETE') AS borra`,
    );
    expect(tabla.rows).toEqual([{ lee: true, inserta: true, actualiza: false, borra: false }]);

    const columnas = await ejecutarComo(
      'propietario',
      `SELECT a.attname::text AS columna, pg_catalog.has_column_privilege('aquagestion_app', a.attrelid, a.attnum, 'UPDATE') AS actualiza
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = 'public.cierres_caja'::pg_catalog.regclass AND a.attname = ANY($1::text[]) ORDER BY a.attname`,
      [COLUMNAS_NUEVAS.map(([columna]) => columna)],
    );
    expect(columnas.rows).toEqual(
      COLUMNAS_NUEVAS.map(([columna]) => columna)
        .sort()
        .map((columna) => ({ columna, actualiza: false })),
    );
  });

  it('criterio 3: la app, en el contexto de A, lee las columnas nuevas de su cierre; en el de B y sin contexto, no ve ninguna fila', async () => {
    const sql = `SELECT recibido_por, declarado_yape::text AS declarado_yape, billete_100 FROM cierres_caja WHERE id = $1::uuid`;

    const deA = await ejecutarComo('app', sql, [cierreId], { academiaId: e.A.id });
    const deB = await ejecutarComo('app', sql, [cierreId], { academiaId: e.B.id });
    const sinContexto = await ejecutarComo('app', sql, [cierreId]);

    expect(deA.rows).toEqual([{ recibido_por: RECIBIDO_POR_SEMBRADO, declarado_yape: '88.00', billete_100: 1 }]);
    expect(deB.rows).toEqual([]);
    expect(sinContexto.rows).toEqual([]);
  });

  it('criterio 3: desde B no se crea un cierre de A: con la academia de A falla con 42501, y con la de B sobre la caja de A, con 23503', async () => {
    const ajena = filaCierreValida(cajaId, e.secretariaA.id, {}, { numero: 2 });
    const cruzada = filaCierreValida(cajaId, e.secretariaB.id, {}, { numero: 2 });
    const antes = await leerCierres(e.A.id);

    await expect(
      insertarFilaCaja('app', 'cierres_caja', e.A.id, ajena, { contexto: { academiaId: e.B.id } }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(insertarFilaCaja('app', 'cierres_caja', e.B.id, cruzada)).rejects.toMatchObject({ code: '23503' });

    expect(await leerCierres(e.A.id)).toEqual(antes);
    expect(await leerCierres(e.B.id)).toEqual([]);
  });
});
