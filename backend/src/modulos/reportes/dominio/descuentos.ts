import type {
  CodigoDeDescuentoDeReporte,
  RespuestaUsoDeDescuentos,
  UsoDeDescuentoDeReporte,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import type { FilaDeUsoDeDescuento } from '../../caja';
import { datosDelTotalDeLaFila, montoDescontado, totalSinDescuento } from '../../pagos';

/**
 * El armado de R9 «Uso de descuentos» (spec 033b, criterios 29 y 30): los usos uno por uno, una fila por código y los totales. El total sin descuento y el monto descontado
 * salen de las funciones de la 015 con lo guardado en la matrícula (un ajuste del administrador cuenta como base, D-03), igual que los descuentos de R1, y el total cobrado
 * es el monto del ingreso. Todo con `Decimal`. Funciones puras, sin base de datos.
 */

type Armado = Pick<RespuestaUsoDeDescuentos, 'codigos' | 'usos' | 'totales'>;

interface Sumas {
  usos: number;
  sinDescuento: Decimal;
  descontado: Decimal;
  cobrado: Decimal;
}

const sumasEnCero = (): Sumas => ({
  usos: 0,
  sinDescuento: new Decimal(0),
  descontado: new Decimal(0),
  cobrado: new Decimal(0),
});

function sumar(sumas: Sumas, uso: { sinDescuento: Decimal; descontado: Decimal; cobrado: Decimal }): void {
  sumas.usos += 1;
  sumas.sinDescuento = sumas.sinDescuento.plus(uso.sinDescuento);
  sumas.descontado = sumas.descontado.plus(uso.descontado);
  sumas.cobrado = sumas.cobrado.plus(uso.cobrado);
}

export function armarUsosDeDescuento(filas: readonly FilaDeUsoDeDescuento[]): Armado {
  const total = sumasEnCero();
  const porCodigo = new Map<string, { tipo: FilaDeUsoDeDescuento['codigo_tipo']; valor: string; sumas: Sumas }>();
  const usos = filas.map((fila): UsoDeDescuentoDeReporte => {
    const datos = datosDelTotalDeLaFila(fila);
    const uso = {
      sinDescuento: totalSinDescuento(datos),
      descontado: montoDescontado(datos),
      cobrado: new Decimal(fila.monto),
    };
    sumar(total, uso);
    const delCodigo = porCodigo.get(fila.descuento_codigo) ?? {
      tipo: fila.codigo_tipo,
      valor: fila.codigo_valor,
      sumas: sumasEnCero(),
    };
    sumar(delCodigo.sumas, uso);
    porCodigo.set(fila.descuento_codigo, delCodigo);
    return {
      fecha: fila.fecha,
      codigo: fila.descuento_codigo,
      alumno: { nombres: fila.alumno_nombres ?? '', apellidos: fila.alumno_apellidos ?? '' },
      plan: fila.plan,
      mes: fila.mes,
      metodo: fila.metodo,
      totalSinDescuento: aTextoMonto(uso.sinDescuento),
      montoDescontado: aTextoMonto(uso.descontado),
      totalCobrado: aTextoMonto(uso.cobrado),
    };
  });
  const codigos = [...porCodigo.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([codigo, { tipo, valor, sumas }]): CodigoDeDescuentoDeReporte => ({
      codigo,
      tipo,
      valor: aTextoMonto(valor),
      usos: sumas.usos,
      totalSinDescuento: aTextoMonto(sumas.sinDescuento),
      montoDescontado: aTextoMonto(sumas.descontado),
      totalCobrado: aTextoMonto(sumas.cobrado),
    }));
  return {
    codigos,
    usos,
    totales: {
      usos: total.usos,
      totalSinDescuento: aTextoMonto(total.sinDescuento),
      montoDescontado: aTextoMonto(total.descontado),
      totalCobrado: aTextoMonto(total.cobrado),
    },
  };
}
