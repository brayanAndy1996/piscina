# 038 · Cupo por hora de la piscina y planes en la inscripción

- **Historias y requerimientos:** HU-01 y HU-02 (formulario, días y horario con cupo), HU-03 (cambio de horario), HU-12
  (renovación con prioridad), HU-13 a HU-15 (asistencia y faltas), HU-17 (clases), HU-18 (horario del entrenador), HU-32
  (dashboard), HU-36, HU-38 y HU-41 (recuperaciones y otro horario), sección 10 (R4 y R11); RN-08, RN-09 a RN-11, RN-14 a
  RN-16, RN-18, RN-24, RN-28, RN-30, RN-33; D-06, D-23, D-31, D-33, D-40 y **D-43** (puntos 2, 5, 8 y 9; P3, P4).
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43). Va después de la
  [037](../037-ajustes-inscripcion-y-panel/ajustes.md) (parte del orden datos → apoderado → ficha y del borrador versión 2)
  y de la 034b (R11 ya en `main`), y antes de la 039.
- **Ruta crítica:** sí. Aforo y reservas, asistencia, aislamiento entre academias y entrada pública.
- **Estado:** aprobada por Bryan el 22/12/2026, con las tres entregas y las propuestas de P-1 y P-2. Empieza con la 037 en `main`.

## Objetivo

La piscina tiene un cupo por hora (por ejemplo, 50 a las 7:00) que comparten todos los niveles y planes, y no un aforo por
clase. Con esta historia el administrador escribe ese cupo, el alumno guarda **un día y una hora**, y puede inscribirse aunque
todavía no exista la clase con su entrenador: se une sola cuando se crea. El formulario público empieza por «¿A quién
inscribes?», muestra todos los planes y pide primero los días y después una sola hora.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **038a · Día y hora del alumno** | `matricula_horarios` reemplaza a `matricula_clases`; la clase se une sola; asistencia, faltas, cierres, paneles y reportes con un horario sin clase; horas de 6:00 a 21:00 y sin domingos. **El aforo por clase y los contratos de entrada no cambian** | 1 a 15 | Sí |
| **038b · Cupo por hora** | Tabla «Cupos por hora», bloqueo por hora, todas las vías con `horario` en vez de `claseIds`, sin aforo por clase, dashboard, R4 y R11 por hora, y el paso del plan con días y una sola hora | 16 a 43 | Sí |
| **038c · Formulario** | «¿A quién inscribes?» primero, sin «¿Desde cuándo?», el mes dentro del plan, todos los planes | 44 a 52 | En parte |

Cada una con su PR y hasta 3 rondas. Por qué tres y no dos (DT-1): la 038a cambia el modelo sin cambiar ninguna regla de cupo,
así que casi todas las pruebas protegidas de hoy la vigilan; después la 038b cambia la regla sobre un modelo ya probado. Una
sola entrega con las dos cosas cambiaría a la vez el código y las pruebas que lo comprueban.

## Definiciones

Se reutilizan «ahora», hoy, M, M+1, ventana y titular de prioridad (010), meses de inscripción (031), reserva de 24 horas
(005, 010d) y clase vigente en el mes X (031a). «Matrícula que ocupa»: `VIGENTE`, o `RESERVADA` sin vencer (005). Además:

- **Horario de una matrícula:** sus filas de `matricula_horarios`: día (1 lunes a 6 sábado), hora de inicio y nivel (el del
  alumno cuando se escribió).
- **Clase unida** a una fila del horario: la clase activa del mismo nivel, día y hora, vigente en el mes de la matrícula.
  Hay como mucho una (índice único del bloque, 004). No se guarda: se calcula al leer, en la vista `horarios_con_clase`.
- **Sin entrenador asignado:** una fila del horario sin clase unida (P4).
- **Cupo de la hora h:** el que escribió el administrador, igual de lunes a sábado. Sin escribir, la hora está **cerrada** y
  vale 0 para quien quiere entrar.
- **Extras del día D a la hora h:** recuperaciones agendadas `AGENDADA` de D (018b), asistencias `FUERA_HORARIO` de D (020)
  y, por cada recuperación de cierre vigente de D (017b), los alumnos afectados de su clase (P-1, 30 b); de clases o sesiones que
  empiezan a la hora h. Las clases particulares no cuentan.
- **Ocupación de (d, h) en el mes X:** las matrículas que ocupan de X con (d, h) en su horario, de cualquier nivel y plan, más
  el mayor número de extras de un mismo día de X que cae en d, desde hoy.
- **Ocupación del día D a la hora h:** las matrículas que ocupan del mes de D con (día de D, h), más los extras de D.
- **Reservas de (d, h) para M+1:** alumnos (no `CLIENTE`) con la matrícula de M `VIGENTE` y (d, h) en su horario, sin una
  matrícula de M+1 que ocupe (la D-06 de hoy, por hora y no por clase).
- **Cupo libre de (d, h) en X:** cupo − ocupación; en M+1, para quien no es titular de (d, h), también − reservas.
- **Inscritos de la hora h:** la mayor ocupación de (d, h) entre los seis días y los meses desde M.

## Criterios de aceptación

### 038a · Día y hora del alumno

1. **[a] Tabla.** Dadas las migraciones, entonces existe `matricula_horarios` (columnas, llaves e índices en «Cambios al
   modelo») y ya no existe `matricula_clases`. RLS activada y forzada con la forma del criterio 132 de 001; el rol de la app
   tiene `SELECT`, `INSERT`, `DELETE` y `UPDATE (nivel, nivel_desde)`. Rechaza con 23514 un día fuera de 1 a 6, una hora que no es un
   bloque de 06:00 a 20:00 y agregar, quitar o cambiar filas de una matrícula `FINALIZADA` o `CANCELADA` (el trigger de 010c,
   con el mismo `FOR SHARE`). En el contexto de A no se leen, escriben ni borran filas de B. _(crítico)_ (D-23)
2. **[a] Vista.** `horarios_con_clase` (con `security_invoker = true`) devuelve una fila por cada fila del horario con
   `clase_id` y `entrenador_id`, o nulos si no hay clase unida. Prueba con la misma tabla de casos de `claseVigenteEnMes` (031a,
   criterio 2: sin fechas, solo inicio, solo fin, un mes, el mes anterior y el siguiente, cambio de año, inactiva): la vista y
   la función pura dan lo mismo. Con A y B que tienen el mismo nivel, día y hora, un horario de A nunca se une a una clase de
   B, tampoco leído por el dueño de las tablas. _(crítico)_ (P4, D-23, D-40)
3. **[a] Se une sola.** Dado un alumno `BASICO` con el lunes 07:00 en su matrícula vigente de M y sin clase, entonces su
   horario sale sin entrenador; y, sin escribir en la matrícula:
   - a) el administrador crea la clase `BASICO` lunes 07:00 con E1: la siguiente lectura lo muestra con E1, y E1 lo ve entre
     sus alumnos (012);
   - b) la clase creada es `INTERMEDIO`, de otro día u otra hora, o vigente solo desde M+1: sigue sin entrenador en M;
   - c) el `PATCH` cambia el entrenador de E1 a E2: pasa a E2 (como hoy, 012 DR-4);
   - d) la clase vigente solo en M: su matrícula de M+1 con el mismo horario sale sin entrenador;
   - e) la vigencia se amplía a M+1, o una clase inactiva de ese bloque se reactiva: se une.

   _(crítico)_ (P4, RN-18)
