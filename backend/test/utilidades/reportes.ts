// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039a (spec 039-cobro, criterios 7, 12 y 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): los cobros con código pasan a ser cobros con el monto ajustado; R1 trae `ajustes` y las opciones, `ajustadores`.
// Actualizada por la 040 (spec 040-cierre-caja, criterio 20): R3 suma los declarados y las diferencias de Yape y transferencia, la total y quién recibió, y en los totales las cajas que no cuadran;
// el sembrado declara el esperado de cada método (el efectivo bajado al 0.10) y el modelo guarda lo que de verdad se declaró.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import ExcelJS from 'exceljs';
import { PinoLogger } from 'nestjs-pino';
import { expect } from 'vitest';
import { ALMACEN_ARCHIVOS } from '../../src/infraestructura/almacen-archivos/index';
import { ENTORNO } from '../../src/infraestructura/entorno';
import type { RelojFijo } from '../../src/infraestructura/reloj';
import * as indiceDeCaja from '../../src/modulos/caja/index';
import { ejecutarComo } from './base-datos';
import { sqlCobroDeMatricula, sqlMatriculasConCobro, sqlPrimeraMatriculaDelPago } from './cobros-sql';
import {
  centimos,
  cerrarCajaDePrueba,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearIngresoDePrueba,
  enLima,
  HOY,
  insertarFilaCaja,
  type MetodoPago,
  montoTexto,
  type Objeto,
} from './caja';
import { descargaCortable, type DescargaCortable } from './caja-pdf-senal';
import { filaAjusteValida } from './caja-turnos';
import { escucharAplicacion } from './carreras';
import type { EscenarioPagos } from './escenario-pagos';
import {
  cargarPrisma,
  type BaseDatosPrueba,
  type OpcionesTransaccionPrueba,
  type TransaccionAcademiaPrueba,
  type TransaccionPlataformaPrueba,
} from './modulos';
import { AHORA_PRUEBAS, crearAppConReloj, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 033a (spec 033-reportes-dinero, criterios 1 a 7, 9, 21, 23, 25, 34 a 38 y 40): la dirección de los reportes, una
 * aplicación con los generadores del Excel y del PDF reemplazables (criterio 37), un `BaseDatos` que cuenta y tuerce las lecturas `REPEATABLE READ` (criterio 6),
 * el sembrado de A y B con cajas de varias personas, un modelo de referencia (en céntimos enteros, independiente de la implementación) y la lectura de un Excel en
 * memoria con `exceljs`.
 *
 * Solo usan SQL, HTTP y los contratos públicos. Lo que todavía no existe (las rutas, los tokens de los generadores) falla con un mensaje claro de "falta la
 * funcionalidad de la 033a". "Ahora" es el miércoles 11/11/2026 a las 10:00 de Lima (`AHORA_PRUEBAS`): hoy es `2026-11-11`.
 *
 * Suposiciones (no están fijadas en `spec.md` ni en `plan.md`): los tokens `GENERADOR_EXCEL_REPORTE` y `GENERADOR_PDF_REPORTE` se exportan desde
 * `backend/src/modulos/reportes/index.ts` (o desde un archivo de `reportes/exportacion/`); el generador falso recibe el documento como primer parámetro y la
 * `AbortSignal` como segundo, igual que el del PDF del cierre.
 */

export const AHORA_033: Date = AHORA_PRUEBAS;
export const HOY_033 = HOY;
export const PRIMERO_DE_MES_033 = '2026-11-01';
export const RUTA_REPORTES = '/api/reportes';
export const MENSAJE_DE_429 = 'Hiciste demasiadas solicitudes. Espera un momento e intenta de nuevo.';

export const REPORTES_033A = ['ingresos', 'ingresos-diarios', 'cierres-caja'] as const;
export type ReporteDeDinero = (typeof REPORTES_033A)[number];
export type FormatoDeArchivo = 'xlsx' | 'pdf';

export const NOMBRE_DEL_REPORTE: Readonly<Record<ReporteDeDinero, string>> = {
  ingresos: 'INGRESOS',
  'ingresos-diarios': 'INGRESOS_DIARIOS',
  'cierres-caja': 'CIERRES_CAJA',
};

/** `/api/reportes/{reporte}[/{formato}][?consulta]`. */
export function rutaDe(reporte: string, formato?: FormatoDeArchivo, consulta?: string): string {
  const base = `${RUTA_REPORTES}/${reporte}${formato ? `/${formato}` : ''}`;
  return consulta ? `${base}?${consulta}` : base;
}

/** El rango del mes de las pruebas hasta hoy. */
export const RANGO_DE_NOVIEMBRE = `desde=${PRIMERO_DE_MES_033}&hasta=${HOY_033}`;

// ---------------------------------------------------------------------------------------------------------------------
// Los generadores reemplazables
// ---------------------------------------------------------------------------------------------------------------------

const RAIZ_SRC = path.resolve(__dirname, '..', '..', 'src');
const ARCHIVOS_DE_LOS_TOKENS = [
  'modulos/reportes/index.ts',
  'modulos/reportes/exportacion/index.ts',
  'modulos/reportes/exportacion/generadores.ts',
  'modulos/reportes/exportacion/excel.ts',
  'modulos/reportes/exportacion/pdf.ts',
  'modulos/reportes/exportacion/tokens.ts',
];

/** Un valor exportado por el módulo de reportes (búsqueda en los archivos donde el plan puede dejarlo), o `undefined` si no existe todavía. */
async function buscarExportacion(nombre: string): Promise<unknown> {
  for (const archivo of ARCHIVOS_DE_LOS_TOKENS) {
    try {
      const modulo = (await import(/* @vite-ignore */ pathToFileURL(path.join(RAIZ_SRC, archivo)).href)) as Record<
        string,
        unknown
      >;
      if (modulo[nombre] !== undefined) return modulo[nombre];
    } catch {
      // El archivo todavía no existe o no compila: se sigue con el siguiente.
    }
  }
  return undefined;
}

/** Falla con un mensaje claro si los dos generadores todavía no se pueden reemplazar (criterio 37). */
export async function exigirGeneradoresInyectables(): Promise<void> {
  for (const token of ['GENERADOR_EXCEL_REPORTE', 'GENERADOR_PDF_REPORTE']) {
    if ((await buscarExportacion(token)) === undefined) {
      throw new Error(
        `Falta la funcionalidad de la 033a: "backend/src/modulos/reportes" no exporta ${token} (criterio 37).`,
      );
    }
  }
}

/** Lo mínimo de un generador de pruebas: lo que se instala con `overrideProvider(token).useValue(proveedor)`. */
export interface GeneradorSustituto {
  proveedor: unknown;
}

/** El PDF falso de las pruebas que no miran el contenido. */
export const ARCHIVO_FALSO = Buffer.from('%PDF-1.4\n% generador falso de la prueba\n%%EOF\n', 'latin1');

/** Un generador que anota cada documento recibido y devuelve un archivo falso (modo `falso`). */
export class GeneradorQueAnota {
  readonly documentos: unknown[] = [];
  readonly senales: (AbortSignal | undefined)[] = [];
  readonly proveedor = {
    generar: (documento: unknown, senal?: AbortSignal): Promise<Buffer> => {
      this.documentos.push(documento);
      this.senales.push(senal);
      return Promise.resolve(ARCHIVO_FALSO);
    },
  };
  restablecer(): void {
    this.documentos.length = 0;
    this.senales.length = 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación
// ---------------------------------------------------------------------------------------------------------------------

export interface RespuestaReporte {
  status: number;
  body: Objeto | null;
  texto: string;
  headers: Headers;
  cacheControl: string | null;
  cuerpo: Buffer;
}

export interface ClienteReportes {
  get(ruta: string, cookie?: string): Promise<RespuestaReporte>;
  enviar(metodo: string, ruta: string, cookie?: string, cuerpo?: unknown): Promise<RespuestaReporte>;
  cerrar(): Promise<void>;
}

export interface AppReportes {
  app: NestExpressApplication;
  reloj: RelojFijo;
  http: ClienteReportes;
  /** Mientras `academiaId` no sea `null`, toda transacción `REPEATABLE READ` de la API recibe en su trabajo ese `academiaId` aunque la base siga con la RLS de la sesión. */
  torcerRls(academiaId: string | null): void;
  /** Cuántas transacciones `REPEATABLE READ` se torcieron desde la última llamada a `torcerRls` o `reiniciarContadores`. */
  transaccionesTorcidas(): number;
  /** Cuántas transacciones `REPEATABLE READ` abrió la API desde la última llamada a `reiniciarContadores` (la lectura de un reporte es una). */
  lecturasAbiertas(): number;
  reiniciarContadores(): void;
  baseDatos(): BaseDatosPrueba;
  /** Una descarga que la prueba puede cortar (el cliente cierra la conexión). */
  descargaCortable(ruta: string, cookie: string): DescargaCortable;
}

export interface OpcionesAppReportes {
  ahora?: Date;
  /** Reemplaza al generador del Excel (`GENERADOR_EXCEL_REPORTE`); sin esta opción, la aplicación usa el real. */
  excel?: GeneradorSustituto;
  /** Reemplaza al generador del PDF (`GENERADOR_PDF_REPORTE`); sin esta opción, la aplicación usa el real. */
  pdf?: GeneradorSustituto;
  /** Reemplaza al generador del PDF del cierre de caja (006b): para ver que su cola es otra. */
  pdfCierre?: GeneradorSustituto;
  /** Reemplaza al `AlmacenArchivos`. */
  almacen?: object;
}

interface BaseDatosReal extends BaseDatosPrueba {
  onModuleDestroy?: () => Promise<void>;
}

const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

function leerJson(texto: string): Objeto | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null;
  } catch {
    return null;
  }
}

/** Un `BaseDatos` que delega en el real, cuenta las transacciones `REPEATABLE READ` y, si se le pide, las tuerce (criterio 6). */
class BaseDatosContable implements BaseDatosReal {
  torcida: string | null = null;
  torcidas = 0;
  lecturas = 0;
  constructor(private readonly real: BaseDatosReal) {}

  conAcademia<T>(
    academiaId: string,
    trabajo: (tx: TransaccionAcademiaPrueba) => Promise<T>,
    opciones?: OpcionesTransaccionPrueba,
  ): Promise<T> {
    if (opciones?.aislamiento !== 'RepeatableRead') return this.real.conAcademia(academiaId, trabajo, opciones);
    this.lecturas += 1;
    if (this.torcida === null) return this.real.conAcademia(academiaId, trabajo, opciones);
    const otra = this.torcida;
    return this.real.conAcademia(
      academiaId,
      (tx) => {
        this.torcidas += 1;
        return trabajo({ academiaId: otra, cliente: tx.cliente });
      },
      opciones,
    );
  }
  comoPlataforma<T>(
    trabajo: (tx: TransaccionPlataformaPrueba) => Promise<T>,
    opciones?: OpcionesTransaccionPrueba,
  ): Promise<T> {
    return this.real.comoPlataforma(trabajo, opciones);
  }
  resolverAcademia(nombreCorto: string): ReturnType<BaseDatosPrueba['resolverAcademia']> {
    return this.real.resolverAcademia(nombreCorto);
  }
  comprobarConexion(): Promise<void> {
    return this.real.comprobarConexion();
  }
  async onModuleDestroy(): Promise<void> {
    await this.real.onModuleDestroy?.();
  }
}

/** La aplicación completa con `RELOJ` fijo, sin límite de peticiones por IP, con el `BaseDatos` contable y los generadores que se pidan, escuchando en un puerto efímero. */
export async function crearAppReportes(opciones: OpcionesAppReportes = {}): Promise<AppReportes> {
  const { BaseDatos } = await cargarPrisma();
  const tokenExcel = opciones.excel ? await buscarExportacion('GENERADOR_EXCEL_REPORTE') : undefined;
  const tokenPdf = opciones.pdf ? await buscarExportacion('GENERADOR_PDF_REPORTE') : undefined;
  const tokenAlmacen = opciones.almacen ? ALMACEN_ARCHIVOS : undefined;
  const tokenCierre = (indiceDeCaja as unknown as Record<string, unknown>)['GENERADOR_PDF_CIERRE'];
  let doble: BaseDatosContable | undefined;
  const { app, reloj } = await crearAppConReloj(opciones.ahora ?? AHORA_033, {
    nivelRegistro: 'silent',
    ajustar: (constructor) => {
      let ajustado = constructor
        .overrideProvider(ThrottlerStorage)
        .useValue(almacenSinLimites)
        .overrideProvider(BaseDatos)
        .useFactory({
          factory: (entorno: unknown, registro: unknown) => {
            const Real = BaseDatos as unknown as new (entorno: unknown, registro: unknown) => BaseDatosReal;
            doble = new BaseDatosContable(new Real(entorno, registro));
            return doble;
          },
          inject: [ENTORNO, PinoLogger],
        });
      if (opciones.excel && tokenExcel)
        ajustado = ajustado.overrideProvider(tokenExcel).useValue(opciones.excel.proveedor);
      if (opciones.pdf && tokenPdf) ajustado = ajustado.overrideProvider(tokenPdf).useValue(opciones.pdf.proveedor);
      if (opciones.pdfCierre && tokenCierre !== undefined)
        ajustado = ajustado.overrideProvider(tokenCierre).useValue(opciones.pdfCierre.proveedor);
      if (opciones.almacen && tokenAlmacen)
        ajustado = ajustado.overrideProvider(tokenAlmacen).useValue(opciones.almacen);
      return ajustado;
    },
  });
  const escuchando = await escucharAplicacion(app);
  const puerto = (app.getHttpServer().address() as { port: number }).port;
  const base = `http://127.0.0.1:${puerto}`;

  async function enviar(metodo: string, ruta: string, cookie?: string, cuerpo?: unknown): Promise<RespuestaReporte> {
    const headers: Record<string, string> = {};
    if (cookie) headers['cookie'] = cookie;
    let body: string | undefined;
    if (cuerpo !== undefined) {
      body = JSON.stringify(cuerpo);
      headers['content-type'] = 'application/json';
    }
    const respuesta = await fetch(`${base}${ruta}`, { method: metodo, headers, body });
    const crudo = Buffer.from(await respuesta.arrayBuffer());
    const texto = crudo.toString('utf8');
    return {
      status: respuesta.status,
      body: leerJson(texto),
      texto,
      headers: respuesta.headers,
      cacheControl: respuesta.headers.get('cache-control'),
      cuerpo: crudo,
    };
  }

  const obtenerDoble = (): BaseDatosContable => {
    if (!doble) throw new Error('La aplicación de pruebas no creó el BaseDatos.');
    return doble;
  };

  return {
    app,
    reloj,
    http: { get: (ruta, cookie) => enviar('GET', ruta, cookie), enviar, cerrar: () => escuchando.cerrar() },
    torcerRls(academiaId) {
      const actual = obtenerDoble();
      actual.torcida = academiaId;
      actual.torcidas = 0;
    },
    transaccionesTorcidas: () => obtenerDoble().torcidas,
    lecturasAbiertas: () => obtenerDoble().lecturas,
    reiniciarContadores() {
      const actual = obtenerDoble();
      actual.torcidas = 0;
      actual.lecturas = 0;
    },
    baseDatos: () => obtenerDoble(),
    descargaCortable: (ruta, cookie) => descargaCortable(app, ruta, cookie),
  };
}

/** Falla con un mensaje claro si las rutas de la 033a no están registradas: evita que una prueba pase por casualidad con el 401 del guardia global o un 404. */
export function exigirRutasDeReportes(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan: string[] = [];
  for (const reporte of REPORTES_033A) {
    if (!registradas.includes(`GET /api/reportes/${reporte}`) && !registradas.includes('GET /api/reportes/:reporte'))
      faltan.push(`GET /api/reportes/${reporte}`);
    for (const formato of ['xlsx', 'pdf'] as const) {
      const exacta = registradas.includes(`GET /api/reportes/${reporte}/${formato}`);
      const parametrica = registradas.some((ruta) => new RegExp(`^GET /api/reportes/:\\w+/${formato}$`).test(ruta));
      if (!exacta && !parametrica) faltan.push(`GET /api/reportes/${reporte}/${formato}`);
    }
  }
  if (!registradas.includes('GET /api/reportes/opciones')) faltan.push('GET /api/reportes/opciones');
  if (faltan.length > 0) {
    throw new Error(`Falta la funcionalidad de la 033a: ninguna ruta registrada coincide con ${faltan.join(', ')}.`);
  }
}

export const codigoDe = (respuesta: { body: Objeto | null }): string | undefined => {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
};

/** Los campos de `detalles.errores` de una respuesta 400. */
export function camposDelError(respuesta: { body: Objeto | null }): string[] {
  const detalles = respuesta.body?.['detalles'];
  const errores = detalles !== null && typeof detalles === 'object' ? (detalles as Objeto)['errores'] : undefined;
  return Array.isArray(errores) ? errores.map((error) => String((error as { campo?: unknown }).campo)) : [];
}

/** El cuerpo de una respuesta 200 como objeto (falla con lo recibido si no lo es). */
export function cuerpoJson(respuesta: { status: number; texto: string; body: Objeto | null }): Objeto {
  expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').not.toBeNull();
  return respuesta.body as Objeto;
}

/** Las claves de un objeto, ordenadas (para comparar la forma exacta de una respuesta). */
export const claves = (objeto: unknown): string[] =>
  objeto !== null && typeof objeto === 'object' ? Object.keys(objeto).sort() : [];

// ---------------------------------------------------------------------------------------------------------------------
// Las formas de las respuestas (sección «Contrato»)
// ---------------------------------------------------------------------------------------------------------------------

export const CLAVES_DE_CABECERA = ['alcance', 'desde', 'filtros', 'generadoEn', 'hasta', 'reporte'];
export const CLAVES_R1 = [
  ...CLAVES_DE_CABECERA,
  'ajustes',
  'egresos',
  'ingresos',
  'neto',
  'porDia',
  'porMes',
  'porSemana',
].sort();
export const CLAVES_R2 = [...CLAVES_DE_CABECERA, 'cobros', 'porDia', 'totales'].sort();
export const CLAVES_R3 = [...CLAVES_DE_CABECERA, 'cajas', 'totales'].sort();
export const CLAVES_DE_MONTOS = ['cantidad', 'efectivo', 'total', 'transferencia', 'yape'];
export const CLAVES_DE_COBRO = [
  'alumno',
  'concepto',
  'detalle',
  'fecha',
  'hora',
  'metodo',
  'monto',
  'numeroOperacion',
  'periodo',
  'persona',
  'plan',
].sort();
export const CLAVES_DE_CAJA_R3 = [
  'abiertaEn',
  'cierre',
  'egresos',
  'esperado',
  'estado',
  'fecha',
  'id',
  'ingresos',
  'montoInicial',
  'persona',
];
export const CLAVES_DE_CIERRE_R3 = [
  'cerradoEn',
  'cerradoPor',
  'declaradoTransferencia',
  'declaradoYape',
  'diferencia',
  'diferenciaTotal',
  'diferenciaTransferencia',
  'diferenciaYape',
  'montoDeclarado',
  'observacion',
  'recibidoPor',
  'resultado',
  'tardio',
];
export const CLAVES_DE_TOTALES_R3 = [
  'abiertas',
  'cajas',
  'cajasConDiferencia',
  'cerradas',
  'declarado',
  'declaradoTransferencia',
  'declaradoYape',
  'diferencia',
  'diferenciaTotal',
  'diferenciaTransferencia',
  'diferenciaYape',
  'egresos',
  'esperado',
  'ingresos',
  'montoInicial',
];
export const CLAVES_DE_OPCIONES = ['ajustadores', 'entrenadores', 'personas', 'planes', 'reportes'];
export const CONCEPTOS_DE_INGRESO = ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR', 'AJUSTE'] as const;

/** Un nombre de reporte o de opción, sea cual sea la forma de cada elemento de `opciones.reportes` (el contrato no la fija: un texto o un objeto con su nombre). */
export function nombreDeOpcion(elemento: unknown): string {
  if (typeof elemento === 'string') return elemento;
  if (elemento !== null && typeof elemento === 'object') {
    const objeto = elemento as Objeto;
    for (const clave of ['reporte', 'nombre', 'id', 'valor']) {
      if (typeof objeto[clave] === 'string') return objeto[clave];
    }
  }
  return JSON.stringify(elemento);
}

/** Un egreso tal como llega: un monto de texto o un objeto `{ efectivo }` (el contrato de R3 no fija cuál). */
export function montoDeEgreso(valor: unknown): string {
  if (typeof valor === 'string') return valor;
  if (valor !== null && typeof valor === 'object' && typeof (valor as Objeto)['efectivo'] === 'string')
    return (valor as Objeto)['efectivo'] as string;
  return JSON.stringify(valor);
}

// ---------------------------------------------------------------------------------------------------------------------
// El sembrado: cajas de varias personas en A y en B
// ---------------------------------------------------------------------------------------------------------------------

export type Concepto = 'INSCRIPCION' | 'MENSUALIDAD' | 'CLASE_PARTICULAR' | 'AJUSTE' | 'EGRESO_MENOR';

export interface MovimientoModelo {
  cajaClave: string;
  cajaId: string;
  /** La fecha de la caja (Lima). */
  fecha: string;
  abiertaPor: string;
  cerradaPor: string | null;
  tipo: 'INGRESO' | 'EGRESO';
  concepto: Concepto;
  metodo: MetodoPago;
  monto: string;
  instante: Date;
  numero: number;
  /** El ajuste del cobro, si lo tiene (039, criterio 12): el monto que se había calculado, el motivo y quién ajustó; lo cobrado es `monto`. */
  ajuste: (AjusteDeCobro & { montoCalculado: string }) | null;
  alumno: { nombres: string; apellidos: string } | null;
  /** El motivo de un ajuste. */
  motivo: string | null;
}

export interface CajaModelo {
  clave: string;
  id: string;
  fecha: string;
  abiertaPor: string;
  cerradaPor: string | null;
  abiertaEn: Date;
  montoInicial: string;
  estado: 'ABIERTA' | 'CERRADA';
  declarado: string | null;
  diferencia: string | null;
  /** Desde la 040; `null` si la caja sigue abierta. */
  declaradoYape: string | null;
  declaradoTransferencia: string | null;
  diferenciaYape: string | null;
  diferenciaTransferencia: string | null;
  recibidoPor: string | null;
  cerradoEn: Date | null;
}

export interface SembradoDeAcademia {
  academiaId: string;
  alumno: { id: string; nombres: string; apellidos: string; dni: string };
  cajas: Record<string, CajaModelo>;
  movimientos: MovimientoModelo[];
  /** Todo lo que identifica a esta academia: no debe aparecer en ninguna respuesta de la otra. */
  huellas: string[];
}

export interface ReportesSembrados {
  A: SembradoDeAcademia;
  B: SembradoDeAcademia;
}

export interface IngresoSpec {
  monto: string;
  metodo: MetodoPago;
  concepto: Exclude<Concepto, 'AJUSTE' | 'EGRESO_MENOR'>;
  /** El cobro tiene el monto ajustado (su `monto` es el ajustado; el calculado de la matrícula de apoyo es S/ 120). */
  ajuste?: AjusteDeCobro;
}

export interface AjusteDeCobro {
  por: { id: string; nombres: string; apellidos: string };
  motivo: string;
}

/** El monto calculado de toda matrícula de apoyo del sembrado: el precio del plan, S/ 120.00. */
export const MONTO_CALCULADO_DE_APOYO = '120.00';

export interface TotalesDeAjustes {
  cantidad: number;
  montoCalculado: string;
  rebajas: string;
  recargos: string;
  montoCobrado: string;
}

/** Los totales de los ajustes de estos movimientos (039, criterios 12 y 13): lo calculado, las rebajas y recargos (positivos) y lo cobrado. */
export function totalesDeAjustes(movimientos: readonly MovimientoModelo[]): TotalesDeAjustes {
  const ajustados = movimientos.filter((m) => m.ajuste !== null);
  const calculados = ajustados.map((m) => centimos((m.ajuste as { montoCalculado: string }).montoCalculado));
  const cobrados = ajustados.map((m) => centimos(m.monto));
  const suma = (valores: readonly bigint[]) => montoTexto(valores.reduce((a, b) => a + b, 0n));
  return {
    cantidad: ajustados.length,
    montoCalculado: suma(calculados),
    rebajas: suma(cobrados.map((c, i) => ((calculados[i] as bigint) > c ? (calculados[i] as bigint) - c : 0n))),
    recargos: suma(cobrados.map((c, i) => (c > (calculados[i] as bigint) ? c - (calculados[i] as bigint) : 0n))),
    montoCobrado: suma(cobrados),
  };
}

export interface AjusteSpec {
  tipo: 'INGRESO' | 'EGRESO';
  monto: string;
  /** La clave de la caja cerrada que corrige. */
  corrige: string;
  motivo: string;
}

export interface CajaSpec {
  clave: string;
  persona: string;
  fecha: string;
  abiertaA: string;
  montoInicial?: string;
  ingresos?: IngresoSpec[];
  egresos?: string[];
  ajustes?: AjusteSpec[];
  cierre?: {
    por: string;
    declarado?: string;
    declaradoYape?: string;
    declaradoTransferencia?: string;
    recibidoPor?: string;
  };
}

export const ingreso = (
  monto: string,
  metodo: MetodoPago,
  concepto: IngresoSpec['concepto'],
  ajuste?: AjusteDeCobro,
): IngresoSpec => (ajuste ? { monto, metodo, concepto, ajuste } : { monto, metodo, concepto });

async function matriculaDelPago(academiaId: string, pagoId: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${sqlPrimeraMatriculaDelPago('pagos')} AS matricula_id FROM pagos WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, pagoId],
    { academiaId },
  );
  return (rows[0] as { matricula_id: string }).matricula_id;
}

