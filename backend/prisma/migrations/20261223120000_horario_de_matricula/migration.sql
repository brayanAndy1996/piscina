-- Historia 038a · Día y hora del alumno (D-43 punto 9, P3, P4, D-23; criterios 1, 2, 6 y 14). La matrícula deja de guardar ids de clase y guarda su horario: un día (lunes a sábado), la hora de inicio y el nivel.
--   - `matricula_horarios` reemplaza a `matricula_clases`; la clase unida no se guarda: la calcula la vista `horarios_con_clase` (con `security_invoker`, así que valen la RLS y los permisos de quien consulta).
--   - `asistencias` e `inasistencias` guardan `nivel` y `hora_inicio` (la de la sesión) y `clase_id` admite nulos; la falta es única por alumno, fecha y hora.
--   - Los triggers de cierre comparan con la `hora_inicio` de la fila, también sin clase.
--   - Días de 1 a 6 y horas de 06:00 a 21:00 en `planes`, `clases`, `cierres`, `recuperaciones_cierre` y `clases_particulares`.
-- Las filas de desarrollo se copian; si hay algo en domingo, la migración se detiene (DT-10). La migración corre con el dueño y sin contexto de academia, y las tablas tienen la RLS forzada: se desactiva
-- `FORCE ROW LEVEL SECURITY` solo mientras se leen o cambian datos y se vuelve a activar (todo en la misma transacción). Prisma no conoce la vista, los CHECK, las políticas ni los triggers: van a mano aquí.
-- Reversible a mano solo sin datos sin clase: volver a crear `matricula_clases` con sus triggers y las versiones anteriores de las funciones, los CHECK y los únicos, y quitar las columnas nuevas.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Se detiene si hay algo en domingo (DT-10): convertirlo o borrarlo en silencio perdería datos.
ALTER TABLE "planes" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "clases" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "clases_particulares" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "recuperaciones_cierre" NO FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.clases WHERE dia_semana = 7)
     OR EXISTS (SELECT 1 FROM public.planes WHERE 7 = ANY (dias_permitidos) OR veces_por_semana > 6)
     OR EXISTS (SELECT 1 FROM public.clases_particulares WHERE extract(isodow FROM fecha) = 7)
     OR EXISTS (SELECT 1 FROM public.recuperaciones_cierre WHERE extract(isodow FROM fecha) = 7) THEN
    RAISE EXCEPTION 'Recrea la base de desarrollo: hay clases, planes o particulares en domingo';
  END IF;
END
$$;

-- 3. El horario de la matrícula.
CREATE TABLE "matricula_horarios" (
    "academia_id" UUID NOT NULL,
    "matricula_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "nivel" "nivel_natacion" NOT NULL,
    -- El instante en que el día y la hora entraron a la matrícula con un cambio de horario (nulo en las filas de la inscripción y de la renovación).
    "agregada_en" TIMESTAMPTZ(3),
    -- El instante del último cambio de nivel de la fila (nulo si nunca cambió): quien cambia de nivel no recupera dos veces el mismo cierre (criterio 13 b, DT-15).
    "nivel_desde" TIMESTAMPTZ(3),

    CONSTRAINT "matricula_horarios_pkey" PRIMARY KEY ("academia_id", "matricula_id", "dia_semana", "hora_inicio"),
    CONSTRAINT "matricula_horarios_dia_semana_rango" CHECK ("dia_semana" BETWEEN 1 AND 6),
    CONSTRAINT "matricula_horarios_hora_inicio_bloque" CHECK (
      "hora_inicio" = ANY (ARRAY['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']::time(0)[])
    )
);

ALTER TABLE "matricula_horarios" ADD CONSTRAINT "matricula_horarios_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "matricula_horarios" ADD CONSTRAINT "matricula_horarios_academia_id_matricula_id_fkey" FOREIGN KEY ("academia_id", "matricula_id") REFERENCES "matriculas"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE INDEX "matricula_horarios_academia_id_dia_semana_hora_inicio_idx" ON "matricula_horarios"("academia_id", "dia_semana", "hora_inicio");

