// Contrato público del módulo de clases recuperables para las historias siguientes (spec 018a):
//   resumenParaElEscaneo(tx, alumnoId, hoy)            la suma de disponibles y la fecha límite más próxima que muestra el escaneo (criterio 12); sin bloquear.
//   leerHabilitacionesDelPanel(tx, alumnoId, hoy)      las habilitaciones del panel del alumno (criterio 13); con `aMiClaseRecuperable(fila, hoy)`.
// Orden de bloqueos de la 018 (DT-8): `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_recuperables` → `recuperaciones_agendadas` →
// `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja. Habilitar toma `usuarios` → `alumnos` (FOR UPDATE) → `matriculas` (la de M−1, FOR SHARE); anular, `usuarios` → `alumnos` →
// `clases_recuperables` (FOR UPDATE).
export { RecuperablesModule } from './recuperables.module';
export { aMiClaseRecuperable, leerHabilitacionesDelPanel, resumenParaElEscaneo } from './lectura';
