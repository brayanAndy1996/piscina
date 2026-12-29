// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 18): el cierre del resumen y los totales del día suman Yape, transferencia, la diferencia total, quién recibió y las cajas que no cuadran;
// `sembrarCajaDelDia` puede declarar el Yape, la transferencia y quién recibió.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import {
  type CajaDePrueba,
  cerrarCajaDePrueba,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearIngresoDePrueba,
  enLima,
  HOY,
  type MetodoPago,
  type Objeto,
  type PersonaCajaApi,
} from './caja';
import { rutasRegistradas, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 030b, Resumen del día (spec 030-caja-por-turnos, criterios 34 a 36, D-39 punto 4): la dirección del resumen, las formas de su respuesta, el
 * sembrador de una caja del día con sus movimientos y su cierre, y la comprobación de que la ruta existe y está declarada antes de `GET /api/cajas/{id}`. Se suman a `caja.ts` y
 * `caja-turnos.ts` sin cambiar su contrato. Solo usan SQL, HTTP y los contratos públicos: lo que todavía no existe falla con un mensaje claro de "falta la funcionalidad de la 030b".
 */

/** `GET /api/cajas/resumen-del-dia`. */
export const RUTA_RESUMEN_DEL_DIA = '/api/cajas/resumen-del-dia';

/** `/api/cajas/resumen-del-dia?fecha=…` (sin `fecha` si no se pasa). */
export const rutaResumen = (fecha?: string): string =>
  fecha === undefined ? RUTA_RESUMEN_DEL_DIA : `${RUTA_RESUMEN_DEL_DIA}?fecha=${encodeURIComponent(fecha)}`;

/**
 * Falla con un mensaje claro si la ruta del resumen no está registrada o si está declarada después de `GET /api/cajas/:id` (Express resolvería "resumen-del-dia" como un id y el resumen
 * respondería 404). Evita que una prueba pase por casualidad con una ruta que no existe.
 */
export function exigirRutaDeResumenDelDia(app: NestExpressApplication): void {
  const gets = rutasRegistradas(app)
    .map(([metodo, ruta]) => `${metodo} ${ruta}`)
    .filter((ruta) => ruta.startsWith('GET '));
  const delResumen = gets.findIndex((ruta) => ruta === 'GET /api/cajas/resumen-del-dia');
  if (delResumen === -1) {
    throw new Error(
      'Falta la funcionalidad de la 030b: ninguna ruta registrada coincide con GET /api/cajas/resumen-del-dia.',
    );
  }
  const deDetalle = gets.findIndex((ruta) => /^GET \/api\/cajas\/:\w+$/.test(ruta));
  if (deDetalle !== -1 && delResumen > deDetalle) {
    throw new Error(
      'GET /api/cajas/resumen-del-dia está declarada después de GET /api/cajas/:id (debe ir antes: criterio 34).',
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Formas de la respuesta (criterio 34)
// ---------------------------------------------------------------------------------------------------------------------

export interface MontosPorMetodoApi {
  efectivo: string;
  yape: string;
  transferencia: string;
}

export interface CierreDelDiaApi {
  numero: number;
  montoDeclarado: string;
  diferencia: string;
  resultado: 'CUADRA' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO';
  declaradoYape: string;
  declaradoTransferencia: string;
  diferenciaYape: string;
  diferenciaTransferencia: string;
  diferenciaTotal: string;
  recibidoPor: string;
  tardio: boolean;
  cerradoPor: PersonaCajaApi;
  cerradoEn: string;
}

export interface CajaDelDiaApi {
  id: string;
  estado: 'ABIERTA' | 'CERRADA';
  deOtroDia: boolean;
  abiertaPor: PersonaCajaApi;
  abiertaEn: string;
  montoInicial: string;
  ingresos: MontosPorMetodoApi;
  egresos: { efectivo: string };
  esperado: MontosPorMetodoApi;
  cierre: CierreDelDiaApi | null;
}

export interface TotalesDelDiaApi {
  montoInicial: string;
  ingresos: MontosPorMetodoApi;
  egresos: { efectivo: string };
  esperado: MontosPorMetodoApi;
  declarado: string;
  diferencia: string;
  declaradoYape: string;
  declaradoTransferencia: string;
  diferenciaYape: string;
  diferenciaTransferencia: string;
  diferenciaTotal: string;
  cajasConDiferencia: number;
  cajasAbiertas: number;
  cajasCerradas: number;
}

export interface ResumenDelDiaApi {
  fecha: string;
  cajas: CajaDelDiaApi[];
  totales: TotalesDelDiaApi;
}

/** El cuerpo `{ fecha, cajas, totales }` de una respuesta 200 (falla con lo recibido si no viene así). */
export function resumenDe(respuesta: { status: number; texto: string; body: Objeto | null }): ResumenDelDiaApi {
  expect(respuesta.status, respuesta.texto).toBe(200);
  expect(Array.isArray(respuesta.body?.['cajas']), `la respuesta no trae "cajas": ${respuesta.texto}`).toBe(true);
  return respuesta.body as unknown as ResumenDelDiaApi;
}

/** Los ids de las cajas del resumen, en el orden recibido. */
export const idsDeResumen = (respuesta: { status: number; texto: string; body: Objeto | null }): string[] =>
  resumenDe(respuesta).cajas.map((caja) => caja.id);

/** La persona de la API (sin DNI) de un usuario de prueba. */
export const personaDe = (usuario: UsuarioDePrueba): PersonaCajaApi => ({
  id: usuario.id,
  nombres: usuario.nombres,
  apellidos: usuario.apellidos,
});

/** Los totales de un día sin cajas: todo en cero. */
export const TOTALES_VACIOS: TotalesDelDiaApi = {
  montoInicial: '0.00',
  ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
  egresos: { efectivo: '0.00' },
  esperado: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
  declarado: '0.00',
  diferencia: '0.00',
  declaradoYape: '0.00',
  declaradoTransferencia: '0.00',
  diferenciaYape: '0.00',
  diferenciaTransferencia: '0.00',
  diferenciaTotal: '0.00',
  cajasConDiferencia: 0,
  cajasAbiertas: 0,
  cajasCerradas: 0,
};

// ---------------------------------------------------------------------------------------------------------------------
// Cajas sembradas
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeCajaDelDia {
  /** La fecha de la caja (por defecto, hoy de las pruebas). */
  fecha?: string;
  /** La hora de apertura en Lima, `HH:MM` (por defecto, 09:00). Los movimientos se registran uno por minuto después de la apertura. */
  abiertaA?: string;
  montoInicial?: string;
  /** Los cobros de la caja (necesitan `alumnoId`). */
  ingresos?: { monto: string; metodo?: MetodoPago }[];
  alumnoId?: string;
  /** Los egresos de la caja, en efectivo. */
  egresos?: readonly string[];
  /** Si se indica, la caja se cierra: quién, qué declara por cada método (por defecto, el esperado) y quién recibió, cuándo (por defecto, 30 minutos después de abrir) y si es tardío. */
  cierre?: {
    por: string;
    montoDeclarado?: string;
    declaradoYape?: string;
    declaradoTransferencia?: string;
    recibidoPor?: string;
    cerradoEn?: Date;
    tardio?: boolean;
  };
}

/**
 * Una caja de la academia abierta por `abiertaPor` con sus movimientos (todos registrados por esa persona: la base lo exige) y, si se pide, su cierre. Se crea como dueño de las
 * tablas. Devuelve la caja con su instante de apertura.
 */
export async function sembrarCajaDelDia(
  academiaId: string,
  abiertaPor: string,
  opciones: OpcionesDeCajaDelDia = {},
): Promise<CajaDePrueba> {
  const fecha = opciones.fecha ?? HOY;
  const apertura = enLima(fecha, opciones.abiertaA ?? '09:00');
  const caja = await crearCajaDePrueba(academiaId, abiertaPor, {
    fecha,
    abierta_en: apertura,
    monto_inicial: opciones.montoInicial ?? '100.00',
  });
  let minuto = 0;
  const instante = (): Date => new Date(apertura.getTime() + ++minuto * 60_000);
  for (const ingreso of opciones.ingresos ?? []) {
    if (opciones.alumnoId === undefined) throw new Error('sembrarCajaDelDia: los ingresos necesitan un alumnoId.');
    await crearIngresoDePrueba(academiaId, caja.id, abiertaPor, opciones.alumnoId, {
      monto: ingreso.monto,
      metodo: ingreso.metodo ?? 'EFECTIVO',
      registrado_en: instante(),
    });
  }
  for (const monto of opciones.egresos ?? []) {
    await crearEgresoDePrueba(academiaId, caja.id, abiertaPor, { monto, registrado_en: instante() });
  }
  if (opciones.cierre) {
    await cerrarCajaDePrueba(academiaId, caja.id, opciones.cierre.por, {
      cerradoEn: opciones.cierre.cerradoEn ?? new Date(apertura.getTime() + 30 * 60_000),
      ...(opciones.cierre.montoDeclarado === undefined ? {} : { montoDeclarado: opciones.cierre.montoDeclarado }),
      ...(opciones.cierre.declaradoYape === undefined ? {} : { declaradoYape: opciones.cierre.declaradoYape }),
      ...(opciones.cierre.declaradoTransferencia === undefined
        ? {}
        : { declaradoTransferencia: opciones.cierre.declaradoTransferencia }),
      ...(opciones.cierre.recibidoPor === undefined ? {} : { recibidoPor: opciones.cierre.recibidoPor }),
      ...(opciones.cierre.tardio === undefined ? {} : { tardio: opciones.cierre.tardio }),
    });
  }
  return caja;
}
