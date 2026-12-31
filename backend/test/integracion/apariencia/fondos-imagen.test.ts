// spec: 048-apariencia-academia (pruebas protegidas)
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aparienciaDe,
  archivosDeFondo,
  cambiosDeFondo,
  comprobarJpegGuardado,
  consultarApariencia,
  crearAppFondos,
  type EscenarioFondos,
  escriturasDelAlmacen,
  type Forma,
  instantanea,
  jpegSolido,
  leerFondo,
  patronDeClaveDeFondo,
  pixelDe,
  prepararFondos,
  sembrarFondo,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import {
  type AppLogo,
  codigoDeLogo,
  COLA_POLIGLOTA,
  conBytesAlFinal,
  imagenAjena,
  jpegCmyk,
  MARCA_SECRETA,
  pngAnimado,
  pngConMetadatos,
  pngNegro,
  pngTransparente,
  SVG_CON_FIRMA_PNG,
  SVG_PELIGROSO,
} from '../../utilidades/escenario-logo';
import { FIRMA_JPEG, FIRMA_PNG, jpeg, leerArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 24 (crítico): firma igual al tipo declarado, que `sharp` la decodifique, de 100 a 8000 píxeles por lado y como mucho 40 megapíxeles (bordes incluidos); si no, 400 `IMAGEN_NO_VALIDA` sin escribir, guardar ni auditar. No se rechaza por
// pequeña ni por la otra forma (P-5).
// Criterio 25 (crítico, D-44.7): se guarda un JPEG nuevo, con la orientación aplicada, de como mucho 1920 píxeles en su lado mayor (sin agrandar), en sRGB, con lo transparente en blanco y sin metadatos (EXIF, GPS, XMP, ICC, comentarios). De una
// imagen animada queda el primer cuadro. Lo pegado después de la imagen no se guarda.

describe('criterios 24 y 25: la imagen de fondo que se acepta y la que se guarda', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos();
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png' = 'image/png', forma: Forma = 'escritorio') =>
    subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma, cuerpo, { tipo });

  /** Sube la imagen a A, comprueba que se acepta y devuelve el archivo guardado. */
  async function subirYLeer(
    cuerpo: Buffer,
    tipo: 'image/jpeg' | 'image/png' = 'image/png',
    forma: Forma = 'escritorio',
  ): Promise<Buffer> {
    const respuesta = await subir(cuerpo, tipo, forma);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const fila = await leerFondo(esc.e.A.id, forma);
    expect(fila?.clave).toMatch(patronDeClaveDeFondo(esc.e.A.id, forma));
    expect(fila?.clave).toBe(`academias/${esc.e.A.id}/fondos/${forma}-${fila?.version}.jpg`);
    expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toContain(fila?.clave);
    return leerArchivoDeClave(ctx.raiz, fila?.clave as string);
  }

  /** Además de lo común, la fila y la respuesta describen el archivo guardado. */
  async function comprobarGuardado(guardado: Buffer, subido: Buffer, forma: Forma = 'escritorio') {
    const medidas = await comprobarJpegGuardado(guardado, subido);
    expect(await leerFondo(esc.e.A.id, forma)).toMatchObject({ ...medidas, bytes: guardado.length });
    const apariencia = aparienciaDe(await consultarApariencia(ctx, esc.cookies.superadmin, esc.e.A.id));
    expect(apariencia.fondos[forma]).toMatchObject(medidas);
    return medidas;
  }

  describe('criterio 24: imágenes que no valen', () => {
    type Caso = [string, () => Promise<Buffer> | Buffer, 'image/png' | 'image/jpeg'];
    const casos: Caso[] = [
      ['un cuerpo vacío (PNG)', () => Buffer.alloc(0), 'image/png'],
      ['un cuerpo vacío (JPEG)', () => Buffer.alloc(0), 'image/jpeg'],
      ['texto que no es una imagen', () => Buffer.from('hola, esto no es una imagen'), 'image/png'],
      ['solo la firma del PNG', () => FIRMA_PNG, 'image/png'],
      ['solo la firma del JPEG', () => FIRMA_JPEG, 'image/jpeg'],
      ['un PNG declarado como image/jpeg', () => pngNegro(200, 200), 'image/jpeg'],
      ['un JPEG declarado como image/png', () => jpegSolido(200, 200), 'image/png'],
      ['un SVG', () => SVG_PELIGROSO, 'image/png'],
      ['un SVG con la firma del PNG delante', () => SVG_CON_FIRMA_PNG, 'image/png'],
      ['un GIF', () => imagenAjena('gif'), 'image/png'],
      ['un WebP', () => imagenAjena('webp'), 'image/jpeg'],
      ['un AVIF', () => imagenAjena('avif'), 'image/png'],
      ['un TIFF', () => imagenAjena('tiff'), 'image/png'],
      ['un PDF', () => Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1'), 'image/jpeg'],
      ['un PNG cortado a la mitad', async () => (await pngTransparente(300, 200)).subarray(0, 200), 'image/png'],
      [
        'un JPEG cortado a la mitad',
        async () => {
          const completo = await jpeg(400, 300);
          return completo.subarray(0, Math.floor(completo.length / 2));
        },
        'image/jpeg',
      ],
      ['un PNG de 99 × 100', () => pngNegro(99, 100), 'image/png'],
      ['un PNG de 100 × 99', () => pngNegro(100, 99), 'image/png'],
      ['un PNG de 8001 × 100', () => pngNegro(8001, 100, { profundidad: 1 }), 'image/png'],
      ['un PNG de 100 × 8001', () => pngNegro(100, 8001, { profundidad: 1 }), 'image/png'],
      ['un PNG de 8000 × 5001 (más de 40 megapíxeles)', () => pngNegro(8000, 5001, { profundidad: 1 }), 'image/png'],
      ['un PNG de 7000 × 6000', () => pngNegro(7000, 6000, { profundidad: 1 }), 'image/png'],
    ];

    it('todas responden 400 IMAGEN_NO_VALIDA y no cambian la fila, el almacén ni la auditoría', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      const antes = await instantanea(ctx, esc.e);

      for (const [nombre, cuerpo, tipo] of casos) {
        for (const forma of ['escritorio', 'celular'] as const) {
          const respuesta = await subir(await cuerpo(), tipo, forma);
          expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
          expect(codigoDeLogo(respuesta), nombre).toBe('IMAGEN_NO_VALIDA');
        }
      }
      expect(escriturasDelAlmacen(ctx)).toEqual([]);
      expect(await instantanea(ctx, esc.e)).toBe(antes);
    }, 120_000);

    it('en una academia sin fila, una imagen que no vale tampoco crea ninguna', async () => {
      const respuesta = await subir(pngNegro(99, 99));

      expect(respuesta.status).toBe(400);
      expect(await leerFondo(esc.e.A.id, 'escritorio')).toBeUndefined();
      expect(await cambiosDeFondo(esc.e.A.id)).toEqual([]);
    });
  });

  describe('criterio 24: los bordes y las formas que sí se aceptan', () => {
    it.each([
      ['100 × 100 (pequeña)', 100, 100, 100, 100],
      ['100 × 8000', 100, 8000, 24, 1920],
      ['8000 × 100', 8000, 100, 1920, 24],
      ['8000 × 5000 (40 megapíxeles justos)', 8000, 5000, 1920, 1200],
    ])(
      'un PNG de %s se acepta y se guarda de %i × %i reducido',
      async (_nombre, ancho, alto, finalAncho, finalAlto) => {
        const subido = pngNegro(ancho, alto, { profundidad: 1 });

        const guardado = await subirYLeer(subido);

        const medidas = await comprobarGuardado(guardado, subido);
        expect(medidas).toEqual({ ancho: finalAncho, alto: finalAlto });
      },
      60_000,
    );

    it('una vertical en escritorio, una horizontal en celular y una cuadrada en las dos se aceptan (P-5)', async () => {
      for (const [forma, ancho, alto] of [
        ['escritorio', 600, 1200],
        ['celular', 1200, 600],
        ['escritorio', 500, 500],
        ['celular', 500, 500],
      ] as const) {
        const subido = await jpegSolido(ancho, alto);
        const guardado = await subirYLeer(subido, 'image/jpeg', forma);
        expect(await comprobarGuardado(guardado, subido, forma), `${forma} ${ancho} × ${alto}`).toEqual({
          ancho,
          alto,
        });
      }
    });
  });

  describe('criterio 25: el tamaño', () => {
    it.each([
      ['1000 × 500 no se agranda', 1000, 500, 1000, 500],
      ['1920 × 1080 queda igual', 1920, 1080, 1920, 1080],
      ['3840 × 2160 se reduce', 3840, 2160, 1920, 1080],
      ['2000 × 4000 se reduce por el alto', 2000, 4000, 960, 1920],
    ])(
      '%s',
      async (_nombre, ancho, alto, finalAncho, finalAlto) => {
        const subido = await jpegSolido(ancho, alto);

        const guardado = await subirYLeer(subido, 'image/jpeg');

        expect(await comprobarGuardado(guardado, subido)).toEqual({ ancho: finalAncho, alto: finalAlto });
      },
      60_000,
    );

    it('1921 × 1000 baja a 1920 de ancho', async () => {
      const subido = await jpegSolido(1921, 1000);

      const medidas = await comprobarGuardado(await subirYLeer(subido, 'image/jpeg'), subido);

      expect(medidas.ancho).toBe(1920);
      expect(Math.abs(medidas.alto - 1000)).toBeLessThanOrEqual(1);
    });
  });

  describe('criterio 25: sin metadatos, orientada y sin nada pegado', () => {
    it('un JPEG con GPS, comentario, XMP y perfil de color se guarda sin ninguno', async () => {
      const subido = await jpeg(1600, 1200, { gps: true, comentario: MARCA_SECRETA, xmp: MARCA_SECRETA, icc: true });
      const original = await sharp(subido).metadata();
      expect(original.exif, 'el JPEG de prueba no lleva EXIF').toBeDefined();
      expect(original.xmp, 'el JPEG de prueba no lleva XMP').toBeDefined();
      expect(original.icc, 'el JPEG de prueba no lleva ICC').toBeDefined();

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
      for (const texto of [MARCA_SECRETA, 'Exif', 'ns.adobe.com', 'ICC_PROFILE']) {
        expect(guardado.includes(Buffer.from(texto, 'latin1')), `lo guardado contiene ${texto}`).toBe(false);
      }
    });

    it('un PNG con ICC y trozos de texto se guarda como JPEG sin ellos', async () => {
      const subido = await pngConMetadatos(400, 300);
      expect(subido.includes(Buffer.from(MARCA_SECRETA))).toBe(true);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(guardado.includes(Buffer.from(MARCA_SECRETA))).toBe(false);
    });

    it('un JPEG con la orientación EXIF 6 se guarda girado, con los píxeles en su sitio', async () => {
      // Mitad izquierda roja y derecha azul; con la orientación 6 se ve girado 90°: rojo arriba y azul abajo.
      const mitad = { create: { width: 200, height: 200, channels: 3 as const, background: { r: 230, g: 10, b: 10 } } };
      const subido = await sharp({
        create: { width: 400, height: 200, channels: 3, background: { r: 10, g: 10, b: 230 } },
      })
        .composite([{ input: mitad, left: 0, top: 0 }])
        .jpeg({ quality: 95 })
        .withMetadata({ orientation: 6 })
        .toBuffer();
      expect((await sharp(subido).metadata()).orientation, 'el JPEG de prueba no lleva orientación').toBe(6);

      const guardado = await subirYLeer(subido, 'image/jpeg');

      expect(await comprobarGuardado(guardado, subido)).toEqual({ ancho: 200, alto: 400 });
      const [arriba, abajo] = [await pixelDe(guardado, 100, 50), await pixelDe(guardado, 100, 350)];
      expect(arriba[0], `arriba ${arriba.join(',')}`).toBeGreaterThan(180);
      expect(arriba[2]).toBeLessThan(80);
      expect(abajo[2], `abajo ${abajo.join(',')}`).toBeGreaterThan(180);
      expect(abajo[0]).toBeLessThan(80);
    });

    it('de un PNG animado queda el primer cuadro (rojo), no el segundo (azul)', async () => {
      const subido = pngAnimado(200, 150);

      const guardado = await subirYLeer(subido);

      expect(await comprobarGuardado(guardado, subido)).toEqual({ ancho: 200, alto: 150 });
      const [r, g, b] = await pixelDe(guardado, 100, 75);
      expect(r).toBeGreaterThan(230);
      expect(g).toBeLessThan(40);
      expect(b).toBeLessThan(40);
    });

    it('lo transparente queda en blanco', async () => {
      const subido = await pngTransparente(300, 200);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      const fondo = await pixelDe(guardado, 250, 150);
      for (const canal of fondo) expect(canal, `fondo ${fondo.join(',')}`).toBeGreaterThanOrEqual(250);
      const [r, g, b] = await pixelDe(guardado, 60, 60);
      expect(r).toBeGreaterThan(230);
      expect(g).toBeLessThan(40);
      expect(b).toBeLessThan(40);
    });

    it('un JPEG CMYK se guarda en sRGB', async () => {
      const subido = await jpegCmyk(400, 300);

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
    });

    it.each([
      ['un PNG políglota', () => pngTransparente(300, 200), 'image/png'],
      ['un JPEG con bytes pegados', () => jpegSolido(300, 200), 'image/jpeg'],
    ] as const)('%s: lo pegado no se guarda', async (_nombre, base, tipo) => {
      const subido = conBytesAlFinal(await base(), COLA_POLIGLOTA);
      expect(subido.includes(Buffer.from('<script>'))).toBe(true);

      const guardado = await subirYLeer(subido, tipo);

      await comprobarGuardado(guardado, subido);
      for (const texto of ['<script', '<html', MARCA_SECRETA, 'PK\u0003\u0004']) {
        expect(guardado.includes(Buffer.from(texto, 'latin1')), texto).toBe(false);
      }
    });

    it('la clave la genera el servidor: nada de lo que manda el cliente la cambia', async () => {
      const respuesta = await subirFondo(
        ctx,
        esc.cookies.superadmin,
        esc.e.A.id,
        'escritorio?clave=academias/x/fondos/mia.jpg&version=mia&nombre=../../mia',
        pngNegro(200, 200),
        {
          headers: {
            'x-clave': `academias/${esc.e.B.id}/fondos/escritorio-mia.jpg`,
            'content-disposition': 'attachment; filename="../../secreto.jpg"',
          },
        },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await leerFondo(esc.e.A.id, 'escritorio');
      expect(fila?.clave).toMatch(patronDeClaveDeFondo(esc.e.A.id, 'escritorio'));
      // El prefijo fijo `academias/` contiene «mia»: se busca lo enviado en todo lo que va después.
      expect((fila?.clave as string).replace(/^academias\//, '')).not.toMatch(/mia|secreto|\.\./);
      expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toEqual([fila?.clave]);
      expect(archivosDeFondo(ctx.raiz, esc.e.B.id)).toEqual([]);
    });
  });
});
