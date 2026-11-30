-- Historia 015 · Códigos de descuento (HU-10, RN-12, D-03, D-23; criterios 1 y 2). Una tabla del negocio y tres columnas de `matriculas`:
--   - `descuentos`: el código de una academia (porcentaje o monto fijo, con fechas, límite de usos y planes). Nunca se borra: se desactiva (DR-8).
--   - `matriculas.descuento_id`, `descuento_tipo` y `descuento_valor`: el descuento aplicado, con el tipo y el valor que tenía el código cuando se aplicó (DT-2). Los usos
--     de un código no se guardan: se cuentan al leer con la matrícula (DT-3).
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK que no dependen del reloj, el trigger de los planes del código, la seguridad a nivel de fila activada
-- y forzada (políticas de la forma que exige la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, el trigger, las políticas ni los
-- privilegios: van a mano aquí.
-- Reversible a mano: quitar las tres columnas de `matriculas` con su llave y su CHECK, la tabla `descuentos`, la función `descuentos_planes_de_la_academia` y el tipo
-- `tipo_descuento`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipo del descuento.
CREATE TYPE "tipo_descuento" AS ENUM ('PORCENTAJE', 'MONTO_FIJO');

-- 3. Códigos de descuento.
CREATE TABLE "descuentos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    -- El texto ya normalizado (DT-7): de 4 a 20 caracteres `A`-`Z` y `0`-`9`.
    "codigo" TEXT NOT NULL,
    "descripcion" TEXT,
    "tipo" "tipo_descuento" NOT NULL,
    "valor" NUMERIC(10,2) NOT NULL,
    -- Las dos fechas son del calendario de Lima y valen incluidas (DR-3).
    "fecha_inicio" DATE NOT NULL,
    "fecha_fin" DATE NOT NULL,
    "usos_maximos" INTEGER NOT NULL,
    "usos_por_alumno" SMALLINT,
    -- Nulo es «todos los planes» (DT-1).
    "plan_ids" UUID[],
    "activo" BOOLEAN NOT NULL,
    "creado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "descuentos_pkey" PRIMARY KEY ("id"),
    -- Un texto por academia, también entre los inactivos: la API traduce el 23505 a `CODIGO_DESCUENTO_DUPLICADO` por este nombre.
    CONSTRAINT "descuentos_academia_id_codigo_key" UNIQUE ("academia_id", "codigo"),
    CONSTRAINT "descuentos_codigo_formato" CHECK ("codigo" ~ '^[A-Z0-9]{4,20}$'),
    -- Un porcentaje entero de 1 a 99 o un monto fijo de 0.01 a 99999.99; nunca `NaN` (DR-2).
    CONSTRAINT "descuentos_valor_por_tipo" CHECK (
      "valor" <> 'NaN' AND (
        ("tipo" = 'PORCENTAJE' AND "valor" = trunc("valor") AND "valor" BETWEEN 1 AND 99)
        OR ("tipo" = 'MONTO_FIJO' AND "valor" BETWEEN 0.01 AND 99999.99)
      )
    ),
    CONSTRAINT "descuentos_fechas_validas" CHECK (
      "fecha_fin" >= "fecha_inicio"
      AND "fecha_inicio" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'
      AND "fecha_fin" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'
    ),
    CONSTRAINT "descuentos_usos_maximos_validos" CHECK ("usos_maximos" BETWEEN 1 AND 10000),
    CONSTRAINT "descuentos_usos_por_alumno_validos" CHECK ("usos_por_alumno" IS NULL OR "usos_por_alumno" BETWEEN 1 AND 100),
    -- De 1 a 200 caracteres y con al menos uno que no sea un espacio.
    CONSTRAINT "descuentos_descripcion_valida" CHECK (
      "descripcion" IS NULL OR (char_length("descripcion") BETWEEN 1 AND 200 AND "descripcion" ~ '[^[:space:]]')
    ),
    -- Nulo, o una sola dimensión que empieza en 1, de 1 a 50 planes y sin NULL (como `planes_dias_permitidos_validos`: `array_ndims` de un arreglo vacío es NULL y el
    -- `CASE` lo convierte en falso; `array_position` solo se llama con una dimensión). Un CHECK no admite subconsultas: que no haya planes repetidos lo exige el trigger
    -- `descuentos_planes_de_la_academia` con el mismo código 23514.
    CONSTRAINT "descuentos_plan_ids_validos" CHECK (
      "plan_ids" IS NULL OR (
        CASE
          WHEN array_ndims("plan_ids") = 1 AND array_lower("plan_ids", 1) = 1
            THEN array_position("plan_ids", NULL) IS NULL AND cardinality("plan_ids") BETWEEN 1 AND 50
          ELSE false
        END
      )
    )
);

