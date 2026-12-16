// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  archivosDeAcademia,
  codigoDeLogo,
  crearAppLogo,
  escribirArchivoDeClave,
  instantaneaDeLogo,
  leerFilaLogo,
  pedirLogo,
  pngSolido,
  pngTransparente,
  prepararEscenarioLogo,
  quitarLogo,
  rutaLogoPublico,
  sembrarLogo,
  subirLogo,
  type AppLogo,
  type EscenarioLogo,
} from '../../utilidades/escenario-logo';
import { archivosBajo, leerArchivoDeClave } from '../../utilidades/inscripciones-005b';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterios 14 y 15 (críticos, D-23, D-27, DR-4 de 001): `GET /api/a/{nombreCorto}/logo` no pide sesión (una cookie que venga se ignora). El nombre corto se resuelve como en las demás rutas públicas: uno con formato inválido o que no existe responde 404
// `ACADEMIA_NO_ENCONTRADA`; una academia suspendida, 403 `ACADEMIA_SUSPENDIDA`, también con `If-None-Match`; las mayúsculas, los espacios codificados y la barra final se tratan como en las demás. Con logo, 200 con los bytes exactos del PNG guardado para esa academia; sin logo
// (sin fila o con la fila en nulo), 404 `NO_ENCONTRADO` en JSON. La ruta no recibe clave, nombre de archivo, versión, id ni ruta: `/logo/{algo}`, `/logo.png`, `/logo/..`, `/logo/%2e%2e/…`, `/logo%2f..`, `/logo%5c..`, `/logo;x` y variantes responden como una ruta inexistente (404) sin leer
// ningún archivo; la consulta (`?clave=`, `?v=`, `?academiaId=`, `?ruta=`) se ignora; con el nombre corto de A nunca sale el logo de B ni una foto de A. `POST`, `PUT`, `PATCH` y `DELETE` responden como una ruta inexistente y no escriben nada.
// Lectura estricta elegida: «como una ruta inexistente» es el mismo estado (404) que da la misma dirección con un último segmento que no existe.

