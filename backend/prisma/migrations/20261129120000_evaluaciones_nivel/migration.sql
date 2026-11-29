-- Historia 013 · Evaluaciones, nivel por estilo y cambio de nivel (HU-21, D-07, D-12, D-23; criterios 1 y 2). Dos tablas del negocio:
--   - `evaluaciones`: lo que un entrenador registra cada mes de un alumno (nivel en crol, espalda, pecho y mariposa, resistencia, respiración, tiempos y observaciones).
--     Una fila por alumno, mes y entrenador (DR-3); el entrenador la crea y la corrige solo durante el mes (la regla del mes vive en la API, DT-16). No se borra.
--   - `solicitudes_cambio_nivel`: la recomendación del entrenador de subir o bajar de nivel (D-07). Como mucho una `PENDIENTE` por alumno (DR-6) y se resuelve una sola
--     vez, con un trigger que lo exige también al dueño de las tablas (DT-9). No se borra.
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK que no dependen del reloj, la seguridad a nivel de fila activada y forzada (políticas de la forma
-- que exige la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, el índice parcial, el trigger, las políticas ni los
-- privilegios: van a mano aquí.
-- Reversible a mano: quitar las dos tablas, la función `solicitudes_cambio_nivel_se_resuelve_una_vez` y el tipo `estado_solicitud_cambio_nivel`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipo del estado de la recomendación.
CREATE TYPE "estado_solicitud_cambio_nivel" AS ENUM ('PENDIENTE', 'APROBADA', 'RECHAZADA');

-- 3. Evaluaciones.
CREATE TABLE "evaluaciones" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    -- El nivel de cada estilo y la resistencia y la respiración, con la escala de siempre; nulo es «Sin evaluar» (D-12, DR-2).
    "nivel_crol" "nivel_natacion",
    "nivel_espalda" "nivel_natacion",
    "nivel_pecho" "nivel_natacion",
    "nivel_mariposa" "nivel_natacion",
    "resistencia" "nivel_natacion",
    "respiracion" "nivel_natacion",
    -- Tiempos de 25 m y de 50 m en centésimas de segundo enteras (DT-11), sin decir el estilo.
    "tiempo_25m_cs" INTEGER,
    "tiempo_50m_cs" INTEGER,
    "observaciones" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "evaluaciones_pkey" PRIMARY KEY ("id"),
    -- Una evaluación por alumno, mes y entrenador (DR-3): el `PUT` la crea o la corrige con `ON CONFLICT` sobre este nombre (DT-5).
    CONSTRAINT "evaluaciones_alumno_mes_entrenador_key" UNIQUE ("academia_id", "alumno_id", "anio", "mes", "entrenador_id"),
    CONSTRAINT "evaluaciones_mes_valido" CHECK ("mes" BETWEEN 1 AND 12),
    CONSTRAINT "evaluaciones_anio_valido" CHECK ("anio" BETWEEN 2000 AND 2100),
    CONSTRAINT "evaluaciones_tiempo_25m_valido" CHECK ("tiempo_25m_cs" IS NULL OR "tiempo_25m_cs" BETWEEN 100 AND 59999),
    CONSTRAINT "evaluaciones_tiempo_50m_valido" CHECK ("tiempo_50m_cs" IS NULL OR "tiempo_50m_cs" BETWEEN 100 AND 59999),
    -- De 1 a 1 000 caracteres y con al menos uno que no sea un espacio.
    CONSTRAINT "evaluaciones_observaciones_validas" CHECK (
      "observaciones" IS NULL OR (char_length("observaciones") BETWEEN 1 AND 1000 AND "observaciones" ~ '[^[:space:]]')
    ),
    -- Una evaluación necesita al menos un dato (criterio 1).
    CONSTRAINT "evaluaciones_no_vacia" CHECK (
      num_nonnulls("nivel_crol", "nivel_espalda", "nivel_pecho", "nivel_mariposa", "resistencia", "respiracion",
                   "tiempo_25m_cs", "tiempo_50m_cs", "observaciones") > 0
    )
);

