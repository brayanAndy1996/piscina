-- Historia 047a · La foto del entrenador (D-44 punto 2, D-45 punto 12, D-23; criterio 1): tabla `fotos_entrenadores`, una fila por entrenador con foto. Sin fila es «sin foto», así que todas
-- las columnas son obligatorias. Llave primaria `(academia_id, entrenador_id)`, llaves compuestas a `usuarios` sin cascada, seguridad a nivel de fila activada y forzada y privilegios mínimos
-- del rol de la API. No toca otras tablas ni convierte datos.
-- Prisma no conoce el CHECK, la política ni los privilegios: van a mano aquí.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla. El CHECK ata la clave del archivo a su academia, su entrenador y su versión, también para el dueño de las tablas: una fila no puede apuntar a la carpeta de otro.
CREATE TABLE "fotos_entrenadores" (
    "academia_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "clave" TEXT NOT NULL,
    "version" UUID NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_por" UUID NOT NULL,

    CONSTRAINT "fotos_entrenadores_pkey" PRIMARY KEY ("academia_id", "entrenador_id"),
    CONSTRAINT "fotos_entrenadores_clave" CHECK (
      "clave" = 'academias/' || "academia_id"::text || '/entrenadores/' || "entrenador_id"::text || '/foto-' || "version"::text || '.jpg'
    )
);

-- 3. Llaves foráneas compuestas, sin cascada.
ALTER TABLE "fotos_entrenadores" ADD CONSTRAINT "fotos_entrenadores_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "fotos_entrenadores" ADD CONSTRAINT "fotos_entrenadores_entrenador_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "fotos_entrenadores" ADD CONSTRAINT "fotos_entrenadores_actualizado_por_fkey" FOREIGN KEY ("academia_id", "actualizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 4. Seguridad a nivel de fila: activada y forzada, con la política de la forma de la 001. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29).
ALTER TABLE "fotos_entrenadores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fotos_entrenadores" FORCE ROW LEVEL SECURITY;
CREATE POLICY "fotos_entrenadores_academia" ON "fotos_entrenadores" FOR ALL
  USING ("academia_id" = public.app_academia_actual()) WITH CHECK ("academia_id" = public.app_academia_actual());

-- 5. Privilegios mínimos del rol de la API: `SELECT` e `INSERT`; `UPDATE` solo de la clave, la versión y quién y cuándo. Sin `DELETE`.
GRANT SELECT, INSERT ON "fotos_entrenadores" TO "aquagestion_app";
GRANT UPDATE ("clave", "version", "actualizado_en", "actualizado_por") ON "fotos_entrenadores" TO "aquagestion_app";
