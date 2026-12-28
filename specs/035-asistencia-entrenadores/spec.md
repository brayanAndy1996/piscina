# 035 · Asistencia de los entrenadores

- **Historias y requerimientos:** HU-16, HU-17 (un entrenador, una clase por bloque), HU-39 (solo como referencia); RN-10, RN-22, RN-31, RN-33; RNF-05, RNF-06, RNF-11, RNF-12;
  secciones 2.1, 9 (`ASISTENCIA_ENTRENADOR`) y 10 (R6); **D-02**, D-11, D-23, D-29, D-31, **D-42 (puntos 2, 4, 5 y 7)** y D-43 (puntos 9 y 16, P3, P4 y P12).
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md). Se apoya en la [009](../009-asistencia/spec.md) (escáner, tolerancia, tarea de faltas), la [008](../008-carnet-qr/spec.md) (QR), la
  [004](../004-planes-clases-aforo/spec.md) (clase y su entrenador), la [017](../017-dias-cierre-recuperacion/spec.md) (cierres y recuperaciones) y la [034](../034-reportes-asistencia/spec.md) (base de reportes).
- **Ruta crítica:** sí. Permisos, aislamiento entre academias, QR y auditoría. El reporte, en parte.
- **Estado:** aprobada por Bryan el 27/12/2026, con las propuestas de P-1 a P-7. Los criterios que dependen de una llevan su marca (P-n).

## Objetivo

El administrador quiere saber si cada entrenador llegó, si llegó a tiempo y qué clases dictó. El entrenador muestra su propio QR en el escáner de recepción; si no puede, la secretaria lo registra a mano. Si no
marca, queda la falta, y si otro lo cubrió, queda anotado quién. Es control de puntualidad y referencia: **el sistema no calcula sueldos** (D-02).

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **035a · Marcar** | QR del entrenador, escáner, registro a mano, reemplazo, falta, anulación y la pantalla «Entrenadores» de recepción | 1 a 22 | Sí |
| **035b · Consultar** | R6 en pantalla, Excel y PDF, y «Mi asistencia» del entrenador | 23 a 31 | En parte |

Cada una con su PR y hasta 3 rondas, en ese orden. Entre las dos el sistema queda coherente: recepción ya marca y ve cada día; falta el reporte por periodo.

## Clasificación de ruta crítica

- **Base y QR (1 a 5):** un QR adivinable o de otra academia marcaría por otra persona.
- **Marcar, a mano, reemplazo, falta y anular (6 a 19):** un error pone una falta a quien sí vino, o la quita a quien no.
- **Permisos y aislamiento (20, 23, 24 y 28)** y **cuadre de R6 con lo registrado (26).**

Los demás llevan _(prueba obligatoria)_ o _(revisor)_.

## Definiciones

Se reutilizan «ahora», hoy y M (mes en curso de Lima), ventana `[inicio, fin)`, ocurrencia cerrada y recuperación de cierre vigente (009, 017), y clase vigente en un mes (031a). A y B son academias; AD, un
administrador; S, una secretaria; E1 y E2, entrenadores de A. **Las fechas de los ejemplos son de marzo de 2027, que empieza en lunes.** E1 tiene los lunes c1 de 17:00 a 18:00, c2 de 18:00 a 19:00 y c3 de 19:00 a 20:00.
La tolerancia es de 10 minutos (D-11).

- **Sesión:** una clase con entrenador en una fecha, no cerrada: la clase activa y vigente ese mes en su día de la semana, creada antes de empezar, o su recuperación de cierre vigente, con las horas de la
  recuperación. Un horario «Sin entrenador asignado» (D-43, P4) y una clase particular **no** son sesiones.
- **Titular de una sesión:** quien ya tiene en ella la falta o la asistencia de titular; si no hay ninguna, el entrenador de la clase ahora (012, DR-4).
- **Bloque:** las sesiones de un entrenador que van una tras otra sin hueco en un día. Una clase particular suya no cancelada que encaja justo entre dos une el bloque.
- **Marca:** una lectura del QR o un registro a mano. **Asistencia válida:** la que no está anulada.
- **Sesión seguida (P-2):** la de titular sin asistencia válida cuyo tramo anterior del bloque es de ese mismo entrenador, con asistencia válida o también seguida. Un tramo particular deja pasar la marca de antes, pero no
  la inicia. No es seguida si a ese entrenador ya se le anuló la asistencia de esa sesión.
- **Con alumnos (P-4):** ese día la clase tiene al menos un alumno con la mensualidad `VIGENTE` o `FINALIZADA` que cubre la fecha, una clase extra o recuperación agendada, o alguna asistencia de alumno.

## Criterios de aceptación

