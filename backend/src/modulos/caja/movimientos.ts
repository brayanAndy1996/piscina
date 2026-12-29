import {
  CONCEPTOS_COBRO,
  CONCEPTOS_EGRESO,
  METODOS_PAGO,
  registrarAjusteSchema,
  registrarEgresoSchema,
  type ConceptoCobro,
  type ConceptoEgreso,
  type MetodoPago,
  type TipoMovimiento,
} from '@aquagestion/contratos';
import { aTextoMonto, montosIguales } from '../../comun/dinero';
import { fechaDeBase } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { esDeOtroDia } from './dominio/dia';
import {
  cajaCerrada,
  cajaCorregidaNoValida,
  cajaDeOtroDia,
  claveYaUsada,
  efectivoInsuficiente,
  MENSAJE_SIN_CAJA_PARA_PAGAR,
  noEncontrado,
  sinCajaAbierta,
} from './errores';
import { leerResumen } from './lectura';

/**
 * Las escrituras de movimientos de la caja, sin Nest, para que el servicio de la caja y las historias siguientes las usen dentro de su
 * propia transacción (spec 006, "Interfaces del backend"): `registrarIngresoEnCaja` (la 007: cada cobro y cada verificación),
 * `registrarEgresoEnCaja` (la ruta de egresos), `registrarEgresoEnCajaAbierta` (la 019: el pago a un entrenador desde la caja abierta) y
 * `leerCajaAbierta`; más `registrarAjusteEnCaja` (la 030: solo la ruta de ajustes, no se exporta del módulo).
 *
 * Cada persona tiene su propia caja (spec 030, D-39): todo movimiento entra a la caja ABIERTA de `usuarioId` (quien opera) y nunca a la de otra
 * persona; sin caja propia no se cobra ni se paga. La base lo exige también (trigger `movimientos_caja_solo_caja_abierta`).
 *
 * Reglas (regla "Ningún cobro sin la caja abierta" y "Orden de bloqueos con la caja" de `docs/arquitectura.md`):
 * - Corren dentro de la transacción de quien llama, que ya llamó a `bloquearActorVigente` y bloqueó antes sus demás filas: la caja se
 *   bloquea AL FINAL (después de `usuarios`, de las filas del cliente y de las clases). Después de bloquearla solo se insertan filas y
 *   auditoría.
 * - El día es el de America/Lima de `ahora` (`hoyEnLima`), nunca `CURRENT_DATE`.
 * - Los errores de negocio (`ErrorNegocio`) hacen que `conAcademia` revierta la transacción completa de quien llama.
 * - Los montos son `Decimal`; `numero` se asigna con la caja bloqueada.
 */

export type { MetodoPago } from '@aquagestion/contratos';
export type { ConceptoEgreso } from '@aquagestion/contratos';
/** Los conceptos de un ingreso por esta interfaz: los de un cobro (el ajuste entra solo por su ruta, spec 030, criterio 19). */
export type ConceptoIngreso = ConceptoCobro;

export interface IngresoEnCaja {
  readonly concepto: ConceptoIngreso;
  readonly metodo: MetodoPago;
  /** Mayor que 0 y como mucho 100000.00, con hasta dos decimales; si no, `RangeError` sin escribir. */
  readonly monto: Decimal;
  /** El alumno (o cliente) de `tx.academiaId`; llave compuesta. */
  readonly alumnoId: string;
  /** La 007 le pone la llave foránea a `pagos`; único en la academia. */
  readonly pagoId: string;
  /** Quien cobra o verifica (el actor ya bloqueado). */
  readonly usuarioId: string;
  /** Para la auditoría. */
  readonly ip: string | null;
}

export interface EgresoEnCaja {
  readonly cajaId: string;
  readonly claveIdempotencia: string;
  readonly descripcion: string;
  readonly monto: Decimal;
  readonly comprobante: string | null;
  readonly usuarioId: string;
  readonly ip: string | null;
  /** `'EGRESO_MENOR'` (por omisión) o `'PAGO_ENTRENADOR'` (spec 019, criterio 16 a); otro valor lanza `RangeError` sin tocar la base. */
  readonly concepto?: ConceptoEgreso;
}

