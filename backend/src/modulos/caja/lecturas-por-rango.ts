import type { ConceptoMovimiento, EstadoCaja, MetodoPago } from '@aquagestion/contratos';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { alcanceDeCajas, condicionDeAlcance } from './alcance';

/**
 * Las lecturas de la caja por rango de fechas para los reportes de dinero (spec 033, DT-3): los ingresos (agregados y con detalle), los egresos y las cajas con su cierre
 * vigente. Solo lectura: corren en la transacción de quien llama (`REPEATABLE READ`, sin `FOR UPDATE` ni auditoría) y todas llevan `academia_id = tx.academiaId` en cada tabla,
 * además de la RLS. «Fecha» es la de la caja (la de Lima de su apertura, 030): todo movimiento pertenece a la fecha de su caja. Todas reciben el alcance de quien lee
 * (`condicionDeAlcance`, la misma del historial y del resumen del día) y, opcional, la persona (`cajas.abierta_por`, DT-14). Los montos salen como texto (`numeric`) y se suman
 * con `Decimal` fuera de la base: nunca pasan por `number`.
 */

/** Quién lee y de quién son las cajas que se piden. */
export interface AlcanceDeLectura {
  readonly rol: string;
  readonly usuarioId: string;
  /** Solo las cajas que abrió esta persona (el filtro `personaId`). */
  readonly personaId?: string | undefined;
}

export interface RangoDeLectura {
  readonly desde: string;
  readonly hasta: string;
}

/** Los filtros de los ingresos (R1) además del rango y del alcance. */
export interface FiltrosDeIngresosPorRango extends AlcanceDeLectura, RangoDeLectura {
  readonly metodo?: MetodoPago | undefined;
  readonly concepto?: ConceptoMovimiento | undefined;
  readonly planId?: string | undefined;
}

export interface FiltrosDeEgresosPorRango extends AlcanceDeLectura, RangoDeLectura {
  readonly concepto?: ConceptoMovimiento | undefined;
}

/**
 * El alcance y, opcional, la persona. Con `SU_CAJA` el filtro por persona no se aplica: el acceso de los reportes ya exigió que sea la propia (criterio 7 e) y el alcance limita
 * a las cajas que abrió o cerró; agregar `abierta_por` le quitaría las que solo cerró (cajas de antes de la 030).
 */
const alcanceYPersona = (f: AlcanceDeLectura): Fragmento =>
  sql`${condicionDeAlcance(f.rol, f.usuarioId)} ${
    f.personaId === undefined || alcanceDeCajas(f.rol) === 'SU_CAJA'
      ? vacio
      : sql`AND c.abierta_por = ${f.personaId}::uuid`
  }`;

/** Las uniones de un ingreso con su pago y su cobro (un ingreso, una fila, sean cuantos sean sus meses); cada tabla con la academia de la transacción. */
const unionesDelIngreso = (tx: TransaccionAcademia): Fragmento => sql`
      LEFT JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN cobros co ON co.academia_id = c.academia_id AND co.id = p.cobro_id AND co.academia_id = ${tx.academiaId}::uuid`;