/** Siembra las cajas de `specs` (en orden: una caja que corrige a otra va después de ella) y devuelve su modelo de referencia. */
export async function sembrarCajasDe(
  academiaId: string,
  alumno: SembradoDeAcademia['alumno'],
  specs: readonly CajaSpec[],
): Promise<Pick<SembradoDeAcademia, 'cajas' | 'movimientos'>> {
  const cajas: Record<string, CajaModelo> = {};
  const movimientos: MovimientoModelo[] = [];
  for (const spec of specs) {
    const apertura = enLima(spec.fecha, spec.abiertaA);
    const caja = await crearCajaDePrueba(academiaId, spec.persona, {
      fecha: spec.fecha,
      abierta_en: apertura,
      monto_inicial: spec.montoInicial ?? '100.00',
    });
    const modelo: CajaModelo = {
      clave: spec.clave,
      id: caja.id,
      fecha: spec.fecha,
      abiertaPor: spec.persona,
      cerradaPor: null,
      abiertaEn: apertura,
      montoInicial: spec.montoInicial ?? '100.00',
      estado: 'ABIERTA',
      declarado: null,
      diferencia: null,
      declaradoYape: null,
      declaradoTransferencia: null,
      diferenciaYape: null,
      diferenciaTransferencia: null,
      recibidoPor: null,
      cerradoEn: null,
    };
    cajas[spec.clave] = modelo;
    let numero = 0;
    const instante = (): Date => new Date(apertura.getTime() + (numero + 1) * 60_000);
    const anotar = (
      parcial: Pick<MovimientoModelo, 'tipo' | 'concepto' | 'metodo' | 'monto'> & Partial<MovimientoModelo>,
    ) =>
      movimientos.push({
        cajaClave: spec.clave,
        cajaId: caja.id,
        fecha: spec.fecha,
        abiertaPor: spec.persona,
        cerradaPor: null,
        instante: instante(),
        numero: numero + 1,
        ajuste: null,
        alumno: null,
        motivo: null,
        ...parcial,
      });
    for (const dato of spec.ingresos ?? []) {
      const creado = await crearIngresoDePrueba(academiaId, caja.id, spec.persona, alumno.id, {
        monto: dato.monto,
        metodo: dato.metodo,
        concepto: dato.concepto,
        numero: numero + 1,
        registrado_en: instante(),
      });
      if (dato.ajuste) {
        const matricula = await matriculaDelPago(academiaId, creado.pagoId as string);
        await ejecutarComo(
          'propietario',
          `UPDATE cobros SET monto_ajustado = $3::numeric, motivo_ajuste = $4, ajustado_por = $5::uuid, ajustado_en = $6::timestamptz
            WHERE academia_id = $1::uuid AND id = ${sqlCobroDeMatricula('$1', '$2')}`,
          [academiaId, matricula, dato.monto, dato.ajuste.motivo, dato.ajuste.por.id, instante()],
          { academiaId },
        );
      }
      anotar({
        tipo: 'INGRESO',
        concepto: dato.concepto,
        metodo: dato.metodo,
        monto: dato.monto,
        ajuste: dato.ajuste ? { ...dato.ajuste, montoCalculado: MONTO_CALCULADO_DE_APOYO } : null,
        alumno: { nombres: alumno.nombres, apellidos: alumno.apellidos },
      });
      numero += 1;
    }
    for (const monto of spec.egresos ?? []) {
      await crearEgresoDePrueba(academiaId, caja.id, spec.persona, {
        monto,
        numero: numero + 1,
        registrado_en: instante(),
      });
      anotar({ tipo: 'EGRESO', concepto: 'EGRESO_MENOR', metodo: 'EFECTIVO', monto });
      numero += 1;
    }
    for (const ajuste of spec.ajustes ?? []) {
      const corregida = cajas[ajuste.corrige];
      if (!corregida) throw new Error(`La caja ${ajuste.corrige} que corrige el ajuste no se sembró antes.`);
      await insertarFilaCaja(
        'propietario',
        'movimientos_caja',
        academiaId,
        filaAjusteValida(caja.id, spec.persona, corregida.id, numero + 1, {
          tipo: ajuste.tipo,
          monto: ajuste.monto,
          descripcion: ajuste.motivo,
          registrado_en: instante(),
        }),
      );
      anotar({ tipo: ajuste.tipo, concepto: 'AJUSTE', metodo: 'EFECTIVO', monto: ajuste.monto, motivo: ajuste.motivo });
      numero += 1;
    }
    if (spec.cierre) {
      const cerradoEn = new Date(apertura.getTime() + 60 * 60_000);
      const cierre = await cerrarCajaDePrueba(academiaId, caja.id, spec.cierre.por, {
        cerradoEn,
        ...(spec.cierre.declarado === undefined ? {} : { montoDeclarado: spec.cierre.declarado }),
        ...(spec.cierre.declaradoYape === undefined ? {} : { declaradoYape: spec.cierre.declaradoYape }),
        ...(spec.cierre.declaradoTransferencia === undefined
          ? {}
          : { declaradoTransferencia: spec.cierre.declaradoTransferencia }),
        ...(spec.cierre.recibidoPor === undefined ? {} : { recibidoPor: spec.cierre.recibidoPor }),
      });
      modelo.estado = 'CERRADA';
      modelo.cerradaPor = spec.cierre.por;
      modelo.cerradoEn = cerradoEn;
      modelo.diferencia = cierre.diferencia;
      modelo.declarado = cierre.montoDeclarado;
      modelo.declaradoYape = cierre.declaradoYape;
      modelo.declaradoTransferencia = cierre.declaradoTransferencia;
      modelo.diferenciaYape = cierre.diferenciaYape;
      modelo.diferenciaTransferencia = cierre.diferenciaTransferencia;
      modelo.recibidoPor = cierre.recibidoPor;
    }
  }
  for (const movimiento of movimientos) movimiento.cerradaPor = cajas[movimiento.cajaClave]?.cerradaPor ?? null;
  return { cajas, movimientos };
}

