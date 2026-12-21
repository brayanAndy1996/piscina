import type { CajaDeReporte, RespuestaCierresCaja } from '@aquagestion/contratos';
import { aDecimal, aTextoMonto } from '../../../comun/dinero';
import { fechaDeBase } from '../../../comun/fechas';
import {
  calcularDiferencia,
  type CajaParaTotales,
  type FilaDeCajaDelRango,
  esperadoDeCaja,
  sumarTotalesDelDia,
} from '../../caja';

/**
 * El armado de R3 «Cierres de caja» (spec 033, criterios 25 y 26): una fila por caja con sus montos de ahora, su esperado y su cierre vigente, y los totales con las mismas
 * funciones del resumen del día (`esperadoDeCaja`, `calcularDiferencia` y `sumarTotalesDelDia`), así que las cifras cuadran con la caja. Todo con `Decimal`.
 */

/** Una caja de la lectura: la fila de la respuesta y la caja para sumar los totales (los mismos `Decimal`). */
export function armarCaja(fila: FilaDeCajaDelRango): { caja: CajaDeReporte; paraTotales: CajaParaTotales } {
  const montoInicial = aDecimal(fila.monto_inicial);
  const ingresos = {
    efectivo: aDecimal(fila.ingresos_efectivo),
    yape: aDecimal(fila.ingresos_yape),
    transferencia: aDecimal(fila.ingresos_transferencia),
  };
  const egresos = aDecimal(fila.egresos_efectivo);
  const esperado = esperadoDeCaja({ montoInicial, ingresos, egresos });

  let cierre: CajaDeReporte['cierre'] = null;
  let cierreDecimal: CajaParaTotales['cierre'] = null;
  if (
    fila.cierre_monto_declarado !== null &&
    fila.cierre_diferencia !== null &&
    fila.cierre_esperado_efectivo !== null &&
    fila.cierre_tardio !== null &&
    fila.cierre_cerrado_en !== null
  ) {
    const montoDeclarado = aDecimal(fila.cierre_monto_declarado);
    const diferencia = aDecimal(fila.cierre_diferencia);
    const { resultado } = calcularDiferencia(montoDeclarado, aDecimal(fila.cierre_esperado_efectivo));
    cierreDecimal = { montoDeclarado, diferencia };
    cierre = {
      montoDeclarado: aTextoMonto(montoDeclarado),
      diferencia: aTextoMonto(diferencia),
      resultado,
      tardio: fila.cierre_tardio,
      cerradoPor: {
        nombres: fila.cierre_cerrado_por_nombres ?? '',
        apellidos: fila.cierre_cerrado_por_apellidos ?? '',
      },
      cerradoEn: fechaDeBase(fila.cierre_cerrado_en).toISOString(),
      observacion: fila.cierre_observacion,
    };
  }
  return {
    caja: {
      id: fila.id,
      fecha: fila.fecha,
      persona: { nombres: fila.persona_nombres, apellidos: fila.persona_apellidos },
      estado: fila.estado,
      abiertaEn: fechaDeBase(fila.abierta_en).toISOString(),
      montoInicial: aTextoMonto(montoInicial),
      ingresos: {
        efectivo: aTextoMonto(ingresos.efectivo),
        yape: aTextoMonto(ingresos.yape),
        transferencia: aTextoMonto(ingresos.transferencia),
      },
      egresos: aTextoMonto(egresos),
      esperado: {
        efectivo: aTextoMonto(esperado.efectivo),
        yape: aTextoMonto(esperado.yape),
        transferencia: aTextoMonto(esperado.transferencia),
      },
      cierre,
    },
    paraTotales: { estado: fila.estado, montoInicial, ingresos, egresos, esperado, cierre: cierreDecimal },
  };
}

/** Las cajas y sus totales: la cantidad (abiertas y cerradas) y la suma de cada monto; `declarado` y `diferencia`, solo de las cerradas. */
export function armarCierresDeCaja(
  filas: readonly FilaDeCajaDelRango[],
): Pick<RespuestaCierresCaja, 'cajas' | 'totales'> {
  const armadas = filas.map(armarCaja);
  const totales = sumarTotalesDelDia(armadas.map((armada) => armada.paraTotales));
  return {
    cajas: armadas.map((armada) => armada.caja),
    totales: {
      cajas: armadas.length,
      abiertas: totales.cajasAbiertas,
      cerradas: totales.cajasCerradas,
      montoInicial: aTextoMonto(totales.montoInicial),
      ingresos: {
        efectivo: aTextoMonto(totales.ingresos.efectivo),
        yape: aTextoMonto(totales.ingresos.yape),
        transferencia: aTextoMonto(totales.ingresos.transferencia),
      },
      egresos: aTextoMonto(totales.egresos),
      esperado: {
        efectivo: aTextoMonto(totales.esperado.efectivo),
        yape: aTextoMonto(totales.esperado.yape),
        transferencia: aTextoMonto(totales.esperado.transferencia),
      },
      declarado: aTextoMonto(totales.declarado),
      diferencia: aTextoMonto(totales.diferencia),
    },
  };
}
