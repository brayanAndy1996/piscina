# 018 · Clases recuperables y agenda de recuperación

- **Historias y requerimientos:** HU-35 (el administrador decide si las clases no usadas de un alumno al final del mes
  pasan a ser recuperables: elige al alumno, cuántas —como máximo las no usadas—, la fecha límite y el motivo; se ven en
  el perfil del alumno y al escanear el QR, «Recuperables: 2, vencen el 15/11»; las que vencen sin usarse se pierden
  solas), HU-36 (la secretaria agenda una recuperación autorizada en una clase del mismo nivel con cupo; cuenta para el
  aforo de esa clase; al escanear, check verde con la etiqueta «Recuperación», y se descuenta de las recuperables, no del
  plan), RN-23, RN-24, Q1 y Q2 (11.2), 9.1 (`CLASE_RECUPERABLE`, `RECUPERACION_AGENDADA`), 11.4 («uso abusivo de las
  excepciones del administrador: motivo obligatorio y auditoría»), RN-11, RN-14 a RN-16, RN-18, RN-22, RNF-06, RNF-12.
  D-06, D-07, D-08, D-11, D-14, D-16, D-23, D-29, D-31 y D-33.
- **Decisiones que esta historia aplica:** las reglas de `docs/arquitectura.md` «Planes, clases y cupo (004)» (cupo de una
  clase y `bloquearClasesParaCupo`), «Lo que construye la historia 009a/009b», «Lo que construye la historia 010b» (cierre
  de mes y `FINALIZADA`), «"Sus alumnos" (012)», «Días de cierre (017)» (consultivo de cierres, sesiones y P-1) y las
  «Reglas para las historias siguientes» de la spec 017 («Una por día», «Cierres» y «018»).
- **Ruta crítica:** en parte. Son críticos el aforo (nunca más alumnos que el aforo en una clase un día, aunque dos tomen
  el último cupo a la vez), el descuento de las clases recuperables y la asistencia, los permisos, el aislamiento entre
  academias y entre alumnos, la concurrencia y la auditoría. Las listas informativas, la semilla y las pantallas no lo son.
- **Estado:** implementada y en revisión. Bryan aprobó DR-1 a DR-14, A1 y A2 el 05/12/2026 (A3 no hizo falta). La 018a está
  unida. La 018b pasó dos rondas de ataque (`rondas.md`): la ronda 1 abrió F1 (alta), y Bryan aprobó el 06/12/2026 su
  corrección (criterios 35 y 43), A4, A5, A6, A7 y A8. La ronda 2 no encontró fallas críticas ni altas, y la revisión no
  tuvo bloqueantes. DT-26 la decidió el orquestador.
- **Entregas (DR-14, aprobada):** dos, desde esta carpeta y las dos de ruta crítica:
  - **018a · clases recuperables:** criterios 1 a 18 (tabla, permisos, habilitar, anular, vencimiento, ficha, escaneo QR
    y panel del alumno).
  - **018b · agenda de recuperación:** criterios 19 a 43 (tabla de agendadas, aforo por día en todas las operaciones de
    cupo, agendar, cancelar, marcar, registro posterior, falta, cierres y paneles). Empieza con la 018a unida.

## Objetivo

Que el administrador de cada academia convierta, en casos excepcionales (enfermedad, viaje), las clases que un alumno
pagó y no usó en su último mes en clases recuperables con fecha límite y motivo, y que recepción las agende en otra clase
del mismo nivel con cupo. La recuperación ocupa un lugar en esa clase solo ese día, se marca como cualquier clase y
descuenta de las recuperables, no del plan. Lo que vence sin usarse se pierde solo.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1, 19 y 20):** RLS, privilegios, transiciones, «nunca más usos que la cantidad», una agendada por alumno y
  día y la defensa en la base de la asistencia de una agendada (D-23).
- **Permisos y aislamiento (2 a 4, 23):** matriz nueva, academia y alumno de la sesión (sección 2.1, D-23, D-29).
- **Habilitar y anular (5 a 9):** cuántas, de qué mes, fecha límite en America/Lima, idempotencia, concurrencia y
  auditoría (RN-22, 11.4). Una habilitación de más regala clases; una de menos quita clases pagadas.
- **Vencimiento y disponibles (10):** lo vencido no se usa; lo apartado no se agenda dos veces.
- **Panel del alumno (13 y 36):** solo lo suyo, en solo lectura (D-14).
- **Aforo (21 y 22):** la ocupación de una clase un día suma las recuperaciones agendadas, en todas las operaciones de
  cupo y en los dos sentidos (RN-11, HU-36: «la recuperación cuenta para el aforo»). Es la regla de CLAUDE.md.
- **Agendar y cancelar (24 a 27):** reglas del orden de validación, bordes en Lima, auditoría (RN-22).
- **Asistencia (28 a 35):** marcado con su ventana, descuento de la recuperable y no del plan, registro posterior, falta,
  idempotencia, concurrencia, «una por día» y cierres (RN-14 a RN-16, D-08, D-16, D-33).
- **Unidades frente a los cierres (35 y 43):** un cierre cancela las agendadas de su franja y anularlo no las revive;
  nunca más usadas y apartadas que la cantidad, y el marcado nunca responde 5xx. Una unidad de más regala una clase y un
  500 deja al alumno en la puerta (ataque ronda 1 de la 018b, F1).
- **Entrenador (37):** solo sus clases (RN-18).

Llevan _(prueba obligatoria)_, sin ser críticos: 11 y 12 (lecturas de recepción y escaneo), 14 y 38 (contratos), 15 y 39
(pruebas de componentes), 16 y 40 (semilla y E2E), 18 y 42 (lo existente no cambia). El 17 y el 41 los verifica el
revisor.

## Definiciones

Se reutilizan las de la [spec 009](../009-asistencia/spec.md#definiciones) («ahora», hoy, matrícula del día, ocurrencia,
ventana `[inicio, fin)`, tolerancia), con el ajuste `agregada_en` de la 010c, y las de la
[spec 017](../017-dias-cierre-recuperacion/spec.md#definiciones) (cierre vigente, ocurrencia cerrada, recuperación de un
cierre, sesiones del alumno el día D). Además:

- **M, M−1 y M+1:** el mes de hoy en Lima, el anterior y el siguiente.
- **Matrícula de origen:** la matrícula del alumno del mes M−1 en estado `FINALIZADA` (cerrada por la tarea del cierre de
  mes de la 010b). **No usadas:** `clases_totales − clases_usadas` de esa matrícula.
- **Clase recuperable (habilitación):** una fila de `clases_recuperables`: el alumno, su matrícula de origen, `cantidad`,
  `usadas`, `fecha_limite`, `motivo` y `estado` guardado (`VIGENTE` o `ANULADA`).
- **[018b] Recuperación agendada:** una fila de `recuperaciones_agendadas`: una habilitación, una clase grupal `activo`
  del nivel del alumno y una `fecha` que es el día de la semana de esa clase. Su **sesión** es la ocurrencia normal de la
  clase esa fecha, con la ventana de la clase. `estado` guardado: `AGENDADA` o `CANCELADA`; `asistencia_id` se llena
  cuando se marca. Es **asistida** si tiene `asistencia_id`.
- **[018b] Agendada que aparta:** `AGENDADA`, sin `asistencia_id`, su ventana todavía no terminó y su ocurrencia no está
  cerrada. Aparta una unidad de su habilitación.
- **Disponibles** de una habilitación: `cantidad − usadas − agendadas que apartan`, si su estado visible es `VIGENTE`;
  si no, 0. En la 018a, `cantidad − usadas`.
- **Estado visible** (se calcula al leer, con hoy de Lima; no hay tarea programada): `ANULADA` si está anulada; si no,
  `VENCIDA` si `hoy > fecha_limite`; si no, `AGOTADA` si `usadas = cantidad`; si no, `VIGENTE`. «Se pierden
  automáticamente» (HU-35) es esto: desde el día siguiente a la fecha límite no queda nada disponible.
- **[018b] Ocupación de una clase el día D:** las matrículas que ocupan cupo en el mes de D e incluyen la clase
  (`contarOcupacion` de la 005, sin cambios en esa parte) más las recuperaciones agendadas `AGENDADA` de esa clase con
  fecha D (asistidas o no).
- **[018b] Recuperaciones del mes de una clase:** para el mes X, el mayor número de agendadas `AGENDADA` de la clase en un
  mismo día de X con fecha ≥ hoy (0 si no hay). Las de días pasados no ocupan.
- **[018b] Sesiones del alumno el día D:** las de la 017 (su clase normal y las recuperaciones de cierre) más cada
  agendada `AGENDADA` de una habilitación `VIGENTE` (sin importar su estado visible) con fecha D. La **asistencia de una
  agendada** es la asistencia `RECUPERACION` del alumno con su `clase_id` y su fecha.

## Criterios de aceptación

### A. Modelo [018a]

