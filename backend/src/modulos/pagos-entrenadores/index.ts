// Pagos a entrenadores (spec 019). Fuera del módulo, solo `AppModule` importa `PagosEntrenadoresModule` (DT-12).
// Lecturas para los reportes de dinero (spec 033b, R14), sin Nest, solo lectura y dentro de la transacción de quien llama:
//   listarPagos(tx, filtro)  los pagos con periodo en un rango de meses (`AAAA-MM`), de todos los entrenadores o de uno y, con `estado`, solo los de ese estado.
//   contarPagos(tx, filtro)  cuántos pagos trae `listarPagos` con el mismo filtro (el tope de filas del reporte).
export { PagosEntrenadoresModule } from './pagos-entrenadores.module';
export { contarPagos, type FiltroDeListadoDePagos, listarPagos } from './lectura';
