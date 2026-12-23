// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { type Contexto, type RolPruebas, conClienteComo, ejecutarComo } from './base-datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  exigirRutasDePagos,
  rutaCobro,
  sembrarCobrable,
} from './escenario-pagos';
import {
  type AppLogo,
  crearAppLogo,
  escribirArchivoDeClave,
  pedirLogo,
  type OpcionesPedirLogo,
  type RespuestaLogo,
} from './escenario-logo';
import { sembrarSolicitud, type RespuestaApi, type SolicitudSembrada } from './inscripciones';
import { exigirAlmacen, type OpcionesAppConAlmacen, type OpcionesSubida, subirFoto } from './inscripciones-005b';
import { cookieDeSesion } from './superadmins';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 037b (QR de Yape, cambio 6 de `specs/037-ajustes-inscripcion-y-panel/ajustes.md`). Solo usan SQL, HTTP, el sistema de
 * archivos y los contratos públicos: no importan nada de la implementación. Reutilizan la aplicación con almacén observable de la 022a (`crearAppLogo`, que envuelve
 * cualquier `AlmacenArchivos`), el escenario de la 007a (`crearEscenarioDePagos`: academias A y B, planes, clases y usuarios de cada rol) y las imágenes de prueba de
 * `escenario-logo.ts`.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y límites del contrato (escritos a mano: las pruebas no dependen de `packages/contratos/src/qr-yape.ts`)
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_QR_CONFIGURACION = '/api/configuracion/qr-yape';
export const RUTA_QR_PERSONAL = '/api/qr-yape';
export const rutaQrPublico = (nombreCorto: string): string => `/api/a/${nombreCorto}/solicitudes/qr-yape`;

export const ACCION_QR_ACTUALIZADO = 'QR_YAPE_ACTUALIZADO';
export const ACCION_QR_QUITADO = 'QR_YAPE_QUITADO';
export const ENTIDAD_QR = 'qr_yape_academia';

/** `QR_YAPE_LADO_GUARDADO` (criterio 6.1). */
export const LADO_GUARDADO_QR = 1600;

/** `academias/{academiaId}/qr-yape/qr-yape-{version}.png` con una versión UUID (criterio 6.1). */
export function patronDeClaveDeQr(academiaId: string): RegExp {
  return new RegExp(
    `^academias/${academiaId}/qr-yape/qr-yape-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.png$`,
  );
}

export const sha256Hex = (contenido: Buffer): string => createHash('sha256').update(contenido).digest('hex');

const RUTAS_DE_LA_037B: readonly RegExp[] = [
  /^GET \/api\/configuracion\/qr-yape$/,
  /^PUT \/api\/configuracion\/qr-yape$/,
  /^DELETE \/api\/configuracion\/qr-yape$/,
  /^GET \/api\/qr-yape$/,
  /^GET \/api\/a\/:\w+\/solicitudes\/qr-yape$/,
];

/**
 * Falla con un mensaje claro si las cinco rutas del QR de Yape no están registradas (la funcionalidad no existe todavía). Evita que una prueba pase por casualidad con
 * una ruta inexistente (el 401 sin sesión del guardia global o el 404 de una dirección que no existe).
 */
export function exigirRutasDe037b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_037B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 037b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación y escenario
// ---------------------------------------------------------------------------------------------------------------------

export type AppQr = AppLogo;

export const crearAppQr = (opciones: OpcionesAppConAlmacen = {}): Promise<AppQr> => crearAppLogo(opciones);

export interface EscenarioQr {
  e: EscenarioPagos;
  cookies: ReturnType<typeof cookiesDePagos> & { superadmin: string };
}

