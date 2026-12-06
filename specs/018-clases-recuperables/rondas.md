# Rondas adversariales: 018 · Clases recuperables y agenda de recuperación

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 018a · Ronda 1

- **Fecha:** 05/12/2026
- **Código atacado:** hasta `9927bb8` (backend de la 018a: migración `clases_recuperables` con sus triggers, RLS y
  privilegios; módulo `recuperables` con el panel del alumno y el escaneo; semilla; commits `644ab6b`, `2eec757` y
  `2ad2e2f`). La web (`e74de0a`) y el E2E (`c88accc`) llegaron después y no se atacaron en esta ronda.
- **Qué se atacó:** la base, con escrituras directas como el rol de la app sobre la matrícula de origen y sobre la
  habilitación; la semilla (dos ejecuciones y los endpoints de la alumna de ejemplo); el escaneo (reintento con la misma
  clave, seis escaneos a la vez, escaneo mientras se habilita o se anula, escaneo de un alumno inactivo); la concurrencia
  sin retenciones (habilitar diez veces a la vez, la misma clave para dos alumnos y con cuerpos distintos, anular y
  habilitar a la vez, habilitar contra el cierre de mes); las fechas en Lima con el proceso en `TZ=Asia/Tokyo` y
  `TZ=Pacific/Pago_Pago` (cambios de mes y de año, 29/02/2028, vencimiento a medianoche); las entradas (motivos con
  emojis, fechas fuera de rango, `cantidad`, ids en mayúsculas, `__proto__`); y la revisión del código de bloqueos, RLS,
  privilegios, panel y auditoría.
- **Resultado:** sin fallas críticas ni altas, así que no abre otra ronda (D-31). Quedan confirmadas una falla media
  (M-1) y dos bajas (B-1 y B-2). B-1 se corrige en esta entrega (`9e30700`); M-1 y B-2 quedan como deuda en
  `specs/backlog.md`. La sospecha para la 018b se avisa a Bryan antes de esa entrega.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| M-1 | media (confirmada) | Con una habilitación `VIGENTE` de 4 clases, el rol de la app podía escribir `clases_usadas` y `estado` de la matrícula de origen: una matrícula `FINALIZADA` con 8 de 12 usadas quedó con 12 usadas y `VIGENTE`, y el marcado podría gastar sus 4 clases además de las recuperables. El rol de la app no puede cambiar `clases_totales` (42501), pero sí esas dos columnas. Ninguna ruta de la API lo hace; aun así rompe la defensa en la base de DT-18 («la base impide habilitar más de lo no usado»). | Deuda en `specs/backlog.md`. Propuesta: un trigger en `matriculas` que rechace con 23514 cambiar el estado de una `FINALIZADA` o su `clases_usadas`, o al menos mientras tenga una habilitación `VIGENTE`; si es demasiado, documentarlo como riesgo aceptado. |
| B-1 | baja (confirmada) | La alumna de la semilla quedaba `ALUMNO_ACTIVO` sin matrícula del mes en curso: `GET /api/mensualidades` la mostraba `VENCIDO`, y el cierre de mes la iba a pasar a `ALUMNO_VENCIDO`. | Se corrige en esta entrega (`9e30700`): la semilla la deja `ALUMNO_VENCIDO`, el caso típico de DR-8, y se ajusta su prueba de la semilla (no protegida). |
| B-2 | baja (confirmada) | Escanear el QR de un alumno `INACTIVO` con una habilitación `VIGENTE` responde 409 `ALUMNO_INACTIVO` con `detalles.recuperables`: recepción ve «Recuperables: 2» de un alumno que no puede usarlas (DR-8). No descuenta nada. | Deuda en `specs/backlog.md`. Propuesta: omitir la clave `recuperables` con ese código. |
| Sospecha | baja (no es falla de la 018a) | Una habilitación `VIGENTE` cuya fecha límite ya pasó (`VENCIDA`) sigue dando `YA_HABILITADAS` para su matrícula, y para habilitar otra hay que anularla. Cuando haya usos (018b), anular responde `RECUPERABLES_CON_USO`, así que las no usadas de ese mes ya no se pueden habilitar. Es coherente con DR-4. | Aviso para la 018b: Bryan debe saberlo antes de aprobarla. |

- **Sin fallas en:** la suite protegida de `backend/test/integracion/recuperables/` (12 archivos, 326 pruebas) con
  `TZ=Asia/Tokyo` y `TZ=Pacific/Pago_Pago`; las fechas del dominio en esas zonas; la concurrencia sin retenciones (sin
  500 ni `40P01`, una sola habilitación `VIGENTE` por matrícula, auditoría cuadrada); el escaneo (el reintento con la
  misma clave responde 200 `repetida` sin descontar, `usadas` no cambia al marcar, el entrenador no registra
  asistencia); las entradas; y el código de bloqueos (`bloquearActorVigente` con `FOR SHARE`), RLS y privilegios
  (`PRIVILEGIOS_APP` y `rol-app.mjs` coinciden), el trigger, que no depende de la zona de la sesión, el panel, que
  identifica al alumno por `usuario_id` de la sesión, y la auditoría (IP y motivo, sin DNI).
