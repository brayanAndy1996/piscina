// Contrato público del módulo de cierres para las historias siguientes (spec 017, «Reglas para las historias siguientes»):
//   bloquearCierresCompartido(tx)    el consultivo compartido que toma, justo después de `bloquearActorVigente` y antes de cualquier otra fila, toda escritura que marca asistencia,
//                                    registra faltas o programa una sesión con hora (marcado, registro posterior, tarea de faltas y escrituras de clases particulares).
//   bloquearCierresExclusivo(tx)     el exclusivo de registrar y anular cierres (y, en la 017b, asignar recuperaciones).
//   leerCierresVigentesDelDia(tx, fecha), leerCierresVigentesDelRango(tx, desde, hasta), buscarCierreQueSeCruza(tx, franja)   los cierres vigentes de la academia de `tx`; sin bloquear.
//   recuperacionEsDelAlumnoSql(alias)    la única condición SQL de «esta recuperación de un cierre es del alumno» (038a, criterio 13 b); la usan todas las lecturas que la miran.
//   leerCierresDelAlumno(tx, alumnoId, rango), leerCierresDelEntrenador(tx, entrenadorId, rango)   las lecturas de los paneles del alumno y del entrenador (017b, criterios 36 y 37).
//   ocurrenciaCerrada(fecha, horaInicio, horaFin, cierres)   dominio puro: ¿la ocurrencia de una clase cae en un cierre?
//   leerCierresDelRango(tx, rango, tope) y leerClasesAfectadasParaReporte(tx, cierre, ahora)   la lista de `GET /api/cierres` y las clases de `GET /api/cierres/{id}` con la cantidad de alumnos afectados, sin nombres (reporte R15, 034b); sin bloquear.
// Orden general de bloqueos: `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → la caja.
export { CierresModule } from './cierres.module';
export { bloquearCierresCompartido, bloquearCierresExclusivo } from './bloqueo';
export { ocurrenciaCerrada } from './dominio/afectacion';
export { recuperacionEsDelAlumnoSql } from './recuperacion-del-alumno';
export {
  buscarCierreQueSeCruza,
  type ClaseAfectadaParaReporte,
  leerCierresDelAlumno,
  leerCierresDelEntrenador,
  leerCierresDelRango,
  leerCierresVigentesDelDia,
  leerCierresVigentesDelRango,
  leerClasesAfectadasParaReporte,
  type CierreVigente,
} from './lectura';
export { horarioCerrado, type CierreDelError } from './errores';
