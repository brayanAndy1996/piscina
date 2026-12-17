-- Historia 022a · Logo de la academia (D-22, D-23, D-29; criterios 1 y 2, DT-1). Una fila por academia con su logo vigente: el archivo vive en el almacén (`academias/{academia_id}/logo/logo-{version}.png`)
-- y aquí solo se guarda a cuál apunta. Una fila con `clave` nula es una academia sin logo. Defensas en la base (valen también para el dueño de las tablas):
--   - `logos_academia_en_bloque`: las cinco columnas del logo (`clave`, `version`, `ancho`, `alto`, `bytes`) son todas nulas o ninguna.
--   - `logos_academia_clave_valida`: la clave es exactamente `'academias/' || academia_id || '/logo/logo-' || version || '.png'`: no apunta al archivo de otra academia ni a una foto o comprobante.
--   - `logos_academia_medidas_validas`: `ancho` y `alto` de 1 a 512; `bytes` mayor que 0.
-- Llave compuesta (academia_id, actualizado_por) → usuarios (academia_id, id) (criterio 12 de 001), seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y
-- privilegios mínimos del rol de la API: `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`. Prisma no conoce los CHECK, las políticas ni los privilegios: van a mano aquí.
-- Sin datos: ninguna academia tiene logo al migrar. Reversible a mano: quitar la tabla `logos_academia`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "logos_academia" (
    "academia_id" UUID NOT NULL,
    "clave" TEXT,
    "version" UUID,
    "ancho" INTEGER,
    "alto" INTEGER,
    "bytes" INTEGER,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_por" UUID,

    CONSTRAINT "logos_academia_pkey" PRIMARY KEY ("academia_id"),
    -- Todas nulas (academia sin logo) o ninguna. Cada rama es verdadera o falsa, nunca nula: una columna suelta en nulo no pasa.
    CONSTRAINT "logos_academia_en_bloque" CHECK (
      ("clave" IS NULL AND "version" IS NULL AND "ancho" IS NULL AND "alto" IS NULL AND "bytes" IS NULL)
      OR ("clave" IS NOT NULL AND "version" IS NOT NULL AND "ancho" IS NOT NULL AND "alto" IS NOT NULL AND "bytes" IS NOT NULL)
    ),
    -- La clave la arma el servidor y queda atada a la academia y a la versión de la propia fila. Con una columna nula la comparación es nula y el CHECK pasa: lo atrapa `logos_academia_en_bloque`.
    CONSTRAINT "logos_academia_clave_valida" CHECK (
      "clave" = 'academias/' || "academia_id"::text || '/logo/logo-' || "version"::text || '.png'
    ),
    CONSTRAINT "logos_academia_medidas_validas" CHECK (
      "ancho" BETWEEN 1 AND 512 AND "alto" BETWEEN 1 AND 512 AND "bytes" > 0
    )
);

-- Sin borrado en cascada (DR-10 de 001). Llave compuesta al usuario de la misma academia.
ALTER TABLE "logos_academia" ADD CONSTRAINT "logos_academia_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "logos_academia" ADD CONSTRAINT "logos_academia_academia_id_actualizado_por_fkey" FOREIGN KEY ("academia_id", "actualizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "logos_academia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "logos_academia" FORCE ROW LEVEL SECURITY;
CREATE POLICY "logos_academia_leer" ON "logos_academia" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "logos_academia_crear" ON "logos_academia" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "logos_academia_actualizar" ON "logos_academia" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API (criterio 1): `SELECT`, `INSERT` y `UPDATE`; sin `DELETE`. El `UPDATE` también permite el `FOR UPDATE` de la subida y del quitar.
GRANT SELECT, INSERT, UPDATE ON "logos_academia" TO "aquagestion_app";
