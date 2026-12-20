-- Historia 031b · Apertura anticipada del mes siguiente (D-40, D-06, D-23; criterio 14). Una fila por academia y mes con la fecha desde la que se abre la inscripción de ese mes (`abre_el`, un día del
-- mes anterior). `abre_el` nula equivale a «sin apertura»: quitar la apertura no borra la fila (el rol de la API no tiene `DELETE`), solo deja `abre_el` en nulo.
--   - `aperturas_mes_valido`: `mes` de 1 a 12 y `anio` de 2000 a 2100.
--   - `aperturas_abre_el_mes_anterior`: `abre_el`, si no es nula, es un día del mes anterior a (`anio`, `mes`). Solo trabaja con `date`, así que no depende de la zona horaria de la sesión. Con un `mes` fuera de
--     rango no calcula nada (lo rechaza `aperturas_mes_valido`), para que el error sea siempre 23514 y no una fecha inválida (22008).
-- Llave compuesta (academia_id, actualizado_por) → usuarios (academia_id, id) (criterio 12 de 001), seguridad a nivel de fila activada y forzada (políticas de la forma que exige la 001, criterio 132) y
-- privilegios mínimos del rol de la API: `SELECT`, `INSERT` y `UPDATE` solo de `abre_el`, `actualizado_por` y `actualizado_en`; sin `DELETE`. Prisma no conoce los CHECK, las políticas ni los privilegios:
-- van a mano aquí. Sin datos: ninguna academia tiene apertura al migrar. Reversible a mano: DROP TABLE "aperturas_inscripcion".

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "aperturas_inscripcion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    -- Un día de Lima (`date`, sin zona, RNF-12) del mes anterior a (`anio`, `mes`); nulo: sin apertura.
    "abre_el" DATE,
    "actualizado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aperturas_inscripcion_pkey" PRIMARY KEY ("id"),
    -- Llave compuesta de la forma de 001 (criterio 12 y 131): toda tabla con `academia_id` e `id` es única por (`academia_id`, `id`).
    CONSTRAINT "aperturas_inscripcion_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- Una fila por academia y mes: la API traduce el 23505 de dos `PUT` a la vez sobre un mes sin fila.
    CONSTRAINT "aperturas_inscripcion_academia_id_anio_mes_key" UNIQUE ("academia_id", "anio", "mes"),
    CONSTRAINT "aperturas_mes_valido" CHECK ("mes" BETWEEN 1 AND 12 AND "anio" BETWEEN 2000 AND 2100),
    CONSTRAINT "aperturas_abre_el_mes_anterior" CHECK (
      "abre_el" IS NULL
      OR CASE
           WHEN "mes" BETWEEN 1 AND 12 AND "anio" BETWEEN 1 AND 9999
             THEN "abre_el" >= (make_date("anio"::int, "mes"::int, 1) - interval '1 month')::date
              AND "abre_el" < make_date("anio"::int, "mes"::int, 1)
           ELSE false
         END
    )
);

-- Sin borrado en cascada (DR-10 de 001). Llave compuesta al usuario de la misma academia.
ALTER TABLE "aperturas_inscripcion" ADD CONSTRAINT "aperturas_inscripcion_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "aperturas_inscripcion" ADD CONSTRAINT "aperturas_inscripcion_academia_id_actualizado_por_fkey" FOREIGN KEY ("academia_id", "actualizado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 3. Seguridad a nivel de fila: activada y forzada, con la forma de la 001 (criterio 132). Solo cuenta la academia del contexto (D-29). Sin política de DELETE.
ALTER TABLE "aperturas_inscripcion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "aperturas_inscripcion" FORCE ROW LEVEL SECURITY;
CREATE POLICY "aperturas_inscripcion_leer" ON "aperturas_inscripcion" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "aperturas_inscripcion_crear" ON "aperturas_inscripcion" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "aperturas_inscripcion_actualizar" ON "aperturas_inscripcion" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 4. Privilegios mínimos del rol de la API (criterio 14): `SELECT`, `INSERT` y el `UPDATE` de tres columnas; sin `DELETE`. El `UPDATE` por columna también permite el `FOR UPDATE` del `PUT`.
GRANT SELECT, INSERT ON "aperturas_inscripcion" TO "aquagestion_app";
GRANT UPDATE ("abre_el", "actualizado_por", "actualizado_en") ON "aperturas_inscripcion" TO "aquagestion_app";
