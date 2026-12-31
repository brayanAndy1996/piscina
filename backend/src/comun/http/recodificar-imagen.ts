import {
  FONDO_LADO_GUARDADO,
  FOTO_LADO_MAXIMO,
  FOTO_LADO_MINIMO,
  FOTO_PIXELES_MAXIMOS,
  type FotoTipo,
  LOGO_LADO_GUARDADO,
  type LogoTipo,
  QR_YAPE_LADO_GUARDADO,
} from '@aquagestion/contratos';
import sharp from 'sharp';
import { imagenNoValida } from './cuerpo-imagen';

// `sharp` guarda en memoria las últimas operaciones por defecto: en un servidor que recibe imágenes de desconocidos no sirve de nada.
sharp.cache(false);

/** Las firmas de los primeros bytes: lo que dice ser el archivo tiene que coincidir con el tipo que declara el cliente (criterio 34 g de 005). */
const FIRMA_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FORMATO_DE_SHARP: Readonly<Record<FotoTipo, string>> = { 'image/jpeg': 'jpeg', 'image/png': 'png' };
const CALIDAD_JPEG = 85;
const CALIDAD_JPEG_RAPIDA = 80;

/**
 * Valida una imagen subida por una persona y la vuelve a codificar (criterios 34 g y 35 de 005; 40 de 007): firma coherente con el tipo
 * declarado, que `sharp` la decodifique (también una cortada), lados de 100 a 8000 píxeles y como mucho 40 megapíxeles, tal como vienen en el
 * archivo (antes de la orientación). Sale un JPEG de como mucho `ladoMaximo` píxeles de lado mayor (sin agrandar), con la orientación aplicada
 * y sin metadatos (`sharp` no copia ninguno si no se le pide): lo guardado nunca es el archivo subido. Cualquier fallo, de lo que sea, es el
 * mismo 400 `IMAGEN_NO_VALIDA`. La usan la foto del alumno (800 píxeles) y el comprobante de pago (2000 píxeles, para que el número se lea).
 */
