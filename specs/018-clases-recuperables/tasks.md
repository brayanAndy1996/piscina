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

- [x] T20 · test-writer · Comprobar qué pruebas protegidas fijan `contarOcupacion`, `contarInscritos`, los códigos de
  cupo de cada flujo, la definición de `asistencias_recuperacion_coherente` (A3), la elección de la sesión y P-1 de la 017,
  las claves de los registros del mes y las rutas de `/mi-horario`. Si alguna fija algo más, parar y avisar.
- [x] T21 · test-writer · A1 (segunda parte) y, si aparece, A3.
- [x] T22 · test-writer · Modelo de `recuperaciones_agendadas`, su trigger y la nueva rama de
  `asistencias_recuperacion_coherente`, con la sesión de la base en `Asia/Tokyo` (criterios 19 y 20).
- [x] T23 · test-writer · Aforo por día en cada flujo de cupo y concurrencia sobre el último cupo, determinista con
  `pg_locks` (criterios 21 y 22).
- [x] T24 · test-writer · Aislamiento, agendar con sus 409 en orden, cancelar, bordes en Lima y auditoría (criterios 23,
  25 a 27).
- [x] T25 · test-writer · Marcar, ventana en Lima con `TZ=Asia/Tokyo`, posterior, falta, una por día y la misma hora,
  cierres y consulta del mes (criterios 28 a 31 y 33 a 35).
- [x] T26 · test-writer · Idempotencia y concurrencia de la asistencia (criterio 32).
- [x] T27 · test-writer · Paneles del alumno y del entrenador, con hermanos y con dos entrenadores (criterios 36 y 37).
- [x] T28 · tester · Confirmar que T21 a T27 fallan por la razón esperada; commit «Pruebas protegidas (018): … (en rojo)».

### Implementación

- [x] T29 · backend · Migraciones `<marca>_recuperaciones_agendadas` y `<marca>_asistencia_de_agendada`, `schema.prisma`,
  `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` (criterios 19 y 20).
- [x] T30 · backend · Contratos de la 018b con sus pruebas (criterio 38).
- [x] T31 · backend · Ocupación por día en `contarOcupacion` y `contarInscritos`; `contarAgendadasDelDia` (criterio 21).
- [x] T32 · backend · Dominio y servicio de la agenda: oferta, detalle, agendar y cancelar, con auditoría;
  `/recuperaciones-agendadas` en `PREFIJOS_SIN_HEAD`; `RECUPERABLES_CON_USO` con agendadas que apartan (criterios 8, 22
  a 27 y 35).
- [x] T33 · backend · Sesiones del día con agendadas en el marcado y el posterior, faltas de la agendada, consulta del mes
  (criterios 28 a 34).
- [x] T34 · backend · Rutas de los paneles del alumno y del entrenador (criterios 36 y 37).
- [x] T35 · frontend · Agendar y cancelar en la ficha, etiqueta «Recuperación» en el escaneo y en la lista del mes,
  secciones de los paneles (criterio 39).
- [x] T36 · backend y test-writer · Semilla y E2E de la 018b (criterio 40).

### Ataque y revisión

- [x] T37 · adversarial · Ronda 1 sobre los criterios críticos de la 018b (sobre todo el aforo en los seis flujos y la
  agendada frente a la 009 y la 017), registrada en `rondas.md`. Como mucho 3 rondas (D-31). Hecha el 06/12/2026:
  encontró F1 (alta), así que sigue la ronda 2 (T40 a T49).
- [x] T38 · revisor y tester, a la vez · Revisión; suite completa, lint y tipos.
  - Revisor: hecho, sin bloqueantes; sus correcciones están en `da30c36`, `25dbfd8`, `86d0c3d` y `539548d`.
  - Tester (06/12/2026, sobre `e97ec22`): 25 705 pruebas de vitest en verde (118 omitidas), E2E 24 de 24, lint,
    prettier, tipos, pruebas protegidas y sin secretos en verde. Dos archivos no corrieron sus pruebas: el beforeAll de
    `configuracion/mismo-trabajo-en-base` superaba los 10 s (DT-29) y el sembrador de `rls-todas-las-tablas` creaba
    clases a las 06:00 (A8). Tras esas correcciones los dos pasan, igual que las 1881 pruebas de integración de agenda,
    cierres y asistencia sobre las correcciones de la revisión.
- [x] T39 · documentador · Documentación de la 018b, tareas marcadas y último commit (criterio 41). Incluye lo de la
  ronda 1:
  - en `docs/arquitectura.md`, «Días de cierre (017)» dice que un cierre cancela las agendadas de su franja;
  - en la guía de Windows, el ejemplo «vencen el 31/12» pasa a vencer el último día de M+1.

### Ronda 1 de la 018b (06/12/2026)

Origen: `rondas.md`, «Entrega 018b · Ronda 1». Bryan aprobó F1 (a) y (b), A4, A5 y A6. Las pruebas de T42 y T43 se
commitean en rojo antes de tocar el código.

- [x] T40 · especificador · Criterio 35 cambiado y 43 nuevo, 28, 30, 32 y 40 ajustados, DT-25 a DT-28, A4 a A7 en
  `spec.md` y la ronda en `rondas.md`.
