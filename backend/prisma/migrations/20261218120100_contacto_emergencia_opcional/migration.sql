-- Lote 029 · Cambio 4 (criterio 4.2): el contacto de emergencia deja de ser obligatorio (HU-01, 005, 012). Las dos columnas pasan a admitir `NULL` y un CHECK exige que
-- vayan juntas: nombre y teléfono llenos, o los dos nulos. Las fichas que ya existen tienen los dos llenos, así que el CHECK se cumple al agregarlo.
-- Privilegios sin cambios (el rol de la API ya tiene `SELECT`, `INSERT` y `UPDATE` por columna). Reversible a mano: poner un valor a las filas nulas, quitar el CHECK y
-- volver las columnas a `NOT NULL`.
ALTER TABLE "fichas_medicas" ALTER COLUMN "contacto_emergencia_nombre" DROP NOT NULL;
ALTER TABLE "fichas_medicas" ALTER COLUMN "contacto_emergencia_telefono" DROP NOT NULL;
ALTER TABLE "fichas_medicas"
  ADD CONSTRAINT "fichas_medicas_contacto_completo"
  CHECK (("contacto_emergencia_nombre" IS NULL) = ("contacto_emergencia_telefono" IS NULL));