- **No cubierto de forma explícita:** ataques de aislamiento entre academias y entre alumnos. El informe registra la
  revisión de la RLS, de los privilegios y del panel, pero no pruebas dirigidas a otra academia ni a otro alumno.
- **Siguiente:** sin ronda 2 (D-31). M-1 y B-2 pasan a `specs/backlog.md` con su propuesta. La sospecha se trae a la
  018b. Las pruebas de reproducción del adversarial están fuera del repositorio y no se commitean.

## Entrega 018b · Ronda 1

- **Fecha:** 06/12/2026
- **Código atacado:** hasta `bd40677`, la 018b completa: migraciones, ocupación por día, agenda, marcado, posterior,
  faltas, paneles, web, semilla y E2E. Los ataques corrieron en copias de la base con los privilegios revocados, que se
  borraron al terminar.
- **Qué se atacó:**
  - el cierre de una franja con agendadas, y su anulación después, con la habilitación vigente y con la habilitación
    anulada;
  - estrés de bloqueos, con seis alumnos y tres vueltas a la vez de marcado por QR y manual, agenda, cancelación,
    anulación, detalle y oferta, junto con un cierre de la franja, un `PATCH` del aforo, la tarea de faltas y el panel del
    entrenador;
  - los bordes de hora con el proceso y la base en `Asia/Tokyo`;
  - la semilla con el reloj fijado en días difíciles (fin de mes, domingo, 18:30 de Lima);
  - la revisión del código de los seis flujos de cupo, la idempotencia, el aislamiento y la web.
- **Resultado:** una falla alta (F1), que abre la ronda 2, una media (F2) y dos bajas (B1 y B2). Bryan decidió F1 el
  06/12/2026. F1, F2 y B1 se corrigen en esta entrega, y B2 queda resuelta por la corrección de F1.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F1 | alta (confirmada) | Con `cantidad` 1: agendar el 14/12, registrar un cierre de esa franja (la unidad vuelve a estar disponible), agendar el 21/12 y anular el cierre. La agendada del 14/12 vuelve a apartar y la habilitación queda con dos agendadas `PENDIENTE` para una unidad. El marcado del 14/12 da 201 y el del 21/12 responde **500**: el `CHECK` `clases_recuperables_cantidad` corta el `UPDATE` de `usadas` y nadie traduce el 23514. Con `cantidad` 2 y tres agendadas (V1), igual. V2: agendar, cerrar, anular la habilitación (se permite porque no aparta) y anular el cierre deja una agendada `AGENDADA` de una habilitación `ANULADA`, que ocupa el cupo del día y se ve `PENDIENTE` en los paneles. Su marcado responde `MENSUALIDAD_NO_VIGENTE` y no genera falta. | Bryan, 06/12/2026. (a) Al registrar un cierre, sus agendadas pasan a `CANCELADA` con el motivo «Cierre del …», la auditoría y el actor del cierre, y anular el cierre no las revive. Cambia el criterio 35. (b) Defensa: el marcado y el registro posterior responden 409 `SIN_CLASES_RESTANTES`, nunca 5xx. Criterio 43 nuevo, con el flujo, V1, V2 y la concurrencia con la agenda y el marcado. La agendada de una habilitación no `VIGENTE` deja de ser sesión (DT-26, que Bryan confirma). Cambia una prueba protegida (A7, por confirmar). |
| F2 | media (confirmada) | La semilla deja 0 agendadas un domingo 31 (el último día del mes, sin clases BASICO), y la prueba protegida `semilla-recuperaciones-agendadas.test.ts` falla esos días. Un lunes 30/11 a las 18:30 crea una agendada de las 18:00, ya empezada, que la API rechazaría (`PASADO`) y que después deja una falta. | Se corrige en esta entrega sin decisión de negocio, en el criterio 40: la agendada siempre en una ocurrencia futura que la API aceptaría y la habilitación de ejemplo con vencimiento el último día de M+1 (DR-2). No choca con el criterio 16, pero cambia la prueba **no protegida** `semilla-recuperables.test.ts` (`fecha_limite_en_el_mes`). |
| B1 | baja (confirmada) | `DialogoAgendar.tsx` bloquea el envío cuando la oferta que tiene la web marca 0 cupos. Con una oferta vieja, no deja tomar un lugar que se liberó; el criterio 39 dice que la web no decide. | Se corrige en esta entrega (DT-27): la web muestra los cupos y la API decide. |
| B2 | baja (confirmada) | Una agendada en una ocurrencia cerrada sigue contando en el «mayor número de agendadas de un día» del cupo mensual, y puede impedir una inscripción por una sesión que no va a ocurrir. Es conservador: nunca pasa del aforo. | Resuelta por F1 (a): esa agendada pasa a `CANCELADA` y ya no cuenta. Solo una escritura directa en la base puede dejarla así. |
| Sospecha | sin falla | D-06 en M+1: una agendada de M+1 respeta las reservas de prioridad de ese momento. Si después entra un alumno nuevo en M, un titular puede quedar sin lugar al renovar. | Es el mismo comportamiento que la 010a tiene con las inscripciones de M+1. No es nuevo de la 018b y no se corrige. |
| Observación | sin falla, para Bryan | Si la clase normal incluida está a la misma hora que la agendada y ya no le quedan clases, P-1 elige la normal y responde `SIN_CLASES_RESTANTES`. La agendada no se marca ni deja falta. Es coherente con el criterio 34. | Queda en «Riesgos aceptados» de `spec.md`. |