-- Llaves de la 001 (criterio 12 y 131): `UNIQUE (academia_id, id)` y, sin borrado en cascada, la academia y las dos llaves compuestas.
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_academia_id_id_key" UNIQUE ("academia_id", "id");
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Índice de lectura: las evaluaciones de un entrenador (la lectura por alumno y mes la cubre el único).
CREATE INDEX "evaluaciones_academia_id_entrenador_id_idx" ON "evaluaciones"("academia_id", "entrenador_id");

-- 4. Recomendaciones de cambio de nivel.
CREATE TABLE "solicitudes_cambio_nivel" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    -- Quien recomienda.
    "entrenador_id" UUID NOT NULL,
    "nivel_actual" "nivel_natacion" NOT NULL,
    "nivel_propuesto" "nivel_natacion" NOT NULL,
    "motivo" TEXT NOT NULL,
    "estado" "estado_solicitud_cambio_nivel" NOT NULL DEFAULT 'PENDIENTE',
    -- La resolución: quién, cuándo y, si se rechazó, por qué. Nulos mientras está `PENDIENTE`.
    "resuelta_por" UUID,
    "resuelta_en" TIMESTAMPTZ(3),
    "motivo_rechazo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "solicitudes_cambio_nivel_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "solicitudes_cambio_nivel_niveles_distintos" CHECK ("nivel_propuesto" <> "nivel_actual"),
    -- De 3 a 300 caracteres y con al menos 3 que no sean espacios.
    CONSTRAINT "solicitudes_cambio_nivel_motivo_valido" CHECK (
      char_length("motivo") BETWEEN 3 AND 300 AND "motivo" ~ '[^[:space:]].*[^[:space:]].*[^[:space:]]'
    ),
    -- La resolución es coherente con el estado (criterio 2).
    CONSTRAINT "solicitudes_cambio_nivel_resolucion_coherente" CHECK (
      ("estado" = 'PENDIENTE' AND "resuelta_por" IS NULL AND "resuelta_en" IS NULL AND "motivo_rechazo" IS NULL)
      OR ("estado" = 'APROBADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL AND "motivo_rechazo" IS NULL)
      OR ("estado" = 'RECHAZADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL
          AND "motivo_rechazo" IS NOT NULL AND char_length("motivo_rechazo") BETWEEN 3 AND 200)
    )
);

