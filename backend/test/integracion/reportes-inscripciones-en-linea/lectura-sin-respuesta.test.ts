import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { AHORA_033, codigoDe } from '../../utilidades/reportes';
import {
  abrirCaja044,
  ACCION_DESCARGA,
  type App044,
  crearApp044,
  imagen,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// 044, criterio 13 (ronda 1; prueba no protegida): con el plazo de lectura reducido, una imagen que no llega no impide la descarga y un almacén caído da 500 y suelta el lugar.
vi.mock('../../../src/modulos/reportes/exportacion/plazos', async (original) => ({
  ...(await original<typeof import('../../../src/modulos/reportes/exportacion/plazos')>()),
  PLAZO_DE_LECTURA_MS: 200,
}));

describe('044: un almacén que no responde', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let admin: string;

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    admin = cookiesDePagos(e, AHORA_033).admin;
    const academia = { academiaId: e.A.id, planId: e.plan.id };
    const caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    const casos = [];
    for (let i = 0; i < 4; i += 1) casos.push({ caja, voucher: await imagen(0), foto: await imagen(1) });
    await sembrarInscripciones(academia, casos, ctx.almacen);
  });
  beforeEach(() => ctx.almacen.restablecer());
  afterAll(async () => {
    ctx?.almacen.liberar();
    await ctx?.cerrar();
  });
  const auditorias = async () => (await leerAuditoriaDeAcademia(e.A.id, ACCION_DESCARGA)).length;

  it('una sola lectura que no termina: el archivo se entrega', async () => {
    ctx.almacen.retener();
    const descarga = ctx.http.get(rutaXlsx(), admin);
    expect(await esperarCondicion(() => ctx.almacen.lecturas.length > 0, 10_000)).toBe(true);
    ctx.almacen.dejarColgadas();

    expect((await descarga).status).toBe(200);
    expect(ctx.almacen.lecturas).toHaveLength(8);
  });

  it('a la tercera, 500 sin seguir leyendo ni auditar, y el lugar queda libre', async () => {
    const antes = await auditorias();
    ctx.almacen.retener();

    const respuesta = await ctx.http.get(rutaXlsx(), admin);

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([500, 'ERROR_INTERNO']);
    expect(ctx.almacen.lecturas).toHaveLength(3);
    expect(await auditorias()).toBe(antes);
    ctx.almacen.liberar();
    expect((await ctx.http.get(rutaXlsx(), admin)).status).toBe(200);
  });
});
