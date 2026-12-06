-- Historia 018b · La asistencia de una recuperación agendada, en la base (HU-36, RN-16, D-07, D-33; criterio 20). Nueva versión de `asistencias_recuperacion_coherente` (mismo trigger, mismo nombre de
-- restricción): una asistencia `RECUPERACION` de una clase que la transacción ve se acepta si cumple la regla de la 017 (recuperación de cierre vigente de esa clase y fecha, llegada en su ventana) **o** si existe una
-- agendada `AGENDADA` sin asistencia de ese alumno, esa clase y esa fecha, con su habilitación `VIGENTE`, `NEW.matricula_id` igual a la matrícula de origen de la habilitación (DT-6) y `llegada_en` en
-- `[fecha + hora_inicio, fecha + hora_fin)` de la clase en Lima (sin depender de la zona de la sesión). Si no, 23514 `asistencias_recuperacion_coherente`. No cambia ninguna columna ni ningún único de `asistencias`
-- ni de `inasistencias` (DT-4 y DT-6): `asistencias_un_dia_key`, `asistencias_una_por_recuperacion_key` y `asistencias_fuera_de_cierre` siguen igual.
-- Reversible a mano: volver a la versión de `20261207130000_recuperaciones_cierre_vigente`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. `asistencias_recuperacion_coherente` (criterio 20). Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC.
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
  RAISE EXCEPTION 'La asistencia de recuperación necesita una recuperación vigente o una recuperación agendada de esa clase y fecha y la llegada dentro de su ventana' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_recuperacion_coherente';
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_recuperacion_coherente() FROM PUBLIC;
