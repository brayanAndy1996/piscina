# 013 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan con la spec aprobada por Bryan el 29/11/2026 (DR-1 a DR-10,
A1 y A2) y DT-1 a DT-21 aceptadas por el orquestador. Los commits de pruebas protegidas dicen «Pruebas protegidas (013): … (en rojo)», y
las pruebas llevan al inicio `// spec: 013-evaluaciones-nivel (pruebas protegidas)` (DT-17).

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde P1 a P10 y aprueba A1 y A2; el orquestador acepta DT-1 a DT-21.
  **Hecho (29/11/2026):** Bryan aprobó la propuesta de las diez (DR-1 a DR-10 de `spec.md`), A1, A2 y la entrega única; el
  orquestador aceptó DT-1 a DT-21, incluida DT-6. Ningún criterio cambió de contenido.

## Pruebas protegidas

- [ ] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las cuatro listas de A2,
  el inventario de la 012 (A1), `PREFIJOS_SIN_HEAD` y la lista de tipos de `public`. Si alguna otra lo fija, parar y
  avisar al orquestador. (Impacto en especificaciones anteriores)
- [ ] T2 · test-writer · A1 y A2: `PERMITIDAS_AL_ENTRENADOR` con las tres escrituras; las dos tablas en
  `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `sembradores.ts` y `migraciones.test.mjs`, con la nota en la
  cabecera de cada archivo y sin quitar nada (criterios 1, 2 y 5).
- [ ] T3 · test-writer · Modelo: únicos, `CHECK`, llaves, trigger de la resolución, privilegios y RLS, como app y como
  dueño (criterios 1 y 2).
- [ ] T4 · test-writer · Permisos y su orden en las nueve rutas; el 404 idéntico en los siete casos de las rutas del
  entrenador; agregados en la consulta y las cabeceras; dos academias con la misma persona entrenadora y alumna
  (criterios 3, 4 y 6).
- [ ] T5 · test-writer · La evaluación: solo la propia de M, nunca la de otro entrenador o mes, `MES_CAMBIO`, claves de
  más, alumno que deja de ser suyo; concurrencia con otro `PUT`, el cambio de horario, el marcado y el cierre de mes, sin
  `40P01` (criterios 8 y 10).
- [ ] T6 · test-writer · La recomendación: alta, repetición idempotente, pendiente de otro, mismo nivel y dos a la vez
  (criterio 14).
- [ ] T7 · test-writer · La resolución: aprobar (nivel, estado, auditoría, sin tocar matrículas ni clases), rechazar,
  una sola vez y las carreras de resoluciones (criterios 17 a 19).
- [ ] T8 · test-writer · El panel: el alumno sale de la sesión, hermanos, `INACTIVO`; lo que no llevan las respuestas
  nuevas (textos únicos); 20 lecturas sin cambios y otros métodos en 404 (criterios 21 a 23).
- [ ] T9 · tester · Confirmar que T2 a T8 fallan por la razón esperada (salvo las listas de A2 y A1, que fallan hasta la
  migración y las rutas); commit «Pruebas protegidas (013): … (en rojo)».

## Implementación

- [ ] T10 · backend · Contratos de `evaluaciones.ts`, `nivelesPorEstilo`, tiempos y sus pruebas unitarias (criterios 13 y
  26).
- [ ] T11 · backend · Migración, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 1 y 2).
- [ ] T12 · backend · `exigirCeldaDelPermiso` (DT-13); módulo `evaluaciones`: lecturas sin Nest, `PUT` de la evaluación y
  `POST` de la recomendación con el orden de DT-6 (criterios 3, 4, 7 a 10, 14 y 15).
- [ ] T13 · backend · Bandeja, aprobación y rechazo con auditoría (criterios 16 a 19; DT-15, DT-20, DT-21).
- [ ] T14 · backend · Las tres lecturas del progreso, `no-store` y `/cambios-de-nivel` en `PREFIJOS_SIN_HEAD`
  (criterios 12, 21, 24 y 25; DT-12, DT-14).
- [ ] T15 · backend · Pruebas de integración no protegidas: contenido de las lecturas (12 y 24), validaciones (9),
  bordes de Lima con `TZ=Asia/Tokyo` (11), lo que no hace la recomendación (15), la bandeja (16), después del cambio de
  nivel con la 008 a la 012 (20), cabeceras, `HEAD` y registro técnico (25). Correr por archivo las de la 010c, la 011 y
  la 012 que tocan lo mismo.
- [ ] T16 · frontend · `SeccionProgreso`; en la ficha del entrenador, «Progreso», «Evaluar {mes}» y «Recomendar cambio de
  nivel»; `PaginaEvaluacion`; «Mi progreso» en el panel del alumno; «Cambios de nivel» y la sección «Progreso» de
  recepción; ajustar las pruebas de componentes de la 011 y la 012 (criterios 27 a 29; DT-18).
- [ ] T17 · frontend · E2E del flujo completo con el sembrador por SQL (criterio 30; DT-19).

## Ataque, revisión y cierre

- [ ] T18 · adversarial · Ataque de la 013 (hasta 3 rondas, D-31; registro en `rondas.md`): ids de alumnos de otro
  entrenador, de otra academia, de clientes y de meses pasados o siguientes en las escrituras; evaluaciones de otro
  entrenador o de otro mes; el borde del mes en Lima con el formulario abierto; recomendaciones dobles y cruzadas; aprobar
  dos veces, aprobar una rechazada, aprobar y rechazar a la vez; reasignaciones y cambios de horario a la vez que las
  escrituras; el entrenador, el alumno y el Superadmin en las rutas de recepción; hermanos y la misma persona en dos
  academias en el panel; datos sensibles en las respuestas y los registros.
- [ ] T19 · revisor y tester (a la vez) · Revisión contra la spec y las convenciones (ciclos de importación de DT-1);
  suite completa, lint y tipos. Antes, el orquestador revisa con `git diff` que ningún commit de implementación tocó las
  pruebas protegidas.
- [ ] T20 · documentador · `docs/arquitectura.md`, la guía de Windows («Evaluar a un alumno y cambiar su nivel»),
  `README.md` y la nota de la 013 en `specs/backlog.md`; marcar estas tareas (criterio 31).

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas
