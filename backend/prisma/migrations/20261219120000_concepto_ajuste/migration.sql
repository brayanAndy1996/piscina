-- Historia 030a · Caja por turnos (D-39; criterio 1, DT-13). El movimiento de ajuste de la caja tiene su propio concepto, `AJUSTE`: el administrador corrige con él un error
-- descubierto después del cierre de una caja (ya no hay reapertura).
-- Va sola en su migración porque PostgreSQL no deja usar un valor nuevo de un enum en la transacción que lo crea: la migración `caja_por_turnos` (que sigue a esta) ya puede
-- usarlo en sus CHECK y en el trigger (como `concepto_pago_entrenador` antes de la 019).
ALTER TYPE "concepto_movimiento_caja" ADD VALUE 'AJUSTE';