const PNG_FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('criterios 14 y 15: la dirección pública del logo y la academia de la dirección', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;
  let pngA: Buffer;
  let pngB: Buffer;

  beforeAll(async () => {
    ctx = await crearAppLogo();
    pngA = await pngSolido(150, 90, { r: 10, g: 200, b: 30 });
    pngB = await pngTransparente(320, 210);
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, extra: Parameters<typeof pedirLogo>[3] = {}, metodo = 'GET') =>
    pedirLogo(ctx, metodo, ruta, extra);

  async function estadoDeTodo(): Promise<string> {
    return JSON.stringify({
      filaA: await instantaneaDeLogo(esc.e.A.id),
      filaB: await instantaneaDeLogo(esc.e.B.id),
      auditoriaA: await leerAuditoriaDeAcademia(esc.e.A.id),
      auditoriaB: await leerAuditoriaDeAcademia(esc.e.B.id),
      archivos: archivosBajo(ctx.raiz),
    });
  }

  describe('criterio 14: la academia sale del nombre corto de la dirección', () => {
    it('sin sesión y con logo, 200 con los bytes del PNG de esa academia', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });

      const respuesta = await pedir(rutaLogoPublico('academia-a'));

      expect(respuesta.status).toBe(200);
      expect(respuesta.cuerpo.equals(pngA)).toBe(true);
    });

    it('un nombre corto que no existe o con formato inválido responde 404 ACADEMIA_NO_ENCONTRADA, sin leer el almacén', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      const direcciones = ['no-existe', 'a%20b', 'a_b', 'ni%C3%B1o', 'academia-a%00', '-', 'a'.repeat(80)];

      for (const nombre of direcciones) {
        const respuesta = await pedir(rutaLogoPublico(nombre));
        expect(respuesta.status, nombre).toBe(404);
        expect(codigoDeLogo(respuesta), nombre).toBe('ACADEMIA_NO_ENCONTRADA');
        expect(respuesta.cuerpo.subarray(0, 8).equals(PNG_FIRMA), nombre).toBe(false);
      }
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
    });

    it('una academia suspendida responde 403 ACADEMIA_SUSPENDIDA, con o sin logo y también con If-None-Match de la versión vigente, sin leer el almacén ni filtrar el logo', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

      const sin = await pedir(rutaLogoPublico('academia-a'));
      const conEtag = await pedir(rutaLogoPublico('academia-a'), { headers: { 'if-none-match': `"${logo.version}"` } });
      const conComodin = await pedir(rutaLogoPublico('academia-a'), { headers: { 'if-none-match': '*' } });
      const cabeza = await pedir(rutaLogoPublico('academia-a'), {}, 'HEAD');

      for (const [nombre, respuesta] of [
        ['sin If-None-Match', sin],
        ['con la ETag vigente', conEtag],
        ['con *', conComodin],
      ] as const) {
        expect(respuesta.status, nombre).toBe(403);
        expect(codigoDeLogo(respuesta), nombre).toBe('ACADEMIA_SUSPENDIDA');
        expect(respuesta.texto, nombre).not.toContain(logo.version);
        expect(respuesta.cuerpo.subarray(0, 8).equals(PNG_FIRMA), nombre).toBe(false);
      }
      expect(cabeza.status).toBe(403);
      expect(cabeza.cuerpo.length).toBe(0);
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
    });

    it('una academia suspendida sin logo también responde 403, y la suspensión de B no cambia lo de A', async () => {
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });

      const b = await pedir(rutaLogoPublico('academia-b'));
      const a = await pedir(rutaLogoPublico('academia-a'));

      expect(b.status).toBe(403);
      expect(codigoDeLogo(b)).toBe('ACADEMIA_SUSPENDIDA');
      expect(a.status).toBe(200);
      expect(a.cuerpo.equals(pngA)).toBe(true);
    });

    it('al reactivar la academia vuelve el mismo logo, porque la fila no se tocó', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      const antes = await instantaneaDeLogo(esc.e.A.id);
      expect((await pedir(rutaLogoPublico('academia-a'))).status).toBe(403);
      await fijarEstadoDeAcademia(esc.e.A.id, 'ACTIVA');

      const despues = await pedir(rutaLogoPublico('academia-a'));

      expect(despues.status).toBe(200);
      expect(despues.cuerpo.equals(pngA)).toBe(true);
      expect(await instantaneaDeLogo(esc.e.A.id)).toBe(antes);
      expect((await leerFilaLogo(esc.e.A.id))?.version).toBe(logo.version);
    });

    it('las mayúsculas, el espacio codificado y la barra final se tratan como en las demás rutas públicas', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });

      for (const ruta of [
        '/api/a/ACADEMIA-A/logo',
        '/api/a/Academia-A/logo',
        '/api/a/academia-a/logo/',
        '/api/a/%20Academia-A/logo',
      ]) {
        const respuesta = await pedir(ruta);
        expect(respuesta.status, ruta).toBe(200);
        expect(respuesta.cuerpo.equals(pngA), ruta).toBe(true);
      }
    });

    it('una cookie que venga (de A, de B, del Superadmin o inválida) se ignora: el logo es el del nombre corto y nada cambia', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });
      const antes = await estadoDeTodo();

      for (const cookie of [
        esc.cookies.admin,
        esc.cookies.adminB,
        esc.cookies.alumnoB,
        esc.cookies.superadmin,
        'aq_sesion=basura',
        'x=y',
      ]) {
        const respuesta = await pedir(rutaLogoPublico('academia-a'), { cookie });
        expect(respuesta.status, cookie).toBe(200);
        expect(respuesta.cuerpo.equals(pngA), cookie).toBe(true);
        expect(respuesta.headers['set-cookie'], cookie).toBeUndefined();
      }
      expect(await estadoDeTodo()).toBe(antes);
    });

    it('una academia suspendida con la cookie de su propio administrador también responde 403', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

      const respuesta = await pedir(rutaLogoPublico('academia-a'), { cookie: esc.cookies.admin });

      expect(respuesta.status).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
    });
  });

  describe('criterio 15: solo el logo vigente de esa academia', () => {
    it('cada dirección entrega el logo de su academia, byte a byte, y nunca el de la otra', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });

      const a = await pedir(rutaLogoPublico('academia-a'));
      const b = await pedir(rutaLogoPublico('academia-b'));

      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      expect(a.cuerpo.equals(pngA)).toBe(true);
      expect(b.cuerpo.equals(pngB)).toBe(true);
      expect(a.cuerpo.equals(b.cuerpo)).toBe(false);
    });

    it('lo que sale es exactamente el archivo guardado por la API en el almacén (no el subido)', async () => {
      const subido = await pngSolido(1000, 600);

      const subida = await subirLogo(ctx, esc.cookies.admin, subido);
      expect(subida.status).toBe(200);
      const fila = await leerFilaLogo(esc.e.A.id);
      expect(fila?.clave).toBeTruthy();
      const guardado = leerArchivoDeClave(ctx.raiz, fila?.clave as string);

      const respuesta = await pedir(rutaLogoPublico('academia-a'));

      expect(respuesta.status).toBe(200);
      expect(respuesta.cuerpo.equals(guardado)).toBe(true);
      expect(respuesta.cuerpo.equals(subido)).toBe(false);
    });

    it('sin logo (sin fila) responde 404 NO_ENCONTRADO con cuerpo JSON, y la academia con logo de al lado no se filtra', async () => {
      await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });

      const respuesta = await pedir(rutaLogoPublico('academia-a'));

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(String(respuesta.headers['content-type'])).toMatch(/application\/json/);
      expect(respuesta.cuerpo.subarray(0, 8).equals(PNG_FIRMA)).toBe(false);
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    });

    it('con la fila en nulo (el logo se quitó) responde 404 NO_ENCONTRADO, sin leer el almacén', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA, actualizadoPor: esc.e.adminA.id });
      const quitado = await quitarLogo(ctx, esc.cookies.admin);
      expect(quitado.status).toBe(204);
      ctx.almacenDeLogo.restablecer();

      const respuesta = await pedir(rutaLogoPublico('academia-a'));

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    });

    it('un archivo de la academia que no es el logo (una foto) nunca se sirve: sin fila sigue siendo 404', async () => {
      escribirArchivoDeClave(ctx.raiz, `academias/${esc.e.A.id}/fotos/foto-1.png`, pngA);
      escribirArchivoDeClave(ctx.raiz, `academias/${esc.e.A.id}/logo/logo-suelto.png`, pngA);

      const respuesta = await pedir(rutaLogoPublico('academia-a'));

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(archivosDeAcademia(ctx.raiz, esc.e.A.id).length).toBe(2);
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    });

    it('la consulta se ignora: con ?clave=, ?v=, ?academiaId=, ?ruta= y ?nombreCorto= sale siempre el mismo archivo', async () => {
      const logoA = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      const logoB = await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });
      const base = await pedir(rutaLogoPublico('academia-a'));
      const consultas = [
        `?clave=${encodeURIComponent(logoB.clave)}`,
        `?clave=${encodeURIComponent(logoA.clave)}`,
        `?v=${logoB.version}`,
        `?academiaId=${esc.e.B.id}`,
        '?ruta=../../etc/passwd',
        '?nombreCorto=academia-b',
        `?academiaId=${esc.e.B.id}&clave=${encodeURIComponent(logoB.clave)}&v=${logoB.version}`,
      ];

      for (const consulta of consultas) {
        const respuesta = await pedir(`${rutaLogoPublico('academia-a')}${consulta}`);
        expect(respuesta.status, consulta).toBe(200);
        expect(respuesta.cuerpo.equals(pngA), consulta).toBe(true);
        expect(respuesta.headers['etag'], consulta).toBe(base.headers['etag']);
      }
      expect(
        ctx.almacenDeLogo
          .operaciones('leer')
          .every((llamada) => llamada.academiaId === esc.e.A.id && llamada.clave === logoA.clave),
      ).toBe(true);
    });

    it('las rutas con algo después de /logo, o con otra forma, responden 404 como una ruta inexistente y no leen ningún archivo', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });
      const inexistente = await pedir('/api/a/academia-a/logo-no-existe');
      expect(inexistente.status).toBe(404);
      const rutas = [
        '/api/a/academia-a/logo/x',
        '/api/a/academia-a/logo/logo.png',
        '/api/a/academia-a/logo.png',
        '/api/a/academia-a/logo/..',
        '/api/a/academia-a/logo/../logo',
        '/api/a/academia-a/logo/../../academia-b/logo',
        '/api/a/academia-a/logo/%2e%2e/%2e%2e/academia-b/logo',
        '/api/a/academia-a/logo/%2e%2e%2f%2e%2e%2facademia-b%2flogo',
        '/api/a/academia-a/logo%2f..',
        '/api/a/academia-a/logo%2f../academia-b/logo',
        '/api/a/academia-a/logo%5c..',
        '/api/a/academia-a/logo%5c..%5cacademia-b%5clogo',
        '/api/a/academia-a/logo;x',
        '/api/a/academia-a/logo;x=academia-b',
        '/api/a/academia-a/logo/academias',
        `/api/a/academia-a/logo/${esc.e.B.id}`,
        '/api/a/academia-a/logo.png/',
        '/api/a/academia-a/logo/.',
        '/api/a/academia-a/logos',
        '/api/a/academia-a/logo%00',
        '/api/a/academia-a/logo%20',
        '/api/a/academia-a/LOGO/x',
      ];

      for (const ruta of rutas) {
        const respuesta = await pedir(ruta);
        expect(respuesta.status, ruta).toBe(404);
        expect(respuesta.cuerpo.subarray(0, 8).equals(PNG_FIRMA), ruta).toBe(false);
      }
      expect(ctx.almacenDeLogo.operaciones('leer'), 'ninguna de esas rutas lee un archivo').toEqual([]);
    });

    it('POST, PUT, PATCH y DELETE sobre la dirección pública responden como una ruta inexistente (404, igual que el mismo método en una dirección que no existe) y no escriben nada', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: pngA });
      const antes = await estadoDeTodo();
      const variantes: [string, Parameters<typeof pedirLogo>[3]][] = [
        ['sin sesión y sin cuerpo', {}],
        ['con la sesión del administrador y sin cuerpo', { cookie: esc.cookies.admin }],
        ['con un cuerpo JSON', { cuerpo: Buffer.from('{}'), headers: { 'content-type': 'application/json' } }],
        [
          'con la sesión del administrador y un cuerpo JSON',
          { cookie: esc.cookies.admin, cuerpo: Buffer.from('{}'), headers: { 'content-type': 'application/json' } },
        ],
      ];

      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const [nombre, opciones] of variantes) {
          const inexistente = await pedir('/api/a/academia-a/logo-no-existe', opciones, metodo);
          const respuesta = await pedir(rutaLogoPublico('academia-a'), opciones, metodo);
          expect(respuesta.status, `${metodo} ${nombre}`).toBe(404);
          expect(respuesta.status, `${metodo} ${nombre}`).toBe(inexistente.status);
          expect(respuesta.cuerpo.subarray(0, 8).equals(PNG_FIRMA)).toBe(false);
        }
      }
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
      expect(await estadoDeTodo()).toBe(antes);
    });
  });
});
