-- Historia 019 · Pagos a entrenadores (HU-39, RN-31, RN-35, D-23; criterios 1 a 3). El administrador deja constancia de cada pago en efectivo a un entrenador; si sale de la caja
-- abierta del día, crea su egreso `PAGO_ENTRENADOR` en la misma transacción. Una tabla del negocio y sus defensas en la base:
--   - `pagos_entrenadores`: el pago (entrenador, periodo, monto, fecha, concepto, origen `DESDE_CAJA` o `EXTERNO`, su movimiento de caja si salió de la caja) y su anulación.
--     Nace `CANCELADO` y puede pasar una vez a `ANULADO` con quién, cuándo y por qué; no se edita ni se borra.
--   - `pagos_entrenadores_coherente`: al insertar, `CANCELADO`, un entrenador con rol `ENTRENADOR` y, con `DESDE_CAJA`, un movimiento `EGRESO` `PAGO_ENTRENADOR` en efectivo, del mismo
--     monto, del mismo usuario y de una caja de la fecha de pago; al actualizar, solo `CANCELADO` → `ANULADO` con las columnas de la anulación y `actualizado_en`.
--   - `movimientos_caja_pago_entrenador_con_pago`: al confirmar la transacción, cada movimiento `PAGO_ENTRENADOR` tiene un pago que lo apunta.
--   - Las tres restricciones que dejaban pasar el concepto nuevo pasan a listas cerradas (DT-4), con su mismo nombre.
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK, la seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y los
-- privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los triggers, las políticas ni los privilegios: van a mano aquí.
-- Requiere la migración anterior (`PAGO_ENTRENADOR` en `concepto_movimiento_caja`).
-- Reversible a mano: quitar la tabla `pagos_entrenadores`, el trigger de `movimientos_caja` y las dos funciones, los dos tipos, y volver las tres restricciones a `<> 'EGRESO_MENOR'` y `= 'EGRESO_MENOR'`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipos (sección 9.1 de los requerimientos, `PAGO_ENTRENADOR`; DT-2).
CREATE TYPE "origen_pago_entrenador" AS ENUM ('DESDE_CAJA', 'EXTERNO');
CREATE TYPE "estado_pago_entrenador" AS ENUM ('CANCELADO', 'ANULADO');

-- 3. Las restricciones de la caja y de los pagos de alumnos, con el mismo nombre y listas cerradas (DT-4): con `<>`, el valor nuevo entraría como ingreso y como concepto de un cobro.
ALTER TABLE "movimientos_caja" DROP CONSTRAINT "movimientos_caja_ingreso_coherente",
  ADD CONSTRAINT "movimientos_caja_ingreso_coherente" CHECK (
    "tipo" <> 'INGRESO' OR (
      "concepto" IN ('INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR')
      AND "alumno_id" IS NOT NULL AND "pago_id" IS NOT NULL
      AND "descripcion" IS NULL AND "comprobante" IS NULL AND "clave_idempotencia" IS NULL
    )
  );
ALTER TABLE "movimientos_caja" DROP CONSTRAINT "movimientos_caja_egreso_coherente",
  ADD CONSTRAINT "movimientos_caja_egreso_coherente" CHECK (
    "tipo" <> 'EGRESO' OR (
      "concepto" IN ('EGRESO_MENOR', 'PAGO_ENTRENADOR') AND "metodo" = 'EFECTIVO'
      AND "descripcion" IS NOT NULL AND "clave_idempotencia" IS NOT NULL
      AND "alumno_id" IS NULL AND "pago_id" IS NULL
    )
  );
ALTER TABLE "pagos" DROP CONSTRAINT "pagos_concepto_de_ingreso",
  ADD CONSTRAINT "pagos_concepto_de_ingreso" CHECK ("concepto" IN ('INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR'));