ALTER TABLE "solicitudes_cambio_nivel" ADD CONSTRAINT "solicitudes_cambio_nivel_academia_id_id_key" UNIQUE ("academia_id", "id");
ALTER TABLE "solicitudes_cambio_nivel" ADD CONSTRAINT "solicitudes_cambio_nivel_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "solicitudes_cambio_nivel" ADD CONSTRAINT "solicitudes_cambio_nivel_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "solicitudes_cambio_nivel" ADD CONSTRAINT "solicitudes_cambio_nivel_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `resuelta_por` nulo la llave no se comprueba (MATCH SIMPLE): una `PENDIENTE` no apunta a nadie.
ALTER TABLE "solicitudes_cambio_nivel" ADD CONSTRAINT "solicitudes_cambio_nivel_academia_id_resuelta_por_fkey" FOREIGN KEY ("academia_id", "resuelta_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Como mucho una `PENDIENTE` por alumno (DR-6, DT-10): el segundo `INSERT` falla con 23505 y la API lo traduce a `RECOMENDACION_PENDIENTE` por este nombre.
CREATE UNIQUE INDEX "solicitudes_cambio_nivel_una_pendiente_key" ON "solicitudes_cambio_nivel"("academia_id", "alumno_id") WHERE "estado" = 'PENDIENTE';
-- Índices de lectura: el historial de un alumno y la bandeja de recepción (las pendientes, de la más antigua a la más nueva).
CREATE INDEX "solicitudes_cambio_nivel_academia_id_alumno_id_creado_en_idx" ON "solicitudes_cambio_nivel"("academia_id", "alumno_id", "creado_en");
CREATE INDEX "solicitudes_cambio_nivel_pendientes_idx" ON "solicitudes_cambio_nivel"("academia_id", "creado_en", "id") WHERE "estado" = 'PENDIENTE';

-- 5. Trigger: una recomendación se resuelve una sola vez (criterio 2, DT-9). Solo deja pasar de `PENDIENTE` a `APROBADA` o `RECHAZADA` cambiando la resolución y
-- `actualizado_en`; cualquier otro `UPDATE` (otra columna, volver a resolver, volver a `PENDIENTE` o uno que no cambia nada) responde 23514, también al dueño de las
-- tablas. SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001). El mensaje no lleva datos.
CREATE FUNCTION public.solicitudes_cambio_nivel_se_resuelve_una_vez() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'Una recomendación resuelta no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitudes_cambio_nivel_se_resuelve_una_vez';
  END IF;
  IF NEW.estado = 'PENDIENTE' THEN
    RAISE EXCEPTION 'Una recomendación pendiente solo cambia al resolverla' USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitudes_cambio_nivel_se_resuelve_una_vez';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.academia_id IS DISTINCT FROM OLD.academia_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.entrenador_id IS DISTINCT FROM OLD.entrenador_id
     OR NEW.nivel_actual IS DISTINCT FROM OLD.nivel_actual
     OR NEW.nivel_propuesto IS DISTINCT FROM OLD.nivel_propuesto
     OR NEW.motivo IS DISTINCT FROM OLD.motivo
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en THEN
    RAISE EXCEPTION 'Una recomendación pendiente solo cambia al resolverla' USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitudes_cambio_nivel_se_resuelve_una_vez';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.solicitudes_cambio_nivel_se_resuelve_una_vez() FROM PUBLIC;

CREATE TRIGGER "solicitudes_cambio_nivel_se_resuelve_una_vez" BEFORE UPDATE ON "solicitudes_cambio_nivel"
  FOR EACH ROW EXECUTE FUNCTION public.solicitudes_cambio_nivel_se_resuelve_una_vez();

-- 6. Seguridad a nivel de fila: activada y forzada en las dos tablas. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29).
-- Sin política de DELETE: ni una evaluación ni una recomendación se borran.
ALTER TABLE "evaluaciones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "evaluaciones" FORCE ROW LEVEL SECURITY;
CREATE POLICY "evaluaciones_leer" ON "evaluaciones" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "evaluaciones_crear" ON "evaluaciones" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "evaluaciones_corregir" ON "evaluaciones" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

ALTER TABLE "solicitudes_cambio_nivel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "solicitudes_cambio_nivel" FORCE ROW LEVEL SECURITY;
CREATE POLICY "solicitudes_cambio_nivel_leer" ON "solicitudes_cambio_nivel" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "solicitudes_cambio_nivel_crear" ON "solicitudes_cambio_nivel" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "solicitudes_cambio_nivel_resolver" ON "solicitudes_cambio_nivel" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API (criterios 1 y 2): `SELECT` e `INSERT`; `UPDATE` solo de los nueve campos de la evaluación y de `actualizado_en`, y solo de la
-- resolución de la recomendación. Quién, a quién, de qué mes y qué se propuso no cambian. Sin `DELETE`.
GRANT SELECT, INSERT ON "evaluaciones" TO "aquagestion_app";
GRANT UPDATE ("nivel_crol", "nivel_espalda", "nivel_pecho", "nivel_mariposa", "resistencia", "respiracion", "tiempo_25m_cs", "tiempo_50m_cs", "observaciones", "actualizado_en")
  ON "evaluaciones" TO "aquagestion_app";
GRANT SELECT, INSERT ON "solicitudes_cambio_nivel" TO "aquagestion_app";
GRANT UPDATE ("estado", "resuelta_por", "resuelta_en", "motivo_rechazo", "actualizado_en") ON "solicitudes_cambio_nivel" TO "aquagestion_app";
