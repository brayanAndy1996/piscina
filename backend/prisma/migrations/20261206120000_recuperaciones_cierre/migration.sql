-- Historia 017b · Recuperaciones de los días de cierre (HU-41, RN-33, D-08, D-16, D-23; criterios 2, 3, 23 y 24). Una tabla del negocio, un trigger de coherencia y nuevas versiones de las defensas de la 017a:
--   - `recuperaciones_cierre`: la sesión de reemplazo de una clase afectada por un cierre (DR-7): una fecha del mismo mes y una hora en punto de 08:00 a 19:00 (una hora de duración), como mucho una por
--     cierre y clase y una por clase y fecha (DT-5: la asistencia y la falta de la recuperación son filas de `asistencias` e `inasistencias` con `clase_id` y esa `fecha`, sin columnas nuevas).
--   - `recuperaciones_cierre_coherente`: el cierre está vigente y la clase es una de sus clases afectadas; la fecha es del mismo mes y no es el día de la semana de la clase; la ventana no se cruza con un cierre
--     vigente; el cierre y la clase no cambian; la fecha y las horas no cambian si ya hay una asistencia o una falta de esa clase en la fecha anterior.
--   - `cierres_sin_superposicion` (nueva versión): un cierre vigente tampoco se cruza con la ventana de una recuperación vigente.
--   - `cierres_anulacion_sin_asistencias`: no se anula un cierre si hay una asistencia o una falta en la fecha y la clase de una de sus recuperaciones.
--   - `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (nuevas versiones): si hay una recuperación vigente de esa clase y fecha, la fila se compara con su ventana y no con las horas de la clase.
-- Llaves compuestas (academia_id, …), CHECK, la seguridad a nivel de fila activada y forzada y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los triggers, las políticas ni los
-- privilegios: van a mano aquí. Reversible a mano: devolver las tres funciones a su versión de `cierres`, quitar el trigger `cierres_anulacion_sin_asistencias` y la tabla (con sus funciones).

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Recuperaciones.
CREATE TABLE "recuperaciones_cierre" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "cierre_id" UUID NOT NULL,
    "clase_id" UUID NOT NULL,
    -- La fecha y la hora son de Lima, sin zona (RNF-12): la ventana es `fecha + hora_inicio` a `fecha + hora_fin`.
    "fecha" DATE NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "hora_fin" TIME(0) NOT NULL,
    "asignada_por" UUID NOT NULL,
    "asignada_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_por" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recuperaciones_cierre_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recuperaciones_cierre_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- Una recuperación por clase y cierre (la API cambia la existente) y una sola sesión de la clase por día (DT-5).
    CONSTRAINT "recuperaciones_cierre_una_por_clase_key" UNIQUE ("academia_id", "cierre_id", "clase_id"),
    CONSTRAINT "recuperaciones_cierre_una_por_dia_key" UNIQUE ("academia_id", "clase_id", "fecha"),
    -- Una hora en punto de 08:00 a 19:00 (minutos y segundos 0) y una hora de duración.
    CONSTRAINT "recuperaciones_cierre_bloque" CHECK (
      date_part('minute', "hora_inicio") = 0 AND date_part('second', "hora_inicio") = 0
      AND "hora_inicio" >= TIME '08:00' AND "hora_inicio" <= TIME '19:00'
      AND "hora_fin" = "hora_inicio" + INTERVAL '1 hour'
    ),
    CONSTRAINT "recuperaciones_cierre_fecha_valida" CHECK ("fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31')
);

-- Sin borrado en cascada (DR-10 de 001). Llaves compuestas al cierre, a la clase y a los usuarios (quién asignó y quién cambió por última vez).
ALTER TABLE "recuperaciones_cierre" ADD CONSTRAINT "recuperaciones_cierre_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_cierre" ADD CONSTRAINT "recuperaciones_cierre_academia_id_cierre_id_fkey" FOREIGN KEY ("academia_id", "cierre_id") REFERENCES "cierres"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_cierre" ADD CONSTRAINT "recuperaciones_cierre_academia_id_clase_id_fkey" FOREIGN KEY ("academia_id", "clase_id") REFERENCES "clases"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_cierre" ADD CONSTRAINT "recuperaciones_cierre_academia_id_asignada_por_fkey" FOREIGN KEY ("academia_id", "asignada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recuperaciones_cierre" ADD CONSTRAINT "recuperaciones_cierre_academia_id_actualizado_por_fkey" FOREIGN KEY ("academia_id", "actualizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: las recuperaciones de un día (marcado, faltas, choque del entrenador y defensa de la base).
CREATE INDEX "recuperaciones_cierre_academia_id_fecha_idx" ON "recuperaciones_cierre"("academia_id", "fecha");

-- 3. Trigger de coherencia (criterio 23): BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001). Lee `cierres`, `clases`, `asistencias` e
-- `inasistencias` de `NEW.academia_id` bajo la RLS de la transacción: si no ve la fila (otra academia, o no existe), rechaza con 23514, así que una fila de otra academia nunca pasa (DT-59 de 016: aquí
-- no es diferido, pero la regla es la misma). El mensaje no lleva datos.
CREATE FUNCTION public.recuperaciones_cierre_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_fecha_cierre date;
  v_dia_clase int;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.academia_id IS DISTINCT FROM OLD.academia_id OR NEW.cierre_id IS DISTINCT FROM OLD.cierre_id OR NEW.clase_id IS DISTINCT FROM OLD.clase_id THEN
      RAISE EXCEPTION 'Una recuperación no cambia de cierre ni de clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_cierre_coherente';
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

CREATE TRIGGER "recuperaciones_cierre_coherente" BEFORE INSERT OR UPDATE ON "recuperaciones_cierre"
  FOR EACH ROW EXECUTE FUNCTION public.recuperaciones_cierre_coherente();

-- 4. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Sin política de DELETE.
ALTER TABLE "recuperaciones_cierre" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recuperaciones_cierre" FORCE ROW LEVEL SECURITY;
CREATE POLICY "recuperaciones_cierre_leer" ON "recuperaciones_cierre" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "recuperaciones_cierre_crear" ON "recuperaciones_cierre" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "recuperaciones_cierre_editar" ON "recuperaciones_cierre" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 5. Privilegios mínimos del rol de la API (criterio 23): `SELECT`, `INSERT` y `UPDATE` solo de la fecha, las horas y quién la cambió; sin `DELETE`.
GRANT SELECT, INSERT ON "recuperaciones_cierre" TO "aquagestion_app";
GRANT UPDATE ("fecha", "hora_inicio", "hora_fin", "actualizado_por", "actualizado_en") ON "recuperaciones_cierre" TO "aquagestion_app";

-- 6. Nueva versión de `cierres_sin_superposicion` (criterio 2): además de los cierres vigentes del día, un cierre vigente nuevo no se cruza con la ventana de una recuperación vigente (la de un cierre anulado
-- no cuenta). Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC.
CREATE OR REPLACE FUNCTION public.cierres_sin_superposicion() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.estado <> 'VIGENTE' THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR NEW.todo_el_dia OR (z.hora_inicio < NEW.hora_fin AND NEW.hora_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'El cierre se cruza con otro cierre vigente de ese día' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_sin_superposicion';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.recuperaciones_cierre r
      JOIN public.cierres zr ON zr.academia_id = r.academia_id AND zr.id = r.cierre_id
     WHERE r.academia_id = NEW.academia_id AND r.fecha = NEW.fecha AND zr.estado = 'VIGENTE'
       AND (NEW.todo_el_dia OR (r.hora_inicio < NEW.hora_fin AND NEW.hora_inicio < r.hora_fin))
  ) THEN
    RAISE EXCEPTION 'El cierre se cruza con una recuperación de ese día' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_sin_superposicion';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.cierres_sin_superposicion() FROM PUBLIC;

-- 7. `cierres_anulacion_sin_asistencias` (criterio 23): no se anula un cierre si hay una asistencia o una falta en la fecha y la clase de una de sus recuperaciones. BEFORE UPDATE de `cierres`, por fila;
-- solo mira la transición `VIGENTE → ANULADO` (las demás las rechaza `cierres_transiciones`).
CREATE FUNCTION public.cierres_anulacion_sin_asistencias() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.estado = 'VIGENTE' AND NEW.estado = 'ANULADO' THEN
    IF EXISTS (
      SELECT 1
        FROM public.recuperaciones_cierre r
       WHERE r.academia_id = OLD.academia_id AND r.cierre_id = OLD.id
         AND (EXISTS (SELECT 1 FROM public.asistencias a WHERE a.academia_id = r.academia_id AND a.clase_id = r.clase_id AND a.fecha = r.fecha)
              OR EXISTS (SELECT 1 FROM public.inasistencias f WHERE f.academia_id = r.academia_id AND f.clase_id = r.clase_id AND f.fecha = r.fecha))
    ) THEN
      RAISE EXCEPTION 'No se anula un cierre cuya recuperación ya tiene asistencias o faltas' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_anulacion_sin_asistencias';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.cierres_anulacion_sin_asistencias() FROM PUBLIC;

CREATE TRIGGER "cierres_anulacion_sin_asistencias" BEFORE UPDATE ON "cierres"
  FOR EACH ROW EXECUTE FUNCTION public.cierres_anulacion_sin_asistencias();

-- 8. Nuevas versiones de las defensas de `asistencias` e `inasistencias` (criterios 3 y 24): si hay una recuperación vigente de esa clase y fecha (una por clase y fecha, DT-5), la fila es de la
-- recuperación y se compara con su ventana; si no, con las horas de la clase, como en la 017a. Las filas `PARTICULAR` sin `clase_id` no se miran (DR-6). Si no ven la clase, dejan pasar: responde
-- la llave compuesta con 23503. Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC.
CREATE OR REPLACE FUNCTION public.asistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inicio time;
  v_fin time;
  v_recuperacion_inicio time;
  v_recuperacion_fin time;
BEGIN
  IF NEW.clase_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.hora_inicio, c.hora_fin INTO v_inicio, v_fin
    FROM public.clases c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT r.hora_inicio, r.hora_fin INTO v_recuperacion_inicio, v_recuperacion_fin
    FROM public.recuperaciones_cierre r
    JOIN public.cierres zr ON zr.academia_id = r.academia_id AND zr.id = r.cierre_id
   WHERE r.academia_id = NEW.academia_id AND r.clase_id = NEW.clase_id AND r.fecha = NEW.fecha AND zr.estado = 'VIGENTE';
  IF FOUND THEN
    v_inicio := v_recuperacion_inicio;
    v_fin := v_recuperacion_fin;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR (z.hora_inicio < v_fin AND v_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'No se registra una asistencia en una clase cerrada' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_fuera_de_cierre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_fuera_de_cierre() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.inasistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inicio time;
  v_fin time;
  v_recuperacion_inicio time;
  v_recuperacion_fin time;
BEGIN
  IF NEW.clase_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.hora_inicio, c.hora_fin INTO v_inicio, v_fin
    FROM public.clases c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT r.hora_inicio, r.hora_fin INTO v_recuperacion_inicio, v_recuperacion_fin
    FROM public.recuperaciones_cierre r
    JOIN public.cierres zr ON zr.academia_id = r.academia_id AND zr.id = r.cierre_id
   WHERE r.academia_id = NEW.academia_id AND r.clase_id = NEW.clase_id AND r.fecha = NEW.fecha AND zr.estado = 'VIGENTE';
  IF FOUND THEN
    v_inicio := v_recuperacion_inicio;
    v_fin := v_recuperacion_fin;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR (z.hora_inicio < v_fin AND v_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'No se registra una falta en una clase cerrada' USING ERRCODE = 'check_violation', CONSTRAINT = 'inasistencias_fuera_de_cierre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.inasistencias_fuera_de_cierre() FROM PUBLIC;
