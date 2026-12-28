-- Historia 035a · Asistencia de los entrenadores (HU-16, HU-17, RN-22, D-42 puntos 4 y 5, D-23; criterios 1 a 3):
--   - `qr_entrenadores`: el QR de cada entrenador (32 bytes al azar, uno por entrenador y único por academia);
--   - `asistencias_entrenador`: la llegada registrada de una sesión (clase y fecha), de su titular o de quien lo reemplazó; se anula una sola vez y no cambia nada más;
--   - `faltas_entrenador`: la falta de una sesión. Solo se inserta: «cubierta» y «reemplazada» se calculan al leer (DT-4).
-- Llaves compuestas (academia_id, …) sin cascada, seguridad a nivel de fila activada y forzada y privilegios mínimos del rol de la API. Entrega un QR a cada entrenador que ya existe. No toca otras tablas.
-- Prisma no conoce los CHECK, los índices parciales, el trigger, las políticas ni los privilegios: van a mano aquí.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. El tipo y las tablas.
CREATE TYPE "tipo_asistencia_entrenador" AS ENUM ('TITULAR', 'REEMPLAZO');

CREATE TABLE "qr_entrenadores" (
    "academia_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "generado_en" TIMESTAMPTZ(3) NOT NULL,
    "clave_idempotencia" UUID,

    CONSTRAINT "qr_entrenadores_pkey" PRIMARY KEY ("academia_id", "entrenador_id"),
    CONSTRAINT "qr_entrenadores_academia_id_token_key" UNIQUE ("academia_id", "token"),
    CONSTRAINT "qr_entrenadores_formato" CHECK ("token" ~ '^[A-Za-z0-9_-]{43}$')
);

CREATE TABLE "asistencias_entrenador" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "clase_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "hora_fin" TIME(0) NOT NULL,
    "tipo" "tipo_asistencia_entrenador" NOT NULL,
    "llegada_en" TIMESTAMPTZ(3) NOT NULL,
    "estado_llegada" "estado_llegada",
    "metodo" "metodo_asistencia" NOT NULL,
    "motivo" TEXT,
    "registrado_por" UUID NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL,
    "clave_idempotencia" UUID,
    "continua_de" UUID,
    "anulada_en" TIMESTAMPTZ(3),
    "anulada_por" UUID,
    "motivo_anulacion" TEXT,

    CONSTRAINT "asistencias_entrenador_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asistencias_entrenador_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "asistencias_entrenador_horas" CHECK ("hora_inicio" < "hora_fin"),
    -- A mano lleva un motivo de 3 a 200 caracteres; por QR es de titular y sin motivo (una seguida copia el método y el motivo de su origen).
    CONSTRAINT "asistencias_entrenador_motivo" CHECK (
      ("metodo" = 'MANUAL' AND "motivo" IS NOT NULL AND char_length("motivo") BETWEEN 3 AND 200)
      OR ("metodo" = 'QR' AND "motivo" IS NULL AND "tipo" = 'TITULAR')
    ),
    -- El reemplazo no lleva puntual ni tarde (P-5); el titular, siempre.
    CONSTRAINT "asistencias_entrenador_estado" CHECK (("tipo" = 'REEMPLAZO') = ("estado_llegada" IS NULL)),
    -- Sin clave solo la que sigue a otra marca.
    CONSTRAINT "asistencias_entrenador_origen" CHECK (("clave_idempotencia" IS NULL) = ("continua_de" IS NOT NULL)),
    CONSTRAINT "asistencias_entrenador_anulacion" CHECK (num_nonnulls("anulada_en", "anulada_por", "motivo_anulacion") IN (0, 3))
);

CREATE TABLE "faltas_entrenador" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "entrenador_id" UUID NOT NULL,
    "clase_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "hora_fin" TIME(0) NOT NULL,
    "registrada_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "faltas_entrenador_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "faltas_entrenador_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "faltas_entrenador_horas" CHECK ("hora_inicio" < "hora_fin")
);

