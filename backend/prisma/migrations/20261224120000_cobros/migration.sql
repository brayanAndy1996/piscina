-- Historia 039b · Un pago para varios meses (D-43 punto 6; D-23; criterios 15 a 17). Un cobro es lo que se paga de una vez: un alumno, un plan, un horario y de 1 a 12 meses
-- seguidos, con una matrícula por mes. El dinero (precio, monto calculado y ajuste) y la solicitud pasan de `matriculas` a `cobros`, y un pago es de un cobro:
--   - tabla `cobros` con su RLS forzada, sus privilegios y sus CHECK;
--   - `matriculas.cobro_id` (obligatoria, llave compuesta con el alumno y el plan); se borran `solicitud_id`, `precio_plan`, `monto_calculado` y las cuatro del ajuste;
--   - `pagos.cobro_id` reemplaza a `matricula_id`;
--   - el disparador de restricción diferido `cobros_completos` (un cobro tiene exactamente sus meses, seguidos) reemplaza a `matriculas_renovacion_sin_vencimiento`.
-- El sistema no está lanzado (DT-9): no se convierte ningún dato y la migración se detiene si hay matrículas. Prisma no conoce los CHECK, las políticas, los disparadores ni los
-- privilegios: van a mano aquí. Reversible a mano solo sin datos: volver a crear las columnas borradas de `matriculas` y `pagos.matricula_id` y borrar `cobros`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Se detiene si hay matrículas (DT-9): borrar sus columnas en silencio perdería datos. La tabla tiene la RLS forzada y la migración corre sin contexto de academia: se levanta solo para leer.
ALTER TABLE "matriculas" NO FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.matriculas) THEN
    RAISE EXCEPTION 'Recrea la base de desarrollo: hay matrículas en «%» y la migración de los cobros no las convierte. Si es la de pruebas, recréala también (guía de Windows, historia 039b).', current_database();
  END IF;
END
$$;
ALTER TABLE "matriculas" FORCE ROW LEVEL SECURITY;

-- 3. La tabla de los cobros (criterio 15).
CREATE TABLE "cobros" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "solicitud_id" UUID,
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "meses" SMALLINT NOT NULL,
    "precio_plan" DECIMAL(10,2) NOT NULL,
    "monto_calculado" DECIMAL(10,2) NOT NULL,
    "monto_ajustado" DECIMAL(10,2),
    "motivo_ajuste" TEXT,
    "ajustado_por" UUID,
    "ajustado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cobros_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cobros_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "cobros_anio_rango" CHECK ("anio" BETWEEN 2000 AND 9999),
    CONSTRAINT "cobros_mes_rango" CHECK ("mes" BETWEEN 1 AND 12),
    CONSTRAINT "cobros_meses_rango" CHECK ("meses" BETWEEN 1 AND 12),
    -- Cuidado con `NaN`: en PostgreSQL es mayor que cualquier número.
    CONSTRAINT "cobros_montos_validos" CHECK (
      "precio_plan" > 0 AND "precio_plan" <> 'NaN'::numeric
      AND "monto_calculado" > 0 AND "monto_calculado" <> 'NaN'::numeric
    ),
    -- Criterio 1: el precio por los meses, hacia arriba al sol entero, una sola vez.
    CONSTRAINT "cobros_monto_calculado" CHECK ("monto_calculado" = ceil("precio_plan" * "meses")),
    -- El ajuste está completo o no existe, y su monto es un entero de soles de 1 a 99999 (039a, criterio 6).
    CONSTRAINT "cobros_ajuste_completo" CHECK (
      ("monto_ajustado" IS NULL AND "motivo_ajuste" IS NULL AND "ajustado_por" IS NULL AND "ajustado_en" IS NULL)
      OR (
        "monto_ajustado" IS NOT NULL AND "motivo_ajuste" IS NOT NULL AND "ajustado_por" IS NOT NULL AND "ajustado_en" IS NOT NULL
        AND "monto_ajustado" <> 'NaN'::numeric AND "monto_ajustado" = trunc("monto_ajustado") AND "monto_ajustado" BETWEEN 1 AND 99999
      )
    )
);