export async function recodificarImagen(cuerpo: Buffer, tipo: FotoTipo, ladoMaximo: number): Promise<Buffer> {
  try {
    const imagen = await abrirImagenValida(cuerpo, tipo);
    return await imagen
      .rotate()
      .resize({ width: ladoMaximo, height: ladoMaximo, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .jpeg({ quality: CALIDAD_JPEG, mozjpeg: true })
      .toBuffer();
  } catch {
    throw imagenNoValida();
  }
}

/** Un logo ya recodificado: el PNG que se guarda y sus medidas, que son las del PNG devuelto (spec 022a, criterio 11). */
export interface LogoRecodificado {
  readonly png: Buffer;
  readonly ancho: number;
  readonly alto: number;
}

/**
 * Valida el logo que sube el administrador y lo vuelve a codificar (criterios 6 y 7 de 022a; DT-3 a DT-5). La validación es la misma de `recodificarImagen` (firma coherente con el tipo
 * declarado, formato reconocido igual al declarado, `sharp` la decodifica, también una cortada, lados de 100 a 8000 píxeles y como mucho 40 megapíxeles, tal como vienen en el archivo).
 * Sale un PNG nuevo de como mucho `LOGO_LADO_GUARDADO` píxeles de lado mayor (sin agrandar), con la orientación aplicada, en sRGB de 8 bits por canal con canal alfa (la transparencia
 * se conserva: no se aplana) y sin metadatos (`sharp` no copia ninguno si no se le pide: ni EXIF, ni XMP, ni ICC, ni texto del PNG). De una imagen con varios cuadros queda el primero, y
 * los bytes que vengan después del final de la imagen no llegan al resultado. Cualquier fallo, de lo que sea, es el mismo 400 `IMAGEN_NO_VALIDA`.
 */
export async function recodificarLogo(cuerpo: Buffer, tipo: LogoTipo): Promise<LogoRecodificado> {
  try {
    const imagen = await abrirImagenValida(cuerpo, tipo, { pages: 1 });
    const { data, info } = await imagen
      .rotate()
      .resize({ width: LOGO_LADO_GUARDADO, height: LOGO_LADO_GUARDADO, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .ensureAlpha()
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer({ resolveWithObject: true });
    return { png: data, ancho: info.width, alto: info.height };
  } catch {
    throw imagenNoValida();
  }
}

/** Un QR de Yape ya recodificado: el PNG que se guarda y sus medidas, que son las del PNG devuelto (lote 037b, criterio 6.2). */
export type QrYapeRecodificado = LogoRecodificado;

/**
 * Valida el QR de Yape que sube el administrador y lo vuelve a codificar (criterio 6.2 del lote 037b). La validación es la misma del logo (mismos límites de entrada).
 * Cambia lo que sale: un PNG sin pérdida (sin paleta) de como mucho `QR_YAPE_LADO_GUARDADO` píxeles de lado mayor (sin agrandar), con la orientación aplicada **antes** de
 * quitar los metadatos, aplanado sobre blanco y sin canal alfa (un fondo transparente se vería negro en algunos lectores), en sRGB de 8 bits, sin metadatos, solo el primer
 * cuadro y sin bytes después del final. Cualquier fallo, de lo que sea, es el mismo 400 `IMAGEN_NO_VALIDA`.
 */
export async function recodificarQrYape(cuerpo: Buffer, tipo: LogoTipo): Promise<QrYapeRecodificado> {
  try {
    const imagen = await abrirImagenValida(cuerpo, tipo, { pages: 1 });
    const { data, info } = await imagen
      .rotate()
      .resize({ width: QR_YAPE_LADO_GUARDADO, height: QR_YAPE_LADO_GUARDADO, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .png({ compressionLevel: 9, adaptiveFiltering: true, palette: false })
      .toBuffer({ resolveWithObject: true });
    return { png: data, ancho: info.width, alto: info.height };
  } catch {
    throw imagenNoValida();
  }
}

/** Un fondo ya recodificado: el JPEG que se guarda y sus medidas, que son las del JPEG devuelto (spec 048b, criterio 25). */
export interface FondoRecodificado {
  readonly jpeg: Buffer;
  readonly ancho: number;
  readonly alto: number;
}

/**
 * Valida la imagen de fondo que sube el Superadmin y la vuelve a codificar (criterios 24 y 25 de 048b). La validación es la misma de `recodificarImagen`. Sale un JPEG nuevo de
 * como mucho `FONDO_LADO_GUARDADO` píxeles de lado mayor (sin agrandar), con la orientación aplicada, en sRGB, con lo transparente en blanco y sin metadatos (`sharp` no copia
 * ninguno si no se le pide). De una imagen con varios cuadros queda el primero, y los bytes que vengan después del final no llegan al resultado. Cualquier fallo es el mismo 400
 * `IMAGEN_NO_VALIDA`.
 */
export async function recodificarFondo(cuerpo: Buffer, tipo: FotoTipo): Promise<FondoRecodificado> {
  try {
    const imagen = await abrirImagenValida(cuerpo, tipo, { pages: 1 });
    const { data, info } = await imagen
      .rotate()
      .resize({ width: FONDO_LADO_GUARDADO, height: FONDO_LADO_GUARDADO, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .jpeg({ quality: CALIDAD_JPEG, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { jpeg: data, ancho: info.width, alto: info.height };
  } catch {
    throw imagenNoValida();
  }
}

/**
 * La parte común de la validación (foto, comprobante, logo y QR de Yape): la firma de los primeros bytes tiene que ser la del tipo declarado, `sharp` tiene que decodificar la imagen (y reconocerla como
 * del formato declarado) y sus lados tienen que estar dentro de los límites. Devuelve la imagen lista para transformar; cualquier fallo es el 400 `IMAGEN_NO_VALIDA`.
 */
async function abrirImagenValida(
  cuerpo: Buffer,
  tipo: FotoTipo,
  opciones: { pages?: number } = {},
): Promise<sharp.Sharp> {
  const firma = tipo === 'image/jpeg' ? FIRMA_JPEG : FIRMA_PNG;
  if (cuerpo.length < firma.length || !cuerpo.subarray(0, firma.length).equals(firma)) throw imagenNoValida();
  const imagen = sharp(cuerpo, { limitInputPixels: FOTO_PIXELES_MAXIMOS, failOn: 'error', ...opciones });
  const { format, width, height } = await imagen.metadata();
  if (format !== FORMATO_DE_SHARP[tipo] || width === undefined || height === undefined) throw imagenNoValida();
  if (
    Math.min(width, height) < FOTO_LADO_MINIMO ||
    Math.max(width, height) > FOTO_LADO_MAXIMO ||
    width * height > FOTO_PIXELES_MAXIMOS
  ) {
    throw imagenNoValida();
  }
  return imagen;
}

/**
 * La miniatura de una foto que ya pasó por `recodificarImagen` (spec 014, DT-13): un JPEG de como mucho `ladoMaximo` píxeles de lado mayor, sin agrandar y sin metadatos. Parte del JPEG ya
 * recodificado (válido, sin metadatos y con la orientación aplicada), no del archivo que subió la persona. Un fallo de `sharp` es un error interno (500), no una imagen inválida: la
 * entrada la generó el servidor.
 *
 * Con `rapido` (044: cientos de imágenes en una petición) codifica sin `mozjpeg`, que tarda de 2,5 a 4 veces más, y con algo menos de calidad para que pese parecido.
 */
export async function reducirJpeg(jpeg: Buffer, ladoMaximo: number, { rapido = false } = {}): Promise<Buffer> {
  return sharp(jpeg, { failOn: 'error' })
    .resize({ width: ladoMaximo, height: ladoMaximo, fit: 'inside', withoutEnlargement: true })
    .jpeg(rapido ? { quality: CALIDAD_JPEG_RAPIDA } : { quality: CALIDAD_JPEG, mozjpeg: true })
    .toBuffer();
}

/** El ancho y el alto de un JPEG ya recodificado, tal como están guardados (spec 014, criterio 9: `ancho` y `alto` son los de la foto guardada). */
export async function medirJpeg(jpeg: Buffer): Promise<{ ancho: number; alto: number }> {
  const { width, height } = await sharp(jpeg, { failOn: 'error' }).metadata();
  if (width === undefined || height === undefined) throw new Error('No se pudo medir la foto recodificada.');
  return { ancho: width, alto: height };
}
