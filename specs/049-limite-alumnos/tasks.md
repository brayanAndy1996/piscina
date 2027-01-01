# 049 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. `spec.md` aprobada el 30/12/2026, con P-1 y P-2 resueltas (D-47).

## Pruebas primero

- [x] T1 · test-writer · Actualizar las pruebas que fijan listas exactas: claves del formulario (`recibeInscripciones`), el
      catálogo de auditoría (77 operaciones) y los privilegios del rol. Las protegidas, en un commit propio «Pruebas
      protegidas (049): …» (criterios 4, 5 d, 17, 25)
- [x] T2 · test-writer · Pruebas protegidas del límite: validación, permisos por rol, academia inexistente y suspendida,
      auditoría, cambios simultáneos, RLS, privilegios y `CHECK` (criterios 1 a 5)
- [x] T3 · test-writer · Pruebas protegidas del conteo, con el reloj fijo en los bordes de mes y de vencimiento, y con dos
      academias (criterios 6 a 9)
- [x] T4 · test-writer · Pruebas protegidas del bloqueo: público y recepción, el borde, el cliente que vuelve, el orden de los
      409, que no quede nada escrito y los envíos simultáneos (criterios 10 a 13, 15, 16)
- [x] T5 · test-writer · Pruebas protegidas de lo que nunca se bloquea: efectivo, comprobante por las dos vías, aprobar,
      rechazar y reintentar, y renovar, con la academia llena y pasada del límite (criterio 14)
- [x] T6 · test-writer · Pruebas protegidas de lo que sale por la API: formulario, 409 sin cifras, consumo por rol y aviso
      (criterios 17 a 19)
- [x] T7 · tester · Confirmar que T2 a T6 fallan por la razón esperada

## Implementación

- [x] T8 · backend · Contratos: `limite-alumnos.ts`, `recibeInscripciones` y las exportaciones (criterios 1, 2, 17, 19)
- [x] T9 · backend · Migración, `schema.prisma` y las dos listas de privilegios (criterios 2, 5 d)
- [x] T10 · backend · Módulo `limite-alumnos`: aviso (con pruebas unitarias), conteo, lectura del límite y bloqueo
      (criterios 6 a 9, 19)
- [x] T11 · backend · Rutas del Superadmin, auditoría y catálogo de la 036 (criterios 1 a 5, 19, 25)
- [x] T12 · backend · Ruta del consumo de la academia (criterio 19)
- [x] T13 · backend · Bloqueo en el envío y `recibeInscripciones` en el formulario, sin tocar `pagos/` ni `mensualidades/`
      (criterios 10 a 18)
- [x] T14 · frontend · Consumo y avisos en el inicio y en la lista de alumnos (criterios 20, 21)
- [x] T15 · frontend · Inscripciones cerradas al abrir y al enviar, para el público y recepción (criterios 22, 23)
- [x] T16 · frontend · Consumo y diálogo del límite en la pantalla del Superadmin (criterio 24)
- [x] T17 · test-writer · E2E: el Superadmin pone límite 1, entra una persona, la segunda ve el aviso sin cifras, la primera
      paga y queda como alumna, y al subir el límite entra la segunda (criterios 1, 10, 11, 14, 22, 24)

T14 a T16 pueden ir a la vez que T9 a T13 una vez terminada T8.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] Pruebas en verde tras la implementación. Unitarias y E2E, en verde (15.931 y 718, sin fallas). Las pruebas protegidas
      de integración las corre la CI del PR, y queda por confirmar antes de unir.
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (como máximo 3 rondas, en `rondas.md`). Prioridades: envíos
      simultáneos e interbloqueos con cobro, aprobación y cancelación; un pago hecho que quede bloqueado; conteo entre
      academias; bordes de mes en Lima; cifras que se filtren en `/api/a`

## Cierre

- [x] T18 · revisor y tester · A la vez: revisión contra `spec.md` y suite completa, lint y tipos. Revisión sin bloqueantes;
      lint, tipos, formato, pruebas unitarias y E2E, sin fallas. La integración la corre la CI del PR.
- [x] T19 · documentador · `docs/arquitectura.md` (orden de bloqueos con `limite-alumnos:`, tabla nueva y rutas), guía de
      usuario si la hay, tareas marcadas y `specs/backlog.md`
