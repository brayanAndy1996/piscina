# 043 · Pagos pendientes y bloqueo de la cuenta

- **Historias y requerimientos:** HU-05, HU-06, HU-11 a HU-15; RN-02, RN-11, RN-14 a RN-16, RN-22, RN-28, RN-29; RNF-03 a RNF-06, RNF-12;
  secciones 2.1, 4.2, 4.5 y 8.8; D-08, D-14, D-16, D-23, D-29, D-31, D-37 y **D-43, puntos 19 y 20, y P9**.
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43). Va después de la [039](../039-cobro/spec.md) completa (criterio 46:
  «pagado hasta» y «próximo inicio») y responde su pregunta F2 ([`rondas.md`](../039-cobro/rondas.md)).
- **Ruta crítica:** sí. Autenticación y acceso, asistencia, aforo, pagos, permisos y aislamiento entre academias.
- **Estado:** aprobada por Bryan el 26/12/2026, con las propuestas de P-1 a P-6 (anotadas en D-43). Los criterios que salen de cada
  una llevan su marca (P-n).

## Objetivo

Quien no renueva ve en su perfil un aviso, luego una cuenta regresiva y, a los 15 días, la cuenta bloqueada con el mensaje para pagar. Después de
pagar, la secretaria la reactiva. Además, la secretaria puede dejar que un alumno asista sin haber pagado, con un tope: la asistencia se cuenta,
queda un pendiente para avisar a los padres y se descuenta del mes si después lo paga.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **043a · Avisos, bloqueo y reactivación** | Cálculo de la deuda, avisos en el perfil, bloqueo, «Reactivar cuenta», y las listas «Por empezar» y «Por reactivar» (punto 20) | 1 a 21 | Sí |
| **043b · Asistencia sin pago** | Permiso con tope, escáner, cupo, pendientes de avisar y descuento al pagar (punto 19 y P9) | 22 a 39 | Sí |

Cada una con su PR y hasta 3 rondas, en ese orden. Entre las dos el sistema queda coherente: todavía nadie tiene permiso y el escáner sigue como
hoy. Se parte porque la primera toca la sesión y la segunda, el marcado y el cupo.

## Clasificación de ruta crítica

- **Cálculo y bloqueo (1 a 10):** un día de más o de menos deja fuera a quien pagó, o dentro a quien no.
- **Pago y reactivación (11 a 14), aislamiento y permisos (16, 17):** quién abre una cuenta y con qué prueba.
- **Asistencia sin pago (22 a 36):** es la única excepción a RN-15; toca el descuento de clases y el cupo.

Los demás llevan _(prueba obligatoria)_ o los verifica el revisor.

## Definiciones

Se reutilizan «ahora», hoy y M (mes en curso de Lima), matrícula que ocupa, cupo y extras (010, 038), `coberturaPagada`, `pagadoHasta` y
`proximoInicio` (039). A y B son academias; AD, un administrador; S, una secretaria; Ana, una alumna de A con cuenta.

- **Mes pagado:** con matrícula `VIGENTE` o `FINALIZADA`. Un mes en verificación, rechazado o liberado no lo es.
- **Último día cubierto (L):** el último día del último mes pagado del alumno, también si es futuro. Si no tiene ningún mes pagado porque se le
  liberaron todos, el día de Lima de la última liberación. Si no hay nada de eso, no hay L.
- **Días de deuda:** hoy − L. Con enero pagado, el 01/02 es el día 1 y el 16/02, el día 16. Con 0 o menos, no debe.
- **Pago en revisión:** un pago `PENDIENTE_VERIFICACION` de una mensualidad del alumno, de cualquier mes. El de una clase particular no cuenta.
- **Bloqueo guardado:** la fila abierta de `bloqueos_cuenta` (criterio 13). Mantiene bloqueada una cuenta que ya pagó y nadie reactivó.
- **Permiso (043b):** cuántas clases puede asistir un alumno sin pagar en un mes. **Vigente** si es de M, no se retiró, le quedan clases y el alumno
  no tiene M pagado.
- **Asistencia sin pago (043b):** la que se marca con un permiso vigente. Tipo `SIN_PAGO`, sin matrícula.

## Criterios de aceptación

### 043a · Cálculo

1. **[a] Estados.** La función pura `estadoDeLaCuenta` da el primer estado que corresponda, en este orden:

   | # | Situación | Estado | Mensaje |
   | --- | --- | --- | --- |
   | 1 | Tiene un bloqueo guardado | `BLOQUEADA` | Pantalla de cuenta bloqueada |
   | 2 | No hay L, no debe, o el alumno es `INACTIVO` | `SIN_AVISO` | Ninguno |
   | 3 | Pago en revisión (P-3) | `EN_REVISION` | «Estamos revisando tu pago.» |
   | 4 | Permiso vigente (043b) | `RENUEVA` | El del día 1 a 12 |
   | 5 | Días 1 a 12 | `RENUEVA` | «Renueva tu plan o tu cuenta será bloqueada» |
   | 6 | Días 13, 14 y 15 | `POR_BLOQUEAR`, con `diasParaBloqueo` 3, 2 y 1 | «Tu cuenta se bloqueará en 3 días. Por favor, cancela tu pago o acércate a la academia» («en 2 días», «mañana») |
   | 7 | Día 16 en adelante | `BLOQUEADA` | Pantalla de cuenta bloqueada |

   El plazo es de 15 días para todas las academias; no se configura. _(crítico)_ (D-43 punto 20)
