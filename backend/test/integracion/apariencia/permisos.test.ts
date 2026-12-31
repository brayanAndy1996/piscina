// spec: 048-apariencia-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppApariencia,
  cambiosDe,
  colores,
  consultar,
  crearApp048,
  type Escenario048,
  exigir200,
  exigirRutas048a,
  guardar,
  instantanea,
  leerFila,
  pedir,
  prepararEscenario048,
  rutaApariencia,
  rutaColores,
  sembrarColores,
  sinFondos,
} from '../../utilidades/escenario-apariencia';
import { grabarSentencias } from '../../utilidades/escenario-panel';
import { fijarEstadoDeAcademia, NOMBRE_COOKIE_ACADEMIA } from '../../utilidades/usuarios';

// Criterio 8 (crítico, D-23, D-29): (a) sin sesión de plataforma, o con la cookie de un `ADMIN`, `SECRETARIA`, `ENTRENADOR` o `ALUMNO`, todas las rutas de la apariencia responden 401 sin leer ni escribir; (b) ninguna ruta de la academia cambia su
// apariencia y `PATCH /api/configuracion` con `colorBotones`, `colorEncabezados` o `apariencia` responde 400; (c) con un id que no existe o no es un UUID, 404 `ACADEMIA_NO_ENCONTRADA`; con una academia suspendida, 403 `ACADEMIA_SUSPENDIDA`; (d) `?academiaId=`,
// `?nombreCorto=` y las cabeceras inventadas no cambian a qué academia se escribe.

const CUERPO = colores('#111111', '#222222');

