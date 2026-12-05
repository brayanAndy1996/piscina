-- Historia 018a · Clases recuperables (HU-35, RN-23, RN-24, D-23; criterio 1). Una tabla del negocio y su trigger de coherencia:
--   - `clases_recuperables`: la habilitación de las clases no usadas de la matrícula de origen de un alumno (la del mes anterior, ya `FINALIZADA`): cuántas (`cantidad`, de 1 a 50 y como mucho
--     las no usadas), cuántas se usaron (`usadas`), hasta cuándo (`fecha_limite`, una fecha de Lima) y por qué (`motivo`). El estado se guarda en la fila y solo es `VIGENTE` o `ANULADA` (DT-2): `VENCIDA`
--     y `AGOTADA` se calculan al leer con hoy de Lima. Una habilitación no se edita: se anula y se hace otra (DR-4).
--   - `clases_recuperables_coherente`: al insertar, `VIGENTE`, `usadas` 0, la matrícula de origen `FINALIZADA` y la cantidad no pasa de sus clases no usadas; al actualizar, solo `usadas` sube de uno en uno
--     con la fila `VIGENTE`, o la fila pasa de `VIGENTE` a `ANULADA`; una `ANULADA` no cambia nunca.
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK, el único parcial de una habilitación `VIGENTE` por matrícula, la seguridad a nivel de fila activada y forzada (políticas de la forma que exige
-- la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, el trigger, el único parcial, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar la tabla `clases_recuperables` (con su función `clases_recuperables_coherente`) y el tipo `estado_clase_recuperable`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipo (sección 9.1 de los requerimientos, `CLASE_RECUPERABLE`).
CREATE TYPE "estado_clase_recuperable" AS ENUM ('VIGENTE', 'ANULADA');

-- 3. Clases recuperables.
CREATE TABLE "clases_recuperables" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "matricula_origen_id" UUID NOT NULL,
    "cantidad" SMALLINT NOT NULL,
    "usadas" SMALLINT NOT NULL DEFAULT 0,
    -- Una fecha de Lima, sin zona (RNF-12): la habilitación vale hasta el final de ese día.
    "fecha_limite" DATE NOT NULL,
    "motivo" TEXT NOT NULL,
    "estado" "estado_clase_recuperable" NOT NULL DEFAULT 'VIGENTE',
    "autorizado_por" UUID NOT NULL,
    "autorizado_en" TIMESTAMPTZ(3) NOT NULL,
    "anulado_por" UUID,
    "anulado_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clases_recuperables_pkey" PRIMARY KEY ("id"),
    -- Las llaves compuestas de las tablas que apunten a una habilitación (la 018b usa `(academia_id, id, alumno_id)`).
    CONSTRAINT "clases_recuperables_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "clases_recuperables_academia_id_id_alumno_id_key" UNIQUE ("academia_id", "id", "alumno_id"),
    -- La clave de la habilitación (doble clic o reintento): la API traduce el 23505 por este nombre.
    CONSTRAINT "clases_recuperables_academia_id_clave_idempotencia_key" UNIQUE ("academia_id", "clave_idempotencia"),
    -- De 1 a 50 clases y `0 ≤ usadas ≤ cantidad`: nunca más usos que la cantidad (DT-3).
    CONSTRAINT "clases_recuperables_cantidad" CHECK ("cantidad" BETWEEN 1 AND 50 AND "usadas" BETWEEN 0 AND "cantidad"),
    -- De 3 a 200 caracteres con uno visible.
    CONSTRAINT "clases_recuperables_motivo_valido" CHECK (char_length("motivo") BETWEEN 3 AND 200 AND "motivo" ~ '[^[:space:]]'),
    -- Del 2000 al 2100 y no anterior a la fecha de Lima de `autorizado_en` (sin depender de la zona de la sesión).
    CONSTRAINT "clases_recuperables_fecha_limite" CHECK (
      "fecha_limite" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'
      AND "fecha_limite" >= ("autorizado_en" AT TIME ZONE 'America/Lima')::date
    ),
    -- `ANULADA` equivale a las tres columnas de la anulación, con un motivo de 3 a 200 caracteres con uno visible, `anulado_en ≥ autorizado_en` y `usadas = 0`.
    CONSTRAINT "clases_recuperables_anulacion_coherente" CHECK (
      CASE "estado"
        WHEN 'VIGENTE' THEN "anulado_por" IS NULL AND "anulado_en" IS NULL AND "motivo_anulacion" IS NULL
        ELSE
          "anulado_por" IS NOT NULL AND "anulado_en" IS NOT NULL AND "motivo_anulacion" IS NOT NULL
          AND char_length("motivo_anulacion") BETWEEN 3 AND 200 AND "motivo_anulacion" ~ '[^[:space:]]'
          AND "anulado_en" >= "autorizado_en" AND "usadas" = 0
      END
    )
);

-- Una sola habilitación `VIGENTE` por matrícula de origen (criterio 5: `YA_HABILITADAS`); una anulada no cuenta.
CREATE UNIQUE INDEX "clases_recuperables_una_por_matricula_key" ON "clases_recuperables"("academia_id", "matricula_origen_id") WHERE "estado" = 'VIGENTE';

