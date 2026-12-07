// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { type CajaDePrueba, type Columnas, enLima, filaEgresoValida, HOY, sqlDeInsercionCaja } from './caja';
import { ejecutarTransaccion, type Paso } from './pagos';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 019 (pagos a entrenadores). Solo usan SQL y los contratos públicos del modelo
 * (spec.md, criterios 1 a 3): ninguna importa la implementación. Las comparten las pruebas del modelo (T3) y las de la API que escriban
 * otros test-writers (T4 a T10): sembradores de pagos a entrenadores (externos y desde caja), escrituras crudas como dueño o como app,
 * lecturas como dueño y la comprobación de que la migración de la 019 está aplicada.
 */

export const TABLA_PAGOS_ENTRENADORES = 'pagos_entrenadores';
/** El trigger `BEFORE INSERT OR UPDATE` de `pagos_entrenadores` (criterio 3 a). */
export const TRIGGER_COHERENTE = 'pagos_entrenadores_coherente';
/** El trigger de restricción diferido de `movimientos_caja` (criterio 3 b). */
export const TRIGGER_CON_PAGO = 'movimientos_caja_pago_entrenador_con_pago';
export const CONSTRAINT_CLAVE_UNICA = 'pagos_entrenadores_academia_id_clave_idempotencia_key';
export const CONSTRAINT_MOVIMIENTO_UNICO = 'pagos_entrenadores_academia_id_movimiento_caja_id_key';

/** El instante con el que se registran los pagos de prueba: las 10:00 de Lima de `HOY` (11/11/2026). La fecha de pago de un externo es el día anterior. */
export const REGISTRADO_EN = enLima(HOY, '10:00');
/** El instante de una anulación de prueba: las 12:00 de Lima de `HOY`, posterior a `REGISTRADO_EN`. */
export const ANULADO_EN = enLima(HOY, '12:00');
export const MOTIVO_DE_ANULACION = 'Monto equivocado';
export const DESCRIPCION_DEL_EGRESO = 'Pago a entrenador: Mario Castro Vega (11/2026)';

export type ColumnasDePagoEntrenador = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------------
// La migración está aplicada
// ---------------------------------------------------------------------------------------------------------------------

