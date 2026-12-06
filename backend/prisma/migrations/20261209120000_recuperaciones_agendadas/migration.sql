-- Historia 018b · Agenda de recuperación (HU-36, RN-24, D-23; criterio 19). Una tabla del negocio y su trigger de coherencia:
--   - `recuperaciones_agendadas`: la clase en que un alumno recupera una de sus clases recuperables en una fecha (`clase_id`, `fecha`), de una habilitación `VIGENTE` (`clase_recuperable_id`). Nace `AGENDADA`; se
--     cancela con motivo (`CANCELADA`, antes de que empiece) o recibe su asistencia (`asistencia_id`, la `RECUPERACION` de esa clase). El estado visible (`PENDIENTE`, `ASISTIDA`, `FALTA`) se calcula al leer.
--   - `recuperaciones_agendadas_coherente`: al insertar, `AGENDADA` sin asistencia, la habilitación `VIGENTE` con `fecha ≤ fecha_limite`, la clase `activo` y el día ISO de la fecha igual a su `dia_semana`; al actualizar,
--     solo `AGENDADA → CANCELADA` sin asistencia o `asistencia_id` de nula a una asistencia `RECUPERACION` de la misma clase; ninguna otra columna cambia y una `CANCELADA` no cambia nunca.
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK, el único parcial de una `AGENDADA` por alumno y día, la seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001,
-- criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, el trigger, el único parcial, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar la tabla `recuperaciones_agendadas` (con su función `recuperaciones_agendadas_coherente`) y el tipo `estado_recuperacion_agendada`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipo (sección 9.1 de los requerimientos, `RECUPERACION_AGENDADA`).
CREATE TYPE "estado_recuperacion_agendada" AS ENUM ('AGENDADA', 'CANCELADA');

-- 3. Recuperaciones agendadas.
CREATE TABLE "recuperaciones_agendadas" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "clase_recuperable_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "clase_id" UUID NOT NULL,
    -- Una fecha de Lima, sin zona (RNF-12): el día de la semana de la clase.
    "fecha" DATE NOT NULL,
    "estado" "estado_recuperacion_agendada" NOT NULL DEFAULT 'AGENDADA',
    "asistencia_id" UUID,
    "agendada_por" UUID NOT NULL,
    "agendada_en" TIMESTAMPTZ(3) NOT NULL,
    "cancelada_por" UUID,
    "cancelada_en" TIMESTAMPTZ(3),
    "motivo_cancelacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recuperaciones_agendadas_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recuperaciones_agendadas_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- La clave de la agenda (doble clic o reintento): la API traduce el 23505 por este nombre.
    CONSTRAINT "recuperaciones_agendadas_academia_id_clave_idempotencia_key" UNIQUE ("academia_id", "clave_idempotencia"),
    -- Una asistencia es de una sola agendada.
    CONSTRAINT "recuperaciones_agendadas_una_asistencia_key" UNIQUE ("academia_id", "asistencia_id"),
    -- Del 2000 al 2100.
    CONSTRAINT "recuperaciones_agendadas_fecha" CHECK ("fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'),
    -- `CANCELADA` equivale a las tres columnas de la cancelación, con un motivo de 3 a 200 caracteres con uno visible, `cancelada_en ≥ agendada_en` y sin asistencia.
    CONSTRAINT "recuperaciones_agendadas_cancelacion_coherente" CHECK (
      CASE "estado"
        WHEN 'AGENDADA' THEN "cancelada_por" IS NULL AND "cancelada_en" IS NULL AND "motivo_cancelacion" IS NULL
        ELSE
          "cancelada_por" IS NOT NULL AND "cancelada_en" IS NOT NULL AND "motivo_cancelacion" IS NOT NULL
          AND char_length("motivo_cancelacion") BETWEEN 3 AND 200 AND "motivo_cancelacion" ~ '[^[:space:]]'
          AND "cancelada_en" >= "agendada_en" AND "asistencia_id" IS NULL
      END
    )
);

-- Una sola `AGENDADA` por alumno y día (criterio 25: `ALUMNO_CON_SESION_ESE_DIA`); una cancelada no cuenta.
CREATE UNIQUE INDEX "recuperaciones_agendadas_una_por_dia_key" ON "recuperaciones_agendadas"("academia_id", "alumno_id", "fecha") WHERE "estado" = 'AGENDADA';

-- Índice de lectura y de la ocupación por día: las agendadas de una clase en una fecha.
CREATE INDEX "recuperaciones_agendadas_academia_id_clase_id_fecha_idx" ON "recuperaciones_agendadas"("academia_id", "clase_id", "fecha");

