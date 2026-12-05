-- Historia 017b · Corrección de `recuperaciones_cierre_coherente` (criterio 133, aislamiento entre academias): el trigger BEFORE de la migración anterior rechazaba con 23514 la fila de otra academia antes de que la política de
-- INSERT (`WITH CHECK`) pudiera rechazarla con 42501, que es el rechazo que debe ver quien intenta escribir en otra academia (como el resto de las tablas con `academia_id`). Ahora una fila que no es de la academia del
-- contexto no se juzga aquí: la política la rechaza y nunca se escribe. Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC. Reversible a mano: volver a la versión de `20261206120000_recuperaciones_cierre`.

CREATE OR REPLACE FUNCTION public.recuperaciones_cierre_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_fecha_cierre date;
  v_dia_clase int;
BEGIN
  IF NEW.academia_id IS DISTINCT FROM public.app_academia_actual() THEN
    RETURN NEW;
  END IF;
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
