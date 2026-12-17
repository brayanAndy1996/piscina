// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  archivosDeLogo,
  type AppLogo,
  cabeceraDe,
  codigoDeLogo,
  COLA_POLIGLOTA,
  crearAppLogo,
  type EscenarioLogo,
  imagenAjena,
  instantaneaDeLogo,
  leerFilaLogo,
  pngNegro,
  pngTransparente,
  prepararEscenarioLogo,
  SVG_CON_FIRMA_PNG,
  SVG_PELIGROSO,
  sembrarLogo,
  subirLogo,
  TAMANO_MAXIMO,
} from '../../utilidades/escenario-logo';
import { archivosBajo, FIRMA_JPEG, FIRMA_PNG, jpeg } from '../../utilidades/inscripciones-005b';

// Criterio 5 (crítico, PQ-2, DT-5), el orden de las comprobaciones de `PUT /api/configuracion/logo`; la primera que falla decide: (a) sesión, academia activa, contraseña y permiso, sin leer el cuerpo; (b) tipo (`image/jpeg` o `image/png`, sin parámetros) y
// codificación (falta o `identity`): si no, 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo; (c) tamaño: más de 5 242 880 bytes es 413 `CARGA_EXCESIVA`, un `Content-Length` mayor se rechaza sin leer nada, sin `Content-Length` el cuerpo deja de leerse al pasar el límite y
// exactamente 5 242 880 sigue; (e) la imagen (criterio 6). El caso (d), el administrador desactivado entre la sesión y la escritura, está en `guardar-y-borrar.test.ts` (criterio 8). La ruta no cuenta en `LIMITES_PUBLICOS` (está en `limite.test.ts`).
// Criterio 6 (crítico): 400 `IMAGEN_NO_VALIDA` con el mismo cuerpo `{ codigo, mensaje }` en todos los casos, sin escribir, guardar ni auditar, si el cuerpo está vacío, su firma no es la del tipo declarado, `sharp` no lo decodifica (también una imagen cortada) o lo reconoce
// como otro formato, o un lado mide menos de 100 o más de 8000 píxeles o tiene más de 40 megapíxeles; los límites incluyen el borde. Quedan fuera SVG (también declarado como `image/png` o con la firma PNG delante), GIF, WebP, AVIF, HEIC, BMP, ICO, TIFF y PDF.
// Lecturas estrictas elegidas: «sin leer el cuerpo» es que la API responde aunque el cuerpo declarado (`Content-Length`) nunca se envíe (plazo de 5 s); «el mismo cuerpo» es que el texto de la respuesta es idéntico en todos los rechazos por la imagen; un PNG válido con un SVG
// o HTML pegado después de `IEND` no es una imagen inválida (criterio 7: se acepta y lo pegado no se guarda; está en `recodificacion.test.ts`); lo que sí se rechaza es un SVG con la firma PNG delante.

