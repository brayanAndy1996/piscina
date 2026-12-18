-- Lote 029 · Cambio 1 (criterio 1.2): el grado de estudios suma «Superior técnico» y «Universidad» entre «5.° de secundaria» y «No estudia» (HU-01, 005).
-- Los valores nuevos no se usan en esta migración (PostgreSQL no deja usar un valor de enum agregado en la misma transacción). Sin datos que migrar.
-- No se puede quitar un valor de un enum: reversible a mano solo si ninguna fila usa los valores nuevos (se recrea el tipo).
ALTER TYPE "grado_colegio" ADD VALUE 'SUPERIOR_TECNICO' BEFORE 'NO_ESTUDIA';
ALTER TYPE "grado_colegio" ADD VALUE 'UNIVERSIDAD' BEFORE 'NO_ESTUDIA';