2. **[a] Bordes de Lima.** Con enero de 2027 pagado y nada más: el 31/01 a las 23:59:59.999, `SIN_AVISO`; el 01/02 a las 00:00:00.000, `RENUEVA`;
   el 12/02, `RENUEVA`; el 13, 14 y 15/02, 3, 2 y 1; el 15/02 a las 23:59:59.999 sigue abierta y el 16/02 a las 00:00:00.000 está bloqueada, sin que
   tenga que correr ninguna tarea. Con febrero pagado, se bloquea el 16/03; con diciembre de 2026, el 16/01/2027. Con el proceso en `TZ=UTC` y
   `TZ=Asia/Tokyo`, igual. _(crítico)_ (D-43 punto 20, RNF-12)
3. **[a] Meses futuros y huecos.** Con enero y marzo pagados y febrero no: en todo febrero, `SIN_AVISO`; su perfil dice cuándo empieza su próximo
   mes, como hoy; L es el 31/03 y se bloquea el 16/04. Con solo marzo pagado, en enero y febrero, `SIN_AVISO`. Con enero a marzo pagados, nada
   hasta el 01/04. _(crítico)_ (D-43 punto 20, 039 criterio 46)
4. **[a] Quien no debe por otra razón.** a) Una persona que nunca pagó es `CLIENTE` y no tiene cuenta: no hay aviso ni bloqueo. b) Ana paga solo
   marzo y el 05/02 se le libera: sin meses pagados, L es el 05/02 y se bloquea el 21/02. c) Con enero pagado y marzo liberado el 20/02, L vuelve a
   ser el 31/01 y la cuenta queda bloqueada en ese momento. d) Un `INACTIVO` ve lo mismo que hoy (011). e) Una cuenta `ALUMNO` sin alumno, o con un
   alumno sin ningún mes pagado ni liberado, no se bloquea y sus rutas responden lo de hoy. _(crítico)_
5. **[a] Pago en revisión y rechazo (P-3).** Un Yape de Ana registrado el 10/02 y sin resolver el 20/02: `EN_REVISION` y la cuenta abierta. Si se
   aprueba, `SIN_AVISO`, sin reactivar nada. Si se rechaza el 20/02, la cuenta queda bloqueada en ese instante (día 20); si se rechaza el 11/02, sigue
   en `RENUEVA`. Un pago de clase particular, en revisión o confirmado, no cambia nada. _(crítico)_ (RN-04, RN-28)

### 043a · Bloqueo y sesión

6. **[a] Qué puede hacer una cuenta bloqueada.** Con la sesión de Ana bloqueada solo responden `GET /api/sesion`, `DELETE /api/sesion`,
   `POST /api/sesion/clave`, `GET /api/mi-cuenta` y `GET /api/mi-academia`. Toda otra ruta de academia, también con `HEAD`, otro método o una que no
   existe, es 403 `CUENTA_BLOQUEADA_POR_PAGO`, sin ejecutar nada ni devolver datos: panel, carnet y su PDF, asistencia, progreso, comentarios, fotos y
   su descarga. Las rutas públicas no cambian. _(crítico)_ (D-43 punto 20)
7. **[a] Sesión ya abierta.** Se decide en cada petición con el reloj: Ana entra el 15/02 a las 23:59 y su primera petición del 16/02 a las 00:00 ya es
   403, con la misma cookie. Al reactivarla, la siguiente petición funciona sin volver a entrar. Bloquear y reactivar no suben `version_token` ni cierran
   sesiones. Vale para todas las sesiones de esa cuenta: la del alumno y la de su apoderado son la misma (RN-29). _(crítico)_
8. **[a] Ingreso.** Con el DNI y la contraseña correctos, una cuenta bloqueada entra: 200 y su cookie, con `cuentaBloqueada: true` en `usuario`; la
   clave aparece solo si está bloqueada, así que las demás respuestas no cambian. Con la contraseña equivocada o un DNI que no existe, el mismo 401 de
   siempre: el ingreso no revela que alguien debe. _(crítico)_ (HU-05)
9. **[a] No es el bloqueo por intentos fallidos.** Son independientes: 423 `CUENTA_BLOQUEADA` sigue siendo el de intentos fallidos y va primero.
   Reactivar no toca `intentos_fallidos`, `bloqueado_hasta` ni el estado del usuario; restablecer la contraseña, cambiar el DNI (042) o esperar los
   minutos no quita el bloqueo por falta de pago; un usuario desactivado sigue en 403 `USUARIO_INACTIVO`. _(crítico)_ (RNF-04, D-07)
10. **[a] Contraseña.** Una cuenta bloqueada cambia su contraseña con las reglas de hoy y sigue bloqueada. Si además tiene el cambio obligatorio
    pendiente, primero responde `CAMBIO_DE_CLAVE_OBLIGATORIO`, incluso en `mi-cuenta`; después de cambiarla, ve el bloqueo. Orden: sesión → academia →
    cambio de clave → cuenta bloqueada → permiso. _(crítico)_ (D-43 punto 20)

### 043a · Pago y reactivación