-- 4. Copia de las filas de hoy: el día, la hora y el nivel de cada clase. Antes del trigger (las matrículas cerradas conservan su horario) y antes de activar la RLS de la tabla nueva. Dos clases de la misma
-- matrícula en el mismo día y hora quedan como una sola fila (la agregada más tarde).
ALTER TABLE "matricula_clases" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "matricula_horarios" ("academia_id", "matricula_id", "dia_semana", "hora_inicio", "nivel", "agregada_en")
SELECT DISTINCT ON (mc."academia_id", mc."matricula_id", c."dia_semana", c."hora_inicio")
       mc."academia_id", mc."matricula_id", c."dia_semana", c."hora_inicio", c."nivel", mc."agregada_en"
  FROM "matricula_clases" mc
  JOIN "clases" c ON c."academia_id" = mc."academia_id" AND c."id" = mc."clase_id"
 ORDER BY mc."academia_id", mc."matricula_id", c."dia_semana", c."hora_inicio", mc."agregada_en" DESC NULLS LAST, c."id";

-- 5. Seguridad a nivel de fila (forma de la 001, criterio 132) y privilegios mínimos: la app lee, agrega, quita y cambia solo el nivel (y desde cuándo lo tiene).
ALTER TABLE "matricula_horarios" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "matricula_horarios" FORCE ROW LEVEL SECURITY;
CREATE POLICY "matricula_horarios_leer" ON "matricula_horarios" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "matricula_horarios_crear" ON "matricula_horarios" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "matricula_horarios_editar" ON "matricula_horarios" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "matricula_horarios_borrar" ON "matricula_horarios" FOR DELETE
  USING ("academia_id" = public.app_academia_actual());

GRANT SELECT, INSERT, DELETE ON "matricula_horarios" TO "aquagestion_app";
GRANT UPDATE ("nivel", "nivel_desde") ON "matricula_horarios" TO "aquagestion_app";

-- 6. Solo se agregan, se quitan o se cambian filas de una matrícula `RESERVADA` o `VIGENTE` (el trigger de 010c, con el mismo `FOR SHARE`: si otra transacción está cerrando la matrícula, el cambio espera
-- y falla al confirmarse el cierre). Cierra por defecto si no ve la matrícula. `BEFORE`, SECURITY INVOKER, con `search_path` fijo y sin EXECUTE para PUBLIC.
CREATE FUNCTION public.matricula_horarios_solo_matricula_abierta() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado public.estado_matricula;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT m.estado INTO v_estado
      FROM public.matriculas m
     WHERE m.academia_id = OLD.academia_id AND m.id = OLD.matricula_id
       FOR SHARE;
    IF NOT FOUND OR v_estado NOT IN ('RESERVADA', 'VIGENTE') THEN
      RAISE EXCEPTION 'El horario de una matrícula cerrada no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'matricula_horarios_solo_matricula_abierta';
    END IF;
  END IF;

  IF TG_OP <> 'DELETE' THEN
    SELECT m.estado INTO v_estado
      FROM public.matriculas m
     WHERE m.academia_id = NEW.academia_id AND m.id = NEW.matricula_id
       FOR SHARE;
    IF NOT FOUND OR v_estado NOT IN ('RESERVADA', 'VIGENTE') THEN
      RAISE EXCEPTION 'El horario de una matrícula cerrada no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'matricula_horarios_solo_matricula_abierta';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION public.matricula_horarios_solo_matricula_abierta() FROM PUBLIC;

CREATE TRIGGER "matricula_horarios_solo_matricula_abierta" BEFORE INSERT OR UPDATE OR DELETE ON "matricula_horarios"
  FOR EACH ROW EXECUTE FUNCTION public.matricula_horarios_solo_matricula_abierta();

-- 7. Se borra `matricula_clases` con sus triggers y sus funciones.
DROP TABLE "matricula_clases";
DROP FUNCTION public.matricula_clases_solo_matricula_abierta();
DROP FUNCTION public.matricula_clases_clase_vigente();