1. **Tabla `clases_recuperables`.** La migración `<marca>_clases_recuperables` crea el tipo `estado_clase_recuperable`
   (`VIGENTE`, `ANULADA`) y la tabla `clases_recuperables` (`id`, `academia_id`, `alumno_id`, `matricula_origen_id`,
   `cantidad smallint`, `usadas smallint DEFAULT 0`, `fecha_limite date`, `motivo text`, `estado`, `autorizado_por`,
   `autorizado_en`, `anulado_por`, `anulado_en` y `motivo_anulacion` nulas, `clave_idempotencia uuid`, `actualizado_en`),
   con:
   - únicos `(academia_id, id)`, `(academia_id, id, alumno_id)` y `clases_recuperables_academia_id_clave_idempotencia_key`;
     el único parcial `clases_recuperables_una_por_matricula_key` sobre `(academia_id, matricula_origen_id)`
     `WHERE estado = 'VIGENTE'`; llaves compuestas a `academias`, `alumnos`, `matriculas (academia_id, id, alumno_id)`
     (la matrícula es del mismo alumno) y `usuarios` (`autorizado_por`, `anulado_por`), sin cascada;
   - `CHECK`: `cantidad` de 1 a 50; `0 ≤ usadas ≤ cantidad`; `motivo` de 3 a 200 caracteres con uno visible; `fecha_limite`
     de 2000 a 2100 y no anterior a la fecha de Lima de `autorizado_en`; `ANULADA` ⇔ las tres columnas de la anulación, con
     `motivo_anulacion` de 3 a 200 visibles, `anulado_en ≥ autorizado_en` y `usadas = 0`;
   - el trigger `clases_recuperables_coherente` (`BEFORE INSERT OR UPDATE`, por fila, `SECURITY INVOKER`,
     `SET search_path = pg_catalog, public`, `REVOKE ALL … FROM PUBLIC`): al insertar, `estado` `VIGENTE`, `usadas` 0, la
     matrícula de origen `FINALIZADA` y `cantidad ≤ clases_totales − clases_usadas`; al actualizar, solo `usadas` sube de
     uno en uno con la fila `VIGENTE`, o la fila pasa de `VIGENTE` a `ANULADA`; las demás columnas (salvo `actualizado_en`
     y las de la anulación) no cambian y un `ANULADA` no cambia nunca. Si no, 23514 con el nombre del trigger. Si no ve la
     matrícula (otra academia), no juzga y responde la llave (23503, como DT-38 de 017);
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `usadas`, `estado`, `anulado_por`, `anulado_en`,
     `motivo_anulacion` y `actualizado_en` (en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).

   Prueba como app y como dueño: cada `CHECK` con su borde (cantidad 0 y 51; usadas −1 y cantidad+1; motivo de 2 y 201;
   `fecha_limite` el día anterior a la fecha de Lima de `autorizado_en`, con `autorizado_en` `2026-12-01T04:59:59.999Z`);
   una matrícula `VIGENTE`, una de otro alumno o una cantidad mayor que las no usadas; dos `VIGENTE` de la misma matrícula
   (23505 `clases_recuperables_una_por_matricula_key`) y una `ANULADA` más una `VIGENTE` (se aceptan); `usadas` que sube de
   a dos, que baja o en una `ANULADA`; anular con `usadas` 1; otra academia (23503); como app, `DELETE` y `UPDATE` de
   `cantidad`, `fecha_limite` o `academia_id` (42501); con la academia A, ninguna fila de B se lee ni se cambia.
   _(crítico)_ (HU-35, RN-23, D-23)

### B. Permisos y aislamiento [018a]

2. **Permisos y quién entra a cada ruta.** `MATRIZ_PERMISOS` suma dos filas (DR-5, A2):
   `HABILITAR_CLASES_RECUPERABLES: { ADMIN: 'TODO' }` y `AGENDAR_RECUPERACION: { ADMIN: 'TODO', SECRETARIA: 'TODO' }`.
   - `POST /api/alumnos/{id}/clases-recuperables` y `POST /api/clases-recuperables/{id}/anulacion`:
     `@Permiso('HABILITAR_CLASES_RECUPERABLES')`; `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`.
   - `GET /api/alumnos/{id}/clases-recuperables` (y en la 018b las rutas de agenda, criterios 24 a 26):
     `@Permiso('AGENDAR_RECUPERACION')`; `ENTRENADOR` y `ALUMNO`, 403.
   - `GET /api/mi-panel/clases-recuperables`: criterio 13.

   Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y parámetros → recurso (el de la
   002); sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO` (D-29). Un 401 o un 403 no escribe ni audita.
   `/clases-recuperables` (y, en la 018b, `/recuperaciones-agendadas`) va en `PREFIJOS_SIN_HEAD`. Los inventarios de
   escrituras del alumno (criterio 15 de 011) y del entrenador (criterio 9 de 012) no cambian. _(crítico)_ (sección 2.1,
   D-29)
3. **Aislamiento entre academias y entre alumnos.** Con A y B, alumnos con el mismo DNI y habilitaciones en las dos: la
   ficha de un alumno de A no trae habilitaciones de B ni de otro alumno de A; cualquier ruta con el id de un alumno o de
   una habilitación de B responde 404 `NO_ENCONTRADO`; `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más) o
   en una cabecera no cambian nada; el escaneo (criterio 12) y el panel (criterio 13) solo muestran las del alumno
   escaneado o de la sesión. _(crítico)_ (D-23, D-14)
4. **Actor vigente e ids.** Un `{id}` que no es UUID, que no existe, de otra academia o de un `CLIENTE` responde el mismo
   404 `NO_ENCONTRADO`, sin escribir. Toda escritura llama a `bloquearActorVigente` como primera sentencia; un actor
   desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir. _(crítico)_
   (DT-5 de 002)

### C. Habilitar y anular [018a]

5. **Habilitar.** `POST /api/alumnos/{id}/clases-recuperables` con `habilitarRecuperablesSchema` (estricto: `cantidad`
   entero de 1 a 50, `fechaLimite` `AAAA-MM-DD`, `motivo` de 3 a 200 visibles, `claveIdempotencia`; si no, 400
   `SOLICITUD_INVALIDA` con el campo) responde 201 con `{ claseRecuperable }` (`claseRecuperableSchema`, criterio 14). En
   una transacción: `bloquearActorVigente` → el alumno con `FOR UPDATE` (404) → la clave (misma clave y mismo pedido, 200
   con la misma habilitación sin escribir; otro pedido, 409 `CLAVE_YA_USADA`) → «ahora» → la matrícula del alumno de
   M−1 con `FOR SHARE` → en este orden:
   - alumno `INACTIVO`: 409 `ALUMNO_INACTIVO`;
   - 409 `SIN_CLASES_NO_USADAS` con `detalles.motivo`: `SIN_MATRICULA` (no tiene matrícula `VIGENTE` ni `FINALIZADA` de
     M−1), `MES_NO_CERRADO` (sigue `VIGENTE`: la tarea del cierre de mes aún no corrió) o `TODAS_USADAS` (no usadas 0);
   - ya hay una habilitación `VIGENTE` de esa matrícula: 409 `YA_HABILITADAS` con `detalles.claseRecuperable`;
   - `cantidad` mayor que las no usadas: 409 `CANTIDAD_MAYOR_QUE_NO_USADAS` con `detalles.noUsadas`;
   - `fechaLimite` anterior a hoy o posterior al último día de M+1 (DR-2): 409 `FECHA_LIMITE_NO_PERMITIDA` con
     `detalles: { desde, hasta }`;
   - inserta `VIGENTE` con `usadas` 0.

   No toca matrículas, asistencias, faltas, cupos, pagos ni caja. Un 23505 de `clases_recuperables_una_por_matricula_key`
   responde `YA_HABILITADAS` (decidido por el nombre de la restricción, después del `ROLLBACK`). _(crítico)_ (HU-35, RN-23,
   RN-24, DR-1 a DR-3)