describe('criterio 8: permisos y aislamiento de las rutas de apariencia', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    esc = await prepararEscenario048(ctx);
    exigirRutas048a(ctx.app);
    await sembrarColores(esc.e.A.id, '#333333', '#444444');
    await sembrarColores(esc.e.B.id, '#555555', '#666666');
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('a) sin sesión de plataforma: 401 sin leer ni escribir', () => {
    const sesiones: [string, (esc: Escenario048) => string | undefined][] = [
      ['sin cookie', () => undefined],
      ['cookie de plataforma inválida', () => 'aq_plataforma=no-es-un-token'],
      ['el administrador de A', (x) => x.cookies.admin],
      ['la secretaria de A', (x) => x.cookies.secretaria],
      ['el entrenador de A', (x) => x.cookies.entrenador],
      ['el alumno de A', (x) => x.cookies.alumno],
      ['el administrador de B', (x) => x.cookies.adminB],
      [
        'el token del administrador puesto en la cookie de plataforma',
        (x) => x.cookies.admin.replace(`${NOMBRE_COOKIE_ACADEMIA}=`, 'aq_plataforma='),
      ],
    ];

    it.each(sesiones)('%s', async (_nombre, cookieDe) => {
      const cookie = cookieDe(esc);
      const antes = await instantanea(esc.e);
      const pedidos = [
        () => consultar(ctx, esc.e.A.id, cookie),
        () => guardar(ctx, esc.e.A.id, CUERPO, cookie),
        // Un cuerpo que no sirve tampoco se llega a mirar.
        () => guardar(ctx, esc.e.A.id, { colorBotones: 'red' }, cookie),
      ];

      for (const pedido of pedidos) {
        const { resultado, sentencias } = await grabarSentencias(pedido);

        expect(resultado.status, resultado.texto).toBe(401);
        expect(resultado.body['codigo']).toBe('NO_AUTENTICADO');
        expect(resultado.headers['cache-control']).toBe('no-store');
        expect(resultado.texto).not.toMatch(/#[0-9a-f]{6}|colorBotones|colorEncabezados/i);
        expect(sentencias.filter((sentencia) => /apariencias_academia/i.test(sentencia))).toEqual([]);
      }
      expect(await instantanea(esc.e)).toBe(antes);
    });
  });

  describe('b) ninguna ruta de la academia cambia su apariencia', () => {
    it.each([
      ['colorBotones', { colorBotones: '#111111' }],
      ['colorEncabezados', { colorEncabezados: '#111111' }],
      ['apariencia', { apariencia: { colorBotones: '#111111' } }],
      ['un color junto a un cambio válido', { telefono: '999888777', colorBotones: '#111111' }],
    ])('PATCH /api/configuracion con %s responde 400 y no cambia nada', async (_nombre, cuerpo) => {
      const antes = await instantanea(esc.e);

      const respuesta = await pedir(ctx, 'patch', '/api/configuracion', { cookie: esc.cookies.admin, cuerpo });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(respuesta.body['codigo']).toBe('SOLICITUD_INVALIDA');
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('ni el administrador ni el Superadmin tienen una ruta fuera de la de plataforma por academia', async () => {
      const antes = await instantanea(esc.e);

      for (const ruta of [
        '/api/configuracion/apariencia',
        '/api/configuracion/apariencia/colores',
        '/api/mi-academia/apariencia',
        `/api/a/${esc.e.A.nombreCorto}/apariencia/colores`,
        '/api/plataforma/apariencia',
      ]) {
        for (const cookie of [esc.cookies.admin, esc.cookies.superadmin]) {
          const respuesta = await pedir(ctx, 'put', ruta, { cookie, cuerpo: CUERPO });

          expect(respuesta.status, ruta).toBeGreaterThanOrEqual(400);
        }
      }
      expect(await instantanea(esc.e)).toBe(antes);
    });
  });

  describe('c) academia que no existe o está suspendida', () => {
    it.each([
      ['un UUID que no existe', () => randomUUID()],
      ['un texto que no es un UUID', () => 'no-es-un-uuid'],
      ['un número', () => '123'],
      ['un UUID con algo detrás', (): string => `${esc.e.A.id}x`],
      ['el nombre corto', (): string => esc.e.A.nombreCorto],
    ])('%s: 404 ACADEMIA_NO_ENCONTRADA en las dos rutas, sin escribir', async (_nombre, id) => {
      const antes = await instantanea(esc.e);

      for (const respuesta of [
        await consultar(ctx, id(), esc.cookies.superadmin),
        await guardar(ctx, id(), CUERPO, esc.cookies.superadmin),
      ]) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(respuesta.body['codigo']).toBe('ACADEMIA_NO_ENCONTRADA');
      }
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('una academia suspendida: 403 ACADEMIA_SUSPENDIDA en las dos rutas, sin colores y sin escribir', async () => {
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      const antes = await instantanea(esc.e);

      for (const respuesta of [
        await consultar(ctx, esc.e.A.id, esc.cookies.superadmin),
        await guardar(ctx, esc.e.A.id, CUERPO, esc.cookies.superadmin),
      ]) {
        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(respuesta.body['codigo']).toBe('ACADEMIA_SUSPENDIDA');
        expect(respuesta.texto).not.toMatch(/#[0-9a-f]{6}/i);
      }
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('al reactivarla, sus colores siguen como estaban y B nunca dejó de funcionar', async () => {
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      exigir200(await consultar(ctx, esc.e.B.id, esc.cookies.superadmin));

      await fijarEstadoDeAcademia(esc.e.A.id, 'ACTIVA');

      const respuesta = exigir200(await consultar(ctx, esc.e.A.id, esc.cookies.superadmin));
      expect(sinFondos(respuesta.body)).toEqual(colores('#333333', '#444444'));
    });
  });

  describe('d) la academia sale solo del id de la dirección', () => {
    const trampas = (e: Escenario048['e']) => ({
      consulta: `?academiaId=${e.B.id}&nombreCorto=${e.B.nombreCorto}&academia_id=${e.B.id}`,
      headers: { 'x-academia-id': e.B.id, 'x-nombre-corto': e.B.nombreCorto },
    });

    it('el PUT sobre A con trampas de B escribe solo en A', async () => {
      const filaB = JSON.stringify(await leerFila(esc.e.B.id));
      const { consulta, headers } = trampas(esc.e);

      const respuesta = await pedir(ctx, 'put', `${rutaColores(esc.e.A.id)}${consulta}`, {
        cookie: esc.cookies.superadmin,
        cuerpo: CUERPO,
        headers,
      });

      exigir200(respuesta);
      expect(await leerFila(esc.e.A.id)).toMatchObject({ color_botones: '#111111', color_encabezados: '#222222' });
      expect(JSON.stringify(await leerFila(esc.e.B.id))).toBe(filaB);
      expect(await cambiosDe(esc.e.A.id)).toHaveLength(1);
      expect(await cambiosDe(esc.e.B.id)).toEqual([]);
    });

    it('el GET sobre A con trampas de B responde los colores de A', async () => {
      const { consulta, headers } = trampas(esc.e);

      const respuesta = await pedir(ctx, 'get', `${rutaApariencia(esc.e.A.id)}${consulta}`, {
        cookie: esc.cookies.superadmin,
        headers,
      });

      expect(sinFondos(exigir200(respuesta).body)).toEqual(colores('#333333', '#444444'));
    });
  });
});
