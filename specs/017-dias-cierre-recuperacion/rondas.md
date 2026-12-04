# Rondas adversariales: 017 · Días de cierre y recuperación

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 017a · Ronda 1

- **Fecha:** 04/12/2026
- **Código atacado:** hasta `93447ab` (migración de cierres y sus triggers, módulo de cierres, marcado, registro
  posterior, tarea de faltas y particulares con cierres, pantalla de días de cierre y semilla).
- **Qué se atacó:** aislamiento entre academias y RLS de `cierres` y de los triggers `cierres_transiciones`,
  `cierres_sin_superposicion`, `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (funciones
  `SECURITY INVOKER` con `search_path` fijo y `REVOKE`), como app y como dueño; permisos de las 4 rutas; ids raros (no
  UUID, inexistentes, de otra academia); idempotencia por academia (la misma clave en A y en B, la misma clave con otro
  pedido); entradas (horas que no están en punto, fuera de 08:00–20:00 o al revés, fechas inválidas, `detalle` con
  Unicode, espacios y caracteres invisibles); bordes en America/Lima con el proceso en `TZ=Asia/Tokyo` (la clase de 19:00
  a 20:00, el cambio de día en UTC, el todo el día); reloj de la app por detrás de `registrado_en`; concurrencia y ciclos
  de bloqueo (DT-4 y el orden DT-16: cierre contra marcado, registro posterior, tarea de faltas, alta de particular,
  cobro y renovación; dos cierres que se cruzan); particulares (orden `HORARIO_NO_PERMITIDO` → `HORARIO_CERRADO` →
  `ENTRENADOR_OCUPADO` en crear, editar, autorizar y reprogramar); semilla.
- **Resultado:** sin fallas críticas ni altas, así que no hubo más rondas ni criterios nuevos (D-31). Las dos fallas bajas
  confirmadas se corrigen en esta entrega porque son baratas, cada una con una prueba no protegida; la segunda solo deja
  explícito el texto del criterio 17, sin cambiar lo que fijan las pruebas protegidas.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | baja | Anular un cierre con el reloj de la app por detrás de su `registrado_en` (un salto del reloj o dos instancias con un segundo de desfase) respondía 500 `ERROR_INTERNO`: la fila violaba el `CHECK` `cierres_anulacion_coherente` (`anulado_en ≥ registrado_en`, criterio 1). | Se corrige en esta entrega: `anulado_en = GREATEST(ahora, registrado_en)`, con prueba no protegida. Aclarado en el criterio 9 de `spec.md`. |
| O-2 | baja | Reprogramar una particular en una franja cerrada cambiando solo el entrenador respondía 200: DT-20 hacía que editar y reprogramar revisaran los cierres solo si cambiaba la fecha, la hora o la duración, en contra del texto del criterio 17, que no pone condición a reprogramar. | Se corrige en esta entrega: reprogramar revisa siempre el cierre; editar conserva la salvedad (solo si cambia la fecha, la hora o la duración). Con prueba no protegida. Texto del criterio 17 aclarado; DT-20 de `plan.md` queda por ajustar a esta regla. |
| S-3 | baja (sospecha no confirmada, defensa en profundidad) | Los triggers `cierres_sin_superposicion`, `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` no toman bloqueo: dos escrituras directas en la base, fuera de la API, podrían cruzarse (un cierre y una asistencia, o dos cierres superpuestos, a la vez). Por la API manda el bloqueo consultivo de cierres (DT-4), que las serializa. | Deuda en el backlog. |

- **Sin fallas en:** aislamiento y RLS de `cierres` y de los triggers; permisos de las 4 rutas; ids raros; idempotencia
  por academia; entradas (horas, fechas, detalle con Unicode); bordes de Lima con `TZ=Asia/Tokyo`; concurrencia y ciclos
  de bloqueo por la API; orden de los rechazos de las particulares; semilla.
