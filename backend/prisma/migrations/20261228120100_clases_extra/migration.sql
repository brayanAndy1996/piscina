-- Historia 045a · Clases extra (D-43 punto 15; criterios 2 y 3; DT-1 y DT-2). Una clase extra es una fila de `recuperaciones_agendadas` con la matrícula del mes en lugar de una habilitación de la 018:
--   - `matricula_id` (nula) con su llave compuesta `(academia_id, matricula_id, alumno_id)` y su índice; `clase_recuperable_id` admite nulos; cada fila tiene exactamente una de las dos.
--   - El único parcial «una por día» pasa a uno por alumno, clase y fecha entre las `AGENDADA`.
--   - `recuperaciones_agendadas_coherente` y `asistencias_recuperacion_coherente` (nuevas versiones, misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC).
-- Sin tablas, tipos ni privilegios nuevos (la tabla ya tiene `INSERT` entero y `UPDATE` por columnas, que no incluyen `matricula_id`). No convierte datos ni exige recrear la base: lo guardado cumple las reglas nuevas,
-- que son más amplias. Prisma no conoce el CHECK, el único parcial ni las funciones: van a mano aquí.
-- Reversible a mano (solo sin filas con `matricula_id`): volver a las funciones de `20261209120000` y `20261209130000`, quitar el CHECK, la llave, el índice y la columna, y volver a crear el único «una por día».

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La columna, su llave, su índice y «exactamente un origen».
ALTER TABLE "recuperaciones_agendadas" ADD COLUMN "matricula_id" UUID;
ALTER TABLE "recuperaciones_agendadas" ALTER COLUMN "clase_recuperable_id" DROP NOT NULL;
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_un_origen" CHECK (num_nonnulls("matricula_id", "clase_recuperable_id") = 1);
ALTER TABLE "recuperaciones_agendadas" ADD CONSTRAINT "recuperaciones_agendadas_academia_id_matricula_id_alumno_fkey" FOREIGN KEY ("academia_id", "matricula_id", "alumno_id") REFERENCES "matriculas"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "recuperaciones_agendadas_academia_id_matricula_id_idx" ON "recuperaciones_agendadas"("academia_id", "matricula_id");

-- 3. Una `AGENDADA` por alumno, clase y fecha (una cancelada no cuenta); reemplaza «una por día».
DROP INDEX "recuperaciones_agendadas_una_por_dia_key";
CREATE UNIQUE INDEX "recuperaciones_agendadas_una_por_clase_y_fecha_key" ON "recuperaciones_agendadas"("academia_id", "alumno_id", "clase_id", "fecha") WHERE "estado" = 'AGENDADA';

-- 4. Coherencia de la agendada: las reglas de la 018b para una con habilitación; para una extra, la matrícula del mismo alumno, `VIGENTE` y con la fecha entre su inicio y su fin, la clase activa y de ese día. Si la
-- transacción no ve la matrícula (otra academia, otro alumno o inexistente) no juzga y responde la llave compuesta con 23503 (DT-38 de 017). El mensaje no lleva datos.
CREATE OR REPLACE FUNCTION public.recuperaciones_agendadas_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado_h public.estado_clase_recuperable;
  v_limite date;
  v_estado_m public.estado_matricula;
  v_inicio date;
  v_fin date;
  v_activo boolean;
  v_dia int;
  v_tipo public.tipo_asistencia;
  v_clase_asistencia uuid;
  v_matricula_asistencia uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'AGENDADA' OR NEW.asistencia_id IS NOT NULL THEN
      RAISE EXCEPTION 'Una recuperación agendada nace AGENDADA y sin asistencia' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    IF NEW.clase_recuperable_id IS NOT NULL THEN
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
    ELSIF NEW.matricula_id IS NOT NULL THEN
      SELECT m.estado, m.fecha_inicio, m.fecha_fin INTO v_estado_m, v_inicio, v_fin
        FROM public.matriculas m
       WHERE m.academia_id = NEW.academia_id AND m.id = NEW.matricula_id AND m.alumno_id = NEW.alumno_id;
      IF NOT FOUND THEN
        RETURN NEW;
      END IF;
      IF v_estado_m <> 'VIGENTE' THEN
        RAISE EXCEPTION 'La matrícula debe estar VIGENTE' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
      END IF;
      IF NEW.fecha < v_inicio OR NEW.fecha > v_fin THEN
        RAISE EXCEPTION 'La fecha debe estar entre el inicio y el fin de la matrícula' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
      END IF;
    ELSE
      -- Sin ningún origen responde el CHECK `recuperaciones_agendadas_un_origen`.
      RETURN NEW;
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
     OR NEW.matricula_id IS DISTINCT FROM OLD.matricula_id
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

  -- Sigue AGENDADA: la cancelación sigue vacía y `asistencia_id` solo pasa de nula a una asistencia `RECUPERACION` de la misma clase (en una extra, además con su matrícula).
  IF NEW.cancelada_por IS NOT NULL OR NEW.cancelada_en IS NOT NULL OR NEW.motivo_cancelacion IS NOT NULL THEN
    RAISE EXCEPTION 'Una recuperación agendada no tiene cancelación' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
  END IF;
  IF NEW.asistencia_id IS DISTINCT FROM OLD.asistencia_id THEN
    IF OLD.asistencia_id IS NOT NULL OR NEW.asistencia_id IS NULL THEN
      RAISE EXCEPTION 'La asistencia de una recuperación agendada se llena una sola vez' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
    SELECT s.tipo, s.clase_id, s.matricula_id INTO v_tipo, v_clase_asistencia, v_matricula_asistencia
      FROM public.asistencias s
     WHERE s.academia_id = NEW.academia_id AND s.id = NEW.asistencia_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF v_tipo <> 'RECUPERACION' OR v_clase_asistencia IS DISTINCT FROM NEW.clase_id
       OR (NEW.matricula_id IS NOT NULL AND v_matricula_asistencia IS DISTINCT FROM NEW.matricula_id) THEN
      RAISE EXCEPTION 'La asistencia debe ser una RECUPERACION de la misma clase' USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperaciones_agendadas_coherente';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.recuperaciones_agendadas_coherente() FROM PUBLIC;