/** Falla con un mensaje claro si la migración `<marca>_concepto_pago_entrenador` no agregó `PAGO_ENTRENADOR` a `concepto_movimiento_caja`. */
export async function exigirConceptoPagoEntrenador(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_enum e WHERE e.enumtypid = 'public.concepto_movimiento_caja'::pg_catalog.regtype
                     AND e.enumlabel = 'PAGO_ENTRENADOR') AS concepto`,
  );
  if (!(rows[0] as { concepto: boolean }).concepto) {
    throw new Error(
      'Falta la funcionalidad de la 019: la migración `_concepto_pago_entrenador` no agregó PAGO_ENTRENADOR a `concepto_movimiento_caja`.',
    );
  }
}

/**
 * Falla con un mensaje claro si falta la migración de la 019: el valor `PAGO_ENTRENADOR` de `concepto_movimiento_caja`, la tabla
 * `pagos_entrenadores` o sus tipos `origen_pago_entrenador` y `estado_pago_entrenador`.
 */
export async function exigirTablaDePagosEntrenadores(): Promise<void> {
  await exigirConceptoPagoEntrenador();
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.pagos_entrenadores') IS NOT NULL AS tabla,
            pg_catalog.to_regtype('public.origen_pago_entrenador') IS NOT NULL AS origen,
            pg_catalog.to_regtype('public.estado_pago_entrenador') IS NOT NULL AS estado`,
  );
  const fila = rows[0] as { tabla: boolean; origen: boolean; estado: boolean };
  if (!fila.tabla || !fila.origen || !fila.estado) {
    throw new Error(
      'Falta la funcionalidad de la 019: la migración de `pagos_entrenadores` (con los tipos `origen_pago_entrenador` y `estado_pago_entrenador`) no está aplicada.',
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escrituras crudas (como dueño o como app), con valores válidos o inválidos
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  entrenador_id: 'uuid',
  periodo: 'date',
  monto: 'numeric',
  fecha_pago: 'date',
  concepto: 'text',
  origen: 'origen_pago_entrenador',
  movimiento_caja_id: 'uuid',
  estado: 'estado_pago_entrenador',
  registrado_por: 'uuid',
  registrado_en: 'timestamptz',
  anulado_por: 'uuid',
  anulado_en: 'timestamptz',
  motivo_anulacion: 'text',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

function tipoDe(columna: string): string {
  return TIPO_DE_COLUMNA[columna] ?? 'text';
}

/** El `INSERT` de un pago con exactamente las columnas dadas (más `academia_id`), con cada valor convertido al tipo de la columna. */
export function pasoDeInsertarPago(academiaId: string, columnas: ColumnasDePagoEntrenador): Paso {
  const todas: ColumnasDePagoEntrenador = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  return {
    sql: `INSERT INTO pagos_entrenadores (${nombres.join(', ')}) VALUES (${nombres.map((nombre, i) => `$${i + 1}::${tipoDe(nombre)}`).join(', ')})`,
    valores: Object.values(todas),
  };
}

/** El `INSERT` de un movimiento de caja con exactamente las columnas dadas (más `academia_id`). */
export function pasoDeInsertarMovimiento(academiaId: string, columnas: Columnas): Paso {
  return sqlDeInsercionCaja('movimientos_caja', academiaId, columnas);
}

/**
 * Una transacción de `rol` con el contexto de la academia: primero los pasos previos (por ejemplo, el egreso de un pago desde caja) y
 * después el `INSERT` del pago, y `COMMIT`. Un error de PostgreSQL (también el de una restricción diferida, que sale en el `COMMIT`) rechaza
 * con el error de `pg` (con su `code` y su `constraint`).
 */
export async function insertarPagoCrudo(
  rol: RolPruebas,
  academiaId: string,
  columnas: ColumnasDePagoEntrenador,
  previos: readonly Paso[] = [],
): Promise<void> {
  await ejecutarTransaccion(rol, { academiaId }, [...previos, pasoDeInsertarPago(academiaId, columnas)]);
}

/** Una transacción de `rol` con el contexto de la academia con solo estos pasos (para egresos `PAGO_ENTRENADOR` sin su pago, etc.). */
export async function ejecutarPasos(rol: RolPruebas, academiaId: string, pasos: readonly Paso[]): Promise<void> {
  await ejecutarTransaccion(rol, { academiaId }, pasos);
}

/** Un `UPDATE` de las columnas dadas de un pago (por `academia_id` e `id`), como `rol` y con el contexto de la academia. Devuelve las filas afectadas. */
export async function actualizarPagoCrudo(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: ColumnasDePagoEntrenador,
): Promise<number> {
  const nombres = Object.keys(cambios);
  const asignaciones = nombres.map((nombre, i) => `${nombre} = $${i + 3}::${tipoDe(nombre)}`);
  const resultado = await ejecutarComo(
    rol,
    `UPDATE pagos_entrenadores SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...Object.values(cambios)],
    { academiaId },
  );
  return resultado.rowCount ?? 0;
}

/** El error de PostgreSQL (`code` y `constraint`) con el que falla la operación, o `undefined` si no falla. */
export async function errorDe(
  operacion: Promise<unknown>,
): Promise<{ code?: string; constraint?: string; message?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string; message?: string };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Filas válidas
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Las columnas de un pago EXTERNO válido: S/ 1200.00 del periodo 2026-11 pagados el 10/11/2026, registrados el 11/11/2026 a las 10:00 de
 * Lima (`REGISTRADO_EN`), `CANCELADO`, sin movimiento de caja ni anulación. Sin `academia_id` (lo agrega `insertarPagoCrudo`). `sobre` pisa
 * cualquier columna; una columna con `undefined` se omite del `INSERT`.
 */
export function filaDePagoExterno(
  entrenadorId: string,
  registradoPor: string,
  sobre: ColumnasDePagoEntrenador = {},
): ColumnasDePagoEntrenador {
  const fila: ColumnasDePagoEntrenador = {
    id: randomUUID(),
    entrenador_id: entrenadorId,
    periodo: '2026-11-01',
    monto: '1200.00',
    fecha_pago: '2026-11-10',
    concepto: 'Sueldo de noviembre',
    origen: 'EXTERNO',
    movimiento_caja_id: null,
    estado: 'CANCELADO',
    registrado_por: registradoPor,
    registrado_en: REGISTRADO_EN,
    anulado_por: null,
    anulado_en: null,
    motivo_anulacion: null,
    clave_idempotencia: randomUUID(),
    actualizado_en: REGISTRADO_EN,
    ...sobre,
  };
  for (const [nombre, valor] of Object.entries(fila)) if (valor === undefined) delete fila[nombre];
  return fila;
}

/**
 * Las columnas de un pago DESDE_CAJA válido que apunta al egreso `movimientoId`: S/ 300.00 del periodo 2026-11, con `fecha_pago` la de la
 * caja de hoy (`HOY`) y `registrado_en` `REGISTRADO_EN`. El movimiento debe ser el de `filaDeEgresoDePago` (mismo monto, mismo usuario).
 */
export function filaDePagoDesdeCaja(
  entrenadorId: string,
  registradoPor: string,
  movimientoId: string,
  sobre: ColumnasDePagoEntrenador = {},
): ColumnasDePagoEntrenador {
  return filaDePagoExterno(entrenadorId, registradoPor, {
    monto: '300.00',
    fecha_pago: HOY,
    origen: 'DESDE_CAJA',
    movimiento_caja_id: movimientoId,
    ...sobre,
  });
}

/**
 * Las columnas de un egreso `PAGO_ENTRENADOR` válido de la caja `cajaId`: S/ 300.00 en efectivo, con la descripción de DT-7 y su clave de
 * idempotencia (la de un egreso: nunca nula), registrado a las 10:00 de Lima de `HOY`. Sin `academia_id`.
 */
export function filaDeEgresoDePago(
  cajaId: string,
  registradoPor: string,
  numero: number,
  sobre: Columnas = {},
): Columnas {
  return filaEgresoValida(cajaId, registradoPor, numero, {
    concepto: 'PAGO_ENTRENADOR',
    monto: '300.00',
    descripcion: DESCRIPCION_DEL_EGRESO,
    registrado_en: REGISTRADO_EN,
    ...sobre,
  });
}

/** El siguiente `numero` de movimiento de la caja (como dueño). */
export async function siguienteNumeroDeCaja(academiaId: string, cajaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT (coalesce(max(numero), 0) + 1)::int AS n FROM movimientos_caja WHERE academia_id = $1::uuid AND caja_id = $2::uuid',
    [academiaId, cajaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sembradores (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

/** Un entrenador nuevo de la academia (por defecto, activo, «Mario Castro Vega»), con un DNI inventado distinto. */
export function crearEntrenadorDePrueba(
  academiaId: string,
  opciones: { nombres?: string; apellidos?: string; estado?: 'ACTIVO' | 'INACTIVO' } = {},
): Promise<UsuarioDePrueba> {
  return crearUsuarioDePrueba({
    academiaId,
    rol: 'ENTRENADOR',
    nombres: opciones.nombres ?? 'Mario',
    apellidos: opciones.apellidos ?? 'Castro Vega',
    ...(opciones.estado === undefined ? {} : { estado: opciones.estado }),
  });
}

export interface PagoEntrenadorSembrado {
  id: string;
  academiaId: string;
  entrenadorId: string;
  registradoPor: string;
  periodo: string;
  monto: string;
  fechaPago: string;
  concepto: string;
  origen: 'DESDE_CAJA' | 'EXTERNO';
  movimientoCajaId: string | null;
  /** El número del movimiento en su caja (solo en los pagos desde caja). */
  numeroDeMovimiento: number | null;
  claveIdempotencia: string;
  registradoEn: Date;
}

/**
 * Siembra un pago EXTERNO `CANCELADO` como dueño (`sobre` pisa cualquier columna de `filaDePagoExterno`) y devuelve sus datos. El
 * entrenador y quien lo registró deben ser usuarios de la academia.
 */
export async function sembrarPagoExterno(
  academiaId: string,
  entrenadorId: string,
  registradoPor: string,
  sobre: ColumnasDePagoEntrenador = {},
): Promise<PagoEntrenadorSembrado> {
  const fila = filaDePagoExterno(entrenadorId, registradoPor, sobre);
  await insertarPagoCrudo('propietario', academiaId, fila);
  return {
    id: fila['id'] as string,
    academiaId,
    entrenadorId: fila['entrenador_id'] as string,
    registradoPor: fila['registrado_por'] as string,
    periodo: String(fila['periodo']),
    monto: String(fila['monto']),
    fechaPago: String(fila['fecha_pago']),
    concepto: String(fila['concepto']),
    origen: 'EXTERNO',
    movimientoCajaId: null,
    numeroDeMovimiento: null,
    claveIdempotencia: fila['clave_idempotencia'] as string,
    registradoEn: fila['registrado_en'] as Date,
  };
}

/**
 * Siembra un pago DESDE_CAJA `CANCELADO` como dueño, con su egreso `PAGO_ENTRENADOR` en la caja `caja` (que debe estar `ABIERTA`), en la
 * misma transacción (la base exige el pago al confirmar). Como la API (DT-6), la clave del egreso es el id del pago; ambos se registran a
 * las 10:00 de Lima del día de la caja, y `fecha_pago` es la fecha de la caja. `monto` es S/ 300.00 por omisión. `sobreEgreso` y
 * `sobrePago` pisan columnas del movimiento y del pago.
 */
export async function sembrarPagoDesdeCaja(
  academiaId: string,
  entrenadorId: string,
  registradoPor: string,
  caja: Pick<CajaDePrueba, 'id' | 'fecha'>,
  opciones: { monto?: string; sobreEgreso?: Columnas; sobrePago?: ColumnasDePagoEntrenador } = {},
): Promise<PagoEntrenadorSembrado> {
  const monto = opciones.monto ?? '300.00';
  const registradoEn = enLima(caja.fecha, '10:00');
  const numero = await siguienteNumeroDeCaja(academiaId, caja.id);
  const pagoId = randomUUID();
  const egreso = filaDeEgresoDePago(caja.id, registradoPor, numero, {
    monto,
    clave_idempotencia: pagoId,
    registrado_en: registradoEn,
    ...opciones.sobreEgreso,
  });
  const pago = filaDePagoDesdeCaja(entrenadorId, registradoPor, egreso['id'] as string, {
    id: pagoId,
    monto,
    fecha_pago: caja.fecha,
    registrado_en: registradoEn,
    actualizado_en: registradoEn,
    ...opciones.sobrePago,
  });
  await insertarPagoCrudo('propietario', academiaId, pago, [pasoDeInsertarMovimiento(academiaId, egreso)]);
  return {
    id: pagoId,
    academiaId,
    entrenadorId,
    registradoPor,
    periodo: String(pago['periodo']),
    monto: String(pago['monto']),
    fechaPago: String(pago['fecha_pago']),
    concepto: String(pago['concepto']),
    origen: 'DESDE_CAJA',
    movimientoCajaId: egreso['id'] as string,
    numeroDeMovimiento: numero,
    claveIdempotencia: pago['clave_idempotencia'] as string,
    registradoEn: pago['registrado_en'] as Date,
  };
}

/** Anula un pago sembrado como dueño: `ANULADO` con quien anula, `ANULADO_EN`, el motivo y `actualizado_en`. No toca la caja. */
export async function anularPagoSembrado(
  academiaId: string,
  id: string,
  anuladoPor: string,
  motivo: string = MOTIVO_DE_ANULACION,
): Promise<void> {
  await actualizarPagoCrudo('propietario', academiaId, id, {
    estado: 'ANULADO',
    anulado_por: anuladoPor,
    anulado_en: ANULADO_EN,
    motivo_anulacion: motivo,
    actualizado_en: ANULADO_EN,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas (como dueño, con el contexto de la academia; fechas y montos como texto)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaPagoEntrenador {
  id: string;
  academia_id: string;
  entrenador_id: string;
  /** `AAAA-MM-DD`. */
  periodo: string;
  /** Con dos decimales. */
  monto: string;
  /** `AAAA-MM-DD`. */
  fecha_pago: string;
  concepto: string;
  origen: 'DESDE_CAJA' | 'EXTERNO';
  movimiento_caja_id: string | null;
  estado: 'CANCELADO' | 'ANULADO';
  registrado_por: string;
  /** ISO en UTC con milisegundos (`2026-11-11T15:00:00.000Z`). */
  registrado_en: string;
  anulado_por: string | null;
  anulado_en: string | null;
  motivo_anulacion: string | null;
  clave_idempotencia: string;
  actualizado_en: string;
}

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** Los pagos a entrenadores de la academia, ordenados por `registrado_en` e `id`. */
export async function leerPagosEntrenadores(academiaId: string): Promise<FilaPagoEntrenador[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id::text, academia_id::text, entrenador_id::text, periodo::text, monto::text, fecha_pago::text, concepto, origen::text, movimiento_caja_id::text,
            estado::text, registrado_por::text,
            to_char(registrado_en AT TIME ZONE 'UTC', ${ISO}) AS registrado_en,
            anulado_por::text,
            to_char(anulado_en AT TIME ZONE 'UTC', ${ISO}) AS anulado_en,
            motivo_anulacion, clave_idempotencia::text,
            to_char(actualizado_en AT TIME ZONE 'UTC', ${ISO}) AS actualizado_en
       FROM pagos_entrenadores WHERE academia_id = $1::uuid ORDER BY registrado_en, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaPagoEntrenador[];
}

/** El pago de la academia con ese id (como dueño), o `undefined`. */
export async function leerPagoEntrenador(academiaId: string, id: string): Promise<FilaPagoEntrenador | undefined> {
  return (await leerPagosEntrenadores(academiaId)).find((fila) => fila.id === id);
}

/** Los movimientos de la academia con concepto `PAGO_ENTRENADOR` (`id`, `caja_id`, `numero`, `monto` y `descripcion`), por caja y número. */
export async function leerEgresosDePagos(
  academiaId: string,
): Promise<{ id: string; caja_id: string; numero: number; monto: string; descripcion: string | null }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id::text, caja_id::text, numero, monto::text, descripcion FROM movimientos_caja
      WHERE academia_id = $1::uuid AND concepto = 'PAGO_ENTRENADOR'::concepto_movimiento_caja ORDER BY caja_id, numero`,
    [academiaId],
    { academiaId },
  );
  return rows as { id: string; caja_id: string; numero: number; monto: string; descripcion: string | null }[];
}

/** Los atributos de un trigger de `movimientos_caja` o de `pagos_entrenadores` leídos del catálogo (incluye los de un trigger de restricción). */
export interface TriggerDeRestriccionLeido {
  nombre: string;
  tabla: string;
  /** `tgtype`: 1 = por fila, 2 = BEFORE, 4 = INSERT, 8 = DELETE, 16 = UPDATE. */
  tipo: number;
  habilitado: string;
  es_restriccion: boolean;
  diferible: boolean;
  inicialmente_diferido: boolean;
  funcion: string;
  security_definer: boolean;
  configuracion: string[] | null;
  ejecuta_public: boolean;
}

export async function triggerDelCatalogo(nombre: string): Promise<TriggerDeRestriccionLeido | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.tgname::text AS nombre, c.relname::text AS tabla, t.tgtype::int AS tipo, t.tgenabled::text AS habilitado, t.tgconstraint <> 0 AS es_restriccion,
            t.tgdeferrable AS diferible, t.tginitdeferred AS inicialmente_diferido,
            p.proname::text AS funcion, p.prosecdef AS security_definer, p.proconfig AS configuracion,
            coalesce((SELECT bool_or(a.grantee = 0) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), false) AS ejecuta_public
       FROM pg_catalog.pg_trigger t
       JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
       JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgname = $1 AND NOT t.tgisinternal AND c.relnamespace = 'public'::pg_catalog.regnamespace`,
    [nombre],
  );
  return rows[0] as TriggerDeRestriccionLeido | undefined;
}