- [x] T41 · orquestador y responsable · Bryan aprobó A7 el 06/12/2026. DT-26 la decidió el orquestador (la spec la dejaba
  para que la confirmara Bryan).
- [x] T42 · test-writer · Pruebas protegidas en rojo de F1:
  - el registro del cierre que cancela sus agendadas, con el motivo, el actor, la auditoría, el cierre de todo el día y
    el de 18:00, la de B, el reintento, el cierre rechazado y la cancelación manual a la vez (criterio 35);
  - el flujo del informe, V1, V2, la defensa con filas del dueño y la concurrencia del cierre con la agenda y con el
    marcado (criterio 43);
  - A7 en `agenda/cierres.test.ts`, aprobada por Bryan el 06/12/2026 (`e97ec22`), con la nota en la cabecera.
- [x] T43 · test-writer · A6 en `agenda/idempotencia-concurrencia.test.ts`: dos marcados de la misma agendada con claves
  distintas, gane cualquiera (criterio 32). Lleva la nota en la cabecera.
- [x] T44 · tester · Confirmar que T42 y T43 fallan por la razón esperada. Commit «Pruebas protegidas (018): ronda 1 de
  la 018b… (en rojo)».
- [x] T45 · backend · F1 (a): `recuperables/cancelar-por-cierre.ts` y su llamada desde el registro del cierre, con el
  orden de bloqueos y la auditoría (criterio 35, DT-25).
- [x] T46 · backend · F1 (b): `SIN_CLASES_RESTANTES` en el marcado de una agendada con `usadas ≥ cantidad` y la
  traducción del 23514. La agendada de una habilitación no `VIGENTE` no es sesión (criterios 28, 30 y 43, DT-26 y
  DT-28).
- [x] T47 · backend · F2: semilla con la habilitación hasta el último día de M+1 y la agendada en una ocurrencia futura
  que la API aceptaría. Se ajusta la prueba no protegida `semilla/semilla-recuperables.test.ts`
  (`fecha_limite_en_el_mes`) (criterio 40).
- [x] T48 · frontend · B1: `DialogoAgendar` no bloquea por 0 cupos y, con `SIN_CUPO`, refresca la oferta. Va con su
  prueba de componente (criterio 39, DT-27).
- [x] T49 · adversarial · Ronda 2 de la 018b sobre las correcciones, registrada en `rondas.md`. Como mucho 3 rondas
  (D-31).

**Referencias de la 018b**

- Especificación y aprobaciones: `8ff21ac` (ronda 1, T40), `29772f2` (ronda 2 y deuda). Bryan aprobó F1 (a) y (b), A4, A5
  y A6 el 06/12/2026 (ronda 1), y A7 y A8 ese mismo día. DT-26 la decidió el orquestador.
- Pruebas protegidas: `1e71260` (A1, segunda parte, T21; no hizo falta A3, porque ninguna prueba de la 017 cambió);
  `6bc0efe` y `77282c3` (modelo y asistencia de la agendada, T22); `2c80067` (aforo, T23); `27183b7`, `bfc13e2`,
  `efe5a3e` y `9379aa9` (agendar, cancelar, aislamiento y oferta, T24); `b10a829`, `8d8efaf`, `940bdc2` y `58a3cc2`
  (marcado, posterior, consulta del mes y cierres, T25); `dbc44d3` (T26); `9182275` y `dd30f5f` (paneles, T27); `e1b0e2f`
  (en rojo, T28); `ce49202` y `e5b903e` (contratos y lo existente, T20 y T30); `4e1bbf2` y `cf150c5` (semilla y E2E,
  T36); `365e117` (ronda 1 en rojo, T42 y T44); `61dbbfe` (A6, T43); `e97ec22` (A7); `fbfe4d9` (A8); `58848dc` (A4) y
  `bd40677` (A5).
- Implementación: `d7115ec` (migraciones, privilegios y schema, T29); `785d8fa` (contratos, T30); `db2f68a` (ocupación
  por día, T31); `5f0385a`, `d96bd94` y `197868a` (agenda, paneles y cancelación, T32 y T34); `6021b32` (marcado, faltas y
  consulta del mes, T33); `4458638` (semilla de la agendada, T36); `2a7cd50` y `bd3856d` (web, T35); `9e47ce4` y `47fc9e2`
  (ronda 1 del backend, T45 y T46); `dd4b0a1` (semilla de la ronda 1, T47); `089bc7f` (web de la ronda 1, T48).
- Ataque y revisión: ronda 1 y ronda 2 en `rondas.md` (T37 y T49), sin fallas críticas ni altas al cerrar la ronda 2.
  Revisión (T38): sin bloqueantes; I-1, S-1, S-2 y S-3 en `da30c36`; S-5 en `25dbfd8`; el `map:` de DT-30 en `86d0c3d`; el
  `hookTimeout` de DT-29 en `539548d`.
- Suite completa (T38): en verde, ver T38.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (018a: T8)
- [x] Pruebas escritas por test-writer y confirmadas en rojo (018b: T28)
- [x] Pruebas en verde tras la implementación (018a)
- [x] Pruebas en verde tras la implementación (018b)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (018a: T17)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (018b: T37)