-- 3. Una clase, un entrenador: como mucho una válida por clase y fecha y una por entrenador, fecha y hora de inicio (HU-17); como mucho una falta por clase y fecha.
CREATE UNIQUE INDEX "asistencias_entrenador_una_por_sesion_key" ON "asistencias_entrenador"("academia_id", "clase_id", "fecha") WHERE "anulada_en" IS NULL;
CREATE UNIQUE INDEX "asistencias_entrenador_una_por_hora_key" ON "asistencias_entrenador"("academia_id", "entrenador_id", "fecha", "hora_inicio") WHERE "anulada_en" IS NULL;
CREATE UNIQUE INDEX "asistencias_entrenador_clave_key" ON "asistencias_entrenador"("academia_id", "clave_idempotencia");
CREATE UNIQUE INDEX "faltas_entrenador_una_por_sesion_key" ON "faltas_entrenador"("academia_id", "clase_id", "fecha");
CREATE INDEX "asistencias_entrenador_academia_id_fecha_idx" ON "asistencias_entrenador"("academia_id", "fecha");
CREATE INDEX "asistencias_entrenador_academia_id_entrenador_id_fecha_idx" ON "asistencias_entrenador"("academia_id", "entrenador_id", "fecha");
CREATE INDEX "faltas_entrenador_academia_id_fecha_idx" ON "faltas_entrenador"("academia_id", "fecha");
CREATE INDEX "faltas_entrenador_academia_id_entrenador_id_fecha_idx" ON "faltas_entrenador"("academia_id", "entrenador_id", "fecha");

