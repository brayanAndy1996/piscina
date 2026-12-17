// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_LOGO_ACTUALIZADO,
  ACCION_LOGO_QUITADO,
  type AppLogo,
  crearAppLogo,
  ENTIDAD_LOGO,
  type EscenarioLogo,
  imagenAjena,
  leerFilaLogo,
  leerLogoDeConfiguracion,
  pngNegro,
  pngSolido,
  prepararEscenarioLogo,
  quitarLogo,
  sembrarLogo,
  subirLogo,
  TAMANO_MAXIMO,
} from '../../utilidades/escenario-logo';
import { IP_RE } from '../../utilidades/inscripciones';

// Criterio 10 (crítico, RN-22, RNF-06, PQ-7): cada subida confirmada escribe una sola entrada `LOGO_ACADEMIA_ACTUALIZADO` en `auditoria` de la academia (entidad `logo_academia`, id de la entidad igual al id de la academia), con el actor, la IP, `datosAntes: { tieneLogo, ancho, alto }`
// (con `ancho` y `alto` nulos si no había logo) y `datosDespues: { tieneLogo: true, ancho, alto }`. Nunca guarda la imagen, la clave, la versión, el nombre del archivo subido, su tamaño original ni su tipo. Un rechazo no audita.
// Criterio 12 (la auditoría): quitar el logo escribe `LOGO_ACADEMIA_QUITADO` (entidad `logo_academia`, `datosAntes: { tieneLogo: true, ancho, alto }`, `datosDespues: { tieneLogo: false }`); es idempotente: sin logo (sin fila o con la fila en nulo) responde 204 sin escribir ni auditar, así que dos «quitar» seguidos
// dejan una sola auditoría. Leer el logo (criterio 13) no audita.
// Lecturas estrictas elegidas: «el id de la entidad igual al id de la academia» es `entidad_id` con el id de la academia de la sesión; los objetos `datos_antes` y `datos_despues` tienen exactamente las claves de la spec (ninguna más); «sin la clave, la versión, el nombre, el tamaño ni el tipo» es que el texto de la fila no los contiene.

