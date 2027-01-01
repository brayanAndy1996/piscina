-- Historia 049 · Límite de alumnos por academia (D-44.10, D-45, D-23, D-29; criterios 2 y 5 d, DR-1). Una fila por academia como mucho con el límite que pone el Superadmin; sin fila o con `limite` nulo, la
-- academia no tiene límite. Tabla propia y no `academias` (solo se escribe como plataforma, y el cambio y su auditoría en la academia van en la misma transacción) ni `configuraciones` (la edita el
-- administrador). Defensas en la base (valen también para el dueño de las tablas):
--   - `limites_alumnos_limite_valido`: el límite va de 1 a 100 000, o es nulo.
-- Seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y privilegios mínimos del rol de la API: `SELECT`, `INSERT` y `UPDATE` solo de `limite` y
-- `actualizado_en`, sin `DELETE`. Ninguna función ni vista. Prisma no conoce los CHECK, las políticas ni los privilegios: van a mano aquí.
-- Sin datos: ninguna academia tiene límite al migrar. Reversible a mano: quitar la tabla `limites_alumnos`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "limites_alumnos" (
    "academia_id" UUID NOT NULL,
    "limite" INTEGER,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "limites_alumnos_pkey" PRIMARY KEY ("academia_id"),
    CONSTRAINT "limites_alumnos_limite_valido" CHECK ("limite" BETWEEN 1 AND 100000)
);

-- Sin borrado en cascada (DR-10 de 001).
ALTER TABLE "limites_alumnos" ADD CONSTRAINT "limites_alumnos_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "limites_alumnos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "limites_alumnos" FORCE ROW LEVEL SECURITY;
CREATE POLICY "limites_alumnos_leer" ON "limites_alumnos" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "limites_alumnos_crear" ON "limites_alumnos" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "limites_alumnos_actualizar" ON "limites_alumnos" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API (criterio 5 d): sin `DELETE`; el `UPDATE`, solo de las dos columnas que cambian.
GRANT SELECT, INSERT ON "limites_alumnos" TO "aquagestion_app";
GRANT UPDATE ("limite", "actualizado_en") ON "limites_alumnos" TO "aquagestion_app";