-- 4. Llaves foráneas compuestas, sin cascada.
ALTER TABLE "qr_entrenadores" ADD CONSTRAINT "qr_entrenadores_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "qr_entrenadores" ADD CONSTRAINT "qr_entrenadores_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_clase_id_fkey" FOREIGN KEY ("academia_id", "clase_id") REFERENCES "clases"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_registrado_por_fkey" FOREIGN KEY ("academia_id", "registrado_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Con `continua_de` o `anulada_por` nulos la llave no se comprueba (MATCH SIMPLE).
ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_continua_de_fkey" FOREIGN KEY ("academia_id", "continua_de") REFERENCES "asistencias_entrenador"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "asistencias_entrenador" ADD CONSTRAINT "asistencias_entrenador_academia_id_anulada_por_fkey" FOREIGN KEY ("academia_id", "anulada_por") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "faltas_entrenador" ADD CONSTRAINT "faltas_entrenador_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "faltas_entrenador" ADD CONSTRAINT "faltas_entrenador_academia_id_entrenador_id_fkey" FOREIGN KEY ("academia_id", "entrenador_id") REFERENCES "usuarios"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "faltas_entrenador" ADD CONSTRAINT "faltas_entrenador_academia_id_clase_id_fkey" FOREIGN KEY ("academia_id", "clase_id") REFERENCES "clases"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 5. Una asistencia se anula una sola vez y no cambia nada más, también para el dueño de la tabla (23514).
CREATE FUNCTION public.asistencias_entrenador_se_anula_una_vez() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.anulada_en IS NOT NULL OR NEW.anulada_en IS NULL
     OR (to_jsonb(NEW) - ARRAY['anulada_en', 'anulada_por', 'motivo_anulacion']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['anulada_en', 'anulada_por', 'motivo_anulacion']) THEN
    RAISE EXCEPTION 'Una asistencia de entrenador solo se anula, y una sola vez' USING ERRCODE = 'check_violation', CONSTRAINT = 'asistencias_entrenador_se_anula_una_vez';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.asistencias_entrenador_se_anula_una_vez() FROM PUBLIC;

CREATE TRIGGER "asistencias_entrenador_se_anula_una_vez" BEFORE UPDATE ON "asistencias_entrenador"
  FOR EACH ROW EXECUTE FUNCTION public.asistencias_entrenador_se_anula_una_vez();

-- 6. Seguridad a nivel de fila: activada y forzada, con la política de la forma de la 001. Solo cuenta la academia del contexto; la marca de plataforma no abre nada (D-29). El rol de la API no tiene `DELETE`.
ALTER TABLE "qr_entrenadores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "qr_entrenadores" FORCE ROW LEVEL SECURITY;
CREATE POLICY "qr_entrenadores_academia" ON "qr_entrenadores" FOR ALL
  USING ("academia_id" = public.app_academia_actual()) WITH CHECK ("academia_id" = public.app_academia_actual());

ALTER TABLE "asistencias_entrenador" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "asistencias_entrenador" FORCE ROW LEVEL SECURITY;
CREATE POLICY "asistencias_entrenador_academia" ON "asistencias_entrenador" FOR ALL
  USING ("academia_id" = public.app_academia_actual()) WITH CHECK ("academia_id" = public.app_academia_actual());

ALTER TABLE "faltas_entrenador" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "faltas_entrenador" FORCE ROW LEVEL SECURITY;
CREATE POLICY "faltas_entrenador_academia" ON "faltas_entrenador" FOR ALL
  USING ("academia_id" = public.app_academia_actual()) WITH CHECK ("academia_id" = public.app_academia_actual());

-- 7. Privilegios mínimos del rol de la API: `SELECT` e `INSERT`; `UPDATE` solo del token del QR y de la anulación. Sin `DELETE`.
GRANT SELECT, INSERT ON "qr_entrenadores" TO "aquagestion_app";
GRANT UPDATE ("token", "generado_en", "clave_idempotencia") ON "qr_entrenadores" TO "aquagestion_app";
GRANT SELECT, INSERT ON "asistencias_entrenador" TO "aquagestion_app";
GRANT UPDATE ("anulada_en", "anulada_por", "motivo_anulacion") ON "asistencias_entrenador" TO "aquagestion_app";
GRANT SELECT, INSERT ON "faltas_entrenador" TO "aquagestion_app";

-- 8. Un QR para cada entrenador que ya existe (también el inactivo). La migración corre como dueño y las tablas tienen la RLS forzada: la lista de academias se lee con la marca de plataforma y se escribe academia por
-- academia con su contexto; al terminar se restauran los dos valores (todo local a la transacción). El token son 32 bytes de dos `gen_random_uuid()` en base64url sin relleno, como el del carnet (008).
DO $relleno$
DECLARE
  v_academia_anterior text := COALESCE(pg_catalog.current_setting('app.academia_id', true), '');
  v_plataforma_anterior text := COALESCE(pg_catalog.current_setting('app.plataforma', true), '');
  v_academias uuid[];
  v_academia uuid;
BEGIN
  PERFORM pg_catalog.set_config('app.plataforma', 'si', true);
  SELECT COALESCE(pg_catalog.array_agg(a.id), ARRAY[]::uuid[]) INTO v_academias FROM public.academias a;
  PERFORM pg_catalog.set_config('app.plataforma', '', true);

  FOREACH v_academia IN ARRAY v_academias LOOP
    PERFORM pg_catalog.set_config('app.academia_id', v_academia::text, true);
    INSERT INTO public.qr_entrenadores (academia_id, entrenador_id, token, generado_en)
    SELECT u.academia_id, u.id,
           pg_catalog.translate(
             pg_catalog.rtrim(
               pg_catalog.encode(
                 pg_catalog.decode(
                   pg_catalog.replace(gen_random_uuid()::text, '-', '') || pg_catalog.replace(gen_random_uuid()::text, '-', ''),
                   'hex'),
                 'base64'),
               '='),
             '+/', '-_'),
           pg_catalog.now()
      FROM public.usuarios u
     WHERE u.academia_id = v_academia AND u.rol = 'ENTRENADOR'::public.rol_usuario;
  END LOOP;

  PERFORM pg_catalog.set_config('app.academia_id', v_academia_anterior, true);
  PERFORM pg_catalog.set_config('app.plataforma', v_plataforma_anterior, true);
END
$relleno$;
