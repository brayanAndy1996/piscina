-- Historia 040 · Cierre de caja por método y por denominación (spec 040, criterios 1 a 3; D-43, punto 17 y P8; D-23).
--   - `cierres_caja` suma el desglose del efectivo contado (once cantidades), lo declarado por Yape y por transferencia con sus diferencias y el nombre de quien
--     recibió el dinero. `monto_declarado` y `diferencia` conservan su nombre y su sentido: son los del efectivo.
--   - La base comprueba que el desglose suma `monto_declarado`, que cada diferencia es declarado − esperado de su método y que, si cualquiera no es cero, hay
--     observación. La diferencia total y el resultado no se guardan: se calculan de las tres.
--   - Los cierres que ya existen (solo datos de ejemplo) se completan (DT-9): Yape y transferencia declarados igual a lo que entró, el desglose con los billetes
--     más grandes posibles y «Sin registro» como quien recibió. Si lo contado tenía céntimos sueltos, se baja al múltiplo de 0.10, se recalcula la diferencia y,
--     sin observación, se le pone una.
-- La migración corre con el dueño y sin contexto de academia, y la tabla tiene la RLS forzada: se desactiva `FORCE ROW LEVEL SECURITY` solo alrededor de los
-- `UPDATE` y se vuelve a activar (todo en la misma transacción de la migración; precedente: la de la 017b). Las políticas, las llaves, los índices y los
-- privilegios no cambian (el rol de la API tiene `SELECT` e `INSERT` de tabla y ningún `UPDATE` de estas columnas).
-- Reversible a mano: quitar las columnas nuevas y volver a los tres `CHECK` de la 006 que aquí se amplían.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Las columnas, con un valor por defecto temporal, y fuera los `CHECK` que se amplían.
ALTER TABLE "cierres_caja"
  ADD COLUMN "moneda_010" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "moneda_020" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "moneda_050" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "moneda_1" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "moneda_2" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "moneda_5" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "billete_10" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "billete_20" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "billete_50" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "billete_100" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "billete_200" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "declarado_yape" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "declarado_transferencia" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "diferencia_yape" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "diferencia_transferencia" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "recibido_por" TEXT NOT NULL DEFAULT 'Sin registro';

ALTER TABLE "cierres_caja"
  DROP CONSTRAINT "cierres_caja_montos_finitos",
  DROP CONSTRAINT "cierres_caja_montos_no_negativos",
  DROP CONSTRAINT "cierres_caja_diferencia_con_observacion";

-- 3. Los cierres que ya existen.
ALTER TABLE "cierres_caja" NO FORCE ROW LEVEL SECURITY;

-- Lo contado con céntimos sueltos (no hay monedas de menos de S/ 0.10) se baja; la diferencia se recalcula en la misma sentencia.
UPDATE "cierres_caja" SET
  "monto_declarado" = trunc("monto_declarado", 1),
  "diferencia" = trunc("monto_declarado", 1) - "esperado_efectivo",
  "observacion" = COALESCE("observacion", 'Ajustado al actualizar el sistema')
 WHERE "monto_declarado" <> trunc("monto_declarado", 1);

-- Yape y transferencia como entraron, y el desglose en décimos de sol con los billetes más grandes posibles.
UPDATE "cierres_caja" c SET
  "declarado_yape" = c."ingresos_yape",
  "declarado_transferencia" = c."ingresos_transferencia",
  "billete_200" = v.d / 2000,
  "billete_100" = (v.d % 2000) / 1000,
  "billete_50" = (v.d % 1000) / 500,
  "billete_20" = (v.d % 500) / 200,
  "billete_10" = ((v.d % 500) % 200) / 100,
  "moneda_5" = (v.d % 100) / 50,
  "moneda_2" = (v.d % 50) / 20,
  "moneda_1" = ((v.d % 50) % 20) / 10,
  "moneda_050" = (v.d % 10) / 5,
  "moneda_020" = (v.d % 5) / 2,
  "moneda_010" = (v.d % 5) % 2
  FROM (SELECT "id", trunc("monto_declarado" * 10)::bigint AS d FROM "cierres_caja") v
 WHERE v."id" = c."id";

ALTER TABLE "cierres_caja" FORCE ROW LEVEL SECURITY;