### 035a · Base y QR

1. **[a] Tablas.** La migración crea, con llaves compuestas `(academia_id, …)` sin cascada, RLS activada y forzada y las políticas de la forma de la 001:
   - `qr_entrenadores`: uno por entrenador; token de 43 caracteres base64url (CHECK), único por academia, `generado_en` y la clave de la última regeneración;
   - `asistencias_entrenador`: entrenador, clase, fecha, horas de la sesión, `tipo` (`TITULAR` o `REEMPLAZO`), llegada, puntual o tarde, método, motivo, quién y cuándo la registró, clave, `continua_de` y la anulación;
   - `faltas_entrenador`: entrenador, clase, fecha, horas de la sesión y cuándo se registró.

   La app solo tiene `SELECT` e `INSERT`, más `UPDATE` de las columnas del token en la primera y de las tres de la anulación en la segunda; nunca `DELETE`. Un trigger deja anular una sola vez y no cambiar nada más, también
   al dueño (23514). _(crítico)_ (D-23)
2. **[a] Una clase, un entrenador, en la base.** Entre las asistencias válidas hay como mucho una por clase y fecha, y una por entrenador, fecha y hora de inicio (23505). Una anulada no cuenta. Hay como mucho una falta por
   clase y fecha. La clave no se repite en la academia. CHECK: a mano lleva motivo de 3 a 200 caracteres; por QR es de titular y sin motivo; el reemplazo no lleva puntual ni tarde (P-5); sin clave solo si es una seguida;
   la anulación va completa o vacía. Prueba como app y como dueño. _(crítico)_ (HU-17, RN-22)
3. **[a] El QR no es el DNI.** El contenido es `AQE1:` y 32 bytes al azar, sin ningún dato de la persona. Lo recibe cada entrenador al crear su cuenta, en la misma transacción, y la migración se lo da a los que ya existen; los
   demás roles, no. El token no aparece en respuestas del personal, auditoría, registros técnicos, direcciones ni archivos. _(crítico)_ (RN-06, D-42 punto 4)
4. **[a] «Mi QR».** `GET /api/mi-horario/qr` da al entrenador de la sesión su nombre y su QR, o `qr: null` si no tiene. Ningún parámetro lo cambia por el de otro. No escribe. `no-store`. _(crítico)_
5. **[a] Regenerar.** S o AD regeneran el de un entrenador con motivo. El anterior deja de servir al instante: si una lectura espera a la regeneración, responde 404. La misma clave responde 200 sin cambiarlo otra vez. Queda
   auditado (`QR_ENTRENADOR_REGENERADO`), sin el token. La respuesta solo dice cuándo se generó. Un id de B, de un alumno, de S o inventado, el mismo 404. _(crítico)_ (RN-22)

### 035a · Escanear

6. **[a] Un solo escáner, dos rutas.** La pantalla de Asistencia mira el inicio de lo leído: `AQE1:` va a `POST /api/asistencias-entrenadores/qr` y lo demás, a la ruta de siempre. El QR de un entrenador en la ruta de
   alumnos, y el de un alumno en la de entrenadores, responden 404 `QR_NO_RECONOCIDO`, sin decir de quién es ni escribir. También el DNI, el id, el token sin prefijo, con espacios, de 42 o 44 caracteres, regenerado o de B, todos
   con el mismo cuerpo. **La ruta de alumnos no cambia.** _(crítico)_ (RN-06, D-23)
7. **[a] Desde cuándo y puntual o tarde (P-1).** Lunes 08/03/2027, E1 sin marcas; cada fila es un caso aparte:

   | Lectura | Respuesta |
   | --- | --- |
   | 16:29:59.999 | 409 `SIN_CLASE_AHORA`: «Su clase es a las 17:00. Puede marcar desde las 16:30» |
   | 16:30:00.000 | 201 en c1, puntual |
   | 17:10:59.999 | 201 en c1, puntual |
   | 17:11:00.000 | 201 en c1, **tarde** |
   | 17:59:59.999 | 201 en c1, tarde |
   | 18:00:00.000 | 201 en **c2**, puntual; c1 queda como falta |
   | 20:00:00.000 | 409 `SIN_CLASE_AHORA`, sin próxima clase |

   Se marca desde 30 minutos antes de empezar el bloque y hasta el fin de cada clase. La tolerancia es la configurada, comparada por minuto, y cambiarla no cambia lo guardado. Igual con el proceso en `TZ=UTC` y `Asia/Tokyo`;
   la clase de 20:00 a 21:00 guarda la fecha de Lima. _(crítico)_ (D-42 punto 4, D-11, RNF-12)
