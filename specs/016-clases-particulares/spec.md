# 016 · Clases particulares

- **Historias y requerimientos:** HU-23 (el administrador genera y autoriza: alumno o cliente, entrenador, fecha y hora,
  duración y precio; estados Creada, Autorizada, Pagada, Realizada y Cancelada), HU-24 (la secretaria cobra las
  autorizadas; solo aparecen las «Autorizada»; mismo flujo de pago, efectivo o verificación), RN-13 (solo se cobra la que
  el administrador generó y autorizó antes), sección 4.4 (proceso: crear, autorizar, cobrar con el mismo flujo de
  verificación y registrar la asistencia de la sesión), 8.8 (`CREADA → AUTORIZADA → PAGADA → REALIZADA`, o `CANCELADA`),
  9.1 (`CLASE_PARTICULAR`; `PAGO.matricula_id / clase_particular_id`), sección 2.1 («Autorizar clases particulares: solo
  Admin»; «Cobrar clase particular autorizada: Admin y Secretaria»; «Registrar asistencia: Admin y Secretaria»), HU-26
  (concepto «particular» en la caja), RN-04, RN-09, RN-14, RN-16, RN-17, RN-21, RN-22, HU-07 a HU-09, RNF-06, RNF-12.
  D-02, D-03, D-04, D-07 (tipo de asistencia `PARTICULAR`), D-11, D-16, D-23, D-29, D-31.
- **Decisiones que esta historia aplica:** DR-7 de 015 (los códigos de descuento no se usan en clases particulares),
  DR-12 de 007 (para cancelar, primero se rechaza el comprobante), DR-11 de 006 (todo ingreso nace de un cobro), DT-6 de
  009 (`tipo_asistencia` ya trae `PARTICULAR`) y las reglas de `docs/arquitectura.md`: «Escrituras de usuarios de la
  academia (002)», «Planes, clases y cupo (004)», «Caja del día (006a)», «Pagos y cobro en recepción (007a)», «"Sus
  alumnos" (012)» y «Códigos de descuento (015)».
- **Ruta crítica:** en parte. Son críticos el cobro (el monto, el pago, su verificación y la caja), RN-13, los permisos,
  el aislamiento entre academias y la asistencia de la sesión. La validación del horario, las listas y las pantallas no lo
  son.
- **Estado:** aprobada por Bryan el 30/11/2026: DR-1 a DR-12 según las propuestas y los cambios A1 a A3 a pruebas
  protegidas; después, A4, A5, A6 y DR-13. Se entrega en dos partes: 016a y 016b (DR-12).
  - **016a implementada** (01/12/2026). Ronda adversarial 1 sin fallas críticas ni altas (`rondas.md`). Las DT de la
    implementación (DT-21 a DT-45) están en `plan.md`.
  - **Corrección de 8 pruebas protegidas** por errores de su preparación, aprobada por Bryan (`ff357d5`): choques de
    horario en la propia preparación; un `HEAD` sin sesión, que responde 401 como exige la 007b; un monto `"0"`, que el
    contrato rechaza con 400; un «sin sesión» que mandaba la cookie; y un sembrador que no normalizaba el número de
    operación. Una de ellas cambió su expectativa a lo que dice DR-5: dos `CREADA` que se cruzan no se pueden autorizar.
  - **016b implementada** (04/12/2026). Ronda adversarial 1 sin fallas críticas ni altas; una media corregida (F-1, DT-59;
    `rondas.md`). Las DT de la implementación (DT-46 a DT-59) están en `plan.md`. Bryan aprobó A4 (03/12/2026), A5, A6 y
    DR-13 (04/12/2026).
- **Entregas (DR-12):** dos, desde esta carpeta y las dos de ruta crítica:
  - **016a · generar, autorizar y cobrar:** criterios 1 a 28, 37 a 39 y 41, y la parte [016a] de 42 y 43.
  - **016b · sesión realizada y panel del entrenador:** criterios 29 a 36 y 40, y la parte [016b] de 37, 42 y 43 (y las
    rutas [016b] del criterio 4). Empieza con la 016a unida.

## Objetivo

Que el administrador de cada academia programe y autorice clases particulares (una persona, un entrenador, una fecha y
hora, una duración y un precio), que recepción cobre solo las autorizadas, en efectivo o con Yape o transferencia
verificados, con el ingreso en la caja del día, y que quede registrado que la sesión se dio. Sin autorización no hay
cobro (RN-13), y el monto cobrado es siempre el precio autorizado.

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 a 3 y 29):** RLS, privilegios, transiciones de estado y, en la base, «solo se paga una autorizada, por su
  precio» y «pagada ⇔ pago confirmado» (RN-13, D-23).
- **Permisos y aislamiento (4 a 6 y 36):** solo el administrador gestiona, recepción cobra, el entrenador solo ve lo suyo.
- **Gestión que toca el dinero (8, 11 a 15):** el precio se fija al autorizar y ya no cambia; cancelar con un pago abierto
  no se puede; auditoría.
- **Cobro, pagos y caja (17 a 26):** solo autorizadas, total igual al precio, efectivo, comprobante, bandeja, cliente que
  no pasa a alumno, caja, idempotencia y concurrencia sin `40P01`.
- **Asistencia de la sesión (30 a 34):** solo pagadas, ventana en Lima, puntual o tarde, registro posterior con motivo,
  sin descontar clases del plan, una por clase.

Llevan _(prueba obligatoria)_, sin ser críticos: 7, 9, 10, 16, 27, 28 y 35 (búsqueda, horario, choque del entrenador,
listas, ticket y lo existente que no cambia), 37 (contratos), 38 a 40 (web, con pruebas de componentes), 41 (semilla) y
42 (E2E). El 43 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («ahora» y hoy de Lima).
Además:

- **Clase particular:** una fila de `clases_particulares` de una academia (criterio 1). No es una fila de `clases` (las
  clases grupales de la 004) ni ocupa su aforo.
- **Persona de la clase:** una fila de `alumnos` de la academia en estado `CLIENTE`, `ALUMNO_ACTIVO` o `ALUMNO_VENCIDO`
  (DR-1). Puede ser un cliente que llenó el formulario y nunca pagó una mensualidad.
- **Horario de la clase:** `fecha` (fecha de Lima), `hora_inicio` (hora local de Lima, sin zona) y `duracion_minutos`.
  **Inicio** = `instanteEnLima(fecha, hora_inicio)` (`asistencia/dominio/ventana.ts`); **fin** = inicio + duración.
  `hora_fin` es `hora_inicio + duración`. Nada depende de la zona del proceso ni de la base.
- **Horario permitido** (DR-4): `hora_inicio` de 08:00 a 19:30, en pasos de 15 minutos; duración de 30 a 120 minutos en
  pasos de 15 (por omisión, 60); `hora_fin` no pasa de 20:00 (RN-09).
- **Choque del entrenador** (DR-5): otra clase particular del mismo entrenador, no `CANCELADA`, con la misma `fecha` y
  un horario que se cruza, o una clase grupal `activo` del mismo entrenador con `dia_semana` igual al día ISO de `fecha`
  (`diaIsoEnLima`) y un horario que se cruza. Dos horarios se cruzan si `[inicio, fin)` de uno y del otro tienen un
  instante en común: 10:00–11:00 y 11:00–12:00 no se cruzan.
- **Precio** (DR-3): soles enteros de S/ 1 a S/ 99 999, con IGV incluido (D-03). En el JSON va como texto con dos
  decimales al leer (`"50.00"`) y como entero de soles al escribir (`"50"`).
- **Total a cobrar de una clase particular:** su `precio` guardado. No hay cobro proporcional, ajuste del administrador
  ni código de descuento (DR-7 de 015): el redondeo de D-03 no cambia un monto entero.
- **Pagos de la clase:** las filas de `pagos` con su `clase_particular_id`. **Pago abierto:** uno `PENDIENTE_VERIFICACION`
  o `CONFIRMADO` (a lo sumo uno, criterio 3). **Último pago:** el abierto si hay; si no, el `RECHAZADO` más reciente
  (`registrado_en` y, a igual instante, `id`); si no, ninguno.
- **Cobrable:** estado `AUTORIZADA` y sin pago abierto.
- **Estados** (sección 8.8; se guardan en la fila): `CREADA`, `AUTORIZADA`, `PAGADA`, `REALIZADA` y `CANCELADA`. «En
  verificación» no es un estado: es una `AUTORIZADA` cuyo último pago está `PENDIENTE_VERIFICACION`, y la web lo muestra
  así.

## Criterios de aceptación

### A. Modelo [016a]

