// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppApariencia,
  borrarFila,
  cambiosDe,
  colores,
  consultar,
  crearApp048,
  type Escenario048,
  erroresDe,
  exigir200,
  exigirRutas048a,
  guardar,
  instantanea,
  leerFila,
  prepararEscenario048,
  sembrarColores,
  SIN_COLORES,
  sinFondos,
} from '../../utilidades/escenario-apariencia';

// Criterios 5 y 6 (críticos) y los criterios 1 a 3 en la API: `GET /api/plataforma/academias/{id}/apariencia` responde 200 con `{ colorBotones, colorEncabezados }` (un color o `null`; sin fila, los dos en `null`, sin escribir) y
// `PUT …/apariencia/colores` guarda los dos y responde lo mismo que el `GET`; es todo o nada; los dos en `null` devuelven los colores por defecto; solo cambia la academia de la dirección. Un valor que no sirve responde 400 `SOLICITUD_INVALIDA` con el
// campo en `detalles` y no escribe.

const MENSAJE_NO_SE_LEE = 'Con este color el texto no se lee. Elige uno más oscuro.';

describe('criterios 5 y 6: consultar y guardar los colores', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    esc = await prepararEscenario048(ctx);
    exigirRutas048a(ctx.app);
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const ver = async (academiaId = esc.e.A.id) =>
    sinFondos(exigir200(await consultar(ctx, academiaId, esc.cookies.superadmin)).body);
  const poner = (cuerpo: unknown, academiaId = esc.e.A.id) => guardar(ctx, academiaId, cuerpo, esc.cookies.superadmin);

  describe('criterio 5: consultar', () => {
    it('una academia sin fila responde los dos en null, con no-store, y no escribe nada', async () => {
      const antes = await instantanea(esc.e);

      const respuesta = exigir200(await consultar(ctx, esc.e.A.id, esc.cookies.superadmin));

      expect(sinFondos(respuesta.body)).toEqual(SIN_COLORES);
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(await leerFila(esc.e.A.id)).toBeUndefined();
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('responde los colores de la academia de la dirección, con null en lo no elegido, y nunca los de otra', async () => {
      await sembrarColores(esc.e.A.id, '#111111', null);
      await sembrarColores(esc.e.B.id, null, '#222222');

      expect(await ver(esc.e.A.id)).toEqual(colores('#111111', null));
      expect(await ver(esc.e.B.id)).toEqual(colores(null, '#222222'));
    });

    it('consultar no cambia la fila ni audita', async () => {
      await sembrarColores(esc.e.A.id, '#111111', '#222222');
      const antes = await instantanea(esc.e);

      await ver();

      expect(await instantanea(esc.e)).toBe(antes);
    });
  });

  describe('criterio 6: guardar', () => {
    it('guarda los dos, responde lo mismo que el GET, con no-store', async () => {
      const respuesta = exigir200(await poner(colores('#0b7a7e', '#dc2626')));

      expect(sinFondos(respuesta.body)).toEqual(colores('#0b7a7e', '#dc2626'));
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(await ver()).toEqual(colores('#0b7a7e', '#dc2626'));
      expect(await leerFila(esc.e.A.id)).toMatchObject({ color_botones: '#0b7a7e', color_encabezados: '#dc2626' });
    });

    it('criterio 1: acepta mayúsculas y guarda y responde en minúsculas', async () => {
      const respuesta = exigir200(await poner(colores('#0B7A7E', '#DC2626')));

      expect(sinFondos(respuesta.body)).toEqual(colores('#0b7a7e', '#dc2626'));
      expect(await leerFila(esc.e.A.id)).toMatchObject({ color_botones: '#0b7a7e', color_encabezados: '#dc2626' });
    });

    it('cambia uno solo de los dos sin tocar el otro cuando se envía igual', async () => {
      exigir200(await poner(colores('#111111', '#222222')));

      exigir200(await poner(colores('#111111', '#333333')));

      expect(await ver()).toEqual(colores('#111111', '#333333'));
    });

    it('los dos en null devuelven la academia a los colores por defecto', async () => {
      exigir200(await poner(colores('#111111', '#222222')));

      const respuesta = exigir200(await poner(SIN_COLORES));

      expect(sinFondos(respuesta.body)).toEqual(SIN_COLORES);
      expect(await ver()).toEqual(SIN_COLORES);
      const fila = await leerFila(esc.e.A.id);
      expect([fila?.color_botones ?? null, fila?.color_encabezados ?? null]).toEqual([null, null]);
    });

    it('solo cambia la academia de la dirección: B no cambia, ni su fila ni su auditoría', async () => {
      await sembrarColores(esc.e.B.id, '#333333', '#444444');
      const filaB = JSON.stringify(await leerFila(esc.e.B.id));

      exigir200(await poner(colores('#111111', '#222222')));

      expect(JSON.stringify(await leerFila(esc.e.B.id))).toBe(filaB);
      expect(await cambiosDe(esc.e.B.id)).toEqual([]);
    });

    it('la respuesta no trae el id de la academia, quién cambió ni cuándo (criterio 12)', async () => {
      const respuesta = exigir200(await poner(colores('#111111', '#222222')));

      expect(Object.keys(sinFondos(respuesta.body)).sort()).toEqual(['colorBotones', 'colorEncabezados']);
      expect(respuesta.texto).not.toContain(esc.e.A.id);
      expect(respuesta.texto).not.toContain(esc.e.superadmin.id);
    });
  });

  describe('criterios 1 a 3 en la API: todo o nada', () => {
    const invalidos: [string, unknown][] = [
      ['tres dígitos', '#abc'],
      ['ocho dígitos', '#000000ff'],
      ['sin almohadilla', '000000'],
      ['con espacios', ' #000000'],
      ['un nombre', 'red'],
      ['rgb()', 'rgb(0,0,0)'],
      ['url()', 'url(https://ejemplo.test/x.png)'],
      ['con punto y coma', '#000000;background:url(x)'],
      ['cierra la regla', '#000000}body{display:none'],
      ['una etiqueta', '#000000"><script>alert(1)</script>'],
      ['un número', 0],
      ['un booleano', false],
      ['un objeto', { toString: '#000000' }],
      ['un arreglo', ['#000000']],
      ['vacío', ''],
    ];

    describe.each(['colorBotones', 'colorEncabezados'] as const)('%s', (campo) => {
      it.each(invalidos)(
        'criterio 1: %s responde 400 con el campo y no escribe el otro color válido',
        async (_nombre, valor) => {
          await sembrarColores(esc.e.A.id, '#111111', '#222222');
          const antes = await instantanea(esc.e);

          const respuesta = await poner({ ...colores('#000000', '#000000'), [campo]: valor });

          expect(respuesta.status, respuesta.texto).toBe(400);
          expect(respuesta.body['codigo']).toBe('SOLICITUD_INVALIDA');
          expect(erroresDe(respuesta).map((error) => error.campo)).toContain(campo);
          expect(await instantanea(esc.e)).toBe(antes);
        },
      );
    });

    it.each([
      ['criterio 2: botones que no se leen con el fondo liso', colores('#6f6f6f', '#000000'), 'colorBotones'],
      ['criterio 2: botones rojos', colores('#dc2626', '#000000'), 'colorBotones'],
      ['criterio 2: botones a 4,4999994 del fondo liso', colores('#905d8f', '#000000'), 'colorBotones'],
      ['criterio 3: encabezados a 4,48 del blanco', colores('#000000', '#777777'), 'colorEncabezados'],
      ['criterio 3: encabezados a 4,4999999 del blanco', colores('#000000', '#9a6c5a'), 'colorEncabezados'],
      ['criterio 3: encabezados blancos', colores('#000000', '#ffffff'), 'colorEncabezados'],
    ])('%s: 400 con el campo y el mensaje, sin escribir', async (_nombre, cuerpo, campo) => {
      const antes = await instantanea(esc.e);

      const respuesta = await poner(cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(respuesta.body['codigo']).toBe('SOLICITUD_INVALIDA');
      expect(erroresDe(respuesta)).toContainEqual({ campo, mensaje: MENSAJE_NO_SE_LEE });
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('criterios 2 y 3: los bordes que sí se leen se guardan', async () => {
      const respuesta = exigir200(await poner(colores('#6e6e6e', '#767676')));

      expect(sinFondos(respuesta.body)).toEqual(colores('#6e6e6e', '#767676'));
    });

    it.each([
      ['falta colorBotones', { colorEncabezados: '#000000' }],
      ['falta colorEncabezados', { colorBotones: '#000000' }],
      ['el objeto vacío', {}],
      ['un campo de más', { ...colores('#000000', '#000000'), colorFondo: '#000000' }],
      ['la academia en el cuerpo', { ...colores('#000000', '#000000'), academiaId: 'otra' }],
      ['un arreglo', [colores('#000000', '#000000')]],
      ['un JSON roto', '{"colorBotones":"#000000",'],
      ['null', 'null'],
    ])('%s responde 400 y no escribe', async (_nombre, cuerpo) => {
      await sembrarColores(esc.e.A.id, '#111111', '#222222');
      const antes = await instantanea(esc.e);

      const respuesta = await poner(cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(respuesta.body['codigo']).toBe('SOLICITUD_INVALIDA');
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('sin fila previa, un rechazo no deja colores guardados', async () => {
      await borrarFila(esc.e.A.id);

      const respuesta = await poner(colores('#000000', '#ffffff'));

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await ver()).toEqual(SIN_COLORES);
      expect(await cambiosDe(esc.e.A.id)).toEqual([]);
    });
  });
});
