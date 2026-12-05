-- Historia 017b · Ronda 1 (A-1, D-33, DT-44, criterio 41): la asistencia a una recuperación de un día de cierre no cuenta para «una asistencia por día» (RN-16).
--   - `asistencias_un_dia_key` se vuelve a crear con el mismo nombre y las mismas columnas y el predicado `tipo NOT IN ('PARTICULAR', 'RECUPERACION')`: la clase normal sigue «una por día» frente a las demás
--     asistencias `NORMAL` y `FUERA_HORARIO` del día; ni las `PARTICULAR` ni las `RECUPERACION` la cuentan ni la bloquean.
--   - `asistencias_una_por_recuperacion_key`: cada recuperación (clase y fecha, DT-5) admite una sola asistencia por alumno.
--   - `asistencias_recuperacion_coherente` (BEFORE INSERT, por fila): una asistencia `RECUPERACION` es de una recuperación vigente de esa clase y fecha y llega dentro de su ventana en Lima; así el tipo no sirve para
--     saltarse «una por día». Se dispara después de `asistencias_fuera_de_cierre` (orden alfabético), que conserva su 23514 en una ventana cerrada.
-- El `DROP` y el `CREATE` del índice van en la misma migración (una transacción): nunca queda una ventana sin el índice. Hoy no hay dos asistencias de un alumno el mismo día fuera de las `PARTICULAR`, así que
-- los índices nuevos se crean sin conflictos. La función es `plpgsql`, SECURITY INVOKER, con `search_path` fijo y sin EXECUTE para PUBLIC (criterio 124 de 001).
-- Reversible a mano: quitar el trigger y su función, el índice `asistencias_una_por_recuperacion_key` y volver a crear `asistencias_un_dia_key` con `WHERE tipo <> 'PARTICULAR'`.

-- 1. «Una por día» sin las recuperaciones, en una sola transacción.
DROP INDEX "asistencias_un_dia_key";
CREATE UNIQUE INDEX "asistencias_un_dia_key" ON "asistencias"("academia_id", "alumno_id", "fecha") WHERE "tipo" NOT IN ('PARTICULAR', 'RECUPERACION');

-- 2. Una asistencia por alumno y recuperación (la recuperación se identifica por su clase y su fecha, DT-5).
CREATE UNIQUE INDEX "asistencias_una_por_recuperacion_key" ON "asistencias"("academia_id", "alumno_id", "clase_id", "fecha") WHERE "tipo" = 'RECUPERACION';

-- 3. Coherencia de la asistencia `RECUPERACION`. Las demás filas pasan sin juzgar (las juzgan el CHECK de la 016, las llaves o las políticas). Lee `clases` y `recuperaciones_cierre` de `NEW.academia_id` bajo
-- la RLS de la transacción: si no ve la clase (no existe o es de otra academia), no juzga y responde la llave compuesta con 23503 (DT-38).
CREATE FUNCTION public.asistencias_recuperacion_coherente() RETURNS trigger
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
  -- Una recuperación vigente (su cierre `VIGENTE`; la migración `recuperaciones_cierre_vigente` suma la columna `vigente`) de esa clase y fecha, con la llegada dentro de su ventana en Lima (`[inicio, fin)`), sin depender de la zona de la sesión.
  IF NOT EXISTS (
    SELECT 1
      FROM public.recuperaciones_cierre r
      JOIN public.cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE r.academia_id = NEW.academia_id AND r.clase_id = NEW.clase_id AND r.fecha = NEW.fecha
       AND z.estado = 'VIGENTE'
       AND NEW.llegada_en >= ((r.fecha + r.hora_inicio) AT TIME ZONE 'America/Lima')
       AND NEW.llegada_en < ((r.fecha + r.hora_fin) AT TIME ZONE 'America/Lima')
  ) THEN
    RAISE EXCEPTION 'La asistencia de recuperación necesita una recuperación vigente de esa clase y fecha y la llegada dentro de su ventana' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_recuperacion_coherente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_recuperacion_coherente() FROM PUBLIC;

CREATE TRIGGER "asistencias_recuperacion_coherente" BEFORE INSERT ON "asistencias"
  FOR EACH ROW EXECUTE FUNCTION public.asistencias_recuperacion_coherente();
