// Contrato público del módulo de matrículas para las historias siguientes (spec 005, "Interfaces del backend"):
//   contarOcupacion(tx, claseIds, { anio, mes }, ahora)  cuántas matrículas que ocupan cupo en ese mes incluye cada clase, más el mayor número de recuperaciones agendadas y de asistencias autorizadas en otro horario en un mismo día de ese mes desde hoy (018b, DT-7; 020, criterio 22).
//   contarInscritos(tx, claseIds, ahora)                  la mayor ocupación de cada clase entre el mes en curso y los siguientes (DR-5 de 004), con la misma regla por mes.
//   mesesConOcupacion(tx, claseId, ahora)                 los meses (AAAA-MM, en orden, desde el mes en curso) en los que la clase tiene ocupación (031a): con la misma cuenta por mes que `contarInscritos`.
//   contarMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  solo las matrículas (la parte de la ocupación que usa la agenda para el cupo de un día).
//   leerMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  las personas detrás de ese conteo, una fila por (clase, persona), con el mismo fragmento SQL (025b, DT-7).
//   contarOcupacionDelDia(tx, claseIds, fecha, ahora)     la ocupación de cada clase en una fecha: matrículas del mes de esa fecha + agendadas + autorizadas en otro horario de ese día (020, criterio 4 paso i).
//   contarAgendadasDelDia(tx, claseIds, fecha)            las recuperaciones agendadas de cada clase en una fecha (018b, criterio 21).
//   cuposParaInscripcionNueva(tx, clases, { anio, mes }, ahora)  el cupo libre de cada clase para una inscripción nueva en ese mes (010d, DT-8): con las reservas de prioridad si es M+1.
//   contarReservasDePrioridad(tx, claseIds, mesEnCurso, ahora)  los titulares de prioridad de cada clase: sus lugares apartados para el mes siguiente (010a, D-06).
//   leerHorarioDeLaMatricula(tx, matriculaId), insertarHorarioDeClases, reemplazarHorarioPorClases y leerClaseIdsParaElCupo  el horario (día, hora y nivel) de una matrícula y su clase unida (038a, `horario.ts`).
// Cuentan sin bloquear: quien llama ya bloqueó las clases con `bloquearClasesParaCupo`. Sin Nest, como `leerConfiguracion`.
// El cobro (`clasesRestantes`, `montoProporcional`, `calcularTotal`) está en `dominio/cobro.ts`.
export {
  contarAgendadasDelDia,
  contarInscritos,
  contarMatriculasQueOcupan,
  contarOcupacion,
  contarOcupacionDelDia,
  contarReservasDePrioridad,
  leerMatriculasQueOcupan,
  leerMatriculasQueOcupanElBloque,
  mesesConOcupacion,
  type MatriculaQueOcupa,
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
export {
  insertarHorarioDeClases,
  leerClaseIdsParaElCupo,
  leerHorarioDeLaMatricula,
  reemplazarHorarioPorClases,
  type FilaDelHorario,
} from './horario';
// Desde la 034b: `leerMatriculasAjustadas(tx, ids)` la matrícula (mes, plan, persona y monto calculado) de cada ajuste de monto del reporte R13; sin bloquear.
export { leerMatriculasAjustadas, type MatriculaAjustada } from './lectura-reportes';
export { LLAVE_DEL_PLAN } from './restricciones';
