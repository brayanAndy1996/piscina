// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  cabeceraDe,
  codigoDeLogo,
  imagenAjena,
  pngNegro,
  pngTransparente,
  SVG_CON_FIRMA_PNG,
  SVG_PELIGROSO,
} from '../../utilidades/escenario-logo';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  instantaneaDeQr,
  leerFilaQr,
  type OpcionesSubidaQr,
  prepararEscenarioQr,
  sembrarQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { archivosBajo, FIRMA_JPEG, FIRMA_PNG, jpeg } from '../../utilidades/inscripciones-005b';

// Criterio 6.2 (crítico), como los criterios 5 y 6 de 022, el orden de `PUT /api/configuracion/qr-yape`: (a) sesión y permiso sin leer el cuerpo; (b) tipo (`image/jpeg` o `image/png`) y `Content-Encoding` (falta o `identity`): si no, 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo; (c) más de
// 5 242 880 bytes, 413 `CARGA_EXCESIVA`; (e) la imagen: 400 `IMAGEN_NO_VALIDA`, el mismo cuerpo en todos los casos, sin escribir, guardar ni auditar (vacío, firma que no es la del tipo, no decodificable, otro formato, lado menor de 100 o mayor de 8000 o más de 40 megapíxeles).

const CINCO_MB = 5_242_880;

describe('criterio 6.2: orden de las comprobaciones y validación del QR', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const estado = async () =>
    JSON.stringify({
      fila: await instantaneaDeQr(esc.e.A.id),
      auditoria: await leerAuditoriaDeAcademia(esc.e.A.id),
      archivos: archivosBajo(ctx.raiz),
    });
  const subir = (cuerpo: Buffer, opciones: OpcionesSubidaQr = {}, cookie = esc.cookies.admin) =>
    subirQr(ctx, cookie, cuerpo, { plazoMs: 8000, ...opciones });

  it('criterio 6.2: el permiso decide antes que el tipo y el tamaño', async () => {
    const respuesta = await subir(
      pngNegro(100, 100),
      { tipo: 'text/plain', largoDeclarado: CINCO_MB + 1 },
      esc.cookies.secretaria,
    );

    expect(respuesta.status).toBe(403);
    expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
  });

  it.each([null, 'text/plain', 'application/octet-stream', 'image/gif', 'image/webp', 'image/svg+xml'])(
    'criterio 6.2: un PNG válido con el tipo %s responde 400 IMAGEN_NO_VALIDA sin cambiar nada',
    async (tipo) => {
      const antes = await estado();

      const respuesta = await subir(pngNegro(200, 200), { tipo });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
      expect(await estado()).toBe(antes);
    },
  );

  it('criterio 6.2: el tipo y la codificación se juzgan antes que el tamaño y sin leer el cuerpo', async () => {
    for (const opciones of [{ tipo: 'text/plain' }, { codificacion: 'gzip' }] as const) {
      const respuesta = await subir(pngNegro(100, 100), {
        ...opciones,
        largoDeclarado: CINCO_MB + 1,
        plazoMs: 5000,
      });

      expect(respuesta.status, JSON.stringify(opciones)).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
    }
  });

  it('criterio 6.2: un Content-Length de 5 242 881 se rechaza con 413 sin leer nada', async () => {
    const antes = await estado();

    const respuesta = await subir(pngNegro(100, 100), { largoDeclarado: CINCO_MB + 1, plazoMs: 5000 });

    expect(respuesta.status, respuesta.texto).toBe(413);
    expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
    expect(await estado()).toBe(antes);
  });

  it('criterio 6.2: sin Content-Length, un cuerpo de 5 242 881 bytes se corta con 413', async () => {
    const antes = await estado();
    const cuerpo = Buffer.concat([pngNegro(200, 200), Buffer.alloc(CINCO_MB)]).subarray(0, CINCO_MB + 1);

    const respuesta = await subir(cuerpo, { troceado: true, plazoMs: 15_000 });

    expect(respuesta.status, respuesta.texto).toBe(413);
    expect(await estado()).toBe(antes);
  });

  it('criterio 6.2: exactamente 5 242 880 bytes sigue adelante (200)', async () => {
    const base = pngNegro(200, 200);
    const cuerpo = Buffer.concat([base, Buffer.alloc(CINCO_MB - base.length)]);

    const respuesta = await subir(cuerpo, { plazoMs: 20_000 });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await leerFilaQr(esc.e.A.id)).toMatchObject({ ancho: 200, alto: 200 });
  });

  it('criterio 6.2: las imágenes que no valen responden todas el mismo 400 y no cambian nada', async () => {
    type Caso = [string, () => Promise<Buffer> | Buffer, 'image/png' | 'image/jpeg'];
    const casos: Caso[] = [
      ['vacío', () => Buffer.alloc(0), 'image/png'],
      ['texto', () => Buffer.from('esto no es una imagen'), 'image/png'],
      ['solo la firma del PNG', () => FIRMA_PNG, 'image/png'],
      ['solo la firma del JPEG', () => FIRMA_JPEG, 'image/jpeg'],
      ['PNG declarado como JPEG', () => pngNegro(200, 200), 'image/jpeg'],
      ['JPEG declarado como PNG', () => jpeg(200, 200), 'image/png'],
      ['SVG', () => SVG_PELIGROSO, 'image/png'],
      ['SVG con firma PNG', () => SVG_CON_FIRMA_PNG, 'image/png'],
      ['GIF', () => imagenAjena('gif'), 'image/png'],
      ['WebP', () => imagenAjena('webp'), 'image/jpeg'],
      ['PDF', () => Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1'), 'image/png'],
      ['PNG cortado', async () => (await pngTransparente(300, 200)).subarray(0, -40), 'image/png'],
      ['99 × 100', () => pngNegro(99, 100), 'image/png'],
      ['100 × 99', () => pngNegro(100, 99), 'image/png'],
      ['8001 × 100', () => pngNegro(8001, 100, { profundidad: 1 }), 'image/png'],
      ['42 megapíxeles', () => pngNegro(7000, 6000, { profundidad: 1 }), 'image/png'],
    ];
    const antes = await estado();
    const cuerpos = new Set<string>();

    for (const [nombre, cuerpo, tipo] of casos) {
      const respuesta = await subir(await cuerpo(), { tipo, plazoMs: 20_000 });

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
      expect(codigoDeLogo(respuesta), nombre).toBe('IMAGEN_NO_VALIDA');
      expect(cabeceraDe(respuesta, 'cache-control'), nombre).toBe('no-store');
      cuerpos.add(respuesta.texto);
    }

    expect([...cuerpos]).toHaveLength(1);
    expect(await estado()).toBe(antes);
  });

  it.each([
    ['100 × 100', 100, 100],
    ['100 × 8000', 100, 8000],
    ['8000 × 5000 (40 megapíxeles)', 8000, 5000],
  ])('criterio 6.2: el borde %s se acepta', async (_nombre, ancho, alto) => {
    const respuesta = await subir(pngNegro(ancho, alto, { profundidad: 1 }), { plazoMs: 30_000 });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
  });
});
