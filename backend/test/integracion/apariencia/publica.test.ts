// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppApariencia,
  colores,
  crearApp048,
  type Escenario048,
  exigir200,
  guardar,
  pedir,
  prepararEscenario048,
  rutaPublica,
  sembrarColores,
  SIN_COLORES,
} from '../../utilidades/escenario-apariencia';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 10 (crítico, D-23): `GET /api/a/{nombreCorto}` agrega `apariencia` solo si la academia tiene algo elegido, y dentro solo lo elegido (`{ colorBotones?, colorEncabezados? }`). Sin nada elegido, la respuesta es exactamente la de hoy. Una academia
// suspendida o inexistente responde el 403 o el 404 de hoy, sin colores. Criterio 12: no trae el id de la academia, quién cambió la apariencia ni cuándo. En todas las pruebas B tiene colores, para que «nada» de A se distinga de «nada» de nadie.

describe('criterio 10: la apariencia en la página pública', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    esc = await prepararEscenario048(ctx);
    await sembrarColores(esc.e.B.id, '#000000', '#111111');
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const publica = (nombreCorto = 'academia-a', opciones: Parameters<typeof pedir>[3] = {}) =>
    pedir(ctx, 'get', rutaPublica(nombreCorto), opciones);
  const DE_HOY = { nombreCorto: 'academia-a', nombre: 'Academia A', telefono: null };

  it('sin fila, la respuesta es exactamente la de hoy', async () => {
    const respuesta = exigir200(await publica());

    expect(respuesta.body).toEqual(DE_HOY);
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('con los dos colores en null, también es exactamente la de hoy', async () => {
    await sembrarColores(esc.e.A.id, null, null);

    expect(exigir200(await publica()).body).toEqual(DE_HOY);
  });

  it.each([
    ['solo los botones', '#0b7a7e', null, { colorBotones: '#0b7a7e' }],
    ['solo los encabezados', null, '#dc2626', { colorEncabezados: '#dc2626' }],
    ['los dos', '#222222', '#333333', { colorBotones: '#222222', colorEncabezados: '#333333' }],
  ])('con %s elegidos, apariencia trae solo eso', async (_nombre, botones, encabezados, apariencia) => {
    await sembrarColores(esc.e.A.id, botones, encabezados);

    const respuesta = exigir200(await publica());

    expect(respuesta.body).toEqual({ ...DE_HOY, apariencia });
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('cada academia recibe lo suyo, también con trampas de la otra en la dirección y con su sesión', async () => {
    await sembrarColores(esc.e.A.id, '#222222', null);

    const deA = exigir200(
      await publica(`academia-a?academiaId=${esc.e.B.id}&nombreCorto=academia-b`, {
        cookie: esc.cookies.adminB,
        headers: { 'x-academia-id': esc.e.B.id },
      }),
    );
    const deB = exigir200(await publica('academia-b', { cookie: esc.cookies.admin }));

    expect(deA.body['apariencia']).toEqual({ colorBotones: '#222222' });
    expect(deB.body['apariencia']).toEqual({ colorBotones: '#000000', colorEncabezados: '#111111' });
  });

  it('lo que el Superadmin guarda se ve en la siguiente petición, y al restablecer desaparece', async () => {
    exigir200(await guardar(ctx, esc.e.A.id, colores('#444444', '#555555'), esc.cookies.superadmin));
    expect(exigir200(await publica()).body['apariencia']).toEqual({
      colorBotones: '#444444',
      colorEncabezados: '#555555',
    });

    exigir200(await guardar(ctx, esc.e.A.id, SIN_COLORES, esc.cookies.superadmin));

    expect(exigir200(await publica()).body).toEqual(DE_HOY);
  });

  it('no trae el id de la academia, ni quién cambió ni cuándo (criterio 12)', async () => {
    exigir200(await guardar(ctx, esc.e.A.id, colores('#444444', '#555555'), esc.cookies.superadmin));

    const respuesta = exigir200(await publica());

    expect(Object.keys(respuesta.body).sort()).toEqual(['apariencia', 'nombre', 'nombreCorto', 'telefono']);
    expect(respuesta.texto).not.toContain(esc.e.A.id);
    expect(respuesta.texto).not.toContain(esc.e.superadmin.id);
    expect(respuesta.texto).not.toMatch(/actualizado|creado|superadmin|"id"/i);
  });

  it('una academia suspendida responde 403 sin colores', async () => {
    await sembrarColores(esc.e.A.id, '#222222', '#333333');
    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

    const respuesta = await publica();

    expect(respuesta.status).toBe(403);
    expect(respuesta.body['codigo']).toBe('ACADEMIA_SUSPENDIDA');
    expect(respuesta.texto).not.toMatch(/apariencia|#222222|#333333/);
  });

  it('una academia que no existe responde 404 sin colores', async () => {
    await sembrarColores(esc.e.A.id, '#222222', '#333333');

    const respuesta = await publica('academia-inexistente');

    expect(respuesta.status).toBe(404);
    expect(respuesta.body['codigo']).toBe('ACADEMIA_NO_ENCONTRADA');
    expect(respuesta.texto).not.toMatch(/apariencia|#[0-9a-f]{6}/i);
  });
});
