# 045 · Clases extra, varias por día y pase al mes siguiente

- **Historias y requerimientos:** HU-06, HU-13 a HU-15, HU-33, HU-35, HU-36, HU-38, HU-41; RN-11, RN-14 a RN-16, RN-18, RN-22 a RN-24, RN-30, RN-33;
  RNF-05, RNF-06, RNF-12; secciones 2.1 y 10 (R4, R5, R11, R13); D-06, D-08, D-11, D-14, D-16, D-23, D-29, D-31, D-33, D-37, D-42 y **D-43, punto 15 y P11**.
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43). Va después de la [044](../044-reporte-inscripciones-en-linea/spec.md) y antes del lanzamiento. Se
  apoya en la [018](../018-clases-recuperables/spec.md) (clases recuperables y agenda), la [038](../038-cupo-por-hora/spec.md) (cupo por hora) y la
  [039](../039-cobro/spec.md) (todas las clases del plan).
- **Ruta crítica:** sí. Asistencia, aforo, permisos y aislamiento entre academias.
- **Estado:** aprobada por Bryan el 26/12/2026, con las propuestas de P-1 a P-4. Los criterios que dependen de una llevan su marca (P-n).

## Objetivo

El alumno va a su horario. Si con las fechas que le quedan no completa las clases de su plan, la secretaria le asigna clases extra en otros días u horas del mismo mes, una o
varias a la vez, y puede hacer más de una por día. Lo que no use se pierde al terminar el mes, salvo que la secretaria o el administrador lo pasen al mes siguiente.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **045a · Clases extra y varias por día** | Una asistencia por hora en vez de una por día; asignar, cambiar y quitar clases extra; marcado, faltas, cierres, «otro horario» y lecturas | 1 a 24 | Sí |
| **045b · Pase al mes siguiente y avisos** | La secretaria también pasa clases; hasta cuándo valen; «Clases por completar» y el aviso del alumno | 25 a 34 | Sí (permisos y pase) |

Cada una con su PR y hasta 3 rondas, en ese orden. Entre las dos el sistema queda coherente: las clases extra ya funcionan y el pase sigue siendo del administrador, como dice P11.

## Clasificación de ruta crítica

- **Base y marcado (1 a 3, 11 a 18):** qué escaneo cuenta para qué clase; una de más descuenta lo que no se usó y una de menos regala clases.
- **Cuántas y cupo (4 a 10):** nunca más clases que las del plan ni más personas que el cupo, aunque dos tomen el último lugar a la vez.
- **Permisos, aislamiento y auditoría (19 a 21), y pase (25 a 29).**

Los demás llevan _(prueba obligatoria)_ o los verifica el revisor.

## Definiciones

Se reutilizan «ahora», hoy y M (mes en curso de Lima), M−1, matrícula del día, ventana `[inicio, fin)`, ocurrencia cerrada e incluida (009, 010c, 017), recuperación de cierre
(017b), habilitación, recuperable y agendada (018), cupo y ocupación del día D a la hora h (038). A y B son academias; S, una secretaria; AD, un administrador. Las fechas de los ejemplos
son de marzo de 2027, que empieza en lunes; el 1 de abril es jueves. «LMV 18:00» es lunes, miércoles y viernes de 18:00 a 19:00.

- **Clase extra:** una clase de M, en una fecha y hora fuera del horario del alumno, que S o AD le asignan para completar **su plan de ese mes**. Descuenta del plan. Se guarda en
  `recuperaciones_agendadas`, con la matrícula de M en lugar de una habilitación.
- **Clase pasada:** una clase no usada de M−1 que se habilita para usarla después (018a). **No** descuenta del plan de M.
- **Le quedan (Q):** `clases_totales − clases_usadas` de su matrícula de M.
- **Sesión pendiente:** una fecha y hora de hoy a fin de M, cuya ventana no terminó, no cerrada, sin asistencia suya a esa hora, que es de su horario (ocurrencia incluida), una recuperación de
  cierre suya o una clase extra. Dos cosas a la misma fecha y hora son una sola sesión.
- **Por asignar (F):** `max(0, Q − sesiones pendientes)`. Las clases pasadas y las particulares no cuentan.

## Criterios de aceptación

### 045a · Base

1. **[a] Una por hora.** El único parcial `asistencias_un_dia_key` se reemplaza por `asistencias_una_por_hora_key` sobre `(academia_id, alumno_id, fecha, hora_inicio)`, con el mismo predicado
   (sin `PARTICULAR` ni `RECUPERACION`). Dos asistencias del mismo alumno, fecha y hora, `NORMAL`, `FUERA_HORARIO` o `SIN_PAGO` en cualquier combinación, 23505; a horas distintas, se aceptan.
   `asistencias_una_por_recuperacion_key`, los CHECK y los privilegios no cambian. _(crítico)_ (D-43 punto 15; reemplaza RN-16)
2. **[a] Tabla.** `recuperaciones_agendadas` suma `matricula_id` y `clase_recuperable_id` admite nulos: cada fila tiene **exactamente una** de las dos (23514). Con `matricula_id`: al insertar, la
   matrícula es del mismo alumno (llave compuesta, 23503), está `VIGENTE` y `fecha` está entre su inicio y su fin; la clase está activa y es de ese día de la semana; ninguna de las dos
   columnas cambia después. El único parcial «una por día» pasa a uno por alumno, clase y fecha entre las `AGENDADA`. Las filas de la 018 siguen con sus reglas. RLS, forma de los
   privilegios y `PRIVILEGIOS_APP` no cambian. _(crítico)_ (D-23)