export interface MovimientoRegistrado {
  readonly id: string;
  readonly cajaId: string;
  readonly numero: number;
  readonly registradoEn: Date;
  /** `true` si ese `pagoId` (o esa clave) ya tenía su movimiento: no se insertó ni se auditó. */
  readonly repetido: boolean;
}

/** El máximo de un ingreso: el monto de un mes completo, redondeado al sol entero (criterio 24; `MONTO_COTIZADO_MAXIMO`). */
const INGRESO_MAXIMO = new Decimal('100000.00');
/** El máximo de un egreso por la interfaz: lo que cabe en `numeric(10,2)`. La ruta ya limita a 99999.99 con `montoSchema`. */
const EGRESO_MAXIMO = new Decimal('99999999.99');

/**
 * Lanza `RangeError` si el monto no es finito, no es mayor que 0, pasa del máximo o tiene más de dos decimales. Con `enEfectivo` (lo que sale o entra del
 * cajón sin venir de un cobro: egreso y ajuste), además si no es múltiplo de S/ 0.10, porque no hay monedas menores (spec 040, criterio 15).
 */
function validarMonto(monto: Decimal, maximo: Decimal, enEfectivo = false): void {
  if (!Decimal.isDecimal(monto) || !monto.isFinite() || monto.lte(0) || monto.gt(maximo) || monto.decimalPlaces() > 2) {
    throw new RangeError('El monto del movimiento no es válido: debe ser mayor que 0 y tener hasta dos decimales.');
  }
  if (enEfectivo && monto.decimalPlaces() > 1) {
    throw new RangeError('El monto en efectivo del movimiento debe ser un múltiplo de 0.10.');
  }
}

/** Los conceptos que admite un ingreso: los tres de un cobro, nunca el `AJUSTE` (criterio 48 c de 006, 16 c de 019 y 19 de 030). */
const CONCEPTOS_DE_INGRESO: readonly string[] = CONCEPTOS_COBRO;

function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && PATRON_UUID.test(valor);
}

/**
 * Valida la forma de un ingreso antes de tocar la base (criterio 48 c): `alumnoId`, `pagoId` y `usuarioId` con forma de UUID, `concepto` de la
 * lista de ingresos y `metodo` de la lista del contrato. `RangeError` sin el valor en el mensaje (no lleva datos de quien llama a los registros).
 */
function validarFormaDelIngreso(ingreso: IngresoEnCaja): void {
  if (!esUuid(ingreso.alumnoId)) throw new RangeError('El alumnoId del ingreso no tiene forma de UUID.');
  if (!esUuid(ingreso.pagoId)) throw new RangeError('El pagoId del ingreso no tiene forma de UUID.');
  if (!esUuid(ingreso.usuarioId)) throw new RangeError('El usuarioId del ingreso no tiene forma de UUID.');
  if (typeof ingreso.concepto !== 'string' || !CONCEPTOS_DE_INGRESO.includes(ingreso.concepto)) {
    throw new RangeError('El concepto del ingreso no es válido.');
  }
  if (typeof ingreso.metodo !== 'string' || !(METODOS_PAGO as readonly string[]).includes(ingreso.metodo)) {
    throw new RangeError('El método del ingreso no es válido.');
  }
}

/** Lo que el egreso guarda, audita y compara: los textos ya recortados y el comprobante normalizado. */
interface EgresoNormalizado {
  readonly descripcion: string;
  readonly comprobante: string | null;
  /** El concepto, `'EGRESO_MENOR'` si quien llama no lo indicó. */
  readonly concepto: ConceptoEgreso;
}

/**
 * Valida las entradas del egreso con las mismas reglas de la ruta (`registrarEgresoSchema`, criterios 18, 47 y 48 a) y devuelve lo normalizado.
 * `RangeError` sin el valor en el mensaje. `cajaId` no se valida aquí: uno que no es UUID responde 404 como uno que no existe.
 */
