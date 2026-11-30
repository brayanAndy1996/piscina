# 015 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-12 y A1) y el
orquestador acepte DT-1 a DT-20. Los commits de pruebas protegidas dicen «Pruebas protegidas (015): … (en rojo)», y las
pruebas llevan al inicio `// spec: 015-codigos-descuento (pruebas protegidas)`.

## Aprobación

- [ ] T0 · orquestador y responsable · Bryan responde DR-1 a DR-12 y aprueba A1; el orquestador acepta DT-1 a DT-20. Si
  una respuesta cambia un criterio, el especificador lo ajusta antes de T1.

## Pruebas protegidas

- [ ] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las cuatro listas de
  A1, las claves exactas de la cotización, del 201 del envío, de la renovación, del seguimiento, del panel, de la bandeja
  y del ticket, el orden de los 409 del envío, del cobro y de la renovación, `PREFIJOS_SIN_HEAD` y la lista de tipos. Si
  alguna fija algo que cambia aun sin descuento, parar y avisar al orquestador. (Impacto en especificaciones anteriores)
- [ ] T2 · test-writer · A1: `descuentos`, `tipo_descuento` y el `UPDATE` de las tres columnas de `matriculas` en las
  cuatro listas, con la nota en la cabecera y sin quitar nada (criterios 1 y 2).
- [ ] T3 · test-writer · Modelo: únicos, `CHECK`, trigger de los planes, llave de la matrícula, privilegios y RLS, como
  app y como dueño (criterios 1 y 2).
- [ ] T4 · test-writer · Permisos, orden de las respuestas, aislamiento con dos academias y el mismo código, ids y actor
  vigente (criterios 3 a 5).
- [ ] T5 · test-writer · Gestión: alta con sus límites, texto normalizado y duplicados (también a la vez), `PATCH` con
  usos menores, lo aplicado que no cambia, desactivar y auditoría (criterios 6, 7, 9 y 10).
- [ ] T6 · test-writer · Cálculo: los ejemplos de los criterios 11 y 12 como pruebas unitarias de `totalACobrar`, con
  propiedades (el total con descuento nunca es mayor que sin él ni menor que S/ 1), y la fuente única del criterio 13 en
  integración (pago, movimiento, ticket, seguimiento y panel con el mismo total) (criterios 11 a 13).
- [ ] T7 · test-writer · Validación: orden de los motivos, inactivo igual a inexistente byte a byte, bordes de Lima con
  `RELOJ` y `TZ=Asia/Tokyo`, planes, usos totales y por alumno con `FINALIZADA` (criterios 14 a 17).
- [ ] T8 · test-writer · Inscripción pública y del mes siguiente: cotización con y sin código, envío con el 409 en su
  lugar, `MONTO_CAMBIO` con el descuento, auditoría, recepción con el formulario (criterios 18 a 20).
- [ ] T9 · test-writer · Recepción: `PUT` y `DELETE …/descuento`, reemplazo de código, ajuste con descuento y sus
  carreras, cobro y comprobante con el total con descuento y sus carreras (criterios 21 a 23).
- [ ] T10 · test-writer · Renovación con código: cotización con `LIMITE_DEL_ALUMNO`, efectivo y comprobante, caja e
  idempotencia (criterios 24 y 29).
- [ ] T11 · test-writer · Usos y concurrencia: descuento fijo con un Yape en revisión, liberación en los cuatro casos,
  reintento tras un rechazo, el último uso a la vez y el orden de bloqueos sin `40P01`, con esperas comprobadas en
  `pg_locks` (criterios 25 a 30).
- [ ] T12 · tester · Confirmar que T2 a T11 fallan por la razón esperada; commit «Pruebas protegidas (015): … (en rojo)».

## Implementación

- [ ] T13 · backend · Migración, `schema.prisma`, `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` (criterios 1 y 2).
- [ ] T14 · backend · Contratos de `packages/contratos/src/descuentos.ts` y los campos y claves opcionales en los
  esquemas existentes, con sus pruebas (criterio 32).
- [ ] T15 · backend · Dominio del módulo `descuentos` (estado, vigencia, validación) y `totalACobrar` con el descuento y
  el tope (criterios 11 a 17).
- [ ] T16 · backend · `aplicacion.ts` (buscar, bloquear, contar usos, exigir y escribir) y las rutas de gestión con su
  auditoría; `/descuentos` en `PREFIJOS_SIN_HEAD` (criterios 3 a 10).
- [ ] T17 · backend · Cotización y envío públicos con el código, también para M+1 y desde recepción (criterios 18 a 20).
- [ ] T18 · backend · `PUT` y `DELETE …/descuento`, cobro y comprobante con el total y el uso al volver a pagar
  (criterios 21 a 23, 25 a 27).
- [ ] T19 · backend · Renovación con código e idempotencia (criterios 24 y 29).
- [ ] T20 · backend · Lecturas con `descuento?`: seguimiento, panel, bandeja, ticket y la lista con usos y monto
  descontado (criterios 8 y 31).
- [ ] T21 · backend · Semilla con los dos códigos de ejemplo y su prueba no protegida (criterio 36).
- [ ] T22 · frontend · `/panel/descuentos`: lista, alta, edición y desactivación (criterio 33).
- [ ] T23 · frontend · Código en el formulario y líneas del seguimiento (criterio 34).
- [ ] T24 · frontend · Recepción: aplicar y quitar en solicitudes, cobro, bandeja, renovación y ticket (criterio 35).
- [ ] T25 · test-writer · E2E del flujo con descuento y su sembrador (criterio 37).

## Ataque y revisión

- [ ] T26 · adversarial · Ronda 1 sobre los criterios críticos, registrada en `rondas.md` (como mucho 3 rondas, D-31).
- [ ] T27 · revisor y tester, a la vez · Revisión contra la spec; suite completa, lint y tipos (una vez en la entrega).
- [ ] T28 · documentador · `docs/arquitectura.md`, guía de Windows, `README.md`, nota de la 015 en `specs/backlog.md` y
  marcas de estas tareas (criterio 38).

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
