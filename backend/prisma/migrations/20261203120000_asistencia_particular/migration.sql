-- Historia 016b · Asistencia de la sesión de una clase particular (D-07, RN-16, 4.4; criterio 29). Cambios a `asistencias` (la tabla de la 009):
--   - `matricula_id` y `clase_id` admiten nulos: una clase particular no tiene matrícula ni clase grupal (DT-14).
--   - `clase_particular_id` es la clase que se dio, con la llave compuesta (academia_id, clase_particular_id, alumno_id) → `clases_particulares (academia_id, id, alumno_id)`:
--     la asistencia es de la misma academia y de la misma persona de la clase.
--   - `asistencias_particular_coherente`: sin `clase_particular_id`, matrícula y clase grupal obligatorias (como hasta hoy: también las filas `PARTICULAR` con matrícula y clase que
--     usan las pruebas de la 009 siguen valiendo); con él, tipo `PARTICULAR` y sin matrícula ni clase grupal.
--   - `asistencias_una_por_clase_particular_key`: una sola asistencia por clase. No toca `asistencias_un_dia_key` (RN-16: la `PARTICULAR` no cuenta para «una por día»).
--   - `clases_particulares_asistencia_coherente`: trigger de restricción diferido, el mismo nombre y la misma función en `clases_particulares` y en `asistencias`. Al confirmar la
--     transacción, una clase `REALIZADA` tiene exactamente una asistencia y una clase que no está `REALIZADA` no tiene ninguna.
-- Los privilegios del rol de la API sobre `asistencias` no cambian (`SELECT` e `INSERT` de la tabla: una asistencia no se cambia ni se borra) y la política de RLS ya cubre la
-- columna nueva. Sin migración de datos. Prisma no conoce el `CHECK`, el índice parcial ni el trigger: van a mano aquí.
-- Reversible a mano: quitar los dos triggers `clases_particulares_asistencia_coherente` y su función, el índice, el `CHECK`, la llave y la columna `clase_particular_id`, y volver
-- `matricula_id` y `clase_id` a NOT NULL (solo si no hay asistencias de clases particulares).

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Columnas nulas y la clase particular, con su llave compuesta (criterio 12 de 001: nada apunta a una fila de otra academia ni de otra persona). Sin cascada.
ALTER TABLE "asistencias" ALTER COLUMN "matricula_id" DROP NOT NULL;
ALTER TABLE "asistencias" ALTER COLUMN "clase_id" DROP NOT NULL;
ALTER TABLE "asistencias" ADD COLUMN "clase_particular_id" UUID;
ALTER TABLE "asistencias" ADD CONSTRAINT "asistencias_academia_id_clase_particular_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "clase_particular_id", "alumno_id")
  REFERENCES "clases_particulares"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. `asistencias_particular_coherente` (vale también para el dueño de las tablas): o una asistencia de la clase grupal de una matrícula (como hasta hoy), o la de una clase
-- particular (tipo `PARTICULAR`, sin matrícula ni clase grupal).
ALTER TABLE "asistencias" ADD CONSTRAINT "asistencias_particular_coherente" CHECK (
  ("clase_particular_id" IS NULL AND "matricula_id" IS NOT NULL AND "clase_id" IS NOT NULL)
  OR ("clase_particular_id" IS NOT NULL AND "tipo" = 'PARTICULAR' AND "matricula_id" IS NULL AND "clase_id" IS NULL)
);

-- 4. Una sola asistencia por clase particular. La API traduce el 23505 por este nombre (`ASISTENCIA_YA_REGISTRADA`).
CREATE UNIQUE INDEX "asistencias_una_por_clase_particular_key" ON "asistencias"("academia_id", "clase_particular_id") WHERE "clase_particular_id" IS NOT NULL;

-- 5. `clases_particulares_asistencia_coherente` (criterio 29): trigger de restricción diferido, el mismo nombre y la misma función en `clases_particulares` y en `asistencias` (solo
-- las filas con `clase_particular_id`; las filas `PARTICULAR` con matrícula y clase de la 009 no las juzga). Al confirmar revisa la clase con su estado actual (no el del evento):
-- una `REALIZADA` tiene exactamente una asistencia; cualquier otra no tiene ninguna. Cierra por defecto, como `clases_particulares_pago_coherente`. Lee bajo la RLS de la
-- transacción (la clase y su asistencia son de la misma academia por la llave compuesta); una clase que no se ve la rechaza la llave. SECURITY INVOKER, `search_path` fijo y sin
-- `EXECUTE` para PUBLIC; el mensaje no lleva datos.
CREATE FUNCTION public.clases_particulares_asistencia_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_clase uuid;
  v_estado public.estado_clase_particular;
  v_asistencias integer;
  v_concuerda boolean;
BEGIN
  IF TG_TABLE_NAME = 'asistencias' THEN
    IF NEW.clase_particular_id IS NULL THEN
      RETURN NULL;
    END IF;
    v_clase := NEW.clase_particular_id;
  ELSE
    v_clase := NEW.id;
  END IF;
  SELECT c.estado INTO v_estado
    FROM public.clases_particulares c
   WHERE c.academia_id = NEW.academia_id AND c.id = v_clase;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT count(*) INTO v_asistencias
    FROM public.asistencias a
   WHERE a.academia_id = NEW.academia_id AND a.clase_particular_id = v_clase;
  v_concuerda := CASE v_estado
    WHEN 'REALIZADA' THEN v_asistencias = 1
    ELSE v_asistencias = 0
  END;
  IF v_concuerda THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'La clase particular y su asistencia no coinciden' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_asistencia_coherente';
END
$$;
REVOKE ALL ON FUNCTION public.clases_particulares_asistencia_coherente() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER "clases_particulares_asistencia_coherente" AFTER INSERT OR UPDATE ON "clases_particulares"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clases_particulares_asistencia_coherente();
CREATE CONSTRAINT TRIGGER "clases_particulares_asistencia_coherente" AFTER INSERT OR UPDATE ON "asistencias"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."clase_particular_id" IS NOT NULL) EXECUTE FUNCTION public.clases_particulares_asistencia_coherente();
