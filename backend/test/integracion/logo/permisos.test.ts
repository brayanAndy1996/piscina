// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  cabeceraDe,
  codigoDeLogo,
  crearAppLogo,
  type AppLogo,
  type EscenarioLogo,
  instantaneaDeLogo,
  leerFilaLogo,
  leerLogoDeConfiguracion,
  pedirLogo,
  prepararEscenarioLogo,
  RUTA_LOGO_CONFIGURACION,
  sembrarLogo,
  subirLogo,
  TAMANO_MAXIMO,
  archivosDeAcademia,
  pngNegro,
  pngSolido,
} from '../../utilidades/escenario-logo';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterios 4, 12 y 13 (críticos, matriz 2.1, D-23, D-29): `PUT`, `DELETE` y `GET /api/configuracion/logo` solo los atiende el administrador de una academia `ACTIVA` (permiso `CONFIGURAR_ACADEMIA`). La secretaria, el entrenador y el alumno reciben 403 `SIN_PERMISO`; sin
// sesión, con una cookie inválida o con solo la cookie del Superadmin, 401 `NO_AUTENTICADO`; con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, 403 `ACADEMIA_SUSPENDIDA` (se comprueba antes que el cambio pendiente y
// que el permiso). En todos los rechazos de `PUT` el cuerpo no se lee (se declara un `Content-Length` de 5 MB sin enviarlo y la API responde igual) y no se escribe la fila, ni se guarda ningún archivo, ni se audita. La academia sale siempre de la sesión: `?academiaId=`,
// `?nombreCorto=` y las cabeceras `X-Academia-Id` o `X-Nombre-Corto` no cambian a qué academia se lee o se escribe; el administrador de A nunca cambia ni ve el logo de B. Todas las respuestas llevan `Cache-Control: no-store`.
// Lecturas estrictas elegidas: «no escribe nada» es que la fila de `logos_academia` de A y de B, la auditoría de las dos academias y los archivos del almacén no cambian; `HEAD` sobre `/api/configuracion/logo` responde el mismo estado que `HEAD /api/configuracion` para cada
// caso (con la sesión del administrador, con la de una secretaria y sin sesión), sin cuerpo y sin escribir nada.

