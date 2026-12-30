// spec: 047-carnets (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as contratos from '@aquagestion/contratos';
import type { Carnet, CarnetDeEntrenador } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { DestinationStream } from 'pino';
import { expect } from 'vitest';
import type { RelojFijo } from '../../../src/infraestructura/reloj';
import { ejecutarComo } from '../../utilidades/base-datos';
import { escucharAplicacion } from '../../utilidades/carreras';
import { PDF_FALSO, transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import { cargarSharp, borrarDirectorio, cargarAlmacen, directorioTemporal } from '../../utilidades/inscripciones-005b';
import { ejecutarTransaccion, type Paso } from '../../utilidades/pagos';
import { crearAppConReloj, dniInventado, rutasRegistradas } from '../../utilidades/usuarios';
import { en, enLima, type Escenario035, sembrarBase, sembrarQr } from '../asistencia-entrenadores/utilidades';
import { AlmacenVigilado } from '../reportes-inscripciones-en-linea/utilidades';

/**
 * Utilidades de las pruebas protegidas de la 047b (descargar todos los carnets, `specs/047-carnets/spec.md`, criterios 29 a 40). Solo usan SQL, HTTP, la
 * interfaz `AlmacenArchivos` y los contratos públicos: no importan nada de la implementación de la descarga. El escenario es el de la 035 (`sembrarBase`:
 * academias A y B con su personal, sus entrenadores y sus clases). Lo que todavía no existe (las dos rutas, el token `GENERADOR_PDF_CARNETS` de
 * `modulos/carnets/index.ts` y `resumenDeCarnetsSchema`) se comprueba o se carga en la prueba: si falta, cada una falla con un mensaje claro.
 */

export const RUTA_RESUMEN = '/api/carnets/resumen';
export const RUTA_PDF = '/api/carnets/pdf';
export const rutaPdf = (parte?: string | number): string =>
  parte === undefined ? RUTA_PDF : `${RUTA_PDF}?parte=${parte}`;

export const ACCION_DESCARGA = 'CARNETS_DESCARGADOS';
export const TOPE = 180;

/** El «hoy» de la spec (criterio 29): 12/01/2027 a las 10:00 de Lima. */
export const HOY = '2027-01-12';
export const AHORA = enLima(HOY, '10:00');

export { enLima, PDF_FALSO };

// ---------------------------------------------------------------------------------------------------------------------
// Lo que todavía no existe: se exige con un mensaje claro
// ---------------------------------------------------------------------------------------------------------------------

/** Sin esto, el 404 de una ruta que no existe haría pasar pruebas por casualidad. */
export function exigirRutas047b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan = [`GET ${RUTA_RESUMEN}`, `GET ${RUTA_PDF}`].filter((ruta) => !registradas.includes(ruta));
  expect(faltan, 'Falta la funcionalidad de la 047b: estas rutas no están registradas').toEqual([]);
}

interface EsquemaPublico {
  parse(valor: unknown): unknown;
  safeParse(valor: unknown): { success: boolean };
}

/** `resumenDeCarnetsSchema` y `TOPE_DE_CARNETS_POR_ARCHIVO` de `@aquagestion/contratos` (contrato público de la spec). */
export function contratos047b(): { resumen: EsquemaPublico; tope: number } {
  const modulo = contratos as unknown as Record<string, unknown>;
  const faltan = ['resumenDeCarnetsSchema', 'TOPE_DE_CARNETS_POR_ARCHIVO'].filter(
    (nombre) => modulo[nombre] === undefined,
  );
  expect(faltan, 'Falta la funcionalidad de la 047b: `@aquagestion/contratos` no exporta').toEqual([]);
  return {
    resumen: modulo['resumenDeCarnetsSchema'] as EsquemaPublico,
    tope: modulo['TOPE_DE_CARNETS_POR_ARCHIVO'] as number,
  };
}

async function cargarTokenDelLote(): Promise<symbol> {
  const ruta = path.resolve(__dirname, '..', '..', '..', 'src', 'modulos', 'carnets', 'index.ts');
  const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  const token = modulo['GENERADOR_PDF_CARNETS'];
  if (token === undefined) {
    throw new Error(
      'Falta la funcionalidad de la 047b: "backend/src/modulos/carnets/index.ts" no exporta GENERADOR_PDF_CARNETS.',
    );
  }
  return token as symbol;
}

