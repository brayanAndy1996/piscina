# 017 · Días de cierre y recuperación

- **Historias y requerimientos:** HU-41 (el administrador registra los días en que la piscina cierra —fecha, todo el día
  o ciertas franjas, y motivo: feriado, mantenimiento u otro—; el sistema lista las clases y los alumnos afectados; el
  administrador asigna la fecha y hora de recuperación de cada clase afectada; alumnos y entrenador la ven en su
  horario; la clase cerrada no se descuenta y la asistencia a la recuperación sí cuenta), RN-33, Q13 (11.2), sección 2.1
  («Registrar días de cierre y fechas de recuperación: solo Admin»), 4.7 y HU-42 («no se considera falta: día de cierre»),
  9.1 (`DIA_CIERRE`, `RECUPERACION_CIERRE`), RN-09, RN-14 a RN-16, RN-18, RN-22, RNF-06, RNF-12. D-07, D-08, D-11, D-14,
  D-16, D-19, D-23, D-29, D-31 y D-33 (ronda 1 de la 017b).
- **Decisiones que esta historia aplica:** «el conteo de clases restantes no descuenta los días de cierre» (fuera de
  alcance de la 005), DR-5 y DR-7 de 016 (choque del entrenador; una particular se reprograma), DT-59 de 016 (triggers
  que leen bajo RLS) y las reglas de `docs/arquitectura.md`: «Escrituras de usuarios de la academia (002)», «Planes,
  clases y cupo (004)», «Lo que construye la historia 009a/009b» y «"Sus alumnos" (012)».
- **Ruta crítica:** en parte. Son críticos el aislamiento entre academias y entre alumnos, los permisos (solo el
  administrador), la asistencia (no marcar ni registrar falta en una clase cerrada; la recuperación con su ventana, su
  descuento y una asistencia por sesión, D-33), la concurrencia y la auditoría. Las listas, la semilla y las pantallas no lo son.
- **Estado:** aprobada por Bryan el 04/12/2026: DR-1 a DR-13 tal como se proponen (incluido que un cierre a fin de
  mes puede quedar sin fecha de recuperación posible, DR-8), y los cambios A1 y A2 a pruebas protegidas. El 05/12/2026,
  tras la ronda 1 de la 017b, Bryan cambió DR-10 (D-33: la recuperación no cuenta para «una asistencia por día») y
  aprobó A7; criterios nuevos 41 y 42. La 017b lleva dos rondas adversariales; la segunda (05/12/2026) no encontró
  fallas críticas ni altas y cierra los ataques de la entrega (D-31); sus correcciones M-1 y B-2 precisan P-1 en el
  criterio 41.
- **Entregas (propuesta, DR-13):** dos, desde esta carpeta y las dos de ruta crítica:
  - **017a · cierres:** criterios 1 a 22 (registrar, anular, afectados, efectos en el marcado, el registro posterior,
    la tarea de faltas y las clases particulares; pantalla del administrador).
  - **017b · recuperaciones:** criterios 23 a 42 (asignar la recuperación, marcarla, su falta, los paneles del alumno y
    del entrenador; 41 y 42 salen de la ronda 1). Empieza con la 017a unida.

## Objetivo

Que el administrador de cada academia registre cuándo cierra la piscina (un día completo o unas horas) y le dé a cada
clase afectada una fecha y hora de recuperación. Mientras la piscina está cerrada nadie marca asistencia ni recibe una
falta, la clase cerrada no gasta ninguna clase del plan, y la recuperación se marca como cualquier clase y sí descuenta.
Alumnos, apoderados y entrenadores ven el cierre y la recuperación en su panel.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 a 3, 23, 24 y 42):** RLS, privilegios, transiciones, sin superposición, la defensa en la base de «ninguna
  asistencia ni falta en una clase cerrada» y la fecha que libera la recuperación de un cierre anulado (D-23, D-08).
- **Permisos y aislamiento (4 a 6, 25):** solo el administrador; nada de otra academia (sección 2.1, D-23, D-29).
- **Registrar y anular (7 a 10):** solo hacia adelante, en America/Lima, idempotente y auditado (RN-22).
- **Asistencia y particulares (13 a 17, 29 a 35 y 41):** rechazo en la clase cerrada, sin falta el día de cierre,
  ninguna particular nueva en una franja cerrada, la recuperación con su ventana, su descuento, una asistencia por
  sesión (fuera de «una por día», D-33) y su falta; concurrencia sin carreras (RN-14 a RN-16, D-08, D-16). Una
  asistencia de más descuenta una clase pagada y una de menos la pierde: es dinero del alumno.
- **Asignar la recuperación (26 a 28):** choques, mismo mes, auditoría del cambio de horario (RN-22).
- **Paneles (36 y 37):** el alumno solo ve lo suyo y el entrenador solo sus clases (D-14, RN-18).

Llevan _(prueba obligatoria)_, sin ser críticos: 11 y 12 (lista y afectados), 18 (lo existente que no cambia), 19 y 38
(contratos), 20 y la parte web de 39 (pruebas de componentes) y 21 y la semilla y la E2E de 39. El 22 y el 40 los
verifica el revisor.

## Definiciones

Se reutilizan las de la [spec 009](../009-asistencia/spec.md#definiciones) («ahora», hoy, matrícula del día, clase del
alumno el día D, ocurrencia, ventana `[inicio, fin)`, ocurrencia incluida en la mensualidad, tolerancia) con el ajuste
de la 010c (`agregada_en`). Además:

- **Cierre:** una fila de `cierres` de una academia: una `fecha` (de Lima) y, o bien **todo el día**, o bien una
  **franja** `[hora_inicio, hora_fin)` en horas enteras, con `08:00 ≤ hora_inicio < hora_fin ≤ 20:00` (RN-09). El
  intervalo cerrado es `[fecha 00:00, fecha+1 00:00)` si es todo el día, o `[fecha + hora_inicio, fecha + hora_fin)`,
  siempre en America/Lima (`instanteEnLima`). **Vigente** si su `estado` es `VIGENTE`; un cierre `ANULADO` no tiene
  ningún efecto.
- **Inicio del cierre:** `fecha 00:00` (todo el día) o `fecha + hora_inicio` en Lima.
- **Ocurrencia cerrada:** la ocurrencia de una clase grupal cuya ventana se cruza con el intervalo de un cierre vigente
  (con clases de una hora en punto y franjas de horas enteras, está entera dentro o entera fuera).
- **Clase afectada por un cierre:** una clase `activo` de la academia con `dia_semana` igual al día ISO de la `fecha`
  del cierre y su ocurrencia de esa fecha cerrada.
- **Alumno afectado:** el que tiene la clase afectada en `matricula_clases` de su matrícula del mes de la fecha del cierre
  en estado `VIGENTE`, o `RESERVADA` que ocupa cupo (con `pagoPendiente: true`), y la ocurrencia cerrada está incluida en
  su mensualidad (posterior a `matriculas.creado_en` y a `agregada_en`). Se calcula al leer, no se guarda (DT-3).
- **Particular afectada:** una clase particular `CREADA`, `AUTORIZADA` o `PAGADA` cuyo `[inicio, fin)` se cruza con el
  intervalo de un cierre vigente.
- **[017b] Recuperación:** una fila de `recuperaciones_cierre`: la sesión de reemplazo de una clase afectada por un
  cierre, con su `fecha` y su `hora_inicio` (en punto, de 08:00 a 19:00; `hora_fin` = inicio + 1 hora), el mismo
  entrenador de la clase y como mucho una por cierre y clase. Es **vigente** si su cierre lo es (la columna `vigente`
  lo refleja, criterio 42). Su **ventana** es `[fecha + hora_inicio, fecha + hora_fin)` en Lima. Una clase tiene como
  mucho una sesión por día: la recuperación nunca cae en el día de la semana de la clase ni comparte fecha con otra
  recuperación vigente de la misma clase (criterios 23 y 42).
- **[017b] Alumno con la recuperación:** el que tiene la clase en `matricula_clases` de su matrícula `VIGENTE` del mes
  del cierre y la ocurrencia cerrada está incluida en esa mensualidad (como «alumno afectado», sin las `RESERVADA`). Se
  decide con los datos del momento en que marca o en que corre la tarea.
- **[017b] Sesiones del alumno el día D:** su clase normal de D (si la tiene) y cada recuperación vigente con fecha D de
  la que es «alumno con la recuperación». Son independientes (D-33): la clase normal sigue «una por día» (RN-16) frente
  a las demás asistencias `NORMAL` y `FUERA_HORARIO` de D; cada recuperación admite una asistencia `RECUPERACION` por
  alumno, que no cuenta para «una por día» ni la bloquea. La **asistencia de una sesión** es, para la clase normal,
  cualquier asistencia de D que no sea `PARTICULAR` ni `RECUPERACION`; para una recuperación, la asistencia
  `RECUPERACION` del alumno con su `clase_id` y su `fecha`. La **falta de una sesión** es la de su `clase_id` y D.

## Criterios de aceptación

### A. Modelo [017a]

