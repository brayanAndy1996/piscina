# 035 · Rondas adversariales

## 035a · Ronda 1 (27/12/2026, servidor, sobre ffeef3ed): cuatro altas

**Causa común de las altas:** el titular, y si la clase se dicta, se tomaban de la clase como está ahora, así que un cambio reescribía lo ya empezado. Una falta no se puede borrar. Se corrigen con el criterio 18, a) a e).

- **A-1 (alta):** quien cubrió una clase recibía su falta si después pasaba a ser el titular.
- **A-2 (alta):** al reasignar la clase de un entrenador dado de baja, el nuevo recibía la falta de ayer.
- **A-3 (alta):** activar una clase, o adelantar su vigencia, ponía una falta por una sesión que no se dictó.
- **A-4 (alta):** reasignar una seguida en curso dejaba dos faltas: al nuevo, en esa clase, y al de antes, en la siguiente.

Medias que se corrigen en la misma entrega, porque son el mismo código:

- **M-1:** interbloqueo (`40P01` y 500) al anular un reemplazo mientras se lee otro QR; sin daño en los datos.
- **M-2:** «con alumnos» contaba una mensualidad pagada después (criterio 18, e).
- **M-4 y M-5:** un registro a mano de ayer, o de un reemplazo de otra fecha, prometía «vale hasta» y no guardaba las clases que seguían.

Quedan como deuda:

- **M-3:** si el cambio de entrenador se envía segundos antes de terminar la clase y se aplica después, no queda la falta de quien no vino (ya no la recibe el nuevo).
- **M-6:** anular la asistencia de un entrenador ya inactivo deja la sesión `SIN_MARCAR`, sin falta.
- **M-7:** cancelar la particular que unía dos clases corta el bloque sin avisar a quien ya había marcado.
- **M-8:** una marca hecha antes de empezar una clase que después se desactiva queda como `REGISTRADA`.
- **B-1:** repetir la misma clave con otra hora u otro motivo responde 200 con los datos de la primera vez.

- **R-1 (baja):** cambiar una clase mientras se dicta, aunque sea solo su vigencia, deja sin falta a quien no vino ese día. Sale de la letra de 18 a) y queda auditado.
- **R-2 (baja):** la sesión que no tendrá falta por un cambio se queda en `SIN_MARCAR` en el día; se puede registrar a mano.

Resistió: 57 rondas mezcladas sin dos asistencias válidas por clase ni por hora; los bordes de hora, día y mes con el servidor en Tokio y Los Ángeles; unos 60 casos de permisos, academias y entradas raras; ninguna fuga del
QR ni del motivo; el fallo de una academia no frena a otra. Sin atacar: dos procesos reales, la velocidad de los cambios de clase y la web.

## 035a · Ronda 2 (27/12/2026, servidor y web, sobre 6de07402): una alta

Las fallas de la ronda 1 están corregidas. Lo nuevo:

- **R2-1 (alta):** reactivar a un entrenador le ponía la falta de las clases que terminaron mientras estaba inactivo. La ronda 1 ya la mostraba y se había aceptado como riesgo; se corrige (criterio 18, f).

Se corrigen en la misma entrega, porque son el mismo código:

- **R2-2 (media, también la encontró la revisión):** cambiar el nivel de un alumno traía una falta hacia atrás (18, e).
- **R2-3 (media):** un entrenador desactivado seguía sumando clases seguidas (18, g).
- **Revisión (menor):** con dos sesiones suyas a la misma hora, tenía falta en la que no marcó (18, h).
- **R2-9 (baja):** la lectora podía escribir el QR dentro del motivo, y se guardaba. Un motivo con el prefijo `AQE1:` se rechaza (criterio 3).

Quedan como deuda:

