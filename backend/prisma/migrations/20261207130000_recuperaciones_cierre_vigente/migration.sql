-- Historia 017b · Ronda 1 (M-2, DT-30, criterio 42): la recuperación de un cierre anulado libera su fecha. Al anular un cierre y registrarlo de nuevo (DR-4), la clase puede volver a recuperarse en la misma fecha.
--   - `recuperaciones_cierre.vigente` (verdadera al nacer): la pone en falso el trigger `recuperaciones_cierre_al_anular` en la misma transacción que anula el cierre y nunca vuelve a verdadera. Invariante: `vigente` ⇔ su
--     cierre está `VIGENTE`.
--   - `recuperaciones_cierre_una_por_dia_key` pasa a ser un único parcial `WHERE vigente` (PostgreSQL no admite una subconsulta al cierre en un índice parcial).
--   - `recuperaciones_cierre_coherente` (nueva versión): una fila nace vigente; `vigente` solo pasa de verdadero a falso y solo si su cierre está `ANULADO`; una fila no vigente no cambia ninguna otra columna.
--   - `asistencias_recuperacion_coherente` (nueva versión): además del cierre `VIGENTE`, la recuperación tiene `vigente`.
--   - El rol de la API puede cambiar `vigente` (`UPDATE (vigente)`): las funciones son SECURITY INVOKER y el trigger corre con su rol.
-- Migración de datos (la única de la 017, DT-45): las recuperaciones de los cierres que ya están anuladas pasan a `vigente = false`. La migración corre con el dueño y sin contexto de academia, y las dos tablas tienen la RLS
-- forzada: se desactiva `FORCE ROW LEVEL SECURITY` solo alrededor de ese `UPDATE` y se vuelve a activar (todo en la misma transacción de la migración).
-- Reversible a mano: volver a las versiones anteriores de las dos funciones, quitar el trigger y su función, el índice parcial (y volver a crear el único `(academia_id, clase_id, fecha)`) y la columna.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La columna y la migración de datos. El `UPDATE` corre antes de la nueva versión de `recuperaciones_cierre_coherente`: primero los datos y después las reglas.
ALTER TABLE "recuperaciones_cierre" ADD COLUMN "vigente" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "cierres" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "recuperaciones_cierre" NO FORCE ROW LEVEL SECURITY;
UPDATE "recuperaciones_cierre" r SET "vigente" = false
  FROM "cierres" z
 WHERE z."academia_id" = r."academia_id" AND z."id" = r."cierre_id" AND z."estado" = 'ANULADO';
ALTER TABLE "recuperaciones_cierre" FORCE ROW LEVEL SECURITY;
ALTER TABLE "cierres" FORCE ROW LEVEL SECURITY;

-- 3. Una recuperación vigente por clase y fecha: el único pasa a ser parcial.
ALTER TABLE "recuperaciones_cierre" DROP CONSTRAINT "recuperaciones_cierre_una_por_dia_key";
CREATE UNIQUE INDEX "recuperaciones_cierre_una_por_dia_key" ON "recuperaciones_cierre"("academia_id", "clase_id", "fecha") WHERE "vigente";

-- 4. Privilegio mínimo del rol de la API: puede apagar `vigente` (solo lo hace el trigger de la anulación, y la base rechaza cualquier otro uso).
GRANT UPDATE ("vigente") ON "recuperaciones_cierre" TO "aquagestion_app";

-- 5. Nueva versión de `recuperaciones_cierre_coherente` (criterios 23 y 42). Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC. Una fila de otra academia no se juzga aquí (DT-38).
CREATE OR REPLACE FUNCTION public.recuperaciones_cierre_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_fecha_cierre date;
  v_dia_clase int;
  v_comparada public.recuperaciones_cierre;
