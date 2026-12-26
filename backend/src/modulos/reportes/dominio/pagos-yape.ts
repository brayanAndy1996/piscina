import { periodoDeMeses, type RespuestaPagosYapeTransferencia } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import { type FilaDePagoPorVerificar } from '../../pagos';
import { fechaYHoraAIso } from './instantes';

/**
 * El armado de R8 «Pagos por Yape y transferencia» (spec 033b, criterios 27 y 28): los pagos sin confirmar uno por uno y los totales de pendientes y rechazados, con `Decimal`.
 * Funciones puras, sin base de datos. De las personas, solo nombres y apellidos (criterio 9).
 */

type Armado = Pick<RespuestaPagosYapeTransferencia, 'pagos' | 'totales'>;

export function armarPagosYape(filas: readonly FilaDePagoPorVerificar[]): Armado {
  let montoPendientes = new Decimal(0);
  let montoRechazados = new Decimal(0);
  let pendientes = 0;
  let rechazados = 0;
  const pagos = filas.map((fila): Armado['pagos'][number] => {
    if (fila.estado === 'RECHAZADO') {
      rechazados += 1;
      montoRechazados = montoRechazados.plus(fila.monto);
    } else {
      pendientes += 1;
      montoPendientes = montoPendientes.plus(fila.monto);
    }
    return {
      enviadoEn: fechaYHoraAIso(fila.enviado_en),
      metodo: fila.metodo,
      estado: fila.estado,
      monto: aTextoMonto(fila.monto),
      persona: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
      concepto: fila.concepto,
      periodo: fila.mes === null || fila.meses === null ? null : periodoDeMeses(fila.mes, fila.meses),
      numeroOperacion: fila.numero_operacion,
      fechaOperacion: fila.fecha_operacion,
      verificadoPor:
        fila.verificado_por_nombres === null || fila.verificado_por_apellidos === null
          ? null
          : { nombres: fila.verificado_por_nombres, apellidos: fila.verificado_por_apellidos },
      verificadoEn: fila.verificado_en === null ? null : fechaYHoraAIso(fila.verificado_en),
      motivoRechazo: fila.motivo_rechazo,
    };
  });
  return {
    pagos,
    totales: {
      pendientes: { cantidad: pendientes, monto: aTextoMonto(montoPendientes) },
      rechazados: { cantidad: rechazados, monto: aTextoMonto(montoRechazados) },
    },
  };
}