1. **Tabla `cierres`.** La migración `<marca>_cierres` crea los tipos `motivo_cierre` (`FERIADO`, `MANTENIMIENTO`,
   `OTRO`) y `estado_cierre` (`VIGENTE`, `ANULADO`) y la tabla `cierres` (`id`, `academia_id`, `fecha date`,
   `todo_el_dia boolean`, `hora_inicio` y `hora_fin` `time(0)` nulas, `motivo`, `detalle text` nulo, `estado`,
   `registrado_por`, `registrado_en`, `anulado_por`, `anulado_en` y `motivo_anulacion` nulas, `clave_idempotencia uuid`,
   `actualizado_en`), con:
   - únicos `(academia_id, id)` y `cierres_academia_id_clave_idempotencia_key`; índice `(academia_id, fecha)`; llaves
     compuestas a `academias` y `usuarios` (`registrado_por`, `anulado_por`), sin cascada;
   - `CHECK`: `todo_el_dia` ⇔ las dos horas nulas; con franja, horas en punto (segundos y minutos 0) y
     `08:00 ≤ hora_inicio < hora_fin ≤ 20:00`; `detalle` nulo o de 3 a 200 caracteres con uno visible, obligatorio con
     `OTRO`; `fecha` de 2000 a 2100; `ANULADO` ⇔ las tres columnas de la anulación, con `motivo_anulacion` de 3 a 200
     caracteres con uno visible y `anulado_en ≥ registrado_en`;
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion`
     y `actualizado_en` (en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).

   Prueba como app y como dueño: cada `CHECK` con su borde (franja 07:00–09:00, 08:00–08:00, 08:00–20:00, 19:00–21:00,
   08:30–10:00; `OTRO` sin detalle; detalle de 2 y de 201); un usuario de otra academia (23503); como app, `DELETE` y
   `UPDATE` de `fecha`, `hora_inicio` o `academia_id` (42501); con la academia A, ninguna fila de B se lee ni se cambia.
   _(crítico)_ (HU-41, RN-09, D-23)
2. **Transiciones y superposición.** Dos triggers (`SECURITY INVOKER`, `SET search_path = pg_catalog, public`,
   `REVOKE ALL … FROM PUBLIC` en sus funciones):
   - `cierres_transiciones` (`BEFORE UPDATE`, por fila): solo `VIGENTE → ANULADO`; un `ANULADO` no cambia nunca, ni con
     un `UPDATE` sin cambios; `fecha`, `todo_el_dia`, las horas, `motivo`, `detalle`, `registrado_por` y `registrado_en`
     no cambian. Si no, 23514 con el nombre del trigger;
   - `cierres_sin_superposicion` (`BEFORE INSERT`, por fila): rechaza con 23514 un cierre cuyo intervalo se cruza con el
     de otro cierre `VIGENTE` de la misma academia y fecha (todo el día con cualquier franja; 08:00–10:00 con
     09:00–11:00; no 08:00–10:00 con 10:00–12:00). **[017b]** También si se cruza con la ventana de una recuperación
     vigente (criterio 23).

   Prueba como app y como dueño, cada caso. _(crítico)_ (HU-41)
3. **Ninguna asistencia ni falta en una ocurrencia cerrada, en la base.** Triggers `asistencias_fuera_de_cierre` y
   `inasistencias_fuera_de_cierre` (`BEFORE INSERT`, por fila, con las mismas reglas de función del criterio 2): una fila
   con `clase_id` cuya sesión (la ocurrencia de `fecha` con las horas de la clase; **[017b]** o la ventana de la
   recuperación vigente de esa clase y fecha, si la hay) se cruza con un cierre `VIGENTE` de la misma academia responde
   23514. Las filas `PARTICULAR` sin `clase_id` no se miran (DR-6). Las filas de las pruebas de la 009 y la 016 siguen
   valiendo. Prueba como app y como dueño, con la academia de la fila y con un cierre de otra academia en la misma fecha
   (que no la rechaza). _(crítico)_ (D-08, D-16, RN-33)

### B. Permisos y aislamiento [017a]

4. **Quién entra a cada ruta.** `GET /api/cierres`, `POST /api/cierres`, `GET /api/cierres/{id}` y
   `POST /api/cierres/{id}/anulacion` (**[017b]** y `PUT /api/cierres/{id}/recuperaciones/{claseId}`) llevan
   `@Permiso('REGISTRAR_DIAS_CIERRE')`, solo `ADMIN`; `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`. Orden de
   las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y parámetros → recurso (el de la 002); sin
   sesión, o con la del Superadmin, 401 `NO_AUTENTICADO` (D-29). Un 401 o un 403 no escribe ni audita.
   `MATRIZ_PERMISOS` no cambia (la fila ya existe). Los inventarios de escrituras del alumno (criterio 15 de 011) y del
   entrenador (criterio 9 de 012) no cambian. `/cierres` va en `PREFIJOS_SIN_HEAD`. _(crítico)_ (sección 2.1, D-29)
5. **Aislamiento entre academias.** Con A y B, cierres en la misma fecha y clases a la misma hora: la lista de A no trae
   cierres de B; cualquier ruta con el id de un cierre de B responde 404 `NO_ENCONTRADO`; los afectados de un cierre de A
   solo traen clases, alumnos y particulares de A; un cierre de B no cambia el marcado, el registro posterior, la tarea
   de faltas ni las particulares de A, ni impide registrar en A uno que se cruce. `?academiaId=`, un `academiaId` en el
   cuerpo (400, campo de más) o en una cabecera no cambian nada. _(crítico)_ (D-23)
6. **Actor vigente e ids.** Un `{id}` que no es UUID, que no existe o de otra academia responde el mismo 404
   `NO_ENCONTRADO`, sin escribir. Toda escritura llama a `bloquearActorVigente` como primera sentencia (**[017b]** con el
   entrenador de la clase como `objetivoId`, criterio 26); un actor desactivado o con la versión de token cambiada
   responde 401 antes que cualquier 404 o 409, sin escribir. _(crítico)_ (DT-5 de 002)

### C. Registrar, anular y consultar [017a]

7. **Registrar.** `POST /api/cierres` con `registrarCierreSchema` (estricto: `claveIdempotencia`, `fecha` `AAAA-MM-DD`,
   `todoElDia` booleano, `horaInicio` y `horaFin` `HH:MM` —obligatorias sin `todoElDia`, prohibidas con él—, `motivo`,
   `detalle` opcional de 3 a 200 caracteres visibles, obligatorio con `OTRO`; si no, 400 `SOLICITUD_INVALIDA` con el
   campo) responde 201 con `{ cierre }`. En una transacción: `bloquearActorVigente` → el bloqueo consultivo exclusivo de
   cierres de la academia (DT-4) → la clave (la misma clave con el mismo pedido, 200 con el mismo cierre sin escribir;
   con otro pedido, 409 `CLAVE_YA_USADA`) → «ahora» → 409 `CIERRE_NO_PERMITIDO` con `detalles.motivo` `PASADO` (el
   inicio del cierre no es posterior a «ahora») o `DEMASIADO_LEJOS` (más de 366 días después de hoy) → 409
   `CIERRE_SUPERPUESTO` con `detalles.cierre` (`{ id, fecha, todoElDia, horaInicio, horaFin }` del que se cruza) →
   **[017b]** 409 `RECUPERACION_EN_EL_CIERRE` con `detalles.recuperaciones` → inserta `VIGENTE`. No toca asistencias,
   faltas, matrículas ni particulares. _(crítico)_ (HU-41, DR-2, DR-3)
8. **Bordes en America/Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`: la franja de las 10:00 del 7/12/2026 se
   acepta a `2026-12-07T14:59:59.999Z` y responde `PASADO` a `15:00:00.000Z`; la de 19:00 a 20:00 del 7/12 se acepta a
   `2026-12-07T23:59:59.999Z` y responde `PASADO` a `2026-12-08T00:00:00.000Z`; todo el día del 8/12 se acepta a
   `2026-12-08T04:59:59.999Z` (aún 7/12 en Lima) y responde `PASADO` a `05:00:00.000Z`. _(crítico)_ (RNF-12, DR-3)
9. **Anular.** `POST /api/cierres/{id}/anulacion` con `{ motivo }` (3 a 200 caracteres visibles) pasa un `VIGENTE` a
   `ANULADO` con el actor, «ahora» (o `registrado_en`, si el reloj quedó por detrás; ataque ronda 1, F-1) y el motivo, y
   responde 200 con `{ cierre }`. Ya `ANULADO`, 200 sin escribir ni auditar. Si el inicio del cierre no es posterior a
   «ahora», 409 `CIERRE_YA_EMPEZO`; **[017b]** si la ventana de una de sus recuperaciones ya empezó, 409
   `RECUPERACION_YA_EMPEZO`. Mismo orden de bloqueos del criterio 7. Desde la anulación, sus clases vuelven a ser
   normales y sus recuperaciones dejan de valer. _(crítico)_ (DR-4)
10. **Auditoría.** En la misma transacción, con la IP y sin DNI: `CIERRE_REGISTRADO` (entidad `cierre`, `datosDespues`
    con todos los campos) y `CIERRE_ANULADO` (con su `motivo`). Un 200 de reintento o un rechazo no audita. _(crítico)_
    (RN-22, RNF-06)
11. **Lista.** `GET /api/cierres?desde=&hasta=` responde `{ desde, hasta, cierres, hayMas }`: los de la academia con
    `fecha` en el rango, de los dos estados, ordenados por fecha, inicio e id, como mucho 500; cada uno con
    `clasesAfectadas` y, **[017b]**, `clasesSinRecuperacion`. Rango por omisión: del primer día del mes en curso a hoy +
    92 días; las reglas de extremos, ancho máximo de 366 días y `parametroCrudo` del criterio 16 de 016. No escribe, no
    bloquea y no audita. _(prueba obligatoria)_ (HU-41)
