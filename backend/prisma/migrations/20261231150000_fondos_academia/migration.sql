-- Historia 048b · Imágenes de fondo por academia (D-44.7, D-23, D-29; criterio 21, DR-4). Una fila por academia y forma (`escritorio` o `celular`) con la imagen vigente: el archivo vive en el almacén
-- (`academias/{academia_id}/fondos/{forma}-{version}.jpg`) y aquí solo se guarda a cuál apunta. Una fila con `clave` nula es una forma sin imagen. Defensas en la base (valen también para el dueño de las tablas):
--   - `fondos_academia_forma_valida`: la forma es `escritorio` o `celular`.
--   - `fondos_academia_en_bloque`: las cinco columnas de la imagen (`clave`, `version`, `ancho`, `alto`, `bytes`) son todas nulas o ninguna.
--   - `fondos_academia_clave_valida`: la clave es exactamente `'academias/' || academia_id || '/fondos/' || forma || '-' || version || '.jpg'`: no apunta al archivo de otra academia, de la otra forma ni de otro tipo.
--   - `fondos_academia_medidas_validas`: `ancho` y `alto` de 1 a 1920; `bytes` mayor que 0.
-- Seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y privilegios mínimos del rol de la API: `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`. Prisma no conoce los CHECK,
-- las políticas ni los privilegios: van a mano aquí.
-- Sin datos: ninguna academia tiene imágenes al migrar. Reversible a mano: quitar la tabla `fondos_academia`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "fondos_academia" (
    "academia_id" UUID NOT NULL,
    "forma" TEXT NOT NULL,
    "clave" TEXT,
    "version" UUID,
    "ancho" INTEGER,
    "alto" INTEGER,
    "bytes" INTEGER,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fondos_academia_pkey" PRIMARY KEY ("academia_id", "forma"),
    CONSTRAINT "fondos_academia_forma_valida" CHECK ("forma" IN ('escritorio', 'celular')),
    -- Todas nulas (sin imagen) o ninguna. Cada rama es verdadera o falsa, nunca nula: una columna suelta en nulo no pasa.
    CONSTRAINT "fondos_academia_en_bloque" CHECK (
      ("clave" IS NULL AND "version" IS NULL AND "ancho" IS NULL AND "alto" IS NULL AND "bytes" IS NULL)
      OR ("clave" IS NOT NULL AND "version" IS NOT NULL AND "ancho" IS NOT NULL AND "alto" IS NOT NULL AND "bytes" IS NOT NULL)
    ),
    -- La clave la arma el servidor y queda atada a la academia, la forma y la versión de la propia fila. Con una columna nula la comparación es nula y el CHECK pasa: lo atrapa `fondos_academia_en_bloque`.
    CONSTRAINT "fondos_academia_clave_valida" CHECK (
      "clave" = 'academias/' || "academia_id"::text || '/fondos/' || "forma" || '-' || "version"::text || '.jpg'
    ),
    CONSTRAINT "fondos_academia_medidas_validas" CHECK (
      "ancho" BETWEEN 1 AND 1920 AND "alto" BETWEEN 1 AND 1920 AND "bytes" > 0
    )
);

-- Sin borrado en cascada (DR-10 de 001).
ALTER TABLE "fondos_academia" ADD CONSTRAINT "fondos_academia_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "fondos_academia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fondos_academia" FORCE ROW LEVEL SECURITY;
CREATE POLICY "fondos_academia_leer" ON "fondos_academia" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "fondos_academia_crear" ON "fondos_academia" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "fondos_academia_actualizar" ON "fondos_academia" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API (criterio 21): `SELECT`, `INSERT` y `UPDATE`; sin `DELETE`. El `UPDATE` también permite el `FOR UPDATE` de la subida y del quitar.
GRANT SELECT, INSERT, UPDATE ON "fondos_academia" TO "aquagestion_app";
