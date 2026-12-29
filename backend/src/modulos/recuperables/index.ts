// Contrato público del módulo de clases recuperables para las historias siguientes (spec 018a):
//   resumenParaElEscaneo(tx, alumnoId, hoy)            la suma de disponibles y la fecha límite más próxima que muestra el escaneo (criterio 12); sin bloquear.
//   leerHabilitacionesDelPanel(tx, alumnoId, hoy)      las habilitaciones del panel del alumno (criterio 13); con `aMiClaseRecuperable(fila, hoy)`.
//   contarApartadas(tx, habilitacionId, ahora, excepto?)   cuántas agendadas aparta una habilitación con «ahora» (018b), sin contar la agendada `excepto`.
//   leerRecuperacionesDelPanel(tx, alumnoId, desde, ahora)   las agendadas del alumno para su panel (018b, criterio 36); `leerRecuperacionesDelEntrenador(tx, entrenadorId, desde)` las de las clases del entrenador (criterio 37).
//   leerClasesDelMes(tx, { mes, ahora, hoy, alumnoId })   cuántas clases faltan programar (045a, criterio 4), la única definición; el aviso del panel del alumno (045b, criterio 32) la usa.
//   leerHabilitacionesDelRango(tx, rango, limite) y leerAgendadasDelRango(tx, rango, ahora, limite)   las habilitaciones (`autorizado_en`) y las agendadas (`agendada_en`) con fecha de Lima en el rango, también las anuladas y las canceladas (reporte R13, 034b); sin bloquear.
// Orden de bloqueos de la 018 (DT-8): `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_recuperables` → `recuperaciones_agendadas` →
// `clases_particulares` → `pagos` → `clases` → la caja. Habilitar toma `usuarios` → `alumnos` (FOR UPDATE) → `matriculas` (la de M−1, FOR SHARE); anular, `usuarios` → `alumnos` →
// `clases_recuperables` (FOR UPDATE).
export { RecuperablesModule } from './recuperables.module';
export {
  aClaseRecuperable,
  aMiClaseRecuperable,
  contarApartadas,
  type HabilitacionDelRango,
  leerHabilitacionesDelPanel,
  leerHabilitacionesDelRango,
  resumenParaElEscaneo,
} from './lectura';
export { type ClasesDelMes, leerClasesDelMes } from './lectura-extras';
export {
  type AgendadaDelRango,
  leerAgendadasDelRango,
  leerRecuperacionesDelEntrenador,
  leerRecuperacionesDelPanel,
} from './lectura-agenda';