4. **[a] Clases con alumnos.** Los inscritos de una clase son las matrículas unidas a ella desde M, más sus agendadas y
   autorizadas desde hoy. Siguen iguales: desactivarla con inscritos, 409 `CLASE_CON_INSCRITOS` (DR-5 de 004); una vigencia que
   deja fuera un mes con inscritos **de esa clase**, 409 `VIGENCIA_CON_INSCRITOS` (031a); el nivel, el día y la hora no se
   cambian (DR-4 de 004). Un horario sin entrenador de un mes que la clase no cubre no cuenta como inscrito suyo. _(crítico)_
5. **[a] Lo demás no cambia.** Con todas las filas unidas a una clase, la oferta, la cotización, el envío, la renovación, el
   cambio de horario y de nivel, los cobros, el cupo por clase, los paneles y los reportes responden lo de hoy, con los mismos
   cuerpos (`claseIds` sigue en los contratos). Las pruebas protegidas de hoy pasan sin más cambios que las utilidades que
   siembran y las listas de «Pruebas protegidas». _(crítico)_
6. **[a] Asistencias y faltas.** `asistencias` e `inasistencias` suman `nivel` y `hora_inicio` (la de la sesión: la de la
   clase o la del horario; en una recuperación de cierre, la de la recuperación) y `clase_id` pasa a admitir nulo. Una
   asistencia de grupo exige matrícula, nivel y hora; una `PARTICULAR` lleva los tres nulos; `RECUPERACION` y `FUERA_HORARIO`
   exigen `clase_id` (23514 en los demás casos). La falta es única por alumno, fecha y hora. Los triggers de cierre comparan
   con `hora_inicio` de la fila, también sin clase: una asistencia normal sin clase dentro de un cierre vigente, 23514.
   _(crítico)_
7. **[a] Marcar sin clase.** Dado un alumno con el lunes 07:00 sin entrenador, la mensualidad al día y clases por usar, cuando
   se marca por QR o a mano a las 07:05, entonces 201 `PUNTUAL`, descuenta una clase y la fila queda con `clase_id` nulo, nivel
   y hora 07:00; la respuesta lleva `clase.id: null` y la pantalla dice «Sin entrenador asignado». Valen igual los rechazos de
   009 en su orden (fuera de horario, vencida, sin clases, ya registrada, cerrada), la tolerancia, el doble clic, el registro
   posterior y su auditoría. Si la clase se crea entre dos marcados, no se registra dos veces. _(crítico)_ (P4, RN-14 a RN-16)
8. **[a] Faltas sin clase.** La tarea registra la falta de quien no marcó en un horario sin entrenador, con las condiciones de
   009b y 010c. Con la falta de las 07:00 ya registrada sin clase, si se crea la clase y la tarea vuelve a correr, no hay otra
   fila. Una falta cubierta, P-1 («una por hora», 017b) y las agendadas no cambian. Bordes: la sesión de 20:00 a 21:00 del
   31/12, con el proceso en `TZ=Asia/Tokyo`, es del 31/12 en Lima. _(crítico)_ (D-08, D-16)
9. **[a] Historia fija.** Una asistencia o falta guardada sin clase sigue sin clase después de crearla: lo que se une es el
   horario del alumno, no lo ya registrado. Cambiar o crear clases no cambia filas de `asistencias` ni de `inasistencias`.
   _(prueba obligatoria)_ (DT-5)
10. **[a] Cierres.** El detalle de un cierre (017a) suma `horariosSinClase`: `{ nivel, diaSemana, horaInicio, horaFin,
    alumnos }` de los horarios sin entrenador afectados; no llevan recuperación hasta que exista su clase. Al crearla, pasa a
    `clases` con sus alumnos y se le puede asignar la recuperación. `clasesAfectadas` y `clasesSinRecuperacion` cuentan solo
    clases. El alumno ve el cierre de su horario sin clase con `recuperacion: null`. _(crítico)_ (RN-33, D-23)
11. **[a] Quién ve al alumno sin entrenador.** Un alumno cuyos horarios están todos sin clase no sale en el panel, la ficha,
    la asistencia de hoy, las evaluaciones ni las fotos de ningún entrenador: 404, como un alumno ajeno. Con uno unido a E1 y
    otro sin clase, E1 ve solo lo de su clase. _(crítico)_ (RN-18, 012; la visibilidad para todos es de la 041)
12. **[a] Las demás lecturas.** El carnet, el seguimiento, la bandeja de verificación, el ticket, el panel del alumno, el
    listado de mensualidades y R7 muestran el día y la hora también sin clase, con `id: null` donde hoy hay un id de clase. R5
    los incluye. R4 los muestra como sesiones con `clase.id: null` y `entrenador: null`; un filtro por clase o por entrenador
    no los trae, y el entrenador (`SUS_CLASES`) tampoco los ve. R4 sigue cuadrando con las asistencias (034, criterio 17).
    La lista por clase (025, criterio 28) de una clase **inactiva** trae las matrículas de su nivel, día y hora, aunque la vista
    ya no las una (DT-13). En R4, una sesión sin clase lleva `aforo` y `porcentajeOcupacion` en `null`, no suma aforo a los totales
    y no entra en `porClase`, que es por clase. El porcentaje total usa solo las sesiones con aforo y es `null` si ninguna lo
    tiene (desde la 038b el porcentaje es el del criterio 36, por hora; sin sesiones no hay contra qué medir y es `null`). Las ofertas de horario, renovación y cambio de nivel (010, 029) traen también las
    filas sin clase del horario actual, con `id: null`, para que la web no las pierda. _(crítico)_
13. **[a] Cambio de nivel.** Aprobar una recomendación (013) o cambiar el nivel sin horario (029, 2.9) no toca el nivel de las
    filas: el alumno sigue en su clase de antes. Un cambio de horario (010c) o de nivel con horario (029) deja **todas** las
    filas de esa matrícula con el nivel vigente; una fila que conserva día y hora solo cambia `nivel` y no `agregada_en`, así
    que no pierde ninguna clase del mes. _(crítico)_ (HU-21)
    **13 b (rondas 1 y 2).** Un alumno recupera cada cierre **una sola vez**, también si cambia de nivel, de día o de hora, haya
    pasado ya el día cerrado o no. Al cambiar el `nivel` de una fila que conserva día y hora, `nivel_desde` queda en «ahora»
    (nulo si nunca cambió). La recuperación de la clase de una fila es suya solo si, además de lo de hoy (la ocurrencia cerrada
    es posterior a `creado_en` y a `agregada_en`): **(1)** empieza después de `agregada_en` y de `nivel_desde`, si los hay; y
    **(2)** no tiene ya una asistencia o una falta de la recuperación de ese mismo cierre con otra clase, salvo que esa otra
    clase sea la de otra fila que sigue en su horario. Las dos valen siempre, sin mirar `nivel_desde` para (2). Si no es suya:
    no se puede marcar (como quien no tiene clase), no genera falta ni cuenta en el detalle del cierre. Su panel sí muestra el
    cierre si la clase cerrada es de su horario, con `recuperacion: null` (ronda 3, F1; se construye en la 038b). Además,
    con cualquier asistencia de grupo a la misma fecha y hora (normal, recuperación u otro horario), otra marca responde 409 de
    ya registrada y no descuenta, aunque sea de otra clase. _(crítico)_ (DT-15, P-1 de 017b)
