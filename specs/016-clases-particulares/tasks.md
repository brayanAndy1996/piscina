# 016 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-12 y A1 a A3) y el
orquestador acepte DT-1 a DT-20. Los commits de pruebas protegidas dicen «Pruebas protegidas (016): … (en rojo)», y las
pruebas llevan al inicio `// spec: 016-clases-particulares (pruebas protegidas)` (marca de tres dígitos: también en la
016b, por la deuda (a) de la 010d).

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde DR-1 a DR-12 y aprueba A1 a A3; el orquestador acepta DT-1 a
  DT-20. Si una respuesta cambia un criterio (sobre todo DR-1, DR-2 y DR-12), el especificador lo ajusta antes de T1.

## Entrega 016a · generar, autorizar y cobrar

### Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las listas de A1, las
  columnas y llaves de `pagos` (A2), `PREFIJOS_SIN_HEAD`, las claves de `pagoPendienteSchema` y `ticketSchema`, la
  obligatoriedad de `plan` y `mes`, las acciones de auditoría y el supuesto «un `CLIENTE` no tiene pagos confirmados».
  Si alguna fija algo más, parar y avisar al orquestador. (Impacto en especificaciones anteriores)
- [x] T2 · test-writer · A1 y A2: `clases_particulares`, `estado_clase_particular` y sus privilegios en las cuatro listas;
  `matricula_id` nula y la llave nueva en `pagos/tablas.test.ts`; con la nota en la cabecera y sin quitar nada
  (criterios 1 y 3).
- [x] T3 · test-writer · Modelo: `CHECK` con sus bordes, transiciones del trigger, RLS y privilegios como app y como dueño;
  en `pagos`, exactamente una de las dos columnas, concepto, índice, trigger «cobrable por su precio» y trigger diferido
  «pagada ⇔ pago confirmado» (criterios 1 a 3).
- [x] T4 · test-writer · Permisos y orden de las respuestas (también el comprobante sin leer el cuerpo), aislamiento con
  dos academias, ids y actor vigente (criterios 4 a 6).
- [x] T5 · test-writer · Gestión: alta con su clave, edición en creada, autorización, reprogramación y cancelación con
  cada estado, y su auditoría (criterios 8, 11 a 15).
- [x] T6 · test-writer · Cobro: solo autorizadas en «por cobrar», total igual al precio, efectivo y su orden de errores,
  comprobante con sus 409, bandeja, aprobación y rechazo, cliente que sigue cliente, caja (criterios 17 a 24).
- [x] T7 · test-writer · Idempotencia y concurrencia, con esperas comprobadas en `pg_locks` y sin `40P01` (criterios 25
  y 26).
- [x] T8 · tester · Confirmar que T2 a T7 fallan por la razón esperada; commit «Pruebas protegidas (016): … (en rojo)».

### Implementación

- [x] T9 · backend · Migración `<marca>_clases_particulares`, `schema.prisma`, `PRIVILEGIOS_APP` y
  `scripts/lib/rol-app.mjs` (criterios 1 a 3).
- [x] T10 · backend · Contratos de `clases-particulares.ts` y los cambios de `pagos.ts`, con sus pruebas (criterio 37,
  parte 016a).
- [x] T11 · backend · Dominio (horario, choque, transiciones) con pruebas unitarias en Lima (criterios 9 y 10).
- [x] T12 · backend · Módulo `clases-particulares`: búsqueda, lista, alta, edición, autorización, reprogramación,
  cancelación y auditoría; `/clases-particulares` en `PREFIJOS_SIN_HEAD` (criterios 4 a 16).
- [x] T13 · backend · `pagos`: `confirmarPagoEnTransaccion`, `leerDatosDelPago` y `bloquearFilasDelPago` con la clase;
  bandeja, aprobación, rechazo y ticket (criterios 22, 23, 26 y 27).
- [x] T14 · backend · «Por cobrar», cobro en efectivo y comprobante (criterios 17 a 21, 24 y 25).
- [x] T15 · backend · Lo existente que no cambia (pruebas no protegidas de las lecturas que unen `pagos` con
  `matriculas`) y semilla con su prueba (criterios 28 y 41).
- [x] T16 · frontend · `/panel/clases-particulares` del administrador: lista, alta con búsqueda, edición, autorizar,
  reprogramar y cancelar (criterio 38).
- [x] T17 · frontend · Recepción: «Por cobrar», diálogo de cobro (efectivo y comprobante), bandeja y ticket (criterio 39).
- [x] T18 · test-writer · E2E del flujo de la 016a y su sembrador (criterio 42, parte 016a).

### Ataque y revisión

- [x] T19 · adversarial · Ronda 1 sobre los criterios críticos de la 016a, registrada en `rondas.md` (como mucho 3
  rondas, D-31).
- [x] T20 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
- [x] T21 · documentador · `docs/arquitectura.md`, guía de Windows, `README.md`, nota de la 016 en `specs/backlog.md` y
  marcas de estas tareas (criterio 43, parte 016a).