/** Reloj fijo (11/11/2026 10:00 en Lima), almacén vacío y sin fallos, rutas registradas, academias A y B con sus usuarios y sus cookies. */
export async function prepararEscenarioQr(ctx: AppQr): Promise<EscenarioQr> {
  exigirAlmacen(ctx);
  exigirRutasDe037b(ctx.app);
  exigirRutasDePagos(ctx.app);
  ctx.reloj.fijar(AHORA_007);
  ctx.vaciarAlmacen();
  ctx.almacenDeLogo.restablecer();
  const e = await crearEscenarioDePagos();
  return { e, cookies: { ...cookiesDePagos(e), superadmin: cookieDeSesion(e.superadmin, AHORA_007) } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Solicitudes
// ---------------------------------------------------------------------------------------------------------------------

/** Una solicitud `PENDIENTE_PAGO` de B con la reserva vigente. */
export function sembrarCobrableDeB(e: EscenarioPagos): Promise<SolicitudSembrada> {
  return sembrarSolicitud(e.B.id, {
    planId: e.planB.id,
    claseIds: [e.lunesB.id],
    clasesTotales: 5,
    clasesPorMesPlan: 12,
    precioPlan: '100.00',
    monto: '42.00',
  });
}

/** Una solicitud de A confirmada por la ruta de cobro en efectivo (con la caja de la secretaria abierta). */
export async function sembrarConfirmada(ctx: AppQr, esc: EscenarioQr): Promise<SolicitudSembrada> {
  const cliente = await sembrarCobrable(esc.e);
  await abrirCajaDeHoy(esc.e);
  const cobro = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), {
    cookie: esc.cookies.secretaria,
  });
  if (cobro.status !== 201) throw new Error(`No se pudo confirmar la solicitud sembrada: ${cobro.texto}`);
  return cliente;
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

export type OpcionesSubidaQr = Omit<OpcionesSubida, 'ruta' | 'metodo' | 'token'>;

/**
 * `PUT /api/configuracion/qr-yape` crudo (cuerpo binario, cualquier cabecera, con o sin `Content-Length`). Sin `tipo`, `image/png`. Devuelve la respuesta en cuanto
 * llega, aunque la API no lea el cuerpo (401, 403 y 413 no lo leen).
 */
export function subirQr(
  ctx: { app: NestExpressApplication },
  cookie: string | undefined,
  cuerpo: Buffer,
  opciones: OpcionesSubidaQr = {},
  ruta: string = RUTA_QR_CONFIGURACION,
): Promise<RespuestaApi> {
  const { headers, ...resto } = opciones;
  return subirFoto(ctx, 'sin-uso', {
    ...resto,
    cuerpo,
    ruta,
    metodo: 'PUT',
    headers: { ...headers, ...(cookie ? { cookie } : {}) },
  });
}

export function quitarQr(
  ctx: Pick<AppQr, 'app'>,
  cookie: string | undefined,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'DELETE', RUTA_QR_CONFIGURACION, { ...opciones, cookie });
}

export function leerQrDeConfiguracion(
  ctx: Pick<AppQr, 'app'>,
  cookie: string | undefined,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'GET', RUTA_QR_CONFIGURACION, { ...opciones, cookie });
}

export function pedirQrDelPersonal(
  ctx: Pick<AppQr, 'app'>,
  cookie: string | undefined,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'GET', RUTA_QR_PERSONAL, { ...opciones, cookie });
}

export interface OpcionesQrPublico {
  nombreCorto?: string;
  metodo?: string;
  /** La dirección completa, si no es la del nombre corto. */
  ruta?: string;
  headers?: Record<string, string>;
}