function validarYNormalizarEgreso(egreso: Omit<EgresoEnCaja, 'cajaId'>): EgresoNormalizado {
  const { shape } = registrarEgresoSchema;
  const concepto = egreso.concepto === undefined ? 'EGRESO_MENOR' : egreso.concepto;
  if (typeof concepto !== 'string' || !(CONCEPTOS_EGRESO as readonly string[]).includes(concepto)) {
    throw new RangeError('El concepto del egreso no es válido.');
  }
  const descripcion = shape.descripcion.safeParse(egreso.descripcion);
  if (!descripcion.success) throw new RangeError('La descripción del egreso no es válida.');
  const comprobante = shape.comprobante.safeParse(egreso.comprobante);
  if (!comprobante.success) throw new RangeError('El comprobante del egreso no es válido.');
  if (!shape.claveIdempotencia.safeParse(egreso.claveIdempotencia).success) {
    throw new RangeError('La clave de idempotencia del egreso no es válida.');
  }
  if (!esUuid(egreso.usuarioId)) throw new RangeError('El usuarioId del egreso no tiene forma de UUID.');
  validarMonto(egreso.monto, EGRESO_MAXIMO, true);
  return { descripcion: descripcion.data, comprobante: comprobante.data, concepto };
}

/** La caja bloqueada: lo que las operaciones necesitan para decidir sin volver a leer. */
export interface CajaBloqueada {
  id: string;
  fecha: string;
  estado: 'ABIERTA' | 'CERRADA';
  monto_inicial: string;
  abierta_en: Date;
  /** Quien la abrió: la caja es de esa persona (spec 030). */
  abierta_por: string;
}

/**
 * La caja ABIERTA de `usuarioId` en `tx.academiaId`, con `FOR UPDATE` (o `null` si no tiene). Cada persona tiene como mucho una abierta (índice único
 * parcial `cajas_una_abierta_por_usuario`). En `ReadCommitted`, si un cierre confirma mientras se espera, la condición `estado = 'ABIERTA'` se vuelve a
 * evaluar sobre la fila nueva y ya no la devuelve: el cobro ve que no hay caja abierta (criterio 33 c de 006). Las cajas de las demás personas no se
 * tocan: dos cobros de personas distintas no se esperan (criterio 21 de 030).
 */
export async function bloquearCajaAbierta(tx: TransaccionAcademia, usuarioId: string): Promise<CajaBloqueada | null> {
  const filas = await tx.cliente.$queryRaw<CajaBloqueada[]>`
    SELECT id::text AS id, fecha::text AS fecha, estado::text AS estado, monto_inicial::text AS monto_inicial, abierta_en,
           abierta_por::text AS abierta_por
      FROM cajas
     WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'ABIERTA'::estado_caja AND abierta_por = ${usuarioId.toLowerCase()}::uuid
       FOR UPDATE`;
  return filas[0] ?? null;
}

/**
 * La caja `cajaId` de `tx.academiaId`, con `FOR UPDATE`; `null` si no existe en la academia o el id no es un UUID. Con `duenoId`, solo si esa persona
 * la abrió: la caja de otra persona es como una que no existe (404, DT-6) y su fila no se toca.
 */
export async function bloquearCaja(
  tx: TransaccionAcademia,
  cajaId: string,
  duenoId?: string,
): Promise<CajaBloqueada | null> {
  if (!PATRON_UUID.test(cajaId)) return null;
  if (duenoId !== undefined && !PATRON_UUID.test(duenoId)) return null;
  const filas =
    duenoId === undefined
      ? await tx.cliente.$queryRaw<CajaBloqueada[]>`
          SELECT id::text AS id, fecha::text AS fecha, estado::text AS estado, monto_inicial::text AS monto_inicial, abierta_en,
                 abierta_por::text AS abierta_por
            FROM cajas
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${cajaId.toLowerCase()}::uuid
             FOR UPDATE`
      : await tx.cliente.$queryRaw<CajaBloqueada[]>`
          SELECT id::text AS id, fecha::text AS fecha, estado::text AS estado, monto_inicial::text AS monto_inicial, abierta_en,
                 abierta_por::text AS abierta_por
            FROM cajas
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${cajaId.toLowerCase()}::uuid
             AND abierta_por = ${duenoId.toLowerCase()}::uuid
             FOR UPDATE`;
  return filas[0] ?? null;
}

