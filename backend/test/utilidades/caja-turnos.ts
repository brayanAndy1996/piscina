// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterios 2 y 17): una caja cerrada sembrada puede declarar el Yape, la transferencia y quién recibió (por defecto, lo que entró).
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type CajaDePrueba,
  type Columnas,
  cargarFuncionalidad006,
  cerrarCajaDePrueba,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearIngresoDePrueba,
  enLima,
  HOY,
  type MovimientoRegistradoPrueba,
  type Objeto,
} from './caja';
import type { EgresoEnCajaPrueba } from './caja';
import { Decimal } from '../../src/infraestructura/prisma';
import type { BaseDatosPrueba, TransaccionAcademiaPrueba } from './modulos';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 030a, Caja de cada persona (spec 030-caja-por-turnos, D-39): el cuerpo y la dirección del ajuste, las
 * cajas cerradas que corrige, la fila de un ajuste para las escrituras directas y la interfaz `registrarEgresoEnCajaAbierta`. Se suman a
 * `caja.ts` sin cambiar su contrato. Solo usan SQL, HTTP y los contratos públicos: lo que todavía no existe se busca con importación dinámica y,
 * si falta, la prueba falla con un mensaje claro de "falta la funcionalidad de la 030a".
 */

// ---------------------------------------------------------------------------------------------------------------------
// Constantes del contrato
// ---------------------------------------------------------------------------------------------------------------------

/** Mensaje de `CAJA_CERRADA` desde la 030 (criterio 22). */
export const MENSAJE_CAJA_CERRADA_030 =
  'La caja está cerrada. Abre una caja nueva para seguir; si hay que corregir algo, el administrador registra un ajuste.';

/** `/api/cajas/{id}/ajustes`. */
export const rutaAjusteDeCaja = (id: string): string => `/api/cajas/${id}/ajustes`;
/** `/api/cajas/{id}/reapertura`: ya no existe (criterios 7 y 24). */
export const rutaReaperturaEliminada = (id: string): string => `/api/cajas/${id}/reapertura`;

/** Un cuerpo válido de `registrarAjusteSchema` (ingreso de S/ 20.00 en la caja `cajaCorregidaId`) con una clave nueva. */
export const cuerpoAjuste = (cajaCorregidaId: string, sobre: Objeto = {}): Objeto => ({
  claveIdempotencia: randomUUID(),
  tipo: 'INGRESO',
  monto: '20.00',
  motivo: 'Faltó registrar un sobre de efectivo',
  cajaCorregidaId,
  ...sobre,
});