12. **Detalle con los afectados.** `GET /api/cierres/{id}` responde `{ cierre, clases, clasesParticulares }`: cada clase
    afectada (`id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `entrenador { nombres, apellidos }`, `alumnos` —
    `{ id, nombres, apellidos, pagoPendiente }`, por apellidos, nombres e id— y, **[017b]**, `recuperacion` o `null`),
    ordenadas por hora y nivel; y cada particular afectada (`id`, `fecha`, `horaInicio`, `horaFin`, `estado`, la persona
    y el entrenador). Sin DNI, ficha médica, apoderado ni contacto. Un cierre `ANULADO` responde sus datos con `clases` y
    `clasesParticulares` vacías. No escribe ni audita. _(prueba obligatoria)_ (HU-41: «el sistema lista las clases y
    alumnos afectados»)

### D. Efectos en la asistencia y las particulares [017a]

13. **El marcado en una ocurrencia cerrada.** En la tabla de validaciones del criterio 7 de la 009, después de `i`
    (`FUERA_DE_HORARIO`) y antes de `j` (`CLASE_NO_INCLUIDA`), una fila nueva: la ocurrencia de hoy está cerrada → 409
    `CLASE_CERRADA` (alerta `AMARILLA`; `detalles` con `rechazoAsistenciaSchema` sin cambios y `claseDeHoy`). No escribe,
    no descuenta ni audita. Con `RELOJ` fijo y `TZ=Asia/Tokyo`, la clase del lunes 7/12/2026 de 19:00 a 20:00 con un
    cierre de 19:00 a 20:00: a `2026-12-08T00:00:00.000Z` responde `CLASE_CERRADA`; con el cierre anulado, registra. Un
    cierre de 18:00 a 19:00 no cambia la clase de 19:00. _(crítico)_ (RN-33, D-16)
14. **El registro posterior de una ocurrencia cerrada.** `POST /api/asistencias/posterior` con la fecha y la hora de una
    ocurrencia cerrada responde 409 `CLASE_CERRADA`, que se decide después de `FUERA_DE_HORARIO` y antes de
    `CLASE_NO_TERMINADA`, sin escribir ni auditar. _(crítico)_ (D-16)
15. **Sin falta el día de cierre.** La tarea de faltas (criterio 24 de 009) no registra falta de una ocurrencia cerrada
    (D-08); sí de las ocurrencias no cerradas del mismo día (un cierre de 08:00 a 12:00 no quita la falta de las 18:00).
    Con el cierre anulado antes de empezar, la falta se registra como siempre. La clase cerrada no cambia
    `clases_usadas` ni `clases_totales` (RN-33). Prueba con `TZ=Asia/Tokyo`: la clase del lunes 30/11/2026 de 19:00 a
    20:00, cerrada, no tiene falta a `2026-12-01T01:00:00.000Z`. _(crítico)_ (D-08, RN-14, RN-33)
16. **Concurrencia y orden de bloqueos.** El orden general queda `usuarios` → consultivo de cierres → `alumnos` →
    `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja (DT-16).
    El registro y la anulación toman el consultivo exclusivo y ninguna fila después; el marcado, el registro posterior,
    la tarea de faltas (después de su `pg_try_advisory_xact_lock`) y las escrituras de particulares del criterio 17
    toman el compartido después de `bloquearActorVigente` y antes de cualquier otra fila; «ahora» se sigue leyendo al
    final. Pruebas deterministas (espera comprobada en `pg_locks`), sin `40P01` ni 500:
    - un cierre de las 10:00 y un marcado de esa clase con `RELOJ` en el borde: o el cierre 201 y el marcado
      `CLASE_CERRADA`, o el marcado 201 y el cierre `CIERRE_NO_PERMITIDO`/`PASADO`; nunca una asistencia en una
      ocurrencia cerrada;
    - un cierre y la tarea de faltas sobre la misma ocurrencia; un cierre y un registro posterior;
    - dos cierres que se cruzan, a la vez: uno 201 y el otro `CIERRE_SUPERPUESTO`;
    - un cierre y el alta de una particular en esa franja: o el cierre 201 y la particular `HORARIO_CERRADO`, o la
      particular 201 y el cierre 201 con ella entre las afectadas;
    - un cierre a la vez que un cobro y una renovación del mismo alumno (sin esperas entre ellos). _(crítico)_
17. **Particulares en una franja cerrada.** En la 016, crear, autorizar y reprogramar una clase particular cuyo
    `[inicio, fin)` se cruza con un cierre vigente responde 409 `HORARIO_CERRADO` con `detalles.cierre`, decidido después
    de `HORARIO_NO_PERMITIDO` y antes de `ENTRENADOR_OCUPADO`, sin escribir. Reprogramar lo revisa siempre, aunque solo
    cambie el entrenador; editar, solo si cambia la fecha, la hora o la duración (ataque ronda 1, O-2). Una
    particular ya creada en esa franja no cambia sola: aparece en el detalle (criterio 12) para que el administrador la
    reprograme (DR-7 de 016); su cobro y el registro de su asistencia no cambian (DR-6). Sin cierres, las respuestas de la
    016 son las de hoy. _(crítico)_ (DR-6)
18. **Lo existente no cambia.** Sin cierres, el marcado, el registro posterior, la tarea de faltas, la consulta del mes,
    la inscripción, la cotización, la renovación, el cobro y los paneles responden lo de hoy, sin claves nuevas. Con un
    cierre, el cálculo del cobro y las clases restantes de la inscripción y la renovación no cambian (DR-5). _(prueba
    obligatoria)_

### E. Contratos, web, semilla y documentación [017a]

19. **Contratos.** `packages/contratos/src/cierres.ts` (reexportado en el índice): `MOTIVOS_CIERRE`, `ESTADOS_CIERRE`,
    `registrarCierreSchema`, `anularCierreSchema`, `cierreSchema` (`id`, `fecha`, `todoElDia`, `horaInicio`, `horaFin`,
    `motivo`, `detalle`, `estado`, `registradoEn`, `anulacion` —`{ en, motivo }` o `null`—), `respuestaCierresSchema`
    y `detalleCierreSchema`; en `asistencia.ts`, `CLASE_CERRADA: 'AMARILLA'` en `CODIGOS_RECHAZO_ASISTENCIA` (A2). Todos
    estrictos. _(prueba obligatoria)_
20. **Web.** `/panel/cierres` dentro de `RequierePermiso` con `REGISTRAR_DIAS_CIERRE` y la opción «Días de cierre» en el
    inicio del panel: lista con filtro de fechas y estado; «Registrar cierre» (fecha, «Todo el día» o desde y hasta en
    horas enteras, motivo y detalle, con el aviso de que alumnos y entrenadores verán el motivo y el detalle);
    `/panel/cierres/{id}` con las clases afectadas y sus alumnos, las particulares afectadas con el enlace a
    «Reprogramar» de la 016, y «Anular cierre» con motivo. En `/panel/asistencia`, `CLASE_CERRADA` muestra «La piscina
    está cerrada a esta hora». La web no decide nada: la API decide. _(prueba obligatoria, componentes)_
21. **Semilla y E2E.** En `delfines`, sin auditoría y sin pisar lo editado, un cierre `FERIADO` de todo el día en una
    fecha futura fija con clases de la semilla; `tiburones`, sin cierres. `e2e/pruebas/cierres.spec.ts` (sembrado por
    SQL, sin depender de la semilla ni de la hora): el administrador registra un cierre, ve las clases y los alumnos
    afectados y lo anula; la secretaria no ve «Días de cierre». _(prueba obligatoria)_
22. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 017a» y la regla de los cierres en «Reglas
    para las historias siguientes»), la guía de Windows («Probar los días de cierre»), `README.md` y la nota de la 017
    en `specs/backlog.md`. _(revisor)_

### F. Modelo de la recuperación [017b]

