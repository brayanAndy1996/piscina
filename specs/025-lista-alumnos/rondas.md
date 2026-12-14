# Rondas adversariales: 025 · Lista de alumnos con filtros

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios de ruta crítica que se atacan:

- **025a:** 1 a 6 (permisos, inventario del alumno, aislamiento entre academias, datos sensibles y de menores, solo
  lectura sin rastro del texto buscado, nunca un cliente en la lista general).
- **025b:** 25, 26 y 28 (vista por clase: «Pago pendiente» igual al cupo reservado, bordes de la reserva y del mes, ids de
  otra academia) y 32 a 35 (asistencia de hoy del entrenador: permisos, contenido, nunca clases ni alumnos ajenos, rutas
  del personal cerradas y solo lectura).

## Entrega 025a · Ronda 1

**Fecha:** 11/12/2026. **Criterios atacados:** 1 a 6 (permisos y sesiones, inventario del alumno, aislamiento entre
academias, datos de menores y sensibles, solo lectura sin rastro del texto buscado, clientes fuera de la lista).

**Resultado:** sin fallas críticas ni altas. No se abre otra ronda (D-31).

- **F1 (baja, criterio 11). Corregida en `e825da0`.** El texto de la búsqueda aceptaba entradas sin dos caracteres
  visibles (espacios de ancho cero, Braille en blanco, controles bidireccionales, una sola letra con tilde). Ahora usa
  `textoDeLaListaSchema`, basado en `textoVisibleSchema`.
- **F2 (baja, criterio 1). Deuda.** Un ALUMNO que envía un cuerpo que no es JSON válido recibe 400 o 413 antes que 403;
  el criterio 1 pide 403 también con un cuerpo inválido. Viene del guard de permisos común y de
  `POST /api/alumnos/buscar` (008). Queda en la deuda de la 025a de `specs/backlog.md`.
- **F3 (media, criterio 21). Corregida en `b284d51`.** Un 403 dejaba en pantalla la lista anterior. Ante 403 o 401 ya no
  queda ninguna lista; el aviso de reintento con la última lista buena queda solo para errores de red o 5xx.

**Cambio a una prueba protegida después de su commit en rojo.** `6f02292` corrigió la espera del caso «texto parcial»
(`{ texto: 'DeAcademia' }`) de `backend/test/integracion/lista-alumnos/aislamiento.test.ts` (criterio 3 a). El caso
esperaba 4 alumnos en cada academia. Según el criterio 11 (cada palabra tiene que estar dentro de «nombres apellidos»,
y la persona P de A se llama «Paula PersonaEnAZq»), A trae 3 (Alma, Aldo y Aura) y B trae 2 (Bruno y Berta). La
corrección sale de la spec y no de la implementación; el caso sigue comparando con la otra academia y no se debilitó.
Los títulos de las líneas 149 y 161 todavía dicen «4 alumnos» (menor, en la deuda de `specs/backlog.md`).

## Entrega 025b · Ronda 1

**Fecha:** 12/12/2026. **Criterios atacados:** 25, 26, 28 y 32 a 35 (vista por clase: reservas y bordes del mes, ids de
otra academia; asistencia de hoy del entrenador: permisos, contenido, nunca clases ni alumnos ajenos, rutas del personal
cerradas y solo lectura). **Sobre:** `e691fbc` (backend).

**Resultado:** sin fallas críticas ni altas. No se abre otra ronda (D-31).

- **R1-1 (baja, criterio 33). Deuda, con una pregunta abierta a Bryan.** Una falta cubierta (`inasistencias.asistencia_id`)
  por una asistencia autorizada en otro horario (020) sale `SIN_REGISTRO` en la clase normal. La definición de «Asistencia
  de hoy» lo respalda, pero choca con la frase del criterio 33: «una falta cubierta por un registro posterior sale como la
  asistencia». **Pregunta a Bryan:** ¿una autorización en otro horario cubre la falta de la clase normal? **Propuesta:**
  mantener `SIN_REGISTRO` y aclarar la frase en la spec.
- **R1-2 (baja).** Una falta que crea una recuperación de cierre (017b, `candidatosDeRecuperacion` en `faltas.service.ts`) del mismo día de la
  semana cuenta como falta de la clase normal desde que termina la recuperación, y puede verse como `FALTA` antes de que
  termine esa clase. Deuda, sin ronda (D-31).

Las dos fallas están en la deuda de la 025b de `specs/backlog.md`.

**Cambio a una prueba protegida después de su commit en rojo.** `f3d16c0` (antes de la implementación) cambió
`backend/test/integracion/panel-entrenador/asistencia-de-hoy.test.ts`: un helper `de(clave)` lanza si falta el alumno
sembrado, para cumplir `noUncheckedIndexedAccess`. Según su mensaje, no cambia lo que se prueba. Es el único commit después
de `ec7f332` que toca las pruebas protegidas (`git log ec7f332..HEAD` sobre esas rutas); ningún commit de implementación lo hace.
