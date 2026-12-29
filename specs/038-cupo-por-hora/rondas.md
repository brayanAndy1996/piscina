# Rondas adversariales: 038 · Cupo por hora

Registro de los ataques según D-31 (máximo 3 rondas por entrega). Las fallas críticas o altas se convierten en criterios de
`spec.md`; las medias o bajas quedan como deuda en la nota de la historia en `specs/backlog.md`.

## 038a · Ronda 1 (23/12/2026): una alta

- **F1 (alta):** al cambiar de nivel conservando día y hora, el alumno heredaba las recuperaciones de cierre de su clase nueva:
  podía marcar dos recuperaciones a la misma hora (dos clases descontadas) o recibir faltas de sesiones que no eran suyas (ya
  recuperadas con la clase anterior, o anteriores al cambio). Pasa a ser el criterio 13 b.
- **F2 (baja, deuda hasta la 038b):** la auditoría del cambio de horario guarda `claseIds`, así que no nombra el día sin clase
  que se quitó. Lo resuelve el criterio 34.
- **F3 (baja, deuda):** si la clase se crea ese mismo día después de marcar, «Asistencia de hoy» del entrenador dice «Sin
  registro» para quien ya tenía asistencia o falta sin clase. La secretaria sí la ve.
- **F4 (baja, deuda):** la lista por clase de una clase inactiva muestra a los alumnos de la clase activa que ocupa su mismo
  nivel, día y hora (DT-13).

Resistió: aislamiento por SQL con el rol de la aplicación, permisos del entrenador, migración con datos existentes, marcado y
tarea de faltas mientras se crea la clase, último cupo tras rechazos, bordes de hora y de mes, cierres con horario sin clase y
cambio de horario repetido.

## 038a · Ronda 2 (23/12/2026): una alta

Atacó solo la corrección de la ronda 1.

- **R2-F1 (alta):** con el cierre anunciado para más adelante y la recuperación antes, quien cambiaba de nivel (o quitaba el día y
  lo volvía a poner con otro nivel) recuperaba el mismo cierre dos veces o recibía la falta de una sesión anterior al cambio. La
  condición solo miraba los cierres ya pasados. El criterio 13 b se simplificó: una recuperación por cierre, siempre.
- **R2-F2 (baja, deuda):** la falta de la recuperación de la clase anterior ya no se puede corregir con un registro posterior
  después de cambiar de nivel (409 `FUERA_DE_HORARIO`).

Resistió: ida y vuelta de nivel, clase recreada, falta cubierta, cambio de nivel a la vez que las marcas, «otro horario», quien
nunca cambió de nivel, privilegios y R4 con porcentaje nulo.

## 038a · Ronda 3 (23/12/2026): sin críticas ni altas

Atacó solo la corrección de la ronda 2.

- **R3-F1 (media, se corrige en la 038b):** cuando la recuperación no es suya, un cierre futuro desaparece del panel del alumno, que
  no se entera de que ese día no hay clase. Antes de la 038a se mostraba. El panel lo mostrará con `recuperacion: null`.
- **R3-F2 (baja, deuda):** con dos cierres separados el mismo día, quien recupera uno y cambia de hora a la del otro recupera los
  dos. El criterio cuenta «por cierre», y son dos.

Resistió: las rondas 1 y 2 repetidas, 304 alumnos con cambios al azar contra un modelo del criterio 13 b, quien se inscribió o agregó
un día hace poco, clases seguidas, particulares, agendadas y otro horario a la misma hora, y marcas simultáneas.

## 038b · Ronda 1 (23/12/2026): una alta por corregir y una ya aceptada

- **F1 (alta, riesgo ya aceptado en la especificación):** quien entra a una clase cerrada después de asignar su recuperación va
  también a esa fecha, que puede pasar del cupo. Se precisó el riesgo: vale también para los cambios de horario y de nivel y para
  una clase que se reactiva o amplía su vigencia.
- **F2 (alta):** por esa recuperación, los titulares de la hora destino recibían `SIN_CUPO` al renovar su propio horario. Pasa a ser
  el criterio 30 b.
