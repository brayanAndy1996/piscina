// Contrato público del módulo de clases particulares para las historias siguientes (spec 016, «Reglas para las historias siguientes»):
//   el pago de una clase se confirma con `confirmarPagoEnTransaccion` del módulo de pagos (con `claseParticularId` y sin matrícula); el orden de bloqueos es `usuarios` → … →
//   `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja (`bloquearFilasDeLaClase` de pagos).
// Desde la 034b: `leerClasesDelRango(tx, { desde, hasta, estado?, entrenadorId? }, tope)` es la lectura de la lista de la 016 (con su último pago), que reutiliza el reporte R10 con otro tope; sin bloquear.
export { ClasesParticularesModule } from './clases-particulares.module';
export { buscarChoque } from './disponibilidad';
export { leerClaseParticular, leerClasesDelRango } from './lectura';