describe('criterios 10 y 12: la auditoría del logo', () => {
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

  const actualizadas = (academiaId = esc.e.A.id) => leerAuditoriaDeAcademia(academiaId, ACCION_LOGO_ACTUALIZADO);
  const quitadas = (academiaId = esc.e.A.id) => leerAuditoriaDeAcademia(academiaId, ACCION_LOGO_QUITADO);
  const todas = (academiaId = esc.e.A.id) => leerAuditoriaDeAcademia(academiaId);

  describe('criterio 10: la subida', () => {
    it('la primera subida audita una entrada con el actor, la IP, la entidad logo_academia con el id de la academia, tieneLogo false (ancho y alto nulos) antes y tieneLogo true con las dimensiones guardadas después', async () => {
      const respuesta = await subirLogo(ctx, esc.cookies.admin, await pngSolido(900, 600), { plazoMs: 20_000 });
      expect(respuesta.status, respuesta.texto).toBe(200);
      const guardado = await leerFilaLogo(esc.e.A.id);

      const filas = await actualizadas();
      expect(filas).toHaveLength(1);
      const fila = filas[0] as FilaAuditoria;
      expect(fila).toMatchObject({
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
        accion: ACCION_LOGO_ACTUALIZADO,
        entidad: ENTIDAD_LOGO,
        entidad_id: esc.e.A.id,
      });
      expect(fila.datos_antes).toEqual({ tieneLogo: false, ancho: null, alto: null });
      expect(fila.datos_despues).toEqual({ tieneLogo: true, ancho: guardado?.ancho, alto: guardado?.alto });
      expect(fila.ip).toMatch(IP_RE);
    });

    it('una segunda subida audita otra entrada con tieneLogo true y las dimensiones del logo anterior en datosAntes', async () => {
      await subirLogo(ctx, esc.cookies.admin, pngNegro(150, 120));
      const respuesta = await subirLogo(ctx, esc.cookies.admin, pngNegro(210, 190));
      expect(respuesta.status, respuesta.texto).toBe(200);

      const filas = await actualizadas();
      expect(filas).toHaveLength(2);
      expect(filas[1]?.datos_antes).toEqual({ tieneLogo: true, ancho: 150, alto: 120 });
      expect(filas[1]?.datos_despues).toEqual({ tieneLogo: true, ancho: 210, alto: 190 });
    });

    it('subir después de quitar audita tieneLogo false antes (la fila existe pero sin logo)', async () => {
      await subirLogo(ctx, esc.cookies.admin, pngNegro(150, 150));
      await quitarLogo(ctx, esc.cookies.admin);

      await subirLogo(ctx, esc.cookies.admin, pngNegro(160, 160));

      const filas = await actualizadas();
      expect(filas).toHaveLength(2);
      expect(filas[1]?.datos_antes).toEqual({ tieneLogo: false, ancho: null, alto: null });
    });

    it('la entrada solo lleva las claves de la spec y nunca la imagen, la clave, la versión, el nombre del archivo subido, su tamaño ni su tipo', async () => {
      const cuerpo = await pngSolido(800, 800);
      const respuesta = await subirLogo(ctx, esc.cookies.admin, cuerpo, {
        plazoMs: 20_000,
        headers: {
          'content-disposition': 'attachment; filename="mi-logo-secreto.png"',
          'x-file-name': 'mi-logo-secreto.png',
        },
      });
      expect(respuesta.status).toBe(200);
      const guardado = await leerFilaLogo(esc.e.A.id);

      const fila = (await actualizadas())[0] as FilaAuditoria;
      expect(Object.keys(fila.datos_antes as object).sort()).toEqual(['alto', 'ancho', 'tieneLogo']);
      expect(Object.keys(fila.datos_despues as object).sort()).toEqual(['alto', 'ancho', 'tieneLogo']);
      const texto = JSON.stringify(fila);
      for (const prohibido of [
        guardado?.clave as string,
        guardado?.version as string,
        'academias/',
        'logo-',
        'mi-logo-secreto',
        'image/png',
        'image/jpeg',
        String(cuerpo.length),
        String(guardado?.bytes),
        'bytes',
        'version',
        'clave',
        'PNG',
      ]) {
        expect(texto, `la auditoría lleva ${prohibido}`).not.toContain(prohibido);
      }
    });

    it('la entrada es de la academia de la sesión: una subida del administrador de B audita en B y A no recibe nada', async () => {
      const respuesta = await subirLogo(ctx, esc.cookies.adminB, pngNegro(170, 170));
      expect(respuesta.status).toBe(200);

      expect(await actualizadas(esc.e.B.id)).toHaveLength(1);
      expect((await actualizadas(esc.e.B.id))[0]).toMatchObject({ actor_id: esc.e.adminB.id, entidad_id: esc.e.B.id });
      expect(await todas(esc.e.A.id)).toEqual([]);
    });

    it('un rechazo no audita: sin permiso, sin sesión, imagen inválida, tipo inválido y tamaño excesivo', async () => {
      const intentos = [
        subirLogo(ctx, esc.cookies.secretaria, pngNegro(150, 150)),
        subirLogo(ctx, undefined, pngNegro(150, 150)),
        subirLogo(ctx, esc.cookies.admin, Buffer.from('no es una imagen')),
        subirLogo(ctx, esc.cookies.admin, await imagenAjena('gif'), { tipo: 'image/gif' }),
        subirLogo(ctx, esc.cookies.admin, pngNegro(99, 99)),
        subirLogo(ctx, esc.cookies.admin, pngNegro(150, 150), { largoDeclarado: TAMANO_MAXIMO + 1, plazoMs: 5000 }),
      ];

      const estados = (await Promise.all(intentos)).map((respuesta) => respuesta.status);

      expect(estados).toEqual([403, 401, 400, 400, 400, 413]);
      expect(await todas()).toEqual([]);
      expect(await todas(esc.e.B.id)).toEqual([]);
    });

    it('leer el logo de la configuración no audita ni escribe', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const respuesta = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);

      expect(respuesta.status).toBe(200);
      expect(await todas()).toEqual([]);
    });
  });

  describe('criterio 12: quitar', () => {
    it('quitar con logo audita una entrada LOGO_ACADEMIA_QUITADO con el actor, la IP, la entidad logo_academia con el id de la academia, tieneLogo true y sus dimensiones antes, y tieneLogo false después', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(333, 222), actualizadoPor: esc.e.adminA.id });

      const respuesta = await quitarLogo(ctx, esc.cookies.admin);
      expect(respuesta.status).toBe(204);

      const filas = await quitadas();
      expect(filas).toHaveLength(1);
      const fila = filas[0] as FilaAuditoria;
      expect(fila).toMatchObject({
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
        accion: ACCION_LOGO_QUITADO,
        entidad: ENTIDAD_LOGO,
        entidad_id: esc.e.A.id,
      });
      expect(fila.datos_antes).toEqual({ tieneLogo: true, ancho: 333, alto: 222 });
      expect(fila.datos_despues).toEqual({ tieneLogo: false });
      expect(fila.ip).toMatch(IP_RE);
      expect(await actualizadas()).toEqual([]);
    });

    it('la entrada de quitar tampoco lleva la clave, la versión ni el archivo', async () => {
      const sembrado = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      await quitarLogo(ctx, esc.cookies.admin);

      const texto = JSON.stringify((await quitadas())[0]);
      for (const prohibido of [sembrado.clave, sembrado.version, 'academias/', 'logo-', 'bytes', 'clave', 'version']) {
        expect(texto, `la auditoría lleva ${prohibido}`).not.toContain(prohibido);
      }
    });

    it('quitar es idempotente: sin fila responde 204 sin escribir ni auditar', async () => {
      const respuesta = await quitarLogo(ctx, esc.cookies.admin);

      expect(respuesta.status).toBe(204);
      expect(await leerFilaLogo(esc.e.A.id), 'no debía crear la fila').toBeUndefined();
      expect(await todas()).toEqual([]);
    });

    it('dos «quitar» seguidos con un logo dejan una sola auditoría (el segundo, con la fila en nulo, responde 204 sin escribir)', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const primero = await quitarLogo(ctx, esc.cookies.admin);
      const filaDespuesDelPrimero = JSON.stringify(await leerFilaLogo(esc.e.A.id));
      const segundo = await quitarLogo(ctx, esc.cookies.admin);

      expect([primero.status, segundo.status]).toEqual([204, 204]);
      expect(await quitadas()).toHaveLength(1);
      expect(JSON.stringify(await leerFilaLogo(esc.e.A.id)), 'el segundo «quitar» no debía escribir la fila').toBe(
        filaDespuesDelPrimero,
      );
    });

    it('un quitar rechazado (sin permiso, sin sesión) no audita', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const secretaria = await quitarLogo(ctx, esc.cookies.secretaria);
      const anonimo = await quitarLogo(ctx, undefined);

      expect([secretaria.status, anonimo.status]).toEqual([403, 401]);
      expect(await todas()).toEqual([]);
      expect((await leerFilaLogo(esc.e.A.id))?.clave).not.toBeNull();
    });
  });
});