14. **[a] Días y horas (P3).** Los bloques van de `06:00` a `20:00` (el último termina a las `21:00`) y los días, de 1 a 6, en
    los planes, las clases, el lote, los cierres por franja (06:00 a 21:00), las recuperaciones de cierre y las clases
    particulares, en el contrato (400) y en la base (23514). `05:00`, `21:00` y el día 7 se rechazan. Un plan tiene de 1 a 6
    veces por semana. Una particular en domingo, 400 en `fecha`; una recuperación de cierre en domingo, 409 con `motivo:
    'DOMINGO'` (después de `PASADO` y antes de los demás motivos). Un cierre de todo el día en domingo se acepta y no afecta nada. _(crítico en la base y la entrada pública)_
    (P3; cambia RN-09 y DR-1 de 004)
15. **[a] Web y documentación.** Los formularios de planes, clases, cierres, recuperaciones y particulares ofrecen las horas y
    días nuevos. `docs/arquitectura.md` explica la tabla, la vista, la regla «una clase se busca con `horarios_con_clase`,
    nunca por un id guardado en la matrícula» y los consumidores; la guía de Windows, que hay que recrear la base de desarrollo
    si tiene clases, planes o particulares en domingo. _(prueba obligatoria la web; revisor lo demás)_

### 038b · Cupo por hora

#### Cupo y bloqueo

16. **[b] Tabla.** `cupos_por_hora`: una fila por academia y hora, `cupo` de 1 a 500 o nulo (cerrada). RLS forzada; la app
    tiene `SELECT`, `INSERT` y `UPDATE (cupo, actualizado_por, actualizado_en)`, sin `DELETE`. 23514 con un cupo fuera de rango
    o una hora que no es un bloque; 23505 con la hora repetida; 23503 con `actualizado_por` de otra academia. `clases` pierde
    la columna `aforo`, su CHECK y su privilegio. _(crítico)_ (D-43 punto 9, D-23)
17. **[b] Leer y escribir los cupos.** `GET /api/configuracion/cupos-por-hora` responde las 15 horas en orden con `horaInicio`,
    `horaFin`, `cupo` (o `null`) e `inscritos`. `PUT` con `{ cupos: [{ horaInicio, cupo }], confirmarCupoMenor? }` (de 1 a 15
    horas, sin repetir; estricto) escribe solo esas, todo o nada, en una transacción: actor vigente → consultivo
    `cupos-por-hora:{academia}` → `bloquearHorasParaCupo` → contar → escribir → auditar. Responde 200 con lo mismo que el `GET`.
    Sin cambios, 200 sin escribir ni auditar. Dos `PUT` a la vez: los dos 200, nunca 500, y auditorías encadenadas. `0`, `501`,
    `50.5`, `"50"`, `07:30`, `21:00` o una hora repetida, 400. _(crítico)_
18. **[b] Permisos y aislamiento.** Las dos rutas exigen `CONFIGURAR_PLANES_HORARIOS_AFORO`: solo `ADMIN`; los demás roles, 403;
    sin sesión o solo Superadmin, 401; clave pendiente y academia suspendida, como en 002. `MATRIZ_PERMISOS` no cambia. Con A
    y B: el cupo, los inscritos, la ocupación y los bloqueos de A solo miran filas de A; B a la misma hora no espera a A ni
    cambia su cupo; `?academiaId=` no cambia nada. _(crítico)_ (sección 2.1, D-23, D-29)
19. **[b] Bajar el cupo o cerrar una hora.** Con `inscritos` 30 a las 07:00: `cupo: 25` o `cupo: null` sin confirmar, 409
    `CUPO_MENOR_QUE_INSCRITOS` con `detalles.horas: [{ horaInicio, inscritos }]` (todas las que fallan) y nada escrito; con
    `confirmarCupoMenor: true`, 200 y auditoría con `inscritos` y `confirmacion`. Después nadie pierde su lugar: siguen
    marcando, sus pagos se aprueban y sus faltas se registran; nadie nuevo entra a esa hora por ninguna vía hasta que la
    ocupación baje del cupo. Renovar sigue la regla de hoy (010, criterio 44): los titulares compiten por lo que quede.
    Abrir una hora cerrada con un cupo menor que sus inscritos también pide confirmar; enviar el mismo valor, no.
    _(crítico)_ (D-43 punto 9, DR-5 de 004)
20. **[b] Bloqueo por hora.** `bloquearHorasParaCupo(tx, horas)` bloquea con **una** sentencia (`… WHERE academia_id =
    tx.academiaId AND hora_inicio = ANY(…) ORDER BY hora_inicio FOR UPDATE`) y devuelve el cupo de cada hora pedida (0 si no
    hay fila o es nulo). Horas repetidas no cambian nada; una lista vacía no ejecuta sentencia. Dos transacciones con `[07,
    18]` y `[18, 07]` terminan las dos. Toda operación que ocupa, libera o mueve cupo la llama una sola vez, con todas las
    horas que toca, antes de contar y de leer «ahora» (tabla de `plan.md`). _(crítico)_
21. **[b] Ocupación por hora.** Con cupo 3 a las 07:00 y tres alumnos del lunes 07:00 de niveles y planes distintos (uno sin
    clase unida), entonces el lunes 07:00 tiene 0 libres y el martes 07:00, 3. Una reserva vencida no cuenta; una en
    verificación, sí. Un extra del lunes 14/12 resta un lugar en el lunes 07:00 de diciembre y no en enero, y deja de contar
    el 15/12. Una particular a las 07:00 no cuenta. La agenda y la autorización cuentan **todos** los extras del día (hoy la
    agenda no contaba las autorizadas). _(crítico)_ (D-43 punto 9)
22. **[b] Prioridad (D-06).** Las reservas para M+1 son por día y hora, sin importar el nivel, el plan ni si hay clase. Con
    `RELOJ` fijo el 28/12/2026, cupo 20 a las 07:00 y 18 titulares del lunes: dos inscripciones nuevas para enero entran y la
    tercera recibe `SIN_CUPO`; un titular renueva el lunes 07:00 con otro plan o con nivel nuevo y conserva su lugar; el
    01/01 a las 00:00:00.000 de Lima se liberan los que nadie renovó. _(crítico)_ (D-06, D-40 punto 3)

#### Vías que escriben

