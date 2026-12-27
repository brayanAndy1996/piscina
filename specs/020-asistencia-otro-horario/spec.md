# 020 · Asistencia autorizada en otro horario

- **Historias y requerimientos:** HU-38 (al escanear el QR fuera del horario del alumno aparece la alerta amarilla con el
  botón «Autorizar»; solo se autoriza si hay cupo en la clase; se recomienda el mismo nivel y el sistema avisa si es de
  otro; la asistencia queda como «Autorizada fuera de horario», con el usuario que la autorizó, y se descuenta del plan),
  RN-30, Q9 (11.2), matriz 2.1 (fila «Autorizar asistencia en otro horario»: administrador y secretaria), 4.7 («¿asistió
  en otro horario…?»), HU-14, HU-15, HU-42, R13 (excepciones), 11.4 («motivo obligatorio, auditoría y reporte de
  excepciones»), RN-11, RN-14 a RN-16, RN-18, RN-22, RNF-06, RNF-12. D-07 (`tipo` `FUERA_HORARIO` y `autorizado_por`),
  D-08, D-11, D-16, D-23, D-29, D-31 y D-33.
- **Decisiones que esta historia aplica:** las reglas de `docs/arquitectura.md` «Cupo de una clase» (que ya nombra la
  «asistencia en otro horario»), «Lo que construye la historia 009a/009b», «"Sus alumnos" (012)», «Días de cierre (017)»
  y las «Reglas para las historias siguientes» de la 017 (consultivo de cierres) y de la 018 (ocupación por día, tipo
  `FUERA_HORARIO`, cierres y sesiones programadas, orden de bloqueos DT-8).
- **Ruta crítica:** en parte. Son críticos el aforo (nunca más alumnos que el aforo en la clase ese día, aunque dos tomen
  el último cupo a la vez), el descuento de una clase del plan, la asistencia (ventana, «una por día», falta,
  idempotencia), los permisos, la auditoría y el aislamiento entre academias y entre alumnos. Las pantallas, las
  etiquetas y las lecturas informativas no lo son.
