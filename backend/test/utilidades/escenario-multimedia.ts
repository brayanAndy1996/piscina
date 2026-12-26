// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 36, 38 y 46): la siembra llena la resolución de una foto `VISIBLE` (quien la subió, como la migración con las que ya existen) y admite `PENDIENTE` y `RECHAZADA`, con quién resolvió y el motivo. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { type AlumnoDeAsistencia } from './escenario-asistencia';
import { type AppCarnet } from './escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  type OpcionesAlumnoDe012,
  prepararEscenarioDelEntrenador,
} from './escenario-entrenador';
import { type Objeto, type RespuestaApi } from './inscripciones';
import { archivosBajo, jpeg, png, subirFoto } from './inscripciones-005b';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 014a (fotos del alumno, consentimiento de imagen y galería). Solo usan SQL, HTTP, el sistema de archivos del almacén de pruebas y
 * los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación nueva. Reutilizan el escenario de la 012 (A y B con sus usuarios, tres
 * entrenadores E1, E2 y E3, dos de ellos con clases propias) y le suman las rutas, las filas de `multimedia` y de `consentimientos` sembradas como dueño (con sus archivos
 * en el almacén temporal) y la subida cruda con cualquier cabecera. Lo que todavía no existe (la tabla, la columna `registrado_por` y las diez rutas) se exige con un mensaje
 * claro y DESPUÉS de sembrar lo que no depende de ello, para que la corrida en rojo también valide los sembradores: ninguna prueba pasa por casualidad con una ruta
 * inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_MI_GALERIA = '/api/mi-panel/multimedia';
export const rutaSubir = (alumnoId: string): string => `/api/multimedia/alumnos/${alumnoId}`;
export const rutaLista = rutaSubir;
export const rutaArchivo = (id: string): string => `/api/multimedia/${id}/archivo`;
export const rutaMiniatura = (id: string): string => `/api/multimedia/${id}/miniatura`;
export const rutaBorrar = (id: string): string => `/api/multimedia/${id}`;
export const rutaMiArchivo = (id: string): string => `/api/mi-panel/multimedia/${id}/archivo`;
export const rutaMiMiniatura = (id: string): string => `/api/mi-panel/multimedia/${id}/miniatura`;
export const rutaConsentimiento = (alumnoId: string): string => `/api/alumnos/${alumnoId}/consentimiento-imagen`;

const RUTAS_DE_LA_014: readonly RegExp[] = [
  /^POST \/api\/multimedia\/alumnos\/:\w+$/,
  /^GET \/api\/multimedia\/alumnos\/:\w+$/,
  /^GET \/api\/multimedia\/:\w+\/archivo$/,
  /^GET \/api\/multimedia\/:\w+\/miniatura$/,
  /^DELETE \/api\/multimedia\/:\w+$/,
  /^GET \/api\/mi-panel\/multimedia$/,
  /^GET \/api\/mi-panel\/multimedia\/:\w+\/archivo$/,
  /^GET \/api\/mi-panel\/multimedia\/:\w+\/miniatura$/,
  /^GET \/api\/alumnos\/:\w+\/consentimiento-imagen$/,
  /^POST \/api\/alumnos\/:\w+\/consentimiento-imagen$/,
];

/** Falla con un mensaje claro si alguna de las diez rutas de la 014 no está registrada (la funcionalidad no existe todavía). */
export function exigirRutasDe014(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_014) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 014: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** Falla con un mensaje claro si la migración de la 014 todavía no creó la tabla `multimedia` ni la columna `consentimientos.registrado_por`. */
export async function exigirTablasDe014(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.multimedia') IS NOT NULL AS multimedia,
            EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'consentimientos' AND column_name = 'registrado_por') AS registrado_por`,
  );
  const fila = rows[0] as { multimedia: boolean; registrado_por: boolean };
  expect(
    fila.multimedia,
    'Falta la funcionalidad de la 014: la migración de la tabla multimedia no está aplicada',
  ).toBe(true);
  expect(
    fila.registrado_por,
    'Falta la funcionalidad de la 014: la migración de consentimientos.registrado_por no está aplicada',
  ).toBe(true);
}

/** Las dos comprobaciones juntas: se llama al final del `beforeEach`, después de sembrar lo que no depende de la 014. */
export async function exigirFuncionalidadDe014(ctx: { app: NestExpressApplication }): Promise<void> {
  await exigirTablasDe014();
  exigirRutasDe014(ctx.app);
}

const FALTA_LO_DE_LA_014 = new Set(['42P01', '42704', '42703']);

/** Convierte «no existe la tabla, el tipo o la columna» de la 014 en un mensaje claro de funcionalidad pendiente. */
export async function conMensajeDe014<T>(trabajo: () => Promise<T>): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (
      (code === '42703' && /resuelta_por|resuelta_en|motivo_rechazo/.test(message ?? '')) ||
      (code === '22P02' && /estado_multimedia/.test(message ?? ''))
    ) {
      throw new Error(`${FALTA_LA_041B}.`, { cause: error });
    }
    if (
      code !== undefined &&
      FALTA_LO_DE_LA_014.has(code) &&
      /multimedia|registrado_por|tipo_multimedia|estado_multimedia/.test(message ?? '')
    ) {
      throw new Error('Falta la funcionalidad de la 014: la migración de multimedia no está aplicada.', {
        cause: error,
      });
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// La 041b: fotos con aprobación (estados `PENDIENTE` y `RECHAZADA`, columnas de la resolución y rutas de la bandeja)
// ---------------------------------------------------------------------------------------------------------------------

const FALTA_LA_041B =
  'Falta la funcionalidad de la 041b: las migraciones _estados_de_foto y _fotos_con_aprobacion no están aplicadas';

/** Si ya existen las columnas de la resolución (`resuelta_por`, `resuelta_en` y `motivo_rechazo`) y los estados `PENDIENTE` y `RECHAZADA`. */
export async function hayModeloDe041b(): Promise<boolean> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT (SELECT pg_catalog.count(*) FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'multimedia'
                AND column_name IN ('resuelta_por', 'resuelta_en', 'motivo_rechazo'))::int AS columnas,
            (SELECT pg_catalog.count(*) FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid
              WHERE t.typname = 'estado_multimedia' AND e.enumlabel IN ('PENDIENTE', 'RECHAZADA'))::int AS estados`,
  );
  const fila = rows[0] as { columnas: number; estados: number };
  return fila.columnas === 3 && fila.estados === 2;
}