23. **[b] Un solo contrato de horario.** `horarioElegidoSchema`: lista de 1 a 6 `{ diaSemana, horaInicio }`, un elemento por
    día (400 con dos del mismo día), estricto. Reemplaza a `claseIds` en la cotización, el envío, la renovación (cotización,
    efectivo y comprobante), el cambio de horario y el cambio de nivel; un cuerpo con `claseIds` responde 400. `validarHorario`
    (pura) exige tantos días como `vecesPorSemana`, en los días y franjas del plan: 409 `SELECCION_NO_VALIDA` en `…horario` o
    `…horario.{i}`. `SIN_CUPO` lleva `detalles.horas: [{ diaSemana, horaInicio }]` en el orden pedido; una hora cerrada es
    `SIN_CUPO`. Las auditorías y las comparaciones de idempotencia usan `horario` ordenado. _(crítico)_
24. **[b] Inscripción.** `GET /api/a/{nombreCorto}/inscripcion?mes=X` trae `horas`: por cada día y hora abierta,
    `{ diaSemana, horaInicio, cuposRestantes }` para una inscripción nueva en X, también con 0; ya no trae `clases` ni ningún
    dato de entrenador o de ocupación. El envío decide con las horas bloqueadas; guarda una fila de horario por día con el
    nivel elegido. Funciona sin ninguna clase creada: con cupos y un plan, 201, se paga y queda «Sin entrenador asignado».
    _(crítico)_ (puntos 5, 8 y 9; P4)
25. **[b] Una sola hora en público.** Un envío sin sesión de recepción con dos horas distintas responde 409
    `SELECCION_NO_VALIDA` en `inscripcion.horario` («Elige una sola hora para todos los días.»), sin escribir. Con sesión de
    `ADMIN` o `SECRETARIA` de esa academia (la señal de hoy, 007 criterio 34), 201. Una sesión de otra academia, de un
    entrenador o de un alumno no da ese permiso. La cotización no lo comprueba. _(crítico)_ (punto 8)
26. **[b] Pago después de un rechazo.** Pagar o subir otro comprobante de una solicitud rechazada vuelve a pedir el cupo de sus
    horas (007, 010d): sin lugar, 409 `SIN_CUPO` sin pago, archivo, caja ni auditoría. Que su clase esté inactiva o fuera de
    vigencia ya no lo impide (queda sin entrenador): cambia los criterios 8 y 8 b de 031. _(crítico)_ (RN-28)
27. **[b] Renovación y cambio de horario.** Las ofertas traen `horas` con `diaSemana`, `horaInicio`, `horaFin`,
    `cuposRestantes` (sin contar su propio lugar) y `conPrioridad`, solo de los días y franjas del plan. Se pueden poner horas
    distintas por día. En el cambio, el cupo se comprueba solo en las horas que entran; las que se quedan no, aunque la hora
    esté cerrada o pasada de cupo. `conPrioridad` de la renovación registrada es una lista de día y hora. _(crítico)_ (HU-03,
    HU-12, RN-08)
28. **[b] Cambio de nivel directo.** Con `horario`, las filas toman el nivel nuevo. Conservar los mismos días y horas nunca
    responde `SIN_CUPO` (el cupo es de todos los niveles) y une al alumno a la clase del nivel nuevo si existe. El resto de los
    criterios 2.2 a 2.7 de 029 sigue. _(crítico)_ (HU-21)
29. **[b] Recuperación agendada y otro horario.** Se siguen dando en una clase con entrenador (P-2), y exigen lugar en la
    **hora** de esa clase ese día: ocupación del día < cupo (con las reservas si es de M+1). Si no, `SIN_CUPO`; una hora
    cerrada, igual. La oferta de la agenda no ofrece un día y hora que ya están en el horario del alumno. _(crítico)_ (RN-24,
    RN-30)
30. **[b] Recuperación de un cierre (P-1).** Asignar o cambiar la recuperación de una clase exige que sus alumnos afectados
    quepan en la hora destino ese día: `ocupación del día (sin contar esta recuperación) + afectados ≤ cupo` (con las reservas
    si es de M+1); si no, 409 `SIN_CUPO`, sin escribir. Desde ahí cuenta como extra. Toma `bloquearHorasParaCupo` después del
    consultivo de cierres. Cambiar solo por lo mismo que ya hay sigue siendo 200 sin escribir. _(crítico)_ (RN-33)
    **30 b (rondas 1 a 3).** Los afectados de una recuperación cuyo cierre es de M+1 son, hasta que M+1 empieza, los que ya
    tienen matrícula de M+1 en la clase cerrada **y** los titulares de esa clase que aún no renuevan (reservas de su día y hora
    cuyo nivel actual, `alumnos.nivel`, es el de la clase). Cuentan así siempre: al asignar o cambiar cualquier recuperación y
    después, como extras de esa fecha, para toda vía y toda lectura. Un alumno cuenta una sola vez por fecha y hora, aunque sea a la
    vez afectado y reserva de la hora destino. Un titular que **renueva** su propio (d, h) nunca recibe `SIN_CUPO` por la
    recuperación de un cierre: para él la ocupación no cuenta esos extras (sí los demás); en el cambio de horario o de nivel de
    quien ya tiene la matrícula de ese mes, sí cuentan. Con cupo 2 a las 10:00 y el miércoles 06/01 cerrado: con 2 titulares del
    jueves 10:00 y 2 del miércoles 12:00, asignar el jueves 07/01 a las 10:00 responde 409; sin titulares del jueves, 200, y
    desde ahí otra clase con 2 titulares no cabe en esa fecha (409) y una inscripción nueva al jueves 10:00 de enero recibe
    `SIN_CUPO`; y si 2 personas nuevas entran a la clase cerrada después de asignarla, los titulares del jueves renuevan igual,
    201. Quien ya renovó y cambia de horario o de nivel hacia una hora que recibe la recuperación de un cierre de ese mes se mide
    como alguien nuevo: también se le restan las reservas (en las demás horas sigue la regla de 010). Toda vía lee matrículas, reservas
    y extras en **una** sola sentencia después de bloquear: un alumno que pasa de una cuenta a otra en ese instante (se rechaza su
    pago, renueva) nunca queda fuera de todas. _(crítico)_ (D-06)
31. **[b] Clases sin aforo.** Crear, crear en lote y editar clases ya no llevan `aforo` ni `confirmarAforoMenor` (400 si vienen)
    y las respuestas no lo traen. Una clase se puede crear en una hora cerrada o llena: no da cupo. El `PATCH` toma primero la
    hora de la clase y después su fila, siempre. RN-10 sigue: varios niveles a la vez, cada clase con su entrenador, y los
    choques del bloque de 004. _(crítico)_
