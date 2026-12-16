// spec: 022-logo-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppLogo,
  cabeceraDe,
  crearAppLogo,
  type EscenarioLogo,
  jpegCmyk,
  leerFilaLogo,
  pedirLogo,
  pngSolido,
  pngTransparente,
  prepararEscenarioLogo,
  quitarLogo,
  rutaLogoPublico,
  sembrarLogo,
  subirLogo,
} from '../../utilidades/escenario-logo';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterios 16 y 17 (críticos, DT-2 y DT-14): la imagen sale con `Content-Type: image/png` (siempre, aunque se haya subido un JPEG), `X-Content-Type-Options: nosniff`, `Content-Disposition: inline; filename="logo.png"`, `Content-Length` correcto,
// `Cache-Control: no-cache` y una `ETag` fuerte `"{version}"` (sin id de la academia ni clave); sin `Set-Cookie`; con las cabeceras de seguridad globales (`Cross-Origin-Resource-Policy: same-origin`). `HEAD` da las mismas cabeceras sin cuerpo.
// Con `If-None-Match` igual a la `ETag` vigente (también en forma débil, en una lista o `*`, según la norma HTTP) responde 304 sin cuerpo y sin leer el archivo. Después de cambiar el logo, la `ETag` anterior da 200 con el logo nuevo; después de quitarlo, 404.
// La `ETag` del logo de B pedida en la dirección de A no da 304. Una `ETag` de otra versión nunca da 304, ni la comprobación de frescura de Express (`If-Modified-Since`) contesta antes que la `ETag`.

