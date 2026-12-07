# 019 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan cuando Bryan apruebe la spec (DR-1 a DR-11, A1 y A2) y el
orquestador acepte DT-1 a DT-21. Los commits de pruebas protegidas dicen «Pruebas protegidas (019): … (en rojo)» y
llevan solo pruebas; las pruebas llevan al inicio `// spec: 019-pagos-entrenadores (pruebas protegidas)`. `rondas.md`
se crea con la primera ronda adversarial.

## Aprobación

- [x] T0 · orquestador y responsable · (07/12/2026, todo aprobado como se propuso) Bryan responde DR-1 a DR-11 y aprueba A1 y A2; el orquestador acepta DT-1 a
  DT-21. Si una respuesta cambia un criterio (sobre todo DR-2, la descripción del egreso; DR-3, la anulación, criterios 2,
  3 y 18; DR-4 y DR-5, criterio 10; DR-9, criterio 11; DR-11, criterio 20), el especificador lo ajusta antes de T1.

## Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las listas de A1, las
  listas de valores de `concepto_movimiento_caja` (A2), `CONCEPTOS_MOVIMIENTO`, la definición de
  `movimientos_caja_ingreso_coherente`, `movimientos_caja_egreso_coherente` y `pagos_concepto_de_ingreso`, la firma de
  `registrarEgresoEnCaja`, `PREFIJOS_SIN_HEAD`, la lista de acciones de auditoría y las opciones del inicio del panel. Si
  alguna fija algo más, parar y avisar al orquestador. (Impacto en especificaciones anteriores)
- [x] T2 · test-writer · A1 y A2, con la nota en la cabecera y sin quitar nada; el sembrador de `pagos_entrenadores`
  (un pago externo a un entrenador nuevo) y los `vaciar…` que truncan `usuarios` o `movimientos_caja` (criterios 1 y 2).
- [x] T3 · test-writer · Modelo: el concepto nuevo y las tres restricciones; la tabla con cada `CHECK` y su borde,
  únicos, llaves, RLS y privilegios; los dos triggers, como app y como dueño (criterios 1 a 3).
- [x] T4 · test-writer · Permisos y orden de respuestas, `HEAD`, aislamiento con dos academias y la persona con el mismo
  DNI, aislamiento entre entrenadores, actor vigente con carrera determinista (criterios 4 a 7).
- [x] T5 · test-writer · Registrar externo, validación del cuerpo, periodo y fecha en Lima con `TZ=Asia/Tokyo` y `TZ=UTC`
  (bordes de medianoche, de mes y de año), entrenador no válido e inactivo (criterios 8 a 11).
- [x] T6 · test-writer · Registrar desde caja: el egreso y el pago en la misma transacción, la caja del día, sin caja,
  caja de otro día, efectivo insuficiente, auditorías, y el pago en el cierre, el detalle y el PDF (criterios 12, 13 y
  17).
- [x] T7 · test-writer · Idempotencia y concurrencia con esperas comprobadas en `pg_locks`: misma clave a la vez, cierre
  y pago en los dos órdenes, dos salidas sobre el mismo efectivo, pago y desactivación del entrenador; sin `40P01` ni 500
  (criterios 14 y 15).
- [x] T8 · test-writer · Interfaces de la caja dentro de `conAcademia`: `concepto` en `registrarEgresoEnCaja`,
  `registrarEgresoEnCajaAbierta`, el `RangeError` del ingreso con `PAGO_ENTRENADOR` y la ruta de egresos sin cambios
  (criterio 16).
- [x] T9 · test-writer · Anular: respuesta, auditoría, la caja que no cambia, doble anulación, 404 y orden de respuestas
  (criterio 18).
- [x] T10 · test-writer · «Mis pagos» con textos únicos sembrados que no deben aparecer, y las lecturas que no escriben
  (criterios 20 y 21).
- [x] T11 · tester · Confirmar que T2 a T10 fallan por la razón esperada; commit «Pruebas protegidas (019): … (en
  rojo)».