3. **[a] La asistencia de una extra, en la base.** Es de tipo `RECUPERACION`, con la clase, la fecha y la **matrícula de M**. `asistencias_recuperacion_coherente` la acepta si existe la extra
   `AGENDADA`, sin asistencia, de ese alumno, clase, fecha y matrícula, con la llegada en su ventana de Lima; si no, 23514. Una extra admite una sola asistencia. _(crítico)_ (D-07)

### 045a · Cuántas y asignar

4. **[a] Cuántas faltan.** Una sola definición da Q, las pendientes y F a la ficha, a la decisión, al panel y a la lista. Con un plan de 12 clases, LMV 18:00:

   | Caso | Q | Pendientes | F |
   | --- | --- | --- | --- |
   | Paga el lunes 22/03 a las 10:00 | 12 | 5 (22, 24, 26, 29 y 31) | 7 |
   | Viene desde el 01/03; el sábado 20/03 fue a 7 de las 9 que pasaron | 5 | 5 | **0**, aunque faltó dos veces: marzo tiene 14 fechas y el plan, 12 |
   | Igual, pero fue a 6 | 6 | 5 | 1 |
   | Igual, y el miércoles 24 está cerrado | 6 | 4 | 2 |
   | Igual, y ese cierre se recupera el sábado 27/03 a las 10:00 | 6 | 5 | 1 |
   | Paga el lunes 22/03 a las 18:20, con la clase empezada | 12 | 4 | 8 |

   Una falta no descuenta y sube F sola. Con el pago en verificación, vencido o sin matrícula de M, no hay F. Igual con el proceso en `TZ=UTC` y `Asia/Tokyo`. _(crítico)_ (RN-14, P11)
5. **[a] Asignar varias a la vez.** El 22/03 a las 10:00, S asigna en un solo pedido las 7 que faltan: martes 23, jueves 25, sábado 27 y martes 30 a las 18:00, y miércoles 24, viernes 26 y
   lunes 29 a las 19:00, después de su clase. Responde 201 y F queda en 0. Es **todo o nada**: si una no se puede, no se escribe ninguna. No toca la matrícula, pagos ni caja.
   _(crítico)_ (D-43 punto 15)
6. **[a] Reglas y orden.** 401 del actor → 404 del alumno → la clave → 409 `ALUMNO_INACTIVO` → `MENSUALIDAD_NO_VIGENTE` (sin matrícula `VIGENTE` que cubra hoy) → por cada clase, en orden de fecha y
   hora: 404 si no existe → `HORARIO_NO_PERMITIDO` (`PASADO`, `FUERA_DEL_MES`, `DIA_DE_LA_SEMANA`, `CLASE_INACTIVA`) → `NIVEL_DISTINTO` (P-3) → `HORARIO_CERRADO` →
   `ALUMNO_CON_SESION_A_ESA_HORA` (de su horario, recuperación, agendada u otra del mismo pedido) → 409 `CLASES_EXTRA_DE_MAS` con `detalles.porAsignar` → `SIN_CUPO` con todas las fechas y
   horas sin lugar. No se miran los días ni las horas de su plan. Un rechazo no escribe ni audita.
   Si el pedido solo quita, no se exigen `ALUMNO_INACTIVO` ni `MENSUALIDAD_NO_VIGENTE`: así se libera el lugar de un alumno inactivo. Las claves ya usadas con un `quitar` que incluye una extra aún agendada
   son `CLAVE_YA_USADA`. _(crítico)_ (RN-08 no aplica, como en DR-6 de 018)
7. **[a] Bordes en Lima.** La clase del miércoles 31/03 de 20:00 a 21:00 se asigna a las 19:59:59.999 y a las 20:00:00.000 responde `PASADO`. El jueves 01/04, pedido en marzo, es `FUERA_DEL_MES`.
   Una petición que espera un bloqueo decide con la hora de después: si cruza el inicio, `PASADO`; si cruza a abril, `MENSUALIDAD_NO_VIGENTE`, aunque
   abril esté pagado (la matrícula bloqueada era la de marzo), y no escribe nada. _(crítico)_ (RNF-12)
8. **[a] Cupo.** Cada extra ocupa un lugar de esa hora **ese día**, desde que se asigna hasta que pasa, se quita o se cancela, también para las inscripciones, renovaciones, cambios de horario,
   recuperaciones, «otro horario» y permisos sin pago (038, criterios 21 y 29). Con cupo 20 y 20 ese día, `SIN_CUPO`; con 19, entra. Una hora cerrada es `SIN_CUPO`. Dos horas distintas del mismo
   alumno ocupan dos lugares. _(crítico)_ (RN-11, D-43 punto 9)