// ---------------------------------------------------------------------------------------------------------------------
// El generador del PDF del lote y el almacén, observables
// ---------------------------------------------------------------------------------------------------------------------

export type TarjetaDelLote =
  | { tipo: 'ALUMNO'; carnet: Carnet; contenidoQr: string | null }
  | { tipo: 'ENTRENADOR'; carnet: CarnetDeEntrenador; contenidoQr: string | null };

export interface DatosDelLote {
  tarjetas: TarjetaDelLote[];
  generadoEn: Date;
  logo?: Buffer | null;
  colores?: unknown;
}

export const idDeTarjeta = (t: TarjetaDelLote): string =>
  t.tipo === 'ALUMNO' ? t.carnet.alumno.id : t.carnet.entrenador.id;
export const personaDeTarjeta = (t: TarjetaDelLote) => (t.tipo === 'ALUMNO' ? t.carnet.alumno : t.carnet.entrenador);

/** Reemplaza a `GENERADOR_PDF_CARNETS`: anota cada llamada y, si se pide, falla o se queda armando hasta `liberar()`. */
export class GeneradorDeCarnetsEspia {
  modo: 'falso' | 'rechaza' | 'lanza' = 'falso';
  archivo: Buffer = PDF_FALSO;
  readonly llamadas: DatosDelLote[] = [];
  readonly transaccionesAbiertas: number[] = [];
  private puerta: Promise<void> | null = null;
  private abrir: () => void = () => undefined;

  readonly proveedor = {
    generar: (datos: unknown): Promise<Buffer> => {
      this.llamadas.push(datos as DatosDelLote);
      if (this.modo === 'lanza') throw new Error('Falla simulada del generador del lote (excepción al llamarlo).');
      return (async () => {
        this.transaccionesAbiertas.push(await transaccionesAbiertasDeLaApp());
        if (this.puerta) await this.puerta;
        if (this.modo === 'rechaza') throw new Error('Falla simulada del generador del lote (promesa rechazada).');
        return this.archivo;
      })();
    },
  };

  /** La última llamada; falla si el generador no recibió ninguna. */
  ultima(): DatosDelLote {
    const llamada = this.llamadas.at(-1);
    expect(llamada, 'el generador del lote no recibió ninguna llamada').toBeDefined();
    return llamada as DatosDelLote;
  }

  retener(): void {
    this.liberar();
    this.puerta = new Promise<void>((resolver) => {
      this.abrir = resolver;
    });
  }
  liberar(): void {
    this.abrir();
    this.puerta = null;
  }
  restablecer(): void {
    this.liberar();
    this.modo = 'falso';
    this.archivo = PDF_FALSO;
    this.llamadas.length = 0;
    this.transaccionesAbiertas.length = 0;
  }
}

/** El `AlmacenVigilado` de la 044 que además anota las transacciones abiertas en cada lectura y cuántas lecturas hubo a la vez. */
export class AlmacenEspia extends AlmacenVigilado {
  readonly transaccionesEnLecturas: number[] = [];
  enVuelo = 0;
  maximoALaVez = 0;

  override async leer(academiaId: string, clave: string): Promise<Buffer> {
    this.enVuelo += 1;
    this.maximoALaVez = Math.max(this.maximoALaVez, this.enVuelo);
    try {
      this.transaccionesEnLecturas.push(await transaccionesAbiertasDeLaApp());
      return await super.leer(academiaId, clave);
    } finally {
      this.enVuelo -= 1;
    }
  }