-- 4. Sin valores por defecto y con las reglas, ya validadas.
ALTER TABLE "cierres_caja"
  ALTER COLUMN "moneda_010" DROP DEFAULT,
  ALTER COLUMN "moneda_020" DROP DEFAULT,
  ALTER COLUMN "moneda_050" DROP DEFAULT,
  ALTER COLUMN "moneda_1" DROP DEFAULT,
  ALTER COLUMN "moneda_2" DROP DEFAULT,
  ALTER COLUMN "moneda_5" DROP DEFAULT,
  ALTER COLUMN "billete_10" DROP DEFAULT,
  ALTER COLUMN "billete_20" DROP DEFAULT,
  ALTER COLUMN "billete_50" DROP DEFAULT,
  ALTER COLUMN "billete_100" DROP DEFAULT,
  ALTER COLUMN "billete_200" DROP DEFAULT,
  ALTER COLUMN "declarado_yape" DROP DEFAULT,
  ALTER COLUMN "declarado_transferencia" DROP DEFAULT,
  ALTER COLUMN "diferencia_yape" DROP DEFAULT,
  ALTER COLUMN "diferencia_transferencia" DROP DEFAULT,
  ALTER COLUMN "recibido_por" DROP DEFAULT;

ALTER TABLE "cierres_caja"
  ADD CONSTRAINT "cierres_caja_desglose_valido" CHECK (
    "moneda_010" BETWEEN 0 AND 9999 AND "moneda_020" BETWEEN 0 AND 9999 AND "moneda_050" BETWEEN 0 AND 9999
    AND "moneda_1" BETWEEN 0 AND 9999 AND "moneda_2" BETWEEN 0 AND 9999 AND "moneda_5" BETWEEN 0 AND 9999
    AND "billete_10" BETWEEN 0 AND 9999 AND "billete_20" BETWEEN 0 AND 9999 AND "billete_50" BETWEEN 0 AND 9999
    AND "billete_100" BETWEEN 0 AND 9999 AND "billete_200" BETWEEN 0 AND 9999
  ),
  -- El efectivo contado es la suma de lo contado (`numeric`: exacto).
  ADD CONSTRAINT "cierres_caja_desglose_cuadra" CHECK (
    "monto_declarado" =
      "moneda_010" * 0.10 + "moneda_020" * 0.20 + "moneda_050" * 0.50 + "moneda_1" * 1.00 + "moneda_2" * 2.00 + "moneda_5" * 5.00
      + "billete_10" * 10.00 + "billete_20" * 20.00 + "billete_50" * 50.00 + "billete_100" * 100.00 + "billete_200" * 200.00
  ),
  ADD CONSTRAINT "cierres_caja_diferencia_yape_cuadra" CHECK ("diferencia_yape" = "declarado_yape" - "ingresos_yape"),
  ADD CONSTRAINT "cierres_caja_diferencia_transferencia_cuadra" CHECK ("diferencia_transferencia" = "declarado_transferencia" - "ingresos_transferencia"),
  ADD CONSTRAINT "cierres_caja_recibido_por_valido" CHECK (char_length("recibido_por") BETWEEN 3 AND 120 AND "recibido_por" ~ '[^[:space:]]'),
  ADD CONSTRAINT "cierres_caja_montos_finitos" CHECK (
    "monto_inicial" <> 'NaN' AND "ingresos_efectivo" <> 'NaN' AND "ingresos_yape" <> 'NaN' AND "ingresos_transferencia" <> 'NaN'
    AND "egresos_efectivo" <> 'NaN' AND "esperado_efectivo" <> 'NaN' AND "monto_declarado" <> 'NaN' AND "diferencia" <> 'NaN'
    AND "declarado_yape" <> 'NaN' AND "declarado_transferencia" <> 'NaN' AND "diferencia_yape" <> 'NaN' AND "diferencia_transferencia" <> 'NaN'
  ),
  ADD CONSTRAINT "cierres_caja_montos_no_negativos" CHECK (
    "monto_inicial" >= 0 AND "ingresos_efectivo" >= 0 AND "ingresos_yape" >= 0 AND "ingresos_transferencia" >= 0
    AND "egresos_efectivo" >= 0 AND "monto_declarado" >= 0 AND "declarado_yape" >= 0 AND "declarado_transferencia" >= 0
  ),
  -- Si cualquiera de los tres métodos no cuadra, se registra la observación (sección 4.3): un sobrante no tapa un faltante.
  ADD CONSTRAINT "cierres_caja_diferencia_con_observacion" CHECK (
    ("diferencia" = 0 AND "diferencia_yape" = 0 AND "diferencia_transferencia" = 0) OR "observacion" IS NOT NULL
  );
