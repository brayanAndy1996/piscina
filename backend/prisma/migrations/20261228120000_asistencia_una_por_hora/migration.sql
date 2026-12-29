-- Historia 045a · Una asistencia por hora en vez de una por día (D-43 punto 15; reemplaza RN-16; criterio 1).
--   - `asistencias_un_dia_key` se reemplaza por `asistencias_una_por_hora_key` sobre `(academia_id, alumno_id, fecha, hora_inicio)`, con el mismo predicado (sin `PARTICULAR` ni `RECUPERACION`, D-33).
-- `hora_inicio` es obligatoria en toda asistencia que no es particular (`asistencias_particular_coherente`), así que el único no tiene huecos. No puede chocar con lo guardado: hoy hay como mucho una fila por día
-- fuera de las excluidas. El `DROP` y el `CREATE` van en la misma transacción: nunca queda una ventana sin el índice. No convierte datos.
-- Reversible a mano (solo mientras no haya dos asistencias de un alumno el mismo día): quitar el índice nuevo y volver a crear `asistencias_un_dia_key` sobre `(academia_id, alumno_id, fecha)`.

DROP INDEX "asistencias_un_dia_key";
CREATE UNIQUE INDEX "asistencias_una_por_hora_key" ON "asistencias"("academia_id", "alumno_id", "fecha", "hora_inicio") WHERE "tipo" NOT IN ('PARTICULAR', 'RECUPERACION');
