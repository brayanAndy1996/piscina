# 041 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la spec aprobada y las respuestas a P-1 a P-4. No espera a la
037, la 038 ni la 040. La 041b empieza con la 041a en `main`.

## 041a · Ficha limitada y aprobaciones

### Pruebas primero

- [x] T1 · test-writer · Utilidades y listas exactas: sembradores de las dos tablas, `escenario-evaluaciones`, privilegios y migraciones.
  Commit propio (criterios 10, 11)
- [x] T2 · test-writer · Protegidas que cambian, según la tabla de `spec.md`, con su motivo y su caso de reemplazo. Commit propio (criterios
  1 a 5, 12, 13, 17, 27, 30)
- [x] T3 · test-writer · Nuevas en rojo: visibles, claves de la ficha, lo prohibido, buscador y su límite, registro de consulta (criterios
  2 a 9)
- [x] T4 · test-writer · Nuevas en rojo: modelo, evaluación con versiones, comentarios y anulación (criterios 10 a 15, 19 a 21)
- [x] T5 · test-writer · Nuevas en rojo: bandeja, una sola vez, permisos, auditoría y quién ve cada estado (criterios 18, 22 a 28, 30)
- [x] T6 · tester · Confirma que las nuevas fallan por la razón esperada

### Implementación

- [x] T7 · backend · Contratos y matriz (criterios 1, 3, 6, 19, 22)
- [x] T8 · backend · Migración, `schema.prisma` y privilegios (criterios 10, 11)
- [x] T9 · backend · Alumno visible, ficha recortada, buscador y registro de consulta (criterios 2 a 9)
- [x] T10 · backend · Evaluación, recomendación y comentarios del entrenador; «Mis propuestas» (criterios 12, 13, 16, 17, 19, 27, 29, 31)
- [x] T11 · backend · Resolución común, bandeja, anulación y lecturas del personal y de la familia (criterios 14, 15, 18, 20 a 26, 28, 30)
- [x] T12 · frontend · Buscador, ficha, propuestas y estados del entrenador (criterio 32)
- [x] T13 · frontend · «Aprobaciones», comentarios en la ficha y en el panel del alumno (criterios 33, 34)
- [x] T14 · frontend · E2E nuevo y los de `evaluaciones`, `panel-entrenador`, `diseno` y capturas (criterio 34)

### Cierre

- [x] T15 · adversarial · `rondas.md`, máximo 3: claves de más en cualquier ruta del entrenador, volcado del padrón, DNI como oráculo,
  pendiente visible en `mi-panel` o en `estilos`, confirmar una versión que cambió, aprobar y rechazar a la vez, id de otro tipo o de B
- [x] T16 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T17 · documentador · Criterio 35 y cierre, cuando `docs/`, `README.md` y `specs/backlog.md` estén libres

## 041b · Fotos con aprobación

- [x] T18 · test-writer · Protegidas que cambian y utilidades de fotos. Commit propio (criterios 36 a 47)
- [x] T19 · test-writer · Nuevas en rojo: modelo, tabla de quién ve cada foto, subida, aprobar, rechazar, revocar, borrar y galería (criterios
  36 a 46)
- [x] T20 · tester · Confirma el rojo
- [x] T21 · backend · Dos migraciones, contratos, matriz y privilegios (criterios 36, 37, 46)
- [x] T22 · backend · Subida, lectura, borrado, consentimiento, resolución de fotos y limpieza; semilla de carga (criterios 38 a 47)
- [x] T23 · frontend · Fotos del entrenador y de la secretaria, y la bandeja (criterio 48); E2E (criterio 49)
- [x] T24 · adversarial · Máximo 3: archivo o miniatura de una pendiente con la sesión del alumno, aprobar durante la revocación, secretaria
  que sube o borra, archivos de una rechazada que siguen en el almacén, límite del mes con dos entrenadores
- [x] T25 · revisor y tester a la vez
- [ ] T26 · documentador · Documentación del criterio 49 y cierre

## Solo ruta crítica (en cada entrega)

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [x] `git diff`: ningún commit de implementación toca pruebas protegidas
- [x] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas

Casillas de la 041a y la 041b. La última queda sin marcar: la deuda de la 041a (F-2 y F-3) y la de la 041b (F-2 a F-4, en
`rondas.md`) siguen abiertas como deuda en `specs/backlog.md`. La 042 la marcó porque no tenía deuda; se marca cuando esta
no quede.
