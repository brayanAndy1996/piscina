# Rondas adversariales: 038 · Cupo por hora

Registro de los ataques según D-31 (máximo 3 rondas por entrega). Las fallas críticas o altas se convierten en criterios de
`spec.md`; las medias o bajas quedan como deuda en la nota de la historia en `specs/backlog.md`.

## 038a · Ronda 1 (23/12/2026): una alta

- **F1 (alta):** al cambiar de nivel conservando día y hora, el alumno heredaba las recuperaciones de cierre de su clase nueva:
  podía marcar dos recuperaciones a la misma hora (dos clases descontadas) o recibir faltas de sesiones que no eran suyas (ya
  recuperadas con la clase anterior, o anteriores al cambio). Pasa a ser el criterio 13 b.
- **F2 (baja, deuda hasta la 038b):** la auditoría del cambio de horario guarda `claseIds`, así que no nombra el día sin clase
  que se quitó. Lo resuelve el criterio 34.
- **F3 (baja, deuda):** si la clase se crea ese mismo día después de marcar, «Asistencia de hoy» del entrenador dice «Sin
  registro» para quien ya tenía asistencia o falta sin clase. La secretaria sí la ve.
- **F4 (baja, deuda):** la lista por clase de una clase inactiva muestra a los alumnos de la clase activa que ocupa su mismo
  nivel, día y hora (DT-13).

Resistió: aislamiento por SQL con el rol de la aplicación, permisos del entrenador, migración con datos existentes, marcado y
tarea de faltas mientras se crea la clase, último cupo tras rechazos, bordes de hora y de mes, cierres con horario sin clase y
cambio de horario repetido.

## 038a · Ronda 2 (23/12/2026): una alta

Atacó solo la corrección de la ronda 1.

- **R2-F1 (alta):** con el cierre anunciado para más adelante y la recuperación antes, quien cambiaba de nivel (o quitaba el día y
  lo volvía a poner con otro nivel) recuperaba el mismo cierre dos veces o recibía la falta de una sesión anterior al cambio. La
  condición solo miraba los cierres ya pasados. El criterio 13 b se simplificó: una recuperación por cierre, siempre.
- **R2-F2 (baja, deuda):** la falta de la recuperación de la clase anterior ya no se puede corregir con un registro posterior
  después de cambiar de nivel (409 `FUERA_DE_HORARIO`).

Resistió: ida y vuelta de nivel, clase recreada, falta cubierta, cambio de nivel a la vez que las marcas, «otro horario», quien
nunca cambió de nivel, privilegios y R4 con porcentaje nulo.
