// spec: 048-apariencia-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type EscenarioFondos,
  escriturasDelAlmacen,
  crearAppFondos,
  instantanea,
  jpegSolido,
  leerFondo,
  prepararFondos,
  quitarFondo,
  quitarSinEnviarCuerpo,
  sembrarFondo,
  subirFondo,
  TAMANO_MAXIMO,
  consultarApariencia,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, codigoDeLogo, pedirLogo, pngNegro } from '../../utilidades/escenario-logo';
import { grabarSentencias } from '../../utilidades/escenario-panel';
import { subirFoto } from '../../utilidades/inscripciones-005b';
import { fijarEstadoDeAcademia, NOMBRE_COOKIE_ACADEMIA } from '../../utilidades/usuarios';

// Criterios 22 y 23 (críticos, D-23, D-29) y los permisos del criterio 8: sin sesión de plataforma responden 401 sin leer el cuerpo; con un id que no existe o no es un UUID, 404 `ACADEMIA_NO_ENCONTRADA`; suspendida, 403 `ACADEMIA_SUSPENDIDA`; otra
// forma, 404. Orden de las comprobaciones: (a) sesión; (b) `Content-Type` `image/jpeg` o `image/png` y `Content-Encoding` ausente o `identity`, si no 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo; (c) más de 5 242 880 bytes, 413 `CARGA_EXCESIVA` sin
// leer de más (exactamente 5 242 880 sigue); (d) academia; (e) imagen.

const SIN_ESPERAR = { largoDeclarado: TAMANO_MAXIMO, plazoMs: 5000 } as const;
const GRANDE_SIN_ENVIAR = { largoDeclarado: TAMANO_MAXIMO + 1, plazoMs: 5000 } as const;

