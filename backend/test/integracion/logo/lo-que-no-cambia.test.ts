// spec: 022-logo-academia (pruebas protegidas)
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fijarFilaConfiguracion, instantaneaDeConfiguracion } from '../../utilidades/configuracion';
import {
  type AppLogo,
  codigoDeLogo,
  crearAppLogo,
  type EscenarioLogo,
  leerLogoDeConfiguracion,
  pedirLogo,
  pngSolido,
  prepararEscenarioLogo,
  rutaLogoPublico,
  sembrarLogo,
} from '../../utilidades/escenario-logo';
import { rutasRegistradas } from '../../utilidades/usuarios';

// Criterio 3 (crítico, DT-2, DT-13), lo que no cambia: `GET /api/a/{nombreCorto}`, `GET /api/mi-academia`, `GET` y `PATCH /api/configuracion` y las rutas de la plataforma responden exactamente lo mismo que hoy, con o sin logo (las pruebas protegidas de 001, 003, 005 y 023 que fijan sus campos no se tocan);
// `PATCH /api/configuracion` con `logo` sigue respondiendo 400; una fila con clave `logo` en `configuraciones` se sigue ignorando y no se usa como logo; `MATRIZ_PERMISOS` no cambia (`CONFIGURAR_ACADEMIA` sigue siendo solo del administrador y no hay un permiso nuevo del logo); el Superadmin no tiene rutas del logo.
// Lecturas estrictas elegidas: «responden lo mismo» es que el cuerpo y el estado de cada respuesta son idénticos antes y después de que la academia tenga logo, y que ninguna de esas respuestas tiene una clave que se llame `logo` ni una dirección del logo; se compara el texto de la respuesta tal cual.

