import {
  diaDeCalendario,
  fechaDeDiaDeCalendario,
  type InscripcionEnLineaDeReporte,
  periodoDeMeses,
  type RespuestaInscripcionesEnLinea,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import type { FilaDeInscripcionEnLinea } from '../../caja';
import { fechaYHoraAIso } from './instantes';

/**
 * El armado de «Inscripciones en línea» (spec 044, criterios 8, 10 y 12): las filas campo por campo (nunca se copia la fila de la base, que trae las claves de los
 * archivos), los totales por método con `Decimal` y las partes en que se puede descargar el rango. Funciones puras, sin base de datos.
 */

type Armado = Pick<RespuestaInscripcionesEnLinea, 'inscripciones' | 'totales'>;

export function armarInscripcionesEnLinea(filas: readonly FilaDeInscripcionEnLinea[]): Armado {
  let yape = new Decimal(0);
  let transferencia = new Decimal(0);
  const inscripciones = filas.map((fila): InscripcionEnLineaDeReporte => {
    if (fila.metodo === 'YAPE') yape = yape.plus(fila.monto);
    else transferencia = transferencia.plus(fila.monto);
    return {
      fecha: fila.fecha,
      enviadoEn: fechaYHoraAIso(fila.enviado_en),
      alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
      dni: fila.dni,
      apoderado:
        fila.apoderado_nombres === null || fila.apoderado_apellidos === null
          ? null
          : { nombres: fila.apoderado_nombres, apellidos: fila.apoderado_apellidos },
      celular: fila.celular,
      plan: fila.plan,
      periodo: periodoDeMeses(fila.mes, fila.meses),
      metodo: fila.metodo,
      numeroOperacion: fila.numero_operacion,
      fechaOperacion: fila.fecha_operacion,
      monto: aTextoMonto(fila.monto),
      comprobantePor: fila.enviado_por_recepcion ? 'RECEPCION' : 'PERSONA',
      verificadoPor: { nombres: fila.verificado_por_nombres, apellidos: fila.verificado_por_apellidos },
      conFoto: fila.foto_clave !== null,
    };
  });
  return {
    inscripciones,
    totales: {
      cantidad: inscripciones.length,
      yape: aTextoMonto(yape),
      transferencia: aTextoMonto(transferencia),
      monto: aTextoMonto(yape.plus(transferencia)),
    },
  };
}

export interface PartesPorFechas {
  /** Cuántas filas hay en cada día que tiene alguna, en orden de fecha y dentro del rango. */
  readonly porDia: readonly { readonly fecha: string; readonly cantidad: number }[];
  readonly desde: string;
  readonly hasta: string;
  /** Cuántas filas admite una parte. */
  readonly tope: number;
}

/**
 * Parte el rango por fechas, sin huecos ni días repetidos, con la mayor cantidad que quepa en cada parte (044, criterio 12). Se abre una parte cuando el día siguiente
 * con filas no cabe; cada una termina el día anterior al primero de la que sigue, la primera empieza en `desde` y la última termina en `hasta`. Un día que solo ya
 * pasa del tope queda en su propia parte, con su cantidad. Sin filas, una sola parte con 0.
 */
export function partirPorFechas({
  porDia,
  desde,
  hasta,
  tope,
}: PartesPorFechas): RespuestaInscripcionesEnLinea['archivos'] {
  const partes: RespuestaInscripcionesEnLinea['archivos'] = [];
  let inicio = desde;
  let cantidad = 0;
  for (const dia of porDia) {
    if (cantidad > 0 && cantidad + dia.cantidad > tope) {
      partes.push({ desde: inicio, hasta: fechaDeDiaDeCalendario(diaDeCalendario(dia.fecha) - 1), cantidad });
      inicio = dia.fecha;
      cantidad = 0;
    }
    cantidad += dia.cantidad;
  }
  partes.push({ desde: inicio, hasta, cantidad });
  return partes;
}
