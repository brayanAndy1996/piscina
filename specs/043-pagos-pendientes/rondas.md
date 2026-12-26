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
