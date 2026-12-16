// spec: 022-logo-academia (pruebas protegidas)
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  archivosDeAcademia,
  archivosDeLogo,
  type AppLogo,
  COLA_POLIGLOTA,
  conBytesAlFinal,
  crearAppLogo,
  dimensionesDe,
  encabezadoDe,
  type EscenarioLogo,
  jpegCmyk,
  leerFilaLogo,
  leerLogoDeConfiguracion,
  MARCA_SECRETA,
  patronDeClaveDeLogo,
  pixelEn,
  pngAnimado,
  pngConMetadatos,
  pngConPaleta,
  pngEnGrises,
  pngNegro,
  pngSolido,
  pngTransparente,
  prepararEscenarioLogo,
  subirLogo,
  terminaEnIend,
  TROZOS_PROHIBIDOS,
  trozosDe,
} from '../../utilidades/escenario-logo';
import { archivosBajo, jpeg, leerArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 7 (crítico, PQ-2, DT-3), la recodificación: lo guardado nunca es el archivo subido; es un PNG nuevo generado por `sharp` con la orientación aplicada, de como mucho 512 píxeles en su lado mayor (sin agrandar), en sRGB de 8 bits por canal (PNG RGBA, tipo de color 6),
// con la transparencia conservada y sin metadatos: nada de EXIF (ni GPS), XMP, perfil ICC, comentarios ni trozos de texto del PNG (`tEXt`, `iTXt`, `zTXt`). De un PNG animado queda solo el primer cuadro. Los bytes que vengan después del final de la imagen (HTML, JavaScript o ZIP
// pegado) no llegan al archivo guardado: el PNG guardado termina exactamente en `IEND`.
// Criterio 8 (parte de la clave): la clave es `academias/{academiaId}/logo/logo-{version}.png`, la genera el servidor con la academia de la sesión y nada de lo que manda el cliente la cambia; la fila guarda `version`, `ancho`, `alto` y `bytes` del archivo guardado.
// Criterio 11: 200 con `{ logo: { ancho, alto, actualizadoEn } }` (estricto) con las dimensiones del PNG guardado, sin id de la academia, clave, versión ni `bytes`, y `Cache-Control: no-store`.
// Casos límite de la spec: 100 × 8000 se guarda de unos 6 × 512; 300 × 300 se guarda de 300 × 300; PNG con paleta y transparencia o en grises, PNG RGBA de 8 bits; JPEG CMYK, sRGB.
// Lecturas estrictas elegidas: «sin metadatos» es que el archivo no tiene ninguno de los trozos de `TROZOS_PROHIBIDOS` (texto, `eXIf`, `iCCP` y animación) y que `sharp` no lee de él `exif`, `icc`, `xmp`, `iptc` ni orientación; no se prohíben los trozos técnicos de `sharp` (`pHYs`, `sRGB`, `gAMA`…).

describe('criterios 7, 8 (clave) y 11: la imagen guardada', () => {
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

  /** Sube la imagen como administrador de A y devuelve lo guardado (los bytes del archivo de la fila). */
  async function subirYLeer(cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png' = 'image/png'): Promise<Buffer> {
    const respuesta = await subirLogo(ctx, esc.cookies.admin, cuerpo, { tipo, plazoMs: 20_000 });
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const fila = await leerFilaLogo(esc.e.A.id);
    expect(fila?.clave, 'logos_academia.clave').toBeTruthy();
    expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toEqual([fila?.clave]);
    return leerArchivoDeClave(ctx.raiz, fila?.clave as string);
  }

  /** Lo que vale para cualquier logo guardado. */
  async function comprobarGuardado(guardado: Buffer, subido: Buffer): Promise<void> {
    expect([...guardado.subarray(0, 8)], 'empieza con la firma del PNG').toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(terminaEnIend(guardado), 'el archivo termina exactamente en IEND').toBe(true);
    const encabezado = encabezadoDe(guardado);
    expect(encabezado.profundidad, 'bits por canal').toBe(8);
    expect(encabezado.tipoDeColor, 'tipo de color: RGBA').toBe(6);
    const tipos = trozosDe(guardado).trozos.map((trozo) => trozo.tipo);
    for (const prohibido of TROZOS_PROHIBIDOS)
      expect(tipos, `lo guardado lleva un trozo ${prohibido}`).not.toContain(prohibido);
    const metadatos = await sharp(guardado).metadata();
    expect(metadatos.format).toBe('png');
    expect(metadatos.space).toBe('srgb');
    expect(metadatos.hasAlpha).toBe(true);
    for (const metadato of ['exif', 'icc', 'iptc', 'xmp'] as const) {
      expect(metadatos[metadato], `lo guardado lleva ${metadato}`).toBeUndefined();
    }
    expect(metadatos.orientation, 'lo guardado lleva orientación').toBeUndefined();
    expect(Math.max(metadatos.width ?? 0, metadatos.height ?? 0)).toBeLessThanOrEqual(512);
    expect(guardado.equals(subido), 'lo guardado es el archivo original').toBe(false);
    for (const texto of [
      MARCA_SECRETA,
      'Exif',
      'ns.adobe.com',
      'COLA-',
      'PK\u0003\u0004',
      '<html',
      '<script',
      'POLIGLOTA',
      'alert(',
    ]) {
      expect(guardado.includes(Buffer.from(texto, 'latin1')), `lo guardado contiene ${JSON.stringify(texto)}`).toBe(
        false,
      );
    }
  }

  describe('criterio 7: sin metadatos y con la transparencia', () => {
    it('un PNG con transparencia se guarda como PNG RGBA de 8 bits con la transparencia conservada y a su mismo tamaño (300 × 200, no se agranda)', async () => {
      const subido = await pngTransparente(300, 200);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 300, alto: 200 });
      expect(await pixelEn(guardado, 60, 60), 'el cuadrado rojo sigue opaco').toEqual([255, 0, 0, 255]);
      expect((await pixelEn(guardado, 250, 150))[3], 'el fondo sigue transparente').toBe(0);
      expect((await pixelEn(guardado, 299, 199))[3], 'la esquina sigue transparente').toBe(0);
    });

    it('un PNG con transparencia de 1600 × 1200 se reduce a 512 × 384 y el fondo sigue transparente', async () => {
      const subido = await pngTransparente(1600, 1200);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 512, alto: 384 });
      expect((await pixelEn(guardado, 500, 370))[3]).toBe(0);
      expect((await pixelEn(guardado, 60, 60))[3]).toBe(255);
    });

    it('un JPEG con coordenadas GPS, comentario, XMP y perfil de color se guarda como PNG sin ninguno de ellos y a 512 × 384', async () => {
      const subido = await jpeg(1600, 1200, { gps: true, comentario: MARCA_SECRETA, xmp: MARCA_SECRETA, icc: true });
      const original = await sharp(subido).metadata();
      // Control de la propia prueba: lo subido sí lleva los metadatos.
      expect(original.exif, 'el JPEG de prueba no lleva EXIF').toBeDefined();
      expect(original.xmp, 'el JPEG de prueba no lleva XMP').toBeDefined();
      expect(original.icc, 'el JPEG de prueba no lleva perfil de color').toBeDefined();
      expect(subido.includes(Buffer.from(MARCA_SECRETA))).toBe(true);

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 512, alto: 384 });
    });

    it('un PNG con perfil ICC y trozos tEXt, iTXt y zTXt se guarda sin ninguno de ellos', async () => {
      const subido = await pngConMetadatos(400, 300);
      const tiposSubidos = trozosDe(subido).trozos.map((trozo) => trozo.tipo);
      // Control de la propia prueba: lo subido sí los lleva.
      for (const tipo of ['iCCP', 'tEXt', 'iTXt', 'zTXt'])
        expect(tiposSubidos, `el PNG de prueba no lleva ${tipo}`).toContain(tipo);
      expect(subido.includes(Buffer.from(MARCA_SECRETA))).toBe(true);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 400, alto: 300 });
    });

    it('un PNG animado (dos cuadros) se guarda solo con el primero: sin trozos de animación y con el color del primer cuadro (rojo), no el del segundo (azul)', async () => {
      const subido = pngAnimado(200, 150);
      expect(trozosDe(subido).trozos.map((trozo) => trozo.tipo)).toEqual([
        'IHDR',
        'acTL',
        'fcTL',
        'IDAT',
        'fcTL',
        'fdAT',
        'IEND',
      ]);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 200, alto: 150 });
      expect(await pixelEn(guardado, 100, 75)).toEqual([255, 0, 0, 255]);
    });

    it('un JPEG de 200 × 100 con la orientación EXIF 6 se guarda girado, de 100 × 200 y sin orientación ni EXIF', async () => {
      const subido = await jpeg(200, 100, { orientacion: 6 });
      expect((await sharp(subido).metadata()).orientation, 'el JPEG de prueba no lleva orientación').toBe(6);

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 100, alto: 200 });
    });

    it('un archivo políglota (un PNG válido con HTML, JavaScript y ZIP pegados después de IEND) se guarda solo como la imagen recodificada: sin un byte después de IEND', async () => {
      const subido = conBytesAlFinal(await pngTransparente(300, 200), COLA_POLIGLOTA);
      expect(subido.includes(Buffer.from('<script>'))).toBe(true);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 300, alto: 200 });
      await expect(sharp(guardado).toBuffer()).resolves.toBeInstanceOf(Buffer);
    });

    it('un JPEG con datos pegados después de su final (FF D9) se guarda como PNG sin ellos', async () => {
      const subido = await jpeg(500, 400, { despues: Buffer.from(`COLA-DEL-JPEG ${MARCA_SECRETA}`) });
      expect(subido.includes(Buffer.from('COLA-DEL-JPEG'))).toBe(true);

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
    });
  });

  describe('criterio 7: tamaño, formato y color', () => {
    it.each([
      ['1600 × 1200 (se reduce)', 1600, 1200, 512, 384],
      ['1200 × 1600 (se reduce, vertical)', 1200, 1600, 384, 512],
      ['512 × 512 (el borde)', 512, 512, 512, 512],
      ['300 × 300 (no se agranda)', 300, 300, 300, 300],
      ['100 × 100 (no se agranda)', 100, 100, 100, 100],
      ['3000 × 150 (se reduce con la proporción)', 3000, 150, 512, 26],
    ])(
      'un PNG de %s se guarda de %s × %s con la proporción conservada',
      async (_nombre, ancho, alto, anchoEsperado, altoEsperado) => {
        const guardado = await subirYLeer(await pngSolido(ancho, alto));

        const { ancho: anchoGuardado, alto: altoGuardado } = await dimensionesDe(guardado);
        expect(Math.abs(anchoGuardado - anchoEsperado)).toBeLessThanOrEqual(1);
        expect(Math.abs(altoGuardado - altoEsperado)).toBeLessThanOrEqual(1);
      },
    );

    it('un PNG de 100 × 8000 se acepta y se guarda de unos 6 × 512 (sin deformar)', async () => {
      const guardado = await subirYLeer(pngNegro(100, 8000, { profundidad: 1 }));

      const { ancho, alto } = await dimensionesDe(guardado);
      expect(alto).toBe(512);
      expect(Math.abs(ancho - 6)).toBeLessThanOrEqual(1);
    });

    it('un PNG con paleta y transparencia se guarda como PNG RGBA de 8 bits con la transparencia', async () => {
      const subido = await pngConPaleta(300, 200);
      expect(encabezadoDe(subido).tipoDeColor, 'el PNG de prueba no tiene paleta').toBe(3);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect((await pixelEn(guardado, 250, 150))[3]).toBe(0);
      expect((await pixelEn(guardado, 60, 60))[3]).toBe(255);
    });

    it('un PNG en escala de grises (sin alfa) se guarda como PNG RGBA de 8 bits', async () => {
      const subido = await pngEnGrises(300, 200);
      expect([0, 2]).toContain(encabezadoDe(subido).tipoDeColor);

      const guardado = await subirYLeer(subido);

      await comprobarGuardado(guardado, subido);
      expect((await pixelEn(guardado, 100, 100))[3]).toBe(255);
    });

    it('un PNG gris de 8 bits escrito a mano (el de la 005b, sin alfa) se guarda también RGBA', async () => {
      const guardado = await subirYLeer(pngNegro(250, 250));

      await comprobarGuardado(guardado, pngNegro(250, 250));
    });

    it('un JPEG CMYK se guarda como PNG RGBA en sRGB', async () => {
      const subido = await jpegCmyk(400, 300);
      expect((await sharp(subido).metadata()).space, 'el JPEG de prueba no es CMYK').toBe('cmyk');

      const guardado = await subirYLeer(subido, 'image/jpeg');

      await comprobarGuardado(guardado, subido);
      expect(await dimensionesDe(guardado)).toEqual({ ancho: 400, alto: 300 });
    });

    it('la imagen guardada conserva la imagen (no queda en blanco ni en negro): el color sigue siendo el de la imagen subida', async () => {
      const guardado = await subirYLeer(await jpeg(300, 300, { color: { r: 200, g: 40, b: 40 } }), 'image/jpeg');

      const [rojo, verde, azul, alfa] = await pixelEn(guardado, 150, 150);
      expect(rojo).toBeGreaterThan(170);
      expect(verde).toBeLessThan(80);
      expect(azul).toBeLessThan(80);
      expect(alfa).toBe(255);
    });
  });

  describe('criterios 8 y 11: la clave, la fila y la respuesta', () => {
    it('la clave es academias/{academia de la sesión}/logo/logo-{uuid}.png; la fila guarda la versión, el ancho, el alto y los bytes del archivo guardado; la carpeta solo tiene ese archivo', async () => {
      const respuesta = await subirLogo(ctx, esc.cookies.admin, await pngSolido(900, 600), { plazoMs: 20_000 });
      expect(respuesta.status, respuesta.texto).toBe(200);

      const fila = await leerFilaLogo(esc.e.A.id);
      expect(fila?.clave).toMatch(patronDeClaveDeLogo(esc.e.A.id));
      expect(fila?.clave).toBe(`academias/${esc.e.A.id}/logo/logo-${fila?.version}.png`);
      const archivo = leerArchivoDeClave(ctx.raiz, fila?.clave as string);
      expect(fila).toMatchObject({ ancho: 512, bytes: archivo.length, actualizado_por: esc.e.adminA.id });
      expect(Math.abs((fila?.alto ?? 0) - 341)).toBeLessThanOrEqual(1);
      expect(archivosBajo(ctx.raiz)).toEqual([fila?.clave]);
    });

    it('cada subida genera una clave y una versión nuevas, y solo queda el archivo de la última', async () => {
      const claves: string[] = [];
      const versiones: string[] = [];
      for (const lado of [120, 130, 140]) {
        const respuesta = await subirLogo(ctx, esc.cookies.admin, pngNegro(lado, lado));
        expect(respuesta.status, respuesta.texto).toBe(200);
        const fila = await leerFilaLogo(esc.e.A.id);
        claves.push(fila?.clave as string);
        versiones.push(fila?.version as string);
      }

      expect(new Set(claves).size, 'una clave por subida').toBe(3);
      expect(new Set(versiones).size, 'una versión por subida').toBe(3);
      expect(archivosBajo(ctx.raiz)).toEqual([claves[2]]);
    });

    it('nada de lo que manda el cliente (nombre de archivo, cabeceras, parámetros de la dirección) cambia la clave ni dónde se guarda', async () => {
      const malicioso = '../../../../etc/passwd';
      const ruta = `/api/configuracion/logo?clave=${encodeURIComponent(`academias/${esc.e.B.id}/logo/x.png`)}&nombre=${encodeURIComponent(malicioso)}&academiaId=${esc.e.B.id}`;

      const respuesta = await subirLogo(
        ctx,
        esc.cookies.admin,
        pngNegro(150, 150),
        {
          headers: {
            'content-disposition': `attachment; filename="${malicioso}"`,
            'x-file-name': malicioso,
            'x-academia-id': esc.e.B.id,
            'x-logo-clave': `academias/${esc.e.B.id}/logo/x.png`,
          },
        },
        ruta,
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await leerFilaLogo(esc.e.A.id);
      expect(fila?.clave).toMatch(patronDeClaveDeLogo(esc.e.A.id));
      expect(archivosBajo(ctx.raiz)).toEqual([fila?.clave]);
      expect(archivosDeAcademia(ctx.raiz, esc.e.B.id)).toEqual([]);
    });

    it('la respuesta 200 es estricta: { logo: { ancho, alto, actualizadoEn } } con las dimensiones del PNG guardado, la fecha en ISO 8601, no-store, y sin el id de la academia, la clave, la versión ni los bytes', async () => {
      const respuesta = await subirLogo(ctx, esc.cookies.admin, await pngSolido(1000, 400), { plazoMs: 20_000 });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.headers.get('cache-control')).toBe('no-store');
      expect(Object.keys(respuesta.body ?? {})).toEqual(['logo']);
      const logo = (respuesta.body as { logo: Record<string, unknown> }).logo;
      expect(Object.keys(logo).sort()).toEqual(['actualizadoEn', 'alto', 'ancho']);
      expect(logo['ancho']).toBe(512);
      expect(Math.abs((logo['alto'] as number) - 205)).toBeLessThanOrEqual(1);
      expect(typeof logo['actualizadoEn']).toBe('string');
      expect(logo['actualizadoEn']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
      expect(Number.isNaN(Date.parse(logo['actualizadoEn'] as string))).toBe(false);
      const fila = await leerFilaLogo(esc.e.A.id);
      for (const secreto of [
        esc.e.A.id,
        'academias/',
        'logo-',
        fila?.version as string,
        fila?.clave as string,
        'bytes',
        'version',
        'clave',
      ]) {
        expect(respuesta.texto, `la respuesta lleva ${secreto}`).not.toContain(secreto);
      }
      // Lo que responde la lectura de la configuración es lo mismo.
      const lectura = await leerLogoDeConfiguracion(ctx, esc.cookies.admin);
      expect(lectura.body).toEqual(respuesta.body);
    });
  });
});
