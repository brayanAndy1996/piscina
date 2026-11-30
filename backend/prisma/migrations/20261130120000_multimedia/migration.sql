-- Historia 014a · Multimedia por alumno y mes: fotos, consentimiento de imagen y galería (HU-22, RN-19, RNF-05, D-07, D-23; criterios 1 y 2). Dos cambios:
--   - Tabla nueva `multimedia`: una foto de un alumno en un mes, con quién la subió, su estado y las claves de sus dos archivos (la foto y su miniatura) en `AlmacenArchivos`.
--     Una fila nace `SUBIENDO` (la API la reserva antes de guardar los archivos), pasa a `VISIBLE` (o `DESCARTADA` si la subida no terminó) y de `VISIBLE` a `ELIMINADA`. Los
--     estados solo avanzan: un trigger lo exige también al dueño de la tabla (DT-7). No se borra ninguna fila: el borrado es un cambio de estado y el archivo se borra del almacén.
--   - `consentimientos`: `solicitud_id` admite nulo y nace `registrado_por` (la autorización de uso de imagen que registra recepción, DR-5, no cuelga de ninguna solicitud).
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), los CHECK que no dependen del reloj, los únicos con la academia (criterios 126 y 131 de 001, DT-20), la seguridad a
-- nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y los privilegios mínimos del rol de la API. Prisma no conoce los CHECK, los índices
-- parciales, el trigger, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar la tabla `multimedia`, la función `multimedia_estados` y los tipos `tipo_multimedia` y `estado_multimedia`; en `consentimientos`, quitar los dos CHECK,
-- el índice y `registrado_por` (y borrar antes las filas de recepción) y volver `solicitud_id` a `NOT NULL`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Tipos. La 014b (videos) agrega `VIDEO` a `tipo_multimedia` con `ALTER TYPE … ADD VALUE` (DT-19).
CREATE TYPE "tipo_multimedia" AS ENUM ('FOTO');
CREATE TYPE "estado_multimedia" AS ENUM ('SUBIENDO', 'VISIBLE', 'ELIMINADA', 'DESCARTADA');

-- 3. La tabla `multimedia`.
CREATE TABLE "multimedia" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    -- Quien la subió (administrador o entrenador).
    "subido_por" UUID NOT NULL,
    "tipo" "tipo_multimedia" NOT NULL,
    -- El mes de la foto: el mes en curso de Lima en el momento de reservar la fila (DR-3, DT-10).
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "estado" "estado_multimedia" NOT NULL DEFAULT 'SUBIENDO',
    -- Las claves de los dos archivos en el almacén, con un UUID aleatorio propio (DT-6). Nunca salen en una respuesta.
    "archivo_clave" TEXT NOT NULL,
    "miniatura_clave" TEXT NOT NULL,
    -- El tamaño de la foto guardada (de como mucho 1 600 píxeles de lado mayor).
    "ancho" SMALLINT NOT NULL,
    "alto" SMALLINT NOT NULL,
    -- La `X-Clave-Idempotencia` que mandó la web: un reintento no duplica la foto (criterio 13).
    "clave_idempotencia" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,
    -- Quién y cuándo la eliminó (solo una fila `ELIMINADA`).
    "eliminada_en" TIMESTAMPTZ(3),
    "eliminada_por" UUID,
    -- Cuándo se borraron sus dos archivos del almacén (solo una fila `ELIMINADA` o `DESCARTADA`): nulo mientras falten por borrar.
    "archivos_borrados_en" TIMESTAMPTZ(3),

    CONSTRAINT "multimedia_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "multimedia_mes_valido" CHECK ("mes" BETWEEN 1 AND 12),
    CONSTRAINT "multimedia_anio_valido" CHECK ("anio" BETWEEN 2000 AND 2100),
    CONSTRAINT "multimedia_ancho_valido" CHECK ("ancho" BETWEEN 1 AND 1600),
    CONSTRAINT "multimedia_alto_valido" CHECK ("alto" BETWEEN 1 AND 1600),
    -- Las dos claves son de la academia y del alumno de su propia fila (criterio 1): una fila no puede apuntar al archivo de otro alumno ni de otra academia.
    CONSTRAINT "multimedia_claves_de_su_alumno" CHECK (
      "archivo_clave" LIKE 'academias/' || "academia_id"::text || '/alumnos/' || "alumno_id"::text || '/multimedia/%'
      AND "miniatura_clave" LIKE 'academias/' || "academia_id"::text || '/alumnos/' || "alumno_id"::text || '/multimedia/%'
    ),
    -- `eliminada_en` y `eliminada_por` están si y solo si la fila está `ELIMINADA`.
    CONSTRAINT "multimedia_eliminada_coherente" CHECK (
      ("estado" = 'ELIMINADA' AND "eliminada_en" IS NOT NULL AND "eliminada_por" IS NOT NULL)
      OR ("estado" <> 'ELIMINADA' AND "eliminada_en" IS NULL AND "eliminada_por" IS NULL)
    ),
    -- Los archivos solo se dan por borrados en una fila que ya no se sirve.
    CONSTRAINT "multimedia_archivos_borrados_coherente" CHECK (
      "archivos_borrados_en" IS NULL OR "estado" IN ('ELIMINADA', 'DESCARTADA')
    )
);

