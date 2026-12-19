-- Historia 030a · Caja por turnos (D-39, D-17, D-23; HU-25 a HU-27, RN-17, RN-22; criterios 1 a 6). Cada persona abre, usa y cierra su propia caja; una caja cerrada no se reabre; el
-- administrador corrige un error ya cerrado con un movimiento de ajuste. Cambios en la base:
--   - fuera `cajas_una_abierta_por_academia` y `cajas_academia_id_fecha_key` (una abierta por academia y una caja por día); dentro `cajas_una_abierta_por_usuario` (único parcial por
--     `(academia_id, abierta_por)` mientras la caja está `ABIERTA`) y `cajas_academia_id_fecha_idx` (no único, para el historial y el resumen del día);
--   - `movimientos_caja.caja_corregida_id` con su llave compuesta hacia `cajas (academia_id, id)`: la caja cerrada que corrige un `AJUSTE`;
--   - los CHECK `movimientos_caja_ingreso_coherente` y `movimientos_caja_egreso_coherente` aceptan el `AJUSTE` (solo en efectivo, con descripción y clave, sin alumno, pago ni comprobante)
--     y rechazan `caja_corregida_id` en los demás; el nuevo `movimientos_caja_ajuste_coherente` liga el concepto `AJUSTE` con `caja_corregida_id` y no deja que corrija su propia caja;
--   - la función `movimientos_caja_solo_caja_abierta()` (mismo nombre y mismo trigger): además de rechazar una caja no `ABIERTA`, exige que el movimiento sea de quien abrió la caja
--     (`movimientos_caja_de_quien_abrio`) y que el `AJUSTE` corrija una caja `CERRADA` (`movimientos_caja_ajuste_de_caja_cerrada`);
--   - el trigger `cajas_cerrada_no_se_reabre`: ninguna caja `CERRADA` pasa a otro estado, ni siquiera con el dueño de las tablas;
--   - el rol de la API pierde el UPDATE de `cierres_caja.reabierto_por`, `reabierto_en` y `motivo_reapertura` (las columnas se quedan, con la historia de los cierres reabiertos).
-- Sin cambios de datos: cada caja pasa a ser de quien la abrió y la que esté abierta sigue abierta. Requiere la migración anterior (`AJUSTE` en `concepto_movimiento_caja`).
-- Reversible a mano: volver a crear `cajas_una_abierta_por_academia` y `cajas_academia_id_fecha_key` (con las cajas ya sin choques), quitar `cajas_academia_id_fecha_idx`,
-- `cajas_una_abierta_por_usuario`, `caja_corregida_id`, `movimientos_caja_ajuste_coherente` y el trigger `cajas_cerrada_no_se_reabre` con su función, volver los dos CHECK
-- y la función del trigger a la forma de la 019 y devolver el UPDATE de las tres columnas de la reapertura al rol de la API. El valor `AJUSTE` del tipo no se puede quitar.

-- 1. Comprobación del rol de la API (como las migraciones anteriores).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aquagestion_app') THEN
    RAISE EXCEPTION 'Falta el rol aquagestion_app: ejecuta npm run db:crear (o npm run db:preparar).';
  END IF;
END
$$;

-- 2. Índices: una caja abierta por persona (criterio 2). La unicidad por fecha se quita: una persona puede abrir varias cajas el mismo día, una después de otra.
DROP INDEX "cajas_una_abierta_por_academia";
ALTER TABLE "cajas" DROP CONSTRAINT "cajas_academia_id_fecha_key";
CREATE UNIQUE INDEX "cajas_una_abierta_por_usuario" ON "cajas"("academia_id", "abierta_por") WHERE "estado" = 'ABIERTA';
CREATE INDEX "cajas_academia_id_fecha_idx" ON "cajas"("academia_id", "fecha");

-- 3. La caja que corrige un ajuste (criterio 1). Llave compuesta (criterio 12 de 001): nada apunta a una caja de otra academia. Con `NULL` la llave no se comprueba (los movimientos que no
-- son ajuste). Nunca cambia: los movimientos no tienen UPDATE.
ALTER TABLE "movimientos_caja" ADD COLUMN "caja_corregida_id" UUID;
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_academia_id_caja_corregida_id_fkey"
  FOREIGN KEY ("academia_id", "caja_corregida_id") REFERENCES "cajas"("academia_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 4. Los CHECK del movimiento (criterio 5), con el mismo nombre y listas cerradas.
-- Un ingreso es de un cobro (con su alumno y su pago, sin descripción, comprobante, clave ni caja corregida) o un ajuste en efectivo (con descripción y clave, sin alumno, pago ni comprobante).
ALTER TABLE "movimientos_caja" DROP CONSTRAINT "movimientos_caja_ingreso_coherente",
  ADD CONSTRAINT "movimientos_caja_ingreso_coherente" CHECK (
    "tipo" <> 'INGRESO' OR (
      (
        "concepto" IN ('INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR')
        AND "alumno_id" IS NOT NULL AND "pago_id" IS NOT NULL
        AND "descripcion" IS NULL AND "comprobante" IS NULL AND "clave_idempotencia" IS NULL
        AND "caja_corregida_id" IS NULL
      ) OR (
        "concepto" = 'AJUSTE' AND "metodo" = 'EFECTIVO'
        AND "descripcion" IS NOT NULL AND "clave_idempotencia" IS NOT NULL
        AND "alumno_id" IS NULL AND "pago_id" IS NULL AND "comprobante" IS NULL
      )
    )
  );
-- Un egreso es menor o el pago a un entrenador (sin caja corregida) o un ajuste en efectivo; siempre en efectivo, con su descripción y su clave, sin alumno ni pago.
ALTER TABLE "movimientos_caja" DROP CONSTRAINT "movimientos_caja_egreso_coherente",
  ADD CONSTRAINT "movimientos_caja_egreso_coherente" CHECK (
    "tipo" <> 'EGRESO' OR (
      "metodo" = 'EFECTIVO'
      AND "descripcion" IS NOT NULL AND "clave_idempotencia" IS NOT NULL
      AND "alumno_id" IS NULL AND "pago_id" IS NULL
      AND (
        ("concepto" IN ('EGRESO_MENOR', 'PAGO_ENTRENADOR') AND "caja_corregida_id" IS NULL)
        OR ("concepto" = 'AJUSTE' AND "comprobante" IS NULL)
      )
    )
  );
-- El concepto `AJUSTE` y la caja corregida van juntos, y un ajuste nunca corrige la caja donde se registra.
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_ajuste_coherente" CHECK (
  ("concepto" = 'AJUSTE') = ("caja_corregida_id" IS NOT NULL)
  AND ("caja_corregida_id" IS NULL OR "caja_corregida_id" <> "caja_id")
);