1. **Tabla `clases_particulares`.** La migración `20261201120000_clases_particulares` crea el tipo `estado_clase_particular`
   (`CREADA`, `AUTORIZADA`, `PAGADA`, `REALIZADA`, `CANCELADA`) y la tabla (`id`, `academia_id`, `alumno_id`,
   `entrenador_id`, `fecha date`, `hora_inicio time(0)`, `duracion_minutos smallint`, `precio numeric(10,2)`, `estado`,
   `creado_por`, `creado_en`, `autorizada_por` y `autorizada_en` nulas, `cancelada_por`, `cancelada_en` y
   `motivo_cancelacion` nulas, `clave_idempotencia uuid`, `actualizado_en`), con:
   - únicos `(academia_id, id)`, `(academia_id, id, alumno_id)` (para las llaves de `pagos` y `asistencias`) y
     `clases_particulares_academia_id_clave_idempotencia_key`; llaves compuestas a `academias`, `alumnos` y `usuarios`
     (`entrenador_id`, `creado_por`, `autorizada_por`, `cancelada_por`), sin cascada; índices `(academia_id, fecha,
     hora_inicio)` y `(academia_id, entrenador_id, fecha)`; y, en `pagos`, el índice parcial no único
     `pagos_academia_id_clase_particular_id_idx` (`academia_id, clase_particular_id`, solo las filas con
     `clase_particular_id`), para leer y bloquear los pagos de una clase;
   - `CHECK` (`clases_particulares_estado_coherente` y los demás): `precio` entero de 1 a 99999 y sin `NaN`;
     `duracion_minutos` de 30 a 120 y múltiplo de 15; `hora_inicio` con segundos 0, minutos múltiplo de 15, desde 08:00
     y con `hora_inicio + duración ≤ 20:00`; `fecha` de 2000 a 2100; coherencia del estado: `autorizada_por` y
     `autorizada_en`, las dos o ninguna; `CREADA` sin autorización ni cancelación; `AUTORIZADA`, `PAGADA` y `REALIZADA`
     con la autorización y sin cancelación; `CANCELADA` con las tres columnas de la cancelación y un motivo de 3 a 200
     caracteres con uno visible, y conserva la autorización que tenía (con ella si se canceló autorizada, sin ella si
     se canceló creada; DT-34); `autorizada_en ≥ creado_en` y `cancelada_en ≥ creado_en`;
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `alumno_id`, `entrenador_id`, `fecha`, `hora_inicio`,
     `duracion_minutos`, `precio`, `estado`, `autorizada_por`, `autorizada_en`, `cancelada_por`, `cancelada_en`,
     `motivo_cancelacion` y `actualizado_en` (nunca `academia_id`, `creado_por`, `creado_en` ni `clave_idempotencia`),
     en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`.

   Prueba como app y como dueño: cada `CHECK` con su borde (precio 0, 1, 99999, 100000 y 50.50; duración 15, 30, 120,
   135 y 50; 07:45, 08:00, 10:10, 19:00 con 60 y 19:15 con 60); un alumno, un entrenador o un usuario de otra academia
   (23503); como app, `DELETE` y `UPDATE` de `academia_id` o `creado_por` (42501); como app con la academia A, ninguna
   fila de B se lee ni se cambia. _(crítico)_ (HU-23, RN-09, D-23)
2. **Transiciones y lo que ya no cambia.** El trigger `clases_particulares_transiciones` (`BEFORE UPDATE`, por fila,
   `SECURITY INVOKER`, `search_path` fijo, `REVOKE ALL … FROM PUBLIC`) solo deja `CREADA → AUTORIZADA | CANCELADA`,
   `AUTORIZADA → PAGADA | CANCELADA` y `PAGADA → REALIZADA`, además de quedarse en el mismo estado; una fila `REALIZADA`
   o `CANCELADA` no cambia nunca, ni con un `UPDATE` que no cambia nada; `alumno_id` y `precio` solo cambian si el
   estado anterior es `CREADA`; `autorizada_por` y `autorizada_en` no cambian una vez escritas. Si no, 23514 con el
   nombre del trigger. Prueba cada transición permitida y cada prohibida, como app y como dueño; cambiar el precio de una
   `AUTORIZADA` o una `PAGADA` falla. _(crítico)_ (RN-13, 8.8)
3. **Pagos de una clase particular.** La misma migración, en `pagos`: `matricula_id` admite nulos; suma
   `clase_particular_id uuid` nulo con la llave compuesta `(academia_id, clase_particular_id, alumno_id)` →
   `clases_particulares (academia_id, id, alumno_id)`, sin cascada; `CHECK pagos_de_matricula_o_clase_particular`
   (exactamente una de las dos columnas no nula) y `CHECK pagos_clase_particular_concepto` (con `clase_particular_id`, el
   concepto es `CLASE_PARTICULAR`; DT-3); el índice único parcial `pagos_un_abierto_por_clase_particular`
   (`academia_id, clase_particular_id`, con `PENDIENTE_VERIFICACION` o `CONFIRMADO`). Y dos triggers:
   - `pagos_clase_particular_cobrable` (`BEFORE INSERT`, por fila): con `clase_particular_id`, lee la clase con
     `FOR SHARE` y rechaza con 23514 si no está `AUTORIZADA` o si `monto` no es igual a su `precio` (RN-13 en la base);
   - `clases_particulares_pago_coherente` (de restricción, diferido, en `clases_particulares` y en `pagos`): al
     confirmar, una clase `PAGADA` o `REALIZADA` tiene exactamente un pago `CONFIRMADO`; una `AUTORIZADA` no tiene pago
     `CONFIRMADO`; una `CREADA` o `CANCELADA` no tiene pago abierto. Cierra por defecto, como `pagos_confirmado_con_movimiento`.

   Los privilegios de `aquagestion_app` sobre `pagos` no cambian. Prueba como app y como dueño: un pago con las dos
   columnas o con ninguna (23514); uno de clase particular con concepto `MENSUALIDAD` (23514); de una clase `CREADA`,
   `PAGADA` o `CANCELADA`, o con un monto distinto del precio (23514); dos pagos abiertos de la misma clase (23505); una
   clase que pasa a `PAGADA` sin pago confirmado, o a `CANCELADA` con un pago pendiente (23514 al confirmar); una clase
   de otra academia o de otro alumno (23503). Los pagos de matrícula existentes y sus pruebas no cambian. _(crítico)_
   (RN-13, HU-24, D-03, D-23)

### B. Permisos y aislamiento [016a]

4. **Quién entra a cada ruta.** Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y
   parámetros → recurso (el de la 002). Sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO`; con la clave
   pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo de 002. Además:
   - `POST /api/clases-particulares/personas`, `GET /api/clases-particulares`, `POST /api/clases-particulares`,
     `PATCH /api/clases-particulares/{id}` y `POST …/{id}/autorizacion`, `…/reprogramacion` y `…/cancelacion`:
     `@Permiso('AUTORIZAR_CLASES_PARTICULARES')`, solo `ADMIN`; `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
   - `GET /api/clases-particulares/por-cobrar`, `POST …/{id}/pago-efectivo` y `PUT …/{id}/comprobante`:
     `@Permiso('COBRAR_CLASE_PARTICULAR')`, `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403;
   - la bandeja, la aprobación, el rechazo (`VERIFICAR_PAGOS`), el comprobante y el ticket (`REGISTRAR_INSCRIPCION_Y_COBRO`)
     conservan su permiso; **[016b]** las rutas de los criterios 30, 35 y 36 llevan el suyo.

   En `PUT …/comprobante`, el 401 y los 403 salen sin leer el cuerpo (como el criterio 24 de 008). Un 401 o un 403 no
   escribe ni audita. `MATRIZ_PERMISOS` no cambia (las dos filas ya existen). Los inventarios de escrituras del alumno
   (criterio 15 de 011) y del entrenador (criterio 9 de 012) no cambian: con sus sesiones, las escrituras nuevas responden
   403. `/clases-particulares` va en `PREFIJOS_SIN_HEAD`. _(crítico)_ (sección 2.1, RN-13, D-29)
5. **Aislamiento entre academias.** Con las academias A y B: la búsqueda de A no encuentra personas de B, ni por DNI ni
   por nombre, aunque el DNI exista en las dos (D-28); crear o editar en A con un alumno de B responde
   `PERSONA_NO_VALIDA`, y con un entrenador de B, `ENTRENADOR_NO_VALIDO`, igual que con ids inexistentes; las listas de A
   no traen clases de B; cualquier ruta con el id de una clase de B responde 404 `NO_ENCONTRADO`; la bandeja de A no
   trae pagos de clases de B, y aprobar, rechazar o pedir el ticket de uno de ellos desde A responde 404; el choque del
   entrenador solo mira la academia de la sesión. `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más) o en
   una cabecera no cambian nada. _(crítico)_ (D-23)
6. **Actor vigente e ids.** En las rutas con `{id}`, un id que no es UUID, que no existe o de otra academia responde el
   mismo 404 `NO_ENCONTRADO`, con el mismo cuerpo, sin escribir. Toda escritura llama a `bloquearActorVigente` como
   primera sentencia, salvo `editar` y `autorizar`: antes leen, con RLS y sin bloqueo, el entrenador de la clase, para
   bloquearlo junto con el actor en una sola sentencia ordenada (DT-44). En todas, un actor desactivado o con la versión
   de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir. _(crítico)_ (DT-5 de 002, AT-2 de 004)

### C. Gestión del administrador [016a]

7. **Buscar a la persona.** `POST /api/clases-particulares/personas` con `{ texto }` (`buscarAlumnosSchema` de la 008)
   busca como la 008 (8 dígitos: ese DNI; si no, el texto en «nombres apellidos» o «apellidos nombres», sin distinguir
   mayúsculas, con `%`, `_` y `\` literales), pero incluye a los `CLIENTE` y excluye a los `INACTIVO` (DR-1). Responde
   `{ personas, hayMas }`: como mucho 20, cada una con `id`, `nombres`, `apellidos`, `dni`, `estado` y `nivel`; sin foto,
   ficha médica, apoderado ni contacto. No escribe, no bloquea, no audita y el texto no va a ningún registro. _(prueba
   obligatoria)_ (HU-23)
8. **Crear.** `POST /api/clases-particulares` con `crearClaseParticularSchema` (estricto: `claveIdempotencia`,
   `alumnoId`, `entrenadorId`, `fecha`, `horaInicio` `HH:MM`, `duracionMinutos`, `precio` —texto de soles enteros, de
   `"1"` a `"99999"`, sin ceros a la izquierda—, `autorizar` booleano opcional, por omisión `false`) responde 201 con
   `{ claseParticular }`. Un campo fuera de su forma o del horario permitido, 400 `SOLICITUD_INVALIDA` con el campo.
   En una transacción: `bloquearActorVigente` con `objetivoId` el entrenador (AT-1 de 004; una sola sentencia, ordenada
   por id), la persona (`FOR SHARE`), «ahora» y las decisiones, en este orden: la clave (la misma clave con el mismo
   pedido responde 200 con la misma clase, sin escribir; con otro pedido, 409 `CLAVE_YA_USADA`; el mismo pedido es la
   misma persona, entrenador, fecha, hora, duración y precio, comparado como número, y el mismo `autorizar`: una clase
   cuenta como autorizada en el alta si su `autorizada_en` es igual a su `creado_en`, así que una que se autorizó después
   sigue siendo el mismo pedido que su alta sin `autorizar`; DT-27) → 409
   `PERSONA_NO_VALIDA` (no existe, es de otra academia o está `INACTIVO`; mismo cuerpo) → 409 `ENTRENADOR_NO_VALIDO`
   (el de la 004) → 409 `HORARIO_NO_PERMITIDO` (criterio 9) → 409 `ENTRENADOR_OCUPADO` (criterio 10). Nace `CREADA`; con
   `autorizar: true`, nace `AUTORIZADA` con `autorizada_por` y `autorizada_en` del actor y «ahora» (DR-6). _(crítico)_
   (HU-23, RN-13)
9. **Horario en America/Lima.** Al crear, editar, autorizar o reprogramar, el inicio debe ser posterior a «ahora» y la
   `fecha`, como mucho 366 días después de hoy; si no, 409 `HORARIO_NO_PERMITIDO` con `detalles.motivo` `PASADO` o
   `DEMASIADO_LEJOS` (DT-17). Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`, la clase del 1/12/2026 a las 09:00 se
   acepta a `2026-12-01T13:59:59.999Z` y responde `PASADO` a `2026-12-01T14:00:00.000Z`; la de las 19:00 de ese día se
   acepta a `2026-12-01T23:59:59.999Z` y responde `PASADO` a `2026-12-02T00:00:00.000Z` (ya 2/12 en UTC, 19:00 en Lima).
   _(prueba obligatoria)_ (RNF-12, DR-4)