-- Llaves de la 001 (criterios 12 y 131): `UNIQUE (academia_id, id)` y, sin borrado en cascada, la academia y la llave compuesta a quien creó el código.
ALTER TABLE "descuentos" ADD CONSTRAINT "descuentos_academia_id_id_key" UNIQUE ("academia_id", "id");
ALTER TABLE "descuentos" ADD CONSTRAINT "descuentos_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "descuentos" ADD CONSTRAINT "descuentos_academia_id_creado_por_fkey" FOREIGN KEY ("academia_id", "creado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: la lista de la academia, del más reciente al más antiguo (la API la pide con `ORDER BY creado_en DESC, id DESC`).
CREATE INDEX "descuentos_academia_id_creado_en_idx" ON "descuentos"("academia_id", "creado_en", "id");

-- 4. Trigger: los planes del código son planes de la misma academia que la fila (criterio 1, DT-1). BEFORE INSERT OR UPDATE OF plan_ids, por fila, SECURITY INVOKER y sin
-- más valores propios que search_path (criterio 124 de 001); también corre para el dueño de la tabla. Lo que la fila no ve por la RLS no cuenta: un plan de otra academia
-- o inexistente responde 23503. Un elemento NULL se ignora aquí (DT-27): lo rechaza el CHECK con 23514. Un plan repetido responde 23514 (un CHECK no admite subconsultas).
-- Como `planes` no se borra (004), la regla no se rompe después. El mensaje no lleva datos.
CREATE FUNCTION public.descuentos_planes_de_la_academia() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.plan_ids IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.plan_ids) AS p(id)
     WHERE p.id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.planes pl WHERE pl.academia_id = NEW.academia_id AND pl.id = p.id)
  ) THEN
    RAISE EXCEPTION 'Un plan del código no es de la academia' USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'descuentos_planes_de_la_academia';
  END IF;
  IF (SELECT count(DISTINCT p.id) FROM unnest(NEW.plan_ids) AS p(id) WHERE p.id IS NOT NULL)
     <> (SELECT count(p.id) FROM unnest(NEW.plan_ids) AS p(id)) THEN
    RAISE EXCEPTION 'Un plan del código se repite' USING ERRCODE = 'check_violation', CONSTRAINT = 'descuentos_plan_ids_sin_repetir';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.descuentos_planes_de_la_academia() FROM PUBLIC;

CREATE TRIGGER "descuentos_planes_de_la_academia" BEFORE INSERT OR UPDATE OF "plan_ids" ON "descuentos"
  FOR EACH ROW EXECUTE FUNCTION public.descuentos_planes_de_la_academia();

-- 5. El descuento aplicado en la matrícula (criterio 2, DT-2): el id del código, y el tipo y el valor que tenía cuando se aplicó, que ya no cambian aunque el código se edite.
ALTER TABLE "matriculas"
  ADD COLUMN "descuento_id" UUID,
  ADD COLUMN "descuento_tipo" "tipo_descuento",
  ADD COLUMN "descuento_valor" NUMERIC(10,2);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_academia_id_descuento_id_fkey" FOREIGN KEY ("academia_id", "descuento_id") REFERENCES "descuentos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Las tres nulas o las tres no nulas, y el valor en los rangos de su tipo (los mismos de `descuentos_valor_por_tipo`).
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_descuento_completo" CHECK (
  ("descuento_id" IS NULL AND "descuento_tipo" IS NULL AND "descuento_valor" IS NULL)
  OR (
    "descuento_id" IS NOT NULL AND "descuento_tipo" IS NOT NULL AND "descuento_valor" IS NOT NULL
    AND "descuento_valor" <> 'NaN' AND (
      ("descuento_tipo" = 'PORCENTAJE' AND "descuento_valor" = trunc("descuento_valor") AND "descuento_valor" BETWEEN 1 AND 99)
      OR ("descuento_tipo" = 'MONTO_FIJO' AND "descuento_valor" BETWEEN 0.01 AND 99999.99)
    )
  )
);
-- Índice de los usos de un código (la cuenta de usos y la lista de códigos): solo las matrículas con descuento.
CREATE INDEX "matriculas_academia_id_descuento_id_idx" ON "matriculas"("academia_id", "descuento_id") WHERE "descuento_id" IS NOT NULL;

-- 6. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE: un código
-- no se borra, se desactiva.
ALTER TABLE "descuentos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "descuentos" FORCE ROW LEVEL SECURITY;
CREATE POLICY "descuentos_leer" ON "descuentos" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "descuentos_crear" ON "descuentos" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "descuentos_editar" ON "descuentos" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API (criterios 1 y 2): `SELECT` e `INSERT` de `descuentos` y `UPDATE` solo de lo editable y de `actualizado_en` (nunca el texto, la
-- academia ni quién lo creó); sin `DELETE`. `matriculas` solo gana el `UPDATE` de las tres columnas del descuento aplicado.
GRANT SELECT, INSERT ON "descuentos" TO "aquagestion_app";
GRANT UPDATE ("descripcion", "tipo", "valor", "fecha_inicio", "fecha_fin", "usos_maximos", "usos_por_alumno", "plan_ids", "activo", "actualizado_en")
  ON "descuentos" TO "aquagestion_app";
GRANT UPDATE ("descuento_id", "descuento_tipo", "descuento_valor") ON "matriculas" TO "aquagestion_app";
