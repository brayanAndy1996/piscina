// spec: 019-pagos-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDe } from '../../utilidades/caja';
import {
  anularPagoSembrado,
  type PagoEntrenadorSembrado,
  sembrarPagoExterno,
} from '../../utilidades/pagos-entrenadores';
import {
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  type MiPagoApi,
  pagosDe,
  RUTA_MIS_PAGOS,
  verMisPagos,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 6 (crítico, sección 2.1: «ver sus pagos recibidos»; RNF-05): GET /api/mis-pagos no recibe ningún id: el entrenador sale de la sesión. Con la
// sesión de E1, agregar `?entrenadorId=<E2>`, `?id=<un pago de E2>` o las cabeceras `X-Usuario-Id` y `X-Entrenador-Id` con el id de E2 no cambia la
// respuesta, que es la misma, byte a byte, que sin ellos (como el criterio 3 de 012). E1 nunca ve un pago de E2, tampoco cuando los dos tienen pagos
// del mismo periodo y el mismo día.

describe('criterio 6: aislamiento entre entrenadores en «mis pagos»', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let deE1: PagoEntrenadorSembrado[];
  let deE2: PagoEntrenadorSembrado[];

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    // Los dos entrenadores tienen pagos del mismo periodo y del mismo día, con conceptos y montos distintos; E2 tiene además uno anulado.
    deE1 = [
      await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id, {
        concepto: 'Concepto único de E1 uno',
        monto: '1111.00',
      }),
      await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id, {
        concepto: 'Concepto único de E1 dos',
        monto: '222.00',
        periodo: '2026-10-01',
        fecha_pago: '2026-10-31',
      }),
    ];
    deE2 = [
      await sembrarPagoExterno(e.A.id, e.e2.id, e.adminA.id, {
        concepto: 'Concepto único de E2 uno',
        monto: '3333.00',
      }),
      await sembrarPagoExterno(e.A.id, e.e2.id, e.adminA.id, { concepto: 'Concepto único de E2 dos', monto: '444.00' }),
    ];
    await anularPagoSembrado(e.A.id, (deE2[1] as PagoEntrenadorSembrado).id, e.adminA.id, 'Motivo único de E2');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const idsDe = (pagos: PagoEntrenadorSembrado[]) => pagos.map((pago) => pago.id).sort();

  it('criterio 6: E1 ve exactamente sus pagos y nada de E2, aunque los dos tengan pagos del mismo periodo y el mismo día', async () => {
    const respuesta = await verMisPagos(ctx, cookies.e1);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(
      pagosDe<MiPagoApi>(respuesta)
        .map((pago) => pago.id)
        .sort(),
    ).toEqual(idsDe(deE1));
    for (const ajeno of deE2) expect(respuesta.texto).not.toContain(ajeno.id);
    for (const texto of ['Concepto único de E2', 'Motivo único de E2', '3333.00', '444.00', e.e2.id]) {
      expect(respuesta.texto).not.toContain(texto);
    }
  });

  it('criterio 6: E2 ve exactamente los suyos, también el anulado, y nada de E1', async () => {
    const respuesta = await verMisPagos(ctx, cookies.e2);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(
      pagosDe<MiPagoApi>(respuesta)
        .map((pago) => pago.id)
        .sort(),
    ).toEqual(idsDe(deE2));
    for (const ajeno of deE1) expect(respuesta.texto).not.toContain(ajeno.id);
    expect(respuesta.texto).not.toContain('Concepto único de E1');
    expect(
      pagosDe<MiPagoApi>(respuesta).find((pago) => pago.id === (deE2[1] as PagoEntrenadorSembrado).id)?.estado,
    ).toBe('ANULADO');
  });

  describe('lo que pide E1 sobre E2 no cambia la respuesta (byte a byte)', () => {
    const CONSULTAS: [string, (ajeno: { entrenador: string; pago: string }) => string][] = [
      ['?entrenadorId=<E2>', (a) => `?entrenadorId=${a.entrenador}`],
      ['?id=<un pago de E2>', (a) => `?id=${a.pago}`],
      ['?entrenadorId=<E2>&id=<un pago de E2>', (a) => `?entrenadorId=${a.entrenador}&id=${a.pago}`],
    ];

    it.each(CONSULTAS.map(([nombre], indice) => ({ nombre, indice })))(
      'criterio 6: con la sesión de E1, agregar $nombre devuelve la misma respuesta que sin nada',
      async ({ indice }) => {
        const sinNada = await verMisPagos(ctx, cookies.e1);
        const ajeno = { entrenador: e.e2.id, pago: (deE2[0] as PagoEntrenadorSembrado).id };
        const [, consulta] = CONSULTAS[indice] as (typeof CONSULTAS)[number];

        const conLaConsulta = await verMisPagos(ctx, cookies.e1, consulta(ajeno));

        expect(sinNada.status, sinNada.texto).toBe(200);
        expect(conLaConsulta.status).toBe(sinNada.status);
        expect(conLaConsulta.texto).toBe(sinNada.texto);
      },
    );

    it('criterio 6: las cabeceras X-Usuario-Id y X-Entrenador-Id con el id de E2 tampoco cambian la respuesta', async () => {
      const sinNada = await verMisPagos(ctx, cookies.e1);

      const usuario = await verMisPagos(ctx, cookies.e1, '', { 'X-Usuario-Id': e.e2.id });
      const entrenador = await verMisPagos(ctx, cookies.e1, '', { 'X-Entrenador-Id': e.e2.id });
      const ambas = await verMisPagos(ctx, cookies.e1, `?entrenadorId=${e.e2.id}`, {
        'X-Usuario-Id': e.e2.id,
        'X-Entrenador-Id': e.e2.id,
      });

      for (const respuesta of [usuario, entrenador, ambas]) {
        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(respuesta.texto).toBe(sinNada.texto);
      }
    });

    it('criterio 6: nada de esto escribe ni audita', async () => {
      const antes = await instantaneaDeLasDos(e);

      await verMisPagos(ctx, cookies.e1, `?entrenadorId=${e.e2.id}`, { 'X-Entrenador-Id': e.e2.id });

      expect(await instantaneaDeLasDos(e)).toEqual(antes);
    });
  });

  describe('no hay otra forma de pedir los pagos de otro', () => {
    it('criterio 6: no existe una dirección de mis pagos con el id de un entrenador o de un pago (404 como una ruta inexistente)', async () => {
      for (const direccion of [
        `${RUTA_MIS_PAGOS}/${e.e2.id}`,
        `${RUTA_MIS_PAGOS}/${(deE2[0] as PagoEntrenadorSembrado).id}`,
        `${RUTA_MIS_PAGOS}/${e.e1.id}`,
      ]) {
        const respuesta = await ctx.http.get(direccion, cookies.e1);

        expect(respuesta.status, `${direccion}: ${respuesta.texto}`).toBe(404);
      }
    });

    it('criterio 6: el ADMIN no usa «mis pagos» para ver los de un entrenador: 403 SIN_PERMISO aunque pida un entrenadorId', async () => {
      const respuesta = await verMisPagos(ctx, cookies.admin, `?entrenadorId=${e.e2.id}`);

      expect(respuesta.status, respuesta.texto).toBe(403);
      expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
      expect(respuesta.texto).not.toContain('Concepto único');
    });
  });
});
