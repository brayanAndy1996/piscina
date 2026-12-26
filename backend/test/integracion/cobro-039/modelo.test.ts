// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 15, aprobada por Bryan): el ajuste y sus CHECK pasan de `matriculas` a `cobros`; los mismos valores siguen dando los mismos errores.
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos, sembrarCobrable } from '../../utilidades/escenario-pagos';
import type { SolicitudSembrada } from '../../utilidades/inscripciones';

// Criterio 6 (crítico, D-23): la migración borra la tabla `descuentos`, el tipo `tipo_descuento`, sus triggers y funciones y las columnas del descuento y del cobro proporcional de `matriculas`; agrega `ajustado_por` (llave compuesta a
// `usuarios`) y `ajustado_en`. CHECK: monto ajustado, motivo, quién y cuándo, los cuatro nulos o ninguno; monto ajustado entero de 1 a 99999. (Las listas exactas de columnas, llaves y privilegios están en `inscripciones/tablas`,
// `inscripciones/privilegios`, `privilegios-app` y `rol-app`; `clases_totales` y `clases_usadas`, en `inscripciones/checks`.)

const ROLES = ['propietario', 'app'] as const;

describe('039, criterio 6: el modelo del precio fijo', () => {
  let e: EscenarioPagos;
  let cliente: SolicitudSembrada;

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    cliente = await sembrarCobrable(e);
  });

  it('desaparecen la tabla `descuentos`, el tipo `tipo_descuento` y sus funciones, y las columnas del descuento y del cobro proporcional', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT to_regclass('public.descuentos') IS NOT NULL AS tabla,
              EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                       WHERE n.nspname = 'public' AND t.typname = 'tipo_descuento') AS tipo,
              (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public' AND p.proname LIKE '%descuento%') AS funciones,
              (SELECT coalesce(array_agg(column_name::text ORDER BY column_name), '{}') FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'matriculas'
                  AND column_name IN ('descuento_id', 'descuento_tipo', 'descuento_valor', 'es_proporcional', 'clases_por_mes_plan')) AS columnas`,
    );

    expect(rows[0]).toEqual({ tabla: false, tipo: false, funciones: 0, columnas: [] });
  });

  type Columnas = { monto: string | null; motivo: string | null; por: string | null; cuando: string | null };
  const completo = (sobre: Partial<Columnas> = {}): Columnas => ({
    monto: '150',
    motivo: 'Rebaja por hermanos',
    por: 'ADMIN',
    cuando: '2026-11-11T15:00:00.000Z',
    ...sobre,
  });

  /** Escribe las cuatro columnas del ajuste en el cobro de la solicitud (039b); `por: 'ADMIN'` es el administrador de A. */
  const escribir = (rol: (typeof ROLES)[number], c: Columnas) =>
    ejecutarComo(
      rol,
      `UPDATE cobros SET monto_ajustado = $3::numeric, motivo_ajuste = $4, ajustado_por = $5::uuid, ajustado_en = $6::timestamptz
        WHERE academia_id = $1::uuid AND id = (SELECT cobro_id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid)`,
      [e.A.id, cliente.matriculaId, c.monto, c.motivo, c.por === 'ADMIN' ? e.adminA.id : c.por, c.cuando],
      { academiaId: e.A.id },
    );

  it.each(ROLES)('los cuatro campos del ajuste completos o los cuatro nulos se aceptan (%s)', async (rol) => {
    await expect(escribir(rol, completo())).resolves.toMatchObject({ rowCount: 1 });
    await expect(
      escribir(rol, completo({ monto: null, motivo: null, por: null, cuando: null })),
    ).resolves.toMatchObject({
      rowCount: 1,
    });
  });

  it.each(['monto', 'motivo', 'por', 'cuando'] as const)(
    'un ajuste sin `%s` (los otros tres puestos) falla con 23514, como dueño y como app',
    async (campo) => {
      for (const rol of ROLES) {
        await expect(escribir(rol, completo({ [campo]: null })), rol).rejects.toMatchObject({ code: '23514' });
      }
    },
  );

  it.each(['monto', 'motivo', 'por', 'cuando'] as const)(
    'solo `%s` puesto, con los otros tres nulos, falla con 23514',
    async (campo) => {
      const vacio: Columnas = { monto: null, motivo: null, por: null, cuando: null };

      await expect(escribir('propietario', { ...vacio, [campo]: completo()[campo] })).rejects.toMatchObject({
        code: '23514',
      });
    },
  );

  it.each(['0', '-1', '100000', '150.50', 'NaN'])(
    'un monto ajustado de %s (no es un entero de 1 a 99999) falla con 23514',
    async (monto) => {
      for (const rol of ROLES) {
        await expect(escribir(rol, completo({ monto })), rol).rejects.toMatchObject({ code: '23514' });
      }
    },
  );

  it.each(['1', '99999', '150.00'])('un monto ajustado de %s se acepta', async (monto) => {
    await expect(escribir('app', completo({ monto }))).resolves.toMatchObject({ rowCount: 1 });
  });

  it('`ajustado_por` de otra academia o que no existe falla con 23503 (llave compuesta a usuarios)', async () => {
    for (const por of [e.adminB.id, randomUUID()]) {
      await expect(escribir('propietario', completo({ por }))).rejects.toMatchObject({ code: '23503' });
    }
  });
});