-- 8. La clase unida a cada fila del horario (criterio 2): la clase activa del mismo nivel, día y hora, vigente en el mes de la matrícula; como mucho una (`clases_nivel_bloque_activo_key`).
CREATE VIEW "horarios_con_clase" WITH (security_invoker = true) AS
SELECT mh."academia_id", mh."matricula_id", mh."dia_semana", mh."hora_inicio", (mh."hora_inicio" + INTERVAL '1 hour')::time(0) AS "hora_fin",
       mh."nivel", mh."agregada_en", c."id" AS "clase_id", c."entrenador_id", mh."nivel_desde"
  FROM "matricula_horarios" mh
  JOIN "matriculas" m ON m."academia_id" = mh."academia_id" AND m."id" = mh."matricula_id"
  LEFT JOIN "clases" c ON c."academia_id" = mh."academia_id" AND c."activo" AND c."nivel" = mh."nivel"
   AND c."dia_semana" = mh."dia_semana" AND c."hora_inicio" = mh."hora_inicio"
   AND (c."vigencia_inicio" IS NULL OR c."vigencia_inicio" <= make_date(m."anio", m."mes", 1))
   AND (c."vigencia_fin" IS NULL OR c."vigencia_fin" >= make_date(m."anio", m."mes", 1));

GRANT SELECT ON "horarios_con_clase" TO "aquagestion_app";

-- 9. Las asistencias y las faltas guardan el nivel y la hora de la sesión (criterio 6). Una clase particular no tiene ninguno de los dos.
ALTER TABLE "asistencias" ADD COLUMN "nivel" "nivel_natacion",
                          ADD COLUMN "hora_inicio" TIME(0);
ALTER TABLE "inasistencias" ADD COLUMN "nivel" "nivel_natacion",
                            ADD COLUMN "hora_inicio" TIME(0),
                            ALTER COLUMN "clase_id" DROP NOT NULL;

-- El trigger de «se cubre una vez» no deja hacer el relleno: se quita y se vuelve a crear (paso 11).
DROP TRIGGER "inasistencias_se_cubre_una_vez" ON "inasistencias";

-- Relleno de lo ya registrado: el nivel de la clase y la hora de la recuperación de cierre de esa clase y fecha o, si no, la de la clase.
ALTER TABLE "asistencias" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "inasistencias" NO FORCE ROW LEVEL SECURITY;
UPDATE "asistencias" a
   SET "nivel" = c."nivel",
       "hora_inicio" = coalesce(
         (SELECT r."hora_inicio" FROM "recuperaciones_cierre" r
           WHERE r."academia_id" = a."academia_id" AND r."clase_id" = a."clase_id" AND r."fecha" = a."fecha" AND r."vigente"),
         c."hora_inicio")
  FROM "clases" c
 WHERE c."academia_id" = a."academia_id" AND c."id" = a."clase_id" AND a."clase_particular_id" IS NULL;
UPDATE "inasistencias" f
   SET "nivel" = c."nivel",
       "hora_inicio" = coalesce(
         (SELECT r."hora_inicio" FROM "recuperaciones_cierre" r
           WHERE r."academia_id" = f."academia_id" AND r."clase_id" = f."clase_id" AND r."fecha" = f."fecha" AND r."vigente"),
         c."hora_inicio")
  FROM "clases" c
 WHERE c."academia_id" = f."academia_id" AND c."id" = f."clase_id";
-- Dos faltas del mismo alumno, fecha y hora (dos clases a la misma hora) no caben en el único por hora del paso 10: se detiene con un mensaje claro y no se borra ninguna.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.inasistencias GROUP BY academia_id, alumno_id, fecha, hora_inicio HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Recrea la base de desarrollo: hay dos faltas del mismo alumno en la misma fecha y hora';
  END IF;
END
$$;
ALTER TABLE "inasistencias" FORCE ROW LEVEL SECURITY;
ALTER TABLE "asistencias" FORCE ROW LEVEL SECURITY;
ALTER TABLE "recuperaciones_cierre" FORCE ROW LEVEL SECURITY;
ALTER TABLE "clases_particulares" FORCE ROW LEVEL SECURITY;
ALTER TABLE "clases" FORCE ROW LEVEL SECURITY;
ALTER TABLE "planes" FORCE ROW LEVEL SECURITY;

ALTER TABLE "inasistencias" ALTER COLUMN "nivel" SET NOT NULL,
                            ALTER COLUMN "hora_inicio" SET NOT NULL;