11. **[a] Pagar no reactiva.** Ana está bloqueada desde el 16/02 y paga febrero el 20/02. En la misma transacción, antes de confirmar, se guarda el
    bloqueo con su fecha de inicio, y la cuenta sigue bloqueada hasta que alguien la reactive. Igual en efectivo, al aprobar un Yape o al registrar un
    comprobante, que tampoco la abre mientras se revisa. Quien paga del 01/02 al 15/02, o tiene un pago en revisión desde antes del 16 que se aprueba
    después, nunca queda bloqueado. Si el pago falla (sin caja, sin cupo), no se guarda nada. El cobro, el ticket, la caja, las matrículas y el estado
    del alumno no cambian. _(crítico)_ (D-43 punto 20)
12. **[a] Reactivar.** `POST /api/alumnos/{id}/cuenta/reactivacion` cierra el bloqueo guardado y responde 200 `{ reactivada: true }`. Exige un pago
    confirmado después del bloqueo: L posterior al que tenía al bloquearse, y que hoy no le toque estar bloqueada **sin contar los pagos en
    revisión**: con febrero pagado y sin reactivar, el 20/03 un Yape de marzo sin aprobar no basta, aunque se registrara antes del día 16. Lo mismo
    vale para `pagoRecibido` (18) y «Por reactivar» (19). Con el mes en curso pagado, otro Yape en revisión no lo impide. Sin ese pago, 409
    `REACTIVACION_SIN_PAGO`, con `detalles.motivo` `SIN_PAGO` o `PAGO_EN_REVISION`, sin escribir. Pagar solo un mes futuro vale. Repetirla o pedirla para
    una cuenta que no está bloqueada: 200 `{ reactivada: false }`, sin escribir ni auditar. Audita `CUENTA_REACTIVADA` con quién, cuándo, desde cuándo
    estuvo bloqueada (siempre el día 16 de la deuda, L + 16) y hasta cuándo está pagada. _(crítico)_ (D-43 punto 20, RN-22)
13. **[a] `bloqueos_cuenta`.** Como mucho un bloqueo abierto por alumno (23505). Un bloqueo cerrado no cambia y no se cierra dos veces (23514); cerrar
    exige quién y cuándo. Alumno o usuario de otra academia, 23503. La app tiene `SELECT`, `INSERT` y `UPDATE` solo de las columnas del cierre, sin
    `DELETE`. RLS activada y forzada con la forma de 001. `PRIVILEGIOS_APP`, `rol-app.mjs` y las listas exactas coinciden. _(crítico)_ (D-23)
14. **[a] A la vez.** Dos reactivaciones: una cierra y audita, la otra da `false`. Reactivar mientras se confirma el pago: o 409, o 200 con el pago ya
    confirmado. Dos pagos del mismo alumno: un solo bloqueo guardado. Un pago que espera su turno y termina el 16/02 a las 00:00 decide con la hora de
    después de bloquear al alumno. Si lo que espera es la caja o el ticket, vale la hora con la que queda fechado el pago. Sin 500 ni `40P01`. _(crítico)_
15. **[a] Lo que el bloqueo no toca.** Solo afecta a la cuenta. Con el mes pagado y la cuenta sin reactivar, Ana marca asistencia con su QR impreso o
    por búsqueda, y descuenta. Sin pagar, el escáner responde `MENSUALIDAD_NO_VIGENTE` como hoy, y una recuperación agendada (018b) se marca. Recepción
    y el entrenador la ven igual. No cambian su nivel, sus fotos, su QR ni los lugares apartados. _(crítico)_ (RN-15)

### 043a · Aislamiento, permisos y lecturas

16. **[a] Dos academias.** Q es alumna en A y en B con el mismo DNI: debe en A y está al día en B. Solo su sesión de A está bloqueada. Reactivar con la
    sesión de A un alumno de B es el mismo 404 que uno que no existe. Las listas y `mi-cuenta` no traen nada de B; `?academiaId=`, `?alumnoId=` o un
    cuerpo con ids no cambian nada. Suspender B no cambia A. _(crítico)_ (D-23)
17. **[a] Permisos.** `GET /api/alumnos/{id}/cuenta`, la reactivación y `GET /api/mensualidades/aparte` piden `REGISTRAR_INSCRIPCION_Y_COBRO`: `ADMIN` y
    `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO` (el alumno no se reactiva solo); sin sesión o con la del Superadmin, 401. `GET
    /api/mi-cuenta` es solo del `ALUMNO`: los demás roles, 403. Ningún rol del personal se bloquea nunca por falta de pago. La matriz sigue en 29 filas y
    los inventarios de escrituras (011, 012) no cambian. `no-store` en todas; `HEAD`, 404. _(crítico)_ (sección 2.1, D-14, D-29)
18. **[a] Lecturas de la cuenta.** `GET /api/mi-cuenta` responde `{ hoy, estado, diasParaBloqueo, pagadoHasta, pagoRecibido, contacto: { telefono,
    whatsapp } }`, sin ids, montos ni quién. `pagoRecibido` es `true` si está bloqueada y ya se puede reactivar. `GET /api/alumnos/{id}/cuenta` da `{ hoy,
    estado, diasParaBloqueo, pagadoHasta, proximoInicio, bloqueaEl, bloqueadaDesde, puedeReactivar }`. Las dos usan la misma función que decide el 403. Un
    alumno que no existe, de B o `CLIENTE`, el 404 de la 008. `GET /api/mi-panel` no cambia. _(prueba obligatoria)_
