import type { EstadoCaja } from '@aquagestion/contratos';
import { Decimal } from '../../../infraestructura/prisma';
import { calcularResumen, type MontosPorMetodo } from './esperado';

/**
 * Los cálculos del resumen del día (spec 030b, criterios 34 y 36; D-03, D-39 punto 4). Funciones puras y sin base de datos: todo con `Decimal`,
 * nunca `number`, así que `0.10 + 0.20` da exactamente `0.30` y los totales no pierden céntimos.
 */

const CERO = new Decimal(0);

/** Lo que la consulta trae de una caja del día, con los montos ya como `Decimal`. */
export interface SumasDeCaja {
  readonly montoInicial: Decimal;
  readonly ingresos: MontosPorMetodo;
  readonly egresos: Decimal;
}

/** El esperado de una caja (sección 4.3): el de siempre (`calcularResumen`), sobre las sumas por método de la caja. */
export function esperadoDeCaja(sumas: SumasDeCaja): MontosPorMetodo {
  return calcularResumen({
    montoInicial: sumas.montoInicial,
    movimientos: [
      { tipo: 'INGRESO', metodo: 'EFECTIVO', monto: sumas.ingresos.efectivo },
      { tipo: 'INGRESO', metodo: 'YAPE', monto: sumas.ingresos.yape },
      { tipo: 'INGRESO', metodo: 'TRANSFERENCIA', monto: sumas.ingresos.transferencia },
      { tipo: 'EGRESO', metodo: 'EFECTIVO', monto: sumas.egresos },
    ],
  }).esperado;
}

/** Una caja del día para los totales: sus montos y, si tiene cierre vigente, lo que declaró y la diferencia que dio. */
export interface CajaParaTotales extends SumasDeCaja {
  readonly estado: EstadoCaja;
  readonly esperado: MontosPorMetodo;
  readonly cierre: { readonly montoDeclarado: Decimal; readonly diferencia: Decimal } | null;
}

export interface TotalesDelDiaCalculados {
  readonly montoInicial: Decimal;
  readonly ingresos: MontosPorMetodo;
  readonly egresos: Decimal;
  readonly esperado: MontosPorMetodo;
  readonly declarado: Decimal;
  readonly diferencia: Decimal;
  readonly cajasAbiertas: number;
  readonly cajasCerradas: number;
}

/**
 * La suma de `montoInicial`, `ingresos`, `egresos` y `esperado` de todas las cajas; `declarado` y `diferencia` solo de las cerradas con su cierre
 * vigente; y cuántas hay abiertas y cerradas. Sin cajas, todo en cero.
 */
export function sumarTotalesDelDia(cajas: readonly CajaParaTotales[]): TotalesDelDiaCalculados {
  let montoInicial = CERO;
  let ingresos: MontosPorMetodo = { efectivo: CERO, yape: CERO, transferencia: CERO };
  let egresos = CERO;
  let esperado: MontosPorMetodo = { efectivo: CERO, yape: CERO, transferencia: CERO };
  let declarado = CERO;
  let diferencia = CERO;
  let cajasAbiertas = 0;
  let cajasCerradas = 0;
  for (const caja of cajas) {
    montoInicial = montoInicial.plus(caja.montoInicial);
    ingresos = {
      efectivo: ingresos.efectivo.plus(caja.ingresos.efectivo),
      yape: ingresos.yape.plus(caja.ingresos.yape),
      transferencia: ingresos.transferencia.plus(caja.ingresos.transferencia),
    };
    egresos = egresos.plus(caja.egresos);
    esperado = {
      efectivo: esperado.efectivo.plus(caja.esperado.efectivo),
      yape: esperado.yape.plus(caja.esperado.yape),
      transferencia: esperado.transferencia.plus(caja.esperado.transferencia),
    };
    if (caja.estado === 'CERRADA') {
      cajasCerradas += 1;
      if (caja.cierre !== null) {
        declarado = declarado.plus(caja.cierre.montoDeclarado);
        diferencia = diferencia.plus(caja.cierre.diferencia);
      }
    } else {
      cajasAbiertas += 1;
    }
  }
  return { montoInicial, ingresos, egresos, esperado, declarado, diferencia, cajasAbiertas, cajasCerradas };
}