9. **[a] El último lugar.** Con la técnica del criterio 32 de 038 (la espera se comprueba en `pg_locks`), dos pedidos sobre el último lugar dan una sola entrada: dos extras; una extra y una
   inscripción pública, una renovación en efectivo, un cambio de horario, una recuperación agendada, una recuperación de cierre, y un `PUT` que baja el cupo. «Otro horario» y el permiso sin pago
   entran con la clase empezada, cuando ya no se asignan extras: si el último lugar lo tomó una extra, responden `SIN_CUPO` y `HORA_LLENA`. Dos pedidos de extras con las mismas horas en otro orden
   terminan los dos. Nunca se pasa del cupo; sin 500 ni `40P01`. _(crítico)_ (RN-11)
10. **[a] Cambiar y quitar.** El mismo pedido acepta `quitar`: mover una extra es quitarla y asignar otra en una sola transacción; si la nueva no se puede, la anterior queda. Se quita solo
    antes de que empiece (409 `RECUPERACION_YA_EMPEZO`; asistida, `RECUPERACION_ASISTIDA`); quitar una ya quitada no escribe; una de otro alumno, de B o que es una agendada de la 018, 404. Al
    quitarla se libera el lugar y F sube. No pide motivo. _(crítico)_

### 045a · Marcar

11. **[a] Qué escaneo cuenta para qué clase.** La sesión es la que contiene «ahora», y su asistencia, solo la de **esa hora**. Un alumno con LMV 18:00 y una extra el miércoles 24/03 a las 19:00:

    | Lectura | Respuesta |
    | --- | --- |
    | 17:59:59.999 | `FUERA_DE_HORARIO`, «su clase es de 18:00 a 19:00» |
    | 18:05 | 201 `NORMAL`, puntual; le quedan 11 |
    | 18:06, con otra clave | `ASISTENCIA_YA_REGISTRADA` (amarilla), con la de las 18:05; no descuenta |
    | 18:59:59.999 | igual que la anterior |
    | 19:00:00.000 | 201 `RECUPERACION` con `claseExtra: true`, puntual; le quedan 10 |
    | 19:30, sin haber leído antes | 201, tarde |
    | 20:00:00.000 | `ASISTENCIA_YA_REGISTRADA` si fue a la de las 19:00; `FUERA_DE_HORARIO` si no |

    Igual por QR y por búsqueda. Cada asistencia descuenta una clase del plan y tiene su puntual o tarde contra el inicio de su propia clase. _(crítico)_ (RN-14, D-11, D-16)
12. **[a] Entre dos clases.** Sin ninguna en curso, la sesión que se mira es la próxima de hoy y, si ya no hay, la última. Quien marcó a las 08:00 y tiene una extra a las 17:00 recibe a las 12:00
    `FUERA_DE_HORARIO` con la de las 17:00, no «ya registrada». Con una sola clase ese día, o sin ninguna, todo responde como hoy: con la clase de las 18:00 y una autorización a las
    19:00, leer a las 19:35 da `ASISTENCIA_YA_REGISTRADA`. _(crítico)_
13. **[a] Dos seguidas (P-2).** Se marca una vez en cada clase: una sola lectura nunca registra dos. El 201 lleva `siguienteClase: { horaInicio, horaFin }` si otra sesión suya empieza justo al
    terminar esta y le quedan clases, para que recepción lo sepa. La segunda se puede marcar por búsqueda sin sacar al alumno del agua. _(crítico)_ (D-16)
14. **[a] Validaciones.** En una extra valen, en el orden de hoy: `ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA`, `PAGO_EN_VERIFICACION` o `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES`,
    `FUERA_DE_HORARIO` y `CLASE_CERRADA`. No se mira `CLASE_NO_INCLUIDA` ni el cupo: su lugar ya está tomado. A la misma hora gana la clase de su horario, después la recuperación de cierre, la extra y la
    recuperable: una sola asistencia y un solo descuento. _(crítico)_ (P-1 de 017)
    **Con el plan completo, la recuperable va antes que la recuperación de cierre y que la clase de su horario** (O1 y O2; Bryan, 27/12/2026): si a esa hora coinciden una recuperable agendada y una recuperación de cierre, o la clase normal (un cambio de horario posterior a agendar), o las dos, y la matrícula ya
    usó todas sus clases, el escaneo, la búsqueda y el registro posterior usan la recuperable: 201 con `recuperacionAgendada`, descuenta de su habilitación y no del plan, y el alumno entra. Vale también en el
    borde: quien usa su última clase más temprano ese día. Le quedan clases: el orden es el de hoy. Sin recuperable a esa hora: `SIN_CLASES_RESTANTES`, como hoy. A esa hora sigue
    habiendo una sola asistencia (la segunda lectura, `ASISTENCIA_YA_REGISTRADA`) y el registro posterior cubre la falta de esa hora, si la hay. La tarea de faltas no cambia. _(crítico)_ (RN-14, HU-36)
15. **[a] Reintentos y carreras.** La misma clave responde 200 con la misma asistencia y `claseExtra`; en otra clase del mismo día hace falta otra clave. Dos lecturas a la vez de la misma extra: 201 y
    `ASISTENCIA_YA_REGISTRADA`, un descuento. Marcar la de las 18:00 después (criterio 17) y la extra de las 19:00 a la vez, con una clase por usar: una entra y la otra, `SIN_CLASES_RESTANTES`. Quitar
    una extra y marcarla en el borde de su inicio: gana una. Sin 500 ni `40P01`. _(crítico)_