/** El número del siguiente movimiento de la caja (1, 2, 3…). Seguro solo con la caja bloqueada. */
async function siguienteNumero(tx: TransaccionAcademia, cajaId: string): Promise<number> {
  const filas = await tx.cliente.$queryRaw<{ numero: number }[]>`
    SELECT (coalesce(max(numero), 0) + 1)::int AS numero FROM movimientos_caja
     WHERE academia_id = ${tx.academiaId}::uuid AND caja_id = ${cajaId}::uuid`;
  return filas[0]?.numero ?? 1;
}

interface FilaDeMovimientoPrevio {
  id: string;
  caja_id: string;
  numero: number;
  registrado_en: Date;
  tipo: 'INGRESO' | 'EGRESO';
  concepto: string;
  monto: string;
  descripcion: string | null;
  comprobante: string | null;
  caja_corregida_id: string | null;
}

/**
 * Registra el ingreso de un cobro en la caja abierta de quien cobra o verifica (spec 006, criterio 24; spec 030, criterio 15; D-04, RN-17, D-39). Corre dentro
 * de la transacción de quien llama (que ya llamó a `bloquearActorVigente` y bloqueó antes sus demás filas), en este orden:
 * 0. comprueba la forma de las entradas (criterio 48 c; el concepto `AJUSTE` no es de un cobro, criterio 19): `RangeError` sin tocar la base;
 * 1. bloquea con `FOR UPDATE` la caja abierta de `ingreso.usuarioId` en `tx.academiaId` (nunca la de otra persona): si no hay, 409 `SIN_CAJA_ABIERTA`; si es de otro día según `ahora` en Lima,
 *    409 `CAJA_DE_OTRO_DIA` (la transacción de quien llama debe revertirse: no queda un cobro sin su movimiento);
 * 2. si ya hay un movimiento con ese `pagoId` en la academia, lo devuelve con `repetido: true`, sin insertar ni auditar;
 * 3. si no, comprueba el monto (`RangeError` sin escribir), inserta el `INGRESO` con el siguiente `numero` y audita
 *    `CAJA_INGRESO_REGISTRADO`.
 * Un `alumnoId` de otra academia o que no existe hace fallar la transacción (23503, llave compuesta).
 */
export async function registrarIngresoEnCaja(
  tx: TransaccionAcademia,
  ingreso: IngresoEnCaja,
  ahora: Date,
): Promise<MovimientoRegistrado> {
  validarFormaDelIngreso(ingreso);
  const caja = await bloquearCajaAbierta(tx, ingreso.usuarioId);
  if (!caja) throw sinCajaAbierta();
  if (esDeOtroDia(caja.fecha, ahora)) throw cajaDeOtroDia(caja.id, caja.fecha);

  const previos = await tx.cliente.$queryRaw<FilaDeMovimientoPrevio[]>`
    SELECT id::text AS id, caja_id::text AS caja_id, numero, registrado_en, tipo::text AS tipo, concepto::text AS concepto, monto::text AS monto, descripcion, comprobante,
           caja_corregida_id::text AS caja_corregida_id
      FROM movimientos_caja
     WHERE academia_id = ${tx.academiaId}::uuid AND pago_id = ${ingreso.pagoId}::uuid`;
  const previo = previos[0];
  if (previo) {
    return {
      id: previo.id,
      cajaId: previo.caja_id,
      numero: previo.numero,
      registradoEn: fechaDeBase(previo.registrado_en),
      repetido: true,
    };
  }

  validarMonto(ingreso.monto, INGRESO_MAXIMO);
  const monto = aTextoMonto(ingreso.monto);
  const numero = await siguienteNumero(tx, caja.id);
  const filas = await tx.cliente.$queryRaw<{ id: string; registrado_en: Date }[]>`
    INSERT INTO movimientos_caja (academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id, registrado_por, registrado_en)
    VALUES (${tx.academiaId}::uuid, ${caja.id}::uuid, ${numero}::int, 'INGRESO'::tipo_movimiento_caja,
            ${ingreso.concepto}::concepto_movimiento_caja, ${ingreso.metodo}::metodo_pago, ${monto}::numeric,
            ${ingreso.alumnoId}::uuid, ${ingreso.pagoId}::uuid, ${ingreso.usuarioId}::uuid, ${ahora}::timestamptz)
    RETURNING id::text AS id, registrado_en`;
  const insertado = filas[0];
  if (!insertado) throw new Error('El ingreso de la caja no devolvió fila.');
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: ingreso.usuarioId,
    accion: 'CAJA_INGRESO_REGISTRADO',
    entidad: 'movimiento_caja',
    entidadId: insertado.id,
    datosDespues: {
      cajaId: caja.id,
      numero,
      concepto: ingreso.concepto,
      metodo: ingreso.metodo,
      monto,
      alumnoId: ingreso.alumnoId,
      pagoId: ingreso.pagoId,
    },
    ip: ingreso.ip,
  });
  return {
    id: insertado.id,
    cajaId: caja.id,
    numero,
    registradoEn: fechaDeBase(insertado.registrado_en),
    repetido: false,
  };
}

