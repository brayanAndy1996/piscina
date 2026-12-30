-- Historia 048a · Colores por academia (D-44.6, D-23, D-29; criterio 9, DR-4). Una fila por academia con los colores que eligió el Superadmin; `NULL` es «por defecto». Tabla propia y no `configuraciones` (la edita el
-- administrador) ni `academias` (solo se escribe como plataforma). Defensas en la base (valen también para el dueño de las tablas):
--   - `apariencias_academia_color_botones_valido` y `apariencias_academia_color_encabezados_valido`: `#` y seis hexadecimales en minúsculas; ningún otro texto llega a las páginas.
-- El contraste no se comprueba aquí: la regla vive en el contrato compartido. Seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y privilegios mínimos del rol de
-- la API: `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`. Prisma no conoce los CHECK, las políticas ni los privilegios: van a mano aquí.
-- Sin datos: ninguna academia tiene colores al migrar. Reversible a mano: quitar la tabla `apariencias_academia`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "apariencias_academia" (
    "academia_id" UUID NOT NULL,
    "color_botones" TEXT,
    "color_encabezados" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "apariencias_academia_pkey" PRIMARY KEY ("academia_id"),
    CONSTRAINT "apariencias_academia_color_botones_valido" CHECK ("color_botones" ~ '^#[0-9a-f]{6}$'),
    CONSTRAINT "apariencias_academia_color_encabezados_valido" CHECK ("color_encabezados" ~ '^#[0-9a-f]{6}$')
);

-- Sin borrado en cascada (DR-10 de 001).
ALTER TABLE "apariencias_academia" ADD CONSTRAINT "apariencias_academia_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "apariencias_academia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "apariencias_academia" FORCE ROW LEVEL SECURITY;
CREATE POLICY "apariencias_academia_leer" ON "apariencias_academia" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "apariencias_academia_crear" ON "apariencias_academia" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "apariencias_academia_actualizar" ON "apariencias_academia" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API (criterio 9): `SELECT`, `INSERT` y `UPDATE`; sin `DELETE`. El `UPDATE` también permite el `FOR UPDATE` del cambio de colores.
GRANT SELECT, INSERT, UPDATE ON "apariencias_academia" TO "aquagestion_app";
