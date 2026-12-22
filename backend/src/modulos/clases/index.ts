// Contrato público del módulo de clases para las historias siguientes (spec 004, "Para las historias siguientes"):
//   bloquearClasesParaCupo(tx, claseIds)  bloquea con una sola sentencia, ORDER BY id FOR UPDATE, las clases de `tx.academiaId` que estén
//   en `claseIds` y devuelve su estado actual. Toda operación que ocupa, libera o mueve cupos, y todo cambio del aforo o del estado de una
//   clase, la llama (después de `bloquearActorVigente` y antes de contar la ocupación o escribir). Sin Nest, como `leerConfiguracion`.
export { ClasesModule } from './clases.module';
export { ClasesService } from './clases.service';
export { bloquearClasesParaCupo, type ClaseBloqueada } from './cupo';
// Vigencia de las clases (spec 031a, D-40):
//   claseVigenteEnMes(clase, { anio, mes })      la regla única, pura (`dominio/vigencia.ts`): activa, con inicio nulo o ≤ el día 1 del mes y fin nulo o ≥ el día 1.
//   claseVigenteEnMesSql(alias, { anio, mes })   la misma regla como fragmento de SQL sobre `<alias>.activo`, `<alias>.vigencia_inicio` y `<alias>.vigencia_fin`.
//   leerVigenciaDeClases(tx, claseIds)           la vigencia de clases ya bloqueadas con `bloquearClasesParaCupo` (que no cambia su resultado, DT-3).
//   clasesFueraDeVigencia(tx, claseIds, mes)     los ids de esas clases que no se dictan en el mes.
//   marcarClasesNoVigentes(tx, clases, mes)      las mismas clases con `activo: false` las que no se dictan en el mes (para `validarSeleccion`, DT-7).
export { claseVigenteEnMes, vigenciaCubreElMes } from './dominio/vigencia';
export { claseVigenteEnMesSql, clasesFueraDeVigencia, leerVigenciaDeClases, marcarClasesNoVigentes } from './vigencia';
// El orden de la grilla de clases (día, hora de inicio, nivel e id), que reutiliza el dashboard (032).
export { type ClaseOrdenable, ordenDeClases } from './dominio/clase';
// Las clases de la grilla de un mes (spec 032 y 034b): `leerClasesVigentesDelMes(tx, mes, filtros?)` las vigentes en el mes con su aforo y su entrenador (nombres), que reutilizan el dashboard y el reporte R11.
export { type ClaseVigenteDelMes, type FiltrosDeClasesVigentes, leerClasesVigentesDelMes } from './lectura-vigentes';
