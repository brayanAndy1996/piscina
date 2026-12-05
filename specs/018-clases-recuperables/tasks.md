# 018 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-14, A1 a A3) y el
orquestador acepte DT-1 a DT-20. Los commits de pruebas protegidas dicen «Pruebas protegidas (018): … (en rojo)», y las
pruebas llevan al inicio `// spec: 018-clases-recuperables (pruebas protegidas)` (marca de tres dígitos también en la
018b, por la deuda (a) de la 010d). `rondas.md` se crea con la primera ronda adversarial.

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde DR-1 a DR-14 y aprueba A1, A2 y, si aparece, A3; el orquestador
  acepta DT-1 a DT-20. Si una respuesta cambia un criterio (sobre todo DR-1, DR-2, DR-7, DR-8, DR-9, DR-10 y DR-12), el
  especificador lo ajusta antes de T1.

## Entrega 018a · clases recuperables

### Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las listas de A1, la
  matriz de permisos (A2, también en `planes-clases/permisos.test.ts`, `pagos/permisos.test.ts`, `caja/permisos.test.ts`,
  `caja/historial-permisos.test.ts` y la web), las claves de `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema`,
  `PREFIJOS_SIN_HEAD`, la lista de acciones de auditoría y las rutas de `/mi-panel`. Si alguna fija algo más, parar y
  avisar al orquestador. (Impacto en especificaciones anteriores)
- [x] T2 · test-writer · A1 (primera parte) y A2, con la nota en la cabecera y sin quitar nada (criterios 1, 2 y 14).
- [x] T3 · test-writer · Modelo: `CHECK` con sus bordes, trigger `clases_recuperables_coherente`, único parcial, RLS y
  privilegios como app y como dueño (criterio 1).
- [x] T4 · test-writer · Permisos y orden de respuestas, aislamiento con dos academias y entre alumnos, ids y actor
  vigente (criterios 2 a 4).
- [x] T5 · test-writer · Habilitar con su clave y sus 409 en orden, bordes en Lima con `TZ=Asia/Tokyo` (el día 1 antes y
  después del cierre de mes), anular y auditoría (criterios 5, 6, 8 y 9).
- [x] T6 · test-writer · Concurrencia con esperas comprobadas en `pg_locks`, sin `40P01` ni 500 (criterio 7).
- [x] T7 · test-writer · Estado visible y vencimiento en Lima; panel del alumno con hermanos (criterios 10 y 13).
- [x] T8 · tester · Confirmar que T2 a T7 fallan por la razón esperada; commit «Pruebas protegidas (018): … (en rojo)».

### Implementación

- [x] T9 · backend · Migración `<marca>_clases_recuperables`, `schema.prisma`, `PRIVILEGIOS_APP` y
  `scripts/lib/rol-app.mjs` (criterio 1).
- [x] T10 · backend · Contratos de `recuperables.ts`, las dos filas de `permisos.ts` y `recuperables?` en `asistencia.ts`,
  con sus pruebas (criterio 14).
- [x] T11 · backend · Dominio de `recuperables` (meses, estado visible, decisiones de habilitar) con pruebas unitarias en
  Lima (criterios 5, 6 y 10).
- [x] T12 · backend · Módulo `recuperables`: habilitar, anular, ficha, auditoría; `/clases-recuperables` en
  `PREFIJOS_SIN_HEAD` (criterios 2 a 9 y 11).
- [x] T13 · backend · `recuperables?` en el marcado; ruta del panel del alumno (criterios 12 y 13).
- [x] T14 · backend · Lo existente que no cambia (pruebas no protegidas) y semilla con su prueba (criterios 16 y 18).
- [x] T15 · frontend · Sección «Clases recuperables» de la ficha con habilitar y anular; «Recuperables: …» en el escaneo;
  sección del panel del alumno (criterio 15).
- [x] T16 · test-writer · E2E de clases recuperables y su sembrador (criterio 16).

### Ataque y revisión

- [x] T17 · adversarial · Ronda 1 sobre los criterios críticos de la 018a, registrada en `rondas.md` (como mucho 3
  rondas, D-31).
- [x] T18 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
- [x] T19 · documentador · Documentación de la 018a, tareas marcadas y último commit (criterio 17).

**Referencias de la 018a**

- Aprobación y especificación: `23c2a2d` (aprobada por Bryan: DR-1 a DR-14, A1 y A2; T0) y `2f64790` (DT-21 a DT-23).
  La DT-24 se añade en la documentación de esta entrega.
- Pruebas protegidas: `bfdaa94` (A1) y `79b5686` (A2), T2; `ae6439e`, `ef1df5a`, `83f27de`, `c31ddbe` y `a4fcc48` (en
  curso), T2 a T7; `5f9d853` (en rojo), T8.