32. **[b] Último cupo a la vez.** Con cupo libre 1 en (lunes, 07:00) y sin depender de tiempos (la prueba tiene tomada la fila
    de la hora, comprueba en `pg_locks` que las dos esperan y la suelta), por cada par de estas vías entra **exactamente una** y
    la otra recibe `SIN_CUPO`, sin 500 ni `40P01`, y la ocupación nunca pasa del cupo: inscripción pública, inscripción en
    recepción, renovación en efectivo, renovación con comprobante, cambio de horario, cambio de nivel con horario, cobro tras un
    rechazo, comprobante tras un rechazo, recuperación agendada, asistencia en otro horario y recuperación de cierre. Además:
    - a) las dos personas de niveles, planes y clases distintos (y una sin clase);
    - b) tres días en una sola inscripción con la hora llena en uno de ellos: no se escribe ninguno;
    - c) dos inscripciones del mismo cupo a las 07:00, una del lunes y otra del martes: entran las dos;
    - d) `PUT` que baja el cupo a la ocupación actual, a la vez que una inscripción: o entra y el `PUT` la cuenta (409 sin
      confirmar), o el `PUT` gana y la inscripción recibe `SIN_CUPO`;
    - e) `PUT` que abre la hora a la vez que una inscripción: 201 o `SIN_CUPO`, nunca 500;
    - f) una cancelación, un rechazo o un cambio que libera el lugar, a la vez que una inscripción: el orden decide.

    _(crítico)_ (RN-11 según D-43)
33. **[b] Orden de bloqueos.** Actor (`usuarios`) → consultivo de cierres → consultivos de la conexión y del DNI → `alumnos` →
    `solicitudes_inscripcion` → `matriculas` → `pagos` → `clases_recuperables` → `cupos_por_hora` → `clases` → `inasistencias` →
    descuentos → caja. Pruebas sin `40P01`: agenda con `PATCH` de su clase; autorización con renovación; recuperación de cierre
    con inscripción; marcado con cobro. _(crítico)_
34. **[b] Auditoría.** `CUPOS_POR_HORA_ACTUALIZADOS` (entidad `cupos_por_hora`, id de la academia, actor, IP, `datosAntes` y
    `datosDespues` con solo las horas que cambiaron). `MATRICULA_HORARIO_CAMBIADO` lleva `{ horario: [{ diaSemana, horaInicio,
    nivel }] }` antes y después; la inscripción y la renovación, `horario`. Un rechazo no audita. _(crítico)_ (RN-22)

#### Lecturas por hora

35. **[b] Dashboard.** `ocupacion.horas` reemplaza a `ocupacion.clases`: por cada día y hora abierta, o cerrada con gente,
    `{ diaSemana, horaInicio, horaFin, cupo, ocupados, libres }` de M, en orden; `libres` nunca es negativo y `cupo` es `null`
    si está cerrada. Sin nombres ni entrenadores. Cada hora enlaza a sus alumnos. _(crítico)_ (HU-32)
36. **[b] R4.** Las sesiones y `porClase` siguen por clase (o sin clase, criterio 12), sin `aforo` ni porcentaje. El bloque
    nuevo `porHora` trae, por día y hora con sesiones en el rango, `fechas` (cuántos días hubo), `cupo` (el de ahora),
    `asistentes`, `promedioPorFecha` y `porcentajeOcupacion` = asistentes × 100 ÷ (cupo × fechas), o `null` si la hora está
    cerrada; `totales.porcentajeOcupacion`, sobre la suma. Una recuperación de cierre cuenta en su día y hora. El filtro
    `horaInicio` es el de la hora de la sesión, no el de la clase de origen: la fila de una hora no cambia al filtrarla. Con un filtro
    por clase, nivel o entrenador, y en el alcance `SUS_CLASES`, `porHora` y el porcentaje son `null`: medirían una parte
    contra el cupo de todos, o mostrarían al entrenador datos de otros. Ejemplo: cupo 50, dos lunes con 30 y 20 asistentes a
    las 07:00 en tres clases, `"50.0"`. _(crítico el alcance; prueba obligatoria lo demás)_ (sección 10)
37. **[b] R11 «Ocupación por hora».** La misma ruta (`ocupacion-aforo`) y permiso de la 034b. Filas por día y hora: `cupo`,
    `pagados`, `reservados`, `extras`, `ocupados`, `libres` y `porcentajeOcupacion`; filtros `diaSemana` y `horaInicio` (los de
    clase, nivel y entrenador, 400). En el mismo instante, cada fila cuadra con `ocupacion.horas` del dashboard y con las horas
    de `GET /api/clases/ocupacion`. Excel y PDF iguales al JSON. _(crítico)_
38. **[b] Ocupación de la semana.** `GET /api/clases/ocupacion` pasa a `{ mes, horas, clases: [{ claseId, inscritos }],
    sinClase: [{ nivel, diaSemana, horaInicio, horaFin, meses, alumnos }] }`: `sinClase` son los horarios sin entrenador desde
    M, con sus meses y la mayor cantidad de alumnos. Solo `ADMIN`. _(prueba obligatoria)_ (P4)
39. **[b] Lista de alumnos.** La vista por clase (025b) sigue y suma el filtro `horario: { diaSemana, horaInicio, nivel? }`
    (excluyente con `claseId`): con nivel, la clase o el grupo sin entrenador; sin nivel, toda la hora. `total` es la parte de
    matrículas de la ocupación. El filtro de clases suma los grupos «Sin entrenador asignado». Permisos y aislamiento de 025.
    _(crítico el aislamiento; prueba obligatoria lo demás)_

#### Web, semilla y documentación

40. **[b] «Cupos por hora».** En Configuración, solo para el administrador, una tabla de 06:00 a 21:00: hora, cupo (vacío =
    «Cerrada») e inscritos, con la ayuda «El cupo es de toda la piscina en esa hora, igual de lunes a sábado, para todos los
    niveles y planes. Una hora sin cupo está cerrada.». Con `CUPO_MENOR_QUE_INSCRITOS` dice qué horas y cuántos, y pide
    confirmar: «Nadie pierde su lugar; no entrarán nuevos hasta que se libere cupo.». Sin ningún cupo escrito, Configuración,
    Planes y Clases avisan «Falta escribir los cupos por hora: nadie puede inscribirse.». _(prueba obligatoria)_
41. **[b] Clases y horarios.** La grilla (lunes a sábado, 06:00 a 21:00) muestra en cada bloque «{ocupados} de {cupo}» o
    «Cerrada», sus clases con entrenador y alumnos, y «{Nivel} · Sin entrenador asignado · {n} alumnos» con «Crear clase», que
    abre el formulario con el nivel, el día y la hora puestos. El formulario ya no pide aforo. El dashboard, los reportes y la
    lista muestran las formas nuevas. _(prueba obligatoria)_ (P4)
42. **[b] Días y una sola hora.** En el paso del plan, primero los días del plan (tantos como veces por semana; si son
    exactamente esos, ya marcados) y después las horas del plan que están abiertas, una sola. Con los días incompletos, las
    horas esperan («Elige primero tus {n} días»). Una hora llena en cualquiera de los días elegidos sale desactivada como
    «Llena»; las demás muestran el menor cupo de esos días. Cambiar un día conserva la hora si sigue libre; si no, la quita y lo
    dice. Un plan sin horas abiertas: «Este plan no tiene horarios abiertos por ahora» con el teléfono. `SIN_CUPO` dice qué día y
    hora se llenaron y vuelve a pedir la oferta. Con sesión de recepción aparece «Horas distintas por día»; también en
    «Renovar», «Cambiar horario» y «Cambiar nivel», que parten del horario actual. _(prueba obligatoria)_ (punto 8)
