import type { MiPago, PagoEntrenador } from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { fechaDeBase, fechaDeBaseONula } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';

/**
 * La lectura de los pagos a entrenadores (spec 019, criterios 8, 19 y 20), con una consulta por operación y dentro de la transacción de quien llama: sin Nest, sin bloqueos (salvo `bloquearPago`, que
 * pide quien anula), sin escribir y sin auditar. Los montos salen de la base como texto y nunca pasan por `number`; el periodo, como `AAAA-MM`; las fechas, como `AAAA-MM-DD`. De cada persona, solo el
 * id, los nombres y los apellidos (nunca el DNI, RNF-05). «Mis pagos» no hace `JOIN` a la caja ni a otros usuarios: lo que no lee no puede mostrarlo.
 */

interface FilaDePago {
  id: string;
  periodo: string;
  monto: string;
  fecha_pago: string;
  concepto: string;
  origen: PagoEntrenador['origen'];
  estado: PagoEntrenador['estado'];
  registrado_en: Date;
  anulado_en: Date | null;
  motivo_anulacion: string | null;
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  entrenador_activo: boolean;
  registrado_por_id: string;
  registrado_por_nombres: string;
  registrado_por_apellidos: string;
  anulado_por_id: string | null;
  anulado_por_nombres: string | null;
  anulado_por_apellidos: string | null;
  caja_id: string | null;
  caja_fecha: string | null;
  movimiento_numero: number | null;
}

/** El pago con las personas y el movimiento de la caja, de `pagos_entrenadores` y de la academia de la transacción. */
const SELECCION_DEL_PAGO = sql`
  SELECT p.id::text AS id, to_char(p.periodo, 'YYYY-MM') AS periodo, p.monto::text AS monto, to_char(p.fecha_pago, 'YYYY-MM-DD') AS fecha_pago,
         p.concepto, p.origen::text AS origen, p.estado::text AS estado, p.registrado_en, p.anulado_en, p.motivo_anulacion,
         e.id::text AS entrenador_id, e.nombres AS entrenador_nombres, e.apellidos AS entrenador_apellidos, (e.estado = 'ACTIVO'::estado_usuario) AS entrenador_activo,
         r.id::text AS registrado_por_id, r.nombres AS registrado_por_nombres, r.apellidos AS registrado_por_apellidos,
         a.id::text AS anulado_por_id, a.nombres AS anulado_por_nombres, a.apellidos AS anulado_por_apellidos,
         c.id::text AS caja_id, to_char(c.fecha, 'YYYY-MM-DD') AS caja_fecha, m.numero::int AS movimiento_numero
    FROM pagos_entrenadores p
    JOIN usuarios e ON e.academia_id = p.academia_id AND e.id = p.entrenador_id
    JOIN usuarios r ON r.academia_id = p.academia_id AND r.id = p.registrado_por
    LEFT JOIN usuarios a ON a.academia_id = p.academia_id AND a.id = p.anulado_por
    LEFT JOIN movimientos_caja m ON m.academia_id = p.academia_id AND m.id = p.movimiento_caja_id
    LEFT JOIN cajas c ON c.academia_id = m.academia_id AND c.id = m.caja_id`;

/** El orden de las dos listas (criterio 19): periodo, fecha de pago y registro del más reciente al más antiguo, y el id para que sea estable. */
const ORDEN_DE_LOS_PAGOS = sql`ORDER BY p.periodo DESC, p.fecha_pago DESC, p.registrado_en DESC, p.id`;

function pagoDeFila(fila: FilaDePago): PagoEntrenador {
  const anuladoEn = fechaDeBaseONula(fila.anulado_en);
  return {
    id: fila.id,
    entrenador: {
      id: fila.entrenador_id,
      nombres: fila.entrenador_nombres,
      apellidos: fila.entrenador_apellidos,
      activo: fila.entrenador_activo,
    },
    periodo: fila.periodo,
    monto: aTextoMonto(fila.monto),
    fechaPago: fila.fecha_pago,
    concepto: fila.concepto,
    origen: fila.origen,
    estado: fila.estado,
    movimientoCaja:
      fila.caja_id === null || fila.caja_fecha === null || fila.movimiento_numero === null
        ? null
        : { cajaId: fila.caja_id, fecha: fila.caja_fecha, numero: fila.movimiento_numero },
    registradoPor: {
      id: fila.registrado_por_id,
      nombres: fila.registrado_por_nombres,
      apellidos: fila.registrado_por_apellidos,
    },
    registradoEn: fechaDeBase(fila.registrado_en).toISOString(),
    anulacion:
      anuladoEn === null || fila.anulado_por_id === null
        ? null
        : {
            anuladoPor: {
              id: fila.anulado_por_id,
              nombres: fila.anulado_por_nombres ?? '',
              apellidos: fila.anulado_por_apellidos ?? '',
            },
            anuladoEn: anuladoEn.toISOString(),
            motivo: fila.motivo_anulacion ?? '',
          },
  };
}

/** El pago `id` de la academia de la transacción tal como está ahora, o `null` si no existe en ella. Sin bloqueos. */
export async function leerPago(tx: TransaccionAcademia, id: string): Promise<PagoEntrenador | null> {
  const filas = await tx.cliente.$queryRaw<FilaDePago[]>`
    ${SELECCION_DEL_PAGO}
   WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = ${id}::uuid`;
  const fila = filas[0];
  return fila ? pagoDeFila(fila) : null;
}

/** Lo que la clave de idempotencia ya guardó (criterio 14): el pedido original, para compararlo con el nuevo. */
export interface PagoPrevio {
  readonly id: string;
  readonly entrenadorId: string;
  readonly periodo: string;
  readonly monto: string;
  readonly concepto: string;
  readonly origen: PagoEntrenador['origen'];
  readonly fechaPago: string;
}