6. **Bordes en America/Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`, con la matrícula de octubre de 2026
   `FINALIZADA` (4 no usadas) y la de noviembre `VIGENTE`:
   - a `2026-12-01T04:59:59.999Z` (30/11 en Lima) el origen es octubre: con `cantidad` 4 responde 201 y con 5,
     `CANTIDAD_MAYOR_QUE_NO_USADAS`; `fechaLimite` `2026-11-30` y `2026-12-31` (último día de M+1) se aceptan, y
     `2026-11-29` y `2027-01-01` no;
   - a `2026-12-01T05:00:00.000Z` (1/12 en Lima) el origen es noviembre: con noviembre todavía `VIGENTE`,
     `MES_NO_CERRADO`; tras correr el cierre de mes (010b), 201; `fechaLimite` `2027-01-31` se acepta y `2027-02-01` no.
   _(crítico)_ (RNF-12, DR-1, DR-2)
7. **Concurrencia.** Pruebas deterministas (espera comprobada en `pg_locks`), sin `40P01` ni 500: dos habilitaciones del
   mismo alumno con claves distintas (201 y `YA_HABILITADAS`; una fila); dos con la misma clave (201 y 200; una fila); una
   habilitación y la tarea del cierre de mes el día 1 (o `MES_NO_CERRADO` o 201 con la matrícula ya `FINALIZADA`, nunca
   una habilitación sobre una matrícula `VIGENTE`). _(crítico)_
8. **Anular.** `POST /api/clases-recuperables/{id}/anulacion` con `{ motivo }` (3 a 200 visibles) pasa una `VIGENTE` a
   `ANULADA` con el actor, «ahora» (o `autorizado_en`, si el reloj quedó por detrás) y el motivo, y responde 200 con
   `{ claseRecuperable }`. Ya `ANULADA`: 200 sin escribir ni auditar. Con `usadas` mayor que 0 o **[018b]** con una
   agendada que aparta: 409 `RECUPERABLES_CON_USO`. Orden: `bloquearActorVigente` → el alumno con `FOR UPDATE` → la
   habilitación con `FOR UPDATE` → «ahora» → decisiones. Desde la anulación, la matrícula de origen se puede habilitar de
   nuevo. Editar no existe: se anula y se habilita otra (DR-4). _(crítico)_ (DR-4)
9. **Auditoría.** En la misma transacción, con la IP y sin DNI: `CLASES_RECUPERABLES_HABILITADAS` (entidad
   `clase_recuperable`, `datosDespues` con alumno, mes de origen, no usadas, cantidad, fecha límite) con el `motivo`, y
   `CLASES_RECUPERABLES_ANULADAS` con su `motivo`. Un 200 de reintento o un rechazo no audita. _(crítico)_ (RN-22, 11.4)

### D. Disponibles y lecturas [018a]

10. **Estado visible, disponibles y vencimiento.** Todas las lecturas y decisiones usan las definiciones, con hoy de Lima
    y «ahora» del `RELOJ`. Con `TZ=Asia/Tokyo` y `fecha_limite` 15/12/2026: a `2026-12-16T04:59:59.999Z` es `VIGENTE` con
    sus disponibles; a `05:00:00.000Z`, `VENCIDA` con 0 disponibles; sin escribir nada (ninguna tarea cambia filas).
    _(crítico)_ (HU-35: «se pierden automáticamente»)
11. **Ficha de recepción.** `GET /api/alumnos/{id}/clases-recuperables` responde `recuperablesDelAlumnoSchema`:
    `{ hoy, mesAnterior, claseRecuperables }`; `mesAnterior` es `{ mes, clasesTotales, clasesUsadas, noUsadas, estado,
    habilitable }` de la matrícula de M−1 (o `null`), con `habilitable` verdadero si el criterio 5 la aceptaría hoy con
    `cantidad` 1; cada habilitación (las de los últimos 12 meses por `autorizado_en`, de la más nueva a la más vieja):
    `id`, `mesOrigen`, `cantidad`, `usadas`, `disponibles`, `fechaLimite`, `motivo`, `estadoVisible`, `autorizadoEn`,
    `autorizadoPor { nombres, apellidos }` y `anulacion` (`{ en, motivo }` o `null`). Sin DNI, ficha médica ni apoderado.
    No escribe, no bloquea y no audita. _(prueba obligatoria)_ (HU-35: «se ven en el perfil del alumno»)
12. **Al escanear.** `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema` suman la clave opcional `recuperables`
    (`{ disponibles, vencenEl }`), que solo aparece si el alumno tiene al menos una habilitación con estado visible
    `VIGENTE` y disponibles mayores que 0: la suma de sus disponibles y la fecha límite más próxima entre ellas. Sin
    habilitaciones, las respuestas de la 009 y la 017 no cambian de claves (DT-10). Se lee en la misma transacción del
    marcado, después de «ahora»; no cambia ningún código ni el orden de las validaciones. Los 404 no la llevan.
    _(prueba obligatoria)_ (HU-35: «Recuperables: 2, vencen el 15/11»)
13. **Panel del alumno y del apoderado.** `GET /api/mi-panel/clases-recuperables`, con `@Permiso('VER_CARNET')` y alcance
    `PROPIO` (`exigirAlcancePropio`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403), responde `{ hoy, claseRecuperables }`:
    las habilitaciones del alumno de la sesión con estado visible `VIGENTE`, `AGOTADA` o `VENCIDA` (no las `ANULADA`)
    cuya `fecha_limite` es de los últimos 60 días o posterior, con `mesOrigen`, `cantidad`, `usadas`, `disponibles`,
    `fechaLimite`, `motivo` y `estadoVisible`, por fecha límite. Sin ids ni quién autorizó. `?alumnoId=` no cambia nada; un
    hermano no ve las del otro. Solo lectura; `Cache-Control: no-store`. _(crítico)_ (HU-35, D-14, RN-29)

### E. Contratos, web, semilla y documentación [018a]

14. **Contratos.** `packages/contratos/src/recuperables.ts` (reexportado en el índice): `ESTADOS_CLASE_RECUPERABLE`,
    `ESTADOS_VISIBLES_RECUPERABLE`, `habilitarRecuperablesSchema`, `anularRecuperablesSchema`, `claseRecuperableSchema`,
    `recuperablesDelAlumnoSchema` y `misRecuperablesSchema`; en `asistencia.ts`, `recuperables?` en
    `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema`; en `permisos.ts`, las dos filas. Todos estrictos.
    _(prueba obligatoria)_
15. **Web.** En `/panel/alumnos/{id}`, la sección «Clases recuperables» (para `AGENDAR_RECUPERACION`): el mes anterior
    con sus no usadas, las habilitaciones con su estado, «Habilitar» (solo con `HABILITAR_CLASES_RECUPERABLES`: cantidad,
    fecha límite y motivo, con el aviso de que alumno y apoderado verán el motivo) y «Anular» con motivo. En
    `/panel/asistencia`, el resultado y el rechazo muestran «Recuperables: 2, vencen el 15/11». En el panel del alumno, la
    sección «Clases recuperables». La web no decide nada: la API decide. _(prueba obligatoria, componentes)_
16. **Semilla y E2E.** En `delfines`, sin auditoría y sin pisar lo editado, un alumno con su matrícula del mes anterior
    `FINALIZADA` y no usadas, y una habilitación `VIGENTE`; `tiburones`, sin habilitaciones.
    `e2e/pruebas/clases-recuperables.spec.ts` (sembrado por SQL, sin depender de la semilla ni de la hora): el
    administrador habilita dos clases y las ve en la ficha; el alumno las ve en su panel; la secretaria no ve «Habilitar».
    _(prueba obligatoria)_
17. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 018a» y las reglas de «Clases recuperables»),
    la guía de Windows («Probar las clases recuperables»), `README.md` y la nota de la 018 en `specs/backlog.md`.
    _(revisor)_
18. **Lo existente no cambia.** Sin habilitaciones, el marcado, el registro posterior, la tarea de faltas, el cierre de
    mes, la consulta del mes y los paneles responden lo de hoy, sin claves nuevas. Habilitar no cambia `clases_usadas` ni
    `clases_totales` de la matrícula de origen ni su estado. _(prueba obligatoria)_

### F. Modelo de la agenda [018b]

19. **Tabla `recuperaciones_agendadas`.** La migración `<marca>_recuperaciones_agendadas` crea el tipo
    `estado_recuperacion_agendada` (`AGENDADA`, `CANCELADA`) y la tabla `recuperaciones_agendadas` (`id`, `academia_id`,
    `clase_recuperable_id`, `alumno_id`, `clase_id`, `fecha date`, `estado`, `asistencia_id` nula, `agendada_por`,
    `agendada_en`, `cancelada_por`, `cancelada_en` y `motivo_cancelacion` nulas, `clave_idempotencia uuid`,
    `actualizado_en`), con:
    - únicos `(academia_id, id)`, `recuperaciones_agendadas_academia_id_clave_idempotencia_key`,
      `recuperaciones_agendadas_una_asistencia_key` (`academia_id, asistencia_id`) y el parcial
      `recuperaciones_agendadas_una_por_dia_key` sobre `(academia_id, alumno_id, fecha)` `WHERE estado = 'AGENDADA'`;
      índice `(academia_id, clase_id, fecha)`; llaves compuestas a `clases_recuperables (academia_id, id, alumno_id)`,
      `clases`, `asistencias (academia_id, id, alumno_id, fecha)` y `usuarios`, sin cascada;
    - `CHECK`: `fecha` de 2000 a 2100; `CANCELADA` ⇔ las tres columnas de la cancelación (motivo de 3 a 200 visibles,
      `cancelada_en ≥ agendada_en`) y entonces `asistencia_id` nula;
    - el trigger `recuperaciones_agendadas_coherente` (`BEFORE INSERT OR UPDATE`, reglas de función del criterio 1): al
      insertar, `AGENDADA` sin `asistencia_id`, la habilitación `VIGENTE` con `fecha ≤ fecha_limite`, la clase `activo`
      y el día ISO de `fecha` igual a su `dia_semana`; al actualizar, solo `AGENDADA → CANCELADA` sin asistencia, o
      `asistencia_id` de nula a una asistencia `RECUPERACION` con el mismo `clase_id` (alumno y fecha los da la llave);
      ninguna otra columna cambia (salvo `actualizado_en`) y una `CANCELADA` no cambia nunca. Si no, 23514;
    - RLS activada y forzada (`SELECT`, `INSERT`, `UPDATE`; sin `DELETE`); `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE`
      de `estado`, `asistencia_id`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`.

    Prueba como app y como dueño: cada regla con su borde (fecha igual y posterior a la fecha límite; otro día de la
    semana; clase inactiva; habilitación anulada; dos `AGENDADA` del alumno el mismo día —23505— y una `CANCELADA` más una
    `AGENDADA`, que se aceptan; asistencia de otra clase, de otro alumno o `NORMAL`; cancelar una asistida), otra academia
    (23503) y lo que no puede la app (42501). _(crítico)_ (HU-36, D-23)
20. **La asistencia de una agendada, en la base.** La migración `<marca>_asistencia_de_agendada` reemplaza la función de
    `asistencias_recuperacion_coherente` (mismo trigger, mismo nombre de restricción): una fila `RECUPERACION` con
    `clase_id`, sin `clase_particular_id`, de una clase que la transacción ve, se acepta si cumple la regla de la 017
    (recuperación de cierre vigente de esa clase y fecha, llegada en su ventana) **o** si existe una agendada `AGENDADA`,
    sin `asistencia_id`, de ese alumno, `clase_id` y `fecha`, con su habilitación `VIGENTE`,
    `NEW.matricula_id = matricula_origen_id` y `llegada_en` en `[fecha + hora_inicio, fecha + hora_fin)` de la clase en
    Lima; si no, 23514 `asistencias_recuperacion_coherente`. `asistencias_un_dia_key`,
    `asistencias_una_por_recuperacion_key`, `asistencias_fuera_de_cierre` e `inasistencias_*` no cambian (DT-5 de 017: una
    clase tiene como mucho una sesión por día). Prueba como app y como dueño, con la sesión de la base en `Asia/Tokyo`: una
    asistencia de una agendada de las 19:00 a 20:00 del 14/12/2026 con `llegada_en` `2026-12-15T00:59:59.999Z` se acepta y
    con `01:00:00.000Z`, con otra matrícula, de una agendada `CANCELADA` o ya asistida o de una habilitación anulada, no.
    Las pruebas de la 017 sobre este trigger siguen valiendo. _(crítico)_ (D-07, RN-16, D-33)

### G. Aforo [018b]

21. **La recuperación cuenta para el aforo, en los dos sentidos.** Nunca hay más alumnos que el aforo en una clase un
    día: ocupación del día ≤ aforo, salvo que el administrador baje el aforo con confirmación (DR-5 de 004).
    - Agendar en la clase C el día D exige `aforo − matrículas que ocupan cupo en el mes de D − agendadas de C en D ≥ 1`,
      restando además, si D es de M+1, las reservas de prioridad de C (D-06: no toma un lugar apartado para un titular).
    - `contarOcupacion(tx, claseIds, mes, ahora)` suma a cada clase sus recuperaciones del mes (definiciones), y
      `contarInscritos` hace lo mismo con cada mes. Así lo usan, sin otro cambio, la oferta y el envío de la inscripción
      pública (005, 010d), el cobro tras un rechazo (`exigirCupoDeLaMatricula`), la oferta y el registro de la renovación
      (010a), la lectura y el cambio de horario (010c), la grilla de ocupación y el aforo menor que los inscritos y la
      desactivación con inscritos (DR-5 de 004).

    Pruebas con aforo 20: con 19 matrículas de diciembre en C y una agendada en C el 14/12, una inscripción de diciembre
    en C responde `SIN_CUPO` (o el código de cada flujo) y otra agendada el 21/12 en C sí entra; con la agendada del 14/12
    cancelada, la inscripción entra; una agendada asistida de ayer no ocupa. _(crítico)_ (HU-36, RN-11, D-06)
22. **Concurrencia sobre el último cupo.** Pruebas deterministas (espera comprobada en `pg_locks`), sin `40P01` ni 500,
    con un solo lugar libre en C el día D: dos agendadas de alumnos distintos (201 y `SIN_CUPO`); una agendada y el envío
    de una inscripción pública; una agendada y una renovación en efectivo del mes de D; una agendada y un cambio de
    horario que agrega C; una agendada y el cobro tras un rechazo; una agendada y un `PATCH` que baja el aforo sin
    confirmar. En cada caso, uno de los dos gana y el otro responde su código de cupo; nunca la ocupación del día pasa del
    aforo. _(crítico)_ (RN-11, regla «Cupo de una clase» de 004)

### H. Agendar y cancelar [018b]