describe('criterios 8, 22 y 23: permisos y orden de la subida y el borrado de fondos', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos();
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
    await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const estado = () => instantanea(ctx, esc.e);

  describe('(a) sin sesión de plataforma: 401 sin leer el cuerpo ni tocar nada', () => {
    const sesiones: [string, (x: EscenarioFondos) => string | undefined][] = [
      ['sin cookie', () => undefined],
      ['cookie de plataforma inválida', () => 'aq_plataforma=no-es-un-token'],
      ['el administrador de A', (x) => x.cookies.admin],
      ['la secretaria de A', (x) => x.cookies.secretaria],
      ['el entrenador de A', (x) => x.cookies.entrenador],
      ['el alumno de A', (x) => x.cookies.alumno],
      ['el administrador de B', (x) => x.cookies.adminB],
      [
        'el token del administrador en la cookie de plataforma',
        (x) => x.cookies.admin.replace(`${NOMBRE_COOKIE_ACADEMIA}=`, 'aq_plataforma='),
      ],
    ];

    it.each(sesiones)('%s', async (_nombre, cookieDe) => {
      const cookie = cookieDe(esc);
      const antes = await estado();

      const { resultado, sentencias } = await grabarSentencias(async () => [
        await subirFondo(ctx, cookie, esc.e.A.id, 'escritorio', pngNegro(100, 100), SIN_ESPERAR),
        await subirFondo(ctx, cookie, esc.e.A.id, 'celular', pngNegro(100, 100), GRANDE_SIN_ENVIAR),
        await subirFondo(ctx, cookie, esc.e.A.id, 'escritorio', pngNegro(100, 100), {
          ...SIN_ESPERAR,
          tipo: 'text/plain',
        }),
        await quitarFondo(ctx, cookie, esc.e.A.id, 'escritorio'),
      ]);

      for (const respuesta of resultado) {
        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
      }
      expect(sentencias.filter((sentencia) => /fondos_academia/i.test(sentencia))).toEqual([]);
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
    });

    it('con mayúsculas, barra final u otra forma en la dirección, el cuerpo tampoco se lee', async () => {
      const antes = await estado();
      const base = `/api/plataforma/academias/${esc.e.A.id}/apariencia/fondos`;

      for (const ruta of [
        `${base}/escritorio/`,
        `/api/plataforma/academias/${esc.e.A.id}/APARIENCIA/FONDOS/ESCRITORIO`,
        `/api/PLATAFORMA/academias/${esc.e.A.id}/apariencia/fondos/celular`,
        `${base}/tablet`,
      ]) {
        const respuesta = await subirFoto(ctx, 'sin-uso', {
          ruta,
          metodo: 'PUT',
          tipo: 'image/png',
          cuerpo: pngNegro(100, 100),
          ...SIN_ESPERAR,
          headers: { cookie: esc.cookies.admin },
        });
        expect(respuesta.status, ruta).toBe(401);
      }
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
    });
  });

  describe('(d) academia que no existe o está suspendida', () => {
    it.each([
      ['un UUID que no existe', () => randomUUID()],
      ['un texto que no es un UUID', () => 'no-es-un-uuid'],
      ['un UUID con algo detrás', (): string => `${esc.e.A.id}x`],
      ['el nombre corto', (): string => esc.e.A.nombreCorto],
    ])('%s: 404 ACADEMIA_NO_ENCONTRADA al subir y al quitar, sin escribir', async (_nombre, id) => {
      const antes = await estado();

      for (const respuesta of [
        await subirFondo(ctx, esc.cookies.superadmin, id(), 'escritorio'),
        await quitarFondo(ctx, esc.cookies.superadmin, id(), 'escritorio'),
      ]) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_NO_ENCONTRADA');
      }
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
    });

    it('una academia suspendida: 403 ACADEMIA_SUSPENDIDA al subir y al quitar, sin escribir; B sigue funcionando', async () => {
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      const antes = await estado();

      for (const respuesta of [
        await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio'),
        await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'celular'),
        await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio'),
        await consultarApariencia(ctx, esc.cookies.superadmin, esc.e.A.id),
      ]) {
        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
      }
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
      const deB = await subirFondo(ctx, esc.cookies.superadmin, esc.e.B.id, 'celular');
      expect(deB.status, deB.texto).toBe(200);
    });
  });

  describe('otra forma: 404', () => {
    it.each([
      'tablet',
      'movil',
      'escritorios',
      'escritorio%20',
      'celular.jpg',
      'logo',
      '..%2F..%2Flogo',
      'escritorio/x',
      '',
    ])('la forma %j responde 404 al subir y al quitar, sin escribir', async (forma) => {
      const antes = await estado();

      const subida = await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma);
      const borrado = await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma);

      expect(subida.status, subida.texto).toBe(404);
      expect(borrado.status, borrado.texto).toBe(404);
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
    });
  });

  describe('la academia sale solo del id de la dirección', () => {
    it('subir y quitar sobre A con trampas de B en la consulta y en las cabeceras no tocan B', async () => {
      const filaB = JSON.stringify(await leerFondo(esc.e.B.id, 'escritorio'));
      const trampas = `?academiaId=${esc.e.B.id}&nombreCorto=${esc.e.B.nombreCorto}&academia_id=${esc.e.B.id}&forma=celular`;
      const headers = { 'x-academia-id': esc.e.B.id, 'x-nombre-corto': esc.e.B.nombreCorto };

      const subida = await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        `celular${trampas}`,
        pngNegro(150, 150),
        {
          headers,
        },
      );
      expect(subida.status, subida.texto).toBe(200);
      expect((await leerFondo(esc.e.A.id, 'celular'))?.ancho).toBe(150);
      expect(await leerFondo(esc.e.B.id, 'celular')).toBeUndefined();

      const borrado = await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, `escritorio${trampas}`, { headers });
      expect(borrado.status, borrado.texto).toBe(204);
      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null).toBeNull();
      expect(JSON.stringify(await leerFondo(esc.e.B.id, 'escritorio'))).toBe(filaB);
    });
  });

  describe('(b) tipo y codificación, antes que el tamaño y que la academia, sin leer el cuerpo', () => {
    const subir = (opciones: Parameters<typeof subirFondo>[5], academiaId = esc.e.A.id) =>
      subirFondo(ctx, esc.cookies.superadmin, academiaId, 'escritorio', pngNegro(100, 100), opciones);

    it.each([
      ['sin Content-Type', null],
      ['text/plain', 'text/plain'],
      ['application/json', 'application/json'],
      ['application/octet-stream', 'application/octet-stream'],
      ['image/gif', 'image/gif'],
      ['image/webp', 'image/webp'],
      ['image/svg+xml', 'image/svg+xml'],
      ['multipart/form-data', 'multipart/form-data; boundary=x'],
    ])('%s: 400 IMAGEN_NO_VALIDA aunque declare más de 5 MB que no envía', async (_nombre, tipo) => {
      const antes = await estado();

      const respuesta = await subir({ tipo, ...GRANDE_SIN_ENVIAR });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
      expect(await estado()).toBe(antes);
    });

    it.each(['gzip', 'br', 'deflate', 'identity, gzip'])(
      'Content-Encoding %s: 400 IMAGEN_NO_VALIDA sin leer el cuerpo',
      async (codificacion) => {
        const antes = await estado();

        const respuesta = await subir({ codificacion, ...GRANDE_SIN_ENVIAR });

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
        expect(await estado()).toBe(antes);
      },
    );

    it('con una academia que no existe, el tipo se juzga antes que la academia (400, no 404)', async () => {
      const respuesta = await subir({ tipo: 'text/plain', ...SIN_ESPERAR }, randomUUID());

      expect(respuesta.status).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
    });

    it.each(['image/png', 'IMAGE/PNG', 'image/png; charset=binary'])('el tipo %s se acepta como PNG', async (tipo) => {
      const respuesta = await subir({ tipo });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it.each(['identity', ' Identity '])('Content-Encoding %s se acepta', async (codificacion) => {
      const respuesta = await subir({ codificacion });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('un JPEG declarado image/jpeg se acepta', async () => {
      const respuesta = await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio',
        await jpegSolido(400, 300),
        {
          tipo: 'image/jpeg',
        },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  describe('(c) tamaño, antes que la academia y que la imagen', () => {
    it('un Content-Length de 5 242 881 responde 413 CARGA_EXCESIVA sin leer nada y no cambia nada', async () => {
      const antes = await estado();

      const respuesta = await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio',
        Buffer.from('basura'),
        GRANDE_SIN_ENVIAR,
      );

      expect(respuesta.status, respuesta.texto).toBe(413);
      expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await estado()).toBe(antes);
    });

    it('con una academia que no existe o suspendida, el tamaño sigue mandando (413, no 404 ni 403)', async () => {
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');

      for (const id of [randomUUID(), esc.e.B.id]) {
        const respuesta = await subirFondo(
          ctx,
          esc.cookies.superadmin,
          id,
          'escritorio',
          Buffer.from('x'),
          GRANDE_SIN_ENVIAR,
        );
        expect(respuesta.status, respuesta.texto).toBe(413);
      }
    });

    it('sin Content-Length (troceado), 5 242 881 bytes se cortan con 413', async () => {
      const antes = await estado();
      const cuerpo = Buffer.concat([pngNegro(100, 100), Buffer.alloc(TAMANO_MAXIMO)]).subarray(0, TAMANO_MAXIMO + 1);

      const respuesta = await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio', cuerpo, {
        troceado: true,
      });

      expect(respuesta.status, respuesta.texto).toBe(413);
      expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
      expect(await estado()).toBe(antes);
    });

    it.each([false, true])('exactamente 5 242 880 bytes sigue adelante (troceado: %s)', async (troceado) => {
      const base = pngNegro(200, 200);
      const cuerpo = Buffer.concat([base, Buffer.alloc(TAMANO_MAXIMO - base.length)]);

      const respuesta = await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'celular', cuerpo, { troceado });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerFondo(esc.e.A.id, 'celular')).toMatchObject({ ancho: 200, alto: 200 });
    });
  });

  describe('(d) antes que (e): la academia decide antes que la imagen', () => {
    it('una imagen que no vale en una academia inexistente da 404, y en una suspendida, 403', async () => {
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const basura = Buffer.from('esto no es una imagen');

      const inexistente = await subirFondo(ctx, esc.cookies.superadmin, randomUUID(), 'escritorio', basura);
      const suspendida = await subirFondo(ctx, esc.cookies.superadmin, esc.e.B.id, 'escritorio', basura);

      expect(inexistente.status).toBe(404);
      expect(codigoDeLogo(inexistente)).toBe('ACADEMIA_NO_ENCONTRADA');
      expect(suspendida.status).toBe(403);
      expect(codigoDeLogo(suspendida)).toBe('ACADEMIA_SUSPENDIDA');
    });
  });

  describe('criterio 29: quitar no lee el cuerpo, sea cual sea su tipo', () => {
    it.each([
      ['application/json', Buffer.from('{}')],
      ['application/json', Buffer.from('{ roto')],
      ['application/x-www-form-urlencoded', Buffer.from('a=1')],
      ['text/plain', Buffer.from('x')],
      ['image/png', pngNegro(100, 100)],
      [null, Buffer.from('x')],
    ])('con Content-Type %s y un cuerpo que no llega: 204', async (tipo, cuerpo) => {
      const respuesta = await quitarSinEnviarCuerpo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio',
        tipo,
        cuerpo,
        TAMANO_MAXIMO + 1,
      );

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave).toBeNull();
    });

    it('con un JSON roto enviado entero: 204, no 400', async () => {
      const respuesta = await pedirLogo(
        ctx,
        'DELETE',
        `/api/plataforma/academias/${esc.e.A.id}/apariencia/fondos/escritorio`,
        {
          cookie: esc.cookies.superadmin,
          cuerpo: Buffer.from('{ roto'),
          headers: { 'content-type': 'application/json' },
        },
      );

      expect(respuesta.status, respuesta.texto).toBe(204);
    });
  });
});
