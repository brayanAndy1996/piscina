// spec: 048-apariencia-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { expect } from 'vitest';
import { conClienteComo, ejecutarComo } from './base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from './datos';
import {
  type AppLogo,
  crearAppLogo,
  escribirArchivoDeClave,
  pedirLogo,
  pngNegro,
  type OpcionesPedirLogo,
  type OpcionesSubidaLogo,
  type RespuestaLogo,
  subirLogo,
} from './escenario-logo';
import { archivosBajo, exigirAlmacen, type OpcionesAppConAlmacen, subirFoto } from './inscripciones-005b';
import type { Objeto, RespuestaApi } from './inscripciones';
import { cookieDeSesion } from './superadmins';
import { AHORA_PRUEBAS, cookieDeUsuario, crearEscenario, type Escenario, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 048b (imágenes de fondo por academia). Solo usan SQL, HTTP, el sistema de archivos y los contratos públicos:
 * no importan nada de la implementación. Reutilizan la aplicación con almacén temporal observable de la 022 (`crearAppLogo`: registra las llamadas al
 * `AlmacenArchivos` y falla donde la prueba diga) y el escenario de la 002 (academias A y B con sus usuarios y un superadmin).
 *
 * Contratos que fijan estas pruebas (spec, «Contrato»):
 *   - `PUT` y `DELETE /api/plataforma/academias/{id}/apariencia/fondos/{forma}`; `GET` y `HEAD /api/a/{nombreCorto}/fondo/{forma}`.
 *   - `GET /api/plataforma/academias/{id}/apariencia` y sus `PUT`: `{ colorBotones, colorEncabezados, fondos: { escritorio, celular } }`, cada fondo `null` o
 *     `{ ancho, alto, version, actualizadoEn }`.
 *   - `apariencia.fondos` de `GET /api/a/{nombreCorto}`: `{ escritorio?: version, celular?: version }` (la versión como texto).
 */

export const TABLA = 'fondos_academia';
export const FORMAS = ['escritorio', 'celular'] as const;
export type Forma = (typeof FORMAS)[number];

export const ACCION_FONDO_ACTUALIZADO = 'FONDO_DE_ACADEMIA_ACTUALIZADO';
export const ACCION_FONDO_QUITADO = 'FONDO_DE_ACADEMIA_QUITADO';

export const TAMANO_MAXIMO = 5_242_880;
export const LADO_GUARDADO = 1920;

export const rutaApariencia = (academiaId: string): string => `/api/plataforma/academias/${academiaId}/apariencia`;
export const rutaFondo = (academiaId: string, forma: string): string => `${rutaApariencia(academiaId)}/fondos/${forma}`;
export const rutaFondoPublico = (nombreCorto: string, forma: string): string => `/api/a/${nombreCorto}/fondo/${forma}`;

const RUTAS_DE_LA_048B: readonly RegExp[] = [
  /^PUT \/api\/plataforma\/academias\/:\w+\/apariencia\/fondos\/(:\w+|escritorio|celular)$/,
  /^DELETE \/api\/plataforma\/academias\/:\w+\/apariencia\/fondos\/(:\w+|escritorio|celular)$/,
  /^GET \/api\/a\/:\w+\/fondo\/(:\w+|escritorio|celular)$/,
];

/**
 * Falla con un mensaje claro si las rutas de la 048b no están registradas. Evita que una prueba pase por casualidad (el prefijo `/api/plataforma` ya responde
 * 401 sin sesión y una dirección inexistente ya responde 404).
 */
export function exigirRutas048b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_048B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 048b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación y escenario
// ---------------------------------------------------------------------------------------------------------------------

export const crearAppFondos = (opciones: OpcionesAppConAlmacen = {}): Promise<AppLogo> => crearAppLogo(opciones);

export interface EscenarioFondos {
  e: Escenario;
  cookies: {
    admin: string;
    secretaria: string;
    entrenador: string;
    alumno: string;
    adminB: string;
    superadmin: string;
  };
}

export async function prepararFondos(ctx: AppLogo): Promise<EscenarioFondos> {
  exigirAlmacen(ctx);
  exigirRutas048b(ctx.app);
  ctx.reloj.fijar(AHORA_PRUEBAS);
  ctx.vaciarAlmacen();
  ctx.almacenDeLogo.restablecer();
  const e = await crearEscenario();
  return {
    e,
    cookies: {
      admin: cookieDeUsuario(e.adminA, AHORA_PRUEBAS),
      secretaria: cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS),
      entrenador: cookieDeUsuario(e.entrenadorA, AHORA_PRUEBAS),
      alumno: cookieDeUsuario(e.alumnoA, AHORA_PRUEBAS),
      adminB: cookieDeUsuario(e.adminB, AHORA_PRUEBAS),
      superadmin: cookieDeSesion(e.superadmin, AHORA_PRUEBAS),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

/** `PUT …/apariencia/fondos/{forma}` con el cuerpo binario. Sin `cuerpo`, un PNG de 200 × 200; sin `tipo`, `image/png`. */
export function subirFondo(
  ctx: { app: NestExpressApplication },
  cookie: string | undefined,
  academiaId: string,
  forma: string,
  cuerpo: Buffer = pngNegro(200, 200),
  opciones: OpcionesSubidaLogo = {},
): Promise<RespuestaApi> {
  return subirLogo(ctx, cookie, cuerpo, { plazoMs: 30_000, ...opciones }, rutaFondo(academiaId, forma));
}

export function quitarFondo(
  ctx: Pick<AppLogo, 'app'>,
  cookie: string | undefined,
  academiaId: string,
  forma: string,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'DELETE', rutaFondo(academiaId, forma), { ...opciones, cookie });
}

/** `DELETE` que declara un cuerpo (con su tipo) que nunca llega: responde solo si la API no lo lee. */
export function quitarSinEnviarCuerpo(
  ctx: Pick<AppLogo, 'app'>,
  cookie: string | undefined,
  academiaId: string,
  forma: string,
  tipo: string | null,
  cuerpo: Buffer,
  largoDeclarado: number,
): Promise<RespuestaApi> {
  return subirFoto(ctx, 'sin-uso', {
    ruta: rutaFondo(academiaId, forma),
    metodo: 'DELETE',
    tipo,
    cuerpo,
    largoDeclarado,
    plazoMs: 5000,
    headers: cookie ? { cookie } : {},
  });
}

export function consultarApariencia(
  ctx: Pick<AppLogo, 'app'>,
  cookie: string | undefined,
  academiaId: string,
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'GET', rutaApariencia(academiaId), { cookie });
}

export function pedirFondo(
  ctx: Pick<AppLogo, 'app'>,
  nombreCorto: string,
  forma: string,
  opciones: OpcionesPedirLogo = {},
  metodo = 'GET',
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, metodo, rutaFondoPublico(nombreCorto, forma), opciones);
}