23. **Aislamiento.** Un `{id}` de habilitación, un `claseId` o una agendada de otra academia, inexistente o que no es UUID
    responde el mismo 404 `NO_ENCONTRADO`; la oferta, el detalle, el marcado, la tarea y los paneles solo miran la academia
    de la sesión; un alumno nunca ve ni marca la agendada de otro. _(crítico)_ (D-23)
24. **Oferta y detalle.** Con `AGENDAR_RECUPERACION`: `GET /api/clases-recuperables/{id}/oferta?fecha=AAAA-MM-DD` responde
    `{ fecha, clases }`: las clases `activo` del nivel actual del alumno con `dia_semana` igual al de la fecha, cuya
    ocurrencia no empezó ni está cerrada, que no son de su matrícula de ese mes, con `cuposRestantes` (regla del criterio
    21, nunca negativo) y `entrenador { nombres, apellidos }`; vacía si la fecha está fuera de `[hoy, fecha_limite]` o la
    habilitación no tiene disponibles. `GET /api/clases-recuperables/{id}` responde la habilitación (criterio 11) con sus
    agendadas (`id`, `fecha`, `horaInicio`, `horaFin`, `nivel`, `estadoVisible`: `PENDIENTE`, `ASISTIDA`, `FALTA` o
    `CANCELADA`). No escriben ni auditan. _(prueba obligatoria)_ (HU-36: «solo se ofrecen clases del mismo nivel… con cupo»)
25. **Agendar.** `POST /api/clases-recuperables/{id}/recuperaciones` con `agendarRecuperacionSchema` (`{ claseId, fecha,
    claveIdempotencia }`, estricto) responde 201 con `{ recuperacionAgendada }`. En una transacción:
    `bloquearActorVigente` → el consultivo compartido de cierres → la habilitación leída sin bloquear para saber su alumno
    (404) → el alumno con `FOR UPDATE` → la clave (misma clave y mismo pedido, 200; otro, 409 `CLAVE_YA_USADA`) → la
    habilitación con `FOR UPDATE` → `bloquearClasesParaCupo` con `[claseId]` (404 si no la devuelve) → «ahora» → en este
    orden:
    - alumno `INACTIVO`: 409 `ALUMNO_INACTIVO`;
    - 409 `RECUPERABLE_NO_DISPONIBLE` con `detalles.motivo`: `ANULADA`, `VENCIDA` (hoy después de la fecha límite),
      `SIN_DISPONIBLES` o `FECHA_LIMITE` (la fecha es posterior a la fecha límite);
    - 409 `HORARIO_NO_PERMITIDO` con `detalles.motivo`: `PASADO` (el inicio de la ocurrencia no es posterior a «ahora»),
      `DIA_DE_LA_SEMANA` (la fecha no es del día de la clase) o `CLASE_INACTIVA`;
    - la clase no es del nivel actual del alumno: 409 `NIVEL_DISTINTO`;
    - la ocurrencia está cerrada: 409 `HORARIO_CERRADO` con `detalles.cierre`;
    - el alumno ya tiene una sesión ese día (su clase normal de la matrícula del mes de D —también si es esa misma clase—,
      una recuperación de cierre u otra agendada `AGENDADA`, aunque su habilitación ya no sea `VIGENTE`, DT-26): 409
      `ALUMNO_CON_SESION_ESE_DIA` con `detalles.sesion` (`{ tipo, horaInicio, horaFin }`, DR-9);
    - sin cupo (criterio 21): 409 `SIN_CUPO` con `detalles.claseIds`;
    - inserta `AGENDADA`.

    No exige mensualidad vigente (DR-8) ni las reglas de días y franjas del plan (DR-6). No toca matrículas, asistencias,
    pagos ni caja. Un 23505 de `recuperaciones_agendadas_una_por_dia_key` responde `ALUMNO_CON_SESION_ESE_DIA`. Solo mira
    las matrículas del momento: si después una renovación o un cambio de horario le dan una clase ese día, las dos sesiones
    valen (criterio 34). _(crítico)_ (HU-36, RN-24, DR-6 a DR-9)
26. **Cancelar.** `POST /api/recuperaciones-agendadas/{id}/cancelacion` con `{ motivo }` (3 a 200 visibles), con
    `AGENDAR_RECUPERACION`, pasa una `AGENDADA` a `CANCELADA` y responde 200 con `{ recuperacionAgendada }`. Ya
    `CANCELADA`: 200 sin escribir ni auditar. Asistida: 409 `RECUPERACION_ASISTIDA`. Su ventana ya empezó: 409
    `RECUPERACION_YA_EMPEZO`. Orden: `bloquearActorVigente` → la agendada leída sin bloquear para saber su alumno (404) →
    el alumno con `FOR UPDATE` → la habilitación y después la agendada con `FOR UPDATE` → «ahora» → decisiones. La unidad
    vuelve a estar disponible y el lugar en la clase se libera. Cambiar una agendada es cancelarla y agendar otra (DR-11).
    _(crítico)_ (DR-11)
27. **Bordes en America/Lima y auditoría.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`, la clase de los lunes de 19:00 a 20:00 el
    14/12/2026: agendar se acepta a `2026-12-14T23:59:59.999Z` y responde `PASADO` a `2026-12-15T00:00:00.000Z`; cancelar,
    igual con `RECUPERACION_YA_EMPEZO`; con `fecha_limite` 14/12, la fecha 14/12 se acepta y la del 21/12 responde
    `FECHA_LIMITE`. Auditoría en la misma transacción, con la IP y sin DNI: `RECUPERACION_AGENDADA` (entidad
    `clase_recuperable`, `datosDespues: { recuperacionAgendadaId, claseId, fecha }`) y `RECUPERACION_AGENDADA_CANCELADA`
    (con `motivo`). Un 200 de reintento o un rechazo no audita. _(crítico)_ (RNF-12, RN-22: cambio de horario)

### I. Asistencia en la recuperación agendada [018b]

28. **Marcar la recuperación.** `POST /api/asistencias/qr` y `/manual` no cambian de forma. El marcado arma las sesiones
    del alumno el día de hoy (definiciones) aunque no tenga matrícula del día, y elige la que contiene «ahora» con la regla
    de la 017 (criterio 34). Si es una agendada:
    - valen, en el mismo orden, las validaciones del criterio 7 de la 009 que no son de la mensualidad: `ALUMNO_INACTIVO`,
      `ASISTENCIA_YA_REGISTRADA` (si ya tiene la asistencia de esa agendada), `FUERA_DE_HORARIO` (fuera de la ventana de
      la clase) y `CLASE_CERRADA`; `PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES` y
      `CLASE_NO_INCLUIDA` no se aplican (DR-8; la unidad ya está apartada), salvo la defensa de `SIN_CLASES_RESTANTES` del
      criterio 43;
    - registra la asistencia `RECUPERACION` con la clase de la agendada, `matricula_id` igual a la matrícula de origen,
      `fecha` D y el estado de llegada contra el inicio de la clase con la tolerancia (D-11); llena `asistencia_id` de la
      agendada y suma 1 a `usadas` de la habilitación, en la misma transacción. No cambia `clases_usadas` de ninguna
      matrícula (HU-36: «se descuenta de las clases recuperables, no del plan»);
    - responde 201 con `resultadoAsistenciaSchema`, con `clases` igual a `{ usadas, totales: cantidad, restantes:
      cantidad − usadas }` de la habilitación y la clave opcional `recuperacionAgendada: { mesOrigen, fechaLimite }`, que
      solo aparece en estas asistencias (DT-10); la web muestra el check verde con «Recuperación».

    No audita (como el marcado normal). _(crítico)_ (HU-36, RN-14, RN-16, D-16)
29. **Ventana en America/Lima.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`, una agendada del lunes 14/12/2026 en la clase de
    19:00 a 20:00 y el alumno sin matrícula de diciembre (`ALUMNO_VENCIDO`): `2026-12-14T23:59:59.999Z` responde
    `FUERA_DE_HORARIO`; `2026-12-15T00:00:00.000Z` registra `PUNTUAL` con `fecha` 2026-12-14; con 10 minutos,
    `00:10:59.999Z` `PUNTUAL` y `00:11:00.000Z` `TARDE`; `01:00:00.000Z` `FUERA_DE_HORARIO`. Ese día a las 19:30, otro
    alumno de la misma academia sin agendada responde lo de la 009 (no es su sesión). _(crítico)_ (D-11, D-16, RNF-12)
30. **Registro posterior.** `POST /api/asistencias/posterior` con `fecha` D y una `horaLlegada` dentro de la ventana de una
    agendada ya terminada del alumno la registra como en el criterio 28 con `registro_posterior`, el motivo y
    `ASISTENCIA_POSTERIOR_REGISTRADA` (con `recuperacionAgendada: true` en `datosDespues`), y cubre la falta de esa
    agendada (su clase y su fecha) si existe, nunca la de otra sesión. Como la agendada ya no aparta, exige
    `usadas + agendadas que apartan < cantidad`; si no, 409 `SIN_CLASES_RESTANTES` (DR-10). Valen las demás reglas del
    criterio 28 de la 009 (mes en curso, no posterior a hoy) y no se exige mensualidad. La agendada de una habilitación no
    `VIGENTE` no es sesión (definiciones, DT-26) y nunca se responde 5xx (criterio 43). _(crítico)_ (D-16, DR-10)
31. **Falta.** La tarea de faltas registra la falta (`clase_id` de la agendada, `fecha`, `matricula_id` de origen) de cada
    agendada `AGENDADA`, sin asistencia, de una habilitación `VIGENTE`, cuya ventana ya terminó y cuya ocurrencia no está
    cerrada, de un alumno no `INACTIVO`, con la regla de la misma hora del criterio 34. La falta no descuenta nada: la
    unidad vuelve a estar disponible si la habilitación no venció (DR-10). Una agendada `CANCELADA` no genera falta.
    Bordes del criterio 25 de la 009 con la clase de 19:00 a 20:00. _(crítico)_ (D-08, DR-10)
32. **Idempotencia y concurrencia.** Las reglas de clave de los criterios 13 y 36 de la 009 valen igual (el 200 repite con
    `clases` de la habilitación y `recuperacionAgendada`). Pruebas deterministas, sin `40P01` ni 500: dos marcados de la
    misma agendada con claves distintas (uno 201 y el otro `ASISTENCIA_YA_REGISTRADA`, gane cualquiera de los dos, A6; una
    fila, `usadas` sube 1); una cancelación y un marcado en el borde del inicio (o la cancelación 200 y el marcado sin
    sesión, o el marcado 201 y la cancelación `RECUPERACION_YA_EMPEZO`); la tarea y un registro posterior de la agendada
    (nunca una falta sin cubrir junto a su asistencia); un registro posterior de una agendada terminada y una agenda
    nueva con la última unidad (uno 201 y el otro `SIN_CLASES_RESTANTES` o `RECUPERABLE_NO_DISPONIBLE`; nunca `usadas`
    más agendadas que apartan sobre `cantidad`). _(crítico)_
