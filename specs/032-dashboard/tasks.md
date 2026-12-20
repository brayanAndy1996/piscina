# 032 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Las pruebas protegidas llevan al inicio
`// spec: 032-dashboard (pruebas protegidas)`, y su commit es «Pruebas protegidas (032): … (en rojo)».

- [x] T1 · test-writer · Pruebas protegidas de integración, escritas desde `spec.md` y el contrato, sin mirar la
      implementación: permisos y orden de las comprobaciones de `GET /api/dashboard` (S, E y AL con 403; sin sesión y con
      solo la cookie del Superadmin, 401; academia suspendida; cambio obligatorio; parámetros; `HEAD` y otros métodos);
      aislamiento con A y B sembradas; la prueba de la RLS con el `academiaId` cambiado; la forma estricta de la
      respuesta, sin datos personales, y `no-store`. (criterios 1 a 6)
- [x] T2 · tester · Confirmar que las pruebas de T1 fallan por la razón esperada (la ruta no existe todavía). (1 a 6)
- [x] T3 · backend · Contratos: `packages/contratos/src/dashboard.ts` con `consultaDashboardSchema` y
      `respuestaDashboardSchema` (estrictos, con `montoDeLecturaSchema`, `fechaSchema` y `mesSchema`), exportados en el
      índice del paquete. (3, 6, 15)
- [x] T4 · backend · Caja: `sumarIngresosPorMetodo(tx, desde, hasta)` en `caja/ingresos.ts`, exportada en `index.ts`;
      `/dashboard` en `PREFIJOS_SIN_HEAD`. (1, 8, 9)
- [x] T5 · backend · Dominio puro del dashboard (`dashboard/dominio/indicadores.ts`): activos y por vencer desde las
      mensualidades agrupadas, inicio de «por vencer», libres, totales con `Decimal`. Pruebas unitarias con los casos de
      los criterios 10, 12 y 13, también con `TZ=Asia/Tokyo`. (10, 12, 13, 14)
- [x] T6 · backend · `DashboardController`, `DashboardService` y `DashboardModule`: permiso y alcance antes de leer la
      dirección, una sola `conAcademia` en `REPEATABLE READ` sin bloqueos ni auditoría, reutilizando las lecturas
      exportadas de mensualidades, matrículas, clases y configuración. Hacer pasar T1. (1 a 7, 15)
- [x] T7 · backend · Pruebas de integración obligatorias contra PostgreSQL real: ingresos del día y del mes comparados con
      el resumen del día; fechas en Lima en los bordes; pagos por verificar (201 pendientes); activos y por vencer
      comparados con `GET /api/mensualidades`; ocupación comparada con `GET /api/clases/ocupacion`; academia vacía; la
      lectura no espera a una clase o una caja bloqueadas. (7 a 15)
- [x] T8 · frontend · `frontend/src/modulos/dashboard/` (`api.ts`, `useDashboard`, `IndicadoresDeLaAcademia.tsx`) y la
      sección en `PaginaPanel` para el alcance `TODO`. Pruebas de componentes: los cinco bloques, la carga, el error con
      «Reintentar», «Actualizar», «Datos de las HH:MM», los enlaces, «Llena», «Se cuentan desde…», 401 y 403 sin cifras, y
      360 px. (16, 19)
- [x] T9 · frontend · Prueba de que S, E y AL no piden `GET /api/dashboard` y ven `/panel` igual que antes; filtro inicial
      `?estado=` en `PaginaMensualidades`, con un valor inválido ignorado. (17, 18)
- [x] T10 · adversarial · Ataque a los criterios 1 a 6 y a cómo se conectan con lo existente: rol y alcance, cookie del
      Superadmin, parámetros, otra academia, RLS, datos personales en la respuesta y en la caché de la web. Hasta 3 rondas;
      registro en `rondas.md`. (1 a 6)
- [x] T11 · revisor y tester, a la vez · El revisor compara con `spec.md` y las convenciones (misma foto de la base,
      reutilización sin copias, montos con `Decimal`) y revisa con `git diff` que ningún commit de implementación tocó las
      pruebas protegidas. El tester corre la suite completa, el lint y los tipos. (todos)
- [x] T12 · documentador · `docs/arquitectura.md` (sección de la 032), notas de la historia en `specs/backlog.md` y tareas
      marcadas. (20)

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [x] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas abiertas
