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