16. **[a] Al completar el plan.** Cuando una asistencia usa la última clase, las extras que aún no terminan se quitan en la misma transacción («Completó las clases del plan»), liberan su
    lugar y quedan auditadas. Las que ya faltó no cambian. Pasa igual al marcar, al registrar después y al autorizar otro horario.
    Una extra ya quitada **nunca tapa otra sesión** (F1, ronda 1): si después se agenda una clase recuperable en esa misma clase y fecha, la lectura, el registro posterior y la falta son los de la
    recuperable, y descuentan de su habilitación. Tampoco es la «próxima clase de hoy» ni la última (F2): solo dentro de su propia hora y sin otra sesión a esa hora responde `SIN_CLASES_RESTANTES`
    (criterio 15); fuera de ella, todo responde como si la extra no hubiera existido. _(crítico)_ (RN-11, RN-14)
17. **[a] Falta y registro posterior.** La tarea registra la falta de una extra terminada sin asistencia, con su clase, su hora y la matrícula de M, si le quedan clases, no está cerrada y no fue a otra
    sesión a esa misma hora. No descuenta: F vuelve a subir y S puede asignarle otra mientras dure el mes. Quien no va ni a su clase ni a la extra tiene dos faltas; ir a la extra no quita la falta de
    su clase. El registro posterior marca la extra con las reglas de hoy, descuenta y cubre solo esa falta. _(crítico)_ (D-08, D-16)
18. **[a] «Autorizar en otro horario» (020).** Una asistencia de hoy a **otra** hora ya no lo impide: quien fue a las 18:00 puede quedarse a una clase en curso a las 19:30 si S lo autoriza,
    hay lugar y le quedan clases; descuenta otra. A la misma hora, `ASISTENCIA_YA_REGISTRADA`, y dentro de una sesión suya, también una extra, `EN_SU_HORARIO`. Si se le autoriza en la mañana, en la
    tarde **puede** marcar su clase normal, y también registrarla después; si no va, no se le pone falta, como hoy (D-08). _(crítico)_ (HU-38, RN-30)

### 045a · Lo demás

19. **[a] Permisos.** Las tres rutas de clases extra piden `AGENDAR_RECUPERACION`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o con la del Superadmin, 401. Marcar y
    autorizar conservan los suyos. La matriz sigue en 29 filas y los inventarios de escrituras (011, 012) no cambian. `no-store`; `HEAD`, 404; un campo de más, 400. _(crítico)_ (sección 2.1, D-29)
20. **[a] Aislamiento.** Un alumno, una clase o una extra de B son el mismo 404 que lo que no existe. Una extra en A no deja marcar en B a la misma persona, ni ocupa cupo allá. La oferta, la ficha y
    los paneles no traen nada de B ni de otro alumno. `?academiaId=` no cambia nada. _(crítico)_ (D-23, D-14)
21. **[a] Idempotencia y auditoría.** Cada clase pedida lleva su clave. Repetir el pedido completo responde 200 con el estado actual, sin escribir ni quitar otra vez; una clave ya usada con otra clase,
    fecha o alumno, o un pedido que mezcla claves usadas y nuevas, 409 `CLAVE_YA_USADA`. `CLASES_EXTRA_ASIGNADAS` y `CLASES_EXTRA_QUITADAS` (entidad `matricula`) guardan quién, cuándo, la IP, el
    alumno, cada fecha y clase, y la causa si las quitó el sistema; sin DNI. _(crítico)_ (RN-22)
22. **[a] Cierres, horario y nivel.** a) Registrar un cierre quita las extras de su franja, como las agendadas (018, criterio 35), y F sube; anularlo no las devuelve. b) Si un cambio de horario o de nivel con
    horario agrega un día y hora en que ya tenía una extra, esa extra se quita en la misma transacción y no cuenta contra él al mirar el cupo. Las demás siguen. c) Cambiar solo el nivel no quita
    ninguna; las nuevas son del nivel nuevo. d) Una clase con extras por venir no se puede desactivar (DR-5 de 004). e) Liberar meses futuros y renovar no tocan las extras de M. f) La agenda
    de recuperables (018b) también admite otra clase el mismo día a otra hora: `ALUMNO_CON_SESION_ESE_DIA` pasa a `ALUMNO_CON_SESION_A_ESA_HORA`. _(crítico)_ (RN-33, HU-03, HU-36)
23. **[a] Lecturas.** `GET …/clases-extra` da el mes (`clasesTotales`, `clasesUsadas`, `restantes`, `enSuHorario`, `extras`, `porAsignar`, `hasta`) y las extras de M con su estado; la oferta, las
    clases que se pueden asignar de hoy a fin de mes, con su cupo por fecha. La asistencia del mes (recepción, panel y R5) marca `claseExtra: true` en asistencias y faltas; R4 las suma en
    `recuperando`; R11, el dashboard y la ocupación las cuentan en su día; **R13 no las lista**: están dentro del plan. El alumno las ve en `mi-panel/recuperaciones-agendadas` con `claseExtra: true`; el
    entrenador, en `mi-horario/recuperaciones`, solo con el nombre, la fecha y la hora (D-43 punto 16). Sin extras, nada cambia. _(prueba obligatoria)_ (RN-18)
