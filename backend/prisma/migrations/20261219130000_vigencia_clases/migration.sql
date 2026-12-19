-- Historia 031a · Vigencia de las clases (D-40, RN-11; criterio 1). Una clase se dicta desde un mes y hasta un mes: `vigencia_inicio` (el día 1 de un mes) y `vigencia_fin` (el último día
-- de un mes), las dos `date` y nulas (sin inicio, sin fin). Las clases existentes quedan con las dos nulas y se dictan todos los meses, como hasta ahora.
-- `clases_vigencia_por_mes` exige el día 1, el último día del mes y `vigencia_inicio <= vigencia_fin`; solo usa funciones inmutables y trabaja con `date`, así que no depende de la zona
-- horaria de la sesión. El trigger `matricula_clases_clase_vigente` rechaza con 23514 una clase de `matricula_clases` que no está vigente en el mes (`anio`, `mes`) de su matrícula; cierra por
-- defecto si no ve la clase o la matrícula (la política de quien inserta, SECURITY INVOKER). Mira solo las fechas, no `activo` (DT-15 del plan). No toma bloqueos: la API ya tiene la clase bloqueada.
-- Reversible a mano: DROP TRIGGER "matricula_clases_clase_vigente" ON "matricula_clases"; DROP FUNCTION public.matricula_clases_clase_vigente(); ALTER TABLE "clases" DROP CONSTRAINT
-- "clases_vigencia_por_mes", DROP COLUMN "vigencia_inicio", DROP COLUMN "vigencia_fin".

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Las columnas y el CHECK.
ALTER TABLE "clases" ADD COLUMN "vigencia_inicio" DATE,
                     ADD COLUMN "vigencia_fin" DATE;

ALTER TABLE "clases" ADD CONSTRAINT "clases_vigencia_por_mes" CHECK (
  ("vigencia_inicio" IS NULL OR extract(day FROM "vigencia_inicio") = 1)
  AND ("vigencia_fin" IS NULL OR "vigencia_fin" = ((date_trunc('month', "vigencia_fin") + interval '1 month - 1 day')::date))
  AND ("vigencia_inicio" IS NULL OR "vigencia_fin" IS NULL OR "vigencia_inicio" <= "vigencia_fin")
);

-- 3. Privilegios: la app edita la vigencia (sin tocar el resto de las columnas de `clases`).
GRANT UPDATE ("vigencia_inicio", "vigencia_fin") ON "clases" TO aquagestion_app;

-- 4. El trigger de `matricula_clases`. SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC.
CREATE FUNCTION public.matricula_clases_clase_vigente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_dia1 date;
  v_vigente boolean;
BEGIN
  SELECT make_date(m.anio::int, m.mes::int, 1) INTO v_dia1
    FROM public.matriculas m
   WHERE m.academia_id = NEW.academia_id AND m.id = NEW.matricula_id;
  IF v_dia1 IS NULL THEN
    RAISE EXCEPTION 'La matrícula de la clase no existe o no es visible' USING ERRCODE = 'check_violation', CONSTRAINT = 'matricula_clases_clase_vigente';
  END IF;
  SELECT (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= v_dia1) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= v_dia1) INTO v_vigente
    FROM public.clases c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id;
  IF v_vigente IS NULL THEN
    RAISE EXCEPTION 'La clase de la matrícula no existe o no es visible' USING ERRCODE = 'check_violation', CONSTRAINT = 'matricula_clases_clase_vigente';
  END IF;
  IF NOT v_vigente THEN
    RAISE EXCEPTION 'La clase no se dicta en el mes de la matrícula' USING ERRCODE = 'check_violation', CONSTRAINT = 'matricula_clases_clase_vigente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.matricula_clases_clase_vigente() FROM PUBLIC;

CREATE TRIGGER "matricula_clases_clase_vigente" BEFORE INSERT ON "matricula_clases"
  FOR EACH ROW EXECUTE FUNCTION public.matricula_clases_clase_vigente();
