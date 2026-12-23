-- Lote 037a · Cambio 7 (criterio 7.3, D-43 punto 18): un plan que nunca tuvo matrículas se puede eliminar. El rol de la API gana `DELETE` en `planes`, con su política: solo
-- alcanza los planes de la academia del contexto (D-23); sin contexto o en contexto de plataforma, ninguno (D-29). La llave de `matriculas` hacia `planes` sigue `RESTRICT`: es la
-- última garantía de que no quede una matrícula sin plan. `clases` no cambia (no se borra, se desactiva). Reversible a mano: quitar la política y revocar el `DELETE`.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. La política, con la forma de la 001 (criterio 132), y el privilegio.
CREATE POLICY "planes_borrar" ON "planes" FOR DELETE
  USING ("academia_id" = public.app_academia_actual());

GRANT DELETE ON "planes" TO "aquagestion_app";
