# 030 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Las dos entregas son de ruta crítica.

## 030a · Caja de cada persona

- [ ] T1 · test-writer · "Pruebas protegidas (030): …": cambiar las pruebas protegidas existentes según la tabla de la
  spec y el punto 9 del plan, sin debilitar lo vigente (criterios 2 a 7, 11, 14, 17, 18, 23, 24 y 30)
- [ ] T2 · test-writer · pruebas protegidas nuevas del modelo: índices, trigger de la caja de quien abrió, caja cerrada
  que no se reabre, `CHECK` del ajuste, privilegios (criterios 1 a 6)
- [ ] T3 · test-writer · pruebas protegidas nuevas de permisos, actor, aislamiento y apertura (criterios 7 a 13)
- [ ] T4 · test-writer · pruebas protegidas nuevas de la caja de quien opera: `actual`, cobros y verificaciones por la
  API, caja de otro día por persona, egresos, pago desde caja, interfaces, ticket, carreras y mensajes (criterios 14
  a 22)
- [ ] T5 · test-writer · pruebas protegidas nuevas del cierre, el ajuste y el alcance (criterios 23 a 30)
- [ ] T6 · tester · confirmar que T1 a T5 fallan por la razón esperada; commit "Pruebas protegidas (030): … (en rojo)"
- [ ] T7 · backend · migraciones, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 1 a 6)
- [ ] T8 · backend · contratos: `AJUSTE`, `CONCEPTOS_COBRO`, `registrarAjusteSchema`, `cajaCorregida`, matriz con
  `AJUSTAR_CAJA` (criterios 7 y 25)
- [ ] T9 · backend · `movimientos.ts`: caja por `usuarioId`, dueño en el egreso, `leerCajaAbierta`, `RangeError` con
  `AJUSTE`, `registrarAjusteEnCaja` (criterios 15 a 19, 25 a 29)
- [ ] T10 · backend · `cajas.service.ts` y controlador: apertura por persona, `actual` propia, cierre (dueña o admin),
  ruta de ajustes, sin reapertura, errores y mensajes (criterios 8 a 14, 22 a 24)
- [ ] T11 · backend · `confirmacion.ts`: bloqueo consultivo del ticket (criterio 20)
- [ ] T12 · backend · `historial.service.ts`: alcance de la secretaria; `lectura.ts` y PDF con el ajuste (criterios 28
  y 30)
- [ ] T13 · backend · semilla, siembras E2E y siembra de carga con una caja por cada usuario que cobra (criterio 38)
- [ ] T14 · frontend · "Tu caja", diálogo de ajuste, sin reapertura, mensajes (criterio 31)
- [ ] T15 · frontend · detalle y historial sin "Reabrir", cierre del admin sobre otra caja, ajustes en la lista, textos
  "tu caja" en los avisos de cobro (criterio 32)
- [ ] T16 · frontend · E2E de dos cajas a la vez y el ajuste (criterio 33)
- [ ] T17 · adversarial · ataque a la 030a (rondas en `rondas.md`)
- [ ] T18 · revisor y tester · revisión, `git diff` de las pruebas protegidas, suite completa, lint y tipos
- [ ] T19 · documentador · guías, `docs/arquitectura.md` (reglas de la caja), tareas marcadas (criterio 38)

## 030b · Resumen del día

- [ ] T20 · test-writer · pruebas protegidas del resumen del día: alcance, aislamiento, permisos y `HEAD` (criterios 34
  y 35); tester confirma el rojo
- [ ] T21 · backend · contratos y `resumen-del-dia.service.ts`, ruta antes de `:id` (criterios 34 a 36)
- [ ] T22 · frontend · "Cajas del día" y filtro por persona del historial (criterio 37)
- [ ] T23 · adversarial · ataque a la 030b
- [ ] T24 · revisor y tester · revisión y suite completa
- [ ] T25 · documentador · guía de uso y tareas marcadas (criterio 38)

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo (030a y 030b)
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas (030a y 030b)
