import {
  type AjustesPorPersonaDeReporte,
  type CobroAjustadoDeReporte,
  periodoDeMeses,
  type RespuestaAjustesDeMonto,
  type TotalesDeAjustes,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import type { FilaDeCobroAjustado, FilaDeMontosAjustados } from '../../caja';

/**
 * El armado de R9 «Ajustes de monto» y del bloque `ajustes` de R1 (spec 039, criterios 12 y 13): los cobros ajustados uno por uno, la suma por quien ajustó y los totales. Las
 * rebajas y los recargos se suman por separado y en positivo (cobrado menos calculado, según el signo). Todo con `Decimal`. Funciones puras, sin base de datos.
 */

interface Sumas {
  cantidad: number;
  calculado: Decimal;
  rebajas: Decimal;
  recargos: Decimal;
  cobrado: Decimal;
}

const sumasEnCero = (): Sumas => ({
  cantidad: 0,
  calculado: new Decimal(0),
  rebajas: new Decimal(0),
  recargos: new Decimal(0),
  cobrado: new Decimal(0),
});

function sumar(sumas: Sumas, fila: FilaDeMontosAjustados): void {
  const calculado = new Decimal(fila.monto_calculado);
  const cobrado = new Decimal(fila.monto);
  const diferencia = cobrado.minus(calculado);
  sumas.cantidad += 1;
  sumas.calculado = sumas.calculado.plus(calculado);
  sumas.cobrado = sumas.cobrado.plus(cobrado);
  if (diferencia.isNegative()) sumas.rebajas = sumas.rebajas.minus(diferencia);
  else sumas.recargos = sumas.recargos.plus(diferencia);
}

const aTotales = (sumas: Sumas): TotalesDeAjustes => ({
  cantidad: sumas.cantidad,
  montoCalculado: aTextoMonto(sumas.calculado),
  rebajas: aTextoMonto(sumas.rebajas),
  recargos: aTextoMonto(sumas.recargos),
  montoCobrado: aTextoMonto(sumas.cobrado),
});

/** Los totales de los cobros ajustados (los mismos en R1 y en R9). */
export function totalesDeAjustes(filas: readonly FilaDeMontosAjustados[]): TotalesDeAjustes {
  const total = sumasEnCero();
  for (const fila of filas) sumar(total, fila);
  return aTotales(total);
}

/** El colador del español, para ordenar a las personas por apellidos y nombres. */
const COLADOR = new Intl.Collator('es');

export function armarAjustesDeMonto(
  filas: readonly FilaDeCobroAjustado[],
): Pick<RespuestaAjustesDeMonto, 'cobros' | 'porPersona' | 'totales'> {
  const personas = new Map<string, { nombres: string; apellidos: string; sumas: Sumas }>();
  const cobros = filas.map((fila): CobroAjustadoDeReporte => {
    const persona = personas.get(fila.ajustado_por_id) ?? {
      nombres: fila.ajustado_por_nombres,
      apellidos: fila.ajustado_por_apellidos,
      sumas: sumasEnCero(),
    };
    sumar(persona.sumas, fila);
    personas.set(fila.ajustado_por_id, persona);
    return {
      fecha: fila.fecha,
      alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
      plan: fila.plan,
      periodo: periodoDeMeses(fila.mes, fila.meses),
      concepto: fila.concepto as CobroAjustadoDeReporte['concepto'],
      metodo: fila.metodo,
      montoCalculado: aTextoMonto(fila.monto_calculado),
      montoCobrado: aTextoMonto(fila.monto),
      diferencia: aTextoMonto(new Decimal(fila.monto).minus(fila.monto_calculado)),
      motivo: fila.motivo,
      ajustadoPor: { nombres: fila.ajustado_por_nombres, apellidos: fila.ajustado_por_apellidos },
    };
  });
  const porPersona = [...personas.values()]
    .sort((a, b) => COLADOR.compare(a.apellidos, b.apellidos) || COLADOR.compare(a.nombres, b.nombres))
    .map(({ nombres, apellidos, sumas }): AjustesPorPersonaDeReporte => ({
      ajustadoPor: { nombres, apellidos },
      ...aTotales(sumas),
    }));
  return { cobros, porPersona, totales: totalesDeAjustes(filas) };
}
