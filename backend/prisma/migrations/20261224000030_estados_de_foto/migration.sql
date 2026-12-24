-- Historia 041b · Fotos con aprobación (D-43; criterio 36). Una foto que sube el entrenador queda `PENDIENTE` hasta que recepción la aprueba (`VISIBLE`) o la rechaza (`RECHAZADA`).
-- Va sola en su migración porque PostgreSQL no deja usar un valor nuevo de un enum en la transacción que lo crea: la migración `fotos_con_aprobacion` (que sigue a esta) ya puede
-- usarlos en sus CHECK, en el trigger y en los índices (como `concepto_ajuste` antes de `caja_por_turnos`).
ALTER TYPE "estado_multimedia" ADD VALUE 'PENDIENTE';
ALTER TYPE "estado_multimedia" ADD VALUE 'RECHAZADA';