/** Falla con un mensaje claro si las migraciones de la 041b todavía no están. */
export async function exigirModeloDe041b(): Promise<void> {
  if (!(await hayModeloDe041b())) throw new Error(`${FALTA_LA_041B}.`);
}

export const rutaAprobarFoto = (id: string): string => `/api/aprobaciones/fotos/${id}/aprobacion`;
export const rutaRechazarFoto = (id: string): string => `/api/aprobaciones/fotos/${id}/rechazo`;

/** Falla con un mensaje claro si las rutas que resuelven fotos no están registradas. */
export function exigirRutasDe041b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const accion of ['aprobacion', 'rechazo']) {
    const patron = new RegExp(`^POST /api/aprobaciones/(fotos|:\\w+)/:\\w+/${accion}$`);
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(
        `Falta la funcionalidad de la 041b: no está registrada POST /api/aprobaciones/fotos/{id}/${accion}.`,
      );
    }
  }
}

/** El modelo y las dos rutas juntos: se llama DESPUÉS de sembrar lo que no depende de la 041b. */
export async function exigirFuncionalidadDe041b(ctx: { app: NestExpressApplication }): Promise<void> {
  await exigirModeloDe041b();
  exigirRutasDe041b(ctx.app);
}

/** Alguien de la academia que puede resolver (AD o S): quien rechaza una foto sembrada sin `resueltaPor`. */
async function quienResuelveFotos(academiaId: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id FROM usuarios WHERE academia_id = $1::uuid AND rol IN ('ADMIN', 'SECRETARIA') ORDER BY rol, id LIMIT 1`,
    [academiaId],
    { academiaId },
  );
  const fila = rows[0] as { id: string } | undefined;
  if (fila === undefined) throw new Error('No hay quien resuelva en la academia: indica `resueltaPor`.');
  return fila.id;
}

// ---------------------------------------------------------------------------------------------------------------------
// Constantes del escenario (los valores de `spec.md`)
// ---------------------------------------------------------------------------------------------------------------------

export { AHORA_012 };
export const MES_ACTUAL = '2026-11';
export const MULTIMEDIA_MAXIMO_POR_MES = 20;
export const MULTIMEDIA_LADO_GUARDADO = 1600;
export const MULTIMEDIA_LADO_MINIATURA = 400;
export const MULTIMEDIA_SUBIDA_VENCE_MINUTOS = 15;
export const FOTO_TAMANO_MAXIMO = 5_242_880;
export const CREADA_EN = new Date('2026-11-10T15:00:00.000Z');
export const MENSAJE_NO_ENCONTRADO = 'No se encontró el recurso solicitado.';

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelven las rutas (claves exactas del contrato, criterios 17, 18, 20 y 23)
// ---------------------------------------------------------------------------------------------------------------------

const ordenadas = (claves: readonly string[]): string[] => [...new Set(claves)].sort();

export const CLAVES_DE_MULTIMEDIA = ordenadas(['id', 'mes', 'tipo', 'ancho', 'alto', 'subidaEn', 'subidoPor']);
/** La lista del personal y del entrenador suma `estado` y `motivoRechazo` (041b, criterio 46); la subida y la galería del alumno, no. */
export const CLAVES_DE_MULTIMEDIA_DEL_PERSONAL = ordenadas([...CLAVES_DE_MULTIMEDIA, 'estado', 'motivoRechazo']);
export const CLAVES_DEL_AUTOR = ordenadas(['nombres', 'apellidos']);
export const CLAVES_DE_LA_LISTA = ordenadas([
  'mesEnCurso',
  'alumno',
  'consentimientoImagen',
  'subidasDelMes',
  'multimedia',
]);
export const CLAVES_DEL_ALUMNO_DE_LA_LISTA = ordenadas(['id', 'nombres', 'apellidos']);
export const CLAVES_DE_SUBIDAS_DEL_MES = ordenadas(['usadas', 'maximo']);
export const CLAVES_DE_LA_GALERIA = ordenadas(['consentimientoImagen', 'multimedia']);
export const CLAVES_DEL_CONSENTIMIENTO = ordenadas(['esMenor', 'vigente']);
export const CLAVES_DEL_VIGENTE = ordenadas(['aceptado', 'otorgadoPor', 'origen', 'registradoEn']);

export interface MultimediaApi {
  id: string;
  mes: string;
  tipo: string;
  ancho: number;
  alto: number;
  subidaEn: string;
  subidoPor: { nombres: string; apellidos: string };
  /** Solo en la lista del personal y del entrenador (041b). */
  estado?: string;
  motivoRechazo?: string | null;
}

export interface ListaApi {
  mesEnCurso: string;
  alumno: { id: string; nombres: string; apellidos: string };
  consentimientoImagen: boolean;
  subidasDelMes: { usadas: number; maximo: number };
  multimedia: MultimediaApi[];
}

export interface GaleriaApi {
  consentimientoImagen: boolean;
  multimedia: MultimediaApi[];
}

export interface VigenteApi {
  aceptado: boolean;
  otorgadoPor: 'TITULAR' | 'APODERADO';
  origen: 'INSCRIPCION' | 'RECEPCION';
  registradoEn: string;
}

export interface ConsentimientoApi {
  esMenor: boolean;
  vigente: VigenteApi | null;
}

type RespuestaConCuerpo = Pick<RespuestaApi, 'status' | 'body' | 'texto'>;

/** El cuerpo de una respuesta con el estado dado como el tipo pedido; si no, falla con el estado y el cuerpo recibidos. */
export function cuerpoCon<T>(respuesta: RespuestaConCuerpo, estado: number): T {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as T;
}

export const listaDe = (respuesta: RespuestaConCuerpo): ListaApi => cuerpoCon<ListaApi>(respuesta, 200);
export const galeriaDe = (respuesta: RespuestaConCuerpo): GaleriaApi => cuerpoCon<GaleriaApi>(respuesta, 200);
export const consentimientoDe = (respuesta: RespuestaConCuerpo): ConsentimientoApi =>
  cuerpoCon<ConsentimientoApi>(respuesta, 200);

/** Los ids de las fotos de una lista o de una galería, en el orden en que llegaron. */
export const idsDe = (cuerpo: { multimedia: readonly { id: string }[] }): string[] =>
  cuerpo.multimedia.map((foto) => foto.id);

/** Estado y código de una respuesta, para comparar de una vez. */
export function resumen(respuesta: { status: number; body: Objeto | null }): [number, unknown] {
  return [respuesta.status, respuesta.body?.['codigo']];
}

/** Los `detalles` de una respuesta de error, o `undefined`. */
export function detallesDe(respuesta: { body: Objeto | null }): Record<string, unknown> | undefined {
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Record<string, unknown>) : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla `multimedia` (como dueño o como app, con el contexto de la academia)
// ---------------------------------------------------------------------------------------------------------------------

export type Columnas = Record<string, unknown>;
export type EstadoFoto = 'SUBIENDO' | 'PENDIENTE' | 'VISIBLE' | 'RECHAZADA' | 'ELIMINADA' | 'DESCARTADA';

export interface OpcionesDeEscritura {
  contexto?: { academiaId?: string; plataforma?: boolean | string };
}

function contextoDe(academiaId: string, opciones: OpcionesDeEscritura) {
  return 'contexto' in opciones ? opciones.contexto : { academiaId };
}

const TIPO_DE_COLUMNA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  subido_por: 'uuid',
  tipo: 'tipo_multimedia',
  anio: 'smallint',
  mes: 'smallint',
  estado: 'estado_multimedia',
  archivo_clave: 'text',
  miniatura_clave: 'text',
  ancho: 'smallint',
  alto: 'smallint',
  clave_idempotencia: 'uuid',
  creado_en: 'timestamptz',
  actualizado_en: 'timestamptz',
  eliminada_en: 'timestamptz',
  eliminada_por: 'uuid',
  archivos_borrados_en: 'timestamptz',
  resuelta_por: 'uuid',
  resuelta_en: 'timestamptz',
  motivo_rechazo: 'text',
};

function tipoDe(columna: string): string {
  const tipo = TIPO_DE_COLUMNA[columna];
  if (tipo === undefined) throw new Error(`Columna desconocida en la utilidad de pruebas de la 014: ${columna}`);
  return tipo;
}

export interface FilaMultimedia {
  id: string;
  academia_id: string;
  alumno_id: string;
  subido_por: string;
  tipo: string;
  anio: number;
  mes: number;
  estado: EstadoFoto;
  archivo_clave: string;
  miniatura_clave: string;
  ancho: number;
  alto: number;
  clave_idempotencia: string;
  creado_en: Date;
  actualizado_en: Date;
  eliminada_en: Date | null;
  eliminada_por: string | null;
  archivos_borrados_en: Date | null;
  resuelta_por: string | null;
  resuelta_en: Date | null;
  motivo_rechazo: string | null;
}

export interface PadresDeLaFoto {
  academiaId: string;
  alumnoId: string;
  subidoPor: string;
}

/** Las dos claves del almacén de una foto nueva, con un mismo UUID aleatorio propio (DT-6): `academias/{A}/alumnos/{X}/multimedia/foto-{uuid}.jpg` y `miniatura-{uuid}.jpg`. */
export function clavesNuevas(academiaId: string, alumnoId: string): { archivo: string; miniatura: string } {
  const sufijo = randomUUID();
  const carpeta = `academias/${academiaId}/alumnos/${alumnoId}/multimedia`;
  return { archivo: `${carpeta}/foto-${sufijo}.jpg`, miniatura: `${carpeta}/miniatura-${sufijo}.jpg` };
}

/** Una fila de `multimedia` válida y `SUBIENDO` (el estado en que nace toda fila), de noviembre de 2026, con sus fechas fijas; `sobre` cambia o agrega columnas (`undefined` quita la columna). */
export function filaMultimediaValida(padres: PadresDeLaFoto, sobre: Columnas = {}): Columnas {
  const claves = clavesNuevas(padres.academiaId, padres.alumnoId);
  const fila: Columnas = {
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    subido_por: padres.subidoPor,
    tipo: 'FOTO',
    anio: 2026,
    mes: 11,
    estado: 'SUBIENDO',
    archivo_clave: claves.archivo,
    miniatura_clave: claves.miniatura,
    ancho: 800,
    alto: 600,
    clave_idempotencia: randomUUID(),
    creado_en: CREADA_EN,
    actualizado_en: CREADA_EN,
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(fila)) if (valor === undefined) delete fila[clave];
  return fila;
}

/** `INSERT` directo en `multimedia` (con cualquier valor, también inválido); el error de PostgreSQL (con su `code` y su `constraint`) se propaga tal cual. */
export async function insertarMultimedia(
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${tipoDe(nombre)}`);
  await conMensajeDe014(() =>
    ejecutarComo(
      rol,
      `INSERT INTO multimedia (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
      Object.values(todas),
      contextoDe(academiaId, opciones),
    ),
  );
}

/** `UPDATE` directo de una foto por id; devuelve las filas afectadas. */
export async function actualizarMultimedia(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<number> {
  const columnas = Object.keys(cambios);
  const asignaciones = columnas.map((columna, i) => `${columna} = $${i + 1}::${tipoDe(columna)}`);
  const resultado = await conMensajeDe014(() =>
    ejecutarComo(
      rol,
      `UPDATE multimedia SET ${asignaciones.join(', ')} WHERE id = $${columnas.length + 1}::uuid`,
      [...Object.values(cambios), id],
      contextoDe(academiaId, opciones),
    ),
  );
  return resultado.rowCount ?? 0;
}

/** Las fotos de una academia (como dueño, filtrando por su `academia_id`), por mes, fecha e id. */
export async function leerMultimedia(academiaId: string): Promise<FilaMultimedia[]> {
  const { rows } = await conMensajeDe014(() =>
    ejecutarComo(
      'propietario',
      // Las tres columnas de la 041b se leen por `to_jsonb`: antes de su migración valen `null` y las pruebas que no dependen de ella siguen corriendo.
      `SELECT id, academia_id, alumno_id, subido_por, tipo::text AS tipo, anio::int AS anio, mes::int AS mes, estado::text AS estado, archivo_clave,
              miniatura_clave, ancho::int AS ancho, alto::int AS alto, clave_idempotencia, creado_en, actualizado_en, eliminada_en, eliminada_por,
              archivos_borrados_en, (to_jsonb(m) ->> 'resuelta_por')::uuid AS resuelta_por, (to_jsonb(m) ->> 'resuelta_en')::timestamptz AS resuelta_en,
              to_jsonb(m) ->> 'motivo_rechazo' AS motivo_rechazo
         FROM multimedia m WHERE academia_id = $1::uuid ORDER BY anio, mes, creado_en, id`,
      [academiaId],
      { academiaId },
    ),
  );
  return rows as FilaMultimedia[];
}

/** Las fotos de un alumno, de cualquier estado y autor. */
export async function multimediaDe(academiaId: string, alumnoId: string): Promise<FilaMultimedia[]> {
  return (await leerMultimedia(academiaId)).filter((fila) => fila.alumno_id === alumnoId);
}

export async function fotoPorId(academiaId: string, id: string): Promise<FilaMultimedia | undefined> {
  return (await leerMultimedia(academiaId)).find((fila) => fila.id === id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Archivos del almacén de pruebas
// ---------------------------------------------------------------------------------------------------------------------

const rutaEnDisco = (raiz: string, clave: string): string => path.join(raiz, ...clave.split('/'));

export const existeClave = (raiz: string, clave: string): boolean => fs.existsSync(rutaEnDisco(raiz, clave));
export const leerClave = (raiz: string, clave: string): Buffer => fs.readFileSync(rutaEnDisco(raiz, clave));

export function escribirClave(raiz: string, clave: string, contenido: Buffer): void {
  const destino = rutaEnDisco(raiz, clave);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, contenido);
}

export function borrarClave(raiz: string, clave: string): void {
  fs.rmSync(rutaEnDisco(raiz, clave), { force: true });
}

/** Los archivos de multimedia en el almacén (de una academia, o de un alumno si se indica), como claves relativas a la raíz, ordenadas. */
export function archivosDeMultimedia(raiz: string, academiaId: string, alumnoId?: string): string[] {
  const prefijo = `academias/${academiaId}/alumnos/${alumnoId ?? ''}`;
  return archivosBajo(raiz).filter(
    (archivo) => archivo.startsWith(prefijo) && /\/multimedia\/(foto|miniatura)-[^/]+$/.test(archivo),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Fotos sembradas (como dueño, con sus archivos en el almacén temporal)
// ---------------------------------------------------------------------------------------------------------------------

export interface FotoSembrada {
  id: string;
  academiaId: string;
  alumnoId: string;
  subidoPor: string;
  estado: EstadoFoto;
  anio: number;
  mes: number;
  creadaEn: Date;
  archivoClave: string;
  miniaturaClave: string;
  claveIdempotencia: string;
  /** Los bytes que quedaron (o habrían quedado) en el almacén: la foto y su miniatura, distintos en cada foto sembrada. */
  bytes: Buffer;
  bytesMiniatura: Buffer;
  /** La resolución sembrada (`null` si no tiene, o si la 041b todavía no está). */
  resueltaPor: string | null;
  resueltaEn: Date | null;
  motivoRechazo: string | null;
}

export interface OpcionesFotoSembrada extends PadresDeLaFoto {
  /** El estado final (por defecto `VISIBLE`). Siempre se pasa por `SUBIENDO`, como lo exige la base; `RECHAZADA`, además, por `PENDIENTE`. */
  estado?: EstadoFoto;
  anio?: number;
  mes?: number;
  /** `creado_en` (y `actualizado_en` de la fila hasta que cambie de estado). */
  creadaEn?: Date;
  /** Quién la eliminó (por defecto, quien la subió) y cuándo (una hora después de `creadaEn`). */
  eliminadaPor?: string;
  eliminadaEn?: Date;
  /** `false`: la fila existe pero sus archivos no están en el almacén. */
  conArchivos?: boolean;
  /** `true`: además de su estado final, la fila ya tiene `archivos_borrados_en` y sus archivos ya no están (solo `ELIMINADA`, `DESCARTADA` o `RECHAZADA`). */
  archivosBorrados?: boolean;
  claveIdempotencia?: string;
  /** Quién aprobó o rechazó (por defecto: en una `VISIBLE`, quien la subió; en una `RECHAZADA`, alguien de recepción o el administrador). */
  resueltaPor?: string;
  /** Cuándo (por defecto: en una `VISIBLE`, `creadaEn`; en una `RECHAZADA`, una hora después). */
  resueltaEn?: Date;
  /** El motivo de una `RECHAZADA`. */
  motivoRechazo?: string;
  /** Desde qué estado se borró una `ELIMINADA` (por defecto `VISIBLE`). */
  eliminadaDesde?: 'VISIBLE' | 'PENDIENTE';
}

export const MOTIVO_DE_FOTO_RECHAZADA = 'La foto no se ve bien';

let contadorDeFotos = 0;

/**
 * Una foto sembrada en el estado pedido: dos JPEG de verdad (distintos en cada llamada) en el almacén, la fila `SUBIENDO` y después las transiciones que lleguen al estado
 * final (la base solo deja `SUBIENDO` → `PENDIENTE`, `VISIBLE` o `DESCARTADA`; `PENDIENTE` → `VISIBLE`, `RECHAZADA` o `ELIMINADA`; y `VISIBLE` → `ELIMINADA`). `PENDIENTE` y
 * `RECHAZADA` piden la 041b; el resto se siembra igual antes y después de su migración (con ella, una `VISIBLE` lleva quién y cuándo la aprobó).
 */
export async function sembrarFoto(ctx: Pick<AppCarnet, 'raiz'>, opciones: OpcionesFotoSembrada): Promise<FotoSembrada> {
  const { academiaId, alumnoId, subidoPor } = opciones;
  const estado = opciones.estado ?? 'VISIBLE';
  const creadaEn = opciones.creadaEn ?? CREADA_EN;
  const pasaPorPendiente =
    estado === 'PENDIENTE' ||
    estado === 'RECHAZADA' ||
    (estado === 'ELIMINADA' && opciones.eliminadaDesde === 'PENDIENTE');
  if (pasaPorPendiente) await exigirModeloDe041b();
  const pasaPorVisible = estado === 'VISIBLE' || (estado === 'ELIMINADA' && !pasaPorPendiente);
  let resueltaPor: string | null = null;
  let resueltaEn: Date | null = null;
  let motivoRechazo: string | null = null;
  if (estado === 'RECHAZADA') {
    resueltaPor = opciones.resueltaPor ?? (await quienResuelveFotos(academiaId));
    resueltaEn = opciones.resueltaEn ?? new Date(creadaEn.getTime() + 3_600_000);
    motivoRechazo = opciones.motivoRechazo ?? MOTIVO_DE_FOTO_RECHAZADA;
  } else if (pasaPorVisible && (await hayModeloDe041b())) {
    resueltaPor = opciones.resueltaPor ?? subidoPor;
    resueltaEn = opciones.resueltaEn ?? creadaEn;
  }
  contadorDeFotos += 1;
  const color = {
    r: (contadorDeFotos * 53) % 256,
    g: (contadorDeFotos * 97) % 256,
    b: (contadorDeFotos * 29 + 40) % 256,
  };
  const bytes = await jpeg(400 + (contadorDeFotos % 50), 300, { color });
  const bytesMiniatura = await jpeg(100 + (contadorDeFotos % 50), 75, { color });
  const claves = clavesNuevas(academiaId, alumnoId);
  const claveIdempotencia = opciones.claveIdempotencia ?? randomUUID();
  const fila = filaMultimediaValida(
    { academiaId, alumnoId, subidoPor },
    {
      anio: opciones.anio ?? 2026,
      mes: opciones.mes ?? 11,
      archivo_clave: claves.archivo,
      miniatura_clave: claves.miniatura,
      clave_idempotencia: claveIdempotencia,
      creado_en: creadaEn,
      actualizado_en: creadaEn,
    },
  );
  const id = fila['id'] as string;
  if (opciones.conArchivos !== false) {
    escribirClave(ctx.raiz, claves.archivo, bytes);
    escribirClave(ctx.raiz, claves.miniatura, bytesMiniatura);
  }
  await insertarMultimedia('propietario', academiaId, fila);
  if (pasaPorPendiente) {
    await actualizarMultimedia('propietario', academiaId, id, { estado: 'PENDIENTE', actualizado_en: creadaEn });
  }
  if (pasaPorVisible) {
    await actualizarMultimedia('propietario', academiaId, id, {
      estado: 'VISIBLE',
      actualizado_en: creadaEn,
      ...(resueltaPor === null ? {} : { resuelta_por: resueltaPor, resuelta_en: resueltaEn }),
    });
  }
  if (estado === 'RECHAZADA') {
    await actualizarMultimedia('propietario', academiaId, id, {
      estado: 'RECHAZADA',
      resuelta_por: resueltaPor,
      resuelta_en: resueltaEn,
      motivo_rechazo: motivoRechazo,
      actualizado_en: resueltaEn,
    });
  }
  if (estado === 'ELIMINADA') {
    const eliminadaEn = opciones.eliminadaEn ?? new Date(creadaEn.getTime() + 3_600_000);
    await actualizarMultimedia('propietario', academiaId, id, {
      estado: 'ELIMINADA',
      eliminada_en: eliminadaEn,
      eliminada_por: opciones.eliminadaPor ?? subidoPor,
      actualizado_en: eliminadaEn,
    });
  }
  if (estado === 'DESCARTADA') {
    await actualizarMultimedia('propietario', academiaId, id, { estado: 'DESCARTADA', actualizado_en: creadaEn });
  }
  if (opciones.archivosBorrados) {
    await actualizarMultimedia('propietario', academiaId, id, {
      archivos_borrados_en: new Date(creadaEn.getTime() + 7_200_000),
    });
    borrarClave(ctx.raiz, claves.archivo);
    borrarClave(ctx.raiz, claves.miniatura);
  }
  return {
    id,
    academiaId,
    alumnoId,
    subidoPor,
    estado,
    anio: opciones.anio ?? 2026,
    mes: opciones.mes ?? 11,
    creadaEn,
    archivoClave: claves.archivo,
    miniaturaClave: claves.miniatura,
    claveIdempotencia,
    bytes,
    bytesMiniatura,
    resueltaPor,
    resueltaEn,
    motivoRechazo,
  };
}

/** Siembra `cantidad` fotos `VISIBLE` (u otro estado, con `sobre`) del alumno en el mes dado (por defecto, noviembre de 2026), sin archivos (el límite del mes solo mira las filas). */
export async function sembrarFotosDelMes(
  ctx: Pick<AppCarnet, 'raiz'>,
  padres: PadresDeLaFoto,
  cantidad: number,
  sobre: Partial<OpcionesFotoSembrada> = {},
): Promise<FotoSembrada[]> {
  const fotos: FotoSembrada[] = [];
  for (let i = 0; i < cantidad; i += 1) {
    fotos.push(
      await sembrarFoto(ctx, {
        ...padres,
        conArchivos: false,
        creadaEn: new Date(CREADA_EN.getTime() + i * 1000),
        ...sobre,
      }),
    );
  }
  return fotos;
}

// ---------------------------------------------------------------------------------------------------------------------
// Consentimiento de imagen sembrado (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesConsentimiento {
  aceptado?: boolean;
  /** `INSCRIPCION` (cuelga de la solicitud del alumno) o `RECEPCION` (sin solicitud, con `registrado_por`). Por defecto, `INSCRIPCION`. */
  origen?: 'INSCRIPCION' | 'RECEPCION';
  registradoPor?: string;
  aceptadoEn?: Date;
  otorgadoPor?: 'TITULAR' | 'APODERADO';
  ip?: string;
  version?: string;
}

export interface FilaConsentimientoImagen {
  id: string;
  academia_id: string;
  alumno_id: string;
  solicitud_id: string | null;
  registrado_por: string | null;
  tipo: string;
  version: string;
  aceptado_en: Date;
  ip: string | null;
  otorgado_por: string;
  aceptado: boolean;
}

/** Una fila `IMAGEN` de `consentimientos` del alumno. Devuelve su id. */
export async function sembrarConsentimientoImagen(
  alumno: Pick<AlumnoDeAsistencia, 'academiaId' | 'alumnoId' | 'solicitudId'>,
  opciones: OpcionesConsentimiento = {},
): Promise<string> {
  const id = randomUUID();
  const origen = opciones.origen ?? 'INSCRIPCION';
  if (origen === 'RECEPCION' && opciones.registradoPor === undefined) {
    throw new Error('sembrarConsentimientoImagen: el origen RECEPCION pide registradoPor.');
  }
  // El de recepción necesita la migración de la 014: se exige antes con un mensaje claro.
  if (origen === 'RECEPCION') await exigirTablasDe014();
  // El de la inscripción solo usa columnas que ya existían (así los sembradores se validan también antes de la migración de la 014); el de recepción nombra `registrado_por`.
  const columnaDeOrigen = origen === 'INSCRIPCION' ? 'solicitud_id' : 'registrado_por';
  const valorDeOrigen = origen === 'INSCRIPCION' ? alumno.solicitudId : (opciones.registradoPor ?? null);
  await conMensajeDe014(() =>
    ejecutarComo(
      'propietario',
      `INSERT INTO consentimientos (id, academia_id, alumno_id, ${columnaDeOrigen}, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'IMAGEN'::tipo_consentimiento, $5, $6::timestamptz, $7::inet,
               $8::otorgante_consentimiento, $9::boolean)`,
      [
        id,
        alumno.academiaId,
        alumno.alumnoId,
        valorDeOrigen,
        opciones.version ?? 'v1-prueba',
        opciones.aceptadoEn ?? new Date('2026-11-01T15:00:00.000Z'),
        opciones.ip ?? '203.0.113.7',
        opciones.otorgadoPor ?? 'TITULAR',
        opciones.aceptado ?? true,
      ],
      { academiaId: alumno.academiaId },
    ),
  );
  return id;
}

/** Las filas `IMAGEN` de `consentimientos` de un alumno (como dueño), de la más antigua a la más nueva. */
export async function leerConsentimientosDeImagen(
  academiaId: string,
  alumnoId: string,
): Promise<FilaConsentimientoImagen[]> {
  const { rows } = await conMensajeDe014(() =>
    ejecutarComo(
      'propietario',
      `SELECT id, academia_id, alumno_id, solicitud_id, registrado_por, tipo::text AS tipo, version, aceptado_en, host(ip) AS ip,
              otorgado_por::text AS otorgado_por, aceptado
         FROM consentimientos
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND tipo = 'IMAGEN'::tipo_consentimiento
        ORDER BY aceptado_en, id`,
      [academiaId, alumnoId],
      { academiaId },
    ),
  );
  return rows as FilaConsentimientoImagen[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario y alumnos
// ---------------------------------------------------------------------------------------------------------------------

/** El escenario de la 012 (A y B, E1 con c1 y c1b, E2 con c2 y c2b, E3 sin clases; el reloj en `AHORA_012`). Las rutas y la tabla de la 014 se exigen después de sembrar. */
export async function prepararEscenarioDeMultimedia(ctx: AppCarnet): Promise<EscenarioDelEntrenador> {
  return prepararEscenarioDelEntrenador(ctx);
}

export interface OpcionesAlumnoDe014 extends OpcionesAlumnoDe012 {
  /** El consentimiento de imagen de la inscripción: `aceptada` (por defecto), `rechazada` (casilla sin marcar, fila con `aceptado = false`) o `ninguna` (sin fila). */
  imagen?: 'aceptada' | 'rechazada' | 'ninguna';
}

/** Un alumno de la 012 con su consentimiento de imagen de la inscripción (por defecto, aceptado). */
export async function crearAlumnoDe014(
  esc: EscenarioDelEntrenador,
  opciones: OpcionesAlumnoDe014,
): Promise<AlumnoDeAsistencia> {
  const { imagen = 'aceptada', ...resto } = opciones;
  const alumno = await crearAlumnoDe012(esc, resto);
  if (imagen !== 'ninguna') {
    await sembrarConsentimientoImagen(alumno, {
      aceptado: imagen === 'aceptada',
      otorgadoPor: resto.conApoderado ? 'APODERADO' : 'TITULAR',
    });
  }
  return alumno;
}

// ---------------------------------------------------------------------------------------------------------------------
// La subida cruda (cuerpo binario, cualquier cabecera)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeSubida {
  /** La cookie de la sesión. Sin ella, la petición va sin sesión. */
  cookie?: string;
  /**
   * El cuerpo. Sin indicarlo (`undefined`), un PNG válido de 400 × 300. `null` manda un cuerpo vacío de verdad (cero bytes).
   */
  cuerpo?: Buffer | null;
  /** `Content-Type`. Sin indicarlo, `image/jpeg` si el cuerpo empieza con `FF D8 FF` y `image/png` si no; `null` no manda la cabecera. */
  tipo?: string | null;
  /** `X-Clave-Idempotencia`: sin indicarla, un UUID nuevo; `null`, sin la cabecera; una lista, la cabecera repetida. */
  clave?: string | null | readonly string[];
  /** `Content-Encoding`. */
  codificacion?: string;
  /** Más cabeceras. */
  headers?: Record<string, string>;
  troceado?: boolean;
  largoDeclarado?: number;
  metodo?: string;
  plazoMs?: number;
  /** La dirección completa, si no es la de `rutaSubir(alumnoId)` (por ejemplo, con parámetros de consulta). */
  ruta?: string;
}

/** `POST /api/multimedia/alumnos/{id}` crudo. Devuelve la respuesta en cuanto llega, aunque la API no lea el cuerpo (401, 403, 400 y 413 no lo leen). */
export function subirMultimedia(
  ctx: Pick<AppCarnet, 'app'>,
  alumnoId: string,
  opciones: OpcionesDeSubida = {},
): Promise<RespuestaApi> {
  const cuerpo = opciones.cuerpo === null ? Buffer.alloc(0) : (opciones.cuerpo ?? png(400, 300));
  const esJpeg = cuerpo.length >= 3 && cuerpo[0] === 0xff && cuerpo[1] === 0xd8 && cuerpo[2] === 0xff;
  const headers: Record<string, string | string[]> = { ...opciones.headers };
  if (opciones.cookie) headers['cookie'] = opciones.cookie;
  if (opciones.clave === undefined) headers['x-clave-idempotencia'] = randomUUID();
  else if (opciones.clave !== null) {
    headers['x-clave-idempotencia'] = typeof opciones.clave === 'string' ? opciones.clave : [...opciones.clave];
  }
  return subirFoto(ctx, 'sin-uso', {
    ruta: opciones.ruta ?? rutaSubir(alumnoId),
    metodo: opciones.metodo ?? 'POST',
    cuerpo,
    tipo: opciones.tipo === undefined ? (esJpeg ? 'image/jpeg' : 'image/png') : opciones.tipo,
    codificacion: opciones.codificacion,
    troceado: opciones.troceado,
    largoDeclarado: opciones.largoDeclarado,
    plazoMs: opciones.plazoMs,
    headers: headers as Record<string, string>,
  });
}

/** Sube una foto y comprueba que fue un 201; devuelve la foto de la respuesta. */
export async function subirYAceptar(
  ctx: Pick<AppCarnet, 'app'>,
  alumnoId: string,
  cookie: string,
  opciones: Omit<OpcionesDeSubida, 'cookie'> = {},
): Promise<MultimediaApi> {
  const respuesta = await subirMultimedia(ctx, alumnoId, { ...opciones, cookie });
  expect(respuesta.status, `se esperaba 201: ${respuesta.texto.slice(0, 400)}`).toBe(201);
  return (respuesta.body as unknown as { multimedia: MultimediaApi }).multimedia;
}

/** Un cuerpo válido de `registrarConsentimientoImagenSchema`. */
export const cuerpoConsentimiento = (aceptado: boolean, sobre: Objeto = {}): Objeto => ({ aceptado, ...sobre });

// ---------------------------------------------------------------------------------------------------------------------
// Instantáneas
// ---------------------------------------------------------------------------------------------------------------------

/** Una imagen JPEG de prueba, de `ancho` × `alto`. */
export { jpeg, png };

/** Lo que un rechazo no puede cambiar: los archivos de multimedia del almacén (la instantánea de las tablas la arma cada prueba con `instantaneaDeTodasLasTablas`). */
export function archivosDelAlmacen(raiz: string): string[] {
  return archivosBajo(raiz);
}

// ---------------------------------------------------------------------------------------------------------------------
// La tarea de limpieza (criterio 25): se llama al servicio, sin esperar al `@Cron`
// ---------------------------------------------------------------------------------------------------------------------

const RUTA_SRC = path.resolve(__dirname, '..', '..', 'src');
export const NOMBRE_DE_LA_TAREA_DE_LIMPIEZA = 'limpieza-multimedia';

/**
 * Lo que el contrato público de la tarea promete (criterio 25): `LimpiezaMultimediaService.limpiar(ahora)` se puede llamar directamente con `TAREAS_PROGRAMADAS=inactivas` (como `FaltasService.registrarFaltas(ahora)` de
 * la 009b y `CierreDeMesService.cerrar(ahora)` de la 010b). SUPUESTO de estas pruebas: el servicio está en `backend/src/modulos/multimedia/limpieza.service.ts` (plan, «Módulos afectados»), se llama
 * `LimpiezaMultimediaService`, su método público es `limpiar(ahora)` y está registrado también cuando las tareas están inactivas.
 */
export interface ServicioDeLimpieza {
  limpiar(ahora: Date): Promise<unknown>;
}

async function cargarClaseDeLimpieza(): Promise<new (...argumentos: never[]) => ServicioDeLimpieza> {
  const ruta = path.join(RUTA_SRC, 'modulos', 'multimedia', 'limpieza.service.ts');
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 014: no se pudo cargar "backend/src/modulos/multimedia/limpieza.service.ts" (${motivo}).`,
      { cause: error },
    );
  }
  const clase = modulo['LimpiezaMultimediaService'];
  if (typeof clase !== 'function') {
    throw new Error('Falta la funcionalidad de la 014: "limpieza.service.ts" no exporta LimpiezaMultimediaService.');
  }
  return clase as new (...argumentos: never[]) => ServicioDeLimpieza;
}

