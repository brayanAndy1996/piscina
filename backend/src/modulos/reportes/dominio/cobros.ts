import { type CobroDeReporte, periodoDeMeses, type RespuestaIngresosDiarios } from '@aquagestion/contratos';
import type { FilaDeCobro } from '../../caja';
import { acumularMonto, type MontosAcumulados, montosEnCero, montosParaLaRespuesta } from './montos';
import { diasDelRango } from './periodos';

/**
 * El armado de R2 «Ingresos diarios» (spec 033, criterios 23 y 24): los cobros uno por uno con su hora de Lima, y los totales por día y del rango con `Decimal`.
 */

/** Un ingreso de la lectura como el cobro de la respuesta. La hora (`HH:MM`) ya es la de Lima: la calcula la lectura con `AT TIME ZONE 'America/Lima'`, sin depender de la zona del proceso ni de la de la base. */
export function cobroDeLaFila(fila: FilaDeCobro): CobroDeReporte {
  return {
    fecha: fila.fecha,
    hora: fila.hora,
    persona: { nombres: fila.persona_nombres, apellidos: fila.persona_apellidos },
    concepto: fila.concepto as CobroDeReporte['concepto'],
    metodo: fila.metodo,
    monto: fila.monto,
    alumno:
      fila.alumno_nombres === null || fila.alumno_apellidos === null
        ? null
        : { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
    plan: fila.plan,
    periodo: fila.mes === null || fila.meses === null ? null : periodoDeMeses(fila.mes, fila.meses),
    numeroOperacion: fila.numero_operacion,
    detalle: fila.detalle,
  };
}

/** Los cobros, los totales por día (uno por cada día del rango, también en cero) y el total del rango. */
export function armarIngresosDiarios(
  filas: readonly FilaDeCobro[],
  desde: string,
  hasta: string,
): Pick<RespuestaIngresosDiarios, 'cobros' | 'porDia' | 'totales'> {
  const delDia = new Map<string, MontosAcumulados>(diasDelRango(desde, hasta).map((dia) => [dia, montosEnCero()]));
  const total = montosEnCero();
  for (const fila of filas) {
    acumularMonto(total, fila.metodo, fila.monto, 1);
    const dia = delDia.get(fila.fecha);
    if (dia !== undefined) acumularMonto(dia, fila.metodo, fila.monto, 1);
  }
  return {
    cobros: filas.map(cobroDeLaFila),
    porDia: [...delDia.entries()].map(([fecha, montos]) => ({ fecha, ...montosParaLaRespuesta(montos) })),
    totales: montosParaLaRespuesta(total),
  };
}
