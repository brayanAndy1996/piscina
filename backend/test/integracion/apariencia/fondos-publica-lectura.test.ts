// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { grabarSentencias, instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  crearAppFondos,
  type EscenarioFondos,
  jpegSolido,
  pedirFondo,
  prepararFondos,
  rutaFondoPublico,
  sembrarFondo,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, codigoDeLogo, escribirArchivoDeClave, pedirLogo } from '../../utilidades/escenario-logo';
import { archivosBajo, lineasJson, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 33 (crítico): la dirección pública no escribe, no audita y no deja una línea por petición en el registro técnico; si el archivo no se puede leer, 404 `NO_ENCONTRADO` y un `warn` con la academia y el tipo del error, sin la clave ni la ruta.

const NIVEL_WARN = 40;
const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

describe('criterio 33: la dirección pública de los fondos es de solo lectura', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (nombre = 'academia-a', opciones = {}, metodo = 'GET', forma = 'escritorio') =>
    pedirFondo(ctx, nombre, forma, opciones, metodo);
  const conAviso = () =>
    lineasJson(lineas).filter(
      (linea) =>
        linea['level'] === NIVEL_WARN && linea['error'] !== undefined && JSON.stringify(linea).includes(esc.e.A.id),
    );

  it.each([
    ['200', 'GET', true, false, false, 200],
    ['304', 'GET', true, true, false, 304],
    ['HEAD', 'HEAD', true, false, false, 200],
    ['404 sin imagen', 'GET', false, false, false, 404],
    ['403 suspendida', 'GET', true, false, true, 403],
  ])(
    '%s: no escribe ninguna sentencia, ni audita, ni cambia tablas ni archivos',
    async (_nombre, metodo, conImagen, conEtag, suspendida, estado) => {
      const fondo = conImagen ? await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio') : null;
      if (suspendida) await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      const auditoria = await leerAuditoriaDeAcademia(esc.e.A.id);
      const archivos = archivosBajo(ctx.raiz);
      const headers = conEtag ? { 'if-none-match': `"${fondo?.version}"` } : {};

      const { resultado, sentencias } = await grabarSentencias(() => pedir('academia-a', { headers }, metodo));

      expect(resultado.status).toBe(estado);
      expect(sentencias.filter((sentencia) => ESCRITURAS.test(sentencia))).toEqual([]);
      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(tablas);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toEqual(auditoria);
      expect(archivosBajo(ctx.raiz)).toEqual(archivos);
    },
  );

  it('no deja una línea por petición en el registro técnico (otra dirección pública sí deja la suya)', async () => {
    const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

    await pedir();
    await pedir('academia-a', { headers: { 'if-none-match': `"${fondo.version}"` } });
    await pedir('academia-a', {}, 'HEAD');
    await pedir('academia-a', {}, 'GET', 'celular');
    await pedir('academia-b');
    await pedir('no-existe');
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    await pedir('academia-b');
    await pedirLogo(ctx, 'GET', `${rutaFondoPublico('academia-a', 'escritorio')}?v=1`);
    const { port } = ctx.app.getHttpServer().address() as { port: number };
    await fetch(`http://127.0.0.1:${port}/api/a/academia-a`);
    await esperarHasta(() => lineas.some((linea) => linea.includes('"/api/a/academia-a"')));

    expect(lineas.filter((linea) => /\/fondo\b/i.test(linea))).toEqual([]);
  });

  it.each([
    ['el archivo no existe', true],
    ['el almacén falla al leer', false],
  ])(
    '%s: 404 NO_ENCONTRADO y un warn con la academia y el tipo del error, sin clave ni ruta',
    async (_nombre, sinArchivo) => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { sinArchivo });
      ctx.almacenDeLogo.fallarLeer = !sinArchivo;

      const respuesta = await pedir();
      await esperarHasta(() => conAviso().length >= 1);

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(String(respuesta.headers['content-type'])).toMatch(/application\/json/);
      expect(conAviso()).toHaveLength(1);
      expect(Object.keys(conAviso()[0]?.['error'] as object)).toEqual(['tipo']);
      for (const secreto of [fondo.clave, fondo.version, 'academias/', ctx.raiz, TEXTO_DE_RUTA_EN_EL_ERROR]) {
        expect(respuesta.texto, secreto).not.toContain(secreto);
        for (const linea of lineas) expect(linea, secreto).not.toContain(secreto);
      }
    },
  );

  it('HEAD con el archivo ilegible: 404 sin cuerpo; cuando el archivo vuelve, 200', async () => {
    const jpeg = await jpegSolido(200, 120);
    const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio', { jpeg, sinArchivo: true });

    const cabeza = await pedir('academia-a', {}, 'HEAD');
    expect(cabeza.status).toBe(404);
    expect(cabeza.cuerpo.length).toBe(0);

    escribirArchivoDeClave(ctx.raiz, fondo.clave, jpeg);
    const despues = await pedir();
    expect(despues.status).toBe(200);
    expect(despues.cuerpo.equals(jpeg)).toBe(true);
  });
});
