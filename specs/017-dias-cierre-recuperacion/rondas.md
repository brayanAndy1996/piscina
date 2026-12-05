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

## Entrega 017b · Ronda 1

- **Fecha:** 05/12/2026
- **Código atacado:** hasta `edaae20` (migraciones `recuperaciones_cierre` y `recuperaciones_cierre_otra_academia`,
  asignar y cambiar la recuperación, choque del entrenador en los dos sentidos, sesiones del día en el marcado y el
  registro posterior, faltas de la recuperación, consulta del mes, paneles del alumno y del entrenador, pantallas y
  semilla).
- **Qué se atacó:** aislamiento entre academias y entre alumnos (ids de cierre y de clase de otra academia, hermanos,
  `?alumnoId=` y `?entrenadorId=`, la recuperación de una clase ajena); permisos de la ruta `PUT` y de los paneles;
  entradas del `PUT` (horas que no están en punto, 19:30, 20:00, motivo vacío o invisible); la regla «una por día» entre
  la clase normal y la recuperación con matrículas creadas después de asignar (renovación, inscripción nueva, cambio de
  horario); la anulación y el nuevo registro de un cierre con recuperaciones; bordes de Lima con el proceso en
  `TZ=Asia/Tokyo` (la recuperación de 19:00 a 20:00, el cambio de día en UTC); concurrencia (seis ráfagas: dos marcados de
  la misma recuperación, cambio contra marcado en el borde, anulación contra marcado, tarea contra registro posterior,
  asignación contra alta de particular, asignación contra cierre); los triggers nuevos fuera de la API.
- **Resultado:** una falla alta confirmada (A-1), que abre esta ronda; una media (M-2) que el orquestador decide corregir
  en esta tanda por ser barata; una baja en sospecha (B-3), deuda.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| A-1 | alta (confirmada) | DR-9 (criterio 26, `ALUMNOS_CON_CLASE_ESE_DIA`) solo mira las matrículas que existen al asignar. Lo normal es asignar la recuperación antes de la renovación (los feriados del mes siguiente se registran antes) o antes de una inscripción nueva; entonces el alumno termina con su clase normal y la recuperación el mismo día y, por «una asistencia por día» (RN-16, DR-10), pierde una clase pagada: la segunda responde `ASISTENCIA_YA_REGISTRADA`; si no va a ninguna, recibe dos faltas. El criterio 35 decía que eso solo pasaba tras un cambio de horario (010c, riesgo aceptado): es falso. Reproducido por la API: el 11/11 se asigna el miércoles 9/12 a las 10:00 la recuperación del lunes 7/12; el 26/11 se renueva diciembre con lunes, miércoles y viernes a las 18:00; el 9/12 a las 10:05 el marcado responde 201 `RECUPERACION` y a las 18:05, 409 `ASISTENCIA_YA_REGISTRADA`. | **Decisión de Bryan (05/12/2026), opción a), D-33:** la asistencia a una recuperación no cuenta para «una asistencia por día»; el alumno puede ir a su clase normal y a la recuperación el mismo día y cada una descuenta su clase; si falta a las dos, son dos faltas. DR-9 se mantiene al asignar. Cambian DR-10 y los criterios 24, 29, 31, 32 y 35; criterio nuevo 41. Bryan aprobó también A7 (cambio a pruebas protegidas). |
| M-2 | media (confirmada) | DT-30: la fila de la recuperación de un cierre `ANULADO` sigue ocupando `recuperaciones_cierre_una_por_dia_key`. Al anular y volver a registrar el cierre (la forma de «editar», DR-4), asignar la misma fecha a la clase responde 409 `HORARIO_NO_PERMITIDO` con `motivo` `DIA_DE_LA_CLASE`, un mensaje engañoso; a fin de mes puede dejar la clase sin fecha posible. | El orquestador decide corregirla en esta tanda (decisión técnica, barata): la recuperación de un cierre anulado deja de ocupar su fecha (columna `vigente` e índice único parcial, DT-30 actualizada). Criterio nuevo 42. Toca pruebas protegidas del criterio 23: A8, pendiente de la aprobación de Bryan. |
| B-3 | baja (sospecha) | Los triggers nuevos (`recuperaciones_cierre_coherente`, la nueva versión de `cierres_sin_superposicion` y `cierres_anulacion_sin_asistencias`) no toman bloqueo: dos escrituras directas en la base, fuera de la API, podrían cruzarse. Por la API manda el bloqueo consultivo de cierres (DT-4). | Deuda en el backlog, junto a S-3 de la 017a. |

- **Sin fallas en:** aislamiento entre academias y entre alumnos; permisos; entradas; bordes de Lima con
  `TZ=Asia/Tokyo`; concurrencia (seis ráfagas, sin 500 ni `40P01`).
- **Siguiente:** test-writer escribe en rojo las pruebas protegidas de los criterios 41 y 42 y los cambios A7 (y A8 si
  Bryan lo aprueba); backend corrige; ronda 2 sobre lo cambiado.
