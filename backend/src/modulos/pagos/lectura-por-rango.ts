import type { EstadoDePagoDeReporte } from '@aquagestion/contratos';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';

/**
 * La lectura de los pagos por Yape y transferencia sin confirmar para el reporte R8 (spec 033b, criterios 27 y 28): los pagos `PENDIENTE_VERIFICACION` y `RECHAZADO`, de un cobro o
 * de clase particular, cuyo envío (`registrado_en`) cae en un rango de instantes. Solo lectura: corre en la transacción de quien llama (`REPEATABLE READ`, sin `FOR UPDATE` ni
 * auditoría) y cada tabla lleva `academia_id = tx.academiaId`, además de la RLS. Los montos salen como texto y nunca pasan por `number`. De cada persona, solo nombres y
 * apellidos: nunca el DNI, la clave o imagen del comprobante, la IP, el token de seguimiento ni la forma normalizada del número de operación (criterio 9).
 */

/** Qué pagos y de quién: el rango de envío como instantes (`[desde, hasta)`, ya calculados en Lima), el estado opcional y, con `SU_CAJA`, quién lee. */
export interface FiltroDePagosPorVerificar {
  /** El primer instante del día `desde` en Lima. */
  readonly desde: Date;
  /** El primer instante del día siguiente a `hasta` en Lima (excluido). */
  readonly hastaExclusivo: Date;
  readonly estado?: EstadoDePagoDeReporte | undefined;
  /**
   * Con un valor (el alcance `SU_CAJA`, criterio 8), los pendientes de todos y solo los rechazados que rechazó esa persona (`verificado_por`). Sin él (`TODO`), todos.
   */
  readonly soloRechazadosPor?: string | undefined;
}

/** La fila de un pago sin confirmar, con lo que muestra R8. */
export interface FilaDePagoPorVerificar {
  readonly enviado_en: Date;
  readonly metodo: 'YAPE' | 'TRANSFERENCIA';
  readonly estado: EstadoDePagoDeReporte;
  readonly monto: string;
  readonly alumno_nombres: string;
  readonly alumno_apellidos: string;
  readonly concepto: 'INSCRIPCION' | 'MENSUALIDAD' | 'CLASE_PARTICULAR';
  /** El primer mes `AAAA-MM` y cuántos: los del cobro, o el mes de la fecha de la clase particular (uno). */
  readonly mes: string | null;
  readonly meses: number | null;
  readonly numero_operacion: string | null;
  readonly fecha_operacion: string | null;
  readonly verificado_por_nombres: string | null;
  readonly verificado_por_apellidos: string | null;
  readonly verificado_en: Date | null;
  readonly motivo_rechazo: string | null;
}

/** Los pagos de Yape o transferencia sin confirmar del rango y del alcance, con el estado pedido (los dos, sin él). */
function condiciones(tx: TransaccionAcademia, filtro: FiltroDePagosPorVerificar): Fragmento {
  const estados: Fragmento =
    filtro.estado === undefined
      ? sql`p.estado IN ('PENDIENTE_VERIFICACION'::estado_pago, 'RECHAZADO'::estado_pago)`
      : sql`p.estado = ${filtro.estado}::estado_pago`;
  const delAlcance: Fragmento =
    filtro.soloRechazadosPor === undefined
      ? vacio
      : sql`AND (p.estado = 'PENDIENTE_VERIFICACION'::estado_pago OR p.verificado_por = ${filtro.soloRechazadosPor}::uuid)`;
  return sql`p.academia_id = ${tx.academiaId}::uuid
     AND p.metodo <> 'EFECTIVO'::metodo_pago
     AND ${estados}
     AND p.registrado_en >= ${filtro.desde}::timestamptz AND p.registrado_en < ${filtro.hastaExclusivo}::timestamptz
     ${delAlcance}`;
}

/** Cuántos pagos trae `leerPagosPorVerificarPorRango` con el mismo filtro (el tope de filas del reporte, antes de traer el detalle). */
export async function contarPagosPorVerificarPorRango(
  tx: TransaccionAcademia,
  filtro: FiltroDePagosPorVerificar,
): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad FROM pagos p WHERE ${condiciones(tx, filtro)}`;
  return fila?.cantidad ?? 0;
}

/** Los pagos del rango por envío y, a igual instante, por id (el orden es estable). Sin la bandeja de 200 de la 007: el reporte trae todos hasta el tope. */
export async function leerPagosPorVerificarPorRango(
  tx: TransaccionAcademia,
  filtro: FiltroDePagosPorVerificar,
): Promise<FilaDePagoPorVerificar[]> {
  return tx.cliente.$queryRaw<FilaDePagoPorVerificar[]>`
    SELECT p.registrado_en AS enviado_en, p.metodo::text AS metodo, p.estado::text AS estado, p.monto::text AS monto,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, p.concepto::text AS concepto,
           CASE WHEN co.id IS NOT NULL THEN lpad(co.anio::text, 4, '0') || '-' || lpad(co.mes::text, 2, '0')
                WHEN cp.id IS NOT NULL THEN to_char(cp.fecha, 'YYYY-MM') END AS mes,
           CASE WHEN co.id IS NOT NULL THEN co.meses::int WHEN cp.id IS NOT NULL THEN 1 END AS meses,
           p.numero_operacion AS numero_operacion, to_char(p.fecha_operacion, 'YYYY-MM-DD') AS fecha_operacion,
           CASE WHEN p.estado = 'RECHAZADO'::estado_pago THEN v.nombres END AS verificado_por_nombres,
           CASE WHEN p.estado = 'RECHAZADO'::estado_pago THEN v.apellidos END AS verificado_por_apellidos,
           CASE WHEN p.estado = 'RECHAZADO'::estado_pago THEN p.verificado_en END AS verificado_en,
           CASE WHEN p.estado = 'RECHAZADO'::estado_pago THEN p.motivo_rechazo END AS motivo_rechazo
      FROM pagos p
      JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN cobros co ON co.academia_id = p.academia_id AND co.id = p.cobro_id AND co.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id AND cp.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN usuarios v ON v.academia_id = p.academia_id AND v.id = p.verificado_por AND v.academia_id = ${tx.academiaId}::uuid
     WHERE ${condiciones(tx, filtro)}
     ORDER BY p.registrado_en, p.id`;
}
