import type { DescuentoAplicado as DescuentoAplicadoDeLaApi, TipoDescuento } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import { baseProporcional, calcularTotal, type Descuento } from '../../matriculas';

/** El descuento aplicado de una matrícula (015, criterio 2): el tipo y el valor que tenía el código cuando se aplicó. */
export type DescuentoAplicado = Descuento;

/** Lo guardado en la matrícula que decide lo que se cobra (nunca se lee del plan, HU-19). */
export interface DatosDelTotal {
  /** El ajuste del administrador (RN-25), o `null` si no hay. */
  readonly montoAjustado: Decimal | null;
  /**
   * El monto que se calculó al inscribirse y quedó guardado (`monto_calculado`). Sin ajuste ni descuento, el total es ese monto: es el cálculo proporcional
   * de la 005 sobre lo que valía el plan en ese momento, y así el total de una matrícula sin ajuste es siempre «igual al de antes» (spec 007, «Impacto» en la
   * 005, y definición del total). Es obligatorio: no hay otro camino para obtener la base.
   */
  readonly montoCalculado: Decimal;
  /** El descuento aplicado (015, criterio 13), o `null` o ausente si no hay. */
  readonly descuento?: DescuentoAplicado | null;
  /** Con descuento, el precio del plan que se copió a la matrícula al inscribirse (`precio_plan`): obligatorio con descuento. */
  readonly precioPlan?: Decimal;
  /** Con descuento, las clases por mes del plan que se copiaron a la matrícula (`clases_por_mes_plan`): obligatorio con descuento. */
  readonly clasesPorMesPlan?: number;
  /** Con descuento, las clases de la matrícula (`clases_totales`): obligatorio con descuento. */
  readonly clasesTotales?: number;
}

/** El total más bajo que se cobra con un descuento (DR-2 de 015): un pago o un movimiento de S/ 0 no existen. */
const TOTAL_MINIMO_CON_DESCUENTO = new Decimal(1);

/**
 * El total a cobrar de una matrícula (spec 007, criterio 10, y spec 015, criterios 11 a 13; D-03, RN-25, HU-34, HU-10). Es la única función que decide el total:
 * el pago, su movimiento de caja, el monto que se compara al cobrar, el ticket, el seguimiento y el panel salen de ella.
 *
 * - Sin descuento: `calcularTotal` con el monto guardado en la matrícula como base y su ajuste, si lo hay (el ajuste lo reemplaza). Como siempre.
 * - Con descuento: la base es el ajuste del administrador si lo hay y, si no, el valor exacto `precioPlan × clasesTotales ÷ clasesPorMesPlan` sin redondear
 *   (nunca el `monto_calculado`, ya redondeado); el descuento se aplica sobre esa base sin redondear y el resultado se redondea hacia arriba al sol entero una
 *   sola vez, al final. Si da menos de S/ 1, es S/ 1 (DR-2). `calcularTotal` no cambia: el tope vive aquí (DT-5).
 *
 * Un entero de soles, sin `number`: todo es `Decimal` y fracciones de `bigint`. Pura.
 */
export function totalACobrar(matricula: DatosDelTotal): Decimal {
  const descuento = matricula.descuento ?? null;
  if (descuento === null) {
    // `baseProporcional(monto, 1, 1)` es ese monto como fracción exacta.
    const base = baseProporcional(matricula.montoCalculado, 1, 1);
    return calcularTotal(
      matricula.montoAjustado === null ? { base } : { base, montoAjustado: matricula.montoAjustado },
    );
  }
  const { precioPlan, clasesPorMesPlan, clasesTotales } = matricula;
  if (precioPlan === undefined || clasesPorMesPlan === undefined || clasesTotales === undefined) {
    throw new TypeError(
      'Con un descuento, el total necesita el precio del plan, sus clases por mes y las clases de la matrícula.',
    );
  }
  const base = baseProporcional(precioPlan, clasesPorMesPlan, clasesTotales);
  const total = calcularTotal(
    matricula.montoAjustado === null
      ? { base, descuento }
      : { base, montoAjustado: matricula.montoAjustado, descuento },
  );
  return Decimal.max(total, TOTAL_MINIMO_CON_DESCUENTO);
}

/** El total sin el descuento (el del criterio 10 de 007): el ajuste o, si no, el monto calculado. Es lo que paga quien no usa código. */
export function totalSinDescuento(matricula: DatosDelTotal): Decimal {
  return totalACobrar({ montoAjustado: matricula.montoAjustado, montoCalculado: matricula.montoCalculado });
}