19. **[a] «Por empezar» y «Por reactivar» (P-1).** `GET /api/mensualidades/aparte` da dos listas, por apellidos y nombres, como mucho 500 cada una con
    `hayMas`: `porEmpezar`, los alumnos que no tienen ninguno de los cuatro estados de la 010b en M y sí un `proximoInicio` (nombre, nivel, plan y fecha
    de inicio); `porReactivar`, los que están bloqueados y ya pagaron. El que tiene enero y marzo pagados sigue en febrero como «Vencido» con su próximo
    mes, y no se repite en `porEmpezar`. Los cuatro estados, sus totales, R7 y el dashboard no cambian. _(prueba obligatoria)_ (HU-11, F2 de 039)

### 043a · Web y cierre

20. **[a] Web.** a) Alumno: el aviso va arriba del inicio, con los textos del criterio 1; si `mi-cuenta` falla, el panel se ve igual, sin aviso.
    Bloqueada, solo se ve «Tu cuenta está bloqueada por falta de pago», hasta cuándo pagó, «Para volver a entrar, paga tu mensualidad en la academia»,
    el teléfono o WhatsApp si están configurados, «Cambiar contraseña» y «Cerrar sesión», sin menú, en cualquier dirección. Con `pagoRecibido`: «Ya
    recibimos tu pago. Pide en recepción que reactiven tu cuenta.». Un 403 de bloqueo en cualquier pantalla lleva ahí y borra de la memoria lo que ya
    había cargado. b) Recepción: la ficha muestra el estado de la cuenta y «Reactivar cuenta» cuando se puede; el botón aparece también al terminar
    «Renovar» y al aprobar un pago de una cuenta bloqueada. «Mensualidades», en el mes en curso, suma «Por empezar» y «Por reactivar» con su cantidad.
    La ficha de quien solo tiene meses futuros dice «Por empezar» en lugar de «Sin mensualidad pagada». _(prueba obligatoria)_
21. **[a] E2E, semilla y documentación.** a) Una alumna con el mes anterior pagado ve el aviso o el bloqueo según el día en que corra la prueba. b) Una
    bloqueada entra, solo ve el mensaje, cambia su contraseña; S renueva, pulsa «Reactivar cuenta» y ella ve su panel sin volver a entrar. Las siembras
    que entran al panel con solo el mes anterior pagado suman un mes futuro, para no fallar desde el día 16. `delfines` tiene una cuenta con aviso, una
    bloqueada y una por reactivar. `docs/arquitectura.md`, la guía de uso y la de Windows. _(prueba obligatoria; revisor lo demás)_

### 043b · Permiso

22. **[b] Modelo.** `tipo_asistencia` suma `SIN_PAGO`: exige alumno, nivel y hora, y prohíbe matrícula y clase particular (23514). Sigue «una por día»
    (`asistencias_un_dia_key`). `permisos_sin_pago`: uno por alumno y mes (23505), `tope` de 1 a 31, `usadas` de 0 a `tope`. `asistencias_sin_pago`: una por
    asistencia, con su permiso, su aviso y su descuento; el aviso y el descuento se escriben una sola vez (23514); el descuento va a una matrícula del
    mismo alumno y del mes de la asistencia. Al confirmar la transacción, toda asistencia `SIN_PAGO` tiene su fila y al revés. Llaves compuestas, RLS y
    privilegios como en 13; una asistencia sigue sin cambiar ni borrarse. _(crítico)_ (D-23, RN-16)
23. **[b] Activar.** `PUT /api/alumnos/{id}/permiso-sin-pago` con `{ tope }` crea o cambia el permiso de M (P-2) y responde 200 con él. Repetir el mismo
    tope no escribe ni audita. Subirlo o bajarlo conserva `usadas`; menos que `usadas`, 409 `TOPE_MENOR_A_LO_USADO`. Con M pagado, 409
    `MENSUALIDAD_VIGENTE`; `INACTIVO`, 409 `ALUMNO_INACTIVO`; sin un horario anterior, 409 `SIN_HORARIO_PREVIO`; un `CLIENTE`, el 404 de siempre. `0`,
    `32`, `1.5` o `"3"`, 400. Con M en verificación sí se puede. Audita `PERMISO_SIN_PAGO_ACTIVADO` con el mes y el tope anterior y nuevo. _(crítico)_
    (D-43 punto 19)
24. **[b] Retirar y vencer.** `DELETE` sobre la misma ruta lo retira: deja de valer en la siguiente lectura, conserva lo asistido y audita; repetirlo es
    200 sin escribir. Se puede volver a activar con sus `usadas`. El permiso de febrero vale hasta el 28/02 a las 23:59:59.999 y el 01/03 a las 00:00 ya
    no (P-2). Pagar M lo deja sin efecto sin tocarlo. _(crítico)_

### 043b · Escáner

25. **[b] El escáner deja pasar.** Ana, con enero pagado de lunes, miércoles y viernes a las 18:00 y un permiso de 4 clases en febrero, marca el lunes
    01/02 a las 18:05: 201, `SIN_PAGO`, puntual, `usadas` 1. La respuesta es la del marcado con `sinPago: { usadas: 1, tope: 4 }` y `clases` del permiso (le
    quedan 3 de 4). Igual por QR y por búsqueda. No toca ninguna matrícula, pago ni caja. Sin permiso, `MENSUALIDAD_NO_VIGENTE` o
    `PAGO_EN_VERIFICACION`, idénticos a los de hoy. Con el pago en verificación y un permiso vigente, pasa. _(crítico)_ (D-43 punto 19, RN-15)
