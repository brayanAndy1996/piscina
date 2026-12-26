// El punto de entrada es el lanzador (`npm run carga:correr -- tareas`), que aplica antes las guardas de seguridad de la carga y arma el entorno
// (el rol de la API sobre la base `*_carga`): no se ejecuta este archivo directamente.
// Las tareas programadas con todas las academias (spec 026, criterio 37 y 46): arma el contexto de la aplicación con `TAREAS_PROGRAMADAS=inactivas`,
// como las pruebas, y llama a `FaltasService.registrarFaltas`, `CierreDeMesService.cerrar` y `LimpiezaMultimediaService.limpiar` con un `ahora`
// elegido (por defecto, el día 1 del mes siguiente a las 00:05 de Lima: el cierre de mes con todas las matrículas del mes pendientes de cerrar).
// Mide la duración total y la de cada academia, leída de los registros que cada servicio deja al terminar una academia. La aplicación se carga
// desde `backend/dist` (Nest necesita los metadatos de los decoradores, que `tsx` no emite): hay que compilar antes.
// Uso: tsx backend/carga/medir-tareas.ts --estado carpeta --salida archivo.json [--ahora ISO]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import 'reflect-metadata';
import { comprobarEntornoDeLaApiDeCarga, ErrorDeEntornoDeCarga } from './entorno-carga';
import type { Manifiesto } from './sembrar';
import { NOMBRE_DEL_MANIFIESTO } from './sembrar';

/** El límite de una transacción de academia (`DURACION_MAXIMA_MS` de la API) y la mitad, que es la meta del criterio 46. */
export const LIMITE_DE_LA_TRANSACCION_MS = 15_000;
export const META_DE_LA_TAREA_MS = LIMITE_DE_LA_TRANSACCION_MS / 2;

export interface DuracionDeAcademia {
  readonly academia: string;
  readonly alumnos: number;
  readonly ms: number;
  /** Lo que devolvió el servicio para esa academia (faltas registradas, matrículas finalizadas…), sin datos de personas. */
  readonly resultado: Record<string, number>;
  /**
   * La duración es la diferencia con el registro de la academia anterior: si entre los dos hubo un error (una academia que falló), esta duración incluye
   * el tiempo de la que falló y no es exacta.
   */
  readonly inexacta?: boolean;
}

export interface MedicionDeTarea {
  readonly tarea: 'faltas' | 'cierre-de-mes' | 'limpieza';
  readonly totalMs: number;
  readonly academias: readonly DuracionDeAcademia[];
  /** Registros de error (nivel 50 o más) que dejó la tarea: una academia que falló o que pasó el límite de la transacción. */
  readonly errores: number;
  readonly mensajesDeError: readonly string[];
}

export interface ResultadoDeTareas {
  readonly version: 1;
  readonly ahora: string;
  /** Los archivos de multimedia vencida que se crearon en el almacén local de la corrida antes de medir la limpieza (fotos y miniaturas). */
  readonly archivosDeMultimediaVencida?: number;
  readonly limiteMs: number;
  readonly metaMs: number;
  readonly tareas: readonly MedicionDeTarea[];
}

/** Una línea de registro de pino ya leída. */
export interface LineaDeRegistro {
  readonly time?: number;
  readonly level?: number;
  readonly msg?: string;
  readonly academiaId?: string;
  readonly [clave: string]: unknown;
}

/** Lee las líneas de pino (JSON por línea); ignora las que no lo son. */
export function leerRegistros(texto: string): LineaDeRegistro[] {
  const lineas: LineaDeRegistro[] = [];
  for (const linea of texto.split('\n')) {
    if (linea.trim() === '') continue;
    try {
      const objeto = JSON.parse(linea) as unknown;
      if (objeto !== null && typeof objeto === 'object' && !Array.isArray(objeto))
        lineas.push(objeto as LineaDeRegistro);
    } catch {
      // Una línea que no es JSON (salida de otra cosa) no cuenta.
    }
  }
  return lineas;
}

/**
 * Pura, para las pruebas. Las academias se procesan una tras otra: cada una termina con un registro `info` con su id, así que lo que dura es la
 * diferencia con el registro de la anterior (la primera, con el inicio de la tarea). `inicioMs` es el instante de pino (milisegundos) en que empezó.
 */