43. **[b] Semilla, carga y documentación.** `delfines` tiene cupos en todas las horas que usa y al menos un alumno sin
    entrenador; `tiburones`, ninguno. Los scripts de carga (026) siembran cupos. `docs/arquitectura.md` reemplaza la regla «Cupo
    de una clase» por «Cupo de una hora» y el orden de bloqueos; las guías explican la tabla y «Sin entrenador asignado».
    _(revisor)_

### 038c · Formulario

44. **[c] Todos los planes.** `GET /api/a/{nombreCorto}/inscripcion` trae todos los planes `VIGENTE` y `PROGRAMADO` hoy en Lima
    (nunca los vencidos ni los desactivados), tengan o no clases u horas abiertas, cada uno con `vigenciaInicio` y `meses`: los
    meses de inscripción de hoy (M y M+1, D-40) en que se puede elegir, con la regla de vigencia de 010d; vacío si ninguno. La
    cotización y el envío no cambian: un mes que no está en `meses`, `PLAN_NO_DISPONIBLE` o `MES_CAMBIO`. Con `RELOJ` fijo el
    22/12/2026 y enero cerrado: un plan sin fechas trae `['2026-12']`; uno que empieza el 01/01/2027 o el 01/03/2027, `[]`; uno
    que venció el 21/12 no sale. Con enero abierto, el de enero trae `['2027-01']`; uno que empieza el 02/01, `[]` hasta ese
    día. Con `?mes=` los planes son los mismos, y un mes que no es de inscripción trae `horas: []`. _(crítico)_ (punto 5;
    entrada pública)
45. **[c] «¿A quién inscribes?».** Es siempre el primer paso: «A un menor de edad» o «A mí (soy mayor de edad)»; con sesión de
    recepción, «A un menor de edad» o «A una persona mayor de edad». Pasos: menor, `quien → apoderado → datos → ficha → plan →
    foto → resumen`; mayor, lo mismo sin `apoderado`. No existe el paso «¿Desde cuándo?». La respuesta no se envía ni se guarda en
    la base. _(prueba obligatoria)_ (punto 2, P1)
46. **[c] Coherente con la fecha de nacimiento.** Al salir de «Datos personales del alumno», con la fecha de hoy que da la API:
    - a) dijo menor y la fecha es de un mayor: no avanza; «Según la fecha de nacimiento, es mayor de edad.», con «Corregir la
      fecha» o «Inscribir como mayor de edad», que quita al apoderado del envío;
    - b) dijo mayor y la fecha es de un menor: no avanza; «Según la fecha de nacimiento, es menor de edad: se inscribe con su
      apoderado.», con «Agregar al apoderado», que lleva a ese paso y conserva lo escrito;
    - c) cumple 18 hoy: es mayor; los cumple mañana: es menor.

    La API sigue decidiendo por la fecha (005 y 037): un menor sin apoderado o sin contacto, o un mayor con apoderado, 400 sin
    escribir. _(crítico la API; prueba obligatoria la web)_ (RN-20)
47. **[c] El DNI del apoderado antes que el del alumno.** Un DNI igual al del apoderado se avisa en el paso de datos, en el
    campo del alumno; un 400 de la API en `apoderado.dni` lleva al paso del apoderado. La casilla «Es el apoderado» de la ficha
    (037) toma lo ya escrito. _(prueba obligatoria)_
48. **[c] Plan, mes, días y hora.** El paso del plan pide, en orden: nivel, plan, mes, días y hora. Todos los planes se ven;
    los que no son del nivel elegido salen desactivados («Para Intermedio y Avanzado»), y los que no tienen meses, también
    («Se podrá elegir desde el {fecha}», con el primer día en que se pueda elegir: su inicio, o el día en que se abre M+1 si
    empieza el día 1 de ese mes; «Desde {mes}» si empieza después). El mes solo se pregunta si el plan
    tiene dos («Diciembre, desde hoy» o «Enero completo»), sin elegir por la persona; con uno, se muestra. Cambiar de mes pide
    las horas de ese mes y conserva el plan, los días y la hora si siguen libres. _(prueba obligatoria)_ (puntos 2 y 5)
49. **[c] Errores.** `MES_CAMBIO`, `PLAN_NO_DISPONIBLE`, `SELECCION_NO_VALIDA`, `SIN_CUPO` y `SIN_CLASES_EN_EL_MES` vuelven al
    paso del plan, sin mandar a un paso que ya no existe; el último dice desde cuándo se abre el mes siguiente o que se elija
    ahí mismo. _(prueba obligatoria)_ (010d, criterio 17)
50. **[c] Borrador versión 3.** Guarda la respuesta de «¿A quién inscribes?», el mes, los días y las horas; uno de la versión 1
    o 2 se descarta. Al restaurar, un plan que ya no está o un mes que ya no es suyo se quita, y una hora que se llenó también,
    sin error. Lo que no se guarda (foto, consentimientos, token) no cambia. _(prueba obligatoria)_ (029, 3.1 a 3.5)
51. **[c] E2E.** a) Un papá inscribe a su hijo: apoderado, datos, saltar la ficha, plan sin clases, tres días a las 07:00;
    recepción cobra; el administrador crea la clase; el entrenador ve al niño y se marca su asistencia. b) Recepción inscribe a
    un adulto con dos horas distintas. _(prueba obligatoria)_
52. **[c] Documentación.** `docs/arquitectura.md`, la guía de uso y la de Windows. _(revisor)_

## Casos límite

- **La clase existe, pero de otro nivel, a la misma hora:** el alumno queda sin entrenador; el cupo es el mismo.
- **Dos clases que se turnan en un bloque** (una hasta diciembre, otra desde enero): sigue sin permitirse (D-40 punto 5).
- **Alumno que cambia de nivel y conserva su clase de antes:** su fila guarda el nivel anterior hasta que cambie de horario,
  de nivel con horario, o renueve (criterio 13).
- **Se desactiva una clase de meses pasados sin alumnos desde M:** el horario de esos meses se ve sin entrenador; las
  asistencias guardadas conservan su clase (criterio 9).
- **Franja del plan en una hora cerrada:** no se ofrece; el plan sigue visible (criterio 42).
- **Hora de 20:00 a 21:00 el último día del mes:** la falta y la asistencia son de ese día en Lima, aunque en UTC ya sea otro.
- **Academia nueva:** todas las horas cerradas; nadie puede inscribirse hasta escribir los cupos (criterio 40).
- **Hora cerrada con una reserva de 24 horas:** la reserva sigue valiendo y se puede pagar.
- **El mismo alumno, dos solicitudes o dos meses:** sin cambios (`DNI_YA_REGISTRADO`, una matrícula que ocupa por mes).

## Reglas de negocio aplicables

- **D-43 punto 9:** cupo por hora de la piscina, compartido por niveles y planes, igual de lunes a sábado. Reemplaza RN-11. RN-10
  sigue. **P3:** de 6:00 a 21:00, lunes a sábado; sin cupo escrito, cerrada. **P4:** el horario sin clase se elige, se asiste
  normal y se une a la clase cuando se crea.