8. **[a] Varias clases seguidas (P-2).** E1 marca a las 17:05: se guarda c1, y la respuesta dice `continuaHasta: "20:00"`. A las 18:05, otra lectura responde `ASISTENCIA_YA_REGISTRADA` con esa marca y no escribe. Al terminar c2 y c3, la
   tarea guarda su asistencia puntual, con la misma llegada y `continua_de`. Si E1 llega a las 17:40, c1 es tarde y c2 y c3, puntuales. _(crítico)_
9. **[a] Clases separadas el mismo día (P-2).** Con clases a las 17:00 y a las 19:00 y nada en medio, la marca de las 17:05 vale solo para la primera (`continuaHasta: "18:00"`): sin otra desde las 18:30, la de las 19:00 es falta.
   Con una particular suya no cancelada de 18:00 a 19:00, el bloque es uno y basta una marca; si dura 45 minutos, hay hueco. Un cierre de 18:00 a 19:00 también corta el bloque. _(crítico)_
10. **[a] Qué clase se marca y rechazos.** Orden: 401 del actor → 404 del QR → la clave → `ENTRENADOR_INACTIVO` (rojo) → se marca la sesión más temprana de su ventana que no tenga asistencia válida ni sea seguida. Si no hay, se
    mira la que está en curso o, si no, la próxima de la ventana: `ASISTENCIA_YA_REGISTRADA`, `CLASE_REEMPLAZADA` (con quién la cubrió) o, sin ninguna, `CLASE_CERRADA` si a esa hora la piscina está cerrada, y
    `SIN_CLASE_AHORA`. Todos en amarillo. Un rechazo no escribe ni audita. _(crítico)_ (RN-33)
11. **[a] Doble lectura y carreras.** La misma clave responde 200 con la misma asistencia; si es de otro entrenador, 409 `CLAVE_YA_USADA`. Dos lecturas a la vez con claves distintas: un 201 y un `ASISTENCIA_YA_REGISTRADA`. Una lectura
    que espera un bloqueo decide con la hora de después. Lectura contra regeneración, desactivación, registro a mano, reemplazo, cierre y tarea de faltas: nunca dos asistencias válidas, 500 ni `40P01`.
    _(crítico)_
12. **[a] Una marca no toca nada de los alumnos.** No cambia asistencias, faltas, mensualidades, cupo, pagos ni caja, y marcar a un alumno no marca a su entrenador. _(crítico)_

### 035a · A mano, reemplazo, falta y corrección

13. **[a] Registro a mano.** S o AD eligen al entrenador, la clase y la fecha, escriben el motivo y, si no llegó en ese momento, la hora de llegada. El 08/03 a las 17:20, «llegó a las 16:55, olvidó el celular» queda puntual. La hora va
    desde 30 minutos antes del bloque hasta el fin de la clase, y nunca después de ahora; con la clase terminada es obligatoria (`HORA_FUERA_DE_LA_CLASE`). Vale para las seguidas igual que una lectura. Errores, en orden: 404
    (entrenador o clase) → clave → `ENTRENADOR_INACTIVO` → `FECHA_NO_PERMITIDA` → `CLASE_CERRADA` → `SIN_CLASE_ESE_DIA` → `CLASE_NO_INICIADA` → `TITULAR_DISTINTO` → `CLASE_YA_REGISTRADA` →
    `ENTRENADOR_OCUPADO` (15) → `HORA_FUERA_DE_LA_CLASE`. Siempre auditado, con quién, cuándo, IP y motivo (`ASISTENCIA_ENTRENADOR_REGISTRADA`). _(crítico)_ (D-42 punto 4, RN-22)
14. **[a] Hasta cuándo (P-6).** Se registra y se anula en fechas de M y de M−1, hasta hoy. El 01/04/2027 a las 00:00 se corrige la clase del 31/03 de 20:00 a 21:00; el 28/02 es `FECHA_NO_PERMITIDA`. _(crítico)_
15. **[a] Reemplazo.** E1 no vino a c1; a las 17:15, S registra a E2 con `reemplazo: true`. Queda como `REEMPLAZO`, con su hora y **sin tardanza** (P-5). Al terminar, E1 tiene su falta, anotada «reemplazado por E2». Lo mismo si se registra al
    día siguiente. Sin `reemplazo: true`, quien no es el titular recibe `TITULAR_DISTINTO`, y el titular con `reemplazo: true`, también. Cada clase cubierta se registra aparte: cubrir c1 no cubre c2.
    Un entrenador que ya está en el agua a esa hora (su propia clase, otro reemplazo o una particular no cancelada), `ENTRENADOR_OCUPADO` (P-5). _(crítico)_ (D-42 punto 5, HU-17)
