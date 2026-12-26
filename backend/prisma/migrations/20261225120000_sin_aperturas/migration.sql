-- Historia 039c · Varios meses y meses futuros (D-43 punto 6; D-23; criterios 41 y 45). Se retiran las aperturas de la inscripción y los días de prioridad, y «Liberar meses» queda
-- marcado en la matrícula:
--   - se borra `aperturas_inscripcion` (con sus políticas y privilegios) y la clave `dias_prioridad_renovacion` de `configuraciones`;
--   - `matriculas.liberada_en` (nula; solo en una `CANCELADA` por «Liberar meses», DT-15): la escribe un disparador, así la app no gana ningún privilegio;
--   - índice de la base de la prioridad (las mensualidades pagadas de un alumno) y de las liberaciones.
-- No convierte datos y no exige recrear la base. Prisma no conoce los CHECK, los índices parciales ni los disparadores: van a mano aquí.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Sin aperturas (criterio 41).
DROP TABLE "aperturas_inscripcion";

-- 3. Sin días de prioridad (criterio 41; DT-11). La tabla tiene la RLS forzada y la migración corre sin contexto de academia: se levanta solo para borrar.
ALTER TABLE "configuraciones" NO FORCE ROW LEVEL SECURITY;
DELETE FROM "configuraciones" WHERE "clave" = 'dias_prioridad_renovacion';
ALTER TABLE "configuraciones" FORCE ROW LEVEL SECURITY;

-- 4. «Liberar meses» (criterio 45; DT-15). Un rechazo y una cancelación también dejan la matrícula `CANCELADA`, pero conservan la prioridad: `liberada_en` distingue la liberación.
ALTER TABLE "matriculas" ADD COLUMN "liberada_en" TIMESTAMPTZ(3);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_liberada_cancelada" CHECK ("liberada_en" IS NULL OR "estado" = 'CANCELADA');

-- Solo «Liberar meses» pasa una matrícula de `VIGENTE` a `CANCELADA` (un pago confirmado no se deshace): en esa transición la marca queda con el `actualizado_en` de la misma sentencia, que
-- la app escribe con su reloj (el mismo que escribe `creado_en`, contra el que se compara). La app no tiene `UPDATE` de `liberada_en`. SECURITY INVOKER y sin más valores propios que
-- search_path (criterio 124 de 001).
CREATE FUNCTION public.matriculas_marcar_liberada() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.liberada_en := NEW.actualizado_en;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.matriculas_marcar_liberada() FROM PUBLIC;

CREATE TRIGGER "matriculas_marcar_liberada" BEFORE UPDATE OF "actualizado_en" ON "matriculas"
  FOR EACH ROW WHEN (OLD."estado" = 'VIGENTE' AND NEW."estado" = 'CANCELADA')
  EXECUTE FUNCTION public.matriculas_marcar_liberada();

-- 5. Índices de la prioridad de los meses futuros (criterios 32 a 34): las mensualidades pagadas de un alumno y sus liberaciones.
CREATE INDEX "matriculas_pagadas_por_alumno_idx" ON "matriculas"("academia_id", "alumno_id", "anio", "mes") WHERE "estado" = 'VIGENTE';
CREATE INDEX "matriculas_liberadas_por_alumno_idx" ON "matriculas"("academia_id", "alumno_id") WHERE "liberada_en" IS NOT NULL;
