-- Historia 041a · Lo que envía un entrenador queda pendiente de aprobación (D-43, P6 y P7; criterios 10 y 11). Dos tablas del negocio:
--   - `propuestas_evaluacion`: cada versión de la evaluación que envía el entrenador. `evaluaciones` no cambia y sigue teniendo solo lo confirmado. Como mucho una `PENDIENTE` por
--     alumno, mes y entrenador; una versión nueva deja la anterior `REEMPLAZADA`. El contenido de una versión no cambia nunca.
--   - `comentarios_alumno`: los comentarios del entrenador sobre un alumno. Un confirmado se puede anular, con quién, cuándo y motivo. El texto no cambia nunca.
-- Ninguna se borra. Las reglas de estado las exige un trigger, también al dueño de las tablas. Llaves compuestas (academia_id, …) (criterio 12 de 001), seguridad a nivel de fila
-- activada y forzada y privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los índices parciales, los triggers, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar las dos tablas, sus dos funciones y el tipo `estado_propuesta`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. El estado de una propuesta. `REEMPLAZADA` es solo de la evaluación y `ANULADA` solo del comentario.
CREATE TYPE "estado_propuesta" AS ENUM ('PENDIENTE', 'CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA', 'ANULADA');

-- 3. Las versiones de la evaluación.
CREATE TABLE "propuestas_evaluacion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "nivel_crol" "nivel_natacion",
    "nivel_espalda" "nivel_natacion",
    "nivel_pecho" "nivel_natacion",
    "nivel_mariposa" "nivel_natacion",
    "resistencia" "nivel_natacion",
    "respiracion" "nivel_natacion",
    "tiempo_25m_cs" INTEGER,
    "tiempo_50m_cs" INTEGER,
    "observaciones" TEXT,
    "estado" "estado_propuesta" NOT NULL DEFAULT 'PENDIENTE',
    -- La resolución: quién, cuándo y, si se rechazó, por qué. Nulos mientras está `PENDIENTE` y en una `REEMPLAZADA` (la reemplaza el envío del entrenador).
    "resuelta_por" UUID,
    "resuelta_en" TIMESTAMPTZ(3),
    "motivo_rechazo" TEXT,
    -- Cuándo la escribió el entrenador: al confirmarse es la `actualizado_en` de la evaluación.
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "propuestas_evaluacion_pkey" PRIMARY KEY ("id"),
    -- Las mismas reglas de contenido que `evaluaciones` (013).
    CONSTRAINT "propuestas_evaluacion_mes_valido" CHECK ("mes" BETWEEN 1 AND 12),
    CONSTRAINT "propuestas_evaluacion_anio_valido" CHECK ("anio" BETWEEN 2000 AND 2100),
    CONSTRAINT "propuestas_evaluacion_tiempo_25m_valido" CHECK ("tiempo_25m_cs" IS NULL OR "tiempo_25m_cs" BETWEEN 100 AND 59999),
    CONSTRAINT "propuestas_evaluacion_tiempo_50m_valido" CHECK ("tiempo_50m_cs" IS NULL OR "tiempo_50m_cs" BETWEEN 100 AND 59999),
    CONSTRAINT "propuestas_evaluacion_observaciones_validas" CHECK (
      "observaciones" IS NULL OR (char_length("observaciones") BETWEEN 1 AND 1000 AND "observaciones" ~ '[^[:space:]]')
    ),
    CONSTRAINT "propuestas_evaluacion_no_vacia" CHECK (
      num_nonnulls("nivel_crol", "nivel_espalda", "nivel_pecho", "nivel_mariposa", "resistencia", "respiracion",
                   "tiempo_25m_cs", "tiempo_50m_cs", "observaciones") > 0
    ),
    CONSTRAINT "propuestas_evaluacion_resolucion_coherente" CHECK (
      ("estado" IN ('PENDIENTE', 'REEMPLAZADA') AND "resuelta_por" IS NULL AND "resuelta_en" IS NULL AND "motivo_rechazo" IS NULL)
      OR ("estado" = 'CONFIRMADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL AND "motivo_rechazo" IS NULL)
      OR ("estado" = 'RECHAZADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL
          AND "motivo_rechazo" IS NOT NULL AND char_length("motivo_rechazo") BETWEEN 3 AND 200)
    )
);