/** Los filtros de un ingreso: método, concepto y plan. */
function filtrosDelIngreso(f: FiltrosDeIngresosPorRango): Fragmento {
  return sql`${f.metodo === undefined ? vacio : sql`AND m.metodo = ${f.metodo}::metodo_pago`}
       ${f.concepto === undefined ? vacio : sql`AND m.concepto = ${f.concepto}::concepto_movimiento_caja`}
       ${f.planId === undefined ? vacio : sql`AND co.plan_id = ${f.planId}::uuid`}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ingresos agregados (R1)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaDeIngresoAgregado {
  readonly fecha: string;
  readonly concepto: ConceptoMovimiento;
  readonly metodo: MetodoPago;
  readonly monto: string;
  readonly cantidad: number;
}

/** Los ingresos del rango por día de la caja, concepto y método (a lo más 366 × 4 × 3 filas), con todos los filtros a la vez. */
export async function leerIngresosAgregadosPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeIngresosPorRango,
): Promise<FilaDeIngresoAgregado[]> {
  return tx.cliente.$queryRaw<FilaDeIngresoAgregado[]>`
    SELECT c.fecha::text AS fecha, m.concepto::text AS concepto, m.metodo::text AS metodo,
           sum(m.monto)::text AS monto, count(*)::int AS cantidad
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      ${unionesDelIngreso(tx)}
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
       ${filtrosDelIngreso(filtros)}
     GROUP BY c.fecha, m.concepto, m.metodo
     ORDER BY c.fecha, m.concepto, m.metodo`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Egresos agregados (R1)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaDeEgresoAgregado {
  readonly concepto: ConceptoMovimiento;
  readonly monto: string;
  readonly cantidad: number;
}

/** Los egresos del rango por concepto (siempre en efectivo): el egreso menor, el pago a un entrenador desde caja y el ajuste de egreso. */
export async function leerEgresosAgregadosPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeEgresosPorRango,
): Promise<FilaDeEgresoAgregado[]> {
  return tx.cliente.$queryRaw<FilaDeEgresoAgregado[]>`
    SELECT m.concepto::text AS concepto, sum(m.monto)::text AS monto, count(*)::int AS cantidad
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'EGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
       ${filtros.concepto === undefined ? vacio : sql`AND m.concepto = ${filtros.concepto}::concepto_movimiento_caja`}
     GROUP BY m.concepto
     ORDER BY m.concepto`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cobros con el monto ajustado (R1 y R9; 039, criterios 12 y 13)
// ---------------------------------------------------------------------------------------------------------------------

/** Los filtros de los cobros ajustados: los de los ingresos y, opcional, quién ajustó (R9). */
export interface FiltrosDeCobrosAjustados extends FiltrosDeIngresosPorRango {
  readonly ajustadoPorId?: string | undefined;
}

/** Lo que R1 suma de cada cobro ajustado: lo cobrado y lo que se había calculado. */
export interface FilaDeMontosAjustados {
  readonly monto: string;
  readonly monto_calculado: string;
}

/** Un cobro ajustado con lo que muestra R9, por la fecha de la caja en que entró. Nunca el DNI ni el comprobante. */
export interface FilaDeCobroAjustado extends FilaDeMontosAjustados {
  readonly fecha: string;
  readonly concepto: ConceptoMovimiento;
  readonly metodo: MetodoPago;
  readonly alumno_nombres: string;
  readonly alumno_apellidos: string;
  readonly plan: string;
  /** El primer mes del cobro (`AAAA-MM`) y cuántos meses cubre. */
  readonly mes: string;
  readonly meses: number;
  readonly motivo: string;
  readonly ajustado_por_id: string;
  readonly ajustado_por_nombres: string;
  readonly ajustado_por_apellidos: string;
}

/**
 * Los cobros ajustados: ingresos cuyo pago está confirmado y cuyo cobro tiene un monto ajustado, del rango, del alcance y con los filtros. Es el único fragmento que decide qué
 * es un cobro ajustado: lo usan R1 (`ajustes`) y R9, así que no pueden divergir. El pago y el cobro de cada ingreso se buscan por su llave, uno por uno (`LATERAL … OFFSET 0`):
 * sin estadísticas, el planificador cruzaba todos los pagos con todos los movimientos (21 s con 5 000 cobros).
 */
function cobrosAjustadosDesde(
  tx: TransaccionAcademia,
  filtros: FiltrosDeCobrosAjustados,
  uniones: Fragmento = vacio,
): Fragmento {
  return sql`
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      CROSS JOIN LATERAL (
        SELECT p.alumno_id, p.cobro_id FROM pagos p
         WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = m.pago_id AND p.estado = 'CONFIRMADO'::estado_pago
        OFFSET 0
      ) p
      CROSS JOIN LATERAL (
        SELECT co.plan_id, co.anio, co.mes, co.meses, co.monto_calculado, co.motivo_ajuste, co.ajustado_por FROM cobros co
         WHERE co.academia_id = ${tx.academiaId}::uuid AND co.id = p.cobro_id AND co.monto_ajustado IS NOT NULL
        OFFSET 0
      ) co
      ${uniones}
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
       ${filtrosDelIngreso(filtros)}
       ${filtros.ajustadoPorId === undefined ? vacio : sql`AND co.ajustado_por = ${filtros.ajustadoPorId}::uuid`}`;
}

/** Lo cobrado y lo calculado de cada cobro ajustado del rango, para los totales de R1. */
export async function leerMontosAjustadosPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeCobrosAjustados,
): Promise<FilaDeMontosAjustados[]> {
  return tx.cliente.$queryRaw<FilaDeMontosAjustados[]>`
    SELECT m.monto::text AS monto, co.monto_calculado::text AS monto_calculado ${cobrosAjustadosDesde(tx, filtros)}`;
}

/** Cuántos cobros ajustados hay en el rango (para el tope de filas, antes de traer el detalle). */
export async function contarCobrosAjustadosPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeCobrosAjustados,
): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad ${cobrosAjustadosDesde(tx, filtros)}`;
  return fila?.cantidad ?? 0;
}

