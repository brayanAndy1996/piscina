// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  archivosDeLogo,
  type AppLogo,
  cabeceraDe,
  crearAppLogo,
  type EscenarioLogo,
  instantaneaDeLogo,
  leerFilaLogo,
  leerLogoDeConfiguracion,
  pedirLogo,
  pngSolido,
  prepararEscenarioLogo,
  quitarLogo,
  RUTA_LOGO_CONFIGURACION,
  sembrarLogo,
  subirLogo,
} from '../../utilidades/escenario-logo';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';

// Criterio 12 (crítico, PQ-3, PQ-7), quitar: `DELETE /api/configuracion/logo` sin cuerpo (uno que venga se ignora): en una transacción toma el actor vigente y la fila; si tiene logo, deja `clave`, `version`, `ancho`, `alto` y `bytes` en nulo (`actualizado_en` y `actualizado_por` se actualizan) y audita
// (la auditoría está en `auditoria.test.ts`); después de confirmar borra el archivo. Responde 204 sin cuerpo y con `Cache-Control: no-store`. Es idempotente: sin logo (sin fila o con la fila en nulo) responde 204 sin escribir ni auditar.
// Criterio 13 (crítico), leer: `GET /api/configuracion/logo` responde 200 con `{ logo: { ancho, alto, actualizadoEn } }` o `{ logo: null }` sin logo (sin fila o con la fila en nulo), con `Cache-Control: no-store`; no escribe, no audita y no pide ningún archivo al almacén; con la sesión de A nunca responde datos
// de B. (Los permisos y el origen de la academia están en `permisos.test.ts`.)
// Lecturas estrictas elegidas: «no escribe» es que ninguna tabla del negocio de A ni de B cambia (instantánea de todas las tablas antes y después) y que el almacén no cambia; `actualizadoEn` de la lectura es el `actualizado_en` de la fila (con un margen de un segundo por la precisión de la fecha).

describe('criterio 12: quitar el logo', () => {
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

  it('con logo: 204 sin cuerpo y no-store; la fila queda con las cinco columnas del logo en nulo, actualizado_en y actualizado_por puestos al día, y el archivo se borra', async () => {
    const sembrado = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(400, 300) });
    const antes = await leerFilaLogo(esc.e.A.id);
    expect(antes?.actualizado_por).toBeNull();

    const respuesta = await quitarLogo(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(204);
    expect(respuesta.texto).toBe('');
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
    const fila = await leerFilaLogo(esc.e.A.id);
    expect(fila).toMatchObject({
      clave: null,
      version: null,
      ancho: null,
      alto: null,
      bytes: null,
      actualizado_por: esc.e.adminA.id,
    });
    expect(fila?.actualizado_en.getTime()).not.toBe(antes?.actualizado_en.getTime());
    expect(archivosBajo(ctx.raiz)).toEqual([]);
    expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: sembrado.clave }]);
  });

  it('un cuerpo que venga con el DELETE se ignora (un JSON cualquiera: no se interpreta): 204', async () => {
    for (const [tipo, cuerpo] of [
      ['application/json', Buffer.from('{"academiaId":"x","logo":true}')],
      ['application/json', Buffer.from('[]')],
    ] as const) {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const respuesta = await pedirLogo(ctx, 'DELETE', RUTA_LOGO_CONFIGURACION, {
        cookie: esc.cookies.admin,
        headers: { 'content-type': tipo },
        cuerpo,
      });

      expect(respuesta.status, `${tipo}: ${respuesta.texto}`).toBe(204);
      expect((await leerFilaLogo(esc.e.A.id))?.clave).toBeNull();
    }
  });

  it('quita solo el logo de la academia de la sesión: el de B y su archivo siguen', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    const deB = await sembrarLogo(ctx.raiz, esc.e.B.id, { actualizadoPor: esc.e.adminB.id });
    const filaB = await instantaneaDeLogo(esc.e.B.id);

    const respuesta = await quitarLogo(ctx, esc.cookies.admin);

    expect(respuesta.status).toBe(204);
    expect(await instantaneaDeLogo(esc.e.B.id)).toBe(filaB);
    expect(archivosDeLogo(ctx.raiz, esc.e.B.id)).toEqual([deB.clave]);
    expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toEqual([]);
  });

  it('sin fila: 204 sin escribir (no crea la fila), sin auditar y sin tocar el almacén', async () => {
    const respuesta = await quitarLogo(ctx, esc.cookies.admin);

    expect(respuesta.status).toBe(204);
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
    expect(await leerFilaLogo(esc.e.A.id)).toBeUndefined();
    expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toEqual([]);
    expect(ctx.almacenDeLogo.llamadas).toEqual([]);
  });

  it('con la fila en nulo (ya quitado): 204 sin escribir la fila (actualizado_en y actualizado_por no cambian), sin auditar y sin tocar el almacén', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    await quitarLogo(ctx, esc.cookies.admin);
    const filaAntes = await instantaneaDeLogo(esc.e.A.id);
    const auditoriaAntes = (await leerAuditoriaDeAcademia(esc.e.A.id)).length;
    ctx.almacenDeLogo.llamadas.length = 0;

    const respuesta = await quitarLogo(ctx, esc.cookies.admin);

    expect(respuesta.status).toBe(204);
    expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaAntes);
    expect((await leerAuditoriaDeAcademia(esc.e.A.id)).length).toBe(auditoriaAntes);
    expect(ctx.almacenDeLogo.llamadas).toEqual([]);
  });

  it('quitar y volver a subir: el logo nuevo queda vigente con su propia clave', async () => {
    await subirLogo(ctx, esc.cookies.admin);
    await quitarLogo(ctx, esc.cookies.admin);

    const respuesta = await subirLogo(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((await leerFilaLogo(esc.e.A.id))?.clave).toBeTruthy();
    expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toHaveLength(1);
  });
});

