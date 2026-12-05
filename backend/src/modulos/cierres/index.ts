// Contrato público del módulo de cierres para las historias siguientes (spec 017, «Reglas para las historias siguientes»):
//   bloquearCierresCompartido(tx)    el consultivo compartido que toma, justo después de `bloquearActorVigente` y antes de cualquier otra fila, toda escritura que marca asistencia,
//                                    registra faltas o programa una sesión con hora (marcado, registro posterior, tarea de faltas y escrituras de clases particulares).
//   bloquearCierresExclusivo(tx)     el exclusivo de registrar y anular cierres (y, en la 017b, asignar recuperaciones).
//   leerCierresVigentesDelDia(tx, fecha), buscarCierreQueSeCruza(tx, franja)   los cierres vigentes de la academia de `tx`; sin bloquear.
//   leerCierresDelAlumno(tx, alumnoId, rango), leerCierresDelEntrenador(tx, entrenadorId, rango)   las lecturas de los paneles del alumno y del entrenador (017b, criterios 36 y 37).
//   ocurrenciaCerrada(fecha, horaInicio, horaFin, cierres)   dominio puro: ¿la ocurrencia de una clase cae en un cierre?
// Orden general de bloqueos: `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja.
export { CierresModule } from './cierres.module';
export { bloquearCierresCompartido, bloquearCierresExclusivo } from './bloqueo';
export { ocurrenciaCerrada } from './dominio/afectacion';
export {
  buscarCierreQueSeCruza,
  leerCierresDelAlumno,
  leerCierresDelEntrenador,
  leerCierresVigentesDelDia,
  type CierreVigente,
} from './lectura';
export { horarioCerrado, type CierreDelError } from './errores';
