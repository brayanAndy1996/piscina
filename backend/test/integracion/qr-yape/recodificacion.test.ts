// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  COLA_POLIGLOTA,
  dimensionesDe,
  jpegCmyk,
  MARCA_SECRETA,
  pngAnimado,
  pngConMetadatos,
  pngNegro,
  pngTransparente,
  terminaEnIend,
  TROZOS_PROHIBIDOS,
  trozosDe,
} from '../../utilidades/escenario-logo';
import {
  type AppQr,
  clavesDeQr,
  crearAppQr,
  type EscenarioQr,
  leerFilaQr,
  patronDeClaveDeQr,
  prepararEscenarioQr,
  sha256Hex,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { archivosBajo, jpeg, leerArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 6.2 (crítico), la recodificación (`recodificarQrYape`): lo guardado nunca es el archivo subido; es un PNG sin pérdida, con el lado mayor de hasta 1600 px sin agrandar, aplanado sobre blanco, sRGB de 8 bits, sin metadatos, solo el primer cuadro y sin bytes después del final.
// Criterio 6.1: la clave es `academias/{academia_id}/qr-yape/qr-yape-{version}.png` y la fila guarda `version`, `ancho`, `alto`, `bytes` y `sha256` del archivo guardado.
// Lecturas estrictas elegidas: «sin pérdida» es que los píxeles de un PNG sRGB opaco de hasta 1600 px se leen idénticos; «aplanado sobre blanco» es que lo guardado no tiene canal alfa; y, como en la 022 (criterio 7), la orientación EXIF se aplica antes de quitar los metadatos.

describe('criterio 6.2: el PNG del QR que se guarda', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function subirYLeer(cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png' = 'image/png'): Promise<Buffer> {
    const respuesta = await subirQr(ctx, esc.cookies.admin, cuerpo, { tipo, plazoMs: 25_000 });
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const fila = await leerFilaQr(esc.e.A.id);
    expect(clavesDeQr(archivosBajo(ctx.raiz), esc.e.A.id)).toEqual([fila?.clave]);
    return leerArchivoDeClave(ctx.raiz, fila?.clave as string);
  }

  async function comprobarGuardado(guardado: Buffer): Promise<void> {
    expect([...guardado.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(terminaEnIend(guardado), 'sin bytes después del final').toBe(true);
    const tipos = trozosDe(guardado).trozos.map((trozo) => trozo.tipo);
    for (const prohibido of TROZOS_PROHIBIDOS) expect(tipos).not.toContain(prohibido);
    const metadatos = await sharp(guardado).metadata();
    expect(metadatos.format).toBe('png');
    expect(metadatos.space).toBe('srgb');
    expect(metadatos.depth).toBe('uchar');
    expect(metadatos.hasAlpha, 'aplanado: sin canal alfa').toBe(false);
    for (const metadato of ['exif', 'icc', 'iptc', 'xmp'] as const) expect(metadatos[metadato]).toBeUndefined();
    expect(metadatos.orientation).toBeUndefined();
    expect(Math.max(metadatos.width ?? 0, metadatos.height ?? 0)).toBeLessThanOrEqual(1600);
    for (const texto of [MARCA_SECRETA, 'Exif', 'ns.adobe.com', '<html', '<script', 'POLIGLOTA']) {
      expect(guardado.includes(Buffer.from(texto, 'latin1')), texto).toBe(false);
    }
  }

  async function pixelRgb(png: Buffer, x: number, y: number): Promise<number[]> {
    const { data, info } = await sharp(png).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const desde = (y * info.width + x) * info.channels;
    return [data[desde] ?? -1, data[desde + 1] ?? -1, data[desde + 2] ?? -1];
  }

  it('criterio 6.2: un PNG sin transparencia de 600 × 400 se guarda con los mismos píxeles (sin pérdida ni paleta reducida)', async () => {
    const crudo = randomBytes(600 * 400 * 3);
    const subido = await sharp(crudo, { raw: { width: 600, height: 400, channels: 3 } })
      .png()
      .toBuffer();

    const guardado = await subirYLeer(subido);

    await comprobarGuardado(guardado);
    expect(await dimensionesDe(guardado)).toEqual({ ancho: 600, alto: 400 });
    const leido = await sharp(guardado).raw().toBuffer();
    expect(leido.equals(crudo), 'los píxeles cambiaron').toBe(true);
  });

  it.each([
    ['3000 × 1500', 3000, 1500, 1600, 800],
    ['1500 × 3000', 1500, 3000, 800, 1600],
    ['1600 × 1600', 1600, 1600, 1600, 1600],
    ['1601 × 1601', 1601, 1601, 1600, 1600],
    ['200 × 120 (no se agranda)', 200, 120, 200, 120],
  ])('criterio 6.2: %s se guarda a %s', async (_nombre, ancho, alto, anchoFinal, altoFinal) => {
    const guardado = await subirYLeer(pngNegro(ancho, alto, { profundidad: 1 }));

    await comprobarGuardado(guardado);
    expect(await dimensionesDe(guardado)).toEqual({ ancho: anchoFinal, alto: altoFinal });
  });

  it('criterio 6.2: un PNG con transparencia sale aplanado sobre blanco', async () => {
    const guardado = await subirYLeer(await pngTransparente(300, 200));

    await comprobarGuardado(guardado);
    expect(await pixelRgb(guardado, 250, 150), 'el fondo transparente sale blanco').toEqual([255, 255, 255]);
    expect(await pixelRgb(guardado, 299, 199)).toEqual([255, 255, 255]);
    expect(await pixelRgb(guardado, 60, 60), 'lo opaco se conserva').toEqual([255, 0, 0]);
  });

  it('criterio 6.2: un JPEG con GPS, comentario, XMP y perfil de color se guarda como PNG sin ninguno', async () => {
    const subido = await jpeg(900, 700, { gps: true, comentario: MARCA_SECRETA, xmp: MARCA_SECRETA, icc: true });
    expect(subido.includes(Buffer.from(MARCA_SECRETA))).toBe(true);

    const guardado = await subirYLeer(subido, 'image/jpeg');

    await comprobarGuardado(guardado);
    expect(await dimensionesDe(guardado)).toEqual({ ancho: 900, alto: 700 });
  });

  it('criterio 6.2: un PNG con perfil ICC y trozos de texto se guarda sin ellos', async () => {
    const guardado = await subirYLeer(await pngConMetadatos(400, 300));

    await comprobarGuardado(guardado);
  });

  it('criterio 6.2: la orientación EXIF se aplica antes de quitar los metadatos (600 × 400 con orientación 6 sale 400 × 600)', async () => {
    const guardado = await subirYLeer(await jpeg(600, 400, { orientacion: 6 }), 'image/jpeg');

    await comprobarGuardado(guardado);
    expect(await dimensionesDe(guardado)).toEqual({ ancho: 400, alto: 600 });
  });

  it('criterio 6.2: de un PNG animado queda solo el primer cuadro', async () => {
    const guardado = await subirYLeer(pngAnimado(200, 200));

    await comprobarGuardado(guardado);
    expect(await pixelRgb(guardado, 100, 100)).toEqual([255, 0, 0]);
  });

  it('criterio 6.2: lo pegado después del final de la imagen no llega al archivo', async () => {
    const guardado = await subirYLeer(pngNegro(200, 200, { despues: COLA_POLIGLOTA }));

    await comprobarGuardado(guardado);
  });

  it('criterio 6.2: un JPEG CMYK sale en sRGB', async () => {
    const guardado = await subirYLeer(await jpegCmyk(300, 300), 'image/jpeg');

    await comprobarGuardado(guardado);
  });

  it('criterio 6.1: la clave la arma el servidor y la fila guarda el ancho, el alto, los bytes y el SHA-256 del archivo guardado', async () => {
    const respuesta = await subirQr(
      ctx,
      esc.cookies.admin,
      pngNegro(2000, 1000, { profundidad: 1 }),
      { headers: { 'x-clave': `academias/${esc.e.B.id}/qr-yape/x.png` }, plazoMs: 25_000 },
      `/api/configuracion/qr-yape?clave=academias/${esc.e.B.id}/qr-yape/x.png`,
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    const fila = await leerFilaQr(esc.e.A.id);
    expect(fila?.clave).toMatch(patronDeClaveDeQr(esc.e.A.id));
    expect(fila?.clave).toBe(`academias/${esc.e.A.id}/qr-yape/qr-yape-${fila?.version}.png`);
    const guardado = leerArchivoDeClave(ctx.raiz, fila?.clave as string);
    expect(fila).toMatchObject({
      ancho: 1600,
      alto: 800,
      bytes: guardado.length,
      sha256: sha256Hex(guardado),
      actualizado_por: esc.e.adminA.id,
    });
    expect(respuesta.body).toMatchObject({ qrYape: { ancho: 1600, alto: 800 } });
    const actualizadoEn = (respuesta.body as { qrYape: { actualizadoEn: string } }).qrYape.actualizadoEn;
    expect(new Date(actualizadoEn).toISOString()).toBe(actualizadoEn);
    for (const secreto of [fila?.clave as string, fila?.version as string, esc.e.A.id, 'academias/']) {
      expect(respuesta.texto).not.toContain(secreto);
    }
  });
});