/**
 * Registra un egreso, siempre en efectivo (DR-3), en la caja `cajaId` de quien lo registra (spec 006, criterios 17 y 19 a 22; spec 030, criterio 17). Es un egreso menor (`concepto` por
 * omisión) o, con `concepto: 'PAGO_ENTRENADOR'`, el de un pago a un entrenador (spec 019, criterio 16 a; RN-35: el módulo de pagos a entrenadores
 * lo llama por `registrarEgresoEnCajaAbierta` y, en la misma transacción, inserta el pago que lo apunta, que la base exige al confirmar). Bloquea la caja con `FOR UPDATE` y decide en este orden: 404 `NO_ENCONTRADO` (la caja no
 * existe en la academia o no es de `egreso.usuarioId`: la caja de otra persona es como una inexistente, DT-6) → la clave de idempotencia (los mismos datos, con el mismo concepto, devuelven el movimiento ya registrado con `repetido: true`; otros
 * datos, otro concepto u otra caja, 409 `CLAVE_YA_USADA`; la clave se mira antes que el estado de la caja) → 409 `CAJA_CERRADA` → 409 `CAJA_DE_OTRO_DIA` → 409
 * `EFECTIVO_INSUFICIENTE` (el egreso no deja el efectivo esperado por debajo de cero, DR-4). Después inserta con el siguiente `numero` y audita
 * `CAJA_EGRESO_REGISTRADO`. Antes de tocar la base valida las entradas con las reglas de la ruta (criterio 48 a): `RangeError` si la descripción,
 * el comprobante, la clave, el `usuarioId`, el concepto o el monto (que además debe ser múltiplo de S/ 0.10) no son válidos. Guarda, audita y compara la descripción recortada y el comprobante
 * normalizado (criterio 48 b), no lo que llegó.
 */
