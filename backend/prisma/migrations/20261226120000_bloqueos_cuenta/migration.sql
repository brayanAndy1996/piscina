-- Historia 043a · Bloqueo de la cuenta por falta de pago (D-43 punto 20; D-23; criterio 13). El bloqueo se calcula en cada petición con el reloj (DT-1); solo se guarda una fila cuando alguien
-- bloqueado paga, para que la cuenta siga cerrada hasta que recepción la reactive:
--   - `bloqueos_cuenta`: como mucho una fila abierta (`reactivada_en` nula) por alumno; se cierra una sola vez, con quién y cuándo, y un bloqueo cerrado no cambia (trigger, también para el dueño).
-- Llaves compuestas (academia_id, …) (criterio 12 de 001), seguridad a nivel de fila activada y forzada y privilegios mínimos del rol de la API. Prisma no conoce los CHECK, el índice parcial, el
-- trigger, las políticas ni los privilegios: van a mano aquí. Suma además el índice de los pagos en revisión por alumno. No convierte datos. Reversible a mano: borrar la tabla, su función y el índice.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La tabla.
CREATE TABLE "bloqueos_cuenta" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    -- El día de Lima desde el que la cuenta está bloqueada y el último día que tenía pagado entonces (nulo si no tenía meses pagados).
    "bloqueada_desde" DATE NOT NULL,
    "pagado_hasta" DATE,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reactivada_en" TIMESTAMPTZ(3),
    "reactivada_por" UUID,

    CONSTRAINT "bloqueos_cuenta_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bloqueos_cuenta_academia_id_id_key" UNIQUE ("academia_id", "id"),
    -- Cerrar exige quién y cuándo.
    CONSTRAINT "bloqueos_cuenta_cierre_completo" CHECK (("reactivada_en" IS NULL) = ("reactivada_por" IS NULL))
);

ALTER TABLE "bloqueos_cuenta" ADD CONSTRAINT "bloqueos_cuenta_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "bloqueos_cuenta" ADD CONSTRAINT "bloqueos_cuenta_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `reactivada_por` nulo la llave no se comprueba (MATCH SIMPLE).
ALTER TABLE "bloqueos_cuenta" ADD CONSTRAINT "bloqueos_cuenta_academia_id_reactivada_por_fkey" FOREIGN KEY ("academia_id", "reactivada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Como mucho un bloqueo abierto por alumno. Con él se buscan también el bloqueo de la sesión y los que esperan reactivación.
CREATE UNIQUE INDEX "bloqueos_cuenta_abierto_key" ON "bloqueos_cuenta"("academia_id", "alumno_id") WHERE "reactivada_en" IS NULL;

-- La sesión de un alumno pregunta en cada petición si tiene un pago en revisión (criterio 5): con este índice, pequeño y solo de los pendientes, no recorre los pagos de la academia, conozcan o no las
-- estadísticas a la academia.
CREATE INDEX "pagos_pendientes_por_alumno_idx" ON "pagos"("academia_id", "alumno_id") WHERE "estado" = 'PENDIENTE_VERIFICACION';

-- 3. Se cierra una vez: un bloqueo cerrado no cambia, tampoco para el dueño de la tabla. SECURITY INVOKER, `search_path` fijo y sin EXECUTE para PUBLIC. El mensaje no lleva datos.
CREATE FUNCTION public.bloqueos_cuenta_cerrado() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.reactivada_en IS NOT NULL THEN
    RAISE EXCEPTION 'Un bloqueo cerrado no cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'bloqueos_cuenta_cerrado';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.bloqueos_cuenta_cerrado() FROM PUBLIC;

CREATE TRIGGER "bloqueos_cuenta_cerrado" BEFORE UPDATE ON "bloqueos_cuenta"
  FOR EACH ROW EXECUTE FUNCTION public.bloqueos_cuenta_cerrado();

-- 4. Seguridad a nivel de fila: activada y forzada. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). Sin política de DELETE.
ALTER TABLE "bloqueos_cuenta" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bloqueos_cuenta" FORCE ROW LEVEL SECURITY;
CREATE POLICY "bloqueos_cuenta_leer" ON "bloqueos_cuenta" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "bloqueos_cuenta_crear" ON "bloqueos_cuenta" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());
CREATE POLICY "bloqueos_cuenta_cerrar" ON "bloqueos_cuenta" FOR UPDATE
  USING ("academia_id" = public.app_academia_actual())
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 5. Privilegios mínimos del rol de la API: `SELECT` e `INSERT`; `UPDATE` solo de las columnas del cierre. Sin `DELETE`.
GRANT SELECT, INSERT ON "bloqueos_cuenta" TO "aquagestion_app";
GRANT UPDATE ("reactivada_en", "reactivada_por") ON "bloqueos_cuenta" TO "aquagestion_app";