CREATE UNIQUE INDEX "cobros_academia_id_solicitud_id_key" ON "cobros"("academia_id", "solicitud_id");
CREATE UNIQUE INDEX "cobros_academia_id_id_alumno_id_key" ON "cobros"("academia_id", "id", "alumno_id");
CREATE UNIQUE INDEX "cobros_academia_id_id_alumno_id_plan_id_key" ON "cobros"("academia_id", "id", "alumno_id", "plan_id");
CREATE INDEX "cobros_academia_id_alumno_id_idx" ON "cobros"("academia_id", "alumno_id");

ALTER TABLE "cobros" ADD CONSTRAINT "cobros_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cobros" ADD CONSTRAINT "cobros_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cobros" ADD CONSTRAINT "cobros_academia_id_plan_id_fkey" FOREIGN KEY ("academia_id", "plan_id") REFERENCES "planes"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cobros" ADD CONSTRAINT "cobros_academia_id_solicitud_id_fkey" FOREIGN KEY ("academia_id", "solicitud_id") REFERENCES "solicitudes_inscripcion"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cobros" ADD CONSTRAINT "cobros_academia_id_ajustado_por_fkey" FOREIGN KEY ("academia_id", "ajustado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 4. Seguridad a nivel de fila: activada y forzada; solo cuenta la academia del contexto (D-23, D-29). Sin política de DELETE: nada se borra.
ALTER TABLE "cobros" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cobros" FORCE ROW LEVEL SECURITY;

CREATE POLICY "cobros_leer" ON "cobros" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "cobros_crear" ON "cobros" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "cobros_modificar" ON "cobros" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual()) WITH CHECK ("academia_id" = public.app_academia_actual());

-- 5. Privilegios mínimos del rol de la API (criterio 15): de un cobro solo cambia el ajuste.
GRANT SELECT, INSERT ON "cobros" TO "aquagestion_app";
GRANT UPDATE ("monto_ajustado", "motivo_ajuste", "ajustado_por", "ajustado_en", "actualizado_en") ON "cobros" TO "aquagestion_app";

-- 6. La matrícula es de un cobro, del mismo alumno, plan y academia (llave compuesta, criterio 16), una por mes. El dinero y la solicitud se van a `cobros`.
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_renovacion_sin_vencimiento";
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_montos_validos";
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_ajuste_completo";
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_academia_id_ajustado_por_fkey";
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_academia_id_solicitud_id_fkey";
DROP INDEX "matriculas_academia_id_solicitud_id_idx";
ALTER TABLE "matriculas"
  DROP COLUMN "solicitud_id",
  DROP COLUMN "precio_plan",
  DROP COLUMN "monto_calculado",
  DROP COLUMN "monto_ajustado",
  DROP COLUMN "motivo_ajuste",
  DROP COLUMN "ajustado_por",
  DROP COLUMN "ajustado_en",
  ADD COLUMN "cobro_id" UUID NOT NULL;
CREATE UNIQUE INDEX "matriculas_academia_id_cobro_id_anio_mes_key" ON "matriculas"("academia_id", "cobro_id", "anio", "mes");
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_academia_id_cobro_id_alumno_id_plan_id_fkey" FOREIGN KEY ("academia_id", "cobro_id", "alumno_id", "plan_id") REFERENCES "cobros"("academia_id", "id", "alumno_id", "plan_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 7. Un pago es de un cobro o de una clase particular, nunca de los dos ni de ninguno (criterio 17). Como mucho un pago abierto por cobro (con la columna se va el índice
--    `pagos_un_abierto_por_matricula`).
ALTER TABLE "pagos" DROP CONSTRAINT "pagos_de_matricula_o_clase_particular";
ALTER TABLE "pagos" DROP CONSTRAINT "pagos_academia_id_matricula_id_alumno_id_fkey";
ALTER TABLE "pagos"
  DROP COLUMN "matricula_id",
  ADD COLUMN "cobro_id" UUID;
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_academia_id_cobro_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "cobro_id", "alumno_id") REFERENCES "cobros"("academia_id", "id", "alumno_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_de_cobro_o_clase_particular" CHECK (num_nonnulls("cobro_id", "clase_particular_id") = 1);
CREATE UNIQUE INDEX "pagos_un_abierto_por_cobro" ON "pagos"("academia_id", "cobro_id") WHERE "estado" IN ('PENDIENTE_VERIFICACION', 'CONFIRMADO');
-- Los pagos de un cobro, también los rechazados (el que cuenta para la vista).
CREATE INDEX "pagos_academia_id_cobro_id_idx" ON "pagos"("academia_id", "cobro_id") WHERE "cobro_id" IS NOT NULL;

-- 8. El cobro está completo o no existe (criterio 16): al confirmar la transacción tiene exactamente `meses` matrículas, una por mes, seguidas desde su primer mes; y solo un
--    cobro con solicitud tiene matrículas con vencimiento (una renovación nunca es una reserva de 24 horas, 010a). Se comprueba al insertar, y al cambiar `cobro_id` o
--    `reserva_vence_en` de una matrícula o la solicitud de un cobro. Lee bajo la RLS de la transacción: el cobro y sus meses son de la misma academia (llave compuesta).
--    SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001); el mensaje no lleva datos.
-- Las consultas van con `EXECUTE` a propósito: corre una vez por fila y PL/pgSQL guardaría el plan de cuando las tablas estaban vacías, que recorre la tabla entera por
-- cada cobro al cargar muchos datos.
CREATE FUNCTION public.cobros_completos() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_afectados uuid[];
  v_cobro record;
  v_meses record;
  v_vistos integer := 0;