23. **Tabla `recuperaciones_cierre`.** La migración `<marca>_recuperaciones_cierre` crea la tabla (`id`, `academia_id`,
    `cierre_id`, `clase_id`, `fecha date`, `hora_inicio time(0)`, `hora_fin time(0)`, `asignada_por`, `asignada_en`,
    `actualizado_por`, `actualizado_en`) con:
    - únicos `(academia_id, id)`, `recuperaciones_cierre_una_por_clase_key` (`academia_id, cierre_id, clase_id`) y
      `recuperaciones_cierre_una_por_dia_key` (`academia_id, clase_id, fecha`); llaves compuestas a `cierres`, `clases` y
      `usuarios`, sin cascada; índices `(academia_id, fecha)`;
    - `CHECK`: `hora_inicio` en punto de 08:00 a 19:00 y `hora_fin = hora_inicio + 1 hora`; `fecha` de 2000 a 2100;
    - el trigger `recuperaciones_cierre_coherente` (`BEFORE INSERT OR UPDATE`, reglas de función del criterio 2): el
      cierre está `VIGENTE` y la clase es una de sus clases afectadas; la `fecha` es del mismo mes que la del cierre y su
      día ISO no es el `dia_semana` de la clase; la ventana no se cruza con un cierre vigente; `cierre_id` y `clase_id`
      no cambian; y no cambia `fecha` ni las horas si ya hay una asistencia o una falta de esa clase en la fecha anterior.
      Si no, 23514;
    - `cierres_sin_superposicion` (criterio 2) y un `BEFORE UPDATE` de `cierres` (`cierres_anulacion_sin_asistencias`):
      no se anula un cierre si hay una asistencia o una falta en la fecha y clase de una de sus recuperaciones (23514);
    - RLS activada y forzada (`SELECT`, `INSERT`, `UPDATE`; sin `DELETE`); `aquagestion_app`: `SELECT`, `INSERT` y
      `UPDATE` de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en` (y `vigente`, criterio 42).
    - **Ronda 1 (M-2):** `recuperaciones_cierre_una_por_dia_key` pasa a ser único parcial `WHERE vigente` (criterio 42).

    Prueba como app y como dueño: cada regla con su borde (el último día del mes y el primero del siguiente; el mismo día
    de la semana de la clase; una clase no afectada; un cierre anulado; dos recuperaciones de la misma clase en la misma
    fecha), otra academia (23503) y lo que no puede la app (42501). _(crítico)_ (HU-41, RN-33, D-23)
24. **La asistencia y la falta de una recuperación, en la base.** Sin columnas nuevas (DT-5): una asistencia o una falta
    de la recuperación es una fila con `clase_id` de la clase y `fecha` de la recuperación; la asistencia lleva `tipo`
    `RECUPERACION`. El trigger del criterio 3 compara con la ventana de la recuperación y no con las horas de la clase.
    `inasistencias_una_por_clase_key` no cambia (la clase normal y la recuperación de un mismo día son de clases
    distintas, criterio 23). Desde la ronda 1 (D-33), la asistencia `RECUPERACION` queda fuera de
    `asistencias_un_dia_key` y tiene su propio único y su trigger (criterio 41). _(crítico)_ (D-07, RN-16, D-33)

### G. Asignar la recuperación [017b]

25. **Aislamiento.** El `{claseId}` de una clase de otra academia, de una clase no afectada por ese cierre o que no
    existe responde el mismo 404 `NO_ENCONTRADO`. La lectura de recuperaciones del marcado, la tarea, los paneles y el
    choque del entrenador solo mira la academia de la sesión. _(crítico)_ (D-23)
26. **Asignar o cambiar.** `PUT /api/cierres/{id}/recuperaciones/{claseId}` con `asignarRecuperacionSchema`
    (`{ fecha, horaInicio, motivo? }`, estricto) responde 200 con `{ recuperacion }` (`{ fecha, horaInicio, horaFin,
    asignadaEn, actualizadaEn }`). En una transacción: `bloquearActorVigente` con `objetivoId` el entrenador de la clase
    (leído antes con RLS y sin bloqueo, DT-44 de 016) → el consultivo exclusivo → en este orden: 404 → cierre `ANULADO`,
    409 `CIERRE_ANULADO` → ya tiene recuperación y su ventana empezó, 409 `RECUPERACION_YA_EMPEZO` → la misma fecha y hora
    que la guardada, 200 sin escribir ni auditar → cambio sin `motivo` (3 a 200 caracteres visibles), 409
    `MOTIVO_OBLIGATORIO` (en la primera asignación el motivo es opcional y no se guarda) → 409 `HORARIO_NO_PERMITIDO` con
    `detalles.motivo` `PASADO` (el inicio no es posterior a «ahora»), `OTRO_MES` o `DIA_DE_LA_CLASE` → 409
    `HORARIO_CERRADO` → 409 `ENTRENADOR_OCUPADO` con `detalles.choque` (`tipo` `CLASE`, `CLASE_PARTICULAR` o
    `RECUPERACION`) → 409 `ALUMNOS_CON_CLASE_ESE_DIA` con `detalles.alumnos` (`{ nombres, apellidos }` de los alumnos
    afectados, también los de matrícula `RESERVADA`, que ya tienen una clase suya ese día de la semana o una recuperación
    vigente esa fecha, DR-9) → escribe. No toca cupos ni `bloquearClasesParaCupo`
    (DR-9). Solo mira las matrículas del momento de asignar: si después una renovación, una inscripción o un cambio de
    horario le dan al alumno una clase ese día, las dos sesiones valen (criterio 41, D-33). _(crítico)_ (HU-41, DR-7 a
    DR-9)
27. **Choque del entrenador en los dos sentidos.** El choque del criterio 26 es una clase grupal `activo` del entrenador
    ese día ISO a esa hora, una particular suya no `CANCELADA` que se cruza u otra recuperación vigente de una de sus
    clases a esa fecha y hora. En la 016, crear, editar, autorizar o reprogramar una particular que se cruza con una
    recuperación vigente del mismo entrenador responde `ENTRENADOR_OCUPADO` con `tipo: 'RECUPERACION'`. Prueba
    determinista: una asignación y el alta de una particular del mismo entrenador a la misma hora, a la vez: una 200 o 201
    y la otra `ENTRENADOR_OCUPADO`. _(crítico)_ (DR-9, DR-5 de 016)
28. **Auditoría.** `RECUPERACION_ASIGNADA` (entidad `cierre`, `datosDespues: { claseId, fecha, horaInicio }`) y
    `RECUPERACION_CAMBIADA` (con `motivo`, `datosAntes` y `datosDespues`), en la misma transacción, con la IP y sin DNI. Un
    200 sin cambios o un rechazo no audita. _(crítico)_ (RN-22: cambio de horario)

### H. Asistencia en la recuperación [017b]

29. **Marcar la recuperación.** `POST /api/asistencias/qr` y `/manual` no cambian de forma. Las sesiones del alumno el
    día D son su clase normal de D (si no está cerrada) y las recuperaciones vigentes con fecha D de las clases de su
    matrícula para las que es «alumno con la recuperación». El marcado elige la sesión cuya ventana contiene «ahora» y,
    si es una recuperación, inserta la asistencia con `tipo` `RECUPERACION`, la clase, la matrícula del mes, `fecha` D,
    el estado de llegada contra el inicio de la recuperación con la tolerancia (D-11), y descuenta una clase de esa
    matrícula (RN-33: «la asistencia a la recuperación sí cuenta»; RN-14). Responde 201 con `resultadoAsistenciaSchema`
    más `recuperacion: { fecha, horaInicio, horaFin, fechaCerrada }`, clave que solo aparece en las recuperaciones (DT-9).
    Valen, en el mismo orden, las validaciones `d` a `i` del criterio 7 de la 009 con la sesión elegida en lugar de la
    clase de hoy (`ASISTENCIA_YA_REGISTRADA` si ya tiene la asistencia de esa sesión, criterio 41); `j` ya está en la
    definición de «alumno con la recuperación». _(crítico)_ (HU-41, RN-14 a RN-16, D-33)
30. **Ventana de la recuperación en America/Lima.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`, una recuperación el sábado
    12/12/2026 de 19:00 a 20:00 (clase cerrada el lunes 7/12): `2026-12-12T23:59:59.999Z` responde `FUERA_DE_HORARIO`;
    `2026-12-13T00:00:00.000Z` registra `PUNTUAL` con `fecha` 2026-12-12; con 10 minutos, `00:10:59.999Z` `PUNTUAL` y
    `00:11:00.000Z` `TARDE`; `01:00:00.000Z` `FUERA_DE_HORARIO`. Ese sábado a las 19:30, un alumno de otra clase o uno que
    entró a la clase después del 7/12 a las 19:00 (`agregada_en` o `creado_en`) responde `FUERA_DE_HORARIO` (no es su
    sesión); uno con la matrícula `RESERVADA`, el código de la 009 (`PAGO_EN_VERIFICACION` o `MENSUALIDAD_NO_VIGENTE`).
    _(crítico)_ (D-11, D-16, RNF-12)
31. **Registro posterior de la recuperación.** `POST /api/asistencias/posterior` con `fecha` D y una `horaLlegada` dentro
    de la ventana de una recuperación ya terminada del alumno la registra con `tipo` `RECUPERACION`, `registro_posterior`,
    el motivo y su auditoría `ASISTENCIA_POSTERIOR_REGISTRADA` (con `recuperacion: true` en `datosDespues`), y cubre la
    falta de esa recuperación (su clase y su fecha) si existe, nunca la de otra sesión del día (criterio 41). Las demás
    reglas del criterio 28 de la 009 no cambian. _(crítico)_ (D-16)
32. **Falta en la recuperación.** La tarea de faltas registra la falta (`clase_id` de la clase, `fecha` de la
    recuperación) del «alumno con la recuperación» que no tiene la asistencia de esa recuperación (criterio 41; una
    asistencia de su clase normal o una `PARTICULAR` ese día no la evitan), al terminar la ventana, con las demás condiciones del criterio 24 de la 009 (le quedan clases, pago confirmado antes del inicio de
    la recuperación, no `INACTIVO`). Una recuperación de un cierre anulado no genera falta. La falta no descuenta. Bordes
    del criterio 25 de la 009 con la recuperación de 19:00 a 20:00. _(crítico)_ (D-08, DR-11)
33. **Idempotencia y concurrencia.** Las reglas de clave de los criterios 13 y 36 de la 009 valen igual. Pruebas
    deterministas, sin `40P01` ni 500: dos marcados de la misma recuperación con claves distintas (201 y
    `ASISTENCIA_YA_REGISTRADA`; una fila y un descuento); un cambio de la recuperación y un marcado en el borde de su
    inicio (o el cambio 200 y el marcado `FUERA_DE_HORARIO`, o el marcado 201 y el cambio `RECUPERACION_YA_EMPEZO`); la
    anulación del cierre y un marcado de su recuperación; la tarea y un registro posterior de la recuperación (sin falta
    sin cubrir junto a la asistencia). _(crítico)_
34. **Consulta del mes.** En `GET /api/alumnos/{id}/asistencias`, `/api/mi-panel/asistencias` y
    `/api/mis-alumnos/{id}/asistencias`, la asistencia y la falta de una recuperación muestran las horas de la
    recuperación y `recuperacion: { fechaCerrada }`, clave que solo aparece en ellas (DT-9); el entrenador las ve si la
    clase es suya. Los demás registros no cambian. _(crítico)_ (D-08, RN-18)
35. **No vale fuera de su sitio.** Una asistencia `RECUPERACION` nunca se registra fuera de la ventana de una recuperación
    vigente del alumno (la API y, desde la ronda 1, la base, criterio 41); la ocurrencia cerrada nunca se marca. Un
    alumno con su clase normal y la recuperación el mismo día (porque una renovación, una inscripción o un cambio de
    horario llegaron después de asignar la recuperación) tiene dos sesiones: marca las dos, cada una descuenta una
    clase y cada una a la que no va es una falta (criterio 41, D-33). _(crítico)_ (RN-16, D-33; corregido en el ataque
    ronda 1, A-1)

### I. Paneles [017b]

36. **El alumno y el apoderado.** `GET /api/mi-panel/cierres`, con `@Permiso('VER_CARNET')` y alcance `PROPIO`
    (`exigirAlcancePropio`, como `GET /api/mi-panel`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403), responde
    `{ hoy, cierres }`: cada ocurrencia cerrada de un cierre vigente con `fecha` desde el primer día del mes en curso,
    incluida en sus matrículas `VIGENTE` del mes en curso o del siguiente, con `fecha`, `todoElDia`, `horaInicio`,
    `horaFin`, `motivo`, `detalle`, `clase { diaSemana, horaInicio, horaFin, nivel }` y `recuperacion` (`{ fecha,
    horaInicio, horaFin }` o `null`), por fecha y hora. Sin ids. El alumno sale de la sesión: `?alumnoId=` y los
    agregados del criterio 2 de 011 no cambian nada; un hermano no ve los del otro. Solo lectura; `Cache-Control:
    no-store`. _(crítico)_ (HU-41, D-14, RN-29)
37. **El entrenador.** `GET /api/mi-horario/cierres`, con `@Permiso('VER_FICHA_ALUMNO')` y alcance `SUS_ALUMNOS`
    (`exigirAlcanceDelEntrenador`), responde `{ hoy, cierres }`: los cierres vigentes con `fecha` desde el primer día del
    mes en curso que afectan a clases suyas (por el `entrenador_id` actual), cada clase con su hora, nivel, número de
    alumnos afectados y su recuperación o `null`. Sin nombres de alumnos (los ve en su lista, 012). `?entrenadorId=` se
    ignora. `Cache-Control: no-store`. _(crítico)_ (HU-41, RN-18)