-- 10. Coherencia y únicos. Una asistencia de grupo exige matrícula, nivel y hora (y la clase si es `RECUPERACION` o `FUERA_HORARIO`); la de una clase particular no lleva ninguno.
ALTER TABLE "asistencias" DROP CONSTRAINT "asistencias_particular_coherente",
  ADD CONSTRAINT "asistencias_particular_coherente" CHECK (
    ("clase_particular_id" IS NULL AND "matricula_id" IS NOT NULL AND "nivel" IS NOT NULL AND "hora_inicio" IS NOT NULL
      AND ("clase_id" IS NOT NULL OR "tipo" NOT IN ('RECUPERACION', 'FUERA_HORARIO')))
    OR ("clase_particular_id" IS NOT NULL AND "tipo" = 'PARTICULAR' AND "matricula_id" IS NULL AND "clase_id" IS NULL AND "nivel" IS NULL AND "hora_inicio" IS NULL)
  );

-- Una falta por alumno, fecha y hora (antes por alumno, clase y fecha: sin clase no habría unicidad).
ALTER TABLE "inasistencias" DROP CONSTRAINT "inasistencias_una_por_clase_key",
  ADD CONSTRAINT "inasistencias_una_por_hora_key" UNIQUE ("academia_id", "alumno_id", "fecha", "hora_inicio");

-- 11. «Una falta se cubre una sola vez», ahora también sin cambiar el nivel ni la hora. Misma firma, SECURITY INVOKER, `search_path` fijo y sin EXECUTE para PUBLIC.
CREATE OR REPLACE FUNCTION public.inasistencias_se_cubre_una_vez() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.asistencia_id IS NOT NULL OR OLD.cubierta_en IS NOT NULL THEN
    RAISE EXCEPTION 'Una falta cubierta no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'inasistencias_se_cubre_una_vez';
  END IF;
  IF NEW.asistencia_id IS NULL OR NEW.cubierta_en IS NULL THEN
    RAISE EXCEPTION 'Una falta solo cambia al cubrirla' USING ERRCODE = 'check_violation', CONSTRAINT = 'inasistencias_se_cubre_una_vez';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.academia_id IS DISTINCT FROM OLD.academia_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.matricula_id IS DISTINCT FROM OLD.matricula_id
     OR NEW.clase_id IS DISTINCT FROM OLD.clase_id
     OR NEW.nivel IS DISTINCT FROM OLD.nivel
     OR NEW.hora_inicio IS DISTINCT FROM OLD.hora_inicio
     OR NEW.fecha IS DISTINCT FROM OLD.fecha
     OR NEW.registrada_en IS DISTINCT FROM OLD.registrada_en THEN
    RAISE EXCEPTION 'Una falta solo cambia al cubrirla' USING ERRCODE = 'check_violation', CONSTRAINT = 'inasistencias_se_cubre_una_vez';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.inasistencias_se_cubre_una_vez() FROM PUBLIC;

CREATE TRIGGER "inasistencias_se_cubre_una_vez" BEFORE UPDATE ON "inasistencias"
  FOR EACH ROW EXECUTE FUNCTION public.inasistencias_se_cubre_una_vez();

-- 12. Los triggers de cierre comparan la sesión de la fila (`hora_inicio`, una hora), que ya es la de la recuperación si es una; valen también sin clase. Las filas sin hora (particulares) no se miran (DR-6).
CREATE OR REPLACE FUNCTION public.asistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.hora_inicio IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR (z.hora_inicio < NEW.hora_inicio + INTERVAL '1 hour' AND NEW.hora_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'No se registra una asistencia en una clase cerrada' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_fuera_de_cierre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_fuera_de_cierre() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.inasistencias_fuera_de_cierre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.hora_inicio IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.cierres z
     WHERE z.academia_id = NEW.academia_id AND z.fecha = NEW.fecha AND z.estado = 'VIGENTE'
       AND (z.todo_el_dia OR (z.hora_inicio < NEW.hora_inicio + INTERVAL '1 hour' AND NEW.hora_inicio < z.hora_fin))
  ) THEN
    RAISE EXCEPTION 'No se registra una falta en una clase cerrada' USING ERRCODE = 'check_violation', CONSTRAINT = 'inasistencias_fuera_de_cierre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.inasistencias_fuera_de_cierre() FROM PUBLIC;

