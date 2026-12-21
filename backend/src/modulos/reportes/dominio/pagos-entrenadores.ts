import type { PagoEntrenador, RespuestaPagosEntrenadores } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';

/**
 * El armado de R14 «Pagos a entrenadores» (spec 033b, criterio 31): los pagos cancelados con su origen y la fecha de su caja, el total por entrenador y los totales
 * (cantidad, monto, desde caja y externo), con `Decimal`. Funciones puras, sin base de datos. Del entrenador y de quien registró, solo nombres y apellidos (criterio 9).
 */

type Armado = Pick<RespuestaPagosEntrenadores, 'pagos' | 'porEntrenador' | 'totales'>;

const colador = new Intl.Collator('es');

export function armarPagosEntrenadores(filas: readonly PagoEntrenador[]): Armado {
  let monto = new Decimal(0);
  let desdeCaja = new Decimal(0);
  let externo = new Decimal(0);
  const porEntrenador = new Map<string, { nombres: string; apellidos: string; cantidad: number; monto: Decimal }>();
  const pagos = filas.map((fila): Armado['pagos'][number] => {
    monto = monto.plus(fila.monto);
    if (fila.origen === 'DESDE_CAJA') desdeCaja = desdeCaja.plus(fila.monto);
    else externo = externo.plus(fila.monto);
    const suyo = porEntrenador.get(fila.entrenador.id) ?? {
      nombres: fila.entrenador.nombres,
      apellidos: fila.entrenador.apellidos,
      cantidad: 0,
      monto: new Decimal(0),
    };
    suyo.cantidad += 1;
    suyo.monto = suyo.monto.plus(fila.monto);
    porEntrenador.set(fila.entrenador.id, suyo);
    return {
      periodo: fila.periodo,
      fechaPago: fila.fechaPago,
      entrenador: { nombres: fila.entrenador.nombres, apellidos: fila.entrenador.apellidos },
      concepto: fila.concepto,
      origen: fila.origen,
      monto: aTextoMonto(fila.monto),
      cajaFecha: fila.movimientoCaja?.fecha ?? null,
      registradoPor: { nombres: fila.registradoPor.nombres, apellidos: fila.registradoPor.apellidos },
    };
  });
  return {
    pagos,
    porEntrenador: [...porEntrenador.values()]
      .sort((a, b) => colador.compare(a.apellidos, b.apellidos) || colador.compare(a.nombres, b.nombres))
      .map((suyo) => ({
        entrenador: { nombres: suyo.nombres, apellidos: suyo.apellidos },
        cantidad: suyo.cantidad,
        monto: aTextoMonto(suyo.monto),
      })),
    totales: {
      cantidad: filas.length,
      monto: aTextoMonto(monto),
      desdeCaja: aTextoMonto(desdeCaja),
      externo: aTextoMonto(externo),
    },
  };
}