33. **Consulta del mes.** En `GET /api/alumnos/{id}/asistencias`, `/api/mi-panel/asistencias` y
    `/api/mis-alumnos/{id}/asistencias`, la asistencia y la falta de una agendada aparecen en el mes de su fecha, con las
    horas de la clase y la clave opcional `recuperacionAgendada: { mesOrigen }` (DT-10); `matricula` (las clases del mes)
    no cambia por ellas. El entrenador solo las ve si la clase es suya y el alumno es «suyo» (012, sin cambios, DR-12).
    _(crítico)_ (D-08, RN-18)
34. **Una por día y la misma hora.** La asistencia de una agendada no cuenta para «una por día» ni la bloquea (DR-9, como
    D-33). Si un alumno termina con su clase normal y una agendada el mismo día (una renovación o un cambio de horario
    llegaron después de agendar), son dos sesiones: las dos se marcan, cada una descuenta de lo suyo (la normal de la
    matrícula, la agendada de la habilitación) y cada una a la que no va es una falta. A la misma hora vale P-1 de la 017
    (criterio 41 de 017), con este orden: la clase normal incluida, después las recuperaciones de cierre y después las
    agendadas (por `agendada_en` e `id`; con el plan completo, la agendada va antes que la recuperación de cierre:
    criterio 14 de 045); a esa hora, una sola asistencia y como mucho una falta. Prueba por la API con
    `RELOJ` fijo y `TZ=Asia/Tokyo`: el 1/12/2026 se agenda el miércoles 9/12 a las 10:00; el 2/12 un cambio de horario
    (010c) le da la clase de los miércoles de las 18:00. El 9/12 a las 10:05, 201 con `recuperacionAgendada`; a las 18:05,
    201 sin ella; `usadas` y `clases_usadas` suben 1 cada una; si no va a ninguna, dos faltas. Si en cambio el cambio de
    horario le da justo la clase de la agendada (miércoles a las 10:00), es la misma ocurrencia: a las 10:05 se registra
    una sola asistencia, `NORMAL` (descuenta del plan); otra lectura responde `ASISTENCIA_YA_REGISTRADA`; la agendada
    queda sin asistencia ni falta y `usadas` no cambia. _(crítico)_ (RN-16, D-33, P-1 de 017)
35. **Cierres** (cambiado por el ataque ronda 1 de la 018b, F1, con la decisión (a) de Bryan del 06/12/2026). Agendar
    sobre una ocurrencia cerrada responde `HORARIO_CERRADO` (criterio 25). Solo se agenda en ocurrencias normales, nunca en
    una recuperación de cierre (DR-13).
    - **Registrar un cierre cancela las agendadas de su franja.** En la transacción del registro (criterio 7 de 017), cada
      agendada de la academia en estado `AGENDADA`, sin `asistencia_id`, cuya ocurrencia queda cerrada por el cierre nuevo
      (su fecha es la del cierre y la ventana de su clase se cruza con el intervalo del cierre) pasa a `CANCELADA`, de
      cualquier alumno y habilitación: `cancelada_por` es el actor del cierre; `cancelada_en`, «ahora» (o `agendada_en` si
      el reloj quedó por detrás, como DT-22); `motivo_cancelacion`, «Cierre del DD/MM/AAAA: feriado», «…: mantenimiento» o
      «…: otro motivo» según el `motivo` del cierre, sin su detalle (de 30 a 36 caracteres, dentro del `CHECK`). Cada una
      deja en la misma transacción su `RECUPERACION_AGENDADA_CANCELADA`, como en el criterio 27: con ese motivo, el actor
      del cierre, la IP, sin DNI y con `cierreId` en `datosDespues`.
    - **Lo que no cambia.** Las agendadas ya `CANCELADA` no se tocan ni se auditan otra vez. Tampoco cambian las de otra
      academia, las de otra fecha ni las de una ocurrencia que no se cruza con el cierre (un cierre de 18:00 a 19:00 no
      cancela la clase de 19:00). Un 200 de reintento con la misma clave y cualquier rechazo no cancelan ni auditan. La
      respuesta de la 017 (`{ cierre }`) no gana claves nuevas.
    - **Efecto.** La agendada cancelada ya no es sesión: no se marca, no tiene falta, no aparta su unidad (que vuelve a
      estar disponible) y deja libre su lugar en la clase ese día. Anular el cierre después no la revive: sigue `CANCELADA`,
      y recepción puede agendar otra si queda una unidad.
    - **Ninguna asistida en la franja.** La 017 solo deja registrar un cierre cuyo inicio es posterior a «ahora»
      (`PASADO`, criterio 7 de 017), en horas enteras (DR-2 de 017), y las clases duran una hora en punto. Por eso una
      ocurrencia cerrada por un cierre nuevo todavía no empezó y ninguna agendada suya puede tener asistencia. Si apareciera
      una (datos escritos fuera de la API), se deja como está y el registro no falla.
    - **Orden de bloqueos** (DT-8; cambia el criterio 16 de 017, que no tomaba filas): `bloquearActorVigente` → consultivo
      exclusivo → clave → las agendadas `AGENDADA` sin asistencia de la franja leídas sin bloquear, para saber sus alumnos
      (DT-19) → esos alumnos con `FOR UPDATE` en una sentencia ordenada por id → esas agendadas con `FOR UPDATE` por id,
      filtrando otra vez `AGENDADA` sin asistencia → «ahora» → decisiones de la 017 → `INSERT` del cierre → `UPDATE` de las
      agendadas → auditoría. Sin agendadas en la franja no bloquea ninguna fila, como en la 017. Con el consultivo
      exclusivo tomado, ninguna agenda, marcado, registro posterior ni tarea de faltas toca la franja (toman el
      compartido). La cancelación manual (criterio 26) no toma el consultivo y se ordena con el registro en la fila del
      alumno.
    - **Defensa.** Si aun así una agendada `AGENDADA` cae en una ocurrencia cerrada (un cierre escrito directamente en la
      base), mientras el cierre está vigente no se marca (`CLASE_CERRADA`), no genera falta y no aparta su unidad. Si ese
      cierre se anula después, vale el criterio 43.

    Pruebas con `RELOJ` fijo el 9/12/2026 a las 10:00 de Lima y la clase de los lunes de 19:00 a 20:00: el cierre del 14/12
    de 19:00 a 20:00 registrado por la API cancela la agendada de ese día con su motivo, su actor y una sola auditoría, y
    sus disponibles suben 1; uno de todo el día también la cancela y uno de 18:00 a 19:00, no; una agendada ya `CANCELADA`
    no se audita otra vez y una de B del mismo día no cambia; el reintento con la misma clave responde 200 sin cancelar ni
    auditar y un cierre rechazado (`CIERRE_SUPERPUESTO`) no cancela nada; un cierre y la cancelación manual de la misma
    agendada a la vez, deterministas (espera comprobada en `pg_locks`): una sola cancelación y una sola auditoría, y la
    manual responde 200 en los dos órdenes. La concurrencia con la agenda y con el marcado está en el criterio 43.
    _(crítico)_ (RN-33, regla «Cierres» de 017, F1)

### J. Paneles [018b]

36. **El alumno y el apoderado.** `GET /api/mi-panel/recuperaciones-agendadas`, con las reglas del criterio 13, responde
    `{ hoy, recuperaciones }`: las agendadas del alumno de la sesión con fecha desde el primer día del mes anterior, con
    `fecha`, `horaInicio`, `horaFin`, `nivel`, `entrenador { nombres, apellidos }` y `estadoVisible`, por fecha y hora. Sin
    ids ni el motivo de la cancelación. Un hermano no ve las del otro. _(crítico)_ (D-14)
37. **El entrenador.** `GET /api/mi-horario/recuperaciones`, con `@Permiso('VER_FICHA_ALUMNO')` y alcance `SUS_ALUMNOS`
    (`exigirAlcanceDelEntrenador`), responde `{ hoy, recuperaciones }`: las agendadas `AGENDADA` con fecha desde hoy en
    clases suyas (por el `entrenador_id` actual), con `fecha`, la clase (hora y nivel) y `alumno { nombres, apellidos }`.
    Sin ids, DNI, ficha médica ni apoderado; no da acceso a la ficha (DR-12). `?entrenadorId=` se ignora.
    `Cache-Control: no-store`. _(crítico)_ (RN-18, RN-21)

### K. Contratos, web, semilla y documentación [018b]

38. **Contratos.** En `recuperables.ts`: `ESTADOS_RECUPERACION_AGENDADA`, `agendarRecuperacionSchema`,
    `cancelarRecuperacionSchema`, `recuperacionAgendadaSchema`, `ofertaDeRecuperacionSchema`,
    `detalleClaseRecuperableSchema`, `misRecuperacionesSchema` y `recuperacionesDelEntrenadorSchema`; en `asistencia.ts`,
    `recuperacionAgendada?` en `resultadoAsistenciaSchema` y en los registros de `asistenciaDelMesSchema`. Todos estrictos.
    _(prueba obligatoria)_
39. **Web.** En la sección «Clases recuperables» de la ficha, «Agendar» (fecha y clase de la oferta, con los cupos) y
    «Cancelar» con motivo, con los errores en su campo; el escaneo muestra la etiqueta «Recuperación» con «Le quedan X de
    Y recuperables»; el panel del alumno, «Mis recuperaciones»; `/panel/mi-horario`, «Recuperaciones en mis clases». La
    web no decide nada. _(prueba obligatoria, componentes)_
40. **Semilla y E2E de la 018b.** Semilla: una agendada en `delfines`, como en el criterio 16. La semilla debe funcionar
    cualquier día, también el último del mes o un fin de semana (ataque ronda 1 de la 018b, F2):
    - la agendada cae siempre en una ocurrencia que la API aceptaría (criterio 25): con inicio posterior a «ahora» en Lima,
      no cerrada (la semilla de la 017 tiene un cierre de todo el día) y sin otra sesión del alumno ese día;
    - la habilitación de ejemplo tiene `fecha_limite` en el último día de M+1 (DR-2), para que siempre quede un día hábil.
      Repetir la semilla no cambia una habilitación ya sembrada.
    `e2e/pruebas/recuperaciones-agendadas.spec.ts` (sembrado por SQL): la secretaria agenda una recuperación con la oferta
    y el alumno la ve en su panel; una agendada sembrada ayer se registra después con motivo. _(prueba obligatoria)_
