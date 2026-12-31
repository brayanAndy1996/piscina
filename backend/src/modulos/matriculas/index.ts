// Contrato público del módulo de matrículas para las historias siguientes (spec 005, "Interfaces del backend"; 038b, la ocupación por día y hora):
//   contarOcupacion(tx, claseIds, { anio, mes }, ahora)  cuántas matrículas que ocupan cupo en ese mes incluye cada clase, más el mayor número de recuperaciones agendadas y de asistencias autorizadas en otro horario en un mismo día de ese mes desde hoy (018b, DT-7; 020, criterio 22).
//   contarInscritos(tx, claseIds, ahora)                  la mayor ocupación de cada clase entre el mes en curso y los siguientes (DR-5 de 004), con la misma regla por mes.
//   mesesConOcupacion(tx, claseId, ahora)                 los meses (AAAA-MM, en orden, desde el mes en curso) en los que la clase tiene ocupación (031a): con la misma cuenta por mes que `contarInscritos`.
//   contarMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  solo las matrículas.
//   leerMatriculasQueOcupan(tx, claseIds, { anio, mes }, ahora)  las personas detrás de ese conteo, una fila por (clase, persona), con el mismo fragmento SQL (025b, DT-7).
//   leerMatriculasQueOcupanElBloque(tx, { nivel, diaSemana, horaInicio }, mes, ahora)  las personas de un día y una hora, tengan clase o no.
//   Por día y hora (`ocupacion-por-hora.ts`, el cupo de la piscina): leerOcupacionDeMeses, leerOcupacionDeUnMes, leerOcupacionDelDia y contarOcupacionDeLaHoraElDia (matrículas, reservas y extras de uno o varios meses en una sola sentencia), cuposParaInscripcionNueva y contarInscritosPorHora;
//   `titularesDelMesSql` (la única definición de titular de prioridad de todo mes futuro, 039c) y `leerTitularidadDelAlumno`;
//   leerOcupacionDeLaSemana (`ocupacion-semana.ts`) es la lectura única del dashboard, R11 y la ocupación de la semana.
//   leerHorarioDeLaMatricula(tx, matriculaId), leerDiasYHorasDeMatriculas, insertarHorario y reemplazarHorario  el horario (día, hora y nivel) de una matrícula (038a, `horario.ts`).
//   ocupaCupo(ahora)  la condición SQL (sobre el alias `m`) de una matrícula que ocupa cupo: la usa el límite de alumnos (049).
// Cuentan sin bloquear: quien escribe ya llamó a `bloquearHorasParaCupo` (de `clases/`). Sin Nest, como `leerConfiguracion`.
// El cobro (`clasesRestantes`, `totalDelCobro` y `totalGuardado`) está en `dominio/cobro.ts`.
export {
  contarInscritos,
  contarMatriculasQueOcupan,
  contarOcupacion,
  leerMatriculasQueOcupan,
  leerMatriculasQueOcupanElBloque,
  mesesConOcupacion,
  type MatriculaQueOcupa,
  ocupaCupo,
} from './ocupacion';
export {
  claveDeDiaYHora,
  contarInscritosPorHora,
  contarOcupacionDeLaHoraElDia,
  cuposParaInscripcionNueva,
  type CuposPorMes,
  type DiaYHoraDeCupo,
  leerOcupacionDelDia,
  leerOcupacionDeDias,
  leerOcupacionDeMeses,
  leerOcupacionDeUnMes,
  leerTitularidadDelAlumno,
  type LugaresDelDia,
  type OcupacionDeUnMes,
  ocupadosDe,
  ocupadosSinCierresDe,
  titularesDelMesSql,
} from './ocupacion-por-hora';
export {
  type HoraDeLaSemana,
  type HorarioSinClaseDelMes,
  leerHorariosSinClase,
  leerOcupacionDeLaSemana,
} from './ocupacion-semana';
export {
  clasesRestantes,
  totalDelCobro,
  totalGuardado,
  totalGuardadoDeLaFila,
  type ClaseElegida,
  type DatosDelCobro,
} from './dominio/cobro';
export {
  finDelMesEnLima,
  RESERVA_SIN_PAGO_MS,
  vencimientoDeReserva,
  vencimientoDeReservaDelMes,
} from './dominio/reserva';
export { insertarMatriculasDelCobro, type MatriculasDelCobro } from './matriculas-del-cobro';
export {
  insertarHorario,
  leerDiasYHorasDeMatriculas,
  leerHorariosPorMatricula,
  leerHorarioDeLaMatricula,
  pasarElNivelALosMesesFuturos,
  reemplazarHorario,
  type DiaYHoraDelHorario,
  type FilaDelHorario,
} from './horario';
// Desde la 034b (039b): `leerCobrosAjustados(tx, ids)` el cobro (primer mes, plan, persona y monto calculado) de cada ajuste de monto del reporte R13; sin bloquear.
export { leerCobrosAjustados, type CobroAjustado } from './lectura-reportes';
export { LLAVE_DEL_PLAN } from './restricciones';