/** Los cobros ajustados uno por uno, por fecha de la caja, hora y número de movimiento. */
export async function leerCobrosAjustadosPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeCobrosAjustados,
): Promise<FilaDeCobroAjustado[]> {
  const uniones = sql`
      JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = p.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = co.plan_id AND pl.academia_id = ${tx.academiaId}::uuid
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = co.ajustado_por AND u.academia_id = ${tx.academiaId}::uuid`;
  return tx.cliente.$queryRaw<FilaDeCobroAjustado[]>`
    SELECT c.fecha::text AS fecha, m.concepto::text AS concepto, m.metodo::text AS metodo, m.monto::text AS monto,
           co.monto_calculado::text AS monto_calculado, co.motivo_ajuste AS motivo,
           lpad(co.anio::text, 4, '0') || '-' || lpad(co.mes::text, 2, '0') AS mes, co.meses::int AS meses,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, pl.nombre AS plan,
           u.id::text AS ajustado_por_id, u.nombres AS ajustado_por_nombres, u.apellidos AS ajustado_por_apellidos
      ${cobrosAjustadosDesde(tx, filtros, uniones)}
     ORDER BY c.fecha, m.registrado_en, m.numero, c.id`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ingresos con detalle (R2)
// ---------------------------------------------------------------------------------------------------------------------

/** Cuántos ingresos hay en el rango (para el tope de filas, antes de traer el detalle). */
export async function contarIngresosPorRango(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}`;
  return fila?.cantidad ?? 0;
}

export interface FilaDeCobro {
  readonly fecha: string;
  /** `HH:MM` de Lima del instante del movimiento. */
  readonly hora: string;
  readonly numero: number;
  readonly persona_nombres: string;
  readonly persona_apellidos: string;
  readonly concepto: ConceptoMovimiento;
  readonly metodo: MetodoPago;
  readonly monto: string;
  readonly alumno_nombres: string | null;
  readonly alumno_apellidos: string | null;
  readonly plan: string | null;
  /** El primer mes `AAAA-MM` y cuántos: los del cobro, o el mes de la fecha de la clase particular (uno). */
  readonly mes: string | null;
  readonly meses: number | null;
  readonly numero_operacion: string | null;
  readonly detalle: string | null;
}

/**
 * Los ingresos del rango uno por uno, por fecha de la caja, hora y número de movimiento, con la persona de la caja, el alumno, el plan, los meses del cobro (o el de la fecha
 * de la clase particular), el número de operación que escribió la persona y, en un ajuste, su motivo. Nunca el DNI, el comprobante ni la forma normalizada del número.
 */
export async function leerIngresosConDetallePorRango(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<FilaDeCobro[]> {
  return tx.cliente.$queryRaw<FilaDeCobro[]>`
    SELECT c.fecha::text AS fecha, to_char(m.registrado_en AT TIME ZONE 'America/Lima', 'HH24:MI') AS hora, m.numero::int AS numero,
           u.nombres AS persona_nombres, u.apellidos AS persona_apellidos,
           m.concepto::text AS concepto, m.metodo::text AS metodo, m.monto::text AS monto,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, pl.nombre AS plan,
           CASE WHEN co.id IS NOT NULL THEN lpad(co.anio::text, 4, '0') || '-' || lpad(co.mes::text, 2, '0')
                WHEN cp.id IS NOT NULL THEN to_char(cp.fecha, 'YYYY-MM') END AS mes,
           CASE WHEN co.id IS NOT NULL THEN co.meses::int WHEN cp.id IS NOT NULL THEN 1 END AS meses,
           p.numero_operacion AS numero_operacion,
           CASE WHEN m.concepto = 'AJUSTE'::concepto_movimiento_caja THEN m.descripcion END AS detalle
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.abierta_por AND u.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = m.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN cobros co ON co.academia_id = c.academia_id AND co.id = p.cobro_id AND co.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = co.plan_id AND pl.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN clases_particulares cp ON cp.academia_id = c.academia_id AND cp.id = p.clase_particular_id AND cp.academia_id = ${tx.academiaId}::uuid
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
     ORDER BY c.fecha, m.registrado_en, m.numero, c.id`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cajas con su cierre vigente (R3)
// ---------------------------------------------------------------------------------------------------------------------

/** Cuántas cajas hay en el rango (para el tope de filas). */
export async function contarCajasPorRango(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad
      FROM cajas c
     WHERE c.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       ${alcanceYPersona(filtros)}`;
  return fila?.cantidad ?? 0;
}