ALTER TABLE "propuestas_evaluacion" ADD CONSTRAINT "propuestas_evaluacion_academia_id_id_key" UNIQUE ("academia_id", "id");
ALTER TABLE "propuestas_evaluacion" ADD CONSTRAINT "propuestas_evaluacion_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "propuestas_evaluacion" ADD CONSTRAINT "propuestas_evaluacion_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "propuestas_evaluacion" ADD CONSTRAINT "propuestas_evaluacion_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `resuelta_por` nulo la llave no se comprueba (MATCH SIMPLE).
ALTER TABLE "propuestas_evaluacion" ADD CONSTRAINT "propuestas_evaluacion_academia_id_resuelta_por_fkey" FOREIGN KEY ("academia_id", "resuelta_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Como mucho una `PENDIENTE` por alumno, mes y entrenador (criterios 10 y 13).
CREATE UNIQUE INDEX "propuestas_evaluacion_una_pendiente_key" ON "propuestas_evaluacion"("academia_id", "alumno_id", "anio", "mes", "entrenador_id") WHERE "estado" = 'PENDIENTE';
-- Lecturas: las de un alumno, las de un entrenador («Mis propuestas») y la bandeja (las pendientes de la más antigua a la más nueva).
CREATE INDEX "propuestas_evaluacion_academia_id_alumno_id_creado_en_idx" ON "propuestas_evaluacion"("academia_id", "alumno_id", "creado_en");
CREATE INDEX "propuestas_evaluacion_academia_id_entrenador_id_creado_en_idx" ON "propuestas_evaluacion"("academia_id", "entrenador_id", "creado_en");
CREATE INDEX "propuestas_evaluacion_pendientes_idx" ON "propuestas_evaluacion"("academia_id", "creado_en", "id") WHERE "estado" = 'PENDIENTE';

-- 4. Los comentarios.
CREATE TABLE "comentarios_alumno" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "texto" TEXT NOT NULL,
    "estado" "estado_propuesta" NOT NULL DEFAULT 'PENDIENTE',
    "resuelta_por" UUID,
    "resuelta_en" TIMESTAMPTZ(3),
    "motivo_rechazo" TEXT,
    -- La anulación de un confirmado (P-3): quién, cuándo y por qué. Quién lo confirmó no cambia.
    "anulada_por" UUID,
    "anulada_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "clave_idempotencia" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "comentarios_alumno_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "comentarios_alumno_texto_valido" CHECK (char_length("texto") BETWEEN 3 AND 1000 AND "texto" ~ '[^[:space:]]'),
    CONSTRAINT "comentarios_alumno_resolucion_coherente" CHECK (
      ("estado" = 'PENDIENTE' AND "resuelta_por" IS NULL AND "resuelta_en" IS NULL AND "motivo_rechazo" IS NULL
          AND "anulada_por" IS NULL AND "anulada_en" IS NULL AND "motivo_anulacion" IS NULL)
      OR ("estado" = 'CONFIRMADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL AND "motivo_rechazo" IS NULL
          AND "anulada_por" IS NULL AND "anulada_en" IS NULL AND "motivo_anulacion" IS NULL)
      OR ("estado" = 'RECHAZADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL
          AND "motivo_rechazo" IS NOT NULL AND char_length("motivo_rechazo") BETWEEN 3 AND 200
          AND "anulada_por" IS NULL AND "anulada_en" IS NULL AND "motivo_anulacion" IS NULL)
      OR ("estado" = 'ANULADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL AND "motivo_rechazo" IS NULL
          AND "anulada_por" IS NOT NULL AND "anulada_en" IS NOT NULL
          AND "motivo_anulacion" IS NOT NULL AND char_length("motivo_anulacion") BETWEEN 3 AND 200)
    )
);

ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_id_key" UNIQUE ("academia_id", "id");
-- Un reintento del mismo envío no crea otro comentario (criterio 19).
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_entrenador_clave_key" UNIQUE ("academia_id", "entrenador_id", "clave_idempotencia");
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_resuelta_por_fkey" FOREIGN KEY ("academia_id", "resuelta_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "comentarios_alumno" ADD CONSTRAINT "comentarios_alumno_academia_id_anulada_por_fkey" FOREIGN KEY ("academia_id", "anulada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE INDEX "comentarios_alumno_academia_id_alumno_id_creado_en_idx" ON "comentarios_alumno"("academia_id", "alumno_id", "creado_en");
CREATE INDEX "comentarios_alumno_academia_id_entrenador_id_creado_en_idx" ON "comentarios_alumno"("academia_id", "entrenador_id", "creado_en");
CREATE INDEX "comentarios_alumno_pendientes_idx" ON "comentarios_alumno"("academia_id", "creado_en", "id") WHERE "estado" = 'PENDIENTE';

-- 5. Triggers de estados (criterios 10 y 11), también para el dueño de las tablas. SECURITY INVOKER, `search_path` fijo y sin EXECUTE para PUBLIC. Los mensajes no llevan datos.
CREATE FUNCTION public.propuestas_evaluacion_estados() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'PENDIENTE' OR NEW.resuelta_por IS NOT NULL OR NEW.resuelta_en IS NOT NULL OR NEW.motivo_rechazo IS NOT NULL THEN
      RAISE EXCEPTION 'Una propuesta nace pendiente y sin resolver' USING ERRCODE = 'check_violation', CONSTRAINT = 'propuestas_evaluacion_estados';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.estado <> 'PENDIENTE' OR NEW.estado NOT IN ('CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA') THEN
    RAISE EXCEPTION 'Una propuesta solo cambia al resolverla, una vez' USING ERRCODE = 'check_violation', CONSTRAINT = 'propuestas_evaluacion_estados';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.academia_id IS DISTINCT FROM OLD.academia_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.entrenador_id IS DISTINCT FROM OLD.entrenador_id
     OR NEW.anio IS DISTINCT FROM OLD.anio
     OR NEW.mes IS DISTINCT FROM OLD.mes
     OR NEW.nivel_crol IS DISTINCT FROM OLD.nivel_crol
     OR NEW.nivel_espalda IS DISTINCT FROM OLD.nivel_espalda
     OR NEW.nivel_pecho IS DISTINCT FROM OLD.nivel_pecho
     OR NEW.nivel_mariposa IS DISTINCT FROM OLD.nivel_mariposa
     OR NEW.resistencia IS DISTINCT FROM OLD.resistencia
     OR NEW.respiracion IS DISTINCT FROM OLD.respiracion
     OR NEW.tiempo_25m_cs IS DISTINCT FROM OLD.tiempo_25m_cs
     OR NEW.tiempo_50m_cs IS DISTINCT FROM OLD.tiempo_50m_cs
     OR NEW.observaciones IS DISTINCT FROM OLD.observaciones
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en THEN
    RAISE EXCEPTION 'El contenido de una propuesta no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'propuestas_evaluacion_estados';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.propuestas_evaluacion_estados() FROM PUBLIC;

CREATE TRIGGER "propuestas_evaluacion_estados" BEFORE INSERT OR UPDATE ON "propuestas_evaluacion"
  FOR EACH ROW EXECUTE FUNCTION public.propuestas_evaluacion_estados();

CREATE FUNCTION public.comentarios_alumno_estados() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'PENDIENTE' OR NEW.resuelta_por IS NOT NULL OR NEW.resuelta_en IS NOT NULL OR NEW.motivo_rechazo IS NOT NULL
       OR NEW.anulada_por IS NOT NULL OR NEW.anulada_en IS NOT NULL OR NEW.motivo_anulacion IS NOT NULL THEN
      RAISE EXCEPTION 'Un comentario nace pendiente y sin resolver' USING ERRCODE = 'check_violation', CONSTRAINT = 'comentarios_alumno_estados';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD.estado = 'PENDIENTE' AND NEW.estado IN ('CONFIRMADA', 'RECHAZADA'))
    OR (OLD.estado = 'CONFIRMADA' AND NEW.estado = 'ANULADA'
        AND NEW.resuelta_por IS NOT DISTINCT FROM OLD.resuelta_por
        AND NEW.resuelta_en IS NOT DISTINCT FROM OLD.resuelta_en
        AND NEW.motivo_rechazo IS NOT DISTINCT FROM OLD.motivo_rechazo)
  ) THEN
    RAISE EXCEPTION 'Un comentario se resuelve una vez y solo uno confirmado se anula' USING ERRCODE = 'check_violation', CONSTRAINT = 'comentarios_alumno_estados';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.academia_id IS DISTINCT FROM OLD.academia_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.entrenador_id IS DISTINCT FROM OLD.entrenador_id
     OR NEW.texto IS DISTINCT FROM OLD.texto
     OR NEW.clave_idempotencia IS DISTINCT FROM OLD.clave_idempotencia
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en THEN
    RAISE EXCEPTION 'El contenido de un comentario no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'comentarios_alumno_estados';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.comentarios_alumno_estados() FROM PUBLIC;