16. **[a] El titular llega después del reemplazo.** E1 lee su QR a las 17:30 con c1 ya cubierta por E2: se marca c2, puntual, y c1 sigue con E2. Si no tuviera otra clase, `CLASE_REEMPLAZADA`. Si E1 marcó c1 y se fue a las 18:00, S registra a E2
    en c2 sin anular nada: E1 tiene falta en c2 y necesita otra marca para c3. _(crítico)_
17. **[a] Falta.** La tarea que ya corre cada 5 minutos registra, por academia, al terminar cada sesión de hoy o de ayer: la asistencia de las seguidas (8) o, si no hay asistencia válida del titular, su falta. No hay falta si la sesión está
    cerrada, no tiene alumnos (P-4) o el titular está inactivo o se creó después de empezar. Repetirla, o correr dos a la vez, no duplica. Un error en A no frena a B, y una academia suspendida no se procesa.
    La falta de c3 aparece desde las 20:00:00.000, con el servidor en cualquier zona. La tarea programada sigue siendo la misma, `faltas`. _(crítico)_ (D-42 punto 5)
18. **[a] La falta no se borra; se lee con lo registrado.** Con una asistencia válida del titular en esa sesión, la falta está **cubierta** y no cuenta. Con un reemplazo válido, sigue contando, **reemplazada**. Al anular esa asistencia,
    vuelve a contar sola. Cambiar después el entrenador de la clase, desactivarla o desactivar al entrenador no cambia lo ya terminado: antes de aplicar ese cambio se registra lo pendiente de esa academia. _(crítico)_
    **Un cambio vale desde que se hace** (ronda 1). a) Cambiar el entrenador, el estado o la vigencia de una clase nunca pone una falta ni una seguida en una sesión que **ya había empezado** al hacer el cambio: ni al
    entrenador nuevo (A-2), ni por una clase que ese día no se dictaba (A-3), ni el mismo día ni al siguiente. Si el cambio es antes de empezar, vale el nuevo, con su falta. b) Si la sesión está en curso y era una
    **seguida** del titular, al hacer el cambio (o al desactivarlo a él) se guarda su asistencia: sigue siendo suya ese día y su bloque no se corta (A-4). c) Si está en curso y ya la cubre un reemplazo, al hacer
    el cambio se guarda la falta del titular de antes, con las reglas del 17: quien la cubrió no recibe falta aunque pase a ser el titular (A-1). d) Con la asistencia válida de una persona, esa misma persona nunca
    tiene falta en esa sesión, sea titular o reemplazo, y el día la muestra `REGISTRADA`, no reemplazada por sí misma. e) Los alumnos de la P-4 son los que había al empezar: ni una mensualidad cuyo pago se confirmó
    después (M-2), ni un alumno que pasó después a esa hora o a ese nivel (R2-2), traen una falta hacia atrás. f) **Reactivar a un entrenador también vale desde que se hace:** no recibe faltas ni seguidas de las sesiones
    que empezaron antes de reactivarlo, ni ese día ni al siguiente (R2-1). g) Un entrenador desactivado no recibe seguidas de las sesiones que empezaron después de su baja; quien las cubre se registra sin anular nada
    (R2-3). h) Nadie tiene falta en una sesión si a esa misma hora tiene una asistencia válida en otra. _(crítico)_
19. **[a] Anular (P-6).** S o AD anulan una asistencia válida con motivo: se leyó a otra persona o se fue antes. No se borra: queda quién, cuándo, IP y motivo (`ASISTENCIA_ENTRENADOR_ANULADA`). Si la clase ya terminó, la falta queda en la misma
    transacción, con las reglas del 17, y la tarea no vuelve a poner la asistencia. Si sigue en curso, puede marcar otra vez. Anular la primera del bloque antes de que terminen las demás les quita la marca; lo ya guardado
    no cambia. Anular dos veces responde 200 sin escribir. Una de B o inventada, 404. _(crítico)_ (RN-22)

### 035a · Permisos y pantallas

20. **[a] Permisos y aislamiento.** Las rutas de `asistencias-entrenadores` piden `REGISTRAR_ASISTENCIA`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403. **El entrenador no puede marcarse solo** desde su cuenta. «Mi QR» es solo del entrenador
    (los demás, 403). Sin sesión o con la del Superadmin, 401. Un entrenador, clase o asistencia de B responde como lo que no existe; la misma persona con cuenta en A y en B tiene dos QR, y marcar en una no marca en la otra; el
    día y las listas no traen nada de B. Con una transacción de A no se lee ni escribe B. `?academiaId=` no cambia nada; en el cuerpo, 400. `no-store`; `HEAD`, 404. La matriz sigue en 29 filas.
    _(crítico)_ (2.1, D-23, D-29)