describe('criterio 13: leer el logo desde la configuración', () => {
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

  it('sin fila: 200 { logo: null } con no-store', async () => {
    const respuesta = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.body).toEqual({ logo: null });
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
  });

  it('con la fila en nulo (un logo quitado): 200 { logo: null }', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id);
    await quitarLogo(ctx, esc.cookies.admin);

    const respuesta = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ logo: null });
  });

  it('con logo: 200 { logo: { ancho, alto, actualizadoEn } } estricto (sin el id de la academia, la clave, la versión ni los bytes) y con la fecha de la fila en ISO 8601', async () => {
    const sembrado = await sembrarLogo(ctx.raiz, esc.e.A.id, {
      png: await pngSolido(321, 123),
      actualizadoPor: esc.e.adminA.id,
    });
    const fila = await leerFilaLogo(esc.e.A.id);

    const respuesta = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(Object.keys(respuesta.body ?? {})).toEqual(['logo']);
    const logo = (respuesta.body as { logo: Record<string, unknown> }).logo;
    expect(Object.keys(logo).sort()).toEqual(['actualizadoEn', 'alto', 'ancho']);
    expect(logo['ancho']).toBe(321);
    expect(logo['alto']).toBe(123);
    expect(logo['actualizadoEn']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
    expect(Math.abs(Date.parse(logo['actualizadoEn'] as string) - (fila?.actualizado_en.getTime() ?? 0))).toBeLessThan(
      1000,
    );
    for (const secreto of [esc.e.A.id, sembrado.clave, sembrado.version, 'academias/', 'bytes', 'clave', 'version']) {
      expect(respuesta.texto, `la respuesta lleva ${secreto}`).not.toContain(secreto);
    }
  });

  it('con la sesión de A nunca responde datos de B: A sin logo responde { logo: null } aunque B tenga uno', async () => {
    await sembrarLogo(ctx.raiz, esc.e.B.id, { actualizadoPor: esc.e.adminB.id });

    const deA = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);
    const deB = await leerLogoDeConfiguracion(ctx, esc.cookies.adminB);

    expect(deA.body).toEqual({ logo: null });
    expect(deB.body).toMatchObject({ logo: { ancho: 300, alto: 200 } });
  });

  it('no escribe, no audita y no pide ningún archivo al almacén: ninguna tabla de A ni de B cambia', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    await sembrarLogo(ctx.raiz, esc.e.B.id, { actualizadoPor: esc.e.adminB.id });
    ctx.almacenDeLogo.llamadas.length = 0;
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const archivosAntes = archivosBajo(ctx.raiz);

    for (const cookie of [esc.cookies.admin, esc.cookies.adminB]) {
      const respuesta = await leerLogoDeConfiguracion(ctx, cookie);
      expect(respuesta.status).toBe(200);
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    expect(archivosBajo(ctx.raiz)).toEqual(archivosAntes);
    expect(ctx.almacenDeLogo.llamadas).toEqual([]);
  });
});