CREATE TRIGGER "comentarios_alumno_estados" BEFORE INSERT OR UPDATE ON "comentarios_alumno"
  FOR EACH ROW EXECUTE FUNCTION public.comentarios_alumno_estados();

-- 6. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE.
ALTER TABLE "propuestas_evaluacion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "propuestas_evaluacion" FORCE ROW LEVEL SECURITY;
CREATE POLICY "propuestas_evaluacion_leer" ON "propuestas_evaluacion" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "propuestas_evaluacion_crear" ON "propuestas_evaluacion" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "propuestas_evaluacion_resolver" ON "propuestas_evaluacion" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

ALTER TABLE "comentarios_alumno" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "comentarios_alumno" FORCE ROW LEVEL SECURITY;
CREATE POLICY "comentarios_alumno_leer" ON "comentarios_alumno" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "comentarios_alumno_crear" ON "comentarios_alumno" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "comentarios_alumno_resolver" ON "comentarios_alumno" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API: `SELECT` e `INSERT`; `UPDATE` solo del estado, la resolución (y la anulación del comentario) y `actualizado_en`. Sin `DELETE`.
GRANT SELECT, INSERT ON "propuestas_evaluacion" TO "aquagestion_app";
GRANT UPDATE ("estado", "resuelta_por", "resuelta_en", "motivo_rechazo", "actualizado_en") ON "propuestas_evaluacion" TO "aquagestion_app";
GRANT SELECT, INSERT ON "comentarios_alumno" TO "aquagestion_app";
GRANT UPDATE ("estado", "resuelta_por", "resuelta_en", "motivo_rechazo", "anulada_por", "anulada_en", "motivo_anulacion", "actualizado_en")
  ON "comentarios_alumno" TO "aquagestion_app";