- **Estado:** unida a `main` el 09/12/2026 (PR #44). Aprobada por Bryan el 08/12/2026 (DR-1 a DR-12, tal como se propusieron). Una sola entrega (DR-12).

## Objetivo

Que recepción (secretaria o administrador) deje entrar a un alumno a una clase que no es la suya cuando llega fuera de su
horario, siempre que esa clase esté en curso y tenga cupo ese día. La asistencia queda como «Autorizada fuera de
horario», con quién la autorizó, descuenta una clase del plan del mes y es la asistencia del día del alumno.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Permisos y aislamiento (1 a 3, 16, 17, 20 y 21):** matriz 2.1, academia de la sesión, alumno y clase de la academia,
  errores que no filtran datos (D-23, D-29, RNF-06).
- **Orden de validación y reglas del alumno (4):** las mismas que el marcado (RN-15, D-16): un alumno vencido, sin
  clases o inactivo no entra por la puerta de atrás.
- **Ventana en America/Lima (5 y 18):** solo mientras la clase está en curso; bordes de la clase de 19:00 a 20:00 y cambio
  de mes (D-16, D-11, RNF-12).
- **Aforo (6, 12, 13, 22 y 23):** la autorizada ocupa un lugar en esa clase ese día, en todas las operaciones de cupo y
  en los dos sentidos (RN-11, RN-30). Es la regla de CLAUDE.md.
- **Registro, descuento y «una por día» (7 a 9):** una clase menos del plan, una asistencia por día, la falta de su clase
  (RN-14, RN-16, RN-30, D-08, HU-42).
- **Idempotencia, bloqueos y concurrencia (10 a 14):** un doble clic no descuenta dos veces; «ahora» después de los
  bloqueos; sin `40P01` ni 500.
- **Auditoría (15):** RN-22, 11.4.
- **Lo existente que cambia (24 a 27):** el marcado, el registro posterior y la tarea de faltas frente a la autorizada.

Llevan _(prueba obligatoria)_, sin ser críticos: 19 (aviso de nivel), 28 (consulta del mes), 29 a 34 (web, pruebas de
componentes), 35 (contratos) y 36 (E2E). El 37 lo verifica el revisor.

## Definiciones

- **Clase autorizante o clase C:** la clase activa, de otro horario que el del alumno, en la que recepción lo deja
  entrar hoy.
- **Hoy y «ahora»:** la fecha y el instante de Lima del reloj inyectable (`RELOJ`), con `hoyEnLima` e `instanteEnLima`,
  sin depender de la zona del proceso ni de la base.
- **Ventana de la clase C hoy:** `ventanaDeLaClase(hoy, C.horaInicio, C.horaFin)`, el intervalo `[inicio, fin)` en
  Lima. La clase está **en curso** si `inicio ≤ ahora < fin`.
- **Matrícula del día:** la de `bloquearMatriculaDelDia` (009): `VIGENTE`, del mes de hoy, con `fecha_inicio ≤ hoy ≤
  fecha_fin`. Clases restantes = `clases_totales − clases_usadas`.
- **Sesiones del alumno hoy:** las de `leerSesionesDelDia` (017b y 018b): sus clases normales de hoy, sus recuperaciones
  de cierre de hoy y sus recuperaciones agendadas de hoy.
- **Asistencia autorizada (o autorizada):** una fila de `asistencias` con `tipo = 'FUERA_HORARIO'`. `clase_id` es la
  clase C y `matricula_id` es la matrícula del día del alumno, que no incluye a C (DT-7 de 009). Quien la autorizó es su
  `registrado_por` (DR-9).
- **Ocupación de la clase C el día D:** las matrículas que ocupan cupo en el mes de D (`contarMatriculasQueOcupan`:
  `VIGENTE`, o `RESERVADA` sin vencer con «ahora») + las recuperaciones agendadas `AGENDADA` de C en D (018b) + las
  autorizadas de C en D. No se descuenta a nadie que esté ausente ni a los inscritos en C autorizados en otra clase ese
  día (DR-1). D siempre es hoy, del mes en curso, así que las reservas de prioridad del mes siguiente (D-06) no entran.
- **Cupos libres de C hoy:** `max(0, aforo − ocupación de C hoy)`.
- **Nivel distinto:** el `nivel` de C es distinto del `nivel` actual del alumno.
- **Su clase normal pendiente:** la clase normal más temprana de la matrícula del día con `dia_semana` de hoy y `inicio >
  ahora`, que no está cerrada (017). Es la que el alumno ya no podrá marcar si se autoriza (DR-2).
- **Falta de su clase normal de hoy:** una fila de `inasistencias` del alumno con fecha hoy, sin cubrir
  (`asistencia_id` nula), de la matrícula del día y de una clase de esa matrícula con `dia_semana` de hoy, que no es la
  falta de una recuperación de cierre (017b) ni de una agendada (018b).

## Criterios de aceptación

### A. Permisos, entrada y aislamiento

1. **Quién autoriza.** `POST /api/asistencias/fuera-de-horario` lleva `@Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')`
   (002, ya existe: `ADMIN` y `SECRETARIA`).
   - Entrenador, alumno o apoderado: 403 `SIN_PERMISO`, sin cambiar ninguna fila. El entrenador no marca asistencia
     (DR-16 de 021).
   - Sin sesión: 401.
   - Sesión de plataforma (superadmin): no entra a la academia, como en las demás rutas de academia (D-29).
   - Primer ingreso sin cambiar la clave: la misma respuesta que en el resto de las rutas con sesión.
   - El actor se comprueba con `bloquearActorVigente` (401 antes que cualquier 404 o 409).

   _(crítico)_ (sección 2.1, RN-18, D-29)
2. **Cuerpo.** `autorizarAsistenciaSchema` es una unión estricta de dos formas:
   - `{ contenido, claseId, motivo, claveIdempotencia }`, con método `QR`;
   - `{ alumnoId, claseId, motivo, claveIdempotencia }`, con método `MANUAL`.

   Los campos son estos:
   - `contenido`: texto de hasta 200 caracteres, como en `registrarAsistenciaQrSchema`;
   - `alumnoId`: texto, como en `registrarAsistenciaManualSchema`, para que un id que no es UUID sea 404 y no 400;
   - `claseId`: UUID;
   - `motivo`: `textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 })` (DR-3);
   - `claveIdempotencia`: UUID.

   Un campo de más, uno que falta, las dos identidades a la vez o un tipo equivocado dan 400 `SOLICITUD_INVALIDA`. En ese caso
   no se toma ningún bloqueo ni se escribe nada. _(crítico)_ (RNF-06)
3. **Alumno y clase de la academia.**
   - **Por QR:** se resuelve solo con `tokenDelContenidoQr` y `(academia, qr_token)`. Un QR vacío, sin prefijo, de otra
     academia, regenerado o inventado responde el mismo 404 `QR_NO_RECONOCIDO` que el marcado (009a, criterio 3).
   - **Por `alumnoId`:** un id que no es UUID, que no existe, de otra academia o de un `CLIENTE` responde el mismo 404
     `NO_ENCONTRADO` que el marcado manual.
   - **La clase:** un `claseId` que no existe o es de otra academia responde 404 `NO_ENCONTRADO`, con el mismo cuerpo en
     los dos casos. El 404 sale de que `bloquearClasesParaCupo` no devuelve la fila.
   - **Orden:** el 404 del alumno va antes que el de la clase.
   - **Sin escrituras:** ninguno de estos casos escribe ni audita nada.

   _(crítico)_ (D-23)

### B. Autorizar

4. **Orden de validación.** Después de los bloqueos y de leer «ahora» (criterio 11), se decide en este orden. Es una
   función pura, `decidirAutorizacion` en `dominio/autorizacion.ts`. El primer caso que aplica gana:

   | Paso | Condición                                                                                          | Respuesta                                                                                       |
   | ---- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
   | a    | El alumno está `INACTIVO`                                                                           | 409 `ALUMNO_INACTIVO` (roja)                                                                    |
   | b    | Hoy ya tiene una asistencia `NORMAL` o `FUERA_HORARIO`, de cualquier clase                          | 409 `ASISTENCIA_YA_REGISTRADA` (amarilla)                                                       |
   | c    | No tiene matrícula del día y tiene un pago en verificación (`hayPagoEnVerificacion`)                | 409 `PAGO_EN_VERIFICACION` (roja)                                                               |
   | d    | No tiene matrícula del día                                                                          | 409 `MENSUALIDAD_NO_VIGENTE` (roja)                                                             |
   | e    | Clases restantes ≤ 0                                                                                | 409 `SIN_CLASES_RESTANTES` (roja)                                                               |
   | f    | Alguna de sus sesiones de hoy (normal, recuperación o agendada), cerrada o no, contiene «ahora»     | 409 `EN_SU_HORARIO`, `detalles: { sesion: { horaInicio, horaFin } }`                            |
   | g    | C no está activa, no es del día de la semana de hoy, todavía no empieza o ya terminó                | 409 `CLASE_NO_EN_CURSO`, `detalles: { motivo }` con `CLASE_INACTIVA`, `OTRO_DIA`, `NO_EMPIEZA` o `YA_TERMINO`, en ese orden |
   | h    | La ocurrencia de C hoy está cerrada (`ocurrenciaCerrada` con los cierres vigentes de hoy, 017)      | 409 `HORARIO_CERRADO`, `detalles: { cierre }` (el de `cierres/errores.ts`)                       |
   | i    | Ocupación de C hoy ≥ aforo de C                                                                     | 409 `SIN_CUPO`, `detalles: { claseIds: [C] }` (la forma de las inscripciones)                    |
   | j    | Ninguno de los anteriores                                                                           | Registra (criterio 7)                                                                           |

   Detalles de la tabla:
   - **Pasos a–e:** usan los mensajes de `MENSAJES_DE_RECHAZO` y `detalles` de `rechazoAsistenciaSchema` (`alerta`,
     `alumno`, `claseDeHoy` de la sesión que elige `elegirSesion`, `asistenciaDeHoy`, `clases`, sin `recuperables`).
     Así la pantalla los muestra como la tarjeta del escaneo.
   - **Pasos f–i:** no llevan `rechazoAsistenciaSchema`; se muestran dentro del diálogo (criterio 32).
   - **Lo que no se mira:** `CLASE_NO_INCLUIDA` (DT-14 de 009), los días y franjas del plan (DR-5) ni el nivel (criterio 19).

   _(crítico)_ (HU-38, RN-15, RN-30, D-16)
5. **Ventana y bordes en Lima.** Con la clase C de lunes de 19:00 a 20:00 y el lunes 14/12/2026, con `RELOJ` fijo y el
   proceso con `TZ=Asia/Tokyo`:
   - `2026-12-15T00:00:00.000Z` (19:00:00 de Lima): se autoriza.
   - `2026-12-14T23:59:59.999Z`: `CLASE_NO_EN_CURSO` con `NO_EMPIEZA`.
   - `2026-12-15T00:59:59.999Z`: se autoriza.
   - `2026-12-15T01:00:00.000Z` (20:00:00): `YA_TERMINO`.
   - El mismo instante con una C de martes: `OTRO_DIA`.

   Para el cambio de mes: el lunes 30/11/2026 a las 19:30 de Lima (`2026-12-01T00:30:00.000Z`), la autorizada tiene
   `fecha` 30/11, descuenta de la matrícula de noviembre y cuenta en la ocupación de noviembre. _(crítico)_ (D-16, RNF-12)
6. **Cupo del día.** Se autoriza solo si `aforo de C − ocupación de C hoy ≥ 1`, con la ocupación de las definiciones,
   contada después de `bloquearClasesParaCupo([C])` y con el «ahora» del criterio 11.

   Pruebas con aforo 3 (en la base el aforo mínimo es 20: se prueban con aforo 20 y 17 lugares ya ocupados, que equivale):
   - Con 2 matrículas de diciembre que incluyen C y 1 agendada `AGENDADA` en C hoy: `SIN_CUPO`.
   - Con la agendada cancelada: se autoriza.
   - Con 2 matrículas y 1 autorizada en C hoy: `SIN_CUPO` para otro alumno.
   - Con 2 matrículas y una autorizada en C ayer: se autoriza.
   - Con 2 matrículas y una `RESERVADA` vencida: se autoriza.
   - Con 2 matrículas y una `RESERVADA` sin vencer: `SIN_CUPO`.
   - Con un inscrito ausente: no libera su lugar (DR-1).

   _(crítico)_ (HU-38, RN-11, RN-30)
7. **Registro y descuento.** Con el paso j, en la misma transacción:
   - **`INSERT` en `asistencias`** con:
     - `tipo = 'FUERA_HORARIO'`, `clase_id = C` y `matricula_id` = la matrícula del día;
     - `fecha` = hoy y `llegada_en = registrado_en =` «ahora»;
     - `metodo` = `QR` o `MANUAL` según la forma del cuerpo;
     - `estado_llegada` contra el inicio de **C**, con la tolerancia de la academia, comparando por minuto
       (`estadoDeLlegada`, D-11). Con la tolerancia de 10, C a las 19:00, `00:10:59.999Z` es `PUNTUAL` y `00:11:00.000Z`
       es `TARDE`;
     - `registrado_por` = el actor, `registro_posterior = false` y `motivo` nulo. El motivo va a la auditoría; la
       restricción `asistencias_posterior_coherente` no lo admite en la fila.
   - **`clases_usadas + 1`** en la matrícula del día. Es una sola clase; nunca descuenta de las recuperables (018).
   - **La falta** de su clase normal de hoy se cubre (criterio 9).
   - **La auditoría** (criterio 15).

   Responde 201 con `resultadoAsistenciaSchema`:
   - `asistencia`, `alumno` (la foto se lee después de confirmar, como el marcado) y `clase` (la clase C);
   - `clases`, después del descuento;
   - `repetida: false`;
   - la clave nueva `fueraDeHorario: { autorizadoPor: { nombres, apellidos }, nivelDistinto }`;
   - sin `recuperacion`, `recuperacionAgendada` ni `recuperables`.

   _(crítico)_ (HU-38, RN-30, D-07, D-11)
8. **La autorizada es la asistencia del día.** Cuenta para «una por día» como una `NORMAL`, con el índice
   `asistencias_un_dia_key`, que ya la incluye (DR-2). Después de autorizarla:
   - el marcado del alumno ese día en su propia clase responde `ASISTENCIA_YA_REGISTRADA`;
   - una segunda autorización responde lo mismo;
   - el registro posterior de su clase de ese día también;
   - su clase normal de ese día no genera falta (criterio 27).

   Una recuperación de cierre o agendada del mismo día, a otra hora, se sigue marcando: no cuenta para «una por día»,
   por D-33. _(crítico)_ (RN-16, D-08, D-33, HU-42)
9. **Cubrir la falta de su clase normal de hoy.** Si el alumno ya tiene hoy la falta de su clase normal (la tarea la
   registró porque esa clase terminó antes), la autorización la cubre. Con `UPDATE inasistencias SET asistencia_id = la
   autorizada, cubierta_en = «ahora»`, como el registro posterior (009b, criterio 28). Así ese día deja de verse como
   falta.

   No cubre:
   - las faltas de recuperaciones de cierre ni de agendadas, que son de otra sesión (D-33);
   - las faltas de otros días.

   Si no hay falta, no hace nada. _(crítico)_ (D-08, HU-42, DR-2)
10. **Idempotencia.** La clave es por academia (`asistencias_academia_id_clave_idempotencia_key`):
    - **Repetir el mismo intento** (la clave ya registró una autorizada del mismo alumno y de la misma clase C, con
      `registro_posterior = false`): responde 200 con la misma asistencia y `repetida: true`. No descuenta, no cubre ni
      audita otra vez. `fueraDeHorario.autorizadoPor` es el `registrado_por` de esa fila, y `nivelDistinto` se calcula
      con el nivel actual del alumno.
    - **Cualquier otro uso de la clave** responde 409 `CLAVE_YA_USADA`, sin datos de la asistencia ajena. Por ejemplo:
      otro alumno, otra clase, una asistencia `NORMAL`, `RECUPERACION` o posterior.
    - **Dos peticiones a la vez con la misma clave:** la segunda espera en la matrícula, vuelve a mirar la clave y
      responde 200.
    - **Dos claves distintas para el mismo alumno:** una autorización y la otra `ASISTENCIA_YA_REGISTRADA`.

    Un choque con `asistencias_un_dia_key` o con la restricción de la clave se reintenta como en el marcado (dos veces) y
    termina en esas respuestas, nunca en 500. _(crítico)_ (CLAUDE.md «idempotentes»)
11. **Orden de bloqueos y «ahora».** Una sola transacción de la academia, en este orden, que respeta DT-8 de 018 y el
    criterio 14 de 009:
    1. `bloquearActorVigente`;
    2. `bloquearCierresCompartido` (regla de 017);
    3. el alumno con `FOR SHARE` (por token o por id);
    4. la clave;
    5. la matrícula del día con `FOR UPDATE`, con el día de un «ahora» provisional;
    6. la clave otra vez;
    7. `bloquearClasesParaCupo(tx, [claseId])`;
    8. las faltas del alumno de hoy con `FOR UPDATE` (`bloquearFaltasDelDia`);
    9. **«ahora» se lee aquí**, después de todos los bloqueos;
    10. las lecturas y la decisión del criterio 4;
    11. las escrituras.

    Reglas del orden:
    - Si el día de Lima del «ahora» definitivo no es el provisional, la matrícula bloqueada no cuenta como matrícula del
      día (paso d).
    - Ninguna escritura espera un bloqueo después de leer «ahora»: el `INSERT` toma por la llave foránea filas que ya
      están bloqueadas (alumno, matrícula, clase y usuario), como pide el criterio 37 de 009.
    - Si la espera en el paso 7 cruza el fin de la clase, la respuesta es `YA_TERMINO` y no hay fila.

    _(crítico)_ (DT-16 de 009, R1-2 de 019)
12. **Concurrencia sobre el último cupo.** Pruebas deterministas, con la espera comprobada en `pg_locks`, sin `40P01` ni
    500 y con un solo lugar libre en C hoy. Los casos son estos:
    - dos autorizaciones de alumnos distintos en C: 201 y `SIN_CUPO`;
    - una autorización y el envío de una inscripción pública que incluye C;
    - una autorización y una renovación en efectivo del mes en curso que incluye C;
    - una autorización y un cambio de horario que agrega C;
    - una autorización y el cobro tras un rechazo de una matrícula del mes que incluye C;
    - una autorización y un `PATCH` que baja el aforo de C sin confirmar.

    En cada caso uno gana y el otro responde su código de cupo; la ocupación de C hoy nunca pasa del aforo.
    _(crítico)_ (RN-11, regla «Cupo de una clase»)
13. **Concurrencia del mismo alumno.** Pruebas deterministas, sin `40P01` ni 500:
    - **Autorización y marcado en su clase:** su clase empieza justo al terminar C, y la espera cruza el inicio. Queda
      una sola asistencia del día y la otra petición responde `ASISTENCIA_YA_REGISTRADA`.
    - **Autorización y registro posterior de su clase del día:** lo mismo.
    - **Autorización y tarea de faltas sobre su clase terminada hoy:** si gana la tarea, la falta queda cubierta; si
      gana la autorización, la tarea no crea la falta.
    - **Autorización en C y autorización en otra clase D:** una sola autorizada.

    _(crítico)_ (RN-16, D-08)
14. **No toca más filas que las suyas.** Además de la autorizada, solo cambian:
    - `clases_usadas` de la matrícula del día;
    - la falta del criterio 9;
    - la fila de auditoría.

    No cambian las matrículas de otros alumnos, `matricula_clases`, `clases`, las agendadas ni las recuperables.
    _(crítico)_

### C. Auditoría, aislamiento y fechas

15. **Auditoría.** Toda autorización nueva escribe en la misma transacción `auditoria.registrarEnAcademia` con estos
    datos:
    - `actorTipo: 'USUARIO'`, `actorId` = el actor e `ip`;
    - `accion: 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA'`;
    - `entidad: 'asistencia'` y `entidadId` = la autorizada;
    - `datosDespues: { alumnoId, claseId, fecha, horaLlegada, estadoLlegada, metodo, nivelDistinto, motivo,
      faltasCubiertas }`, donde `faltasCubiertas` son los ids de las faltas cubiertas (vacío si ninguna).

    No auditan:
    - la repetición (200);
    - los 4xx;
    - la consulta del criterio 20.

    Si la transacción se deshace, no queda auditoría. _(crítico)_ (RN-22, 11.4, R13)
16. **Aislamiento.** Todo corre en la transacción de la academia de la sesión, con RLS forzada. Pruebas «como app» (se
    ejecutan siempre):
    - un QR, un `alumnoId` o un `claseId` de la academia B pedidos con una sesión de A responden 404 y no escriben en
      ninguna de las dos;
    - las autorizadas de B no cuentan en la ocupación de las clases de A, ni las de A en las de B;
    - la consulta del mes de un alumno de A no muestra filas de B.

    Las pruebas «como propietario» se saltan cuando `esSuperusuario()` es verdadero (regla A3 de 019). _(crítico)_
    (D-23)
17. **Los errores no filtran datos.** Los 404 tienen el mismo cuerpo exista o no la fila en otra academia, y ninguno
    repite el contenido recibido. Tampoco filtran datos estos errores:
    - `SIN_CUPO` no dice quiénes ocupan la clase;
    - `EN_SU_HORARIO` muestra solo la hora de la sesión del propio alumno;
    - `CLAVE_YA_USADA` no muestra la asistencia ajena;
    - ningún error ni respuesta lleva el DNI, la ficha médica ni el apoderado.

    _(crítico)_ (RNF-06, Ley 29733)
18. **Sin depender de la zona del servidor.** Los criterios 5, 6, 8 y 9 dan lo mismo con el proceso en `TZ=Asia/Tokyo`,
    `TZ=UTC` y `TZ=America/Lima`, y con la sesión de la base en otra zona. _(crítico)_ (RNF-12)
19. **Aviso de nivel, sin bloqueo.** Una C de otro nivel se autoriza igual; `fueraDeHorario.nivelDistinto` es `true` y la
    auditoría lo guarda. Con el mismo nivel, `false`. _(prueba obligatoria)_ (HU-38, DR-6)

### D. Clases en curso para autorizar

20. **Consulta.** `GET /api/asistencias/fuera-de-horario/clases?alumnoId=` lleva
    `@Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')`.
    - **Entrada:** la consulta es estricta: un parámetro de más o sin `alumnoId` da 400. Un alumno que no es UUID, que
      no existe, de otra academia o `CLIENTE` da el 404 `NO_ENCONTRADO` del marcado manual.
    - **Respuesta (`clasesParaAutorizarSchema`):**

      ```
      { hoy,
        alumno: { nivel },
        claseNormalPendiente: { horaInicio, horaFin } | null,
        clases: [ { id, nivel, horaInicio, horaFin, entrenador: { nombres, apellidos },
                    cuposLibres, nivelDistinto } ] }
      ```

    - **Las clases que lista:** las activas de la academia con `dia_semana` de hoy que están en curso y no están
      cerradas, menos las de la matrícula del día del alumno. Van ordenadas por `horaInicio` y por nivel de menor a mayor (Básico, Intermedio, Avanzado; aprobado por Bryan el 08/12/2026, A4); el desempate por `id` es defensivo, porque la base no admite dos clases activas del mismo nivel y bloque. Las que no
      tienen cupo salen con `cuposLibres: 0`.
    - **Cómo responde:** una transacción `RepeatableRead`, sin bloqueos, sin escribir ni auditar, con
      `Cache-Control: no-store`. `HEAD` y los métodos no listados se comportan como las demás rutas de
      `/api/asistencias`.
    - **Es solo una guía:** la decisión es del `POST` (criterio 4).

    _(crítico)_ (sección 2.1, D-23)
21. **Aislamiento de la consulta.** Con una sesión de A:
    - no aparecen clases, entrenadores ni ocupación de B;
    - un `alumnoId` de B da 404;
    - el entrenador, el alumno y el apoderado reciben 403.

    _(crítico)_ (D-23, RN-18)

### E. La ocupación en los demás flujos

22. **La autorizada cuenta para el aforo, en los dos sentidos.** `contarOcupacion` y `contarInscritos` suman, en el «día
    con más» de cada mes desde hoy, las agendadas **y** las autorizadas de ese día. Hoy suman solo las agendadas (018b,
    DT-7). Así lo usan, sin otro cambio, los flujos que enumera el criterio 21 de 018:
    - la oferta y el envío de la inscripción pública;
    - el cobro tras un rechazo;
    - la oferta y el registro de la renovación;
    - la lectura y el cambio de horario;
    - la grilla de ocupación;
    - el aforo menor que los inscritos;
    - la desactivación con inscritos.

    Pruebas con aforo 3 (en la base el aforo mínimo es 20: se prueban con aforo 20 y 17 lugares ya ocupados, que equivale):
    - con 2 matrículas de diciembre en C y una autorizada hoy en C, una inscripción de diciembre en C responde su código
      de cupo;
    - mañana, con la autorizada de ayer, entra.

    Las autorizadas de días pasados no cuentan. _(crítico)_ (RN-11, regla de 018 «Ocupación de una clase»)
23. **La agenda no cambia.** Una agendada solo se pide para una clase que no empezó (DR-6 de 018), y una autorizada solo
    existe desde que la clase empezó. Por eso la agenda no necesita contar las autorizadas, y la 020 no la toca. Prueba:
    con C llena hoy por una autorizada, la oferta de recuperación de C para un día siguiente no cambia. _(crítico)_ (DT-6)

### F. Lo existente frente a la autorizada

24. **La clave del marcado no sirve para otra cosa.** En `MarcadoService.repetir`, una clave que ya registró una
    `FUERA_HORARIO` responde 409 `CLAVE_YA_USADA` en `/qr`, `/manual` y `/posterior`, aunque sea del mismo alumno. Hoy
    respondería 200 con la autorizada. Lo inverso lo cubre el criterio 10. _(crítico)_ (criterio 13 de 009)
25. **Marcado después de la autorizada.** Con una autorizada hoy, el escaneo del alumno en su clase responde
    `ASISTENCIA_YA_REGISTRADA` con `asistenciaDeHoy` de la autorizada (hora, estado y método). Ese es el comportamiento
    actual de `asistenciaDeLaSesionElegida`, y debe seguir así. _(crítico)_ (RN-16)
26. **Registro posterior después de la autorizada.** El registro posterior de su clase normal de ese día responde
    `ASISTENCIA_YA_REGISTRADA`, y el de una recuperación de ese día sigue su regla (D-33). _(crítico)_ (D-16)
27. **Tarea de faltas.** Su consulta `candidatos` no cambia:
    - con una autorizada ese día, la clase normal del alumno no genera falta;
    - con P-1, tampoco la de una recuperación o agendada que empieza a la misma hora que C;
    - una recuperación o agendada a otra hora sí genera su falta si no asistió.

    _(crítico)_ (D-08, HU-42, D-33)
28. **Consulta del mes.** En `leerDelMes` (009b), una fila `FUERA_HORARIO` sale con la clave nueva `fueraDeHorario:
    true` en `registroDeAsistenciaSchema`; las demás no la llevan. Se ve igual en tres lugares:
    - la ficha de recepción (`GET /api/alumnos/{id}/asistencias`);
    - el panel del alumno y del apoderado;
    - la vista del entrenador, filtrada por sus clases (012, sin cambios).

    Sin quién la autorizó ni el motivo (regla de 009: «sin motivo ni quién la registró»). Si cubrió una falta,
    `faltaCubierta: true`. _(prueba obligatoria)_ (HU-38, D-14)

### G. Web

29. **Botón «Autorizar».** En `/panel/asistencia`, debajo de la tarjeta amarilla de `FUERA_DE_HORARIO` (escaneo o
    búsqueda manual), aparece un botón primario «Autorizar».
    - **Cuándo se ve:** solo si `puede(rol, 'AUTORIZAR_ASISTENCIA_OTRO_HORARIO')`. No aparece con ningún otro código ni
      con el resultado verde.
    - **Al pulsarlo:** abre el diálogo. La consulta del criterio 20 se pide al abrirlo, nunca antes.
    - **Su identidad:** el diálogo usa la del intento que produjo la tarjeta, el `contenido` del QR o el `alumnoId` de
      la búsqueda manual. _(prueba obligatoria)_
30. **Diálogo.** Un `Modal` con título «Autorizar asistencia fuera de horario». Contiene:
    - **Encabezado:** el nombre y el nivel del alumno, «{nombres} {apellidos} · Nivel {nivel}».
    - **Mientras carga:** `Cargando`.
    - **Si la consulta falla:** `Alerta` «No se pudieron cargar las clases en curso.» y un botón «Reintentar».
    - **Sin clases:** «No hay clases en curso en este momento.» y solo el botón «Cerrar».
    - **La lista:** un grupo de opciones con la leyenda «Clases en curso», una por clase:
      - el texto es «{horaInicio} a {horaFin} · Nivel {nivel} · {nombres} {apellidos}»;
      - los cupos se muestran como «{n} cupos libres», «1 cupo libre» o, deshabilitada, una `Insignia` gris «Sin cupo»;
      - una clase de otro nivel lleva una `Insignia` ámbar «Otro nivel».
    - **Motivo:** `CampoAreaTexto` con la etiqueta «Motivo» y la ayuda «De 3 a 200 caracteres. Queda en la auditoría.».
    - **Botones:** «Autorizar y registrar» (primario) y «Cancelar» (secundario). Mientras envía, el primario dice
      «Registrando…» y está deshabilitado.
    - **Validación local:** sin clase elegida, «Elige una clase.»; con el motivo corto o vacío, «Escribe el motivo (de 3
      a 200 caracteres).».

    _(prueba obligatoria)_
31. **Avisos del diálogo.** Son `Aviso`, no bloquean:
    - Con una clase de otro nivel elegida: «Esta clase es de nivel {nivel de la clase} y el alumno es de nivel {nivel
      del alumno}. Se recomienda que asista a una clase de su mismo nivel.» (DR-6).
    - Con `claseNormalPendiente`: «Hoy tiene su clase de {horaInicio} a {horaFin}. Si se autoriza esta asistencia, ya no
      podrá marcar esa clase: se registra una asistencia por día.» (DR-2).

    _(prueba obligatoria)_
32. **Envío y errores.** Respuestas al envío:
    - **Clave:** el diálogo genera una clave nueva al abrirse y después de cualquier respuesta 4xx. Un reintento tras un
      error de red usa la misma clave.
    - **201 o 200:** el diálogo se cierra y la zona de resultado muestra la tarjeta verde del criterio 33.
    - **`SIN_CUPO`:** «La clase ya no tiene cupo. Elige otra.», y la lista se vuelve a pedir.
    - **`CLASE_NO_EN_CURSO`:** «Esa clase ya no está en curso. Elige otra.», y la lista se vuelve a pedir.
    - **`HORARIO_CERRADO`:** «La piscina está cerrada en ese horario.».
    - **`EN_SU_HORARIO`:** «El alumno está en el horario de su clase: márcalo con el escaneo normal.».
    - **`CLAVE_YA_USADA`:** «Este intento ya se usó. Vuelve a abrir la autorización.».
    - **403:** «No tienes permiso para autorizar asistencias fuera de horario.».
    - **Uno de los códigos del paso a–e:** el diálogo se cierra y la zona de resultado muestra esa tarjeta (amarilla o
      roja), como el escaneo.
    - **Otro error:** «No se pudo autorizar. Inténtalo de nuevo.».

    Los mensajes de error del diálogo van en `Alerta`. _(prueba obligatoria)_
33. **Resultado verde.** La tarjeta «Asistencia registrada» de siempre muestra la línea de la clase C («Clase de {día} de
    {horaInicio} a {horaFin}»), y debajo `MarcaFueraDeHorario`, que tiene:
    - una `Insignia` ámbar «Autorizada fuera de horario»;
    - el texto «Autorizada por {nombres} {apellidos}.»;
    - si `nivelDistinto`, «Clase de otro nivel.».

    Puntual o tarde, la hora y «Le quedan X de Y» no cambian. Con `repetida`, el texto de siempre. _(prueba
    obligatoria)_
34. **Lista de asistencia.** `ListaDeAsistencia` (ficha, panel del alumno y vista del entrenador) muestra, en las filas
    con `fueraDeHorario`, una `Insignia` ámbar «Autorizada fuera de horario» antes de la insignia del estado.
    _(prueba obligatoria)_

### H. Contratos, pruebas de extremo a extremo y documentación

35. **Contratos.** En `packages/contratos/src/asistencia-fuera-de-horario.ts` (nuevo), exportado desde el índice, y todos
    estrictos:
    - `autorizarAsistenciaSchema`;
    - `clasesParaAutorizarSchema`;
    - `CODIGOS_AUTORIZACION` (`EN_SU_HORARIO`, `CLASE_NO_EN_CURSO`);
    - `MOTIVOS_CLASE_NO_EN_CURSO`.

    En `asistencia.ts`, dos claves nuevas: `fueraDeHorario?` en `resultadoAsistenciaSchema` (con `autorizadoPor` y
    `nivelDistinto`) y `fueraDeHorario?: true` en `registroDeAsistenciaSchema`. `CODIGOS_RECHAZO_ASISTENCIA` no cambia.
    _(prueba obligatoria)_
36. **E2E (no protegida).** Una autorizada sembrada por SQL en un día pasado del mes muestra «Autorizada fuera de
    horario» en la ficha del alumno (secretaria) y en «Mi asistencia» del panel del alumno. El flujo en vivo no va en E2E,
    porque el reloj de la API no se fija (DT-9). _(prueba obligatoria)_
37. **Convenciones y documentación.**
    - **Lo que comprueba el revisor en lo nuevo de la web:**
      - usa `frontend/src/componentes/` y los tokens de `estilos.css`;
      - no tiene clases `sky-*` ni `slate-*`, ni `focus-visible:outline-2` o `text-white` sueltos;
      - no usa shadcn ni animaciones nuevas;
      - los archivos existentes solo reciben el cambio de la sección «Archivos existentes del frontend que toca la 020».
    - **Lo que actualiza el documentador en `docs/arquitectura.md`:** «Cupo de una clase» (la ocupación suma las
      autorizadas), el módulo de asistencia (la ruta nueva y la acción de auditoría) y el orden de bloqueos (sin cambios).

## Casos límite

- **El alumno llega a su propia clase:** no aparece la alerta amarilla; se marca normal. Por la API, `EN_SU_HORARIO`.
- **Su clase está cerrada a esa hora (017):** el escaneo da `CLASE_CERRADA`, no `FUERA_DE_HORARIO`, así que no hay botón.
  Por la API, `EN_SU_HORARIO` (paso f), porque la sesión cerrada sigue siendo suya.
- **Su clase terminó hoy y faltó:** se autoriza y la falta queda cubierta (criterio 9). Si la tarea todavía no corrió, ya
  no la crea.
- **Su clase es más tarde hoy:** se autoriza con el aviso del criterio 31 y después no podrá marcar esa clase.
- **Ya tuvo hoy una recuperación de cierre o agendada a otra hora:** no impide autorizar, por D-33.
- **Solo tiene una agendada hoy y no tiene matrícula del día:** `MENSUALIDAD_NO_VIGENTE`. La autorizada descuenta del
  plan y no de las recuperables.
- **Pago de la renovación en verificación:** `PAGO_EN_VERIFICACION`, como en el escaneo.
- **Clase que empieza en el mismo minuto en que termina la suya:** a las 19:00:00 la suya ya terminó. Si C empieza a las
  19:00, se autoriza en C.
- **Dos clases en curso a la vez:** recepción elige una; el aviso de nivel se muestra para la elegida.
- **El administrador baja el aforo de C por debajo de la ocupación con confirmación (DR-5 de 004):** la autorizada no se
  anula; la siguiente autorización en C responde `SIN_CUPO`.
- **Se desactiva C mientras está en curso:** con una autorizada hoy, la desactivación la ve como inscrita (criterio 22).
  Si C se desactivó antes, la autorización responde `CLASE_INACTIVA`.
- **Se regenera el QR del alumno con el diálogo abierto:** el `POST` con el contenido viejo responde `QR_NO_RECONOCIDO`.
- **Cambio de nivel del alumno entre la consulta y el envío:** `nivelDistinto` se calcula al registrar.
- **Medianoche:** ninguna clase llega a medianoche (las clases empiezan entre 08:00 y 19:00). Si el «ahora» definitivo
  cae en otro día, aplica el paso d (criterio 11).

## Reglas de negocio aplicables

- **RN-30, HU-38, Q9:** solo con autorización de la secretaria (o del administrador, matriz 2.1) y con cupo. Se descuenta
  del plan del mes.
- **RN-11:** nunca más inscritos que el aforo. La autorizada ocupa un lugar en C ese día.
- **RN-14:** la falta no descuenta. **RN-15:** sin mensualidad vigente o sin clases, no entra.
- **RN-16:** una asistencia por día; la autorizada es la del día.
- **D-07:** `tipo` `FUERA_HORARIO` y quién la autorizó (aquí, `registrado_por`, DR-9).
- **D-08, HU-42 y 4.7:** no hay falta si asistió ese día en otro horario autorizado.
- **D-11:** puntual hasta la tolerancia, comparando por minuto. **D-16:** solo mientras dura la clase.
- **D-33:** la recuperación no cuenta para «una por día».
- **RN-22 y 11.4:** motivo obligatorio y auditoría de las excepciones. El R13 la leerá después (fase 3).

## Contrato

- **Endpoints:**

  | Método y ruta                                            | Permiso                               | Entrada                          | Salida                                                        |
  | -------------------------------------------------------- | ------------------------------------- | -------------------------------- | ------------------------------------------------------------- |
  | `GET /api/asistencias/fuera-de-horario/clases?alumnoId=` | `AUTORIZAR_ASISTENCIA_OTRO_HORARIO`   | consulta estricta                | 200 `clasesParaAutorizarSchema`, `no-store`                   |
  | `POST /api/asistencias/fuera-de-horario`                 | `AUTORIZAR_ASISTENCIA_OTRO_HORARIO`   | `autorizarAsistenciaSchema`      | 201 (o 200 con `repetida`) `resultadoAsistenciaSchema`        |

- **Errores del `POST`** (además de 400, 401 y 403):
  - 404: `QR_NO_RECONOCIDO` y `NO_ENCONTRADO`;
  - 409 con `rechazoAsistenciaSchema`: `ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA`, `PAGO_EN_VERIFICACION`,
    `MENSUALIDAD_NO_VIGENTE` y `SIN_CLASES_RESTANTES`;
  - 409 con sus propios `detalles`: `EN_SU_HORARIO`, `CLASE_NO_EN_CURSO`, `HORARIO_CERRADO`, `SIN_CUPO` y
    `CLAVE_YA_USADA`.

  Los mensajes son estos:
  - `EN_SU_HORARIO`: «El alumno está en el horario de su clase.»;
  - `CLASE_NO_EN_CURSO`: «La clase no está en curso.»;
  - `SIN_CUPO`: «La clase no tiene cupo.»;
  - los demás, los que ya existen.
- **Eventos:** ninguno, porque no hay correo, archivo ni PDF. La foto del alumno se firma después de confirmar.
- **Auditoría:** `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA` (criterio 15).
- **Permisos:** solo `ADMIN` y `SECRETARIA` (matriz 2.1, sin cambios).

## Cambios al modelo de datos

- Ninguno: sin tablas, columnas, enums, índices, funciones ni migraciones.
- Lo que la 020 usa ya existe:
  - el valor `FUERA_HORARIO` de `tipo_asistencia` (009, DT-6);
  - `asistencias_un_dia_key`, que ya lo incluye en «una por día»;
  - el índice `(academia_id, fecha)`;
  - el privilegio de `INSERT` de `aquagestion_app` sobre `asistencias` y el `UPDATE (asistencia_id, cubierta_en)` sobre
    `inasistencias`.
- La coherencia de una `FUERA_HORARIO` (clase en curso, que no sea de su matrícula, con cupo) la exige la API y no la
  base (DT-2).

## Archivos existentes del frontend que toca la 020

Cada cambio es el mínimo. No se reordena, no se renombra y no se cambia el estilo de nada existente (021c es dueña de
`/panel/asistencia`).

- **`frontend/src/modulos/asistencia/PaginaAsistencia.tsx`:**
  - guarda junto a la respuesta la identidad del intento que la produjo (`{ tipo: 'QR', contenido }` o
    `{ tipo: 'MANUAL', alumnoId }`);
  - debajo de `<ResultadoAsistencia …/>`, renderiza `<AutorizacionFueraDeHorario respuesta identidad alRegistrar />`;
  - `alRegistrar(resultado)` pone la respuesta `REGISTRADA` con la hora local, como hace el marcado.
- **`frontend/src/modulos/asistencia/ResultadoAsistencia.tsx`:** en la rama `REGISTRADA`, una línea después de la línea
  de la clase: `{resultado.fueraDeHorario ? <MarcaFueraDeHorario … /> : null}`.
- **`frontend/src/modulos/asistencia/ListaDeAsistencia.tsx`:** una línea junto a la insignia «Recuperación»:
  `{registro.tipo === 'ASISTENCIA' && registro.fueraDeHorario ? <Insignia color="ambar">Autorizada fuera de
  horario</Insignia> : null}`. La `key` no cambia: una `NORMAL` y una `FUERA_HORARIO` del mismo día no pueden coexistir.
- **`frontend/src/modulos/asistencia/api.ts`:** exportar `comoRechazo` (hoy es interna) para reutilizarla en el diálogo.
- **`frontend/src/modulos/asistencia/Asistencia.test.tsx`** (no protegida): solo si una prueba existente se rompe por el
  botón nuevo; se ajusta lo mínimo y se dice en el commit.

Archivos nuevos, en `frontend/src/modulos/asistencia/fuera-de-horario/`: `AutorizacionFueraDeHorario.tsx`,
`DialogoAutorizar.tsx`, `MarcaFueraDeHorario.tsx`, `api.ts`, `hooks.ts`, `mensajes.ts` y
`FueraDeHorario.test.tsx`.

Lo que no cambia: no hay ruta ni opción de menú nuevas, así que `panel/opciones.ts`, las pruebas de `MarcoPanel` y
`Planes`, `e2e/capturas/pantallas.ts` y `diseno.spec.ts` quedan como están.

## Fuera de alcance

- **Autorizar por adelantado** (programar la asistencia en otra clase para más tarde u otro día) (DR-4).
- **Registro posterior de una autorizada olvidada** (DR-8).
- **Anular o deshacer una autorizada:** como toda asistencia, no se borra (009).
- **Que el entrenador de C vea a los alumnos autorizados en su clase** o pueda abrir su ficha (DR-7).
- **El reporte R13** (fase 3). Lee la auditoría de esta historia.
- **Límite de autorizaciones por alumno o por mes** (DR-11).
- **Mostrar en la ficha quién autorizó y el motivo:** quedan en la auditoría (DR-10).
- **El rediseño de `/panel/asistencia`** (021c).

## Impacto en especificaciones anteriores

- **009 (asistencia):**
  - `repetir` trata la clave de una `FUERA_HORARIO` como `CLAVE_YA_USADA` (criterio 24);
  - `registroDeAsistenciaSchema` suma `fueraDeHorario?` (criterio 28);
  - el comentario del servicio «la asistencia no mueve cupo» sigue siendo cierto para el marcado; la autorización sí
    bloquea la clase C con `bloquearClasesParaCupo`.
- **004, 005, 010a, 010c y 010d (cupo):** `contarOcupacion` y `contarInscritos` suman las autorizadas del día
  (criterio 22). Las firmas no cambian.
- **011 y 012 (paneles):** la etiqueta «Autorizada fuera de horario» en `ListaDeAsistencia`. La lista de «sus alumnos»
  del entrenador no cambia.
- **017:** se aplica la regla de tomar `bloquearCierresCompartido` justo después de `bloquearActorVigente`.
- **018:** se responden sus reglas para la 020:
  - la ocupación cuenta con la regla por día;
  - usa `FUERA_HORARIO`;
  - no hay sesiones programadas: la autorizada se registra en el momento y en una clase en curso no cerrada, así que la
    regla de cancelación de su criterio 35 no aplica (DR-4).
- **Pruebas protegidas:** no hace falta ningún A-n. Comprobado al especificar:
  - ninguna prueba protegida fija resultados de `contarOcupacion` con filas `FUERA_HORARIO`;
  - las filas `FUERA_HORARIO` de `tabla-checks-unicos`, `ronda1-una-por-dia-base` y `modelo-asistencia-filas` siguen
    valiendo, porque no hay trigger ni CHECK nuevo;
  - `tabla-modelo` no cambia, porque no hay llave foránea nueva;
  - los inventarios de escrituras de 011 y 012 recorren la ruta nueva solos, y el entrenador y el alumno reciben 4xx.

  Si `test-writer` encuentra una prueba protegida que fije las claves exactas de `resultadoAsistenciaSchema` o
  `registroDeAsistenciaSchema` en una respuesta con una `FUERA_HORARIO`, lo avisa como A1 antes de tocarla.

## Riesgos aceptados

- **Una clase llena hasta el fin del día.** Una autorizada de hoy cuenta para el día entero, aunque la clase ya terminó,
  igual que una agendada (018b). Hasta medianoche bloquea una inscripción del mes en C si era el último lugar, y la
  desactivación de C. Se acepta por simple y conservador.
- **Un ausente no libera su lugar (DR-1).** Un inscrito que no viene no libera su lugar, así que se puede rechazar una
  autorización aunque haya espacio físico. Es conservador, como pide RN-11.
- **La base no impide una `FUERA_HORARIO` incoherente (DT-2).** Solo la API la escribe; las pruebas protegidas existentes
  insertan esas filas a mano.
- **Quién autorizó es `registrado_por` (DR-9).** Si un día la autorización y el registro fueran actos distintos, haría
  falta una columna.
- **Con P-1, la autorizada evita la falta de otra sesión a la misma hora.** Puede evitar la falta de una recuperación o
  agendada que empieza a la misma hora que C, aunque el alumno no fue (criterio 27). Es lo que ya hace la tarea de
  faltas.

## Decisiones

Las técnicas están en `plan.md` (DT-1 a DT-12).

## Decisiones de Bryan (aprobadas el 08/12/2026)

Bryan aprobó las doce propuestas tal como están el 08/12/2026.

- **DR-1. ¿Un inscrito que no vino ese día, o que fue autorizado en otra clase, libera su lugar?** Fuente: RN-11 y RN-30
  dicen «si hay cupo» sin definir cupo del día. **Propuesta:** no. La ocupación es la de las definiciones (matrículas +
  agendadas + autorizadas), sin restar ausentes; es conservadora y no depende de quién ya llegó. **Alternativa:** contar
  solo a los presentes, con lo que la clase podría pasar del aforo si los ausentes llegan tarde.
- **DR-2. ¿La autorizada es la asistencia del día?** Fuente: RN-16 (una por día), HU-42 y 4.7 («no hay falta si asistió
  en otro horario autorizado»); no dicen qué pasa con su clase de más tarde ni con una falta ya registrada. **Propuesta:**
  sí, es la asistencia del día. Después ya no puede marcar su clase de ese día; el diálogo lo avisa. Si su clase ya
  terminó y tiene la falta, la autorización la cubre. **Alternativa:** que no cuente para «una por día» (podría asistir a
  dos clases y descontar dos).
- **DR-3. ¿El motivo es obligatorio?** Fuente: 11.4 pide «motivo obligatorio, auditoría y reporte de excepciones» para
  las excepciones, y R13 incluye las asistencias fuera de horario; HU-38 no menciona el motivo. **Propuesta:** sí, de 3 a
  200 caracteres, guardado en la auditoría. **Alternativa:** opcional, que es un paso menos en recepción.
- **DR-4. ¿Se autoriza solo en el momento o también por adelantado?** Fuente: HU-38 habla del escaneo («al escanear el
  QR fuera del horario…»). **Propuesta:** solo en el momento, en una clase en curso. Así no hay sesiones programadas, y
  la regla de cierres de la 018 (cancelar lo programado) no aplica. **Alternativa:** programarla, lo que es otra agenda
  con reglas de cierres y faltas propias.
- **DR-5. ¿En qué clases se puede autorizar?** Fuente: HU-38 solo pide cupo y recomienda el nivel. **Propuesta:** en
  cualquier clase activa en curso hoy que no sea de su matrícula, sin las reglas de días y franjas del plan (como DR-6
  de 018). **Alternativa:** solo en los días y franjas de su plan.
- **DR-6. ¿El aviso de otro nivel pide una confirmación extra?** Fuente: HU-38, «el sistema avisa». **Propuesta:** no.
  Es un aviso visible en el diálogo y queda `nivelDistinto` en la auditoría. **Alternativa:** una casilla «Entiendo que
  es de otro nivel».
- **DR-7. ¿El entrenador de la clase C ve al alumno autorizado?** Fuente: ninguna; 012 fija «sus alumnos». **Propuesta:**
  no cambia nada. El entrenador ve la autorizada solo si C es suya y el alumno ya es «suyo». **Alternativa:** como DR-12
  de 018, una lista en «Mi horario» con el nombre de quien entra autorizado hoy, sin acceso a su ficha.
- **DR-8. ¿Registro posterior de una autorizada que se olvidó?** Fuente: D-16 solo para la clase propia. **Propuesta:**
  fuera de alcance. Si hace falta, sería una historia aparte con el administrador.
- **DR-9. ¿«Quién autorizó» puede ser `registrado_por`?** Fuente: D-07 nombra una columna `autorizado_por`.
  **Propuesta:** sí. Autorizar y registrar son el mismo acto del mismo usuario, así que la columna repetiría
  `registrado_por`. Agregarla cambiaría la lista exacta de llaves foráneas de una prueba protegida de 009 (un A1).
  **Alternativa:** la columna `autorizado_por` con su llave foránea y el A1.
- **DR-10. ¿Dónde se ve que fue autorizada?** **Propuesta:** la etiqueta «Autorizada fuera de horario» en la ficha de
  recepción, en el panel del alumno y del apoderado y en la vista del entrenador (si la clase es suya). Quién autorizó se
  ve en el resultado del escaneo; el motivo y quién autorizó quedan en la auditoría (para el R13), no en la ficha.
  **Alternativa:** mostrar quién autorizó en la ficha de recepción.
- **DR-11. ¿Hay un límite de autorizaciones por alumno o por mes?** Fuente: ninguna. **Propuesta:** no, porque el plan
  ya limita las clases del mes. **Alternativa:** un tope configurable.
- **DR-12. ¿Una o dos entregas?** **Propuesta:** una sola. La spec tiene unas 500 líneas, dentro del tope de D-31, y la
  parte de cupo es un cambio acotado a `ocupacion.ts`. **Alternativa:** 020a (backend y cupo) y 020b (web).

## Cambios de la 045a (impacto)

- **DR-2 y criterios 4 b, 8, 13, 25, 26 y 31:** una asistencia de hoy a otra hora ya no impide marcar ni autorizar otra clase; a la misma hora, sí. La autorización suma una clase y no quita la de su horario (045a, criterio 18; DT-9). Ver la [045](../045-clases-extra/spec.md).
