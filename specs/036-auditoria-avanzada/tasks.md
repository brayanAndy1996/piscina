# 036 · Tareas

Cada tarea indica su rol y los criterios que cubre. Dos entregas, cada una con su PR. La 036a empieza con la 035a en `main` y la P-2 respondida; la 036b, con la 036a en `main` y P-1 y P-3 respondidas.

## 036a · Consultar

- [ ] T1 · test-writer · Protegidas que cambian: las siete que cuentan 29 permisos. Commit propio (criterio 3)
- [ ] T2 · test-writer · Nuevas en rojo: registro inalterable como app y como dueño, y sin rutas que escriban (criterio 1)
- [ ] T3 · test-writer · Nuevas en rojo: permisos, dos academias, transacción con la academia cambiada, AquaGestión, web y sistema (criterios 3 a 5)
- [ ] T4 · test-writer · Nuevas en rojo: qué trae la fila, fechas de Lima en tres zonas y el filtro por alumno con un registro de cada clase (criterios 6, 7 y 10)
- [ ] T5 · test-writer · Nuevas en rojo: una muestra de cada operación del catálogo con su texto exacto, lo que nunca sale, motivos, dato y operación desconocidos, la prueba que lee el código, nombres de hoy, borrados y mal formados
  (criterios 11 a 16)
- [ ] T6 · tester · Confirma que fallan por la razón esperada
- [ ] T7 · backend · Migración: disparadores e índices (criterios 1 y 2)
- [ ] T8 · backend · Contratos, permiso y `HEAD` (criterio 3)
- [ ] T9 · backend · Catálogo, formatos y descripción, puros, con unitarias (criterios 11 a 16)
- [ ] T10 · backend · Lectura por tramos, objetos del alumno y nombres por lotes; rutas de lista, detalle y opciones, con pruebas de orden, páginas, filtros y sin escrituras (criterios 4 a 10, 17 y 18)
- [ ] T11 · backend · Generador de registros, prueba del plan de cada consulta y medición con y sin estadísticas; el resultado va a `plan.md` (criterio 20)
- [ ] T12 · frontend · Menú, filtros, lista con «Ver más» y detalle, con pruebas de componentes (criterio 19)
- [ ] T13 · frontend · E2E: cambiar un horario y encontrarlo en «Auditoría» (criterio 21)
- [ ] T14 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - un registro, alumno o persona de otra academia, por la dirección, los filtros o `despuesDe`;
  - el Superadmin, la secretaria y un administrador recién desactivado;
  - un DNI, token, código de solicitud, id o dato de salud escondido en `datos_antes`, `datos_despues` o el motivo;
  - un dato con forma inesperada que rompa la lista entera;
  - un registro de X que falta, o uno de otro alumno que se cuela;
  - 23:59:59.999, el cambio de mes, y cien registros en el mismo milisegundo entre dos páginas;
  - cambiar o borrar un registro por cualquier vía
- [ ] T15 · revisor y tester a la vez, con la suite completa, el lint y los tipos. El revisor compara el catálogo con cada servicio que registra
- [ ] T16 · documentador · Arquitectura, guías, backlog y cierre (criterio 21)

## 036b · Excel y datos anteriores

- [ ] T17 · test-writer · Protegidas que cambian: las dos listas de privilegios y las columnas legibles de `modelo.test.ts`. Commit propio (criterio 22)
- [ ] T18 · test-writer · Nuevas en rojo: lo que la app puede y no puede leer, campo desconocido, datos anteriores sin salud y solo por su ruta, y su registro, también con dos pedidos a la vez (criterios 22 a 24)
- [ ] T19 · test-writer · Nuevas en rojo: permiso y sesión con el turno, contenido dentro del `.xlsx`, cuadre con todas las páginas de la lista, 5 000 y 5 001, cola y registro de la descarga (criterios 25 a 28)
- [ ] T20 · tester · Confirma que fallan por la razón esperada
- [ ] T21 · backend · Migración, privilegios y ruta de datos anteriores (criterios 22 a 24)
- [ ] T22 · backend · Excel con la base de la 033 y su registro; medición (criterios 25 a 29)
- [ ] T23 · frontend · «Descargar Excel» y «Ver datos anteriores», con pruebas de componentes (criterio 30)
- [ ] T24 · adversarial · Máximo 3 rondas. Atacar:
  - una alergia que se lee por la base, la ruta, el Excel o el registro técnico;
  - un motivo reservado dentro del archivo descomprimido;
  - datos entregados sin su registro, o dos registros por la misma consulta;
  - un archivo pedido por quien deja de ser administrador mientras espera;
  - una descarga que deja sin reportes a otra academia
- [ ] T25 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T26 · documentador · Arquitectura, guías, backlog y cierre (criterio 31)

## Solo ruta crítica, en cada entrega

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