-- 5. La asistencia `RECUPERACION` también vale con una extra: `AGENDADA` sin asistencia, de ese alumno, clase, fecha y matrícula, con la llegada dentro de la ventana de la clase ese día en Lima.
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
  -- La recuperación de un cierre vigente (017): su clase y su fecha, con la llegada dentro de su ventana.
  IF EXISTS (
    SELECT 1
      FROM public.recuperaciones_cierre r
      JOIN public.cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE r.academia_id = NEW.academia_id AND r.clase_id = NEW.clase_id AND r.fecha = NEW.fecha
       AND r.vigente AND z.estado = 'VIGENTE'
       AND NEW.llegada_en >= ((r.fecha + r.hora_inicio) AT TIME ZONE 'America/Lima')
       AND NEW.llegada_en < ((r.fecha + r.hora_fin) AT TIME ZONE 'America/Lima')
  ) THEN
    RETURN NEW;
  END IF;
  -- La recuperación agendada (018b): sin asistencia, de una habilitación vigente cuya matrícula de origen es la de la asistencia, con la llegada dentro de la ventana de la clase ese día.
  IF EXISTS (
    SELECT 1
      FROM public.recuperaciones_agendadas a
      JOIN public.clases_recuperables h ON h.academia_id = a.academia_id AND h.id = a.clase_recuperable_id
      JOIN public.clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = NEW.academia_id AND a.alumno_id = NEW.alumno_id AND a.clase_id = NEW.clase_id AND a.fecha = NEW.fecha
       AND a.estado = 'AGENDADA' AND a.asistencia_id IS NULL
       AND h.estado = 'VIGENTE' AND h.matricula_origen_id = NEW.matricula_id
       AND NEW.llegada_en >= ((a.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima')
       AND NEW.llegada_en < ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima')
  ) THEN
    RETURN NEW;
  END IF;
  -- La clase extra (045a): sin asistencia, con la matrícula de la asistencia y la llegada dentro de la ventana de la clase ese día.
  IF EXISTS (
    SELECT 1
      FROM public.recuperaciones_agendadas a
      JOIN public.clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = NEW.academia_id AND a.alumno_id = NEW.alumno_id AND a.clase_id = NEW.clase_id AND a.fecha = NEW.fecha
       AND a.estado = 'AGENDADA' AND a.asistencia_id IS NULL
       AND a.matricula_id = NEW.matricula_id
       AND NEW.llegada_en >= ((a.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima')
       AND NEW.llegada_en < ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima')
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La asistencia de recuperación necesita una recuperación vigente, una recuperación agendada o una clase extra de esa clase y fecha y la llegada dentro de su ventana' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_recuperacion_coherente';
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_recuperacion_coherente() FROM PUBLIC;