10. **Choque del entrenador.** Al crear, editar (si cambia el horario o el entrenador), autorizar y reprogramar, un choque
    (definición) responde 409 `ENTRENADOR_OCUPADO` con `detalles.choque` (`{ tipo: 'CLASE' | 'CLASE_PARTICULAR', fecha,
    horaInicio, horaFin }`), sin escribir; la clase que se edita no choca consigo misma; una `CANCELADA` o una clase
    grupal inactiva no chocan. Prueba determinista (espera comprobada en `pg_locks`): dos altas a la vez del mismo
    entrenador con horarios que se cruzan, una 201 y la otra 409; con entrenadores distintos, las dos 201. _(prueba
    obligatoria)_ (DR-5)
11. **Editar mientras está creada.** `PATCH /api/clases-particulares/{id}` con `actualizarClaseParticularSchema` (los
    campos del alta salvo `claveIdempotencia` y `autorizar`, todos opcionales; estricto) responde 200 con
    `{ claseParticular }`. Solo en `CREADA`; en otro estado, 409 `CLASE_PARTICULAR_NO_EDITABLE` con `detalles.estado`.
    Valen las reglas de los criterios 8 a 10 sobre el resultado completo. Sin cambios, 200 sin escribir ni auditar.
    _(crítico)_ (HU-23, RN-13)
12. **Autorizar.** `POST /api/clases-particulares/{id}/autorizacion` con `{}` pasa una `CREADA` a `AUTORIZADA`, con
    `autorizada_por` el actor y `autorizada_en` «ahora», y responde 200 con `{ claseParticular }`. Una `AUTORIZADA`,
    `PAGADA` o `REALIZADA` responde 200 sin escribir ni auditar; una `CANCELADA`, 409 `CLASE_PARTICULAR_NO_AUTORIZABLE`
    con `detalles.estado`. Antes de escribir vuelve a comprobar, con el entrenador bloqueado, que el entrenador sigue
    activo (`ENTRENADOR_NO_VALIDO`), el horario (`HORARIO_NO_PERMITIDO`) y el choque (`ENTRENADOR_OCUPADO`). Desde ese
    momento el precio y la persona ya no cambian (criterio 2). _(crítico)_ (HU-23, RN-13)
13. **Reprogramar.** `POST /api/clases-particulares/{id}/reprogramacion` con `{ fecha, horaInicio, duracionMinutos,
    entrenadorId, motivo }` (estricto; motivo de 3 a 200 caracteres visibles) cambia el horario o el entrenador de una
    `AUTORIZADA` (también con un pago en verificación) o una `PAGADA` y responde 200 con `{ claseParticular }`. Otro
    estado, 409 `CLASE_PARTICULAR_NO_REPROGRAMABLE` con `detalles.estado`. `precio` o `alumnoId` en el cuerpo, 400 (campo
    de más). Valen los criterios 9 y 10 con el horario nuevo; el mismo horario y el mismo entrenador, 200 sin escribir.
    No toca pagos, caja ni tickets. _(crítico)_ (DR-7)
14. **Cancelar.** `POST /api/clases-particulares/{id}/cancelacion` con `{ motivo }` (3 a 200 caracteres visibles) pasa
    una `CREADA` o una `AUTORIZADA` sin pago abierto a `CANCELADA` y responde 200. Con un pago pendiente, 409
    `PAGO_EN_VERIFICACION` (primero se rechaza el comprobante, DR-12 de 007); `PAGADA` o `REALIZADA`, 409
    `CLASE_PARTICULAR_NO_CANCELABLE` con `detalles.estado` (DR-7); ya `CANCELADA`, 200 sin escribir ni auditar. Toma las
    filas en el orden del cobro (criterio 26). _(crítico)_ (8.8, DR-7)
15. **Auditoría de la gestión.** En la misma transacción, con la IP y sin DNI: `CLASE_PARTICULAR_CREADA` (entidad
    `clase_particular`, `datosDespues` con todos los campos), `CLASE_PARTICULAR_ACTUALIZADA` (`datosAntes` y
    `datosDespues` de lo que cambió), `CLASE_PARTICULAR_AUTORIZADA`, `CLASE_PARTICULAR_REPROGRAMADA` (con su `motivo`,
    antes y después) y `CLASE_PARTICULAR_CANCELADA` (con su `motivo`). Un alta con `autorizar: true` escribe la creada y
    la autorizada. Un rechazo o un 200 sin cambios no audita. _(crítico)_ (RN-22, RNF-06)
16. **Lista del administrador.** `GET /api/clases-particulares?desde=&hasta=&estado=` responde `{ desde, hasta,
    clasesParticulares, hayMas }`: las clases con `fecha` en el rango, opcionalmente de un `estado`, ordenadas por fecha,
    hora e id, como mucho 500. El rango:
    - por omisión, de hoy − 31 días a hoy + 92 días; si solo viene un extremo, el otro se calcula desde él con el mismo
      ancho: sin `hasta`, `desde` + 123 días; sin `desde`, `hasta` − 123 días (DT-43);
    - `desde ≤ hasta`, y como mucho 366 días de diferencia entre `hasta` y `desde`, contados en días y no comparando
      textos: `2026-01-01` a `2027-01-02` se acepta, `2026-01-01` a `2027-01-03` no; si no, 400 en `hasta`.

    Los parámetros se leen con el ayudante común `parametroCrudo` (`comun/http/parametro-crudo.ts`, DT-45): repetidos, con
    corchetes o con otra forma, 400 en ese campo. Cada elemento es `claseParticularSchema` (criterio 37). No escribe, no
    bloquea y no audita. _(prueba obligatoria)_ (HU-23)

### D. Cobro, verificación y caja [016a]

17. **Solo aparecen las autorizadas.** `GET /api/clases-particulares/por-cobrar` responde `{ clasesParticulares, hayMas }`
    con las `AUTORIZADA` de la academia, de cualquier fecha (también las que ya pasaron), ordenadas por fecha y hora,
    como mucho 200, con su último pago (para mostrar «en verificación» o el motivo de un rechazo). Una `CREADA`,
    `PAGADA`, `REALIZADA` o `CANCELADA` nunca aparece. _(crítico)_ (HU-24, RN-13)
18. **El total es el precio autorizado.** El monto del pago, el de su movimiento de caja, el `montoMostrado` que compara
    el cobro (`MONTO_CAMBIO`), el `monto` que compara el comprobante (`MONTO_DISTINTO`), la bandeja, el ticket y la
    auditoría son el `precio` guardado de la clase, como `Decimal` (nunca `number`). Ejemplo: precio S/ 50, cobro en
    efectivo: pago `"50.00"`, movimiento `"50.00"` y el efectivo esperado del cierre sube S/ 50. No se aplica cobro
    proporcional, ajuste ni código de descuento (un `codigoDescuento` en el cuerpo es un campo de más, 400). _(crítico)_
    (D-03, DR-3, DR-7 de 015)
19. **Cobro en efectivo.** `POST /api/clases-particulares/{id}/pago-efectivo` con `cobrarEnEfectivoSchema`
    (`{ claveIdempotencia, montoMostrado }`) responde 201 con `{ pago, claseParticular }`: el pago `EFECTIVO`
    `CONFIRMADO` de concepto `CLASE_PARTICULAR`, con `clase_particular_id` y sin matrícula, su ingreso en la caja abierta
    de hoy (`confirmarPagoEnTransaccion`), su número de ticket y la clase `PAGADA`, todo en una transacción. Audita
    `PAGO_REGISTRADO` (con `claseParticularId` en lugar de `matriculaId`) y `CAJA_INGRESO_REGISTRADO`. No envía correo.
    _(crítico)_ (HU-24, HU-07, RN-04, RN-17)
20. **Orden de los errores del cobro.** La primera que falla decide, y ninguna escribe ni audita: 401 (actor) → 404 →
    la clave (la misma clave ya usada para esta clase con el mismo monto: 200 con el mismo pago y la clase, aunque la caja
    ya esté cerrada; usada por cualquier otro pago de la academia: 409 `CLAVE_YA_USADA`) → `PAGADA` o `REALIZADA`: 409
    `CLASE_PARTICULAR_YA_PAGADA` → `CREADA` o `CANCELADA`: 409 `CLASE_PARTICULAR_NO_COBRABLE` con `detalles.estado` (una
    creada sin autorizar no se cobra, RN-13) → pago pendiente: 409 `PAGO_EN_VERIFICACION` → 409 `MONTO_CAMBIO` con
    `detalles.total` → la caja: 409 `SIN_CAJA_ABIERTA` o `CAJA_DE_OTRO_DIA`. _(crítico)_ (RN-13, RN-17)
