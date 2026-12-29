import type {
  CierreDeReporteDeAsistencia,
  ClaseParticular,
  ClaseParticularDeReporte,
  ClasesParticularesPorEntrenador,
  ExcepcionDeReporte,
  OcupacionPorHoraDeReporte,
  RespuestaCierresYRecuperaciones,
  RespuestaExcepciones,
  RespuestaOcupacionDeAforo,
  TipoDeExcepcion,
  TotalesDeClasesParticulares,
} from '@aquagestion/contratos';
import { aDecimal, aTextoMonto } from '../../../comun/dinero';
import type { Decimal } from '../../../infraestructura/prisma';
import type { HoraDeLaSemana } from '../../matriculas';
import { porcentajeDeTexto } from './asistencia';

/**
 * Las cifras de R10, R11, R13 y R15 (spec 034b, criterios 23, 25, 27 y 29; DT-7). Funciones puras: sin base de datos, sin Nest y sin depender de la zona del proceso (las fechas y las horas ya
 * llegan en Lima). Los montos se suman con `Decimal` y los porcentajes salen de `porcentajeDeTexto` (un decimal, mitad hacia arriba, texto): nunca coma flotante.
 */

// ---------------------------------------------------------------------------------------------------------------------
// R10 · Clases particulares
// ---------------------------------------------------------------------------------------------------------------------

/** La fila de R10 de una clase de la 016: solo el último pago con su método, su estado y su monto (nunca su número de operación ni su comprobante). */
export function filaDeClaseParticular(clase: ClaseParticular): ClaseParticularDeReporte {
  return {
    fecha: clase.fecha,
    horaInicio: clase.horaInicio,
    horaFin: clase.horaFin,
    duracionMinutos: clase.duracionMinutos,
    alumno: { nombres: clase.alumno.nombres, apellidos: clase.alumno.apellidos },
    entrenador: { nombres: clase.entrenador.nombres, apellidos: clase.entrenador.apellidos },
    estado: clase.estado,
    precio: clase.precio,
    pago:
      clase.ultimoPago === null
        ? null
        : { metodo: clase.ultimoPago.metodo, estado: clase.ultimoPago.estado, monto: clase.ultimoPago.monto },
  };
}

/**
 * Las cifras de un conjunto de clases (criterio 23): `generadas` todas; `autorizadas` las que llegaron a autorizarse (`AUTORIZADA`, `PAGADA` y `REALIZADA`); `cobradas` las `PAGADA` o
 * `REALIZADA`; `realizadas` las `REALIZADA`; `canceladas` las `CANCELADA`; `montoCobrado` la suma de los pagos **confirmados** de las cobradas. Una clase en verificación (`AUTORIZADA`
 * con un pago pendiente) no es cobrada ni suma.
 */
export function cifrasDeClasesParticulares(clases: readonly ClaseParticular[]): TotalesDeClasesParticulares {
  let autorizadas = 0;
  let cobradas = 0;
  let realizadas = 0;
  let canceladas = 0;
  let cobrado: Decimal = aDecimal('0');
  for (const clase of clases) {
    const estado = clase.estado;
    if (estado === 'AUTORIZADA' || estado === 'PAGADA' || estado === 'REALIZADA') autorizadas += 1;
    if (estado === 'REALIZADA') realizadas += 1;
    if (estado === 'CANCELADA') canceladas += 1;
    if (estado === 'PAGADA' || estado === 'REALIZADA') {
      cobradas += 1;
      if (clase.ultimoPago?.estado === 'CONFIRMADO') cobrado = cobrado.plus(aDecimal(clase.ultimoPago.monto));
    }
  }
  return {
    generadas: clases.length,
    autorizadas,
    cobradas,
    realizadas,
    canceladas,
    montoCobrado: aTextoMonto(cobrado),
  };
}

const colador = new Intl.Collator('es');