21. **[a] El día de los entrenadores.** `GET /api/asistencias-entrenadores?fecha=` (hoy si falta; de M−1 a hoy) da cada sesión de ese día por hora y nivel, con su clase, su titular, la asistencia o el reemplazo y un estado: `PROGRAMADA`,
    `SIN_MARCAR`, `REGISTRADA`, `SEGUIDA`, `REEMPLAZADA`, `FALTA`, `SIN_ALUMNOS` o `CERRADA`; y los entrenadores activos, para elegir. Sin DNI, QR ni datos de alumnos. No escribe. _(prueba obligatoria)_
22. **[a] Web, semilla y documentación.** a) En «Asistencia», el mismo escáner muestra en verde el nombre grande, «Entrenador», la clase, la hora, puntual o tarde y «Vale hasta las 20:00». Con `SIN_CLASE_AHORA`, «Registrar
    reemplazo». b) Pestaña «Entrenadores»: el día, con «Registrar llegada», «Registrar reemplazo», «Anular» y «Cambiar su QR». c) En el inicio del entrenador, «Mi QR», grande, para mostrar o imprimir; sin otra opción en su
    menú. d) Un doble clic o la cámara leyendo dos veces no marca dos veces. e) `delfines` tiene un día con puntual, tarde, falta y reemplazo. _(prueba obligatoria)_ f) `docs/arquitectura.md`, las guías, HU-16
    y la sección 9 de los requerimientos. _(revisor)_

### 035b · R6

