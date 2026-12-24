-- Historia 039a · Precio fijo y descuento manual (D-43 puntos 10, 11 y 13; D-23; criterio 6). El precio del plan es el total de un mes y ya no hay cobro proporcional ni códigos de descuento:
--   - se borran la tabla `descuentos` con su trigger, sus políticas y el tipo `tipo_descuento`, y las columnas del descuento, `es_proporcional` y `clases_por_mes_plan` de `matriculas`;
--   - el ajuste del monto suma quién y cuándo (`ajustado_por`, con llave compuesta a `usuarios`, y `ajustado_en`).
-- El sistema no está lanzado (DT-9): no se convierte ningún dato y la migración se detiene si hay matrículas. Prisma no conoce los CHECK ni los privilegios: van a mano aquí.
-- Reversible a mano solo sin datos: volver a crear `descuentos` con su migración (20261130180000) y las columnas borradas, y quitar las dos nuevas.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Se detiene si hay matrículas (DT-9): borrar sus columnas en silencio perdería datos. La tabla tiene la RLS forzada y la migración corre sin contexto de academia: se levanta solo para leer.
ALTER TABLE "matriculas" NO FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.matriculas) THEN
    RAISE EXCEPTION 'Recrea la base de desarrollo: hay matrículas en «%» y la migración del precio fijo no las convierte. Si es la de pruebas, recréala también (guía de Windows, historia 039a).', current_database();
  END IF;
END
$$;
ALTER TABLE "matriculas" FORCE ROW LEVEL SECURITY;

-- 3. Fuera los códigos de descuento (criterio 6). Las columnas se van con sus privilegios; la tabla, con sus políticas, su índice y su trigger.
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_descuento_completo";
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_academia_id_descuento_id_fkey";
DROP INDEX "matriculas_academia_id_descuento_id_idx";

-- 4. Fuera el cobro proporcional: `clases_totales` son las del plan y ya no hay tope que guardar.
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_clases_validas";
ALTER TABLE "matriculas"
  DROP COLUMN "descuento_id",
  DROP COLUMN "descuento_tipo",
  DROP COLUMN "descuento_valor",
  DROP COLUMN "es_proporcional",
  DROP COLUMN "clases_por_mes_plan";
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_clases_validas" CHECK (
  "clases_totales" >= 1 AND "clases_usadas" BETWEEN 0 AND "clases_totales"
);

DROP TABLE "descuentos";
DROP FUNCTION public.descuentos_planes_de_la_academia();
DROP TYPE "tipo_descuento";

-- 5. Quién ajustó y cuándo (criterios 6 y 9).
ALTER TABLE "matriculas"
  ADD COLUMN "ajustado_por" UUID,
  ADD COLUMN "ajustado_en" TIMESTAMPTZ(3);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_academia_id_ajustado_por_fkey" FOREIGN KEY ("academia_id", "ajustado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- El ajuste está completo o no existe, y su monto es un entero de soles de 1 a 99999 (`NaN` es mayor que cualquier número: se excluye aparte).
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_ajuste_completo" CHECK (
  ("monto_ajustado" IS NULL AND "motivo_ajuste" IS NULL AND "ajustado_por" IS NULL AND "ajustado_en" IS NULL)
  OR (
    "monto_ajustado" IS NOT NULL AND "motivo_ajuste" IS NOT NULL AND "ajustado_por" IS NOT NULL AND "ajustado_en" IS NOT NULL
    AND "monto_ajustado" <> 'NaN'::numeric AND "monto_ajustado" = trunc("monto_ajustado") AND "monto_ajustado" BETWEEN 1 AND 99999
  )
);

-- 6. Privilegios del rol de la API: gana el `UPDATE` de las dos columnas nuevas (lo borrado se va con sus privilegios).
GRANT UPDATE ("ajustado_por", "ajustado_en") ON "matriculas" TO "aquagestion_app";