/** El pago de la academia con esa clave, o `null`. Sin bloqueos: quien llama ya tiene la fila del actor, que serializa los envíos con la misma clave. */
export async function leerPagoPorClave(tx: TransaccionAcademia, clave: string): Promise<PagoPrevio | null> {
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      entrenador_id: string;
      periodo: string;
      monto: string;
      concepto: string;
      origen: PagoEntrenador['origen'];
      fecha_pago: string;
    }[]
  >`
    SELECT id::text AS id, entrenador_id::text AS entrenador_id, to_char(periodo, 'YYYY-MM') AS periodo, monto::text AS monto, concepto,
           origen::text AS origen, to_char(fecha_pago, 'YYYY-MM-DD') AS fecha_pago
      FROM pagos_entrenadores
     WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave}::uuid`;
  const fila = filas[0];
  return fila
    ? {
        id: fila.id,
        entrenadorId: fila.entrenador_id,
        periodo: fila.periodo,
        monto: fila.monto,
        concepto: fila.concepto,
        origen: fila.origen,
        fechaPago: fila.fecha_pago,
      }
    : null;
}

/** La fila de un pago bloqueada para anularlo. */
export interface PagoBloqueado {
  readonly id: string;
  readonly estado: 'CANCELADO' | 'ANULADO';
  readonly registradoEn: Date;
}

/**
 * El pago `id` de la academia, con `FOR UPDATE` (el segundo en el orden de bloqueos, después de `usuarios`; DT-8), o `null` si no existe en ella. Quien llama ya comprobó que `id` es un UUID. Con dos anulaciones a la
 * vez, la segunda espera y, al seguir, ve el estado que dejó la primera.
 */
export async function bloquearPago(tx: TransaccionAcademia, id: string): Promise<PagoBloqueado | null> {
  const filas = await tx.cliente.$queryRaw<{ id: string; estado: 'CANCELADO' | 'ANULADO'; registrado_en: Date }[]>`
    SELECT id::text AS id, estado::text AS estado, registrado_en
      FROM pagos_entrenadores
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  return fila ? { id: fila.id, estado: fila.estado, registradoEn: fechaDeBase(fila.registrado_en) } : null;
}

/** Los filtros del listado del administrador: el rango de meses `AAAA-MM`, el entrenador y, para los reportes (033), el estado. */
export interface FiltroDeListadoDePagos {
  readonly desde: string;
  readonly hasta: string;
  readonly entrenadorId?: string | undefined;
  /** Sin él, los pagos en cualquier estado (la pantalla de la 019); R14 pide solo los `CANCELADO`. */
  readonly estado?: PagoEntrenador['estado'] | undefined;
}

function condicionesDelListado(tx: TransaccionAcademia, filtro: FiltroDeListadoDePagos): Fragmento {
  const delEntrenador: Fragmento =
    filtro.entrenadorId === undefined ? vacio : sql`AND p.entrenador_id = ${filtro.entrenadorId}::uuid`;
  const delEstado: Fragmento =
    filtro.estado === undefined ? vacio : sql`AND p.estado = ${filtro.estado}::estado_pago_entrenador`;
  return sql`p.academia_id = ${tx.academiaId}::uuid
     AND p.periodo BETWEEN ${`${filtro.desde}-01`}::date AND ${`${filtro.hasta}-01`}::date
     ${delEntrenador}
     ${delEstado}`;
}

/**
 * El listado del administrador (criterio 19): los pagos de la academia con `periodo` entre `desde` y `hasta` (`AAAA-MM`), de todos los entrenadores o del indicado, y, si se pide (el reporte R14 de la 033), solo los de un estado.
 */
export async function listarPagos(tx: TransaccionAcademia, filtro: FiltroDeListadoDePagos): Promise<PagoEntrenador[]> {
  const filas = await tx.cliente.$queryRaw<FilaDePago[]>`
    ${SELECCION_DEL_PAGO}
   WHERE ${condicionesDelListado(tx, filtro)}
   ${ORDEN_DE_LOS_PAGOS}`;
  return filas.map(pagoDeFila);
}

/** Cuántos pagos tendría `listarPagos` con el mismo filtro (para el tope de filas de los reportes, antes de traer el detalle). */
export async function contarPagos(tx: TransaccionAcademia, filtro: FiltroDeListadoDePagos): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad FROM pagos_entrenadores p WHERE ${condicionesDelListado(tx, filtro)}`;
  return fila?.cantidad ?? 0;
}

/**
 * «Mis pagos» (criterio 20): todos los pagos del entrenador `entrenadorId` (el de la sesión), solo con lo que él ve: sin el origen, la caja, quién registró ni el motivo de una anulación. No hace `JOIN` con
 * ninguna otra tabla.
 */
export async function listarMisPagos(tx: TransaccionAcademia, entrenadorId: string): Promise<MiPago[]> {
  const filas = await tx.cliente.$queryRaw<
    { id: string; periodo: string; monto: string; fecha_pago: string; concepto: string; estado: MiPago['estado'] }[]
  >`
    SELECT p.id::text AS id, to_char(p.periodo, 'YYYY-MM') AS periodo, p.monto::text AS monto, to_char(p.fecha_pago, 'YYYY-MM-DD') AS fecha_pago,
           p.concepto, p.estado::text AS estado
      FROM pagos_entrenadores p
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.entrenador_id = ${entrenadorId}::uuid
     ${ORDEN_DE_LOS_PAGOS}`;
  return filas.map((fila) => ({
    id: fila.id,
    periodo: fila.periodo,
    monto: aTextoMonto(fila.monto),
    fechaPago: fila.fecha_pago,
    concepto: fila.concepto,
    estado: fila.estado,
  }));
}