export async function registrarEgresoEnCaja(
  tx: TransaccionAcademia,
  egreso: EgresoEnCaja,
  ahora: Date,
): Promise<MovimientoRegistrado> {
  const { descripcion, comprobante, concepto } = validarYNormalizarEgreso(egreso);
  const caja = await bloquearCaja(tx, egreso.cajaId, egreso.usuarioId);
  if (!caja) throw noEncontrado();

  const previos = await tx.cliente.$queryRaw<FilaDeMovimientoPrevio[]>`
    SELECT id::text AS id, caja_id::text AS caja_id, numero, registrado_en, tipo::text AS tipo, concepto::text AS concepto, monto::text AS monto, descripcion, comprobante,
           caja_corregida_id::text AS caja_corregida_id
      FROM movimientos_caja
     WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${egreso.claveIdempotencia}::uuid`;
  const previo = previos[0];
  if (previo) {
    const mismosDatos =
      previo.caja_id === caja.id &&
      previo.tipo === 'EGRESO' &&
      previo.concepto === concepto &&
      previo.descripcion === descripcion &&
      (previo.comprobante ?? null) === comprobante &&
      montosIguales(previo.monto, egreso.monto);
    if (!mismosDatos) throw claveYaUsada();
    return {
      id: previo.id,
      cajaId: previo.caja_id,
      numero: previo.numero,
      registradoEn: fechaDeBase(previo.registrado_en),
      repetido: true,
    };
  }

  if (caja.estado === 'CERRADA') throw cajaCerrada();
  if (esDeOtroDia(caja.fecha, ahora)) throw cajaDeOtroDia(caja.id, caja.fecha);
  const resumen = await leerResumen(tx, caja.id, caja.monto_inicial);
  if (egreso.monto.gt(resumen.montos.esperado.efectivo)) {
    throw efectivoInsuficiente(aTextoMonto(resumen.montos.esperado.efectivo));
  }

  const monto = aTextoMonto(egreso.monto);
  const numero = resumen.ultimoMovimiento + 1;
  const filas = await tx.cliente.$queryRaw<{ id: string; registrado_en: Date }[]>`
    INSERT INTO movimientos_caja (academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, comprobante, registrado_por,
                                  registrado_en, clave_idempotencia)
    VALUES (${tx.academiaId}::uuid, ${caja.id}::uuid, ${numero}::int, 'EGRESO'::tipo_movimiento_caja, ${concepto}::concepto_movimiento_caja,
            'EFECTIVO'::metodo_pago, ${monto}::numeric, ${descripcion}, ${comprobante}, ${egreso.usuarioId}::uuid,
            ${ahora}::timestamptz, ${egreso.claveIdempotencia}::uuid)
    RETURNING id::text AS id, registrado_en`;
  const insertado = filas[0];
  if (!insertado) throw new Error('El egreso de la caja no devolvió fila.');
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: egreso.usuarioId,
    accion: 'CAJA_EGRESO_REGISTRADO',
    entidad: 'movimiento_caja',
    entidadId: insertado.id,
    datosDespues: { cajaId: caja.id, numero, descripcion, monto, comprobante },
    ip: egreso.ip,
  });
  return {
    id: insertado.id,
    cajaId: caja.id,
    numero,
    registradoEn: fechaDeBase(insertado.registrado_en),
    repetido: false,
  };
}

/**
 * Registra un egreso en la caja ABIERTA de `egreso.usuarioId`, sin que quien llama diga cuál (spec 019, criterio 16 b; DT-5; spec 030, criterio 18): el pago a un
 * entrenador desde caja, siempre en la caja de quien paga. Valida las entradas como `registrarEgresoEnCaja` (`RangeError` antes de tocar la base), bloquea la caja
 * abierta con `FOR UPDATE` como `registrarIngresoEnCaja` (si un cierre confirma mientras espera, ya no hay caja abierta) y, si no hay, lanza 409
 * `SIN_CAJA_ABIERTA` («Abre la caja antes de pagar desde caja»). Si la hay, sigue como `registrarEgresoEnCaja` con esa caja: la clave de
 * idempotencia, 409 `CAJA_DE_OTRO_DIA` y 409 `EFECTIVO_INSUFICIENTE`. `CAJA_CERRADA` no puede salir: la fila bloqueada está `ABIERTA`.
 * Va al final del orden de bloqueos: quien llama ya bloqueó `usuarios` y sus demás filas.
 */
export async function registrarEgresoEnCajaAbierta(
  tx: TransaccionAcademia,
  egreso: Omit<EgresoEnCaja, 'cajaId'>,
  ahora: Date,
): Promise<MovimientoRegistrado> {
  validarYNormalizarEgreso(egreso);
  const caja = await bloquearCajaAbierta(tx, egreso.usuarioId);
  if (!caja) throw sinCajaAbierta(MENSAJE_SIN_CAJA_PARA_PAGAR);
  return registrarEgresoEnCaja(tx, { ...egreso, cajaId: caja.id }, ahora);
}

