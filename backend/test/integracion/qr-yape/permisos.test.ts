// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cabeceraDe, codigoDeLogo, pedirLogo, pngNegro } from '../../utilidades/escenario-logo';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  instantaneaDeQr,
  leerFilaQr,
  leerQrDeConfiguracion,
  prepararEscenarioQr,
  quitarQr,
  RUTA_QR_CONFIGURACION,
  sembrarQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterios 6.2 y 6.4 (críticos, matriz 2.1, D-23, D-29), como los criterios 4, 12 y 13 de 022: `PUT`, `DELETE` y `GET /api/configuracion/qr-yape` solo los atiende el administrador de una academia `ACTIVA` (`CONFIGURAR_ACADEMIA`). Secretaria, entrenador y alumno: 403 `SIN_PERMISO`; sin sesión, cookie
// inválida o solo la del Superadmin: 401; cambio de contraseña pendiente: 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; academia suspendida: 403 `ACADEMIA_SUSPENDIDA` (antes que lo demás). En los rechazos de `PUT` el cuerpo no se lee y nada se escribe, se guarda ni se audita. La academia sale siempre de la sesión.

const CINCO_MB = 5_242_880;

describe('criterios 6.2 y 6.4: permisos de las rutas del QR en la configuración', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    await sembrarQr(ctx.raiz, esc.e.B.id, { actualizadoPor: esc.e.adminB.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const estado = async () =>
    JSON.stringify({
      filaA: await instantaneaDeQr(esc.e.A.id),
      filaB: await instantaneaDeQr(esc.e.B.id),
      auditoriaA: await leerAuditoriaDeAcademia(esc.e.A.id),
      auditoriaB: await leerAuditoriaDeAcademia(esc.e.B.id),
      archivos: archivosBajo(ctx.raiz),
    });

  const operaciones = {
    PUT: (cookie: string | undefined, extra: { sinLeer?: boolean } = {}) =>
      subirQr(ctx, cookie, pngNegro(200, 200), extra.sinLeer ? { largoDeclarado: CINCO_MB, plazoMs: 5000 } : {}),
    DELETE: (cookie: string | undefined) => quitarQr(ctx, cookie),
    GET: (cookie: string | undefined) => leerQrDeConfiguracion(ctx, cookie),
  };
  const METODOS = ['PUT', 'DELETE', 'GET'] as const;

  it('criterio 6.2: el administrador sube: 200 con { qrYape: { ancho, alto, actualizadoEn } } y no-store', async () => {
    const respuesta = await operaciones.PUT(esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
    expect(Object.keys(respuesta.body ?? {})).toEqual(['qrYape']);
    expect(Object.keys((respuesta.body as { qrYape: object }).qrYape).sort()).toEqual([
      'actualizadoEn',
      'alto',
      'ancho',
    ]);
  });

  it('criterio 6.4: el administrador quita: 204 sin cuerpo y no-store', async () => {
    const respuesta = await operaciones.DELETE(esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(204);
    expect(respuesta.texto).toBe('');
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
  });

  it.each(['secretaria', 'entrenador', 'alumno'] as const)(
    'criterios 6.2 y 6.4: %s recibe 403 SIN_PERMISO en PUT, DELETE y GET y nada cambia',
    async (rol) => {
      const antes = await estado();

      for (const metodo of METODOS) {
        const respuesta = await operaciones[metodo](esc.cookies[rol]);
        expect(respuesta.status, `${metodo}: ${respuesta.texto}`).toBe(403);
        expect(codigoDeLogo(respuesta), metodo).toBe('SIN_PERMISO');
        expect(respuesta.texto, metodo).not.toMatch(/ancho|alto|actualizadoEn|qrYape/);
      }

      expect(await estado()).toBe(antes);
    },
  );

  it('criterios 6.2 y 6.4: sin sesión, con una cookie inválida o con la del Superadmin, 401 NO_AUTENTICADO y nada cambia', async () => {
    const antes = await estado();

    for (const cookie of [undefined, 'aq_sesion=no-es-un-token', esc.cookies.superadmin]) {
      for (const metodo of METODOS) {
        const respuesta = await operaciones[metodo](cookie);
        expect(respuesta.status, `${metodo}: ${respuesta.texto}`).toBe(401);
        expect(codigoDeLogo(respuesta), metodo).toBe('NO_AUTENTICADO');
      }
    }

    expect(await estado()).toBe(antes);
  });

  it('criterio 6.2: PUT rechazado no lee el cuerpo (5 MB declarados y sin enviar): sin sesión, secretaria y Superadmin', async () => {
    for (const [cookie, estadoEsperado] of [
      [undefined, 401],
      [esc.cookies.superadmin, 401],
      [esc.cookies.secretaria, 403],
      [esc.cookies.alumno, 403],
    ] as const) {
      const respuesta = await operaciones.PUT(cookie, { sinLeer: true });
      expect(respuesta.status).toBe(estadoEsperado);
    }
  });

  it('criterios 6.2 y 6.4: con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO y nada cambia', async () => {
    const pendiente = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol: 'ADMIN', debeCambiarClave: true });
    const cookie = cookieDeUsuario(pendiente, AHORA_PRUEBAS);
    const antes = await estado();

    for (const metodo of METODOS) {
      const respuesta = await operaciones[metodo](cookie);
      expect(respuesta.status, metodo).toBe(403);
      expect(codigoDeLogo(respuesta), metodo).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
    }
    expect((await operaciones.PUT(cookie, { sinLeer: true })).status).toBe(403);

    expect(await estado()).toBe(antes);
  });

  it('criterios 6.2 y 6.4: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA (antes que el permiso); B sigue', async () => {
    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
    const antes = await estado();

    for (const cookie of [esc.cookies.admin, esc.cookies.secretaria]) {
      for (const metodo of METODOS) {
        const respuesta = await operaciones[metodo](cookie);
        expect(respuesta.status, metodo).toBe(403);
        expect(codigoDeLogo(respuesta), metodo).toBe('ACADEMIA_SUSPENDIDA');
      }
    }
    expect((await operaciones.PUT(esc.cookies.admin, { sinLeer: true })).status).toBe(403);
    expect(await estado()).toBe(antes);
    expect((await operaciones.GET(esc.cookies.adminB)).status).toBe(200);
  });

  it('criterios 6.2 y 6.4: un administrador que pasa a secretaria pierde el permiso; desactivado, 401', async () => {
    await actualizarUsuario(esc.e.A.id, esc.e.adminA.id, { rol: 'SECRETARIA' });
    const antes = await estado();
    for (const metodo of METODOS) {
      expect((await operaciones[metodo](esc.cookies.admin)).status, metodo).toBe(403);
    }
    await actualizarUsuario(esc.e.A.id, esc.e.adminA.id, { rol: 'ADMIN', estado: 'INACTIVO', version_token: 1 });
    for (const metodo of METODOS) {
      expect((await operaciones[metodo](esc.cookies.admin)).status, metodo).toBe(401);
    }
    expect(await estado()).toBe(antes);
  });

  describe('la academia sale siempre de la sesión (D-23)', () => {
    const trampas = () => ({
      ruta: `${RUTA_QR_CONFIGURACION}?academiaId=${esc.e.B.id}&nombreCorto=${esc.e.B.nombreCorto}`,
      headers: { 'x-academia-id': esc.e.B.id, 'x-nombre-corto': esc.e.B.nombreCorto },
    });

    it('criterio 6.2: PUT con las trampas de B escribe solo el QR de A', async () => {
      const filaB = await instantaneaDeQr(esc.e.B.id);
      const { ruta, headers } = trampas();

      const respuesta = await subirQr(ctx, esc.cookies.admin, pngNegro(200, 200), { headers }, ruta);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await instantaneaDeQr(esc.e.B.id)).toBe(filaB);
      expect(await leerFilaQr(esc.e.A.id)).toMatchObject({ ancho: 200, alto: 200 });
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });

    it('criterio 6.4: DELETE con las trampas de B quita solo el de A, y GET muestra solo el propio', async () => {
      const filaB = await instantaneaDeQr(esc.e.B.id);
      const archivosB = archivosBajo(ctx.raiz).filter((archivo) => archivo.includes(esc.e.B.id));
      await subirQr(ctx, esc.cookies.adminB, pngNegro(333, 333));
      const filaBNueva = await instantaneaDeQr(esc.e.B.id);
      const { ruta, headers } = trampas();

      const lectura = await pedirLogo(ctx, 'GET', ruta, { cookie: esc.cookies.admin, headers });
      expect(lectura.status, lectura.texto).toBe(200);
      expect(lectura.body).toMatchObject({ qrYape: { ancho: 400, alto: 400 } });

      const quitado = await pedirLogo(ctx, 'DELETE', ruta, { cookie: esc.cookies.admin, headers });

      expect(quitado.status).toBe(204);
      expect((await leerFilaQr(esc.e.A.id))?.clave).toBeNull();
      expect(await instantaneaDeQr(esc.e.B.id)).toBe(filaBNueva);
      expect(filaBNueva).not.toBe(filaB);
      expect(archivosB).toHaveLength(1);
      expect(archivosBajo(ctx.raiz).filter((archivo) => archivo.includes(esc.e.B.id))).toHaveLength(1);
    });
  });

  it('criterio 6.4 y D-29: ninguna ruta de plataforma ve ni cambia el QR de una academia', async () => {
    const antes = await estado();

    for (const ruta of [`/api/plataforma/academias/${esc.e.A.id}/qr-yape`, '/api/plataforma/qr-yape']) {
      for (const metodo of ['GET', 'PUT', 'DELETE']) {
        const respuesta = await pedirLogo(ctx, metodo, ruta, { cookie: esc.cookies.superadmin });
        expect(respuesta.status, `${metodo} ${ruta}`).toBeGreaterThanOrEqual(400);
      }
    }

    expect(await estado()).toBe(antes);
  });
});
