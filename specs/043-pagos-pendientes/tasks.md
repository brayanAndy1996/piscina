# 043 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la 039 completa en `main` y con P-1 a P-6 respondidas. La 043b empieza con la 043a en `main`.

## 043a · Avisos, bloqueo y reactivación

- [x] T1 · test-writer · Protegidas que cambian, según la tabla de `spec.md`, con su motivo en la cabecera. Commit propio (criterios 6, 13)
- [x] T2 · test-writer · Nuevas en rojo: cálculo, bordes de Lima, huecos, liberados, pago en revisión y rechazo (criterios 1 a 5)
- [x] T3 · test-writer · Nuevas en rojo: rutas permitidas (con el inventario real de rutas de la aplicación), sesión abierta, ingreso, intentos fallidos y contraseña
  (criterios 6 a 10)
- [x] T4 · test-writer · Nuevas en rojo: pagar, reactivar, tabla, carreras, lo que no cambia, dos academias y permisos (criterios 11 a 17)
- [x] T5 · tester · Confirma que fallan por la razón esperada
- [x] T6 · backend · Contratos, migración 1, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 8, 13, 18)
- [x] T7 · backend · Dominio puro con unitarias, lectura en la sesión, middleware y `mi-cuenta` (criterios 1 a 10, 18)
- [x] T8 · backend · Guardar el bloqueo al pagar, reactivar, cuenta de la ficha y listas aparte (criterios 11 a 19)
- [x] T9 · frontend · Avisos, pantalla de cuenta bloqueada, ficha, «Reactivar cuenta» y «Mensualidades», con pruebas de componentes (criterio 20)
- [x] T10 · frontend · E2E y siembras E2E que no dependan del día del mes (criterio 21)
- [x] T11 · backend · Semilla y medición de la sesión de un alumno con la carga de la 026 (criterio 21)
- [x] T12 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - 23:59:59.999 y 00:00 de los días 1, 13, 15 y 16; cambio de año; otra zona horaria;
  - una ruta que responda con la cuenta bloqueada: descargas, fotos, `HEAD`, mayúsculas y barra final;
  - pagar, rechazar, liberar y reactivar en cualquier orden, y a la vez;
  - reactivar sin pago, con el pago en revisión o con uno de clase particular;
  - la misma persona en dos academias; ids de B; el alumno que intenta reactivarse
- [x] T13 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [x] T14 · documentador · Criterio 21 y cierre

## 043b · Asistencia sin pago

- [x] T15 · test-writer · Protegidas que cambian. Commit propio (criterio 22)
- [x] T16 · test-writer · Nuevas en rojo: modelo, activar, retirar y vencer (criterios 22 a 24)
- [x] T17 · test-writer · Nuevas en rojo: escáner, horario, cupo con último lugar, rechazos, reintentos y carreras (criterios 25 a 29)
- [x] T18 · test-writer · Nuevas en rojo: permiso y bloqueo, pendientes, descuento al pagar, pagar sin clases por delante, permisos y aislamiento (criterios 30 a 36)
- [x] T19 · tester · Confirma el rojo
- [x] T20 · backend · Contratos, migraciones 2 y 3, `schema.prisma` y privilegios (criterio 22)
- [x] T21 · backend · Permiso, y su efecto en la cuenta (criterios 23, 24, 30)
- [x] T22 · backend · Marcado y ocupación (criterios 25 a 29)
- [x] T23 · backend · Pendientes, descuento al confirmar y renovación sin clases por delante (criterios 31 a 35)
- [x] T24 · backend · Asistencia del mes, entrenador, reportes y semilla (criterios 37, 39)
- [x] T25 · frontend · Ficha, resultado del escáner, «Asistencias sin pago» y aviso al renovar, con pruebas de componentes (criterio 38)
- [x] T26 · frontend · E2E (criterio 39)
- [x] T27 · adversarial · Máximo 3 rondas. Atacar:
  - pasar del tope o del cupo con lecturas a la vez;
  - descontar dos veces, de otro mes o de menos al pagar mientras se marca;
  - marcar con un permiso retirado, agotado, del mes anterior o de B;
  - cuenta abierta o bloqueada de más al agotar, retirar o vencer el permiso;
  - un pendiente que se da por avisado sin haberse visto
- [ ] T28 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T29 · documentador · Criterio 39, `CLAUDE.md` y cierre

## Solo ruta crítica (en cada entrega)

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