export interface FilaDeCajaDelRango {
  readonly id: string;
  readonly estado: EstadoCaja;
  readonly fecha: string;
  readonly abierta_en: Date;
  readonly monto_inicial: string;
  readonly persona_nombres: string;
  readonly persona_apellidos: string;
  readonly ingresos_efectivo: string;
  readonly ingresos_yape: string;
  readonly ingresos_transferencia: string;
  readonly egresos_efectivo: string;
  readonly cierre_monto_declarado: string | null;
  readonly cierre_esperado_efectivo: string | null;
  readonly cierre_ingresos_yape: string | null;
  readonly cierre_ingresos_transferencia: string | null;
  readonly cierre_declarado_yape: string | null;
  readonly cierre_declarado_transferencia: string | null;
  readonly cierre_recibido_por: string | null;
  readonly cierre_tardio: boolean | null;
  readonly cierre_observacion: string | null;
  readonly cierre_cerrado_por_nombres: string | null;
  readonly cierre_cerrado_por_apellidos: string | null;
  readonly cierre_cerrado_en: Date | null;
}

/**
 * Las cajas visibles con fecha en el rango, por fecha, hora de apertura e id, con sus montos de ahora (la misma cuenta del resumen del día y del historial) y su cierre
 * vigente, el que no se reabrió (`reabierto_en IS NULL`), o ninguno si la caja sigue abierta.
 */