/** Falla con un mensaje claro si la ruta de los ajustes todavía no está registrada. */
export function exigirRutaDeAjustes(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.some((ruta) => /^POST \/api\/cajas\/:\w+\/ajustes$/.test(ruta))) {
    throw new Error(
      'Falta la funcionalidad de la 030a: ninguna ruta registrada coincide con POST /api/cajas/:id/ajustes.',
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Cajas sembradas
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeCajaCerrada {
  fecha?: string;
  montoInicial?: string;
  /** Quien la cierra (por defecto, quien la abrió). */
  cerradaPor?: string;
  /** El efectivo que declara al cerrar (por defecto, el esperado). */
  montoDeclarado?: string;
  declaradoYape?: string;
  declaradoTransferencia?: string;
  recibidoPor?: string;
  cerradoEn?: Date;
}

/**
 * Una caja de la academia que abrió `abiertaPor` y ya está cerrada, sin movimientos (el cierre queda con el esperado igual al monto inicial). Por
 * defecto es de ayer a las 09:00, y se cierra a las 18:00 de su fecha: sirve como la caja que un ajuste corrige.
 */
export async function crearCajaCerradaDePrueba(
  academiaId: string,
  abiertaPor: string,
  opciones: OpcionesDeCajaCerrada = {},
): Promise<CajaDePrueba> {
  const fecha = opciones.fecha ?? '2026-11-10';
  const caja = await crearCajaDePrueba(academiaId, abiertaPor, {
    fecha,
    monto_inicial: opciones.montoInicial ?? '100.00',
  });
  await cerrarCajaDePrueba(academiaId, caja.id, opciones.cerradaPor ?? abiertaPor, {
    cerradoEn: opciones.cerradoEn ?? enLima(fecha, '18:00'),
    ...(opciones.montoDeclarado === undefined ? {} : { montoDeclarado: opciones.montoDeclarado }),
    ...(opciones.declaradoYape === undefined ? {} : { declaradoYape: opciones.declaradoYape }),
    ...(opciones.declaradoTransferencia === undefined
      ? {}
      : { declaradoTransferencia: opciones.declaradoTransferencia }),
    ...(opciones.recibidoPor === undefined ? {} : { recibidoPor: opciones.recibidoPor }),
  });
  return caja;
}

export interface OpcionesDeCajaConMovimientos {
  fecha?: string;
  montoInicial?: string;
  /** Los egresos de la caja, en efectivo (por defecto ninguno). */
  egresos?: readonly string[];
  /** Los ingresos de cobro en efectivo (necesitan un alumno), por defecto ninguno. */
  ingresos?: { alumnoId: string; monto: string; metodo?: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA' }[];
}

/** Una caja abierta de `abiertaPor` con los movimientos indicados, todos registrados por esa misma persona (el trigger lo exige). */
export async function crearCajaConMovimientos(
  academiaId: string,
  abiertaPor: string,
  opciones: OpcionesDeCajaConMovimientos = {},
): Promise<CajaDePrueba> {
  const caja = await crearCajaDePrueba(academiaId, abiertaPor, {
    ...(opciones.fecha === undefined ? {} : { fecha: opciones.fecha }),
    monto_inicial: opciones.montoInicial ?? '100.00',
  });
  const fecha = opciones.fecha ?? HOY;
  for (const [i, ingreso] of (opciones.ingresos ?? []).entries()) {
    await crearIngresoDePrueba(academiaId, caja.id, abiertaPor, ingreso.alumnoId, {
      monto: ingreso.monto,
      metodo: ingreso.metodo ?? 'EFECTIVO',
      registrado_en: enLima(fecha, `09:${String(10 + i).padStart(2, '0')}`),
    });
  }
  for (const [i, monto] of (opciones.egresos ?? []).entries()) {
    await crearEgresoDePrueba(academiaId, caja.id, abiertaPor, {
      monto,
      registrado_en: enLima(fecha, `09:${String(30 + i).padStart(2, '0')}`),
    });
  }
  return caja;
}

/**
 * Las columnas de un ajuste válido (criterio 5): ingreso en efectivo de S/ 20.00 con descripción y clave, sin alumno, pago ni comprobante, que corrige
 * la caja `cajaCorregidaId`.
 */
export function filaAjusteValida(
  cajaId: string,
  registradoPor: string,
  cajaCorregidaId: string | null,
  numero: number,
  sobre: Columnas = {},
): Columnas {
  return {
    id: randomUUID(),
    caja_id: cajaId,
    numero,
    tipo: 'INGRESO',
    concepto: 'AJUSTE',
    metodo: 'EFECTIVO',
    monto: '20.00',
    descripcion: 'Faltó registrar un sobre de efectivo',
    comprobante: null,
    alumno_id: null,
    pago_id: null,
    registrado_por: registradoPor,
    registrado_en: enLima(HOY, '09:40'),
    clave_idempotencia: randomUUID(),
    caja_corregida_id: cajaCorregidaId,
    ...sobre,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Interfaces del módulo (desde la 030)
// ---------------------------------------------------------------------------------------------------------------------

export interface ModuloCajaTurnos {
  registrarEgresoEnCajaAbierta(
    tx: TransaccionAcademiaPrueba,
    egreso: Omit<EgresoEnCajaPrueba, 'cajaId'>,
    ahora: Date,
  ): Promise<MovimientoRegistradoPrueba>;
}

/** `backend/src/modulos/caja/index.ts` con `registrarEgresoEnCajaAbierta` (contrato de la 019 y de la 030). */
export function cargarModuloCajaTurnos(): Promise<ModuloCajaTurnos> {
  return cargarFuncionalidad006<ModuloCajaTurnos>('modulos/caja/index.ts', ['registrarEgresoEnCajaAbierta']);
}

// ---------------------------------------------------------------------------------------------------------------------
// Una transacción que imita el pago a un entrenador desde caja (019): actor vigente y `registrarEgresoEnCajaAbierta`
// ---------------------------------------------------------------------------------------------------------------------

export interface PagoDesdeCajaImitado {
  academiaId: string;
  /** Quien paga: su fila se bloquea como lo hace cada operación (`bloquearActorVigente`, primera sentencia) y su caja es la que se usa. */
  actorId: string;
  egreso?: Partial<Omit<EgresoEnCajaPrueba, 'cajaId' | 'usuarioId'>>;
  ahora: Date;
}

export type ResultadoDeEgresoImitado =
  { ok: true; movimiento: MovimientoRegistradoPrueba } | { ok: false; error: unknown };

/** `registrarEgresoEnCajaAbierta` dentro de `conAcademia`, con el actor bloqueado; un error de negocio revierte todo y se devuelve en `{ ok: false, error }`. */
export async function egresoEnCajaAbiertaImitado(
  baseDatos: BaseDatosPrueba,
  opciones: PagoDesdeCajaImitado,
): Promise<ResultadoDeEgresoImitado> {
  const { bloquearActorVigente } = await cargarFuncionalidad006<{
    bloquearActorVigente: (
      tx: TransaccionAcademiaPrueba,
      actor: { id: string; versionToken: number },
      opciones: { registro: { warn(contexto: object, mensaje: string): void }; ip: string | null },
    ) => Promise<unknown>;
  }>('modulos/autenticacion/index.ts', ['bloquearActorVigente']);
  const caja = await cargarModuloCajaTurnos();
  try {
    const movimiento = await baseDatos.conAcademia(opciones.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: opciones.actorId, versionToken: 0 },
        { registro: { warn: () => undefined }, ip: null },
      );
      return caja.registrarEgresoEnCajaAbierta(
        tx,
        {
          claveIdempotencia: randomUUID(),
          descripcion: 'Pago a un entrenador desde caja',
          monto: new Decimal('10.00'),
          comprobante: null,
          ip: null,
          ...opciones.egreso,
          usuarioId: opciones.actorId,
        },
        opciones.ahora,
      );
    });
    return { ok: true, movimiento };
  } catch (error) {
    return { ok: false, error };
  }
}