-- Sin borrado en cascada (DR-10 de 001). Llaves compuestas a la habilitación del mismo alumno, a la clase, a la asistencia del mismo alumno y fecha, y a los usuarios.
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_clase_recuperable_id_alumno_fkey" FOREIGN KEY ("academia_id", "clase_recuperable_id", "alumno_id") REFERENCES "clases_recuperables"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_clase_id_fkey" FOREIGN KEY ("academia_id", "clase_id") REFERENCES "clases"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_asistencia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "asistencia_id", "alumno_id", "fecha") REFERENCES "asistencias"("academia_id", "id", "alumno_id", "fecha") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_agendada_por_fkey" FOREIGN KEY ("academia_id", "agendada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_cancelada_por_fkey" FOREIGN KEY ("academia_id", "cancelada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 4. Trigger de coherencia (criterio 19): BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001). Lee `clases_recuperables`, `clases` y `asistencias` de
-- `NEW.academia_id` bajo la RLS de la transacción: si no ve la fila (otra academia o inexistente) no juzga y responde la llave compuesta con 23503 (DT-38 de 017). El mensaje no lleva datos.
CREATE FUNCTION public.recuperaciones_agendadas_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado_h public.estado_clase_recuperable;
  v_limite date;
  v_activo boolean;
  v_dia int;
  v_tipo public.tipo_asistencia;
  v_clase_asistencia uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'AGENDADA' OR NEW.asistencia_id IS NOT NULL THEN
      RAISE EXCEPTION 'Una recuperación agendada nace AGENDADA y sin asistencia' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    SELECT h.estado, h.fecha_limite INTO v_estado_h, v_limite
      FROM public.clases_recuperables h
     WHERE h.academia_id = NEW.academia_id AND h.id = NEW.clase_recuperable_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF v_estado_h <> 'VIGENTE' THEN
      RAISE EXCEPTION 'La habilitación debe estar VIGENTE' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    IF NEW.fecha > v_limite THEN
      RAISE EXCEPTION 'La fecha no puede ser posterior a la fecha límite de la habilitación' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    SELECT c.activo, c.dia_semana::int INTO v_activo, v_dia
      FROM public.clases c
     WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF NOT v_activo THEN
      RAISE EXCEPTION 'La clase debe estar activa' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    IF EXTRACT(ISODOW FROM NEW.fecha)::int <> v_dia THEN
      RAISE EXCEPTION 'La fecha debe ser del día de la semana de la clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE. Una CANCELADA no cambia nunca (solo `actualizado_en`, que no es de negocio).
  IF OLD.estado = 'CANCELADA' THEN
    IF (to_jsonb(NEW) - 'actualizado_en') IS DISTINCT FROM (to_jsonb(OLD) - 'actualizado_en') THEN
      RAISE EXCEPTION 'Una recuperación cancelada no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    RETURN NEW;
  END IF;

  -- Una AGENDADA: sus datos no cambian nunca.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.academia_id IS DISTINCT FROM OLD.academia_id OR NEW.clase_recuperable_id IS DISTINCT FROM OLD.clase_recuperable_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id OR NEW.clase_id IS DISTINCT FROM OLD.clase_id OR NEW.fecha IS DISTINCT FROM OLD.fecha
     OR NEW.agendada_por IS DISTINCT FROM OLD.agendada_por OR NEW.agendada_en IS DISTINCT FROM OLD.agendada_en
     OR NEW.clave_idempotencia IS DISTINCT FROM OLD.clave_idempotencia THEN
    RAISE EXCEPTION 'Una recuperación agendada no cambia: se cancela y se agenda otra' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
  END IF;

  IF NEW.estado = 'CANCELADA' THEN
    -- Pasa a CANCELADA: sin asistencia (antes ni después).
    IF OLD.asistencia_id IS NOT NULL OR NEW.asistencia_id IS NOT NULL THEN
      RAISE EXCEPTION 'Una recuperación asistida no se cancela' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    RETURN NEW;
  END IF;

  -- Sigue AGENDADA: la cancelación sigue vacía y `asistencia_id` solo pasa de nula a una asistencia `RECUPERACION` de la misma clase.
  IF NEW.cancelada_por IS NOT NULL OR NEW.cancelada_en IS NOT NULL OR NEW.motivo_cancelacion IS NOT NULL THEN
    RAISE EXCEPTION 'Una recuperación agendada no tiene cancelación' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
  END IF;
  IF NEW.asistencia_id IS DISTINCT FROM OLD.asistencia_id THEN
    IF OLD.asistencia_id IS NOT NULL OR NEW.asistencia_id IS NULL THEN
      RAISE EXCEPTION 'La asistencia de una recuperación agendada se llena una sola vez' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    SELECT s.tipo, s.clase_id INTO v_tipo, v_clase_asistencia
      FROM public.asistencias s
     WHERE s.academia_id = NEW.academia_id AND s.id = NEW.asistencia_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF v_tipo <> 'RECUPERACION' OR v_clase_asistencia IS DISTINCT FROM NEW.clase_id THEN
      RAISE EXCEPTION 'La asistencia debe ser una RECUPERACION de la misma clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.recuperaciones_agendadas_coherente() FROM PUBLIC;

CREATE TRIGGER "recuperaciones_agendadas_coherente" BEFORE INSERT OR UPDATE ON "recuperaciones_agendadas"
  FOR EACH ROW EXECUTE FUNCTION public.recuperaciones_agendadas_coherente();

-- 5. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Sin política de DELETE.
ALTER TABLE "recuperaciones_agendadas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recuperaciones_agendadas" FORCE ROW LEVEL SECURITY;
CREATE POLICY "recuperaciones_agendadas_leer" ON "recuperaciones_agendadas" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "recuperaciones_agendadas_crear" ON "recuperaciones_agendadas" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "recuperaciones_agendadas_editar" ON "recuperaciones_agendadas" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 6. Privilegios mínimos del rol de la API (criterio 19): `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `asistencia_id` y las columnas de la cancelación; sin `DELETE`.
GRANT SELECT, INSERT ON "recuperaciones_agendadas" TO "aquagestion_app";
GRANT UPDATE ("estado", "asistencia_id", "cancelada_por", "cancelada_en", "motivo_cancelacion", "actualizado_en") ON "recuperaciones_agendadas" TO "aquagestion_app";