/** `GET /api/a/{nombreCorto}/solicitudes/qr-yape`, con el token en `X-Token-Solicitud` (`null`: sin la cabecera). */
export function pedirQrPublico(
  ctx: Pick<AppQr, 'app'>,
  token: string | null,
  opciones: OpcionesQrPublico = {},
): Promise<RespuestaLogo> {
  return pedirLogo(
    ctx,
    opciones.metodo ?? 'GET',
    opciones.ruta ?? rutaQrPublico(opciones.nombreCorto ?? 'academia-a'),
    {
      headers: { ...opciones.headers, ...(token === null ? {} : { 'x-token-solicitud': token }) },
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla y el almacén, vistos como dueño de las tablas
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaQr {
  academia_id: string;
  clave: string | null;
  version: string | null;
  ancho: number | null;
  alto: number | null;
  bytes: number | null;
  sha256: string | null;
  actualizado_en: Date;
  actualizado_por: string | null;
}

export async function leerFilaQr(academiaId: string): Promise<FilaQr | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT academia_id, clave, version::text AS version, ancho, alto, bytes, sha256::text AS sha256, actualizado_en, actualizado_por
       FROM qrs_yape_academia WHERE academia_id = $1::uuid`,
    [academiaId],
    { academiaId },
  );
  return rows[0] as FilaQr | undefined;
}

/** La fila de una academia como texto estable (para comparar antes y después: «no cambió nada»). */
export async function instantaneaDeQr(academiaId: string): Promise<string> {
  return JSON.stringify((await leerFilaQr(academiaId)) ?? null);
}

/** Borra la fila de una academia (la tabla no tiene política de `DELETE`: se quita `FORCE` en la misma transacción). */
export async function borrarFilaQr(academiaId: string): Promise<void> {
  await conClienteComo('propietario', async (cliente) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query('ALTER TABLE qrs_yape_academia NO FORCE ROW LEVEL SECURITY');
      await cliente.query('DELETE FROM qrs_yape_academia WHERE academia_id = $1::uuid', [academiaId]);
      await cliente.query('ALTER TABLE qrs_yape_academia FORCE ROW LEVEL SECURITY');
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export type ColumnasQr = Record<string, unknown>;

/** Las columnas de una fila válida (un QR de 800 × 1000); `sobre` cambia o agrega columnas. */
export function filaDeQrValida(academiaId: string, sobre: ColumnasQr = {}): ColumnasQr {
  const version = randomUUID();
  return {
    academia_id: academiaId,
    clave: `academias/${academiaId}/qr-yape/qr-yape-${version}.png`,
    version,
    ancho: 800,
    alto: 1000,
    bytes: 4096,
    sha256: randomBytes(32).toString('hex'),
    actualizado_en: new Date('2026-11-11T15:00:00.000Z'),
    actualizado_por: null,
    ...sobre,
  };
}

/** La fila de una academia sin QR: todas las columnas del QR nulas. */
export function filaDeQrVacia(academiaId: string, sobre: ColumnasQr = {}): ColumnasQr {
  return filaDeQrValida(academiaId, {
    clave: null,
    version: null,
    ancho: null,
    alto: null,
    bytes: null,
    sha256: null,
    ...sobre,
  });
}

export async function insertarFilaDeQr(
  rol: RolPruebas,
  columnas: ColumnasQr,
  contexto: Contexto | undefined = { academiaId: String(columnas['academia_id']) },
): Promise<void> {
  const nombres = Object.keys(columnas);
  await ejecutarComo(
    rol,
    `INSERT INTO qrs_yape_academia (${nombres.join(', ')}) VALUES (${nombres.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(columnas),
    contexto,
  );
}

export async function actualizarFilaDeQr(
  rol: RolPruebas,
  academiaId: string,
  cambios: ColumnasQr,
  contexto: Contexto | undefined = { academiaId },
): Promise<number> {
  const nombres = Object.keys(cambios);
  const resultado = await ejecutarComo(
    rol,
    `UPDATE qrs_yape_academia SET ${nombres.map((nombre, i) => `${nombre} = $${i + 2}`).join(', ')} WHERE academia_id = $1::uuid`,
    [academiaId, ...Object.values(cambios)],
    contexto,
  );
  return resultado.rowCount ?? 0;
}

export interface QrSembrado {
  version: string;
  clave: string;
  png: Buffer;
  ancho: number;
  alto: number;
  sha256: string;
}

/** Un PNG con un código QR (opaco) del texto dado, de `ancho` × `ancho`. */
export function pngDeQr(texto: string = `yape-de-prueba-${randomUUID()}`, ancho = 400): Promise<Buffer> {
  return QRCode.toBuffer(texto, { width: ancho, margin: 4, errorCorrectionLevel: 'M' });
}

/** Deja un QR vigente sin pasar por la API: el archivo en el almacén y la fila (como dueño). */
export async function sembrarQr(
  raiz: string,
  academiaId: string,
  opciones: { png?: Buffer; actualizadoPor?: string | null; sinArchivo?: boolean } = {},
): Promise<QrSembrado> {
  const png = opciones.png ?? (await pngDeQr(`qr-${academiaId}`));
  const { width, height } = await sharp(png).metadata();
  const ancho = width ?? 0;
  const alto = height ?? 0;
  const version = randomUUID();
  const clave = `academias/${academiaId}/qr-yape/qr-yape-${version}.png`;
  const sha256 = sha256Hex(png);
  if (!opciones.sinArchivo) escribirArchivoDeClave(raiz, clave, png);
  await ejecutarComo(
    'propietario',
    `INSERT INTO qrs_yape_academia (academia_id, clave, version, ancho, alto, bytes, sha256, actualizado_en, actualizado_por)
     VALUES ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9::uuid)
     ON CONFLICT (academia_id) DO UPDATE SET clave = EXCLUDED.clave, version = EXCLUDED.version, ancho = EXCLUDED.ancho,
       alto = EXCLUDED.alto, bytes = EXCLUDED.bytes, sha256 = EXCLUDED.sha256, actualizado_en = EXCLUDED.actualizado_en,
       actualizado_por = EXCLUDED.actualizado_por`,
    [academiaId, clave, version, ancho, alto, png.length, sha256, AHORA_007, opciones.actualizadoPor ?? null],
    { academiaId },
  );
  return { version, clave, png, ancho, alto, sha256 };
}

/** Los archivos del QR de una academia en el almacén (claves, ordenadas). */
export function clavesDeQr(archivos: readonly string[], academiaId: string): string[] {
  return archivos.filter((archivo) => archivo.startsWith(`academias/${academiaId}/qr-yape/`)).sort();
}