/**
 * La caja abierta de `usuarioId` en `tx.academiaId` (de hoy o de otro día según `ahora` en Lima), o `null` si no tiene (spec 030, criterio 19; DT-8). Lectura sin
 * bloqueo, para que la 007 avise antes de empezar ("abre tu caja") sin decidir con ella: la decisión la toma `registrarIngresoEnCaja` con la caja bloqueada. Nunca
 * devuelve la caja de otra persona.
 */
export async function leerCajaAbierta(
  tx: TransaccionAcademia,
  usuarioId: string,
  ahora: Date,
): Promise<{ id: string; fecha: string; deOtroDia: boolean } | null> {
  if (!esUuid(usuarioId)) return null;
  const filas = await tx.cliente.$queryRaw<{ id: string; fecha: string }[]>`
    SELECT id::text AS id, fecha::text AS fecha FROM cajas
     WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'ABIERTA'::estado_caja AND abierta_por = ${usuarioId.toLowerCase()}::uuid`;
  const caja = filas[0];
  return caja ? { id: caja.id, fecha: caja.fecha, deOtroDia: esDeOtroDia(caja.fecha, ahora) } : null;
}

/** Un ajuste de caja (spec 030, criterios 25 a 29): solo lo usa la ruta `POST /api/cajas/{id}/ajustes`. */
export interface AjusteEnCaja {
  /** La caja abierta de quien ajusta, donde entra el movimiento. */
  readonly cajaId: string;
  readonly claveIdempotencia: string;
  readonly tipo: TipoMovimiento;
  readonly monto: Decimal;
  /** El motivo, que se guarda como descripción del movimiento. */
  readonly motivo: string;
  /** La caja cerrada que se corrige. */
  readonly cajaCorregidaId: string;
  readonly usuarioId: string;
  readonly ip: string | null;
}

/**
 * Registra un ajuste, siempre en efectivo, en la caja `cajaId` de quien ajusta (spec 030, criterios 25 a 29; D-39 punto 5, RN-22). Valida las entradas con el
 * esquema de la ruta (`RangeError` antes de tocar la base), bloquea la caja con `FOR UPDATE` (y solo si es de `usuarioId`) y decide en este orden: 404
 * `NO_ENCONTRADO` → la clave de idempotencia (los mismos datos devuelven el movimiento ya registrado con `repetido: true`, aunque la caja ya se haya cerrado;
 * otros datos, 409 `CLAVE_YA_USADA`) → 409 `CAJA_CERRADA` → 409 `CAJA_DE_OTRO_DIA` → 409 `CAJA_CORREGIDA_NO_VALIDA` (la caja corregida no existe en la academia,
 * no está `CERRADA` o es la misma) → 409 `EFECTIVO_INSUFICIENTE` (un egreso no deja el efectivo esperado por debajo de cero). La caja corregida se lee sin
 * bloqueo: está `CERRADA` y la base impide que vuelva a abrirse, así que no cambia entre la lectura y el `INSERT`, y el trigger la vuelve a mirar. Audita
 * `CAJA_AJUSTE_REGISTRADO` con el motivo.
 */
