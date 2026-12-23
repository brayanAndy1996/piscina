// Contrato público del módulo de clases para las historias siguientes (spec 004, "Para las historias siguientes"; 038b, el cupo por hora):
//   bloquearHorasParaCupo(tx, horas)   bloquea con una sola sentencia, ORDER BY hora_inicio FOR UPDATE, las filas de cupo de esas horas de `tx.academiaId` y devuelve el cupo de cada una (0 si está
//                                      cerrada o sin fila). Toda operación que ocupa, libera o mueve cupos la llama una sola vez, antes de contar y de leer «ahora». Sin Nest, como `leerConfiguracion`.
//   leerCuposPorHora(tx), leerHorasAbiertas(tx)   lecturas sin bloqueo de los cupos.
//   leerHoraDeClase(tx, claseId), bloquearClase(tx, claseId)   para quien además bloquea la fila de una clase: primero la hora (inmutable) y después la clase.
export { ClasesModule } from './clases.module';
export { ClasesService } from './clases.service';
export {
  bloquearClase,
  bloquearHorasParaCupo,
  type ClaseBloqueada,
  leerCuposPorHora,
  leerHoraDeClase,
  leerHorasAbiertas,
} from './cupo';
// Vigencia de las clases (spec 031a, D-40):
//   claseVigenteEnMes(clase, { anio, mes })      la regla única, pura (`dominio/vigencia.ts`): activa, con inicio nulo o ≤ el día 1 del mes y fin nulo o ≥ el día 1.
//   claseVigenteEnMesSql(alias, { anio, mes })   la misma regla como fragmento de SQL sobre `<alias>.activo`, `<alias>.vigencia_inicio` y `<alias>.vigencia_fin`.
//   leerVigenciaDeClases(tx, claseIds)           la vigencia de clases ya bloqueadas con `bloquearClase` (que no cambia su resultado, DT-3).
//   clasesFueraDeVigencia(tx, claseIds, mes)     los ids de esas clases que no se dictan en el mes.
//   marcarClasesNoVigentes(tx, clases, mes)      las mismas clases con `activo: false` las que no se dictan en el mes (para `validarSeleccion`, DT-7).
export { claseVigenteEnMes, vigenciaCubreElMes } from './dominio/vigencia';
export { claseVigenteEnMesSql, clasesFueraDeVigencia, leerVigenciaDeClases, marcarClasesNoVigentes } from './vigencia';
// El orden de la grilla de clases (día, hora de inicio, nivel e id), que reutiliza el dashboard (032).
export { type ClaseOrdenable, ordenDeClases } from './dominio/clase';