24. **[a] Web, semilla y documentación.** a) En la ficha, «Clases del mes»: «Le quedan 12 · 5 en su horario · faltan programar 7», y «Asignar clases extra», con las semanas que quedan, los
    lugares libres por hora, un contador «5 de 7» y todo en un solo envío; cada extra con «Cambiar» y «Quitar». b) En el escáner, «Clase extra», y «También tiene clase de 19:00 a 20:00: vuelve a
    marcarla a esa hora». «Autorizar» sale también con «Ya registró su asistencia», como «Autorizar otra clase», y su aviso dice «Hoy también tiene su clase de 18:00 a 19:00: puede ir a las dos, y cada una
    descuenta una clase.». c) El panel del alumno muestra dos o más clases en un mismo día. d) E2E: S asigna dos, el alumno las ve, S marca las dos del mismo día y la ficha baja de dos en dos.
    `delfines` tiene un alumno con extras. `docs/arquitectura.md`, las guías, `CLAUDE.md` y los requerimientos (RN-16, HU-14, HU-38). _(prueba obligatoria; revisor lo demás)_

### 045b · Pase al mes siguiente

25. **[b] Es la clase recuperable de la 018, abierta a la secretaria.** `HABILITAR_CLASES_RECUPERABLES` pasa a `ADMIN` y `SECRETARIA`: los dos pasan clases y anulan un pase sin usos. No hay otra tabla
    ni otra ruta. `ENTRENADOR` y `ALUMNO`, 403. La matriz sigue en 29 filas. R13 sigue siendo solo del administrador y muestra quién pasó cada una. _(crítico)_ (D-43 punto 15; reemplaza RN-23, HU-35)
26. **[b] Cuántas y una sola vez.** Siguen las reglas de la 018a: desde el día 1, cuando el mes ya cerró; como mucho las no usadas (12 del plan y 9 usadas, 3); con motivo; un pase vigente por mes de
    origen. El 31/03 el mes que se puede pasar es febrero: quien solo tiene marzo recibe `SIN_CLASES_NO_USADAS` con motivo `SIN_MATRICULA`. El 01/04, `MES_NO_CERRADO` mientras marzo no cierre y 201 después.
    Una extra a la que faltó queda como no usada y se puede pasar. Una clase pasada que vence sin usarse se pierde: no se pasa otra vez, ni entra en las no usadas de abril. _(crítico)_ (RN-23)
27. **[b] Hasta cuándo valen (P-1).** `fechaLimite` va de hoy al **último día de M**. Las de marzo, pasadas en abril, hasta el 30/04: el 30/04 se acepta y el 01/05 responde
    `FECHA_LIMITE_NO_PERMITIDA` con `hasta` 2027-04-30. Hoy se aceptaba hasta el 31/05. Bordes con el proceso en `Asia/Tokyo`, en febrero de 2028 (hasta el 29/02) y de diciembre a enero. _(crítico)_
28. **[b] Sin exigir el mes siguiente.** Se puede pasar, agendar y marcar una clase pasada aunque no haya pagado abril (DR-8 de 018: ya la pagó), también con la cuenta del panel bloqueada (043a). No abre la
    cuenta ni reemplaza la mensualidad; su horario normal sigue rechazado. Con un permiso sin pago a esa misma hora, se marca la pasada y no se gasta el permiso (043b). _(crítico)_ (RN-15, DR-8 de 018)
29. **[b] Dos bolsas que no se mezclan.** Con abril pagado y 2 clases de marzo pasadas, una agendada descuenta de las 2 y nunca de las 12 de abril; F de abril no las cuenta. Las dos pueden caer el mismo
    día a horas distintas, y cada lectura descuenta de la suya. Dos pases a la vez de dos personas: 201 y `YA_HABILITADAS`; un pase y el cierre de mes, como en la 018a. _(crítico)_ (RN-24)
30. **[b] Auditoría.** Las de la 018a, ahora también con la secretaria como actor, su IP y el motivo. _(crítico)_ (RN-22)

### 045b · Avisos en pantalla

31. **[b] «Clases por completar» (P-4).** `GET /api/clases-por-completar` (`AGENDAR_RECUPERACION`) da dos listas, como mucho 200 cada una con `hayMas`: `esteMes`, los alumnos con F mayor que 0, de más a
    menos (nombre, nivel, `restantes`, `enSuHorario`, `extras`, `porAsignar`); y `mesPasado`, los que tienen clases no usadas de M−1 ya cerrado y sin pase vigente (nombre, nivel, `noUsadas`). F es la misma
    del criterio 4. Sin DNI, teléfonos ni montos; un `INACTIVO` no sale. No se envía ningún mensaje. _(crítico el acceso y el aislamiento; prueba obligatoria lo demás)_ (D-08, D-37)
32. **[b] El aviso del alumno (P-4).** `GET /api/mi-panel/clases-por-programar` da `{ hoy, hasta, porProgramar }`, solo del alumno de la sesión, y el panel dice «Te faltan programar 3 clases de marzo.
    Pídelas en recepción antes del 31 de marzo.»; con 0, nada. Con el alumno `INACTIVO`, `porProgramar: 0`. `ALUMNO` con alcance `PROPIO`; los demás roles, 403; con la cuenta bloqueada, el 403 de la 043a. `mi-panel` no cambia. _(crítico el acceso;
    prueba obligatoria lo demás)_ (D-14, HU-33)