export function duracionesPorAcademia(
  registros: readonly LineaDeRegistro[],
  mensaje: string,
  inicioMs: number,
  nombres: ReadonlyMap<string, { readonly nombreCorto: string; readonly alumnos: number }>,
): DuracionDeAcademia[] {
  const resultado: DuracionDeAcademia[] = [];
  let anterior = inicioMs;
  const errores = registros.filter((r) => typeof r.level === 'number' && r.level >= 50 && typeof r.time === 'number');
  for (const registro of registros) {
    if (registro.msg !== mensaje || registro.academiaId === undefined || typeof registro.time !== 'number') continue;
    const academia = nombres.get(registro.academiaId);
    const numeros: Record<string, number> = {};
    for (const [clave, valor] of Object.entries(registro)) {
      if (typeof valor === 'number' && !['time', 'level', 'pid', 'hostname'].includes(clave)) numeros[clave] = valor;
    }
    const desde = anterior;
    const hasta = registro.time;
    // Un error de una academia que falló entre el registro anterior y este: su tiempo se cuenta en la duración de esta.
    const siguienteDeUnaQueFallo = errores.some((e) => (e.time as number) > desde && (e.time as number) <= hasta);
    resultado.push({
      academia: academia?.nombreCorto ?? 'desconocida',
      alumnos: academia?.alumnos ?? 0,
      ms: Math.max(0, hasta - desde),
      resultado: numeros,
      ...(siguienteDeUnaQueFallo ? { inexacta: true } : {}),
    });
    anterior = registro.time;
  }
  return resultado;
}

/** Pura. Los mensajes de error de un tramo de registros (nivel 50 o más), sin ids ni datos: solo el texto fijo del servicio. */
export function erroresDeLosRegistros(registros: readonly LineaDeRegistro[]): string[] {
  return registros.filter((r) => typeof r.level === 'number' && r.level >= 50).map((r) => String(r.msg ?? 'error'));
}

/**
 * Pura. ¿Tuvo trabajo la tarea? Si no dejó ni un registro por academia (por ejemplo, la limpieza de multimedia sobre una siembra sin nada que limpiar), su
 * duración por academia no se puede medir y no cuenta como que cumple por vacuidad.
 */
export function tuvoTrabajo(tarea: MedicionDeTarea): boolean {
  return tarea.academias.length > 0;
}

/**
 * Pura. ¿Cumple una tarea la meta del criterio 46? Sin errores, ninguna academia en la mitad del límite o más, y el total (las academias van una tras otra)
 * por debajo de la meta por cada academia que hizo trabajo (al menos una). Que no tenga trabajo (`tuvoTrabajo`) no la hace cumplir: el informe dice que no se pudo medir.
 */
export function cumpleLaTarea(tarea: MedicionDeTarea, metaMs: number): boolean {
  if (tarea.errores > 0) return false;
  return tarea.academias.every((a) => a.ms < metaMs) && tarea.totalMs < metaMs * Math.max(1, tarea.academias.length);
}

/** Pura. ¿Cumple la meta del criterio 46: ninguna tarea con errores, ninguna academia en la mitad del límite o más y el total de cada tarea en su meta? */
export function cumpleLasMetas(resultado: ResultadoDeTareas): boolean {
  return resultado.tareas.every((t) => cumpleLaTarea(t, resultado.metaMs));
}

/** El día 1 del mes siguiente a las 00:05 de Lima (UTC-5, sin horario de verano) como instante. */
export function primerDiaDelMesSiguiente(hoy: string): Date {
  const [anio, mes] = hoy.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(anio, mes, 1, 5, 5, 0));
}

/** El tamaño de los archivos de prueba de la multimedia vencida: una foto de unos 300 KB y su miniatura de unos 20 KB, como las que guarda la API. */
export const BYTES_DE_LA_FOTO = 300 * 1024;
export const BYTES_DE_LA_MINIATURA = 20 * 1024;

/** Lo que `crearArchivosDeMultimediaVencida` necesita del almacén (el `AlmacenArchivos` de la API). */
export interface AlmacenParaPreparar {
  guardar(academiaId: string, clave: string, contenido: Buffer, tipo: 'image/jpeg'): Promise<void>;
}

/**
 * Cuántas fotos como mucho procesa una vuelta de la limpieza por academia (`LIMITE_DE_LA_VUELTA` de `limpieza.service.ts`, DT-15): crear archivos para más
 * filas no mide nada más, porque el resto queda para la vuelta siguiente. Es una copia (no se importa el servicio para no cargar Nest y Prisma en este
 * script); `medir-tareas.test.ts` comprueba que valen lo mismo.
 */
