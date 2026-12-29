import type { IngresosPorMetodo as IngresosDeLaRespuesta } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import { elegirMensualidades, type MensualidadDeUnMes } from '../../mensualidades/dominio/mensualidad-elegida';
import { mesDeTexto, ultimoDiaDelMes } from '../../mensualidades/dominio/ventana';

/**
 * Los cálculos del dashboard del administrador (spec 032, DT-4, DT-5, DT-7, DT-8). Funciones puras: sin base de datos, sin Nest y sin depender de la zona del
 * proceso (por eso importa solo los archivos de dominio de las mensualidades, no sus módulos de Nest). `hoy` ya es la fecha de Lima (`AAAA-MM-DD`) y los meses van como `AAAA-MM`. Los montos son siempre `Decimal`, nunca `number`.
 */

export interface EntradaDeAlumnos<F> {
  /** Hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** El mes en curso (M), `AAAA-MM`. */
  readonly mes: string;
  readonly diasPorVencer: number;
  /** Las mensualidades de cada alumno por mes (`agruparPorMes`): la pagada manda sobre la que está en verificación. */
  readonly porAlumno: ReadonlyMap<string, ReadonlyMap<string, MensualidadDeUnMes<F>>>;
}

/**
 * Los alumnos activos y por vencer (D-42 punto 3, HU-11, DT-4). Activo es quien tiene la mensualidad de M pagada; por vencer, quien `estadoDeMensualidad`
 * deja en `POR_VENCER`: la misma cuenta de `totales.POR_VENCER` del listado de mensualidades, porque usa `elegirMensualidades` con los mismos datos.
 */
export function contarAlumnos<F>(entrada: EntradaDeAlumnos<F>): { activos: number; porVencer: number } {
  let activos = 0;
  let porVencer = 0;
  for (const meses of entrada.porAlumno.values()) {
    if (meses.get(entrada.mes)?.pagada === true) activos += 1;
    const { estado } = elegirMensualidades({
      hoy: entrada.hoy,
      mes: entrada.mes,
      diasPorVencer: entrada.diasPorVencer,
      meses,
    });
    if (estado === 'POR_VENCER') porVencer += 1;
  }
  return { activos, porVencer };
}

/**
 * El día en que empieza «por vencer» en el mes `mes` (`AAAA-MM`): `último día − diasPorVencer + 1`, como mínimo el día 1, como `AAAA-MM-DD` (DT-5). Es la
 * misma cuenta de `estaPorVencer`; antes de ese día nadie está por vencer.
 */
export function inicioDePorVencer(mes: string, diasPorVencer: number): string {
  const ultimo = ultimoDiaDelMes(mesDeTexto(mes));
  const diasDelMes = Number(ultimo.slice(8, 10));
  const primero = Math.max(1, diasDelMes - diasPorVencer + 1);
  return `${mes}-${String(primero).padStart(2, '0')}`;
}

export interface IngresosSumados {
  readonly efectivo: Decimal;
  readonly yape: Decimal;
  readonly transferencia: Decimal;
}

/** Los ingresos de un periodo como los montos de la respuesta (texto con dos decimales) y el total de los tres métodos, sumado con `Decimal`. */
export function ingresosParaLaRespuesta(ingresos: IngresosSumados): IngresosDeLaRespuesta {
  const total = ingresos.efectivo.plus(ingresos.yape).plus(ingresos.transferencia);
  return {
    efectivo: aTextoMonto(ingresos.efectivo),
    yape: aTextoMonto(ingresos.yape),
    transferencia: aTextoMonto(ingresos.transferencia),
    total: aTextoMonto(total),
  };
}
