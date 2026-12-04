-- Historia 017a · Días de cierre (HU-41, RN-09, RN-33, D-08, D-16, D-23; criterios 1 a 3). Una tabla del negocio y tres defensas en la base:
--   - `cierres`: una fecha de Lima y, o todo el día, o una franja de horas enteras entre las 08:00 y las 20:00 (DT-1). El estado se guarda en la fila (DT-2) y un trigger
--     limita las transiciones (`VIGENTE → ANULADO` y nada más). Un cierre no se borra ni se edita: se anula y se registra otro (DR-4).
--   - `cierres_sin_superposicion`: dos cierres vigentes de una misma academia y fecha no se cruzan.
--   - `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre`: ninguna asistencia ni falta de una clase grupal en una ocurrencia cerrada (DT-10). Las filas `PARTICULAR`
--     (sin `clase_id`) no se miran (DR-6).
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK que no dependen del reloj, la seguridad a nivel de fila activada y forzada (políticas de la forma que exige
-- la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los triggers, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar los triggers `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` con sus funciones, la tabla `cierres` (con sus funciones) y los dos tipos.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipos (sección 9.1 de los requerimientos, `DIA_CIERRE`).
CREATE TYPE "motivo_cierre" AS ENUM ('FERIADO', 'MANTENIMIENTO', 'OTRO');
CREATE TYPE "estado_cierre" AS ENUM ('VIGENTE', 'ANULADO');

-- 3. Cierres.
CREATE TABLE "cierres" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    -- La fecha y las horas son de Lima, sin zona (RNF-12): el intervalo cerrado es `fecha 00:00` a `fecha + 1 00:00` (todo el día) o `fecha + hora_inicio` a `fecha + hora_fin`.
    "fecha" DATE NOT NULL,
    "todo_el_dia" BOOLEAN NOT NULL,
    "hora_inicio" TIME(0),
    "hora_fin" TIME(0),
    "motivo" "motivo_cierre" NOT NULL,
    "detalle" TEXT,
    "estado" "estado_cierre" NOT NULL DEFAULT 'VIGENTE',
    "registrado_por" UUID NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL,
    "anulado_por" UUID,
    "anulado_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cierres_pkey" PRIMARY KEY ("id"),
    -- La llave compuesta de las tablas que apunten a un cierre (la 017b).
    CONSTRAINT "cierres_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- La clave del alta (doble clic o reintento): la API traduce el 23505 por este nombre.
    CONSTRAINT "cierres_academia_id_clave_idempotencia_key" UNIQUE ("academia_id", "clave_idempotencia"),
    -- `todo_el_dia` equivale a las dos horas nulas; una franja tiene horas en punto (minutos y segundos 0) y `08:00 ≤ hora_inicio < hora_fin ≤ 20:00` (RN-09). Con una hora nula,
    -- la rama de la franja da falso (`hora_inicio IS NOT NULL`), así que el CHECK no pasa por un `NULL`.
    CONSTRAINT "cierres_franja_valida" CHECK (
      ("todo_el_dia" AND "hora_inicio" IS NULL AND "hora_fin" IS NULL)
      OR (
        NOT "todo_el_dia" AND "hora_inicio" IS NOT NULL AND "hora_fin" IS NOT NULL
        AND date_part('minute', "hora_inicio") = 0 AND date_part('second', "hora_inicio") = 0
        AND date_part('minute', "hora_fin") = 0 AND date_part('second', "hora_fin") = 0
        AND "hora_inicio" >= TIME '08:00' AND "hora_inicio" < "hora_fin" AND "hora_fin" <= TIME '20:00'
      )
    ),
    -- Nulo o de 3 a 200 caracteres con uno visible; obligatorio con `OTRO`.
    CONSTRAINT "cierres_detalle_valido" CHECK (
      ("detalle" IS NULL OR (char_length("detalle") BETWEEN 3 AND 200 AND "detalle" ~ '[^[:space:]]'))
      AND ("motivo" <> 'OTRO' OR "detalle" IS NOT NULL)
    ),
    CONSTRAINT "cierres_fecha_valida" CHECK ("fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'),
    -- `ANULADO` equivale a las tres columnas de la anulación, con un motivo de 3 a 200 caracteres con uno visible y `anulado_en ≥ registrado_en`.
    CONSTRAINT "cierres_anulacion_coherente" CHECK (
      CASE "estado"
        WHEN 'VIGENTE' THEN "anulado_por" IS NULL AND "anulado_en" IS NULL AND "motivo_anulacion" IS NULL
        ELSE
          "anulado_por" IS NOT NULL AND "anulado_en" IS NOT NULL AND "motivo_anulacion" IS NOT NULL
          AND char_length("motivo_anulacion") BETWEEN 3 AND 200 AND "motivo_anulacion" ~ '[^[:space:]]'
          AND "anulado_en" >= "registrado_en"
      END
    )
);

-- Sin borrado en cascada: una academia no se borra, solo se suspende (DR-10 de 001). Llaves compuestas a `usuarios` (quién registró y quién anuló).
ALTER TABLE "cierres" ADD CONSTRAINT "cierres_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cierres" ADD CONSTRAINT "cierres_academia_id_registrado_por_fkey" FOREIGN KEY ("academia_id", "registrado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cierres" ADD CONSTRAINT "cierres_academia_id_anulado_por_fkey" FOREIGN KEY ("academia_id", "anulado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: la lista por fecha y la búsqueda de los cierres de un día (marcado, faltas y particulares).
CREATE INDEX "cierres_academia_id_fecha_idx" ON "cierres"("academia_id", "fecha");

-- 4. Trigger de transiciones (criterio 2): solo `VIGENTE → ANULADO`; un `ANULADO` no cambia nunca, tampoco con un UPDATE que no cambia nada ni para el dueño de las tablas; `fecha`,
-- `todo_el_dia`, las horas, `motivo`, `detalle`, `registrado_por` y `registrado_en` no cambian. BEFORE UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path
-- (criterio 124 de 001). El mensaje no lleva datos.
CREATE FUNCTION public.cierres_transiciones() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'Un cierre anulado no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_transiciones';
  END IF;
  IF NEW.estado <> 'ANULADO' THEN
    RAISE EXCEPTION 'Un cierre solo pasa de vigente a anulado' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_transiciones';
  END IF;
  IF NEW.fecha IS DISTINCT FROM OLD.fecha
     OR NEW.todo_el_dia IS DISTINCT FROM OLD.todo_el_dia
     OR NEW.hora_inicio IS DISTINCT FROM OLD.hora_inicio
     OR NEW.hora_fin IS DISTINCT FROM OLD.hora_fin
     OR NEW.motivo IS DISTINCT FROM OLD.motivo
     OR NEW.detalle IS DISTINCT FROM OLD.detalle
     OR NEW.registrado_por IS DISTINCT FROM OLD.registrado_por
     OR NEW.registrado_en IS DISTINCT FROM OLD.registrado_en THEN
    RAISE EXCEPTION 'Un cierre no cambia su fecha, su franja, su motivo ni su detalle' USING ERRCODE = 'check_violation', CONSTRAINT = 'cierres_transiciones';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.cierres_transiciones() FROM PUBLIC;

CREATE TRIGGER "cierres_transiciones" BEFORE UPDATE ON "cierres"
  FOR EACH ROW EXECUTE FUNCTION public.cierres_transiciones();

-- 5. Trigger de superposición (criterio 2): un cierre vigente nuevo no se cruza con otro vigente de la misma academia y fecha (todo el día con cualquier franja; 08:00–10:00 con
-- 09:00–11:00; no 08:00–10:00 con 10:00–12:00). Lee los cierres de `NEW.academia_id` bajo la RLS de la transacción: la política de INSERT (que corre después de los BEFORE) exige que
-- la fila sea de la academia del contexto, así que una fila de otra academia nunca se inserta y la de la propia ve todo lo de su academia (DT-10). La API ya serializa los registros con
-- el bloqueo consultivo de cierres (DT-4); esto es la defensa de la base. Un cierre que llega anulado no tiene efecto y no se compara.
CREATE FUNCTION public.cierres_sin_superposicion() RETURNS trigger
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
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.cierres_sin_superposicion() FROM PUBLIC;

CREATE TRIGGER "cierres_sin_superposicion" BEFORE INSERT ON "cierres"
  FOR EACH ROW EXECUTE FUNCTION public.cierres_sin_superposicion();

-- 6. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE: un cierre se anula,
-- no se borra.
ALTER TABLE "cierres" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cierres" FORCE ROW LEVEL SECURITY;
CREATE POLICY "cierres_leer" ON "cierres" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "cierres_crear" ON "cierres" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "cierres_editar" ON "cierres" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API (criterio 1): `SELECT` e `INSERT`, y `UPDATE` solo de `estado` y las columnas de la anulación; sin `DELETE`.
GRANT SELECT, INSERT ON "cierres" TO "aquagestion_app";
GRANT UPDATE ("estado", "anulado_por", "anulado_en", "motivo_anulacion", "actualizado_en") ON "cierres" TO "aquagestion_app";

-- 8. Defensa en `asistencias` e `inasistencias` (criterio 3, DT-10): una fila con `clase_id` cuya ocurrencia de `fecha` (las horas de la clase) se cruza con un cierre `VIGENTE` de
-- la misma academia responde 23514. Las filas `PARTICULAR` sin `clase_id` no se miran (DR-6). BEFORE INSERT, no diferidos: corren con el contexto que exige la política de la fila.
-- Si no ven la clase (no existe o es de otra academia), dejan pasar: responde la llave compuesta con 23503. SECURITY INVOKER; el mensaje no lleva datos.
CREATE FUNCTION public.asistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inicio time;
  v_fin time;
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

CREATE TRIGGER "asistencias_fuera_de_cierre" BEFORE INSERT ON "asistencias"
  FOR EACH ROW EXECUTE FUNCTION public.asistencias_fuera_de_cierre();

CREATE FUNCTION public.inasistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inicio time;
  v_fin time;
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

CREATE TRIGGER "inasistencias_fuera_de_cierre" BEFORE INSERT ON "inasistencias"
  FOR EACH ROW EXECUTE FUNCTION public.inasistencias_fuera_de_cierre();