describe('criterio 3: lo que no cambia con el logo', () => {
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

  /** Las respuestas de las rutas que no deben cambiar (estado, cuerpo y cabecera de caché), con la academia de A y la de B. */
  async function respuestas(): Promise<Record<string, unknown>> {
    const resultado: Record<string, unknown> = {};
    // El PATCH va primero y pone siempre el mismo teléfono: la segunda ronda responde lo mismo que la primera.
    const patch = await pedirLogo(ctx, 'PATCH', '/api/configuracion', {
      cookie: esc.cookies.admin,
      headers: { 'content-type': 'application/json' },
      cuerpo: Buffer.from(JSON.stringify({ telefono: '999 111 222' })),
    });
    resultado['configuracion-patch'] = { status: patch.status, texto: patch.texto };
    const pedidos: [string, string, string, string | undefined][] = [
      ['publica-a', 'GET', '/api/a/academia-a', undefined],
      ['publica-b', 'GET', '/api/a/academia-b', undefined],
      ['mi-academia-admin', 'GET', '/api/mi-academia', esc.cookies.admin],
      ['mi-academia-secretaria', 'GET', '/api/mi-academia', esc.cookies.secretaria],
      ['mi-academia-alumno', 'GET', '/api/mi-academia', esc.cookies.alumno],
      ['mi-academia-b', 'GET', '/api/mi-academia', esc.cookies.adminB],
      ['configuracion', 'GET', '/api/configuracion', esc.cookies.admin],
      ['plataforma-academias', 'GET', '/api/plataforma/academias', esc.cookies.superadmin],
    ];
    for (const [nombre, metodo, ruta, cookie] of pedidos) {
      const respuesta = await pedirLogo(ctx, metodo, ruta, { cookie });
      resultado[nombre] = {
        status: respuesta.status,
        texto: respuesta.texto,
        cache: respuesta.headers['cache-control'],
      };
    }
    return resultado;
  }

  it('criterio 3: las respuestas de la identidad pública, de mi-academia, de la configuración (GET y PATCH) y de la plataforma son idénticas con y sin logo, y no traen ninguna clave logo', async () => {
    const sinLogo = await respuestas();
    for (const [nombre, respuesta] of Object.entries(sinLogo)) {
      expect((respuesta as { status: number }).status, `${nombre} sin logo`).toBeLessThan(300);
    }
    await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(300, 200), actualizadoPor: esc.e.adminA.id });
    await sembrarLogo(ctx.raiz, esc.e.B.id, { png: await pngSolido(200, 300), actualizadoPor: esc.e.adminB.id });

    const conLogo = await respuestas();

    expect(conLogo).toEqual(sinLogo);
    for (const [nombre, respuesta] of Object.entries(conLogo)) {
      const texto = (respuesta as { texto: string }).texto;
      expect(texto, `${nombre} trae una clave logo`).not.toMatch(/"logo[a-zA-Z_]*"\s*:/i);
      expect(texto, `${nombre} trae la dirección del logo`).not.toMatch(/\/logo\b/i);
    }
  });

  it('criterio 3: GET /api/a/{nombreCorto} sigue siendo { nombreCorto, nombre, telefono } exactamente, con logo', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

    const respuesta = await pedirLogo(ctx, 'GET', '/api/a/academia-a');

    expect(respuesta.status).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['nombre', 'nombreCorto', 'telefono']);
  });

  it('criterio 3: PATCH /api/configuracion con logo sigue respondiendo 400 SOLICITUD_INVALIDA y no escribe nada', async () => {
    const antes = await instantaneaDeConfiguracion(esc.e.A.id);

    for (const cuerpo of [
      { logo: 'https://ejemplo.invalid/logo.png' },
      { logo: null },
      { logo: { ancho: 100, alto: 100 } },
      { telefono: '999 111 222', logo: 'x' },
    ]) {
      const respuesta = await pedirLogo(ctx, 'PATCH', '/api/configuracion', {
        cookie: esc.cookies.admin,
        headers: { 'content-type': 'application/json' },
        cuerpo: Buffer.from(JSON.stringify(cuerpo)),
      });

      expect(respuesta.status, JSON.stringify(cuerpo)).toBe(400);
      expect(codigoDeLogo(respuesta), JSON.stringify(cuerpo)).toBe('SOLICITUD_INVALIDA');
    }
    expect(await instantaneaDeConfiguracion(esc.e.A.id)).toBe(antes);
  });

  describe('una fila con clave logo en configuraciones se sigue ignorando', () => {
    it('GET /api/configuracion no la devuelve; el logo de la configuración es { logo: null } y la dirección pública responde 404 NO_ENCONTRADO', async () => {
      const sin = await pedirLogo(ctx, 'GET', '/api/configuracion', { cookie: esc.cookies.admin });
      await fijarFilaConfiguracion(esc.e.A.id, 'logo', 'https://ejemplo.invalid/logo.png');
      await fijarFilaConfiguracion(esc.e.A.id, 'logo', { clave: `academias/${esc.e.A.id}/logo/logo-x.png` });

      const configuracion = await pedirLogo(ctx, 'GET', '/api/configuracion', { cookie: esc.cookies.admin });
      const enLaConfiguracion = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);
      const publica = await pedirLogo(ctx, 'GET', rutaLogoPublico('academia-a'));

      expect(configuracion.status).toBe(200);
      expect(configuracion.texto).toBe(sin.texto);
      expect(enLaConfiguracion.body).toEqual({ logo: null });
      expect(publica.status, publica.texto).toBe(404);
      expect(codigoDeLogo(publica)).toBe('NO_ENCONTRADO');
    });

    it('con un logo de verdad, la dirección pública sirve el de logos_academia y no se confunde con la fila de configuraciones', async () => {
      await fijarFilaConfiguracion(esc.e.A.id, 'logo', { clave: `academias/${esc.e.B.id}/logo/logo-x.png` });
      const sembrado = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const publica = await pedirLogo(ctx, 'GET', rutaLogoPublico('academia-a'));

      expect(publica.status, publica.texto).toBe(200);
      expect(publica.cuerpo.equals(sembrado.png)).toBe(true);
    });
  });

  describe('permisos y plataforma', () => {
    it('criterio 3: MATRIZ_PERMISOS no cambia: CONFIGURAR_ACADEMIA es solo del administrador y no hay ningún permiso nuevo del logo', () => {
      expect(MATRIZ_PERMISOS.CONFIGURAR_ACADEMIA).toEqual({ ADMIN: 'TODO' });
      expect(Object.keys(MATRIZ_PERMISOS).filter((permiso) => /LOGO|IDENTIDAD|MARCA/i.test(permiso))).toEqual([]);
    });

    it('criterio 3 y D-29: ninguna ruta de la plataforma menciona el logo', () => {
      const rutas = rutasRegistradas(ctx.app).map(([metodo, ruta]) => `${metodo} ${ruta}`);

      expect(rutas.filter((ruta) => /\/api\/plataforma/.test(ruta) && /logo/i.test(ruta))).toEqual([]);
      expect(rutas).toEqual(
        expect.arrayContaining([
          'DELETE /api/configuracion/logo',
          'GET /api/a/:nombreCorto/logo',
          'GET /api/configuracion/logo',
          'PUT /api/configuracion/logo',
        ]),
      );
    });
  });
});