- **F3 (media, se corrige):** R4 filtrado por hora comparaba la hora de la clase y no la de la sesión: porcentajes falsos (criterio 36).
- **F4 (baja, se corrige):** abrir una hora cerrada por debajo de sus inscritos no pedía confirmar (criterio 19).
- **F5 (baja, deuda):** la recuperación o el «otro horario» que el propio alumno ya tiene en una hora cuenta en su contra si quiere
  cambiar su horario a esa misma hora: con el cupo justo, recibe `SIN_CUPO` hasta que pase esa fecha.

Resistió: el último cupo con las 11 vías mezcladas y sin forzar el orden, el orden de bloqueos (0 deadlocks), la primera fila de una
hora, el vencimiento de la prioridad, el cobro con horas distintas, el aislamiento, los cambios de DNI y el cierre de caja a la vez, y
la migración desde la 038a.

## 038b · Ronda 2 (23/12/2026): una alta

Atacó solo la corrección de la ronda 1.

- **R2-F1 (alta):** los titulares de la clase cerrada que faltaban renovar se contaban al asignar la recuperación y después no: otra
  clase del mismo feriado o una inscripción nueva ocupaban su lugar en la hora destino. El criterio 30 b pasa a una sola regla:
  cuentan como extras de esa fecha para todas las vías.
- **R2-F2 (media, se corrige):** la exención del titular valía también en un cambio de horario o de nivel de quien ya había
  renovado en otra hora. Queda solo para la renovación.
- **R2-F3 (baja, se corrige con la regla nueva):** los titulares pendientes se cuentan en la clase de su nivel actual.

Resistió: dos titulares por un solo lugar real, el fin de la prioridad el 01/01 a las 00:00, los no titulares, asignar y renovar a la
vez, el `PUT` de cupos en todos sus casos, R4 filtrado por hora y su cuadre, y el dashboard contra R11.

## 038b · Ronda 3 (23/12/2026): una alta

Atacó solo la corrección de la ronda 2.

- **R3-F1 (alta, carrera de milisegundos):** si entre las dos lecturas de una inscripción se rechazaba el pago de enero de un titular,
  este no salía ni en las reservas ni en los extras y alguien ocupaba su lugar. Todo se lee ahora en una sola sentencia (30 b).
- **R3-F2 (media, se corrige):** quien ya había renovado en otra hora volvía a la suya sin que contaran las reservas, y la fecha de la
  recuperación pasaba del cupo.
- **R3-F3 (baja, riesgo aceptado):** la recuperación de un cierre de dos meses adelante no cuenta a nadie al asignarla.

Resistió: un modelo de referencia contra 6 estados al azar (1494 comparaciones, sin diferencias), 6 rondas de 14 peticiones a la vez y
asignar y renovar a la vez (0 deadlocks), los bordes del 31/12 y del 01/01, el aislamiento y el rendimiento con 400 alumnos.

**Comprobación de la corrección (23/12/2026):** el orquestador repitió los ataques de las tres rondas contra lo corregido. La carrera de
R3-F1 y el caso de R3-F2 responden `SIN_CUPO`; 14 peticiones a la vez en 6 rondas, 0 deadlocks; y el modelo de referencia, 1494
comparaciones sin diferencias.

## 038c · Ronda 1 (23/12/2026)

Atacó la entrega 038c entera (criterios 44 a 50).

- **M1 (media, se corrige en `b4abc13`):** antes del paso del plan, la hora o el mes podían cambiar solos al llegar una oferta nueva. Ahora lo elegido se revisa solo desde el paso del plan en adelante.
- **M2 (media, se corrige en `b4abc13`):** si el plan dejaba de ofrecerse, la pantalla quedaba vacía. Ahora vuelve al paso del plan y lo dice.
- **M3 (media, se corrige en `b4abc13`):** para quien cumple 18 años a medianoche, el formulario entraba en bucle.
- **Bajas (se corrigen en `b4abc13`):** las que no quedan como deuda.
- **B2 (baja, deuda):** la fecha «Se podrá elegir desde…» puede no ser la primera real en planes que empiezan del 28 al 31 o que duran pocos días, porque la web no recibe el fin de la vigencia. Queda en la nota de la 038 de `specs/backlog.md`.

Resistió: `meses` contra la cotización en más de 1300 combinaciones de plan, nivel y mes; un `?mes=` raro; el aislamiento entre academias; la edad decidida por la API, y tres envíos a la vez con la misma clave.