33. **[b] Web.** El menú de recepción suma «Clases por completar», con «Este mes» y «Del mes pasado»; cada fila lleva a la ficha. En la ficha, «Habilitar» pasa a «Pasar clases de marzo», para los dos roles, con
    todas las no usadas y el último día del mes ya puestos, y el aviso de que la familia verá el motivo. _(prueba obligatoria)_
34. **[b] E2E, semilla y documentación.** La secretaria pasa 2 clases, agenda una, la marca y ve «Le queda 1 de 2 recuperables». `delfines` tiene a alguien en cada lista. `docs/arquitectura.md`, las
    guías y los requerimientos (RN-23, RN-24, HU-35, HU-36). _(prueba obligatoria; revisor lo demás)_

## Casos límite

- **Más extras que clases:** un cambio de horario, un cierre anulado o un «otro horario» pueden dejar más sesiones que clases por usar. F es 0, no se quita ninguna y vale el orden en que venga; al usar la
  última, las demás se quitan (16).
- **Recuperación de cierre asignada a la hora de una extra:** vale la recuperación; cuenta un solo lugar y la extra queda sin asistencia ni falta.
- **Cierre sin recuperar:** la clase cerrada ya cuenta en F y S puede cubrirla con una extra. Si después se asigna la recuperación, las dos quedan disponibles, sin pasar nunca del plan.
- **Extra para hoy, en una hora que aún no empieza:** se puede. Si ya empezó, es «Autorizar».
- **Tres clases el mismo día:** el sistema no pone tope; decide la secretaria.
- **Ninguna clase con lugar en lo que queda del mes:** no se asigna; el día 1 se pueden pasar.
- **Asistencias sin pago (043b):** quien no pagó M no tiene extras. Al pagar, las que asistió ya cuentan como usadas y F sale con el descuento.
- **Falta por registrar al terminar el mes:** la del 31/03 a las 20:00 se registra después de medianoche con la matrícula de marzo, como hoy.
- **La misma persona con dos matrículas de M:** no existe (índice de la 005).

## Reglas de negocio aplicables

- **D-43 punto 15:** clases extra asignadas por la secretaria, más de una por día, lo no usado se pierde y el pase con auditoría. **Reemplaza RN-16 y RN-23.** **P11:** todas las clases del plan desde el primer día.
- **D-33:** su idea vale ahora para todas: cada sesión tiene su asistencia, su descuento y su falta. Su punto 5 sigue: la recuperación de un cierre, que es de toda la clase, no se programa a propósito un
  día en que sus alumnos ya tienen clase.
- **RN-14:** cada asistencia descuenta una clase. **D-16 y D-11:** solo durante la clase; puntual o tarde contra cada una. **RN-11 y D-43 punto 9:** nunca más que el cupo de la hora.
- **DR-8 de 018:** una clase pasada no exige la mensualidad del mes. **D-08 y D-37:** los avisos se ven en pantalla.

## Contrato

| Método y ruta | Entrega | Permiso | Respuestas |
| --- | --- | --- | --- |
| `GET /api/alumnos/{id}/clases-extra` | a | `AGENDAR_RECUPERACION` | 200 `{ hoy, mes, clasesExtra }` (`mes` nulo sin matrícula de M); 404 |
| `GET /api/alumnos/{id}/clases-extra/oferta` | a | igual | 200 `{ hoy, hasta, dias: [{ fecha, clases: [{ id, horaInicio, horaFin, cuposRestantes, entrenador }] }] }`; 404 |
| `POST /api/alumnos/{id}/clases-extra` | a | igual | `{ asignar: [{ claseId, fecha, claveIdempotencia }], quitar: [id] }`, de 1 a 50 en total. 201 si asignó y 200 si no, con lo mismo que el primer `GET`; 400; 404; 409 del criterio 6 y 10 |
| `POST /api/asistencias/qr`, `/manual`, `/posterior` | a | sin cambios | `claseExtra: true` y `siguienteClase` (esta, solo en el 201 del marcado), solo si corresponden |
| `POST /api/asistencias/fuera-de-horario` | a | sin cambios | `ASISTENCIA_YA_REGISTRADA` solo a la misma hora |
| `…/asistencias?mes=`, `mi-panel/recuperaciones-agendadas`, R5 | a | sin cambios | `claseExtra: true` |
| `POST /api/clases-recuperables/{id}/recuperaciones` | a | sin cambios | `ALUMNO_CON_SESION_A_ESA_HORA` |
| `POST /api/alumnos/{id}/clases-recuperables`, `…/anulacion` | b | `HABILITAR_CLASES_RECUPERABLES`, también `SECRETARIA` | `hasta` del criterio 27 |
| `GET /api/clases-por-completar` | b | `AGENDAR_RECUPERACION` | 200 `{ hoy, mes, esteMes, mesPasado }` |
| `GET /api/mi-panel/clases-por-programar` | b | `VER_CARNET` (`PROPIO`) | 200; 401, 403, 404 |

