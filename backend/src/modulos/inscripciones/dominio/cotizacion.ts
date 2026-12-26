import { type Cotizacion, periodoDeMeses } from '@aquagestion/contratos';
import { Decimal } from '../../../infraestructura/prisma';
import { hoyEnLima } from '../../../comun/fechas';
import { aTextoMonto } from '../../../comun/dinero';
import { type ClaseElegida, clasesRestantes, diasDelMes, totalDelCobro } from '../../matriculas/dominio/cobro';

/**
 * La cotización de una inscripción (spec 005, criterios 9 y 11, y spec 039, criterios 2 y 4; HU-34, RN-25, D-03, D-43 punto 10): pura y calculada con "ahora" en America/Lima.
 * Es lo que ve el cliente y lo que se guarda en el cobro: el envío la vuelve a calcular y compara (criterio 19). El precio del plan es el total de un mes, cualquier día, y la
 * matrícula nace con todas las clases del plan; `clasesRestantes` es informativo, salvo que no quede ninguna (`SIN_CLASES_EN_EL_MES`, lo decide quien cotiza).
 */

export interface PlanParaCotizar {
  /** Texto con dos decimales (`"120.00"`), tal como sale de `numeric(10,2)`. */
  precio: string;
  clasesPorMes: number;
}

/**
 * La cotización de `meses` meses seguidos desde el de `ahora`, con los números de la matrícula de un mes. El precio se copia del plan (HU-19) y el total sale de `totalDelCobro`, redondeado hacia arriba una sola
 * vez. `fechaFin` es el último día del último mes; `clasesRestantes` son las del primer mes.
 */
export function cotizarInscripcion(
  plan: PlanParaCotizar,
  clases: readonly ClaseElegida[],
  ahora: Date,
  meses = 1,
): Cotizacion {
  const hoy = hoyEnLima(ahora);
  const [anio = '0', mes = '0'] = hoy.split('-');
  const monto = totalDelCobro({ precioPlan: new Decimal(plan.precio), meses });
  const periodo = periodoDeMeses(`${anio}-${mes}`, meses);
  const [anioFin = 0, mesFin = 0] = periodo.hasta.split('-').map(Number);
  return {
    periodo,
    fechaInicio: hoy,
    fechaFin: `${periodo.hasta}-${String(diasDelMes(anioFin, mesFin)).padStart(2, '0')}`,
    clasesRestantes: clasesRestantes(clases, ahora),
    clasesTotales: plan.clasesPorMes,
    clasesPorMes: plan.clasesPorMes,
    precioPlan: aTextoMonto(plan.precio),
    monto: aTextoMonto(monto),
  };
}
