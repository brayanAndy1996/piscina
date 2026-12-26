// spec: 039-cobro (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { alumnoNuevo, cuantos, filaDeCobro, mesesDe, pasoDeCobro, pasoDeMes } from './filas';

// Criterio 16 (crítico; ronda 1 de la 039b): `cobros_completos` corre al confirmar. Si el contexto de la academia cambió antes, la RLS le esconde el cobro: lo que no se ve nunca se da por bueno (como el
// criterio 58 de 007). Un cobro de tres meses con una sola matrícula responde 23514 también así, y no queda nada.

describe('039b, criterio 16: el contexto cambia antes de confirmar', () => {
  let e: EscenarioPagos;

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
  });

  it.each([
    ['el de otra academia', () => e.B.id],
    ['vacío', () => ''],
  ])('con el contexto %s, un cobro incompleto no se confirma', async (_nombre, contexto) => {
    const cobro = filaDeCobro({ academiaId: e.A.id, alumnoId: await alumnoNuevo(e.A.id), planId: e.plan.id });
    const primerMes = mesesDe(cobro)[0];
    if (!primerMes) throw new Error('el cobro sembrado no tiene meses');

    const confirmar = conClienteComo('app', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
        for (const { sql, valores } of [pasoDeCobro(cobro), pasoDeMes(primerMes)])
          await cliente.query(sql, valores as unknown[]);
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [contexto()]);
        await cliente.query('COMMIT');
      } catch (error) {
        await cliente.query('ROLLBACK');
        throw error;
      }
    });

    await expect(confirmar).rejects.toMatchObject({ code: '23514' });
    expect([await cuantos('cobros', e.A.id), await cuantos('matriculas', e.A.id)]).toEqual([0, 0]);
  });
});