- **Códigos nuevos (409):** `CLASES_EXTRA_DE_MAS`, `ALUMNO_CON_SESION_A_ESA_HORA` (reemplaza `ALUMNO_CON_SESION_ESE_DIA`) y el motivo `FUERA_DEL_MES`. `CODIGOS_RECHAZO_ASISTENCIA` no cambia.
- **Esquemas:** `recuperables.ts` y `asistencia.ts`, estrictos. **Eventos y correos:** ninguno. **Matriz:** cambia una celda (045b).

## Cambios al modelo de datos

- **045a.** `asistencias`: el único por hora (1). `recuperaciones_agendadas`: `matricula_id` nula con su llave `(academia_id, matricula_id, alumno_id)` y su índice, `clase_recuperable_id` nula, CHECK
  «exactamente una» y el único por alumno, clase y fecha (2). Nuevas versiones de `recuperaciones_agendadas_coherente` y `asistencias_recuperacion_coherente` (3). Sin tablas, tipos ni privilegios nuevos.
- **045b.** Ninguno: el tope de la fecha límite lo decide la API.
- **Datos existentes.** Todo lo guardado cumple las reglas nuevas, que son más amplias. No se convierte nada ni hay que recrear las bases. Un pase con fecha límite más lejana conserva su fecha.

## Fuera de alcance

- Que el alumno pida o elija sus clases extra desde su panel (D-14). Avisos por WhatsApp o correo (D-08, D-37).
- Extras de un mes futuro, y pasar clases antes de que cierre el mes o más de un mes adelante.
- Asignar extras a muchos alumnos a la vez, repetirlas cada semana o que el sistema elija las fechas.
- Cobrar o devolver dinero por clases no usadas.
- Poner una recuperación de cierre el mismo día que otra clase de sus alumnos (D-33 punto 5).
- Una clase extra, una recuperación u «otro horario» en una hora sin clase con entrenador (038 P-2 y P-3 de aquí).

## Impacto en especificaciones anteriores

- **009:** criterio 12, «una por día» pasa a «una por hora»; qué sesión se mira fuera de la ventana. **010c:** criterio 38, quien ya marcó hoy en su hora anterior puede marcar en la nueva.
- **017b y 018b:** `recuperaciones_agendadas` guarda también las extras; DR-9 de 018 cambia de «ese día» a «esa hora». **018a:** DR-2 (P-1) y DR-5, quién pasa y hasta cuándo.
- **020:** DR-2 y criterios 4 b, 8, 13, 25, 26 y 31. **034:** R4 y R5 las muestran; R13, no. **038:** la ocupación no cambia de regla: una extra es una agendada más de esa hora.
- **039:** cierra su riesgo «quien se inscribe a fin de mes no puede recuperar antes del día 1». **041:** el entrenador no gana ningún dato. **043:** sin cambios.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (045a|045b): …», antes del código. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa. Las rutas son de `backend/test/integracion/`, salvo
las dos últimas.

| Archivo | Entrega | Qué cambia y por qué |
| --- | --- | --- |
| `asistencia/tabla-checks-unicos.test.ts` | a | El choque es por hora y con el nombre nuevo; a horas distintas se acepta |
| `asistencia/tabla-modelo.test.ts`, `clases-particulares-sesion/modelo-asistencia-catalogo.test.ts` | a | Nombre y columnas del único |
| `recuperaciones/ronda1-una-por-dia-base.test.ts` | a | Igual, y el caso `NORMAL` con `NORMAL` o `FUERA_HORARIO` |
| `recuperaciones/ronda1-una-por-dia.test.ts` | a | El caso de las 17:00 y las 18:00 suma `siguienteClase` a la primera respuesta |
| `mensualidades/horario-asistencia.test.ts` | a | «Si ya marcó hoy en la clase anterior»: la nueva, a otra hora, se marca |
| `fuera-de-horario/orden-validacion.test.ts` | a | Paso b: solo a la misma hora |
| `fuera-de-horario/registro-descuento.test.ts` | a | Criterio 8: el registro posterior de su clase responde 201. La segunda autorización a la misma hora y la falta no cambian |
| `fuera-de-horario/existente.test.ts` | a | Autorizada a las 17:00 (o sembrada a las 19:00) y su clase de las 18:00: se marca, también después. Los casos de faltas no cambian |
| `fuera-de-horario/concurrencia-alumno.test.ts` | a | Autorización con marcado o con registro posterior de otra hora: las dos entran, dos descuentos |
| `fuera-de-horario/idempotencia.test.ts` | a | Registro posterior con clave nueva después de la autorizada: 201 |
| `agenda/agendar.test.ts` | a | El grupo `ALUMNO_CON_SESION_ESE_DIA` y su orden: por hora y con el código nuevo |
| `agenda/modelo-tabla.test.ts` | a | El único, `clase_recuperable_id` nula, la columna y la llave nuevas |
| `recuperables/permisos.test.ts` | b | La secretaria puede pasar y anular |
| `recuperables/habilitar.test.ts`, `recuperables/habilitar-bordes-lima.test.ts` | b | `hasta` es el fin de M (P-1). Con otra respuesta, no cambian |
| `packages/contratos/src/permisos.test.ts` | b | La celda de la secretaria; siguen 29 filas |
| `e2e/pruebas/clases-recuperables.spec.ts` | b | La secretaria sí ve el botón de pasar y «Anular»; el botón y el diálogo cambian de nombre (33); la fecha límite, dentro de M |

