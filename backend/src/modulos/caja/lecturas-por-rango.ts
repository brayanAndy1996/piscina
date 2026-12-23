import type { ConceptoMovimiento, EstadoCaja, MetodoPago, TipoDescuento } from '@aquagestion/contratos';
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
  /** El código ya normalizado (mayúsculas, sin espacios). */
  readonly codigo?: string | undefined;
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

/** Las uniones de un ingreso con su pago, su matrícula y el código; cada tabla con la academia de la transacción. */
const unionesDelIngreso = (tx: TransaccionAcademia): Fragmento => sql`
      LEFT JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN matriculas mt ON mt.academia_id = c.academia_id AND mt.id = p.matricula_id AND mt.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN descuentos d ON d.academia_id = c.academia_id AND d.id = mt.descuento_id AND d.academia_id = ${tx.academiaId}::uuid`;

/** Los filtros de un ingreso: método, concepto, plan y código. */
function filtrosDelIngreso(f: FiltrosDeIngresosPorRango): Fragmento {
  return sql`${f.metodo === undefined ? vacio : sql`AND m.metodo = ${f.metodo}::metodo_pago`}
       ${f.concepto === undefined ? vacio : sql`AND m.concepto = ${f.concepto}::concepto_movimiento_caja`}
       ${f.planId === undefined ? vacio : sql`AND mt.plan_id = ${f.planId}::uuid`}
       ${f.codigo === undefined ? vacio : sql`AND d.codigo = ${f.codigo}`}`;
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
// Descuentos de los ingresos (R1)
// ---------------------------------------------------------------------------------------------------------------------

/** Lo guardado en la matrícula de un ingreso con código, con las columnas de `FilaDeMatriculaConDescuento` de los pagos, y el monto del ingreso. */
export interface FilaDeIngresoConCodigo {
  readonly monto: string;
  readonly monto_calculado: string;
  readonly monto_ajustado: string | null;
  readonly precio_plan: string;
  readonly clases_por_mes_plan: number;
  readonly clases_totales: number;
  readonly descuento_codigo: string;
  readonly descuento_tipo: TipoDescuento;
  readonly descuento_valor: string;
}

/** Los ingresos del rango cuya matrícula usó un código (con todos los filtros), para sumar sus descuentos con las funciones de la 015. */
export async function leerIngresosConCodigoPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeIngresosPorRango,
): Promise<FilaDeIngresoConCodigo[]> {
  return tx.cliente.$queryRaw<FilaDeIngresoConCodigo[]>`
    SELECT m.monto::text AS monto, mt.monto_calculado::text AS monto_calculado, mt.monto_ajustado::text AS monto_ajustado,
           mt.precio_plan::text AS precio_plan, mt.clases_por_mes_plan::int AS clases_por_mes_plan, mt.clases_totales::int AS clases_totales,
           d.codigo AS descuento_codigo, mt.descuento_tipo::text AS descuento_tipo, mt.descuento_valor::text AS descuento_valor
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      JOIN matriculas mt ON mt.academia_id = c.academia_id AND mt.id = p.matricula_id AND mt.academia_id = ${tx.academiaId}::uuid
      JOIN descuentos d ON d.academia_id = c.academia_id AND d.id = mt.descuento_id AND d.academia_id = ${tx.academiaId}::uuid
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
       ${filtrosDelIngreso(filtros)}`;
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
  readonly mes: string | null;
  readonly numero_operacion: string | null;
  readonly detalle: string | null;
}

/**
 * Los ingresos del rango uno por uno, por fecha de la caja, hora y número de movimiento, con la persona de la caja, el alumno, el plan, el mes de la matrícula (o de la fecha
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
           CASE WHEN mt.id IS NOT NULL THEN lpad(mt.anio::text, 4, '0') || '-' || lpad(mt.mes::text, 2, '0')
                WHEN cp.id IS NOT NULL THEN to_char(cp.fecha, 'YYYY-MM') END AS mes,
           p.numero_operacion AS numero_operacion,
           CASE WHEN m.concepto = 'AJUSTE'::concepto_movimiento_caja THEN m.descripcion END AS detalle
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.abierta_por AND u.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = m.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN matriculas mt ON mt.academia_id = c.academia_id AND mt.id = p.matricula_id AND mt.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = mt.plan_id AND pl.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN clases_particulares cp ON cp.academia_id = c.academia_id AND cp.id = p.clase_particular_id AND cp.academia_id = ${tx.academiaId}::uuid
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       ${alcanceYPersona(filtros)}
     ORDER BY c.fecha, m.registrado_en, m.numero, c.id`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Usos de códigos de descuento (R9)
// ---------------------------------------------------------------------------------------------------------------------

/** El rango, el alcance y el código opcional (ya normalizado) de los usos de R9. */
export interface FiltrosDeUsosDeDescuento extends AlcanceDeLectura, RangoDeLectura {
  readonly codigo?: string | undefined;
}