26. **[b] A qué clase (P-4).** Solo a su horario, en la ventana de siempre (D-16): el de su matrícula de M en verificación, si la tiene; si no, el de su
    último mes pagado. Un martes, o a las 19:00, `FUERA_DE_HORARIO`; con la piscina cerrada, `CLASE_CERRADA`. Queda en la clase de su nivel de hoy a esa
    hora o «Sin entrenador asignado». «Autorizar en otro horario» (020) y el registro posterior (009b) siguen exigiendo la mensualidad. Si a esa hora
    tiene una recuperación agendada, se marca la agendada y no se usa el permiso. _(crítico)_
27. **[b] Cupo (P-4).** Su lugar ya no está apartado desde el día 1 (P5 de D-43): antes de marcar se bloquea la hora y se cuenta. Con cupo 20 y 20 ese día,
    409 `HORA_LLENA` (roja), sin escribir. Con 19, pasa y ocupa un lugar de esa hora **ese día**, como una asistencia en otro horario. Si su matrícula de
    M en verificación ya ocupa esa hora, no pide otro lugar. Un alumno cuenta una sola vez por fecha y hora aunque pague después: su propia asistencia
    sin pago no le quita el lugar al renovar. Nunca se pasa del cupo:
    con la técnica del criterio 32 de 038, dos personas sobre el último lugar (dos permisos; un permiso y una inscripción, una renovación, una agendada
    u «otro horario») dan una sola entrada. _(crítico)_ (RN-11, D-43 punto 9)
28. **[b] Cuándo no pasa.** Orden: `ALUMNO_INACTIVO` → `ASISTENCIA_YA_REGISTRADA` → permiso → `FUERA_DE_HORARIO` → `CLASE_CERRADA` → `HORA_LLENA`. Con el
    permiso agotado o retirado, el código es el de hoy y `detalles.permisoSinPago` lleva `{ usadas, tope }`, para que la pantalla diga «Ya usó las 4 clases de su
    permiso». Con M pagado y sin clases restantes, el permiso no sirve: `SIN_CLASES_RESTANTES`. Un rechazo no consume el tope. _(crítico)_ (RN-14, RN-15)
29. **[b] Reintentos y carreras.** La misma clave responde 200 con la misma asistencia y consume una sola vez; de otro alumno o tipo, 409 `CLAVE_YA_USADA`.
    Dos lecturas a la vez con una clase por usar: una entra; la otra, `ASISTENCIA_YA_REGISTRADA`. Bajar el tope, retirar el permiso, pagar M o regenerar el
    QR a la vez que se marca: gana uno y `usadas` es siempre el número de asistencias de ese permiso. Una lectura que espera y cruza el fin de la clase o
    del mes decide con la hora de después. Sin 500 ni `40P01`. _(crítico)_
30. **[b] El permiso y el bloqueo (P-5).** Con un permiso vigente la cuenta no se bloquea y muestra `RENUEVA`, también después del día 15. Al usar la última
    clase, retirarlo o terminar el mes, vuelve la regla normal: si ya pasó el día 15, queda bloqueada en ese instante. Activarlo en una cuenta bloqueada la
    abre mientras dure y cierra el bloqueo guardado, si había, con auditoría. Quien paga con el permiso vigente no necesita reactivación; quien lo agotó,
    se bloqueó y paga, sí. _(crítico)_ (D-43 punto 20)

### 043b · Pendientes y descuento

31. **[b] Pendiente de avisar.** Cada asistencia sin pago deja un pendiente. `GET /api/asistencias/sin-pago` lista los alumnos con pendientes, del más
    antiguo al más nuevo, como mucho 200 con `hayMas`: nombre, nivel, sus fechas y horas sin avisar y su permiso; sin DNI ni teléfonos. Una asistencia sale
    de la lista cuando se avisa o cuando se descuenta de un mes pagado. No se envía ningún mensaje. _(crítico el acceso; prueba obligatoria lo demás)_
    (D-43 punto 19, D-08, D-37)
32. **[b] «Ya avisé».** `POST /api/alumnos/{id}/asistencias-sin-pago/aviso` con `{ asistenciaIds }` marca exactamente esas, con quién y cuándo, y audita una vez.
    Una que llegó mientras tanto sigue pendiente. Repetirlo no escribe. Un id de otro alumno, de B o que no es sin pago, 404, sin marcar ninguna.
    _(crítico)_ (RN-22)
33. **[b] Descuento al pagar (P9).** Ana asistió sin pagar el 1, 3 y 5 de febrero y paga febrero el 8, con un plan de 12 clases: su matrícula queda con 3
    usadas, «Le quedan 9 de 12», y las tres asistencias, descontadas. Se hace al confirmar el pago, en la misma transacción, en efectivo o al aprobar: si
    el Yape se registró el 5 y se aprobó el 10, cuenta también la del 8. En un cobro de febrero a abril, solo en febrero. Si asistió a más clases que las
    del plan, se descuentan las más antiguas hasta completarlo; las demás siguen sin descontar y pendientes de avisar. Pagar solo marzo no descuenta las de febrero. La auditoría del pago suma `clasesDescontadas` si hay alguna.
    El monto no cambia. _(crítico)_ (D-43 P9, RN-14)
34. **[b] Una sola vez.** Un reintento del pago, dos aprobaciones a la vez o una lectura del QR a la vez que el pago no descuentan dos veces ni pierden una:
    la asistencia queda sin pago y descontada, o ya es normal del mes. Un pago rechazado no descuenta nada. Las clases que sobran al cerrar el mes, y las
    recuperables de la 018, salen de `clases_usadas` ya con el descuento. _(crítico)_
