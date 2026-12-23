// Contrato público del módulo de matrículas para las historias siguientes (spec 005, "Interfaces del backend"; 038b, la ocupación por día y hora):
//   contarOcupacion(tx, claseIds, { anio, mes }, ahora)  cuántas matrículas que ocupan cupo en ese mes incluye cada clase, más el mayor número de recuperaciones agendadas y de asistencias autorizadas en otro horario en un mismo día de ese mes desde hoy (018b, DT-7; 020, criterio 22).
//   contarInscritos(tx, claseIds, ahora)                  la mayor ocupación de cada clase entre el mes en curso y los siguientes (DR-5 de 004), con la misma regla por mes.
//   mesesConOcupacion(tx, claseId, ahora)                 los meses (AAAA-MM, en orden, desde el mes en curso) en los que la clase tiene ocupación (031a): con la misma cuenta por mes que `contarInscritos`.
//   contarMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  solo las matrículas.
//   leerMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  las personas detrás de ese conteo, una fila por (clase, persona), con el mismo fragmento SQL (025b, DT-7).
//   leerMatriculasQueOcupanElBloque(tx, { nivel, diaSemana, horaInicio }, mes, ahora)  las personas de un día y una hora, tengan clase o no.
//   Por día y hora (`ocupacion-por-hora.ts`, el cupo de la piscina): contarOcupacionPorHora, contarOcupacionDeLaHoraElDia, contarReservasDePrioridadPorHora, contarTitularesDeLaClaseSinRenovar, cuposParaInscripcionNueva y contarInscritosPorHora;
//   leerOcupacionDeLaSemana (`ocupacion-semana.ts`) es la lectura única del dashboard, R11 y la ocupación de la semana.
//   leerHorarioDeLaMatricula(tx, matriculaId), leerDiasYHorasDeMatriculas, insertarHorario y reemplazarHorario  el horario (día, hora y nivel) de una matrícula (038a, `horario.ts`).
// Cuentan sin bloquear: quien escribe ya llamó a `bloquearHorasParaCupo` (de `clases/`). Sin Nest, como `leerConfiguracion`.
// El cobro (`clasesRestantes`, `montoProporcional`, `calcularTotal`) está en `dominio/cobro.ts`.
export {
  contarInscritos,
  contarMatriculasQueOcupan,
  contarOcupacion,
  leerMatriculasQueOcupan,
  leerMatriculasQueOcupanElBloque,
  mesesConOcupacion,
  type MatriculaQueOcupa,
} from './ocupacion';
export {
  claveDeDiaYHora,
  contarInscritosPorHora,
  contarMatriculasPorHora,
  contarOcupacionDeLaHoraElDia,
  contarOcupacionPorHora,
  contarReservasDePrioridadPorHora,
  contarTitularesDeLaClaseSinRenovar,
  cuposParaInscripcionNueva,
  type DiaYHoraDeCupo,
  type ExtrasDeUnDia,
  leerExtras,
  ocupadosDe,
  ocupadosSinCierresDe,
} from './ocupacion-por-hora';
export {
  type HoraDeLaSemana,
  type HorarioSinClaseDelMes,
  leerHorariosSinClase,
  leerOcupacionDeLaSemana,
} from './ocupacion-semana';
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
export {
  insertarHorario,
  leerDiasYHorasDeMatriculas,
  leerHorarioDeLaMatricula,
  reemplazarHorario,
  type DiaYHoraDelHorario,
  type FilaDelHorario,
} from './horario';
// Desde la 034b: `leerMatriculasAjustadas(tx, ids)` la matrícula (mes, plan, persona y monto calculado) de cada ajuste de monto del reporte R13; sin bloquear.
export { leerMatriculasAjustadas, type MatriculaAjustada } from './lectura-reportes';
export { LLAVE_DEL_PLAN } from './restricciones';