describe('criterios 4, 12 y 13: permisos de las tres rutas del logo en la configuración', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;

  beforeAll(async () => {
    ctx = await crearAppLogo();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
    // Un logo vigente en A (con 111 × 77) y otro en B (con 222 × 88): «no escribe ni muestra nada ajeno» tiene que poder verse.
    await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(111, 77), actualizadoPor: esc.e.adminA.id });
    await sembrarLogo(ctx.raiz, esc.e.B.id, { png: await pngSolido(222, 88), actualizadoPor: esc.e.adminB.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function estado() {
    return JSON.stringify({
      filaA: await instantaneaDeLogo(esc.e.A.id),
      filaB: await instantaneaDeLogo(esc.e.B.id),
      auditoriaA: await leerAuditoriaDeAcademia(esc.e.A.id),
      auditoriaB: await leerAuditoriaDeAcademia(esc.e.B.id),
      archivos: archivosBajo(ctx.raiz),
    });
  }

  type Cookies = EscenarioLogo['cookies'];
  const operaciones = {
    PUT: (
      cookie: string | undefined,
      extra: { sinLeer?: boolean; ruta?: string; headers?: Record<string, string> } = {},
    ) =>
      subirLogo(
        ctx,
        cookie,
        pngNegro(200, 200),
        {
          ...(extra.sinLeer ? { largoDeclarado: TAMANO_MAXIMO, plazoMs: 5000 } : {}),
          ...(extra.headers ? { headers: extra.headers } : {}),
        },
        extra.ruta,
      ),
    DELETE: (cookie: string | undefined, extra: { ruta?: string; headers?: Record<string, string> } = {}) =>
      pedirLogo(ctx, 'DELETE', extra.ruta ?? RUTA_LOGO_CONFIGURACION, { cookie, headers: extra.headers }),
    GET: (cookie: string | undefined, extra: { ruta?: string; headers?: Record<string, string> } = {}) =>
      pedirLogo(ctx, 'GET', extra.ruta ?? RUTA_LOGO_CONFIGURACION, { cookie, headers: extra.headers }),
  };
  const METODOS = ['PUT', 'DELETE', 'GET'] as const;
  const noStore = (respuesta: Parameters<typeof cabeceraDe>[0]) => cabeceraDe(respuesta, 'cache-control');

  describe('el administrador de A', () => {
    it('criterio 4: PUT responde 200 con { logo: { ancho, alto, actualizadoEn } } y Cache-Control: no-store', async () => {
      const respuesta = await operaciones.PUT(esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(noStore(respuesta)).toBe('no-store');
      expect(Object.keys((respuesta.body as { logo: object }).logo).sort()).toEqual(['actualizadoEn', 'alto', 'ancho']);
    });

    it('criterio 12: DELETE responde 204 sin cuerpo y con Cache-Control: no-store', async () => {
      const respuesta = await operaciones.DELETE(esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect(noStore(respuesta)).toBe('no-store');
      expect(respuesta.texto).toBe('');
    });

    it('criterio 13: GET responde 200 con el logo de A y Cache-Control: no-store; no escribe ni audita', async () => {
      const antes = await estado();

      const respuesta = await operaciones.GET(esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(noStore(respuesta)).toBe('no-store');
      expect(respuesta.body).toMatchObject({ logo: { ancho: 111, alto: 77 } });
      expect(await estado()).toBe(antes);
    });
  });

  describe.each(['secretaria', 'entrenador', 'alumno'] as const)('la %s de A', (rol) => {
    it.each(METODOS)(
      'criterio 4, 12 y 13: %s responde 403 SIN_PERMISO sin cuerpo con datos y no cambia nada',
      async (metodo) => {
        const antes = await estado();

        const respuesta = await operaciones[metodo](esc.cookies[rol as keyof Cookies]);

        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
        expect(noStore(respuesta)).toBe('no-store');
        expect(respuesta.texto).not.toMatch(/ancho|alto|actualizadoEn|"logo"/);
        expect(await estado()).toBe(antes);
      },
    );

    it('criterio 4: PUT con un cuerpo de 5 MB declarado y sin enviar responde 403 sin esperar el cuerpo (no se lee)', async () => {
      const respuesta = await operaciones.PUT(esc.cookies[rol as keyof Cookies], { sinLeer: true });

      expect(respuesta.status).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
    });
  });

  describe('sin sesión', () => {
    it.each(METODOS)(
      'criterio 4, 12 y 13: %s sin cookie responde 401 NO_AUTENTICADO y no cambia nada',
      async (metodo) => {
        const antes = await estado();

        const respuesta = await operaciones[metodo](undefined);

        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
        expect(await estado()).toBe(antes);
      },
    );

    it('criterio 4: PUT sin sesión con un cuerpo de 5 MB declarado y sin enviar responde 401 sin leer el cuerpo', async () => {
      const respuesta = await operaciones.PUT(undefined, { sinLeer: true });

      expect(respuesta.status).toBe(401);
      expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
    });

    it.each(METODOS)(
      'criterio 4, 12 y 13: %s con una cookie con un token inválido responde 401 NO_AUTENTICADO',
      async (metodo) => {
        const respuesta = await operaciones[metodo]('aq_sesion=no-es-un-token');

        expect(respuesta.status).toBe(401);
        expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
      },
    );

    it.each(METODOS)(
      'criterio 4, 12, 13 y D-29: %s con solo la cookie del Superadmin responde 401 NO_AUTENTICADO y no cambia nada',
      async (metodo) => {
        const antes = await estado();

        const respuesta = await operaciones[metodo](esc.cookies.superadmin);

        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
        expect(await estado()).toBe(antes);
      },
    );

    it('criterio 4: PUT con la cookie del Superadmin y un cuerpo de 5 MB declarado y sin enviar responde 401 sin leer el cuerpo', async () => {
      const respuesta = await operaciones.PUT(esc.cookies.superadmin, { sinLeer: true });

      expect(respuesta.status).toBe(401);
    });

    it('criterio 4 y D-29: ninguna ruta de plataforma toca el logo de una academia', async () => {
      for (const ruta of [
        `/api/plataforma/academias/${esc.e.A.id}/logo`,
        '/api/plataforma/logo',
        `/api/plataforma/academias/${esc.e.A.id}`,
      ]) {
        for (const metodo of ['GET', 'PUT', 'DELETE']) {
          const respuesta = await pedirLogo(ctx, metodo, ruta, { cookie: esc.cookies.superadmin });
          expect(respuesta.texto, `${metodo} ${ruta}`).not.toMatch(/"logo"|logo-/);
        }
      }
      expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 111, alto: 77 });
    });
  });

  describe('cambio de contraseña pendiente', () => {
    it.each(METODOS)(
      'criterio 4, 12 y 13: un administrador con el cambio pendiente recibe 403 CAMBIO_DE_CLAVE_OBLIGATORIO en %s y no cambia nada',
      async (metodo) => {
        const pendiente = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol: 'ADMIN', debeCambiarClave: true });
        const cookie = cookieDeUsuario(pendiente, AHORA_PRUEBAS);
        const antes = await estado();

        const respuesta = await operaciones[metodo](cookie);

        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
        expect(await estado()).toBe(antes);
      },
    );

    it('criterio 4: PUT con el cambio pendiente y un cuerpo de 5 MB declarado y sin enviar responde 403 sin leer el cuerpo', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol: 'ADMIN', debeCambiarClave: true });

      const respuesta = await operaciones.PUT(cookieDeUsuario(pendiente, AHORA_PRUEBAS), { sinLeer: true });

      expect(respuesta.status).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
    });

    it('criterio 4: el cambio pendiente se comprueba antes que el permiso: una secretaria con el cambio pendiente recibe CAMBIO_DE_CLAVE_OBLIGATORIO, no SIN_PERMISO', async () => {
      await actualizarUsuario(esc.e.A.id, esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const metodo of METODOS) {
        const respuesta = await operaciones[metodo](esc.cookies.secretaria);
        expect(respuesta.status, metodo).toBe(403);
        expect(codigoDeLogo(respuesta), metodo).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
      }
    });
  });

  describe('academia suspendida', () => {
    it.each(METODOS)(
      'criterio 4, 12 y 13: con A suspendida, %s responde 403 ACADEMIA_SUSPENDIDA a su administrador y no cambia nada',
      async (metodo) => {
        await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
        const antes = await estado();

        const respuesta = await operaciones[metodo](esc.cookies.admin);

        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
        expect(await estado()).toBe(antes);
      },
    );

    it('criterio 4: PUT con A suspendida y un cuerpo de 5 MB declarado y sin enviar responde 403 ACADEMIA_SUSPENDIDA sin leer el cuerpo', async () => {
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

      const respuesta = await operaciones.PUT(esc.cookies.admin, { sinLeer: true });

      expect(respuesta.status).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
    });

    it('criterio 4: la academia suspendida se comprueba antes que el cambio pendiente y que el permiso; B sigue sirviendo', async () => {
      await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
      await actualizarUsuario(esc.e.A.id, esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const cookie of [esc.cookies.secretaria, esc.cookies.alumno]) {
        for (const metodo of METODOS) {
          const respuesta = await operaciones[metodo](cookie);
          expect(respuesta.status, metodo).toBe(403);
          expect(codigoDeLogo(respuesta), metodo).toBe('ACADEMIA_SUSPENDIDA');
        }
      }
      expect((await operaciones.GET(esc.cookies.adminB)).status).toBe(200);
      expect((await operaciones.PUT(esc.cookies.adminB)).status).toBe(200);
    });
  });

  describe('el permiso se lee de la base en cada petición', () => {
    it.each(METODOS)(
      'criterio 4, 12 y 13: un administrador que pasa a secretaria pierde el permiso al instante en %s',
      async (metodo) => {
        expect((await operaciones.GET(esc.cookies.admin)).status).toBe(200);
        await actualizarUsuario(esc.e.A.id, esc.e.adminA.id, { rol: 'SECRETARIA' });

        const respuesta = await operaciones[metodo](esc.cookies.admin);

        expect(respuesta.status).toBe(403);
        expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
      },
    );

    it.each(METODOS)(
      'criterio 4, 12 y 13: un administrador desactivado responde 401 en %s y no cambia nada',
      async (metodo) => {
        await actualizarUsuario(esc.e.A.id, esc.e.adminA.id, { estado: 'INACTIVO', version_token: 1 });
        const antes = await estado();

        const respuesta = await operaciones[metodo](esc.cookies.admin);

        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
        expect(await estado()).toBe(antes);
      },
    );
  });

  describe('la academia sale siempre de la sesión (D-23)', () => {
    const trampas = (e: EscenarioLogo['e']): { ruta: string; headers: Record<string, string> }[] => [
      { ruta: `${RUTA_LOGO_CONFIGURACION}?academiaId=${e.B.id}`, headers: {} },
      { ruta: `${RUTA_LOGO_CONFIGURACION}?nombreCorto=${e.B.nombreCorto}&academia_id=${e.B.id}`, headers: {} },
      { ruta: RUTA_LOGO_CONFIGURACION, headers: { 'x-academia-id': e.B.id, 'x-nombre-corto': e.B.nombreCorto } },
      {
        ruta: `${RUTA_LOGO_CONFIGURACION}?academiaId=${e.B.id}&clave=academias/${e.B.id}/logo/x.png`,
        headers: { 'x-academia-id': e.B.id, referer: `http://localhost/a/${e.B.nombreCorto}/ingresar` },
      },
    ];

    it('criterio 13: GET con la sesión de A y las trampas de B responde siempre el logo de A (111 × 77), nunca el de B (222 × 88)', async () => {
      for (const { ruta, headers } of trampas(esc.e)) {
        const respuesta = await operaciones.GET(esc.cookies.admin, { ruta, headers });

        expect(respuesta.status, ruta).toBe(200);
        expect(respuesta.body, ruta).toMatchObject({ logo: { ancho: 111, alto: 77 } });
      }
    });

    it('criterio 4: PUT con la sesión de A y las trampas de B escribe solo el logo de A: la fila y la carpeta de B no cambian', async () => {
      const filaB = await instantaneaDeLogo(esc.e.B.id);
      const archivosB = archivosDeAcademia(ctx.raiz, esc.e.B.id);

      for (const { ruta, headers } of trampas(esc.e)) {
        const respuesta = await operaciones.PUT(esc.cookies.admin, { ruta, headers });
        expect(respuesta.status, `${ruta}: ${respuesta.texto}`).toBe(200);
      }

      expect(await instantaneaDeLogo(esc.e.B.id)).toBe(filaB);
      expect(archivosDeAcademia(ctx.raiz, esc.e.B.id)).toEqual(archivosB);
      expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 200, alto: 200 });
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toHaveLength(4);
    });

    it('criterio 12: DELETE con la sesión de A y las trampas de B quita solo el logo de A; el de B sigue', async () => {
      const filaB = await instantaneaDeLogo(esc.e.B.id);
      const archivosB = archivosDeAcademia(ctx.raiz, esc.e.B.id);

      const respuesta = await operaciones.DELETE(esc.cookies.admin, trampas(esc.e)[0]);

      expect(respuesta.status).toBe(204);
      expect((await leerFilaLogo(esc.e.A.id))?.clave).toBeNull();
      expect(await instantaneaDeLogo(esc.e.B.id)).toBe(filaB);
      expect(archivosDeAcademia(ctx.raiz, esc.e.B.id)).toEqual(archivosB);
    });

    it('criterio 4: el administrador de B cambia el logo de B y nunca el de A', async () => {
      const filaA = await instantaneaDeLogo(esc.e.A.id);

      const respuesta = await operaciones.PUT(esc.cookies.adminB, {
        ruta: `${RUTA_LOGO_CONFIGURACION}?academiaId=${esc.e.A.id}`,
        headers: { 'x-academia-id': esc.e.A.id },
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaA);
      expect(await leerFilaLogo(esc.e.B.id)).toMatchObject({ ancho: 200, alto: 200 });
      expect((await leerLogoDeConfiguracion(ctx, esc.cookies.adminB)).body).toMatchObject({
        logo: { ancho: 200, alto: 200 },
      });
    });
  });

  describe('HEAD', () => {
    it('criterio 13: HEAD /api/configuracion/logo responde el mismo estado que HEAD /api/configuracion con cada sesión, sin cuerpo y sin escribir nada', async () => {
      const antes = await estado();

      for (const [nombre, cookie] of [
        ['administrador', esc.cookies.admin],
        ['secretaria', esc.cookies.secretaria],
        ['sin sesión', undefined],
      ] as const) {
        const logo = await pedirLogo(ctx, 'HEAD', RUTA_LOGO_CONFIGURACION, { cookie });
        const configuracion = await pedirLogo(ctx, 'HEAD', '/api/configuracion', { cookie });

        expect(logo.status, nombre).toBe(configuracion.status);
        expect(logo.texto, nombre).toBe('');
      }
      expect(await estado()).toBe(antes);
    });
  });
});