  override restablecer(): void {
    super.restablecer();
    this.transaccionesEnLecturas.length = 0;
    this.maximoALaVez = 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación de pruebas
// ---------------------------------------------------------------------------------------------------------------------

export interface Respuesta {
  status: number;
  body: Record<string, unknown> | null;
  texto: string;
  headers: Headers;
  cacheControl: string | null;
  cuerpo: Buffer;
}

export interface AppLote {
  app: NestExpressApplication;
  reloj: RelojFijo;
  almacen: AlmacenEspia;
  raiz: string;
  enviar(metodo: string, ruta: string, cookie?: string): Promise<Respuesta>;
  get(ruta: string, cookie?: string): Promise<Respuesta>;
  vaciarAlmacen(): void;
  cerrar(): Promise<void>;
}

export interface OpcionesAppLote {
  /** Sin esto, la API usa el generador real. */
  generador?: GeneradorDeCarnetsEspia;
  nivelRegistro?: string;
  destinoRegistro?: DestinationStream;
}

const sinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

function objetoJson(texto: string): Record<string, unknown> | null {
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Si el token del generador todavía no existe, la aplicación se crea igual y cada petición falla con el motivo. */
export async function crearApp047b(opciones: OpcionesAppLote = {}): Promise<AppLote> {
  const raiz = directorioTemporal();
  const modulo = await cargarAlmacen();
  const almacen = new AlmacenEspia(raiz, new modulo.AlmacenArchivosDisco(raiz));
  let error: Error | undefined;
  let tokenDelLote: symbol | undefined;
  if (opciones.generador) {
    try {
      tokenDelLote = await cargarTokenDelLote();
    } catch (causa) {
      error = causa instanceof Error ? causa : new Error(String(causa));
    }
  }
  const { app, reloj } = await crearAppConReloj(AHORA, {
    nivelRegistro: opciones.nivelRegistro ?? 'silent',
    destinoRegistro: opciones.destinoRegistro,
    ajustar: (constructor) => {
      let ajustado = constructor
        .overrideProvider(ThrottlerStorage)
        .useValue(sinLimites)
        .overrideProvider(modulo.ALMACEN_ARCHIVOS)
        .useValue(almacen);
      if (tokenDelLote && opciones.generador) {
        ajustado = ajustado.overrideProvider(tokenDelLote).useValue(opciones.generador.proveedor);
      }
      return ajustado;
    },
  });
  const escuchando = await escucharAplicacion(app);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

  async function enviar(metodo: string, ruta: string, cookie?: string): Promise<Respuesta> {
    if (error) throw error;
    const respuesta = await fetch(`${base}${ruta}`, { method: metodo, headers: cookie ? { cookie } : {} });
    const cuerpo = Buffer.from(await respuesta.arrayBuffer());
    const texto = cuerpo.toString('utf8');
    return {
      status: respuesta.status,
      body: objetoJson(texto),
      texto,
      headers: respuesta.headers,
      cacheControl: respuesta.headers.get('cache-control'),
      cuerpo,
    };
  }

  return {
    app,
    reloj,
    almacen,
    raiz,
    enviar,
    get: (ruta, cookie) => enviar('GET', ruta, cookie),
    vaciarAlmacen() {
      borrarDirectorio(raiz);
      fs.mkdirSync(raiz, { recursive: true });
      almacen.restablecer();
    },
    async cerrar() {
      almacen.liberar();
      opciones.generador?.liberar();
      await escuchando.cerrar();
      borrarDirectorio(raiz);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El escenario
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Base de la 035 (A con AD «Ana Ramos», S «Sofia Huaman», E1 «Mario Quispe» y E2 «Lucia Flores»; B con su personal y E1B «Fabian Zegarra»), sin
 * alumnos, con el QR de los tres entrenadores, el almacén vacío y el `RELOJ` en `AHORA` (12/01/2027 a las 10:00 de Lima).
 */
export async function prepararEscenario047b(ctx: AppLote): Promise<Escenario035> {
  exigirRutas047b(ctx.app);
  ctx.vaciarAlmacen();
  const esc = await sembrarBase({ conAlumnos: false });
  esc.qr = {
    e1: await sembrarQr(esc.A.id, esc.e1.id),
    e2: await sembrarQr(esc.A.id, esc.e2.id),
    e1B: await sembrarQr(esc.B.id, esc.e1B.id),
  };
  ctx.reloj.fijar(AHORA);
  return esc;
}

export const sesiones = (ctx: Pick<AppLote, 'reloj'>, esc: Escenario035, instante: Date = AHORA) =>
  en(ctx, esc, instante);

export interface MesDeAlumno {
  anio: number;
  mes: number;
  /** Por omisión, `VIGENTE`. */
  estado?: 'VIGENTE' | 'RESERVADA' | 'FINALIZADA' | 'CANCELADA';
  /** El día del mes en que empieza el período (por omisión, el 1). */
  desdeDia?: number;
}

export interface CasoAlumno {
  id?: string;
  nombres?: string;
  apellidos?: string;
  dni?: string;
  telefono?: string;
  estado?: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
  /** Por omisión, enero de 2027 `VIGENTE`. */
  meses?: MesDeAlumno[];
  /** `false`: sin QR. */
  qr?: boolean;
  /** Los bytes de la foto (se guardan en su carpeta). */
  foto?: Buffer;
  /** La clave guardada, aunque no haya archivo o apunte a otra carpeta. */
  claveFoto?: string;
}

export interface AlumnoSembrado {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
  telefono: string;
  token: string | null;
  contenidoQr: string | null;
  claveFoto: string | null;
}

export interface DondeSembrar {
  academiaId: string;
  planId: string;
  claseId: string;
}

export const enA = (esc: Escenario035): DondeSembrar => ({
  academiaId: esc.A.id,
  planId: esc.planA.id,
  claseId: esc.c1.id,
});
export const enB = (esc: Escenario035): DondeSembrar => ({
  academiaId: esc.B.id,
  planId: esc.planB.id,
  claseId: esc.claseB.id,
});

const insertar = (tabla: string, filas: readonly Record<string, unknown>[]): Paso[] => {
  if (filas.length === 0) return [];
  const columnas = Object.keys(filas[0] as Record<string, unknown>).join(', ');
  return [
    {
      sql: `INSERT INTO ${tabla} (${columnas}) SELECT ${columnas} FROM jsonb_populate_recordset(NULL::${tabla}, $1::jsonb)`,
      valores: [JSON.stringify(filas)],
    },
  ];
};

const dos = (n: number) => String(n).padStart(2, '0');

/** Siembra por SQL, en una sola transacción, los alumnos de una academia con sus mensualidades (cada mes con su cobro) y sus fotos. */
export async function sembrarAlumnos(
  ctx: Pick<AppLote, 'almacen'>,
  donde: DondeSembrar,
  casos: readonly CasoAlumno[],
): Promise<AlumnoSembrado[]> {
  const { academiaId, planId, claseId } = donde;
  const alumnos: Record<string, unknown>[] = [];
  const cobros: Record<string, unknown>[] = [];
  const matriculas: Record<string, unknown>[] = [];
  const conHorario: string[] = [];
  const archivos: { clave: string; contenido: Buffer }[] = [];
  const creado = enLima('2026-12-20', '10:00');
  const sembrados = casos.map((caso, indice): AlumnoSembrado => {
    const id = caso.id ?? randomUUID();
    const dni = caso.dni ?? dniInventado();
    const nombres = caso.nombres ?? 'Persona';
    const apellidos = caso.apellidos ?? `Alumno ${String(indice).padStart(3, '0')}`;
    const telefono = caso.telefono ?? '987650000';
    const token = caso.qr === false ? null : randomBytes(32).toString('base64url');
    const claveFoto =
      caso.claveFoto ?? (caso.foto ? `academias/${academiaId}/alumnos/${id}/foto-${randomUUID()}.jpg` : null);
    if (caso.foto && claveFoto) archivos.push({ clave: claveFoto, contenido: caso.foto });
    alumnos.push({
      id,
      academia_id: academiaId,
      dni,
      nombres,
      apellidos,
      fecha_nacimiento: '2012-05-20',
      telefono,
      nivel: 'BASICO',
      estado: caso.estado ?? 'ALUMNO_ACTIVO',
      foto_clave: claveFoto,
      qr_token: token,
      qr_generado_en: token === null ? null : creado,
      creado_en: creado,
      actualizado_en: creado,
    });
    for (const mes of caso.meses ?? [{ anio: 2027, mes: 1 }]) {
      const cobroId = randomUUID();
      const matriculaId = randomUUID();
      const estado = mes.estado ?? 'VIGENTE';
      const ultimo = new Date(Date.UTC(mes.anio, mes.mes, 0)).getUTCDate();
      cobros.push({
        id: cobroId,
        academia_id: academiaId,
        alumno_id: id,
        plan_id: planId,
        anio: mes.anio,
        mes: mes.mes,
        meses: 1,
        precio_plan: '120.00',
        monto_calculado: '120.00',
        creado_en: creado,
        actualizado_en: creado,
      });
      matriculas.push({
        id: matriculaId,
        academia_id: academiaId,
        alumno_id: id,
        plan_id: planId,
        cobro_id: cobroId,
        anio: mes.anio,
        mes: mes.mes,
        fecha_inicio: `${mes.anio}-${dos(mes.mes)}-${dos(mes.desdeDia ?? 1)}`,
        fecha_fin: `${mes.anio}-${dos(mes.mes)}-${dos(ultimo)}`,
        clases_totales: 12,
        clases_usadas: 0,
        estado,
        creado_en: creado,
        actualizado_en: creado,
      });
      if (estado === 'VIGENTE' || estado === 'RESERVADA') conHorario.push(matriculaId);
    }
    return {
      id,
      dni,
      nombres,
      apellidos,
      telefono,
      token,
      contenidoQr: token === null ? null : `AQ1:${token}`,
      claveFoto,
    };
  });
  await ejecutarTransaccion('propietario', { academiaId }, [
    ...insertar('alumnos', alumnos),
    ...insertar('cobros', cobros),
    ...insertar('matriculas', matriculas),
    {
      sql: `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
            SELECT $1::uuid, m.id, c.dia_semana, c.hora_inicio, c.nivel
              FROM unnest($2::uuid[]) AS m(id) CROSS JOIN clases c WHERE c.academia_id = $1::uuid AND c.id = $3::uuid`,
      valores: [academiaId, conHorario, claseId],
    },
  ]);
  for (const { clave, contenido } of archivos) await ctx.almacen.sembrar(academiaId, clave, contenido);
  return sembrados;
}

/** Un permiso vigente para asistir sin pago (043b) del mes dado. */
export async function sembrarPermisoSinPago(
  academiaId: string,
  alumnoId: string,
  concedidoPor: string,
  mes: { anio: number; mes: number } = { anio: 2027, mes: 1 },
): Promise<void> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, 4, 0, $6::uuid, $7::timestamptz, $7::timestamptz)`,
    [randomUUID(), academiaId, alumnoId, mes.anio, mes.mes, concedidoPor, enLima('2027-01-05', '10:00')],
    { academiaId },
  );
}

/** Deja sin carnet a los entrenadores dados (desactivados), para que el lote tenga solo lo que la prueba siembra. */
export async function desactivarUsuarios(academiaId: string, ids: readonly string[]): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE usuarios SET estado = 'INACTIVO' WHERE academia_id = $1::uuid AND id = ANY($2::uuid[])`,
    [academiaId, [...ids]],
    { academiaId },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Respuestas e imágenes
// ---------------------------------------------------------------------------------------------------------------------

export interface ResumenApi {
  mes: string;
  alumnos: number;
  entrenadores: number;
  sinFoto: number;
  sinQr: number;
  conDorso: boolean;
  partes: { parte: number; cantidad: number }[];
}

export const codigoDe = (respuesta: { body: Record<string, unknown> | null }): string | undefined =>
  typeof respuesta.body?.['codigo'] === 'string' ? respuesta.body['codigo'] : undefined;

export const contexto = (respuesta: Respuesta): string => `HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 300)}`;

/** El resumen de un 200, validado con el esquema público (estricto). */
export function resumenDe(respuesta: Respuesta): ResumenApi {
  expect(respuesta.status, contexto(respuesta)).toBe(200);
  return contratos047b().resumen.parse(respuesta.body) as ResumenApi;
}

export interface Color {
  r: number;
  g: number;
  b: number;
}

/** Colores bien separados entre sí: cada foto de una prueba usa uno distinto. */
export const COLORES: readonly Color[] = [
  { r: 220, g: 30, b: 30 },
  { r: 30, g: 170, b: 30 },
  { r: 30, g: 30, b: 220 },
  { r: 225, g: 215, b: 30 },
  { r: 215, g: 30, b: 215 },
  { r: 30, g: 210, b: 215 },
  { r: 240, g: 130, b: 20 },
  { r: 110, g: 20, b: 140 },
  { r: 20, g: 90, b: 60 },
  { r: 150, g: 80, b: 40 },
];
export const color = (indice: number): Color => COLORES[indice % COLORES.length] as Color;
export const mismoColor = (a: Color, b: Color): boolean =>
  Math.abs(a.r - b.r) < 20 && Math.abs(a.g - b.g) < 20 && Math.abs(a.b - b.b) < 20;

/** El color medio y las medidas de una imagen. */
export async function medirImagen(bytes: Buffer): Promise<{ color: Color; ancho: number; alto: number }> {
  const sharp = await cargarSharp();
  const { channels } = await sharp(bytes).stats();
  const { width, height } = await sharp(bytes).metadata();
  const [r, g, b] = channels.map((canal) => canal.mean);
  return { color: { r: r ?? 0, g: g ?? 0, b: b ?? 0 }, ancho: width ?? 0, alto: height ?? 0 };
}

export const bytesDeData = (data: string): Buffer => {
  expect(data).toMatch(/^data:image\/jpeg;base64,/);
  return Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
};