-- Sin borrado en cascada (DR-10 de 001). Llaves compuestas al alumno, a su matrícula de origen (la misma del alumno) y a los usuarios (quién autorizó y quién anuló).
ALTER TABLE "clases_recuperables" ADD CONSTRAINT "clases_recuperables_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_recuperables" ADD CONSTRAINT "clases_recuperables_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_recuperables" ADD CONSTRAINT "clases_recuperables_academia_id_matricula_origen_id_alumno_fkey" FOREIGN KEY ("academia_id", "matricula_origen_id", "alumno_id") REFERENCES "matriculas"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_recuperables" ADD CONSTRAINT "clases_recuperables_academia_id_autorizado_por_fkey" FOREIGN KEY ("academia_id", "autorizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_recuperables" ADD CONSTRAINT "clases_recuperables_academia_id_anulado_por_fkey" FOREIGN KEY ("academia_id", "anulado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: las habilitaciones de un alumno (ficha, escaneo y panel).
CREATE INDEX "clases_recuperables_academia_id_alumno_id_idx" ON "clases_recuperables"("academia_id", "alumno_id");

-- 4. Trigger de coherencia (criterio 1): BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001). Lee `matriculas` de `NEW.academia_id` bajo la
-- RLS de la transacción: si no ve la matrícula (otra academia o inexistente) no juzga y responde la llave compuesta con 23503 (DT-38 de 017). El mensaje no lleva datos.
CREATE FUNCTION public.clases_recuperables_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado public.estado_matricula;
  v_totales int;
  v_usadas int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'VIGENTE' OR NEW.usadas <> 0 THEN
      RAISE EXCEPTION 'Una habilitación nace VIGENTE y sin clases usadas' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
    SELECT m.estado, m.clases_totales, m.clases_usadas INTO v_estado, v_totales, v_usadas
      FROM public.matriculas m
     WHERE m.academia_id = NEW.academia_id AND m.id = NEW.matricula_origen_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF v_estado <> 'FINALIZADA' THEN
      RAISE EXCEPTION 'La matrícula de origen debe estar FINALIZADA' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
    IF NEW.cantidad > v_totales - v_usadas THEN
      RAISE EXCEPTION 'La cantidad no puede pasar de las clases no usadas de la matrícula de origen' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE. Una ANULADA no cambia nunca (solo `actualizado_en`, que no es de negocio).
  IF OLD.estado = 'ANULADA' THEN
    IF (to_jsonb(NEW) - 'actualizado_en') IS DISTINCT FROM (to_jsonb(OLD) - 'actualizado_en') THEN
      RAISE EXCEPTION 'Una habilitación anulada no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
    RETURN NEW;
  END IF;

  -- Una VIGENTE: las columnas de la habilitación no cambian nunca.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.academia_id IS DISTINCT FROM OLD.academia_id OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.matricula_origen_id IS DISTINCT FROM OLD.matricula_origen_id OR NEW.cantidad IS DISTINCT FROM OLD.cantidad
     OR NEW.fecha_limite IS DISTINCT FROM OLD.fecha_limite OR NEW.motivo IS DISTINCT FROM OLD.motivo
     OR NEW.autorizado_por IS DISTINCT FROM OLD.autorizado_por OR NEW.autorizado_en IS DISTINCT FROM OLD.autorizado_en
     OR NEW.clave_idempotencia IS DISTINCT FROM OLD.clave_idempotencia THEN
    RAISE EXCEPTION 'Una habilitación no cambia: se anula y se hace otra' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
  END IF;

  IF NEW.estado = 'VIGENTE' THEN
    -- Sigue VIGENTE: solo `usadas` sube, de uno en uno, y la anulación sigue vacía.
    IF NEW.usadas NOT IN (OLD.usadas, OLD.usadas + 1)
       OR NEW.anulado_por IS NOT NULL OR NEW.anulado_en IS NOT NULL OR NEW.motivo_anulacion IS NOT NULL THEN
      RAISE EXCEPTION 'Las clases usadas solo suben de una en una' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
  ELSE
    -- Pasa a ANULADA: `usadas` no cambia (el CHECK exige además que sea 0).
    IF NEW.usadas IS DISTINCT FROM OLD.usadas THEN
      RAISE EXCEPTION 'Al anular, las clases usadas no cambian' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_recuperables_coherente';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.clases_recuperables_coherente() FROM PUBLIC;

CREATE TRIGGER "clases_recuperables_coherente" BEFORE INSERT OR UPDATE ON "clases_recuperables"
  FOR EACH ROW EXECUTE FUNCTION public.clases_recuperables_coherente();

-- 5. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Sin política de DELETE.
ALTER TABLE "clases_recuperables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clases_recuperables" FORCE ROW LEVEL SECURITY;
CREATE POLICY "clases_recuperables_leer" ON "clases_recuperables" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "clases_recuperables_crear" ON "clases_recuperables" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "clases_recuperables_editar" ON "clases_recuperables" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 6. Privilegios mínimos del rol de la API (criterio 1): `SELECT`, `INSERT` y `UPDATE` solo de `usadas`, `estado` y las columnas de la anulación; sin `DELETE`.
GRANT SELECT, INSERT ON "clases_recuperables" TO "aquagestion_app";
GRANT UPDATE ("usadas", "estado", "anulado_por", "anulado_en", "motivo_anulacion", "actualizado_en") ON "clases_recuperables" TO "aquagestion_app";