export interface FondoApi {
  ancho: number;
  alto: number;
  version: string;
  actualizadoEn: string;
}
export interface AparienciaApi {
  colorBotones: string | null;
  colorEncabezados: string | null;
  fondos: Record<Forma, FondoApi | null>;
}

export function aparienciaDe(respuesta: { status: number; body: Objeto | null; texto: string }): AparienciaApi {
  expect(respuesta.status, respuesta.texto.slice(0, 500)).toBe(200);
  return respuesta.body as unknown as AparienciaApi;
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla y el almacén (como dueño de las tablas)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaFondo {
  academia_id: string;
  forma: string;
  clave: string | null;
  version: string | null;
  ancho: number | null;
  alto: number | null;
  bytes: number | null;
  actualizado_en: Date;
  /** La versión de la fila en PostgreSQL: cambia con cualquier `UPDATE`, también si escribe lo mismo. */
  xmin: string;
}

export async function leerFondo(academiaId: string, forma: Forma): Promise<FilaFondo | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT academia_id::text AS academia_id, forma::text AS forma, clave, version::text AS version, ancho, alto, bytes,
            actualizado_en, xmin::text AS xmin
       FROM fondos_academia WHERE academia_id = $1::uuid AND forma::text = $2`,
    [academiaId, forma],
    { academiaId },
  );
  return rows[0] as FilaFondo | undefined;
}

/** La tabla no tiene política de `DELETE` y su RLS es forzada: en una transacción se quita y se vuelve a forzar. */
export async function borrarFilasDeFondo(academiaId: string): Promise<void> {
  await conClienteComo('propietario', async (cliente) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query('ALTER TABLE fondos_academia NO FORCE ROW LEVEL SECURITY');
      await cliente.query('DELETE FROM fondos_academia WHERE academia_id = $1::uuid', [academiaId]);
      await cliente.query('ALTER TABLE fondos_academia FORCE ROW LEVEL SECURITY');
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export const claveDeFondo = (academiaId: string, forma: string, version: string): string =>
  `academias/${academiaId}/fondos/${forma}-${version}.jpg`;

export function patronDeClaveDeFondo(academiaId: string, forma: Forma): RegExp {
  return new RegExp(`^academias/${academiaId}/fondos/${forma}-[0-9A-Za-z-]+\\.jpg$`);
}

export const SQL_INSERTAR_FONDO = `INSERT INTO fondos_academia (academia_id, forma, clave, version, ancho, alto, bytes, actualizado_en)
   VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, TIMESTAMPTZ '2026-11-01 10:00:00-05')`;

export interface FondoSembrado {
  version: string;
  clave: string;
  jpeg: Buffer;
  ancho: number;
  alto: number;
}

/** Deja un fondo vigente sin pasar por la API: el archivo en el almacén en disco y la fila (como dueño de las tablas). */
export async function sembrarFondo(
  raiz: string,
  academiaId: string,
  forma: Forma,
  opciones: { jpeg?: Buffer; sinArchivo?: boolean } = {},
): Promise<FondoSembrado> {
  const jpeg = opciones.jpeg ?? (await jpegSolido(320, 180));
  const { width, height } = await sharp(jpeg).metadata();
  const ancho = width ?? 0;
  const alto = height ?? 0;
  const version = randomUUID();
  const clave = claveDeFondo(academiaId, forma, version);
  if (!opciones.sinArchivo) escribirArchivoDeClave(raiz, clave, jpeg);
  await ejecutarComo(
    'propietario',
    `${SQL_INSERTAR_FONDO}
     ON CONFLICT (academia_id, forma) DO UPDATE SET clave = EXCLUDED.clave, version = EXCLUDED.version, ancho = EXCLUDED.ancho,
       alto = EXCLUDED.alto, bytes = EXCLUDED.bytes`,
    [academiaId, forma, clave, version, ancho, alto, jpeg.length],
    { academiaId },
  );
  return { version, clave, jpeg, ancho, alto };
}

/** Los archivos de fondo de una academia en el almacén (rutas relativas a la raíz, ordenadas). */
export function archivosDeFondo(raiz: string, academiaId: string): string[] {
  const prefijo = `academias/${academiaId}/fondos/`;
  return archivosBajo(raiz).filter((archivo) => archivo.startsWith(prefijo));
}

/** Los cambios de fondo de una academia en su auditoría. */
export async function cambiosDeFondo(academiaId: string): Promise<FilaAuditoria[]> {
  const todas = await leerAuditoriaDeAcademia(academiaId);
  return todas.filter((fila) => fila.accion === ACCION_FONDO_ACTUALIZADO || fila.accion === ACCION_FONDO_QUITADO);
}

export interface DatosDeFondo {
  forma: string;
  tieneFondo: boolean;
  ancho?: number | null;
  alto?: number | null;
}
export const datosDe = (fila: FilaAuditoria) => ({
  accion: fila.accion,
  antes: fila.datos_antes as DatosDeFondo,
  despues: fila.datos_despues as DatosDeFondo,
});

/** Las filas de las dos academias, su auditoría y los archivos: lo que un rechazo no puede cambiar. */
export async function instantanea(ctx: Pick<AppLogo, 'raiz'>, e: Escenario): Promise<string> {
  const filas: unknown[] = [];
  for (const academiaId of [e.A.id, e.B.id]) {
    for (const forma of FORMAS) filas.push((await leerFondo(academiaId, forma)) ?? null);
  }
  return JSON.stringify({
    filas,
    auditoriaA: await leerAuditoriaDeAcademia(e.A.id),
    auditoriaB: await leerAuditoriaDeAcademia(e.B.id),
    archivos: archivosBajo(ctx.raiz),
  });
}

/** Ninguna llamada al almacén escribió ni borró. */
export const escriturasDelAlmacen = (ctx: AppLogo) =>
  ctx.almacenDeLogo.llamadas.filter((llamada) => llamada.operacion !== 'leer');

// ---------------------------------------------------------------------------------------------------------------------
// Imágenes
// ---------------------------------------------------------------------------------------------------------------------

export async function jpegSolido(ancho: number, alto: number, color = { r: 20, g: 90, b: 160 }): Promise<Buffer> {
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: color } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Los marcadores de un JPEG y dónde termina (después de `FF D9`). */
export function segmentosJpeg(jpeg: Buffer): { marcadores: number[]; fin: number } {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('No empieza como un JPEG.');
  const marcadores: number[] = [];
  let posicion = 2;
  while (posicion + 1 < jpeg.length) {
    if (jpeg[posicion] !== 0xff) throw new Error(`Se esperaba un marcador en ${posicion}.`);
    if (jpeg[posicion + 1] === 0xff) {
      posicion += 1;
      continue;
    }
    const marcador = jpeg[posicion + 1] as number;
    posicion += 2;
    if (marcador === 0xd9) return { marcadores, fin: posicion };
    if (marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    marcadores.push(marcador);
    posicion += jpeg.readUInt16BE(posicion);
    if (marcador !== 0xda) continue;
    // Datos comprimidos: un `FF` seguido de `00` o de un reinicio es parte de ellos.
    while (posicion + 1 < jpeg.length) {
      const siguiente = jpeg[posicion + 1] as number;
      if (jpeg[posicion] === 0xff && siguiente !== 0x00 && !(siguiente >= 0xd0 && siguiente <= 0xd7)) break;
      posicion += 1;
    }
  }
  throw new Error('El JPEG no tiene fin de imagen.');
}

/**
 * Lo que vale para cualquier fondo guardado (criterio 25): un JPEG en sRGB de como mucho 1920 píxeles por lado, sin EXIF, XMP, ICC, IPTC ni comentarios y
 * sin un byte después del fin de la imagen.
 */
export async function comprobarJpegGuardado(
  guardado: Buffer,
  subido?: Buffer,
): Promise<{ ancho: number; alto: number }> {
  const { marcadores, fin } = segmentosJpeg(guardado);
  expect(fin, 'hay bytes después del fin de la imagen').toBe(guardado.length);
  // APP0 (JFIF) y APP14 son técnicos; todo lo demás de APP1 a APP15 y los comentarios son metadatos.
  const prohibidos = marcadores.filter(
    (marcador) => marcador === 0xfe || (marcador >= 0xe1 && marcador <= 0xef && marcador !== 0xee),
  );
  expect(
    prohibidos.map((marcador) => marcador.toString(16)),
    'segmentos de metadatos',
  ).toEqual([]);
  const metadatos = await sharp(guardado).metadata();
  expect(metadatos.format).toBe('jpeg');
  expect(metadatos.space).toBe('srgb');
  expect(metadatos.channels).toBe(3);
  for (const metadato of ['exif', 'icc', 'iptc', 'xmp'] as const) {
    expect(metadatos[metadato], `lo guardado lleva ${metadato}`).toBeUndefined();
  }
  expect(metadatos.orientation, 'lo guardado lleva orientación').toBeUndefined();
  const ancho = metadatos.width ?? 0;
  const alto = metadatos.height ?? 0;
  expect(Math.max(ancho, alto)).toBeLessThanOrEqual(LADO_GUARDADO);
  if (subido) expect(guardado.equals(subido), 'lo guardado es el archivo subido').toBe(false);
  return { ancho, alto };
}

/** El píxel (x, y) de una imagen decodificada como `[r, g, b]`. */
export async function pixelDe(imagen: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(imagen)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const desde = (y * info.width + x) * info.channels;
  return [data[desde] ?? -1, data[desde + 1] ?? -1, data[desde + 2] ?? -1];
}