describe('criterios 5 y 6: orden de las comprobaciones y validación de la imagen', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;

  beforeAll(async () => {
    ctx = await crearAppLogo();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
    await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function estado() {
    return JSON.stringify({
      filaA: await instantaneaDeLogo(esc.e.A.id),
      auditoriaA: await leerAuditoriaDeAcademia(esc.e.A.id),
      archivos: archivosBajo(ctx.raiz),
    });
  }
  const subir = (cuerpo: Buffer, opciones: Parameters<typeof subirLogo>[3] = {}, cookie = esc.cookies.admin) =>
    subirLogo(ctx, cookie, cuerpo, { plazoMs: 8000, ...opciones });

  describe('criterio 5: tipo y codificación (b)', () => {
    it('el permiso decide antes que el tipo y el tamaño: una secretaria con un tipo inválido y un cuerpo de 6 MB declarado recibe 403 SIN_PERMISO', async () => {
      const respuesta = await subir(
        pngNegro(100, 100),
        { tipo: 'text/plain', largoDeclarado: TAMANO_MAXIMO + 1 },
        esc.cookies.secretaria,
      );

      expect(respuesta.status).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('SIN_PERMISO');
    });

    it.each([
      ['sin Content-Type', null],
      ['text/plain', 'text/plain'],
      ['application/json', 'application/json'],
      ['application/octet-stream', 'application/octet-stream'],
      ['image/gif', 'image/gif'],
      ['image/webp', 'image/webp'],
      ['image/svg+xml', 'image/svg+xml'],
      ['image/avif', 'image/avif'],
      ['image/heic', 'image/heic'],
      ['multipart/form-data; boundary=x', 'multipart/form-data; boundary=x'],
    ])('un cuerpo PNG válido con el tipo %s responde 400 IMAGEN_NO_VALIDA y no cambia nada', async (_nombre, tipo) => {
      const antes = await estado();

      const respuesta = await subir(pngNegro(200, 200), { tipo });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
      expect(await estado()).toBe(antes);
    });

    it('el tipo se juzga antes que el tamaño y sin leer el cuerpo: un tipo inválido con 6 MB declarados y sin enviar responde 400, no 413', async () => {
      const respuesta = await subir(pngNegro(100, 100), {
        tipo: 'text/plain',
        largoDeclarado: TAMANO_MAXIMO + 1,
        plazoMs: 5000,
      });

      expect(respuesta.status).toBe(400);
      expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
    });

    it.each(['image/png', 'IMAGE/PNG', 'image/png; charset=binary', ' image/png ;x=y'])(
      'el tipo %s (con parámetros o en mayúsculas) se acepta como PNG',
      async (tipo) => {
        const respuesta = await subir(pngNegro(200, 200), { tipo });

        expect(respuesta.status, respuesta.texto).toBe(200);
      },
    );

    it('un JPEG declarado image/jpeg se acepta (200)', async () => {
      const respuesta = await subir(await jpeg(400, 300), { tipo: 'image/jpeg' });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it.each(['gzip', 'br', 'deflate', 'compress', 'identity, gzip'])(
      'Content-Encoding %s responde 400 IMAGEN_NO_VALIDA sin leer el cuerpo (con 6 MB declarados y sin enviar) y no cambia nada',
      async (codificacion) => {
        const antes = await estado();

        const respuesta = await subir(pngNegro(100, 100), {
          codificacion,
          largoDeclarado: TAMANO_MAXIMO + 1,
          plazoMs: 5000,
        });

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDeLogo(respuesta)).toBe('IMAGEN_NO_VALIDA');
        expect(await estado()).toBe(antes);
      },
    );

    it.each(['identity', ' Identity '])('Content-Encoding %s se acepta', async (codificacion) => {
      const respuesta = await subir(pngNegro(200, 200), { codificacion });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  describe('criterio 5: tamaño (c)', () => {
    it('un Content-Length de 5 242 881 se rechaza con 413 CARGA_EXCESIVA sin leer nada (el cuerpo no se envía) y no cambia nada', async () => {
      const antes = await estado();

      const respuesta = await subir(pngNegro(100, 100), { largoDeclarado: TAMANO_MAXIMO + 1, plazoMs: 5000 });

      expect(respuesta.status, respuesta.texto).toBe(413);
      expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
      expect(await estado()).toBe(antes);
    });

    it('el tamaño se juzga antes que la imagen: 6 MB declarados con un cuerpo que no es una imagen responden 413, no 400', async () => {
      const respuesta = await subir(Buffer.from('basura'), { largoDeclarado: 6 * 1024 * 1024, plazoMs: 5000 });

      expect(respuesta.status).toBe(413);
      expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
    });

    it('sin Content-Length (cuerpo troceado), un cuerpo de 5 242 881 bytes se corta al pasar el límite con 413 CARGA_EXCESIVA y no cambia nada', async () => {
      const antes = await estado();
      const cuerpo = pngNegro(200, 200, { despues: Buffer.alloc(TAMANO_MAXIMO + 1) }).subarray(0, TAMANO_MAXIMO + 1);

      const respuesta = await subir(cuerpo, { troceado: true, plazoMs: 15_000 });

      expect(respuesta.status, respuesta.texto).toBe(413);
      expect(codigoDeLogo(respuesta)).toBe('CARGA_EXCESIVA');
      expect(await estado()).toBe(antes);
    });

    it('exactamente 5 242 880 bytes (un PNG válido con relleno después del final) sigue adelante: 200 y el logo queda guardado', async () => {
      const base = pngNegro(200, 200);
      const cuerpo = Buffer.concat([base, Buffer.alloc(TAMANO_MAXIMO - base.length)]);
      expect(cuerpo.length).toBe(TAMANO_MAXIMO);

      const respuesta = await subir(cuerpo, { plazoMs: 20_000 });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 200, alto: 200 });
    });

    it('exactamente 5 242 880 bytes sin Content-Length (troceado) también sigue adelante', async () => {
      const base = pngNegro(200, 200);
      const cuerpo = Buffer.concat([base, Buffer.alloc(TAMANO_MAXIMO - base.length)]);

      const respuesta = await subir(cuerpo, { troceado: true, plazoMs: 20_000 });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  describe('criterio 6: imágenes que no valen (400 IMAGEN_NO_VALIDA, el mismo cuerpo, sin escribir, guardar ni auditar)', () => {
    type Caso = [nombre: string, cuerpo: () => Promise<Buffer> | Buffer, tipo: 'image/png' | 'image/jpeg'];

    const casos: Caso[] = [
      ['un cuerpo vacío (PNG)', () => Buffer.alloc(0), 'image/png'],
      ['un cuerpo vacío (JPEG)', () => Buffer.alloc(0), 'image/jpeg'],
      ['texto que no es una imagen', () => Buffer.from('hola, esto no es una imagen'), 'image/png'],
      ['solo la firma del PNG', () => FIRMA_PNG, 'image/png'],
      ['solo la firma del JPEG', () => FIRMA_JPEG, 'image/jpeg'],
      ['un PNG válido declarado como image/jpeg', () => pngNegro(200, 200), 'image/jpeg'],
      ['un JPEG válido declarado como image/png', () => jpeg(200, 200), 'image/png'],
      ['un SVG declarado como image/png', () => SVG_PELIGROSO, 'image/png'],
      ['un SVG declarado como image/jpeg', () => SVG_PELIGROSO, 'image/jpeg'],
      ['un SVG con la firma del PNG delante', () => SVG_CON_FIRMA_PNG, 'image/png'],
      ['un GIF real declarado como image/png', () => imagenAjena('gif'), 'image/png'],
      ['un GIF real declarado como image/jpeg', () => imagenAjena('gif'), 'image/jpeg'],
      [
        'un GIF renombrado (firma GIF89a con el tipo image/png)',
        () => Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1'),
        'image/png',
      ],
      ['un WebP real declarado como image/png', () => imagenAjena('webp'), 'image/png'],
      ['un AVIF real declarado como image/png', () => imagenAjena('avif'), 'image/png'],
      ['un TIFF real declarado como image/png', () => imagenAjena('tiff'), 'image/png'],
      [
        'un HEIC (firma ftyp heic) declarado como image/jpeg',
        () => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(64)]),
        'image/jpeg',
      ],
      [
        'un BMP declarado como image/png',
        () => Buffer.concat([Buffer.from('BM', 'latin1'), Buffer.alloc(80)]),
        'image/png',
      ],
      [
        'un ICO declarado como image/png',
        () => Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0]), Buffer.alloc(80)]),
        'image/png',
      ],
      [
        'un PDF declarado como image/png',
        () => Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1'),
        'image/png',
      ],
      ['un PDF declarado como image/jpeg', () => Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1'), 'image/jpeg'],
      [
        'una página HTML declarada como image/png',
        () => Buffer.from('<html><script>alert(1)</script></html>', 'utf8'),
        'image/png',
      ],
      [
        'un PNG cortado (le faltan los últimos bytes)',
        async () => (await pngTransparente(300, 200)).subarray(0, -40),
        'image/png',
      ],
      [
        'un PNG cortado a la mitad',
        async () => {
          const p = await pngTransparente(300, 200);
          return p.subarray(0, Math.floor(p.length / 2));
        },
        'image/png',
      ],
      [
        'un JPEG cortado a la mitad',
        async () => {
          const j = await jpeg(400, 300);
          return j.subarray(0, Math.floor(j.length / 2));
        },
        'image/jpeg',
      ],
      ['un PNG con un lado de 99 píxeles (99 × 100)', () => pngNegro(99, 100), 'image/png'],
      ['un PNG con un lado de 99 píxeles (100 × 99)', () => pngNegro(100, 99), 'image/png'],
      ['un PNG de 99 × 99', () => pngNegro(99, 99), 'image/png'],
      ['un PNG de 8001 × 100', () => pngNegro(8001, 100, { profundidad: 1 }), 'image/png'],
      ['un PNG de 100 × 8001', () => pngNegro(100, 8001, { profundidad: 1 }), 'image/png'],
      ['un PNG de 8000 × 5001 (más de 40 megapíxeles)', () => pngNegro(8000, 5001, { profundidad: 1 }), 'image/png'],
      ['un PNG de 7000 × 6000 (42 megapíxeles)', () => pngNegro(7000, 6000, { profundidad: 1 }), 'image/png'],
      ['un JPEG de 99 × 120', () => jpeg(99, 120), 'image/jpeg'],
    ];

    it('ninguno de los casos se acepta: todos responden 400 IMAGEN_NO_VALIDA con exactamente el mismo cuerpo, sin Cache-Control distinto de no-store, y no cambian la fila, el almacén ni la auditoría', async () => {
      const antes = await estado();
      const cuerpos = new Set<string>();

      for (const [nombre, cuerpo, tipo] of casos) {
        const respuesta = await subir(await cuerpo(), { tipo, plazoMs: 20_000 });

        expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(codigoDeLogo(respuesta), nombre).toBe('IMAGEN_NO_VALIDA');
        expect(Object.keys(respuesta.body ?? {}).sort(), nombre).toEqual(['codigo', 'mensaje']);
        expect(cabeceraDe(respuesta, 'cache-control'), nombre).toBe('no-store');
        cuerpos.add(respuesta.texto);
      }

      expect([...cuerpos], 'el mensaje distingue por qué se rechazó la imagen').toHaveLength(1);
      expect(await estado()).toBe(antes);
    });
  });

  describe('criterio 6: los bordes que sí se aceptan', () => {
    it.each([
      ['100 × 100', 100, 100],
      ['100 × 8000', 100, 8000],
      ['8000 × 100', 8000, 100],
      ['8000 × 5000 (exactamente 40 megapíxeles)', 8000, 5000],
      ['3000 × 2000', 3000, 2000],
    ])('un PNG de %s se acepta (200)', async (_nombre, ancho, alto) => {
      const respuesta = await subir(pngNegro(ancho, alto, { profundidad: 1 }), { plazoMs: 30_000 });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((await leerFilaLogo(esc.e.A.id))?.ancho).toBeLessThanOrEqual(512);
    });

    it('un JPEG de 100 × 100 se acepta (200)', async () => {
      const respuesta = await subir(await jpeg(100, 100), { tipo: 'image/jpeg' });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('un PNG válido con HTML, JavaScript o ZIP pegado después de IEND no es una imagen inválida: se acepta y lo pegado no se guarda (criterio 7)', async () => {
      const respuesta = await subir(pngNegro(200, 200, { despues: COLA_POLIGLOTA }));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toHaveLength(1);
    });
  });
});
