# 017 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-13, A1 y A2) y el
orquestador acepte DT-1 a DT-17. Los commits de pruebas protegidas dicen «Pruebas protegidas (017): … (en rojo)», y las
pruebas llevan al inicio `// spec: 017-dias-cierre-recuperacion (pruebas protegidas)` (marca de tres dígitos también en
la 017b, por la deuda (a) de la 010d).

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde DR-1 a DR-13 y aprueba A1 y A2; el orquestador acepta DT-1 a
  DT-17. Si una respuesta cambia un criterio (sobre todo DR-3, DR-8, DR-9, DR-10 y DR-13), el especificador lo ajusta
  antes de T1.

## Entrega 017a · cierres

### Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las listas de A1,
  `CODIGOS_RECHAZO_ASISTENCIA` (A2), la lista de triggers de `asistencias` e `inasistencias`, la tabla de validaciones y
  el orden de bloqueos del marcado (009), los errores de las escrituras de particulares (016), `PREFIJOS_SIN_HEAD` y la
  lista de acciones de auditoría. Si alguna fija algo más, parar y avisar al orquestador. (Impacto en especificaciones
  anteriores)
- [x] T2 · test-writer · A1 y A2, con la nota en la cabecera y sin quitar nada (criterios 1 y 19).
- [x] T3 · test-writer · Modelo: `CHECK` con sus bordes, transiciones, superposición, RLS y privilegios como app y como
  dueño; triggers de defensa en `asistencias` e `inasistencias` (criterios 1 a 3).
- [x] T4 · test-writer · Permisos y orden de respuestas, aislamiento con dos academias, ids y actor vigente (criterios 4
  a 6).
- [x] T5 · test-writer · Registrar con su clave y sus 409, bordes en Lima con `TZ=Asia/Tokyo`, anular y auditoría
  (criterios 7 a 10).
- [x] T6 · test-writer · Marcado y registro posterior en una ocurrencia cerrada, tarea de faltas sin falta en lo cerrado,
  particulares con `HORARIO_CERRADO` (criterios 13 a 15 y 17).
- [x] T7 · test-writer · Concurrencia con esperas comprobadas en `pg_locks`, sin `40P01` ni 500 (criterio 16).
- [x] T8 · tester · Confirmar que T2 a T7 fallan por la razón esperada; commit «Pruebas protegidas (017): … (en rojo)».

### Implementación

- [x] T9 · backend · Migración `<marca>_cierres`, `schema.prisma`, `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`
  (criterios 1 a 3).
- [x] T10 · backend · Contratos de `cierres.ts` y `CLASE_CERRADA` en `asistencia.ts`, con sus pruebas (criterio 19).
- [x] T11 · backend · Dominio de `cierres` (franja, afectación, permitido) con pruebas unitarias en Lima (criterios 7, 8
  y 13).
- [x] T12 · backend · Módulo `cierres`: bloqueo consultivo, registrar, anular, lista, detalle con afectados, auditoría;
  `/cierres` en `PREFIJOS_SIN_HEAD` (criterios 4 a 12).
- [x] T13 · backend · `asistencia`: compartido en marcado, posterior y tarea; `CLASE_CERRADA`; faltas sin lo cerrado
  (criterios 13 a 16).
- [x] T14 · backend · `clases-particulares`: compartido y `HORARIO_CERRADO` (criterio 17).
- [x] T15 · backend · Lo existente que no cambia (pruebas no protegidas) y semilla con su prueba (criterios 18 y 21).
- [x] T16 · frontend · `/panel/cierres` y su detalle, formulario y anulación; mensaje `CLASE_CERRADA` en asistencia
  (criterio 20).
- [x] T17 · test-writer · E2E de cierres y su sembrador (criterio 21).

### Ataque y revisión

- [x] T18 · adversarial · Ronda 1 sobre los criterios críticos de la 017a, registrada en `rondas.md` (como mucho 3
  rondas, D-31).
- [x] T19 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
- [x] T20 · documentador · Documentación de la 017a, tareas marcadas y último commit (criterio 22).

**Referencias de la 017a**

- Aprobación y cambios a pruebas protegidas: Bryan aprobó la spec con DR-1 a DR-13 (`d6d9dbd`). A1 (`8608624`) y A2
  (`26e17e0`) cambian las listas exactas y `CODIGOS_RECHAZO_ASISTENCIA`, y `5c0395e` los recoge en la spec. A3 (`69a5fa6`)
  y A4 (`89a7bc6`) corrigen la preparación de dos pruebas; Bryan los aprobó el 04/12/2026 y `7f35e26` los registra.