/** La clase `LimpiezaMultimediaService` (para reemplazarla con un doble en una prueba de arranque). */
export function claseDelServicioDeLimpieza(): Promise<new (...argumentos: never[]) => ServicioDeLimpieza> {
  return cargarClaseDeLimpieza();
}

/** El `LimpiezaMultimediaService` de la aplicación de pruebas. */
export async function servicioDeLimpieza(app: NestExpressApplication): Promise<ServicioDeLimpieza> {
  const clase = await cargarClaseDeLimpieza();
  let servicio: ServicioDeLimpieza;
  try {
    servicio = app.get<ServicioDeLimpieza>(clase, { strict: false });
  } catch (error) {
    throw new Error(
      'Falta la funcionalidad de la 014: LimpiezaMultimediaService no está registrado en la aplicación.',
      {
        cause: error,
      },
    );
  }
  expect(typeof servicio.limpiar, 'LimpiezaMultimediaService.limpiar(ahora)').toBe('function');
  return servicio;
}

/** Una vuelta de la tarea de limpieza con el instante `ahora` (la tarea se llama directamente, sin esperar al `@Cron`). */
export async function ejecutarLimpieza(ctx: Pick<AppCarnet, 'app'>, ahora: Date): Promise<void> {
  await (await servicioDeLimpieza(ctx.app)).limpiar(ahora);
}