-- 5. Trigger de la caja (criterios 3 y 6 de 006), `CREATE OR REPLACE` con el mismo nombre y el mismo trigger. Toma la fila de la caja con FOR SHARE: si una transacción la está cerrando
-- (UPDATE sin confirmar), el INSERT espera y, al confirmarse el cierre, falla. Rechaza solo si VE la caja (PP1): un `BEFORE INSERT` corre antes que la llave foránea y que el WITH CHECK de
-- la RLS; si no la ve (no existe, es de otra academia o la RLS la oculta), deja pasar la fila y deciden la llave compuesta (23503) o la política (42501). Reglas:
--   a) la caja no está `ABIERTA` -> `movimientos_caja_solo_caja_abierta`;
--   b) la caja está abierta y el movimiento lo registra otra persona que quien la abrió -> `movimientos_caja_de_quien_abrio` (D-39);
--   c) un `AJUSTE` corrige una caja que se ve y no está `CERRADA` -> `movimientos_caja_ajuste_de_caja_cerrada`. La caja corregida se lee sin bloqueo: está `CERRADA` y la base
--      impide que vuelva a abrirse (`cajas_cerrada_no_se_reabre`), así que no puede cambiar entre la lectura y el INSERT.
-- No comprueba el día: eso lo decide la API con el reloj. SECURITY INVOKER y sin más valores propios que search_path (criterio 124 de 001).
CREATE OR REPLACE FUNCTION public.movimientos_caja_solo_caja_abierta() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado public.estado_caja;
  v_abierta_por uuid;
  v_corregida public.estado_caja;
BEGIN
  SELECT c.estado, c.abierta_por INTO v_estado, v_abierta_por
    FROM public.cajas c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.caja_id
     FOR SHARE;
  IF v_estado IS NOT NULL THEN
    IF v_estado <> 'ABIERTA' THEN
      RAISE EXCEPTION 'La caja no está abierta' USING ERRCODE = 'check_violation', CONSTRAINT = 'movimientos_caja_solo_caja_abierta';
    END IF;
    IF NEW.registrado_por IS DISTINCT FROM v_abierta_por THEN
      RAISE EXCEPTION 'El movimiento es de quien abrió la caja' USING ERRCODE = 'check_violation', CONSTRAINT = 'movimientos_caja_de_quien_abrio';
    END IF;
  END IF;
  IF NEW.concepto = 'AJUSTE' AND NEW.caja_corregida_id IS NOT NULL THEN
    SELECT c.estado INTO v_corregida
      FROM public.cajas c
     WHERE c.academia_id = NEW.academia_id AND c.id = NEW.caja_corregida_id;
    IF v_corregida IS NOT NULL AND v_corregida <> 'CERRADA' THEN
      RAISE EXCEPTION 'Un ajuste solo corrige una caja cerrada' USING ERRCODE = 'check_violation', CONSTRAINT = 'movimientos_caja_ajuste_de_caja_cerrada';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.movimientos_caja_solo_caja_abierta() FROM PUBLIC;

-- 6. Una caja cerrada no se reabre nunca (criterio 4): ningún UPDATE deja en otro estado una caja que estaba `CERRADA`, tampoco con el dueño de las tablas. SECURITY INVOKER y sin más
-- valores propios que search_path (criterio 124 de 001).
CREATE FUNCTION public.cajas_cerrada_no_se_reabre() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.estado = 'CERRADA' AND NEW.estado IS DISTINCT FROM 'CERRADA' THEN
    RAISE EXCEPTION 'Una caja cerrada no se reabre' USING ERRCODE = 'check_violation', CONSTRAINT = 'cajas_cerrada_no_se_reabre';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.cajas_cerrada_no_se_reabre() FROM PUBLIC;

CREATE TRIGGER "cajas_cerrada_no_se_reabre" BEFORE UPDATE ON "cajas"
  FOR EACH ROW EXECUTE FUNCTION public.cajas_cerrada_no_se_reabre();

-- 7. Privilegios (criterio 4): el rol de la API ya no registra reaperturas. Las columnas se quedan, con la historia de los cierres reabiertos antes de este cambio.
REVOKE UPDATE ("reabierto_por", "reabierto_en", "motivo_reapertura") ON "cierres_caja" FROM "aquagestion_app";
