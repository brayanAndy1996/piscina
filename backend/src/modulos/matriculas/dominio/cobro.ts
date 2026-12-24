import { TZDate } from '@date-fns/tz';
import { type Bloque, type DiaSemana, esBisiesto } from '@aquagestion/contratos';
import { ZONA_LIMA, fechaEnLima } from '../../../comun/fechas';
import { Decimal } from '../../../infraestructura/prisma';

/**
 * Cálculo del cobro (spec 039, criterios 1, 2 y 4; D-43 punto 10, D-03, RN-25, HU-34): funciones puras, sin base de datos ni Nest, exactas y en America/Lima. Nunca `number`
 * con coma flotante: los montos son `Decimal`. El precio del plan es el total de un mes, se empiece el día que se empiece: no hay cobro proporcional ni códigos de descuento. Los
 * precios ya incluyen IGV (D-03): ningún cálculo les suma ni les resta nada. El total se redondea hacia arriba al sol entero UNA sola vez, al final. `totalDelCobro` es el único
 * cálculo del total: cotizar, inscribir y renovar lo llaman con el precio del plan, y todo lo demás, con lo guardado en la matrícula (`totalGuardado`).
 */

/** Lo máximo de un pago adelantado (RN-25, 039) y del monto ajustado. */
const MESES_MAXIMOS = 12;
const AJUSTE_MAXIMO = 99_999;

export interface DatosDelCobro {
  /** El precio del plan por un mes, con dos decimales como mucho. */
  readonly precioPlan: Decimal;
  /** La racha de meses que se paga de una vez, de 1 a 12. */
  readonly meses: number;
  /** El monto que la secretaria o el administrador pusieron en lugar del calculado (un entero de 1 a 99999), o `null` o ausente si no hay. */
  readonly montoAjustado?: Decimal | null;
}

/** El total a cobrar: el ajuste si lo hay; si no, el precio por los meses redondeado hacia arriba al sol entero. Lanza `RangeError` con datos fuera de rango. */
export function totalDelCobro({ precioPlan, meses, montoAjustado = null }: DatosDelCobro): Decimal {
  if (!precioPlan.isFinite() || precioPlan.isNegative() || precioPlan.decimalPlaces() > 2) {
    throw new RangeError('El precio debe ser un monto no negativo con dos decimales como mucho.');
  }
  if (!Number.isInteger(meses) || meses < 1 || meses > MESES_MAXIMOS) {
    throw new RangeError('Los meses de un cobro van de 1 a 12.');
  }
  if (montoAjustado !== null) {
    if (!montoAjustado.isInteger() || montoAjustado.lessThan(1) || montoAjustado.greaterThan(AJUSTE_MAXIMO)) {
      throw new RangeError('El monto ajustado debe ser un entero de 1 a 99999.');
    }
    return montoAjustado;
  }
  return precioPlan.times(meses).ceil();
}

/**
 * El total de lo que ya está guardado en la matrícula (039, criterio 4): el monto ajustado o, si no hay, el calculado. No vuelve a mirar el precio del plan. `monto_calculado`
 * ya es el total de sus meses, así que es «el precio» de un solo mes.
 */
export function totalGuardado(matricula: {
  readonly montoCalculado: Decimal;
  readonly montoAjustado: Decimal | null;
}): Decimal {
  return totalDelCobro({
    precioPlan: matricula.montoCalculado,
    meses: 1,
    montoAjustado: matricula.montoAjustado,
  });
}

/** `totalGuardado` de una fila leída de la base (los montos de `numeric` llegan como texto). */
export function totalGuardadoDeLaFila(fila: {
  readonly monto_calculado: string;
  readonly monto_ajustado: string | null;
}): Decimal {
  return totalGuardado({
    montoCalculado: new Decimal(fila.monto_calculado),
    montoAjustado: fila.monto_ajustado === null ? null : new Decimal(fila.monto_ajustado),
  });
}

/** La clase elegida por la persona, como la necesita el conteo: su día de la semana ISO (1 lunes … 7 domingo) y su hora de inicio. */
export interface ClaseElegida {
  readonly diaSemana: DiaSemana;
  readonly horaInicio: Bloque;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Clases restantes del mes (criterio 8)
// ---------------------------------------------------------------------------------------------------------------------------------

export function diasDelMes(anio: number, mes: number): number {
  if (mes === 2) return esBisiesto(anio) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

/** Día de la semana ISO (1 lunes … 7 domingo) de una fecha de calendario de Lima. */
function diaIsoEnLima(anio: number, mes: number, dia: number): number {
  const dow = new TZDate(anio, mes - 1, dia, 12, 0, 0, ZONA_LIMA).getDay();
  return dow === 0 ? 7 : dow;
}

/**
 * Cuántas clases quedan en el mes en curso de America/Lima (HU-34): para cada fecha desde hoy hasta el último día del mes, las clases
 * elegidas cuyo día de la semana coincide. Las de hoy cuentan solo si su hora de inicio en Lima es posterior a "ahora" (provisional,
 * pregunta N2 de 005: la que empieza en este instante ya no cuenta). No descuenta días de cierre (RN-33, historia 017).
 */
export function clasesRestantes(clases: readonly ClaseElegida[], ahora: Date): number {
  const { anio, mes, dia: hoy } = fechaEnLima(ahora);
  const ultimo = diasDelMes(anio, mes);
  const diaDeHoy = diaIsoEnLima(anio, mes, hoy);
  let cuenta = 0;
  for (let dia = hoy; dia <= ultimo; dia++) {
    // El día de la semana de cada fecha sale del de hoy: no se vuelve a consultar la zona.
    const iso = ((diaDeHoy - 1 + (dia - hoy)) % 7) + 1;
    for (const clase of clases) {
      if (clase.diaSemana !== iso) continue;
      if (dia === hoy) {
        const [hora = '0', minuto = '0'] = clase.horaInicio.split(':');
        const inicio = new TZDate(anio, mes - 1, hoy, Number(hora), Number(minuto), 0, ZONA_LIMA);
        if (inicio.getTime() <= ahora.getTime()) continue;
      }
      cuenta += 1;
    }
  }
  return cuenta;
}
