import {
  CONCEPTOS_DE_EGRESO_DE_REPORTE,
  CONCEPTOS_DE_INGRESO_DE_REPORTE,
  type ConceptoDeEgresoDeReporte,
  type ConceptoDeIngresoDeReporte,
  type ConceptoMovimiento,
  type MetodoPago,
  type RespuestaIngresos,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import type { FilaDeEgresoAgregado, FilaDeIngresoAgregado, FilaDeIngresoConCodigo } from '../../caja';
import { datosDelTotalDeLaFila, montoDescontado, totalSinDescuento } from '../../pagos/dominio/total';
import {
  acumularMonto,
  type MontosAcumulados,
  montosEnCero,
  montosParaLaRespuesta,
  sumarMontosAcumulados,
} from './montos';
import { diasDelRango, mesesDelRango, semanasDelRango } from './periodos';

/**
 * El armado de R1 «Ingresos y finanzas» (spec 033, criterios 17 a 20): a partir de las filas agregadas que lee la caja, los totales por día, semana y mes, el desglose por
 * concepto, los descuentos otorgados, los egresos y el neto. Funciones puras, todo con `Decimal`. Los días, las semanas y los meses salen de las mismas sumas por día, así
 * que la suma de cada serie es siempre el total.
 */

type PorDia = Pick<RespuestaIngresos, 'porDia' | 'porSemana' | 'porMes'>;
type Ingresos = RespuestaIngresos['ingresos'];

/** El total, el desglose por concepto y las series por día, semana y mes de las filas agregadas de ingresos del rango. */
export function armarIngresos(
  filas: readonly FilaDeIngresoAgregado[],
  desde: string,
  hasta: string,
): { ingresos: Ingresos } & PorDia {
  const dias = diasDelRango(desde, hasta);
  const delDia = new Map<string, MontosAcumulados>(dias.map((dia) => [dia, montosEnCero()]));
  const delConcepto = new Map<ConceptoDeIngresoDeReporte, MontosAcumulados>(
    CONCEPTOS_DE_INGRESO_DE_REPORTE.map((concepto) => [concepto, montosEnCero()]),
  );
  const total = montosEnCero();
  for (const fila of filas) {
    acumularMonto(total, fila.metodo, fila.monto, fila.cantidad);
    const dia = delDia.get(fila.fecha);
    if (dia !== undefined) acumularMonto(dia, fila.metodo, fila.monto, fila.cantidad);
    const concepto = delConcepto.get(fila.concepto as ConceptoDeIngresoDeReporte);
    if (concepto !== undefined) acumularMonto(concepto, fila.metodo, fila.monto, fila.cantidad);
  }
  const sumaDe = (tramoDesde: string, tramoHasta: string): MontosAcumulados =>
    sumarMontosAcumulados(
      dias.filter((dia) => dia >= tramoDesde && dia <= tramoHasta).map((dia) => delDia.get(dia) ?? montosEnCero()),
    );
  return {
    ingresos: {
      total: montosParaLaRespuesta(total),
      porConcepto: CONCEPTOS_DE_INGRESO_DE_REPORTE.map((concepto) => ({
        concepto,
        ...montosParaLaRespuesta(delConcepto.get(concepto) ?? montosEnCero()),
      })),
    },
    porDia: dias.map((fecha) => ({ fecha, ...montosParaLaRespuesta(delDia.get(fecha) ?? montosEnCero()) })),
    porSemana: semanasDelRango(desde, hasta).map((semana) => ({
      desde: semana.desde,
      hasta: semana.hasta,
      ...montosParaLaRespuesta(sumaDe(semana.desde, semana.hasta)),
    })),
    porMes: mesesDelRango(desde, hasta).map((mes) => ({
      mes: mes.mes,
      desde: mes.desde,
      hasta: mes.hasta,
      ...montosParaLaRespuesta(sumaDe(mes.desde, mes.hasta)),
    })),
  };
}

/**
 * Los descuentos otorgados de los ingresos que entraron con código (criterio 19): `totalSinDescuento` y `montoDescontado` de la 015 (`totalSinDescuento` y `montoDescontado`
 * con lo guardado en la matrícula, un ajuste del administrador cuenta como base, D-03) y `totalCobrado`, la suma de los montos de los ingresos.
 */
export function armarDescuentos(filas: readonly FilaDeIngresoConCodigo[]): RespuestaIngresos['descuentos'] {
  let sinDescuento = new Decimal(0);
  let descontado = new Decimal(0);
  let cobrado = new Decimal(0);
  for (const fila of filas) {
    const datos = datosDelTotalDeLaFila(fila);
    sinDescuento = sinDescuento.plus(totalSinDescuento(datos));
    descontado = descontado.plus(montoDescontado(datos));
    cobrado = cobrado.plus(fila.monto);
  }
  return {
    cantidad: filas.length,
    totalSinDescuento: aTextoMonto(sinDescuento),
    montoDescontado: aTextoMonto(descontado),
    totalCobrado: aTextoMonto(cobrado),
  };
}

/** Los filtros que deciden si los egresos aplican (criterio 20). */
export interface FiltrosQueDecidenLosEgresos {
  readonly planId?: string | undefined;
  readonly codigo?: string | undefined;
  readonly metodo?: MetodoPago | undefined;
  readonly concepto?: ConceptoMovimiento | undefined;
}

/**
 * `true` si los egresos aplican con estos filtros: un egreso no tiene plan ni código, siempre es en efectivo y solo tiene tres conceptos (el `AJUSTE` cuenta como egreso e
 * ingreso). Con `planId`, `codigo`, un método que no es efectivo o un concepto que solo es de ingreso, `egresos` y `neto` son `null`.
 */
export function losEgresosAplican(filtros: FiltrosQueDecidenLosEgresos): boolean {
  if (filtros.planId !== undefined || filtros.codigo !== undefined) return false;
  if (filtros.metodo !== undefined && filtros.metodo !== 'EFECTIVO') return false;
  if (
    filtros.concepto !== undefined &&
    !(CONCEPTOS_DE_EGRESO_DE_REPORTE as readonly string[]).includes(filtros.concepto)
  )
    return false;
  return true;
}

/** Los egresos del rango: el total y una fila por concepto (siempre los tres, en el orden del contrato). */
export function armarEgresos(filas: readonly FilaDeEgresoAgregado[]): NonNullable<RespuestaIngresos['egresos']> {
  let total = new Decimal(0);
  const porConcepto = new Map<ConceptoDeEgresoDeReporte, { monto: Decimal; cantidad: number }>(
    CONCEPTOS_DE_EGRESO_DE_REPORTE.map((concepto) => [concepto, { monto: new Decimal(0), cantidad: 0 }]),
  );
  for (const fila of filas) {
    total = total.plus(fila.monto);
    const concepto = porConcepto.get(fila.concepto as ConceptoDeEgresoDeReporte);
    if (concepto !== undefined) {
      concepto.monto = concepto.monto.plus(fila.monto);
      concepto.cantidad += fila.cantidad;
    }
  }
  return {
    total: aTextoMonto(total),
    porConcepto: CONCEPTOS_DE_EGRESO_DE_REPORTE.map((concepto) => {
      const fila = porConcepto.get(concepto) ?? { monto: new Decimal(0), cantidad: 0 };
      return { concepto, monto: aTextoMonto(fila.monto), cantidad: fila.cantidad };
    }),
  };
}

/** El neto: ingresos menos egresos, con signo (criterio 20). */
export function calcularNeto(ingresos: Ingresos, egresos: NonNullable<RespuestaIngresos['egresos']>): string {
  return aTextoMonto(new Decimal(ingresos.total.total).minus(egresos.total));
}
