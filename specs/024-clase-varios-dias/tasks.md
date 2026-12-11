# 024 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Una sola entrega (un PR).

## Pruebas protegidas (antes del código)

- [x] T1 · test-writer · Prueba protegida de contratos `packages/contratos/src/clases-lote-protegido.test.ts`: el aforo
  de `crearClasesLoteSchema` de 20 a 50 con los dos extremos, los rechazos con el error en `aforo` y sin aforo
  (criterio 4); el esquema estricto rechaza `academiaId` (criterio 7 b). Carga el módulo como
  `montos-aforo-protegido.test.ts` de la 004, para que falle en rojo por la ausencia del esquema y no por un error de
  compilación.
- [x] T2 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/clases-lote/`, contra
  PostgreSQL real y solo con el contrato público (`POST /api/clases/lote`, `GET /api/clases`, `PATCH /api/clases/{id}`,
  `POST /api/clases`, la base y la auditoría):
  - `aforo.test.ts`: aforo 20 y 50 aceptados, 19 y 51 rechazados sin crear nada, todas las clases con el mismo aforo
    (criterio 4);
  - `permisos.test.ts`: los cuatro roles, sin sesión, cambio de clave, academia suspendida, cookie del Superadmin
    (criterio 5);
  - `actor-vigente-carrera.test.ts`: carrera determinista con la desactivación del administrador y con solo
    `version_token + 1` (criterio 6);
  - `aislamiento.test.ts`: casos a a f del criterio 7;
  - `todo-o-nada.test.ts`: choque en el primer día, en uno del medio y en el último, sin ninguna clase ni auditoría;
    falla simulada de la auditoría de la segunda clase (criterio 9); una `CLASE_CREADA` por clase con su forma exacta y
    ninguna en 400, 401, 403 o 409 (criterio 15);
  - `carreras.test.ts`: casos a a d del criterio 12 y la clase que se desactiva entre medio del criterio 13, sin 500 ni
    `40P01`, contando filas y auditorías al final.
- [x] T3 · tester · Confirmar que T1 y T2 fallan por la razón esperada (la ruta o el esquema no existen; no por errores
  de la utilidad de pruebas). Commit «Pruebas protegidas (024): clase en varios días (en rojo)».

## Implementación

- [x] T4 · backend · Contratos: `crearClasesLoteSchema`, `respuestaClasesLoteSchema`, `detallesChoqueDeLoteSchema`, sus
  tipos y exportaciones en `index.ts`; pruebas no protegidas en `packages/contratos/src/clases.test.ts` de los casos del
  criterio 2 (con el campo de cada error) y del 3 (criterios 2, 3, 4; DT-7 del plan).
- [x] T5 · backend · `diasDelLoteEnOrden` en `dominio/clase.ts` con su prueba unitaria; `ClasesService.crearLote` y
  `errorDeEscrituraDeLote` (un `INSERT` por día en orden, `progreso.diaEnCurso`, lectura de todas, auditoría por clase,
  409 con `detalles`) sin cambiar el comportamiento de `crear` (criterios 1, 6, 8 a 15; DT-1, DT-2, DT-5, DT-7).
- [x] T6 · backend · Ruta `@Post('lote')` en `clases.controller.ts` con `@HttpCode(201)`, `@Permiso` y
  `ValidarCon(crearClasesLoteSchema)` (criterios 1, 5; DT-8).
- [x] T7 · backend · Pruebas de integración no protegidas en `backend/test/integracion/clases-lote/api.test.ts`:
  respuesta y orden (1), validación de `diasSemana` y del resto del cuerpo (2, 3), entrenador no válido sin `detalles`
  (8), los choques a a f (10), varios días que chocan y orden del cuerpo (11), entrenador desactivado a la vez (14),
  `POST /api/clases` intacto y clases independientes (16). Ejecutar solo `planes-clases/` y `clases-lote/` mientras se
  trabaja.
- [x] T8 · frontend · `api.ts` (`crearClasesEnLote`), `hooks.ts` (`useCrearClasesEnLote`, lista invalidada ante el 409)
  y `campos.ts` (`diasSemana`, `validarClasesNuevas`) con sus pruebas en `campos.test.ts` (criterios 17 a 19; DT-4).
- [x] T9 · frontend · `FormularioClase.tsx` (grupo "Días", botón, mensajes del 409) y `PaginaClases.tsx` (aviso de una
  o varias clases); actualizar `Clases.test.tsx` (los casos que eligen el día con el selector o simulan
  `POST /api/clases`) y sumar las pruebas de componentes de los criterios 17 a 19. Comprobar que la E2E de diseño que
  abre "Nueva clase" sigue pasando.

## Ataque, revisión y cierre

- [x] T10 · adversarial · Ataque de los criterios críticos (4 a 7, 9, 12, 13 y 15): carreras sobre el mismo bloque,
  doble envío, días en el borde (domingo, la clase de 19:00), cuerpos con días repetidos o de otra forma, aislamiento
  cambiando el entrenador o el `?academiaId=`, actor desactivado. Máximo 3 rondas (D-31); `rondas.md`.
- [ ] T11 · revisor y tester (a la vez) · Antes, el orquestador revisa con `git diff` que ningún commit de implementación
  tocó las pruebas protegidas. Revisión contra la spec y las convenciones; suite completa, lint y verificación de tipos
  (todos los criterios).
- [x] T12 · documentador · Guía de uso, guía local y `docs/arquitectura.md` (criterio 20); marcar las tareas; nota de
  la 024 en `specs/backlog.md`.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (T1 a T3)
- [ ] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (T10)
