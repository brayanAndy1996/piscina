-- Historia 038b · Cupo por hora (D-43 punto 9, D-23; criterio 16). La piscina tiene un cupo por hora, igual de lunes a sábado, para todos los niveles y planes; la clase deja de tener aforo.
--   - `cupos_por_hora`: una fila por academia y hora (`academia_id`, `hora_inicio`); `cupo` de 1 a 500 o nulo (cerrada). Una hora sin fila también está cerrada. No se inventan cupos: todas las horas nacen cerradas.
--     La fila es además el bloqueo del cupo (`bloquearHorasParaCupo`): nadie la borra.
--   - `clases` pierde `aforo` (y con la columna, su CHECK y su privilegio).
-- Llave compuesta (academia_id, actualizado_por) → usuarios (academia_id, id) (criterio 12 de 001), seguridad a nivel de fila activada y forzada (criterio 132) y privilegios mínimos del rol de la API:
-- `SELECT`, `INSERT` y `UPDATE` solo de `cupo`, `actualizado_por` y `actualizado_en`; sin `DELETE`. Prisma no conoce los CHECK, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: DROP TABLE "cupos_por_hora" y volver a agregar `clases.aforo` con su CHECK y su privilegio (los valores de aforo se pierden).

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "cupos_por_hora" (
    "academia_id" UUID NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    -- Nulo: hora cerrada.
    "cupo" SMALLINT,
    "actualizado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cupos_por_hora_pkey" PRIMARY KEY ("academia_id", "hora_inicio"),
    CONSTRAINT "cupos_por_hora_cupo_rango" CHECK ("cupo" IS NULL OR "cupo" BETWEEN 1 AND 500),
    CONSTRAINT "cupos_por_hora_hora_inicio_bloque" CHECK (
      "hora_inicio" = ANY (ARRAY['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']::time(0)[])
    )
);

-- Sin borrado en cascada (DR-10 de 001). Llave compuesta al usuario de la misma academia.
ALTER TABLE "cupos_por_hora" ADD CONSTRAINT "cupos_por_hora_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cupos_por_hora" ADD CONSTRAINT "cupos_por_hora_academia_id_actualizado_por_fkey" FOREIGN KEY ("academia_id", "actualizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "cupos_por_hora" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cupos_por_hora" FORCE ROW LEVEL SECURITY;
CREATE POLICY "cupos_por_hora_leer" ON "cupos_por_hora" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "cupos_por_hora_crear" ON "cupos_por_hora" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "cupos_por_hora_actualizar" ON "cupos_por_hora" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API: `SELECT`, `INSERT` y el `UPDATE` de tres columnas (que también permite el `FOR UPDATE` del bloqueo); sin `DELETE`.
GRANT SELECT, INSERT ON "cupos_por_hora" TO "aquagestion_app";
GRANT UPDATE ("cupo", "actualizado_por", "actualizado_en") ON "cupos_por_hora" TO "aquagestion_app";

-- 5. La clase ya no tiene aforo: la columna se lleva su CHECK (`clases_aforo_rango`) y su privilegio de columna.
ALTER TABLE "clases" DROP COLUMN "aforo";
