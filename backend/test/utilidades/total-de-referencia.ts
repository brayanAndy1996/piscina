// spec: 015-codigos-descuento (pruebas protegidas)

/**
 * El total a cobrar con descuento, calculado aquí de forma independiente de la implementación (spec 015, criterios 11 y 12; D-03): con enteros (`bigint`) en céntimos y
 * fracciones exactas, sin `number` ni coma flotante. Orden de D-03: la base proporcional sin redondear (`precio × clasesTotales ÷ clasesPorMes`) o el ajuste del
 * administrador, luego el código (un porcentaje o un monto fijo restado), y recién al final el redondeo hacia arriba al sol entero, una sola vez; si el descuento deja el
 * total en S/ 0 o menos, el total es S/ 1 (DR-2).
 */

export type TipoDeDescuento = 'PORCENTAJE' | 'MONTO_FIJO';

export interface DescuentoDeReferencia {
  tipo: TipoDeDescuento;
  /** Texto con o sin decimales: `"10"`, `"10.00"`, `"5.50"`. */
  valor: string;
}

export interface EntradaDeReferencia {
  precioPlan: string;
  clasesPorMes: number;
  clasesTotales: number;
  /** El ajuste del administrador en soles (reemplaza a la base proporcional). */
  montoAjustado?: string;
  descuento?: DescuentoDeReferencia | null;
}

export interface TotalesDeReferencia {
  /** El total sin descuento, con dos decimales (`"42.00"`). */
  sinDescuento: string;
  /** El total a cobrar, con dos decimales. */
  total: string;
  /** `sinDescuento − total`, con dos decimales. */
  descontado: string;
}

/** Un monto en texto (`"120"`, `"120.5"`, `"120.50"`) como céntimos enteros. */
export function aCentimos(texto: string): bigint {
  const [enteros = '0', decimales = ''] = texto.split('.');
  return BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2));
}

/** Céntimos enteros como texto con dos decimales. */
export function deCentimos(valor: bigint): string {
  const enteros = valor / 100n;
  const resto = valor % 100n;
  return `${enteros}.${resto.toString().padStart(2, '0')}`;
}

/** Cociente hacia arriba de dos enteros con el divisor positivo (el dividendo puede ser cero o negativo). */
function haciaArriba(dividendo: bigint, divisor: bigint): bigint {
  if (dividendo <= 0n) return dividendo / divisor;
  return (dividendo + divisor - 1n) / divisor;
}

/** Los totales de una matrícula con o sin descuento. */
export function totalesDeReferencia(entrada: EntradaDeReferencia): TotalesDeReferencia {
  // La base en céntimos, como la fracción numerador/denominador: el ajuste (denominador 1) o el precio proporcional.
  const numerador =
    entrada.montoAjustado !== undefined
      ? aCentimos(entrada.montoAjustado)
      : aCentimos(entrada.precioPlan) * BigInt(entrada.clasesTotales);
  const denominador = entrada.montoAjustado !== undefined ? 1n : BigInt(entrada.clasesPorMes);
  const sinDescuento = haciaArriba(numerador, denominador * 100n);
  const descuento = entrada.descuento ?? null;
  if (descuento === null) {
    return { sinDescuento: `${sinDescuento}.00`, total: `${sinDescuento}.00`, descontado: '0.00' };
  }
  const valor = aCentimos(descuento.valor);
  let soles: bigint;
  if (descuento.tipo === 'PORCENTAJE') {
    // base × (100 − p) ÷ 100, con p el porcentaje (un entero de 1 a 99, o con decimales si el caso lo pide).
    const resto = 10_000n - valor;
    soles = haciaArriba(numerador * resto, denominador * 100n * 10_000n);
  } else {
    soles = haciaArriba(numerador - valor * denominador, denominador * 100n);
  }
  const total = soles < 1n ? 1n : soles;
  return {
    sinDescuento: `${sinDescuento}.00`,
    total: `${total}.00`,
    descontado: `${sinDescuento - total}.00`,
  };
}
