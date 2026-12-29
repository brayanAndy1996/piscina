-- Lote 037a · Cambio 4 (criterio 4.2, D-43 punto 4): la ficha médica es opcional. `tipo_sangre` pasa a admitir `NULL` («no lo indicó», distinto de `NO_SABE`). La fila de la
-- ficha se sigue escribiendo siempre. El tipo enumerado y los privilegios no cambian. Reversible a mano: poner un valor a las filas nulas y volver la columna a `NOT NULL`.
ALTER TABLE "fichas_medicas" ALTER COLUMN "tipo_sangre" DROP NOT NULL;
