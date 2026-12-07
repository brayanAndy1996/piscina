// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import type { Decimal } from '../../src/infraestructura/prisma';
import { leerAuditoriaDeAcademia } from './datos';
import {
  type AppCaja,
  type CajaDePrueba,
  cookiesDeCaja,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  instantaneaDeCaja,
  leerCajas,
  leerCierres,
  leerMovimientos,
  type IngresoEnCajaPrueba,
  type MovimientoRegistradoPrueba,
  type Objeto,
  centimos,
  montoTexto,
  totalesDeCaja,
} from './caja';
import { ejecutar, type TransaccionAcademiaPrueba } from './modulos';
import {
  crearEntrenadorDePrueba,
  exigirTablaDePagosEntrenadores,
  filaDePagoDesdeCaja,
  leerPagosEntrenadores,
  pasoDeInsertarPago,
} from './pagos-entrenadores';
import { AHORA_PRUEBAS, cookieDeUsuario, rutasRegistradas, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 019 (pagos a entrenadores) para la idempotencia, la concurrencia con la caja, las
 * interfaces de la caja, la anulación y «Mis pagos» (criterios 14 a 16, 18, 20 y 21; tareas T7 a T10). Solo usan SQL, HTTP y los contratos
 * públicos de `spec.md`: nada importa la implementación; las funciones de la caja que aún no existen se cargan con importación dinámica y,
 * si faltan, la prueba falla con un mensaje claro de «falta la funcionalidad».
 *
 * Las rutas son las del «Contrato» de la spec: `GET` y `POST /api/pagos-entrenadores`, `POST /api/pagos-entrenadores/{id}/anulacion` y
 * `GET /api/mis-pagos`. Los montos viajan como texto con dos decimales.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Constantes del contrato
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_PAGOS_ENTRENADORES = '/api/pagos-entrenadores';
export const RUTA_MIS_PAGOS = '/api/mis-pagos';
export const rutaAnulacion = (id: string): string => `${RUTA_PAGOS_ENTRENADORES}/${id}/anulacion`;

export const ACCION_PAGO_REGISTRADO = 'PAGO_ENTRENADOR_REGISTRADO';
export const ACCION_PAGO_ANULADO = 'PAGO_ENTRENADOR_ANULADO';
export const ACCION_CAJA_EGRESO_DE_PAGO = 'CAJA_EGRESO_REGISTRADO';

/** El periodo y la fecha de pago de los cuerpos de prueba: «hoy» de las pruebas es el 11/11/2026 en Lima, así que M es `2026-11`. */
export const PERIODO_DE_PRUEBA = '2026-11';
export const FECHA_DE_PAGO_EXTERNO = '2026-11-10';

// ---------------------------------------------------------------------------------------------------------------------
// Rutas registradas (si faltan, la prueba falla con un mensaje claro: una ruta inexistente no puede hacer pasar una prueba)
// ---------------------------------------------------------------------------------------------------------------------

const RUTAS_DE_LA_019: readonly RegExp[] = [
  /^GET \/api\/pagos-entrenadores$/,
  /^POST \/api\/pagos-entrenadores$/,
  /^POST \/api\/pagos-entrenadores\/:\w+\/anulacion$/,
  /^GET \/api\/mis-pagos$/,
];

/** Falla con un mensaje claro si las cuatro rutas de la 019 no están registradas (la funcionalidad no existe todavía). */
export function exigirRutasDe019(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_019) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 019: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario: el de la caja (A y B) más dos entrenadores de A
// ---------------------------------------------------------------------------------------------------------------------

export type Cookies019 = ReturnType<typeof cookiesDeCaja> & { e1: string; e2: string };

export interface Escenario019 {
  e: EscenarioCaja;
  /** «Mario Castro Vega», activo, de A. */
  e1: UsuarioDePrueba;
  /** «Luis Paredes Ruiz», activo, de A. */
  e2: UsuarioDePrueba;
  cookies: Cookies019;
}

/** Las cookies de sesión de todos los usuarios del escenario, firmadas para el instante `ahora` (el de `RELOJ` en la prueba). */
export function cookiesDe019(
  e: EscenarioCaja,
  e1: UsuarioDePrueba,
  e2: UsuarioDePrueba,
  ahora: Date = AHORA_PRUEBAS,
): Cookies019 {
  return { ...cookiesDeCaja(e, ahora), e1: cookieDeUsuario(e1, ahora), e2: cookieDeUsuario(e2, ahora) };
}

/**
 * Exige las rutas y la migración de la 019, fija el reloj en `AHORA_PRUEBAS` (10:00 del 11/11/2026 en Lima), vacía la base y crea el
 * escenario de la caja (academias A y B, con un administrador y una secretaria más en A) y dos entrenadores de A.
 */
export async function prepararEscenario019(ctx: AppCaja): Promise<Escenario019> {
  exigirRutasDe019(ctx.app);
  await exigirTablaDePagosEntrenadores();
  ctx.reloj.fijar(AHORA_PRUEBAS);
  const e = await crearEscenarioDeCaja();
  const e1 = await crearEntrenadorDePrueba(e.A.id);
  const e2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Luis', apellidos: 'Paredes Ruiz' });
  return { e, e1, e2, cookies: cookiesDe019(e, e1, e2) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos de las peticiones
// ---------------------------------------------------------------------------------------------------------------------

/** Un cuerpo válido de pago externo de S/ 1200.00 del periodo `2026-11`, con una clave nueva. */
export const cuerpoExterno = (entrenadorId: string, sobre: Objeto = {}): Objeto => ({
  claveIdempotencia: randomUUID(),
  entrenadorId,
  periodo: PERIODO_DE_PRUEBA,
  monto: '1200.00',
  concepto: 'Sueldo de noviembre',
  origen: 'EXTERNO',
  fechaPago: FECHA_DE_PAGO_EXTERNO,
  ...sobre,
});

/** Un cuerpo válido de pago desde caja de S/ 300.00 del periodo `2026-11` (sin `fechaPago`: la pone la caja), con una clave nueva. */
export const cuerpoDesdeCaja = (entrenadorId: string, sobre: Objeto = {}): Objeto => ({
  claveIdempotencia: randomUUID(),
  entrenadorId,
  periodo: PERIODO_DE_PRUEBA,
  monto: '300.00',
  concepto: 'Sueldo de noviembre',
  origen: 'DESDE_CAJA',
  ...sobre,
});

// ---------------------------------------------------------------------------------------------------------------------
// Formas de las respuestas
// ---------------------------------------------------------------------------------------------------------------------

export interface PersonaApi {
  id: string;
  nombres: string;
  apellidos: string;
}

/** `pagoEntrenadorSchema` (spec, «Contrato»). `anuladoPor` no está fijado como id o como persona: `idDeAnulador` lee las dos formas. */
export interface PagoEntrenadorApi {
  id: string;
  entrenador: { id: string; nombres: string; apellidos: string; activo: boolean };
  /** `AAAA-MM`. */
  periodo: string;
  monto: string;
  /** `AAAA-MM-DD`. */
  fechaPago: string;
  concepto: string;
  origen: 'DESDE_CAJA' | 'EXTERNO';
  estado: 'CANCELADO' | 'ANULADO';
  movimientoCaja: { cajaId: string; fecha: string; numero: number } | null;
  registradoPor: PersonaApi;
  registradoEn: string;
  anulacion: { anuladoPor: unknown; anuladoEn: string; motivo: string } | null;
}

/** `miPagoSchema`. */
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

/** Los `pagos` de una respuesta `{ pagos }` de «Mis pagos» (falla con el cuerpo recibido si no viene). */
export function misPagosDe(respuesta: { status: number; body: Objeto | null }): MiPagoApi[] {
  const pagos = respuesta.body?.['pagos'];
  expect(
    Array.isArray(pagos),
    `la respuesta (HTTP ${respuesta.status}) no trae "pagos": ${JSON.stringify(respuesta.body)}`,
  ).toBe(true);
  return pagos as MiPagoApi[];
}

/** El id de quien anuló, venga como texto o como una persona `{ id, … }`. */
export function idDeAnulador(valor: unknown): string | undefined {
  if (typeof valor === 'string') return valor;
  const id = (valor as { id?: unknown } | null)?.id;
  return typeof id === 'string' ? id : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Instantáneas y coherencia
// ---------------------------------------------------------------------------------------------------------------------

/** Todo lo que cambiaría una operación rechazada o repetida: la caja (cajas, movimientos y cierres), los pagos a entrenadores y la auditoría. */
export async function instantaneaDe019(academiaId: string): Promise<string> {
  return JSON.stringify({
    caja: await instantaneaDeCaja(academiaId),
    pagos: await leerPagosEntrenadores(academiaId),
    auditoria: await leerAuditoriaDeAcademia(academiaId),
  });
}

/**
 * Lo que debe cumplirse al terminar cualquier carrera con la caja (criterio 15 e), con lo que hay confirmado en la base: cada pago desde caja
 * tiene su movimiento `PAGO_ENTRENADOR` y cada movimiento `PAGO_ENTRENADOR` tiene su pago; un pago externo no tiene movimiento; una caja
 * `CERRADA` tiene un cierre vigente, ningún movimiento con `numero` mayor que su `movimientos_hasta` y el esperado guardado es la suma de los
 * movimientos hasta `movimientos_hasta`; una caja `ABIERTA` no tiene cierre vigente.
 */
export async function comprobarCoherenciaDeCaja019(academiaId: string, contexto: string): Promise<void> {
  const pagos = await leerPagosEntrenadores(academiaId);
  const movimientos = await leerMovimientos(academiaId);
  const cajas = await leerCajas(academiaId);
  const cierres = await leerCierres(academiaId);

  for (const pago of pagos) {
    if (pago.origen === 'DESDE_CAJA') {
      const movimiento = movimientos.find((m) => m.id === pago.movimiento_caja_id);
      expect(movimiento, `${contexto}: el pago desde caja ${pago.id} no tiene su movimiento`).toBeTruthy();
      expect(movimiento?.concepto, contexto).toBe('PAGO_ENTRENADOR');
    } else {
      expect(pago.movimiento_caja_id, `${contexto}: un pago externo no tiene movimiento`).toBeNull();
    }
  }
  for (const movimiento of movimientos.filter((m) => m.concepto === 'PAGO_ENTRENADOR')) {
    expect(
      pagos.some((pago) => pago.movimiento_caja_id === movimiento.id),
      `${contexto}: el movimiento PAGO_ENTRENADOR ${movimiento.id} no tiene su pago`,
    ).toBe(true);
  }
  for (const caja of cajas) {
    const vigentes = cierres.filter((c) => c.caja_id === caja.id && c.reabierto_en === null);
    if (caja.estado === 'ABIERTA') {
      expect(vigentes, `${contexto}: una caja ABIERTA no tiene cierre vigente`).toHaveLength(0);
      continue;
    }
    expect(vigentes, `${contexto}: una caja CERRADA tiene un cierre vigente`).toHaveLength(1);
    const vigente = vigentes[0];
    if (!vigente) continue;
    const delaCaja = movimientos.filter((m) => m.caja_id === caja.id);
    expect(
      delaCaja.filter((m) => m.numero > vigente.movimientos_hasta),
      `${contexto}: ningún movimiento con numero mayor que movimientos_hasta en una caja CERRADA`,
    ).toEqual([]);
    const totales = await totalesDeCaja(academiaId, caja.id, vigente.movimientos_hasta);
    expect(
      vigente.esperado_efectivo,
      `${contexto}: el esperado guardado es la suma de los movimientos hasta movimientos_hasta`,
    ).toBe(
      montoTexto(
        centimos(vigente.monto_inicial) + centimos(totales.ingresosEfectivo) - centimos(totales.egresosEfectivo),
      ),
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Interfaz de la caja de la 019 (criterio 16): se carga con importación dinámica
// ---------------------------------------------------------------------------------------------------------------------

/** Lo que `registrarEgresoEnCaja` recibe desde la 019 (contrato: `EgresoEnCaja`, con `concepto` opcional). `concepto` es texto para poder probar valores inválidos. */
export interface EgresoEnCaja019 {
  cajaId: string;
  claveIdempotencia: string;
  descripcion: string;
  monto: Decimal;
  comprobante: string | null;
  usuarioId: string;
  ip: string | null;
  concepto?: unknown;
}

export interface ModuloCaja019 {
  registrarIngresoEnCaja(
    tx: TransaccionAcademiaPrueba,
    ingreso: IngresoEnCajaPrueba,
    ahora: Date,
  ): Promise<MovimientoRegistradoPrueba>;
  registrarEgresoEnCaja(
    tx: TransaccionAcademiaPrueba,
    egreso: EgresoEnCaja019,
    ahora: Date,
  ): Promise<MovimientoRegistradoPrueba>;
  registrarEgresoEnCajaAbierta(
    tx: TransaccionAcademiaPrueba,
    egreso: Omit<EgresoEnCaja019, 'cajaId'>,
    ahora: Date,
  ): Promise<MovimientoRegistradoPrueba>;
}

const RAIZ_SRC = path.resolve(__dirname, '..', '..', 'src');

/**
 * `backend/src/modulos/caja/index.ts` con `registrarEgresoEnCajaAbierta` (criterio 16 b), reexportada. Si falta algo, falla con un mensaje claro
 * de «falta la funcionalidad de la 019».
 */
export async function cargarModuloCaja019(): Promise<ModuloCaja019> {
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RAIZ_SRC, 'modulos', 'caja', 'index.ts')).href
    )) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 019: no se pudo cargar "backend/src/modulos/caja/index.ts" (${motivo}).`,
      {
        cause: error,
      },
    );
  }
  for (const nombre of ['registrarIngresoEnCaja', 'registrarEgresoEnCaja', 'registrarEgresoEnCajaAbierta']) {
    if (typeof modulo[nombre] !== 'function') {
      throw new Error(`Falta la funcionalidad de la 019: "backend/src/modulos/caja/index.ts" no exporta ${nombre}.`);
    }
  }
  return modulo as unknown as ModuloCaja019;
}

/**
 * Inserta, dentro de la transacción de quien llama, el pago desde caja que apunta al egreso `PAGO_ENTRENADOR` recién registrado (la base exige
 * el pago al confirmar, criterio 3 b). El pago usa la clave del egreso como id (DT-6), `registrado_en` el del movimiento y, como `fecha_pago`,
 * la fecha de la caja.
 */
export async function insertarPagoDelEgreso(
  tx: TransaccionAcademiaPrueba,
  datos: {
    entrenadorId: string;
    registradoPor: string;
    movimiento: MovimientoRegistradoPrueba;
    claveDelEgreso: string;
    caja: Pick<CajaDePrueba, 'fecha'>;
    monto: string;
  },
): Promise<void> {
  const fila = filaDePagoDesdeCaja(datos.entrenadorId, datos.registradoPor, datos.movimiento.id, {
    id: datos.claveDelEgreso,
    monto: datos.monto,
    fecha_pago: datos.caja.fecha,
    registrado_en: datos.movimiento.registradoEn,
    actualizado_en: datos.movimiento.registradoEn,
  });
  const paso = pasoDeInsertarPago(tx.academiaId, fila);
  await ejecutar(tx.cliente, paso.sql, ...(paso.valores ?? []));
}
