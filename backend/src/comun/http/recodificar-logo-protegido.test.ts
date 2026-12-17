// spec: 022-logo-academia (pruebas protegidas)
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  COLA_POLIGLOTA,
  conBytesAlFinal,
  dimensionesDe,
  encabezadoDe,
  imagenAjena,
  jpegCmyk,
  MARCA_SECRETA,
  pixelEn,
  pngAnimado,
  pngConMetadatos,
  pngConPaleta,
  pngEnGrises,
  pngNegro,
  pngSolido,
  pngTransparente,
  SVG_CON_FIRMA_PNG,
  SVG_PELIGROSO,
  terminaEnIend,
  TROZOS_PROHIBIDOS,
  trozosDe,
} from '../../../test/utilidades/escenario-logo';
import * as modulo from './recodificar-imagen';
import { recodificarImagen } from './recodificar-imagen';

interface LogoRecodificado {
  png: Buffer;
  ancho: number;
  alto: number;
}

/**
 * `recodificarLogo(cuerpo, tipo)` de `recodificar-imagen.ts` (contrato de la 022a, DT-3). Se llama por el espacio de nombres del módulo para que, mientras no exista, cada
 * prueba falle con un mensaje claro y no con un error de tipos.
 */
async function recodificarLogo(cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<LogoRecodificado> {
  const funcion = (modulo as Record<string, unknown>)['recodificarLogo'];
  if (typeof funcion !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 022a: "backend/src/comun/http/recodificar-imagen.ts" no exporta recodificarLogo.',
    );
  }
  return (funcion as (cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png') => Promise<LogoRecodificado>)(cuerpo, tipo);
}

// Criterios 6 y 7 (críticos, PQ-2, DT-3 a DT-5): `recodificarLogo(cuerpo, tipo)` valida la imagen con las mismas reglas que la foto (firma coherente con el tipo declarado, formato reconocido igual al declarado, `sharp` la decodifica, lados de 100 a 8000 píxeles y como mucho 40 megapíxeles, con los bordes incluidos)
// y devuelve `{ png, ancho, alto }`: un PNG nuevo de como mucho 512 píxeles en su lado mayor (sin agrandar ni deformar), RGBA de 8 bits por canal en sRGB, con la transparencia conservada, la orientación aplicada, sin metadatos (texto, EXIF, ICC), solo el primer cuadro de una imagen animada y ningún byte
// después del final de la imagen; `ancho` y `alto` son los del PNG devuelto. Cualquier fallo es el mismo 400 `IMAGEN_NO_VALIDA`. `recodificarImagen` (la foto y el comprobante) devuelve exactamente lo mismo que antes de la 022a.

const RECHAZO = { estado: 400, codigo: 'IMAGEN_NO_VALIDA' };

describe('criterio 7: recodificarLogo, lo que sale', () => {
  it('1000 × 500 sale de 512 × 256: un PNG real cuyo ancho y alto son los devueltos', async () => {
    const resultado = await recodificarLogo(await pngSolido(1000, 500), 'image/png');

    expect(Object.keys(resultado).sort()).toEqual(['alto', 'ancho', 'png']);
    expect(resultado.ancho).toBe(512);
    expect(resultado.alto).toBe(256);
    expect(Buffer.isBuffer(resultado.png)).toBe(true);
    expect(await dimensionesDe(resultado.png)).toEqual({ ancho: 512, alto: 256 });
    expect((await sharp(resultado.png).metadata()).format).toBe('png');
  });

  it.each([
    ['512 × 512 no cambia', 512, 512, 512, 512],
    ['300 × 200 no se agranda', 300, 200, 300, 200],
    ['100 × 100 (el mínimo) no se agranda', 100, 100, 100, 100],
    ['513 × 513 baja a 512 × 512', 513, 513, 512, 512],
    ['2048 × 1024 baja a 512 × 256', 2048, 1024, 512, 256],
    ['1024 × 2048 baja a 256 × 512', 1024, 2048, 256, 512],
  ])('%s', async (_nombre, ancho, alto, anchoEsperado, altoEsperado) => {
    const resultado = await recodificarLogo(await pngSolido(ancho, alto), 'image/png');

    expect({ ancho: resultado.ancho, alto: resultado.alto }).toEqual({ ancho: anchoEsperado, alto: altoEsperado });
    expect(await dimensionesDe(resultado.png)).toEqual({ ancho: anchoEsperado, alto: altoEsperado });
  });

  it('100 × 8000 se acepta y sale de unos 6 × 512, sin deformarse; 8000 × 100, de unos 512 × 6', async () => {
    const alto = await recodificarLogo(pngNegro(100, 8000, { profundidad: 1 }), 'image/png');
    const ancho = await recodificarLogo(pngNegro(8000, 100, { profundidad: 1 }), 'image/png');

    expect(alto.alto).toBe(512);
    expect(alto.ancho).toBeGreaterThanOrEqual(6);
    expect(alto.ancho).toBeLessThanOrEqual(7);
    expect(ancho.ancho).toBe(512);
    expect(ancho.alto).toBeGreaterThanOrEqual(6);
    expect(ancho.alto).toBeLessThanOrEqual(7);
    expect(await dimensionesDe(alto.png)).toEqual({ ancho: alto.ancho, alto: alto.alto });
  });

  it('una imagen de 8000 × 5000 (exactamente 40 megapíxeles) se acepta', async () => {
    const resultado = await recodificarLogo(pngNegro(8000, 5000, { profundidad: 1 }), 'image/png');

    expect(resultado.ancho).toBe(512);
    expect(resultado.alto).toBe(320);
  });

  it.each([
    ['PNG opaco RGB', () => pngSolido(300, 200), 'image/png'],
    ['PNG con transparencia', () => pngTransparente(300, 200), 'image/png'],
    ['PNG con paleta y transparencia', () => pngConPaleta(300, 200), 'image/png'],
    ['PNG en escala de grises', () => pngEnGrises(300, 200), 'image/png'],
    ['PNG de 1 bit', () => Promise.resolve(pngNegro(300, 200, { profundidad: 1 })), 'image/png'],
    ['PNG de 8 bits en gris sin alfa', () => Promise.resolve(pngNegro(300, 200)), 'image/png'],
    [
      'JPEG',
      () =>
        sharp({ create: { width: 300, height: 200, channels: 3, background: '#336699' } })
          .jpeg()
          .toBuffer(),
      'image/jpeg',
    ],
  ] as const)(
    '%s: sale siempre RGBA de 8 bits por canal (tipo de color 6, profundidad 8)',
    async (_nombre, crear, tipo) => {
      const { png } = await recodificarLogo(await crear(), tipo);

      expect(encabezadoDe(png)).toMatchObject({ profundidad: 8, tipoDeColor: 6 });
      const metadatos = await sharp(png).metadata();
      expect(metadatos.channels).toBe(4);
      expect(metadatos.hasAlpha).toBe(true);
      expect(metadatos.depth).toBe('uchar');
    },
  );

  it('la transparencia se conserva: el cuadrado rojo sigue opaco y la esquina sigue transparente, también al reducir', async () => {
    const pequeno = await recodificarLogo(await pngTransparente(300, 200), 'image/png');
    expect(await pixelEn(pequeno.png, 10 + 50, 10 + 50)).toEqual([255, 0, 0, 255]);
    expect((await pixelEn(pequeno.png, 299, 199))[3]).toBe(0);

    const grande = await recodificarLogo(await pngTransparente(1024, 1024), 'image/png');
    expect(grande.ancho).toBe(512);
    const [rojo, verde, azul, alfa] = await pixelEn(grande.png, 256 - 100, 256 - 100);
    expect(rojo).toBeGreaterThan(240);
    expect(verde).toBeLessThan(15);
    expect(azul).toBeLessThan(15);
    expect(alfa).toBe(255);
    expect((await pixelEn(grande.png, 511, 511))[3]).toBe(0);
  });

  it('una transparencia parcial (alfa 128) no se aplana contra ningún fondo', async () => {
    const semitransparente = await sharp({
      create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

    const { png } = await recodificarLogo(semitransparente, 'image/png');

    const [, , azul, alfa] = await pixelEn(png, 100, 100);
    expect(alfa).toBeGreaterThanOrEqual(126);
    expect(alfa).toBeLessThanOrEqual(129);
    expect(azul).toBeGreaterThan(250);
  });

  it('sin metadatos: un PNG con texto (tEXt, iTXt, zTXt) e ICC sale sin ninguno de esos trozos ni la marca, y solo con trozos de imagen', async () => {
    const subido = await pngConMetadatos(300, 200);
    expect(subido.includes(MARCA_SECRETA)).toBe(true);
    expect(trozosDe(subido).trozos.map((trozo) => trozo.tipo)).toEqual(
      expect.arrayContaining(['tEXt', 'iTXt', 'zTXt', 'iCCP']),
    );

    const { png } = await recodificarLogo(subido, 'image/png');

    const tipos = trozosDe(png).trozos.map((trozo) => trozo.tipo);
    for (const prohibido of TROZOS_PROHIBIDOS) expect(tipos).not.toContain(prohibido);
    expect(tipos[0]).toBe('IHDR');
    expect(tipos.at(-1)).toBe('IEND');
    expect(tipos).toContain('IDAT');
    expect(png.includes(MARCA_SECRETA)).toBe(false);
    const metadatos = await sharp(png).metadata();
    expect(metadatos.exif).toBeUndefined();
    expect(metadatos.icc).toBeUndefined();
    expect(metadatos.xmp).toBeUndefined();
  });

  it('sin metadatos: un JPEG con EXIF (descripción y coordenadas), XMP y perfil ICC sale sin ninguno', async () => {
    const subido = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#aa5500' } })
      .withExif({
        IFD0: { ImageDescription: MARCA_SECRETA, Copyright: MARCA_SECRETA },
        IFD3: { GPSLatitudeRef: 'S', GPSLongitudeRef: 'W' },
      })
      .withIccProfile('p3')
      .jpeg()
      .toBuffer();
    expect(subido.includes(MARCA_SECRETA)).toBe(true);

    const { png } = await recodificarLogo(subido, 'image/jpeg');

    expect(png.includes(MARCA_SECRETA)).toBe(false);
    const metadatos = await sharp(png).metadata();
    expect(metadatos.exif).toBeUndefined();
    expect(metadatos.icc).toBeUndefined();
    expect(
      trozosDe(png)
        .trozos.map((trozo) => trozo.tipo)
        .filter((tipo) => TROZOS_PROHIBIDOS.includes(tipo)),
    ).toEqual([]);
  });

  it('la orientación se aplica: un JPEG de 300 × 100 con la orientación 6 de EXIF sale de 100 × 300', async () => {
    const subido = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#2255aa' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(subido).metadata()).orientation).toBe(6);

    const resultado = await recodificarLogo(subido, 'image/jpeg');

    expect({ ancho: resultado.ancho, alto: resultado.alto }).toEqual({ ancho: 100, alto: 300 });
    expect(await dimensionesDe(resultado.png)).toEqual({ ancho: 100, alto: 300 });
  });

  it('un PNG animado queda con su primer cuadro y sin ningún trozo de animación', async () => {
    const { png } = await recodificarLogo(pngAnimado(200, 200), 'image/png');

    const tipos = trozosDe(png).trozos.map((trozo) => trozo.tipo);
    for (const prohibido of ['acTL', 'fcTL', 'fdAT']) expect(tipos).not.toContain(prohibido);
    expect(await pixelEn(png, 100, 100)).toEqual([255, 0, 0, 255]);
    expect((await sharp(png).metadata()).pages ?? 1).toBe(1);
  });

  it('un JPEG CMYK se convierte a sRGB (tres colores más alfa) y conserva el tono dominante', async () => {
    const { png } = await recodificarLogo(await jpegCmyk(300, 200), 'image/jpeg');

    const metadatos = await sharp(png).metadata();
    expect(metadatos.space).toBe('srgb');
    expect(metadatos.channels).toBe(4);
    const [rojo, , azul] = await pixelEn(png, 150, 100);
    expect(azul).toBeGreaterThan(rojo);
  });

  it('los bytes pegados después del final de la imagen (HTML, JavaScript, ZIP) no llegan al resultado, que termina exactamente en IEND', async () => {
    const limpio = await pngSolido(300, 200);
    const conCola = conBytesAlFinal(limpio, COLA_POLIGLOTA);
    expect(conCola.includes('POLIGLOTA')).toBe(true);

    const resultado = await recodificarLogo(conCola, 'image/png');
    const dePrueba = await recodificarLogo(limpio, 'image/png');

    expect(terminaEnIend(resultado.png)).toBe(true);
    expect(resultado.png.includes('POLIGLOTA')).toBe(false);
    expect(resultado.png.includes(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(false);
    expect(resultado.png.includes(MARCA_SECRETA)).toBe(false);
    expect(resultado.png.equals(dePrueba.png)).toBe(true);
  });

  it('el resultado no es el archivo subido: ni los mismos bytes ni el mismo tamaño en un PNG ya pequeño con metadatos', async () => {
    const subido = await pngConMetadatos(300, 200);

    const { png } = await recodificarLogo(subido, 'image/png');

    expect(png.equals(subido)).toBe(false);
    expect(png.length).not.toBe(subido.length);
  });
});

describe('criterio 6: recodificarLogo, lo que rechaza (400 IMAGEN_NO_VALIDA, siempre el mismo)', () => {
  const rechaza = async (cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png') => {
    await expect(recodificarLogo(cuerpo, tipo)).rejects.toMatchObject(RECHAZO);
  };

  it('un SVG, también con la firma de un PNG delante o declarado como PNG o JPEG', async () => {
    await rechaza(SVG_PELIGROSO, 'image/png');
    await rechaza(SVG_PELIGROSO, 'image/jpeg');
    await rechaza(SVG_CON_FIRMA_PNG, 'image/png');
  });

  it.each(['gif', 'webp', 'tiff', 'avif'] as const)(
    'una imagen %s válida, declarada como PNG o como JPEG',
    async (formato) => {
      const imagen = await imagenAjena(formato);

      await rechaza(imagen, 'image/png');
      await rechaza(imagen, 'image/jpeg');
    },
  );

  it('el formato real distinto del declarado: un PNG declarado como JPEG y un JPEG declarado como PNG', async () => {
    const jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#336699' } })
      .jpeg()
      .toBuffer();

    await rechaza(await pngSolido(200, 200), 'image/jpeg');
    await rechaza(jpeg, 'image/png');
  });

  it('un cuerpo vacío, bytes al azar, solo la firma y una imagen cortada', async () => {
    const completo = await pngSolido(400, 400);
    const jpeg = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#336699' } })
      .jpeg()
      .toBuffer();

    await rechaza(Buffer.alloc(0), 'image/png');
    await rechaza(Buffer.from('esto no es una imagen'), 'image/png');
    await rechaza(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png');
    await rechaza(completo.subarray(0, Math.floor(completo.length / 2)), 'image/png');
    await rechaza(jpeg.subarray(0, Math.floor(jpeg.length / 2)), 'image/jpeg');
  });

  it.each([
    ['99 × 200', 99, 200],
    ['200 × 99', 200, 99],
    ['99 × 99', 99, 99],
    ['8001 × 100', 8001, 100],
    ['100 × 8001', 100, 8001],
    ['8000 × 5001 (más de 40 megapíxeles)', 8000, 5001],
    ['8001 × 8001', 8001, 8001],
  ])('una imagen de %s está fuera de los límites', async (_nombre, ancho, alto) => {
    await rechaza(pngNegro(ancho, alto, { profundidad: 1 }), 'image/png');
  });

  it('los bordes se aceptan: 100 × 100, 100 × 8000 y 8000 × 100', async () => {
    for (const [ancho, alto] of [
      [100, 100],
      [100, 8000],
      [8000, 100],
    ] as const) {
      const resultado = await recodificarLogo(pngNegro(ancho, alto, { profundidad: 1 }), 'image/png');
      expect(Buffer.isBuffer(resultado.png), `${ancho} × ${alto}`).toBe(true);
    }
  });

  it('el rechazo no filtra detalles: el mismo mensaje y sin detalles para cualquier causa', async () => {
    const errores: unknown[] = [];
    for (const [cuerpo, tipo] of [
      [SVG_CON_FIRMA_PNG, 'image/png'],
      [Buffer.alloc(0), 'image/png'],
      [pngNegro(99, 99), 'image/png'],
      [await imagenAjena('gif'), 'image/png'],
    ] as const) {
      errores.push(await recodificarLogo(cuerpo, tipo).catch((error: unknown) => error));
    }

    const mensajes = new Set(
      errores.map((error) => JSON.stringify((error as { getResponse(): unknown }).getResponse())),
    );
    expect(mensajes.size).toBe(1);
    expect([...mensajes][0]).not.toContain('detalles');
  });
});

describe('criterio 7: recodificarImagen devuelve lo mismo que antes de la 022a', () => {
  const antes = (cuerpo: Buffer, ladoMaximo: number) =>
    sharp(cuerpo, { limitInputPixels: 40_000_000, failOn: 'error' })
      .rotate()
      .resize({ width: ladoMaximo, height: ladoMaximo, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();

  it.each([
    ['un PNG opaco de 1000 × 500 a 800', () => pngSolido(1000, 500), 'image/png', 800],
    [
      'un PNG transparente de 1200 × 900 a 800 (se aplana sobre blanco)',
      () => pngTransparente(1200, 900),
      'image/png',
      800,
    ],
    ['un PNG de 300 × 200 a 2000 (no se agranda)', () => pngSolido(300, 200), 'image/png', 2000],
    ['un PNG con paleta de 500 × 400 a 800', () => pngConPaleta(500, 400), 'image/png', 800],
    [
      'un JPEG de 3000 × 2000 a 1600',
      () =>
        sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } })
          .jpeg()
          .toBuffer(),
      'image/jpeg',
      1600,
    ],
  ] as const)('%s: los mismos bytes que con la cadena de siempre', async (_nombre, crear, tipo, lado) => {
    const cuerpo = await crear();

    const resultado = await recodificarImagen(cuerpo, tipo, lado);

    expect(resultado.equals(await antes(cuerpo, lado))).toBe(true);
    const metadatos = await sharp(resultado).metadata();
    expect(metadatos.format).toBe('jpeg');
    expect(Math.max(metadatos.width ?? 0, metadatos.height ?? 0)).toBeLessThanOrEqual(lado);
    expect(metadatos.exif).toBeUndefined();
  });

  it('sigue rechazando con el mismo 400 IMAGEN_NO_VALIDA un SVG con firma, un formato ajeno, una imagen pequeña y una cortada', async () => {
    const completo = await pngSolido(400, 400);

    for (const [cuerpo, tipo] of [
      [SVG_CON_FIRMA_PNG, 'image/png'],
      [await imagenAjena('gif'), 'image/png'],
      [await pngSolido(99, 300), 'image/png'],
      [pngNegro(8000, 5001, { profundidad: 1 }), 'image/png'],
      [completo.subarray(0, 100), 'image/png'],
      [await pngSolido(200, 200), 'image/jpeg'],
    ] as const) {
      await expect(recodificarImagen(cuerpo, tipo, 800)).rejects.toMatchObject(RECHAZO);
    }
  });
});
