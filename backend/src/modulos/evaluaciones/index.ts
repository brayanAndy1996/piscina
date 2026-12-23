// Evaluaciones, nivel por estilo y cambio de nivel (spec 013). Nadie importa este módulo salvo `AppModule` (DT-1).
export { EvaluacionesModule } from './evaluaciones.module';
// Lo que la bandeja de aprobaciones (041a) necesita: resolver y listar las versiones de la evaluación y las recomendaciones pendientes; y el alumno de la lectura de recepción.
export { leerAlumnoDelProgreso, leerPendientes, type PendienteLeida } from './lectura';
export {
  escribirEvaluacionConfirmada,
  type EvaluacionPendiente,
  leerEvaluacionesPendientes,
  leerPropuestaParaResolver,
  type PropuestaLeida,
} from './propuestas';
