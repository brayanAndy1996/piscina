# Rondas adversariales: 041a · Ficha limitada y aprobaciones

Registro según D-31. Como máximo 3 rondas. Las fallas críticas o altas se convierten en criterios de `spec.md`; las medias o bajas
no abren otra ronda: quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Ronda 1 (23/12/2026, sobre el commit dd2b8b3): sin críticas ni altas

El alcance del ataque es el de la T15 de `tasks.md`: claves de más en cualquier ruta del entrenador, volcado del padrón, DNI como
oráculo, pendiente visible en `mi-panel` o en `estilos`, confirmar una versión que cambió, aprobar y rechazar a la vez, e ids de
otro tipo o de otra academia.

- **F-1 (media, corregida en 396ef440):** aprobar una evaluación a la vez que otra operación que bloqueaba al entrenador
  (programar una clase particular, o desactivarlo) daba `40P01` y un 500 a una de las dos. Se revertía entera, sin datos
  dañados. Ahora toda resolución bloquea juntos al entrenador y a quien resuelve, en una sola sentencia ordenada por id, antes
  que el alumno y la propuesta. Su prueba propia es `backend/test/integracion/aprobaciones/interbloqueo-con-el-entrenador.test.ts`.
- **F-2 (baja, deuda):** tras confirmar la evaluación A y rechazar la B del mismo mes, reenviar A responde `CONFIRMADA` sin
  escribir (criterio 13), y la ficha del entrenador sigue diciendo `RECHAZADA` hasta fin de mes: `progreso.service.ts` toma como
  «su última versión» la última propuesta del mes, aunque esté rechazada. La familia ve lo correcto. Hay que decidir la regla en
  la spec (criterios 13 y 27).
- **F-3 (baja, deuda):** el buscador no ignora acentos ajenos al español (`À`, `Ç`). Viene de
  `backend/src/comun/busqueda/normalizar.ts` (025): `CON_TILDE` solo pliega `áéíóúüñ`. Afecta también a la lista de alumnos de
  recepción, que usa la misma función.
- **Observación (no es falla):** el entrenador puede leer las evaluaciones y los comentarios de cualquier alumno visible por
  `GET /api/mis-alumnos/{id}/evaluaciones` y `GET /api/mis-alumnos/{id}/comentarios` sin que quede `FICHA_CONSULTADA`. El
  criterio 8 solo habla de la ficha, que es la única con datos médicos.
- **Aparte, encontrado por los E2E y corregido en c1e7dc9:** la API no arrancaba compilada con `tsc` porque faltaba
  `@Inject(ThrottlerStorage)` en el buscador de alumnos. Las pruebas con SWC no lo veían.

No se abre la ronda 2. Quedan como deuda F-2 y F-3; el texto de la nota para `specs/backlog.md` está en `cierre.md`.

## Comprobaciones de cierre

Pendiente de completar por el orquestador.