-- Llaves de la 001 (criterios 12 y 131): `UNIQUE (academia_id, id)` y, sin borrado en cascada, la academia y las tres llaves compuestas.
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_id_key" UNIQUE ("academia_id", "id");
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_subido_por_fkey" FOREIGN KEY ("academia_id", "subido_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `eliminada_por` nulo la llave no se comprueba (MATCH SIMPLE): una foto que no está eliminada no apunta a nadie.
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_academia_id_eliminada_por_fkey" FOREIGN KEY ("academia_id", "eliminada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Las claves del almacén no se repiten dentro de una academia (DT-20: los únicos llevan la academia, criterios 126 y 131 de 001).
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_archivo_clave_key" UNIQUE ("academia_id", "archivo_clave");
ALTER TABLE "multimedia" ADD CONSTRAINT "multimedia_miniatura_clave_key" UNIQUE ("academia_id", "miniatura_clave");
-- Un reintento con la misma clave de idempotencia del mismo autor no duplica la foto (criterio 13, DT-9): una `DESCARTADA` libera su clave, una `ELIMINADA` no.
CREATE UNIQUE INDEX "multimedia_clave_idempotencia_key" ON "multimedia"("academia_id", "subido_por", "clave_idempotencia") WHERE "estado" <> 'DESCARTADA';

-- Índices de lectura: las fotos visibles de un alumno por mes (la lista, la galería y el límite del mes), las de quien las subió (la llave foránea) y las que esperan a la tarea
-- de limpieza (las `SUBIENDO` y las `ELIMINADA` o `DESCARTADA` con sus archivos sin borrar).
CREATE INDEX "multimedia_academia_id_alumno_id_idx" ON "multimedia"("academia_id", "alumno_id", "anio", "mes") WHERE "estado" IN ('SUBIENDO', 'VISIBLE');
CREATE INDEX "multimedia_academia_id_subido_por_idx" ON "multimedia"("academia_id", "subido_por");
CREATE INDEX "multimedia_pendientes_idx" ON "multimedia"("academia_id", "creado_en")
  WHERE "estado" = 'SUBIENDO' OR ("estado" IN ('ELIMINADA', 'DESCARTADA') AND "archivos_borrados_en" IS NULL);