BEGIN
  IF NEW.academia_id IS DISTINCT FROM public.app_academia_actual() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Una recuperación nace vigente (criterio 42).
    IF NEW.vigente IS NOT TRUE THEN
      RAISE EXCEPTION 'Una recuperación nace vigente' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
    END IF;
  ELSE
    IF NEW.academia_id IS DISTINCT FROM OLD.academia_id OR NEW.cierre_id IS DISTINCT FROM OLD.cierre_id OR NEW.clase_id IS DISTINCT FROM OLD.clase_id THEN
      RAISE EXCEPTION 'Una recuperación no cambia de cierre ni de clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
    END IF;
    -- Una recuperación no vigente (la de un cierre anulado) no cambia nada y nunca vuelve a ser vigente.
    IF OLD.vigente IS NOT TRUE THEN
      IF NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Una recuperación no vigente no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
      END IF;
      RETURN NEW;
    END IF;
    -- `vigente` pasa de verdadero a falso solo con el cierre anulado y sin tocar nada más.
    IF NEW.vigente IS DISTINCT FROM OLD.vigente THEN
      v_comparada := NEW;
      v_comparada.vigente := OLD.vigente;
      IF NEW.vigente IS NOT FALSE OR v_comparada IS DISTINCT FROM OLD
         OR NOT EXISTS (SELECT 1 FROM public.cierres z WHERE z.academia_id = NEW.academia_id AND z.id = NEW.cierre_id AND z.estado = 'ANULADO') THEN
        RAISE EXCEPTION 'Una recuperación solo deja de ser vigente al anular su cierre' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
      END IF;
      RETURN NEW;
    END IF;
    -- Un UPDATE que no mueve la sesión (por ejemplo, el de quien la cambió) no se vuelve a juzgar.
    IF NEW.fecha IS NOT DISTINCT FROM OLD.fecha AND NEW.hora_inicio IS NOT DISTINCT FROM OLD.hora_inicio AND NEW.hora_fin IS NOT DISTINCT FROM OLD.hora_fin THEN
      RETURN NEW;
    END IF;
    IF EXISTS (SELECT 1 FROM public.asistencias a WHERE a.academia_id = OLD.academia_id AND a.clase_id = OLD.clase_id AND a.fecha = OLD.fecha)
       OR EXISTS (SELECT 1 FROM public.inasistencias f WHERE f.academia_id = OLD.academia_id AND f.clase_id = OLD.clase_id AND f.fecha = OLD.fecha) THEN
      RAISE EXCEPTION 'La recuperación ya tiene asistencias o faltas y no cambia de fecha ni de hora' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
    END IF;
  END IF;

  -- El cierre existe (a la vista de la academia de la fila) y está vigente.
  SELECT z.fecha INTO v_fecha_cierre
    FROM public.cierres z
   WHERE z.academia_id = NEW.academia_id AND z.id = NEW.cierre_id AND z.estado = 'VIGENTE';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La recuperación necesita un cierre vigente' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
  END IF;

  -- La clase es una de las clases afectadas por el cierre: activa, del día de la semana de su fecha y con una hora que cae en él.
  SELECT c.dia_semana::int INTO v_dia_clase
    FROM public.clases c
    JOIN public.cierres z ON z.academia_id = c.academia_id AND z.id = NEW.cierre_id
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id AND c.activo
     AND c.dia_semana::int = EXTRACT(ISODOW FROM z.fecha)::int
     AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La clase no está afectada por el cierre' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
  END IF;

  -- El mismo mes que el cierre y nunca el día de la semana de la clase (una clase se dicta como mucho una vez por día).
  IF EXTRACT(YEAR FROM NEW.fecha) <> EXTRACT(YEAR FROM v_fecha_cierre) OR EXTRACT(MONTH FROM NEW.fecha) <> EXTRACT(MONTH FROM v_fecha_cierre) THEN
    RAISE EXCEPTION 'La recuperación debe caer en el mismo mes que el cierre' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
  END IF;
  IF EXTRACT(ISODOW FROM NEW.fecha)::int = v_dia_clase THEN
    RAISE EXCEPTION 'La recuperación no cae en el día de la semana de la clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
  END IF;

  -- La ventana no se cruza con un cierre vigente.
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR (z.hora_inicio < NEW.hora_fin AND NEW.hora_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'La recuperación cae en un horario cerrado' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.recuperaciones_cierre_coherente() FROM PUBLIC;

-- 6. `recuperaciones_cierre_al_anular` (criterio 42): al pasar un cierre de `VIGENTE` a `ANULADO`, todas sus recuperaciones dejan de ser vigentes, en la misma sentencia y con el rol y el contexto de la anulación. No toca
-- `actualizado_por` ni `actualizado_en`: no es un cambio de horario (la auditoría es `CIERRE_ANULADO`). `cierres_anulacion_sin_asistencias` (BEFORE) ya rechazó la anulación si alguna tenía asistencias o faltas.
CREATE FUNCTION public.recuperaciones_cierre_al_anular() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.recuperaciones_cierre
     SET vigente = false
   WHERE academia_id = NEW.academia_id AND cierre_id = NEW.id AND vigente;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.recuperaciones_cierre_al_anular() FROM PUBLIC;

CREATE TRIGGER "recuperaciones_cierre_al_anular" AFTER UPDATE OF "estado" ON "cierres"
  FOR EACH ROW WHEN (OLD."estado" = 'VIGENTE' AND NEW."estado" = 'ANULADO')
  EXECUTE FUNCTION public.recuperaciones_cierre_al_anular();

-- 7. `asistencias_recuperacion_coherente` (criterio 41), con la vigencia de la recuperación. Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC.
CREATE OR REPLACE FUNCTION public.asistencias_recuperacion_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.tipo <> 'RECUPERACION' OR NEW.clase_id IS NULL OR NEW.clase_particular_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clases c WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM public.recuperaciones_cierre r
      JOIN public.cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE r.academia_id = NEW.academia_id AND r.clase_id = NEW.clase_id AND r.fecha = NEW.fecha
       AND r.vigente AND z.estado = 'VIGENTE'
       AND NEW.llegada_en >= ((r.fecha + r.hora_inicio) AT TIME ZONE 'America/Lima')
       AND NEW.llegada_en < ((r.fecha + r.hora_fin) AT TIME ZONE 'America/Lima')
  ) THEN
    RAISE EXCEPTION 'La asistencia de recuperación necesita una recuperación vigente de esa clase y fecha y la llegada dentro de su ventana' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_recuperacion_coherente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_recuperacion_coherente() FROM PUBLIC;