export const LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA = 200;

/** Las claves de los dos archivos de una foto con archivos por borrar. */
export interface ClavesPendientes {
  readonly archivo_clave: string;
  readonly miniatura_clave: string;
}

/** Lo que `leerLasFotosQueLaLimpiezaProcesa` necesita de una transacción de academia (`tx.cliente.$queryRaw`). */
export interface ClienteParaLeerClaves {
  readonly $queryRaw: <R>(texto: TemplateStringsArray, ...valores: unknown[]) => Promise<R>;
}

/** Los dos instantes que fija la limpieza (`dominio/limpieza.ts` de la API) a partir de «ahora». */
export interface LimitesDeLaLimpieza {
  /** `limiteParaDescartar(ahora)`: las `SUBIENDO` con `creado_en` anterior a este instante pasan a `DESCARTADA`. */
  readonly limiteParaDescartar: Date;
  /** `limiteParaAnotarElBorrado(ahora)`: las `DESCARTADA` con `creado_en` anterior a este instante ya pueden borrar sus archivos. */
  readonly limiteParaAnotarElBorrado: Date;
}

/**
 * Las filas de multimedia cuyos archivos borra de verdad una vuelta de la limpieza (`LimpiezaMultimediaService.limpiar`, sin modificarla), en el estado en que quedaría la base
 * justo antes de la vuelta (esta lectura va antes de llamarla y no escribe nada). La vuelta hace dos cosas, y esta consulta las repite en el mismo orden:
 *
 * 1. Pasa a `DESCARTADA` las `SUBIENDO` con `creado_en` anterior a `limiteParaDescartar`: las `LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA` más antiguas (`creado_en`, `id`).
 * 2. Lee, ordenadas por `id` y con el mismo límite, las filas con `archivos_borrados_en` nulo que sean `ELIMINADA`, `RECHAZADA` (041b) o `DESCARTADA` con `creado_en` anterior a
 *    `limiteParaAnotarElBorrado` (30 minutos: ninguna subida puede seguir escribiendo sus archivos). Entre ellas están las que el paso 1 acaba de descartar, pero solo
 *    si además son anteriores a ese margen (más viejas que las descartadas por poco).
 *
 * Antes se leían las `SUBIENDO` y las `ELIMINADA`: de las `SUBIENDO`, la limpieza solo procesa las que el paso 1 descarta y que pasan el margen, y se dejaban fuera las
 * `DESCARTADA` que ya había (sembradas o de una vuelta anterior). Sin cursor: la primera vuelta de la limpieza empieza por el principio.
 */
export async function leerLasFotosQueLaLimpiezaProcesa(
  cliente: ClienteParaLeerClaves,
  academiaId: string,
  limites: LimitesDeLaLimpieza,
  limite: number = LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA,
): Promise<readonly ClavesPendientes[]> {
  const { limiteParaDescartar, limiteParaAnotarElBorrado } = limites;
  return cliente.$queryRaw<ClavesPendientes[]>`
    WITH por_descartar AS (
      SELECT id FROM multimedia
       WHERE academia_id = ${academiaId}::uuid AND estado = 'SUBIENDO' AND creado_en < ${limiteParaDescartar}::timestamptz
       ORDER BY creado_en, id
       LIMIT ${limite}::int)
    SELECT archivo_clave, miniatura_clave FROM multimedia
     WHERE academia_id = ${academiaId}::uuid AND archivos_borrados_en IS NULL
       AND (estado IN ('ELIMINADA', 'RECHAZADA')
            OR (estado = 'DESCARTADA' AND creado_en < ${limiteParaAnotarElBorrado}::timestamptz)
            OR (estado = 'SUBIENDO' AND id IN (SELECT id FROM por_descartar) AND creado_en < ${limiteParaAnotarElBorrado}::timestamptz))
     ORDER BY id
     LIMIT ${limite}::int`;
}

/**
 * Crea en el almacén los dos archivos de cada foto vencida (`ELIMINADA` y `DESCARTADA`, también las `SUBIENDO` que la limpieza descarta) que la siembra dejó en la base,
 * para que la limpieza borre archivos que existen y no solo claves (026b, criterio 37). El almacén es el local de la corrida (`ALMACEN_DIRECTORIO`). Es
 * parte de la preparación: no cuenta en el tiempo de la limpieza. Solo crea los de las filas que la limpieza procesa en una vuelta (`limitePorAcademia`,
 * por defecto `LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA`). Devuelve cuántos archivos creó.
 */
