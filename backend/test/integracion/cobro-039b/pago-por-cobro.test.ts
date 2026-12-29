// spec: 039-cobro (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { type CobroSembrado, sembrarCobro, sembrarPagoConfirmado } from '../../utilidades/cobros';
import { abrirCajaDeHoy, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { type Columnas, filaPagoValida, insertarPago, leerPagos } from '../../utilidades/pagos';

// Criterio 17 (crítico): `pagos.cobro_id` reemplaza a `matricula_id`: un pago es de un cobro o de una clase particular, nunca de los dos ni de ninguno (23514). Como mucho un pago abierto (pendiente o confirmado) por cobro
// (23505), sea cual sea el mes que se mire. El número de operación, la transición única y «confirmado ⇔ su movimiento de caja» (007) no cambian. (Columnas, llave e índice: `pagos/tablas` y `modelo-pagos`.)

describe('039b, criterio 17: un pago es de un cobro', () => {
  let e: EscenarioPagos;
  let c3: CobroSembrado;
  let cajaId: string;

  const sembrar = (mes: number) =>
    sembrarCobro({
      academiaId: e.A.id,
      planId: e.plan.id,
      claseIds: [e.lunes.id],
      desde: { anio: 2027, mes },
      meses: 3,
    });

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    cajaId = (await abrirCajaDeHoy(e)).id;
    c3 = await sembrar(1);
  });

  const yape = (cobro: CobroSembrado, sobre: Columnas = {}) =>
    filaPagoValida(e.A.id, { alumnoId: cobro.alumnoId, matriculaId: cobro.matriculaIds[0] as string }, {}, sobre);
  const rechazado = (cobro: CobroSembrado, mes = 0) =>
    filaPagoValida(
      e.A.id,
      { alumnoId: cobro.alumnoId, matriculaId: cobro.matriculaIds[mes] as string, usuarioId: e.secretariaA.id },
      { estado: 'RECHAZADO' },
    );

  it.each([1, 2])(
    'un segundo pago pendiente del mismo cobro, aunque mire el mes %i de la racha, falla con 23505',
    async (mes) => {
      await insertarPago('app', e.A.id, yape(c3));

      await expect(insertarPago('app', e.A.id, yape(c3, { matricula_id: c3.matriculaIds[mes] }))).rejects.toMatchObject(
        { code: '23505' },
      );
    },
  );

  it('con un pago confirmado, un pendiente del tercer mes falla con 23505', async () => {
    await sembrarPagoConfirmado(c3, { cajaId, usuarioId: e.secretariaA.id });

    await expect(insertarPago('app', e.A.id, yape(c3, { matricula_id: c3.matriculaIds[2] }))).rejects.toMatchObject({
      code: '23505',
    });
    expect((await leerPagos(e.A.id)).map((p) => [p.cobro_id, p.monto, p.estado])).toEqual([
      [c3.cobroId, '300.00', 'CONFIRMADO'],
    ]);
  });

  it('los rechazados no cuentan: caben dos rechazados y después un pendiente', async () => {
    await insertarPago('app', e.A.id, rechazado(c3));
    await insertarPago('app', e.A.id, rechazado(c3, 1));

    await expect(insertarPago('app', e.A.id, yape(c3))).resolves.toBeUndefined();
    expect(new Set((await leerPagos(e.A.id)).map((p) => p.cobro_id))).toEqual(new Set([c3.cobroId]));
  });

  it('dos cobros del mismo alumno tienen cada uno su pago abierto', async () => {
    const otro = await sembrarCobro({
      academiaId: e.A.id,
      alumnoId: c3.alumnoId,
      conSolicitud: false,
      planId: e.plan.id,
      claseIds: [e.lunes.id],
      desde: { anio: 2027, mes: 4 },
      meses: 2,
    });

    await insertarPago('app', e.A.id, yape(c3));
    await expect(insertarPago('app', e.A.id, yape(otro))).resolves.toBeUndefined();
  });

  it('un pago sin cobro ni clase particular falla con 23514', async () => {
    const fila = { ...yape(c3), matricula_id: null };

    await expect(insertarPago('propietario', e.A.id, fila)).rejects.toMatchObject({ code: '23514' });
  });

  it('un pago con el cobro de otro alumno o de otra academia falla con 23503', async () => {
    const deOtro = await sembrar(6);
    const deB = await sembrarCobro({
      academiaId: e.B.id,
      planId: e.planB.id,
      claseIds: [e.lunesB.id],
      desde: { anio: 2027, mes: 1 },
      meses: 3,
    });

    for (const cobroAjeno of [deOtro.cobroId, deB.cobroId]) {
      // El pago nombra el cobro directamente, con el alumno de `c3`.
      const fila: Columnas = { ...yape(c3), cobro_id: cobroAjeno };
      delete fila['matricula_id'];
      await expect(insertarPago('propietario', e.A.id, fila), cobroAjeno).rejects.toMatchObject({ code: '23503' });
    }
    expect(await leerPagos(e.A.id)).toEqual([]);
  });
});