41. **Documentación.** Lo del criterio 17 para la 018b («Probar la agenda de recuperación»). _(revisor)_
42. **Lo existente no cambia (018b).** Sin agendadas, la ocupación, los cupos, el marcado, la tarea, la consulta y los
    paneles responden lo de hoy, sin claves nuevas. Con agendadas, el cobro y las clases de la inscripción y la renovación
    no cambian (solo el cupo, criterio 21). _(prueba obligatoria)_

### L. Defensa de las unidades [018b] (ataque ronda 1 de la 018b, F1)

43. **Nunca más usos que la cantidad, aunque se anule un cierre.** Si todo se escribe por la API, para toda habilitación y
    en todo momento `usadas + agendadas que apartan ≤ cantidad`. Aun con filas escritas directamente en la base, el
    marcado, el registro posterior, la agenda, la cancelación, el registro y la anulación de un cierre y la tarea de faltas
    nunca responden 5xx por esto. Origen: ataque ronda 1 de la 018b, F1, y la decisión (b) de Bryan del 06/12/2026.
    - **Defensa en el marcado (QR y manual).** Si la sesión elegida es una agendada y su habilitación tiene
      `usadas ≥ cantidad`, responde 409 `SIN_CLASES_RESTANTES` con la alerta de la 009, sin escribir ni descontar. Se decide
      después de `CLASE_CERRADA` y antes de registrar (DT-28).
    - **Defensa en el registro posterior.** La regla del criterio 30 (`usadas + agendadas que apartan < cantidad`) ya cubre
      `usadas ≥ cantidad` con el mismo 409.
    - **Si la base corta igual.** Si el `UPDATE` de `usadas` choca con `clases_recuperables_cantidad` o con
      `clases_recuperables_coherente` (23514), se responde el mismo 409 `SIN_CLASES_RESTANTES` después del `ROLLBACK`,
      nunca 500 (DT-28).
    - **Habilitación no `VIGENTE`.** Su agendada no es sesión (definiciones, DT-26). El marcado y el registro posterior
      responden lo de la 009 y la 017 sin ella, sin escribir, y la tarea no registra su falta (criterio 31). Sí sigue
      ocupando su día (criterio 25) y su lugar en la clase (criterio 21) hasta que termina ese día. Con el criterio 35, la
      API solo deja llegar a este caso con una agendada ya terminada.

    Pruebas por la API con `RELOJ` fijo, `TZ=Asia/Tokyo`, «ahora» el 9/12/2026 a las 10:00 de Lima, la clase de los lunes
    de 19:00 a 20:00 y el alumno `ALUMNO_VENCIDO` sin matrícula de diciembre. Después de cada paso se comprueba, como dueño,
    que `usadas + agendadas que apartan ≤ cantidad` y que ninguna respuesta fue 5xx.
    1. **El flujo del informe**, con `cantidad` 1:
       - agendar el 14/12: 201;
       - registrar el cierre del 14/12 de 19:00 a 20:00: 201, la agendada del 14/12 queda `CANCELADA` y hay 1 disponible;
       - agendar el 21/12: 201, 0 disponibles;
       - anular el cierre: 200, la del 14/12 sigue `CANCELADA`, 0 disponibles y una sola agendada `PENDIENTE`;
       - marcar el 14/12 a las 19:30: el 409 de la 009 para ese alumno (`MENSUALIDAD_NO_VIGENTE`), sin asistencia y con
         `usadas` en 0;
       - marcar el 21/12 a las 19:30: 201, `usadas` 1.
    2. **V1**, con `cantidad` 2 y tres agendadas: agendar el 14/12 y el 21/12, registrar el cierre del 14/12, agendar el
       28/12 y anular el cierre; marcar el 14/12 responde 409 sin escribir, y el 21/12 y el 28/12, 201: `usadas` termina
       en 2.
    3. **V2**, la habilitación anulada: agendar el 14/12, registrar el cierre, anular la habilitación (200) y anular el
       cierre (200). La agendada sigue `CANCELADA` y no ocupa el lugar del 14/12: otro alumno toma ese último lugar. El
       panel del alumno la muestra `CANCELADA` y el del entrenador no la lista. El marcado del 14/12 a las 19:30 responde lo
       de la 009 sin escribir, y la tarea de faltas no la registra.
    4. **Defensa, con filas escritas como dueño** (la API no las produce):
       - una habilitación `VIGENTE` con `cantidad` 1, `usadas` 1 y una agendada `AGENDADA` del 14/12 sin asistencia:
         marcarla a las 19:30 responde 409 `SIN_CLASES_RESTANTES` sin escribir, y su registro posterior hecho el 15/12,
         también;
       - una agendada `AGENDADA` del 14/12 de una habilitación `ANULADA`: el marcado a las 19:30 responde lo de la 009 sin
         escribir, y la tarea no registra la falta.
    5. **Concurrencia**, determinista (espera comprobada en `pg_locks`), sin `40P01` ni 500, en los dos órdenes de
       llegada:
       - una agenda y el registro de un cierre de esa franja: o la agenda 201 y el cierre 201 con esa agendada ya
         `CANCELADA` y su auditoría, o el cierre 201 y la agenda `HORARIO_CERRADO` sin fila;
       - el marcado de la agendada y el registro de un cierre de esa franja, con el `RELOJ` en el borde del inicio (como
         el criterio 16 de 017): o el cierre 201 con la agendada `CANCELADA` y el marcado un 409 sin asistencia, o el
         marcado 201 y el cierre 409 `CIERRE_NO_PERMITIDO` (`PASADO`). Nunca hay una asistencia en una ocurrencia cerrada
         ni una agendada `CANCELADA` con asistencia.

    _(crítico)_ (RN-11, RN-24, D-16, F1)

## Casos límite

- **Alumno que no renovó (`ALUMNO_VENCIDO`) con recuperables:** puede agendarlas y marcarlas (DR-8).
- **Alumno que se inscribió a mitad de mes:** sus no usadas salen de sus `clases_totales` proporcionales.
- **Clases cerradas sin recuperación en M−1 (017, DR-8 de 017):** quedan como no usadas; el administrador las puede
  habilitar con esta historia (DR-13). No pasan solas a recuperables.
- **Día 1, antes de que corra el cierre de mes:** `MES_NO_CERRADO`; a los 15 minutos ya se puede (010b).
- **Dos habilitaciones vivas:** la de M−1 y una de M−2 con fecha límite todavía futura: cada una con sus disponibles; el
  escaneo suma las dos y muestra la fecha más próxima.
- **Falta a la agendada:** queda la falta; la unidad vuelve a estar disponible y se puede agendar otra antes de la fecha
  límite (DR-10). Si la secretaria la registra después, la falta se cubre.
- **Renovación o cambio de horario que le da la misma clase de la agendada ese día:** es la misma ocurrencia: P-1 elige la
  clase normal, la agendada queda sin asistencia ni falta y deja de apartar al terminar (criterio 34).
- **Cambio de nivel del alumno (013) después de agendar:** la agendada sigue; las nuevas son del nivel nuevo.
- **Aforo bajado por debajo de los ocupantes de un día (DR-5 de 004, con confirmación):** nadie pierde su lugar, ni las
  agendadas; no entran nuevas hasta que haya cupo.
- **Clase con solo una agendada:** cuenta como «con inscritos» y no se desactiva hasta cancelar la agendada (DR-5 de 004).
- **Fecha límite el último día de M+1 y clases de M+1 todavía sin renovaciones:** la agenda respeta las reservas de
  prioridad de los titulares (D-06).
- **Cierre registrado sobre una agendada:** pasa a `CANCELADA` y su unidad vuelve a estar disponible; si el cierre se
  anula, no revive y recepción agenda otra (criterio 35). Recepción y el alumno la ven «Cancelada», sin el motivo
  «Cierre del …», que queda en la base y en la auditoría. El alumno no recibe aviso (D-08).
- **Habilitación anulada después de una falta a su agendada:** la agendada ya no es sesión. Su registro posterior responde
  lo de la 009 y no recupera la unidad (criterio 43, DT-26).

## Reglas de negocio aplicables

- **RN-23 y HU-35:** por defecto las clases no usadas se pierden al cerrar el mes; el administrador habilita, para un
  alumno, cuántas, hasta cuándo y por qué (criterios 5 a 10).
- **RN-24 y HU-36:** la secretaria agenda la recuperación autorizada en otra clase del mismo nivel con cupo; la asistencia
  descuenta de las recuperables y no del plan (criterios 25 y 28).
- **RN-11:** nunca más alumnos que el aforo, también un día con recuperaciones (criterios 21 y 22).
- **RN-14 a RN-16, D-11, D-16, D-33:** ventana, puntualidad, idempotencia, una sesión por agendada (criterios 28 a 34).
- **D-08:** faltar a la agendada es falta (criterio 31).
- **RN-22, RNF-06 y 11.4:** auditoría de habilitar, anular, agendar y cancelar (criterios 9 y 27).
- **Sección 2.1, D-23, D-29, D-14, RN-18:** permisos nuevos, aislamiento y paneles de solo lectura.

## Contrato

**Esquemas:** criterios 14 y 38. Todas las rutas son de academia y piden sesión.

| Método y ruta | Permiso | Respuesta | Entrega |
| --- | --- | --- | --- |
| `GET /api/alumnos/{id}/clases-recuperables` | `AGENDAR_RECUPERACION` | 200 | 018a |
| `POST /api/alumnos/{id}/clases-recuperables` | `HABILITAR_CLASES_RECUPERABLES` | 201 o 200 `{ claseRecuperable }` | 018a |
| `POST /api/clases-recuperables/{id}/anulacion` | `HABILITAR_CLASES_RECUPERABLES` | 200 `{ claseRecuperable }` | 018a |
| `GET /api/mi-panel/clases-recuperables` | `VER_CARNET` (`PROPIO`) | 200 | 018a |
| `POST /api/asistencias/qr`, `/manual` (cambian) | `REGISTRAR_ASISTENCIA` | `recuperables?`; agendada | 018a, 018b |
| `GET /api/clases-recuperables/{id}` y `…/oferta?fecha=` | `AGENDAR_RECUPERACION` | 200 | 018b |
| `POST /api/clases-recuperables/{id}/recuperaciones` | `AGENDAR_RECUPERACION` | 201 o 200 `{ recuperacionAgendada }` | 018b |
| `POST /api/recuperaciones-agendadas/{id}/cancelacion` | `AGENDAR_RECUPERACION` | 200 | 018b |
| `POST /api/asistencias/posterior` y consultas del mes (cambian) | las de 009b, 011 y 012 | `recuperacionAgendada?` | 018b |
| `GET /api/mi-panel/recuperaciones-agendadas` | `VER_CARNET` (`PROPIO`) | 200 | 018b |
| `GET /api/mi-horario/recuperaciones` | `VER_FICHA_ALUMNO` (`SUS_ALUMNOS`) | 200 | 018b |