-- 4. Pagos a entrenadores.
CREATE TABLE "pagos_entrenadores" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    -- El primer día del mes al que corresponde el pago (`AAAA-MM` en la API).
    "periodo" DATE NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    -- Una fecha de Lima, sin zona (RNF-12): la de la caja con `DESDE_CAJA`; la que indica el administrador con `EXTERNO`.
    "fecha_pago" DATE NOT NULL,
    "concepto" TEXT NOT NULL,
    "origen" "origen_pago_entrenador" NOT NULL,
    "movimiento_caja_id" UUID,
    "estado" "estado_pago_entrenador" NOT NULL DEFAULT 'CANCELADO',
    "registrado_por" UUID NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL,
    "anulado_por" UUID,
    "anulado_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_entrenadores_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pagos_entrenadores_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- La clave del pago (doble clic o reintento): la API traduce el 23505 por este nombre.
    CONSTRAINT "pagos_entrenadores_academia_id_clave_idempotencia_key" UNIQUE ("academia_id", "clave_idempotencia"),
    -- Un egreso de caja es de un solo pago. Los nulos (pagos externos) no chocan.
    CONSTRAINT "pagos_entrenadores_academia_id_movimiento_caja_id_key" UNIQUE ("academia_id", "movimiento_caja_id"),
    -- Mayor que 0, como mucho S/ 99 999.99, con dos decimales y no `NaN`.
    CONSTRAINT "pagos_entrenadores_monto_valido" CHECK ("monto" > 0 AND "monto" <= 99999.99 AND "monto" = round("monto", 2) AND "monto" <> 'NaN'),
    CONSTRAINT "pagos_entrenadores_periodo_valido" CHECK (
      "periodo" = date_trunc('month', "periodo")::date AND "periodo" BETWEEN DATE '2000-01-01' AND DATE '2100-12-01'
    ),
    -- Nunca posterior a la fecha de Lima del registro (RNF-12).
    CONSTRAINT "pagos_entrenadores_fecha_pago_valida" CHECK (
      "fecha_pago" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'
      AND "fecha_pago" <= ("registrado_en" AT TIME ZONE 'America/Lima')::date
    ),
    CONSTRAINT "pagos_entrenadores_concepto_valido" CHECK (
      char_length("concepto") BETWEEN 3 AND 200 AND "concepto" ~ '[^[:space:]]' AND "concepto" !~ '[\n\r]'
    ),
    -- `movimiento_caja_id` lleno si y solo si el pago salió de la caja; entonces la fecha de pago es la de Lima del registro (la de la caja de hoy).
    CONSTRAINT "pagos_entrenadores_origen_coherente" CHECK (
      ("origen" = 'DESDE_CAJA') = ("movimiento_caja_id" IS NOT NULL)
      AND ("origen" <> 'DESDE_CAJA' OR "fecha_pago" = ("registrado_en" AT TIME ZONE 'America/Lima')::date)
    ),
    -- `ANULADO` equivale a las tres columnas de la anulación, con un motivo de 3 a 200 caracteres con uno visible y `anulado_en ≥ registrado_en`.
    CONSTRAINT "pagos_entrenadores_anulacion_coherente" CHECK (
      ("estado" = 'CANCELADO' AND "anulado_por" IS NULL AND "anulado_en" IS NULL AND "motivo_anulacion" IS NULL)
      OR ("estado" = 'ANULADO' AND "anulado_por" IS NOT NULL AND "anulado_en" IS NOT NULL AND "anulado_en" >= "registrado_en"
          AND "motivo_anulacion" IS NOT NULL AND char_length("motivo_anulacion") BETWEEN 3 AND 200 AND "motivo_anulacion" ~ '[^[:space:]]')
    )
);

