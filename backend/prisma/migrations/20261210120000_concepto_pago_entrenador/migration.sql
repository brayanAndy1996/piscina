-- Historia 019 · Pagos a entrenadores (HU-39, RN-35; criterio 1, DT-3). El egreso de caja de un pago a un entrenador tiene su propio concepto, `PAGO_ENTRENADOR`,
-- distinto de los egresos menores: el cierre y los reportes los separan.
-- Va sola en su migración porque PostgreSQL no deja usar un valor nuevo de un enum en la transacción que lo crea: la migración `pagos_entrenadores` (que sigue a esta)
-- ya puede usarlo en sus CHECK y triggers (como `estado_solicitud_confirmada` antes de la de pagos).
ALTER TYPE "concepto_movimiento_caja" ADD VALUE 'PAGO_ENTRENADOR';