**Errores nuevos (409):** `SIN_CLASES_NO_USADAS` (`detalles.motivo`), `YA_HABILITADAS`, `CANTIDAD_MAYOR_QUE_NO_USADAS`,
`FECHA_LIMITE_NO_PERMITIDA`, `RECUPERABLES_CON_USO`; en la 018b, `RECUPERABLE_NO_DISPONIBLE` (`detalles.motivo`),
`NIVEL_DISTINTO`, `ALUMNO_CON_SESION_ESE_DIA` y `RECUPERACION_ASISTIDA`. Se reutilizan `SOLICITUD_INVALIDA`,
`NO_ENCONTRADO`, `CLAVE_YA_USADA`, `ALUMNO_INACTIVO`, `SIN_CUPO`, `HORARIO_NO_PERMITIDO` (motivos nuevos
`DIA_DE_LA_SEMANA` y `CLASE_INACTIVA`), `HORARIO_CERRADO`, `RECUPERACION_YA_EMPEZO` y, en la asistencia,
`SIN_CLASES_RESTANTES`. `CODIGOS_RECHAZO_ASISTENCIA` no cambia.

**Auditoría:** `CLASES_RECUPERABLES_HABILITADAS`, `CLASES_RECUPERABLES_ANULADAS`, `RECUPERACION_AGENDADA` y
`RECUPERACION_AGENDADA_CANCELADA` (entidad `clase_recuperable`). Esta última también la escribe el registro de un cierre,
por cada agendada que cancela (criterio 35). **Permisos:** dos filas nuevas (A2). **Correos y
avisos:** ninguno (D-08, D-19). **Tareas:** ninguna nueva; cambia la de faltas (018b).

## Cambios al modelo de datos

- **[018a] Migración `<marca>_clases_recuperables`** (criterio 1): tipo `estado_clase_recuperable`; tabla
  `clases_recuperables` con sus `CHECK`, únicos, llaves, RLS, privilegios y el trigger `clases_recuperables_coherente`.
  Sin migración de datos.
- **[018b] Migración `<marca>_recuperaciones_agendadas`** (criterio 19): tipo `estado_recuperacion_agendada`; tabla
  `recuperaciones_agendadas` con sus `CHECK`, únicos, llaves, RLS, privilegios y `recuperaciones_agendadas_coherente`.
- **[018b] Migración `<marca>_asistencia_de_agendada`** (criterio 20): nueva versión de la función
  `asistencias_recuperacion_coherente`. Sin columnas nuevas en `asistencias` ni en `inasistencias` (DT-4 y DT-6).

## Fuera de alcance

- **Habilitar clases del mes en curso o de meses anteriores a M−1** (DR-1), y **una autorización por falta suelta**
  durante el mes (DR-3).
- **Agendar en una recuperación de cierre de la 017** o en una clase particular (DR-13).
- **Asistencia en otro horario sin agenda** (HU-38, RN-30): 020.
- **Cobrar** una recuperación o devolver dinero por las no usadas: no hay cobro ni devolución.
- **Cambiar «sus alumnos» del entrenador** (012) por una agendada (DR-12).
- **Avisos por correo o WhatsApp** (D-08, D-19).
- **Reporte R13 exportable** (excepciones del administrador): Fase 3.

## Impacto en especificaciones anteriores

- **004, 005, 010:** `contarOcupacion` y `contarInscritos` suman las recuperaciones del mes (criterio 21): los cupos de la
  inscripción, la renovación, el cambio de horario, el cobro tras un rechazo, la grilla de ocupación, el aforo menor y la
  desactivación con inscritos las ven. Sin agendadas, nada cambia (criterio 42).
- **009:** el marcado, el registro posterior y la tarea de faltas suman la sesión de la agendada (28 a 32); el resultado
  y el rechazo suman `recuperables?` (12) y `recuperacionAgendada?` (28); la consulta del mes suma `recuperacionAgendada?`
  (33).
- **017:** `asistencias_recuperacion_coherente` acepta también la asistencia de una agendada (20); la elección de la
  sesión (P-1) suma las agendadas al final del orden (34); la agenda toma el consultivo compartido (25). El registro de un
  cierre (criterio 7 de 017) cancela las agendadas de su franja con su auditoría, y su orden de bloqueos suma los alumnos
  y las agendadas después del consultivo exclusivo (cambia el criterio 16 de 017: «ninguna fila después»). La anulación
  de un cierre no cambia. La respuesta de la 017 no cambia, y sin agendadas en la franja el registro hace lo mismo que
  hoy, así que las pruebas protegidas de `backend/test/integracion/cierres/` siguen valiendo (criterio 35).
- **011 y 012:** rutas nuevas bajo `/mi-panel` y `/mi-horario`; `miPanelSchema` y `miHorarioSchema` no cambian.
- **A1 (cambio a pruebas protegidas).** Las listas exactas suman las tablas `clases_recuperables` (018a) y
  `recuperaciones_agendadas` (018b), los tipos `estado_clase_recuperable` y `estado_recuperacion_agendada` y sus
  privilegios, sin quitar nada y con la nota en la cabecera (como A1 de 016 y 017):
  `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`,
  `backend/test/utilidades/sembradores.ts` (y `vaciar…` que truncan `matriculas`, `clases`, `asistencias` o `alumnos`, por
  las llaves nuevas) y `scripts/test/integracion/migraciones.test.mjs`.
- **A2 (cambio a pruebas protegidas).** `packages/contratos/src/permisos.test.ts` (002): la tabla esperada suma
  `HABILITAR_CLASES_RECUPERABLES: { ADMIN: 'TODO' }` y `AGENDAR_RECUPERACION: { ADMIN: 'TODO', SECRETARIA: 'TODO' }` y
  pasa de 26 a 28 filas (como la 007 con `AJUSTAR_MONTO_COBRO`). El test-writer revisa si
  `backend/test/integracion/planes-clases/permisos.test.ts`, `pagos/permisos.test.ts`, `caja/permisos.test.ts`,
  `caja/historial-permisos.test.ts` o una prueba de la web fijan la matriz completa: si alguna lo hace, entra en A2 con el
  mismo cambio.
- **A3 (posible, 018b).** Si una prueba protegida de la 017b fija la definición de `asistencias_recuperacion_coherente`
  más allá de su nombre y su 23514 (por ejemplo, que toda `RECUPERACION` sin recuperación de cierre se rechace aunque
  tenga una agendada), cambia solo para admitir la agendada (criterio 20). Hoy no se espera ninguna: sus casos no tienen
  agendadas.
- **A4 (aprobado por Bryan el 06/12/2026; cambio a pruebas protegidas de la 018b).** Cambia solo el montaje de nueve
  archivos de `backend/test/integracion/agenda/`, sin tocar lo esperado: `aforo-concurrencia`, `aforo`, `agendar`,
  `cierres`, `modelo-tabla`, `oferta-detalle`, `panel-alumno`, `panel-entrenador` y `permisos`. Cada uno lleva la nota en
  la cabecera.
- **A5 (aprobado por Bryan el 06/12/2026).** Lo esperado se alinea con la 005, la 009 y la 018a en `aforo`,
  `aislamiento`, `idempotencia-concurrencia`, `posterior` y `una-por-dia`: `MENSUALIDAD_NO_VIGENTE` en el registro
  posterior de un alumno vencido sin agendada; `recuperables` en el escaneo de la clase normal; la clase llena que no
  aparece en el formulario público; `QR_NO_RECONOCIDO`; y `detalles.clasesSinCupo`.
- **A6 (aprobado por Bryan el 06/12/2026).** En `idempotencia-concurrencia.test.ts`, la prueba «dos marcados de la misma
  agendada con claves distintas» acepta que gane cualquiera de los dos: uno 201 y el otro `ASISTENCIA_YA_REGISTRADA`
  (criterio 32).
- **A7 (aprobado por Bryan el 06/12/2026; sale de la decisión (a) de F1).** En
  `backend/test/integracion/agenda/cierres.test.ts`, con el cierre registrado por la API:
  - «la agendada ya no se puede marcar (409 `CLASE_CERRADA`)…» pasa a esperar la agendada `CANCELADA` con su motivo y el
    marcado de ese instante como lo responde la 009 sin ella: para su alumno vencido, `MENSUALIDAD_NO_VIGENTE`. Siguen
    sin asistencia ni falta, y la unidad queda disponible;
  - «si el cierre se anula después, la agendada vuelve a apartar su unidad y se puede marcar (201)» se invierte: la
    agendada sigue `CANCELADA`, `disponibles` no baja y el marcado no registra (criterio 43);
  - en el borde del inicio, la rama «el cierre 201» espera la agendada `CANCELADA` y el marcado con un 409 sin
    asistencia, en lugar de `CLASE_CERRADA`.

  Las pruebas que siembran el cierre directamente en la base no cambian, porque cubren la defensa del criterio 35:
  `marcar.test.ts` (`CLASE_CERRADA`), `faltas.test.ts`, `agendar.test.ts`, `oferta-detalle.test.ts` y `una-por-dia.test.ts`.
- **A8 (aprobado por Bryan el 06/12/2026; `fbfe4d9`).** En `backend/test/utilidades/sembradores.ts`, el sembrador de
  `recuperaciones_agendadas` crea sus clases desde las 08:00 y no desde las 06:00: `clases_hora_inicio_bloque` solo admite
  de 08:00 a 19:00, y `rls-todas-las-tablas` fallaba en su `beforeAll`. Nada más cambia.
- El test-writer comprueba antes si otra prueba protegida fija `contarOcupacion` o `contarInscritos` con agendadas, las
  claves exactas de `resultadoAsistenciaSchema`, `rechazoAsistenciaSchema` o los registros del mes cuando no hay
  recuperables, `PREFIJOS_SIN_HEAD`, la lista de acciones de auditoría, los motivos de `HORARIO_NO_PERMITIDO`, el orden de
  P-1 o la lista de rutas de `/mi-panel` y `/mi-horario`. Si alguna lo fija, para y avisa: sería otro cambio A.