export async function leerCajasPorRango(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<FilaDeCajaDelRango[]> {
  return tx.cliente.$queryRaw<FilaDeCajaDelRango[]>`
    SELECT c.id::text AS id, c.estado::text AS estado, c.fecha::text AS fecha, c.abierta_en AS abierta_en, c.monto_inicial::text AS monto_inicial,
           u.nombres AS persona_nombres, u.apellidos AS persona_apellidos,
           s.ingresos_efectivo::text AS ingresos_efectivo, s.ingresos_yape::text AS ingresos_yape,
           s.ingresos_transferencia::text AS ingresos_transferencia, s.egresos_efectivo::text AS egresos_efectivo,
           uc.monto_declarado::text AS cierre_monto_declarado, uc.esperado_efectivo::text AS cierre_esperado_efectivo,
           uc.ingresos_yape::text AS cierre_ingresos_yape, uc.ingresos_transferencia::text AS cierre_ingresos_transferencia,
           uc.declarado_yape::text AS cierre_declarado_yape, uc.declarado_transferencia::text AS cierre_declarado_transferencia,
           uc.recibido_por AS cierre_recibido_por, uc.tardio AS cierre_tardio, uc.observacion AS cierre_observacion,
           uc.nombres AS cierre_cerrado_por_nombres, uc.apellidos AS cierre_cerrado_por_apellidos, uc.cerrado_en AS cierre_cerrado_en
      FROM cajas c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.abierta_por AND u.academia_id = ${tx.academiaId}::uuid
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'EFECTIVO'::metodo_pago), 0) AS ingresos_efectivo,
               coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'YAPE'::metodo_pago), 0) AS ingresos_yape,
               coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'TRANSFERENCIA'::metodo_pago), 0) AS ingresos_transferencia,
               coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'EGRESO'::tipo_movimiento_caja), 0) AS egresos_efectivo
          FROM movimientos_caja m
         WHERE m.academia_id = c.academia_id AND m.caja_id = c.id AND m.academia_id = ${tx.academiaId}::uuid
      ) s
      LEFT JOIN LATERAL (
        SELECT k.monto_declarado, k.esperado_efectivo, k.ingresos_yape, k.ingresos_transferencia, k.declarado_yape, k.declarado_transferencia,
               k.recibido_por, k.tardio, k.observacion, k.cerrado_en, cp.nombres, cp.apellidos
          FROM cierres_caja k
          JOIN usuarios cp ON cp.academia_id = k.academia_id AND cp.id = k.cerrado_por AND cp.academia_id = ${tx.academiaId}::uuid
         WHERE k.academia_id = c.academia_id AND k.caja_id = c.id AND k.reabierto_en IS NULL AND k.academia_id = ${tx.academiaId}::uuid
         ORDER BY k.numero DESC
         LIMIT 1
      ) uc ON true
     WHERE c.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       ${alcanceYPersona(filtros)}
     ORDER BY c.fecha, c.abierta_en, c.id`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Inscripciones en línea pagadas (044)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Las inscripciones en línea pagadas por Yape o transferencia (spec 044, criterios 5 a 7): el ingreso de una inscripción en una caja con fecha en el rango, cuyo pago está
 * confirmado y cuyo cobro es de una solicitud que la persona envió sola (`registrada_por` nulo). Es el único fragmento que decide qué entra: lo usan el conteo por día y
 * el detalle. Parte de la caja, como R9, y busca el pago, el cobro y la solicitud por su llave, uno por uno (`LATERAL … OFFSET 0`, ver `cobrosAjustadosDesde`). Un cobro
 * tiene como mucho un pago confirmado y un pago entra una sola vez a la caja: una fila por inscripción, sean cuantos sean sus meses.
 */
function inscripcionesEnLineaDesde(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
  uniones: Fragmento = vacio,
): Fragmento {
  return sql`
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      CROSS JOIN LATERAL (
        SELECT p.alumno_id, p.cobro_id, p.registrado_en, p.registrado_por, p.verificado_por, p.numero_operacion, p.fecha_operacion,
               p.comprobante_clave
          FROM pagos p
         WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = m.pago_id AND p.estado = 'CONFIRMADO'::estado_pago
        OFFSET 0
      ) p
      CROSS JOIN LATERAL (
        SELECT co.solicitud_id, co.plan_id, co.anio, co.mes, co.meses FROM cobros co
         WHERE co.academia_id = ${tx.academiaId}::uuid AND co.id = p.cobro_id
        OFFSET 0
      ) co
      CROSS JOIN LATERAL (
        SELECT s.id FROM solicitudes_inscripcion s
         WHERE s.academia_id = ${tx.academiaId}::uuid AND s.id = co.solicitud_id AND s.registrada_por IS NULL
        OFFSET 0
      ) s
      ${uniones}
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       AND m.concepto = 'INSCRIPCION'::concepto_movimiento_caja
       AND m.metodo IN ('YAPE'::metodo_pago, 'TRANSFERENCIA'::metodo_pago)
       ${alcanceYPersona(filtros)}`;
}

/** Cuántas inscripciones en línea pagadas hay en cada día del rango (solo los días con alguna), en orden. Para los topes y las partes del archivo. */
export async function contarInscripcionesEnLineaPorDia(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<{ fecha: string; cantidad: number }[]> {
  return tx.cliente.$queryRaw<{ fecha: string; cantidad: number }[]>`
    SELECT c.fecha::text AS fecha, count(*)::int AS cantidad ${inscripcionesEnLineaDesde(tx, filtros)}
     GROUP BY c.fecha
     ORDER BY c.fecha`;
}

/**
 * Una inscripción en línea pagada con lo que muestra el reporte (044, criterio 10): es la única lectura de los reportes con el DNI y un celular. Las claves de los
 * archivos no salen de la API: solo sirven para leer las imágenes del archivo.
 */
export interface FilaDeInscripcionEnLinea {
  readonly fecha: string;
  readonly enviado_en: Date;
  readonly alumno_nombres: string;
  readonly alumno_apellidos: string;
  readonly dni: string;
  readonly apoderado_nombres: string | null;
  readonly apoderado_apellidos: string | null;
  /** El del apoderado o, sin él, el del alumno. */
  readonly celular: string;
  readonly plan: string;
  /** El primer mes del cobro (`AAAA-MM`) y cuántos meses cubre. */
  readonly mes: string;
  readonly meses: number;
  readonly metodo: 'YAPE' | 'TRANSFERENCIA';
  readonly numero_operacion: string;
  readonly fecha_operacion: string;
  readonly monto: string;
  /** El comprobante lo registró recepción (WhatsApp o mostrador) y no la persona desde su enlace. */
  readonly enviado_por_recepcion: boolean;
  readonly verificado_por_nombres: string;
  readonly verificado_por_apellidos: string;
  readonly comprobante_clave: string;
  readonly foto_clave: string | null;
}

/** Las inscripciones en línea pagadas del rango una por una, por fecha de la caja, hora del ingreso y número de movimiento. */
export async function leerInscripcionesEnLineaPorRango(
  tx: TransaccionAcademia,
  filtros: AlcanceDeLectura & RangoDeLectura,
): Promise<FilaDeInscripcionEnLinea[]> {
  const uniones = sql`
      JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = p.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN apoderados ap ON ap.academia_id = c.academia_id AND ap.alumno_id = a.id AND ap.academia_id = ${tx.academiaId}::uuid
      JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = co.plan_id AND pl.academia_id = ${tx.academiaId}::uuid
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = p.verificado_por AND u.academia_id = ${tx.academiaId}::uuid`;
  return tx.cliente.$queryRaw<FilaDeInscripcionEnLinea[]>`
    SELECT c.fecha::text AS fecha, p.registrado_en AS enviado_en, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos,
           a.dni AS dni, ap.nombres AS apoderado_nombres, ap.apellidos AS apoderado_apellidos, coalesce(ap.telefono, a.telefono) AS celular,
           pl.nombre AS plan, lpad(co.anio::text, 4, '0') || '-' || lpad(co.mes::text, 2, '0') AS mes, co.meses::int AS meses,
           m.metodo::text AS metodo, p.numero_operacion AS numero_operacion, p.fecha_operacion::text AS fecha_operacion,
           m.monto::text AS monto, p.registrado_por IS NOT NULL AS enviado_por_recepcion,
           u.nombres AS verificado_por_nombres, u.apellidos AS verificado_por_apellidos,
           p.comprobante_clave AS comprobante_clave, a.foto_clave AS foto_clave
      ${inscripcionesEnLineaDesde(tx, filtros, uniones)}
     ORDER BY c.fecha, m.registrado_en, m.numero, c.id`;
}
