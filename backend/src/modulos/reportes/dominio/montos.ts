import type { MetodoPago, MontosDeReporte } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';

/**
 * Las sumas por método de los reportes de dinero (spec 033, criterios 17, 18 y 21 c). Todo con `Decimal`, nunca `number`: `0.10 + 0.20` da exactamente `0.30` y 5 000 ingresos de
 * `0.01`, exactamente `50.00`. Funciones puras, sin base de datos.
 */

/** Los ingresos de un periodo por método y cuántos son. Cambia en el lugar: lo arma quien suma. */
export interface MontosAcumulados {
  efectivo: Decimal;
  yape: Decimal;
  transferencia: Decimal;
  cantidad: number;
}

export function montosEnCero(): MontosAcumulados {
  return { efectivo: new Decimal(0), yape: new Decimal(0), transferencia: new Decimal(0), cantidad: 0 };
}

/** Suma `monto` al método dado y `cantidad` a la cuenta. */
export function acumularMonto(
  montos: MontosAcumulados,
  metodo: MetodoPago,
  monto: Decimal | string,
  cantidad: number,
): void {
  const valor = new Decimal(monto);
  if (metodo === 'EFECTIVO') montos.efectivo = montos.efectivo.plus(valor);
  else if (metodo === 'YAPE') montos.yape = montos.yape.plus(valor);
  else montos.transferencia = montos.transferencia.plus(valor);
  montos.cantidad += cantidad;
}

/** El total de los tres métodos. */
export function totalDe(montos: Pick<MontosAcumulados, 'efectivo' | 'yape' | 'transferencia'>): Decimal {
  return montos.efectivo.plus(montos.yape).plus(montos.transferencia);
}

/** La suma de varios `MontosAcumulados` (por ejemplo, los días de una semana). */
export function sumarMontosAcumulados(partes: readonly MontosAcumulados[]): MontosAcumulados {
  const suma = montosEnCero();
  for (const parte of partes) {
    suma.efectivo = suma.efectivo.plus(parte.efectivo);
    suma.yape = suma.yape.plus(parte.yape);
    suma.transferencia = suma.transferencia.plus(parte.transferencia);
    suma.cantidad += parte.cantidad;
  }
  return suma;
}

/** Los montos como los lleva la respuesta: texto con dos decimales, el total de los tres métodos y la cantidad. */
export function montosParaLaRespuesta(montos: MontosAcumulados): MontosDeReporte {
  return {
    efectivo: aTextoMonto(montos.efectivo),
    yape: aTextoMonto(montos.yape),
    transferencia: aTextoMonto(montos.transferencia),
    total: aTextoMonto(totalDe(montos)),
    cantidad: montos.cantidad,
  };
}