## Riesgos aceptados

- **Matrículas posteriores a la agenda** (renovación, cambio de horario): pueden dejar al alumno con su clase y la
  agendada el mismo día; valen las dos y, a la misma hora, una (criterio 34).
- **Lugar del día con muchas agendadas:** el cupo mensual resta el día con más agendadas del mes, así que una agendada
  puede impedir una inscripción mensual aunque los demás días tengan lugar (criterio 21). Es la forma de no pasar nunca
  del aforo.
- **Cierre registrado sobre una agendada:** el cierre la cancela (criterio 35), pero la 017 no la lista en el detalle del
  cierre ni avisa al alumno (D-08). Recepción la ve «Cancelada» en la ficha, sin el motivo, y agenda otra; el motivo
  «Cierre del …» queda en la base y en la auditoría (ronda 2 de la 018b, M1). Anular el cierre no la revive.
- **Unidad devuelta sin días para usarla** (aceptado por Bryan el 06/12/2026, ronda 2 de la 018b): si el cierre cae en la
  última ocurrencia posible antes de la fecha límite, la unidad devuelta ya no se puede usar y no hay salida
  administrativa: con un uso, anular responde `RECUPERABLES_CON_USO`, y habilitar otra, `YA_HABILITADAS`. Posible mejora
  futura: que el administrador amplíe la fecha límite con motivo y auditoría.
- **Clase normal sin clases a la misma hora que una agendada** (ronda 1 de la 018b): P-1 (criterio 34) elige la clase
  normal incluida; si a esa matrícula no le quedan clases, responde `SIN_CLASES_RESTANTES` y la agendada de esa hora no
  se marca ni deja falta. Recepción puede cancelarla y agendar otra.
- **Estado visible calculado al leer:** como el estado del plan (D10 de 004), sin tarea; cambia a medianoche de Lima.
- **«Ahora» de la transacción:** como en la 010, la 016 y la 017, una espera en el borde decide con el instante leído
  después de bloquear.

## Decisiones

Técnicas, propuestas por el especificador para el orquestador; el detalle y la alternativa descartada están en
`plan.md`: DT-1 a DT-30. DT-25 a DT-28 salen de la ronda 1 de la 018b; DT-26 la decidió el orquestador; DT-29 y DT-30 salen
de la suite y de la revisión (`539548d` y `86d0c3d`).

## Preguntas abiertas para Bryan

Respondidas el 05/12/2026: Bryan aprobó todas las propuestas tal como están, y también A1 y A2. Se conservan abajo como
registro de las decisiones DR-1 a DR-14.

- **DR-1. ¿De qué mes salen las clases recuperables y cuándo se habilitan?** **Propuesta:** solo de la mensualidad del mes
  anterior, ya cerrada, durante el mes en curso: el 1/12 se habilitan las no usadas de noviembre, hasta el 31/12. Como
  máximo, las no usadas; una habilitación vigente por mes (para cambiarla, se anula y se hace otra). Así no se duplican
  clases que el alumno todavía puede usar en su mes. **Alternativas:** cualquier mes cerrado; o también la mensualidad
  del mes en curso antes de cerrarla (exigiría quitar esas clases del plan del mes).
- **DR-2. ¿Hasta cuándo puede ir la fecha límite?** **Propuesta:** desde hoy hasta el último día del mes siguiente (el
  1/12, hasta el 31/01). El ejemplo de HU-35 («vencen el 15/11») cabe, y la agenda solo cae en meses cuyo cupo el sistema
  ya sabe contar. **Alternativas:** un número fijo de días (por ejemplo, 60); o sin tope.
- **DR-3. RN-24 habla de «recuperar clases perdidas». ¿Es una autorización aparte?** **Propuesta:** no: una clase
  perdida (una falta) queda como no usada al cerrar el mes, y se habilita con HU-35. Una sola vía para las dos reglas.
  **Alternativa:** que el administrador autorice durante el mes la recuperación de una falta concreta.
- **DR-4. ¿Se puede anular o editar una habilitación?** **Propuesta:** anular sí, solo el administrador, con motivo,
  mientras no tenga usos ni recuperaciones agendadas pendientes; queda en auditoría. Editar no: se anula y se habilita
  otra.
- **DR-5. ¿Quién habilita y quién agenda?** La matriz 2.1 no tiene esas filas. **Propuesta:** dos permisos nuevos:
  «Habilitar clases recuperables», solo el administrador (HU-35), y «Agendar recuperación», administrador y secretaria
  (HU-36), que también ven las recuperables en la ficha. El entrenador y el alumno no. Cambia una prueba protegida (A2).
- **DR-6. ¿En qué clases se puede agendar?** **Propuesta:** clases activas del nivel actual del alumno, en cualquier día
  y hora (sin las reglas de días y franjas de su plan), en una fecha entre hoy y la fecha límite, que no hayan empezado,
  que no estén cerradas y que tengan cupo ese día. **Alternativa:** solo en los días y franjas que permite su plan.
- **DR-7. ¿Cómo cuenta la recuperación para el aforo?** **Propuesta:** ocupa un lugar en esa clase solo ese día. Para
  que nunca haya más alumnos que el aforo, las inscripciones, renovaciones y cambios de horario del mes también la cuentan
  (restan el día con más recuperaciones del mes), y en el mes siguiente se respetan los lugares reservados para quienes
  renuevan (D-06).
- **DR-8. ¿Hace falta tener la mensualidad al día para agendar o asistir a la recuperación?** **Propuesta:** no: son
  clases ya pagadas; basta que el alumno no esté inactivo. **Alternativa:** exigir la mensualidad vigente (RN-15), con lo
  que un alumno que no renovó pierde sus recuperables.
- **DR-9. ¿La recuperación cuenta para «una asistencia por día» (RN-16)?** **Propuesta:** como D-33: al agendar no se
  elige un día en que el alumno ya tiene clase u otra recuperación; si después una renovación o un cambio de horario le
  dan clase ese mismo día, valen las dos, cada una descuenta de lo suyo, y a la misma hora solo una (P-1 de la 017).
  **Alternativa:** que cuente como la asistencia del día (perdería una de las dos clases pagadas).
- **DR-10. ¿Qué pasa si el alumno falta a la recuperación agendada?** **Propuesta:** es una falta (se ve en el panel) y,
  como una falta no descuenta, la clase recuperable vuelve a estar disponible para agendarla otra vez antes de la fecha
  límite. **Alternativa:** la clase recuperable se pierde.
- **DR-11. ¿Se puede cancelar o cambiar una recuperación agendada?** **Propuesta:** el administrador o la secretaria la
  cancela con motivo antes de que empiece; la clase vuelve a estar disponible. Cambiarla es cancelar y agendar otra.
- **DR-12. ¿Quién ve las recuperaciones?** **Propuesta:** el alumno y el apoderado en su panel (recuperables con su
  vencimiento y las agendadas); recepción en la ficha y al escanear; el entrenador de la clase, en «Mi horario», el
  nombre de quien recupera y la hora, sin acceso a su ficha (su lista de alumnos no cambia). **Alternativa:** que el
  entrenador también pueda abrir la ficha del alumno que recupera en su clase (vería sus datos médicos, RN-21).
- **DR-13. ¿Se puede agendar en una recuperación de un día de cierre (017)?** **Propuesta:** no: solo en clases
  normales. Las clases cerradas que no se recuperaron no pasan solas a recuperables: quedan como no usadas y se habilitan
  con HU-35.
- **DR-14. ¿Una o dos entregas?** **Propuesta:** dos, desde esta carpeta, como la 017: 018a (habilitar, anular,
  vencimiento, ficha, escaneo y panel) y 018b (agenda con aforo, asistencia, falta y paneles). La 018b toca el cupo de
  seis flujos ya construidos y el marcado; separarla deja cada ataque adversarial acotado y la 018a se puede usar antes.
  **Alternativa:** una sola entrega (la spec entera tiene unas 630 líneas, dentro del tope de la D-31).
- **A1, A2 y A3:** ver «Impacto en especificaciones anteriores».

**Ronda 1 de la 018b (06/12/2026).** Bryan aprobó F1 (a), que el cierre cancela las agendadas de su franja y anularlo no
las revive (criterio 35); F1 (b), que el marcado y el registro posterior responden 409 `SIN_CLASES_RESTANTES` y nunca 5xx
(criterio 43); y A4, A5 y A6. Después aprobó A7 (la consecuencia de (a) en `cierres.test.ts`) y A8 (el sembrador desde las
08:00), también el 06/12/2026. DT-26 la decidió el orquestador: la agendada de una habilitación no `VIGENTE` deja de ser
sesión, que es la propuesta de esta spec y lo que hace el código. La alternativa (rechazarla con `SIN_CLASES_RESTANTES`)
quedó descartada.

## Reglas para las historias siguientes

- **Ocupación de una clase:** desde la 018b, la ocupación es por día: matrículas del mes más agendadas de ese día. Toda
  operación nueva de cupo (020: asistencia autorizada en otro horario) cuenta con `contarOcupacion` o con la regla por día
  del criterio 21, dentro de `bloquearClasesParaCupo`.
- **Tipo `RECUPERACION`:** lo usan la recuperación de cierre (017) y la agendada (018); la 020 usa `FUERA_HORARIO`.
- **Cierres y sesiones programadas (criterio 35):** al registrar un cierre se cancelan las sesiones programadas por alumno
  que caen en su franja, y anular el cierre no las revive. Si la 020 guarda asistencias autorizadas con fecha y hora, su
  especificación debe decir si les aplica la misma regla.
- **Orden de bloqueos (DT-8):** `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas`
  → `clases_recuperables` → `recuperaciones_agendadas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja.
- **Fase 3 (reportes):** el R13 lee `clases_recuperables` y `recuperaciones_agendadas` con su auditoría.

## Cambios de la 045a y la 045b (impacto)

- **DR-9 (018b):** «ese día» pasa a «esa hora»: `ALUMNO_CON_SESION_ESE_DIA` pasa a `ALUMNO_CON_SESION_A_ESA_HORA` (045a, criterio 22 f).
- **DR-2 (P-1) y DR-5 (018a):** quién pasa las clases y hasta cuándo valen. Cambian en la 045b (criterios 25 y 27).
- **Agenda:** las clases extra de la 045a son filas de `recuperaciones_agendadas` con `matricula_id` (045a, criterio 2). Ver la [045](../045-clases-extra/spec.md).