23. **[b] Quién lo ve.** `GET /api/reportes/asistencia-entrenadores` y sus `/xlsx` y `/pdf`: `VER_REPORTES_ASISTENCIA` con alcance `TODO`, o sea `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403; Superadmin, 401. En las opciones, el
    administrador ve ocho reportes y la secretaria cuatro, con R6 al final; el entrenador, el mismo de hoy. Las comprobaciones van en el orden de la 034, y la descarga vuelve a mirar la sesión al tocarle el turno. _(crítico)_
    (D-42 punto 2, 2.1)
24. **[b] Aislamiento y datos.** Solo cifras de A, con filtro y RLS en cada tabla; un `entrenadorId` de B o inventado da 200 vacío. De cada persona, solo nombres y apellidos: ni DNI, ni QR, ni motivos, ni alumnos, ni montos.
    _(crítico)_ (D-23, RNF-05, D-02)
25. **[b] Contenido.** Filtros `desde`, `hasta` (como R4: hasta hoy, 12 meses, por omisión el mes) y `entrenadorId`. Solo cuentan las sesiones **ya terminadas** y no cerradas.
    - `porEntrenador`: dictadas como titular, reemplazos hechos, tardanzas, faltas, cuántas de esas faltas fueron reemplazadas y clases particulares realizadas (P-3).
    - `registros`: fecha, clase, horas, entrenador, resultado (`DICTADA`, `REEMPLAZO` o `FALTA`), llegada, puntual o tarde, método, y en una falta, quién lo reemplazó.

    Ejemplo, lunes 08/03: E1 marca c1 a las 17:15, E2 lo cubre en c2, y E1 no vuelve. E1: 1 dictada, 1 tardanza, 2 faltas, 1 reemplazada. E2: 1 reemplazo. _(prueba obligatoria)_ (sección 10)
26. **[b] Cuadra.** En el mismo instante, los registros de R6 de cada día son los de la pantalla «Entrenadores» (21) y los de «Mi asistencia» (28); las particulares son las `realizadas` de R10 por entrenador. Una falta cubierta no sale; una anulada, tampoco. Reasignar
    la clase no cambia los periodos pasados. Un entrenador inactivo conserva su historia. _(crítico)_ (18)
27. **[b] Excel y PDF.** Los dos salen de la misma respuesta que la pantalla: hojas «Por entrenador» (con «Total») y «Registros», con el formato, los límites (5 000 filas, 422) y la cola de la 033 y la 034. El encabezado dice «Control de
    puntualidad. No calcula pagos.». El nombre del archivo no lleva el del entrenador. Leído el Excel, cada fila y total son los del JSON. _(prueba obligatoria)_ (RNF-11, D-02)

### 035b · Lo que ve el entrenador, web y cierre

28. **[b] «Mi asistencia» (P-7).** `GET /api/mi-horario/mi-asistencia?mes=` da al entrenador de la sesión sus propios registros y totales de M o M−1: fecha, clase, llegada, puntual o tarde, falta y si alguien lo reemplazó, sin decir
    quién ni el motivo. Sin `mes`, M; otro mes, 400. Los totales son las cifras de R6 del criterio 25, con sus particulares. Un `?entrenadorId=` no cambia nada. Solo lectura; los demás roles, 403. _(crítico)_ (RNF-05)
29. **[b] Web.** «Asistencia de entrenadores» en «Reportes», grupo «Asistencia y operación», con sus filtros, «Por entrenador» y «Registros», y las dos descargas. «Mi asistencia» se abre desde «Mi QR»; el menú del entrenador sigue con sus
    cuatro opciones. En 360 px las tablas se desplazan dentro de su recuadro. _(prueba obligatoria)_
30. **[b] E2E.** Recepción escribe el QR de un entrenador en el campo de la lectora, lo ve en verde, registra un reemplazo en otra clase y los dos salen en R6 y en «Mi asistencia». No depende del día ni de la hora en que corre.
    _(prueba obligatoria)_
31. **[b] Documentación.** `docs/arquitectura.md`, la guía de uso (los tres roles) y R6 en los requerimientos. _(revisor)_

## Casos límite

- **Entrenador sin clases hoy:** `SIN_CLASE_AHORA`. Si vino a cubrir a otro, S lo registra desde ahí.
- **Dos clases con una hora libre:** dos marcas (9). **Mañana y tarde:** igual.
- **Clase «Sin entrenador asignado»:** no hay a quién pedirle asistencia; no sale en el día ni en R6. Si alguien la dicta, el administrador crea la clase.
- **Recuperación de un cierre:** es una sesión más, en su fecha y hora, con su falta y su reemplazo.
- **Cierre registrado después de marcar** (marcó a las 16:40 y a las 16:50 se cierra desde las 17:00): la sesión pasa a `CERRADA` y no cuenta como dictada ni como falta. Si se anula el cierre, vuelve a contar.
- **Clase reasignada mientras se dicta:** si el primero ya marcó, también si es una seguida, sigue siendo suya ese día y el nuevo recibe `SIN_CLASE_AHORA`. Si nadie marcó, el nuevo puede marcarla, pero ninguno de los dos tiene falta ese día (18, a).
- **Titular inactivo con la clase activa (004, criterio 25):** sin falta; se puede registrar a quien la cubra.
- **Clase que cruza el cambio de mes:** no existe; la última termina a las 21:00 (D-43, P3).
- **Servidor apagado más de un día:** como con los alumnos, no se registran faltas de días anteriores a ayer. S puede registrar a quien vino.

## Reglas de negocio aplicables

- **D-42 punto 4:** QR propio, en el mismo escáner; a mano, la secretaria, con motivo y auditoría; tarde con la tolerancia de los alumnos (D-11). **Punto 5:** la falta queda al terminar la clase; el reemplazo se registra a mano y la falta del titular se mantiene, anotada.
- **Solo la llegada:** HU-16 y D-42 hablan de «hora de llegada»; no hay marca de salida.
- **D-02 y RN-31:** ni sueldos, ni horas pagadas, ni montos. **HU-17:** un entrenador no tiene dos clases en el mismo bloque.
- **RN-33:** en un cierre no hay clase. **D-29:** el Superadmin no ve ni marca nada.

## Contrato

| Método y ruta | Entrega | Permiso | Respuestas |
| --- | --- | --- | --- |
| `GET /api/mi-horario/qr` | a | `VER_REPORTES_ASISTENCIA` (`SUS_CLASES`) | 200 `{ entrenador: { nombres, apellidos }, qr: { contenido, generadoEn } \| null }` |
| `POST /api/asistencias-entrenadores/qr` | a | `REGISTRAR_ASISTENCIA` | `{ contenido, claveIdempotencia }`. 201 o 200 con el resultado; 404 `QR_NO_RECONOCIDO`; 409 |
| `POST /api/asistencias-entrenadores/manual` | a | igual | `{ entrenadorId, claseId, fecha, horaLlegada?, reemplazo, motivo, claveIdempotencia }`. 201 o 200; 404; 409 |
| `POST /api/asistencias-entrenadores/{id}/anulacion` | a | igual | `{ motivo }`. 200 con la asistencia; 404; 409 `FECHA_NO_PERMITIDA` |
| `GET /api/asistencias-entrenadores?fecha=` | a | igual | 200 `{ fecha, sesiones, entrenadores }`; 400 |
| `POST /api/asistencias-entrenadores/entrenadores/{id}/qr` | a | igual | `{ motivo, claveIdempotencia }`. 200 `{ generadoEn }`; 404 |
| `GET /api/reportes/asistencia-entrenadores`, `/xlsx`, `/pdf` | b | `VER_REPORTES_ASISTENCIA` (`TODO`) | 200; 400; 403; 422; 429 |
| `GET /api/mi-horario/mi-asistencia?mes=` | b | `VER_REPORTES_ASISTENCIA` (`SUS_CLASES`) | 200; 400 |

- **Resultado:** `{ entrenador: { id, nombres, apellidos }, asistencia: { id, fecha, horaLlegada, tipo, estadoLlegada, metodo }, clase: { id, nivel, horaInicio, horaFin }, continuaHasta, repetida }`.
- **Rechazo 409:** `detalles: { alerta, entrenador, clase, asistencia, reemplazadoPor, proxima: { horaInicio, horaFin, desde } }`, con `null` en lo que no aplica.
- **Códigos nuevos:** `ENTRENADOR_INACTIVO`, `SIN_CLASE_AHORA`, `CLASE_REEMPLAZADA`, `CLASE_YA_REGISTRADA`, `TITULAR_DISTINTO`, `SIN_CLASE_ESE_DIA`. Los de los alumnos (`CODIGOS_RECHAZO_ASISTENCIA`) no cambian.
- **Esquemas:** `asistencia-entrenadores.ts`, nuevo, estrictos; R6 en `reportes-asistencia.ts`, con el nombre `ASISTENCIA_ENTRENADORES` al final del catálogo. **Matriz:** sin cambios. **Eventos y correos:** ninguno.

## Cambios al modelo de datos

- **035a.** Las tres tablas del criterio 1, el tipo `tipo_asistencia_entrenador`, el trigger de la anulación y los privilegios en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`. `usuarios`, `clases`, `asistencias` e `inasistencias` no cambian.
- **035b.** Ninguno.
- **Datos existentes.** Cada entrenador recibe su QR. No se convierte nada ni hay que recrear las bases. La primera vuelta de la tarea registra faltas de ayer y de hoy: el sistema aún no se lanzó.