### J. Contratos, web, semilla y documentación [017b]

38. **Contratos.** En `cierres.ts`: `asignarRecuperacionSchema`, `recuperacionSchema`, `misCierresSchema` y
    `cierresDelEntrenadorSchema`; `recuperacion` y `clasesSinRecuperacion` en el detalle y la lista; en `asistencia.ts`,
    `recuperacion?` en `resultadoAsistenciaSchema` y en los registros de `asistenciaDelMesSchema`. Todos estrictos.
    _(prueba obligatoria)_
39. **Web.** En `/panel/cierres/{id}`, «Asignar recuperación» o «Cambiar» en cada clase (fecha y hora; el motivo al
    cambiar), con los errores en su campo y la lista de `ALUMNOS_CON_CLASE_ESE_DIA`; el resultado del escaneo muestra la
    etiqueta «Recuperación»; el panel del alumno, la sección «Cierres y recuperaciones» («Cerrado el 7/12 (feriado) · se
    recupera el sábado 12/12 de 19:00 a 20:00» o «Recuperación por definir»); `/panel/mi-horario`, la sección «Cierres y
    recuperaciones». Semilla: la recuperación del cierre de la semilla. E2E: el administrador asigna la recuperación y el
    alumno la ve en su panel; una recuperación sembrada ayer se registra después con motivo. _(prueba obligatoria)_
40. **Documentación.** Lo del criterio 22 para la 017b («Probar las recuperaciones»). _(revisor)_

### K. Ronda 1 de la 017b

41. **La recuperación no cuenta para «una por día» (D-33).** Cada sesión del alumno el día D (definiciones) admite su
    propia asistencia, descuenta su propia clase y genera su propia falta. _(crítico)_ (ataque ronda 1, A-1; D-33, RN-14,
    RN-16, D-08, D-16)
    - **Base.** La migración `<marca>_recuperacion_fuera_de_una_por_dia`, posterior a las de la 017b:
      - vuelve a crear `asistencias_un_dia_key` con el mismo nombre y las mismas columnas `(academia_id, alumno_id,
        fecha)` y el predicado `tipo NOT IN ('PARTICULAR', 'RECUPERACION')`;
      - crea el único parcial `asistencias_una_por_recuperacion_key` sobre `(academia_id, alumno_id, clase_id, fecha)`
        `WHERE tipo = 'RECUPERACION'`;
      - crea el trigger `asistencias_recuperacion_coherente` (`BEFORE INSERT`, por fila, reglas de función del criterio
        2): una fila `RECUPERACION` con `clase_id` y sin `clase_particular_id`, de una clase que la transacción ve, exige
        una recuperación vigente (cierre `VIGENTE` y `vigente`, criterio 42) de esa academia, `clase_id` y `fecha`, con
        `llegada_en` dentro de su ventana en Lima; si no, 23514 con el nombre del trigger. Las demás filas pasan sin
        juzgar (responden el `CHECK` de la 016, la llave o la política). Se dispara después de
        `asistencias_fuera_de_cierre` (orden alfabético), que conserva su 23514 en una ventana cerrada.

      Prueba como app y como dueño: una `NORMAL` y una `RECUPERACION` del mismo alumno y fecha se aceptan; dos
      `RECUPERACION` de la misma clase y fecha, 23505 `asistencias_una_por_recuperacion_key`; dos `RECUPERACION` de dos
      recuperaciones distintas el mismo día se aceptan; `NORMAL` con `NORMAL` o con `FUERA_HORARIO`, 23505
      `asistencias_un_dia_key` como hoy; una `RECUPERACION` sin recuperación de esa clase y fecha, de una recuperación de un
      cierre anulado o con `llegada_en` un milisegundo antes del inicio o justo en el fin de la ventana, 23514
      `asistencias_recuperacion_coherente`; con la sesión de la base en `Asia/Tokyo` y la recuperación del sábado
      12/12/2026 de 19:00 a 20:00, `llegada_en` `2026-12-13T00:59:59.999Z` se acepta y `01:00:00.000Z` no. `inasistencias_una_por_clase_key` no cambia.
    - **Marcado y registro posterior.** La sesión se elige como en DT-17 y DT-36 (la que contiene «ahora» o
      `horaLlegada`; si ninguna, la primera por hora de inicio). La validación `e` del criterio 7 de la 009 responde
      `ASISTENCIA_YA_REGISTRADA` solo si ya existe la asistencia de **esa** sesión, y `detalles.asistenciaDeHoy` es esa
      asistencia; la asistencia de otra sesión del día no cambia nada. Un 23505 de
      `asistencias_una_por_recuperacion_key` se trata como el de `asistencias_un_dia_key` (se decide otra vez después
      del `ROLLBACK`, criterio 12 de la 009). El registro posterior cubre solo la falta de la sesión registrada.
    - **Faltas.** La tarea registra la falta de la clase normal si no existe su asistencia (cualquier asistencia de D que
      no sea `PARTICULAR` ni `RECUPERACION`) y la de cada recuperación si no existe la suya; quien no va a ninguna de dos
      sesiones que empiezan a distinta hora recibe dos faltas (a la misma hora, una sola: ver «Dos sesiones a la misma
      hora»). El invariante del criterio 27 de la 009 vale por sesión: nunca una falta sin cubrir y la
      asistencia de la misma clase y fecha.
    - **Consulta del mes** (criterio 34): los registros de las dos sesiones de un día aparecen, ordenados por fecha y, a
      igual fecha, por la hora de inicio de la sesión.
    - **El caso de la ronda** (API, `RELOJ` fijo, `TZ=Asia/Tokyo`): el 11/11/2026 se asigna el miércoles 9/12 a las 10:00
      la recuperación de la clase de los lunes de las 18:00 cerrada el 7/12; el 26/11 el alumno renueva diciembre con
      lunes, miércoles y viernes a las 18:00 y lo paga. El 9/12 a las 10:05, 201 con `recuperacion` y `tipo`
      `RECUPERACION`; a las 18:05, 201 sin `recuperacion` y `tipo` `NORMAL`; dos filas y `clases_usadas` sube 2. Otra
      lectura a las 10:30 responde `ASISTENCIA_YA_REGISTRADA` con la asistencia de las 10:05, y otra a las 18:20, con la
      de las 18:05. Con una sola clase restante, la segunda sesión responde `SIN_CLASES_RESTANTES`. Si no va a ninguna,
      la tarea del 9/12 a las 20:00 deja dos faltas (la de la clase de los lunes con fecha 9/12 y la de la clase de los
      miércoles); un registro posterior a las 18:05 cubre solo la segunda.
    - **Concurrencia** (determinista, espera comprobada en `pg_locks`, sin `40P01` ni 500): un registro posterior de la
      recuperación ya terminada y un marcado de la clase normal del mismo alumno a la vez: los dos 201, dos filas y
      `clases_usadas` sube 2; con una sola clase restante, uno 201 y el otro `SIN_CLASES_RESTANTES`.
    - **Dos sesiones a la misma hora** (P-1, aprobada por Bryan el 05/12/2026): si dos sesiones del alumno el día D empiezan a
      la misma hora, el marcado y el posterior eligen la clase normal y, entre recuperaciones, la de la fecha cerrada más
      antigua y luego la de menor `clase_id`; con la asistencia de una de ellas, marcar en la otra responde
      `ASISTENCIA_YA_REGISTRADA` con esa asistencia; la tarea no registra la falta de una sesión que empieza a la misma
      hora que otra del alumno con asistencia. Así nunca se descuentan dos clases por una hora en la piscina.
      - **P-1 prefiere la clase normal solo si su ocurrencia de D está incluida en la mensualidad** (definiciones de la
        009, con el ajuste `agregada_en` de la 010c). Si no lo está (por ejemplo, un cambio de horario de la 010c hecho
        durante la clase), P-1 elige entre las recuperaciones de esa hora con el mismo orden: el marcado y el registro
        posterior validan y registran la recuperación (con las demás validaciones en regla, 201 con `recuperacion` y
        `tipo` `RECUPERACION`), nunca `CLASE_NO_INCLUIDA` por la clase normal, y la tarea no registra falta de la clase
        normal no incluida. _(ataque ronda 2, B-2)_
      - **A la misma hora, como mucho una falta: la de la sesión que P-1 elige.** Si ninguna de las sesiones que
        empiezan a esa hora tiene asistencia, la tarea registra solo la falta de la sesión que P-1 elegiría y ninguna
        de las demás; si alguna tiene asistencia, ninguna. El registro posterior a esa hora elige esa misma sesión y
        cubre esa falta, así que nunca queda una falta sin cubrir de una hora a la que el alumno sí fue. Ejemplo: clase
        normal incluida y una recuperación, las dos el 9/12 a las 10:00, sin asistencia: la tarea deja una sola falta,
        la de la clase normal; un registro posterior a las 10:05 la cubre. Con la clase normal no incluida, la única
        falta es la de la recuperación. Con dos recuperaciones a las 10:00 y la clase normal a otra hora, una falta de
        esa hora (la de la fecha cerrada más antigua) y la de la clase normal. _(ataque ronda 2, M-1)_
