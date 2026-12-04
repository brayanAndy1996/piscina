-- Historia 016b · Ronda adversarial 1, falla F-1 (DT-59): los triggers diferidos `clases_particulares_pago_coherente` (016a) y `clases_particulares_asistencia_coherente` (016b)
-- no pueden depender de lo que la RLS deja ver al COMMIT.
-- Problema: son SECURITY INVOKER, leen la clase bajo la RLS y, si no la veían (`IF NOT FOUND THEN RETURN NULL`), la aceptaban. Como un trigger diferido corre al COMMIT con el
-- `app.academia_id` vigente en ese momento, el rol de la API podía cambiar o vaciar el contexto antes del COMMIT (`set_config('app.academia_id', ..., true)`) y saltarse la
-- comprobación (una clase REALIZADA sin asistencia, una PAGADA con asistencia, una PAGADA sin pago confirmado).
-- Arreglo: la clase del evento siempre existe (la llave compuesta lo garantiza y las clases no se borran), así que no verla al COMMIT solo puede significar que el contexto ya
-- no es el de su academia: se rechaza con el mismo error de siempre (23514, mismo mensaje y mismo nombre de restricción) en lugar de aceptarla. Los conteos de pagos y de
-- asistencias que siguen corren con el mismo contexto con el que se vio la clase (la misma academia, `academia_id = NEW.academia_id`). No cambian el mensaje, el código, la firma,
-- SECURITY INVOKER, `search_path` ni los privilegios (sin EXECUTE para PUBLIC); los triggers siguen apuntando a las mismas funciones. Sin cambios de tablas: Prisma no se entera.
-- Reversible a mano: volver a crear las dos funciones con `IF NOT FOUND THEN RETURN NULL`, tal como están en las migraciones 20261201120000 y 20261203120000.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Pago coherente con el estado de la clase (016a, criterio 3).
CREATE OR REPLACE FUNCTION public.clases_particulares_pago_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_clase uuid;
  v_estado public.estado_clase_particular;
  v_confirmados integer;
  v_abiertos integer;
  v_concuerda boolean;
BEGIN
  IF TG_TABLE_NAME = 'pagos' THEN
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
    -- Cierra por defecto: la clase existe, y no verla es que el contexto de la academia ya no es el de la fila.
    RAISE EXCEPTION 'El estado de la clase particular y su pago no concuerdan' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_pago_coherente';
  END IF;
  SELECT count(*) FILTER (WHERE p.estado = 'CONFIRMADO'),
         count(*) FILTER (WHERE p.estado IN ('PENDIENTE_VERIFICACION', 'CONFIRMADO'))
    INTO v_confirmados, v_abiertos
    FROM public.pagos p
   WHERE p.academia_id = NEW.academia_id AND p.clase_particular_id = v_clase;
  v_concuerda := CASE v_estado
    WHEN 'PAGADA' THEN v_confirmados = 1
    WHEN 'REALIZADA' THEN v_confirmados = 1
    WHEN 'AUTORIZADA' THEN v_confirmados = 0
    ELSE v_abiertos = 0
  END;
  IF v_concuerda THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'El estado de la clase particular y su pago no concuerdan' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_pago_coherente';
END
$$;
REVOKE ALL ON FUNCTION public.clases_particulares_pago_coherente() FROM PUBLIC;

-- 3. Asistencia coherente con el estado de la clase (016b, criterio 29).
CREATE OR REPLACE FUNCTION public.clases_particulares_asistencia_coherente() RETURNS trigger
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
    -- Cierra por defecto: la clase existe, y no verla es que el contexto de la academia ya no es el de la fila.
    RAISE EXCEPTION 'La clase particular y su asistencia no coinciden' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_asistencia_coherente';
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
