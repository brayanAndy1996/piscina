-- Historia 041b · Fotos con aprobación (D-43, RNF-05; criterios 36 y 47). En `multimedia`:
--   - Tres columnas: quién resolvió la foto (`resuelta_por`, `resuelta_en`) y el motivo del rechazo (`motivo_rechazo`).
--   - Los estados solo avanzan: `SUBIENDO` → `PENDIENTE` (la sube un entrenador), `VISIBLE` (la sube el administrador) o `DESCARTADA`; `PENDIENTE` → `VISIBLE`, `RECHAZADA` o
--     `ELIMINADA`; `VISIBLE` → `ELIMINADA`. Nada vuelve a `PENDIENTE` ni se resuelve dos veces. Una `RECHAZADA` pierde sus archivos (`archivos_borrados_en`) y conserva la fila.
--   - Los índices parciales que nombran estados suman `PENDIENTE` (el límite del mes) y `RECHAZADA` (la limpieza); uno nuevo para la bandeja.
-- Las fotos `VISIBLE` que ya existen quedan con su autor como quien las resolvió, en el momento en que se subieron. Las ya `ELIMINADA` no cambian.
-- Reversible a mano (salvo los valores del enumerado): volver a la versión anterior de `multimedia_estados` y de los CHECK e índices, y quitar la llave y las tres columnas.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Columnas y llave compuesta (con `resuelta_por` nulo la llave no se comprueba, MATCH SIMPLE).
ALTER TABLE "multimedia"
  ADD COLUMN "resuelta_por" UUID,
  ADD COLUMN "resuelta_en" TIMESTAMPTZ(3),
  ADD COLUMN "motivo_rechazo" TEXT;
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_resuelta_por_fkey" FOREIGN KEY ("academia_id", "resuelta_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Las fotos visibles que ya existen: resueltas por su autor cuando se subieron. La migración corre con el dueño y sin contexto de academia, y la tabla tiene la RLS forzada:
-- se desactivan `FORCE ROW LEVEL SECURITY` y el trigger de estados solo alrededor de este `UPDATE` (todo en la misma transacción de la migración).
ALTER TABLE "multimedia" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "multimedia" DISABLE TRIGGER "multimedia_estados";
UPDATE "multimedia" SET "resuelta_por" = "subido_por", "resuelta_en" = "creado_en" WHERE "estado" = 'VISIBLE';
ALTER TABLE "multimedia" ENABLE TRIGGER "multimedia_estados";
ALTER TABLE "multimedia" FORCE ROW LEVEL SECURITY;
-- Las comprobaciones diferidas de la llave nueva se cierran aquí: con ellas pendientes, PostgreSQL no deja seguir alterando la tabla.
SET CONSTRAINTS ALL IMMEDIATE;

-- 4. CHECK de la resolución: quién y cuándo van juntos; una `VISIBLE` los tiene; una `RECHAZADA`, además, el motivo (de 3 a 200); `PENDIENTE`, `SUBIENDO` y `DESCARTADA`, nada.
-- Una `ELIMINADA` conserva lo que tenía: la aprobación si venía de `VISIBLE`, nada si venía de `PENDIENTE` (o si se eliminó antes de esta migración).
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_resolucion_coherente" CHECK (
  ("estado" IN ('SUBIENDO', 'PENDIENTE', 'DESCARTADA') AND "resuelta_por" IS NULL AND "resuelta_en" IS NULL AND "motivo_rechazo" IS NULL)
  OR ("estado" = 'VISIBLE' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL AND "motivo_rechazo" IS NULL)
  OR ("estado" = 'RECHAZADA' AND "resuelta_por" IS NOT NULL AND "resuelta_en" IS NOT NULL
      AND "motivo_rechazo" IS NOT NULL AND char_length("motivo_rechazo") BETWEEN 3 AND 200)
  OR ("estado" = 'ELIMINADA' AND ("resuelta_por" IS NULL) = ("resuelta_en" IS NULL) AND "motivo_rechazo" IS NULL)
);
-- Los archivos solo se dan por borrados en una fila que ya no se sirve (ahora también la rechazada).
ALTER TABLE "multimedia" DROP CONSTRAINT "multimedia_archivos_borrados_coherente";
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_archivos_borrados_coherente" CHECK (
  "archivos_borrados_en" IS NULL OR "estado" IN ('ELIMINADA', 'DESCARTADA', 'RECHAZADA')
);

-- 5. Índices parciales que nombran estados: el de las fotos de un alumno por mes suma `PENDIENTE` (cuentan en el límite del mes); la cola de limpieza, `RECHAZADA`. El de la
-- bandeja: las pendientes de la academia de la más antigua a la más nueva.
DROP INDEX "multimedia_academia_id_alumno_id_idx";
CREATE INDEX "multimedia_academia_id_alumno_id_idx" ON "multimedia"("academia_id", "alumno_id", "anio", "mes") WHERE "estado" IN ('SUBIENDO', 'PENDIENTE', 'VISIBLE');
DROP INDEX "multimedia_pendientes_idx";
CREATE INDEX "multimedia_pendientes_idx" ON "multimedia"("academia_id", "creado_en")
  WHERE "estado" = 'SUBIENDO' OR ("estado" IN ('ELIMINADA', 'DESCARTADA', 'RECHAZADA') AND "archivos_borrados_en" IS NULL);