- **D-43 puntos 2, 5 y 8:** orden del formulario; todos los planes creados y vigentes; días primero y una sola hora en público.
- **D-06 y D-40 (puntos 1 a 3), hasta la 039:** M y M+1, apertura anticipada y lugares apartados, como están. **D-40, puntos 4
  y 5:** vigencia de las clases, sin cambios.
- **DR-5 de 004:** bajar el cupo no quita a nadie; una clase con inscritos no se desactiva.
- **RN-14 a RN-16, D-11, D-16 y D-33:** asistencia, sin cambios de regla.
- **RN-28:** el cupo queda reservado mientras el pago está pendiente. **RN-20:** el menor se inscribe con su apoderado.

## Contrato

| Método y ruta | Entrega | Cambio |
| --- | --- | --- |
| `GET`, `PUT /api/configuracion/cupos-por-hora` | b | Nuevas (criterio 17) |
| `GET /api/a/{nombreCorto}/inscripcion?mes=` | b, c | `horas` en vez de `clases`; `planes[]` con `meses` y `vigenciaInicio` |
| `POST …/inscripcion/cotizacion`, `POST …/inscripcion` | b | `horario` en vez de `claseIds` |
| Renovación (`GET`, `cotizacion`, `efectivo`, `comprobante`) | b | `horario`; oferta con `horas` |
| `GET /api/alumnos/{id}/horario`, `POST /api/matriculas/{id}/horario` | b | `horario`; `horasDelPlan` en vez de `clasesDelPlan` |
| `GET`, `POST /api/alumnos/{id}/cambio-de-nivel` | b | Igual que el anterior |
| `POST /api/clases`, `/lote`, `PATCH /api/clases/{id}` | b | Sin `aforo` ni `confirmarAforoMenor` |
| `GET /api/clases/ocupacion`, dashboard, R4, R11 y opciones, lista por clase | b | Criterios 35 a 39 |
| Marcado, cierres, mensualidades, R4, R7 | a | `id` de clase y entrenador pueden ser `null`; `horariosSinClase` en el detalle del cierre |

- **Códigos:** `CUPO_MENOR_QUE_INSCRITOS` (409, nuevo). Desaparece `AFORO_MENOR_QUE_INSCRITOS`. `SIN_CUPO` cambia sus `detalles`.
- **Esquemas:** `horarioElegidoSchema`, `horaConCupoSchema`, `cuposPorHoraSchema`, `guardarCuposPorHoraSchema`; `BLOQUES`,
  `diaSemanaSchema` y los límites de cierres y particulares (criterio 14). Se retiran `AFORO_MINIMO`, `AFORO_MAXIMO`,
  `claseIdsSchema` y `clasePublicaSchema`.
