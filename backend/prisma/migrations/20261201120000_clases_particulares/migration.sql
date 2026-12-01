-- Historia 016a · Clases particulares: generar, autorizar y cobrar (HU-23, HU-24, RN-13, D-03, D-04, D-23; criterios 1 a 3). Una tabla del negocio y los cambios de `pagos`:
--   - `clases_particulares`: una persona, un entrenador, una fecha y hora de Lima, una duración y un precio de soles enteros. El estado se guarda en la fila (DT-1) y un
--     trigger limita las transiciones (CREADA → AUTORIZADA | CANCELADA, AUTORIZADA → PAGADA | CANCELADA, PAGADA → REALIZADA).
--   - `pagos.matricula_id` pasa a admitir nulos y `pagos.clase_particular_id` es la clase que se paga (DT-2): exactamente una de las dos. El concepto es `CLASE_PARTICULAR`
--     con la clase (DT-3), a lo sumo un pago abierto por clase, solo se paga una clase `AUTORIZADA` y por su precio (trigger `pagos_clase_particular_cobrable`, RN-13), y al
--     confirmar la transacción la clase y su pago concuerdan (trigger diferido `clases_particulares_pago_coherente`).
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK que no dependen del reloj, la seguridad a nivel de fila activada y forzada (políticas de la forma que
-- exige la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los triggers, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar los dos triggers `clases_particulares_pago_coherente` y el `pagos_clase_particular_cobrable`, los dos CHECK, el índice y la llave de `pagos`, la
-- columna `pagos.clase_particular_id`, volver `matricula_id` a NOT NULL (solo si no hay pagos de clases), y quitar la tabla `clases_particulares`, sus funciones y el tipo.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Estado de la clase particular (sección 8.8 de los requerimientos).
CREATE TYPE "estado_clase_particular" AS ENUM ('CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA');

-- 3. Clases particulares.
CREATE TABLE "clases_particulares" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    -- La fecha y la hora son de Lima, sin zona (RNF-12): el inicio es `fecha` a `hora_inicio` en America/Lima.
    "fecha" DATE NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "duracion_minutos" SMALLINT NOT NULL,
    -- Soles enteros con IGV incluido (D-03, DR-3).
    "precio" NUMERIC(10,2) NOT NULL,
    "estado" "estado_clase_particular" NOT NULL,
    "creado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "autorizada_por" UUID,
    "autorizada_en" TIMESTAMPTZ(3),
    "cancelada_por" UUID,
    "cancelada_en" TIMESTAMPTZ(3),
    "motivo_cancelacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clases_particulares_pkey" PRIMARY KEY ("id"),
    -- Las llaves compuestas de `pagos` (y, en la 016b, de `asistencias`) apuntan a (academia_id, id, alumno_id): una clase y su pago son de la misma persona.
    CONSTRAINT "clases_particulares_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "clases_particulares_academia_id_id_alumno_id_key" UNIQUE ("academia_id", "id", "alumno_id"),
    -- La clave del alta (doble clic o reintento): la API traduce el 23505 por este nombre.
    CONSTRAINT "clases_particulares_academia_id_clave_idempotencia_key" UNIQUE ("academia_id", "clave_idempotencia"),
    -- Soles enteros de 1 a 99999 (criterio 1). En `numeric`, `NaN` es mayor que todo número: `BETWEEN` ya lo rechaza, pero se dice aparte.
    CONSTRAINT "clases_particulares_precio_valido" CHECK (
      "precio" <> 'NaN' AND "precio" = trunc("precio") AND "precio" BETWEEN 1 AND 99999
    ),
    -- De 30 a 120 minutos en pasos de 15 (DR-4).
    CONSTRAINT "clases_particulares_duracion_valida" CHECK ("duracion_minutos" BETWEEN 30 AND 120 AND "duracion_minutos" % 15 = 0),
    -- Segundos 0, minutos múltiplo de 15, desde las 08:00 y hasta las 20:00 (RN-09). `hora_inicio + intervalo` da la vuelta a medianoche en `time`: por eso también se pide
    -- `hora_inicio < 20:00` (con 08:00 a 19:30 y 120 minutos como máximo, no hay vuelta).
    CONSTRAINT "clases_particulares_horario_valido" CHECK (
      date_part('second', "hora_inicio") = 0
      AND (date_part('minute', "hora_inicio")::int) % 15 = 0
      AND "hora_inicio" >= TIME '08:00'
      AND "hora_inicio" < TIME '20:00'
      AND "hora_inicio" + make_interval(mins => "duracion_minutos"::int) <= TIME '20:00'
    ),
    CONSTRAINT "clases_particulares_fecha_valida" CHECK ("fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'),
    -- La coherencia del estado con la autorización y la cancelación (criterio 1). Una cancelada conserva la autorización que ya tenía (las dos columnas, o ninguna); el motivo
    -- es de 3 a 200 caracteres con uno visible.
    CONSTRAINT "clases_particulares_estado_coherente" CHECK (
      ("autorizada_por" IS NULL) = ("autorizada_en" IS NULL)
      AND ("autorizada_en" IS NULL OR "autorizada_en" >= "creado_en")
      AND CASE "estado"
        WHEN 'CREADA' THEN
          "autorizada_por" IS NULL AND "cancelada_por" IS NULL AND "cancelada_en" IS NULL AND "motivo_cancelacion" IS NULL
        WHEN 'CANCELADA' THEN
          "cancelada_por" IS NOT NULL AND "cancelada_en" IS NOT NULL AND "cancelada_en" >= "creado_en"
          AND "motivo_cancelacion" IS NOT NULL AND char_length("motivo_cancelacion") BETWEEN 3 AND 200 AND "motivo_cancelacion" ~ '[^[:space:]]'
        ELSE
          "autorizada_por" IS NOT NULL AND "cancelada_por" IS NULL AND "cancelada_en" IS NULL AND "motivo_cancelacion" IS NULL
      END
    )
);

-- Sin borrado en cascada: una academia no se borra, solo se suspende (DR-10 de 001). Llaves compuestas a `alumnos` y `usuarios` (el entrenador y quién la creó, autorizó y
-- canceló).
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_creado_por_fkey" FOREIGN KEY ("academia_id", "creado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_autorizada_por_fkey" FOREIGN KEY ("academia_id", "autorizada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "clases_particulares" ADD CONSTRAINT "clases_particulares_academia_id_cancelada_por_fkey" FOREIGN KEY ("academia_id", "cancelada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índices de lectura: la lista por fecha y hora, y el choque del entrenador por fecha.
CREATE INDEX "clases_particulares_academia_id_fecha_hora_inicio_idx" ON "clases_particulares"("academia_id", "fecha", "hora_inicio");
CREATE INDEX "clases_particulares_academia_id_entrenador_id_fecha_idx" ON "clases_particulares"("academia_id", "entrenador_id", "fecha");

-- 4. Trigger de transiciones (criterio 2): solo `CREADA → AUTORIZADA | CANCELADA`, `AUTORIZADA → PAGADA | CANCELADA` y `PAGADA → REALIZADA`, además de quedarse en el mismo
-- estado (el horario y el entrenador cambian al reprogramar); una fila `REALIZADA` o `CANCELADA` no cambia nunca, tampoco con un UPDATE que no cambia nada ni para el dueño
-- de las tablas; la persona y el precio solo cambian si la clase estaba `CREADA`, y quién autorizó y cuándo no cambian una vez escritos. BEFORE UPDATE, por fila, SECURITY
-- INVOKER y sin más valores propios que search_path (criterio 124 de 001). El mensaje no lleva datos.
CREATE FUNCTION public.clases_particulares_transiciones() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.estado IN ('REALIZADA', 'CANCELADA') THEN
    RAISE EXCEPTION 'Una clase particular realizada o cancelada no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_transiciones';
  END IF;
  IF NEW.estado <> OLD.estado AND NOT (
       (OLD.estado = 'CREADA' AND NEW.estado IN ('AUTORIZADA', 'CANCELADA'))
    OR (OLD.estado = 'AUTORIZADA' AND NEW.estado IN ('PAGADA', 'CANCELADA'))
    OR (OLD.estado = 'PAGADA' AND NEW.estado = 'REALIZADA')
  ) THEN
    RAISE EXCEPTION 'Esa transición de estado de la clase particular no es válida' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_transiciones';
  END IF;
  IF OLD.estado <> 'CREADA' AND (NEW.alumno_id <> OLD.alumno_id OR NEW.precio <> OLD.precio) THEN
    RAISE EXCEPTION 'La persona y el precio de una clase particular autorizada no cambian' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_transiciones';
  END IF;
  IF (OLD.autorizada_por IS NOT NULL AND NEW.autorizada_por IS DISTINCT FROM OLD.autorizada_por)
     OR (OLD.autorizada_en IS NOT NULL AND NEW.autorizada_en IS DISTINCT FROM OLD.autorizada_en) THEN
    RAISE EXCEPTION 'La autorización de una clase particular no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'clases_particulares_transiciones';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.clases_particulares_transiciones() FROM PUBLIC;

CREATE TRIGGER "clases_particulares_transiciones" BEFORE UPDATE ON "clases_particulares"
  FOR EACH ROW EXECUTE FUNCTION public.clases_particulares_transiciones();

-- 5. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE: una clase se
-- cancela, no se borra.
ALTER TABLE "clases_particulares" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clases_particulares" FORCE ROW LEVEL SECURITY;
CREATE POLICY "clases_particulares_leer" ON "clases_particulares" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "clases_particulares_crear" ON "clases_particulares" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "clases_particulares_editar" ON "clases_particulares" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 6. Privilegios mínimos del rol de la API (criterio 1): `SELECT` e `INSERT` y `UPDATE` solo de lo que cambia (nunca la academia, quién la creó, cuándo ni la clave de
-- idempotencia); sin `DELETE`. Los privilegios de `pagos` no cambian.
GRANT SELECT, INSERT ON "clases_particulares" TO "aquagestion_app";
GRANT UPDATE ("alumno_id", "entrenador_id", "fecha", "hora_inicio", "duracion_minutos", "precio", "estado", "autorizada_por", "autorizada_en", "cancelada_por", "cancelada_en", "motivo_cancelacion", "actualizado_en")
  ON "clases_particulares" TO "aquagestion_app";

-- 7. Los pagos de una clase particular (criterio 3). Un pago es de una matrícula o de una clase, nunca de las dos ni de ninguna. Los pagos de matrícula existentes no cambian.
ALTER TABLE "pagos" ALTER COLUMN "matricula_id" DROP NOT NULL;
ALTER TABLE "pagos" ADD COLUMN "clase_particular_id" UUID;
-- La clase es de la misma academia y de la misma persona del pago. Con `clase_particular_id` nulo (un pago de matrícula) la llave no se comprueba.
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_academia_id_clase_particular_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "clase_particular_id", "alumno_id")
  REFERENCES "clases_particulares"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_de_matricula_o_clase_particular" CHECK (num_nonnulls("matricula_id", "clase_particular_id") = 1);
-- Con la clase, el concepto es `CLASE_PARTICULAR`; en un solo sentido (DT-3): una prueba protegida de la 007 inserta un pago de matrícula con ese concepto como control.
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_clase_particular_concepto" CHECK ("clase_particular_id" IS NULL OR "concepto" = 'CLASE_PARTICULAR');
-- A lo sumo un pago abierto (pendiente o confirmado) por clase; uno rechazado no cuenta. `pagos_un_abierto_por_matricula` no cambia: con `matricula_id` nula no compara.
CREATE UNIQUE INDEX "pagos_un_abierto_por_clase_particular" ON "pagos"("academia_id", "clase_particular_id")
  WHERE "estado" IN ('PENDIENTE_VERIFICACION', 'CONFIRMADO') AND "clase_particular_id" IS NOT NULL;
-- Los pagos de una clase (el último pago, el bloqueo de sus filas y el cobro).
CREATE INDEX "pagos_academia_id_clase_particular_id_idx" ON "pagos"("academia_id", "clase_particular_id") WHERE "clase_particular_id" IS NOT NULL;

-- 8. `pagos_clase_particular_cobrable` (criterio 3, RN-13): antes de insertar un pago con `clase_particular_id`, lee la clase con `FOR SHARE` bajo la RLS de la transacción y
-- rechaza con 23514 si no está `AUTORIZADA` o si el monto no es su precio. Si la clase no se ve (es de otra academia o no existe), deja pasar: responde la llave compuesta
-- con 23503. La API ya tiene la clase con `FOR UPDATE`, así que el `FOR SHARE` no espera. SECURITY INVOKER; el mensaje no lleva datos.
CREATE FUNCTION public.pagos_clase_particular_cobrable() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado public.estado_clase_particular;
  v_precio numeric;
BEGIN
  IF NEW.clase_particular_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.estado, c.precio INTO v_estado, v_precio
    FROM public.clases_particulares c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.clase_particular_id
     FOR SHARE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF v_estado <> 'AUTORIZADA' OR NEW.monto <> v_precio THEN
    RAISE EXCEPTION 'Solo se paga una clase particular autorizada, por su precio' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_clase_particular_cobrable';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.pagos_clase_particular_cobrable() FROM PUBLIC;

CREATE TRIGGER "pagos_clase_particular_cobrable" BEFORE INSERT ON "pagos"
  FOR EACH ROW EXECUTE FUNCTION public.pagos_clase_particular_cobrable();

-- 9. `clases_particulares_pago_coherente` (criterio 3): trigger de restricción diferido, el mismo nombre y la misma función en `clases_particulares` y en `pagos` (solo las
-- filas con `clase_particular_id`). Al confirmar la transacción revisa la clase con su estado actual (no el del evento): una `PAGADA` o `REALIZADA` tiene exactamente un pago
-- `CONFIRMADO`; una `AUTORIZADA` no tiene ninguno; una `CREADA` o `CANCELADA` no tiene un pago abierto. Cierra por defecto, como `pagos_confirmado_con_movimiento`. Lee bajo la
-- RLS de la transacción (la clase y sus pagos son de la misma academia por la llave compuesta); una clase que no se ve la rechaza la llave. SECURITY INVOKER; el mensaje no
-- lleva datos.
CREATE FUNCTION public.clases_particulares_pago_coherente() RETURNS trigger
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
    RETURN NULL;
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

CREATE CONSTRAINT TRIGGER "clases_particulares_pago_coherente" AFTER INSERT OR UPDATE ON "clases_particulares"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clases_particulares_pago_coherente();
CREATE CONSTRAINT TRIGGER "clases_particulares_pago_coherente" AFTER INSERT OR UPDATE ON "pagos"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."clase_particular_id" IS NOT NULL) EXECUTE FUNCTION public.clases_particulares_pago_coherente();