-- 13. Días de 1 a 6 y horas de 06:00 a 21:00 (criterio 14, P3). Cada tabla en una sola sentencia: no hay un momento sin CHECK.
ALTER TABLE "planes"
  DROP CONSTRAINT "planes_veces_por_semana_rango",
  ADD CONSTRAINT "planes_veces_por_semana_rango" CHECK ("veces_por_semana" BETWEEN 1 AND 6),
  DROP CONSTRAINT "planes_dias_permitidos_validos",
  ADD CONSTRAINT "planes_dias_permitidos_validos" CHECK (
    CASE
      WHEN array_ndims("dias_permitidos") = 1 AND array_lower("dias_permitidos", 1) = 1
        THEN array_position("dias_permitidos", NULL) IS NULL
          AND cardinality("dias_permitidos") >= "veces_por_semana"
          AND "dias_permitidos" <@ ARRAY[1, 2, 3, 4, 5, 6]::smallint[]
      ELSE false
    END
  ),
  DROP CONSTRAINT "planes_franjas_permitidas_validas",
  ADD CONSTRAINT "planes_franjas_permitidas_validas" CHECK (
    CASE
      WHEN array_ndims("franjas_permitidas") = 1 AND array_lower("franjas_permitidas", 1) = 1
        THEN array_position("franjas_permitidas", NULL) IS NULL
          AND cardinality("franjas_permitidas") >= 1
          AND "franjas_permitidas" <@ ARRAY['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']::time(0)[]
      ELSE false
    END
  );

ALTER TABLE "clases"
  DROP CONSTRAINT "clases_dia_semana_rango",
  ADD CONSTRAINT "clases_dia_semana_rango" CHECK ("dia_semana" BETWEEN 1 AND 6),
  DROP CONSTRAINT "clases_hora_inicio_bloque",
  ADD CONSTRAINT "clases_hora_inicio_bloque" CHECK (
    "hora_inicio" = ANY (ARRAY['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']::time(0)[])
  );

ALTER TABLE "cierres"
  DROP CONSTRAINT "cierres_franja_valida",
  ADD CONSTRAINT "cierres_franja_valida" CHECK (
    ("todo_el_dia" AND "hora_inicio" IS NULL AND "hora_fin" IS NULL)
    OR (
      NOT "todo_el_dia" AND "hora_inicio" IS NOT NULL AND "hora_fin" IS NOT NULL
      AND date_part('minute', "hora_inicio") = 0 AND date_part('second', "hora_inicio") = 0
      AND date_part('minute', "hora_fin") = 0 AND date_part('second', "hora_fin") = 0
      AND "hora_inicio" >= TIME '06:00' AND "hora_inicio" < "hora_fin" AND "hora_fin" <= TIME '21:00'
    )
  );

ALTER TABLE "recuperaciones_cierre"
  DROP CONSTRAINT "recuperaciones_cierre_bloque",
  ADD CONSTRAINT "recuperaciones_cierre_bloque" CHECK (
    date_part('minute', "hora_inicio") = 0 AND date_part('second', "hora_inicio") = 0
    AND "hora_inicio" >= TIME '06:00' AND "hora_inicio" <= TIME '20:00'
    AND "hora_fin" = "hora_inicio" + INTERVAL '1 hour'
  ),
  DROP CONSTRAINT "recuperaciones_cierre_fecha_valida",
  ADD CONSTRAINT "recuperaciones_cierre_fecha_valida" CHECK (
    "fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31' AND extract(isodow FROM "fecha") <> 7
  );

ALTER TABLE "clases_particulares"
  -- De 06:00 a 21:00: `hora_inicio + intervalo` da la vuelta a medianoche en `time`, por eso también se pide `hora_inicio < 21:00`.
  DROP CONSTRAINT "clases_particulares_horario_valido",
  ADD CONSTRAINT "clases_particulares_horario_valido" CHECK (
    date_part('second', "hora_inicio") = 0
    AND (date_part('minute', "hora_inicio")::int) % 15 = 0
    AND "hora_inicio" >= TIME '06:00'
    AND "hora_inicio" < TIME '21:00'
    AND "hora_inicio" + make_interval(mins => "duracion_minutos"::int) <= TIME '21:00'
  ),
  DROP CONSTRAINT "clases_particulares_fecha_valida",
  ADD CONSTRAINT "clases_particulares_fecha_valida" CHECK (
    "fecha" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31' AND extract(isodow FROM "fecha") <> 7
  );