export async function registrarAjusteEnCaja(
  tx: TransaccionAcademia,
  ajuste: AjusteEnCaja,
  ahora: Date,
): Promise<MovimientoRegistrado> {
  const { shape } = registrarAjusteSchema;
  const motivo = shape.motivo.safeParse(ajuste.motivo);
  if (!motivo.success) throw new RangeError('El motivo del ajuste no es válido.');
  if (!shape.tipo.safeParse(ajuste.tipo).success) throw new RangeError('El tipo del ajuste no es válido.');
  if (!shape.claveIdempotencia.safeParse(ajuste.claveIdempotencia).success) {
    throw new RangeError('La clave de idempotencia del ajuste no es válida.');
  }
  if (!esUuid(ajuste.usuarioId)) throw new RangeError('El usuarioId del ajuste no tiene forma de UUID.');
  validarMonto(ajuste.monto, EGRESO_MAXIMO, true);

  const caja = await bloquearCaja(tx, ajuste.cajaId, ajuste.usuarioId);
  if (!caja) throw noEncontrado();
  const cajaCorregidaId = ajuste.cajaCorregidaId.toLowerCase();

  const previos = await tx.cliente.$queryRaw<FilaDeMovimientoPrevio[]>`
    SELECT id::text AS id, caja_id::text AS caja_id, numero, registrado_en, tipo::text AS tipo, concepto::text AS concepto, monto::text AS monto, descripcion, comprobante,
           caja_corregida_id::text AS caja_corregida_id
      FROM movimientos_caja
     WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${ajuste.claveIdempotencia}::uuid`;
  const previo = previos[0];
  if (previo) {
    const mismosDatos =
      previo.caja_id === caja.id &&
      previo.concepto === 'AJUSTE' &&
      previo.tipo === ajuste.tipo &&
      previo.descripcion === motivo.data &&
      previo.caja_corregida_id === cajaCorregidaId &&
      montosIguales(previo.monto, ajuste.monto);
    if (!mismosDatos) throw claveYaUsada();
    return {
      id: previo.id,
      cajaId: previo.caja_id,
      numero: previo.numero,
      registradoEn: fechaDeBase(previo.registrado_en),
      repetido: true,
    };
  }

  if (caja.estado === 'CERRADA') throw cajaCerrada();
  if (esDeOtroDia(caja.fecha, ahora)) throw cajaDeOtroDia(caja.id, caja.fecha);

  // La caja corregida: de la academia (la RLS y el filtro lo garantizan: una de B es como una que no existe), cerrada y otra distinta de la propia.
  const corregidas = await tx.cliente.$queryRaw<{ estado: string }[]>`
    SELECT estado::text AS estado FROM cajas WHERE academia_id = ${tx.academiaId}::uuid AND id = ${cajaCorregidaId}::uuid`;
  const corregida = corregidas[0];
  if (!corregida || corregida.estado !== 'CERRADA' || cajaCorregidaId === caja.id) throw cajaCorregidaNoValida();

  const resumen = await leerResumen(tx, caja.id, caja.monto_inicial);
  if (ajuste.tipo === 'EGRESO' && ajuste.monto.gt(resumen.montos.esperado.efectivo)) {
    throw efectivoInsuficiente(aTextoMonto(resumen.montos.esperado.efectivo));
  }

  const monto = aTextoMonto(ajuste.monto);
  const numero = resumen.ultimoMovimiento + 1;
  const filas = await tx.cliente.$queryRaw<{ id: string; registrado_en: Date }[]>`
    INSERT INTO movimientos_caja (academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, registrado_por, registrado_en, clave_idempotencia,
                                  caja_corregida_id)
    VALUES (${tx.academiaId}::uuid, ${caja.id}::uuid, ${numero}::int, ${ajuste.tipo}::tipo_movimiento_caja, 'AJUSTE'::concepto_movimiento_caja,
            'EFECTIVO'::metodo_pago, ${monto}::numeric, ${motivo.data}, ${ajuste.usuarioId}::uuid, ${ahora}::timestamptz,
            ${ajuste.claveIdempotencia}::uuid, ${cajaCorregidaId}::uuid)
    RETURNING id::text AS id, registrado_en`;
  const insertado = filas[0];
  if (!insertado) throw new Error('El ajuste de la caja no devolvió fila.');
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: ajuste.usuarioId,
    accion: 'CAJA_AJUSTE_REGISTRADO',
    entidad: 'movimiento_caja',
    entidadId: insertado.id,
    motivo: motivo.data,
    datosDespues: { cajaId: caja.id, numero, tipo: ajuste.tipo, monto, cajaCorregidaId },
    ip: ajuste.ip,
  });
  return {
    id: insertado.id,
    cajaId: caja.id,
    numero,
    registradoEn: fechaDeBase(insertado.registrado_en),
    repetido: false,
  };
}
