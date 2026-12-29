// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cabeceraDe, codigoDeLogo, pedirLogo } from '../../utilidades/escenario-logo';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  pedirQrDelPersonal,
  pngDeQr,
  prepararEscenarioQr,
  quitarQr,
  type QrSembrado,
  RUTA_QR_PERSONAL,
  sembrarQr,
} from '../../utilidades/escenario-qr-yape';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 6.5 (crítico, D-23): `GET /api/qr-yape` con `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria; entrenador y alumno 403, sin sesión 401) responde los bytes del PNG de la academia de la sesión, o 404 `NO_ENCONTRADO`, con `Content-Type: image/png`, `no-store`,
// `nosniff`, `Cross-Origin-Resource-Policy: same-origin` y `Content-Disposition: inline; filename="qr-yape.png"`. Ni la consulta ni las cabeceras cambian la academia.
// Lectura estricta elegida: un archivo que el almacén no puede leer es 404 `NO_ENCONTRADO`, como en el logo (022, criterio 19).

describe('criterio 6.5: la imagen del QR para el personal', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;
  let deA: QrSembrado;
  let deB: QrSembrado;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    deA = await sembrarQr(ctx.raiz, esc.e.A.id, { png: await pngDeQr('qr-de-A') });
    deB = await sembrarQr(ctx.raiz, esc.e.B.id, { png: await pngDeQr('qr-de-B', 320) });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each(['admin', 'secretaria'] as const)(
    'criterio 6.5: %s recibe los bytes exactos del PNG de su academia con sus cabeceras, sin escribir',
    async (rol) => {
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const respuesta = await pedirQrDelPersonal(ctx, esc.cookies[rol]);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(respuesta.cuerpo.equals(deA.png)).toBe(true);
      expect(cabeceraDe(respuesta, 'content-type')).toBe('image/png');
      expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
      expect(cabeceraDe(respuesta, 'x-content-type-options')).toBe('nosniff');
      expect(cabeceraDe(respuesta, 'cross-origin-resource-policy')).toBe('same-origin');
      expect(cabeceraDe(respuesta, 'content-disposition')).toBe('inline; filename="qr-yape.png"');
      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    },
  );

  it.each(['entrenador', 'alumno'] as const)('criterio 6.5: %s recibe 403 SIN_PERMISO sin la imagen', async (rol) => {
    const respuesta = await pedirQrDelPersonal(ctx, esc.cookies[rol]);

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(403);
    expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
    expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
  });

  it('criterio 6.5: sin sesión o con la del Superadmin, 401', async () => {
    for (const cookie of [undefined, 'aq_sesion=no-es-un-token', esc.cookies.superadmin]) {
      const respuesta = await pedirQrDelPersonal(ctx, cookie);

      expect(respuesta.status).toBe(401);
      expect(codigoDeLogo(respuesta)).toBe('NO_AUTENTICADO');
    }
    expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
  });

  it('criterio 6.5: con el cambio de clave pendiente o la academia suspendida, 403; un usuario desactivado, 401', async () => {
    await actualizarUsuario(esc.e.A.id, esc.e.secretariaA.id, { debe_cambiar_clave: true });
    const pendiente = await pedirQrDelPersonal(ctx, esc.cookies.secretaria);
    expect([pendiente.status, codigoDeLogo(pendiente)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);

    await actualizarUsuario(esc.e.A.id, esc.e.adminA.id, { estado: 'INACTIVO', version_token: 1 });
    expect((await pedirQrDelPersonal(ctx, esc.cookies.admin)).status).toBe(401);

    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
    const suspendida = await pedirQrDelPersonal(ctx, esc.cookies.admin2);
    expect([suspendida.status, codigoDeLogo(suspendida)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
  });

  it('criterio 6.5 y D-23: ni la consulta ni las cabeceras cambian la academia: A recibe siempre el de A', async () => {
    const respuesta = await pedirLogo(
      ctx,
      'GET',
      `${RUTA_QR_PERSONAL}?academiaId=${esc.e.B.id}&nombreCorto=academia-b&clave=${deB.clave}`,
      {
        cookie: esc.cookies.secretaria,
        headers: { 'x-academia-id': esc.e.B.id, 'x-nombre-corto': 'academia-b' },
      },
    );

    expect(respuesta.status).toBe(200);
    expect(respuesta.cuerpo.equals(deA.png)).toBe(true);
    expect((await pedirQrDelPersonal(ctx, esc.cookies.secretariaB)).cuerpo.equals(deB.png)).toBe(true);
  });

  it('criterio 6.5: sin QR (quitado), 404 NO_ENCONTRADO aunque B tenga el suyo', async () => {
    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);

    const respuesta = await pedirQrDelPersonal(ctx, esc.cookies.secretaria);

    expect(respuesta.status).toBe(404);
    expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
  });

  it('criterio 6.5: con el archivo ilegible, 404 NO_ENCONTRADO sin la clave ni la ruta', async () => {
    ctx.almacenDeLogo.fallarLeer = true;

    const respuesta = await pedirQrDelPersonal(ctx, esc.cookies.secretaria);

    expect(respuesta.status).toBe(404);
    expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
    expect(respuesta.texto).not.toContain('academias/');
    expect(respuesta.texto).not.toContain(deA.clave);
  });
});