42. **La recuperación de un cierre anulado libera su fecha.** _(crítico)_ (ataque ronda 1, M-2; DR-4, DT-30)
    - **Base.** La migración `<marca>_recuperaciones_cierre_vigente` agrega a `recuperaciones_cierre` la columna
      `vigente boolean NOT NULL DEFAULT true`; pone `vigente = false` en las filas cuyo cierre ya está `ANULADO`; vuelve a
      crear `recuperaciones_cierre_una_por_dia_key` como índice único parcial sobre `(academia_id, clase_id, fecha)`
      `WHERE vigente`; da a `aquagestion_app` `UPDATE (vigente)`; y crea el trigger `recuperaciones_cierre_al_anular`
      (`AFTER UPDATE` de `cierres`, por fila, reglas de función del criterio 2) que, en la transición `VIGENTE → ANULADO`,
      pone `vigente = false` en todas las recuperaciones de ese cierre en la misma sentencia. `recuperaciones_cierre_coherente`
      suma: una fila nace con `vigente` verdadero; `vigente` solo pasa de verdadero a falso y solo si su cierre está
      `ANULADO`; nunca vuelve a verdadero; una fila con `vigente` falso no cambia ninguna otra columna. Si no, 23514.
      Invariante: `vigente` ⇔ su cierre está `VIGENTE`.

      Prueba como app y como dueño: anular un cierre deja `vigente` falso en todas sus recuperaciones y en ninguna de
      otro cierre ni de otra academia; dos filas vigentes de la misma clase y fecha, 23505
      `recuperaciones_cierre_una_por_dia_key`; una no vigente y otra vigente de la misma clase y fecha se aceptan; un
      `INSERT` con `vigente` falso, un `UPDATE` de falso a verdadero, uno de verdadero a falso con el cierre `VIGENTE` y
      uno de `fecha` en una fila no vigente, 23514.
    - **API.** Con el cierre C1 del lunes 7/12 y la recuperación de su clase el miércoles 9/12 a las 10:00, anulado, y el
      cierre C2 registrado de nuevo el 7/12 con esa clase afectada: `PUT /api/cierres/{C2}/recuperaciones/{claseId}` con
      el 9/12 a las 10:00 (o a otra hora del 9/12) responde 200 y audita `RECUPERACION_ASIGNADA`. Con C1 todavía
      vigente, la misma asignación en otro cierre vigente sigue respondiendo `HORARIO_NO_PERMITIDO` con `motivo`
      `DIA_DE_LA_CLASE` (DT-30). La anulación sigue rechazando con `RECUPERACION_YA_EMPEZO` o con
      `cierres_anulacion_sin_asistencias` lo que ya rechazaba; las lecturas de recuperaciones vigentes (marcado, tarea,
      choque del entrenador, `ALUMNOS_CON_CLASE_ESE_DIA`, paneles, defensas del criterio 3) no cambian de resultado.

## Casos límite

- **Feriado anunciado con tiempo:** se registra el cierre y la recuperación puede quedar antes o después del feriado,
  dentro del mismo mes (DR-8).
- **Cierre el último día del mes y ningún día libre después:** la recuperación puede ir antes del cierre; si no hay
  fecha posible, la clase queda sin recuperar (DR-8; la 018 podrá darla como recuperable).
- **Avería a media mañana:** a las 09:40 se cierra de 10:00 a 20:00; la clase de 09:00 sigue y se marca.
- **Cierre olvidado de un día pasado:** no se puede registrar (DR-3); las faltas de ese día quedan.
- **Un alumno se inscribe después del cierre registrado y antes de la fecha cerrada:** la clase cerrada está en su
  cobro (DR-5) y es «alumno con la recuperación».
- **Recuperación antes del cierre y un alumno que se inscribe entre las dos:** pagó la clase cerrada y la recuperación ya
  pasó (riesgo aceptado).
- **Cambio de horario (010c) después de asignar la recuperación:** quien sale de la clase pierde la recuperación; quien
  entra después de la ocurrencia cerrada no la tiene.
- **Renovación, inscripción o cambio de horario después de asignar, con una clase el día de la recuperación:** el alumno
  tiene dos sesiones ese día; las dos se marcan y descuentan, y cada una a la que no va es una falta (criterio 41, D-33).
- **Anular un cierre y registrarlo de nuevo para corregirlo:** la recuperación anulada libera su fecha y se puede
  asignar la misma (criterio 42).
- **Clase de 19:00 a 20:00 cerrada el 30/11:** sin falta aunque en UTC ya sea 1/12 (criterio 15).
- **Clase sin alumnos afectados:** aparece en el detalle con 0 alumnos; asignarle recuperación es opcional.
- **Clase desactivada después del cierre:** deja de ser afectada (definición); su recuperación, si la tenía, sigue en la
  tabla pero nadie la tiene (sin alumnos, DR-5 de 004).
- **Particular pagada en una franja cerrada y no reprogramada:** sigue `PAGADA`; si la sesión se dio, se registra (DR-6).
- **Dos cierres seguidos (08:00–12:00 y 12:00–20:00):** se aceptan; no se cruzan.

## Reglas de negocio aplicables

- **RN-33 y HU-41:** el administrador registra el cierre y las fechas de recuperación; la clase cerrada no se descuenta y
  la asistencia a la recuperación sí (criterios 7, 15, 26 y 29).
- **D-08 y HU-42:** el día de cierre no genera falta (criterio 15); la recuperación sí puede generarla (DR-11).
- **RN-14 a RN-16, D-11 y D-16:** la recuperación se marca durante su ventana, puntual o tarde, y descuenta una clase.
- **D-33 (ajusta RN-16 para las recuperaciones):** la asistencia a una recuperación no cuenta para «una asistencia por
  día»; RN-16 sigue valiendo entre las clases normales (criterio 41).
- **RN-22 y RNF-06:** auditoría del cierre, su anulación y cada cambio de horario de la recuperación.
- **Sección 2.1, D-23 y D-29:** solo el administrador de la academia; el Superadmin no entra.

## Contrato

**Esquemas:** criterios 19 y 38. Todas las rutas son de academia y piden sesión.

| Método y ruta | Permiso | Respuesta | Entrega |
| --- | --- | --- | --- |
| `GET /api/cierres` | `REGISTRAR_DIAS_CIERRE` | 200 lista | 017a |
| `POST /api/cierres` | `REGISTRAR_DIAS_CIERRE` | 201 o 200 `{ cierre }` | 017a |
| `GET /api/cierres/{id}` | `REGISTRAR_DIAS_CIERRE` | 200 detalle | 017a |
| `POST /api/cierres/{id}/anulacion` | `REGISTRAR_DIAS_CIERRE` | 200 `{ cierre }` | 017a |
| `POST /api/asistencias/qr`, `/manual`, `/posterior` (cambian) | `REGISTRAR_ASISTENCIA` | `CLASE_CERRADA`; recuperación | 017a, 017b |
| Rutas de escritura de `/api/clases-particulares` (cambian) | las de la 016 | `HORARIO_CERRADO`; choque `RECUPERACION` | 017a, 017b |
| `PUT /api/cierres/{id}/recuperaciones/{claseId}` | `REGISTRAR_DIAS_CIERRE` | 200 `{ recuperacion }` | 017b |
| Consultas del mes (cambian) | las de 009b, 011 y 012 | `recuperacion?` | 017b |
| `GET /api/mi-panel/cierres` | `VER_CARNET` (`PROPIO`) | 200 | 017b |
| `GET /api/mi-horario/cierres` | `VER_FICHA_ALUMNO` (`SUS_ALUMNOS`) | 200 | 017b |

**Errores nuevos (409):** `CIERRE_NO_PERMITIDO` (`detalles.motivo`), `CIERRE_SUPERPUESTO`, `CIERRE_YA_EMPEZO`,
`HORARIO_CERRADO` y el rechazo de asistencia `CLASE_CERRADA`; en la 017b, `RECUPERACION_EN_EL_CIERRE`,
`RECUPERACION_YA_EMPEZO`, `CIERRE_ANULADO` y `ALUMNOS_CON_CLASE_ESE_DIA`. Se reutilizan `SOLICITUD_INVALIDA`,
`NO_ENCONTRADO`, `CLAVE_YA_USADA`, `HORARIO_NO_PERMITIDO` (motivos nuevos `OTRO_MES` y `DIA_DE_LA_CLASE`),
`ENTRENADOR_OCUPADO` (tipo nuevo `RECUPERACION`) y `MOTIVO_OBLIGATORIO`.

**Auditoría:** `CIERRE_REGISTRADO`, `CIERRE_ANULADO`, `RECUPERACION_ASIGNADA` y `RECUPERACION_CAMBIADA` (entidad
`cierre`). **Permisos:** sin filas nuevas. **Correos y avisos:** ninguno (DR-12, D-08, D-19). **Tareas:** ninguna nueva;
cambia la de faltas.

## Cambios al modelo de datos

- **[017a] Migración `<marca>_cierres`** (criterios 1 a 3): tipos `motivo_cierre` y `estado_cierre`; tabla `cierres`
  con sus `CHECK`, índices, RLS, privilegios y los triggers `cierres_transiciones` y `cierres_sin_superposicion`; en
  `asistencias` e `inasistencias`, los triggers `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre`. Sin
  migración de datos.
