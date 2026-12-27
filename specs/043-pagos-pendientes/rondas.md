# Rondas adversariales: 043 · Pagos pendientes y bloqueo de la cuenta

## 043a · Avisos, bloqueo y reactivación

Registro según D-31. Como máximo 3 rondas.

### Ronda 1 (26/12/2026, servidor, sobre da5e845b): sin críticas ni altas

- **F1 (media, se corrige en esta entrega):** Ana se bloquea en febrero, paga febrero y nadie la reactiva. El 20/03 vuelve a deber y recepción
  registra un Yape de marzo sin aprobar: reactivar respondía 200, `pagoRecibido` era `true` y salía en «Por reactivar». El criterio 12 lo precisa: los
  pagos en revisión no cuentan para reactivar (DT-11).
- **F2 (baja, deuda):** si el bloqueo empieza por un rechazo o una liberación, `bloqueadaDesde` dice el día 16 de la deuda y no el día en que la cuenta
  dejó de funcionar. No cambia el acceso. El criterio 12 fija ese significado.
- **F3 (baja, aceptada):** un cobro que espera la caja o el ticket y cruza la medianoche del día 15 decide con la hora con la que queda fechado el pago.
  Es coherente y favorece a quien llegó a tiempo; el criterio 14 lo dice.

Resistió: 148 secuencias al azar contra un modelo de la spec (90 con proceso y base en otra zona horaria), 38 rutas `GET` por 36 formas de escribirlas con
la cuenta bloqueada, operaciones simultáneas sin 5xx ni dos bloqueos abiertos, los privilegios de `bloqueos_cuenta`, el ingreso con contraseña equivocada y
`GET /api/mensualidades/aparte` con 5 000 alumnos (unos 250 ms). No se atacó la web, ni se repitieron por HTTP las dos academias y los permisos, que cubren
las pruebas protegidas.

## 043b · Asistencia sin pago

### Ronda 1 (26/12/2026, servidor, sobre 8974a6c0): sin críticas ni altas

- **F1 (baja, deuda):** `GET /api/asistencias/sin-pago` se degrada si la base no tiene estadísticas (recién cargada o restaurada): 0,4 s con 150 alumnos
  pendientes, 5,2 s con 600 y 500 con 1 200. Con estadísticas, menos de 100 ms. El autovacuum lo corrige solo en cerca de un minuto. **Resuelta en la 045a** (commit `3901eb21`): en una academia que las estadísticas no conocen, con 1 200 pendientes, pasa de más de 30 s a 14 ms.
- **F2 (baja, se corrige en esta entrega):** Ana asiste 6 veces sin pagar y paga un plan de 4 clases: la ficha seguía diciendo `asistenciasSinPago: 2`, que
  ningún pago descontará, y «Renovar» lo anunciaría. El criterio 37 lo precisa: solo aparece si M no está pagado.
- **F3 (baja, deuda):** el entrenador no recibe `sinPago`, pero una asistencia del mes anterior sin matrícula le permite deducir que ese mes no se pagó.
  Solo de sus propios alumnos.
- **F4 (baja, deuda):** la base acepta un detalle que apunta a un permiso de otro mes, o un `usadas` menor que lo asistido. La API no lo alcanza: siempre toma
  el permiso de M bloqueado.
- **Pregunta abierta (D1):** el horario del permiso sale del último mes pagado, aunque sea futuro. Solo afecta a quien pagó un mes futuro con otro horario.

Resistió: 37 rondas de operaciones simultáneas al azar (32 con el proceso, o el proceso y la base, en otra zona horaria), con más de 420 asistencias sin pago
y ningún 5xx ni interbloqueo; el cupo, el tope, el descuento y el estado de la cuenta coincidieron siempre con un modelo aparte. También los bordes de mes,
los reintentos, la RLS, los privilegios y los reportes R4 y R5. No se atacó la web ni la carga con k6.

Visto al hacer la web (baja, deuda): si asistió a más clases que las del plan que paga, «Renovar» anuncia todas, aunque el pago solo descuenta las del plan.

Anotado en la revisión (baja, deuda, sin efecto para quien usa el sistema): «permiso vigente», «mes pagado» y «no contar dos veces la asistencia sin pago» están
escritos dos veces cada uno en el servidor (`asistencia/`, `cuentas/lectura.ts` y las dos consultas de ocupación); si cambia una regla, hay que cambiar ambas.
