// spec: 022-logo-academia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { type Contexto, type RolPruebas, conClienteComo, ejecutarComo } from './base-datos';
import { transaccionesAbiertasDeLaApp } from './escenario-carnet';
import type { Objeto, RespuestaApi } from './inscripciones';
import {
  type AlmacenArchivosPrueba,
  type AppConAlmacen,
  crearAppConAlmacen,
  ErrorDeAlmacenDePrueba,
  exigirAlmacen,
  FIRMA_PNG,
  type OpcionesAppConAlmacen,
  type OpcionesSubida,
  subirFoto,
  TEXTO_DE_RUTA_EN_EL_ERROR,
} from './inscripciones-005b';
import { cookieDeSesion } from './superadmins';
import { AHORA_PRUEBAS, cookieDeUsuario, crearEscenario, type Escenario, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 022a (logo de la academia). Solo usan SQL, HTTP, el sistema de archivos y los contratos públicos:
 * no importan nada de la implementación. Reutilizan la aplicación con almacén temporal de la 005b (`crearAppConAlmacen`) y el escenario de la 002
 * (`crearEscenario`: academias A y B con sus usuarios).
 *
 * - `subirLogo`, `quitarLogo`, `leerLogoDeConfiguracion`: las tres rutas de `/api/configuracion/logo`.
 * - `pedirLogo`: una petición HTTP cruda (cualquier método, la ruta tal cual, sin normalizar) que devuelve los bytes del cuerpo.
 * - `sembrarLogo`: deja un logo vigente (el archivo en el almacén y la fila) como dueño de las tablas, sin pasar por la API.
 * - imágenes de prueba generadas con `sharp` o a mano (PNG con transparencia, con metadatos, animado, políglotas, CMYK…).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y límites del contrato
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_LOGO_CONFIGURACION = '/api/configuracion/logo';
export const rutaLogoPublico = (nombreCorto: string): string => `/api/a/${nombreCorto}/logo`;

export const ACCION_LOGO_ACTUALIZADO = 'LOGO_ACADEMIA_ACTUALIZADO';
export const ACCION_LOGO_QUITADO = 'LOGO_ACADEMIA_QUITADO';
export const ENTIDAD_LOGO = 'logo_academia';

/** Los límites de la spec (criterios 5 y 6), escritos aquí a mano: las pruebas no dependen de `packages/contratos/src/logo.ts`. */
export const TAMANO_MAXIMO = 5_242_880;
export const LADO_MINIMO = 100;
export const LADO_MAXIMO = 8000;
export const PIXELES_MAXIMOS = 40_000_000;
export const LADO_GUARDADO = 512;

/** `academias/{academiaId}/logo/logo-{version}.png` con una versión UUID (criterio 8). */
export function patronDeClaveDeLogo(academiaId: string): RegExp {
  return new RegExp(
    `^academias/${academiaId}/logo/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.png$`,
  );
}

const RUTAS_DE_LA_022A: readonly RegExp[] = [
  /^GET \/api\/configuracion\/logo$/,
  /^PUT \/api\/configuracion\/logo$/,
  /^DELETE \/api\/configuracion\/logo$/,
  /^GET \/api\/a\/:\w+\/logo$/,
];

/**
 * Falla con un mensaje claro si las cuatro rutas de la 022a no están registradas (la funcionalidad no existe todavía). Evita que una prueba pase
 * por casualidad con una ruta inexistente (el 401 sin sesión del guardia global o el 404 de una dirección que no existe).
 */
export function exigirRutasDe022a(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_022A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 022a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Almacén observable y que falla donde la prueba diga
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Un `AlmacenArchivos` que envuelve a otro: registra cada llamada (con las transacciones abiertas de la API en ese instante, para `leer`) y falla en
 * `guardar`, `leer` o `borrar` cuando la prueba lo pide. `alGuardar` y `alBorrar` se ejecutan al recibir la llamada, antes de delegar o de fallar.
 */
export class AlmacenDeLogoDePrueba implements AlmacenArchivosPrueba {
  fallarGuardar = false;
  fallarLeer = false;
  fallarBorrar = false;
  alGuardar?: (academiaId: string, clave: string) => Promise<void>;
  alBorrar?: (academiaId: string, clave: string) => Promise<void>;
  readonly llamadas: { operacion: 'guardar' | 'leer' | 'borrar'; academiaId: string; clave: string }[] = [];
  /** Las transacciones abiertas de la API cuando llegó cada lectura (deben ser 0: el archivo se lee después de cerrar la transacción). */
  readonly transaccionesEnLecturas: number[] = [];

  constructor(private readonly real: AlmacenArchivosPrueba) {}

  restablecer(): void {
    this.fallarGuardar = false;
    this.fallarLeer = false;
    this.fallarBorrar = false;
    this.alGuardar = undefined;
    this.alBorrar = undefined;
    this.llamadas.length = 0;
    this.transaccionesEnLecturas.length = 0;
  }

  operaciones(operacion: 'guardar' | 'leer' | 'borrar'): { academiaId: string; clave: string }[] {
    return this.llamadas
      .filter((llamada) => llamada.operacion === operacion)
      .map(({ academiaId, clave }) => ({ academiaId, clave }));
  }

  async guardar(academiaId: string, clave: string, contenido: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<void> {
    this.llamadas.push({ operacion: 'guardar', academiaId, clave });
    if (this.alGuardar) await this.alGuardar(academiaId, clave);
    if (this.fallarGuardar) {
      throw new ErrorDeAlmacenDePrueba(`No se pudo guardar ${TEXTO_DE_RUTA_EN_EL_ERROR}/${clave}`);
    }
    await this.real.guardar(academiaId, clave, contenido, tipo);
  }

  async leer(academiaId: string, clave: string): Promise<Buffer> {
    this.llamadas.push({ operacion: 'leer', academiaId, clave });
    this.transaccionesEnLecturas.push(await transaccionesAbiertasDeLaApp());
    if (this.fallarLeer) throw new ErrorDeAlmacenDePrueba(`No se pudo leer ${TEXTO_DE_RUTA_EN_EL_ERROR}/${clave}`);
    return this.real.leer(academiaId, clave);
  }

  async borrar(academiaId: string, clave: string): Promise<void> {
    this.llamadas.push({ operacion: 'borrar', academiaId, clave });
    if (this.alBorrar) await this.alBorrar(academiaId, clave);
    if (this.fallarBorrar) throw new ErrorDeAlmacenDePrueba(`No se pudo borrar ${TEXTO_DE_RUTA_EN_EL_ERROR}/${clave}`);
    await this.real.borrar(academiaId, clave);
  }
}

/** La aplicación de pruebas con el almacén envuelto en un `AlmacenDeLogoDePrueba` (visible en `almacenDeLogo`). */
export interface AppLogo extends AppConAlmacen {
  almacenDeLogo: AlmacenDeLogoDePrueba;
}

/**
 * La aplicación completa con `RELOJ` fijo, escuchando en un puerto efímero, con un almacén de disco temporal envuelto en un `AlmacenDeLogoDePrueba`.
 * `conLimites: true` usa el almacén real de límites por conexión; `ipPorCabecera: true` toma la IP de `X-Forwarded-For`.
 */
export async function crearAppLogo(opciones: OpcionesAppConAlmacen = {}): Promise<AppLogo> {
  let almacenDeLogo: AlmacenDeLogoDePrueba | undefined;
  const ctx = await crearAppConAlmacen({
    ...opciones,
    envolver: (real) => {
      almacenDeLogo = new AlmacenDeLogoDePrueba(opciones.envolver ? opciones.envolver(real) : real);
      return almacenDeLogo;
    },
  });
  if (!almacenDeLogo) {
    await ctx.cerrarTodo();
    throw ctx.errorDeAlmacen ?? new Error('No se pudo envolver el almacén de la prueba.');
  }
  return Object.assign(ctx, { almacenDeLogo });
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface CookiesDeLogo {
  admin: string;
  secretaria: string;
  entrenador: string;
  alumno: string;
  adminB: string;
  secretariaB: string;
  alumnoB: string;
  /** La sesión de plataforma del Superadmin. */
  superadmin: string;
}

export interface EscenarioLogo {
  e: Escenario;
  cookies: CookiesDeLogo;
}

/**
 * Deja la aplicación y la base listas para una prueba: el reloj fijo, el almacén vacío y sin fallos, las rutas de la 022a registradas, las academias
 * `academia-a` y `academia-b` con sus usuarios (`crearEscenario`) y las cookies de cada rol.
 */
export async function prepararEscenarioLogo(ctx: AppLogo): Promise<EscenarioLogo> {
  exigirAlmacen(ctx);
  exigirRutasDe022a(ctx.app);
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
      secretariaB: cookieDeUsuario(e.secretariaB, AHORA_PRUEBAS),
      alumnoB: cookieDeUsuario(e.alumnoB, AHORA_PRUEBAS),
      superadmin: cookieDeSesion(e.superadmin, AHORA_PRUEBAS),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

export interface RespuestaLogo {
  status: number;
  headers: http.IncomingHttpHeaders;
  /** Los bytes del cuerpo. */
  cuerpo: Buffer;
  texto: string;
  /** El cuerpo como objeto JSON, o `null` si no hay o no es JSON. */
  body: Objeto | null;
}

export interface OpcionesPedirLogo {
  cookie?: string;
  headers?: Record<string, string>;
  /** Cuerpo binario enviado tal cual (sin `Content-Type` salvo que se pase en `headers`). */
  cuerpo?: Buffer;
  plazoMs?: number;
}

function leerObjeto(texto: string): Objeto | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null;
  } catch {
    return null;
  }
}

/**
 * Una petición HTTP cruda al servidor de la aplicación: cualquier método y la ruta exactamente como se escribe (Node no la normaliza, a diferencia de
 * `fetch`, que resuelve `..` y `%2e%2e`). Devuelve los bytes del cuerpo.
 */
export function pedirLogo(
  ctx: Pick<AppConAlmacen, 'app'>,
  metodo: string,
  ruta: string,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  const { port } = ctx.app.getHttpServer().address() as { port: number };
  const headers: Record<string, string> = { ...opciones.headers };
  if (opciones.cookie) headers['cookie'] = opciones.cookie;
  if (opciones.cuerpo) headers['content-length'] = String(opciones.cuerpo.length);
  const plazo = opciones.plazoMs ?? 15_000;
  return new Promise<RespuestaLogo>((resolver, rechazar) => {
    const temporizador = setTimeout(() => {
      peticion.destroy();
      rechazar(new Error(`La API no respondió en ${plazo} ms a ${metodo} ${ruta}.`));
    }, plazo);
    const peticion = http.request(
      { host: '127.0.0.1', port, method: metodo, path: ruta, headers, agent: false },
      (respuesta) => {
        const trozos: Buffer[] = [];
        respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
        respuesta.on('error', () => undefined);
        respuesta.on('end', () => {
          clearTimeout(temporizador);
          const cuerpo = Buffer.concat(trozos);
          const texto = cuerpo.toString('utf8');
          resolver({
            status: respuesta.statusCode ?? 0,
            headers: respuesta.headers,
            cuerpo,
            texto,
            body: leerObjeto(texto),
          });
        });
      },
    );
    peticion.on('error', (error) => {
      clearTimeout(temporizador);
      rechazar(error);
    });
    peticion.end(opciones.cuerpo);
  });
}

export type OpcionesSubidaLogo = Omit<OpcionesSubida, 'ruta' | 'metodo' | 'token'> & { cookie?: string };

/**
 * `PUT /api/configuracion/logo` crudo (cuerpo binario, cualquier cabecera, con o sin `Content-Length`). Sin `cuerpo`, un PNG válido de 200 × 200;
 * sin `tipo`, `image/png`. Devuelve la respuesta en cuanto llega, aunque la API no lea el cuerpo (401, 403 y 413 no lo leen).
 */
export function subirLogo(
  ctx: { app: NestExpressApplication },
  cookie: string | undefined,
  cuerpo: Buffer = pngNegro(200, 200),
  opciones: OpcionesSubidaLogo = {},
  ruta: string = RUTA_LOGO_CONFIGURACION,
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

/** `DELETE /api/configuracion/logo`. */
export function quitarLogo(
  ctx: Pick<AppConAlmacen, 'app'>,
  cookie: string | undefined,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'DELETE', RUTA_LOGO_CONFIGURACION, { ...opciones, cookie: cookie ?? opciones.cookie });
}

/** `GET /api/configuracion/logo`. */
export function leerLogoDeConfiguracion(
  ctx: Pick<AppConAlmacen, 'app'>,
  cookie: string | undefined,
  opciones: OpcionesPedirLogo = {},
): Promise<RespuestaLogo> {
  return pedirLogo(ctx, 'GET', RUTA_LOGO_CONFIGURACION, { ...opciones, cookie: cookie ?? opciones.cookie });
}

/** El valor de una cabecera de respuesta (en minúsculas o como venga), de una respuesta de `subirLogo` (`Headers`) o de `pedirLogo` (Node). */
export function cabeceraDe(
  respuesta: { headers: Headers | http.IncomingHttpHeaders },
  nombre: string,
): string | undefined {
  const cabeceras = respuesta.headers;
  if (cabeceras instanceof Headers) return cabeceras.get(nombre) ?? undefined;
  const valor = cabeceras[nombre.toLowerCase()];
  return Array.isArray(valor) ? valor.join(', ') : valor;
}

/** El código de un error de la API (`{ codigo, mensaje }`). */
export function codigoDeLogo(respuesta: { body: Objeto | null }): string | undefined {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla y el almacén, vistos como dueño de las tablas
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaLogo {
  academia_id: string;
  clave: string | null;
  version: string | null;
  ancho: number | null;
  alto: number | null;
  bytes: number | null;
  actualizado_en: Date;
  actualizado_por: string | null;
}

/** La fila de `logos_academia` de una academia (como dueño, con su contexto), o `undefined` si no hay. */
export async function leerFilaLogo(academiaId: string): Promise<FilaLogo | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT academia_id, clave, version::text AS version, ancho, alto, bytes, actualizado_en, actualizado_por
       FROM logos_academia WHERE academia_id = $1::uuid`,
    [academiaId],
    { academiaId },
  );
  return rows[0] as FilaLogo | undefined;
}

/** La fila de una academia como texto estable (para comparar antes y después: «no cambió nada»). */
export async function instantaneaDeLogo(academiaId: string): Promise<string> {
  return JSON.stringify((await leerFilaLogo(academiaId)) ?? null);
}

/**
 * Borra la fila de una academia: la academia vuelve a no tener ninguna fila. La tabla no tiene política de `DELETE` (criterio 1) y su RLS es forzada, así que ni el dueño
 * puede borrarla con un `DELETE`: en una sola transacción se quita y se vuelve a poner `FORCE ROW LEVEL SECURITY` (el dueño no está sujeto a una RLS no forzada).
 */
export async function borrarFilaLogo(academiaId: string): Promise<void> {
  await conClienteComo('propietario', async (cliente) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query('ALTER TABLE logos_academia NO FORCE ROW LEVEL SECURITY');
      await cliente.query('DELETE FROM logos_academia WHERE academia_id = $1::uuid', [academiaId]);
      await cliente.query('ALTER TABLE logos_academia FORCE ROW LEVEL SECURITY');
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

/** Los archivos de logo de una academia en el almacén (rutas relativas a la raíz, ordenadas). */
export function archivosDeLogo(raiz: string, academiaId: string): string[] {
  const carpeta = path.join(raiz, 'academias', academiaId, 'logo');
  if (!fs.existsSync(carpeta)) return [];
  return fs
    .readdirSync(carpeta)
    .map((nombre) => `academias/${academiaId}/logo/${nombre}`)
    .sort();
}

/** Todos los archivos del almacén bajo `academias/{academiaId}` (cualquier carpeta). */
export function archivosDeAcademia(raiz: string, academiaId: string): string[] {
  const base = path.join(raiz, 'academias', academiaId);
  const resultado: string[] = [];
  const recorrer = (carpeta: string, prefijo: string): void => {
    if (!fs.existsSync(carpeta)) return;
    for (const entrada of fs.readdirSync(carpeta, { withFileTypes: true })) {
      const relativa = `${prefijo}/${entrada.name}`;
      if (entrada.isDirectory()) recorrer(path.join(carpeta, entrada.name), relativa);
      else resultado.push(relativa);
    }
  };
  recorrer(base, `academias/${academiaId}`);
  return resultado.sort();
}

/** Escribe un archivo en el almacén en disco, en la ruta de una clave, sin pasar por el `AlmacenArchivos` de la aplicación. */
export function escribirArchivoDeClave(raiz: string, clave: string, contenido: Buffer): void {
  const destino = path.join(raiz, ...clave.split('/'));
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, contenido);
}

export type ColumnasLogo = Record<string, unknown>;

/** Las columnas de una fila de `logos_academia` válida (con un logo de 300 × 200); `sobre` cambia o agrega columnas. */
export function filaDeLogoValida(academiaId: string, sobre: ColumnasLogo = {}): ColumnasLogo {
  const version = randomUUID();
  return {
    academia_id: academiaId,
    clave: `academias/${academiaId}/logo/logo-${version}.png`,
    version,
    ancho: 300,
    alto: 200,
    bytes: 4096,
    actualizado_en: new Date('2026-11-11T15:00:00.000Z'),
    actualizado_por: null,
    ...sobre,
  };
}

/** La fila de una academia sin logo: todas las columnas del logo nulas (criterio 1). */
export function filaDeLogoVacia(academiaId: string, sobre: ColumnasLogo = {}): ColumnasLogo {
  return filaDeLogoValida(academiaId, { clave: null, version: null, ancho: null, alto: null, bytes: null, ...sobre });
}

/** `INSERT` de una fila con el rol y el contexto indicados (por defecto, el contexto de la academia de la fila). */
export async function insertarFilaDeLogo(
  rol: RolPruebas,
  columnas: ColumnasLogo,
  contexto: Contexto | undefined = { academiaId: String(columnas['academia_id']) },
): Promise<void> {
  const nombres = Object.keys(columnas);
  await ejecutarComo(
    rol,
    `INSERT INTO logos_academia (${nombres.join(', ')}) VALUES (${nombres.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(columnas),
    contexto,
  );
}

/** `UPDATE` de la fila de una academia con el rol y el contexto indicados; devuelve las filas afectadas. */
export async function actualizarFilaDeLogo(
  rol: RolPruebas,
  academiaId: string,
  cambios: ColumnasLogo,
  contexto: Contexto | undefined = { academiaId },
): Promise<number> {
  const nombres = Object.keys(cambios);
  const resultado = await ejecutarComo(
    rol,
    `UPDATE logos_academia SET ${nombres.map((nombre, i) => `${nombre} = $${i + 2}`).join(', ')} WHERE academia_id = $1::uuid`,
    [academiaId, ...Object.values(cambios)],
    contexto,
  );
  return resultado.rowCount ?? 0;
}

export interface LogoSembrado {
  version: string;
  clave: string;
  png: Buffer;
  ancho: number;
  alto: number;
}

/**
 * Deja un logo vigente de la academia sin pasar por la API: escribe el archivo en el almacén en disco y la fila de `logos_academia` (como dueño,
 * con una clave y una versión que cumplen los `CHECK` del criterio 2). Sin `png`, un PNG con transparencia de 300 × 200.
 */
export async function sembrarLogo(
  raiz: string,
  academiaId: string,
  opciones: { png?: Buffer; actualizadoPor?: string | null; sinArchivo?: boolean } = {},
): Promise<LogoSembrado> {
  const bytes = opciones.png ?? (await pngTransparente(300, 200));
  const { width, height } = await sharp(bytes).metadata();
  const ancho = width ?? 0;
  const alto = height ?? 0;
  const version = randomUUID();
  const clave = `academias/${academiaId}/logo/logo-${version}.png`;
  if (!opciones.sinArchivo) escribirArchivoDeClave(raiz, clave, bytes);
  await ejecutarComo(
    'propietario',
    `INSERT INTO logos_academia (academia_id, clave, version, ancho, alto, bytes, actualizado_en, actualizado_por)
     VALUES ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8::uuid)
     ON CONFLICT (academia_id) DO UPDATE SET clave = EXCLUDED.clave, version = EXCLUDED.version, ancho = EXCLUDED.ancho,
       alto = EXCLUDED.alto, bytes = EXCLUDED.bytes, actualizado_en = EXCLUDED.actualizado_en, actualizado_por = EXCLUDED.actualizado_por`,
    [academiaId, clave, version, ancho, alto, bytes.length, new Date(), opciones.actualizadoPor ?? null],
    { academiaId },
  );
  return { version, clave, png: bytes, ancho, alto };
}

// ---------------------------------------------------------------------------------------------------------------------
// PNG a mano
// ---------------------------------------------------------------------------------------------------------------------

/** Un trozo de PNG: largo, tipo, datos y CRC. */
export function trozoPng(tipo: string, datos: Buffer): Buffer {
  const cabeza = Buffer.alloc(4);
  cabeza.writeUInt32BE(datos.length, 0);
  const tipoYDatos = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(tipoYDatos), 0);
  return Buffer.concat([cabeza, tipoYDatos, crc]);
}

export interface TrozoLeido {
  tipo: string;
  largo: number;
}

/** Los trozos de un PNG en orden, hasta `IEND` incluido, y el desplazamiento donde termina la imagen. */
export function trozosDe(png: Buffer): { trozos: TrozoLeido[]; fin: number } {
  const trozos: TrozoLeido[] = [];
  let posicion = FIRMA_PNG.length;
  while (posicion + 8 <= png.length) {
    const largo = png.readUInt32BE(posicion);
    const tipo = png.toString('latin1', posicion + 4, posicion + 8);
    trozos.push({ tipo, largo });
    posicion += 12 + largo;
    if (tipo === 'IEND') break;
  }
  return { trozos, fin: posicion };
}

/** ¿El PNG termina exactamente donde termina `IEND`, sin un solo byte después? */
export function terminaEnIend(png: Buffer): boolean {
  const { trozos, fin } = trozosDe(png);
  return trozos.at(-1)?.tipo === 'IEND' && fin === png.length;
}

/** Ancho, alto, profundidad de bits y tipo de color del encabezado `IHDR` de un PNG. */
export function encabezadoDe(png: Buffer): { ancho: number; alto: number; profundidad: number; tipoDeColor: number } {
  return {
    ancho: png.readUInt32BE(16),
    alto: png.readUInt32BE(20),
    profundidad: png.readUInt8(24),
    tipoDeColor: png.readUInt8(25),
  };
}

/** Los tipos de trozo que ningún logo guardado puede llevar: texto, perfil de color, EXIF y animación (criterio 7). */
export const TROZOS_PROHIBIDOS: readonly string[] = ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'iCCP', 'acTL', 'fcTL', 'fdAT'];

/** Inserta trozos justo después del `IHDR` de un PNG. */
export function insertarTrozosTrasIhdr(png: Buffer, trozos: readonly Buffer[]): Buffer {
  const finDeIhdr = FIRMA_PNG.length + 12 + 13;
  return Buffer.concat([png.subarray(0, finDeIhdr), ...trozos, png.subarray(finDeIhdr)]);
}

/** Un PNG gris de `ancho` × `alto`, opaco, sin alfa (el de la 005b, escrito a mano; sirve para tamaños enormes con 1 bit). */
export function pngNegro(
  ancho: number,
  alto: number,
  opciones: { profundidad?: 1 | 8; despues?: Buffer } = {},
): Buffer {
  const profundidad = opciones.profundidad ?? 8;
  const bytesPorFila = profundidad === 8 ? ancho : Math.ceil(ancho / 8);
  const crudo = Buffer.alloc((bytesPorFila + 1) * alto);
  const encabezado = Buffer.alloc(13);
  encabezado.writeUInt32BE(ancho, 0);
  encabezado.writeUInt32BE(alto, 4);
  encabezado[8] = profundidad;
  encabezado[9] = 0;
  const partes = [
    FIRMA_PNG,
    trozoPng('IHDR', encabezado),
    trozoPng('IDAT', zlib.deflateSync(crudo, { level: 1 })),
    trozoPng('IEND', Buffer.alloc(0)),
  ];
  if (opciones.despues) partes.push(opciones.despues);
  return Buffer.concat(partes);
}

/** Pega bytes después de la imagen (un archivo «políglota»). */
export function conBytesAlFinal(imagen: Buffer, extra: Buffer): Buffer {
  return Buffer.concat([imagen, extra]);
}

/**
 * Un PNG animado (APNG) de `ancho` × `alto` con dos cuadros: el primero rojo (el que decodifica `IDAT`) y el segundo azul (`fdAT`). El primer cuadro es
 * el único que debe quedar en el logo.
 */
export function pngAnimado(ancho: number, alto: number): Buffer {
  const cuadro = (r: number, g: number, b: number): Buffer => {
    const fila = Buffer.alloc(1 + ancho * 4);
    for (let x = 0; x < ancho; x++) {
      fila[1 + x * 4] = r;
      fila[2 + x * 4] = g;
      fila[3 + x * 4] = b;
      fila[4 + x * 4] = 255;
    }
    return Buffer.concat(Array.from({ length: alto }, () => fila));
  };
  const encabezado = Buffer.alloc(13);
  encabezado.writeUInt32BE(ancho, 0);
  encabezado.writeUInt32BE(alto, 4);
  encabezado[8] = 8;
  encabezado[9] = 6; // RGBA
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2, 0); // cuadros
  control.writeUInt32BE(0, 4); // repeticiones: infinito
  const controlDeCuadro = (secuencia: number): Buffer => {
    const datos = Buffer.alloc(26);
    datos.writeUInt32BE(secuencia, 0);
    datos.writeUInt32BE(ancho, 4);
    datos.writeUInt32BE(alto, 8);
    datos.writeUInt32BE(0, 12);
    datos.writeUInt32BE(0, 16);
    datos.writeUInt16BE(100, 20);
    datos.writeUInt16BE(1000, 22);
    return trozoPng('fcTL', datos);
  };
  const segundo = Buffer.concat([Buffer.from([0, 0, 0, 2]), zlib.deflateSync(cuadro(0, 0, 255))]);
  return Buffer.concat([
    FIRMA_PNG,
    trozoPng('IHDR', encabezado),
    trozoPng('acTL', control),
    controlDeCuadro(0),
    trozoPng('IDAT', zlib.deflateSync(cuadro(255, 0, 0))),
    controlDeCuadro(1),
    trozoPng('fdAT', segundo),
    trozoPng('IEND', Buffer.alloc(0)),
  ]);
}

/** Texto que las pruebas buscan, y que no puede quedar en lo guardado. */
export const MARCA_SECRETA = 'SECRETO-022-LOGO';

/**
 * Un PNG con un perfil de color ICC y los tres trozos de texto (`tEXt`, `iTXt` y `zTXt`) con `MARCA_SECRETA` (criterio 7). Control: lo subido sí los lleva.
 */
export async function pngConMetadatos(ancho: number, alto: number): Promise<Buffer> {
  const base = await sharp({
    create: { width: ancho, height: alto, channels: 4, background: { r: 10, g: 120, b: 200, alpha: 1 } },
  })
    .withIccProfile('srgb')
    .png()
    .toBuffer();
  const texto = trozoPng(
    'tEXt',
    Buffer.concat([Buffer.from('Comment\0', 'latin1'), Buffer.from(MARCA_SECRETA, 'latin1')]),
  );
  const internacional = trozoPng(
    'iTXt',
    Buffer.concat([Buffer.from('Description\0\0\0\0\0', 'latin1'), Buffer.from(MARCA_SECRETA, 'utf8')]),
  );
  const comprimido = trozoPng(
    'zTXt',
    Buffer.concat([Buffer.from('Software\0\0', 'latin1'), zlib.deflateSync(Buffer.from(MARCA_SECRETA, 'latin1'))]),
  );
  return insertarTrozosTrasIhdr(base, [texto, internacional, comprimido]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Imágenes con sharp
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Un PNG RGBA de `ancho` × `alto` transparente, con un cuadrado rojo opaco de la mitad del lado menor en la esquina superior izquierda (a 10 px del
 * borde). Sirve para comprobar que la transparencia se conserva: el píxel (10 + lado / 2, igual) es rojo opaco y la esquina inferior derecha, transparente.
 */
export async function pngTransparente(ancho: number, alto: number): Promise<Buffer> {
  const lado = Math.floor(Math.min(ancho, alto) / 2);
  return sharp({ create: { width: ancho, height: alto, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: { create: { width: lado, height: lado, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } },
        left: 10,
        top: 10,
      },
    ])
    .png()
    .toBuffer();
}

/** Un PNG opaco de un solo color (RGB). */
export async function pngSolido(ancho: number, alto: number, color = { r: 200, g: 40, b: 40 }): Promise<Buffer> {
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: color } })
    .png()
    .toBuffer();
}