- Implementación: `644ab6b` (migración, privilegios y contratos), `2eec757` (módulo, dominio, panel del alumno y
  escaneo), `2ad2e2f` (semilla y pruebas de lo existente) y `9927bb8` (backend), T9 a T14.
- Web, T15: `e74de0a`. E2E y su sembrador, T16: `c88accc`.
- Ataque adversarial, T17: ronda 1 en `rondas.md`, sin fallas críticas ni altas. `9e30700` corrige B-1 (la semilla). M-1 y
  B-2 son deuda en `specs/backlog.md`.
- Revisión, T18: `10c3911`, con las sugerencias aplicadas del revisor; las que no se aplicaron están en la deuda de
  `specs/backlog.md`.
- Suite completa sobre `9e30700`: Vitest, 25 019 pasan, 0 fallan y 95 se saltan; E2E, 23 de 23; lint, prettier y tipos
  pasan; las pruebas protegidas siguen intactas (verificador). Tras `10c3911` se corrieron las pruebas afectadas:
  integración de `recuperables`, 326 de 326; contratos, 93 de 93; frontend, 50 de 50; y tipos.

## Entrega 018b · agenda de recuperación

### Pruebas protegidas

- [ ] T20 · test-writer · Comprobar qué pruebas protegidas fijan `contarOcupacion`, `contarInscritos`, los códigos de
  cupo de cada flujo, la definición de `asistencias_recuperacion_coherente` (A3), la elección de la sesión y P-1 de la 017,
  las claves de los registros del mes y las rutas de `/mi-horario`. Si alguna fija algo más, parar y avisar.
- [ ] T21 · test-writer · A1 (segunda parte) y, si aparece, A3.
- [ ] T22 · test-writer · Modelo de `recuperaciones_agendadas`, su trigger y la nueva rama de
  `asistencias_recuperacion_coherente`, con la sesión de la base en `Asia/Tokyo` (criterios 19 y 20).
- [ ] T23 · test-writer · Aforo por día en cada flujo de cupo y concurrencia sobre el último cupo, determinista con
  `pg_locks` (criterios 21 y 22).
- [ ] T24 · test-writer · Aislamiento, agendar con sus 409 en orden, cancelar, bordes en Lima y auditoría (criterios 23,
  25 a 27).
- [ ] T25 · test-writer · Marcar, ventana en Lima con `TZ=Asia/Tokyo`, posterior, falta, una por día y la misma hora,
  cierres y consulta del mes (criterios 28 a 31 y 33 a 35).
- [ ] T26 · test-writer · Idempotencia y concurrencia de la asistencia (criterio 32).
- [ ] T27 · test-writer · Paneles del alumno y del entrenador, con hermanos y con dos entrenadores (criterios 36 y 37).
- [ ] T28 · tester · Confirmar que T21 a T27 fallan por la razón esperada; commit «Pruebas protegidas (018): … (en rojo)».

### Implementación

- [ ] T29 · backend · Migraciones `<marca>_recuperaciones_agendadas` y `<marca>_asistencia_de_agendada`, `schema.prisma`,
  `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` (criterios 19 y 20).
- [ ] T30 · backend · Contratos de la 018b con sus pruebas (criterio 38).
- [ ] T31 · backend · Ocupación por día en `contarOcupacion` y `contarInscritos`; `contarAgendadasDelDia` (criterio 21).
- [ ] T32 · backend · Dominio y servicio de la agenda: oferta, detalle, agendar y cancelar, con auditoría;
  `/recuperaciones-agendadas` en `PREFIJOS_SIN_HEAD`; `RECUPERABLES_CON_USO` con agendadas que apartan (criterios 8, 22
  a 27 y 35).
- [ ] T33 · backend · Sesiones del día con agendadas en el marcado y el posterior, faltas de la agendada, consulta del mes
  (criterios 28 a 34).
- [ ] T34 · backend · Rutas de los paneles del alumno y del entrenador (criterios 36 y 37).
- [ ] T35 · frontend · Agendar y cancelar en la ficha, etiqueta «Recuperación» en el escaneo y en la lista del mes,
  secciones de los paneles (criterio 39).
- [ ] T36 · backend y test-writer · Semilla y E2E de la 018b (criterio 40).

### Ataque y revisión

- [ ] T37 · adversarial · Ronda 1 sobre los criterios críticos de la 018b (sobre todo el aforo en los seis flujos y la
  agendada frente a la 009 y la 017), registrada en `rondas.md`. Como mucho 3 rondas (D-31).
- [ ] T38 · revisor y tester, a la vez · Revisión; suite completa, lint y tipos.
- [ ] T39 · documentador · Documentación de la 018b, tareas marcadas y último commit (criterio 41).

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (018a: T8)
- [ ] Pruebas escritas por test-writer y confirmadas en rojo (018b: T28)
- [x] Pruebas en verde tras la implementación (018a)
- [ ] Pruebas en verde tras la implementación (018b)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (018a: T17)
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas (018b: T37)