**Referencias de la 016a**

- Pruebas protegidas en rojo (T1 a T7): `ac96d24` y `e32f685`. El tester (T8) confirmó que fallaban por la funcionalidad que faltaba.
- Corrección de 8 pruebas protegidas por errores de su preparación, aprobada por el responsable: `ff357d5`.
- Backend (T9 a T15): `6e7a5bb` a `2ba5094`.
- Frontend (T16 y T17): `4b3f6ac` y `0c605f9`.
- E2E (T18): `afcddbd`.
- Ronda adversarial 1 (T19): sin fallas críticas ni altas (`rondas.md`). Las bajas F-2 y F-3 son deuda en la nota de la 016 de `specs/backlog.md`.
- Ajustes de la revisión (T20): `349d25e` a `2527ee2`.
- Resultado del tester (T20): format, lint, tipos y build en verde. `npm test`: 816 archivos y 22.640 pruebas en verde, con 95 omitidas por el entorno. Una falla vino del estado local de la base de pruebas (una fila de migración revertida, ya borrada), no del código. E2E: 19 de 19. Pruebas protegidas intactas, y `prisma migrate diff` vacío.

## Entrega 016b · sesión realizada y panel del entrenador

### Pruebas protegidas

- [x] T22 · test-writer · Comprobar que solo `tabla-modelo.test.ts` de la 009 fija la nulabilidad y las llaves de
  `asistencias` (A3); si otra lo fija, parar y avisar. Hacer A3 con la nota en la cabecera (criterio 29).
- [x] T23 · test-writer · Modelo de `asistencias`: `CHECK`, único, llave y trigger diferido, como app y como dueño; las
  filas `PARTICULAR` con matrícula y clase de la 009 siguen valiendo (criterio 29).
- [x] T24 · test-writer · Registro: estados y orden de errores, ventana en Lima con `RELOJ` y `TZ=Asia/Tokyo`, puntual y
  tarde, registro posterior con motivo, sin descontar clases, «una por día», faltas, idempotencia, concurrencia y
  auditoría (criterios 30 a 34).
- [x] T25 · test-writer · Panel del entrenador: permisos y alcance, solo las suyas, sin datos de más, «sus alumnos» sin
  cambios (criterio 36).
- [x] T26 · tester · Confirmar que T22 a T25 fallan por la razón esperada; commit «Pruebas protegidas (016): … (en rojo)».

### Implementación

- [x] T27 · backend · Migración `<marca>_asistencia_particular` y `schema.prisma` (criterio 29).
- [x] T28 · backend · Registro de la asistencia y «por registrar» (criterios 30 a 35).
- [x] T29 · backend · `GET /api/mi-horario/clases-particulares` y sus contratos (criterios 36 y 37, parte 016b).
- [x] T30 · frontend · Pestaña «Por registrar» con su diálogo y la sección del entrenador (criterio 40).
- [x] T31 · test-writer · E2E del registro posterior (criterio 42, parte 016b).

### Ataque y revisión

- [x] T32 · adversarial · Ronda 1 sobre los criterios críticos de la 016b, registrada en `rondas.md`.
- [x] T33 · revisor y tester, a la vez · Revisión; suite completa, lint y tipos.
- [x] T34 · documentador · Documentación y marcas (criterio 43, parte 016b).

**Referencias de la 016b**

- Pruebas protegidas (T22 a T25): `5e9b4fe`, `62dfbf9`, `fe086d7`, `c9a961e` y `4617eb6`, en curso. En rojo (T26): `f7265fd`. A4, la siembra de `REALIZADA` con su asistencia: `63a6abe`.
- Backend (T27 a T29): `59dbaf7` (migración), `d213a53` (registro, «por registrar» y «mis clases particulares») y `e65e953` (dominio y pruebas propias).
- Frontend (T30): `d53fce2` y `45e9c9f`.
- Triggers (F-1 de la ronda 1, DT-59): `2abc694` (migración `20261204120000_triggers_clase_particular_sin_contexto`) y `1db08b4` (prueba con el contexto cambiado antes del `COMMIT`).
- E2E (T31): `5a7a231` (A5, las pestañas), `336a638` y `b2fcc00`, y `8436706` (A6, la E2E del entrenador no depende de la hora).
- Ronda adversarial 1 (T32): sin fallas críticas ni altas (`rondas.md`). F-1 (media) se corrigió en la entrega. O-1 (persona `INACTIVO`) la decidió Bryan (DR-13). O-2 (baja) es deuda en `specs/backlog.md`.
- Revisión (T33): sin bloqueantes. R-1 (la E2E del entrenador dependía de la hora) la cierra A6. R-3 y R-4 son deuda en `specs/backlog.md`.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (016a: T8)
- [x] Pruebas escritas por test-writer y confirmadas en rojo (016b: T26)
- [x] Pruebas en verde tras la implementación (016a)
- [x] Pruebas en verde tras la implementación (016b)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (016a: T19)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (016b: T32)