- **Resistió:**
  - el aforo por día en todos los llamadores de `contarOcupacion` y `contarInscritos`, también con las reservas de M+1 y
    en el cambio de año;
  - la desactivación de una clase con agendadas;
  - el orden de bloqueos (DT-8): en el estrés no hubo 5xx ni `40P01`;
  - las horas en America/Lima: agenda, apartado, oferta, falta y registro posterior en sus bordes;
  - la cuenta de unidades fuera de F1: el registro posterior, la falta que libera la unidad, la serialización por alumno y
    `RECUPERABLES_CON_USO`;
  - la idempotencia, el aislamiento entre academias y entre alumnos, P-1, el trigger `asistencias_recuperacion_coherente`
    y el sembrador E2E el día 1.
- **Se corrige** (tareas T40 a T49 de `tasks.md`):
  - F1 con los criterios 35 y 43 y DT-25, DT-26 y DT-28;
  - F2 con el criterio 40;
  - B1 con DT-27;
  - A6, aprobado por Bryan el 06/12/2026: la prueba protegida «dos marcados de la misma agendada con claves distintas»
    acepta que gane cualquiera;
  - A7, si Bryan lo confirma.
- **Siguiente:** ronda 2 sobre las correcciones, sobre todo el registro del cierre (bloqueos, auditoría, reintento,
  cierres de todo el día y la cancelación manual a la vez) y la defensa del marcado. Como mucho 3 rondas (D-31). Las
  pruebas de reproducción del adversarial están fuera del repositorio y no se commitean.

## Entrega 018b · Ronda 2

- **Fecha:** 06/12/2026
- **Código atacado:** hasta `e97ec22`, con las correcciones de la ronda 1 (F1 (a) y (b), F2 y B1). Los ataques corrieron
  en copias de la base, nunca en `aquagestion_pruebas`, y se borraron al terminar.
- **Qué se atacó:**
  - el registro del cierre que cancela las agendadas: reloj por detrás de `agendada_en`, reintento con la misma clave,
    anulación del cierre y un segundo cierre de todo el día;
  - carreras sobre el registro del cierre (seis vueltas, orden barajado): el mismo cierre dos veces, un cierre que se
    superpone, uno de otro día, cancelaciones manuales, anulaciones de habilitación y agendas del mismo día y de otro;
  - estrés de bloqueos con ocho alumnos (cierres, cancelaciones, agendas, anulaciones, marcados por QR y manuales,
    detalles, la tarea de faltas y un `PATCH` del aforo a la vez) y la revisión del orden de bloqueos (DT-8) en el código;
  - la defensa del criterio 43 con un 23514 forzado en el `UPDATE` de `usadas`;
  - DT-26 por la API: falta, anulación de la habilitación, registro posterior y una habilitación nueva;
  - la unidad que vuelve con el cierre y la fecha límite;
  - la semilla con el reloj fijado en cinco instantes difíciles (fin de mes y de año, domingo, 23:59 y 00:10 de Lima);
  - la web de agendar (B1 de la ronda 1).
- **Resultado:** sin fallas críticas ni altas, así que **no hay ronda 3** (D-31). Una falla media (M1) y una baja (B1),
  que no se convierten en criterios: corrigen el texto de `spec.md` y `plan.md`, y lo que queda va como deuda a
  `specs/backlog.md`.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| M1 | media (confirmada) | «Riesgos aceptados» decía que recepción ve la agendada «Cancelada» con el motivo «Cierre del …» en la ficha, pero ninguna lectura de recepción devuelve el motivo: el detalle del criterio 24 no lo tiene, `recuperacionAgendadaSchema` es estricto y `SeccionRecuperables.tsx` solo pinta el estado. Recepción no distingue una cancelación por cierre de una manual; solo queda la auditoría, sin pantalla. No toca dinero, aforo ni aislamiento. | Orquestador, opción (b): se corrige el texto de «Riesgos aceptados» y «Casos límite» de `spec.md`: recepción ve «Cancelada» sin el motivo, que queda en la base y en la auditoría. El código no cambia. Mostrar el motivo en la ficha (opción (a): una clave opcional solo en el detalle de recepción, no en el panel del alumno) queda como deuda. |