/** Un PNG con paleta (tipo de color 3) y transparencia. */
export async function pngConPaleta(ancho: number, alto: number): Promise<Buffer> {
  return sharp(await pngTransparente(ancho, alto))
    .png({ palette: true })
    .toBuffer();
}

/** Un PNG en escala de grises de 8 bits (tipo de color 0 o 2 según la escala de `sharp`, nunca RGBA). */
export async function pngEnGrises(ancho: number, alto: number): Promise<Buffer> {
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 90, g: 90, b: 90 } } })
    .grayscale()
    .png()
    .toBuffer();
}

/** Un JPEG CMYK (4 canales). */
export async function jpegCmyk(ancho: number, alto: number): Promise<Buffer> {
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 20, g: 90, b: 160 } } })
    .toColourspace('cmyk')
    .jpeg()
    .toBuffer();
}

export type FormatoAjeno = 'gif' | 'webp' | 'tiff' | 'avif';

/** Una imagen válida de otro formato (GIF, WebP, TIFF o AVIF), que el logo no admite. */
export async function imagenAjena(formato: FormatoAjeno, ancho = 200, alto = 200): Promise<Buffer> {
  const base = sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 200, g: 40, b: 40 } } });
  return base[formato]().toBuffer();
}

/** Un SVG con un script y una referencia externa. */
export const SVG_PELIGROSO = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="200">' +
    '<script>alert(1)</script><image xlink:href="http://ejemplo.invalid/x.png" width="200" height="200"/></svg>',
  'utf8',
);