21. **Yape o transferencia en recepción.** `PUT /api/clases-particulares/{id}/comprobante`, con la imagen como cuerpo
    binario y los datos en `X-Pago-Datos` (`datosComprobanteSchema` de la 007b: `{ claveIdempotencia, metodo,
    numeroOperacion, monto, fechaOperacion }`), crea el pago `PENDIENTE_VERIFICACION` con `registrado_por` el actor, el
    número escrito y el normalizado, la fecha y la clave del comprobante. No toca la caja (D-04) ni el estado de la clase.
    Responde 201 con `{ pago, claseParticular }`; la misma clave con los mismos datos, 200 (el archivo nuevo se borra).
    Reglas del criterio 7 de 010 (orden antes de leer el cuerpo, tipo y tamaño, cabecera, imagen recodificada sin
    metadatos con la clave `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg` y guardada antes de la
    transacción, borrado si la transacción rechaza y relectura con `FOR SHARE` si la confirmación es incierta). Errores en
    el orden del criterio 20 hasta `PAGO_EN_VERIFICACION`, y después: `monto` distinto del precio, 409 `MONTO_DISTINTO`
    con `detalles.total`; `fechaOperacion` posterior a hoy en Lima o anterior al día de Lima en que se creó la clase, 409
    `FECHA_OPERACION_NO_VALIDA`; número de operación de un pago abierto de la academia con el mismo método (normalizado,
    también de una solicitud o una renovación), 409 `NUMERO_OPERACION_YA_USADO`. Audita `PAGO_COMPROBANTE_REGISTRADO`.
    No cuenta en `LIMITES_PUBLICOS`. Ningún rechazo escribe, audita ni deja archivo. _(crítico)_ (HU-24, HU-08, RN-04,
    D-04, DR-8)
22. **Bandeja, aprobación y rechazo.** `GET /api/pagos/pendientes` incluye los pagos pendientes de clases particulares
    con `solicitud: null`, `mes` (`AAAA-MM` de la fecha de la clase), `mesTerminado: false` y
    `claseParticular: { id, fecha, horaInicio, horaFin, entrenador: { nombres, apellidos } }`, clave que solo aparece en
    ellos. `POST /api/pagos/{id}/aprobacion` de uno de ellos lo confirma con su método real en la caja abierta de hoy (no
    suma al efectivo, D-04), numera el ticket y deja la clase `PAGADA`, aunque su fecha ya haya pasado o se haya
    reprogramado; audita `PAGO_APROBADO`. `POST /api/pagos/{id}/rechazo` lo deja `RECHAZADO` con su motivo y la clase
    sigue `AUTORIZADA` (vuelve a «por cobrar» con el motivo visible); audita `PAGO_RECHAZADO`. Los órdenes de errores, el
    200 de un reintento y los 409 de la 007b no cambian. Ninguna de las dos envía correo (DR-8). _(crítico)_ (HU-09,
    HU-24, D-04)
23. **El cliente sigue siendo cliente.** Confirmar el pago de una clase particular (efectivo o aprobación) no crea un
    usuario, no cambia `alumnos.estado`, no genera el token del QR y no toca matrículas ni solicitudes: un `CLIENTE` sigue
    `CLIENTE` y sin cuenta, un `ALUMNO_VENCIDO` sigue vencido. No responde `DNI_DEL_PERSONAL` (no hay cuenta que crear).
    Prueba con un cliente cuyo DNI coincide con el de un usuario del personal: el cobro responde 201. _(crítico)_ (DR-2,
    RN-01, RN-05)
24. **Caja.** El ingreso entra con `registrarIngresoEnCaja`: concepto `CLASE_PARTICULAR`, el método real, el precio y la
    persona. El efectivo suma al esperado del cierre; Yape y transferencia, no (D-04). Sin caja abierta, o con la de otro
    día, el cobro y la aprobación responden 409 y no queda pago, movimiento, ticket, clase `PAGADA` ni auditoría. El
    detalle de la caja, su lista y el PDF del cierre muestran «Clase particular». _(crítico)_ (RN-17, HU-26, D-04)
25. **Idempotencia.** Un doble clic o un reintento nunca duplica: el cobro con la misma clave deja un pago, un movimiento,
    un ticket y una auditoría; el comprobante con la misma clave, un pago y un archivo; aprobar dos veces, un movimiento;
    el alta con la misma clave, una clase; autorizar, cancelar o reprogramar dos veces lo mismo, una auditoría.
    _(crítico)_ (idempotencia de `CLAUDE.md`)
