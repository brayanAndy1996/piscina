import { DENOMINACIONES, type ClaveDenominacion, type Desglose, type ResultadoCierre } from '@aquagestion/contratos';
import { aDecimal, aTextoMonto } from '../../../comun/dinero';
import { calcularDiferencias, type MontosPorMetodo } from './esperado';

/**
 * La parte común de un cierre guardado que leen el detalle, el historial, el resumen del día, R3 y el PDF (spec 040, criterios 17 a 20). Funciones puras,
 * sin base de datos. El resultado sale siempre de los tres métodos: ninguna lectura lo decide mirando solo el efectivo.
 */

/** Las columnas de un cierre que necesita, con los montos como texto (`::text`). Lo esperado de Yape y transferencia es lo que entró. */
export interface FilaDeMontosDelCierre {
  readonly esperado_efectivo: string;
  readonly ingresos_yape: string;
  readonly ingresos_transferencia: string;
  readonly monto_declarado: string;
  readonly declarado_yape: string;
  readonly declarado_transferencia: string;
  readonly recibido_por: string;
}

export interface MontosDelCierre {
  /** El efectivo contado y su diferencia (los nombres de siempre, DT-2). */
  readonly montoDeclarado: string;
  readonly diferencia: string;
  readonly declaradoYape: string;
  readonly declaradoTransferencia: string;
  readonly diferenciaYape: string;
  readonly diferenciaTransferencia: string;
  readonly diferenciaTotal: string;
  readonly recibidoPor: string;
  readonly resultado: ResultadoCierre;
}

/** Lo declarado, lo esperado y las diferencias de los tres métodos de un cierre guardado. */
export function diferenciasDelCierre(fila: FilaDeMontosDelCierre) {
  const declarado: MontosPorMetodo = {
    efectivo: aDecimal(fila.monto_declarado),
    yape: aDecimal(fila.declarado_yape),
    transferencia: aDecimal(fila.declarado_transferencia),
  };
  const esperado: MontosPorMetodo = {
    efectivo: aDecimal(fila.esperado_efectivo),
    yape: aDecimal(fila.ingresos_yape),
    transferencia: aDecimal(fila.ingresos_transferencia),
  };
  return { declarado, esperado, diferencias: calcularDiferencias(declarado, esperado) };
}

export function montosDelCierre(fila: FilaDeMontosDelCierre): MontosDelCierre {
  const { declarado, diferencias } = diferenciasDelCierre(fila);
  return {
    montoDeclarado: aTextoMonto(declarado.efectivo),
    diferencia: aTextoMonto(diferencias.efectivo),
    declaradoYape: aTextoMonto(declarado.yape),
    declaradoTransferencia: aTextoMonto(declarado.transferencia),
    diferenciaYape: aTextoMonto(diferencias.yape),
    diferenciaTransferencia: aTextoMonto(diferencias.transferencia),
    diferenciaTotal: aTextoMonto(diferencias.total),
    recibidoPor: fila.recibido_por,
    resultado: diferencias.resultado,
  };
}

/** El desglose de una fila que trae las once cantidades con el nombre de su clave (`moneda010`, …). */
export function desgloseDeFila(fila: Readonly<Record<ClaveDenominacion, number>>): Desglose {
  return Object.fromEntries(DENOMINACIONES.map(({ clave }) => [clave, fila[clave]])) as Desglose;
}
