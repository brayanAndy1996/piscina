// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import type { RelojFijo } from '../../src/infraestructura/reloj';
import {
  type CajaDePrueba,
  crearAlumnoDeCaja,
  crearIngresoDePrueba,
  crearEscenarioDeCaja,
  cookiesDeCaja,
  enLima,
  type EscenarioCaja,
  instantaneaDeCaja,
  type MetodoPago,
  type MovimientoDePrueba,
  type Objeto,
} from './caja';
import { escucharAplicacion } from './carreras';
import { leerAuditoriaDeAcademia } from './datos';
import { type BaseDatosPrueba, obtenerBaseDatos } from './modulos';
import { crearEntrenadorDePrueba, exigirTablaDePagosEntrenadores, leerPagosEntrenadores } from './pagos-entrenadores';
import { AHORA_PRUEBAS, cookieDeUsuario, crearAppConReloj, rutasRegistradas, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 019 (pagos a entrenadores) para la API: la aplicación con el reloj fijo y un cliente
 * HTTP con cualquier método y cabeceras propias, el escenario (las academias A y B de la caja más los entrenadores E1 y E2 de A y uno de
 * B), los cuerpos válidos y las lecturas de las respuestas. Solo usan SQL, HTTP y los contratos públicos de `spec.md`: no importan nada de la
 * implementación ni de los contratos nuevos de la 019 (los textos y las rutas van como literales, así los tipos compilan antes de que
 * existan). Las comparten las pruebas de los permisos, el registro y la caja (T4 a T6). Las utilidades de las pruebas de otras tareas
 * están en `pagos-entrenadores-api-2.ts`.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Constantes del contrato
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_PAGOS = '/api/pagos-entrenadores';
export const RUTA_MIS_PAGOS = '/api/mis-pagos';
/** `/api/pagos-entrenadores/{id}/anulacion`. */
export const rutaAnulacion = (id: string): string => `${RUTA_PAGOS}/${id}/anulacion`;

export const ACCION_PAGO_REGISTRADO = 'PAGO_ENTRENADOR_REGISTRADO';
export const ACCION_PAGO_ANULADO = 'PAGO_ENTRENADOR_ANULADO';

export const MENSAJE_SIN_CAJA_PARA_PAGAR = 'Abre la caja antes de pagar desde caja';

/** Las claves del `pagoEntrenadorSchema` (spec.md, «Contrato»), ordenadas. */
export const CLAVES_DE_PAGO_ENTRENADOR = [
  'anulacion',
  'concepto',
  'entrenador',
  'estado',
  'fechaPago',
  'id',
  'monto',
  'movimientoCaja',
  'origen',
  'periodo',
  'registradoEn',
  'registradoPor',
];

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación y el cliente HTTP
// ---------------------------------------------------------------------------------------------------------------------

export interface RespuestaPagos {
  status: number;
  /** El cuerpo JSON ya leído (o `null` si no hay o no es un objeto JSON). */
  body: Objeto | null;
  texto: string;
  cacheControl: string | null;
  headers: Headers;
  /** El cuerpo tal como llegó (los bytes de un PDF no se leen como texto). */
  cuerpo: Buffer;
}

export interface ClientePagos {
  get(ruta: string, cookie?: string, cabeceras?: Record<string, string>): Promise<RespuestaPagos>;
  post(ruta: string, cookie: string | undefined, cuerpo?: unknown): Promise<RespuestaPagos>;
  /** Cualquier método, con cuerpo JSON y cabeceras opcionales. */
  enviar(
    metodo: string,
    ruta: string,
    cookie?: string,
    cuerpo?: unknown,
    cabeceras?: Record<string, string>,
  ): Promise<RespuestaPagos>;
  cerrar(): Promise<void>;
}

export interface AppPagos {
  app: NestExpressApplication;
  reloj: RelojFijo;
  http: ClientePagos;
  baseDatos(): Promise<BaseDatosPrueba>;
}

function leerJson(texto: string): Objeto | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null;
  } catch {
    return null;
  }
}

/**
 * La aplicación completa con `RELOJ` fijo, escuchando en un puerto efímero (las peticiones se pueden lanzar sin esperarlas). No reemplaza
 * ningún proveedor: el PDF del cierre lo arma el generador real.
 */
export async function crearAppPagosEntrenadores(ahora: Date = AHORA_PRUEBAS): Promise<AppPagos> {
  const { app, reloj } = await crearAppConReloj(ahora);
  const escuchando = await escucharAplicacion(app);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

  async function enviar(
    metodo: string,
    ruta: string,
    cookie?: string,
    cuerpo?: unknown,
    cabeceras: Record<string, string> = {},
  ): Promise<RespuestaPagos> {
    const headers: Record<string, string> = { ...cabeceras };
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
      cacheControl: respuesta.headers.get('cache-control'),
      headers: respuesta.headers,
      cuerpo: crudo,
    };
  }

  return {
    app,
    reloj,
    baseDatos: () => obtenerBaseDatos(app),
    http: {
      get: (ruta, cookie, cabeceras) => enviar('GET', ruta, cookie, undefined, cabeceras),
      post: (ruta, cookie, cuerpo) => enviar('POST', ruta, cookie, cuerpo),
      enviar,
      cerrar: () => escuchando.cerrar(),
    },
  };
}