-- Sin borrado en cascada (DR-10 de 001). Llaves compuestas a los usuarios y al movimiento de caja de la misma academia.
ALTER TABLE "pagos_entrenadores" ADD CONSTRAINT "pagos_entrenadores_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos_entrenadores" ADD CONSTRAINT "pagos_entrenadores_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos_entrenadores" ADD CONSTRAINT "pagos_entrenadores_academia_id_registrado_por_fkey" FOREIGN KEY ("academia_id", "registrado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos_entrenadores" ADD CONSTRAINT "pagos_entrenadores_academia_id_anulado_por_fkey" FOREIGN KEY ("academia_id", "anulado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos_entrenadores" ADD CONSTRAINT "pagos_entrenadores_academia_id_movimiento_caja_id_fkey" FOREIGN KEY ("academia_id", "movimiento_caja_id") REFERENCES "movimientos_caja"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: los pagos de un entrenador por periodo.
CREATE INDEX "pagos_entrenadores_academia_id_entrenador_id_periodo_idx" ON "pagos_entrenadores"("academia_id", "entrenador_id", "periodo");

-- 5. Trigger de coherencia (criterio 3 a): BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001). Lee `usuarios`, `movimientos_caja`
-- y `cajas` de `NEW.academia_id` bajo la RLS de la transacción: si no ve la fila (otra academia o inexistente) no juzga y responde la llave compuesta con 23503 (DT-38 de 017).
-- Los mensajes no llevan datos.
CREATE FUNCTION public.pagos_entrenadores_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_rol public.rol_usuario;
  v_movimiento public.movimientos_caja%ROWTYPE;
  v_fecha_caja date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'CANCELADO' THEN
      RAISE EXCEPTION 'Un pago a un entrenador nace CANCELADO' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
    END IF;
    SELECT u.rol INTO v_rol
      FROM public.usuarios u
     WHERE u.academia_id = NEW.academia_id AND u.id = NEW.entrenador_id;
    IF FOUND AND v_rol <> 'ENTRENADOR' THEN
      RAISE EXCEPTION 'El pago es de un usuario con rol ENTRENADOR' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
    END IF;
    IF NEW.origen = 'DESDE_CAJA' AND NEW.movimiento_caja_id IS NOT NULL THEN
      SELECT m.* INTO v_movimiento
        FROM public.movimientos_caja m
       WHERE m.academia_id = NEW.academia_id AND m.id = NEW.movimiento_caja_id;
      IF FOUND THEN
        SELECT c.fecha INTO v_fecha_caja
          FROM public.cajas c
         WHERE c.academia_id = NEW.academia_id AND c.id = v_movimiento.caja_id;
        IF v_movimiento.tipo <> 'EGRESO'
           OR v_movimiento.concepto <> 'PAGO_ENTRENADOR'
           OR v_movimiento.metodo <> 'EFECTIVO'
           OR v_movimiento.monto <> NEW.monto
           OR v_movimiento.registrado_por <> NEW.registrado_por
           OR v_fecha_caja IS DISTINCT FROM NEW.fecha_pago THEN
          RAISE EXCEPTION 'El pago desde caja necesita un egreso PAGO_ENTRENADOR en efectivo, del mismo monto, del mismo usuario y de la caja de la fecha de pago' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
        END IF;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE. Un pago ANULADO no cambia nunca, ni `actualizado_en`.
  IF OLD.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'Un pago anulado no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
  END IF;
  -- Un CANCELADO solo pasa a ANULADO, y solo cambian las columnas de la anulación y `actualizado_en`.
  IF NEW.estado <> 'ANULADO' THEN
    RAISE EXCEPTION 'Un pago solo pasa de CANCELADO a ANULADO' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
  END IF;
  IF (to_jsonb(NEW) - 'estado' - 'anulado_por' - 'anulado_en' - 'motivo_anulacion' - 'actualizado_en')
     IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'anulado_por' - 'anulado_en' - 'motivo_anulacion' - 'actualizado_en') THEN
    RAISE EXCEPTION 'Un pago no se edita: solo se anula' USING ERRCODE = 'check_violation', CONSTRAINT = 'pagos_entrenadores_coherente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.pagos_entrenadores_coherente() FROM PUBLIC;

CREATE TRIGGER "pagos_entrenadores_coherente" BEFORE INSERT OR UPDATE ON "pagos_entrenadores"
  FOR EACH ROW EXECUTE FUNCTION public.pagos_entrenadores_coherente();

-- 6. Trigger de restricción diferido (criterio 3 b): al confirmar la transacción, cada movimiento `PAGO_ENTRENADOR` tiene un pago de su academia que lo apunta. Es diferido porque el egreso se inserta
-- antes que su pago, en la misma transacción (como `pagos_confirmado_con_movimiento` de la 007). Los movimientos no cambian ni se borran (`movimientos_caja_no_cambian`): basta con `INSERT`.
CREATE FUNCTION public.movimientos_caja_pago_entrenador_con_pago() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.concepto = 'PAGO_ENTRENADOR'
     AND NOT EXISTS (
       SELECT 1 FROM public.pagos_entrenadores p
        WHERE p.academia_id = NEW.academia_id AND p.movimiento_caja_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Un egreso PAGO_ENTRENADOR necesita su pago a un entrenador' USING ERRCODE = 'check_violation', CONSTRAINT = 'movimientos_caja_pago_entrenador_con_pago';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.movimientos_caja_pago_entrenador_con_pago() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER "movimientos_caja_pago_entrenador_con_pago" AFTER INSERT ON "movimientos_caja"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.movimientos_caja_pago_entrenador_con_pago();

-- 7. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "pagos_entrenadores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pagos_entrenadores" FORCE ROW LEVEL SECURITY;
CREATE POLICY "pagos_entrenadores_leer" ON "pagos_entrenadores" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "pagos_entrenadores_crear" ON "pagos_entrenadores" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "pagos_entrenadores_modificar" ON "pagos_entrenadores" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 8. Privilegios mínimos del rol de la API (criterio 2): `SELECT`, `INSERT` y `UPDATE` solo de `estado` y las columnas de la anulación; sin `DELETE`. El `UPDATE` también permite el `FOR UPDATE` de la anulación.
GRANT SELECT, INSERT ON "pagos_entrenadores" TO "aquagestion_app";
GRANT UPDATE ("estado", "anulado_por", "anulado_en", "motivo_anulacion", "actualizado_en") ON "pagos_entrenadores" TO "aquagestion_app";
