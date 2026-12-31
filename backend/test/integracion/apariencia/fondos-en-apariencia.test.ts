// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pedir, type Respuesta, sembrarColores } from '../../utilidades/escenario-apariencia';
import {
  crearAppFondos,
  type EscenarioFondos,
  prepararFondos,
  quitarFondo,
  sembrarFondo,
  subirFondo,
  leerFondo,
} from '../../utilidades/escenario-fondos';
import type { AppLogo } from '../../utilidades/escenario-logo';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  cookieDeUsuario,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 34 (crítico): `apariencia.fondos` de `GET /api/a/{nombreCorto}` trae `{ escritorio?, celular? }` con la versión de cada imagen que existe (texto), y no aparece si no hay ninguna. No trae la clave, el tamaño ni la fecha. La sesión no lo trae
// (criterio 11: solo los colores). Criterio 10: sin nada elegido la respuesta es exactamente la de hoy, y una academia suspendida responde sin apariencia.

const DE_HOY = { nombreCorto: 'academia-a', nombre: 'Academia A', telefono: null };

describe('criterio 34: qué imágenes hay', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos();
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
    await sembrarFondo(ctx.raiz, esc.e.B.id, 'escritorio');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const publica = async (nombre = 'academia-a'): Promise<Respuesta> => {
    const respuesta = await pedir(ctx, 'get', `/api/a/${nombre}`);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta;
  };

  it('sin imágenes ni colores, la respuesta es exactamente la de hoy', async () => {
    expect((await publica()).body).toEqual(DE_HOY);
  });

  it.each(['escritorio', 'celular'] as const)('con solo %s, fondos trae solo su versión', async (forma) => {
    const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, forma);

    const respuesta = await publica();

    expect(respuesta.body).toEqual({ ...DE_HOY, apariencia: { fondos: { [forma]: fondo.version } } });
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('con las dos y los colores, todo junto, sin clave, tamaño, fecha ni id', async () => {
    const escritorio = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    const celular = await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular');
    await sembrarColores(esc.e.A.id, '#222222', null);

    const respuesta = await publica();

    expect(respuesta.body).toEqual({
      ...DE_HOY,
      apariencia: { colorBotones: '#222222', fondos: { escritorio: escritorio.version, celular: celular.version } },
    });
    for (const secreto of [
      esc.e.A.id,
      'academias/',
      escritorio.clave,
      '.jpg',
      'ancho',
      'alto',
      'bytes',
      'actualizado',
    ]) {
      expect(respuesta.texto, secreto).not.toContain(secreto);
    }
  });

  it('cada academia recibe solo lo suyo', async () => {
    const deA = await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular');
    const deB = (await leerFondo(esc.e.B.id, 'escritorio'))?.version;

    const a = await publica('academia-a');
    const b = await publica('academia-b');

    expect(a.body['apariencia']).toEqual({ fondos: { celular: deA.version } });
    expect(b.body['apariencia']).toEqual({ fondos: { escritorio: deB } });
    expect(a.texto).not.toContain(deB as string);
  });

  it('lo que se sube se ve en la siguiente petición; al quitar las dos vuelve a ser como hoy', async () => {
    await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio');
    await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'celular');
    const escritorio = (await leerFondo(esc.e.A.id, 'escritorio'))?.version;
    const celular = (await leerFondo(esc.e.A.id, 'celular'))?.version;
    expect((await publica()).body['apariencia']).toEqual({ fondos: { escritorio, celular } });

    await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio');
    expect((await publica()).body['apariencia']).toEqual({ fondos: { celular } });
    await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'celular');

    expect((await publica()).body).toEqual(DE_HOY);
  });

  it('con colores y las imágenes quitadas, apariencia no tiene la clave fondos', async () => {
    await sembrarColores(esc.e.A.id, '#222222', '#333333');
    await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    await quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio');

    const respuesta = await publica();

    expect(respuesta.body['apariencia']).toEqual({ colorBotones: '#222222', colorEncabezados: '#333333' });
  });

  it('una academia suspendida responde 403 sin la versión', async () => {
    const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

    const respuesta = await pedir(ctx, 'get', '/api/a/academia-a');

    expect(respuesta.status).toBe(403);
    expect(respuesta.texto).not.toMatch(/apariencia|fondos/);
    expect(respuesta.texto).not.toContain(fondo.version);
  });

  describe('la sesión no trae los fondos', () => {
    const sesiones = async (usuario: UsuarioDePrueba): Promise<Respuesta[]> => {
      const ingreso = await pedir(ctx, 'post', '/api/a/academia-a/sesion', {
        cuerpo: { usuario: usuario.dni, clave: CLAVE_COMUN },
      });
      const cookie = cookieDeUsuario(usuario, AHORA_PRUEBAS);
      const actual = await pedir(ctx, 'get', '/api/sesion', { cookie });
      const cambio = await pedir(ctx, 'post', '/api/sesion/clave', {
        cookie,
        cuerpo: { claveActual: CLAVE_COMUN, claveNueva: 'Otra-Clave-2026' },
      });
      return [ingreso, actual, cambio];
    };
    const aparienciaDeSesion = (respuesta: Respuesta) =>
      (respuesta.body['usuario'] as { academia: Record<string, unknown> }).academia['apariencia'];

    it.each(['adminA', 'alumnoA'] as const)(
      '%s, con solo fondos: sin apariencia en las tres respuestas',
      async (rol) => {
        const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

        for (const respuesta of await sesiones(esc.e[rol])) {
          expect(respuesta.status, respuesta.texto).toBe(200);
          expect(respuesta.texto).not.toMatch(/apariencia|fondos/);
          expect(respuesta.texto).not.toContain(fondo.version);
        }
      },
    );

    it('con colores y fondos: la sesión trae solo los colores', async () => {
      const fondo = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      await sembrarColores(esc.e.A.id, '#222222', null);

      for (const respuesta of await sesiones(esc.e.secretariaA)) {
        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(aparienciaDeSesion(respuesta)).toEqual({ colorBotones: '#222222' });
        expect(respuesta.texto).not.toContain(fondo.version);
      }
    });
  });
});