export async function crearArchivosDeMultimediaVencida(
  academias: readonly string[],
  leerClaves: (academiaId: string) => Promise<readonly ClavesPendientes[]>,
  almacen: AlmacenParaPreparar,
  limitePorAcademia: number = LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA,
): Promise<number> {
  let creados = 0;
  for (const academiaId of academias) {
    for (const fila of (await leerClaves(academiaId)).slice(0, limitePorAcademia)) {
      await almacen.guardar(academiaId, fila.archivo_clave, Buffer.alloc(BYTES_DE_LA_FOTO, 1), 'image/jpeg');
      await almacen.guardar(academiaId, fila.miniatura_clave, Buffer.alloc(BYTES_DE_LA_MINIATURA, 1), 'image/jpeg');
      creados += 2;
    }
  }
  return creados;
}

interface Servicios {
  faltas: { registrarFaltas: (ahora: Date) => Promise<Map<string, unknown>> };
  cierre: { cerrar: (ahora?: Date) => Promise<Map<string, unknown>> };
  limpieza: { limpiar: (ahora: Date) => Promise<Map<string, unknown>> };
}

/** Lo que se usa de `BaseDatos` (la API de carga la tiene por el módulo de Prisma). */
interface BaseDatosParaLeer {
  conAcademia<T>(academiaId: string, trabajo: (tx: { cliente: ClienteParaLeerClaves }) => Promise<T>): Promise<T>;
}

async function medir(
  tarea: MedicionDeTarea['tarea'],
  mensaje: string,
  llamar: () => Promise<Map<string, unknown>>,
  lineas: string[],
  nombres: ReadonlyMap<string, { readonly nombreCorto: string; readonly alumnos: number }>,
): Promise<MedicionDeTarea> {
  const desdeLinea = lineas.length;
  const inicioMs = Date.now();
  await llamar();
  const totalMs = Date.now() - inicioMs;
  const registros = leerRegistros(lineas.slice(desdeLinea).join('\n'));
  return {
    tarea,
    totalMs,
    academias: duracionesPorAcademia(registros, mensaje, inicioMs, nombres),
    errores: erroresDeLosRegistros(registros).length,
    mensajesDeError: [...new Set(erroresDeLosRegistros(registros))],
  };
}