/** Las cifras de cada entrenador, por apellidos, nombres e id (criterio 23). Se agrupa por la persona y no por su nombre: dos entrenadores con el mismo nombre son dos filas. */
export function clasesParticularesPorEntrenador(clases: readonly ClaseParticular[]): ClasesParticularesPorEntrenador[] {
  const porEntrenador = new Map<string, ClaseParticular[]>();
  for (const clase of clases) {
    const propias = porEntrenador.get(clase.entrenador.id) ?? [];
    propias.push(clase);
    porEntrenador.set(clase.entrenador.id, propias);
  }
  return [...porEntrenador.entries()]
    .map(([id, propias]) => ({ id, propias, entrenador: (propias[0] as ClaseParticular).entrenador }))
    .sort(
      (a, b) =>
        colador.compare(a.entrenador.apellidos, b.entrenador.apellidos) ||
        colador.compare(a.entrenador.nombres, b.entrenador.nombres) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .map(({ propias, entrenador }) => ({
      entrenador: { nombres: entrenador.nombres, apellidos: entrenador.apellidos },
      ...cifrasDeClasesParticulares(propias),
    }));
}

// ---------------------------------------------------------------------------------------------------------------------
// R11 · Ocupación por hora
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Las filas de la semana del mes con su ocupación (criterio 25; 038b, criterio 37), tal como las leyó `leerOcupacionDeLaSemana` (la misma del dashboard): `filtros` deja solo las de un día o una hora. El
 * porcentaje es `ocupados × 100 ÷ cupo` con `Decimal`; una hora cerrada no tiene porcentaje. Los totales son los de las filas que quedan; el porcentaje total, el de las abiertas.
 */
export function armarOcupacionPorHora(
  horas: readonly HoraDeLaSemana[],
  filtros: { readonly diaSemana?: number | undefined; readonly horaInicio?: string | undefined },
): Pick<RespuestaOcupacionDeAforo, 'horas' | 'totales'> {
  const filas: OcupacionPorHoraDeReporte[] = horas
    .filter(
      (hora) =>
        (filtros.diaSemana === undefined || hora.diaSemana === filtros.diaSemana) &&
        (filtros.horaInicio === undefined || hora.horaInicio === filtros.horaInicio),
    )
    .map((hora) => ({
      diaSemana: hora.diaSemana,
      horaInicio: hora.horaInicio,
      horaFin: hora.horaFin,
      cupo: hora.cupo,
      pagados: hora.pagados,
      reservados: hora.reservados,
      extras: hora.extras,
      ocupados: hora.ocupados,
      libres: hora.libres,
      porcentajeOcupacion: hora.cupo === null ? null : porcentajeDeTexto(hora.ocupados, hora.cupo),
    }));
  const abiertas = filas.filter((fila) => fila.cupo !== null);
  const cupo = abiertas.reduce((suma, fila) => suma + (fila.cupo ?? 0), 0);
  return {
    horas: filas,
    totales: {
      horas: filas.length,
      cupo,
      ocupados: filas.reduce((suma, fila) => suma + fila.ocupados, 0),
      libres: filas.reduce((suma, fila) => suma + fila.libres, 0),
      porcentajeOcupacion:
        cupo === 0
          ? null
          : porcentajeDeTexto(
              abiertas.reduce((suma, fila) => suma + fila.ocupados, 0),
              cupo,
            ),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// R13 · Excepciones
// ---------------------------------------------------------------------------------------------------------------------

/** Una excepción con lo que hace falta para ordenarla: el id de su registro desempata (fecha, hora e id). */
export interface ExcepcionConId {
  readonly id: string;
  readonly fila: ExcepcionDeReporte;
}

/** Las excepciones por fecha, hora e id (criterio 27) y sus cantidades por tipo. */
export function armarExcepciones(
  excepciones: readonly ExcepcionConId[],
): Pick<RespuestaExcepciones, 'excepciones' | 'totales'> {
  const ordenadas = [...excepciones].sort(
    (a, b) =>
      (a.fila.fecha < b.fila.fecha ? -1 : a.fila.fecha > b.fila.fecha ? 1 : 0) ||
      (a.fila.hora < b.fila.hora ? -1 : a.fila.hora > b.fila.hora ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const totales: Record<TipoDeExcepcion, number> = {
    RECUPERABLE: 0,
    RECUPERACION: 0,
    FUERA_HORARIO: 0,
    AJUSTE_MONTO: 0,
  };
  for (const { fila } of ordenadas) totales[fila.tipo] += 1;
  return { excepciones: ordenadas.map(({ fila }) => fila), totales };
}

// ---------------------------------------------------------------------------------------------------------------------
// R15 · Cierres y recuperaciones
// ---------------------------------------------------------------------------------------------------------------------

/** Los totales de R15 (criterio 29): cierres, anulados, clases afectadas, y cuántas de ellas con y sin recuperación. */
export function totalesDeCierres(
  cierres: readonly CierreDeReporteDeAsistencia[],
): RespuestaCierresYRecuperaciones['totales'] {
  let clasesAfectadas = 0;
  let conRecuperacion = 0;
  for (const cierre of cierres) {
    clasesAfectadas += cierre.clases.length;
    conRecuperacion += cierre.clases.filter((clase) => clase.recuperacion !== null).length;
  }
  return {
    cierres: cierres.length,
    anulados: cierres.filter((cierre) => cierre.estado === 'ANULADO').length,
    clasesAfectadas,
    conRecuperacion,
    sinRecuperacion: clasesAfectadas - conRecuperacion,
  };
}