35. **[b] Pagar cuando ya no quedan clases (P-6).** Con al menos una asistencia sin pago de M sin descontar, renovar M no responde
    `SIN_CLASES_EN_EL_MES` aunque no quede ninguna fecha de su horario; los demás errores, incluido `SIN_CUPO`, siguen. Sin asistencias sin pago, la regla de
    la 039 no cambia. _(crítico)_ (039 criterio 5)

### 043b · Lo demás

36. **[b] Permisos y aislamiento.** Todas las rutas nuevas piden `REGISTRAR_INSCRIPCION_Y_COBRO`; el marcado conserva `REGISTRAR_ASISTENCIA`. `ENTRENADOR` y
    `ALUMNO`, 403; sin sesión o con la del Superadmin, 401. Un alumno, un permiso o una asistencia de B son el 404 de siempre, y un permiso en B no deja
    pasar en A a la misma persona. _(crítico)_ (sección 2.1, D-23, D-29)
37. **[b] Lecturas.** La asistencia del mes (recepción, panel y R5) muestra estas asistencias con `sinPago: true`; R4 las cuenta como asistentes; la ocupación
    del dashboard, R11 y el cupo las cuentan en su día; R13 no las lista. Después de pagar, «Asistencia de hoy» del entrenador muestra la llegada de ese
    día; el entrenador no recibe `sinPago`. El estado de la mensualidad, «alumno activo» (D-42) y la prioridad no cambian por tener permiso. No se registran faltas sin mensualidad ni
    anteriores al pago. `GET /api/alumnos/{id}/cuenta` suma `permiso` y `asistenciasSinPago` (cuántas descontará el pago) de M, solo si
    hay y M no está pagado. _(prueba obligatoria)_
38. **[b] Web.** En «Mensualidad» de la ficha, si M no está pagado, «Permitir asistir sin pago» pide «¿Cuántas clases?» y dice hasta cuándo vale; con
    permiso, «Usó 1 de 4», «Cambiar» y «Quitar». En «Asistencia», el resultado verde suma «Sin pago: 1 de 4. Avisa a los padres.»; el rojo por falta de
    mensualidad ofrece «Ver alumno». El menú suma «Asistencias sin pago», con «Ya avisé» y el enlace a la ficha. «Renovar» dice «Ya asistió a 3 clases sin
    pagar: se descuentan de este mes.». _(prueba obligatoria)_
39. **[b] E2E, semilla y documentación.** S activa 2 clases; el escáner deja pasar; S marca «Ya avisé»; S cobra y la ficha dice «Le quedan…» con el
    descuento. `delfines` tiene un alumno con permiso. `docs/arquitectura.md`, la guía de uso y `CLAUDE.md` («rechazo si la mensualidad está vencida»,
    ahora con la excepción). _(prueba obligatoria; revisor lo demás)_

## Casos límite

- **Cobrar en efectivo con la clase ya empezada y leer el QR después:** `CLASE_NO_INCLUIDA`, la regla de siempre de quien paga a mitad de clase. Con permiso, primero se
  marca y después se cobra; la guía lo dice.
- **Alumno que dejó la academia:** no hay forma de marcarlo como `INACTIVO` en el sistema; su cuenta sigue los avisos y se bloquea como las demás. Si vuelve,
  paga y se reactiva.
- **Bloqueada, pagada y nunca reactivada:** sigue bloqueada aunque pasen meses. Si en marzo vuelve a deber y llega al día 16, reactivarla exige otro pago.
- **Pago en revisión de un mes que ya terminó:** sigue contando como en revisión hasta que alguien lo resuelva.
- **Solo tiene clases recuperables o particulares:** no son una mensualidad; la cuenta se bloquea y esas clases se pueden usar en recepción.
- **Carnet ya descargado:** sigue sirviendo; el bloqueo no cambia el QR.
- **La página estaba abierta al llegar las 00:00:** se ve lo que ya había hasta la siguiente petición.
- **Hora cerrada en el cupo:** cupo 0; el alumno con permiso recibe `HORA_LLENA`.
- **Permiso y nivel cambiado:** la hora es la de antes; la clase, la de su nivel de hoy.
- **Febrero, asistido sin pagar y nunca pagado:** queda registrado y pendiente de avisar. Qué se cobra lo decide el dueño fuera del sistema.

## Reglas de negocio aplicables

- **D-43 punto 20:** desde cuándo se avisa, textos, día del bloqueo, qué ve la cuenta bloqueada, reactivación manual con auditoría y quién espera un mes futuro.
- **D-43 punto 19 y P9:** permiso con tope, pendiente para avisar y descuento si después paga. Cambia RN-15 solo para quien tenga permiso.
- **P5 de D-43:** el día 1 se liberan los lugares de quien no renovó. **RN-11:** nunca más que el cupo.
- **RN-16** (una por día) sigue hasta el punto 15. **RN-28:** en verificación el lugar sigue reservado. **D-14:** el alumno no edita ni paga desde su panel.

## Contrato

