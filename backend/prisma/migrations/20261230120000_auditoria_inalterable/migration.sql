-- Historia 036a · Auditoría avanzada: consultar (RN-22, RNF-05, RNF-06, D-42 punto 6; criterios 1 y 2):
--   - el registro no se cambia ni se borra, tampoco como dueño de las tablas: un disparador por fila en `auditoria`, `auditoria_plataforma` y `cambios_datos_alumno`;
--   - los índices con los que se consulta la auditoría, y los que faltaban en `clases_particulares` y `multimedia` para encontrar las de un alumno.
-- No toca ninguna fila ni cambia privilegios del rol de la API (ya solo tiene `SELECT` e `INSERT`). Vaciar una base de pruebas (`TRUNCATE`) sigue funcionando.
-- Prisma no conoce la función ni los disparadores: van a mano aquí.

-- 1. Nadie cambia ni borra un registro (23514, sin datos de la fila en el mensaje). El rol de la API no llega aquí: antes falla con 42501.
CREATE FUNCTION public.registro_inalterable() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'El registro de auditoría no se puede cambiar ni borrar' USING ERRCODE = 'check_violation', CONSTRAINT = 'registro_inalterable';
END
$$;
REVOKE ALL ON FUNCTION public.registro_inalterable() FROM PUBLIC;

CREATE TRIGGER "auditoria_inalterable" BEFORE UPDATE OR DELETE ON "auditoria"
  FOR EACH ROW EXECUTE FUNCTION public.registro_inalterable();
CREATE TRIGGER "auditoria_plataforma_inalterable" BEFORE UPDATE OR DELETE ON "auditoria_plataforma"
  FOR EACH ROW EXECUTE FUNCTION public.registro_inalterable();
CREATE TRIGGER "cambios_datos_alumno_inalterable" BEFORE UPDATE OR DELETE ON "cambios_datos_alumno"
  FOR EACH ROW EXECUTE FUNCTION public.registro_inalterable();

-- 2. Los índices de la consulta, todos por academia y terminados en `fecha_hora DESC, id DESC` (el orden de la lista). El de «por quién» va sin `actor_tipo`: con la
-- seguridad por fila, la comparación de un tipo enumerado no puede usarse como condición de un índice (no es «a prueba de fugas»), así que ese índice no serviría.
CREATE INDEX "auditoria_academia_id_fecha_hora_id_idx" ON "auditoria"("academia_id", "fecha_hora" DESC, "id" DESC);
CREATE INDEX "auditoria_academia_id_actor_id_fecha_hora_id_idx" ON "auditoria"("academia_id", "actor_id", "fecha_hora" DESC, "id" DESC);
CREATE INDEX "auditoria_academia_id_accion_fecha_hora_id_idx" ON "auditoria"("academia_id", "accion", "fecha_hora" DESC, "id" DESC);
CREATE INDEX "auditoria_academia_id_entidad_entidad_id_fecha_hora_id_idx" ON "auditoria"("academia_id", "entidad", "entidad_id", "fecha_hora" DESC, "id" DESC);
-- El nuevo por fecha reemplaza al que no llevaba el id.
DROP INDEX "auditoria_academia_id_fecha_hora_idx";

-- 3. Lo que se registró sobre un alumno (criterio 10): sus clases particulares y sus fotos, también las borradas (el índice que había solo cubre las que no lo están).
CREATE INDEX "clases_particulares_academia_id_alumno_id_idx" ON "clases_particulares"("academia_id", "alumno_id");
CREATE INDEX "multimedia_academia_id_alumno_id_todas_idx" ON "multimedia"("academia_id", "alumno_id");