-- 4. Trigger: los estados solo avanzan (criterio 1, DT-7). BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001);
-- también corre para el dueño de la tabla. Una fila nueva nace `SUBIENDO`, sin `eliminada_*` ni `archivos_borrados_en` (lección de F-1 de la 013). Un `UPDATE` solo puede ser:
--   - `SUBIENDO` → `VISIBLE` o `DESCARTADA`;
--   - `VISIBLE` → `ELIMINADA`, con `eliminada_en` y `eliminada_por`;
--   - poner `archivos_borrados_en` (una sola vez) en una fila `ELIMINADA` o `DESCARTADA`, sin cambiar su estado;
-- y en los tres casos sin cambiar ninguna otra columna salvo `actualizado_en`. Cualquier otro responde 23514 con el nombre de la restricción. El mensaje no lleva datos.
CREATE FUNCTION public.multimedia_estados() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado IS DISTINCT FROM 'SUBIENDO' OR NEW.eliminada_en IS NOT NULL OR NEW.eliminada_por IS NOT NULL OR NEW.archivos_borrados_en IS NOT NULL THEN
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

  IF OLD.estado = 'SUBIENDO' AND NEW.estado IN ('VISIBLE', 'DESCARTADA')
     AND NEW.eliminada_en IS NULL AND NEW.eliminada_por IS NULL AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.estado = 'VISIBLE' AND NEW.estado = 'ELIMINADA'
     AND NEW.eliminada_en IS NOT NULL AND NEW.eliminada_por IS NOT NULL AND NEW.archivos_borrados_en IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.estado IN ('ELIMINADA', 'DESCARTADA') AND NEW.estado = OLD.estado
     AND OLD.archivos_borrados_en IS NULL AND NEW.archivos_borrados_en IS NOT NULL
     AND NEW.eliminada_en IS NOT DISTINCT FROM OLD.eliminada_en
     AND NEW.eliminada_por IS NOT DISTINCT FROM OLD.eliminada_por THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Esa foto no puede cambiar así' USING ERRCODE = 'check_violation', CONSTRAINT = 'multimedia_estados';
END
$$;
REVOKE ALL ON FUNCTION public.multimedia_estados() FROM PUBLIC;

CREATE TRIGGER "multimedia_estados" BEFORE INSERT OR UPDATE ON "multimedia"
  FOR EACH ROW EXECUTE FUNCTION public.multimedia_estados();

-- 5. `consentimientos`: la autorización de uso de imagen que registra recepción no cuelga de ninguna solicitud (DR-5, criterio 2). Las filas que ya existen no cambian: todas
-- tienen su solicitud y quedan con `registrado_por` nulo.
ALTER TABLE "consentimientos" ALTER COLUMN "solicitud_id" DROP NOT NULL;
ALTER TABLE "consentimientos" ADD COLUMN "registrado_por" UUID;
ALTER TABLE "consentimientos" ADD CONSTRAINT "consentimientos_academia_id_registrado_por_fkey" FOREIGN KEY ("academia_id", "registrado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Exactamente uno de los dos orígenes: la inscripción (con su solicitud) o recepción (con quien lo registró), y recepción solo registra el uso de imagen.
ALTER TABLE "consentimientos" ADD CONSTRAINT "consentimientos_origen" CHECK (("solicitud_id" IS NULL) <> ("registrado_por" IS NULL));
ALTER TABLE "consentimientos" ADD CONSTRAINT "consentimientos_recepcion_solo_imagen" CHECK ("registrado_por" IS NULL OR "tipo" = 'IMAGEN');
-- El consentimiento vigente: el `IMAGEN` más reciente del alumno (DT-12).
CREATE INDEX "consentimientos_academia_id_alumno_id_tipo_aceptado_en_idx" ON "consentimientos"("academia_id", "alumno_id", "tipo", "aceptado_en");

-- 6. Seguridad a nivel de fila: activada y forzada en `multimedia`. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE:
-- una foto no se borra de la tabla (queda `ELIMINADA` o `DESCARTADA`).
ALTER TABLE "multimedia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "multimedia" FORCE ROW LEVEL SECURITY;
CREATE POLICY "multimedia_leer" ON "multimedia" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "multimedia_crear" ON "multimedia" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "multimedia_modificar" ON "multimedia" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API (criterio 1): `SELECT` e `INSERT`; `UPDATE` solo del estado, de quién y cuándo la eliminó, de cuándo se borraron sus archivos y de
-- `actualizado_en`. Sin `DELETE`. `consentimientos` no cambia: `SELECT` e `INSERT` cubren la columna nueva y sigue siendo evidencia que solo se agrega.
GRANT SELECT, INSERT ON "multimedia" TO "aquagestion_app";
GRANT UPDATE ("estado", "eliminada_en", "eliminada_por", "archivos_borrados_en", "actualizado_en") ON "multimedia" TO "aquagestion_app";