CREATE INDEX "multimedia_por_aprobar_idx" ON "multimedia"("academia_id", "creado_en", "id") WHERE "estado" = 'PENDIENTE';

-- 6. Nueva versión del trigger de estados (criterio 36). Misma firma, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC (lo conserva `CREATE OR REPLACE`); también
-- corre para el dueño. Una fila nueva nace `SUBIENDO` y sin resolver. Un `UPDATE` solo puede ser una de las transiciones de abajo, o anotar una vez `archivos_borrados_en` en una
-- fila `ELIMINADA`, `DESCARTADA` o `RECHAZADA`; en todos los casos sin tocar ninguna otra columna salvo `actualizado_en`. Cualquier otro responde 23514. El mensaje no lleva datos.
CREATE OR REPLACE FUNCTION public.multimedia_estados() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_sin_resolver boolean;
  v_resuelta boolean;
  v_resolucion_igual boolean;
  v_sin_eliminar boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado IS DISTINCT FROM 'SUBIENDO' OR NEW.eliminada_en IS NOT NULL OR NEW.eliminada_por IS NOT NULL OR NEW.archivos_borrados_en IS NOT NULL
       OR NEW.resuelta_por IS NOT NULL OR NEW.resuelta_en IS NOT NULL OR NEW.motivo_rechazo IS NOT NULL THEN
      RAISE EXCEPTION 'Una foto nueva nace SUBIENDO' USING ERRCODE = 'check_violation', CONSTRAINT = 'multimedia_estados';
    END IF;
    RETURN NEW;
  END IF;

  -- Las columnas que nunca cambian.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.academia_id IS DISTINCT FROM OLD.academia_id
     OR NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.subido_por IS DISTINCT FROM OLD.subido_por
     OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.anio IS DISTINCT FROM OLD.anio
     OR NEW.mes IS DISTINCT FROM OLD.mes
     OR NEW.archivo_clave IS DISTINCT FROM OLD.archivo_clave
     OR NEW.miniatura_clave IS DISTINCT FROM OLD.miniatura_clave
     OR NEW.ancho IS DISTINCT FROM OLD.ancho
     OR NEW.alto IS DISTINCT FROM OLD.alto
     OR NEW.clave_idempotencia IS DISTINCT FROM OLD.clave_idempotencia
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en THEN
    RAISE EXCEPTION 'Una foto solo cambia de estado' USING ERRCODE = 'check_violation', CONSTRAINT = 'multimedia_estados';
  END IF;

  v_sin_resolver := NEW.resuelta_por IS NULL AND NEW.resuelta_en IS NULL AND NEW.motivo_rechazo IS NULL;
  v_resuelta := NEW.resuelta_por IS NOT NULL AND NEW.resuelta_en IS NOT NULL;
  v_resolucion_igual := NEW.resuelta_por IS NOT DISTINCT FROM OLD.resuelta_por
    AND NEW.resuelta_en IS NOT DISTINCT FROM OLD.resuelta_en
    AND NEW.motivo_rechazo IS NOT DISTINCT FROM OLD.motivo_rechazo;
  v_sin_eliminar := NEW.eliminada_en IS NULL AND NEW.eliminada_por IS NULL;

  -- La subida termina.
  IF OLD.estado = 'SUBIENDO' AND NEW.estado IN ('PENDIENTE', 'DESCARTADA')
     AND v_sin_resolver AND v_sin_eliminar AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  -- Queda visible: la sube el administrador o la aprueba recepción, siempre con quién y cuándo.
  IF OLD.estado IN ('SUBIENDO', 'PENDIENTE') AND NEW.estado = 'VISIBLE'
     AND v_resuelta AND NEW.motivo_rechazo IS NULL AND v_sin_eliminar AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  -- La rechaza recepción, con su motivo.
  IF OLD.estado = 'PENDIENTE' AND NEW.estado = 'RECHAZADA'
     AND v_resuelta AND NEW.motivo_rechazo IS NOT NULL AND v_sin_eliminar AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  -- La borran: la resolución que tenía no se toca.
  IF OLD.estado IN ('PENDIENTE', 'VISIBLE') AND NEW.estado = 'ELIMINADA'
     AND NEW.eliminada_en IS NOT NULL AND NEW.eliminada_por IS NOT NULL AND v_resolucion_igual AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  -- Se anota que sus archivos ya se borraron.
  IF OLD.estado IN ('ELIMINADA', 'DESCARTADA', 'RECHAZADA') AND NEW.estado = OLD.estado
     AND OLD.archivos_borrados_en IS NULL AND NEW.archivos_borrados_en IS NOT NULL
     AND v_resolucion_igual
     AND NEW.eliminada_en IS NOT DISTINCT FROM OLD.eliminada_en
     AND NEW.eliminada_por IS NOT DISTINCT FROM OLD.eliminada_por THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Esa foto no puede cambiar así' USING ERRCODE = 'check_violation', CONSTRAINT = 'multimedia_estados';
END
$$;

-- 7. Privilegios mínimos del rol de la API: además de lo de la 014, puede escribir la resolución.
GRANT UPDATE ("resuelta_por", "resuelta_en", "motivo_rechazo") ON "multimedia" TO "aquagestion_app";
