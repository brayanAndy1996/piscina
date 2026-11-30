# 015 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-12 y A1) y el
orquestador acepte DT-1 a DT-20. Los commits de pruebas protegidas dicen «Pruebas protegidas (015): … (en rojo)», y las
pruebas llevan al inicio `// spec: 015-codigos-descuento (pruebas protegidas)`.

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde DR-1 a DR-12 y aprueba A1; el orquestador acepta DT-1 a DT-20. Si
  una respuesta cambia un criterio, el especificador lo ajusta antes de T1.
  **Hecha:** aprobada por Bryan el 30/11/2026 (`e37a336`); A1-bis en `eafd345`.

## Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las cuatro listas de
  A1, las claves exactas de la cotización, del 201 del envío, de la renovación, del seguimiento, del panel, de la bandeja
  y del ticket, el orden de los 409 del envío, del cobro y de la renovación, `PREFIJOS_SIN_HEAD` y la lista de tipos. Si
  alguna fija algo que cambia aun sin descuento, parar y avisar al orquestador. (Impacto en especificaciones anteriores)
  **Hecha:** su resultado está en A1 y A1-bis de `spec.md` (`e37a336`, `eafd345`).
- [x] T2 · test-writer · A1: `descuentos`, `tipo_descuento` y el `UPDATE` de las tres columnas de `matriculas` en las
  cuatro listas, con la nota en la cabecera y sin quitar nada (criterios 1 y 2).
  **Hecha:** `55c60e3`, en rojo.
- [x] T3 · test-writer · Modelo: únicos, `CHECK`, trigger de los planes, llave de la matrícula, privilegios y RLS, como
  app y como dueño (criterios 1 y 2).
  **Hecha:** `55c60e3`, en rojo; las listas de `matriculas` de A1-bis, en `4b2d9bb`.
- [x] T4 · test-writer · Permisos, orden de las respuestas, aislamiento con dos academias y el mismo código, ids y actor
  vigente (criterios 3 a 5).
  **Hecha:** `55c60e3`, en rojo.
- [x] T5 · test-writer · Gestión: alta con sus límites, texto normalizado y duplicados (también a la vez), `PATCH` con
  usos menores, lo aplicado que no cambia, desactivar y auditoría (criterios 6, 7, 9 y 10).
  **Hecha:** `55c60e3`, en rojo.
- [x] T6 · test-writer · Cálculo: los ejemplos de los criterios 11 y 12 como pruebas unitarias de `totalACobrar`, con
  propiedades (el total con descuento nunca es mayor que sin él ni menor que S/ 1), y la fuente única del criterio 13 en
  integración (pago, movimiento, ticket, seguimiento y panel con el mismo total) (criterios 11 a 13).
  **Hecha:** `55c60e3`, en rojo.
- [x] T7 · test-writer · Validación: orden de los motivos, inactivo igual a inexistente byte a byte, bordes de Lima con
  `RELOJ` y `TZ=Asia/Tokyo`, planes, usos totales y por alumno con `FINALIZADA` (criterios 14 a 17).
  **Hecha:** `55c60e3`, en rojo.
- [x] T8 · test-writer · Inscripción pública y del mes siguiente: cotización con y sin código, envío con el 409 en su
  lugar, `MONTO_CAMBIO` con el descuento, auditoría, recepción con el formulario (criterios 18 a 20).
  **Hecha:** `55c60e3`, en rojo.
- [x] T9 · test-writer · Recepción: `PUT` y `DELETE …/descuento`, reemplazo de código, ajuste con descuento y sus
  carreras, cobro y comprobante con el total con descuento y sus carreras (criterios 21 a 23).
  **Hecha:** `55c60e3`, en rojo.
- [x] T10 · test-writer · Renovación con código: cotización con `LIMITE_DEL_ALUMNO`, efectivo y comprobante, caja e
  idempotencia (criterios 24 y 29).
  **Hecha:** `55c60e3`, en rojo.
- [x] T11 · test-writer · Usos y concurrencia: descuento fijo con un Yape en revisión, liberación en los cuatro casos,
  reintento tras un rechazo, el último uso a la vez y el orden de bloqueos sin `40P01`, con esperas comprobadas en
  `pg_locks` (criterios 25 a 30).
  **Hecha:** `55c60e3`, en rojo.
- [x] T12 · tester · Confirmar que T2 a T11 fallan por la razón esperada; commit «Pruebas protegidas (015): … (en rojo)».
  **Hecha:** confirmado en rojo en `55c60e3` y `4b2d9bb`. `0781b76` corrige 19 pruebas por errores de preparación,
  aprobado por Bryan, sin cambiar lo que comprueban (detalle en `spec.md`).