26. **Concurrencia y orden de bloqueos.** Toda transacción sobre una clase particular toma, en este orden: `usuarios`
    (actor, y el entrenador si se asigna) → `alumnos` (`FOR UPDATE`; el alta, `FOR SHARE`) → `clases_particulares` (`FOR UPDATE`) → `pagos` de
    la clase (`FOR UPDATE`) → la caja, al final; el orden general queda `usuarios` → consultivos → `alumnos` →
    `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja.
    Pruebas deterministas (espera en `pg_locks`), sin `40P01` ni 500: dos cobros con claves distintas (uno 201 y el otro
    `CLASE_PARTICULAR_YA_PAGADA`); un cobro en efectivo y un comprobante (uno gana y el otro 409); un cobro y una
    cancelación (o el cobro 201 y la cancelación `CLASE_PARTICULAR_NO_CANCELABLE`, o la cancelación 200 y el cobro
    `CLASE_PARTICULAR_NO_COBRABLE`); una aprobación y una cancelación; un cobro y una reprogramación (los dos 200 o 201);
    y, a la vez, el cobro de una particular y el de una solicitud del mismo alumno, un cierre de caja, la desactivación del
    entrenador y el alta de otra particular del mismo entrenador. Nunca queda una clase `PAGADA` sin su pago confirmado ni
    un pago confirmado de una clase que no está `PAGADA` o `REALIZADA`. _(crítico)_ («Orden de bloqueos con la caja» de
    006; RN-13)
27. **Ticket.** `GET /api/pagos/{id}/ticket` de un pago confirmado de clase particular responde el ticket con concepto
    `CLASE_PARTICULAR`, la persona, el monto (el precio), el método, el número de operación (Yape o transferencia), quién
    cobró, la leyenda y `claseParticular: { fecha, horaInicio, horaFin, entrenador: { nombres, apellidos } }`, sin `plan`
    ni `mes` (DT-9). El ticket de una mensualidad no cambia. La página imprimible muestra «Clase particular · 15/12/2026,
    10:00 a 11:00 · Entrenador …». _(prueba obligatoria)_ (HU-07, D-09)
28. **Lo existente no cambia.** Sin clases particulares, las respuestas de la bandeja, el ticket, el cobro, la
    renovación, la consulta del mes, los paneles del alumno y del entrenador y la lista de códigos son las de hoy, sin
    claves nuevas. Con un pago confirmado de una clase particular en el mes y sin matrícula, la persona no queda «al día»
    en mensualidades, la tarea de faltas no la toma y `usosConfirmados` de un código no cambia (esas lecturas unen
    `pagos` con `matriculas`). _(prueba obligatoria)_

### E. Sesión realizada y panel del entrenador [016b]

29. **La asistencia de la sesión en `asistencias`.** La migración `20261203120000_asistencia_particular`: `matricula_id` y
    `clase_id` admiten nulos; suma `clase_particular_id uuid` nulo con la llave compuesta `(academia_id,
    clase_particular_id, alumno_id)` → `clases_particulares (academia_id, id, alumno_id)`; `CHECK
    asistencias_particular_coherente` (sin `clase_particular_id`, `matricula_id` y `clase_id` no nulos, como hoy; con
    él, `tipo = 'PARTICULAR'` y `matricula_id` y `clase_id` nulos); el único parcial
    `asistencias_una_por_clase_particular_key` (`academia_id, clase_particular_id`); y el trigger diferido
    `clases_particulares_asistencia_coherente`: una clase `REALIZADA` tiene exactamente una asistencia con su
    `clase_particular_id` y una que no está `REALIZADA` no tiene ninguna (las filas `PARTICULAR` sin
    `clase_particular_id`, DT-14, no cuentan; DT-54). Cierra por defecto, como el del criterio 3 (DT-59, en «Cambios al
    modelo de datos»). Los privilegios de la app no cambian (`INSERT` de la tabla). Las filas `PARTICULAR` con
    matrícula y clase que ya usan las pruebas de la 009 siguen valiendo (DT-14). Prueba como app y
    como dueño: con `clase_particular_id` y matrícula, o sin `PARTICULAR` (23514); dos asistencias de la misma clase
    (23505); de una clase de otra academia u otro alumno (23503); una clase `REALIZADA` sin asistencia (23514 al
    confirmar). _(crítico)_ (D-07, RN-16)
30. **Registrar que la sesión se dio.** `POST /api/clases-particulares/{id}/asistencia` con
    `registrarAsistenciaParticularSchema` (`{ claveIdempotencia, horaLlegada?, motivo? }`, estricto; `horaLlegada`
    `HH:MM` de 00:00 a 23:59; `motivo` de 3 a 200 caracteres con uno visible; si no, 400 `SOLICITUD_INVALIDA` en el
    campo), `@Permiso('REGISTRAR_ASISTENCIA')`, inserta la asistencia (`tipo` `PARTICULAR`, `metodo` `MANUAL`,
    `clase_particular_id`, sin matrícula ni clase, `registrado_por` el actor, `registrado_en` «ahora», el estado de llegada
    con la tolerancia de la academia, D-11) y pasa la clase a `REALIZADA`, en una transacción (actor → alumno → clase →
    inserción). Responde 201 con `{ claseParticular, asistencia: { fecha, horaLlegada, estadoLlegada, registroPosterior } }`.
    Un cuerpo inválido responde 400 antes que el 404, como en el criterio 4 (un cuerpo inválido sobre una clase que no
    existe, 400). Después, en orden: 401 (actor) → 404 → la clave (la de esta clase, 200 con lo mismo, también cuando la
    clase ya está `REALIZADA` y la ventana ya pasó; la de otra asistencia de la academia, particular o de una clase
    grupal, 409 `CLAVE_YA_USADA`) → `REALIZADA`: 409 `ASISTENCIA_YA_REGISTRADA` → `AUTORIZADA`: 409
    `CLASE_PARTICULAR_NO_PAGADA` → `CREADA` o `CANCELADA`: 409 `CLASE_PARTICULAR_NO_REGISTRABLE` con `detalles.estado`
    → la ventana (criterio 31). No exige mensualidad al día (RN-15 es del plan) ni pasa por el QR, y no mira el estado de
    la persona: una clase `PAGADA` de una persona `INACTIVO` se registra igual (DR-13). _(crítico)_ (4.4, DR-9, DR-13)
31. **Ventana en America/Lima.** Con la ventana `[inicio, fin)` de la 009 (`ventanaDeLaClase`) y `RELOJ`: antes del
    inicio, 409 `CLASE_NO_INICIADA`; dentro, sin `horaLlegada` ni `motivo` (si viene uno de los dos, aunque sea válido,
    400 `SOLICITUD_INVALIDA` en ese campo, sin escribir), `llegada_en` «ahora» y `registro_posterior` falso; desde el fin,
    registro posterior (D-16): `motivo` obligatorio (si falta, 409 `MOTIVO_OBLIGATORIO`, que se decide antes que la hora)
    y `horaLlegada` dentro de `[inicio, fin)` de la clase (si no, o si falta, 409 `HORA_FUERA_DE_LA_CLASE`), `llegada_en`
    = fecha + `horaLlegada` en Lima, `registro_posterior` verdadero, sin límite de días. «Ahora» y la tolerancia se leen
    después de bloquear. El estado de llegada compara por minuto (`estadoDeLlegada` de la 009), también con la
    `horaLlegada` del registro posterior: con 10 minutos, 19:10 es `PUNTUAL` y 19:11, `TARDE`. Pruebas con
    `TZ=Asia/Tokyo` y la clase del 1/12/2026 de 19:00 a 20:00: a `2026-12-02T00:00:00.000Z`, `PUNTUAL`; a
    `00:10:59.999Z`, `PUNTUAL`; a `00:11:00.000Z`, `TARDE`; a `2026-12-01T23:59:59.999Z`, `CLASE_NO_INICIADA`; a
    `2026-12-02T01:00:00.000Z`, registro posterior; en el posterior, `horaLlegada` 18:59 o 20:00, `HORA_FUERA_DE_LA_CLASE`.
    _(crítico)_ (D-11, D-16, RNF-12)
32. **No descuenta ni cuenta para «una por día».** La asistencia `PARTICULAR` no cambia `clases_usadas` de ninguna
    matrícula (RN-14 es del plan); el mismo alumno marca su clase grupal ese día por QR o manual, antes o después, con
    201 (RN-16); la tarea de faltas no la cuenta como asistencia del día ni registra una falta por la particular; las
    consultas del mes (009b, 011 y 012) no la muestran. _(crítico)_ (RN-14, RN-16, D-08)
33. **Una sola vez, a la vez.** Pruebas deterministas: dos registros de la misma clase con claves distintas (uno 201 y el
    otro `ASISTENCIA_YA_REGISTRADA`); con la misma clave (uno 201 y el otro 200 con el mismo cuerpo; una asistencia y una
    auditoría); dos registros de dos clases de la misma persona (los dos 201); un registro y una reprogramación (o el
    registro 201 y la reprogramación `CLASE_PARTICULAR_NO_REPROGRAMABLE`, o la reprogramación primero y el registro con
    la ventana nueva); un registro y el marcado normal del mismo alumno el mismo día; un registro y la tarea de faltas.
    Sin `40P01` ni 500. _(crítico)_
34. **Auditoría de la sesión.** Cada registro escribe `ASISTENCIA_PARTICULAR_REGISTRADA` (entidad `clase_particular`,
    `datosDespues: { asistenciaId, fecha, horaLlegada, estadoLlegada, registroPosterior }` y, si es posterior, el
    `motivo` en la columna `motivo` de la auditoría, como la reprogramación; DT-51), con la IP, sin DNI. Un reintento (200) o un rechazo no audita. _(crítico)_ (RN-22, D-16)
35. **Por registrar.** `GET /api/clases-particulares/por-registrar` (`REGISTRAR_ASISTENCIA`) responde
    `{ clasesParticulares, hayMas }` con las `PAGADA` con `fecha` de hoy (en Lima) o anterior, ordenadas por fecha, hora e
    id, como mucho 200 (`TOPE_DE_CLASES_POR_REGISTRAR`). No mira la ventana: una de hoy que todavía no empieza también
    aparece, y registrarla responde `CLASE_NO_INICIADA`. No bloquea, no escribe ni audita. _(prueba obligatoria)_ (4.4,
    DT-52)
36. **El entrenador ve sus clases particulares.** `GET /api/mi-horario/clases-particulares`, con
    `@Permiso('VER_FICHA_ALUMNO')` y el alcance `SUS_ALUMNOS` (`exigirAlcanceDelEntrenador`, como `GET /api/mi-horario`;
    `ADMIN` y `SECRETARIA`, 403), responde `{ hoy, clasesParticulares }`: las suyas `AUTORIZADA`, `PAGADA` o `REALIZADA`
    con `fecha ≥ hoy` (`hoy`, la fecha de Lima; se compara por fecha, así que una de hoy que ya terminó sigue en la
    lista), ordenadas por fecha, hora e id, cada una con `id`, `fecha`, `horaInicio`, `horaFin`, `estado` y
    `alumno: { nombres, apellidos, edad, nivel, avisoMedico }` (el booleano de la 012, DR-10). Sin precio, pago, DNI, ficha ni contacto. El
    entrenador sale de la sesión: `?entrenadorId=` se ignora y las de otro entrenador nunca aparecen. «Sus alumnos»
    (`leerAlumnoDelEntrenador`) no cambia: la ficha de una persona que solo tiene particulares con él responde 404, como
    hoy. `Cache-Control: no-store`. _(crítico)_ (RN-18, RN-21, DR-10)

### F. Contratos, web, semilla y documentación

37. **Contratos.** `packages/contratos/src/clases-particulares.ts` (reexportado en el índice): `ESTADOS_CLASE_PARTICULAR`,
    `precioClaseParticularSchema`, `horarioClaseParticularSchema` (hora y duración permitidas), `crearClaseParticularSchema`,
    `actualizarClaseParticularSchema`, `reprogramarClaseParticularSchema`, `cancelarClaseParticularSchema`,
    `claseParticularSchema` (`id`, `alumno { id, nombres, apellidos, estado }`, `entrenador { id, nombres, apellidos }`,
    `fecha`, `horaInicio`, `horaFin`, `duracionMinutos`, `precio`, `estado`, `ultimoPago` —`{ id, estado, metodo, monto,
    numeroTicket, motivoRechazo }` o `null`—, `creadaEn`, `autorizadaEn`, `cancelacion` —`{ en, motivo }` o `null`—),
    `respuestaClasesParticularesSchema`, `personaParaClaseSchema` y su respuesta; en `pagos.ts`, `claseParticular?` en
    `pagoPendienteSchema` y en `ticketSchema`, y `plan` y `mes` opcionales en `ticketSchema`, con un `superRefine`: con
    `CLASE_PARTICULAR`, `claseParticular` y sin `plan` ni `mes`; con otro concepto, al revés. **[016b]**
    `registrarAsistenciaParticularSchema`, `respuestaAsistenciaParticularSchema`, `respuestaClasesPorRegistrarSchema`
    (con `TOPE_DE_CLASES_POR_REGISTRAR`) y `misClasesParticularesSchema`, también en `clases-particulares.ts`. Todos
    estrictos. _(prueba obligatoria)_
38. **Web del administrador.** `/panel/clases-particulares` dentro de `RequierePermiso` con `COBRAR_CLASE_PARTICULAR`, con
    la opción «Clases particulares» en el inicio del panel. Cada pestaña depende de su permiso (DT-38, DT-56): «Todas» y
    «Nueva clase», de `AUTORIZAR_CLASES_PARTICULARES`; «Por cobrar», de `COBRAR_CLASE_PARTICULAR`; **[016b]** «Por
    registrar», de `REGISTRAR_ASISTENCIA` (criterio 40). Con una sola pestaña no hay barra de pestañas. El administrador
    ve «Todas» (lista con filtros de fechas y estado), «Nueva clase» (búsqueda de la persona por DNI o nombre,
    entrenador, fecha, hora, duración y precio, con «Guardar» y «Guardar y autorizar»), «Por cobrar» (criterio 39) y
    «Por registrar», y en cada fila de «Todas», «Editar» (creada), «Autorizar», «Reprogramar» y «Cancelar» (con su
    motivo), según el estado. La secretaria ve «Por cobrar» y «Por registrar» (A5). Los errores de la API se muestran en
    su campo; `ENTRENADOR_OCUPADO` muestra el choque. La web no calcula ni decide nada: la API decide. _(prueba
    obligatoria, componentes)_
39. **Web de recepción.** En `/panel/clases-particulares`, la pestaña «Por cobrar» (de la secretaria y del
    administrador) lista las autorizadas con su fecha, hora, entrenador, persona y precio, y «Cobrar» abre un diálogo con
    «Efectivo» (muestra el total y envía `montoMostrado`) o «Yape o transferencia» (foto, número de operación y fecha,
    como la renovación). Una en verificación muestra «Pago en verificación» y no se cobra; una con el último pago
    rechazado muestra su motivo. Después del cobro, el enlace al ticket. La bandeja de pagos muestra «Clase particular ·
    fecha y hora» en esos pagos, y el ticket imprime sus líneas (criterio 27). _(prueba obligatoria, componentes)_
40. **[016b] Web de la sesión y del entrenador.** La pestaña «Por registrar» (`REGISTRAR_ASISTENCIA`) con «Registrar
    asistencia»: durante la clase, un clic; después, pide la hora de llegada y el motivo. Una de hoy que todavía no
    empieza se lista con «Todavía no empieza: empieza a las HH:MM» (DT-57). El modo del diálogo lo sugiere el reloj del
    navegador en Lima, solo para mostrar; manda la respuesta de la API (con `MOTIVO_OBLIGATORIO` pide la hora y el motivo;
    DT-55). En `/panel/mi-horario`, la sección «Mis clases particulares» (solo lectura, con el aviso médico como en la
    lista de la clase; DT-58). _(prueba obligatoria, componentes)_
41. **Semilla.** En `delfines`, sin auditoría y sin pisar lo editado: una clase particular `AUTORIZADA` (una alumna de
    ejemplo, el entrenador de ejemplo, 15/01/2027 a las 10:00, 60 minutos, S/ 50) y una `CREADA` (un cliente de ejemplo,
    16/01/2027 a las 11:00, 45 minutos, S/ 40). `tiburones` queda sin clases particulares. Prueba no protegida de la
    semilla. _(prueba obligatoria)_
42. **E2E.** `e2e/pruebas/clases-particulares.spec.ts`: el administrador crea y autoriza una clase; la secretaria abre
    la caja, la ve en «Por cobrar», la cobra en efectivo y el ticket muestra «Clase particular»; la clase ya no aparece en
    «Por cobrar» y la caja muestra el ingreso. **[016b]** la secretaria registra la asistencia de una clase pagada ya
    terminada, con motivo. Las pestañas que ve cada rol son las del criterio 38 (A5). Siembra por SQL, sin depender de
    la semilla ni de la hora: el entrenador ve como «Realizada» una clase de mañana sembrada ya `REALIZADA` (A6). _(prueba obligatoria)_
43. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 016» y la regla de las clases particulares
    en «Reglas para las historias siguientes»), la guía de Windows («Probar las clases particulares»), `README.md` y la
    nota de la 016 en `specs/backlog.md`. _(revisor)_

## Casos límite

- **La fecha de una autorizada ya pasó sin cobrarse:** sigue en «Por cobrar» (DR-8); el administrador la reprograma o la
  cancela.
- **Comprobante en verificación y la clase se reprograma:** se puede; la aprobación la deja `PAGADA` con el horario nuevo.
- **Comprobante rechazado:** la clase vuelve a «Por cobrar» con el motivo; se cobra otra vez, en efectivo o con otro
  comprobante.
- **Cancelar con un Yape en verificación:** 409 `PAGO_EN_VERIFICACION`; primero se rechaza en la bandeja.
- **La persona no vino a una clase pagada:** sigue `PAGADA`; el administrador la reprograma (DR-7). No hay devoluciones en
  el sistema.
- **El entrenador se desactiva con clases autorizadas:** no cambian; el cobro sigue; al reprogramar hay que elegir uno
  activo (`ENTRENADOR_NO_VALIDO`).
- **Un cliente con una clase pagada llena después el formulario:** se inscribe como cualquier cliente (criterio 21 b de
  005); al pagar su mensualidad recién pasa a alumno (DR-2).
- **La misma clave de idempotencia en un cobro de particular y en uno de solicitud o renovación:** el segundo responde
  `CLAVE_YA_USADA` (`pagos_academia_id_clave_idempotencia_key`).
- **Un número de operación ya usado en una solicitud:** `NUMERO_OPERACION_YA_USADO` también en la particular.
- **Clase de 19:00 a 20:00:** se puede programar (`hora_fin` 20:00); de 19:15 a 20:15, no. Su ventana de asistencia es la
  del criterio 31, aunque en UTC ya sea el día siguiente.
- **Alumno con su clase grupal a la misma hora que la particular:** no se valida (DR-5); el administrador lo ve al programar.
- **Clase grupal creada después a la hora de una particular del mismo entrenador:** la 004 no la rechaza (riesgo aceptado).
- **Dos clases particulares de la misma persona el mismo día:** se pueden; cada una tiene su asistencia (RN-16).
- **[016b] La persona se dio de baja (`INACTIVO`) con una clase ya pagada:** la asistencia se registra igual; la clase
  está pagada y la sesión ocurrió (DR-13). Crear una clase nueva para ella sigue respondiendo `PERSONA_NO_VALIDA` (DR-1).
- **[016b] Una pagada de hoy que todavía no empieza:** aparece en «Por registrar» con su hora de inicio; registrarla
  antes de la hora responde `CLASE_NO_INICIADA` (criterio 35).
- **[016b] Una pagada que nadie registró a tiempo:** sigue en «Por registrar» sin límite de días; se registra después
  con la hora de llegada y el motivo (criterio 31).

## Reglas de negocio aplicables

- **RN-13:** solo se cobra lo que el administrador generó y autorizó antes (criterios 2, 3, 17 y 20).
- **HU-23 y HU-24:** persona, entrenador, fecha y hora, duración y precio; los cinco estados; recepción solo ve las
  autorizadas y cobra con el mismo flujo (efectivo o verificación).
- **D-03:** el precio incluye IGV; el total es el precio, entero.
- **RN-04, RN-17 y D-04:** efectivo al instante; Yape o transferencia con comprobante y verificación; ingreso en la caja
  abierta al verificar; sin caja no se cobra.
- **D-07, RN-16, D-11 y D-16 [016b]:** asistencia de tipo `PARTICULAR`, fuera de «una por día», puntual o tarde con la
  tolerancia, durante la clase o después con motivo.
- **RN-22 y RNF-06:** auditoría de la gestión, los pagos y la caja.

## Contrato

**Esquemas:** criterio 37. Los montos van como texto. Todas las rutas son de academia y piden sesión.

| Método y ruta | Permiso | Respuesta | Entrega |
| --- | --- | --- | --- |
| `POST /api/clases-particulares/personas` | `AUTORIZAR_CLASES_PARTICULARES` | 200 `{ personas, hayMas }` | 016a |
| `GET /api/clases-particulares` | `AUTORIZAR_CLASES_PARTICULARES` | 200 lista | 016a |
| `POST /api/clases-particulares` | `AUTORIZAR_CLASES_PARTICULARES` | 201 o 200 `{ claseParticular }` | 016a |
| `PATCH /api/clases-particulares/{id}` | `AUTORIZAR_CLASES_PARTICULARES` | 200 `{ claseParticular }` | 016a |
| `POST /api/clases-particulares/{id}/autorizacion` | `AUTORIZAR_CLASES_PARTICULARES` | 200 `{ claseParticular }` | 016a |
| `POST /api/clases-particulares/{id}/reprogramacion` | `AUTORIZAR_CLASES_PARTICULARES` | 200 `{ claseParticular }` | 016a |
| `POST /api/clases-particulares/{id}/cancelacion` | `AUTORIZAR_CLASES_PARTICULARES` | 200 `{ claseParticular }` | 016a |
| `GET /api/clases-particulares/por-cobrar` | `COBRAR_CLASE_PARTICULAR` | 200 lista | 016a |
| `POST /api/clases-particulares/{id}/pago-efectivo` | `COBRAR_CLASE_PARTICULAR` | 201 o 200 `{ pago, claseParticular }` | 016a |
| `PUT /api/clases-particulares/{id}/comprobante` | `COBRAR_CLASE_PARTICULAR` | 201 o 200 `{ pago, claseParticular }` | 016a |
| `GET /api/pagos/pendientes` (cambia) | `VERIFICAR_PAGOS` | 200, con `claseParticular?` | 016a |
| `POST /api/pagos/{id}/aprobacion` y `/rechazo` (cambian) | `VERIFICAR_PAGOS` | 200 `{ pago }` | 016a |
| `GET /api/pagos/{id}/ticket` (cambia) | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200, con `claseParticular?` | 016a |
| `GET /api/clases-particulares/por-registrar` | `REGISTRAR_ASISTENCIA` | 200 lista | 016b |
| `POST /api/clases-particulares/{id}/asistencia` | `REGISTRAR_ASISTENCIA` | 201 o 200 | 016b |
| `GET /api/mi-horario/clases-particulares` | `VER_FICHA_ALUMNO` (`SUS_ALUMNOS`) | 200 | 016b |

**Errores nuevos (409):** `PERSONA_NO_VALIDA`, `HORARIO_NO_PERMITIDO` (`detalles.motivo`), `CLASE_PARTICULAR_NO_EDITABLE`,
`CLASE_PARTICULAR_NO_AUTORIZABLE`, `CLASE_PARTICULAR_NO_REPROGRAMABLE`, `CLASE_PARTICULAR_NO_CANCELABLE`,
`CLASE_PARTICULAR_NO_COBRABLE`, `CLASE_PARTICULAR_YA_PAGADA` y, en la 016b, `CLASE_PARTICULAR_NO_PAGADA`,
`CLASE_PARTICULAR_NO_REGISTRABLE`, `CLASE_NO_INICIADA` y `MOTIVO_OBLIGATORIO` (todos con `detalles.estado` cuando
dependen del estado). Se reutilizan `SOLICITUD_INVALIDA`, `NO_ENCONTRADO`, `CLAVE_YA_USADA`, `ENTRENADOR_NO_VALIDO`,
`ENTRENADOR_OCUPADO`, `PAGO_EN_VERIFICACION`, `MONTO_CAMBIO`, `MONTO_DISTINTO`, `FECHA_OPERACION_NO_VALIDA`,
`NUMERO_OPERACION_YA_USADO`, `SIN_CAJA_ABIERTA`, `CAJA_DE_OTRO_DIA`, `PAGO_YA_RECHAZADO`, `ASISTENCIA_YA_REGISTRADA` y
`HORA_FUERA_DE_LA_CLASE`.

**Auditoría:** `CLASE_PARTICULAR_CREADA`, `_ACTUALIZADA`, `_AUTORIZADA`, `_REPROGRAMADA` y `_CANCELADA` y, en la 016b,
`ASISTENCIA_PARTICULAR_REGISTRADA` (entidad `clase_particular`); `PAGO_REGISTRADO`, `PAGO_COMPROBANTE_REGISTRADO`,
`PAGO_APROBADO`, `PAGO_RECHAZADO` y `CAJA_INGRESO_REGISTRADO` como hoy. **Permisos:** sin filas nuevas. **Correos:**
ninguno (DR-8). **Límites públicos:** sin reglas nuevas.

## Cambios al modelo de datos

- **[016a] Migración `20261201120000_clases_particulares`** (criterios 1 a 3): tipo `estado_clase_particular`; tabla
  `clases_particulares` con sus `CHECK`, índices, RLS, privilegios y el trigger de transiciones; en `pagos`,
  `matricula_id` nula, `clase_particular_id` con su llave compuesta, los dos `CHECK`, el índice único parcial
  `pagos_un_abierto_por_clase_particular`, el índice parcial `pagos_academia_id_clase_particular_id_idx` y los
  triggers `pagos_clase_particular_cobrable` y `clases_particulares_pago_coherente`. Sin migración de datos: los pagos
  existentes son todos de matrícula.
- **[016b] Migración `20261203120000_asistencia_particular`** (criterio 29): en `asistencias`, `matricula_id` y
  `clase_id` nulas, `clase_particular_id` con su llave, el `CHECK`, el único parcial y el trigger diferido.
- **[016b] Migración `20261204120000_triggers_clase_particular_sin_contexto`** (F-1 de la ronda 1 de la 016b, DT-59):
  vuelve a crear las funciones de `clases_particulares_pago_coherente` (criterio 3) y
  `clases_particulares_asistencia_coherente` (criterio 29). Las dos leen la clase bajo la RLS de la transacción; si al
  confirmar no la ven (el `app.academia_id` se cambió o se vació antes del `COMMIT`), rechazan con 23514 y el nombre de
  su restricción, en lugar de aceptar. Los conteos de pagos y asistencias corren con la academia de la fila. No cambian
  tablas, mensajes, firma, `SECURITY INVOKER`, `search_path` ni privilegios. Prueba como app: cambiar el contexto
  antes del `COMMIT` con una clase incoherente responde 23514.

## Fuera de alcance

- **Dar de alta a una persona nueva solo para una clase particular** (datos, ficha médica, apoderado y consentimientos):
  hoy se registra con el formulario de inscripción (DR-1).
- **Códigos de descuento y ajuste del monto** en clases particulares (DR-7 de 015, DR-3).
- **Devoluciones** de una clase pagada que no se dio, y cancelar una pagada (DR-7).
- **Paquetes de varias clases particulares, clases recurrentes o con varias personas.**
- **Pago desde un enlace** sin pasar por recepción, y correos de aviso (DR-8).
- **La clase particular en el panel del alumno y del apoderado** y el reporte R10 exportable (DR-11; Fase 3).
- **Ver la ficha médica completa o evaluar** a una persona solo por darle particulares (DR-10).
- **Marcar la asistencia de la particular con el QR** (DR-9).

## Impacto en especificaciones anteriores

- **007:** `pagos.matricula_id` pasa a ser nula y suma `clase_particular_id` (criterio 3). `confirmarPagoEnTransaccion`
  admite una clase particular en lugar de la matrícula y, en ese caso, no crea la cuenta ni toca matrículas o solicitudes
  (criterio 23, DT-5). `leerDatosDelPago` y `bloquearFilasDelPago` aceptan el pago de una clase (criterio 26). La bandeja
  y el ticket suman `claseParticular?`, y el ticket deja `plan` y `mes` opcionales (DT-8, DT-9). Sin clases
  particulares, nada cambia (criterio 28).
- **006:** sin cambios: el concepto `CLASE_PARTICULAR` ya existe en la caja, el PDF y la web.
- **009 [016b]:** `asistencias.matricula_id` y `clase_id` pasan a ser nulas para las filas con `clase_particular_id`
  (criterio 29). El marcado, el registro posterior, la tarea de faltas y la consulta del mes no cambian: ya excluyen
  `PARTICULAR` o unen con `clases`. Dos ajustes internos: la fila leída por el marcado admite `matricula_id` y
  `clase_id` nulas, y el marcado con la clave de una asistencia particular responde 409 `CLAVE_YA_USADA` (DT-46, DT-47).
- **012 [016b]:** ruta nueva bajo `/mi-horario`; `GET /api/mi-horario` y «sus alumnos» no cambian.
- **015:** confirma DR-7 de 015 (sin códigos en particulares).
- **A1 (cambio a pruebas protegidas, requiere aprobación).** Las listas exactas suman la tabla `clases_particulares`, el
  tipo `estado_clase_particular` y sus privilegios, sin quitar nada y con la nota en la cabecera, como A1 de 015:
  `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`,
  `backend/test/utilidades/sembradores.ts` (sembrador de `public.clases_particulares`) y
  `scripts/test/integracion/migraciones.test.mjs`.
- **A2 (cambio a pruebas protegidas, requiere aprobación).** `backend/test/integracion/pagos/tablas.test.ts` (007):
  `matricula_id` pasa de obligatoria a nula, y la lista exacta de llaves foráneas de `pagos` suma
  `academia_id,clase_particular_id,alumno_id->clases_particulares(academia_id,id,alumno_id)`. Motivo: 9.1 de los
  requerimientos (`PAGO.matricula_id / clase_particular_id`); la caja solo acepta ingresos con un `pago_id` de `pagos`.
- **A3 (cambio a pruebas protegidas, requiere aprobación; 016b).** `backend/test/integracion/asistencia/tabla-modelo.test.ts`
  (009): `matricula_id` y `clase_id` pasan a nulas, y la lista exacta de llaves de `asistencias` suma
  `academia_id,clase_particular_id,alumno_id->clases_particulares(academia_id,id,alumno_id)`. Motivo: D-07 (asistencia
  `PARTICULAR`) y 4.4 («se registra la asistencia de esa sesión»); una particular no tiene matrícula ni clase grupal.
- **A4 (cambio a pruebas protegidas, aprobado por Bryan el 03/12/2026; 016b).** La siembra de clases `REALIZADA` en las
  pruebas protegidas de la 016a lleva su asistencia, porque el trigger del criterio 29 ya no deja una `REALIZADA` sin
  ella: `backend/test/utilidades/escenario-clases-particulares.ts`,
  `backend/test/integracion/clases-particulares/modelo-pagos.test.ts` y `modelo-transiciones.test.ts`, con la nota en
  la cabecera.
- **A5 (cambio a pruebas protegidas, aprobado por Bryan el 04/12/2026; 016b).** La E2E de la 016a
  (`e2e/pruebas/clases-particulares.spec.ts`) espera que el administrador vea «Todas», «Nueva clase», «Por cobrar» y
  «Por registrar», y la secretaria, «Por cobrar» y «Por registrar» (criterio 38, DT-56). Motivo: la pestaña «Por
  registrar» de la 016b depende de `REGISTRAR_ASISTENCIA`, que tienen los dos roles (2.1).
- **A6 (cambio a pruebas protegidas, aprobado por Bryan el 04/12/2026; 016b).** La E2E del registro posterior
  (`e2e/pruebas/clases-particulares.spec.ts` y `e2e/utilidades/sembrar-clases-particulares.ts`) ya no depende de la
  hora: la secretaria registra una clase de ayer y el paso del entrenador usa una clase de mañana sembrada ya
  `REALIZADA`, en lugar de una de hoy que solo existía después de las 08:31 de Lima (sugerencia de la revisión).
- El test-writer comprueba antes si otra prueba protegida fija `PREFIJOS_SIN_HEAD`, las claves de `pagoPendienteSchema`
  o `ticketSchema`, la obligatoriedad de `plan` y `mes` del ticket, la lista de acciones de auditoría o la idea de que
  «un `CLIENTE` no tiene pagos confirmados». Si alguna lo fija, para y avisa: sería otro cambio A que aprueba Bryan.

## Riesgos aceptados

- **Clase grupal sobre una particular:** crear o editar una clase grupal (004) no mira las particulares del entrenador;
  el choque solo se revisa al programar la particular (DR-5).
- **Devoluciones fuera del sistema:** una clase pagada que no se da se reprograma; si se devuelve el dinero, no queda en
  la caja (DR-7).
- **Datos de un cliente con una particular pagada:** el reenvío del formulario con su DNI puede reemplazar sus datos
  (criterio 21 b y DR-14 de 005); el DNI físico se revisa en recepción.
- **Una falta cubierta con una asistencia `PARTICULAR`** solo es posible escribiendo SQL a mano; la API nunca lo hace
  (016b, DT-14).
- **Comprobantes falsos:** la verificación es humana, como en la 007b.
- **«Ahora» de la transacción:** como en la 010, una petición que espera bloqueos en el borde del inicio decide con el
  instante leído después de bloquear.

## Decisiones

Técnicas, propuestas por el especificador para el orquestador; el detalle y la alternativa descartada de cada una están
en `plan.md`: DT-1 (estado guardado con trigger de transiciones), DT-2 (`pagos` con `matricula_id` nula y la columna de
la clase), DT-3 (`CHECK` del concepto en un solo sentido), DT-4 (el total es el precio, sin `totalACobrar`), DT-5
(`confirmarPagoEnTransaccion` con la clase), DT-6 (sin cuenta para el cliente), DT-7 (comprobante en recepción con
`X-Pago-Datos`), DT-8 (clave opcional en la bandeja y `mesTerminado` falso), DT-9 (`plan` y `mes` opcionales en el
ticket), DT-10 (choque serializado con la fila del entrenador), DT-11 (búsqueda propia), DT-12 (rutas), DT-13 (módulo
`clases-particulares`), DT-14 (la asistencia en `asistencias` con columnas nulas), DT-15 (códigos de error), DT-16
(acciones de auditoría), DT-17 (rangos de fechas), DT-18 (orden de bloqueos), DT-19 (ruta del entrenador bajo
`/mi-horario`) y DT-20 (E2E). De la implementación de la 016a, DT-21 a DT-42; y del orquestador, después de la ronda 1,
DT-43 (extremos del rango de la lista), DT-44 (lectura del entrenador antes del actor en `editar` y `autorizar`) y
DT-45 (`parametroCrudo` común). De la implementación de la 016b, DT-46 a DT-58, y del orquestador, después de su ronda 1,
DT-59 (triggers diferidos que no ven la fila rechazan). Todas en `plan.md`. De Bryan, además de DR-1 a DR-12, DR-13
(abajo).

## Preguntas abiertas

Para Bryan, en una sola tanda. Cada una con la propuesta del especificador, que es el valor provisional.

- **DR-1. ¿A quién se le puede dar una clase particular?** HU-23 dice «alumno o cliente». **Propuesta:** a una persona
  ya registrada en la academia: un alumno (al día o vencido) o un cliente que llenó el formulario de inscripción, que ya
  tiene su ficha médica, su apoderado si es menor y sus consentimientos. Se busca por DNI o nombre. Una persona nueva
  primero se registra con el formulario. No a una persona dada de baja (`INACTIVO`). **Alternativa:** dar de alta a la
  persona en la misma pantalla de la clase particular (datos, ficha médica, apoderado y consentimientos); haría crecer la
  historia en una tercera entrega.
- **DR-2. ¿Pagar una clase particular convierte al cliente en alumno?** RN-01 dice que una persona es cliente hasta que
  su primer pago se confirma. **Propuesta:** no; quien solo paga clases particulares sigue como cliente, sin cuenta ni
  carnet. El carnet y el QR sirven para la asistencia de las clases del plan, y sin mensualidad saldrían «vencidos». Pasa
  a alumno cuando paga su primera mensualidad. Recibe su ticket igual. **Alternativa:** aplicar RN-01 al pie de la
  letra: con el primer pago de una particular se crea su cuenta (DNI y contraseña inicial) y su carnet.
- **DR-3. ¿Cómo es el precio?** **Propuesta:** soles enteros, de S/ 1 a S/ 99 999 (como el ajuste del monto de la 007),
  con IGV incluido (D-03). Lo pone el administrador en cada clase; no hay códigos de descuento (DR-7 de 015) ni ajuste
  aparte. **Alternativa:** permitir céntimos y cobrar redondeando hacia arriba al sol entero (S/ 45.50 se cobraría S/ 46).
- **DR-4. ¿A qué horas y cuánto pueden durar?** **Propuesta:** dentro del horario de atención (RN-09): empiezan desde
  las 08:00 y terminan a más tardar a las 20:00; la hora de inicio va en pasos de 15 minutos (08:00, 08:15…) y la
  duración, de 30 a 120 minutos en pasos de 15, por omisión 60. Solo se programan para el futuro, hasta un año adelante.
  **Alternativa:** solo en bloques de 1 hora en punto, como las clases grupales.
- **DR-5. ¿Qué pasa si el entrenador ya tiene clase a esa hora?** **Propuesta:** no se puede programar una particular a
  un entrenador que a esa hora tiene otra particular o una clase grupal activa de ese día de la semana. No se revisa el
  horario de la persona. Lo inverso (crear después una clase grupal sobre una particular) no se bloquea en esta historia.
  **Alternativa:** solo avisar del choque, sin impedirlo.
- **DR-6. ¿Crear y autorizar son siempre dos pasos?** Los documentos separan «Creada» y «Autorizada», y las dos las hace
  el administrador. **Propuesta:** el formulario ofrece «Guardar» (queda creada, para revisarla después) y «Guardar y
  autorizar» (queda autorizada de una vez); la auditoría registra los dos pasos. **Alternativa:** siempre dos pasos
  separados.
- **DR-7. ¿Qué se puede cambiar y qué pasa si la clase no se da?** **Propuesta:** creada, se edita todo y se puede
  cancelar. Autorizada, ya no cambian la persona ni el precio (lo autorizado es lo que se cobra); se puede reprogramar
  (fecha, hora, duración y entrenador) con un motivo, y cancelar con un motivo si no tiene un pago en verificación.
  Pagada, solo se reprograma: no se cancela ni se devuelve el dinero en el sistema. Si la persona no vino, se reprograma.
  **Alternativa:** permitir cancelar una pagada registrando la devolución como un egreso de la caja (cambia reglas de la
  caja: hoy solo hay egresos menores).
- **DR-8. ¿Cómo se paga con Yape o transferencia, y hasta cuándo se cobra?** **Propuesta:** como la renovación de la
  mensualidad: en recepción, la secretaria sube la foto del comprobante con el número de operación y la fecha; el pago
  queda «en verificación» en la bandeja de pagos y se aprueba o rechaza ahí; al aprobarlo entra a la caja abierta (D-04).
  Si se rechaza, la clase vuelve a «Por cobrar». Sin correos (la persona está en recepción y se lleva su ticket). Se
  puede cobrar mientras esté autorizada, aunque la fecha ya haya pasado (por ejemplo, si paga al terminar).
  **Alternativa:** además, un enlace para que la persona suba su comprobante desde su celular, con correos de aprobado y
  rechazado.
- **DR-9. ¿Cómo se registra que la clase se dio?** (016b) **Propuesta:** recepción o el administrador marca «Registrar
  asistencia» en una clase pagada, desde la hora de inicio: durante la clase, con un clic (puntual o tarde con la
  tolerancia de D-11); después, con la hora de llegada y un motivo (como D-16), sin límite de días. Queda como asistencia
  de tipo «particular» (D-07): no descuenta clases del plan ni cuenta para «una asistencia por día» (RN-16), no usa el QR
  y no exige mensualidad al día. No hay «no asistió»: si no vino, se reprograma. **Alternativa:** marcarla también con
  el QR del carnet (solo sirve a los alumnos, no a los clientes, y toca el marcado de la 009).
- **DR-10. ¿Qué ve el entrenador?** (016b) **Propuesta:** en su panel, «Mis clases particulares»: las suyas autorizadas,
  pagadas o realizadas desde hoy, con fecha, hora y el nombre, la edad, el nivel y el aviso médico (sí o no) de la
  persona, como en la lista de sus clases (012). Sin precio ni pagos. No puede abrir la ficha completa, evaluar ni subir
  fotos de alguien solo por darle particulares. **Alternativas:** (a) no ver nada en el sistema (el administrador le
  avisa); (b) además abrir la ficha médica completa de esa persona (dato sensible, RN-21).
- **DR-11. ¿Quién más ve las clases particulares?** **Propuesta:** el administrador ve todas con filtros; la secretaria
  ve solo «Por cobrar» (las autorizadas, HU-24) y, en la 016b, «Por registrar» (las pagadas). El alumno y el apoderado
  no las ven en su panel en esta historia, y el reporte R10 exportable llega con los reportes (Fase 3). **Alternativa:**
  mostrar al alumno sus clases particulares en su panel (cambia la 011).
- **DR-12. ¿Una o dos entregas?** **Propuesta:** dos, desde esta carpeta: 016a (generar, autorizar y cobrar; lo que
  cuesta dinero) y 016b (asistencia de la sesión y panel del entrenador; necesita A3). **Alternativa:** una sola entrega.
- **DR-13. ¿Se registra la sesión de una persona dada de baja?** (016b; observación de la ronda 1 de la 016b.)
  **Decidida por Bryan el 04/12/2026:** sí. Una clase particular `PAGADA` se registra aunque la persona esté
  `INACTIVO`: la clase ya está pagada y la sesión ocurrió (criterio 30). DR-1 sigue valiendo para crear y editar.
  **Alternativa descartada:** rechazar el registro con `PERSONA_NO_VALIDA`, lo que dejaría la clase pagada sin poder
  pasar a `REALIZADA`.

## Reglas para las historias siguientes

- **Pagos sin matrícula:** un pago es de una matrícula o de una clase particular, nunca de las dos (criterio 3). Toda
  lectura nueva de `pagos` decide si los incluye; las que unen con `matriculas` ya los dejan fuera.
- **Orden de bloqueos:** `clases_particulares` va después de `matriculas` y antes de `pagos` (criterio 26).
- **Asistencias sin clase grupal [016b]:** `clase_id` y `matricula_id` pueden ser nulas solo en las `PARTICULAR`; la 018
  y la 020 escriben sus asistencias con clase y matrícula (criterio 29).
- **Triggers diferidos bajo RLS (DT-59):** un trigger de restricción diferido que lee una fila bajo la RLS de la
  transacción rechaza (23514, con el nombre de su restricción) si al confirmar no la ve, en vez de aceptarla: corre con
  el `app.academia_id` vigente en el `COMMIT`, que el rol de la app puede haber cambiado. Toda historia que agregue uno
  lo prueba cambiando el contexto antes del `COMMIT`.
- **019 (pagos a entrenadores):** las clases particulares que dio un entrenador sirven de referencia, pero el sistema no
  calcula sueldos (D-02); la 019 no lee precios de particulares para proponer montos.
- **Fase 3 (reportes):** el R10 lee `clases_particulares` con sus pagos y su asistencia.