/** El monto descontado (015, definiciones): el total sin descuento menos el total a cobrar, en soles enteros. Nunca negativo. */
export function montoDescontado(matricula: DatosDelTotal): Decimal {
  return Decimal.max(totalSinDescuento(matricula).minus(totalACobrar(matricula)), 0);
}

/**
 * Lo que una consulta lee de una matrícula (con el código unido por `descuento_id`) para decidir su total y mostrar su descuento: las columnas de la base como texto.
 * Los montos llegan de `numeric(10,2)` y el código, de `descuentos.codigo` (el texto no cambia nunca). Sin descuento, las tres columnas del descuento son nulas.
 */
export interface FilaDeMatriculaConDescuento {
  readonly monto_calculado: string;
  readonly monto_ajustado: string | null;
  readonly precio_plan: string;
  readonly clases_por_mes_plan: number;
  readonly clases_totales: number;
  readonly descuento_codigo: string | null;
  readonly descuento_tipo: TipoDescuento | null;
  readonly descuento_valor: string | null;
}

/** La fila de un pago que une la matrícula con lo opcional: en el pago de una clase particular (016) todas estas columnas son nulas. */
export type FilaConMatriculaOpcional = {
  readonly [K in keyof FilaDeMatriculaConDescuento | 'anio' | 'mes']: K extends keyof FilaDeMatriculaConDescuento
    ? FilaDeMatriculaConDescuento[K] | null
    : number | null;
};

/**
 * Los campos de la matrícula de una fila de un pago que no es de una clase particular: siempre existen (si no, la base está mal). Los comparten el ticket y la bandeja.
 * Es la única comprobación de que un pago confirmado o pendiente tiene matrícula o clase particular.
 */
export function filaDeMatricula(
  fila: FilaConMatriculaOpcional,
): FilaDeMatriculaConDescuento & { anio: number; mes: number } {
  if (
    fila.anio === null ||
    fila.mes === null ||
    fila.monto_calculado === null ||
    fila.precio_plan === null ||
    fila.clases_por_mes_plan === null ||
    fila.clases_totales === null
  ) {
    throw new Error('Un pago no tiene matrícula ni clase particular.');
  }
  return {
    anio: fila.anio,
    mes: fila.mes,
    monto_calculado: fila.monto_calculado,
    monto_ajustado: fila.monto_ajustado,
    precio_plan: fila.precio_plan,
    clases_por_mes_plan: fila.clases_por_mes_plan,
    clases_totales: fila.clases_totales,
    descuento_codigo: fila.descuento_codigo,
    descuento_tipo: fila.descuento_tipo,
    descuento_valor: fila.descuento_valor,
  };
}

/** Los datos del total de una fila leída de la base (todo `Decimal`, nunca `number` para un monto). */
export function datosDelTotalDeLaFila(fila: FilaDeMatriculaConDescuento): DatosDelTotal {
  return {
    montoCalculado: new Decimal(fila.monto_calculado),
    montoAjustado: fila.monto_ajustado === null ? null : new Decimal(fila.monto_ajustado),
    descuento:
      fila.descuento_tipo === null || fila.descuento_valor === null
        ? null
        : { tipo: fila.descuento_tipo, valor: new Decimal(fila.descuento_valor) },
    precioPlan: new Decimal(fila.precio_plan),
    clasesPorMesPlan: fila.clases_por_mes_plan,
    clasesTotales: fila.clases_totales,
  };
}

/**
 * El descuento aplicado como lo ve la persona (`descuentoAplicadoSchema`, criterios 18 y 31): el código, el tipo, el valor con dos decimales y los tres totales con dos
 * decimales, todos de `totalACobrar`. `undefined` si la matrícula no tiene descuento (la clave `descuento` no se crea). Sin el id del código, los usos ni quién lo creó.
 */
export function descuentoAplicadoDe(
  matricula: DatosDelTotal,
  codigo: string | null,
): DescuentoAplicadoDeLaApi | undefined {
  const descuento = matricula.descuento ?? null;
  if (descuento === null || codigo === null) return undefined;
  return {
    codigo,
    tipo: descuento.tipo,
    valor: aTextoMonto(descuento.valor),
    totalSinDescuento: aTextoMonto(totalSinDescuento(matricula)),
    montoDescontado: aTextoMonto(montoDescontado(matricula)),
    total: aTextoMonto(totalACobrar(matricula)),
  };
}

/** `descuentoAplicadoDe` de una fila leída de la base. */
export function descuentoAplicadoDeLaFila(fila: FilaDeMatriculaConDescuento): DescuentoAplicadoDeLaApi | undefined {
  return descuentoAplicadoDe(datosDelTotalDeLaFila(fila), fila.descuento_codigo);
}