/** Las cuatro rutas de la 019 (con `:id` como cualquier nombre de parámetro). */
const RUTAS_DE_LA_019: readonly RegExp[] = [
  /^GET \/api\/pagos-entrenadores$/,
  /^POST \/api\/pagos-entrenadores$/,
  /^POST \/api\/pagos-entrenadores\/:\w+\/anulacion$/,
  /^GET \/api\/mis-pagos$/,
];

/**
 * Falla con un mensaje claro si las cuatro rutas de la 019 no están registradas (la funcionalidad no existe todavía). Evita que una prueba
 * pase por casualidad con una ruta inexistente (un 404, o el 401 que ya da el guardia global de la 002).
 */
export function exigirRutasDePagosEntrenadores(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_019) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 019: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface EscenarioPagosEntrenadores extends EscenarioCaja {
  /** El entrenador E1 de A: «Mario» «Castro Vega», activo. */
  e1: UsuarioDePrueba;
  /** El entrenador E2 de A: «Lucía» «Paredes Soto», activo. */
  e2: UsuarioDePrueba;
  /** Un entrenador de B: «Raúl» «Bravo Ríos». */
  entrenadorB: UsuarioDePrueba;
}

/**
 * Vacía la base y crea A y B con sus usuarios (`crearEscenarioDeCaja`) más los entrenadores E1 y E2 de A y uno de B. Falla con un mensaje
 * claro si la migración de la 019 no está aplicada.
 */
export async function crearEscenarioDePagosEntrenadores(): Promise<EscenarioPagosEntrenadores> {
  await exigirTablaDePagosEntrenadores();
  const e = await crearEscenarioDeCaja();
  return {
    ...e,
    e1: await crearEntrenadorDePrueba(e.A.id),
    e2: await crearEntrenadorDePrueba(e.A.id, { nombres: 'Lucía', apellidos: 'Paredes Soto' }),
    entrenadorB: await crearEntrenadorDePrueba(e.B.id, { nombres: 'Raúl', apellidos: 'Bravo Ríos' }),
  };
}

/** Las cookies de sesión del escenario de la caja más las de E1, E2 y el entrenador de B, firmadas para el instante `ahora`. */
export function cookiesDePagos(e: EscenarioPagosEntrenadores, ahora: Date = AHORA_PRUEBAS) {
  return {
    ...cookiesDeCaja(e, ahora),
    e1: cookieDeUsuario(e.e1, ahora),
    e2: cookieDeUsuario(e.e2, ahora),
    entrenadorB: cookieDeUsuario(e.entrenadorB, ahora),
  };
}

/** Todo lo que un pago puede escribir en la academia, como texto: los pagos, las tres tablas de la caja y la auditoría. */
export async function instantaneaDeAcademia(academiaId: string): Promise<string> {
  return JSON.stringify({
    pagos: await leerPagosEntrenadores(academiaId),
    caja: await instantaneaDeCaja(academiaId),
    auditoria: await leerAuditoriaDeAcademia(academiaId),
  });
}

/** La instantánea de A y la de B (una operación rechazada no cambia ninguna de las dos). */
export async function instantaneaDeLasDos(e: EscenarioCaja): Promise<{ a: string; b: string }> {
  return { a: await instantaneaDeAcademia(e.A.id), b: await instantaneaDeAcademia(e.B.id) };
}