## Implementación

- [x] T12 · backend · Las dos migraciones, `schema.prisma` (con `map:` si hace falta), `PRIVILEGIOS_APP` y
  `scripts/lib/rol-app.mjs`; `migrate diff` vacío (criterios 1 a 3; DT-3, DT-4, DT-9 y DT-19).
- [x] T13 · backend · Contratos: `CONCEPTOS_MOVIMIENTO`, `CONCEPTOS_EGRESO` y `pagos-entrenadores.ts`, con sus pruebas
  (criterio 22; DT-11).
- [x] T14 · backend · Interfaz de la caja: `concepto` en `registrarEgresoEnCaja`, `registrarEgresoEnCajaAbierta`,
  `ConceptoIngreso`, el mensaje de `sinCajaAbierta` y `NOMBRE_DE_CONCEPTO` del PDF (criterios 16, 17 y 25; DT-5).
- [x] T15 · backend · Dominio puro de `pagos-entrenadores` (periodo, M+1 y fechas en Lima; descripción del egreso con su
  corte; rango del listado) con pruebas unitarias en `TZ=Asia/Tokyo` (criterios 10, 12 y 19; DT-7 y DT-14).
- [x] T16 · backend · Módulo `pagos-entrenadores`: registrar, anular, listado y «mis pagos», con su auditoría, el orden de
  bloqueos de DT-8 y los prefijos en `PREFIJOS_SIN_HEAD` (criterios 4 a 21).
- [x] T17 · backend · Lo existente que no cambia (pruebas no protegidas de la caja y los cobros) y la semilla con su
  prueba (criterios 26 y 27; DT-18).
- [x] T18 · frontend · `/panel/pagos-entrenadores` (lista, filtros, registrar con el estado de la caja y el aviso de
  DR-6, anular) y `/panel/mis-pagos`; opciones del inicio; rutas; pruebas de componentes (criterios 23 y 24).
- [x] T19 · frontend · La caja nombra el concepto nuevo en `ListaMovimientos`, con su prueba (criterio 25).
- [x] T20 · test-writer · E2E de pagos a entrenadores y su sembrador (criterio 26).

## Ataque y revisión

- [x] T21 · adversarial · Ronda 1 sobre los criterios críticos, registrada en `rondas.md` (como mucho 3 rondas, D-31).
  Por cada falla crítica o alta: el especificador agrega el criterio, el test-writer escribe la prueba en rojo, se
  corrige y se vuelve a atacar. Las medias y bajas van como deuda a `specs/backlog.md`. (07/12/2026: ronda 1 sin fallas
  críticas ni altas; R1-1, media, se corrige en la entrega con el criterio 19 y DT-22; R1-2, baja, queda como deuda.)
- [x] T22 · orquestador · `git diff` para confirmar que ningún commit de implementación tocó las pruebas protegidas. (Pruebas
  protegidas intactas: `verificar-pruebas-protegidas.mjs --desde a4214f9 --hasta HEAD`, 19 commits y 31 archivos revisados, sin
  violaciones.)
- [x] T23 · revisor y tester, a la vez · Revisión contra la spec y las convenciones; suite completa, lint y tipos (una vez
  en la entrega). Revisor: aprobado sin bloqueantes. Tester: suite completa en `65754ec`, Vitest con 26 633 pasan, 2 fallan y
  96 se saltan; los 2 fallos eran dos pruebas no protegidas del frontend que fijan la lista de opciones del inicio
  (`Carnet.test.tsx` y `Planes.test.tsx`), corregidas en `e7a3598` (60 de 60 al repetir esos dos archivos); E2E, 25 de 25; lint,
  prettier y tipos pasan.

## Cierre

- [x] T24 · documentador · `docs/arquitectura.md` («Pagos a entrenadores (019)»), el README si lista las rutas, las
  tareas marcadas y el último commit (criterio 28).

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (T2 a T11)
- [x] Pruebas en verde tras la implementación (T12 a T17)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (T21)