- Pruebas protegidas (T2 a T7): `e73e56a` (criterios 1 a 3), `597ee3c` (4 a 8 y 10), `29d961c` (9 a 12), `91a48dd` (13 a
  15), `0b81d40` (17), `b3faf99` (16), `4833c7d` (18) y `ab1897b` (19). El E2E del criterio 21 es `19d813c`. En rojo (T8):
  `c817924`.
- Backend (T9 a T15): `4ea85f5` (migración, modelo y privilegios), `6df7ff3` (contratos y `CLASE_CERRADA`), `22f10f2`
  (módulo, marcado, faltas y particulares), `06cb8a5` (lecturas del detalle y pruebas de dominio), `d0a6b83` (cierre de la
  017a) y `93447ab` (semilla, con su prueba). T15 ya estaba marcada.
- Frontend (T16): `b75755d` (pantalla) y `fd9b539` (`CLASE_CERRADA` y `HORARIO_CERRADO`).
- Ronda adversarial 1 (T18): sin fallas críticas ni altas (`b6f9479`, `rondas.md`). F-1 y O-2, bajas, se corrigieron en
  `4c1278d`; S-3, baja, es deuda en `specs/backlog.md`.
- Revisión (T19): `408e6d3`.
- Resultado del tester (T19): `npm test`, 23 897 pruebas en verde, 0 fallan y 95 se saltan por el entorno; E2E, 21 de 21.
  Pruebas protegidas intactas: ningún commit de implementación tocó un archivo con la marca de pruebas protegidas de la
  017, ni los archivos de A1 y A2 (comprobado con `git show` sobre cada commit de implementación).

## Entrega 017b · recuperaciones

### Pruebas protegidas

- [ ] T21 · test-writer · Comprobar qué pruebas protegidas fijan las claves de `resultadoAsistenciaSchema` y de los
  registros del mes, las rutas de `/mi-panel` y `/mi-horario`, los inventarios de escrituras del alumno y del entrenador
  y el choque de la 016. Si alguna fija algo más, parar y avisar.
- [ ] T22 · test-writer · Modelo de `recuperaciones_cierre`, su trigger, la anulación con asistencias y la defensa con
  la ventana de la recuperación (criterios 23 y 24).
- [ ] T23 · test-writer · Asignar y cambiar: aislamiento, orden de errores, choques en los dos sentidos, auditoría
  (criterios 25 a 28).
- [ ] T24 · test-writer · Marcar, ventana en Lima con `TZ=Asia/Tokyo`, posterior, falta, consulta del mes y «no vale
  fuera de su sitio» (criterios 29 a 32, 34 y 35).
- [ ] T25 · test-writer · Idempotencia y concurrencia (criterio 33).
- [ ] T26 · test-writer · Paneles del alumno y del entrenador, con hermanos y con dos entrenadores (criterios 36 y 37).
- [ ] T27 · tester · Confirmar que T22 a T26 fallan por la razón esperada; commit «Pruebas protegidas (017): … (en
  rojo)».

### Implementación

- [ ] T28 · backend · Migración `<marca>_recuperaciones_cierre` y `schema.prisma` (criterios 23 y 24).
- [ ] T29 · backend · Contratos de la 017b con sus pruebas (criterio 38).
- [ ] T30 · backend · Dominio y servicio de recuperaciones; choque del entrenador con recuperaciones en la 016; cierre y
  anulación con recuperaciones (criterios 2, 7, 9, 25 a 28).
- [ ] T31 · backend · Sesiones del día en el marcado y el posterior, faltas de la recuperación, consulta del mes
  (criterios 29 a 35).
- [ ] T32 · backend · Rutas de los paneles del alumno y del entrenador (criterios 36 y 37).
- [ ] T33 · frontend · Diálogo de recuperación, etiqueta «Recuperación», secciones de los paneles (criterio 39).
- [ ] T34 · backend y test-writer · Semilla y E2E de la 017b (criterio 39).

### Ataque y revisión

- [ ] T35 · adversarial · Ronda 1 sobre los criterios críticos de la 017b, registrada en `rondas.md`.
- [ ] T36 · revisor y tester, a la vez · Revisión; suite completa, lint y tipos.
- [ ] T37 · documentador · Documentación de la 017b, tareas marcadas y último commit (criterio 40).

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (017a: T8)
- [ ] Pruebas escritas por test-writer y confirmadas en rojo (017b: T27)
- [x] Pruebas en verde tras la implementación (017a)
- [ ] Pruebas en verde tras la implementación (017b)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (017a: T18)
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas (017b: T35)