/** Un ingreso de caja de un alumno nuevo, por el método dado (efectivo por omisión), registrado a las 09:30 de la fecha de la caja. */
export async function sembrarIngresoEnCaja(
  academiaId: string,
  caja: Pick<CajaDePrueba, 'id' | 'fecha'>,
  registradoPor: string,
  monto: string,
  metodo: MetodoPago = 'EFECTIVO',
): Promise<MovimientoDePrueba> {
  const alumno = await crearAlumnoDeCaja(academiaId);
  return crearIngresoDePrueba(academiaId, caja.id, registradoPor, alumno.id, {
    monto,
    metodo,
    registrado_en: enLima(caja.fecha, '09:30'),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y peticiones
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Un cuerpo válido del pago externo de S/ 1200.00 del periodo 2026-11 con una clave nueva (pagado el 10/11/2026, un día antes de `HOY`).
 * `sobre` pisa cualquier campo; un campo con `undefined` no viaja.
 */
export const cuerpoPagoExterno = (entrenadorId: string, sobre: Objeto = {}): Objeto => ({
  claveIdempotencia: randomUUID(),
  entrenadorId,
  periodo: '2026-11',
  monto: '1200.00',
  concepto: 'Sueldo de noviembre',
  origen: 'EXTERNO',
  fechaPago: '2026-11-10',
  ...sobre,
});

/** Un cuerpo válido del pago desde caja de S/ 300.00 del periodo 2026-11 con una clave nueva (sin `fechaPago`: la pone la caja). */
export const cuerpoPagoDesdeCaja = (entrenadorId: string, sobre: Objeto = {}): Objeto => ({
  claveIdempotencia: randomUUID(),
  entrenadorId,
  periodo: '2026-11',
  monto: '300.00',
  concepto: 'Sueldo de noviembre',
  origen: 'DESDE_CAJA',
  ...sobre,
});

/** Una copia del cuerpo sin los campos indicados. */
export function sinCampos(cuerpo: Objeto, ...campos: string[]): Objeto {
  const copia = { ...cuerpo };
  for (const campo of campos) delete copia[campo];
  return copia;
}

/** El motivo de anulación de una prueba. */
export const cuerpoAnulacion = (sobre: Objeto = {}): Objeto => ({ motivo: 'Monto equivocado', ...sobre });

export const registrarPago = (ctx: AppPagos, cookie: string | undefined, cuerpo: unknown) =>
  ctx.http.post(RUTA_PAGOS, cookie, cuerpo);

export const anularPago = (
  ctx: AppPagos,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoAnulacion(),
) => ctx.http.post(rutaAnulacion(id), cookie, cuerpo);

/** `GET /api/pagos-entrenadores{consulta}` (la consulta con su `?`, o vacía). */
export const listarPagos = (ctx: AppPagos, cookie: string | undefined, consulta = '') =>
  ctx.http.get(`${RUTA_PAGOS}${consulta}`, cookie);

/** `GET /api/mis-pagos{consulta}` con cabeceras opcionales. */
export const verMisPagos = (
  ctx: AppPagos,
  cookie: string | undefined,
  consulta = '',
  cabeceras?: Record<string, string>,
) => ctx.http.get(`${RUTA_MIS_PAGOS}${consulta}`, cookie, cabeceras);

// ---------------------------------------------------------------------------------------------------------------------
// Lectura de las respuestas (las formas del contrato)
// ---------------------------------------------------------------------------------------------------------------------

export interface PersonaPagoApi {
  id: string;
  nombres: string;
  apellidos: string;
}

export interface PagoEntrenadorApi {
  id: string;
  entrenador: PersonaPagoApi & { activo: boolean };
  periodo: string;
  monto: string;
  fechaPago: string;
  concepto: string;
  origen: 'DESDE_CAJA' | 'EXTERNO';
  estado: 'CANCELADO' | 'ANULADO';
  movimientoCaja: { cajaId: string; fecha: string; numero: number } | null;
  registradoPor: PersonaPagoApi;
  registradoEn: string;
  anulacion: { anuladoPor: PersonaPagoApi; anuladoEn: string; motivo: string } | null;
}

export interface MiPagoApi {
  id: string;
  periodo: string;
  monto: string;
  fechaPago: string;
  concepto: string;
  estado: 'CANCELADO' | 'ANULADO';
}

/** El `pagoEntrenador` de una respuesta `{ pagoEntrenador }` (falla con el cuerpo recibido si no viene). */
export function pagoDe(respuesta: { status: number; body: Objeto | null }): PagoEntrenadorApi {
  const pago = respuesta.body?.['pagoEntrenador'];
  expect(
    pago,
    `la respuesta (HTTP ${respuesta.status}) no trae "pagoEntrenador": ${JSON.stringify(respuesta.body)}`,
  ).toBeTruthy();
  return pago as PagoEntrenadorApi;
}

/** Los `pagos` de una respuesta `{ pagos }` o `{ desde, hasta, pagos }` (falla con el cuerpo recibido si no vienen). */
export function pagosDe<T = PagoEntrenadorApi>(respuesta: { status: number; body: Objeto | null }): T[] {
  const pagos = respuesta.body?.['pagos'];
  expect(
    Array.isArray(pagos),
    `la respuesta (HTTP ${respuesta.status}) no trae "pagos": ${JSON.stringify(respuesta.body)}`,
  ).toBe(true);
  return pagos as T[];
}

/** El código de error y el estado de una respuesta, para comparar con `toEqual([409, 'CODIGO'])`. */
export function estadoYCodigo(respuesta: { status: number; body: Objeto | null }): [number, string | undefined] {
  const codigo = respuesta.body?.['codigo'];
  return [respuesta.status, typeof codigo === 'string' ? codigo : undefined];
}

/** El mensaje de un error de la API (`mensaje`). */
export function mensajeDe(respuesta: { body: Objeto | null }): string | undefined {
  const mensaje = respuesta.body?.['mensaje'];
  return typeof mensaje === 'string' ? mensaje : undefined;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