## Fuera de alcance

- Sueldos, horas pagadas y montos (D-02). Marca de salida.
- Permisos, descansos médicos, vacaciones y «falta justificada»: ningún documento los pide.
- Foto y carnet en PDF del entrenador. QR que cambia solo (Fase 4). Que el entrenador se marque desde su celular o por ubicación.
- Pantalla para consultar la auditoría (036). Avisos por correo o WhatsApp (D-08, D-37).
- Tardanza y falta en clases particulares (P-3). Historial de quién fue titular de cada clase (012, DR-4).

## Impacto en especificaciones anteriores

- **012, DR-4:** decía «no hay suplente: el administrador reasigna la clase por esos días». Desde D-42 punto 5, el reemplazo se registra y la clase no se reasigna. Quién es el entrenador de la clase sigue igual.
- **009:** `POST /api/asistencias/*` no cambia. La tarea `faltas` llama también a la de entrenadores. **008:** `AQ1:` sigue siendo solo de alumnos.
- **002:** crear un entrenador le da su QR. **002 y 004:** desactivar a un entrenador, y cambiar el entrenador, el estado o la vigencia de una clase, registran antes lo pendiente (18).
- **034:** el catálogo pasa de siete a ocho reportes. R4 sigue mostrando el entrenador de ahora, y R6, el de ese día: pueden no coincidir en una clase reasignada. **016:** sin cambios.
- **021 y 041:** el menú del entrenador no cambia; su inicio suma una tarjeta.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (035a|035b): …», antes del código. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa.

| Archivo | Entrega | Qué cambia y por qué |
| --- | --- | --- |
| `backend/src/infraestructura/prisma/privilegios-app.test.ts` | a | La lista exacta suma las tres tablas |
| `scripts/test/rol-app-ronda3.test.mjs` | a | Igual, en la lista de los scripts |
| `backend/test/utilidades/sembradores.ts` | a | Un sembrador por tabla, para la prueba de RLS de todas las tablas |
| `backend/test/integracion/aprobaciones/lo-que-no-lleva.test.ts` | a | El inventario de rutas del entrenador (041a) suma `GET /api/mi-horario/qr`, que tampoco puede traer datos de alumnos |
| `backend/test/integracion/reportes-asistencia/permisos.test.ts` | b | Los reportes del administrador pasan de siete a ocho y los de la secretaria, de tres a cuatro |
| `backend/test/integracion/aprobaciones/lo-que-no-lleva.test.ts` | b | El mismo inventario suma `GET /api/mi-horario/mi-asistencia` |

**No cambian:** `qr-no-reconocido` (009), los inventarios de escrituras del alumno y del entrenador, `tarea-programada` (siguen tres tareas) y las que cuentan 29 filas de permisos.

