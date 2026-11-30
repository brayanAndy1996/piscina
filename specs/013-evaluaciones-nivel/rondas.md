# Rondas adversariales: 013 · Evaluaciones, nivel por estilo y cambio de nivel

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Una sola entrega (013). Lo que se ataca: los criterios críticos 1 a 6, 8, 10, 14, 17 a 19 y 21 a 23, y cómo se conectan
con la 002 (sesión, desactivación y cambio de clave), la 004 (reasignación de clases), la 010c (cambio de horario y nivel
de las clases), la 011 (alumno de la sesión e inventario del alumno) y la 012 (`leerAlumnoDelEntrenador` e inventario
del entrenador). No se vuelven a atacar historias ya unidas a `main`.

## Entrega 013 · Ronda 1

- **Fecha:** 29/11/2026
- **Qué se atacó:** el entrenador con un alumno ajeno, otra evaluación u otro mes; el borde de Lima; la recomendación
  única en carrera (cuatro pedidos sobre la fila retenida); aprobar y rechazar una sola vez, en carrera; los roles; la
  auditoría; el choque con la clase y el cupo (010a y 010c); el panel de solo lectura; los datos sensibles, con el
  registro técnico en `trace`; los motivos con emojis e invisibles; la RLS y el trigger, que no se puede apagar; y el
  rendimiento.
- **Resultado:** ninguna falla crítica ni alta. Tres bajas, F-1 a F-3, pasan a deuda en la nota de la 013 de
  `specs/backlog.md`. No hubo criterios nuevos.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | Baja | La base acepta insertar directamente recomendaciones ya resueltas. El trigger es solo `BEFORE UPDATE`, y `resuelta_por` admite cualquier usuario de la academia. No se llega por la API. | Deuda. Un `BEFORE INSERT` lo corrige, pero exige cambiar la prueba protegida del criterio 2 de `solicitudes-reglas.test.ts`, que hoy acepta esas filas. |
| F-2 | Baja | Los `CHECK` de «al menos un visible» (`~ '[^[:space:]]'`) aceptan caracteres de ancho cero. La API los rechaza con `textoVisibleSchema`. | Deuda. Corregirlo exige una migración nueva que cambie esos `CHECK`. |
| F-3 | Baja | Se acepta un tiempo de 25 m mayor que el de 50 m. | Pregunta para Bryan. Propuesta: exigir `tiempo50m > tiempo25m` cuando vienen los dos. |

- **Sin fallas en:**
  - el entrenador con un alumno ajeno, otra evaluación u otro mes;
  - el borde de Lima;
  - la recomendación única en carrera (cuatro pedidos sobre la fila retenida);
  - aprobar y rechazar una sola vez, en carrera;
  - los roles;
  - la auditoría;
  - el choque con la clase y el cupo (010a y 010c);
  - el panel de solo lectura;
  - los datos sensibles, con el registro técnico en `trace`;
  - los motivos con emojis e invisibles, en la API;
  - el rendimiento.

## Cierre de la 013

- **Fecha:** 30/11/2026. El ataque se cerró en 1 de 3 rondas, sin fallas críticas ni altas, así que no hubo rondas
  adicionales ni criterios nuevos. Las bajas F-1 a F-3 quedan como deuda.
- **Revisión.** El revisor encontró dos hallazgos importantes: los motivos con saltos de línea, y una limpieza que solo
  cubría `\r\n`. Además, seis menores. Todos se corrigieron en `9cf6ca5` (web) y `55c6f45` (backend).
- **Ajustes a pruebas.** La única prueba protegida que cambió después del commit en rojo es
  `backend/test/integracion/evaluaciones/resolucion.test.ts`, en `2aeaa7f`: el helper `rechazar` mandaba el motivo
  válido aun cuando el caso pedía «sin cuerpo». Lo corrigió el test-writer antes de implementar. El verificador de
  pruebas protegidas (`scripts/verificar-pruebas-protegidas.mjs`) revisa los 13 commits de la 013 y sus 21 archivos
  protegidos: intactos.
- **Suite completa:** 20 344 pasan, 0 fallan y 95 se saltan.
- **E2E:** 15 de 15 en tres corridas seguidas.
- **Lint, tipos, build y pruebas protegidas:** en verde.
- **Commits.** Pruebas en rojo `bd56b8d`, y el caso «sin cuerpo» del rechazo en `2aeaa7f`; contratos `bcbf66c`;
  migración `71da48a`; servicios y rutas `249cf35`; pruebas no protegidas `8346ee3` y `39ec185`; web `ddf53af`; E2E
  `23a4337`; correcciones de la revisión `9cf6ca5` (web) y `55c6f45` (backend). El commit de cierre es «Cierre (013):
  tareas, ronda, deuda y documentación de las evaluaciones».
