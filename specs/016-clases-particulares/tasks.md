# 016 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-12 y A1 a A3) y el
orquestador acepte DT-1 a DT-20. Los commits de pruebas protegidas dicen «Pruebas protegidas (016): … (en rojo)», y las
pruebas llevan al inicio `// spec: 016-clases-particulares (pruebas protegidas)` (marca de tres dígitos: también en la
016b, por la deuda (a) de la 010d).

## Aprobación

- [ ] T0 · orquestador y responsable · Bryan responde DR-1 a DR-12 y aprueba A1 a A3; el orquestador acepta DT-1 a
  DT-20. Si una respuesta cambia un criterio (sobre todo DR-1, DR-2 y DR-12), el especificador lo ajusta antes de T1.

## Entrega 016a · generar, autorizar y cobrar

### Pruebas protegidas

- [ ] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las listas de A1, las
  columnas y llaves de `pagos` (A2), `PREFIJOS_SIN_HEAD`, las claves de `pagoPendienteSchema` y `ticketSchema`, la
  obligatoriedad de `plan` y `mes`, las acciones de auditoría y el supuesto «un `CLIENTE` no tiene pagos confirmados».
  Si alguna fija algo más, parar y avisar al orquestador. (Impacto en especificaciones anteriores)
- [ ] T2 · test-writer · A1 y A2: `clases_particulares`, `estado_clase_particular` y sus privilegios en las cuatro listas;
  `matricula_id` nula y la llave nueva en `pagos/tablas.test.ts`; con la nota en la cabecera y sin quitar nada
  (criterios 1 y 3).
- [ ] T3 · test-writer · Modelo: `CHECK` con sus bordes, transiciones del trigger, RLS y privilegios como app y como dueño;
  en `pagos`, exactamente una de las dos columnas, concepto, índice, trigger «cobrable por su precio» y trigger diferido
  «pagada ⇔ pago confirmado» (criterios 1 a 3).
- [ ] T4 · test-writer · Permisos y orden de las respuestas (también el comprobante sin leer el cuerpo), aislamiento con
  dos academias, ids y actor vigente (criterios 4 a 6).
- [ ] T5 · test-writer · Gestión: alta con su clave, edición en creada, autorización, reprogramación y cancelación con
  cada estado, y su auditoría (criterios 8, 11 a 15).
- [ ] T6 · test-writer · Cobro: solo autorizadas en «por cobrar», total igual al precio, efectivo y su orden de errores,
  comprobante con sus 409, bandeja, aprobación y rechazo, cliente que sigue cliente, caja (criterios 17 a 24).
- [ ] T7 · test-writer · Idempotencia y concurrencia, con esperas comprobadas en `pg_locks` y sin `40P01` (criterios 25
  y 26).
- [ ] T8 · tester · Confirmar que T2 a T7 fallan por la razón esperada; commit «Pruebas protegidas (016): … (en rojo)».

### Implementación

- [ ] T9 · backend · Migración `<marca>_clases_particulares`, `schema.prisma`, `PRIVILEGIOS_APP` y
  `scripts/lib/rol-app.mjs` (criterios 1 a 3).
- [ ] T10 · backend · Contratos de `clases-particulares.ts` y los cambios de `pagos.ts`, con sus pruebas (criterio 37,
  parte 016a).
- [ ] T11 · backend · Dominio (horario, choque, transiciones) con pruebas unitarias en Lima (criterios 9 y 10).
- [ ] T12 · backend · Módulo `clases-particulares`: búsqueda, lista, alta, edición, autorización, reprogramación,
  cancelación y auditoría; `/clases-particulares` en `PREFIJOS_SIN_HEAD` (criterios 4 a 16).
- [ ] T13 · backend · `pagos`: `confirmarPagoEnTransaccion`, `leerDatosDelPago` y `bloquearFilasDelPago` con la clase;
  bandeja, aprobación, rechazo y ticket (criterios 22, 23, 26 y 27).
- [ ] T14 · backend · «Por cobrar», cobro en efectivo y comprobante (criterios 17 a 21, 24 y 25).
- [ ] T15 · backend · Lo existente que no cambia (pruebas no protegidas de las lecturas que unen `pagos` con
  `matriculas`) y semilla con su prueba (criterios 28 y 41).
- [ ] T16 · frontend · `/panel/clases-particulares` del administrador: lista, alta con búsqueda, edición, autorizar,
  reprogramar y cancelar (criterio 38).
- [ ] T17 · frontend · Recepción: «Por cobrar», diálogo de cobro (efectivo y comprobante), bandeja y ticket (criterio 39).
- [ ] T18 · test-writer · E2E del flujo de la 016a y su sembrador (criterio 42, parte 016a).

### Ataque y revisión

- [ ] T19 · adversarial · Ronda 1 sobre los criterios críticos de la 016a, registrada en `rondas.md` (como mucho 3
  rondas, D-31).
- [ ] T20 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
- [ ] T21 · documentador · `docs/arquitectura.md`, guía de Windows, `README.md`, nota de la 016 en `specs/backlog.md` y
  marcas de estas tareas (criterio 43, parte 016a).

## Entrega 016b · sesión realizada y panel del entrenador

### Pruebas protegidas

- [ ] T22 · test-writer · Comprobar que solo `tabla-modelo.test.ts` de la 009 fija la nulabilidad y las llaves de
  `asistencias` (A3); si otra lo fija, parar y avisar. Hacer A3 con la nota en la cabecera (criterio 29).
- [ ] T23 · test-writer · Modelo de `asistencias`: `CHECK`, único, llave y trigger diferido, como app y como dueño; las
  filas `PARTICULAR` con matrícula y clase de la 009 siguen valiendo (criterio 29).
- [ ] T24 · test-writer · Registro: estados y orden de errores, ventana en Lima con `RELOJ` y `TZ=Asia/Tokyo`, puntual y
  tarde, registro posterior con motivo, sin descontar clases, «una por día», faltas, idempotencia, concurrencia y
  auditoría (criterios 30 a 34).
- [ ] T25 · test-writer · Panel del entrenador: permisos y alcance, solo las suyas, sin datos de más, «sus alumnos» sin
  cambios (criterio 36).
- [ ] T26 · tester · Confirmar que T22 a T25 fallan por la razón esperada; commit «Pruebas protegidas (016): … (en rojo)».

### Implementación

- [ ] T27 · backend · Migración `<marca>_asistencia_particular` y `schema.prisma` (criterio 29).
- [ ] T28 · backend · Registro de la asistencia y «por registrar» (criterios 30 a 35).
- [ ] T29 · backend · `GET /api/mi-horario/clases-particulares` y sus contratos (criterios 36 y 37, parte 016b).
- [ ] T30 · frontend · Pestaña «Por registrar» con su diálogo y la sección del entrenador (criterio 40).
- [ ] T31 · test-writer · E2E del registro posterior (criterio 42, parte 016b).

### Ataque y revisión

- [ ] T32 · adversarial · Ronda 1 sobre los criterios críticos de la 016b, registrada en `rondas.md`.
- [ ] T33 · revisor y tester, a la vez · Revisión; suite completa, lint y tipos.
- [ ] T34 · documentador · Documentación y marcas (criterio 43, parte 016b).

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo (016a: T8; 016b: T26)
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas (016a: T19; 016b: T32)