| B1 | baja (confirmada) | La agendada de una habilitación anulada (ya terminada, el mismo día) sigue bloqueando el día y ocupando el lugar: habilitar otra y agendar las 19:00 de ese día responde `ALUMNO_CON_SESION_ESE_DIA` con la agendada de las 08:00, y esa fila cuenta en la ocupación y en las recuperaciones del mes hasta medianoche. DT-26 decía «no es sesión» sin matiz. Va hacia el lado conservador: nunca pasa del aforo. | Se aclara DT-26 en `plan.md` y el criterio 25 de `spec.md`: deja de ser sesión para el marcado, el registro posterior y la falta, pero ocupa su día y su lugar hasta que termina ese día. El código no cambia. La alternativa, que anular la habilitación cancele sus agendadas, queda descartada. |

- **Observaciones:**
  - **Unidad que se pierde sin remedio** (para Bryan). Si el cierre cae en la última ocurrencia posible antes de la fecha
    límite, la unidad devuelta ya no se puede usar, y no hay salida: con un uso, anular responde `RECUPERABLES_CON_USO`
    y habilitar otra, `YA_HABILITADAS`. **Bryan lo aceptó como riesgo el 06/12/2026**; queda en «Riesgos aceptados» de
    `spec.md`, con la mejora posible de que el administrador amplíe la fecha límite con motivo y auditoría.
  - **La semilla no resta las reservas D-06 ni otras agendadas** al elegir la clase. Con los datos de ejemplo no se nota;
    muy baja, solo si alguien llena una clase de ejemplo. Sin cambio.
  - **Herramienta del adversarial, no del producto.** Una subclase de `Date` para fijar el reloj rompe `TZDate` de
    `@date-fns/tz` entre las 19:00 y las 23:59 de Lima; las reproducciones de F2 de la ronda 1 caían fuera de esa franja y
    siguen valiendo. En esta ronda se usó un `Proxy` que conserva `Date.prototype`.
- **Resistió:**
  - F1 (a): con el reloj por detrás, `cancelada_en = agendada_en` y el `CHECK` se cumple; el motivo no lleva el detalle
    del cierre (que tenía un DNI); el reintento de una agenda con la misma clave tras la cancelación responde 200 sin otra
    fila; anular el cierre no revive la agendada;
  - las carreras y el estrés: siempre un solo cierre vigente por franja, nunca una `AGENDADA` en una ocurrencia cerrada,
    una auditoría por cada `CANCELADA`, nunca `usadas + apartadas > cantidad`, ni una anulada con apartadas, ni 5xx ni
    `40P01`;
  - el orden de bloqueos: lo que toma el consultivo lo toma justo después de `bloquearActorVigente`; lo que bloquea
    alumnos sin el consultivo nunca espera algo que el registro del cierre tenga; sin ciclos posibles;
  - F1 (b): con el 23514 forzado, el marcado y el registro posterior responden 409 `SIN_CLASES_RESTANTES` sin
    asistencia; `disponibles` y el escaneo nunca son negativos;
  - DT-26 por la API: `MENSUALIDAD_NO_VIGENTE` sin escribir ni 5xx, y una habilitación nueva no cubre la falta de la
    vieja;
  - F2: en los cinco instantes, una sola agendada futura, sin cierre ni otra sesión ese día, y la habilitación hasta el
    último día de M+1;
  - B1 de la ronda 1: la web ya no bloquea los 0 cupos y vuelve a pedir la oferta tras el error.
- **Revisión (después de la ronda):** el revisor pidió I-1, S-1, S-2, S-3 y S-5 (sección «Ronda 2 de la 018b y
  revisión» de `plan.md`) y tres notas en `plan.md`: el orden de bloqueos del registro del cierre, la preferencia de la
  semilla por un día distinto de hoy y la fecha límite de la habilitación de ejemplo. La revisión no tuvo bloqueantes. Se corrigió antes de unir: I-1, S-1, S-2 y S-3 en
  `da30c36`; S-5 en `25dbfd8`; el `map:` de dos llaves de `RecuperacionAgendada` en `schema.prisma`, en `86d0c3d` (DT-30
  de `plan.md`).
- **Siguiente:** sin ronda 3. M1 (mostrar el motivo en la ficha) pasa como deuda a `specs/backlog.md`. Las pruebas de
  reproducción del adversarial están fuera del repositorio y no se commitean.
