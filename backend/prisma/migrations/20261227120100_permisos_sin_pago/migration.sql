-- Historia 043b · Asistencia sin pago (D-43 punto 19 y P9; D-23; criterio 22):
--   - `permisos_sin_pago`: cuántas clases puede asistir un alumno sin pagar en un mes, como mucho uno por alumno y mes;
--   - `asistencias_sin_pago`: el detalle de cada asistencia `SIN_PAGO` (su permiso, el aviso a los padres y el descuento del mes si después se paga). El aviso y el descuento se escriben una sola vez;
--   - `asistencias_particular_coherente` suma la forma `SIN_PAGO`: alumno, nivel y hora, sin matrícula ni clase particular.
-- Al confirmar la transacción, toda asistencia `SIN_PAGO` tiene su fila de detalle y al revés (triggers diferidos). Llaves compuestas (academia_id, …), seguridad a nivel de fila activada y forzada y privilegios
-- mínimos del rol de la API. Prisma no conoce los CHECK, los índices parciales, los triggers, las políticas ni los privilegios: van a mano aquí. No convierte datos.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Las tablas.
CREATE TABLE "permisos_sin_pago" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "tope" SMALLINT NOT NULL,
    "usadas" SMALLINT NOT NULL DEFAULT 0,
    "concedido_por" UUID NOT NULL,
    "concedido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_por" UUID,
    "retirado_en" TIMESTAMPTZ(3),
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permisos_sin_pago_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "permisos_sin_pago_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "permisos_sin_pago_academia_id_id_alumno_id_key" UNIQUE ("academia_id", "id", "alumno_id"),
    -- Uno por alumno y mes.
    CONSTRAINT "permisos_sin_pago_academia_id_alumno_id_anio_mes_key" UNIQUE ("academia_id", "alumno_id", "anio", "mes"),
    CONSTRAINT "permisos_sin_pago_mes_valido" CHECK ("mes" BETWEEN 1 AND 12),
    CONSTRAINT "permisos_sin_pago_tope_valido" CHECK ("tope" BETWEEN 1 AND 31),
    CONSTRAINT "permisos_sin_pago_usadas_validas" CHECK ("usadas" BETWEEN 0 AND "tope"),
    CONSTRAINT "permisos_sin_pago_retiro_completo" CHECK (("retirado_en" IS NULL) = ("retirado_por" IS NULL))
);

CREATE TABLE "asistencias_sin_pago" (
    "academia_id" UUID NOT NULL,
    "asistencia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "permiso_id" UUID NOT NULL,
    "avisado_por" UUID,
    "avisado_en" TIMESTAMPTZ(3),
    "matricula_id" UUID,
    "descontada_en" TIMESTAMPTZ(3),

    CONSTRAINT "asistencias_sin_pago_pkey" PRIMARY KEY ("academia_id", "asistencia_id"),
    CONSTRAINT "asistencias_sin_pago_aviso_completo" CHECK (("avisado_en" IS NULL) = ("avisado_por" IS NULL)),
    CONSTRAINT "asistencias_sin_pago_descuento_completo" CHECK (("descontada_en" IS NULL) = ("matricula_id" IS NULL))
);