export async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: { estado: { type: 'string' }, salida: { type: 'string' }, ahora: { type: 'string' } },
    strict: true,
  });
  if (!values.salida) {
    console.error('Falta --salida.');
    return 2;
  }
  // La misma guarda que el resto de la carga (base `*_carga` y servidor local o permitido), también si alguien lo lanza a mano.
  try {
    comprobarEntornoDeLaApiDeCarga(process.env);
  } catch (error) {
    console.error(error instanceof ErrorDeEntornoDeCarga ? error.message : 'El entorno de la medición no es válido.');
    return 2;
  }
  if ((process.env['TAREAS_PROGRAMADAS'] ?? '') !== 'inactivas') {
    console.error('La medición de tareas solo corre con TAREAS_PROGRAMADAS=inactivas (la arma el lanzador).');
    return 2;
  }
  const carpeta = path.resolve(values.estado ?? path.join('resultados-carga', 'estado'));
  const manifiesto = JSON.parse(fs.readFileSync(path.join(carpeta, NOMBRE_DEL_MANIFIESTO), 'utf8')) as Manifiesto;
  const nombres = new Map(
    manifiesto.academias.map((a) => [a.id, { nombreCorto: a.nombreCorto, alumnos: a.alumnos.length }]),
  );
  const ahora = values.ahora ? new Date(values.ahora) : primerDiaDelMesSiguiente(manifiesto.hoy);
  if (Number.isNaN(ahora.getTime())) {
    console.error('--ahora no es una fecha válida.');
    return 2;
  }

  const cargar = (especificador: string): Record<string, unknown> =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require(especificador) as Record<string, unknown>;
  const dist = (modulo: string): Record<string, unknown> => cargar(path.resolve(__dirname, '..', 'dist', modulo));
  const { NestFactory } = cargar('@nestjs/core') as {
    NestFactory: { createApplicationContext: (modulo: unknown, opciones: unknown) => Promise<unknown> };
  };
  const { AppModule } = dist('app.module') as {
    AppModule: { registrar: (entorno: unknown, opciones: unknown) => unknown };
  };
  const { validarEntorno } = dist('infraestructura/entorno') as { validarEntorno: (env: NodeJS.ProcessEnv) => unknown };
  const { FaltasService } = dist('modulos/asistencia/faltas.service') as { FaltasService: unknown };
  const { CierreDeMesService } = dist('modulos/mensualidades/cierre-de-mes.service') as { CierreDeMesService: unknown };
  const { LimpiezaMultimediaService } = dist('modulos/multimedia/limpieza.service') as {
    LimpiezaMultimediaService: unknown;
  };
  const { limiteParaDescartar, limiteParaAnotarElBorrado } = dist('modulos/multimedia/dominio/limpieza') as {
    limiteParaDescartar: (ahora: Date) => Date;
    limiteParaAnotarElBorrado: (ahora: Date) => Date;
  };
  const { BaseDatos } = dist('infraestructura/prisma') as { BaseDatos: unknown };
  const { ALMACEN_ARCHIVOS } = dist('infraestructura/almacen-archivos') as { ALMACEN_ARCHIVOS: unknown };

  const lineas: string[] = [];
  const destinoRegistro = { write: (texto: string): void => void lineas.push(texto.trimEnd()) };
  const aplicacion = (await NestFactory.createApplicationContext(
    AppModule.registrar(validarEntorno(process.env), { nivelRegistro: 'info', destinoRegistro }),
    { logger: false },
  )) as {
    get: (clase: unknown, opciones: { strict: boolean }) => unknown;
    close: () => Promise<void>;
  };
  try {
    const servicios: Servicios = {
      faltas: aplicacion.get(FaltasService, { strict: false }) as Servicios['faltas'],
      cierre: aplicacion.get(CierreDeMesService, { strict: false }) as Servicios['cierre'],
      limpieza: aplicacion.get(LimpiezaMultimediaService, { strict: false }) as Servicios['limpieza'],
    };
    const tareas: MedicionDeTarea[] = [];
    console.log(
      `Tareas programadas con un «ahora» de ${ahora.toISOString()} sobre ${manifiesto.academias.length} academias...`,
    );
    tareas.push(
      await medir('faltas', 'Faltas registradas', () => servicios.faltas.registrarFaltas(ahora), lineas, nombres),
    );
    tareas.push(await medir('cierre-de-mes', 'Cierre de mes', () => servicios.cierre.cerrar(ahora), lineas, nombres));
    // La siembra dejó multimedia vencida (filas); sus archivos se crean ahora en el almacén local de la corrida, antes de medir la limpieza.
    const baseDatos = aplicacion.get(BaseDatos, { strict: false }) as BaseDatosParaLeer;
    const limites: LimitesDeLaLimpieza = {
      limiteParaDescartar: limiteParaDescartar(ahora),
      limiteParaAnotarElBorrado: limiteParaAnotarElBorrado(ahora),
    };
    const archivosDeMultimediaVencida = await crearArchivosDeMultimediaVencida(
      [...nombres.keys()],
      (academiaId) =>
        baseDatos.conAcademia(academiaId, (tx) => leerLasFotosQueLaLimpiezaProcesa(tx.cliente, academiaId, limites)),
      aplicacion.get(ALMACEN_ARCHIVOS, { strict: false }) as AlmacenParaPreparar,
    );
    console.log(`  multimedia vencida: ${archivosDeMultimediaVencida} archivos creados en el almacén de la corrida`);
    tareas.push(
      await medir('limpieza', 'Multimedia limpiada', () => servicios.limpieza.limpiar(ahora), lineas, nombres),
    );
    const resultado: ResultadoDeTareas = {
      version: 1,
      ahora: ahora.toISOString(),
      archivosDeMultimediaVencida,
      limiteMs: LIMITE_DE_LA_TRANSACCION_MS,
      metaMs: META_DE_LA_TAREA_MS,
      tareas,
    };
    fs.writeFileSync(values.salida, JSON.stringify(resultado, null, 1));
    for (const t of tareas) {
      const mayor = t.academias.reduce((m, a) => Math.max(m, a.ms), 0);
      console.log(`  ${t.tarea}: ${t.totalMs} ms en total, la academia más lenta ${mayor} ms, ${t.errores} error(es)`);
    }
    return cumpleLasMetas(resultado) ? 0 : 1;
  } finally {
    await aplicacion.close();
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      console.error('La medición de tareas falló:', error instanceof Error ? error.message : String(error));
      process.exitCode = 2;
    },
  );
}