## Implementación

- [x] T13 · backend · Migración, `schema.prisma`, `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` (criterios 1 y 2).
  **Hecha:** `23d1cca`.
- [x] T14 · backend · Contratos de `packages/contratos/src/descuentos.ts` y los campos y claves opcionales en los
  esquemas existentes, con sus pruebas (criterio 32).
  **Hecha:** `cf51b9f`.
- [x] T15 · backend · Dominio del módulo `descuentos` (estado, vigencia, validación) y `totalACobrar` con el descuento y
  el tope (criterios 11 a 17).
  **Hecha:** `cf51b9f`.
- [x] T16 · backend · `aplicacion.ts` (buscar, bloquear, contar usos, exigir y escribir) y las rutas de gestión con su
  auditoría; `/descuentos` en `PREFIJOS_SIN_HEAD` (criterios 3 a 10).
  **Hecha:** `aplicacion.ts` en `cf51b9f`; las rutas de gestión, la auditoría y `PREFIJOS_SIN_HEAD` en `cf5f23f`.
- [x] T17 · backend · Cotización y envío públicos con el código, también para M+1 y desde recepción (criterios 18 a 20).
  **Hecha:** `ffe854e`.
- [x] T18 · backend · `PUT` y `DELETE …/descuento`, cobro y comprobante con el total y el uso al volver a pagar
  (criterios 21 a 23, 25 a 27).
  **Hecha:** `ffe854e`.
- [x] T19 · backend · Renovación con código e idempotencia (criterios 24 y 29).
  **Hecha:** `ffe854e`.
- [x] T20 · backend · Lecturas con `descuento?`: seguimiento, panel, bandeja, ticket y la lista con usos y monto
  descontado (criterios 8 y 31).
  **Hecha:** `01879f5`; la lista, en `cf5f23f`.
- [x] T21 · backend · Semilla con los dos códigos de ejemplo y su prueba no protegida (criterio 36).
  **Hecha:** `01879f5`.
- [x] T22 · frontend · `/panel/descuentos`: lista, alta, edición y desactivación (criterio 33).
  **Hecha:** `b94b3f3`.
- [x] T23 · frontend · Código en el formulario y líneas del seguimiento (criterio 34).
  **Hecha:** `05feeb8`.
- [x] T24 · frontend · Recepción: aplicar y quitar en solicitudes, cobro, bandeja, renovación y ticket (criterio 35).
  **Hecha:** `ca430a3` y `88b1706`; ajustes visuales en `f14a645`.
- [x] T25 · test-writer · E2E del flujo con descuento y su sembrador (criterio 37).
  **Hecha:** `f14cee1`.

## Ataque y revisión

- [x] T26 · adversarial · Ronda 1 sobre los criterios críticos, registrada en `rondas.md` (como mucho 3 rondas, D-31).
  **Hecha:** una ronda, sobre `f14a645`: sin fallas críticas ni altas. B-1 a B-3, bajas, quedan en `specs/backlog.md`.
- [x] T27 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
  **Hecha:** ajustes de la revisión en `59d8093`, `1c8f33f`, `4d86562` y `836ed4a`. Tester: format, lint, tipos y build
  en verde; `npm test` con 786 archivos y 21.666 pruebas en verde (95 omitidas por el entorno); E2E 18 de 18; pruebas
  protegidas intactas.
- [x] T28 · documentador · `docs/arquitectura.md`, guía de Windows, `README.md`, nota de la 015 en `specs/backlog.md` y
  marcas de estas tareas (criterio 38).
  **Hecha:** en el commit «Documentación (015): cierre de los códigos de descuento».

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
  **Hecha:** `55c60e3` y `4b2d9bb`, confirmadas en rojo (T12); `0781b76` corrige 19 pruebas por errores de preparación.
- [x] Pruebas en verde tras la implementación
  **Hecha:** backend `23d1cca` a `01879f5`; frontend `b94b3f3` a `f14a645`; E2E `f14cee1`; ajustes de la revisión
  `59d8093` a `836ed4a`. El tester deja `npm test` en verde (21.666 pruebas, 95 omitidas por el entorno) y el E2E en 18
  de 18.
- [x] Ataque adversarial sin fallas abiertas
  **Hecha:** la ronda 1 no encontró fallas críticas ni altas (`rondas.md`); B-1 a B-3, bajas, son deuda en
  `specs/backlog.md`.