- **R2-4 (media, muy poco probable):** si el paso previo a un cambio falla (otra operación retiene el bloqueo más de 15 s), el cambio se aplica y se pierden las faltas de los últimos 5 minutos.
- **R2-5 (media):** al reactivar una academia suspendida, la tarea pone las faltas de ayer y de hoy, cuando nadie podía entrar a marcar.
- **R2-6 (baja):** un cambio de clase rechazado o sin cambios igual guarda la seguida en curso; si el entrenador se va, hay que anularla para registrar el reemplazo.
- **R2-7 (baja):** si el único alumno cambia de hora después de empezar la clase, quien no vino queda sin falta.
- **R2-8 (baja):** anular con la clase en curso, después de cambiar su entrenador, deja sin falta al titular de antes.
- **R2-10 (baja):** con dos QR a la vista de la cámara, el resultado parpadea entre los dos; no marca dos veces.

Resistió: dos procesos reales de la API en zonas distintas (44 rondas) y 25 rondas mezcladas, sin 500, `40P01` ni asistencias dobles; cambios seguidos con la tarea atrasada; la baja de quien registra a mitad de la petición;
los tiempos de un cambio de clase (p95 46 ms) y de una baja; en la web, doble envío, lecturas repetidas y respuestas en desorden. O2 de la 045 también resistió. Sin atacar: relojes distintos entre instancias, la cámara
real y la impresión.

## 035a · Ronda 3 (27/12/2026, servidor y web, sobre c59d0897): sin críticas ni altas

Lo corregido en la ronda 2 resiste. Termina el ataque de la 035a. Quedan como deuda:

- **R3-1 (media, muy poco probable):** anular una marca puede dejar una falta por una clase que empezó con el entrenador desactivado. Hace falta marcar, darlo de baja, reactivarlo y después anular justo esa marca.
- **R3-2 (baja):** si se registra por error un reemplazo, se da de baja y de alta al titular al día siguiente y luego se anula el reemplazo, sus clases seguidas no vuelven solas; se registran a mano.
- **R3-3 (baja):** la lectora también puede escribir el QR del entrenador en el motivo de una asistencia de **alumno** («en otro horario» o posterior), y queda en la auditoría.
- **R3-4 (baja):** si el único alumno de la clase cambia de nivel y vuelve, quien no vino queda sin falta.

Resistió: 18 combinaciones de bajas y altas; 37 rondas con dos procesos reales de la API y la tarea en un tercero, sin 500, `40P01` ni asistencias dobles; una academia con 300 000 registros de auditoría (el día, 22 a 38 ms;
un cambio de clase, p95 52 ms); las faltas de los alumnos no cambian; el motivo con `AQE1:`; y O1 y O2 de la 045 con seis lecturas a la vez. Sin atacar: relojes distintos entre instancias, la cámara y la lectora reales.

## 035b · Ronda 1 (28/12/2026, servidor, sobre eb39f5cd): sin críticas ni altas

- **R1-1 (media, rendimiento, se corrige en esta entrega):** 12 meses de R6 leían y ordenaban unas 11 000 filas antes de responder 422. Con 30 pedidos a la vez, las demás academias esperaban hasta 6 s, y con 60 había algún 500. Se corta
  en la consulta al pasar de 5 000, como R4. Lleva una prueba propia, no protegida.
- **R1-2 (baja, ya conocida):** dos entrenadores que se intercambian la clase de una misma hora no se pueden registrar como reemplazo, y los dos salen con falta en R6. Salida: registrar a cada uno en su propia clase.
- **R1-3 (baja):** dos entrenadores con el mismo nombre y apellidos salen iguales; el filtro por entrenador los separa.
- **R1-4 (baja):** «Reemplazos» puede ser mayor que «Faltas reemplazadas»: si la clase no tenía alumnos o el titular estaba de baja, no hay falta que reemplazar. Se explica en la guía.

Resistió: 15 corridas al azar en tres zonas horarias, con unos 11 400 registros de R6 iguales al día, a «Mi asistencia» y a R10; bordes de hora, mes y año; ninguna fuga de motivos, DNI, QR ni ids; permisos y cambios durante
la espera de la cola; el Excel, igual al JSON. Sin atacar: la web, dos procesos y archivos abiertos en Excel real.