| Método y ruta | Entrega | Permiso | Respuestas |
| --- | --- | --- | --- |
| `GET /api/mi-cuenta` | a | `VER_CARNET` (`PROPIO`) | 200; 401, 403, 404 |
| `GET /api/alumnos/{id}/cuenta` | a, b | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200; 404 |
| `POST /api/alumnos/{id}/cuenta/reactivacion` | a | igual | 200 `{ reactivada }`; 404; 409 `REACTIVACION_SIN_PAGO` |
| `GET /api/mensualidades/aparte` | a | igual | 200 |
| `GET` y `POST` de sesión | a | — | `usuario.cuentaBloqueada: true`, solo si lo está |
| `PUT` y `DELETE /api/alumnos/{id}/permiso-sin-pago` | b | igual | 200; 400; 404; 409 `MENSUALIDAD_VIGENTE`, `ALUMNO_INACTIVO`, `SIN_HORARIO_PREVIO`, `TOPE_MENOR_A_LO_USADO` |
| `GET /api/asistencias/sin-pago` | b | igual | 200 `{ alumnos: [{ alumnoId, nombres, apellidos, nivel, asistencias: [{ id, fecha, horaInicio }], permiso: { tope, usadas } }], hayMas }` |
| `POST /api/alumnos/{id}/asistencias-sin-pago/aviso` | b | igual | 200; 400; 404 |
| `POST /api/asistencias/qr`, `/manual` | b | `REGISTRAR_ASISTENCIA` | `sinPago` en el 201 y el 200; 409 `HORA_LLENA`; `detalles.permisoSinPago` |
| `…/alumnos/{id}/asistencias`, `mi-panel/asistencias`, R5 | b | sin cambios | `sinPago: true` en el registro |

- **Código nuevo de acceso:** 403 `CUENTA_BLOQUEADA_POR_PAGO`: «Tu cuenta está bloqueada por falta de pago. Acércate a la academia.».
- **Esquemas:** `packages/contratos/src/cuenta.ts` (nuevo), `sesion.ts`, `mensualidades.ts`, `asistencia.ts`; todos estrictos.
- **Eventos y correos:** ninguno (D-08, D-37). **Permisos:** la matriz no cambia.

## Cambios al modelo de datos

- **043a. `bloqueos_cuenta`:** `id`, `academia_id`, `alumno_id`, `bloqueada_desde`, `pagado_hasta` (nula si no tenía meses pagados), `creado_en`,
  `reactivada_en`, `reactivada_por`. Único parcial por alumno con `reactivada_en` nula.
- **043b.** `tipo_asistencia` suma `SIN_PAGO` (en su propia migración); cambia el CHECK de coherencia de `asistencias`.
  - `permisos_sin_pago`: `id`, `academia_id`, `alumno_id`, `anio`, `mes`, `tope`, `usadas`, `concedido_por`, `concedido_en`, `retirado_por`, `retirado_en`,
    `actualizado_en`. Único por alumno, año y mes.
  - `asistencias_sin_pago`: `academia_id`, `asistencia_id`, `alumno_id`, `permiso_id`, `avisado_por`, `avisado_en`, `matricula_id`, `descontada_en`.
- **No hace falta recrear las bases.** En una base de desarrollo, las cuentas de ejemplo con solo meses viejos pagados quedarán bloqueadas al subir la 043a: es
  lo esperado; se renuevan o se vuelve a sembrar.

## Fuera de alcance

- Avisos por WhatsApp o correo (D-08, D-37). Que el alumno pague o suba su comprobante desde su panel (D-14).
- Cobrar las clases asistidas sin pagar: lo decide el dueño fuera del sistema.
- Cambiar el plazo de 15 días por academia, o alargarlo para un alumno sin usar el permiso.
- Pasar un alumno a `INACTIVO`. Un permiso para el mes siguiente.
- Varias asistencias por día y clases extra (D-43 punto 15); autorizar otro horario o registrar después una asistencia sin pago.
- Los cierres más allá de M+1 en el panel (F3 de 039): no se piden aquí.

## Impacto en especificaciones anteriores

- **002:** la sesión suma `cuentaBloqueada` y un 403 nuevo entre el cambio de clave y el permiso. **009:** criterio 7, excepción a RN-15 y código `HORA_LLENA`.
- **010b, 025, 032, 034:** sin cambios en los estados ni en los totales. **011:** `mi-panel` no cambia; el aviso es otra ruta.
- **020, 038:** las asistencias sin pago son un extra más de la hora. **039:** criterio 5, solo con asistencias sin pago (P-6); criterio 46, primer uso.
- **041b:** las fotos del panel quedan tras el bloqueo sin cambios suyos. **042:** cambiar el DNI no afecta al bloqueo. **044:** ninguno.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (043a|043b): …», antes del código. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa.

| Archivo | Entrega | Qué cambia y por qué |
| --- | --- | --- |
| `backend/test/integracion/panel-alumno/solo-lectura.test.ts` | a | Exige que las tablas del panel se lean en una sola transacción. La comprobación de la sesión mira ahora los meses pagados del alumno: esa sentencia, que nombra `usuarios`, deja de contar como lectura del panel. Lo demás de la prueba sigue |
| `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`, `scripts/test/integracion/migraciones.test.mjs`, `backend/test/utilidades/sembradores.ts` | a, b | Listas exactas: suman las tablas nuevas y sus privilegios |
| `backend/test/integracion/asistencia/tabla-modelo.test.ts` | b | `tipo_asistencia` pasa de cuatro a cinco valores |

**No cambian:** `asistencia/mensualidad-lima` y `orden-validaciones` (sin permiso, los mismos rechazos), `modelo-asistencia-filas` de 016 (una `NORMAL` sin matrícula
sigue en 23514), las de `autenticacion`, los inventarios de 011 y 012, las que cuentan 29 filas, `listado-estados` y las de `SIN_CLASES_EN_EL_MES`.