/** La firma de un PNG seguida de un SVG: dice ser un PNG pero no lo es. */
export const SVG_CON_FIRMA_PNG = Buffer.concat([FIRMA_PNG, SVG_PELIGROSO]);

/** Una página HTML con un script y el principio de un ZIP, para pegar después del final de una imagen válida. */
export const COLA_POLIGLOTA = Buffer.concat([
  Buffer.from('<html><body><script>alert("POLIGLOTA")</script></body></html>', 'utf8'),
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from(`${MARCA_SECRETA} contenido de otro formato`, 'latin1'),
]);

/** Los bytes de una imagen decodificada: `ancho * alto * 4` (RGBA). */
export async function pixelesRgba(png: Buffer): Promise<{ datos: Buffer; ancho: number; alto: number }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { datos: data, ancho: info.width, alto: info.height };
}

/** El píxel (x, y) de un PNG como `[r, g, b, a]`. */
export async function pixelEn(png: Buffer, x: number, y: number): Promise<[number, number, number, number]> {
  const { datos, ancho } = await pixelesRgba(png);
  const desde = (y * ancho + x) * 4;
  return [datos[desde] ?? -1, datos[desde + 1] ?? -1, datos[desde + 2] ?? -1, datos[desde + 3] ?? -1];
}

/** Ancho y alto de una imagen según `sharp`. */
export async function dimensionesDe(imagen: Buffer): Promise<{ ancho: number; alto: number }> {
  const { width, height } = await sharp(imagen).metadata();
  return { ancho: width ?? 0, alto: height ?? 0 };
}
