// spec: 048-apariencia-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  crearAppFondos,
  type EscenarioFondos,
  instantanea,
  jpegSolido,
  leerFondo,
  pedirFondo,
  prepararFondos,
  quitarFondo,
  rutaFondoPublico,
  sembrarFondo,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import {
  type AppLogo,
  cabeceraDe,
  codigoDeLogo,
  escribirArchivoDeClave,
  pedirLogo,
  pngNegro,
  pngSolido,
  sembrarLogo,
} from '../../utilidades/escenario-logo';
import { leerArchivoDeClave } from '../../utilidades/inscripciones-005b';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 30 (crítico, D-23): `GET` y `HEAD /api/a/{nombreCorto}/fondo/{forma}` responden, sin sesión, el JPEG vigente de esa academia y esa forma. Sin imagen, 404 `NO_ENCONTRADO` (no se sirve la otra); inexistente, 404 `ACADEMIA_NO_ENCONTRADA`;
// suspendida, 403, también con `If-None-Match`. El archivo sale solo de la fila: la consulta se ignora; otra forma, un segmento de más, `..`, `%2f` o `%5c` dan 404 sin leer ningún archivo; nunca sale la imagen de B ni un logo, foto, comprobante o
// QR de Yape; los demás métodos responden como una ruta inexistente.
// Criterio 31 (crítico): `Content-Type: image/jpeg`, `nosniff`, `Content-Disposition: inline; filename="fondo.jpg"`, `Content-Length`, `Cache-Control: no-cache`, `ETag: "{version}"`, sin `Set-Cookie`; con la ETag vigente, 304 sin leer el archivo.

const FIRMA_JPEG = Buffer.from([0xff, 0xd8, 0xff]);