**No protegidas que se ajustan:** `panel-alumno/resumen-en-lima` (tres casos entran al panel más de 15 días después de su último mes pagado), `contratos/asistencia.test.ts`
(lista de códigos), las de componentes y las siembras E2E `sembrar-clases-recuperables`, `sembrar-recuperaciones-agendadas` y `capturas/sembrar`.

## Riesgos aceptados

- **Una familia que pagó puede quedar bloqueada si nadie pulsa «Reactivar cuenta».** Es lo decidido en D-43; lo mitigan el botón al cobrar y al aprobar, la lista
  «Por reactivar» y el mensaje que ve la familia.
- **Un pago en revisión sin resolver mantiene la cuenta abierta.** Solo recepción registra esos pagos y la bandeja los muestra del más antiguo al más nuevo.
- **La secretaria decide el tope sin aprobación.** Queda en la auditoría y en la lista de pendientes.
- **Un alumno con permiso puede llegar y encontrar su hora llena.** El cupo es una regla que no se negocia; recepción lo ve antes de activarlo solo si mira la
  ocupación.
- **Cada petición de un alumno lee además sus meses pagados.** Va en la misma sentencia de la sesión y con índice; se mide en la corrida de carga.

## Decisiones

Técnicas; la alternativa descartada está en `plan.md`.

- **DT-1.** El bloqueo se calcula en cada petición con el reloj; solo se guarda cuando alguien bloqueado paga.
- **DT-2.** Una sola función decide el aviso, el 403 y lo que ve recepción, con los mismos meses pagados que usa `coberturaPagada` (039).
- **DT-3.** Un código propio, `CUENTA_BLOQUEADA_POR_PAGO` (403), distinto del 423 de intentos fallidos.
- **DT-4.** Se reutiliza `REGISTRAR_INSCRIPCION_Y_COBRO`: son las mismas dos celdas y la matriz sigue en 29 filas.
- **DT-5.** `mi-cuenta` es una ruta aparte: el contrato protegido de `mi-panel` no cambia y sirve también para la pantalla de bloqueo.
- **DT-6.** «Por empezar» es una lista aparte, no un quinto estado (según P-1).
- **DT-7.** `SIN_PAGO` es un tipo de asistencia, y lo que cambia después (aviso y descuento) va en otra tabla: `asistencias` sigue sin modificarse.
- **DT-8.** El descuento se hace en la confirmación del pago, el único lugar por el que pasan todas las vías.
- **DT-9.** El plazo de 15 días es una constante: D-43 lo fija.
- **DT-10.** Sin meses pagados por una liberación, se cuenta desde el día en que se liberó: es el primer día en que dejó de tener algo pagado.
- **DT-11.** Un pago en revisión mantiene abierta una cuenta que nadie bloqueó, pero no sirve para reactivar una bloqueada (F1 de `rondas.md`).

## Preguntas respondidas

Bryan aprobó las seis propuestas el 26/12/2026. No quedan preguntas abiertas.

- **P-1. Quien solo tiene pagados meses que aún no empiezan no aparece en «Mensualidades». ¿Dónde lo ponemos?** A) En una lista aparte, «Por empezar». B) Un
  estado nuevo junto a «Al día» y «Vencido». C) Contarlo como «Al día». D) Dejarlo como está. **Propuesta: A.** Se ve quién viene y desde cuándo, sin mezclarlo con
  quien ya puede entrar; «Al día» haría creer que hoy puede pasar, y el escáner lo rechaza. (Criterio 19.)
- **P-2. El tope para asistir sin pagar, ¿es una cantidad de clases? ¿Hasta cuándo vale?** **Propuesta:** una cantidad de clases (por ejemplo, 4), y vale solo hasta
  fin de ese mes; si el mes siguiente sigue sin pagar, la secretaria lo activa otra vez. Así un permiso de febrero no deja entrar en junio, y las clases se
  descuentan de ese mismo mes si lo paga. (Criterios 23 y 24.)
- **P-3. Si la familia ya mandó su Yape y la secretaria todavía no lo revisa, ¿se bloquea la cuenta?** **Propuesta:** no, mientras esté en revisión. Si lo rechaza y ya
  pasaron los 15 días, se bloquea en ese momento. La demora es de la academia y no debe castigar a quien pagó. (Criterio 5.)
- **P-4. El alumno con permiso, ¿a qué clase puede ir? ¿Y si su hora ya se llenó?** **Propuesta:** a su mismo día y hora de siempre, y solo si queda lugar ese día. Al no
  renovar perdió su sitio el día 1, y otra persona que sí pagó pudo tomarlo. (Criterios 26 y 27.)
- **P-5. Si la cuenta ya está bloqueada y la secretaria le da permiso para asistir, ¿se abre?** **Propuesta:** sí, mientras dure el permiso; al terminarse se vuelve a
  bloquear. Para entrar necesita su QR, que está en su cuenta. (Criterio 30.)
- **P-6. En la 039 decidiste que no se puede pagar un mes si ya no queda ninguna clase por delante. ¿Vale también para quien ya asistió ese mes sin pagar?**
  **Propuesta:** no; a él sí se le cobra. Si no, quien vino todo febrero y quiere ponerse al día el 28 no podría pagar en el sistema. (Criterio 35.)