- **Permisos:** `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo `ADMIN`); la matriz no cambia. **Eventos y correos:** ninguno.
- **Límites públicos:** los de hoy, sin reglas nuevas.

## Cambios al modelo de datos

- **038a:** tabla `matricula_horarios` (`academia_id`, `matricula_id`, `dia_semana`, `hora_inicio`, `nivel`, `agregada_en`,
  `nivel_desde`;
  PK de los cuatro primeros; llave compuesta a `matriculas`; índice `(academia_id, dia_semana, hora_inicio)`); vista
  `horarios_con_clase`; se borra `matricula_clases` con sus dos triggers. `asistencias` e `inasistencias`: `nivel`,
  `hora_inicio`, `clase_id` nula en las dos, CHECK de coherencia, `UNIQUE (academia_id, alumno_id, fecha, hora_inicio)` en las
  faltas, triggers de cierre y de «se cubre una vez» reescritos. CHECK de días y horas en `planes`, `clases`, `cierres`,
  `recuperaciones_cierre` y `clases_particulares`.
- **038b:** tabla `cupos_por_hora` (`academia_id`, `hora_inicio`, `cupo`, `actualizado_por`, `creado_en`, `actualizado_en`; PK
  de las dos primeras); `clases` sin `aforo`.
- **038c:** ninguno.
- Las migraciones copian las filas de desarrollo que pueden; con domingos se detienen con un mensaje claro (DT-10).

## Fuera de alcance

- De la 039: varios meses y meses lejanos y su prioridad (P5), cierre en línea desde el día 15, precio fijo, quitar los códigos,
  descuento manual y quitar «Abrir hoy / Abrir desde…». El cobro proporcional sigue.
- Que el entrenador vea a todos los alumnos (041) y las clases extra o varias asistencias al día (punto 15).
- Cupos distintos por día de la semana, por nivel, por plan o por fecha.
- Cambiar el nivel, el día o la hora de una clase creada (DR-4 de 004); mover alumnos en bloque de una hora a otra.
- Historial de cupos: los reportes de días pasados usan el cupo de ahora, como el aforo en la 034.
- Que las clases particulares ocupen cupo o exijan una hora abierta.

## Impacto en especificaciones anteriores

- **004, 024:** aforo (criterios 18, 22, 23, 41 y 42), límites de DR-1 y bloques de RN-09. **005, 010d:** oferta, selección y
  cupo. **007, 023:** cupo tras un rechazo. **009, 020:** sesión sin clase; cupo del día. **010a, 010c, 029:** `horario` y
  prioridad por hora. **012:** «sus alumnos» sale de la vista. **016:** horas y domingo. **017:** `horariosSinClase`; DR-9
  («no consume cupo de otras clases») cambia por P-1. **018b:** cupo por hora con todos los extras. **025b, 032, 034:** lecturas
  por hora; R11 (criterios 25 y 26 de 034) se rehace. **026:** siembra. **031a:** el trigger de `matricula_clases` y los
  criterios 6 a 8 b dejan de limitar la inscripción; los criterios 1 a 5 y 9 a 13 siguen. **031b:** la apertura y D-06, por hora.
- **037:** el orden de los pasos y el borrador versión 2 pasan a los de aquí.

## Pruebas protegidas que cambian

D-43 autoriza retirarlas o reescribirlas en commits propios «Pruebas protegidas (038a|038b|038c): …», antes del código y con su
motivo. De las 273 que nombran `claseIds`, `matricula_clases`, `cuposRestantes` o el bloqueo, la mayoría solo usa las
utilidades: cambian ahí y su cuerpo no se toca. Las 123 que mencionan «aforo»:

| Carpeta (archivos) | Entrega | Qué se hace |
| --- | --- | --- |
| `backend/test/integracion/planes-clases` (10) | b | Se retira `aforo`. `aforo-bloqueo-cupo` y `bloquear-clases-para-cupo` se reescriben para `cupos_por_hora` y `bloquearHorasParaCupo`. `checks`, `tablas`, `privilegios`, `rls-llave-compuesta`, `permisos`, `aislamiento-api` y `actor-vigente-carrera`: sin la columna; `checks`, también horas y domingo (a) |
| `clases-lote` (5) | b | Se retira `aforo`; las otras cuatro, sin el campo |
| `vigencia-clases` (11) | a, b | (a) `modelo-check-trigger`: se retira el trigger, queda el CHECK. (b) `formulario-publico`, `renovacion-horario`, `carreras-vigencia`, `pago-tras-rechazo` y `ronda1-clase-desactivada-tras-rechazo`: ya no se rechaza un horario por su clase. `patch-vigencia`, `agenda-autorizacion`, `regla-unica`, `permisos-aislamiento` y `ronda1-anios-vigencia`: solo el campo |
| `inscripciones` (10), `aperturas-inscripcion` (4), `descuentos` (1) | b | Cupo por hora y `horario`; `lectura-publica` y las del formulario, `horas` en vez de `clases` |
| `mensualidades` (8), `cambio-nivel` (2) | b | Prioridad, sobrecupo y último cupo por día y hora |
| `pagos` (5), `pagos-recepcion` (1) | b | Cupo tras un rechazo por hora |
| `agenda` (8), `fuera-de-horario` (6) | b | Cupo del día por hora; `modelo-asistencia-de-agendada`, también por la hora de la asistencia (a) |
| `asistencia` (2), `caja` (1) | b | El orden de bloqueos nombra la hora; `marcado-espera-clase` espera a quien tiene la clase (agenda, otro horario, `PATCH`), ya no a un cobro |
| `dashboard` (1), `reportes-asistencia` (2, y las de R11 de la 034b) | b | Formas y cifras por hora |
| `panel-entrenador` (6), `multimedia` (1), `evaluaciones` (1), `recuperaciones` (1), `aislamiento` (1), `pagos-entrenadores` (1) | b | Solo siembran `aforo` o lo nombran en un comentario |
| `backend/test/utilidades` (16), `e2e/utilidades` (5) | a, b | Siembran `matricula_horarios` y cupos; traducen `claseIds` a `horario` |
| `packages/contratos/src` (11) | a, b | `montos-aforo`: se retira el aforo y quedan los montos. `inscripcion`: se retira `confirmarAforoMenor`. `clases-lote`, `clases-vigencia-ronda1`, `dashboard` y `lista-alumnos-025b`: formas nuevas. `cierres`: horas (a). `permisos`, `inscripcion-031b`, `foto-panel` y `lista-alumnos` nombran el permiso o el aforo como campo que se rechaza: no cambian |
| `backend/src/infraestructura/prisma/privilegios-app`, `scripts/test/rol-app-ronda3`, `eslint/regla-bloqueo-transaccion-ronda11` (3) | a, b | Listas exactas de tablas y columnas; el nombre de la función |

Sin mencionar «aforo», también cambian: **(a)** los modelos de asistencia y faltas (`asistencia/tabla-*`, `inasistencias-*`,
`clases-particulares-sesion/modelo-asistencia-*`), `mensualidades/horario-modelo` y `horario-trigger-carrera`,
`inscripciones/tablas` y `rls-llaves`, `cierres/modelo-triggers`, `scripts/test/integracion/migraciones`, las que siembran una
clase inactiva para comprobar que no hay sesión ni falta (P4 lo cambia) y las que esperan rechazar `07:00` o aceptar `21:00` u
el día 7; **(b)** las que arman a mano un cuerpo con `claseIds` y `cambio-nivel-029`, `descuentos`, `inscripcion-010d`,
`recuperaciones-agendadas` y `ronda1-respuestas` de contratos. En la 038a también: `cierres/lista-y-detalle` (criterio 10), `recuperaciones/modelo-triggers` (el nombre
del único de faltas, criterio 6) y las fechas en domingo de varias. La lista exacta la confirma el test-writer en T2 y T10; si otra
regla distinta falla, para y avisa.

## Riesgos aceptados

- **Una fila de bloqueo por hora, no por día y hora:** dos inscripciones del lunes y del martes a las 07:00 se esperan unos
  milisegundos. Con el volumen medido en la 026 no pesa; la 038b repite esa corrida (T19).
- **Inscribirse después de asignada la recuperación de un cierre futuro:** si el alumno nuevo entra a esa clase antes del día
  cerrado, también va a la recuperación, y esa fecha puede pasar del cupo en los que se sumaron. El detalle del cierre muestra
  cuántos van. Vale igual para quien llega a esa clase por un cambio de horario o de nivel, o porque la clase se reactiva o
  amplía su vigencia (ronda 1, F1). Los titulares de la hora destino no pierden su lugar (criterio 30 b).
- **Recuperación de un cierre de M+2 en adelante:** nadie cuenta aún, porque no se sabe quién irá ese mes; varias clases pueden ir a
  la misma fecha y pasar del cupo (ronda 3, F3). Al abrir ese mes conviene revisar el detalle del cierre.
- **La clase no se guarda en la matrícula:** un mes pasado se muestra con la clase que hoy cumple nivel, día, hora y vigencia.
  Es la regla de hoy para el entrenador (012 DR-4); lo asistido sí conserva su clase.
- **El cupo de ahora mide el pasado** en R4.
- **Todas las horas nacen cerradas:** una academia que no escriba cupos no recibe inscripciones; la web lo avisa.
- **Muchas pruebas protegidas cambian a la vez en la 038b:** lo limitan la 038a previa, los commits por carpeta con su motivo y
  la revisión del orquestador con `git diff`.

## Decisiones

Técnicas, aceptadas por el orquestador; el detalle y las alternativas, en `plan.md`: DT-1 (tres entregas),
DT-2 (la clase se calcula, no se guarda), DT-3 (bloqueo en la fila de la hora), DT-4 (vista con `security_invoker`), DT-5 (lo
registrado no se reescribe), DT-6 (hora cerrada = cupo 0), DT-7 (cupo de 1 a 500), DT-8 (una clase con alumnos sigue sin
poder desactivarse), DT-9 (R11 conserva ruta y nombre técnico), DT-10 (migraciones sin conservar domingos), DT-11 (la
respuesta de «¿A quién inscribes?» no se envía), DT-12 (los planes de otro nivel se ven desactivados), DT-13 (la lista de una
clase inactiva se busca por su nivel, día y hora: 025, criterio 28, sigue valiendo) y DT-14 (en domingo no hay clases, así que las
pruebas E2E que necesitan «una clase de hoy» se omiten ese día con un aviso).
DT-15 (`nivel_desde`: quien cambia de nivel conserva lo que aún no recuperó, sin recuperarlo dos veces; si la recuperación
de su clase nueva ya pasó, la secretaria usa «otro horario»).

## Preguntas abiertas

Ninguna. Decidido por Bryan el 22/12/2026, con la propuesta:

- **P-1.** La recuperación de un día de cierre ocupa cupo de la hora a la que se mueve: solo se mueve a una hora donde quepan
  todos sus alumnos (criterio 30; cambia DR-9 de 017).
- **P-2.** Por ahora no se puede recuperar una clase ni asistir en otro horario en una hora sin clase con entrenador: se elige
  una clase, como hoy. El alumno en su horario normal sí asiste sin entrenador (P4).

## Cambios de la 045a (impacto)

- **Ocupación:** no cambia la regla. Una clase extra es una recuperación agendada más de esa hora y de ese día (045a, criterios 8 y 9). Una clase extra solo va a una clase de su nivel y con entrenador (045a, criterio 6); las horas sin clase con entrenador siguen fuera (fuera de alcance de la 045). Ver la [045](../045-clases-extra/spec.md).