- **[017b] Migración `<marca>_recuperaciones_cierre`** (criterios 23 y 24): tabla `recuperaciones_cierre` con sus
  `CHECK`, únicos, RLS, privilegios y el trigger `recuperaciones_cierre_coherente`; nuevas versiones de las funciones de
  `cierres_sin_superposicion`, `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (miran las
  recuperaciones) y el trigger `cierres_anulacion_sin_asistencias`. Sin columnas nuevas en `asistencias` ni en
  `inasistencias` (DT-5).
- **[017b, ronda 1] Migración `<marca>_recuperacion_fuera_de_una_por_dia`** (criterio 41, DT-44): `asistencias_un_dia_key`
  con el predicado `tipo NOT IN ('PARTICULAR', 'RECUPERACION')`, el único parcial `asistencias_una_por_recuperacion_key` y
  el trigger `asistencias_recuperacion_coherente`. Sin migración de datos (hoy no hay dos asistencias de un día).
- **[017b, ronda 1] Migración `<marca>_recuperaciones_cierre_vigente`** (criterio 42, DT-30): columna `vigente`, su
  migración de datos, `recuperaciones_cierre_una_por_dia_key` parcial `WHERE vigente`, `UPDATE (vigente)` para la app,
  el trigger `recuperaciones_cierre_al_anular` y la nueva versión de `recuperaciones_cierre_coherente`.

## Fuera de alcance

- **Clases recuperables por alumno y su agenda en otra clase con cupo** (HU-35, HU-36, RN-23, RN-24): 018. Una clase
  cerrada que no se recuperó no pasa sola a recuperable.
- **Asistir a la recuperación de otra clase** o en otro horario (HU-38, RN-30): 020 (y la 018, si agenda en una
  recuperación).
- **Recuperación por alumno, con otro entrenador o de otra duración** (DR-7).
- **Cierres de días pasados y borrar faltas ya registradas** (DR-3).
- **Editar un cierre** (se anula y se registra otro, DR-4) y **un cierre de varios días en una sola fila** (DR-2).
- **Avisos por correo o WhatsApp** del cierre (DR-12, D-08).
- **Reporte R15 exportable:** Fase 3.

## Impacto en especificaciones anteriores

- **009:** el marcado y el registro posterior suman `CLASE_CERRADA` (criterios 13 y 14) y, en la 017b, la sesión de
  recuperación (29 a 31); la tarea de faltas excluye las ocurrencias cerradas (15) y suma las recuperaciones (32); el
  orden de bloqueos suma el consultivo compartido (16); la consulta del mes suma `recuperacion?` (34). Desde la ronda 1
  (D-33), «una por día» (criterios 1, 7e, 12, 24 y 27 de la 009) no cuenta las asistencias `RECUPERACION` (41).
- **016:** `HORARIO_CERRADO` y el choque con recuperaciones en las escrituras de particulares (17, 27).
- **011 y 012:** rutas nuevas bajo `/mi-panel` y `/mi-horario`; `miPanelSchema` y `miHorarioSchema` no cambian (DT-8).
- **005 y 010:** el cobro y las clases restantes no cambian (DR-5).
- **A1 (cambio a pruebas protegidas, aprobado por Bryan el 04/12/2026).** Las listas exactas suman las tablas `cierres` y
  `recuperaciones_cierre` (la primera en la 017a y la segunda en la 017b, cuando se cree), los tipos `motivo_cierre` y
  `estado_cierre` y sus privilegios, sin quitar nada y con la nota
  en la cabecera, como A1 de 016: `backend/src/infraestructura/prisma/privilegios-app.test.ts`,
  `scripts/test/rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts` y
  `scripts/test/integracion/migraciones.test.mjs`.
- **A2 (cambio a pruebas protegidas, aprobado por Bryan el 04/12/2026).** `packages/contratos/src/asistencia.test.ts` (009): la lista
  exacta de `CODIGOS_RECHAZO_ASISTENCIA` suma `CLASE_CERRADA: 'AMARILLA'`. Motivo: RN-33 (la piscina cerrada no admite
  marcar).
- **A3 (corrección de preparación, aprobada por Bryan el 04/12/2026).** `backend/test/integracion/cierres/particulares.test.ts`:
  la persona se siembra antes de la instantánea, porque la propia prueba la insertaba entre las dos fotos.
- **A4 (corrección de preparación, aprobada por Bryan el 04/12/2026).** `backend/test/integracion/cierres/anular.test.ts`:
  la franja ya empezada no se cruza con el cierre de todo el día, que el criterio 2 (DR-2) prohíbe.
- **A5 (017b, aprobado por Bryan el 04/12/2026).** Dos pruebas protegidas de la 017a: la lista exacta de claves del ítem
  de la lista en `backend/test/integracion/cierres/lista-y-detalle.test.ts` suma `clasesSinRecuperacion` (criterio 11), y
  `vaciarCierres()` de `backend/test/utilidades/escenario-cierres.ts` trunca `recuperaciones_cierre, cierres` juntas,
  porque la llave de `recuperaciones_cierre` impide truncar `cierres` sola.
- **A6 (017b, corrección de preparación, aprobada por Bryan el 05/12/2026).** En `backend/test/integracion/recuperaciones/`:
  `choque-entrenador.test.ts` siembra la persona antes de la instantánea y usa una particular de 19:30 a 20:00 (la 016
  exige terminar a las 20:00); `faltas.test.ts` siembra por Yape los dos alumnos del pago antes y después del inicio
  (la reserva en efectivo vencía en otro mes); `marcar.test.ts` exige la falta legítima del lunes y ninguna del martes;
  `concurrencia.test.ts` no asume el orden de las respuestas, que PostgreSQL no garantiza. A5 cambió además el otro
  `TRUNCATE cierres` suelto de `lista-y-detalle.test.ts`, por la misma causa.
- **A7 (017b, ronda 1, aprobado por Bryan el 05/12/2026).** Por D-33 la asistencia `RECUPERACION` sale de «una por día»
  (criterio 41). Cambian solo los casos que exigían RN-16 entre la clase normal y la recuperación; ningún otro caso se
  quita ni se debilita, y cada archivo lleva la nota en la cabecera:
  - `backend/test/integracion/asistencia/tabla-checks-unicos.test.ts` (009, criterio 1): el `it.each` «una fila NORMAL y
    otra %s … fallan con 23505 en `asistencias_un_dia_key`» deja de incluir `RECUPERACION` (siguen `NORMAL` y
    `FUERA_HORARIO`), y la cabecera dice «de cualquier tipo distinto de `PARTICULAR` y `RECUPERACION`». El caso de
    `RECUPERACION` pasa a las pruebas del criterio 41.
  - `backend/test/integracion/recuperaciones/modelo-triggers.test.ts` (017b, criterio 24): el caso «la asistencia de la
    recuperación cuenta para "una por día"» pasa a exigir que la `NORMAL` del mismo día se acepte y que una segunda
    `RECUPERACION` de la misma clase y fecha responda 23505 `asistencias_una_por_recuperacion_key`; la parte de
    `inasistencias_una_por_clase_key` no cambia. Cabecera ajustada.
  - `backend/test/integracion/recuperaciones/marcar.test.ts` (017b, criterio 35): el caso «el mismo día que la clase
    normal» pasa a exigir dos 201 (`NORMAL` y `RECUPERACION`), dos descuentos y ninguna falta del martes. Cabecera
    ajustada.
  - Las cabeceras de `recuperaciones/faltas.test.ts` (criterio 32) dicen «sin la asistencia de esa recuperación» en lugar
    de «sin asistencia (no `PARTICULAR`) ese día»; sus casos no cambian.
  - No cambian, porque sus aserciones siguen valiendo con el nuevo predicado (PostgreSQL lo escribe
    `tipo <> ALL (ARRAY['PARTICULAR', 'RECUPERACION'])`): `asistencia/tabla-modelo.test.ts` (criterio 1 de 009) y
    `clases-particulares-sesion/modelo-asistencia-catalogo.test.ts` (criterio 29 de 016). Tampoco los de la 016 con
    `clase_particular_id` y `tipo` `RECUPERACION` (el trigger nuevo no juzga esas filas).
  - Si el test-writer encuentra otra prueba protegida que exija RN-16 entre una recuperación y otra sesión, o que inserte
    una `RECUPERACION` sin recuperación vigente, para y avisa: entra en A7 solo si es el mismo cambio.
- **A9 (017b, ronda 1, aprobado por Bryan el 05/12/2026).** En `recuperaciones/modelo-triggers.test.ts`, el caso «una
  asistencia de otra clase ese día, o de la misma clase otro día, no impide anular» siembra esas dos asistencias como
  `NORMAL`: eran `RECUPERACION` sin recuperación vigente, que el trigger nuevo del criterio 41 rechaza. Va en el commit de A7.
- **A8 (017b, ronda 1, aprobado por Bryan el 05/12/2026).** Por M-2 (criterio 42): en
  `backend/test/integracion/recuperaciones/modelo-tabla.test.ts` (criterio 23), `recuperaciones_cierre_una_por_dia_key`
  pasa a ser parcial (`WHERE vigente`) y la lista exacta de columnas que la app puede cambiar suma `vigente`; las listas
  exactas de privilegios de `backend/src/infraestructura/prisma/privilegios-app.test.ts` y
  `scripts/test/rol-app-ronda3.test.mjs` suman `recuperaciones_cierre|vigente|UPDATE`. Nada se quita. Si Bryan no lo
  aprueba, el criterio 42 sale de la entrega y M-2 queda como deuda.
- El test-writer comprueba antes si otra prueba protegida fija la lista de triggers de `asistencias` o `inasistencias`,
  la tabla de validaciones del criterio 7 de la 009, el orden de bloqueos del marcado, las claves de
  `resultadoAsistenciaSchema` o de los registros del mes cuando no hay recuperación, `PREFIJOS_SIN_HEAD`, la lista de
  acciones de auditoría o los motivos de `HORARIO_NO_PERMITIDO`. Si alguna lo fija, para y avisa: sería otro cambio A.

## Riesgos aceptados

- **Matrículas posteriores a la recuperación** (renovación, inscripción o cambio de horario): pueden dejar a un alumno
  con su clase y la recuperación el mismo día; son dos sesiones y valen las dos (criterio 41, D-33). Si empiezan a la
  misma hora, solo puede ir a una (P-1).
- **Inscripción entre una recuperación adelantada y el cierre:** el alumno pagó la clase cerrada y ya no puede
  recuperarla (casos límite).
- **Clase reasignada a otro entrenador o clase grupal creada después a la hora de una recuperación:** la 004 no mira las
  recuperaciones; el choque solo se revisa al asignar (como DR-5 de 016).
- **Afectados calculados al leer:** la lista cambia si después hay altas, bajas o cambios de horario (DT-3).
- **El detalle del cierre lo ven las familias:** el formulario lo avisa (DR-12).
- **«Ahora» de la transacción:** como en la 010 y la 016, una espera en el borde decide con el instante leído después de
  bloquear.

## Decisiones

Técnicas, propuestas por el especificador para el orquestador; el detalle y la alternativa descartada están en
`plan.md`: DT-1 (una franja por fila), DT-2 (estado guardado con trigger), DT-3 (afectados al leer), DT-4 (bloqueo
consultivo de cierres), DT-5 (recuperación por clase y fecha, sin columnas nuevas), DT-6 (`CLASE_CERRADA` amarilla),
DT-7 (rutas y `PUT` idempotente), DT-8 (rutas nuevas de los paneles), DT-9 (claves `recuperacion?` opcionales), DT-10
(triggers de defensa no diferidos), DT-11 (módulo `cierres`), DT-12 (todo el día es 00:00–24:00), DT-13 (rangos), DT-14
(códigos de error), DT-15 (auditoría), DT-16 (orden de bloqueos) y DT-17 (elección de la sesión en el marcado). Ronda 1
de la 017b: DT-30 actualizada (columna `vigente`, M-2) y DT-44 (la recuperación fuera de «una por día», A-1).

De negocio, del responsable: **D-33** (05/12/2026, ronda 1 de la 017b, A-1): la asistencia a una recuperación no cuenta
para «una asistencia por día»; cambia DR-10.

## Preguntas abiertas

Para Bryan, en una sola tanda. Cada una con la propuesta del especificador, que es el valor provisional.

- **DR-1. ¿Un cierre es de una academia o de toda la plataforma?** D-23 habla de varias academias «en una misma
  instalación»: es una sola instalación del sistema, no una misma piscina. **Propuesta:** cada academia registra sus
  propios cierres y solo afectan a sus clases; el Superadmin no registra cierres (D-29). **Alternativa:** un cierre de
  la plataforma para todas (no tiene sentido si cada academia tiene su piscina).
- **DR-2. ¿Cómo se registra un cierre?** **Propuesta:** un cierre es un día: «todo el día» o una franja en horas enteras
  entre las 08:00 y las 20:00 (las clases son bloques de una hora); varias franjas o varios días son varios cierres. El
  motivo es feriado, mantenimiento u otro, con un detalle opcional (obligatorio en «otro»). Dos cierres no pueden
  cruzarse. Afecta a todas las clases de ese día de la semana cuya hora cae en la franja. **Alternativa:** un cierre con
  rango de fechas (varios días en un solo registro).
- **DR-3. ¿Se puede registrar un cierre de hoy o de un día pasado?** **Propuesta:** solo hacia adelante: la franja debe
  empezar después de la hora actual (por ejemplo, a las 09:40 se cierra desde las 10:00); «todo el día», desde mañana;
  hasta un año adelante. No días pasados ni clases ya empezadas: esas ya tienen asistencias y faltas, que no se borran.
  **Alternativa:** permitir cierres pasados y borrar sus faltas (cambia la 009: hoy las faltas no se borran).
- **DR-4. ¿Se puede anular o editar un cierre?** **Propuesta:** anular sí, con motivo, mientras no haya empezado el
  cierre ni ninguna de sus recuperaciones; queda en auditoría y sus recuperaciones dejan de valer. Editar no: se anula y
  se registra otro. **Alternativa:** editar la fecha o la franja.
- **DR-5. ¿El cierre cambia el cobro o las clases del mes?** **Propuesta:** no. Como las clases cerradas se recuperan,
  el cobro proporcional y las clases de la mensualidad siguen contándolas (ya decidido en la 005), y la clase cerrada no
  gasta ninguna clase. **Alternativa:** descontarlas del cobro proporcional y no recuperarlas.
- **DR-6. ¿Qué pasa con las clases particulares en un cierre?** **Propuesta:** no se puede crear, autorizar ni
  reprogramar una particular en una franja cerrada. Las que ya estaban no cambian solas: el detalle del cierre las
  muestra para que el administrador las reprograme. Si igual se dio la sesión, se registra. **Alternativa:**
  cancelarlas o moverlas solas (no hay devoluciones en el sistema).
- **DR-7. ¿La recuperación se asigna por clase o por alumno?** **Propuesta:** por clase, como dice HU-41: una fecha y
  hora para todos sus alumnos, con el mismo entrenador y una hora de duración. Puede quedar sin fecha («Recuperación por
  definir») y se puede cambiar, con motivo, antes de que empiece. **Alternativa:** por alumno (es lo de la 018).
- **DR-8. ¿En qué fechas puede caer la recuperación?** **Propuesta:** en el mismo mes de la clase cerrada (antes o
  después del cierre), en el futuro, en bloques de una hora entre 08:00 y 20:00, fuera de un cierre y nunca el mismo día
  de la semana de la clase (una clase se dicta como mucho una vez al día). El motivo del mismo mes: la asistencia
  descuenta de la mensualidad de ese mes, que se cierra al terminar el mes (RN-23). Si no hay fecha posible, la clase no
  se recupera. **Alternativa:** permitir el mes siguiente (cambia el cierre de mes de la 010).
- **DR-9. ¿Qué se revisa al asignar la recuperación?** **Propuesta:** que el entrenador no tenga a esa hora otra clase,
  una particular u otra recuperación, y que ningún alumno de la clase tenga ya una clase suya ese día (para no programar
  dos sesiones el mismo día a propósito; se mantiene tras D-33); si alguno la tiene, el sistema dice quién. No consume
  cupo de otras clases ni se mira si a esa hora hay otra clase del mismo nivel; solo la marcan los alumnos de esa clase.
  **Alternativa:** solo avisar de los choques, sin impedir la asignación.
- **DR-10. ¿Cómo cuenta la asistencia a la recuperación?** **Propuesta:** se marca con el QR o de forma manual durante su
  horario (puntual o tarde con la tolerancia), descuenta una clase de la mensualidad del mes, exige la mensualidad al día
  y clases restantes y se ve con la etiqueta «Recuperación». La marcan los alumnos que tenían la clase cerrada en su
  mensualidad. **Cambiado por D-33 (Bryan, 05/12/2026, ataque ronda 1, A-1):** la asistencia a la recuperación **no**
  cuenta para «una asistencia por día»: el alumno puede ir a su clase normal y a la recuperación el mismo día, cada una
  descuenta su clase y, si falta a las dos, son dos faltas (criterio 41). La propuesta original (que contara como la
  asistencia del día) hacía perder una clase pagada a quien renovaba después de asignada la recuperación.
- **DR-11. ¿Faltar a la recuperación cuenta como falta?** **Propuesta:** sí, como cualquier clase (D-08), y se ve en el
  panel. El día de cierre nunca es falta. **Alternativa:** no registrar falta en la recuperación.
- **DR-12. ¿Quién ve el cierre y cómo se entera?** **Propuesta:** el alumno y el apoderado, en su panel, en «Cierres y
  recuperaciones» (fecha, horas, motivo, detalle y la recuperación o «por definir»); el entrenador, en «Mi horario»; la
  secretaria, al marcar («La piscina está cerrada a esta hora»). Sin correos ni WhatsApp (D-08, D-19). **Alternativa:**
  un correo al alumno y al apoderado con cada cierre y cada recuperación.
- **DR-13. ¿Una o dos entregas?** **Propuesta:** dos, desde esta carpeta: 017a (cierres: registrar, anular, afectados,
  sin marcar ni faltas en la clase cerrada, particulares) y 017b (recuperaciones, su asistencia y su falta, y los paneles
  del alumno y del entrenador). **Alternativa:** una sola entrega.

**Nuevas de la ronda 1 de la 017b (05/12/2026):**

- **P-1. ¿Qué pasa si la clase normal y la recuperación empiezan a la misma hora el mismo día?** Con D-33 las dos
  sesiones valen, pero si una renovación posterior le da al alumno una clase de otro entrenador a la misma hora que la
  recuperación, solo puede estar en una. Un segundo escaneo en esa hora marcaría la otra y le descontaría dos clases por
  una hora en la piscina. **Resuelta por Bryan el 05/12/2026, tal como se proponía:** sesiones a la misma hora cuentan como una
  sola para el marcado: se elige la clase normal; con la asistencia de una, la otra responde `ASISTENCIA_YA_REGISTRADA`;
  y la que no se marcó no genera falta. **Alternativas:** b) se elige la recuperación (la clase normal no genera falta);
  c) dos sesiones independientes también a la misma hora (con el riesgo del doble descuento). Precisada en la ronda 2
  (M-1, B-2, decisión del orquestador porque sigue de «cuentan como una sola»): la clase normal se prefiere solo si su
  ocurrencia está incluida en la mensualidad, y a una misma hora la tarea registra como mucho una falta, la de la
  sesión elegida (criterio 41).
- **A8.** Ver «Impacto en especificaciones anteriores»: cambio a pruebas protegidas del criterio 23 para corregir M-2
  (criterio 42). **Aprobado por Bryan el 05/12/2026.**

## Reglas para las historias siguientes

- **Sesiones de una clase:** una clase se dicta como mucho una vez por día: su ocurrencia normal o una recuperación
  vigente (criterios 23 y 42). Una asistencia o falta con `clase_id` y `fecha` es de la recuperación si hay una vigente
  de esa clase y fecha (DT-5).
- **«Una por día» (D-33):** cuenta las asistencias `NORMAL` y `FUERA_HORARIO`; no las `PARTICULAR` ni las
  `RECUPERACION`. Hoy `asistencias_recuperacion_coherente` exige que toda `RECUPERACION` sea de una recuperación de cierre
  vigente: si la 018 o la 020 usan ese tipo para otra cosa, su spec decide con Bryan si cuenta para «una por día» y
  cambia el trigger y el índice.
- **Cierres:** toda escritura nueva que marque asistencia, registre faltas o programe una sesión con hora (018, 020)
  toma el consultivo compartido de cierres después de `bloquearActorVigente` y rechaza una sesión en un cierre vigente.
- **018:** si agenda recuperaciones en una sesión de recuperación de la 017 o da como recuperable una clase cerrada sin
  recuperar, lo decide su spec con Bryan.
- **Fase 3 (reportes):** el R15 lee `cierres` y `recuperaciones_cierre`; el R13 puede sumar las recuperaciones.

## Cambios de la 045a (impacto)

- **Criterio 41 («una por día», D-33):** la regla pasa a «una por hora» (045a, criterio 1; `asistencias_una_por_hora_key`). La recuperación de un cierre sigue fuera de esa regla.
- **017b y 018b:** `recuperaciones_agendadas` guarda también las clases extra, con `matricula_id` en lugar de la habilitación (045a, criterio 2). Ver la [045](../045-clases-extra/spec.md).
