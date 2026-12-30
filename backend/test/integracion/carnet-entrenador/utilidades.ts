// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { DestinationStream } from 'pino';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { escucharAplicacion } from '../../utilidades/carreras';
import { type AppCarnet, GeneradorDeCarnetDePrueba, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { subirFotoPanel, type OpcionesFotoPanel } from '../../utilidades/escenario-foto-panel';
import {
  cargarFuncionalidad005,
  EnviadorDePrueba,
  type Objeto,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import {
  type AlmacenArchivosPrueba,
  archivosBajo,
  borrarDirectorio,
  cargarAlmacen,
  cargarSharp,
  directorioTemporal,
} from '../../utilidades/inscripciones-005b';
import { crearSuperadminDePrueba, type SuperadminDePrueba } from '../../utilidades/superadmins';
import { crearAppConReloj, rutasRegistradas } from '../../utilidades/usuarios';
import { en, enLima, type Escenario035, LUNES, sembrarBase, sembrarQr } from '../asistencia-entrenadores/utilidades';

/**
 * Utilidades de las pruebas protegidas de la 047a (carnet del entrenador y carnet impreso, `specs/047-carnets/spec.md`, criterios 1 a 16). Solo usan SQL,
 * HTTP y los contratos públicos: no importan nada de la implementación. El escenario es el de la 035 (`sembrarBase`: academias A y B con su personal, sus
 * entrenadores y sus clases). Lo único que se carga de producción y todavía no existe es el token `GENERADOR_PDF_CARNET_ENTRENADOR`
 * (`modulos/carnets/index.ts`, plan.md), con importación dinámica: si falta, cada prueba falla con un mensaje claro.
 */

export const RUTA_MI_CARNET_ENTRENADOR = '/api/mi-carnet-entrenador';
export const RUTA_MI_CARNET_ENTRENADOR_PDF = '/api/mi-carnet-entrenador/pdf';
export const RUTA_MI_FOTO_ENTRENADOR = '/api/mi-carnet-entrenador/foto';
export const RUTA_CARNETS_ENTRENADORES = '/api/carnets/entrenadores';
export const rutaCarnetEntrenador = (id: string): string => `/api/carnets/entrenadores/${id}`;
export const rutaCarnetEntrenadorPdf = (id: string): string => `/api/carnets/entrenadores/${id}/pdf`;
export const rutaFotoEntrenador = (id: string): string => `/api/carnets/entrenadores/${id}/foto`;

export const ACCION_FOTO_ENTRENADOR = 'ENTRENADOR_FOTO_ACTUALIZADA';

/** Lunes de la 035 a las 10:00 de Lima: el instante del `RELOJ` y de las sesiones. */
export const AHORA_047 = enLima(LUNES, '10:00');

export const PREFIJO_ENTRENADOR = 'AQE1:';

export interface Escenario047 extends Escenario035 {
  superadmin: SuperadminDePrueba;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que todavía no existe: se exige con un mensaje claro
// ---------------------------------------------------------------------------------------------------------------------

export async function exigirTablaDeFotos(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.fotos_entrenadores') IS NOT NULL AS existe`,
  );
  expect(
    (rows[0] as { existe: boolean }).existe,
    'Falta la funcionalidad de la 047a: la migración no creó la tabla fotos_entrenadores',
  ).toBe(true);
}

const RUTAS_DE_LA_047A: readonly RegExp[] = [
  /^GET \/api\/mi-carnet-entrenador$/,
  /^GET \/api\/mi-carnet-entrenador\/pdf$/,
  /^PUT \/api\/mi-carnet-entrenador\/foto$/,
  /^GET \/api\/carnets\/entrenadores$/,
  /^GET \/api\/carnets\/entrenadores\/:\w+$/,
  /^GET \/api\/carnets\/entrenadores\/:\w+\/pdf$/,
  /^PUT \/api\/carnets\/entrenadores\/:\w+\/foto$/,
];

/** Sin esto, el 401 del guardia global o el 404 de una ruta que no existe harían pasar pruebas por casualidad. */
export function exigirRutas047a(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan = RUTAS_DE_LA_047A.filter((patron) => !registradas.some((ruta) => patron.test(ruta))).map(String);
  expect(faltan, 'Falta la funcionalidad de la 047a: estas rutas no están registradas').toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación de pruebas
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesApp047 {
  nivelRegistro?: string;
  destinoRegistro?: DestinationStream;
  /** Reemplaza al generador del PDF del entrenador (`GENERADOR_PDF_CARNET_ENTRENADOR`). Sin esto, la API usa el suyo. */
  generadorEntrenador?: GeneradorDeCarnetDePrueba;
  /** Reemplaza al generador del PDF del alumno (`GENERADOR_PDF_CARNET`). */
  generadorAlumno?: GeneradorDeCarnetDePrueba;
  envolverAlmacen?: (real: AlmacenArchivosPrueba) => AlmacenArchivosPrueba;
  /** `true`: con los límites por IP reales (sin esto se desactivan). */
  conLimites?: boolean;
}

async function cargarToken(modulo: 'alumnos' | 'carnets', nombre: string): Promise<symbol> {
  const ruta = path.resolve(__dirname, '..', '..', '..', 'src', 'modulos', modulo, 'index.ts');
  let cargado: Record<string, unknown>;
  try {
    cargado = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 047a: no se pudo cargar "backend/src/modulos/${modulo}/index.ts" (${motivo}).`,
      { cause: error },
    );
  }
  if (cargado[nombre] === undefined) {
    throw new Error(
      `Falta la funcionalidad de la 047a: "backend/src/modulos/${modulo}/index.ts" no exporta ${nombre}.`,
    );
  }
  return cargado[nombre] as symbol;
}

const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

function leerJsonObjeto(texto: string): Objeto | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null;
  } catch {
    return null;
  }
}

/**
 * La forma de `crearAppCarnet` (008a) con los dos generadores de PDF reemplazables. Si lo que se reemplaza todavía no existe, la aplicación se crea
 * igual y cada petición falla con el motivo (no se lanza aquí: rompería el `beforeAll` y dejaría las pruebas omitidas).
 */
export async function crearApp047(opciones: OpcionesApp047 = {}): Promise<AppCarnet> {
  const raiz = directorioTemporal();
  const correo = new EnviadorDePrueba();
  let error: Error | undefined;
  let almacen: AlmacenArchivosPrueba | undefined;
  let tokenAlmacen: symbol | undefined;
  let tokenCorreo: symbol | undefined;
  const generadores: [symbol, GeneradorDeCarnetDePrueba][] = [];
  try {
    const modulo = await cargarAlmacen();
    tokenAlmacen = modulo.ALMACEN_ARCHIVOS;
    const disco = new modulo.AlmacenArchivosDisco(raiz);
    almacen = opciones.envolverAlmacen ? opciones.envolverAlmacen(disco) : disco;
    tokenCorreo = (
      await cargarFuncionalidad005<{ ENVIADOR_CORREO: symbol }>('infraestructura/correo/index.ts', ['ENVIADOR_CORREO'])
    ).ENVIADOR_CORREO;
    if (opciones.generadorAlumno) {
      generadores.push([await cargarToken('alumnos', 'GENERADOR_PDF_CARNET'), opciones.generadorAlumno]);
    }
    if (opciones.generadorEntrenador) {
      generadores.push([await cargarToken('carnets', 'GENERADOR_PDF_CARNET_ENTRENADOR'), opciones.generadorEntrenador]);
    }
  } catch (causa) {
    error = causa instanceof Error ? causa : new Error(String(causa));
  }
  const { app, reloj } = await crearAppConReloj(AHORA_047, {
    nivelRegistro: opciones.nivelRegistro ?? 'silent',
    destinoRegistro: opciones.destinoRegistro,
    ajustar: (constructor) => {
      let ajustado = opciones.conLimites
        ? constructor
        : constructor.overrideProvider(ThrottlerStorage).useValue(almacenSinLimites);
      if (tokenAlmacen && almacen) ajustado = ajustado.overrideProvider(tokenAlmacen).useValue(almacen);
      if (tokenCorreo) ajustado = ajustado.overrideProvider(tokenCorreo).useValue(correo);
      for (const [token, generador] of generadores) {
        ajustado = ajustado.overrideProvider(token).useValue(generador.proveedor);
      }
      return ajustado;
    },
  });
  const escuchando = await escucharAplicacion(app);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

  async function enviar(
    metodo: string,
    ruta: string,
    op: { cookie?: string; headers?: Record<string, string>; cuerpo?: unknown } = {},
  ): Promise<RespuestaCarnet> {
    if (error) throw error;
    const headers: Record<string, string> = { ...op.headers };
    if (op.cookie) headers['cookie'] = op.cookie;
    let body: string | undefined;
    if (op.cuerpo !== undefined) {
      body = JSON.stringify(op.cuerpo);
      headers['content-type'] = 'application/json';
    }
    const respuesta = await fetch(`${base}${ruta}`, { method: metodo, headers, body });
    const cuerpo = Buffer.from(await respuesta.arrayBuffer());
    const texto = cuerpo.toString('utf8');
    return {
      status: respuesta.status,
      body: leerJsonObjeto(texto),
      texto,
      headers: respuesta.headers,
      cacheControl: respuesta.headers.get('cache-control'),
      cuerpo,
    };
  }

  return {
    app,
    reloj,
    raiz,
    almacen: almacen as AlmacenArchivosPrueba,
    correo,
    http: {
      enviar,
      get: (ruta, op) => enviar('GET', ruta, op),
      post: (ruta, cuerpo, op) => enviar('POST', ruta, { ...op, cuerpo }),
      cerrar: () => escuchando.cerrar(),
    },
    async cerrarTodo() {
      await escuchando.cerrar();
      borrarDirectorio(raiz);
    },
    vaciarAlmacen() {
      borrarDirectorio(raiz);
      fs.mkdirSync(raiz, { recursive: true });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario y sesiones
// ---------------------------------------------------------------------------------------------------------------------

/**
 * La tabla y las rutas de la 047a, y el escenario de la 035 (A con AD, S, E1 «Mario Quispe» y E2 «Lucia Flores»; B con su personal y E1B «Fabian
 * Zegarra») con el QR de los tres entrenadores, un Superadmin, el almacén vacío y el `RELOJ` en `AHORA_047`.
 */
export async function prepararEscenario047(ctx: AppCarnet): Promise<Escenario047> {
  await ctx.http.get('/api/salud');
  await exigirTablaDeFotos();
  exigirRutas047a(ctx.app);
  ctx.vaciarAlmacen();
  const base = await sembrarBase({ conAlumnos: false });
  base.qr = {
    e1: await sembrarQr(base.A.id, base.e1.id),
    e2: await sembrarQr(base.A.id, base.e2.id),
    e1B: await sembrarQr(base.B.id, base.e1B.id),
  };
  ctx.reloj.fijar(AHORA_047);
  return { ...base, superadmin: await crearSuperadminDePrueba() };
}

export const sesiones = (ctx: AppCarnet, esc: Escenario035) => en(ctx, esc, AHORA_047);

// ---------------------------------------------------------------------------------------------------------------------
// Respuestas
// ---------------------------------------------------------------------------------------------------------------------

export interface CarnetEntrenadorApi {
  academia: { nombre: string };
  entrenador: { id: string; nombres: string; apellidos: string; dni: string };
  foto: string | null;
  qr: { contenido: string; generadoEn: string } | null;
}

export interface FilaDeListaApi {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  foto: string | null;
  tieneQr: boolean;
}

export const codigoDe = (respuesta: Pick<RespuestaApi, 'body'>): string | undefined =>
  typeof respuesta.body?.['codigo'] === 'string' ? respuesta.body['codigo'] : undefined;

export function carnetEntrenadorDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): CarnetEntrenadorApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 400)}`).toBe(
    200,
  );
  return respuesta.body as unknown as CarnetEntrenadorApi;
}

export function listaDeCarnetsDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): FilaDeListaApi[] {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 400)}`).toBe(
    200,
  );
  expect(Object.keys(respuesta.body ?? {})).toEqual(['entrenadores']);
  return (respuesta.body as unknown as { entrenadores: FilaDeListaApi[] }).entrenadores;
}

// ---------------------------------------------------------------------------------------------------------------------
// La foto: la tabla, los archivos y la subida
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaFoto {
  entrenador_id: string;
  clave: string;
  version: string;
  actualizado_en: Date;
  actualizado_por: string;
}

export async function fotosDe(academiaId: string): Promise<FilaFoto[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT entrenador_id, clave, version, actualizado_en, actualizado_por FROM fotos_entrenadores
      WHERE academia_id = $1::uuid ORDER BY entrenador_id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaFoto[];
}

export async function fotoDe(academiaId: string, entrenadorId: string): Promise<FilaFoto | undefined> {
  return (await fotosDe(academiaId)).find((fila) => fila.entrenador_id === entrenadorId);
}

export async function claveDeFoto(academiaId: string, entrenadorId: string): Promise<string | null> {
  return (await fotoDe(academiaId, entrenadorId))?.clave ?? null;
}

/** La clave del criterio 1: `academias/{academia}/entrenadores/{entrenador}/foto-{version}.jpg`. */
export function patronDeClaveEntrenador(academiaId: string, entrenadorId: string): RegExp {
  return new RegExp(
    `^academias/${academiaId}/entrenadores/${entrenadorId}/foto-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg$`,
  );
}

export function archivosDelEntrenador(raiz: string, academiaId: string, entrenadorId: string): string[] {
  const prefijo = `academias/${academiaId}/entrenadores/${entrenadorId}`;
  return archivosBajo(path.join(raiz, ...prefijo.split('/'))).map((archivo) => `${prefijo}/${archivo}`);
}

export const comoData = (bytes: Buffer): string => `data:image/jpeg;base64,${bytes.toString('base64')}`;

export interface Color {
  r: number;
  g: number;
  b: number;
}

export async function jpegDeColor(ancho: number, alto: number, color: Color): Promise<Buffer> {
  const sharp = await cargarSharp();
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: color } })
    .jpeg()
    .toBuffer();
}

/** Deja la foto de un entrenador sin pasar por la API (para que las pruebas de lectura no dependan de la subida): archivo y fila. */
export async function sembrarFoto(
  ctx: Pick<AppCarnet, 'raiz'>,
  academiaId: string,
  entrenadorId: string,
  color: Color = { r: 30, g: 120, b: 60 },
  medidas: { ancho: number; alto: number } = { ancho: 600, alto: 720 },
): Promise<{ clave: string; bytes: Buffer }> {
  const version = randomUUID();
  const clave = `academias/${academiaId}/entrenadores/${entrenadorId}/foto-${version}.jpg`;
  const bytes = await jpegDeColor(medidas.ancho, medidas.alto, color);
  const destino = path.join(ctx.raiz, ...clave.split('/'));
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, bytes);
  await ejecutarComo(
    'propietario',
    `INSERT INTO fotos_entrenadores (academia_id, entrenador_id, clave, version, actualizado_en, actualizado_por)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::timestamptz, $2::uuid)`,
    [academiaId, entrenadorId, clave, version, AHORA_047],
    { academiaId },
  );
  return { clave, bytes };
}

/** `PUT` binario a una de las dos rutas de la foto (sin `cuerpo`, un PNG válido de 100 × 100). */
export function subirFotoDeEntrenador(
  ctx: Pick<AppCarnet, 'app'>,
  ruta: string,
  cookie: string | undefined,
  opciones: Omit<OpcionesFotoPanel, 'cookie'> = {},
): Promise<RespuestaApi> {
  return subirFotoPanel(ctx, ruta, { ...opciones, cookie });
}

/** Todo lo que un rechazo no puede cambiar: cada fila de A y de B (también la auditoría) y los archivos del almacén. */
export async function instantanea047(
  ctx: Pick<AppCarnet, 'raiz'>,
  esc: Pick<Escenario035, 'A' | 'B'>,
): Promise<string> {
  return JSON.stringify({
    tablas: await instantaneaDeTodasLasTablas([esc.A, esc.B]),
    archivos: archivosBajo(ctx.raiz),
  });
}