/**
 * Siembra A y B con cajas de varias personas, de modo que cada cifra de B sea distinta de cero y de la de A (criterio 5). «Hoy» es el 11/11/2026.
 *
 * A: AD (adminA) con una caja de octubre fuera del rango, una cerrada con faltante y la de hoy abierta (con un cobro con el monto ajustado y dos ajustes que
 * corrigen las cajas de S y de S2); S (secretariaA) con una caja cerrada, dos turnos del mismo día (el segundo cerrado por AD) y la de hoy abierta; S2
 * (secretariaA2) con una caja cerrada por AD y otra de ayer que sigue abierta.
 * B: AD de B con una caja cerrada y la de hoy abierta (con dos cobros con el monto ajustado); la secretaria de B con una cerrada.
 */
export async function sembrarReportes(e: EscenarioPagos): Promise<ReportesSembrados> {
  const alumnoA = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
  const alumnoB = await crearAlumnoDeCaja(e.B.id, 'Cajero', 'Del bazar');
  const rebajaA: AjusteDeCobro = { por: e.secretariaA, motivo: 'Rebaja por hermanos en A' };
  const rebajaB: AjusteDeCobro = { por: e.adminB, motivo: 'Rebaja acordada solo en B' };
  const veranoB: AjusteDeCobro = { por: e.secretariaB, motivo: 'Rebaja de verano solo en B' };

  const A = await sembrarCajasDe(e.A.id, alumnoA, [
    {
      clave: 'AD0',
      persona: e.adminA.id,
      fecha: '2026-10-31',
      abiertaA: '08:00',
      ingresos: [ingreso('999.00', 'EFECTIVO', 'MENSUALIDAD')],
      cierre: { por: e.adminA.id },
    },
    {
      clave: 'AD1',
      persona: e.adminA.id,
      fecha: '2026-11-03',
      abiertaA: '08:00',
      ingresos: [
        ingreso('100.00', 'EFECTIVO', 'MENSUALIDAD'),
        ingreso('40.00', 'YAPE', 'MENSUALIDAD'),
        ingreso('7.00', 'TRANSFERENCIA', 'INSCRIPCION'),
      ],
      egresos: ['12.00'],
      cierre: { por: e.adminA.id, declarado: '185.00' },
    },
    {
      clave: 'S1',
      persona: e.secretariaA.id,
      fecha: '2026-11-04',
      abiertaA: '08:00',
      ingresos: [ingreso('30.10', 'EFECTIVO', 'INSCRIPCION'), ingreso('20.20', 'YAPE', 'MENSUALIDAD')],
      egresos: ['5.00'],
      cierre: { por: e.secretariaA.id },
    },
    {
      clave: 'S2c',
      persona: e.secretariaA2.id,
      fecha: '2026-11-05',
      abiertaA: '08:00',
      ingresos: [ingreso('15.15', 'EFECTIVO', 'MENSUALIDAD'), ingreso('9.99', 'TRANSFERENCIA', 'INSCRIPCION')],
      cierre: { por: e.adminA.id },
    },
    {
      clave: 'S1b',
      persona: e.secretariaA.id,
      fecha: '2026-11-09',
      abiertaA: '08:00',
      ingresos: [ingreso('11.11', 'EFECTIVO', 'MENSUALIDAD')],
      cierre: { por: e.secretariaA.id },
    },
    {
      clave: 'S1c',
      persona: e.secretariaA.id,
      fecha: '2026-11-09',
      abiertaA: '14:00',
      ingresos: [ingreso('22.22', 'TRANSFERENCIA', 'MENSUALIDAD')],
      cierre: { por: e.adminA.id },
    },
    {
      clave: 'S2d',
      persona: e.secretariaA2.id,
      fecha: '2026-11-10',
      abiertaA: '08:00',
      ingresos: [ingreso('3.33', 'EFECTIVO', 'MENSUALIDAD')],
    },
    {
      clave: 'AD2',
      persona: e.adminA.id,
      fecha: HOY,
      abiertaA: '09:00',
      ingresos: [
        ingreso('50.00', 'YAPE', 'MENSUALIDAD'),
        ingreso('5.55', 'EFECTIVO', 'CLASE_PARTICULAR'),
        ingreso('108.00', 'EFECTIVO', 'MENSUALIDAD', rebajaA),
      ],
      ajustes: [
        { tipo: 'INGRESO', monto: '20.00', corrige: 'S1', motivo: 'Faltó registrar un sobre de la secretaria' },
        { tipo: 'EGRESO', monto: '4.00', corrige: 'S2c', motivo: 'Se contó de más en la caja de la otra secretaria' },
      ],
    },
    {
      clave: 'S',
      persona: e.secretariaA.id,
      fecha: HOY,
      abiertaA: '09:30',
      ingresos: [
        ingreso('10.10', 'EFECTIVO', 'MENSUALIDAD'),
        ingreso('20.20', 'YAPE', 'MENSUALIDAD'),
        ingreso('30.30', 'TRANSFERENCIA', 'INSCRIPCION'),
      ],
      egresos: ['2.50'],
    },
  ]);
  const B = await sembrarCajasDe(e.B.id, alumnoB, [
    {
      clave: 'B1',
      persona: e.adminB.id,
      fecha: '2026-11-04',
      abiertaA: '08:00',
      ingresos: [
        ingreso('7.00', 'EFECTIVO', 'MENSUALIDAD'),
        ingreso('14.00', 'YAPE', 'MENSUALIDAD'),
        ingreso('9.00', 'TRANSFERENCIA', 'INSCRIPCION'),
      ],
      egresos: ['1.75'],
      cierre: { por: e.adminB.id },
    },
    {
      clave: 'B2',
      persona: e.secretariaB.id,
      fecha: '2026-11-05',
      abiertaA: '08:00',
      ingresos: [ingreso('8.88', 'EFECTIVO', 'MENSUALIDAD')],
      cierre: { por: e.secretariaB.id },
    },
    {
      clave: 'BHOY',
      persona: e.adminB.id,
      fecha: HOY,
      abiertaA: '09:00',
      ingresos: [
        ingreso('41.00', 'EFECTIVO', 'INSCRIPCION'),
        ingreso('52.00', 'YAPE', 'MENSUALIDAD'),
        ingreso('63.00', 'TRANSFERENCIA', 'MENSUALIDAD'),
        ingreso('96.00', 'EFECTIVO', 'MENSUALIDAD', rebajaB),
        ingreso('90.00', 'EFECTIVO', 'MENSUALIDAD', veranoB),
      ],
    },
  ]);

  const usuariosA = [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.entrenadorA, e.alumnoA];
  const usuariosB = [e.adminB, e.secretariaB, e.alumnoB];
  const huellasDe = (
    academiaId: string,
    alumno: SembradoDeAcademia['alumno'],
    usuarios: typeof usuariosA,
    sembrado: Pick<SembradoDeAcademia, 'cajas'>,
  ): string[] => [
    academiaId,
    alumno.id,
    alumno.dni,
    ...usuarios.flatMap((u) => [u.id, u.dni]),
    ...Object.values(sembrado.cajas).map((c) => c.id),
  ];
  return {
    A: {
      academiaId: e.A.id,
      alumno: alumnoA,
      ...A,
      huellas: [...huellasDe(e.A.id, alumnoA, usuariosA, A), rebajaA.motivo],
    },
    B: {
      academiaId: e.B.id,
      alumno: alumnoB,
      ...B,
      huellas: [...huellasDe(e.B.id, alumnoB, usuariosB, B), rebajaB.motivo, veranoB.motivo],
    },
  };
}

