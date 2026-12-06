// Contrato público del módulo de matrículas para las historias siguientes (spec 005, "Interfaces del backend"):
//   contarOcupacion(tx, claseIds, { anio, mes }, ahora)  cuántas matrículas que ocupan cupo en ese mes incluye cada clase, más el mayor número de recuperaciones agendadas en un mismo día de ese mes desde hoy (018b, DT-7).
//   contarInscritos(tx, claseIds, ahora)                  la mayor ocupación de cada clase entre el mes en curso y los siguientes (DR-5 de 004), con la misma regla por mes.
//   contarMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  solo las matrículas (la parte de la ocupación que usa la agenda para el cupo de un día).
//   contarAgendadasDelDia(tx, claseIds, fecha)            las recuperaciones agendadas de cada clase en una fecha (018b, criterio 21).
//   cuposParaInscripcionNueva(tx, clases, { anio, mes }, ahora)  el cupo libre de cada clase para una inscripción nueva en ese mes (010d, DT-8): con las reservas de prioridad si es M+1.
//   contarReservasDePrioridad(tx, claseIds, mesEnCurso, ahora)  los titulares de prioridad de cada clase: sus lugares apartados para el mes siguiente (010a, D-06).
// Cuentan sin bloquear: quien llama ya bloqueó las clases con `bloquearClasesParaCupo`. Sin Nest, como `leerConfiguracion`.
// El cobro (`clasesRestantes`, `montoProporcional`, `calcularTotal`) está en `dominio/cobro.ts`.
export {
  contarAgendadasDelDia,
  contarInscritos,
  contarMatriculasQueOcupan,
  contarOcupacion,
  contarReservasDePrioridad,
} from './ocupacion';
export {
  baseProporcional,
  calcularTotal,
  clasesRestantes,
  montoProporcional,
  type ClaseElegida,
  type Descuento,
  type Racional,
} from './dominio/cobro';
export {
  finDelMesEnLima,
  RESERVA_SIN_PAGO_MS,
  vencimientoDeReserva,
  vencimientoDeReservaDelMes,
} from './dominio/reserva';
export { cuposParaInscripcionNueva } from './cupo-para-nuevos';
