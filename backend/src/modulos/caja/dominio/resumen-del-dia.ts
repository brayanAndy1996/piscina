import type { EstadoCaja } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import { calcularResumen, type Diferencias, type MontosPorMetodo } from './esperado';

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

/** Lo que declaró el cierre vigente de una caja en los tres métodos y sus diferencias (spec 040). */
export interface CierreParaTotales {
  readonly declarado: MontosPorMetodo;
  readonly diferencias: Diferencias;
}

/** Una caja del día para los totales: sus montos y, si tiene cierre vigente, lo que declaró y las diferencias que dio. */
export interface CajaParaTotales extends SumasDeCaja {
  readonly estado: EstadoCaja;
  readonly esperado: MontosPorMetodo;
  readonly cierre: CierreParaTotales | null;
}

export interface TotalesDelDiaCalculados {
  readonly montoInicial: Decimal;
  readonly ingresos: MontosPorMetodo;
  readonly egresos: Decimal;
  readonly esperado: MontosPorMetodo;
  /** Lo contado en efectivo y su diferencia (los nombres de siempre). */
  readonly declarado: Decimal;
  readonly diferencia: Decimal;
  readonly declaradoYape: Decimal;
  readonly declaradoTransferencia: Decimal;
  readonly diferenciaYape: Decimal;
  readonly diferenciaTransferencia: Decimal;
  readonly diferenciaTotal: Decimal;
  /** Las cerradas cuyo resultado no es `CUADRA`: una diferencia total de cero no quiere decir que cuadren. */
  readonly cajasConDiferencia: number;
  readonly cajasAbiertas: number;
  readonly cajasCerradas: number;
}

/**
 * La suma de `montoInicial`, `ingresos`, `egresos` y `esperado` de todas las cajas; lo declarado y las diferencias de los tres métodos solo de las
 * cerradas con su cierre vigente, con cuántas no cuadran; y cuántas hay abiertas y cerradas. Sin cajas, todo en cero.
 */
export function sumarTotalesDelDia(cajas: readonly CajaParaTotales[]): TotalesDelDiaCalculados {
  let montoInicial = CERO;
  let ingresos: MontosPorMetodo = { efectivo: CERO, yape: CERO, transferencia: CERO };
  let egresos = CERO;
  let esperado: MontosPorMetodo = { efectivo: CERO, yape: CERO, transferencia: CERO };
  let declarado = CERO;
  let diferencia = CERO;
  let declaradoYape = CERO;
  let declaradoTransferencia = CERO;
  let diferenciaYape = CERO;
  let diferenciaTransferencia = CERO;
  let diferenciaTotal = CERO;
  let cajasConDiferencia = 0;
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
        const { declarado: deLaCaja, diferencias } = caja.cierre;
        declarado = declarado.plus(deLaCaja.efectivo);
        diferencia = diferencia.plus(diferencias.efectivo);
        declaradoYape = declaradoYape.plus(deLaCaja.yape);
        declaradoTransferencia = declaradoTransferencia.plus(deLaCaja.transferencia);
        diferenciaYape = diferenciaYape.plus(diferencias.yape);
        diferenciaTransferencia = diferenciaTransferencia.plus(diferencias.transferencia);
        diferenciaTotal = diferenciaTotal.plus(diferencias.total);
        if (diferencias.resultado !== 'CUADRA') cajasConDiferencia += 1;
      }
    } else {
      cajasAbiertas += 1;
    }
  }
  return {
    montoInicial,
    ingresos,
    egresos,
    esperado,
    declarado,
    diferencia,
    declaradoYape,
    declaradoTransferencia,
    diferenciaYape,
    diferenciaTransferencia,
    diferenciaTotal,
    cajasConDiferencia,
    cajasAbiertas,
    cajasCerradas,
  };
}

/** Los totales de lo declarado y de las diferencias como viajan en las respuestas del resumen del día y de R3 (spec 040, criterios 18 y 20). */
export function totalesDeCierresATexto(totales: TotalesDelDiaCalculados) {
  return {
    declarado: aTextoMonto(totales.declarado),
    diferencia: aTextoMonto(totales.diferencia),
    declaradoYape: aTextoMonto(totales.declaradoYape),
    declaradoTransferencia: aTextoMonto(totales.declaradoTransferencia),
    diferenciaYape: aTextoMonto(totales.diferenciaYape),
    diferenciaTransferencia: aTextoMonto(totales.diferenciaTransferencia),
    diferenciaTotal: aTextoMonto(totales.diferenciaTotal),
    cajasConDiferencia: totales.cajasConDiferencia,
  };
}