/** Los nombres de las personas y del alumno de A que no pueden aparecer en B, y al revés (las dos academias no comparten ninguno). */
export const NOMBRES_DE_A = [
  'Rosa',
  'Alvarez',
  'Lucia',
  'Benites',
  'Marta',
  'Huaman',
  'Pedro',
  'Ibarra',
  'Cajera',
  'Del cobro',
  'Academia A',
];
export const NOMBRES_DE_B = ['Elena', 'Espinoza', 'Fabiola', 'Flores', 'Cajero', 'Del bazar', 'Academia B'];

/**
 * Una caja abierta con `cantidad` ingresos en efectivo del mismo `monto`, en una sola sentencia SQL (el pago `CONFIRMADO`, la matrícula de apoyo y el movimiento de cada
 * uno): el ingreso `n` se registra `n` segundos después de las 08:00 de Lima de `fecha`.
 */
export async function sembrarIngresosMasivos(
  academiaId: string,
  abiertaPor: string,
  alumnoId: string,
  fecha: string,
  cantidad: number,
  monto: string,
): Promise<CajaModelo> {
  const apertura = enLima(fecha, '08:00');
  const caja = await crearCajaDePrueba(academiaId, abiertaPor, {
    fecha,
    abierta_en: apertura,
    monto_inicial: '100.00',
  });
  const conCobro = sqlMatriculasConCobro(
    `SELECT g.matricula_id AS id, $2::uuid AS academia_id, $4::uuid AS alumno_id, $1::uuid AS plan_id, NULL::uuid AS solicitud_id,
            2026 AS anio, 11 AS mes, DATE '2026-11-01' AS fecha_inicio, DATE '2026-11-30' AS fecha_fin, 12 AS clases_totales,
            0 AS clases_usadas, 120.00::numeric AS precio_plan, 120.00::numeric AS monto_calculado,
            'CANCELADA'::estado_matricula AS estado, NULL::timestamptz AS reserva_vence_en, now() AS creado_en, now() AS actualizado_en
       FROM g`,
  );
  await ejecutarComo(
    'propietario',
    `WITH plan AS (
       INSERT INTO planes (id, academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3, 1, 12, 120.00, ARRAY[1]::smallint[], ARRAY['08:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[], now(), now())
       RETURNING id
     ), g AS MATERIALIZED (
       SELECT n, gen_random_uuid() AS matricula_id, gen_random_uuid() AS pago_id, gen_random_uuid() AS clave
         FROM generate_series(1, $5::int) AS n
     ), ${conCobro.ctes},
     matriculas_nuevas AS (${conCobro.insertar}
     ), pagos_nuevos AS (
       INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, numero_operacion, numero_operacion_normalizado, fecha_operacion,
                          comprobante_clave, registrado_por, verificado_por, registrado_en, verificado_en, numero_ticket, clave_idempotencia, creado_en, actualizado_en)
       SELECT g.pago_id, $2::uuid, $4::uuid, f.cobro_id, 'MENSUALIDAD'::concepto_movimiento_caja, 'EFECTIVO'::metodo_pago, 'CONFIRMADO'::estado_pago, $7::numeric,
              NULL, NULL, NULL, NULL, $6::uuid, $6::uuid, $8::timestamptz + g.n * interval '1 second', $8::timestamptz + g.n * interval '1 second',
              g.n, g.clave, $8::timestamptz + g.n * interval '1 second', $8::timestamptz + g.n * interval '1 second'
         FROM g JOIN filas_con_cobro f ON f.id = g.matricula_id
       RETURNING id
     )
     INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, comprobante, alumno_id, pago_id, registrado_por,
                                   registrado_en, clave_idempotencia)
     SELECT gen_random_uuid(), $2::uuid, $9::uuid, g.n, 'INGRESO'::tipo_movimiento_caja, 'MENSUALIDAD'::concepto_movimiento_caja, 'EFECTIVO'::metodo_pago, $7::numeric,
            NULL, NULL, $4::uuid, g.pago_id, $6::uuid, $8::timestamptz + g.n * interval '1 second', NULL
       FROM g`,
    [
      randomUUID(),
      academiaId,
      `plan_masivo_${randomUUID().replaceAll('-', '')}`,
      alumnoId,
      cantidad,
      abiertaPor,
      monto,
      apertura,
      caja.id,
    ],
    { academiaId },
  );
  return {
    clave: 'MASIVA',
    id: caja.id,
    fecha,
    abiertaPor,
    cerradaPor: null,
    abiertaEn: apertura,
    montoInicial: '100.00',
    estado: 'ABIERTA',
    declarado: null,
    diferencia: null,
    declaradoYape: null,
    declaradoTransferencia: null,
    diferenciaYape: null,
    diferenciaTransferencia: null,
    recibidoPor: null,
    cerradoEn: null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El modelo de referencia (céntimos enteros, escrito aquí a partir de las definiciones de la spec)
// ---------------------------------------------------------------------------------------------------------------------

export interface FiltroDeModelo {
  desde: string;
  hasta: string;
  /** Quien lee con `SU_CAJA`: solo ve las cajas que abrió o cerró. */
  lector?: string;
  /** El filtro `personaId`: solo las cajas que abrió esa persona. */
  persona?: string;
  metodo?: MetodoPago;
}

export function cajasVisibles(a: SembradoDeAcademia, f: FiltroDeModelo): CajaModelo[] {
  return Object.values(a.cajas).filter(
    (caja) =>
      caja.fecha >= f.desde &&
      caja.fecha <= f.hasta &&
      (f.lector === undefined || caja.abiertaPor === f.lector || caja.cerradaPor === f.lector) &&
      (f.persona === undefined || caja.abiertaPor === f.persona),
  );
}

export function movimientosVisibles(a: SembradoDeAcademia, f: FiltroDeModelo): MovimientoModelo[] {
  const ids = new Set(cajasVisibles(a, f).map((caja) => caja.id));
  return a.movimientos.filter((m) => ids.has(m.cajaId) && (f.metodo === undefined || m.metodo === f.metodo));
}

export interface MontosDeModelo {
  efectivo: string;
  yape: string;
  transferencia: string;
  total: string;
  cantidad: number;
}

export function montosDe(movimientos: readonly MovimientoModelo[]): MontosDeModelo {
  const por: Record<MetodoPago, bigint> = { EFECTIVO: 0n, YAPE: 0n, TRANSFERENCIA: 0n };
  for (const m of movimientos) por[m.metodo] += centimos(m.monto);
  return {
    efectivo: montoTexto(por.EFECTIVO),
    yape: montoTexto(por.YAPE),
    transferencia: montoTexto(por.TRANSFERENCIA),
    total: montoTexto(por.EFECTIVO + por.YAPE + por.TRANSFERENCIA),
    cantidad: movimientos.length,
  };
}

export const ingresosDe = (movimientos: readonly MovimientoModelo[]): MovimientoModelo[] =>
  movimientos.filter((m) => m.tipo === 'INGRESO');
export const egresosDe = (movimientos: readonly MovimientoModelo[]): MovimientoModelo[] =>
  movimientos.filter((m) => m.tipo === 'EGRESO');

export const sumarTextos = (...montos: string[]): string => montoTexto(montos.reduce((s, m) => s + centimos(m), 0n));

/** Los días `AAAA-MM-DD` de `desde` a `hasta`, los dos incluidos. */
export function diasDe(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += 86_400_000)
    dias.push(new Date(t).toISOString().slice(0, 10));
  return dias;
}

/** La hora `HH:MM` de Lima de un instante. */
export const horaDeLima = (instante: Date): string =>
  new Date(instante.getTime() - 5 * 3_600_000).toISOString().slice(11, 16);

/** Los cobros (ingresos) del modelo en el orden de R2: fecha de la caja, hora y número de movimiento. */
export function cobrosOrdenados(movimientos: readonly MovimientoModelo[]): MovimientoModelo[] {
  return [...ingresosDe(movimientos)].sort(
    (x, y) => x.fecha.localeCompare(y.fecha) || x.instante.getTime() - y.instante.getTime() || x.numero - y.numero,
  );
}

/** El esperado en efectivo de una caja (inicial + ingresos en efectivo − egresos) y el total por método, a partir de sus movimientos. */
export function montosDeCaja(caja: CajaModelo, movimientos: readonly MovimientoModelo[]) {
  const propios = movimientos.filter((m) => m.cajaId === caja.id);
  const ingresos = montosDe(ingresosDe(propios));
  const egresos = montosDe(egresosDe(propios));
  return {
    ingresos,
    egresos: egresos.total,
    esperado: {
      efectivo: sumarTextos(caja.montoInicial, ingresos.efectivo, `-${egresos.total}`),
      yape: ingresos.yape,
      transferencia: ingresos.transferencia,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El Excel leído en memoria
// ---------------------------------------------------------------------------------------------------------------------

export const FORMATO_DE_SOLES = '"S/ "#,##0.00';
export const FORMATO_DE_FECHA = 'dd/mm/yyyy';

export interface CeldaLeida {
  valor: ExcelJS.CellValue;
  formato: string | undefined;
  tipo: ExcelJS.ValueType;
}

export interface FilaLeida {
  numero: number;
  celdas: CeldaLeida[];
}

/** El libro de un archivo `.xlsx` leído en memoria (solo las pruebas leen un `.xlsx`: el sistema solo los escribe, DT-5 b). */
export async function leerExcel(archivo: Buffer): Promise<ExcelJS.Workbook> {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(archivo as unknown as Parameters<typeof libro.xlsx.load>[0]);
  return libro;
}

export function filasDe(hoja: ExcelJS.Worksheet): FilaLeida[] {
  const filas: FilaLeida[] = [];
  hoja.eachRow({ includeEmpty: false }, (fila, numero) => {
    const celdas: CeldaLeida[] = [];
    fila.eachCell({ includeEmpty: false }, (celda) => {
      celdas.push({ valor: celda.value, formato: celda.numFmt, tipo: celda.type });
    });
    filas.push({ numero, celdas });
  });
  return filas;
}

export const esMonto = (celda: CeldaLeida): boolean =>
  typeof celda.valor === 'number' && celda.formato === FORMATO_DE_SOLES;
export const esFecha = (celda: CeldaLeida): boolean => celda.valor instanceof Date;
export const montosDeLaFila = (fila: FilaLeida): number[] => fila.celdas.filter(esMonto).map((c) => c.valor as number);
export const fechasDeLaFila = (fila: FilaLeida): string[] =>
  fila.celdas.filter(esFecha).map((c) => (c.valor as Date).toISOString().slice(0, 10));
export const textoDeLaFila = (fila: FilaLeida): string =>
  fila.celdas.map((c) => String(textoDeCelda(c.valor))).join(' | ');
export const esFilaDeTotal = (fila: FilaLeida): boolean =>
  fila.celdas.some((c) => typeof c.valor === 'string' && /^\s*total\s*$/i.test(c.valor));

export function textoDeCelda(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
}

/** Todos los valores de todas las celdas de todas las hojas, como texto (para buscar huellas). */
export function textoDelLibro(libro: ExcelJS.Workbook): string {
  const partes: string[] = [];
  for (const hoja of libro.worksheets) for (const fila of filasDe(hoja)) partes.push(textoDeLaFila(fila));
  return partes.join('\n');
}

export const hojaDe = (libro: ExcelJS.Workbook, nombre: string): ExcelJS.Worksheet => {
  const hoja = libro.getWorksheet(nombre);
  if (!hoja)
    throw new Error(`El libro no tiene la hoja «${nombre}»; tiene: ${libro.worksheets.map((h) => h.name).join(', ')}.`);
  return hoja;
};

/** Las filas de datos de una hoja de lista: las que tienen al menos un monto, sin la fila «Total». */
export const filasDeDatos = (hoja: ExcelJS.Worksheet, minimoDeMontos = 1): FilaLeida[] =>
  filasDe(hoja).filter((fila) => montosDeLaFila(fila).length >= minimoDeMontos && !esFilaDeTotal(fila));

export const filaDeTotal = (hoja: ExcelJS.Worksheet): FilaLeida | undefined => filasDe(hoja).find(esFilaDeTotal);

/** Dos listas de números iguales sin importar el orden (las columnas de montos del Excel no tienen un orden fijado). */
export const ordenados = (numeros: readonly number[]): number[] => [...numeros].sort((x, y) => x - y);

/** Cada número de `esperados` aparece en `disponibles` (con su multiplicidad). */
export function contieneNumeros(disponibles: readonly number[], esperados: readonly number[]): { falta: number[] } {
  const restantes = [...disponibles];
  const falta: number[] = [];
  for (const numero of esperados) {
    const i = restantes.indexOf(numero);
    if (i === -1) falta.push(numero);
    else restantes.splice(i, 1);
  }
  return { falta };
}

export const numeroDe = (texto: unknown): number => Number(String(texto));

// ---------------------------------------------------------------------------------------------------------------------
// Archivos en el directorio temporal (criterio 36)
// ---------------------------------------------------------------------------------------------------------------------

/** Los archivos del directorio temporal del sistema (hasta dos niveles de profundidad), sin los almacenes de las pruebas, con su tamaño. */
export function archivosEnElDirectorioTemporal(): Map<string, number> {
  const raiz = os.tmpdir();
  const archivos = new Map<string, number>();
  const recorrer = (carpeta: string, nivel: number) => {
    let entradas: fs.Dirent[];
    try {
      entradas = fs.readdirSync(carpeta, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entrada of entradas) {
      if (entrada.name.startsWith('aqua-almacen-')) continue;
      const completa = path.join(carpeta, entrada.name);
      if (entrada.isDirectory()) {
        if (nivel < 2) recorrer(completa, nivel + 1);
      } else {
        try {
          archivos.set(completa, fs.statSync(completa).size);
        } catch {
          // El archivo desapareció mientras se listaba.
        }
      }
    }
  };
  recorrer(raiz, 0);
  return archivos;
}

/** Los archivos nuevos del directorio temporal que parecen un Excel o un PDF (por su nombre o por sus primeros bytes). */
export function archivosDeReporteNuevos(antes: ReadonlyMap<string, number>): string[] {
  const nuevos: string[] = [];
  for (const [archivo] of archivosEnElDirectorioTemporal()) {
    if (antes.has(archivo)) continue;
    let cabecera = '';
    try {
      const descriptor = fs.openSync(archivo, 'r');
      const bytes = Buffer.alloc(8);
      fs.readSync(descriptor, bytes, 0, 8, 0);
      fs.closeSync(descriptor);
      cabecera = bytes.toString('latin1');
    } catch {
      // Un archivo que ya no se puede abrir no es uno de los nuestros.
    }
    if (/\.(xlsx|xls|pdf|zip|tmp|csv)$/i.test(archivo) || cabecera.startsWith('PK') || cabecera.startsWith('%PDF'))
      nuevos.push(archivo);
  }
  return nuevos;
}

/** Un `AlmacenArchivos` que anota cada método llamado y falla: ningún reporte debe usarlo (criterio 36). */
export function almacenQueNoSeUsa(): { almacen: object; llamadas: string[] } {
  const llamadas: string[] = [];
  const falla = (metodo: string) => () => {
    llamadas.push(metodo);
    return Promise.reject(new Error(`Los reportes no deben usar el almacén de archivos (${metodo}).`));
  };
  return { almacen: { guardar: falla('guardar'), leer: falla('leer'), borrar: falla('borrar') }, llamadas };
}
