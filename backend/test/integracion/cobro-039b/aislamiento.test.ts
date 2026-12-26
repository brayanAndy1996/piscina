// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima, leerCajas } from '../../utilidades/caja';
import {
  type CobroSembrado,
  sembrarPagoConfirmado,
  sembrarPagoPendiente,
  sembrarPagoRechazado,
} from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia, rutaTicket } from '../../utilidades/escenario-pagos';
import { llenarClase, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  ajustar,
  AHORA,
  aprobar,
  cancelar,
  cobrar,
  type Escenario039b,
  estadosDe,
  FEBRERO,
  HOY,
  irA,
  prepararEscenario039b,
  rechazar,
  sembrarC3,
} from './escenario';

// D-23 (crítico), con un cobro de tres meses en B: desde A no se cobra, ajusta, cancela, aprueba, rechaza ni se ve su ticket; los reportes de A no lo suman; y un mes lleno de B no quita lugar en A.

describe('039b: aislamiento entre academias con cobros de varios meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario039b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const c3DeB = (sobre: Parameters<typeof sembrarC3>[1] = {}) =>
    sembrarC3(esc, { academiaId: esc.e.B.id, planId: esc.planB.id, claseIds: [esc.lunes07B.id], ...sobre });

  type Accion = (c: CobroSembrado, pagoId: string, cookie: string) => Promise<RespuestaApi>;
  const ACCIONES: [string, Accion][] = [
    ['cobrar', (c, _pago, cookie) => cobrar(ctx, cookie, c)],
    ['ajustar', (c, _pago, cookie) => ajustar(ctx, cookie, c, '250')],
    ['cancelar', (c, _pago, cookie) => cancelar(ctx, cookie, c)],
    ['aprobar', (_c, pago, cookie) => aprobar(ctx, cookie, pago)],
    ['rechazar', (_c, pago, cookie) => rechazar(ctx, cookie, pago)],
  ];

  it.each(ACCIONES)('%s el cobro de B desde A es 404 y no cambia nada en B', async (nombre, accion) => {
    const cookies = await irA(ctx, esc);
    const c3 = await c3DeB();
    const pagoId = ['aprobar', 'rechazar'].includes(nombre) ? (await sembrarPagoPendiente(c3)).pagoId : '';
    const antes = await instantaneaDeLaAcademia(esc.e.B.id);

    const respuesta = await accion(c3, pagoId, cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(404);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antes);
  });

  it('el ticket y los reportes de A no ven el cobro confirmado de B', async () => {
    const c3 = await c3DeB({ estado: 'VIGENTE' });
    const cajaB = (await leerCajas(esc.e.B.id)).find((caja) => caja.estado === 'ABIERTA');
    const { pagoId } = await sembrarPagoConfirmado(c3, {
      cajaId: cajaB?.id as string,
      usuarioId: esc.e.secretariaB.id,
      registradoEn: enLima('2026-11-11', '10:05'),
    });
    const cookies = await irA(ctx, esc);

    const ticket = await ctx.http.get(rutaTicket(pagoId), { cookie: cookies.admin });
    const r1 = await ctx.http.get(`/api/reportes/ingresos?desde=2026-11-01&hasta=${HOY}`, { cookie: cookies.admin });
    const r2 = await ctx.http.get(`/api/reportes/ingresos-diarios?desde=2026-11-11&hasta=2026-11-11`, {
      cookie: cookies.admin,
    });

    expect(ticket.status, ticket.texto).toBe(404);
    expect(r1.status, r1.texto).toBe(200);
    expect((r1.body?.['ingresos'] as Objeto)['total']).toMatchObject({ total: '0.00', cantidad: 0 });
    expect(r2.body?.['cobros']).toEqual([]);
  });

  it('febrero lleno en B no le quita el lugar a un cobro de A', async () => {
    const cookies = await irA(ctx, esc);
    const c3 = await sembrarC3(esc);
    await sembrarPagoRechazado(c3, esc.e.secretariaA.id);
    await llenarClase(esc.e.B.id, esc.lunes07B.id, esc.planB.id, 20, { mes: FEBRERO });

    const respuesta = await cobrar(ctx, cookies.secretaria, c3);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
  });
});