describe('criterios 30 y 31: la dirección pública de los fondos', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;
  let jpegA: Buffer;
  let jpegB: Buffer;

  beforeAll(async () => {
    ctx = await crearAppFondos();
    jpegA = await jpegSolido(320, 180, { r: 10, g: 200, b: 30 });
    jpegB = await jpegSolido(180, 320, { r: 200, g: 20, b: 30 });
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (forma = 'escritorio', nombre = 'academia-a', opciones = {}, metodo = 'GET') =>
    pedirFondo(ctx, nombre, forma, opciones, metodo);
  const etag = (version: string): string => `"${version}"`;
  const lecturas = () => ctx.almacenDeLogo.operaciones('leer');

  describe('criterio 30: qué se sirve', () => {
    it('sin sesión, los bytes del JPEG de esa academia y esa forma', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular', { jpeg: jpegB });

      const escritorio = await pedir('escritorio');
      const celular = await pedir('celular');

      expect([escritorio.status, celular.status]).toEqual([200, 200]);
      expect(escritorio.cuerpo.equals(jpegA)).toBe(true);
      expect(celular.cuerpo.equals(jpegB)).toBe(true);
    });

    it('lo que sale es exactamente lo que guardó la API, no lo subido', async () => {
      const subido = await pngSolido(1000, 600);
      expect((await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio', subido)).status).toBe(200);
      const fila = await leerFondo(esc.e.A.id, 'escritorio');

      const respuesta = await pedir();

      expect(respuesta.status).toBe(200);
      expect(respuesta.cuerpo.equals(leerArchivoDeClave(ctx.raiz, fila?.clave as string))).toBe(true);
      expect(respuesta.cuerpo.equals(subido)).toBe(false);
    });

    it('sin imagen de esa forma, 404 NO_ENCONTRADO aunque exista la otra, sin leer el almacén; y tras quitarla, también', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });

      const sinFila = await pedir('celular');
      expect((await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio')).status).toBe(204);
      ctx.almacenDeLogo.restablecer();
      const quitada = await pedir('escritorio');

      for (const respuesta of [sinFila, quitada]) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
        expect(String(respuesta.headers['content-type'])).toMatch(/application\/json/);
      }
      expect(lecturas()).toEqual([]);
    });

    it('un nombre corto inexistente o mal formado: 404 ACADEMIA_NO_ENCONTRADA, sin leer el almacén', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

      for (const nombre of ['no-existe', 'a%20b', 'a_b', 'academia-a%00', 'a'.repeat(80)]) {
        const respuesta = await pedir('escritorio', nombre);
        expect(respuesta.status, nombre).toBe(404);
        expect(codigoDeLogo(respuesta), nombre).toBe('ACADEMIA_NO_ENCONTRADA');
      }
      expect(lecturas()).toEqual([]);
    });

    it('suspendida: 403 en GET y HEAD, también con la ETag vigente o *, sin leer; al reactivar vuelve la misma imagen', async () => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio', { jpeg: jpegB });
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

      for (const headers of [{}, { 'if-none-match': etag(fondo.version) }, { 'if-none-match': '*' }]) {
        const respuesta = await pedir('escritorio', 'academia-a', { headers });
        expect(respuesta.status, JSON.stringify(headers)).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
        expect(respuesta.texto).not.toContain(fondo.version);
      }
      const cabeza = await pedir('escritorio', 'academia-a', { cookie: esc.cookies.admin }, 'HEAD');
      expect(cabeza.status).toBe(403);
      expect(cabeza.cuerpo.length).toBe(0);
      expect(lecturas()).toEqual([]);
      expect((await pedir('escritorio', 'academia-b')).status).toBe(200);

      await fijarEstadoDeAcademia(esc.e.A.id, 'ACTIVA');
      const despues = await pedir();
      expect(despues.status).toBe(200);
      expect(despues.cuerpo.equals(jpegA)).toBe(true);
      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.version).toBe(fondo.version);
    });

    it('con mayúsculas en el nombre corto o barra final, como las demás rutas públicas', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });

      for (const ruta of ['/api/a/ACADEMIA-A/fondo/escritorio', '/api/a/academia-a/fondo/escritorio/']) {
        const respuesta = await pedirLogo(ctx, 'GET', ruta);
        expect(respuesta.status, ruta).toBe(200);
        expect(respuesta.cuerpo.equals(jpegA), ruta).toBe(true);
      }
    });

    it('la consulta se ignora: siempre la misma imagen de la academia de la dirección', async () => {
      const a = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      const b = await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio', { jpeg: jpegB });
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular', { jpeg: jpegB });

      for (const consulta of [
        `?v=${b.version}`,
        `?v=${randomUUID()}`,
        `?clave=${encodeURIComponent(b.clave)}`,
        `?academiaId=${esc.e.B.id}`,
        '?nombreCorto=academia-b&forma=celular',
        '?ruta=../../etc/passwd',
      ]) {
        const respuesta = await pedirLogo(ctx, 'GET', `${rutaFondoPublico('academia-a', 'escritorio')}${consulta}`);
        expect(respuesta.status, consulta).toBe(200);
        expect(respuesta.cuerpo.equals(jpegA), consulta).toBe(true);
        expect(cabeceraDe(respuesta, 'etag'), consulta).toBe(etag(a.version));
      }
      expect(lecturas().every((l) => l.academiaId === esc.e.A.id && l.clave === a.clave)).toBe(true);
    });

    it('otra forma, segmentos de más, .., %2f y %5c: 404 sin leer ningún archivo', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio', { jpeg: jpegB });
      const base = '/api/a/academia-a/fondo';

      for (const ruta of [
        base,
        `${base}/`,
        '/api/a/academia-a/fondos/escritorio',
        `${base}/tablet`,
        `${base}/escritorio.jpg`,
        `${base}/escritorios`,
        `${base}/escritorio/x`,
        `${base}/escritorio/..`,
        `${base}/escritorio/.`,
        `${base}/../fondo/escritorio`,
        `${base}/escritorio/../../../academia-b/fondo/escritorio`,
        `${base}/%2e%2e/%2e%2e/academia-b/fondo/escritorio`,
        `${base}/escritorio%2f..`,
        `${base}/escritorio%2f..%2f..%2facademia-b%2ffondo%2fescritorio`,
        `${base}/escritorio%5c..`,
        `${base}%5cescritorio`,
        `${base}%2fescritorio`,
        `${base}/escritorio%00`,
        `${base}/escritorio%20`,
        `${base}/escritorio;x`,
        '/api/a/academia-a%2ffondo%2fescritorio',
      ]) {
        const respuesta = await pedirLogo(ctx, 'GET', ruta);
        expect(respuesta.status, ruta).toBe(404);
        expect(respuesta.cuerpo.subarray(0, 3).equals(FIRMA_JPEG), ruta).toBe(false);
      }
      expect(lecturas()).toEqual([]);
    });

    it('con el nombre corto de A nunca sale la imagen de B ni un logo, foto, comprobante o QR de nadie', async () => {
      await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio', { jpeg: jpegB });
      await sembrarFondo(ctx.raiz, esc.e.B.id, 'celular', { jpeg: jpegB });
      await sembrarLogo(ctx.raiz, esc.e.A.id);
      for (const carpeta of [
        'fondos/escritorio-suelto.jpg',
        'alumnos/x/foto.jpg',
        'comprobantes/c.jpg',
        'qr-yape/q.png',
      ]) {
        escribirArchivoDeClave(ctx.raiz, `academias/${esc.e.A.id}/${carpeta}`, jpegA);
      }

      for (const forma of ['escritorio', 'celular']) {
        const respuesta = await pedir(forma);
        expect(respuesta.status, forma).toBe(404);
        expect(respuesta.cuerpo.subarray(0, 3).equals(FIRMA_JPEG), forma).toBe(false);
      }
      expect(lecturas()).toEqual([]);
      expect((await pedir('celular', 'academia-b')).cuerpo.equals(jpegB)).toBe(true);
    });

    it('POST, PUT, PATCH y DELETE responden como una ruta inexistente y no escriben nada', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      const antes = await instantanea(ctx, esc.e);

      // Sin cuerpo o con JSON, 404. Con una imagen, el 400 del criterio 74 de 001 (solo cuerpos JSON), como en
      // cualquier ruta de /api: la dirección pública no admite subidas.
      const peticiones = [
        { nombre: 'sin cuerpo', extra: {}, estado: 404 },
        {
          nombre: 'con JSON',
          extra: { cuerpo: Buffer.from('{}'), headers: { 'content-type': 'application/json' } },
          estado: 404,
        },
        {
          nombre: 'con una imagen',
          extra: { cuerpo: pngNegro(100, 100), headers: { 'content-type': 'image/png' } },
          estado: 400,
        },
      ];

      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const opciones of [{}, { cookie: esc.cookies.admin }, { cookie: esc.cookies.superadmin }]) {
          for (const { nombre, extra, estado } of peticiones) {
            const inexistente = await pedirLogo(ctx, metodo, '/api/a/academia-a/fondo-no-existe', {
              ...opciones,
              ...extra,
            });
            const respuesta = await pedirLogo(ctx, metodo, rutaFondoPublico('academia-a', 'escritorio'), {
              ...opciones,
              ...extra,
            });
            const caso = `${metodo} ${nombre} ${JSON.stringify(opciones)}`;
            expect(respuesta.status, caso).toBe(estado);
            expect(respuesta.status, caso).toBe(inexistente.status);
            expect(codigoDeLogo(respuesta), caso).toBe(codigoDeLogo(inexistente));
          }
        }
      }
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
      expect(await instantanea(ctx, esc.e)).toBe(antes);
    });
  });

  describe('criterio 31: cabeceras y caché', () => {
    it('200 con las cabeceras de la imagen, la ETag de la versión y sin Set-Cookie ni pistas', async () => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });

      const respuesta = await pedir('escritorio', 'academia-a', { cookie: esc.cookies.admin });

      expect(respuesta.status).toBe(200);
      expect(cabeceraDe(respuesta, 'content-type')).toMatch(/^image\/jpeg$/i);
      expect(cabeceraDe(respuesta, 'x-content-type-options')).toBe('nosniff');
      expect(cabeceraDe(respuesta, 'content-disposition')).toBe('inline; filename="fondo.jpg"');
      expect(cabeceraDe(respuesta, 'content-length')).toBe(String(jpegA.length));
      expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-cache');
      expect(cabeceraDe(respuesta, 'etag')).toBe(etag(fondo.version));
      expect(respuesta.headers['set-cookie']).toBeUndefined();
      const todas = JSON.stringify(respuesta.headers);
      expect(todas).not.toContain(esc.e.A.id);
      expect(todas).not.toContain('academias/');
    });

    it('HEAD da las mismas cabeceras sin cuerpo', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular', { jpeg: jpegB });
      const get = await pedir('celular');

      const head = await pedir('celular', 'academia-a', {}, 'HEAD');

      expect(head.status).toBe(200);
      expect(head.cuerpo.length).toBe(0);
      for (const nombre of [
        'content-type',
        'content-disposition',
        'content-length',
        'cache-control',
        'etag',
        'x-content-type-options',
      ]) {
        expect(cabeceraDe(head, nombre), nombre).toBe(cabeceraDe(get, nombre));
      }
    });

    it('las respuestas de error no llevan las cabeceras de la imagen', async () => {
      const sinImagen = await pedir();
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const suspendida = await pedir('escritorio', 'academia-b');

      for (const respuesta of [sinImagen, suspendida]) {
        expect(cabeceraDe(respuesta, 'content-disposition')).toBeUndefined();
        expect(cabeceraDe(respuesta, 'etag')).toBeUndefined();
      }
    });

    it('con la ETag vigente (también débil o en una lista): 304 sin cuerpo y sin leer el archivo', async () => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      const vigente = etag(fondo.version);

      for (const valor of [vigente, `W/${vigente}`, `${etag(randomUUID())}, ${vigente}`]) {
        for (const metodo of ['GET', 'HEAD']) {
          const respuesta = await pedir('escritorio', 'academia-a', { headers: { 'if-none-match': valor } }, metodo);
          expect(respuesta.status, `${metodo} ${valor}`).toBe(304);
          expect(respuesta.cuerpo.length).toBe(0);
        }
      }
      expect(lecturas()).toEqual([]);
    });

    it('una ETag que no coincide o una fecha If-Modified-Since no dan 304', async () => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });

      for (const headers of [
        { 'if-none-match': etag(randomUUID()) },
        { 'if-none-match': fondo.version },
        { 'if-none-match': '""' },
        { 'if-modified-since': 'Fri, 31 Dec 2100 23:59:59 GMT' },
      ]) {
        const respuesta = await pedir('escritorio', 'academia-a', { headers });
        expect(respuesta.status, JSON.stringify(headers)).toBe(200);
        expect(respuesta.cuerpo.equals(jpegA)).toBe(true);
      }
    });

    it('la ETag de otra academia o de la otra forma no da 304', async () => {
      const escritorio = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg: jpegA });
      const celular = await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular', { jpeg: jpegB });
      const deB = await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio', { jpeg: jpegB });

      for (const [forma, ajena] of [
        ['escritorio', celular.version],
        ['celular', escritorio.version],
        ['escritorio', deB.version],
      ] as const) {
        const respuesta = await pedir(forma, 'academia-a', { headers: { 'if-none-match': etag(ajena) } });
        expect(respuesta.status, `${forma} ${ajena}`).toBe(200);
      }
    });

    it('al cambiarla, la ETag vieja da 200 con la nueva; al quitarla, 404', async () => {
      await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio',
        await pngSolido(300, 300, { r: 1, g: 2, b: 3 }),
      );
      const primera = await pedir();
      const vieja = cabeceraDe(primera, 'etag') as string;

      await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio',
        await pngSolido(300, 300, { r: 200, g: 100, b: 50 }),
      );
      const despues = await pedir('escritorio', 'academia-a', { headers: { 'if-none-match': vieja } });
      const nueva = cabeceraDe(despues, 'etag') as string;

      expect(despues.status).toBe(200);
      expect(despues.cuerpo.equals(primera.cuerpo)).toBe(false);
      expect(nueva).toBe(etag((await leerFondo(esc.e.A.id, 'escritorio'))?.version as string));
      expect((await pedir('escritorio', 'academia-a', { headers: { 'if-none-match': nueva } })).status).toBe(304);

      await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio');
      for (const valor of [nueva, '*']) {
        expect((await pedir('escritorio', 'academia-a', { headers: { 'if-none-match': valor } })).status, valor).toBe(
          404,
        );
      }
    });
  });
});