**No protegidas que se ajustan:** `scripts/test/integracion/migraciones.test.mjs` (tablas), `packages/contratos/src/reportes-asistencia.test.ts` (catálogo), `ReportesDeAsistencia.test.tsx`, `Asistencia.test.tsx` e `InicioDelEntrenador.test.tsx`.

## Riesgos aceptados

- **Prestar el QR.** Alguien puede mostrar una foto del QR de otro. Lo mitiga que lee recepción, que ve el nombre grande, y que el QR se puede cambiar. No hay foto del entrenador.
- **Marcar e irse.** Con una marca por bloque (P-2), quien se va antes figura como presente hasta que recepción lo anula o registra a quien lo cubrió.
- **Motivos sensibles.** El motivo puede decir «enfermo»: se guarda en la auditoría y no sale en listas, reportes ni en el panel (RNF-05).
- **Faltas que dependen de la tarea:** aparecen hasta 5 minutos después de terminar la clase, y solo con las tareas activas, como las de los alumnos.

## Decisiones

Técnicas; la alternativa descartada está en `plan.md`.

- **DT-1.** El QR vive en una tabla propia, no en `usuarios`. **DT-2.** Prefijo y ruta propios: el marcado de alumnos no se toca.
- **DT-3.** Las seguidas se guardan al terminar cada clase, no al leer. **DT-4.** La falta solo se inserta; «cubierta» y «reemplazada» se calculan al leer.
- **DT-5.** Se reutilizan los permisos que existen. **DT-6.** La misma tarea programada `faltas`.
- **DT-7.** Antes de cambiar o desactivar una clase o a un entrenador, se registra lo pendiente en una transacción aparte.
- **DT-21.** `clases` guarda desde cuándo valen su entrenador, su estado y su vigencia; la tarea no juzga una sesión que empezó antes (18, a).
- **DT-8.** R6 usa la base de la 034. La secretaria lo ve porque D-42 punto 2 le da los de asistencia y es ella quien registra.

## Preguntas respondidas

Bryan aprobó las siete propuestas el 27/12/2026. No quedan preguntas abiertas.

Para Bryan. Los criterios ya están escritos con la propuesta, así que un «sí a todo» no cambia nada.

- **P-1. ¿Desde cuándo puede marcar su llegada?** Ejemplo: Mario tiene clase a las 5 de la tarde y llega a las 4:40. A) Desde 30 minutos antes. B) Solo desde que empieza la clase, como los alumnos. **Propuesta: A.** El que llega temprano para
  preparar la piscina no tiene que volver a recepción a las 5 en punto. (Criterio 7.)
- **P-2. Si dicta varias clases seguidas, ¿marca una vez o en cada una?** Ejemplo: Mario dicta de 5 a 8, sin descanso. A) Una vez al llegar; vale hasta que tenga una hora libre. B) Una vez en cada clase, como los alumnos.
  **Propuesta: A.** No tiene que salir del agua ni dejar solos a los niños. Si se va antes, recepción lo corrige. (Criterios 8 y 9.)
- **P-3. ¿Y las clases particulares?** A) No marca aparte: cuando recepción registra que la clase se dio, sale contada en el reporte, sin tardanza ni falta. B) También marca, y puede tener tardanza y falta.
  **Propuesta: A.** Recepción ya registra esas clases, y si el alumno no viene no es culpa del entrenador. (Criterio 25.)
- **P-4. Si a una clase no le toca ningún alumno ese día y el entrenador no viene, ¿es falta?** A) No. B) Sí, tiene que venir igual. **Propuesta: A.** Evita faltas en clases recién creadas o vacías. Si viene y marca, se le cuenta.
  (Criterio 17.)
- **P-5. Cuando un entrenador cubre a otro:** ¿se le cuenta tardanza?, ¿y puede cubrir una clase mientras dicta la suya? **Propuesta: no y no.** Lo llamaron de improviso, así que solo se guarda a qué hora llegó. Y cada clase necesita su
  entrenador: si uno junta dos grupos, la clase del que faltó queda sin reemplazo. (Criterio 15.)
- **P-6. Si se registró mal, o se fue antes de terminar, ¿quién lo corrige y hasta cuándo?** A) La secretaria o tú, con motivo, en fechas de este mes y del anterior. B) Solo tú. **Propuesta: A.** Se arregla en el momento, no se borra nada y queda
  quién lo hizo. (Criterios 14 y 19.)
- **P-7. ¿El entrenador ve su propia asistencia?** A) Sí: sus llegadas, tardanzas y faltas de este mes y del anterior, sin poder cambiarlas. B) No, solo recepción y tú. **Propuesta: A.** Si hay un error, lo avisa a tiempo. No ve los motivos ni la
  asistencia de los demás. (Criterio 28.)