BEGIN
  IF TG_TABLE_NAME = 'cobros' THEN
    v_afectados := ARRAY[NEW.id];
  ELSIF TG_OP = 'UPDATE' THEN
    v_afectados := ARRAY[OLD.cobro_id, NEW.cobro_id];
  ELSE
    v_afectados := ARRAY[NEW.cobro_id];
  END IF;
  FOR v_cobro IN EXECUTE
    'SELECT c.id, c.solicitud_id, c.meses, c.anio * 12 + c.mes - 1 AS primero
       FROM public.cobros c
      WHERE c.academia_id = $1 AND c.id = ANY ($2)'
    USING NEW.academia_id, v_afectados
  LOOP
    v_vistos := v_vistos + 1;
    EXECUTE
      'SELECT count(*) AS total, count(DISTINCT m.anio * 12 + m.mes - 1) AS distintos, min(m.anio * 12 + m.mes - 1) AS primero,
              max(m.anio * 12 + m.mes - 1) AS ultimo, bool_or(m.reserva_vence_en IS NOT NULL) AS con_vencimiento
         FROM public.matriculas m
        WHERE m.academia_id = $1 AND m.cobro_id = $2'
      INTO v_meses USING NEW.academia_id, v_cobro.id;
    IF v_meses.total <> v_cobro.meses OR v_meses.distintos <> v_cobro.meses OR v_meses.primero <> v_cobro.primero
       OR v_meses.ultimo <> v_cobro.primero + v_cobro.meses - 1 THEN
      RAISE EXCEPTION 'Un cobro tiene exactamente sus meses, seguidos' USING ERRCODE = 'check_violation', CONSTRAINT = 'cobros_completos';
    END IF;
    IF v_cobro.solicitud_id IS NULL AND v_meses.con_vencimiento THEN
      RAISE EXCEPTION 'Solo un cobro con solicitud reserva con vencimiento' USING ERRCODE = 'check_violation', CONSTRAINT = 'cobros_completos';
    END IF;
  END LOOP;
  -- Corre al confirmar: si el contexto de la academia cambió antes, la RLS esconde el cobro. Nunca se da por bueno lo que no se ve (como el criterio 58 de 007).
  IF v_vistos <> (SELECT count(DISTINCT a) FROM unnest(v_afectados) AS a) THEN
    RAISE EXCEPTION 'No se puede comprobar el cobro: el contexto de la academia cambió antes de confirmar' USING ERRCODE = 'check_violation', CONSTRAINT = 'cobros_completos';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.cobros_completos() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER "cobros_completos" AFTER INSERT OR UPDATE OF "solicitud_id" ON "cobros"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.cobros_completos();
CREATE CONSTRAINT TRIGGER "cobros_completos" AFTER INSERT OR UPDATE OF "cobro_id", "reserva_vence_en" ON "matriculas"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.cobros_completos();