**No cambian, aunque hablen de «una por día»:** `asistencia/una-por-dia` y `orden-validaciones` (repiten la misma clase), `agenda/una-por-dia`, `recuperaciones/marcar`, `dia-y-hora/*`,
`asistencia-sin-pago/a-modelo` (sus filas son de la misma hora), las listas de privilegios y las que cuentan 29 filas.

**No protegidas que se ajustan:** `asistencia/dominio/sesiones.test.ts` y `autorizacion.test.ts`, `recuperables/dominio/agenda.test.ts` y `meses.test.ts`, `Agenda.test.tsx`, `Recuperables.test.tsx`,
`FueraDeHorario.test.tsx` y `Asistencia.test.tsx`.

## Riesgos aceptados

- **Las extras de una sola fecha restan lugar a las inscripciones del mes en ese día y hora** (038: cuenta el día con más). Se nota en las últimas semanas, cuando casi nadie se inscribe en M.
- **Una familia reserva lugares y no va.** El lugar queda tomado hasta que pasa la clase. Lo limita F: nunca más extras que clases por usar.
- **La secretaria pasa clases sin aprobación.** Lo pide D-43. Quedan el motivo, la auditoría y R13, que solo ve el administrador.
- **Clases pasadas de quien no renovó:** ocupan lugar en abril sin una mensualidad de abril. Es DR-8 de la 018; con más personas pasando clases, puede pasar más seguido.
- **Dos lecturas por dos clases seguidas:** si nadie marca la segunda, queda como falta hasta que se registre después (P-2).

## Decisiones

Técnicas; la alternativa descartada está en `plan.md`.

- **DT-1.** Una clase extra es una fila de `recuperaciones_agendadas` con la matrícula de M: cupo, marcado, faltas, cierres y paneles ya saben leerla.
- **DT-2.** Su asistencia es `RECUPERACION`, sin un tipo nuevo; se reconoce por su fila. Descuenta de la matrícula, no de una habilitación.
- **DT-3.** «Una por hora» en la base y en todas las vías, sin excepciones por tipo.
- **DT-4.** F se calcula en cada lectura con una sola función; no se guarda ninguna bolsa de extras.
- **DT-5.** Al completar el plan, o si la hora pasa a su horario, las extras se quitan de verdad, no se ignoran al leer.
- **DT-6.** Un solo `POST` asigna, mueve y quita, todo o nada. Quitar no pide motivo: la causa queda como texto fijo. Lo que quita el sistema (cierre, cambio de horario o de nivel, plan completo) se audita igual, como `CLASES_EXTRA_QUITADAS`.
- **DT-7.** El pase es la habilitación de la 018a; cambian el permiso y el tope de la fecha.
- **DT-8.** Se reutiliza `AGENDAR_RECUPERACION`: son las mismas dos celdas.
- **DT-9.** Autorizar otro horario suma una clase y no reemplaza la del día, pero tampoco deja falta: D-43 permite las dos y D-08 mantiene la excepción.

## Preguntas respondidas

Bryan aprobó las cuatro propuestas el 26/12/2026. No quedan preguntas abiertas.

- **P-1. Las clases que se pasan al mes siguiente, ¿hasta qué día se pueden usar?** Ejemplo: a Ana le sobraron 3 de marzo y se las pasan en abril. A) Hasta el 30 de abril. B) Hasta el 31 de mayo, como permite hoy el
  sistema al administrador. **Propuesta: A.** Dijiste «al mes siguiente», y así no se juntan clases de varios meses. Al pasarlas se puede poner una fecha más corta. (Criterio 27.)
- **P-2. Si un alumno tiene dos clases seguidas, ¿se marca una vez o dos?** Ejemplo: Luis nada de 6 a 7 y de 7 a 8 de la noche. A) Dos veces: al llegar, y otra a las 7; recepción puede hacerlo buscando su nombre,
  sin sacarlo del agua. B) Una sola al llegar, y el sistema cuenta las dos. **Propuesta: A.** Con B, si se va a las 7 se le descuenta una clase que no hizo. La pantalla avisa al marcar la primera que tiene otra
  enseguida. (Criterio 13.)
- **P-3. ¿A qué clases se puede mandar a un alumno como extra?** Ejemplo: María es Básico y el jueves a las 5 solo hay clase de Intermedio. A) Solo a clases de su nivel que ya tengan entrenador. B) A cualquier hora
  con lugar, aunque no haya profesor de su nivel. **Propuesta: A.** Es la regla que aprobaste para las recuperaciones, y evita un alumno en el agua sin nadie a cargo. Si un día hace falta otra, está «Autorizar en
  otro horario». (Criterio 6.)
- **P-4. ¿Quién debe ver el aviso de que faltan clases por programar?** A) Solo recepción, en una lista de alumnos con clases por completar. B) Recepción y también la familia, en su panel: «Te faltan programar 3
  clases de marzo. Pídelas en recepción antes del 31 de marzo». **Propuesta: B.** Las pagaron y se pierden al terminar el mes; avisar antes evita reclamos después. El sistema no manda mensajes: se ve al entrar.
  (Criterios 31 y 32.)
