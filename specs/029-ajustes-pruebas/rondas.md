# Rondas adversariales: 029 · Lote de ajustes de las pruebas del 18/12/2026

Registro de los ataques al único cambio de nivel C del lote, el cambio 2 (cambio de nivel directo), según D-31 y D-38.
Lo leen el especificador y el adversarial; el resto trabaja con `ajustes.md`. Como máximo 3 rondas. Las fallas críticas
o altas se convierten en criterios de `ajustes.md`; las medias o bajas quedan como deuda en la nota del lote en
`specs/backlog.md`.

## Ronda 1 (18/12/2026): sin críticas ni altas

Se atacaron el cambio de nivel directo (aislamiento, permisos, orden de errores y de bloqueos, aforo, concurrencia,
auditoría), el refactor del cambio de horario de la 010c (sus pruebas siguen verdes), el CHECK del contacto de
emergencia, los grados nuevos y el borrador de la inscripción (clave por academia, campos guardados, clave de
idempotencia restaurada solo útil con el mismo DNI).

- **F1 (media, deuda):** una reserva de prioridad (D-06) sigue apartando el cupo de M+1 para un titular que cambió de
  nivel y ya no puede renovar en esa clase (`SELECCION_NO_VALIDA`), y otro alumno recibe `SIN_CUPO`. Causa:
  `contarReservasDePrioridad` (`backend/src/modulos/matriculas/ocupacion.ts`) no mira el nivel actual del alumno. Ya
  pasaba desde la 013 al aprobar una recomendación. Arreglo posible: no contar la reserva si el nivel de la clase no es
  el nivel actual del alumno.
- **Nota (baja, cumple 2.4):** enviar en `horario` las mismas clases del nivel anterior responde 409
  `SELECCION_NO_VALIDA`, a diferencia de la 010c; la pantalla no debe ofrecerlas.

No se abre la ronda 2.