describe('criterios 16 y 17: cabeceras de la imagen y revalidación de la dirección pública del logo', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;

  beforeAll(async () => {
    ctx = await crearAppLogo();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, extra: Parameters<typeof pedirLogo>[3] = {}, metodo = 'GET') =>
    pedirLogo(ctx, metodo, ruta, extra);
  const direccionA = rutaLogoPublico('academia-a');
  const etagDe = (version: string): string => `"${version}"`;

  describe('criterio 16: cabeceras', () => {
    it('200 con Content-Type, nosniff, Content-Disposition, Content-Length, Cache-Control y ETag fuerte de la versión', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngTransparente(300, 200) });

      const respuesta = await pedir(direccionA);

      expect(respuesta.status).toBe(200);
      expect(cabeceraDe(respuesta, 'content-type')).toMatch(/^image\/png$/i);
      expect(cabeceraDe(respuesta, 'x-content-type-options')).toBe('nosniff');
      expect(cabeceraDe(respuesta, 'content-disposition')).toBe('inline; filename="logo.png"');
      expect(cabeceraDe(respuesta, 'content-length')).toBe(String(logo.png.length));
      expect(respuesta.cuerpo.length).toBe(logo.png.length);
      expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-cache');
      expect(cabeceraDe(respuesta, 'etag')).toBe(etagDe(logo.version));
    });

    it('la ETag es fuerte (sin W/) y no lleva el id de la academia, la clave ni nombres de archivo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

      const etag = cabeceraDe(await pedir(direccionA), 'etag') ?? '';

      expect(etag).toMatch(/^"[0-9a-f-]{36}"$/);
      expect(etag.startsWith('W/')).toBe(false);
      expect(etag).not.toContain(esc.e.A.id);
      expect(etag).not.toContain('logo-');
      expect(etag).not.toContain(logo.clave);
    });

    it('sin Set-Cookie, con las cabeceras de seguridad globales y sin pistas de la academia ni del archivo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

      const respuesta = await pedir(direccionA, { cookie: esc.cookies.admin });

      expect(respuesta.status).toBe(200);
      expect(respuesta.headers['set-cookie']).toBeUndefined();
      expect(cabeceraDe(respuesta, 'cross-origin-resource-policy')).toBe('same-origin');
      expect(cabeceraDe(respuesta, 'x-powered-by')).toBeUndefined();
      const todas = JSON.stringify(respuesta.headers);
      expect(todas).not.toContain(esc.e.A.id);
      expect(todas).not.toContain(logo.clave);
      expect(todas).not.toContain('academias/');
    });

    it('el tipo es siempre image/png, aunque lo subido haya sido un JPEG, un JPEG CMYK o un PNG', async () => {
      for (const [nombre, cuerpo, tipo] of [
        ['jpeg', await jpegCmyk(400, 300), 'image/jpeg'],
        ['png', await pngSolido(400, 300), 'image/png'],
      ] as const) {
        const subida = await subirLogo(ctx, esc.cookies.admin, cuerpo, { tipo });
        expect(subida.status, nombre).toBe(200);

        const respuesta = await pedir(direccionA);

        expect(respuesta.status, nombre).toBe(200);
        expect(cabeceraDe(respuesta, 'content-type'), nombre).toMatch(/^image\/png$/i);
        expect(cabeceraDe(respuesta, 'content-disposition'), nombre).toBe('inline; filename="logo.png"');
      }
    });

    it('HEAD da las mismas cabeceras que GET y ningún byte de cuerpo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      const get = await pedir(direccionA);

      const head = await pedir(direccionA, {}, 'HEAD');

      expect(head.status).toBe(200);
      expect(head.cuerpo.length).toBe(0);
      for (const nombre of [
        'content-type',
        'x-content-type-options',
        'content-disposition',
        'content-length',
        'cache-control',
        'etag',
        'cross-origin-resource-policy',
      ]) {
        expect(cabeceraDe(head, nombre), nombre).toBe(cabeceraDe(get, nombre));
      }
      expect(cabeceraDe(head, 'etag')).toBe(etagDe(logo.version));
      expect(head.headers['set-cookie']).toBeUndefined();
    });

    it('HEAD sin logo responde 404, con una academia que no existe 404 y con una suspendida 403, sin cuerpo', async () => {
      const sinLogo = await pedir(direccionA, {}, 'HEAD');
      const noExiste = await pedir(rutaLogoPublico('no-existe'), {}, 'HEAD');
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const suspendida = await pedir(rutaLogoPublico('academia-b'), {}, 'HEAD');

      expect([sinLogo.status, noExiste.status, suspendida.status]).toEqual([404, 404, 403]);
      for (const respuesta of [sinLogo, noExiste, suspendida]) expect(respuesta.cuerpo.length).toBe(0);
    });

    it('las respuestas de error (404 y 403) no llevan las cabeceras de la imagen', async () => {
      const sinLogo = await pedir(direccionA);
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const suspendida = await pedir(rutaLogoPublico('academia-b'));

      for (const respuesta of [sinLogo, suspendida]) {
        expect(cabeceraDe(respuesta, 'content-type')).toMatch(/application\/json/);
        expect(cabeceraDe(respuesta, 'content-disposition')).toBeUndefined();
        expect(cabeceraDe(respuesta, 'etag')).toBeUndefined();
      }
    });
  });

  describe('criterio 17: revalidación', () => {
    it('If-None-Match igual a la ETag vigente: 304 sin cuerpo, con ETag y Cache-Control, y sin leer el archivo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

      const respuesta = await pedir(direccionA, { headers: { 'if-none-match': etagDe(logo.version) } });

      expect(respuesta.status).toBe(304);
      expect(respuesta.cuerpo.length).toBe(0);
      expect(cabeceraDe(respuesta, 'etag')).toBe(etagDe(logo.version));
      expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-cache');
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    });

    it('el 304 también sirve con HEAD, con la forma débil, con una lista que la incluye y con *, sin leer el archivo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      const vigente = etagDe(logo.version);
      const otra = etagDe(randomUUID());
      const formas = [
        `W/${vigente}`,
        `${otra}, ${vigente}`,
        `${vigente}, ${otra}`,
        `${otra},${vigente}`,
        `  ${vigente}  `,
        '*',
      ];

      for (const forma of formas) {
        const respuesta = await pedir(direccionA, { headers: { 'if-none-match': forma } });
        expect(respuesta.status, forma).toBe(304);
        expect(respuesta.cuerpo.length, forma).toBe(0);
      }
      const cabeza = await pedir(direccionA, { headers: { 'if-none-match': vigente } }, 'HEAD');
      expect(cabeza.status).toBe(304);
      expect(cabeza.cuerpo.length).toBe(0);
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    });

    it('una ETag que no coincide (otra versión, sin comillas, vacía, de otro formato) responde 200 con el logo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      const noCoincide = [
        etagDe(randomUUID()),
        logo.version,
        `"${logo.version}x"`,
        `"${logo.version.toUpperCase()}x"`,
        '""',
        'basura',
        `'${logo.version}'`,
      ];

      for (const valor of noCoincide) {
        const respuesta = await pedir(direccionA, { headers: { 'if-none-match': valor } });
        expect(respuesta.status, valor).toBe(200);
        expect(respuesta.cuerpo.equals(logo.png), valor).toBe(true);
        expect(cabeceraDe(respuesta, 'etag'), valor).toBe(etagDe(logo.version));
      }
    });

    it('la fecha de Express no contesta antes: If-Modified-Since lejano o futuro sin ETag que coincida responde 200', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

      for (const fecha of ['Fri, 31 Dec 2100 23:59:59 GMT', 'Thu, 01 Jan 2099 00:00:00 GMT']) {
        const sola = await pedir(direccionA, { headers: { 'if-modified-since': fecha } });
        const conOtraEtag = await pedir(direccionA, {
          headers: { 'if-modified-since': fecha, 'if-none-match': etagDe(randomUUID()) },
        });
        expect(sola.status, fecha).toBe(200);
        expect(sola.cuerpo.equals(logo.png), fecha).toBe(true);
        expect(conOtraEtag.status, fecha).toBe(200);
      }
    });

    it('después de cambiar el logo, la ETag anterior responde 200 con el logo nuevo y la nueva responde 304', async () => {
      const subida1 = await subirLogo(ctx, esc.cookies.admin, await pngSolido(300, 300, { r: 1, g: 2, b: 3 }));
      expect(subida1.status).toBe(200);
      const primera = await pedir(direccionA);
      const etagVieja = cabeceraDe(primera, 'etag') as string;
      expect(await pedirEn304(etagVieja)).toBe(304);

      const subida2 = await subirLogo(ctx, esc.cookies.admin, await pngSolido(300, 300, { r: 200, g: 100, b: 50 }));
      expect(subida2.status).toBe(200);
      const despues = await pedir(direccionA, { headers: { 'if-none-match': etagVieja } });
      const etagNueva = cabeceraDe(despues, 'etag') as string;

      expect(despues.status).toBe(200);
      expect(despues.cuerpo.equals(primera.cuerpo)).toBe(false);
      expect(etagNueva).not.toBe(etagVieja);
      expect(etagNueva).toBe(etagDe((await leerFilaLogo(esc.e.A.id))?.version as string));
      expect(await pedirEn304(etagNueva)).toBe(304);
    });

    it('después de quitar el logo, la ETag anterior responde 404 y no 304', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      expect(await pedirEn304(etagDe(logo.version))).toBe(304);

      const quitado = await quitarLogo(ctx, esc.cookies.admin);
      expect(quitado.status).toBe(204);
      const despues = await pedir(direccionA, { headers: { 'if-none-match': etagDe(logo.version) } });
      const comodin = await pedir(direccionA, { headers: { 'if-none-match': '*' } });

      expect(despues.status).toBe(404);
      expect(comodin.status).toBe(404);
    });

    it('con la academia suspendida, la ETag vigente da 403 y no 304; al reactivarla vuelve el 304', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      expect(await pedirEn304(etagDe(logo.version))).toBe(403);
      await fijarEstadoDeAcademia(esc.e.A.id, 'ACTIVA');

      expect(await pedirEn304(etagDe(logo.version))).toBe(304);
    });

    it('la ETag del logo de B pedida en la dirección de A no da 304, y la de A pedida en la de B tampoco', async () => {
      const logoA = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(120, 120, { r: 5, g: 5, b: 5 }) });
      const logoB = await sembrarLogo(ctx.raiz, esc.e.B.id, { png: await pngSolido(130, 130, { r: 250, g: 5, b: 5 }) });

      const bEnA = await pedir(direccionA, { headers: { 'if-none-match': etagDe(logoB.version) } });
      const aEnB = await pedir(rutaLogoPublico('academia-b'), { headers: { 'if-none-match': etagDe(logoA.version) } });
      const listaMixta = await pedir(direccionA, {
        headers: { 'if-none-match': `${etagDe(logoB.version)}, ${etagDe(logoA.version)}` },
      });

      expect(bEnA.status).toBe(200);
      expect(bEnA.cuerpo.equals(logoA.png)).toBe(true);
      expect(aEnB.status).toBe(200);
      expect(aEnB.cuerpo.equals(logoB.png)).toBe(true);
      expect(listaMixta.status).toBe(304);
    });

    it('con * y una academia sin logo responde 404 (no hay representación que validar)', async () => {
      const respuesta = await pedir(direccionA, { headers: { 'if-none-match': '*' } });

      expect(respuesta.status).toBe(404);
    });
  });

  /** El estado de `GET` con `If-None-Match` igual a la `ETag` pasada, en la dirección de A. */
  async function pedirEn304(etag: string): Promise<number> {
    return (await pedir(direccionA, { headers: { 'if-none-match': etag } })).status;
  }
});
