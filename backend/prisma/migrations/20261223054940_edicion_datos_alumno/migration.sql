-- Historia 042 · Edición de los datos del alumno (D-43 punto 14, D-07, D-23; criterios 1 a 3). Cuatro cambios:
--   - El rol de la API gana `UPDATE` de `alumnos.dni` y de `usuarios.dni`, `nombres` y `apellidos`. Dos triggers limitan esos permisos cuando quien escribe es
--     `aquagestion_app`: solo cambian el DNI o el nombre de una cuenta `ALUMNO`, el DNI de una cuenta solo si sube su `version_token` y nunca el DNI de un `CLIENTE`.
--   - Tabla nueva `cambios_datos_alumno`: los valores anteriores y nuevos de cada edición, unidos a su entrada de auditoría. La API la escribe y NO puede leer los
--     valores: tienen datos de salud y de menores (Ley 29733).
--   - `consentimientos`: se retira el CHECK que solo dejaba a recepción registrar el uso de imagen; también registra los dos obligatorios al pasar a ser menor (P-2).
-- Prisma no conoce los CHECK, los triggers, las políticas ni los privilegios: van a mano aquí.
-- Reversible a mano: quitar la tabla `cambios_datos_alumno`, los dos triggers y sus funciones, los cuatro `UPDATE` por columna y volver a crear
-- `consentimientos_recepcion_solo_imagen` (antes, borrar las filas de recepción de `DATOS_PERSONALES` y `DESLINDE`).

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Privilegios nuevos del DNI y el nombre (criterio 1). Nada más de las dos tablas cambia.
GRANT UPDATE ("dni") ON "alumnos" TO "aquagestion_app";
GRANT UPDATE ("dni", "nombres", "apellidos") ON "usuarios" TO "aquagestion_app";

-- 3. Guardas (criterio 1). Solo para el rol de la API: el dueño de las tablas no está limitado. `SECURITY INVOKER` y sin más valores propios que `search_path`
-- (criterio 124 de 001); los mensajes no llevan datos.
CREATE FUNCTION public.alumnos_dni_de_cliente() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'aquagestion_app' AND NEW.dni IS DISTINCT FROM OLD.dni
     AND (OLD.estado = 'CLIENTE' OR NEW.estado = 'CLIENTE') THEN
    RAISE EXCEPTION 'El DNI de un cliente no se cambia' USING ERRCODE = 'check_violation', CONSTRAINT = 'alumnos_dni_de_cliente';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.alumnos_dni_de_cliente() FROM PUBLIC;
CREATE TRIGGER "alumnos_dni_de_cliente" BEFORE UPDATE ON "alumnos"
  FOR EACH ROW EXECUTE FUNCTION public.alumnos_dni_de_cliente();

CREATE FUNCTION public.usuarios_identidad_de_alumno() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'aquagestion_app'
     AND (NEW.dni IS DISTINCT FROM OLD.dni OR NEW.nombres IS DISTINCT FROM OLD.nombres OR NEW.apellidos IS DISTINCT FROM OLD.apellidos) THEN
    IF OLD.rol <> 'ALUMNO' THEN
      RAISE EXCEPTION 'Solo se cambia la identidad de una cuenta de alumno' USING ERRCODE = 'check_violation', CONSTRAINT = 'usuarios_identidad_de_alumno';
    END IF;
    IF NEW.dni IS DISTINCT FROM OLD.dni AND NEW.version_token <= OLD.version_token THEN
      RAISE EXCEPTION 'Cambiar el DNI de una cuenta cierra sus sesiones' USING ERRCODE = 'check_violation', CONSTRAINT = 'usuarios_identidad_de_alumno';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.usuarios_identidad_de_alumno() FROM PUBLIC;
CREATE TRIGGER "usuarios_identidad_de_alumno" BEFORE UPDATE ON "usuarios"
  FOR EACH ROW EXECUTE FUNCTION public.usuarios_identidad_de_alumno();

-- 4. El historial de valores (criterio 2): una fila por edición.
CREATE TABLE "cambios_datos_alumno" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "academia_id" UUID NOT NULL,
    "auditoria_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    -- Mapas de campo (`alumno.dni`) a valor, solo de lo que cambió; lo vacío es `null`.
    "valores_antes" JSONB NOT NULL,
    "valores_despues" JSONB NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cambios_datos_alumno_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cambios_datos_alumno_academia_id_id_key" UNIQUE ("academia_id", "id"),
    CONSTRAINT "cambios_datos_alumno_academia_id_auditoria_id_key" UNIQUE ("academia_id", "auditoria_id"),
    CONSTRAINT "cambios_datos_alumno_valores_antes_objeto" CHECK (jsonb_typeof("valores_antes") = 'object' AND "valores_antes" <> '{}'::jsonb),
    CONSTRAINT "cambios_datos_alumno_valores_despues_objeto" CHECK (jsonb_typeof("valores_despues") = 'object' AND "valores_despues" <> '{}'::jsonb)
);
CREATE INDEX "cambios_datos_alumno_academia_id_alumno_id_creado_en_idx" ON "cambios_datos_alumno"("academia_id", "alumno_id", "creado_en");
ALTER TABLE "cambios_datos_alumno" ADD CONSTRAINT "cambios_datos_alumno_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cambios_datos_alumno" ADD CONSTRAINT "cambios_datos_alumno_academia_id_alumno_id_fkey" FOREIGN KEY ("academia_id", "alumno_id") REFERENCES "alumnos"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "cambios_datos_alumno" ADD CONSTRAINT "cambios_datos_alumno_academia_id_auditoria_id_fkey" FOREIGN KEY ("academia_id", "auditoria_id") REFERENCES "auditoria"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 5. Seguridad a nivel de fila: activada y forzada; solo se lee y se agrega, en la academia del contexto.
ALTER TABLE "cambios_datos_alumno" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cambios_datos_alumno" FORCE ROW LEVEL SECURITY;
CREATE POLICY "cambios_datos_alumno_leer" ON "cambios_datos_alumno" FOR SELECT
  USING ("academia_id" = public.app_academia_actual());
CREATE POLICY "cambios_datos_alumno_crear" ON "cambios_datos_alumno" FOR INSERT
  WITH CHECK ("academia_id" = public.app_academia_actual());

-- 6. Privilegios mínimos: la API agrega filas y lee solo las columnas sin valores.
GRANT INSERT ON "cambios_datos_alumno" TO "aquagestion_app";
GRANT SELECT ("id", "academia_id", "auditoria_id", "alumno_id", "creado_en") ON "cambios_datos_alumno" TO "aquagestion_app";

-- 7. Recepción registra también los consentimientos obligatorios (criterio 3, P-2). El resto de la tabla no cambia.
ALTER TABLE "consentimientos" DROP CONSTRAINT "consentimientos_recepcion_solo_imagen";
