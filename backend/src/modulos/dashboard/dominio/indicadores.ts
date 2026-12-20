import type {
  ClaseDelDashboard,
  IngresosPorMetodo as IngresosDeLaRespuesta,
  NivelNatacion,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import { ordenDeClases } from '../../clases/dominio/clase';
import { elegirMensualidades, type MensualidadDeUnMes } from '../../mensualidades/dominio/mensualidad-elegida';
import { mesDeTexto, ultimoDiaDelMes } from '../../mensualidades/dominio/ventana';

/**
 * Los cálculos del dashboard del administrador (spec 032, DT-4, DT-5, DT-7, DT-8). Funciones puras: sin base de datos, sin Nest y sin depender de la zona del
 * proceso (por eso importa solo los archivos de dominio de clases y mensualidades, no sus módulos de Nest). `hoy` ya es la fecha de Lima (`AAAA-MM-DD`) y los meses van como `AAAA-MM`. Los montos son siempre `Decimal`, nunca `number`.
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

/** Los cupos libres de una clase: `max(0, aforo − ocupados)`, la misma cifra de `cuposRestantes` de la ocupación de clases (criterio 14 e). */
export function cuposLibres(aforo: number, ocupados: number): number {
  return Math.max(0, aforo - ocupados);
}

export interface ClaseLeida {
  readonly id: string;
  readonly nivel: NivelNatacion;
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly aforo: number;
  readonly nombres: string;
  readonly apellidos: string;
}

/**
 * Las clases del dashboard en el orden de la grilla (día, hora de inicio, nivel e id), cada una con su ocupación (0 si no aparece en `ocupacion`) y sus
 * cupos libres. El entrenador lleva solo nombres y apellidos (DT-8).
 */
export function armarClases(
  clases: readonly ClaseLeida[],
  ocupacion: ReadonlyMap<string, number>,
): ClaseDelDashboard[] {
  return [...clases].sort(ordenDeClases).map((clase) => {
    const ocupados = ocupacion.get(clase.id) ?? 0;
    return {
      id: clase.id,
      nivel: clase.nivel,
      diaSemana: clase.diaSemana as ClaseDelDashboard['diaSemana'],
      horaInicio: clase.horaInicio as ClaseDelDashboard['horaInicio'],
      horaFin: clase.horaFin,
      aforo: clase.aforo,
      ocupados,
      libres: cuposLibres(clase.aforo, ocupados),
      entrenador: { nombres: clase.nombres, apellidos: clase.apellidos },
    };
  });
}