/**
 * Un uso de un código (criterio 29): un ingreso con código cuyo pago está confirmado, con la fecha de la caja en que entró. Trae las columnas de `FilaDeMatriculaConDescuento`
 * (lo guardado en la matrícula, con lo que la 015 calcula el total sin descuento y el monto descontado) y el tipo y valor actuales del código para la tabla por código.
 */
export interface FilaDeUsoDeDescuento extends FilaDeIngresoConCodigo {
  readonly fecha: string;
  readonly alumno_nombres: string | null;
  readonly alumno_apellidos: string | null;
  readonly plan: string | null;
  readonly mes: string;
  readonly metodo: MetodoPago;
  /** El tipo y el valor del código tal como están hoy en `descuentos`. */
  readonly codigo_tipo: TipoDescuento;
  readonly codigo_valor: string;
}

/** Los ingresos con código de la matrícula y con el pago confirmado, del rango y del alcance (una matrícula reservada o con el pago en verificación no es un uso, P6). */
function usosDeDescuentoDesde(tx: TransaccionAcademia, filtros: FiltrosDeUsosDeDescuento): Fragmento {
  return sql`
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      JOIN matriculas mt ON mt.academia_id = c.academia_id AND mt.id = p.matricula_id AND mt.academia_id = ${tx.academiaId}::uuid
      JOIN descuentos d ON d.academia_id = c.academia_id AND d.id = mt.descuento_id AND d.academia_id = ${tx.academiaId}::uuid
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       AND p.estado = 'CONFIRMADO'::estado_pago
       ${alcanceYPersona(filtros)}
       ${filtros.codigo === undefined ? vacio : sql`AND d.codigo = ${filtros.codigo}`}`;
}

/** Cuántos usos hay en el rango (para el tope de filas, antes de traer el detalle). */
export async function contarUsosDeDescuentoPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeUsosDeDescuento,
): Promise<number> {
  const [fila] = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad ${usosDeDescuentoDesde(tx, filtros)}`;
  return fila?.cantidad ?? 0;
}

/** Los usos del rango uno por uno, por fecha de la caja, hora y número de movimiento. Nunca el DNI ni el comprobante del alumno. */
export async function leerUsosDeDescuentoPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeUsosDeDescuento,
): Promise<FilaDeUsoDeDescuento[]> {
  return tx.cliente.$queryRaw<FilaDeUsoDeDescuento[]>`
    SELECT c.fecha::text AS fecha, m.metodo::text AS metodo, m.monto::text AS monto,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, pl.nombre AS plan,
           lpad(mt.anio::text, 4, '0') || '-' || lpad(mt.mes::text, 2, '0') AS mes,
           mt.monto_calculado::text AS monto_calculado, mt.monto_ajustado::text AS monto_ajustado,
           mt.precio_plan::text AS precio_plan, mt.clases_por_mes_plan::int AS clases_por_mes_plan, mt.clases_totales::int AS clases_totales,
           d.codigo AS descuento_codigo, mt.descuento_tipo::text AS descuento_tipo, mt.descuento_valor::text AS descuento_valor,
           d.tipo::text AS codigo_tipo, d.valor::text AS codigo_valor
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      JOIN pagos p ON p.academia_id = c.academia_id AND p.id = m.pago_id AND p.academia_id = ${tx.academiaId}::uuid
      JOIN matriculas mt ON mt.academia_id = c.academia_id AND mt.id = p.matricula_id AND mt.academia_id = ${tx.academiaId}::uuid
      JOIN descuentos d ON d.academia_id = c.academia_id AND d.id = mt.descuento_id AND d.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = p.alumno_id AND a.academia_id = ${tx.academiaId}::uuid
      LEFT JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = mt.plan_id AND pl.academia_id = ${tx.academiaId}::uuid
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${filtros.desde}::date AND c.fecha <= ${filtros.hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
       AND p.estado = 'CONFIRMADO'::estado_pago
       ${alcanceYPersona(filtros)}
       ${filtros.codigo === undefined ? vacio : sql`AND d.codigo = ${filtros.codigo}`}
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