ALTER TABLE "permisos_sin_pago" ADD CONSTRAINT "permisos_sin_pago_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "permisos_sin_pago" ADD CONSTRAINT "permisos_sin_pago_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "permisos_sin_pago" ADD CONSTRAINT "permisos_sin_pago_academia_id_concedido_por_fkey" FOREIGN KEY ("academia_id", "concedido_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `retirado_por`, `avisado_por` o `matricula_id` nulos la llave no se comprueba (MATCH SIMPLE).
ALTER TABLE "permisos_sin_pago" ADD CONSTRAINT "permisos_sin_pago_academia_id_retirado_por_fkey" FOREIGN KEY ("academia_id", "retirado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "asistencias_sin_pago" ADD CONSTRAINT "asistencias_sin_pago_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_sin_pago" ADD CONSTRAINT "asistencias_sin_pago_academia_id_asistencia_id_fkey" FOREIGN KEY ("academia_id", "asistencia_id") REFERENCES "asistencias"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_sin_pago" ADD CONSTRAINT "asistencias_sin_pago_academia_id_permiso_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "permiso_id", "alumno_id") REFERENCES "permisos_sin_pago"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_sin_pago" ADD CONSTRAINT "asistencias_sin_pago_academia_id_matricula_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "matricula_id", "alumno_id") REFERENCES "matriculas"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_sin_pago" ADD CONSTRAINT "asistencias_sin_pago_academia_id_avisado_por_fkey" FOREIGN KEY ("academia_id", "avisado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Las sin descontar de un alumno (las que faltan avisar y las que descuenta un pago) y, de ahí, la lista de pendientes.
CREATE INDEX "asistencias_sin_pago_sin_descontar_idx" ON "asistencias_sin_pago"("academia_id", "alumno_id") WHERE "descontada_en" IS NULL;

-- 3. El aviso y el descuento se escriben una sola vez, también para el dueño de la tabla (`UPDATE OF`: aunque se vuelva a escribir el mismo valor).
CREATE FUNCTION public.asistencias_sin_pago_una_vez() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'El aviso y el descuento de una asistencia sin pago se escriben una sola vez' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_sin_pago_una_vez';
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_sin_pago_una_vez() FROM PUBLIC;

CREATE TRIGGER "asistencias_sin_pago_aviso_una_vez" BEFORE UPDATE OF "avisado_por", "avisado_en" ON "asistencias_sin_pago"
  FOR EACH ROW WHEN (OLD."avisado_en" IS NOT NULL) EXECUTE FUNCTION public.asistencias_sin_pago_una_vez();
CREATE TRIGGER "asistencias_sin_pago_descuento_una_vez" BEFORE UPDATE OF "matricula_id", "descontada_en" ON "asistencias_sin_pago"
  FOR EACH ROW WHEN (OLD."descontada_en" IS NOT NULL) EXECUTE FUNCTION public.asistencias_sin_pago_una_vez();

-- 4. El descuento va a una matrícula del mismo alumno y del mes de la asistencia. Cierra por defecto: si no ve la matrícula o la asistencia, no descuenta.
CREATE FUNCTION public.asistencias_sin_pago_del_mes() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM public.asistencias a
      JOIN public.matriculas m
        ON m.academia_id = a.academia_id AND m.alumno_id = a.alumno_id AND m.anio = EXTRACT(YEAR FROM a.fecha)::int AND m.mes = EXTRACT(MONTH FROM a.fecha)::int
     WHERE a.academia_id = NEW.academia_id AND a.id = NEW.asistencia_id AND m.id = NEW.matricula_id AND m.alumno_id = NEW.alumno_id
  ) THEN
    RAISE EXCEPTION 'El descuento va a la matrícula del mes de la asistencia' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_sin_pago_del_mes';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_sin_pago_del_mes() FROM PUBLIC;

CREATE TRIGGER "asistencias_sin_pago_del_mes" BEFORE INSERT OR UPDATE OF "matricula_id" ON "asistencias_sin_pago"
  FOR EACH ROW WHEN (NEW."matricula_id" IS NOT NULL) EXECUTE FUNCTION public.asistencias_sin_pago_del_mes();

-- 5. Toda asistencia `SIN_PAGO` tiene su detalle y todo detalle es de una `SIN_PAGO` del mismo alumno: se comprueba al confirmar la transacción. Cierra por defecto: si la fila ya no se ve, el contexto no es el de la fila.
CREATE FUNCTION public.asistencias_sin_pago_coherente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_coherente boolean;
BEGIN
  IF TG_TABLE_NAME = 'asistencias' THEN
    v_coherente := EXISTS (
      SELECT 1 FROM public.asistencias_sin_pago s
       WHERE s.academia_id = NEW.academia_id AND s.asistencia_id = NEW.id AND s.alumno_id = NEW.alumno_id);
  ELSE
    v_coherente := EXISTS (
      SELECT 1 FROM public.asistencias a
       WHERE a.academia_id = NEW.academia_id AND a.id = NEW.asistencia_id AND a.alumno_id = NEW.alumno_id AND a.tipo = 'SIN_PAGO');
  END IF;
  IF v_coherente THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'La asistencia sin pago y su detalle no coinciden' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_sin_pago_coherente';
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_sin_pago_coherente() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER "asistencias_sin_pago_coherente" AFTER INSERT ON "asistencias_sin_pago"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.asistencias_sin_pago_coherente();
CREATE CONSTRAINT TRIGGER "asistencias_sin_pago_coherente" AFTER INSERT OR UPDATE ON "asistencias"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."tipo" = 'SIN_PAGO') EXECUTE FUNCTION public.asistencias_sin_pago_coherente();

-- 6. Una asistencia de grupo exige matrícula, nivel y hora (y la clase si es `RECUPERACION` o `FUERA_HORARIO`); la de una clase particular no lleva ninguno; la `SIN_PAGO`, nivel y hora, sin matrícula.
ALTER TABLE "asistencias" DROP CONSTRAINT "asistencias_particular_coherente",
  ADD CONSTRAINT "asistencias_particular_coherente" CHECK (
    ("clase_particular_id" IS NULL AND "tipo" <> 'SIN_PAGO' AND "matricula_id" IS NOT NULL AND "nivel" IS NOT NULL AND "hora_inicio" IS NOT NULL
      AND ("clase_id" IS NOT NULL OR "tipo" NOT IN ('RECUPERACION', 'FUERA_HORARIO')))
    OR ("clase_particular_id" IS NOT NULL AND "tipo" = 'PARTICULAR' AND "matricula_id" IS NULL AND "clase_id" IS NULL AND "nivel" IS NULL AND "hora_inicio" IS NULL)
    OR ("clase_particular_id" IS NULL AND "tipo" = 'SIN_PAGO' AND "matricula_id" IS NULL AND "nivel" IS NOT NULL AND "hora_inicio" IS NOT NULL)
  );

-- 7. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE.
ALTER TABLE "permisos_sin_pago" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "permisos_sin_pago" FORCE ROW LEVEL SECURITY;
CREATE POLICY "permisos_sin_pago_leer" ON "permisos_sin_pago" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "permisos_sin_pago_crear" ON "permisos_sin_pago" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "permisos_sin_pago_cambiar" ON "permisos_sin_pago" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

ALTER TABLE "asistencias_sin_pago" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "asistencias_sin_pago" FORCE ROW LEVEL SECURITY;
CREATE POLICY "asistencias_sin_pago_leer" ON "asistencias_sin_pago" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "asistencias_sin_pago_crear" ON "asistencias_sin_pago" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "asistencias_sin_pago_cambiar" ON "asistencias_sin_pago" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 8. Privilegios mínimos del rol de la API: `SELECT` e `INSERT`; `UPDATE` solo de lo que cambia. Sin `DELETE`.
GRANT SELECT, INSERT ON "permisos_sin_pago" TO "aquagestion_app";
GRANT UPDATE ("tope", "usadas", "concedido_por", "concedido_en", "retirado_por", "retirado_en", "actualizado_en") ON "permisos_sin_pago" TO "aquagestion_app";
GRANT SELECT, INSERT ON "asistencias_sin_pago" TO "aquagestion_app";
GRANT UPDATE ("avisado_por", "avisado_en", "matricula_id", "descontada_en") ON "asistencias_sin_pago" TO "aquagestion_app";
