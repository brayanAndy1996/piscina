# Lista de historias

Orden de desarrollo aprobado por el responsable (D-30). El MVP incluye las Fases 1 y 2 (D-13). Cada historia se
especifica en `specs/NNN-nombre/` antes de programarla; las notas de esta lista son el punto de partida del
especificador, no la especificación.

Estados: ⬜ pendiente · 🟨 en curso · ✅ unida a `main`.

## Fase 1: operación básica

| N.º | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 000 | Esqueleto | No | ✅ |
| 001 | Academias y aislamiento | Sí | ✅ |
| 002 | Autenticación y roles por academia | Sí | ✅ |
| 003 | Configuración de la academia | En parte | ✅ |
| 004 | Planes y clases con aforo | En parte | ✅ |
| 005a | Inscripción pública, reserva y seguimiento de la solicitud | Sí | ✅ |
| 005b | Foto de la inscripción y panel de solicitudes | Sí | ✅ |
| 006a | Caja del día: apertura, egresos, cierre y reapertura | Sí | ✅ |
| 006b | Historial y PDF del cierre de caja | Sí | ✅ |
| 007a | Cobro en recepción y cuenta del alumno | Sí | ✅ |
| 007b | Yape y transferencia: comprobante y bandeja de verificación | Sí | ✅ |
| 008a | Carnet digital y QR | En parte | ✅ |
| 008b | Foto desde el panel y cámara | En parte | ✅ |
| 009 | Asistencia y faltas | Sí | ✅ |
| 010 | Mensualidades y renovación | En parte | ✅ |
| 011 | Panel del alumno y apoderado: asistencia y nivel | Sí | ✅ |

### Notas

- **000 · Esqueleto.** Monorepo con npm workspaces (`backend/`, `frontend/`, `packages/contratos/`, `e2e/`,
  `scripts/`) según [`docs/arquitectura.md`](../docs/arquitectura.md). NestJS y React que arrancan, Prisma conectado
  a PostgreSQL, Vitest, ESLint, Prettier, `husky` con `lint-staged`. `docker-compose.yml` con PostgreSQL,
  `.env.example`, `.gitattributes`, `.nvmrc` (Node 22). `.claude/hooks/preparar-sesion.mjs` para la nube (D-26).
  GitHub Actions en Linux con PostgreSQL real y en Windows. Script `scripts/verificar-pruebas-protegidas.mjs` en la
  integración continua: falla si un commit que no es de pruebas protegidas modifica un archivo marcado como tal.
  Guía para levantar el sistema en Windows (`docs/guia-local-windows.md`). Sin tablas de negocio (D-17).
- **001 · Academias y aislamiento.** Tabla de academias con nombre corto (D-27), `academia_id` y RLS, cliente de
  Prisma que fija la academia en cada transacción, Superadmin que crea, suspende y reactiva academias
  (D-23, D-29). Tablas transversales: auditoría y configuración por academia. El primer administrador de cada academia
  no es de 001: lo crea 002 (DR-1).
- **002 · Autenticación y roles.** Inicio de sesión por academia (`/a/{academia}/ingresar`), roles Admin,
  Secretaria, Entrenador y Alumno, DNI único por academia (D-28), contraseña inicial igual al DNI con cambio
  obligatorio, bloqueo por intentos, restablecimiento por la secretaria, matriz de permisos (RN-02, RN-03, HU-05,
  RNF-03, RNF-04). Incluye el primer administrador de cada academia, con sus usuarios y su inicio de sesión (DR-1; la
  001 no lo crea).
  - Estado: ✅ unida a `main` (17/11/2026), con la revisión (T18) y la suite completa, con lint y tipos (T19), hechas.
  - Hosting (D-21), cuando se elija: volver a medir los tiempos del criterio 53 en el hosting real y en Docker Desktop en
    Windows, con 300 rondas pareadas entre un DNI con cuenta y uno sin cuenta, y los umbrales del criterio (diferencia de
    medianas menor que 2 ms; como mucho el 25 % de las muestras sobre el percentil 90). Si no se cumplen, decide el
    orquestador entre igualar la escritura y aceptarlo (T17.19; riesgo "Commit con escritura frente a commit vacío").
  - Hosting (D-21), revisión de DT-1: hoy no hay `trust proxy`, así que detrás de un proxy `req.ip` sería el del proxy y
    el límite de 10 por minuto contaría a todos juntos. El contador del límite por IP vive en la memoria de cada instancia
    (PO-6): con varias instancias, el límite efectivo es 10 por instancia. Y las IPv6 se agrupan por `/64` (hoy cuentan
    por dirección exacta).
  - Hosting (D-21), aviso de la 005 (DT-9 de 005): configurar `trust proxy` con el hosting **antes de publicar el
    formulario de inscripción**. Sin eso, detrás del proxy todas las peticiones llegan con la misma IP, y los límites
    por IP de la inscripción pública (criterio 33 de 005: lecturas, cotización, envío, consulta y foto) y el de 5
    solicitudes sin pagar por conexión (criterio 25 de 005) bloquearían a todos a la vez.
  - **Pendiente antes de producción, desde la 006b (DT-14 de 006): un límite general de peticiones por usuario o por
    academia en toda la API con sesión.** Hoy las rutas con sesión no tienen un límite general de peticiones; solo el
    PDF del cierre de caja tiene los suyos (criterios 49 y 52 de 006). Medido en la ronda adversarial 2 de la 006b, con
    una caja de 20 000 movimientos:
    - el detalle de la caja tarda unos 245 ms y responde de 7 a 11,8 MB, y `/api/cajas/actual` tarda unos 180 ms;
    - con 10 detalles a la vez, un egreso de otra academia tarda unos 2 s; con 30 a la vez, unos 5,8 s.

    Se decide junto con `trust proxy` y el hosting (D-21). Con varias instancias, los contadores en memoria de cada
    proceso (PO-6) no bastan.
  - DT-4: `DELETE /api/plataforma/sesion` con un cuerpo que no es JSON responde 400 y no cierra (criterio 74 de 001),
    mientras que `DELETE /api/sesion` cierra con cualquier cuerpo (criterio 54 de 002). Alinearlos cambia pruebas
    protegidas de la 001: va en una historia propia.
  - N11 y AR3-4: quien crea o restablece un administrador conoce su clave inicial (su DNI). Decidido (a) por Bryan el
    17/11/2026 (DR-11 de 002): riesgo explícito, registrado en la auditoría de la academia con actor `SUPERADMIN`; la
    opción (b), avisar a los demás administradores cuando exista el panel de auditoría (Fase 3), queda como mejora
    futura, no decidida. El Superadmin tampoco vuelve a comprobar su sesión dentro de la transacción que crea o
    restablece un administrador. Si una historia le agrega cambios de cuenta, conviene darle la regla del criterio 56
    (bloquear y comprobar su fila de `superadmins`), teniendo en cuenta que esa fila es de la plataforma y la escritura
    corre en `conAcademia`.
  - Regla para las historias siguientes (DT-5): toda escritura a pedido de un usuario de la academia llama a
    `bloquearActorVigente` dentro de su transacción. Ver "Escrituras de usuarios de la academia" en
    [`docs/arquitectura.md`](../docs/arquitectura.md).
- **003 · Configuración.** Tolerancia de tardanza (D-11), días "por vencer", días de prioridad al renovar (D-06),
  intentos de inicio de sesión, identidad de la academia (D-22).
- **004 · Planes y clases.** Planes (HU-19, RN-07) y clases por nivel, día, hora y entrenador, con aforo de 20 a 50
  (HU-17, RN-09 a RN-11). Lo crítico: el aforo.
  - Estado: unida a `main` el 19/11/2026 (PR #7), tras tres rondas adversariales. Lo que heredan la 005 y las siguientes está en su nota y en «Planes, clases y cupo (004)» de
    [`docs/arquitectura.md`](../docs/arquitectura.md).
- **005 · Inscripción pública.** Formulario con datos, ficha médica, apoderado y consentimientos (HU-01, RN-20,
  D-07), elección de días y horario con cupo (HU-02), foto opcional (D-20, D-24), código y enlace de seguimiento
  (D-05), cálculo del cobro proporcional (HU-34, RN-25, D-03).
  - Estado: spec aprobada por Bryan el 20/11/2026 (DR-1 a DR-11 y DT-1 a DT-9 de 005), en
    [`specs/005-inscripcion-publica/`](005-inscripcion-publica/spec.md). Por DR-11 se entrega en dos PR desde esa misma
    carpeta, los dos de ruta crítica:
    - **005a · inscripción, reserva y seguimiento** (primero): criterios 1 a 33, 41 a 45, 47 y 48 (tablas, oferta,
      cálculo del cobro, envío con el último cupo, seguimiento, límites por IP, teléfono público, aforo con inscritos de
      DR-5 de 004, web pública).
    - **005b · foto y panel de solicitudes** (siguiente PR, con la 005a unida): criterios 34 a 40 y 46 (`AlmacenArchivos`,
      `sharp` y la foto; lista, cancelación y ocupación en el panel), más la foto en 28, 33, 43 y 44 y su parte de 48.
  - Estado: la 005a se unió a `main` el 20/11/2026 (PR #8), tras dos rondas adversariales; la 005b, el 22/11/2026 (PR #10), tras tres rondas. La historia 005 queda completa.
  - Antes de publicar el formulario: `trust proxy` con el hosting (DT-9 de 005; aviso en las notas de hosting de la 002).
  - Hosting (D-21), pregunta R7 de 005 (ronda 2 del ataque de la 005a, no bloquea): la agrupación de IPv6 por /64 no
    frena a quien controla un /56 o un /48 (con un /56, hasta 256 × 5 reservas sin pagar a la vez). Propuesta: un
    segundo límite, más alto, por /56 o /48, decidido junto a `trust proxy`. Detalle en "Preguntas abiertas" de la spec.
  - Respuestas de Bryan a la ronda 1 de la 005a (20/11/2026, DR-12 a DR-16 de 005; criterios 54 a 60): la reserva vence
    a las 24 horas o al fin del mes en Lima, lo que ocurra primero; el enlace de seguimiento llega también al correo del
    apoderado; la vista de una solicitud vencida, cancelada o que ya no es la vigente no muestra el nombre; los límites
    por conexión agrupan las IPv6 por /64. La pregunta del DNI del personal pasó a la 007 (DR-16 de 005).
  - Respuestas de Bryan al repaso de la 005b (21/11/2026, DR-17 a DR-21 de 005, todas con la propuesta): al cancelar una
    solicitud no se envía correo (el cliente ve «Cancelada» en su enlace); la foto de una solicitud cancelada o vencida
    se conserva; en el reenvío con el mismo DNI (criterio 21 b) la foto se conserva; la exclusión de recepción de los
    límites por conexión pasa a la 007 y la foto desde el panel con la cámara de la PC, a la 008 (notas de esas
    historias).
  - **Pendiente antes de producción: política de retención y borrado de datos de solicitudes no pagadas (Ley 29733,
    DR-18 de 005, antes B2).** Las solicitudes vencidas o canceladas conservan los datos personales, la ficha médica, el
    apoderado y la foto (que puede ser de un menor), sin plazo. Hay que definir con el responsable cuánto tiempo se
    guardan y cómo se borran (incluido el archivo de la foto en `AlmacenArchivos`) antes de salir a producción. Mientras
    tanto, nada se borra (riesgos «Datos de solicitudes que nunca se pagaron» y «Fotos de solicitudes que nunca se
    pagaron» de la spec 005).
  - Nota de 001 (ataque ronda 17, O2): `GET /api/a/{nombreCorto}` es pública y no tiene límite de peticiones. Cada
    petición abre una transacción corta (`resolverAcademia`), y con el pool de 10 conexiones una avalancha anónima puede
    demorar o hacer fallar las peticiones de todas las academias. Se decide con el hosting (D-21: proxy, CDN o límites
    del proveedor, y `trust proxy` para que `req.ip` sea la del cliente) y con esta historia, que es la que pone la ruta
    en uso: límite por IP en la ruta pública (como el del inicio de sesión), caché corta de la respuesta, o las dos.
  - Nota de 003 (DR-4 de 003): el teléfono de la academia (`telefono`, D-22) se publica en las páginas públicas (ingreso,
    inscripción y seguimiento) desde esta historia, con la `tx` de la ruta pública y sin caché. La 003 solo lo muestra con
    sesión.
  - Nota de 004 (DT-1 de 004): la 004 deja el aforo de 20 a 50, el bloqueo común `bloquearClasesParaCupo(tx, ids)` y la
    regla "Cupo de una clase" de `docs/arquitectura.md`, pero no cuenta inscritos. Esta historia cuenta la ocupación de
    cada clase y reserva los cupos mientras el pago está pendiente (RN-28), siempre dentro de ese bloqueo (todas las
    clases que toca en una sola llamada, después de `bloquearActorVigente` si hay actor y antes de contar o escribir), y
    trae las pruebas protegidas de "nunca más inscritos que el aforo, aunque dos personas tomen el último cupo a la vez"
    usando `bloquearClasesParaCupo`. También construye lo decidido en DR-5 de 004: bajar el aforo por debajo de los
    inscritos se permite con una confirmación explícita (nadie pierde su lugar y no entran inscripciones nuevas hasta que
    haya cupo), y no se puede desactivar una clase con inscritos hasta moverlos. Además, aplica la vigencia del plan (DR-2
    de 004) y los días, franjas y niveles permitidos al ofrecer planes y clases. El estado del plan (`VIGENTE`,
    `PROGRAMADO`, `VENCIDO`, `INACTIVO`) se calcula al leer con `estadoDelPlan` y `hoyEnLima(RELOJ.ahora())`, no se guarda
    (D10 de 004); la 005 decide con él qué planes ofrece (criterio 14 de 004 y «Casos límite»).
  - Lecciones de la 004 para esta historia (AT-1 y criterio 32 de 004; `docs/arquitectura.md`, «Planes, clases y cupo (004)»):
    - Si la transacción toca una fila de `usuarios` además de la del actor (por ejemplo, la de un entrenador que se
      asigna), se pasa como `objetivoId` a `bloquearActorVigente` en una sola sentencia ordenada por id, antes de bloquear
      cualquier fila de otra tabla. Así no se interbloquea con la desactivación de 002 (en la 004 fue un `40P01` que
      terminaba en 500).
    - El 409 de un choque con un índice único sale del nombre de la restricción violada (`restriccionDeUnicidadViolada`),
      después del `ROLLBACK` y sin releer las filas. No se usa `ON CONFLICT DO NOTHING` cuando el choque puede dar dos
      códigos: oculta cuál índice chocó.
    - Cualquier índice sobre `lower()` exige una base con `LC_CTYPE` UTF-8 (criterio 34 c de 004).
- **006 · Caja.** Apertura, movimientos, egresos, cierre con esperado por método y diferencia, reapertura por el
  administrador, PDF del cierre (HU-25 a HU-27, RN-17).
  - Estado: spec aprobada por Bryan el 22/11/2026 (DR-1 a DR-11 y DT-1 a DT-6 de 006, todas con la propuesta), en
    [`specs/006-caja/`](006-caja/spec.md). Por DR-10 se entrega en dos PR desde esa misma carpeta, los dos de ruta
    crítica:
    - **006a · caja del día** (unida a main el 22/11/2026, [PR #11](https://github.com/brayanAndy1996/piscina/pull/11)): criterios 1 a 39, y 45 y 46 sin el historial ni el PDF (tablas, aislamiento,
      permisos con `REABRIR_CAJA`, apertura, egresos, cierre, reapertura, la interfaz para la 007 y la pantalla
      `/panel/caja`).
    - **006b · historial y PDF del cierre** (unida a main el 24/11/2026, [PR #12](https://github.com/brayanAndy1996/piscina/pull/12)): criterios 40 a 44, más su parte de 45 y 46
      (historial con el alcance de la secretaria, detalle, PDF bajo pedido con `pdfkit`). Sin migración.
  - Lo decidido: una caja abierta a la vez por academia y una por día (DR-1); la caja de un día anterior no admite
    movimientos y se cierra, contando el efectivo y con la marca «tardío», antes de abrir la de hoy (DR-2); el egreso es
    siempre en efectivo, sin superar el efectivo de la caja (DR-3, DR-4); los movimientos no se anulan (DR-5); no hay
    ingresos manuales (DR-11).
  - Pendiente antes de producción (DT-14 de 006): el límite general de peticiones por usuario o por academia en la API,
    anotado en las notas de hosting de la 002. Las lecturas de una caja con decenas de miles de movimientos quedan como
    riesgo aceptado de la 006b.
- **007 · Pagos y verificación.** Efectivo, Yape y transferencia con comprobante, bandeja de verificación, número de
  operación sin duplicados, caja al verificar (D-04), paso de cliente a alumno con usuario (HU-04, HU-07 a HU-09,
  RN-01, RN-04, RN-28), ticket interno (D-09).
  - Estado: spec aprobada por Bryan el 24/11/2026 (DR-1 a DR-14 de 007, todas con la propuesta; DT-1 a DT-16 de 007,
    aceptadas por el orquestador), en [`specs/007-pagos/`](007-pagos/spec.md). Por DR-14 se entrega en dos PR desde esa
    misma carpeta, los dos de ruta crítica:
    - **007a · cobro en recepción y cuenta del alumno** (unida a main el 25/11/2026, [PR #13](https://github.com/brayanAndy1996/piscina/pull/13), tras cuatro rondas adversariales): criterios 1 a 35 y 54 a 57 sin las partes [007b]
      (tabla `pagos` completa con sus invariantes, cobro en efectivo con la caja de hoy, ajuste del monto por el
      administrador, paso de cliente a alumno con su cuenta, ticket imprimible, estado `CONFIRMADA`, recepción sin los
      límites por conexión, correo de pago confirmado).
    - **007b · Yape y transferencia** (unida a main el 25/11/2026, [PR #15](https://github.com/brayanAndy1996/piscina/pull/15): dos rondas adversariales, criterio 60 nuevo; con la 007a unida; método de la D-31): criterios 36 a 53, más las partes [007b]
      (subida del comprobante desde el enlace, número de operación sin duplicados, bandeja, aprobación y rechazo, datos
      de pago en la configuración, correo de pago rechazado). Sin migración.
    - **Deuda de la 007b** (las rondas 1 y 2 del ataque y la revisión; las medias y las bajas no abren ronda, D-31):
      - R1-2 y R1-3 (ronda 1, bajas): `X-Pago-Datos` acepta bytes de 0x80 a 0xFF (latin1), por ejemplo `"¹²³"`, que responde 201 y se guarda tal cual, aunque los criterios 36 y 37 piden JSON ASCII; un número de operación con controles que son espacios (`\t`, `\n`, `\r`, `\v`, `\f`, `\u0085`) se acepta y se guarda con el control, y el criterio 38 dice que los controles responden 400.
      - R2-1 (media, decisión pendiente de Bryan): un cliente `PAGO_RECHAZADO` que luego se registra como personal (criterio 22 b) puede subir otro comprobante. La matrícula vuelve a ocupar cupo sin vencimiento y la aprobación responde 409 `DNI_DEL_PERSONAL` para siempre. La spec no dice qué debe responder la subida.
      - R2-2 (baja): el correo `PAGO_RECHAZADO` de un mes ya terminado invita a subir otro comprobante, aunque la solicitud queda `VENCIDA` (los criterios 51 b y 52 se contradicen).
      - R2-3 (baja): en la web, la `claveIdempotencia` queda fija en `PAGO_RECHAZADO` después de un 200 de reintento; hay que recargar la página para enviar otro comprobante.
      - De la revisión (menores):
        - la web no ofrece cancelar ni ajustar una `PAGO_RECHAZADO`, aunque la API lo permite;
        - duplicación entre `comprobante.service.ts` y `foto.service.ts` (relectura incierta, `esRechazoDeLaTransaccion`, `borrarSinFallar`);
        - rama muerta `normalizarNumeroOperacion(...) === null` en `comprobante.service.ts`;
        - el nombre `instalarHeadSinRutasDeCaja` está desactualizado;
        - el texto del diálogo de aprobar asume siempre un alumno nuevo;
        - el archivo de la semilla se guarda antes del `INSERT … ON CONFLICT DO NOTHING`.
    - **Tamaño (D-31):** `specs/007-pagos/spec.md` tiene 1 487 líneas, más de las ~800 de la D-31. Venía de la 007a y no se reescribe en esta entrega.
  - Lo decidido: el personal y los alumnos no comparten DNI (DR-1); un comprobante en revisión al terminar el mes se
    puede aprobar (DR-2); el DNI físico se revisa en la primera visita, riesgo aceptado (DR-3); el ticket es una página
    imprimible, sin DNI, con la frase de que no es un comprobante SUNAT (DR-4); el rechazo libera el cupo y se puede
    reintentar, mostrando el motivo (DR-5); monto exacto, sin pagos parciales (DR-6); en recepción solo efectivo (DR-7);
    correos de pago confirmado y rechazado (DR-8); número de operación único dentro del mismo método (DR-9); con la
    reserva vencida, se vuelve a inscribir (DR-10); ajuste solo del administrador, en soles enteros desde S/ 1 y con
    motivo (DR-11); para cancelar, primero se rechaza el comprobante (DR-12); datos de pago en la configuración (DR-13).
  - Desde 002: la cuenta del alumno se crea con `UsuariosService.crearEnTransaccion`, y cada escritura a pedido de un
    usuario de la academia llama antes a `bloquearActorVigente` (regla DT-5, en `docs/arquitectura.md`).
  - Preguntas abiertas que llegan de la 005 (para el especificador de la 007, a consultar con el responsable; resueltas
    el 24/11/2026 con DR-1, DR-2 y DR-3 de 007):
    - **DNI del personal igual al de un cliente (DR-16 de 005, antes R5).** La 005 rechaza la inscripción con el DNI de
      alguien del personal (criterio 21 a de 005). ¿Una persona del personal (por ejemplo, un entrenador) puede
      inscribirse como alumna en su academia? Y al revés: si el administrador crea un usuario del personal con el DNI
      de un cliente con solicitud en curso, ¿se permite? Si se permite, la 007 no podría crear la cuenta del alumno,
      porque el DNI es único en `usuarios` (D-28). Mientras no se decida, la 005 rechaza la inscripción y la creación de
      personal de la 002 no cambia.
    - **Comprobante en verificación al terminar el mes (DR-12 de 005).** "Nunca queda una reserva vigente de un mes ya
      cerrado", pero con un comprobante subido la reserva no vence (`reserva_vence_en = NULL`, RN-28). ¿Qué pasa con un
      Yape o una transferencia que sigue sin revisar cuando termina el mes de su matrícula? La base solo garantiza el
      tope cuando hay fecha de vencimiento (criterio 56 de 005).
    - **Identidad en los pagos que no pasan por recepción (DR-14 de 005).** Se aceptó que un tercero pueda reemplazar los
      datos de un cliente con la solicitud vencida porque la identidad se comprueba en recepción con el DNI físico al
      pagar. Con Yape o transferencia, ¿cuándo se comprueba el DNI físico antes de crear el usuario y el carnet?
  - Desde 005 (DR-13 y DR-14 de 005): si la 007 vuelve a enviar el enlace de seguimiento, va al alumno y al apoderado
    como en la 005; y sus estados nuevos de la solicitud muestran el nombre solo en la solicitud vigente del cliente
    (regla "Vista de seguimiento" de la spec 005).
  - **Desde 005b (DR-20 de 005, antes B4), antes de publicar el formulario:** las inscripciones y las fotos enviadas con
    una sesión válida de `ADMIN` o `SECRETARIA` de esa misma academia dejan de contar en los límites por conexión de la
    inscripción pública (criterio 25 de 005, 5 solicitudes sin pagar por conexión, y criterio 33, límites por hora y por
    minuto, también el de la foto). Hoy "Nueva inscripción" usa el formulario público desde la PC de recepción y comparte
    esos límites, así que en un día de muchas inscripciones recepción queda bloqueada. Va como criterio nuevo con su
    prueba protegida, junto con el cobro en recepción. En la 005b los límites quedan como están.
  - Desde 005a: las reglas para la 007 (comprobante con reserva sin límite, rechazo que cancela la matrícula y libera el cupo,
    confirmación que crea al alumno, y `calcularTotal` con lo guardado en la matrícula) están en «Inscripción pública, reserva
    y seguimiento (005a)» de [`docs/arquitectura.md`](../docs/arquitectura.md).
  - **Desde 006a (criterios 24 a 26 y «Reglas para las historias siguientes» de la spec 006):** todo cobro en efectivo y
    toda verificación de Yape o transferencia registra su ingreso con `registrarIngresoEnCaja(tx, ingreso, ahora)`
    (`backend/src/modulos/caja/`), dentro de su propia transacción y antes de confirmar, con el método real (un Yape entra
    como `YAPE` y no suma al efectivo, D-04) y el total ya calculado y redondeado (la caja no cambia montos, D-03). Si lanza
    409 `SIN_CAJA_ABIERTA` o `CAJA_DE_OTRO_DIA`, la transacción completa del cobro se revierte: no queda un pago
    confirmado sin su movimiento. Un pago entra una sola vez (`pago_id` único; si se repite, devuelve `repetido: true`).
    Orden de bloqueos: `bloquearActorVigente` → filas del cliente (`alumnos`, `solicitudes_inscripcion`, `matriculas`,
    `pagos`) → `bloquearClasesParaCupo` → **la caja, al final**. La 007 le pone la llave foránea a
    `movimientos_caja.pago_id` cuando cree `pagos`, reutiliza el tipo `metodo_pago` y puede usar `leerCajaAbierta` para
    avisar "Abre la caja antes de cobrar" sin decidir con ella. La caja de un día anterior no admite cobros (DR-2 de 006).
- **008 · Carnet QR.** Token aleatorio, regeneración que invalida el anterior, carnet en pantalla y en PDF, "Foto
  pendiente" (HU-13, RN-05, RN-06, D-24).
  - Estado: spec aprobada por Bryan el 25/11/2026 (DR-1 a DR-5 y DT-1 a DT-13 de 008), en
    [`specs/008-carnet-qr/`](008-carnet-qr/spec.md). Dos entregas: 008a (criterios 1 a 21), unida a main el 25/11/2026, [PR #16](https://github.com/brayanAndy1996/piscina/pull/16), tras una ronda adversarial sin críticas ni altas; 008b (22 a 29), unida a main el 25/11/2026, [PR #17](https://github.com/brayanAndy1996/piscina/pull/17), tras una ronda adversarial sin críticas ni altas.
  - **Deuda de la 008a** (las medias y las bajas no abren ronda, D-31; el detalle de la ronda 1 está en [`rondas.md`](008-carnet-qr/rondas.md)):
    - **R1-1** (ronda 1, baja): un cuerpo mal formado responde 400 o 413 en lugar de 403 al rol cuya celda de `VER_CARNET` tiene otro alcance: un `ALUMNO` en `POST /api/alumnos/buscar` y en `GET /api/alumnos/{id}/carnet[/pdf]` con cuerpo, y la secretaria o el administrador en `GET /api/mi-carnet[/pdf]` con cuerpo. `PermisosGuard` lanza el error de cuerpo guardado antes de `exigirAlcanceDelCarnet`. No da acceso a nada.
    - **REV-1** (de la revisión, menor): las pruebas unitarias `backend/src/modulos/alumnos/pdf/carnet-pdf.test.ts` y `backend/src/modulos/alumnos/dominio/token-qr.test.ts` cubren parte de los criterios críticos 12 y 3 sin la marca de pruebas protegidas; la cobertura crítica está en la integración protegida.
    - **REV-2** (de la revisión, menor): imports profundos. `carnet-pdf.ts` importa `../../caja/pdf/texto-pdf` en lugar de `caja/index.ts`, y `pagos/confirmacion.ts` importa `../alumnos/dominio/token-qr` en lugar de `../alumnos`. Antes de cambiarlos, revisar que no se forme un ciclo.
    - **REV-3** (de la revisión, menor): `carnet.service.ts` tiene dos consultas casi iguales (`leerConFecha`).
    - **REV-4** (de la revisión, menor): la regeneración lee el carnet en otra transacción, así que con otra regeneración simultánea devuelve el QR más reciente (coherente con «vale el último»).
    - **REV-5** (de la revisión, menor): el PDF corta con «...» y no con «…», porque `textoParaPdf` no admite la elipsis Unicode.
    - **REV-6** (de la revisión, menor): el comentario de la cabecera de `carnet-pdf.ts` no menciona `CreationDate`.
    - **REV-7** (de la revisión, menor): `useDescargarPdfDelCarnet` duplica `useDescargarPdfDelCierre`.
    - **TES-1** (del tester): ninguna prueba E2E cubre el carnet.
    - **TES-2** (del tester): el chunk JS del frontend pesa 1 038 kB y Vite avisa por pasar de 500 kB.
  - **Desde 005b (DR-21 de 005, antes B5):** agregar la foto después desde el panel (a una solicitud o un alumno ya
    registrado, sin el token de seguimiento) y tomarla con la cámara de la PC de recepción. En la 005b la foto solo se
    sube en el paso del formulario (también cuando la secretaria abre "Nueva inscripción", eligiendo un archivo) o desde
    el enlace de seguimiento. Debe usar el mismo proceso de los criterios 35 a 37 de 005: recodificación sin metadatos,
    `AlmacenArchivos` con clave del servidor y borrado de la anterior después de confirmar. **Cumplido por la 008b** (criterios 22 a 28 de `specs/008-carnet-qr/spec.md`).
  - **Deuda de la 008b** (ronda 1, 25/11/2026; las medias y las bajas no abren ronda, D-31; el detalle está en [`rondas.md`](008-carnet-qr/rondas.md)):
    - **R1-1** (media): un cuerpo troceado que nunca termina no recibe el 413 mientras el cliente sigue enviando, porque `express.raw` hace `dump` antes de `next(err)`. También pasa en la foto pública y en el comprobante, que no piden sesión; viene de la 005b. **A resolver antes de producción (límite en el proxy o `requestTimeout`).**
    - **R1-2** (media): los rechazos 401 y 403 (sin sesión, cambio de clave pendiente, academia suspendida) no cierran la conexión, y el servidor sigue recibiendo el cuerpo. **A resolver antes de producción (límite en el proxy o `requestTimeout`).**
    - **R1-3** (baja): con `Expect: 100-continue`, Node envía «100 Continue» antes del 401 o el 403.
    - **R1-4** (baja): en la web, con StrictMode en desarrollo y los permisos resueltos en orden inverso, la cámara puede quedar encendida en `CapturaCamara.tsx`.
    - **Menores de la revisión** (T23):
      - la línea que lee el tipo de la imagen (`tipoDeMedio(...) === 'image/png' ? 'image/png' : 'image/jpeg'`) está repetida en 4 controladores: `alumnos`, `seguimiento`, `solicitudes` y `pagos/comprobante`;
      - `FotoAlumnoService` y `FotoPanelService` repiten la preparación de la subida;
      - `comun/http/cuerpo-imagen.ts` importa un tipo de `modulos/autenticacion`;
      - la cámara sigue encendida durante la subida;
      - el JPEG de la cámara no pasa por la validación de 5 MB de la web;
      - el título del diálogo («Agregar foto» o «Cambiar foto») cambia mientras el botón dice «Guardando…»;
      - la tarjeta de solicitud siempre dice «Agregar foto», porque la lista no trae `fotoCargada`.
- **009 · Asistencia y faltas.** QR y manual, validaciones, una por día, solo mientras dura la clase, puntual o
  tarde, descuento de clase, registro de faltas por tarea programada (HU-14, HU-15, RN-14 a RN-16, D-08, D-11,
  D-16).
  - Estado: spec aprobada por Bryan el 25/11/2026 (DR-1 a DR-6 y el privilegio `UPDATE (clases_usadas)`; DT-1 a DT-30), en
    [`specs/009-asistencia/`](009-asistencia/spec.md). Dos entregas: 009a (marcado por QR y manual, criterios 1 a 21; unida a
    main el 26/11/2026, [PR #18](https://github.com/brayanAndy1996/piscina/pull/18), tras una ronda adversarial sin críticas ni altas; ver [`rondas.md`](009-asistencia/rondas.md)) y
    009b (faltas, registro posterior y consulta del mes, criterios 22 a 37): unida a main el 26/11/2026, [PR #19](https://github.com/brayanAndy1996/piscina/pull/19), tras una ronda adversarial sin críticas ni altas; ver [`rondas.md`](009-asistencia/rondas.md).
  - **Corregidas en la 009b** (R1-1 y R1-2 de la ronda 1 de la 009a, medias): R1-1 con el criterio 36 y R1-2 con el
    criterio 37, cada una con su prueba protegida (`7641ca1`) y su corrección (`ddeeec8`).
  - **Deuda de la 009a** (ronda 1, 26/11/2026; las medias y las bajas no abren ronda, D-31; el detalle está en
    [`rondas.md`](009-asistencia/rondas.md)):
    - **R1-3** (baja): el 200 repetido recalcula las clases en lugar de repetir el cuerpo del 201.
    - **Menores de la revisión** (T12):
      - el 409 `ASISTENCIA_YA_REGISTRADA` del segundo choque de unicidad sale sin `detalles` (`marcado.service.ts:133`);
      - la redacción «empieza a las» o «fue de» depende del reloj del equipo (mejor un momento desde la API);
      - `marcar.variables` de la mutación de la web conserva el contenido del QR;
      - el formato de `schema.prisma` en el modelo `Matricula` no pasa `prisma format`;
      - `diaIsoEnLima` está duplicado entre `asistencia/dominio/ventana.ts` y `matriculas/dominio/cobro.ts`;
      - el `SELECT` repetido en `lectura.ts`;
      - el comentario de `alumnos/index.ts`.
    - **Del tester** (T12): confirmar que la integración continua ejecuta sin saltar las pruebas de roles, RLS y privilegios
      (95 se saltaron en el contenedor).
  - **Deuda de la 009b** (ronda 1, 26/11/2026; las medias y las bajas no abren ronda, D-31; el detalle está en
    [`rondas.md`](009-asistencia/rondas.md)):
    - **F1** (media, **a resolver antes de correr varias instancias**): con relojes desfasados entre dos instancias, puede
      quedar una falta sin cubrir junto a una asistencia del mismo día, porque el marcado normal no cubre la falta. Con una
      sola instancia, los bloqueos lo impiden. Arreglo propuesto: que el marcado normal también cubra la falta, o que la
      tarea use `now()` de la base o un margen.
    - **F2** (baja): la recuperación tras una caída mira las clases restantes de ahora y no las del día.
    - **F3** (baja): el 409 del registro posterior dice «de hoy».
    - **Menores de la revisión** (T25):
      - el comentario de la migración `20261126120000_inasistencias` dice «las dos funciones» y es una sola;
      - la vuelta de arranque de `FaltasTarea` no se espera al cerrar la app;
      - `llegadaEn?: undefined` y `CodigoDelPosterior` sobran en `dominio/validaciones.ts`;
      - `partesDelMes` está duplicado en `consulta.service.ts`;
      - los mensajes del diálogo con fecha u hora vacía.
    - **Del tester** (T25): la suite limpia sobre el HEAD final la corre la CI del PR; la corrida compartió la base con otra
      ejecución.
    - **Mejora del desplegable del diálogo** (T23): el diálogo ofrece las faltas del mes y «Otro día de este mes», porque la
      API no expone los días de clase. La API podría exponer los días de clase de la matrícula.
  - Nota de 003: la tolerancia de tardanza (`toleranciaTardanzaMinutos`) la lee `leerConfiguracion(tx)` dentro de la
    transacción del marcado, sin caché, desde la 009a (ver "Configuración de la academia (003)" en `docs/arquitectura.md`).
- **010 · Mensualidades.** Estados al día, por vencer, vencido y pendiente (HU-11), renovación con prioridad de
  horario (HU-12, D-06), cierre de mes y clases no usadas (RN-23), cambio de horario por la secretaria (HU-03,
  RN-08).
  - Estado: spec aprobada por Bryan el 26/11/2026 (DR-1 a DR-12, cambios A1, A2 y A3 a pruebas protegidas; DT-1 a DT-30), en
    [`specs/010-mensualidades/`](010-mensualidades/spec.md). Cuatro entregas: 010a renovación con prioridad (criterios 1 a 23,
    44 y 45), unida a main el 26/11/2026, [PR #20](https://github.com/brayanAndy1996/piscina/pull/20), tras dos rondas adversariales (criterios 44 y 45 nuevos); 010b estados y cierre de
    mes (24 a 33), unida a main el 27/11/2026, [PR #21](https://github.com/brayanAndy1996/piscina/pull/21), tras una ronda adversarial sin críticas ni altas; 010c cambio de horario (34 a 43 y 46), unida a main el 27/11/2026, [PR #22](https://github.com/brayanAndy1996/piscina/pull/22), tras una ronda adversarial sin críticas
    ni altas; y 010d inscripción pública al mes siguiente (DR-10), unida a main el 28/11/2026, [PR #23](https://github.com/brayanAndy1996/piscina/pull/23), tras una
    ronda adversarial sin fallas ([`specs/010d-inscripcion-mes-siguiente/`](010d-inscripcion-mes-siguiente/spec.md)). Con
    la 010d unida, las cuatro entregas de la 010 están en main y la 010 queda ✅. Sigue la 011, en curso.
  - **Deuda de la 010a** (revisión y suite completa, 26/11/2026; las medias y las bajas no abren ronda, D-31; las rondas no
    dejaron deuda abierta, y el detalle está en [`rondas.md`](010-mensualidades/rondas.md)):
    - **Menores de la revisión** (T15):
      - la web usa el reloj del navegador para decidir si el mes es «siguiente», los límites de fecha del comprobante y el
        texto «se abre el…» (`DialogoRenovar.tsx` y `SeccionMensualidad.tsx`); debería salir de la oferta de la API;
      - `montoEscrito` no se reinicia al cambiar el plan o las clases en el diálogo; el servidor lo rechaza con
        `MONTO_DISTINTO`;
      - `esRechazoDeLaTransaccion`, `borrarSinFallar`, `resolverConfirmacionIncierta` y `ESPERA_RELECTURA_MS` tienen 3 copias
        (`renovacion-comprobante.service.ts`, `pagos/comprobante.service.ts` e `inscripciones/foto-del-alumno.ts`);
      - `renovacion-comprobante.service.ts` importa utilidades desde un servicio de Nest;
      - el ticket de una renovación dice «← Volver a las solicitudes».
    - **Del tester** (T15): `asistencia/idempotencia.test.ts` falló una vez en la suite completa (18 335 pasan, 1 falla y 95
      se saltan, sobre `8f80c9a`), por el límite de seguridad de 15 s de `conAlumnoRetenido` bajo la carga de la suite;
      repetido solo, pasa 19 de 19. Es un límite de la utilidad de prueba bajo carga, no una falla del sistema. La suite
      final sobre el HEAD la corre la CI del PR.
    - El bloqueo de todas las matrículas del alumno (`nucleo.ts`) no es deuda: es DT-22 de la spec.
  - **Deuda de la 010b** (revisión, 27/11/2026; las medias y las bajas no abren ronda, D-31; las tres fallas bajas de la
    ronda 1, F1 a F3, están corregidas en `a57690c` y no quedan aquí; el detalle está en
    [`rondas.md`](010-mensualidades/rondas.md)):
    - **Menores de la revisión** (T24):
      - la web elige el mes que muestra `/panel/mensualidades` con el reloj del navegador, no con el de Lima que trae la
        API (`hoy`); es la misma causa que el menor de la 010a, en otra pantalla;
      - «No usó N clases» solo mira el mes anterior, y el criterio 31 dice «la última mensualidad cerrada»;
      - las opciones de «Plan» y «Horario» del filtro salen del listado del mes, que se corta en 500 filas: con más
        alumnos, faltan opciones;
      - código duplicado entre la tarea y el bucle del cierre de mes (`cierre-de-mes.tarea.ts` y
        `cierre-de-mes.service.ts`) y la tarea de faltas de la 009b (`faltas.tarea.ts`): la bandera `enCurso`, el arranque
        y el `@Cron`;
      - `indiceDelMes` está en `cierre-de-mes.service.ts` y en `listado.service.ts`, y `mesAnterior` en
        `listado.service.ts` y en `frontend/src/lib/fechas.ts`;
      - la clave de TanStack Query del listado (`listado`, en `useClavesMensualidades`, `hooks.ts`) no incluye `alumnoId`:
        la ficha usa otra clave, pero una consulta por alumno con ese mismo hook se mezclaría con la general;
      - orden de imports y mensaje del estado vacío del listado (`PaginaMensualidades.tsx`);
      - el `info` «Cierre de mes» se escribe por academia en cada vuelta de 15 minutos aunque no cambie nada (DT-34).
    - **De la revisión y de la suite** (T24):
      - sin prueba del listado con más de 500 filas: `hayMas` solo se prueba en `false` (DT-37);
      - las 95 pruebas que se saltan según privilegios del rol y de la plataforma: confirmar que las de aislamiento corren
        en la CI. Es la misma pregunta de la 009 (T12), que sigue abierta;
      - no hay E2E del flujo inscripción → verificación del pago → carnet → asistencia; la falta de E2E del carnet ya está
        en TES-1 de la 008a;
      - el chunk de la web pesa unos 1,1 MB y Vite avisa por pasar de 500 kB: es TES-2 de la 008a, que sigue abierta.
  - **Deuda de la 010c** (ronda 1 del ataque y revisión, 27/11/2026; las medias y las bajas no abren ronda, D-31; F1, media,
    quedó corregida en `8c45c5b` y no queda aquí; el detalle está en [`rondas.md`](010-mensualidades/rondas.md)):
    - **F2** (baja): reintentar una renovación con la misma clave después de un cambio de horario de esa matrícula responde
      409 `CLAVE_YA_USADA` y no 200, porque `esElMismoPedido` (`mensualidades/nucleo.ts`) compara las clases pedidas con las
      `matricula_clases` actuales, que el cambio modificó.
    - **F3** (baja, **pregunta para Bryan**): si el alumno cambia a otra clase el mismo día, puede quedar con dos faltas ese
      día, una por la ocurrencia de la clase quitada y otra por la de la clase agregada. Ningún documento dice si deben ser
      una o dos. Propuesta: como máximo una falta por día y alumno.
    - **Observación del trigger** (baja, de diseño): `matricula_clases_solo_matricula_abierta` cubre `INSERT` y `DELETE`,
      pero no un `UPDATE` de `matricula_clases` hecho por el dueño de las tablas (la app no tiene `UPDATE`), ni reabrir y
      volver a cerrar una matrícula dentro de una misma transacción.
    - **De la revisión** (T33): las faltas de las ocurrencias de una clase quitada que ya pasaron se pierden si la tarea de
      faltas no había corrido antes del cambio. La spec solo acepta el caso de hasta 5 minutos («Riesgos aceptados»).
    - **Pendiente de Bryan:** la web del cambio se verificó con la API simulada; Bryan debe probar el flujo completo en su
      PC, con la guía de Windows («Probar el cambio de horario»).
    - **Pendiente de corregir:** el título con `$4096` de las pruebas del criterio 104 en
      `scripts/test/rol-app-ronda3.test.mjs` (líneas 314 y 418).
  - **Deuda de la 010d** (ronda 1 del ataque y revisión, 28/11/2026; el ataque no encontró fallas de ninguna severidad, así
    que lo que sigue es de herramientas, de mensajes, de pruebas manuales y de arquitectura; el detalle está en
    [`rondas.md`](010d-inscripcion-mes-siguiente/rondas.md)):
    - **(a) Verificador de pruebas protegidas** (**requiere aprobación de Bryan**: es tooling de la 000).
      `scripts/verificar-pruebas-protegidas.mjs` solo reconoce marcas y títulos con tres dígitos (`PATRON_MARCA` y
      `PATRON_TITULO`, con `\d{3}`). Una marca como `010d-…` deja el archivo sin proteger en silencio: pasó en la 010d y se
      resolvió con DT-15 del plan (la marca es `010-mensualidades`, sin tocar el verificador). Propuesta: que el verificador
      falle cuando aparece una marca o un título casi válido, para que el error se vea en la CI y no en silencio.
    - **(b) Mensaje de la API para `SIN_CLASES_EN_EL_MES`.** `backend/src/modulos/inscripciones/errores.ts` sigue diciendo
      «Vuelve el primer día del mes siguiente». La web lo reemplaza con el aviso de apertura («Las inscripciones para
      diciembre se abren el 26/11.») o con «Puedes volver al primer paso y elegir diciembre completo.»; el texto de la API
      solo se ve cuando la ventana está abierta y el mes elegido ya es el siguiente.
    - **(c) Flujo completo en Windows.** La web de la 010d se verificó con la API simulada. Las pantallas de solicitudes y de
      la bandeja de pagos solo tienen pruebas de componentes. Bryan debe probar el flujo completo en su PC, con la guía de
      Windows («Probar la inscripción al mes siguiente»).
    - **(d) Dependencia conceptual `matriculas` → `mensualidades/dominio`** (DT-13; sin ciclos de archivos).
      `matriculas/cupo-para-nuevos.ts` importa `cupoLibre` de `mensualidades/dominio/cupo.ts` y `mesSiguiente` de
      `mensualidades/dominio/ventana.ts`; `inscripciones` importa de `ventana.ts` y de `dominio/cotizacion.ts`. Si crece,
      subir `cupo.ts` y `ventana.ts` a un módulo común.
  - Nota de 003: "por vencer" (`diasPorVencer`) y la prioridad de renovación (`diasPrioridadRenovacion`) los leerá
    `leerConfiguracion(tx)` dentro de la transacción de la operación, sin caché. Son valores aparte: cambiar uno no cambia
    el otro (DR-3 de 003).
  - Desde 005a: el cupo de una renovación o de un cambio de horario se cuenta con `contarOcupacion` (una matrícula de ese mes
    ocupa cupo si está `VIGENTE`, o `RESERVADA` sin vencer), después de `bloquearClasesParaCupo` (regla «Cupo de una clase»
    de 004). Las renovaciones no tienen `solicitud_id`. La prioridad de renovación (D-06) la trae la 010a
    (`contarReservasDePrioridad`, calculada al leer); la inscripción para el mes siguiente (N3 de la spec 005) es la 010d
    (DR-10).
  - Nota de 007b: la bandeja de pagos (`GET /api/pagos/pendientes`, en `verificacion.service.ts`) hace un `JOIN` interno con
    `solicitudes_inscripcion`, así que los pagos de renovación, que no tienen solicitud, no aparecerían en `/panel/pagos`.
    La 010a lo cambió: la bandeja hace un `LEFT JOIN` y devuelve `solicitud: null` en las renovaciones (DT-10).
- **011 · Panel del alumno y apoderado.** Datos, plan, horario, clases restantes, vencimiento, asistencia día por
  día con hora (puntual, tarde, falta), nivel actual; solo lectura salvo el cambio de contraseña (HU-06, D-08, D-14).
  - Estado: spec aprobada por Bryan el 28/11/2026 (DR-1 a DR-5; DT-1 a DT-22), en
    [`specs/011-panel-alumno/`](011-panel-alumno/spec.md). Unida a main el 29/11/2026, [PR #24](https://github.com/brayanAndy1996/piscina/pull/24), tras una
    ronda adversarial sin fallas críticas ni altas ([`rondas.md`](011-panel-alumno/rondas.md)). Suite completa: 19 444
    pasan, 0 fallan y 95 se saltan; E2E, 7 de 7 (10 de 10 con las pruebas del sembrador).
  - **Deuda de la 011** (revisión y suite completa, 28/11/2026; las medias y las bajas no abren ronda, D-31):
    - **B-1 (pregunta para Bryan).** «Vence el 31/12» se muestra con la mensualidad del mes en curso en verificación: si el
      Yape se rechaza, la familia ya vio la fecha. Propuesta: mostrar «Pago en verificación».
    - **B-2 (pregunta para Bryan).** El resumen dice «te quedan N» por la matrícula en verificación, y «Mi asistencia» no
      muestra clases restantes porque la matrícula es `null`. Propuesta: no mostrar restantes mientras la matrícula está
      en verificación.
    - **Rendimiento.** El chunk de la web pesa 1,15 MB, y Vite avisa de ello en el build.
    - **E2E.** Las pruebas E2E dejan una academia por corrida en la base de pruebas.

## Fase 2: gestión académica

| N.º | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 012 | Panel del entrenador y ficha del alumno | En parte | ✅ |
| 013 | Evaluaciones, nivel por estilo y cambio de nivel | En parte | ✅ |
| 014 | Multimedia por alumno y mes | En parte | ✅ (014a; 014b pendiente) |
| 015 | Códigos de descuento | Sí | ✅ |
| 016 | Clases particulares | En parte | ✅ |
| 017 | Días de cierre y recuperación | En parte | ✅ |
| 018 | Clases recuperables y agenda de recuperación | En parte | ✅ |
| 019 | Pagos a entrenadores | En parte | ✅ |
| 020 | Asistencia autorizada en otro horario | En parte | ✅ |
| 021 | Diseño visual, pantallas adaptables y animaciones | No | ✅ |
| 022 | Logo de la academia | En parte | ✅ |
| 026 | Pruebas de carga y dimensionamiento del servidor | No | ✅ (026a y 026b; 026c pendiente) |
| 027 | Límite de peticiones detrás del proxy | Sí | ✅ |

### Notas

- **012 · Panel del entrenador y ficha del alumno.** HU-18, HU-20, RN-18, RN-21. Lo crítico: el entrenador solo ve a sus alumnos.
  - Estado: construida el 29/11/2026, con la spec aprobada por Bryan ese día (DR-1 a DR-9; DT-1 a DT-24), en
    [`specs/012-panel-entrenador/`](012-panel-entrenador/spec.md). Unida a main el 29/11/2026, [PR #25](https://github.com/brayanAndy1996/piscina/pull/25). Una ronda adversarial sin
    fallas críticas, altas ni medias ([`rondas.md`](012-panel-entrenador/rondas.md)). Suite completa: 19 720 pasan, 0 fallan
    y 95 se saltan; E2E, 14 de 14 en tres corridas seguidas.
  - Aviso médico con «Ninguna conocida»: resuelto por D-32 (30/11/2026); el campo queda vacío cuando no hay alergias.
  - **Deuda de la 012** (ronda adversarial y revisión, 29/11/2026; las medias y las bajas no abren ronda, D-31):
    - **F-1, general.** Un `{id}` con codificación por ciento mal formada (`%E0%A4%A`, `%`) responde 400
      `SOLICITUD_INVALIDA` y no 404, incluso antes del 403 de alcance. Viene de Express 5 al decodificar el parámetro, y
      pasa igual en `/api/alumnos/{id}/carnet`. No filtra datos. Propuesta: en el filtro global de errores, convertir el
      «Failed to decode param» en el 404 `NO_ENCONTRADO`.
    - **Funciones de alcance casi idénticas.** `exigirAlcanceDelCarnet` (008), `exigirAlcanceDelPersonal` (009b),
      `exigirAlcancePropio` (011), `exigirAlcanceDeLaFicha` y `exigirAlcanceDelEntrenador` (012) comprueban una celda de la
      matriz y responden 403 si no es la suya. Propuesta: unificarlas en una `exigirCeldaDelPermiso` común, en una historia
      de limpieza.
    - **Asistencia del entrenador.** La consulta cuenta las clases usadas y restantes de toda la matrícula del mes, mientras
      que los registros se filtran por sus clases. Así lo pide el criterio 19; queda anotado por si Bryan lo quiere
      distinto.
    - **E2E.** Una vez de cinco, falló `caja.spec.ts` y `plataforma.spec.ts`; no se pudo reproducir en ocho corridas más.
      Quizás coincidió con otro uso de la base.
    - **Sembrador de la E2E.** Registra la asistencia con el entrenador como `registrado_por`. Solo afecta al dato de
      prueba.
- **013 · Evaluaciones, nivel por estilo y cambio de nivel.** HU-21, RN-18, D-07, D-12, D-15. Lo crítico: el entrenador solo evalúa y recomienda a sus alumnos, y recepción aprueba o rechaza una sola vez, con auditoría. El progreso por estilo y la evolución llegan al panel del apoderado (D-13).
  - Estado: construida el 30/11/2026, con la spec aprobada por Bryan el 29/11/2026 (DR-1 a DR-10, A1 y A2; DT-1 a DT-29), en [`specs/013-evaluaciones-nivel/`](013-evaluaciones-nivel/spec.md). Unida a main el 30/11/2026, [PR #26](https://github.com/brayanAndy1996/piscina/pull/26). Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](013-evaluaciones-nivel/rondas.md)). Suite completa: 20 344 pasan, 0 fallan y 95 se saltan; E2E, 15 de 15 en tres corridas seguidas.
  - **Deuda de la 013** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31):
    - **F-1, base.** La base acepta insertar directamente una recomendación ya resuelta: el trigger es solo `BEFORE UPDATE`, y `resuelta_por` admite cualquier usuario de la academia. No se llega por la API. Corregirlo con un `BEFORE INSERT` exige cambiar la prueba protegida del criterio 2 de `solicitudes-reglas.test.ts`, que hoy acepta esas filas.
    - **F-2, base.** Los `CHECK` de «al menos un visible» (`~ '[^[:space:]]'`) aceptan caracteres de ancho cero. La API los rechaza con `textoVisibleSchema`. Corregirlo exige una migración nueva.
    - **F-3.** Se acepta un tiempo de 25 m mayor que el de 50 m. Resuelto por D-32 (30/11/2026): se exige `tiempo50m > tiempo25m` cuando vienen los dos.
    - **Observaciones y motivos de una línea.** El contrato los exige en una línea (`textoVisibleSchema` rechaza los saltos), y la web convierte los saltos en espacios (`aUnaLinea`). Bryan confirmó una sola línea (D-32, 30/11/2026).
    - **E2E.** El cálculo del último día del mes (`ultimoDiaDelMes`, de `frontend/src/lib/fechas.ts`) está repetido en `e2e/utilidades/sembrar-evaluaciones.ts`.
    - **Funciones de alcance.** La unificación sigue pendiente (DT-25): `exigirCeldaDelPermiso` se agregó, y las cinco funciones anteriores no cambian. Propuesta: la historia de limpieza de la nota de la 012.
- **014:** HU-22, RN-19; consentimiento de imagen. Lo crítico: quién ve cada archivo.
  - Estado: 014a implementada el 30/11/2026. La spec la aprobó Bryan ese día (DR-1 a DR-9, A1 a A3; DT-1 a DT-28 del plan), en
    [`specs/014-multimedia/`](014-multimedia/spec.md), que cubre solo la **014a** (fotos, consentimiento de imagen y
    galería; criterios 1 a 33). Dos rondas adversariales ([`rondas.md`](014-multimedia/rondas.md)): la primera, con una falla
    alta (F-1), que agregó el criterio 33 y se corrigió; la segunda, sin fallas críticas ni altas. Unida a main el 30/11/2026,
    [PR #27](https://github.com/brayanAndy1996/piscina/pull/27). Suite completa: 20 964 pasan, 0 fallan y 95 se saltan;
    E2E, 17 de 17.
  - **014b (videos): queda por especificar junto con la elección del hosting (D-21)** (DR-1 de 014). Irá en su propia
    carpeta (`specs/014b-videos/`) y necesita: archivos grandes en `AlmacenArchivos` sin cargarlos en memoria, servir el
    video por rangos, la recodificación para quitar la ubicación (ffmpeg, dependencia nueva a aprobar entonces) y el tope
    de tamaño y duración, que se fija entonces.
  - **Deuda de la 014a** (revisión y ataque; las medias y las bajas no abren ronda, D-31):
    - **F-2, memoria con subidas en paralelo** (ronda 1, baja). Cada petición lleva hasta 5 MB de cuerpo, y `sharp` decodifica hasta 40 megapíxeles a la vez: con varias subidas a la vez, la memoria crece. Propuesta: un semáforo alrededor de `recodificarImagen`, que se decide con la 014b, donde los videos lo vuelven necesario.
    - **F-4, tiempo límite de escritura en el almacén** (ronda 2, baja). No hay tiempo límite para las escrituras en `AlmacenArchivos`, y el margen de 30 minutos del criterio 33 supone que ninguna dura más de 15. Se resuelve en la 014b, que cambia esa interfaz.
    - **M-2 (revisión).** Una consulta por miniatura para el entrenador.
    - **M-9 (revisión), imports cruzados entre módulos de la web.** `modulos/multimedia` importa de `modulos/evaluaciones` (por ejemplo, `CargaDelProgreso`) y de `modulos/foto`. Propuesta: mover dos componentes compartidos a `frontend/src/componentes/`.
    - **Deuda nueva: `Retry-After` en el 429.** La API no envía la cabecera `Retry-After` en el 429 del límite de ingresos. Las pruebas E2E ya la respetarían; hoy esperan 61 s por omisión.
    - **Nota de prueba (M-10).** `frontend/src/modulos/panel-entrenador/PanelDelEntrenador.test.tsx:501` se relajó a `input:not([type="file"])`, para que el selector de archivos de la sección «Fotos» no rompa la prueba de la 012, que sigue sin aceptar campos de texto ni formularios.
    - **Riesgos aceptados** (spec 014, «Riesgos aceptados»): sobre todo, los archivos sin fila después de una caída en el peor momento, que la tarea busca pero el almacén no permite listar; y los demás de esa sección.
    - **Retención (DR-8).** Las fotos no se borran por antigüedad; el plazo se decide con la política de retención pendiente antes de producción (DR-18 de 005).
- **015:** HU-10, RN-12; se aplicaba sobre el monto proporcional (D-03). **Quitada por la 039a** (D-43, puntos 10 y 11): la tabla `descuentos`, sus rutas, su pantalla y su permiso ya no existen. Las deudas de abajo (B-1 a B-3, M-1, M-2 y M-5) dejan de aplicar.
  - Estado: unida a `main` el 30/11/2026 (PR #29), con la spec aprobada por Bryan ese día (DR-1 a DR-12, A1 y A1-bis; DT-1 a DT-47), en [`specs/015-codigos-descuento/`](015-codigos-descuento/spec.md). Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](015-codigos-descuento/rondas.md)); la revisión no encontró bloqueantes. Suite completa: 21 666 pasan, 0 fallan y 95 se saltan; E2E, 18 de 18.
  - **Deuda de la 015** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31):
    - **B-1 (ronda 1, baja).** En la renovación con comprobante, un código no ASCII sin escapar en la cabecera `X-Renovacion-Datos` responde 400 `SOLICITUD_INVALIDA` en vez de 409 `DESCUENTO_NO_APLICABLE` con `NO_EXISTE`. Viene de la regla previa de la cabecera (`renovacion-comprobante.service.ts`, `leerDatos`); la web manda el código ya normalizado.
    - **B-2 (ronda 1, baja).** `GET /api/descuentos` trae a memoria todas las filas de uso (`descuentos/lectura.ts`, `leerDescuentosConUsos`); hay que agruparlas en SQL. Aceptado en «Riesgos» de `plan.md`.
    - **B-3 (ronda 1, baja).** La cotización pública distingue `NO_VIGENTE` y `NO_APLICA_AL_PLAN` de `NO_EXISTE`, lo que da pistas a quien prueba códigos. Riesgo aceptado por DR-10.
    - **M-1 (revisión).** Código repetido: el armado del descuento aplicado está en `inscripciones.service.ts`, `renovacion.service.ts` y `nucleo.ts`, y la consulta con `LEFT JOIN descuentos` se copia en seis lecturas.
    - **M-2 (revisión).** `DescuentosModule` exporta `DescuentosService`, que nadie usa, y `descuentos/index.ts` exporta símbolos sin uso.
    - **M-5 (revisión).** El comentario de `head-sin-ruta.ts` sobre `/solicitudes` confunde.
    - **Tamaño de la web.** El JS principal pesa 1,3 MB (aviso de Vite); conviene dividirlo.
- **016:** HU-23, HU-24, RN-13. Lo crítico: el cobro.
  - Estado: spec aprobada por Bryan el 30/11/2026 (DR-1 a DR-12, A1 a A3), en [`specs/016-clases-particulares/`](016-clases-particulares/spec.md). Dos entregas: 016a (crear, autorizar y cobrar) y 016b (asistencia de la sesión y panel del entrenador). 016a unida a `main` el 03/12/2026 (PR #30); 016b unida a `main` el 04/12/2026 ([PR #31](https://github.com/brayanAndy1996/piscina/pull/31)).
  - **Deuda de la 016a** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31):
    - **F-2 (ronda 1, baja, teórica).** Con ediciones seguidas de una `CREADA` que cambian su persona, si `ClaseParticularCambioDePersona` se repitiera más de 3 veces (DT-25), la respuesta sería un 500 en vez de un 409 o un 200. No se reprodujo.
    - **F-3 (ronda 1, baja, ya conocida).** Un usuario del personal puede crearse con el DNI de un cliente que pagó una clase particular (sigue `CLIENTE`, DR-2). Si ese cliente paga después su primera mensualidad, el cobro responde `DNI_DEL_PERSONAL` (regla de la 007).
    - **DT-42 (implementación).** La E2E de clases particulares espera unos 60 s al final para no agotar el límite de 10 ingresos por minuto que comparten las E2E. Hay que hacer configurable ese límite para la API de las E2E, o alargar el tiempo de `panel-alumno` y `panel-entrenador`, y quitar la espera.
    - **Tamaño de la web.** El paquete JS de la web sigue por encima de los 500 kB, como en la 015.
  - **Deuda de la 016b** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31). La ronda 1 no tuvo fallas críticas ni altas. Su media (F-1, triggers diferidos que aceptaban sin ver la clase) se corrigió en la entrega (DT-59), y O-1 (persona `INACTIVO` con una clase pagada) la decidió Bryan (DR-13).
    - **O-2 (ronda 1, baja).** `GET /api/mi-horario/clases-particulares` no tiene tope de filas: con muchas clases futuras del entrenador, la respuesta crece sin límite.
    - **R-3 (revisión, baja).** «Por registrar» lista de la más antigua a la más nueva, con tope de 200, y no hay forma de saltar las viejas: si hay más de 200 pendientes, las más nuevas no aparecen hasta que se registren las anteriores.
    - **R-4 (revisión, baja, cosmética).** La nota «En curso» o «Todavía no empieza» de «Por registrar» no se refresca sola con la pestaña abierta.
    - **Hora de llegada en 12 horas (baja, cosmética).** El campo «Hora de llegada» (`type="time"`) se ve en 12 horas (a. m. y p. m.) en Chromium con la configuración es-PE, aunque envía la hora en 24 horas (`HH:MM`). El valor que llega a la API es correcto.
- **017:** HU-41, RN-33. Lo crítico: que nadie marque ni tenga falta en una clase cerrada, y el aislamiento entre academias.
  - Estado: 017a construida el 04/12/2026, con la spec aprobada por Bryan ese día (DR-1 a DR-13; A1 a A4; DT-1 a DT-27), en [`specs/017-dias-cierre-recuperacion/`](017-dias-cierre-recuperacion/spec.md). Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](017-dias-cierre-recuperacion/rondas.md)): F-1 (baja, anular con el reloj de la app por detrás de `registrado_en`) y O-2 (baja, reprogramar una particular cambiando solo su entrenador en una franja cerrada) se corrigieron en la entrega. La revisión también se corrigió en la entrega (`408e6d3`). Suite completa: 23 897 pasan, 0 fallan y 95 se saltan; E2E, 21 de 21. 017a unida a `main` el 04/12/2026 ([PR #32](https://github.com/brayanAndy1996/piscina/pull/32)). La 017 sigue en 🟨 (sin ✅): la 017b va en su propio PR, y el ✅ va al unir la última entrega.
  - **Estado de la 017b** (recuperaciones, criterios 23 a 42; DT-28 a DT-51; D-33 y P-1): construida el 05/12/2026, con la spec aprobada por Bryan (criterios 41 y 42, P-1, A5 a A9). Dos rondas adversariales ([`rondas.md`](017-dias-cierre-recuperacion/rondas.md)). La ronda 1 encontró una falla alta (A-1: la clase normal y la recuperación del mismo día, con una matrícula creada después de asignarla, chocaban con «una asistencia por día» y el alumno podía perder una clase pagada), que Bryan resolvió con D-33; y una media (M-2: la recuperación de un cierre anulado seguía ocupando su fecha), que se corrigió con la columna `vigente` (criterio 42). La ronda 2 no encontró fallas críticas ni altas; su media (M-1, dos faltas por una hora con P-1) y su baja (B-2, P-1 con una clase normal no incluida) se corrigieron en `525f45b`. Suite completa en `525f45b`: Vitest, 24 532 pasan, 0 fallan y 95 se saltan; E2E, 22 de 22; lint, prettier y tipos pasan. El retoque del revisor es `7a51caa`. 017b unida a `main` el 05/12/2026 ([PR #33](https://github.com/brayanAndy1996/piscina/pull/33)); con ella la 017 queda ✅.
  - **Deuda de la 017a** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31):
    - **S-3 (ronda 1, baja; sospecha no confirmada).** Los triggers `cierres_sin_superposicion`, `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` no toman bloqueo: solo la API los serializa con el consultivo de cierres (DT-4). Dos escrituras directas en la base, fuera de la API, podrían cruzarse (un cierre y una asistencia, o dos cierres superpuestos, a la vez). En la 017b estos triggers se reescriben y se suman los de las recuperaciones (ver «Deuda de la 017b»).
    - **Fechas duplicadas.** `backend/src/modulos/cierres/dominio/calendario.ts` repite `medianocheUtc`, `sumarDias`, `diasEntre`, `sumarDiasAcotado` y `FECHA_MINIMA`/`FECHA_MAXIMA` de `clases-particulares/dominio/horario.ts`. Propuesta: moverlas a `backend/src/comun/fechas/`.
    - **Enlace a las particulares (DT-26).** El detalle del cierre enlaza las particulares afectadas a la lista de **/panel/clases-particulares**, y no al «Reprogramar» de cada una, porque la 016 no tiene enlaces profundos.
    - **Predicado repetido.** El predicado «RESERVADA que ocupa cupo» de `cierres/lectura.ts` repite el de `matriculas/ocupacion.ts`; si uno cambia, el otro se desfasa.
    - **`GET /api/cierres?academiaId=…` responde 400.** Es deliberado y seguro: el esquema es estricto, y un `academiaId` de más no cambia nada.
    - **Previa a la 017, de `main`.** `scripts/test/integracion/migraciones.test.mjs` ejecuta la semilla y escribe el comprobante de ejemplo en `backend/almacenamiento/`, contra el criterio 63 de la 005. Los proyectos `scripts*` de `vitest.config.mts` no fijan `ALMACEN_DIRECTORIO`, y los de backend sí.
    - **Proceso.** El commit `89a7bc6` («Pruebas protegidas (017): A4…») incluyó por error una primera versión de la semilla de cierres en `backend/prisma/seed.ts`, que `93447ab` reemplazó. Once commits publicados de la 017 llevan la atribución «Claude Sonnet 5.5» en lugar de Opus; no se reescriben (nada de `--force`). En adelante, los commits «Pruebas protegidas» llevan solo pruebas.
  - **A1 de la 017b.** La segunda parte de A1, sumar `recuperaciones_cierre` a las listas exactas, está en `2ea36f6`.
  - **Deuda de la 017b** (rondas 1 y 2; las medias y las bajas no abren ronda, D-31):
    - **B-3 (ronda 1, baja, sospecha no confirmada).** Los triggers nuevos (`recuperaciones_cierre_coherente`, la nueva versión de `cierres_sin_superposicion` y `cierres_anulacion_sin_asistencias`) no toman bloqueo, igual que S-3: dos escrituras directas en la base, fuera de la API, podrían cruzarse. Por la API manda el consultivo de cierres (DT-4).
    - **Sospecha de la ronda 2 (baja, no confirmada).** Una inserción directa en la base de una recuperación a la vez que se anula su cierre, en READ COMMITTED, podría dejar `vigente = true` con el cierre `ANULADO`. Por la API no pasa: asignar y anular toman el mismo consultivo exclusivo.
    - **Invariante de `vigente` y contexto de la academia.** `vigente` debe ser verdadero si y solo si el cierre está `VIGENTE`. La anulación lo mantiene con el trigger `recuperaciones_cierre_al_anular`, que escribe bajo la RLS de la academia. La API siempre fija ese contexto; la base no lo comprueba al confirmar.
    - **Respuestas en las pruebas de cruce (por revisar).** `backend/test/utilidades/escenario-clases-particulares.ts` y `backend/test/integracion/cierres/concurrencia.test.ts` usan `retenerPersona` y `cruce`, y podrían suponer el orden de las respuestas. Hay que revisar si alguna prueba de la 009 o de la 017a depende de ese orden.
    - **Comentario de la semilla (baja, cosmética).** `backend/prisma/seed.ts` dice «Falta definir» para las clases sin recuperación, pero la web dice «Recuperación por definir». Corregir el comentario la próxima vez que se toque la semilla.
    - **Correcciones de la ronda 2.** M-1 y B-2 se corrigieron en `525f45b`; los retoques del revisor, en `7a51caa`.
- **018:** HU-35, HU-36, RN-23, RN-24. Lo crítico: aforo y descuento de clases recuperables.
  - Estado: la 018a construida el 05/12/2026, con la spec aprobada por Bryan ese día (DR-1 a DR-14; A1 y A2; DT-1 a DT-24 del plan), en [`specs/018-clases-recuperables/`](018-clases-recuperables/spec.md). Unida a `main` en el PR #35 (f33ed15). Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](018-clases-recuperables/rondas.md)): M-1 (media) y B-2 (baja) quedan como deuda, y B-1 (baja: la alumna de la semilla con la mensualidad vencida) se corrigió en `9e30700`. La revisión se corrigió en `10c3911`. Suite completa en `9e30700`: Vitest, 25 019 pasan, 0 fallan y 95 se saltan; E2E, 23 de 23; lint, prettier y tipos pasan. La 018b (agenda, criterios 19 a 43) entró en su propio PR, que es la última entrega de la 018: quedó unida a `main` el 06/12/2026 en el [PR #36](https://github.com/brayanAndy1996/piscina/pull/36) (`a4214f9`), y con ella la 018 queda completa (✅).
  - **Deuda de la 018a** (ronda adversarial y revisión; las medias y las bajas no abren ronda, D-31):
    - **M-1 (ronda 1, media).** Una matrícula `FINALIZADA` puede cambiar `clases_usadas` o `estado` por escritura directa en la base después de habilitar. Rompe la defensa en la base de DT-18 («la base impide habilitar más de lo no usado»). Ninguna ruta de la API lo hace: `clases_usadas` solo sube en la matrícula del día, y solo el cierre de mes pasa una matrícula a `FINALIZADA`. Propuesta: un trigger en `matriculas` que rechace con 23514 cambiar el estado de una `FINALIZADA` o su `clases_usadas`, al menos mientras tenga una habilitación `VIGENTE`.
    - **B-2 (ronda 1, baja).** El escaneo de un alumno `INACTIVO` devuelve `recuperables` en los `detalles` del 409 `ALUMNO_INACTIVO`. Cumple la letra del criterio 12, pero recepción ve «Recuperables: 2» de un alumno que no puede usarlas (DR-8). Propuesta: omitir la clave con ese código.
    - **Aviso para la 018b (sospecha, no es falla de la 018a).** Una habilitación `VIGENTE` cuya fecha límite ya pasó sigue dando `YA_HABILITADAS` para su matrícula, y para habilitar otra hay que anularla. Con un uso ya no se puede anular (`RECUPERABLES_CON_USO`), así que las no usadas que quedan de ese mes se pierden. Es coherente con DR-4, pero Bryan debe saberlo antes de la 018b.
    - **Sugerencias del revisor no aplicadas (bajas).** Mapear explícitamente el segundo 23505 del reintento de habilitar (hoy se relanza tal cual); validar la cantidad en el cliente; explicar en la ficha por qué no aparece «Habilitar». Las aplicadas están en `10c3911`.
  - **Estado de la 018b** (agenda de recuperación, criterios 19 a 43; [`specs/018-clases-recuperables/`](018-clases-recuperables/spec.md)): implementada el 06/12/2026. Pasó dos rondas de ataque ([`rondas.md`](018-clases-recuperables/rondas.md)): la ronda 1 encontró F1 (alta), F2 (media) y B1 (baja), y las tres se corrigieron; la ronda 2 no encontró fallas críticas ni altas. La revisión no tuvo bloqueantes y se corrigió en `da30c36`, `25dbfd8`, `86d0c3d` y `539548d`. La suite completa, el lint y los tipos están en verde (T38). Quedó unida a `main` el 06/12/2026 en el [PR #36](https://github.com/brayanAndy1996/piscina/pull/36) (`a4214f9`), y con ella la 018 queda completa (✅).
  - **Deuda de la 018b** (ataque y revisión; las medias y las bajas no abren ronda, D-31):
    - **M1 (ronda 2, media).** Recepción ve la agendada cancelada por un cierre como «Cancelada», sin el motivo «Cierre del …», que queda en `motivo_cancelacion` y en la auditoría. Mostrarlo en la ficha, solo en el detalle de recepción y no en el panel del alumno, queda como deuda.
    - **B1 (ronda 2, baja).** La agendada de una habilitación anulada sigue ocupando su día y su lugar hasta que termina ese día (aclarado en DT-26 de `plan.md`). Va hacia el lado conservador: nunca pasa del aforo. El código no cambia.
    - **Sugerencias del revisor no aplicadas.** S-4 se corrigió en el plan, así que no es deuda de código. Quedan S-6 (una consulta de detalle por habilitación), S-7 (`horaSchema` copiado), S-8 (la llave con índice en `MisRecuperaciones`) y S-9 (el bloqueo previo al rechazo del cierre).
    - **Observación de la semilla (ronda 2, sin falla).** La semilla no resta las reservas de D-06 ni otras agendadas al elegir la clase. Con los datos de ejemplo no se nota; solo se notaría si alguien llena una clase de ejemplo. Sin cambio.
    - **Riesgo aceptado por Bryan (06/12/2026).** La unidad devuelta por un cierre que cae en la última ocurrencia posible antes de la fecha límite no tiene día para usarla: con un uso, anular responde `RECUPERABLES_CON_USO`, y habilitar otra, `YA_HABILITADAS`. Mejora posible: que el administrador amplíe la fecha límite con motivo y auditoría. Queda en «Riesgos aceptados» de `spec.md`.
- **019:** HU-39, RN-31, RN-35, D-02. Lo crítico: el egreso de caja.
  - Estado: unida a `main` el 07/12/2026 en el [PR #37](https://github.com/brayanAndy1996/piscina/pull/37) (`7b649aa`), con la integración continua en verde. Construida el 07/12/2026, con la spec aprobada por Bryan ese día (DR-1 a DR-11 como se propusieron; A1, A2 y A3; DT-1
    a DT-28 del plan), en [`specs/019-pagos-entrenadores/`](019-pagos-entrenadores/spec.md). El pago desde caja usa
    `registrarEgresoEnCajaAbierta`, con los criterios 19 a 22 de 006 (no entra a una caja cerrada ni de otro día, no supera el
    efectivo, es idempotente con clave) y la caja al final del orden de bloqueos. La 019 amplió el `CHECK` de los egresos de
    `movimientos_caja` (`movimientos_caja_egreso_coherente`), que ahora admite `EGRESO_MENOR` y `PAGO_ENTRENADOR`, en vez de solo
    `EGRESO_MENOR`. Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](019-pagos-entrenadores/rondas.md)): R1-1
    (media) se corrigió en `16a8178`, y R1-2 (baja) queda como deuda. La revisión no tuvo bloqueantes. Suite completa en
    `65754ec`: Vitest, 26 633 pasan, 2 fallan y 96 se saltan; los 2 fallos eran dos pruebas no protegidas del frontend que fijan
    la lista exacta de opciones del inicio (`Carnet.test.tsx` y `Planes.test.tsx`), corregidas en `e7a3598` (60 de 60 al repetir
    esos dos archivos). E2E, 25 de 25; lint, prettier y tipos pasan. Las 96 omitidas son condicionales al entorno (corren en
    Docker y en la integración continua). A3 (aprobado por Bryan el 07/12/2026, commit `1265254`): en la integración continua del PR #37 el dueño de la base es superusuario, PostgreSQL no le aplica la RLS y dos pruebas de RLS de `modelo-tabla.test.ts` fallaban solo como propietario; esa variante ahora se salta cuando `esSuperusuario()` es verdadero, y ninguna aserción cambió. Regla para las historias siguientes: una prueba de RLS «como propietario» debe saltarse cuando `esSuperusuario()` es verdadero. La 019 queda en 🟨 (sin ✅): el ✅ va al unir su PR.
  - **Deuda de la 019** (ataque, revisión y decisiones; las medias y las bajas no abren ronda, D-31):
    - **R1-2 (ronda 1, baja).** «Ahora» se lee antes de bloquear la caja: un pago desde caja que espera ese bloqueo justo en la
      medianoche de Lima entra a la caja de ayer (201 con `fechaPago` de ayer) en vez de responder 409 `CAJA_DE_OTRO_DIA`. No
      descuadra la caja: el egreso, el pago y `registrado_en` quedan coherentes entre sí, en la caja que seguía abierta y dentro
      de su efectivo. Es el mismo patrón que la ruta de egresos de la 006. Queda como riesgo aceptado en «Riesgos aceptados» de
      `spec.md`.
    - **DT-26 (baja).** Acotar `ticketSchema.concepto` a los conceptos de ingreso: `PaginaTicket.tsx` suma la etiqueta de
      `PAGO_ENTRENADOR` porque el contrato del ticket acepta todos los conceptos de la caja.
    - **Recibo en PDF del pago (DR-8, opcional en HU-39).** Queda pendiente, junto con el R14 exportable (Fase 3).
    - **Observación de la ronda 1 (sin falla).** La base confía en la app para `registrado_por`, `anulado_por` y
      `registrado_en`: el rol de la app podría insertar un pago con otro usuario de la academia como registrante, o con fechas
      lejanas dentro de los `CHECK`. La spec no lo exige y por la API no se llega. Sin cambio.
    - **Sugerencias de la revisión no aplicadas (bajas).** V-5: mover `pagos-entrenadores-extra/` a un nombre normal. V-6:
      `concepto::text` de más en el SELECT del ingreso. V-7: validación doble en `registrarEgresoEnCajaAbierta`. V-8: la regex
      `AAAA-MM` repetida en el frontend, y el aviso de DR-6, que acepta `0000-01`. V-9: la celda «Sin comprobante» del pago en el
      PDF del cierre. V-11: `hoy` fijo al abrir el diálogo.
- **020:** HU-38, RN-30. Lo crítico: aforo y descuento del plan.
  - Estado: unida a `main` el 09/12/2026 en el [PR #44](https://github.com/brayanAndy1996/piscina/pull/44) (`b537b6f`), con la integración continua en verde. Implementada el 08/12/2026, en [`specs/020-asistencia-otro-horario/`](020-asistencia-otro-horario/spec.md). Spec aprobada por Bryan ese día (DR-1 a DR-12, tal como se propusieron; DT-1 a DT-17 de `plan.md`), y pruebas protegidas A1 a A6, también aprobadas ese día. Una ronda adversarial sin fallas críticas ni altas ([`rondas.md`](020-asistencia-otro-horario/rondas.md)). Suite completa en verde: Vitest, 27 163 pruebas pasan y 96 se omiten; E2E, 154.
  - **Deuda de la 020** (ataque y revisión; las medias y las bajas no abren ronda, D-31):
    - **R1-1 (ronda 1, baja).** Un alumno autorizado hoy en C cuenta dos veces si ese mismo día se cambia su horario a C: el cambio responde `SIN_CUPO` aunque cabría. Es conservador: nunca deja pasar el aforo, y se resuelve a medianoche. Arreglo posible: en `contarExcepcionesPorFecha` no contar la `FUERA_HORARIO` de un alumno cuya matrícula del mes ya incluye la clase.
    - **R1-2 (ronda 1, baja, sin reproducir).** Tras un error de red, el diálogo conserva la clave (DT-11) aunque cambie la clase elegida; si el primer envío se registró, el segundo recibe `CLAVE_YA_USADA`. No duplica nada. Arreglo posible: clave nueva al cambiar la clase o el motivo.
    - **R1-3 (ronda 1, baja, sin reproducir).** Si llega otro escaneo mientras el diálogo envía, el diálogo se desmonta: la autorización se registra, pero su tarjeta verde no se muestra. No duplica nada.
    - **Rev-2.** Import profundo de `sumarDias` en `backend/src/modulos/matriculas/ocupacion.ts:4`.
    - **Rev-3.** `autorizacion.service.ts` importa `contar`, `datosDeLaClase` y `ClasesDeLaMatricula` de `marcado.service`; deberían ir a un módulo compartido.
    - **Rev-4.** La tarjeta de `ASISTENCIA_YA_REGISTRADA` puede mostrar la recuperación en vez de la asistencia que causó el rechazo.
  - Los riesgos aceptados (una clase llena hasta el fin del día, un ausente que no libera su lugar, la base que no impide una `FUERA_HORARIO` incoherente) están en «Riesgos aceptados» de `spec.md`.
- **021 · Diseño visual, pantallas adaptables y animaciones.** RNF de usabilidad; fuera de la ruta crítica (apariencia).
  Guía de estilo aprobada por Bryan el 08/12/2026: interfaz suave con toques neumórficos, aqua `#2EC4C6` para acentos y
  aqua profundo `#0B7A7E` para botones, azul noche `#0F2A43` para el texto, Plus Jakarta Sans, contraste WCAG AA. Todos
  los módulos en PC, tablet y celular; animaciones cortas que se apagan con `prefers-reduced-motion`. Solo el logo y el
  nombre por academia (el color por academia, más adelante); sin modo oscuro por ahora. Referencia en
  [`specs/021-diseno-visual/referencia/`](021-diseno-visual/referencia/). No cambia la API ni la lógica: las pruebas
  existentes deben seguir pasando sin tocarlas.
  - **Estado:** 021a construida el 08/12/2026 y unida a main ([PR #41](https://github.com/brayanAndy1996/piscina/pull/41)); 021b-1 (inicio de recepción, caja, pagos, ticket y solicitudes) construida el 09/12/2026 y unida a main ([PR #43](https://github.com/brayanAndy1996/piscina/pull/43)), con la spec en [`spec-021b.md`](021-diseno-visual/spec-021b.md); 021b-2 (alumnos, ficha, mensualidades y clases particulares) construida el 09/12/2026 y unida a main ([PR #46](https://github.com/brayanAndy1996/piscina/pull/46)), con lo que la 021b queda terminada; 021c (celular del alumno, del entrenador y asistencia) construida el 09/12/2026, con la spec en [`spec-021c.md`](021-diseno-visual/spec-021c.md) y unida a main ([PR #47](https://github.com/brayanAndy1996/piscina/pull/47)); cierra las deudas M3 («Menú» a la izquierda en el celular), los `incomplete` de `axe` en mi-horario, las guías del inicio del alumno y del entrenador, y `outline-2`/`text-white` en sus pantallas; sus deudas menores están al final de [`tasks-021c.md`](021-diseno-visual/tasks-021c.md). 021d (páginas públicas, ingreso, inscripción, seguimiento y plataforma) construida el 09/12/2026, con la spec en [`spec-021d.md`](021-diseno-visual/spec-021d.md), y unida a main ([PR #48](https://github.com/brayanAndy1996/piscina/pull/48)), que también corrige la sección de «Mi asistencia» empujada por el carnet y dos pruebas de la 021c que dependían de la hora (dejaban `main` en rojo tras el PR #47); cierra `outline-2`/`text-white` en sus pantallas, corrige el foco del teclado en las páginas públicas (DT-71) y la siembra de capturas ya no agota el límite de inscripciones públicas que usa la 021b-1; sus deudas menores están al final de [`tasks-021d.md`](021-diseno-visual/tasks-021d.md). La guía de uso decía «Panel → Mi carnet» y «Panel → Mi horario»; la 021e la revisó. Deuda anotada en la revisión de la 021b-2: alguna prueba rápida (probablemente de `backend-unit`) parece crear y borrar una carpeta en `backend/almacenamiento/academias`, contra el criterio 63 de la 005; sin archivos nuevos, falta confirmarlo. Trae la base visual, el marco y el menú por rol, el marco público, las capturas y la verificación E2E con `axe` (criterios 1 a 50 de [`spec.md`](021-diseno-visual/spec.md); tareas en [`tasks.md`](021-diseno-visual/tasks.md)).
  - **021e:** construida el 10/12/2026 y unida a main ([PR #49](https://github.com/brayanAndy1996/piscina/pull/49)), con lo que la historia 021 queda terminada (administración, configuración, retiro del puente, botón propio para el control de archivo y revisión de la guía de uso; aprobada el 09/12/2026, con la spec en [`spec-021e.md`](021-diseno-visual/spec-021e.md)).
  - **Deudas de la 021a** (revisión y T14; las medias y las bajas no abren ronda, D-31):
    - Fallas de `axe` que ya existían, anotadas para la entrega de cada pantalla: `label-content-name-mismatch` en solicitudes y pagos, y `heading-order` en caja, caja-detalle, caja-egreso y caja-secretaria → 021b; incompletos en mi-horario → 021c; `label-content-name-mismatch` en clases y cierres → 021e (cerrada en la 021e).
    - Las pantallas no migradas conservan `focus-visible:outline-2` y `text-white` sueltos. Cada entrega los cambió; la 021e lo cierra con el criterio 194 (no queda ninguno en `frontend/src`).
    - **M3 (menor, → 021c).** En el celular, el orden de Tab («Menú» antes que «Inicio») no coincide con el orden visual.
    - **M7 (menor; excepción al criterio 39).** `main#contenido` no muestra anillo de foco a propósito: recibe el foco solo con «Saltar al contenido».
    - **M8 (menor).** `display: contents` en un `nav` con nombre (`.menu-opciones`) puede hacer que Safari antiguo pierda esa región.
    - **Guías.** La guía local y la guía de uso describen el inicio del panel con tarjetas, que la 021a quitó (DR-13). Cada entrega corrige la guía de su inicio (021b para recepción; 021c para alumno y entrenador), y la 021e revisó la guía de uso y la guía local.
  - **Deudas de la 021e** (media o baja: no abren ronda, D-31; detalle en [`spec-021e.md`](021-diseno-visual/spec-021e.md#deudas)):
    - Los campos de Configuración no quedan alineados a 768 px.
    - `TarjetaCentrada` tiene la opción `ancho="md"`, pero ninguna pantalla la usa.
    - La comprobación de «tapado» en E2E solo mira el centro del control.
    - La captura `inscripcion-mes` se omite: la ventana de renovación estaba cerrada.
    - La cookie de recepción que deja la siembra E2E oculta el límite 429.
    - La insignia «Llena» no tiene prueba E2E.
    - `npm test` en la raíz se cuelga en el contenedor de la nube. La suite se corrió por partes, y la integración del backend no terminó allí: queda para la integración continua.
    - El caso de «Registrar asistencia» para un alumno bloqueado pasa a la spec 009.
    - Las pruebas de rol y RLS con `SET ROLE` se saltan en la nube por falta de `CREATEROLE`; corren en la integración continua y en Docker.
- **022 · Logo de la academia.** DR-10 de la 021: subida de archivos, dirección pública y aislamiento entre academias. Se puede hacer en cualquier momento después de la 021a.
  - 🟨 **Spec aprobada por Bryan el 16/12/2026** (PQ-1 a PQ-7 con las propuestas): [`specs/022-logo-academia/`](022-logo-academia/spec.md). Dos entregas:
    022a (en parte crítica: tabla `logos_academia`, `PUT`, `DELETE` y `GET /api/configuracion/logo`, dirección pública
    `GET /api/a/{nombreCorto}/logo` y el logo en la cabecera del panel, las páginas públicas y el ingreso) y 022b (no
    crítica: carnet y ticket, aprobada por Bryan en PQ-1 y DR-1). Preguntas PQ-1 a PQ-7 en la spec.
  - **022a unida a `main` el 17/12/2026** (PR 60). Las pruebas protegidas (T3 a T7) pasan, la CI del PR está en verde en Linux, Windows, integración 1 a 4 y pruebas protegidas (criterio 36), y la ronda 1 del ataque no tuvo fallas críticas ni altas. La suite local de T21 estaba en verde en las carpetas que lista [`tasks.md`](022-logo-academia/tasks.md).
  - **022b unida a `main` el 18/12/2026** (PR 61, CI en verde); con ella la 022 queda ✅. El logo va en el carnet, en pantalla y en el PDF (criterios 31 y 32), y en el ticket impreso (criterio 33, que cambia DR-8 de la 021). La revisión (T27) no tuvo hallazgos críticos, altos ni medios, y la suite local de la 022b está en verde.
  - **Deuda de la 022a** (ronda 1 del ataque y revisión, 17/12/2026; las medias y las bajas no abren ronda, D-31; el detalle de la ronda está en [`rondas.md`](022-logo-academia/rondas.md)):
    - **R1-1 (media).** Con una cookie de `ADMIN` o `SECRETARIA`, la dirección pública del logo se salta el límite de 120 por minuto: la exención `esDeRecepcion` de `proteccion-de-prefijos.ts` no excluye la regla `logo`. Contradice los criterios 14 y 18, y añade una consulta a la base por carga. Arreglo: excluir la regla `logo` de esa exención.
    - **R1-2 (baja).** Un `GET` en vuelo durante un cambio de logo devuelve 404. Arreglo: releer la fila una vez si `leer` falla.
    - **R1-3 (baja).** Un `DELETE /api/configuracion/logo` con un cuerpo que no es JSON devuelve 400 o 413 (criterio 12). Arreglo: añadir `DELETE /configuracion/logo` a `noLeerCuerpoEn` en `backend/src/crear-app.ts`.
    - **B-1 (baja, revisión).** La vista previa no avisa de un logo muy alargado, que piden los «Casos límite» de la spec (`frontend/src/modulos/configuracion/SeccionLogo.tsx`, líneas 22 a 27 y 199). Propuesta: un aviso si la proporción pasa de 4:1.
    - **B-2 (baja, revisión).** `comprobarActorVigente` de `backend/src/modulos/configuracion/logo.service.ts` duplica `bloquearActorVigente` de `modulos/autenticacion/actor-vigente.ts`.
    - **B-3 (baja, revisión).** `olvidarVersionesDeLogo` de `frontend/src/lib/logo.ts` es una exportación solo para las pruebas.
    - **B-4 (baja, revisión; aceptable).** El `HEAD` del logo lee el archivo completo. El PNG guardado mide 512 píxeles como mucho.
  - **Deuda de la 022b** (revisión, 17/12/2026; baja, no abre ronda, D-31):
    - **B-5 (baja, revisión de la 022b).** `dibujarLogo` en `backend/src/modulos/alumnos/pdf/carnet-pdf.ts` (aprox. 64 a 73) solo captura los errores síncronos de `doc.image`. No es alcanzable porque el logo siempre se recodifica con `sharp`.
    - **B-6 (baja, revisión de la 022b).** Las pruebas del PDF usan PNG RGB. Falta un caso RGBA con transparencia, que es lo que se guarda (DT-3). Se probó a mano y funciona.
    - **Hueco E2E (baja).** Ningún E2E cubre el logo en el carnet ni en el ticket. Lo cubren las pruebas de Vitest de la web (`frontend/src/modulos/carnet/LogoEnCarnet.test.tsx` y `frontend/src/modulos/pagos/LogoEnTicket.test.tsx`) y las del PDF del carnet.
- **026 · Pruebas de carga y dimensionamiento del servidor.** RNF-02, D-21, D-23, D-26 y la elección del hosting de la
  014b. Fuera de la ruta crítica: no cambia reglas de negocio, solo mide. Va como 026 porque la 024 y la 025 ya están
  reservadas en la rama de la 023 (decidido por Bryan el 11/12/2026). No depende de la 021, la 022 ni la 023, y puede
  especificarse y construirse en paralelo.
  - Objetivo: saber si el sistema aguanta unos 2 000 alumnos repartidos en 3 a 5 academias y sacar cifras (CPU, memoria,
    conexiones a PostgreSQL, latencias p95 y p99) para dimensionar el hosting.
  - Estado: spec aprobada por Bryan el 11/12/2026 (k6, DR-1; P-2 a P-11 con la propuesta), en
    [`specs/026-pruebas-de-carga/`](026-pruebas-de-carga/spec.md). Tres entregas:
    - **026a** (base de carga, siembra, lanzador, escenario de QR e informe): terminada. La medición en la nube cumple
      las metas del QR (`qr-nominal`, `qr-pico` y `qr-spike`, sin hallazgos), y `salud` también. Informe:
      [`informes/2026-12-11-026a-nube.md`](026-pruebas-de-carga/informes/2026-12-11-026a-nube.md). Guía:
      [`docs/guia-carga.md`](../docs/guia-carga.md). Falta repetir `qr-pico` en Windows con Docker (DR-9), que no
      bloquea la entrega.
    - **026b** (resto de escenarios y dimensionamiento): medida en la nube, con informe versionado:
      [`informes/2026-12-12-026b-nube.md`](026-pruebas-de-carga/informes/2026-12-12-026b-nube.md). Cubre la carga mixta y
      las subidas con 4 y con 2 núcleos, el estrés (capacidad ×40 con 4 núcleos y ×10 con 2), `misma-ip` y `tareas`.
      Quedan por incluir las cifras de los demás escenarios, del barrido de pool e hilos y de la corrida de 3 academias,
      y la corrida en Windows (T25). Hallazgos: H-4 (media propuesta; la parte del QR está por confirmar como alta;
      Bryan decidió no abrir historia para limitar las imágenes en paralelo), H-5 (ver la 027) y H-6 (baja).
    - **026a y 026b** unidas a main el 14/12/2026 junto con la 027 ([PR #53](https://github.com/brayanAndy1996/piscina/pull/53)).
    - **026c** (repetición): pendiente; T30 (deuda del arnés) ya está hecha. Se repite la medición cuando la 022 esté
      unida a `main` (la 021 y la 023 ya lo están). La repetición suma la dirección pública del logo,
      `GET /api/a/{nombreCorto}/logo` (criterio 35 de la 022).
    - Decisión de Bryan (11/12): repetir con 5 000 y 10 000 alumnos cuando el sistema llegue a unos 3 000 alumnos reales.
    - Deuda baja de la segunda revisión (no abre historia): (1) `qrCabeEnLaFranja` usa la duración de toda la corrida, no
      la del flujo de QR: es conservadora a propósito (DT-45) y podría afinarse; (2) el aviso de QR no verificada dice «no
      había una clase en curso con tiempo» y no distingue «clase sin tiempo suficiente» de «QR de hoy ya gastado»; (3)
      `ESCALONES_DEL_ESTRES` tiene dos formas (un número en `perfiles.mjs` y una lista en `mixto.js` y `corte.mjs`); (4) en
      `medir-tareas.ts` el límite de 200 filas cubre `SUBIENDO` y `ELIMINADA`, pero la limpieza procesa `ELIMINADA` y
      `DESCARTADA`; (5) el aviso de menos de 100 muestras solo sale en el informe, no en la consola; (6) el rótulo «medidas
      en el servidor» del informe es engañoso: las latencias son de k6, desde el cliente.
    Las fallas que encuentre abren historias aparte.
- **027 · Límite de peticiones detrás del proxy.** Unida a main el 14/12/2026 ([PR #53](https://github.com/brayanAndy1996/piscina/pull/53)), tras dos rondas adversariales (criterios 31 y 32 nuevos). RNF-03, RNF-04, HU-01, HU-05, D-05, D-21. Ruta crítica: autenticación
  (bloqueo tras intentos fallidos) y entradas públicas. Abierta por Bryan el 11/12/2026 a partir del plan de la 026.
  - Problema: la API no tiene `trust proxy` e ignora `X-Forwarded-For`. Detrás del proxy inverso del hosting, todas las
    peticiones llegan con la misma IP, así que toda la instalación compartiría el límite de 10 ingresos por minuto y de
    10 envíos del formulario público por hora. Además, los contadores de `@nestjs/throttler` están en memoria y son por
    instancia. Probablemente bloquea la salida a producción. `docs/arquitectura.md` lo advertía antes de la 027.
  - Especificada en [`027-limite-peticiones-proxy/`](027-limite-peticiones-proxy/spec.md) y aprobada por Bryan el
    13/12/2026 (P-1 a P-8 con las propuestas): `PROXIES_DE_CONFIANZA` por `.env` (vacía, como hoy), IP real solo desde
    `X-Forwarded-For` de derecha a izquierda, ingreso a una academia con 60 peticiones y 10 fallos por minuto por
    conexión (IPv6 por /64), contadores en memoria con un solo VPS (compartidos, en una historia aparte) y una línea de
    registro por bloqueo. Construida: la revisión (T13), la corrida de carga (T11) y la documentación (T14) están hechas. La
    corrida de `misma-ip` en la nube, directa y con `--detras-de-proxy` (criterios 27 a 30), cumple: código de salida 0,
    todas las fases coinciden y ninguna respuesta 5xx. H-5 queda resuelto por la 027
    ([informe](027-limite-peticiones-proxy/informes/2026-12-13-027-nube.md)). Falta el PR a `main`, donde la historia pasa a
    ✅; hasta entonces la fila sigue en 🟨.
  - Confirmada por la 026b (H-5, severidad alta propuesta): una misma IP deja pasar 10 de 30 ingresos por minuto y, con
    `X-Forwarded-For` distintos, igual. Informe: [`026-pruebas-de-carga/informes/2026-12-12-026b-nube.md`](026-pruebas-de-carga/informes/2026-12-12-026b-nube.md).
    No abre otra historia.
  - Deuda de la 027 (rondas 1 y 2 del ataque y revisión; las medias y las bajas no abren ronda, D-31; el detalle está en
    [`rondas.md`](027-limite-peticiones-proxy/rondas.md) y en [`plan.md`](027-limite-peticiones-proxy/plan.md), «Deuda»).
    Los hallazgos bajos de la revisión B-1 y B-2 ya están corregidos en el texto de `spec.md` y `plan.md`.
    - **F-3.** Un elemento vacío en `X-Forwarded-For` (`ip, ` o `ip,,`), o una cabecera vacía, hace que Express salte esa
      posición y tome la siguiente hacia la izquierda, o el socket. Lo cubre el proxy, que nunca escribe un elemento vacío;
      la guía de despliegue lo dice.
    - **F-4.** Una lista que, sumada, confía en todo IPv4 (256 rangos /8) se acepta. Depende solo de quien configura: el
      mínimo por elemento (DT-3) no lo impide.
    - **F-5.** Una ráfaga de 15 ingresos correctos simultáneos deja la conexión 1 s en 429 sin ningún fallo, porque los
      ingresos en curso cuentan como fallos supuestos. Es de la familia del riesgo «Ráfaga de ingresos a la vez».
    - **S-1.** Docker publicando el puerto (`-p`) con `uniquelocal`: un cliente directo puede elegir su IP. Está en la guía
      de despliegue, sección 4.
    - **S-2.** Workers de Cloudflare de otra cuenta, sin verificar. Está en la guía de despliegue, sección 5.
    - **O-1 (= B-5).** Las líneas de `pino-http` guardan `X-Forwarded-For` cruda y la URL con el nombre corto.
      `backend/src/infraestructura/registro/opciones-registro.ts` no redacta esa cabecera. Existía antes de la 027.
    - **B-3.** Dos analizadores de IPv6: `ipv6ANumero` en `infraestructura/entorno/proxies-de-confianza.ts` y
      `expandirIPv6` en `comun/http/conexion.ts`. Conviene unirlos cuando se toque cualquiera de los dos.
    - **B-4.** `e2e/playwright.config.ts` no fija `PROXIES_DE_CONFIANZA` (sí fija `CORREO_PROVEEDOR`): las E2E valen lo que
      tenga el `.env`.
    - **Pruebas que no corren en la nube.** Según la verificación de T13, 92 pruebas de rol y RLS se omiten en la nube. El
      código las salta cuando el dueño de la base de pruebas no puede tomar el rol `aquagestion_app` (`SET ROLE` exige ser
      superusuario o miembro del rol; en la nube no lo es). Deben verse en la integración continua o en Docker.

## Mejoras posteriores al MVP de recepción

| N.º | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 023 | Pago por Yape desde recepción y datos de pago al inscribirse | Sí (023a) / en parte (023b) | ✅ |
| 024 | Crear una clase en varios días | En parte | ✅ |
| 025 | Lista de alumnos con filtros | Sí | ✅ |
| 028 | Correo desactivado hasta tener proveedor | No | ✅ |
| 029 | Lote de ajustes de las pruebas del 18/12/2026 (D-38) | Sí (cambio 2) | ✅ |
| 030a | Caja por turnos: la caja de cada persona | Sí | ✅ (PR #64) |
| 030b | Caja por turnos: resumen del día | En parte | ✅ (PR #65) |
| 031a | Inscripción anticipada: vigencia de las clases | Sí | ✅ (031a unida en el PR #66) |
| 031b | Inscripción anticipada: apertura del mes siguiente | Sí | ✅ (PR #67, con la 031 completa) |

### Notas

- **023 · Pago por Yape desde recepción y datos de pago al inscribirse.** HU-07 a HU-09, RN-04, RN-28, D-04, D-08,
  **D-34** (cambia la DR-7 de la 007) y **D-35**.
  - Estado: **✅ unida a `main`.** La 023a se unió con el PR #51 y la 023b con el PR #52 (11/12/2026). La spec, en
    [`specs/023-yape-recepcion-datos-pago/`](023-yape-recepcion-datos-pago/spec.md), está aprobada desde el 10/12/2026
    (P1 a P8, P-1 como DR-11 y DT-3, aprobados por Bryan ese día). Dos entregas desde esa carpeta:
    - **023a · recepción registra el Yape o la transferencia** (ruta crítica, criterios 1 a 23):
      `PUT /api/solicitudes/{id}/comprobante` con la foto, pendiente en «Pagos por verificar», mismas reglas que el
      comprobante del enlace; la bandeja y la aprobación no cambian. Ronda adversarial 1 (10/12/2026, [`rondas.md`](023-yape-recepcion-datos-pago/rondas.md)): sin fallas críticas ni altas; no se abre otra ronda (D-31). Suite completa: Vitest 27 924 (27 828 pasan, 0 fallan, 96 saltadas por Windows y por CREATEROLE/superusuario en la nube); E2E 654, con 6 fallas de axe en `diseno.spec.ts` (021b-1, solicitudes) por el nombre accesible del botón nuevo, corregidas en `fc86808` y comprobadas (102 de 102 en ese bloque; la E2E de la 023 y la de descuentos pasan); lint, formato, tipos y pruebas protegidas intactas.
    - **023b · datos de pago al inscribirse y búsqueda** (criterios 24 a 38; ruta crítica en parte): WhatsApp de la academia en
      Datos de pago, enlace `wa.me` con el mensaje ya escrito (el sistema no envía nada, D-08 aclarada por D-34), datos de
      pago en la confirmación, el seguimiento y el correo, aclaración de la foto del formulario y búsqueda por código, DNI o
      nombre en Solicitudes. Ronda adversarial 1 (11/12/2026, [`rondas.md`](023-yape-recepcion-datos-pago/rondas.md)): sin
      fallas críticas ni altas; no se abre otra ronda (D-31). El revisor aprobó sin bloqueantes. Suite completa: Vitest
      27 990 (96 saltadas por privilegios o Windows, 0 fallas); E2E 654 de 654; lint, formato, tipos, build, pruebas
      protegidas intactas y sin secretos.
  - **DR-11 (antes P-1):** si el cliente tiene el DNI de un usuario del personal, el registro de recepción responde 409
    `DNI_DEL_PERSONAL` sin escribir; el comprobante público no cambia. Relacionada con la R2-1 de la 007b, que sigue
    pendiente para el enlace.
  - **Deuda de la 023a** (ronda 1 del ataque, 10/12/2026, y revisión; las medias y las bajas no abren ronda, D-31):
    - **R1-1 (baja).** Dos cabeceras `X-Pago-Datos` que Node une con «, » y forman un JSON válido se aceptan (201); el criterio 5 pide 400. Igual en la ruta pública de la 007b (deuda heredada). Arreglo: contar las apariciones con `req.headersDistinct` o `rawHeaders`.
    - **R1-2 (baja).** Si un reintento con la misma clave responde 200 con el pago ya `CONFIRMADO` o `RECHAZADO`, el diálogo sigue diciendo «Queda en Pagos por verificar». Arreglo: mostrar el estado real del pago.
    - **R1-3 (baja).** La fecha por omisión y la máxima del diálogo salen del reloj del navegador, no de la API (como en `DialogoCobrarClase`, `DialogoRenovar` y `useHoyEnLima` de caja). La API sigue decidiendo bien.
    - **Observación heredada:** un total de exactamente S/ 100000.00 no se puede registrar por comprobante (`montoSchema`).
    - **Comentario desactualizado:** `backend/src/modulos/pagos/comprobante-recepcion.service.ts`, línea 192, dice que una cabecera `X-Pago-Datos` repetida da 400; R1-1 muestra que no siempre. Ajustarlo al saldar R1-1.
    - **Rama sin prueba:** en `frontend/src/modulos/solicitudes/DialogoRegistrarComprobante.tsx`, la rama `puedeVerificar=false` no tiene prueba; hoy no se alcanza.
    - **Duplicación (DT-2):** la lógica del comprobante está repetida en `backend/src/modulos/pagos/comprobante.service.ts` y en la 016a. Refactorizar en una historia propia.
  - **Deuda de la 023b** (ronda 1 del ataque, 11/12/2026, y revisión; las medias y las bajas no abren ronda, D-31):
    - **R1-4 (baja).** La búsqueda por nombre no encuentra nombres guardados en NFD (letra y tilde por separado, por ejemplo al pegar «Begoña» desde otra aplicación): `translate` solo traduce las letras precompuestas. Se encuentra por código o DNI. Arreglo: `normalize(..., NFC)` antes del `translate`, o normalizar a NFC al guardar. Además, la normalización de `busqueda-solicitudes.ts` usa `toLowerCase` de JS y PostgreSQL `lower()` con collation C: pueden diferir en letras fuera del ASCII.
    - **Observación de enumeración por búsqueda (D-35, aceptada).** Con textos cortos y `estado=TODAS`, el administrador y la secretaria pueden llegar a solicitudes más allá del tope de 200. Esos roles ya ven esos datos; si se quiere limitar o auditar, lo decide Bryan.
    - **Menores del revisor, no aplicadas:**
      - (a) `DatosParaPagar` en `frontend/src/modulos/inscripcion/ConfirmacionInscripcion.tsx` (líneas 84 a 100): con WhatsApp pero sin Yape ni transferencia, muestra la sección «Paga con Yape o transferencia» sin datos, solo con el bloque de WhatsApp. En el seguimiento (`DatosDePagoDeLaAcademia`, en `SeccionComprobante.tsx`) pasa algo parecido: el aviso «La academia todavía no publicó sus datos de pago» sale junto al WhatsApp.
      - (b) La sección «Cómo pagar» de la confirmación tiene `aria-label="Cómo pagar"`, distinto de su `h2` visible («Paga con Yape o transferencia»). Conviene `aria-labelledby` apuntando al `h2`, y quizá `aria-live` para el aviso.
      - (c) `frontend/src/modulos/solicitudes/BuscadorDeSolicitudes.tsx`, línea 54: el margen fijo `sm:mt-[1.625rem]` debería ser `sm:items-end`.
    - **Hallazgo al cerrar (no es falla de ataque):** la semilla agrega el WhatsApp de ejemplo a `delfines` solo si la academia no tiene ninguno de los datos de pago de ejemplo (el `NOT EXISTS` mira todas las claves). Una base que ya tenía los de la 007b no lo recibe al repetir `npm run db:preparar`; el criterio 36 se cumple en una base nueva. La guía local lo dice. Decidir si se agrega aparte.
    - **Hallazgo al cerrar:** el correo `SEGUIMIENTO_SOLICITUD` recibe en `datos` el `monto`, `yapeNumero`, `yapeTitular` y `whatsappComprobantes`, pero la plantilla que los muestra no está en el repositorio: el único enviador es el simulado (D-19). Confirmar el texto cuando se elija el proveedor.
- **024 · Crear una clase en varios días.** HU-17, RN-09 a RN-11. En parte: el aforo (de 20 a 50) y el aislamiento entre
  academias; la pantalla no lo es.
  - Decidido por Bryan el 10/12/2026 (P15), punto de partida del especificador:
    - endpoint nuevo `POST /api/clases/lote` con `diasSemana[]` (de 1 a 7, sin repetidos) y los demás datos de la clase;
    - crea **una clase independiente por día**, con la misma hora para todas y una sola hora a la vez;
    - **todo o nada**, en una sola transacción: si un día choca, responde 409 nombrando ese día
      (`detalles: { diaSemana }`) y no crea ninguna;
    - solo al crear: editar sigue siendo clase por clase;
    - auditoría `CLASE_CREADA` por cada clase creada;
    - `POST /api/clases` (un solo día) queda intacto.
  - P1, DT-3 y DT-4 aprobados por Bryan el 11/12/2026 (la spec, en [`specs/024-clase-varios-dias/`](024-clase-varios-dias/spec.md)): si chocan varios días, se nombra el primero de lunes a domingo; sin clave de idempotencia; la web usa siempre el lote, también con un día.
  - Estado: **✅ unida a `main` con el PR #54** (11/12/2026). Trae `POST /api/clases/lote` con `crearClasesLoteSchema`, las casillas **Días** en «Nueva clase» y el aviso de una o varias clases. Commits: `05343f7` (pruebas en rojo), `454d64b` (backend), `1e7adef` y `3316c72` (web); `a5097a8` corrige una cifra de una prueba protegida (ver la ronda). Ronda adversarial 1 (11/12/2026, [`rondas.md`](024-clase-varios-dias/rondas.md)): sin fallas críticas ni altas; una baja, corregida en `3316c72` (dos envíos en el mismo ciclo de render mandaban dos `POST`). No se abre otra ronda (D-31). La CI del PR #54 pasó en Linux y Windows; la suite completa en la nube se registra al terminar.
  - **Deuda de la 024** (revisión y ronda 1 del ataque; las medias y las bajas no abren ronda, D-31):
    - **Menores del revisor, no aplicadas:**
      - (a) `backend/src/modulos/clases/clases.service.ts` repite el `INSERT` de clases (~:248 en `crear` y ~:313 en `crearLote`) y la lógica de error entre `errorDeEscritura` (~:401-418) y `errorDeEscrituraDeLote` (~:347-368).
      - (b) `frontend/src/modulos/clases/hooks.ts` (~:123-128) invalida la lista y la ocupación ante cualquier 409, incluido `ENTRENADOR_NO_VALIDO`. Es más amplio que el criterio 18 e inofensivo.
      - (c) Con elementos inválidos y repetidos a la vez (`[1, 1, 9]`) solo se informa el error del elemento (`diasSemana.2`), no el de los repetidos. Sigue siendo 400.
    - `POST /api/clases` ya no lo usa la web (DT-4 de 024): la pantalla llama siempre a `POST /api/clases/lote`. Sigue en la API, sin cambios (criterio 16).
- **025 · Lista de alumnos con filtros.** HU-13 (hoy, la pantalla «Alumnos y carnets»), matriz 2.1, RN-18 a RN-21,
  D-23, D-29, **D-35**. Ruta crítica: permisos, datos de
  menores y aislamiento.
  - Decidido por Bryan el 10/12/2026 (P9 a P14), punto de partida del especificador:
    - **P9, filtros:** búsqueda por DNI o nombre, estado del alumno, nivel, clase u horario, estado de la mensualidad
      (vigente, por vencer o vencida) y con o sin foto; 50 por página, ordenada por apellidos.
    - **P10:** la lista no muestra el DNI (se puede buscar por DNI).
    - **P11:** sin exportar a Excel (Fase 3).
    - **P12:** reemplaza la pantalla «Alumnos y carnets»; `POST /api/alumnos/buscar` se queda, porque lo usa la
      asistencia y lo fijan pruebas protegidas.
    - **P13:** menú «Acciones» por fila, con cinco acciones en diálogo (ver carnet, foto, renovar, cambiar horario y
      regenerar QR); el resto enlaza a su sección en `/panel/alumnos/:id`; las acciones se ocultan según los permisos.
    - **P14:** «desactivar alumno» no existe y no entra en esta historia.
    - Acceso: administrador y secretaria (`VER_CARNET` con alcance `TODO`); el Superadmin no (D-29); aislamiento con RLS
      (D-23).
    - **P16, alumnos de una clase:** en Clases, cada clase tiene «Ver alumnos (N)», que abre esta lista filtrada por esa
      clase (mismas columnas y acciones). Muestra a los inscritos del mes en curso con matrícula vigente y a los que
      tienen el cupo reservado con pago pendiente, marcados «Pago pendiente»; se puede cambiar al mes siguiente.
      Administrador y secretaria.
    - **P16, entrenador:** desde «Mi horario», el entrenador ve la lista de alumnos de **sus** clases (alcance
      `SUS_ALUMNOS`/`SUS_CLASES`): nombre, nivel y asistencia del día, sin datos médicos ni del apoderado, y nunca alumnos
      de clases de otro entrenador.
    - D-35: los nombres y apellidos del alumno, aunque sea menor, se muestran al personal; la ficha médica, el apoderado
      y los demás datos personales siguen protegidos. Cambia el criterio de la búsqueda de la 008 (DNI exacto o texto de
      3 a 60 caracteres, máximo 20), que se diseñó ocultando nombres.
  - Estado: ✅ **025a unida a `main` el 12/12/2026 (PR #55) y 025b unida el 12/12/2026 (PR #56).** Dos entregas desde
    [`specs/025-lista-alumnos/`](025-lista-alumnos/spec.md), aprobada por Bryan el 11/12/2026 (P-1 a P-6 tal como se
    propusieron): **025a** (criterios 1 a 24: la lista, la búsqueda, los filtros y el menú «Acciones») y **025b**
    (criterios 25 a 40: la vista por clase, «Ver alumnos (N)» y la asistencia de hoy del entrenador). Ronda adversarial 1
    de la 025a (11/12/2026, [`rondas.md`](025-lista-alumnos/rondas.md)): sin fallas críticas ni altas; la F1 (baja) se
    corrigió en `e825da0` y la F3 (media) en `b284d51`. No se abre otra ronda (D-31).
    Ronda adversarial 1 de la 025b (12/12/2026, sobre `e691fbc`, [`rondas.md`](025-lista-alumnos/rondas.md)): sin fallas
    críticas ni altas (R1-1 y R1-2, bajas); no se abre otra ronda (D-31). Las pruebas protegidas de la 025b se escribieron
    en rojo en `ec7f332`. `f3d16c0`, antes de la implementación, cambió cómo se obtienen los alumnos sembrados en
    `asistencia-de-hoy.test.ts` (un helper que lanza si falta, por `noUncheckedIndexedAccess`), sin cambiar lo que se prueba.
  - **Verificación de la 025b (12/12/2026):** Vitest 28 935 pasan, 0 fallan y 96 se omiten. Lint, formato, tipos, build y
    revisión de secretos: sin fallas. E2E: la corrida completa, antes de las correcciones de las siembras, dio 576 pasan,
    3 fallan y 83 no se corrieron a causa de las siembras. Después de esas correcciones pasan `asistencia-otro-horario`,
    `lista-por-clase` y el bloque 021c (84 de 84). **No hay una corrida completa de E2E posterior**, y las 3 fallas de la
    anterior no están identificadas: queda por confirmar antes de unir a `main`.
  - **Deuda de la 025a** (ronda 1 del ataque y revisión; las medias y las bajas no abren ronda, D-31):
    - **F2 (baja, criterio 1).** Con un cuerpo que no es JSON válido, el ALUMNO recibe 400 o 413 antes que 403; el
      criterio 1 pide 403 también con un cuerpo inválido. Viene del guard de permisos común y de
      `POST /api/alumnos/buscar` (008).
    - **Menores del revisor, no aplicados:**
      - (a) Los títulos de `backend/test/integracion/lista-alumnos/aislamiento.test.ts`, líneas 149 y 161, dicen «4
        alumnos», aunque el caso de texto parcial espera 3 en A y 2 en B (criterio 11; lo corrigió `6f02292`). Es una
        prueba protegida: el arreglo cambia solo el título.
      - (b) Observación del backend sobre el `ANALYZE` que prepara la prueba de 3 000 alumnos (`api.test.ts`,
        `analizarTablas`). La consulta que mide es compartida con la 010b.
  - **Deuda de la 025b** (ronda 1 del ataque, 12/12/2026, y revisión; las medias y las bajas no abren ronda, D-31):
    - **R1-1 (baja, criterio 33). Pregunta abierta a Bryan.** Una falta cubierta por una asistencia autorizada en otro horario (020, `inasistencias.asistencia_id`) sale como «Sin registro» en la clase normal. La definición de «Asistencia de hoy» lo respalda, pero la frase del criterio 33 dice que «una falta cubierta por un registro posterior sale como la asistencia». Pregunta: ¿una autorización en otro horario cubre la falta de la clase normal? Propuesta: mantener «Sin registro» y aclarar la frase en la spec.
    - **R1-2 (baja).** Una falta que crea una recuperación de cierre (017b, `candidatosDeRecuperacion`) del mismo día de la semana cuenta como falta de la clase normal desde que termina la recuperación, y puede verse como «Falta» antes de que termine esa clase.
    - **Menores del revisor, no aplicados:**
      - (a) La vista por clase lee las mensualidades de toda la academia (`lista.service.ts`, `leerMensualidadesParaEstado` con `null`); se podría acotar a los alumnos de la clase. Es mejora de rendimiento.
      - (b) `FilaDeClase` y la consulta de la clase están duplicadas en `lista.service.ts` y `clases-de-la-lista.service.ts`.
      - (c) Si «Actualizar» falla teniendo datos previos, se conservan los estados anteriores con el aviso; la spec solo describe el caso en que la asistencia de hoy no llega.
      - (d) El E2E no comprueba axe en la vista vacía de «Mes siguiente» ni con la secretaria.
    - **Hallazgo del tester:** el proyecto de Vitest `scripts-integracion` escribe un comprobante en `backend/almacenamiento/`, en contra del criterio 63 de la 005. Ya pasaba antes de esta entrega.
  - **Nota de la 025b (correcciones de las siembras E2E):** `ef544cf` y `2d1d071` mueven a las 12:00 la clase de la autorizada de `asistencia-otro-horario` y del bloque 021c (antes, las 17:00). Según la fecha de la corrida, las 17:00 chocaban con `clases_nivel_bloque_activo_key` con la clase BASICO de las 17:00 de `sembrar-entrenador`; `ef544cf` probó las 06:00, que no cumplen `clases_hora_inicio_bloque`. `0d85a90` siembra por SQL la inscripción con Yape en verificación, porque el formulario público tiene un límite de 10 solicitudes por hora por conexión (429 `DEMASIADAS_SOLICITUDES`). El E2E del criterio 39 siembra la asistencia por SQL y no por la interfaz: es la DT-19 de la spec, pendiente de aprobación de Bryan.
  - **Corrección posterior (E2E que dependían del día):** la E2E «ADMIN a 360 px: al renovar en efectivo» (021b-2, `diseno.spec.ts`) fallaba los lunes: marcar otra clase del mismo día la reemplaza, y el bucle alternaba entre las dos clases de hoy (17:00 y 18:00) cuando hoy era el primer día de la lista. Ahora elige una clase de un día sin elegir en cada paso y exige que el contador suba. El choque con `clases_nivel_bloque_activo_key` ya estaba resuelto con las 12:00; un barrido de 2026 a 2028 a cada hora de Lima solo encontró otro con `clases_entrenador_bloque_activo_key`: la «clase en curso» de `capturas/sembrar.ts` (Beatriz) chocaba con su clase de hoy de 17:00 si la siembra corría entre las 17:00 y las 17:59, y `intentar` lo ocultaba. Ahora la dicta un entrenador propio de la siembra (DT del orquestador).

- **028 · Correo desactivado hasta tener proveedor.** HU-01, HU-08, HU-09, D-05, D-19, D-34, **D-37**. Sin ruta
  crítica: no toca la lógica de cobros, inscripción ni verificación; solo elige qué enviador se inyecta. (La 026 y la
  027 se trabajan en otra rama.)
  - Decidido por Bryan el 11/12/2026 (D-37, P1 y P2 aprobadas): sin proveedor, el correo queda desactivado y oculto; no
    se intenta ningún envío; se activa en producción por configuración (`.env`) cuando exista el adaptador del
    proveedor; se conserva la lógica de qué se envía y cuándo; la web no promete correos mientras esté apagado; los
    campos de correo del formulario se mantienen.
  - Spec en [`specs/028-correo-desactivado/`](028-correo-desactivado/spec.md): `CORREO_PROVEEDOR` (`ninguno` por
    defecto, `simulado` en pruebas y prohibido en producción), `EnviadorCorreoDesactivado`, `GET /api/salud/correo`
    (`{ activo }`) y los textos del formulario y del rechazo según el estado. Ninguna prueba protegida cambia.
  - Estado: ✅ **unida a `main` el 12/12/2026 (PR #55).** Sin ruta crítica: sin pruebas protegidas ni ataque adversarial
    ([`rondas.md`](028-correo-desactivado/rondas.md)).
  - **Deuda de la 028** (menores del revisor, no aplicados; las medias y las bajas no abren ronda, D-31):
    - (a) Falta una prueba de clave de más en `packages/contratos/src/correo.test.ts`: el esquema `estadoCorreoSchema`
      ya es estricto desde `e6a7c32`.
    - (b) `backend/test/integracion/correo/estado.test.ts` no prueba el 200 con la base caída (criterio 9), ni `HEAD` ni
      la barra final de la ruta.
    - (c) `frontend/src/modulos/inscripcion/CorreoEnInscripcion.test.tsx` no comprueba el campo del apoderado (criterio
      12) ni que el correo vaya en el cuerpo del envío.
- **029 · Lote de ajustes de las pruebas del 18/12/2026.** HU-01, HU-03, HU-21, 005, 010c, 012 y 013; RN-11 y RN-22; D-27;
  **D-38** (el método: un lote con una fila por cambio) y **D-41** (las decisiones de este lote). Ruta crítica: solo el
  cambio 2.
  - Aprobado por Bryan el 18/12/2026, los cuatro cambios con su nivel. Spec en
    [`specs/029-ajustes-pruebas/`](029-ajustes-pruebas/ajustes.md): `ajustes.md` (la tabla, los criterios y las decisiones
    DT-1 a DT-5) y [`rondas.md`](029-ajustes-pruebas/rondas.md). Una sola entrega, con cuatro cambios:
    - **Cambio 1 · grado de estudios (A).** «Superior técnico» y «Universidad» entre «5.° de secundaria» y «No estudia»
      (migración `20261218120000_grados_superiores`). La etiqueta pasa a «Grado de estudios» (DT-1).
    - **Cambio 2 · cambio de nivel directo (C).** Administrador y secretaria cambian el nivel de un alumno con motivo y
      auditoría, y en el mismo paso, si el plan aplica al nivel nuevo, sus clases de la matrícula vigente (`GET` y `POST`
      `/api/alumnos/{id}/cambio-de-nivel`, con `MODIFICAR_HORARIO_ALUMNO`; DT-2 y DT-3). El entrenador no puede. Comparte
      la lógica de cupo y escritura de la 010c (`backend/src/modulos/mensualidades/cambio-de-clases.ts`).
    - **Cambio 3 · borrador de la inscripción (B).** Lo escrito se guarda en `sessionStorage` por academia y vence a las 2
      horas (DT-4 y DT-5); botón «Borrar datos y empezar de nuevo».
    - **Cambio 4 · contacto de emergencia opcional (B).** Migración `20261218120100_contacto_emergencia_opcional`, con el
      CHECK `fichas_medicas_contacto_completo`; las fichas sin contacto muestran «No registrado».
  - Estado: 🟨 **PR pendiente de unir a `main`.** Commits: `9c5a684` (pruebas protegidas, en rojo), `6ef5eec` (borrador),
    `83c53cd` y `3959943` (backend y frontend), `40bd182` (ronda 1 del ataque), `2ee433d` (corrección de la revisión) y
    `433ca92` (la E2E de la barra pegada empieza sin borrador). Ronda 1 del ataque (18/12/2026,
    [`rondas.md`](029-ajustes-pruebas/rondas.md)): sin fallas críticas ni altas; la F1 (media) queda como deuda y no se
    abre otra ronda (D-31). Se marca ✅ al unir el PR.
  - **Deuda de la 029** (ronda 1 del ataque y revisión; las medias y las bajas no abren ronda, D-31):
    - **F1 (media).** Una reserva de prioridad (D-06) sigue apartando el cupo de M+1 para un titular que cambió de nivel y
      ya no puede renovar en esa clase (`SELECCION_NO_VALIDA`), y otro alumno recibe `SIN_CUPO`. Causa:
      `contarReservasDePrioridad` (`backend/src/modulos/matriculas/ocupacion.ts`) no mira el nivel actual del alumno; ya
      pasaba desde la 013 al aprobar una recomendación. Arreglo posible: no contar la reserva si el nivel de la clase no es
      el nivel actual del alumno.
    - **Baja (cumple 2.4).** Enviar en `horario` las mismas clases del nivel anterior responde 409 `SELECCION_NO_VALIDA`, a
      diferencia de la 010c. La pantalla no debe ofrecerlas.
    - **Menores del revisor, no aplicados:**
      - (a) `cambiar` toma los bloqueos de las clases antes de comprobar `MATRICULA_NO_MODIFICABLE` (criterios 2.4 y 2.7).
        Un rechazo no escribe nada, así que es inocuo.
      - (b) La validación del borrador que descarta un `guardadoEn` más de 5 minutos en el futuro
        (`frontend/src/modulos/inscripcion/borrador.ts`) no está en la especificación: confirmarla o quitarla.
      - (c) Texto largo para el estado `EN_VERIFICACION`: el revisor lo señaló; falta ubicarlo y acortarlo.
- **030 · Caja por turnos.** HU-25 a HU-27 (cambiadas por **D-39**), RN-17, RN-22, RNF-06 y RNF-12; D-04 (adaptada por
  D-39), D-23, D-29 y D-31. Ruta crítica: sí (030a) y en parte (030b). La 030 está ✅: la 030b se unió a `main` (PR #65, 19/12/2026).
  - Aprobado por Bryan el 18/12/2026 (D-39, con las preguntas P1 a P4 en su propuesta). Las decisiones técnicas DT-1 a
    DT-14 están anotadas en [`plan.md`](030-caja-por-turnos/plan.md). Spec en
    [`specs/030-caja-por-turnos/`](030-caja-por-turnos/spec.md). Dos entregas, con su PR cada una:
    - **030a · caja de cada persona.** Cada usuario con permiso de caja abre su propia caja: pueden estar varias abiertas
      a la vez, pero solo una por persona. Cada cobro, egreso, pago a entrenador y Yape verificado entra a la caja de quien
      lo hace. Una caja cerrada no se reabre: el administrador corrige con un ajuste en efectivo en su caja abierta, con
      motivo y auditoría. Criterios 1 a 30 críticos; 31 a 33, con prueba obligatoria.
      Estado: ✅ **unida a `main`** con el PR #64 (19/12/2026). Commits de la entrega: `67989bb` (pruebas protegidas, en rojo)
      hasta `534fe13`. Ronda 1 del ataque (19/12/2026, [`rondas.md`](030-caja-por-turnos/rondas.md)): sin fallas críticas ni
      altas; las dos bajas (F1 y F2) quedan como deuda y no se abre otra ronda (D-31).
      - **Deuda de la 030a** (las bajas de `rondas.md` y las menores de la revisión; no abren ronda, D-31):
        - **F1 (baja, viene de la 006).** Con el rol de la API, un `INSERT` de una caja ya `CERRADA` o un
          `UPDATE cajas SET estado = 'CERRADA'` sin cierre vigente se aceptan. No se llega por la API. Arreglo posible: un
          disparador o una restricción diferida que exija el cierre vigente.
        - **F2 (baja, solo pruebas).** `GET /api/cajas/actual` con dos cajas cerradas hoy con el mismo `abierta_en` no tiene
          orden definido. Arreglo posible: `id` como desempate en el `ORDER BY`.
        - **M2 (menor del revisor).** `traducirChoque` (`backend/src/modulos/caja/cajas.service.ts`) tiene ramas casi muertas.
        - **M3 (menor del revisor, en parte).** `bloquearCajaAbierta` (`backend/src/modulos/caja/movimientos.ts`) se exporta
          sin consumidor externo. `condicionDeAlcance` ya tiene consumidor externo (el resumen del día, en `alcance.ts`), así
          que se quitó de esta lista.
    - **030b · resumen del día.** `GET /api/cajas/resumen-del-dia` («Cajas del día» para el administrador) y el filtro por
      persona del historial. Solo lee, no tiene migración y empieza con la 030a unida. Criterios 34 y 35 críticos (alcance
      de lectura); 36 y 37, con prueba obligatoria.
      Estado: 🟨 **PR pendiente de unir a `main`.** Commits de la entrega: `712d9f0` (pruebas protegidas, en rojo) hasta
      `4718dfa`, más el de documentación y cierre. Ronda 1 del ataque (19/12/2026, [`rondas.md`](030-caja-por-turnos/rondas.md)):
      sin fallas críticas ni altas. Unida a `main` (PR #65, 19/12/2026).
      - **Deuda de la 030b** (no abre ronda, D-31):
        - **F1 (media, viene de la 030a).** Si antes de la 030 S1 cerró una caja de S2, y esa caja se reabrió y quedó
          abierta, S1 sigue viéndola en la lista, el detalle, el PDF y el resumen, con sus cobros en vivo. La causa es que la
          rama «cerró alguna vez» de `condicionDeAlcance` (`backend/src/modulos/caja/alcance.ts`) acepta también los cierres
          reabiertos. Solo pasa con datos de antes de la 030. Arreglo posible: exigir `k.reabierto_en IS NULL` o
          `c.estado = 'CERRADA'` en esa rama. Antes hay que precisar el criterio 30, porque la prueba protegida `c2` acepta
          «la cerró alguna vez».
        - **Menor.** La consulta y el armado del cierre de `resumen-del-dia.service.ts` duplican los de
          `historial.service.ts`. Arreglo posible: una sola función compartida.
- **031 · Inscripción anticipada para el mes siguiente.** HU-01, HU-02, HU-12, HU-17, HU-19, RN-07 a RN-11, RN-28, D-03,
  D-04, D-05, **D-06** (aclarada por D-40), D-23, D-31 y **D-40**. Ruta crítica: sí (031a y 031b). La 031 está ✅: la 031a
  se unió a `main` con el PR #66, y la 031b se une con este PR.
  - Aprobado por Bryan el 18/12/2026 (D-40, con las preguntas P1 a P7 en su propuesta; la P0 solo confirma el síntoma y no
    bloquea). Las decisiones técnicas DT-1 a DT-16 están anotadas en [`plan.md`](031-inscripcion-anticipada/plan.md).
    Spec en [`specs/031-inscripcion-anticipada/`](031-inscripcion-anticipada/spec.md). Dos entregas, con su PR cada una; la
    031a va primero, porque sin ella abrir enero antes ofrecería en diciembre las clases nuevas. La 031a se unió a `main`
    (PR #66); la 031b, en el PR #67.
    - **031a · vigencia de las clases.** Cada clase puede tener una vigencia por meses («de enero a marzo»); sin vigencia,
      vale todo el año. Una clase solo se ofrece y solo admite alumnos en los meses de su vigencia, y no hay dos clases del
      mismo nivel, día y hora con vigencias distintas (D-40, 4 y 5). Criterios 1, 2 y 4 a 10 críticos; 3, 11 y 12, con
      prueba obligatoria.
      Estado: ✅ **unida a `main` (PR #66, 19/12/2026).** Commits de la entrega: `500f2cb` (pruebas protegidas, A1 y A2)
      hasta `ed55c63`, más el de documentación y cierre. Ronda 1 del ataque (19/12/2026, [`rondas.md`](031-inscripcion-anticipada/rondas.md)): una alta (F1,
      criterio 8 b), una media (F2, criterios 3 y 11) y una baja (F4, criterio 1), corregidas. Ronda 2: sin fallas críticas ni
      altas. Revisada y probada. No se abre otra ronda (D-31).
      - **Deuda de la 031a** (las bajas de `rondas.md`, las observaciones y las menores de la revisión; no abren ronda, D-31):
        - **F3 (baja, ronda 1 de 031a).** En el cambio de horario (`horario.service.ts`, línea 103) y en el cambio de nivel
          directo, la posición `claseIds.N` del error de vigencia se calcula sobre el arreglo ordenado
          (`cambio-de-clases.ts:60-69`). Arreglo: calcularla sobre `datos.claseIds` sin ordenar.
        - **B1 (baja, ronda 2 de 031a).** Aprobar un Yape que estaba en verificación de un mes ya pasado (por ejemplo,
          noviembre, aprobado el 01/12) deja la matrícula `VIGENTE` en una clase desactivada o cuya vigencia empieza en
          diciembre. `confirmarPagoEnTransaccion` (`backend/src/modulos/pagos/confirmacion.ts`) no revisa la vigencia, y los
          meses anteriores a M no cuentan como ocupación. Desactivar ya fallaba así antes de la 031a. No toca el aforo ni el
          dinero.
        - **B2 (baja, ronda 2 de 031a).** El CHECK `clases_vigencia_por_mes` acepta `infinity` y `-infinity` si se escribe
          directo en la base; la API no puede enviarlos. Arreglo: `isfinite()` en el CHECK, con una migración nueva.
        - **Observación (ronda 1 de 031a, F2).** `mesSchema` en otros endpoints puede dar 500 con años menores que 0100
          (F2 se arregló solo en clases y en `textoDelMes`). Revisar aparte.
        - **Menores de la revisión** (no abren ronda):
          - El mensaje del 409 `VIGENCIA_CON_INSCRITOS` (`clases.service.ts:100-107`) arma los meses en crudo (`2026-12`); la
            web sí los pone en texto.
          - Regla duplicada: el mes de un día `AAAA-MM-DD` está en `mesDelDia` (`asistencia/lectura-autorizacion.ts`) y en
            `mesDeLaFecha` (`recuperables/agenda.service.ts`), y la condición SQL de `clases` se escribe dos veces, en
            `CONDICION_POR_ALIAS` (`clases/vigencia.ts`).
          - Una consulta por matrícula en `cambio-de-clases.ts:103-106`.
          - El campo de mes (`<input type="month">`) no indica el formato `AAAA-MM` en Firefox ni en Safari de escritorio.
    - **031b · apertura anticipada.** El administrador abre la inscripción del mes siguiente desde la fecha que elija
      («Abrir desde…», «Abrir hoy» o «Quitar»). Desde la apertura, los lugares de los alumnos actuales en su mismo horario
      quedan apartados (D-06), y el día 1 se liberan los que nadie renovó (D-40, 1 a 3). Criterios 14 a 23 críticos; 24 a
      26, con prueba obligatoria.
      Estado: ✅ **unida a `main` con este PR** (20/12/2026). Commits de la entrega: `4da067f` (pruebas protegidas, en rojo)
      hasta `9693e8e`, con la A1 en `03a69e2`, más el de documentación y cierre. Ronda 1 del ataque (20/12/2026,
      [`rondas.md`](031-inscripcion-anticipada/rondas.md)): sin fallas críticas ni altas. La media M1 (el mes por defecto de la
      renovación) se corrigió con el criterio 20 b, por decisión de Bryan. Revisada y probada. No se abre otra ronda (D-31).
      - **Deuda de la 031b** (no abre ronda, D-31):
        - **B1 (baja, ronda 1 de 031b).** El aviso «La renovación del mes siguiente se abre el…» de
          `frontend/src/modulos/mensualidades/SeccionMensualidad.tsx` usa el reloj del navegador, porque la oferta de renovación
          no trae `hoy`.
        - **Menores de la revisión** (no abren ronda):
          - `menor()` de `backend/src/modulos/inscripciones/aperturas/aperturas.service.ts` repite la lógica de
            `inicioInscripcionMesSiguiente` (`backend/src/modulos/mensualidades/dominio/ventana.ts`).
          - El E2E `e2e/pruebas/inscripcion-anticipada.spec.ts` inscribe por API con la sesión del administrador, no recorre el
            formulario público completo, y comprueba menos si corre dentro de la ventana de renovación.
          - `frontend/src/modulos/mensualidades/DialogoRenovar.tsx` usa `hoyEnLima()` (reloj del navegador) para la fecha
            por defecto de la operación y el máximo del campo (desde la 010a; el backend decide igual).
        - **Pruebas (observación del tester de la 031b).** `backend/test/integracion/aislamiento/privilegios-de-mas.test.ts`
          cambia los privilegios del rol compartido (REVOKE/GRANT) y corre en `backend-integracion`; si coincide con otra
          corrida sobre `aquagestion_pruebas`, deja a `aquagestion_app` sin permisos por un momento. Revisar si debe pasar a
          `backend-aislado` (criterio 107 de la configuración de Vitest).
        - **Integración continua (PR #67).** Los cuatro trabajos de integración tardan entre 32 y 58 minutos con un límite de 60
          (`timeout-minutes` en `.github/workflows/ci.yml`). En el PR #67 la parte 2 de la corrida `push` y la parte 3 de la
          corrida `pull_request` se cortaron por tiempo. Las mismas partes pasaron en la otra corrida del mismo commit.
          **Hecho (20/12/2026, aprobado por Bryan):** el límite de los trabajos de integración sube a 90 minutos. Si vuelven a
          acercarse al límite, el siguiente paso es repartir en más partes (`--shard`).
      - **Riesgo aceptado (observación de la ronda 1 de 031b).** Un cambio de horario (010c) o una inscripción al mes en curso
        durante la apertura crea un titular nuevo sin mirar el cupo del mes siguiente (criterio 44 de la 010 y casos límite de
        la 010d). Nunca se pasa del aforo: la apertura solo deja esa situación abierta más tiempo.

## Fase 3: inteligencia del negocio (D-42)

| N.º | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 032 | Dashboard del administrador | En parte | ✅ (PR #69) |
| 033a | Reportes de dinero: base de exportación, ingresos, cobros del día y cierres | En parte | ✅ (PR #70) |
| 033b | Reportes de dinero: pagos pendientes y rechazados, descuentos y pagos a entrenadores | En parte | ✅ (PR #71) |
| 034a | Reportes de asistencia: R4, R5, R7 y la vista del entrenador | En parte | ✅ (PR #72) |
| 034b | Reportes de asistencia: clases particulares, aforo, excepciones y cierres (R10, R11, R13 y R15) | En parte | ✅ (PR #73) |
| 035a | Asistencia de los entrenadores: marcar | Sí | ✅ (PR #90) |
| 035b | Asistencia de los entrenadores: reporte R6 y «Mi asistencia» | En parte | ✅ (PR #91) |
| 036a | Auditoría avanzada: consultar | Sí | ✅ (PR #92) |
| 036b | Auditoría avanzada: Excel y datos anteriores | Sí | ✅ (PR #93) |

### Notas

- **Permisos de todos los reportes (D-42, punto 2):** manda la matriz de permisos. Administrador, todo; secretaria, los
  de asistencia y, de dinero, solo su propia caja; entrenador, la asistencia de sus clases desde su panel; Superadmin,
  nada de una academia (D-29). Tope de 12 meses por consulta (punto 7).
- **032 · Dashboard del administrador.** HU-32: ingresos del día y del mes, alumnos activos (mensualidad del mes en
  curso pagada y vigente, D-42 punto 3), pagos pendientes de verificar, ocupación por clase y alumnos por vencer. Ruta
  crítica en parte: aislamiento entre academias y permisos. La secretaria ya tiene su panel de recepción.
  Estado: ✅ **unida a `main` en el PR #69** (20/12/2026). Revisada y probada. Commits de la entrega: `7111a53` (pruebas
  protegidas, en rojo) hasta `c5d0d84`, más el de cierre. Ronda 1 del ataque (20/12/2026,
  [`rondas.md`](032-dashboard/rondas.md)): sin fallas. La revisión no tiene bloqueantes ni mayores. No se abre otra ronda
  (D-31). Spec en [`specs/032-dashboard/`](032-dashboard/spec.md).
  - **Deuda de la 032** (no abre ronda, D-31):
    - **Exportaciones sobrantes.** `backend/src/modulos/clases/index.ts` exporta `ordenDeClases` y `ClaseOrdenable`, y
      `backend/src/modulos/mensualidades/index.ts` exporta `elegirMensualidades`, `MensualidadElegible`, `ultimoDiaDelMes`
      y `FilaDeMatricula`, con comentarios que dicen que las usa el dashboard. Ningún consumidor las importa por el
      `index.ts`: el dominio del dashboard (`dashboard/dominio/indicadores.ts`) las toma directo de `dominio/`, para no
      traer Nest a una función pura, pero contra la regla del plan (importar siempre desde el `index.ts`). Arreglo: quitar
      las exportaciones que sobran y dejar anotada la excepción del dominio en el plan.
    - **Tipo duplicado.** `IngresosPorMetodo` está en `backend/src/modulos/caja/ingresos.ts` (con `Decimal`) y en
      `packages/contratos/src/dashboard.ts` (con texto). `IngresosSumados` en `backend/src/modulos/dashboard/dominio/indicadores.ts`
      repite el tipo de caja.
    - **«Ahora» antes de la transacción** (observación de la ronda 1). `DashboardService.leer` toma «ahora» antes de
      `conAcademia`. Arreglo: calcularlo dentro de la transacción, junto con `hoy`, el mes y la ocupación.
    - **Sin «Reintentar» tras un 401 o un 403.** El bloque muestra «No se pueden mostrar los indicadores». Es aceptable.
    - **Lectura más amplia de lo necesario.** `leerMensualidadesParaEstado` trae nombres, plan y clases de cada matrícula, y
      el dashboard solo los usa para contar. Se puede hacer una variante que lea solo ids y meses.
- **033 · Reportes de dinero y exportación.** HU-28, HU-29, RNF-11 y la sección 10: R1, R2, R3, R8, R9 y R14. Crea la base
  de exportación a Excel (`exceljs`, dependencia nueva) y PDF (`pdfkit`) que usan las demás. Reutiliza lo que ya existe:
  historial y PDF de caja (006b), resumen del día (030b) y pagos a entrenadores (019). Los montos deben cuadrar con la
  caja. La 039a cambia R9 «uso de descuentos» por «Ajustes de monto» (criterio 12 de la 039).
- **033a · Reportes de dinero: base de exportación, R1, R2 y R3.** Primera entrega de la 033 (criterios 1 a 7, 9 a 26, 32 a
  40 y 41 a 45 para R1, R2 y R3). Ruta crítica en parte: permisos y alcance de la secretaria, aislamiento entre academias,
  datos personales en los archivos y cuadre con la caja. Estado: ✅ unida a `main` (PR #70). Spec en [`specs/033-reportes-dinero/`](033-reportes-dinero/spec.md) y rondas del ataque en
  [`rondas.md`](033-reportes-dinero/rondas.md).
  - **Deuda de la 033a** (no abre ronda, D-31):
    - **(a) El Excel no cede el bucle de eventos.** `generarExcelDeReporte`
      (`backend/src/modulos/reportes/exportacion/excel.ts`) escribe todas las filas de una vez: unos 445 ms con 5 000 filas
      de 12 columnas. El PDF cede por tramos (criterio 39). Arreglo: escribir por tramos, como el PDF.
    - **(b) `atenderDescarga` duplica `CajasController.descargarPdf`.** `backend/src/modulos/reportes/exportacion/descarga.ts`
      repite la lógica de la descarga abandonable del PDF del cierre (`backend/src/modulos/caja/cajas.controller.ts`): la
      comprobación de la conexión, los oyentes de `close`, la señal, la reescritura de cabeceras y el `catch`. Arreglo: una
      sola función para las dos, sin tocar las pruebas protegidas de la 006b.
    - **(c) Pendientes menores.** Duplicaciones pequeñas, un docstring desactualizado y código de la 033b adelantado:
      `NOMBRES_DE_REPORTE` (`packages/contratos/src/reportes.ts`) ya lista `PAGOS_YAPE_TRANSFERENCIA`, `DESCUENTOS` y
      `PAGOS_ENTRENADORES`, que todavía no tienen esquema. Arreglo: cada nombre entra en la 033b con su esquema, y las
      duplicaciones y el docstring se corrigen al tocar esos archivos.
    - **(d) Historial del ataque.** Ronda 1 (21/12/2026): sin fallas críticas ni altas. Halló F1 (media: con su propio
      `personaId`, la secretaria perdía las cajas que solo cerró) y F2 (baja: su id en mayúsculas daba 403). Ambas se
      corrigieron con el criterio 7 e, sin abrir otra ronda.
    - **(e) Pendiente de consultar con Bryan.** La secretaria ve, en cualquier fecha, las cajas que cerró.
      `condicionDeAlcance` (`backend/src/modulos/caja/alcance.ts`), que usan el historial de la 030 y los reportes, no aplica
      el límite del criterio 30 de la 030 («cierres anteriores a este cambio»). Si Bryan confirma el límite, cambian a la vez
      el historial y los reportes.
- **033b · Reportes de dinero: pagos pendientes y rechazados, descuentos y pagos a entrenadores.** Segunda entrega de la 033
  (criterios 8, 27 a 31 y 41 a 45 para R8, R9 y R14). Ruta crítica en parte: la secretaria solo ve los rechazados que rechazó
  ella (criterio 8), R9 y R14 son solo del administrador, y los archivos no llevan datos personales ni del comprobante.
  Estado: ✅ unida a `main` (PR #71). Ronda 1 del ataque (21/12/2026, sin fallas críticas ni altas; el detalle está en
  [`rondas.md`](033-reportes-dinero/rondas.md)): B1 (baja) se aclaró en los criterios 33 y 44 de la spec, y B2 (baja) es la
  deuda (a). Spec en [`specs/033-reportes-dinero/`](033-reportes-dinero/spec.md). La 039a sustituye su R9 «uso de descuentos» por «Ajustes de monto» (criterio 12 de la 039).
  - **Deuda de la 033b** (no abre ronda, D-31):
    - **(a) Columnas vacías en «Por entrenador» de R14 (B2).** En el Excel, las columnas «Desde la caja» y «Externo» de cada
      fila de la hoja «Por entrenador» salen vacías, y solo el Total las llena (`documentoDePagosAEntrenadores`, en
      `backend/src/modulos/reportes/exportacion/documentos.ts`). `porEntrenador` no separa esos montos por entrenador (DT-27).
      Arreglo: repartirlos por entrenador (cambia el contrato) o quitar esas dos columnas de esa hoja.
    - **(b) Dos textos para lo mismo.** La web dice «Desde caja» (`ResultadoPagosAEntrenadores.tsx`) y el archivo «Desde la
      caja» (`backend/src/modulos/reportes/exportacion/formato.ts`). La web sigue el texto de la pantalla de la 019.
    - **(c) Importaciones repetidas.** `backend/src/modulos/reportes/dominio/instantes.ts` importa dos veces de
      `comun/fechas`. Arreglo: una sola importación.
    - **(d) Defensa sin efecto.** `esReporteDeLaPantalla` (`frontend/src/modulos/reportes/catalogo.ts`) ya no filtra nada:
      todos los nombres que manda la API están en `CATALOGO`. Es una defensa inofensiva.
    - **(e) Insignia partida.** En pantalla, la insignia «Pendiente de verificación» de «Pagos por Yape y transferencia» se
      parte en tres líneas (`ResultadoPagosYapeTransferencia.tsx`).
- **034 · Reportes de asistencia y mensualidades.** HU-30 y HU-31: R4, R5, R7, R10, R11, R13 y R15. Spec aprobada el
  21/12/2026 con P1 a P7 en [`specs/034-reportes-asistencia/`](034-reportes-asistencia/spec.md). Dos entregas: 034a (R4,
  R5, R7 y «Asistencia de mis clases» del entrenador) y 034b (R10, R11, R13 y R15, solo del administrador). La 039a da a R13 su propio permiso, `EXCEPCIONES_ADMINISTRADOR` (solo del administrador), y R13 también lista los ajustes hechos al renovar (criterio 13 de la 039).
  - **034a · Reportes de asistencia: R4, R5, R7 y «Asistencia de mis clases».** Primera entrega de la 034 (criterios 1 a
    22 y 31 a 40 para esos reportes, la vista del entrenador y las opciones). Ruta crítica en parte: el alcance (la
    secretaria, el entrenador solo con sus clases, el alumno y el Superadmin nada), el aislamiento entre academias y entre
    alumnos, los datos de menores y médicos en las respuestas y en los archivos, y el cuadre con la ficha, el listado y el
    dashboard. Estado: ✅ unida a `main` (PR #72). Ronda 1 del ataque (22/12/2026, sin fallas críticas ni
    altas; el detalle está en [`rondas.md`](034-reportes-asistencia/rondas.md)): B1 (baja) es la deuda (a). Spec en
    [`specs/034-reportes-asistencia/`](034-reportes-asistencia/spec.md).
    - **Deuda de la 034a** (no abre ronda, D-31):
      - **(a) Mes por omisión en el borde de medianoche (B1).** Sin `mes` o sin `hasta`, el periodo por omisión se calcula
        con un «ahora» anterior al de la transacción (`backend/src/modulos/reportes/acceso-asistencia.ts` y
        `asistencia/reportes-asistencia.service.ts`); en el borde de medianoche de Lima, R7 puede salir con el mes
        anterior. Arreglo: un solo «ahora» por petición.
      - **(b) Filtro de entrenador sin rol (O1).** El filtro `entrenadorId` de R4
        (`backend/src/modulos/asistencia/lectura-por-rango.ts`) no mira el rol, mientras la etiqueta exige rol ENTRENADOR
        (`backend/src/modulos/reportes/etiquetas.ts`). Solo es alcanzable editando la base.
      - **(c) Sin límite de frecuencia en las lecturas JSON (O2).** Heredado de la 033: las rutas JSON de reportes no tienen
        límite de frecuencia.
      - **(d) Recuperación de cierre y faltas.** En una sesión de recuperación de cierre, `leerSesionesPorRango`
        (`backend/src/modulos/asistencia/lectura-por-rango.ts`) descarta las asistencias que no son `RECUPERACION`, pero no
        las faltas de esa clase y fecha. Hoy no puede darse: una recuperación no cae el día de la semana de su clase
        (lo confirmó el adversarial).
      - **(e) Campo sin uso.** El campo `rol` de `ConsultaBase` (`backend/src/modulos/reportes/acceso-asistencia.ts`) se
        rellena, pero nadie lo lee.
      - **(f) Duplicados.** `{ aislamiento: 'RepeatableRead' }` está escrito en tres sitios de `reportes/`:
        `OPCIONES_DE_LECTURA` en `reportes.service.ts` y en `asistencia/reportes-asistencia.service.ts`, y en línea en
        `asistencia/opciones-asistencia.service.ts`. Las expresiones de hora `HH:MM` y de mes `AAAA-MM` se repiten en
        `packages/contratos/src/reportes-asistencia.ts`.
      - **(g) Conversión forzada.** `as unknown as AlumnoParaReporte` en
        `backend/src/modulos/asistencia/lectura-por-rango.ts`.
      - **(h) Cero con formato.** `(0).toFixed(UN_DECIMAL)` en `backend/src/modulos/reportes/dominio/asistencia.ts`, en vez
        del literal `'0.0'`.
      - **(i) Tiempo de la CI.** La integración completa tarda unas 4 h 43 min en una sola máquina; conviene vigilar el
        tiempo de la CI.
  - **034b · Reportes de clases particulares, aforo, excepciones y cierres: R10, R11, R13 y R15.** Segunda entrega de la 034
    (criterios 23 a 30, y 1 a 6, 9, 11 a 14 y 31 a 40 para esos cuatro), solo del administrador. Ruta crítica en parte: el
    alcance (solo el administrador; la secretaria, el entrenador y el alumno reciben 403), el aislamiento entre academias y
    la RLS, los montos y motivos de los archivos, y el cuadre de la ocupación con el dashboard y `GET /api/clases/ocupacion`.
    Estado: ✅ unida a `main` (PR #73). Ronda 1 del ataque (22/12/2026, sin fallas críticas ni altas; el detalle
    está en [`rondas.md`](034-reportes-asistencia/rondas.md)): M1 (media) es la deuda (a) y B1 (baja), la (b). Spec en
    [`specs/034-reportes-asistencia/`](034-reportes-asistencia/spec.md).
    - **Deuda de la 034b** (no abre ronda, D-31):
      - **(a) Alumnos afectados en R15 para meses cerrados (M1).** `alumnosAfectados` da 0 en los cierres de meses ya cerrados,
        porque sus matrículas pasan a `FINALIZADA` y `leerAlumnosAfectados` (`backend/src/modulos/cierres/lectura.ts`) solo
        cuenta las `VIGENTE`. Una clase desactivada después de un cierre también desaparece del reporte. Es coherente con 017
        (criterio 30), pero el reporte pierde la cifra. Viene de 017 y de R15.
      - **(b) Auditoría mal formada en R13 (B1).** Un registro `MATRICULA_MONTO_AJUSTADO` sin la forma que escribe `cobros.service`
        hace que R13 responda 500; solo se alcanza editando la base a mano. Desde la 039a, la renovación (`mensualidades/nucleo.ts`) escribe esa misma auditoría, así que la deuda cubre también los ajustes al renovar. El revisor añade que
        `backend/src/modulos/reportes/asistencia/reportes-operacion.service.ts:265` llama `matriculaId.toLowerCase()`, que lanza
        `TypeError` si `entidad_id` es nulo: la misma familia. Arreglo: tratar la fila sin `entidad_id` como inválida antes de
        ese `toLowerCase`.
      - **(c) Dos consultas por cierre en R15 (plausible).** `leerClasesAfectadasParaReporte`
        (`backend/src/modulos/cierres/lectura.ts`) hace una consulta de clases y otra de alumnos por cada cierre. No se midió; el
        costo crece con los cierres del periodo.
      - **(d) Clave de React por apellidos y nombres (revisor).** En `frontend/src/modulos/reportes/ResultadoClasesParticulares.tsx:89`,
        la tabla «Por entrenador» usa `apellidos-nombres` como clave: dos entrenadores homónimos chocan. Arreglo: usar el índice,
        como la tabla de clases de la misma pantalla.
      - **(e) Excel de R11 (revisor).** La columna «Clases» vale 1 en cada fila
        (`backend/src/modulos/reportes/exportacion/documentos-operacion.ts:164,178`), y los totales de Pagados, Reservados y Extras
        se suman en el documento (línea 194), porque el JSON no los trae. Hay que decidir si el JSON los trae o si el archivo deja
        de sumarlos (criterio 32).
      - **(f) Nombres leídos y descartados en R15 (revisor).** `backend/src/modulos/cierres/lectura.ts:326` lee los nombres de los
        alumnos y del entrenador y los descarta antes de responder. El revisor lo da por aceptable: la respuesta no los lleva.
      - **(g) Entorno: pruebas de volumen de la 033.** Tres pruebas de `backend/test/integracion/reportes/` (la de los 5 000
        ingresos de `cuadre.test.ts`, `lectura-obligatoria.test.ts` y `rangos-obligatoria.test.ts`) responden 500 en el
        contenedor de la nube, también en el commit anterior a la 034b. Pasan en la integración continua: el run del commit
        7bf52ef termina en verde. No son de la 034b.
- **035 · Asistencia de los entrenadores.** HU-16 y R6, con D-02 (no calcula sueldos) y D-42 puntos 4 y 5: QR propio en el
  escáner de recepción, registro manual de la secretaria con motivo y auditoría, tardanza con la tolerancia de D-11,
  falta al terminar la clase y reemplazo anotado.
- **035a · Asistencia de los entrenadores: marcar** (D-42, puntos 4 y 5; [`spec.md`](035-asistencia-entrenadores/spec.md), criterios 1 a 22). Estado: ✅ unida a `main` (PR #90). Ataque adversarial: tres rondas; la tercera, sin críticas ni altas. Trae las tablas `qr_entrenadores`, `asistencias_entrenador` y `faltas_entrenador`, con la migración `20261229120000_asistencia_entrenadores` (no convierte datos; hace falta `npm ci` y `npm run db:preparar`); el QR `AQE1:` de cada entrenador y «Mi QR»; el escáner con su ruta propia; la marca de un bloque de clases seguidas (P-2); el registro a mano, el reemplazo, la anulación y el cambio de QR; la falta en la tarea `faltas`, con el orden de bloqueos de DT-19 y DT-22; y `clases.actualizado_en` como desde cuándo vale un cambio (DT-21). No trae la 035b (R6, Excel, PDF y «Mi asistencia»). Ataque, ronda 1 (27/12/2026, sobre el servidor, [`rondas.md`](035-asistencia-entrenadores/rondas.md)): cuatro altas (A-1 a A-4) y cuatro medias (M-1, M-2, M-4 y M-5), todas corregidas en la misma entrega. Deuda: **M-3** (si el cambio de entrenador llega segundos antes de terminar la clase, no queda la falta de quien no vino); **M-6** (anular la asistencia de un entrenador ya inactivo deja la sesión «Sin marcar», sin falta); **M-7** (cancelar la particular que unía dos clases corta el bloque sin avisar a quien ya marcó); **M-8** (una marca hecha antes de empezar una clase que después se desactiva queda como «Registrada»); **B-1** (repetir la clave con otra hora u otro motivo responde 200 con los datos de la primera vez); **R-1** (cambiar una clase mientras se dicta, aunque sea solo su vigencia, deja sin falta a quien no vino ese día); y **R-2** (la sesión que no tendrá falta por un cambio queda «Sin marcar» en el día; se puede registrar a mano). Limitación conocida, por P-5: dos entrenadores que dictan a la misma hora no pueden cubrirse uno al otro como reemplazo (`ENTRENADOR_OCUPADO`), porque cada uno sigue siendo titular de su clase a esa hora. Ataque, ronda 2 (27/12/2026, servidor y web): una alta (R2-1, reactivar traía faltas hacia atrás) y, en el mismo código, R2-2, R2-3, R2-9 y una menor de la revisión, todas corregidas (criterio 18, e a h, y criterio 3). Deuda de la ronda 2: **R2-4** (si el paso previo a un cambio falla porque otra operación retiene el bloqueo más de 15 s, el cambio se aplica y se pierden las faltas de los últimos 5 minutos); **R2-5** (al reactivar una academia suspendida, la tarea pone las faltas de ayer y de hoy, cuando nadie podía entrar a marcar); **R2-6** (un cambio de clase rechazado o sin cambios igual guarda la seguida en curso; si el entrenador se va, hay que anularla para registrar el reemplazo); **R2-7** (si el único alumno cambia de hora o de nivel después de empezar la clase, quien no vino queda sin falta); **R2-8** (anular con la clase en curso, después de cambiar su entrenador, deja sin falta al titular de antes); y **R2-10** (con dos QR a la vista de la cámara, el resultado parpadea entre los dos; no marca dos veces). Deuda de la ronda 3: **R3-1** (media, muy poco probable: anular una marca puede dejar una falta por una clase que empezó con el entrenador desactivado); **R3-2** (una baja y alta posteriores impiden que vuelvan solas las seguidas al anular un reemplazo); **R3-3** (la lectora puede escribir el QR del entrenador en el motivo de una asistencia de alumno); y **R3-4** (si el único alumno cambia de nivel y vuelve, quien no vino queda sin falta).
- **035b · Asistencia de los entrenadores: reporte R6 y «Mi asistencia»** (D-02 y D-42, puntos 2, 4 y 5; [`spec.md`](035-asistencia-entrenadores/spec.md), criterios 23 a 31). Estado: ✅ unida a `main` (PR #91). Trae el reporte R6 en «Reportes» (JSON, Excel y PDF; lo ven el administrador y la secretaria), con las cifras por entrenador y una fila por cada clase terminada; «Mi asistencia» del entrenador, desde «Mi QR», con sus clases y totales de este mes y del anterior; y la E2E del criterio 30, que levanta una segunda API con el reloj movido (solo en las pruebas). Sin migraciones, paquetes ni variables nuevas. Ataque, ronda 1 (28/12/2026, sobre el servidor, [`rondas.md`](035-asistencia-entrenadores/rondas.md)): sin críticas ni altas; la web no pasó por el ataque. Deuda: **R1-2** (dos entrenadores que se intercambian la clase de una misma hora no se pueden registrar como reemplazo, y los dos salen con falta en R6; salida: registrar a cada uno en su propia clase); **R1-3** (dos entrenadores con el mismo nombre y apellidos salen iguales; el filtro por entrenador los separa); y **R1-4** («Reemplazos» puede ser mayor que «Faltas reemplazadas»: si la clase no tenía alumnos o el titular estaba de baja, no hay falta que reemplazar; se explica en la guía). **R1-1** (media, rendimiento: 12 meses de R6 leían unas 11 000 filas antes de responder 422) se corrigió en la misma entrega (DT-32).
- **036a · Auditoría avanzada: consultar** (D-42, punto 6, y el tope del punto 7; [`spec.md`](036-auditoria-avanzada/spec.md), criterios 1 a 21). Estado: ✅ unida a `main` (PR #92). Trae el registro que no se cambia ni se borra (disparadores en `auditoria`, `auditoria_plataforma` y `cambios_datos_alumno`, con la migración `20261230120000_auditoria_inalterable`, que además da los índices de la consulta); el permiso `VER_AUDITORIA`, solo del administrador; la lista con filtros por fechas, tipo, quién y alumno, de 50 en 50; el detalle con lo de antes y lo de después en palabras, sobre un catálogo cerrado de 74 operaciones; y la pantalla «Auditoría» (`/panel/auditoria`). Ataque adversarial, ronda 1 (28/12/2026, servidor, sobre `009ef902`, [`rondas.md`](036-auditoria-avanzada/rondas.md)): sin críticas ni altas; una media (F1: «Faltas cubiertas» decía «No se puede mostrar»), corregida en la misma entrega. La revisión (28/12/2026, servidor) la aprobó, sin bloqueantes ni importantes. Deuda: **F2** (baja: una ráfaga muy grande de un solo administrador, 300 pedidos de 12 meses a la vez, hace esperar a las demás academias hasta 8 s, sin errores; un tope de lecturas simultáneas por academia lo evitaría); **F3** (baja, solo de las herramientas de carga: con los registros inventados de `backend/carga/registros-auditoria.ts`, el reporte de excepciones responde 500, porque el generador guarda ajustes de monto sin datos; la API nunca lo hace); y **V1** (baja: editar solo el precio de un plan que después se eliminó sale como «Ya no existe», porque el nombre está en su registro de eliminación). No trae el Excel ni «Ver datos anteriores» (036b).
- **036b · Auditoría avanzada: Excel y datos anteriores** (D-42, punto 6, y D-43, puntos 14 y 16; [`spec.md`](036-auditoria-avanzada/spec.md), criterios 22 a 31). Estado: ✅ unida a `main` (PR #93). Es la segunda y última entrega de la 036. Trae la descarga de la auditoría a Excel (`GET /api/auditoria/xlsx`, con el tope de 5 000 operaciones, la cola de los reportes y el registro `AUDITORIA_DESCARGADA`); «Ver datos anteriores» de una edición de alumno, sin los datos de salud, con su registro `DATOS_ANTERIORES_CONSULTADOS`; las columnas calculadas sin salud y el CHECK de los 21 campos, con la migración `20261231120000_datos_anteriores_visibles` (no cambia ninguna fila); y el catálogo, que pasa a 76 operaciones. No trae paquetes ni variables nuevas; hace falta `npm ci`, porque el esquema de Prisma cambió. Ataque adversarial, ronda 1 (28/12/2026, servidor, sobre `d8784159`, [`rondas.md`](036-auditoria-avanzada/rondas.md)): sin críticas ni altas; **B4** (baja, anterior a la 036b: la semilla fallaba si antes se había cambiado el DNI de la alumna de ejemplo de la clase recuperable), corregida en la misma entrega con su prueba. Sin atacar: la pantalla, dos procesos y el archivo abierto en Excel real. La revisión (28/12/2026, servidor) la aprobó, sin bloqueantes ni importantes; corrigió el texto de la migración y añadió una prueba que ata los 21 campos con los de la 042. Deuda: **B1** (baja: si la descarga se corta justo mientras espera un bloqueo del usuario, queda anotada aunque no salió ningún dato); **B2** (baja: escribiendo a mano en la dirección la cuenta de un alumno como «quién», el encabezado del Excel dice «Ya no existe», pero trae sus filas; la pantalla no lo ofrece); y **B3** (baja, de todos los reportes: un texto con la forma `_x0041_` se lee distinto en el Excel, por un escape propio del formato).
- **036 · Auditoría avanzada.** D-42 punto 6: consulta de solo lectura para el administrador, con filtros, detalle y
  exportación a Excel.

## Cambios del 21 y 22/12/2026 (D-43)

Van antes que la 035 y la 036 (D-43, P12).

| N.º | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 037a | Lote de ajustes: botón de inscripción, ficha médica opcional, eliminar planes y descarga de fotos | Sí (4 y 7) | ✅ (PR #74) |
| 037b | Lote de ajustes: orden de la confirmación y del seguimiento, y QR de Yape | Sí (6) | ✅ (PR #74) |
| 038a | Día y hora del alumno, sin depender de la clase | Sí | ✅ (PR #77) |
| 038b | Cupo por hora de la piscina | Sí | ✅ (PR #79) |
| 038c | Formulario: apoderado primero y todos los planes | En parte | ✅ (PR #81) |
| 039a | Cobro: precio fijo, sin códigos y descuento manual | Sí | ✅ (PR #82) |
| 039b | Cobro: un pago para varios meses (modelo) | Sí | ✅ (PR #83) |
| 039c | Cobro: varios meses y meses futuros | Sí | ✅ (PR #84) |
| 040 | Cierre de caja por método y por denominación | Sí | ✅ (PR #75) |
| 041a | Entrenador: datos limitados y aprobaciones | Sí | ✅ (PR #78) |
| 041b | Entrenador: fotos con aprobación | Sí | ✅ (PR #80) |
| 042 | Edición de los datos del alumno | Sí | ✅ (PR #76) |
| 043a | Avisos, bloqueo y reactivación de la cuenta | Sí | ✅ (PR #85) |
| 043b | Asistencia sin pago | Sí | ✅ (PR #86) |
| 044 | Reporte de inscripciones en línea | Sí | ✅ (PR #87) |
| 045a | Clases extra y varias por día | Sí | ✅ |
| 045b | Pase al mes siguiente y avisos | Sí | ✅ |

### Notas

- **Specs aprobadas por Bryan el 22/12/2026:** [037](037-ajustes-inscripcion-y-panel/ajustes.md),
  [038](038-cupo-por-hora/spec.md), [040](040-cierre-caja/spec.md), [041](041-entrenador-aprobaciones/spec.md) y
  [042](042-edicion-datos-alumno/spec.md). La 039 se especifica después de la 038; la 043 y la 044, después de la 039.
- **037 · Lote de ajustes del 21 y 22/12/2026** (D-38 y D-43; [`ajustes.md`](037-ajustes-inscripcion-y-panel/ajustes.md)). La
  **037a** (cambios 1, 2, 3, 4, 7 y 8) está ✅ unida a `main` (PR #74). Sus commits van de `dfa39a4` al de cierre de
  esta entrega. La ronda 1 del ataque adversarial (`rondas.md`) no encontró fallas críticas ni altas. Deuda de esa ronda, sin
  otra ronda: **F1** (media), un código de descuento que se crea a la vez que se elimina uno de sus planes queda con un id sin
  plan, y desactivarlo o editarlo responde 500 hasta que se le vuelven a elegir los planes (`exigirPlanes` lee sin bloquear; la
  039a quitó los códigos de descuento); **F2** (baja), un código con un solo plan no permite quitarlo, y el mensaje no dice de qué
  código se trata. Las dos quedan cerradas con la 039a, que quita los códigos de descuento. La **037b** (cambios 5 y 6) está ✅ unida en el mismo PR #74 (commits desde `2172e60`). La ronda 1 del ataque
  a la 037b no encontró fallas críticas ni altas; F3 a F6 se corrigieron en la entrega y queda como deuda **F7** (baja): una captura
  muy alargada se reduce tanto que el QR puede no leerse.
- **040 · Cierre de caja por método y por denominación** (D-43, punto 17 y P8; [`040-cierre-caja/spec.md`](040-cierre-caja/spec.md)).
  Entrega única. Ruta crítica: sí (el cierre, los montos en efectivo y las lecturas). Estado: ✅ unida a `main` (PR #75). Ronda 1 del ataque (23/12/2026, sin fallas críticas ni altas; el detalle está en
  [`rondas.md`](040-cierre-caja/rondas.md)): tres bajas, que quedan como deuda.
  - **Decisión, no deuda:** el «N° de cobros» del PDF incluye los ajustes de ingreso (sección 4 de `plan.md`), así «Entró» es siempre
    la suma de lo contado.
  - **Deuda de la 040** (no abre ronda, D-31):
    - **(a) Diálogo que desaparece sin aviso.** Si otra persona cierra la caja mientras se cuenta, el diálogo de cierre se cierra sin
      decir nada.
    - **(b) Error de la observación que sigue visible.** «Explica la diferencia (sobrante o faltante)» sigue a la vista al volver a
      cuadrar, hasta enviar.
    - **(c) Nombres fuera de Latin-1 en el PDF.** Un nombre con caracteres fuera de Latin-1 sale con «?». Es el límite ya conocido
      de la 006b.
- **042 · Edición de los datos del alumno** (D-43, puntos 14 y 4; [`spec.md`](042-edicion-datos-alumno/spec.md)). Una entrega,
  de ruta crítica: datos de salud y de menores (Ley 29733), usuario de ingreso y aislamiento entre academias. Migración
  `20261223054940_edicion_datos_alumno`. Estado: ✅ unida a `main` (PR #76). Ronda 1 del ataque adversarial
  (`rondas.md`): sin críticas ni altas; una media y dos bajas, de la web, corregidas en la misma entrega. Sin deuda. Riesgos aceptados de la
  spec: hasta la 036, los valores anteriores y nuevos solo se leen desde la base, con el dueño de las tablas (la 036b da al administrador las columnas sin datos de salud: ver su nota); el historial
  guarda datos de salud para siempre (lo pide la D-43); un DNI correcto ocupado por una inscripción que nunca se pagó no se
  puede usar desde la web (cancelar la solicitud no lo libera; unir registros es otra historia); una secretaria puede cambiar el
  DNI y restablecer la contraseña de un alumno (ya podía restablecerla, 002); la familia no recibe aviso del cambio de usuario
  (D-08, D-37).
- **038 · Cupo por hora de la piscina y planes en la inscripción** (D-43; [`spec.md`](038-cupo-por-hora/spec.md), aprobada por Bryan el 22/12/2026). La **038a** (día y hora del alumno, criterios 1 a 15) está ✅ unida a `main` (PR #77). Sus commits van después de `5e8ca9a`, hasta el de cierre de esta entrega. La ronda 1 del ataque adversarial (`rondas.md`) encontró una falla alta, **F1** (al cambiar de nivel, el alumno heredaba las recuperaciones de cierre de su clase nueva), corregida con el criterio 13 b. Las rondas 2 y 3 atacaron la corrección: la 2 encontró una alta más, ya corregida, y la 3 ninguna. Deuda: **F3** (baja), si la clase se crea el mismo día después de marcar, «Asistencia de hoy» del entrenador dice «Sin registro» para quien ya tenía asistencia o falta sin clase (la secretaria sí la ve); **F4** (baja), la lista por clase de una clase inactiva muestra a los alumnos de la clase activa de su mismo nivel, día y hora (DT-13). **F2** (baja, la auditoría del cambio de horario no nombra el día sin clase que se quitó) la resuelve la **038b** (criterio 34). **R2-F2** (baja), la falta de una recuperación anterior al cambio de nivel no se corrige con un registro posterior; **R3-F2** (baja), dos cierres separados el mismo día dan dos recuperaciones a quien cambia de hora. **R3-F1** (media, el cierre que desaparece del panel) se corrige en la 038b.
  La **038b** (cupo por hora, criterios 16 a 43) está ✅ unida a `main` (PR #79). Su ataque adversarial tuvo tres rondas con altas ([`rondas.md`](038-cupo-por-hora/rondas.md)), todas sobre la recuperación de un cierre que ocupa cupo en otra hora; quedaron corregidas en el criterio 30 b. Deuda: **F5** (baja), la recuperación o el «otro horario» que el alumno ya tiene en una hora cuenta en su contra si quiere pasar su horario a esa misma hora con el cupo justo. Riesgos aceptados: quien entra a una clase cerrada después de asignar su recuperación, y la recuperación de un cierre de dos meses adelante, pueden pasar del cupo en esa sola fecha. La corrida de carga repetida cumple todas las metas, sin medir el QR ([informe](026-pruebas-de-carga/informes/2026-12-23-038b-nube.md)).
  La **038c** (formulario, criterios 44 a 52) está ✅ unida a `main` (PR #81). Ronda 1 del ataque adversarial ([`rondas.md`](038-cupo-por-hora/rondas.md)): sin fallas críticas ni altas. Tres medias, corregidas en `b4abc13`: **M1** (la hora o el mes podían cambiar solos fuera del paso del plan), **M2** (pantalla vacía si el plan dejaba de ofrecerse) y **M3** (bucle para quien cumple 18 años a medianoche). Las bajas también se corrigieron en `b4abc13`. Deuda, baja: **B2**, la fecha «Se podrá elegir desde…» puede no ser la primera real en planes que empiezan del 28 al 31 o que duran pocos días, porque la web no recibe el fin de la vigencia.
- **039a · Cobro: precio fijo, sin códigos y descuento manual** (D-43, puntos 10, 11 y 13; [`spec.md`](039-cobro/spec.md), criterios 1 a 14). Estado: ✅ unida a `main` (PR #82). Ataque: una ronda, sin críticas ni altas ([`rondas.md`](039-cobro/rondas.md)). Deuda, baja: **B-1**, si el precio del plan cambia entre cotizar una renovación con ajuste y cobrarla, el ajuste se guarda contra el precio nuevo; **B-3** (anterior), un plan de más de S/ 99999.00 no se renueva con comprobante. Primera de tres entregas (039a, 039b y 039c). Trae el cálculo único del cobro (`totalDelCobro`; después de crear la matrícula, el total sale de lo guardado), quita los códigos de descuento (`descuentos`, sus rutas, su pantalla y su permiso), deja que la secretaria ajuste el monto también al renovar, cambia R9 por «Ajustes de monto» y da a R13 su permiso (`EXCEPCIONES_ADMINISTRADOR`). Migración `20261224060000_precio_fijo`: se detiene si hay matrículas, así que hay que recrear la base de desarrollo y la de pruebas (ver la guía). Cierra las deudas F1 y F2 de la 037.
- **039b · Cobro: un pago para varios meses (modelo)** (D-43, punto 6; [`spec.md`](039-cobro/spec.md), criterios 15 a 27). Estado: ✅ unida a `main` (PR #83). Ataque: una ronda, sin críticas ni altas; deuda baja en [`rondas.md`](039-cobro/rondas.md). Trae la tabla `cobros` (un cobro son de 1 a 12 meses seguidos, con una matrícula por mes; un pago es de un cobro, y como mucho hay un pago abierto por cobro) y el disparador `cobros_completos`, que comprueba al confirmar que cada cobro tiene exactamente sus meses. Migración `20261224120000_cobros`: se detiene si hay matrículas, así que hay que recrear la base de desarrollo y la de pruebas (ver la guía). La API todavía vende un solo mes; vender varios llega con la 039c. Segunda de tres entregas (039a, 039b y 039c).
- **039c · Cobro: varios meses y meses futuros** (D-43, puntos 6, 7 y 20; [`spec.md`](039-cobro/spec.md), criterios 28 a 53). Estado: ✅ unida a `main` (PR #84). Ataque: una ronda, sobre el servidor (la web todavía no existía), sin críticas ni altas; una media, F1 (un monto que no es un número respondía 500 en vez de 400), corregida. Deuda, baja, en [`rondas.md`](039-cobro/rondas.md): **F2**, quien solo tiene meses futuros pagados no sale en el listado de mensualidades (la 043a la cierra con «Por empezar», criterio 19); **F3**, el panel del alumno solo muestra los cierres de M y M+1 aunque tenga más meses pagados; **F5**, la app puede escribir `liberada_en` al insertar una matrícula, aunque ninguna ruta lo hace. **F4** (el formulario y el reporte de asistencia, lentos con estadísticas viejas) quedó corregida; no se midió con recuperaciones de un cierre. La corrida de carga cumple todas las metas, sin medir el QR ([informe](026-pruebas-de-carga/informes/2026-12-25-039c-nube.md)). Trae las rachas de 1 a 12 meses, desde M hasta M+12; el día 15; el cupo y la prioridad calculados en cada lectura (`titularesDelMesSql`); «Liberar meses» (solo administrador, sin devolver dinero); «Pagado hasta»; el cambio de horario «en adelante» y el nivel en meses futuros. Migración `20261225120000_sin_aperturas`: quita las aperturas y los días de prioridad, agrega `liberada_en` y **no exige recrear la base**. Tercera y última entrega de la 039.
- **041a · Entrenador: datos limitados y aprobaciones** (D-43, punto 16, P6 y P7; [`spec.md`](041-entrenador-aprobaciones/spec.md)). Primera de dos entregas de ruta crítica: el entrenador ve de cualquier alumno de la academia solo lo que necesita para cuidarlo y lo busca por nombre; lo que evalúa, recomienda o comenta queda pendiente hasta que recepción lo confirma. Migración `20261223161512_propuestas_del_entrenador`. Estado: ✅ unida a `main` (PR #78). Ronda 1 del ataque adversarial (`rondas.md`): sin críticas ni altas; una media (F-1, corregida en 396ef440, con su prueba `interbloqueo-con-el-entrenador.test.ts`) y dos bajas que quedan como deuda. **Deuda:** F-2, reenviar una evaluación igual a la confirmada después de rechazar otra del mismo mes deja la ficha del entrenador en «Rechazada» hasta fin de mes (los criterios 13 y 27 tienen que fijar la regla; la familia ve lo correcto); F-3, el buscador no pliega acentos ajenos al español (`À`, `Ç`; viene de la 025 y afecta también a la lista de recepción). Comprobaciones de cierre del orquestador sobre 6dec0a20: sin fallas nuevas (`rondas.md`). Riesgos aceptados de la spec: todo entrenador ve los datos médicos de todos los alumnos (D-43), mitigado por los tres datos, el buscador sin lista y con límite, y el registro de consulta (P-2); el límite de búsquedas no impide copiar nombres con paciencia; en una emergencia el entrenador no tiene teléfonos; aprobar puede atrasarse, y una rechazada tras fin de mes se pierde; el límite por usuario vive en memoria de cada proceso, como en la 027. No trae la 041b (fotos con aprobación).
- **041b · Entrenador: fotos con aprobación** (D-43, punto 16, P-4; [`spec.md`](041-entrenador-aprobaciones/spec.md)). Segunda y última entrega de la 041: lo que sube el entrenador queda pendiente hasta que recepción lo aprueba o lo rechaza, y la secretaria ve las fotos sin subirlas ni borrarlas. Migraciones `20261224000030_estados_de_foto` y `20261224000031_fotos_con_aprobacion`. Estado: unida a `main` (PR #80). Ronda 1 del ataque adversarial (`rondas.md`): sin críticas, altas ni medias; cuatro bajas: F-1 corregida en la misma entrega y tres como deuda. **Deuda:** F-2, «Mis propuestas» corta en 100 sin avisar (sin `hayMas`), así que un rechazo reciente puede quedar fuera; F-3, dos entrenadores con el mismo nombre y apellidos salen en una sola tarjeta de fotos cuando van seguidas, porque la bandeja no trae el id del entrenador (aprobar sigue siendo por foto y la auditoría es correcta); F-4, con homónimos, la web ofrece «Borrar» en una foto aprobada de otro entrenador, y la API responde 404. Lo que no se probó: el lote de «Aprobar las {n}» cuando la sesión pasa a otra persona con sesión válida. Riesgo aceptado de la spec: las pendientes de un entrenador ocupan el límite de fotos de todos (recepción las resuelve o el administrador las borra). La deuda de la 041a (F-2 y F-3) sigue abierta.
- **043a · Avisos, bloqueo y reactivación de la cuenta** (D-43, punto 20; [`spec.md`](043-pagos-pendientes/spec.md), criterios 1 a 21). Estado: ✅ unida a `main` (PR #85). Ataque: una ronda, sobre el servidor, sin críticas ni altas ([`rondas.md`](043-pagos-pendientes/rondas.md)); una media, **F1** (un pago en revisión reactivaba una cuenta que volvió a deber), corregida con el criterio 12 y DT-11. La web no pasó por el ataque adversarial. Deuda, baja: **F2**, si el bloqueo empieza por un rechazo o una liberación, `bloqueada_desde` dice el día 16 de la deuda y no el día en que la cuenta dejó de funcionar (no cambia el acceso). Deuda del informe de carga ([informe](026-pruebas-de-carga/informes/2026-12-26-043a-nube.md)): con cientos de bloqueos abiertos a la vez y sin estadísticas de `bloqueos_cuenta`, la consulta de la sesión une esa tabla después de leer todos los abiertos de la academia (0,6 a 1,0 ms con 700); con `ANALYZE` vuelve a buscar por alumno. No se ha cambiado. Deuda, baja: una dirección inexistente bajo `/panel` muestra «Página no encontrada» también con la cuenta bloqueada, porque la ruta `*` está fuera de `RutaConSesion`. La F2 de la 039c queda resuelta (criterio 19, «Por empezar»). Trae la migración `20261226120000_bloqueos_cuenta` (sin recrear la base), la función de estado, la segunda consulta de la sesión del alumno, la pantalla de cuenta bloqueada, la reactivación y las listas «Por empezar» y «Por reactivar». La 043b (asistencia sin pago) se documenta en su propia nota.
- **043b · Asistencia sin pago** (D-43, punto 19 y P9; [`spec.md`](043-pagos-pendientes/spec.md), criterios 22 a 39). Estado: ✅ unida a `main` (PR #86). Es la segunda y última entrega de la 043. Ataque: una ronda, sobre el servidor, sin críticas ni altas ([`rondas.md`](043-pagos-pendientes/rondas.md)); una baja, **F2** (con el mes pagado, la ficha anunciaba asistencias por descontar que ningún pago iba a descontar), corregida con el criterio 37. La web no pasó por el ataque adversarial. Deuda, baja: **F1**, `GET /api/asistencias/sin-pago` tarda más si la base no tiene estadísticas (0,4 s con 150 alumnos pendientes, 5,2 s con 600 y 500 con 1 200; con estadísticas, menos de 100 ms; el autovacuum lo corrige en cerca de un minuto; **resuelta en la 045a**, commit `3901eb21`: en una academia que las estadísticas no conocen, con 1 200 pendientes, de más de 30 s a 14 ms); **F3**, el entrenador no recibe la marca `sinPago`, pero una asistencia del mes anterior sin matrícula le permite deducir que ese mes no se pagó (solo de sus propios alumnos); **F4**, la base acepta un detalle que apunta a un permiso de otro mes, o un `usadas` menor que lo asistido, y la API no lo alcanza; y el aviso de «Renovar», que anuncia todas las asistencias sin pago aunque el pago solo descuente las del plan. Pregunta abierta **D1** (en `rondas.md`): el horario del permiso sale del último mes pagado, aunque sea futuro.
- **044 · Reporte de inscripciones en línea** (D-43, punto 21 y P10; [`spec.md`](044-reporte-inscripciones-en-linea/spec.md), criterios 1 a 18). Estado: ✅ unida a `main` (PR #87). Ataque: una ronda, sobre el servidor, sin críticas ni altas ([`rondas.md`](044-reporte-inscripciones-en-linea/rondas.md)); dos medias, F1 y F2, corregidas en la misma entrega. La web no pasó por el ataque adversarial. Deuda, baja: **F3**, si cambian la foto mientras se arma el archivo, sale «No disponible» (volver a descargar lo arregla), y una sospecha sin comprobar: un nombre como `_x003D_1+1` podría verse como fórmula en Excel. Aceptada: **F4**, si un administrador pasa a secretaria mientras se arma, recibe el archivo; el sistema no cambia roles, y desactivarlo, cerrar su sesión o suspender la academia sí lo impiden.
- **045a · Clases extra y varias por día** (D-43, punto 15; [`spec.md`](045-clases-extra/spec.md), criterios 1 a 24). Estado: ✅ unida a `main` (PR #88). Ataque adversarial: dos rondas, sobre el servidor ([`rondas.md`](045-clases-extra/rondas.md)). La ronda 1 tuvo una falla alta, **F1** (una extra quitada al completar el plan tapaba una recuperable agendada después en esa misma clase y fecha), y una baja, **F2** (una extra quitada seguía contando como próxima clase del día); se corrigieron en la misma entrega. La ronda 2 no tuvo críticas ni altas. La web no pasó por el ataque adversarial. Deuda, baja: **F3** (con la hora llena por una extra de hoy ya terminada, cambiar el horario del alumno a esa hora responde `SIN_CUPO`; al día siguiente sí), **F4** (si la recuperación de un cierre cae a la hora de una extra y el alumno va, la ficha y su panel la muestran como «Falta»; R5 lo dice bien) y **O1**, pregunta para el responsable: con el plan completo, si a la hora de una recuperable se asigna después la recuperación de un cierre, la lectura responde `SIN_CLASES_RESTANTES` y no usa la recuperable (es el orden escrito, P-1 de la 018b). **O1 resuelta** (Bryan, 27/12/2026): usa la recuperable y entra (criterio 14), también si a esa hora cae su clase normal (**O2**); se entrega con la 035a. Deuda, baja: **O3** (si no va, la recuperable se ve como «Falta» en su detalle, pero la tarea no guarda la falta). Otras bajas, de la web y de la API: mover una extra cuyas fechas ya superan lo que le queda se rechaza (sí se puede quitar); el entrenador ve las extras con la etiqueta «Recuperación»; «Autorizar otra clase» en su propia clase, ya marcada, dice que la marque con el escaneo normal; con el alumno inactivo, la ficha ofrece asignar y el diálogo dice que no quedan clases; y el aviso «puede ir a las dos» sale también si le queda una sola clase. Trae las migraciones `20261228120000_asistencia_una_por_hora` y `20261228120100_clases_extra`, que no convierten datos ni recrean la base; hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`. Resuelve la F1 de la 043b (ver su nota). La 045b (pase al mes siguiente y avisos) va en su propia nota.
- **045b · Pase al mes siguiente y avisos** (D-43, punto 15; [`spec.md`](045-clases-extra/spec.md), criterios 25 a 34). Estado: ✅ unida a `main` (PR #89). Es la segunda y última entrega de la 045. Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas ([`rondas.md`](045-clases-extra/rondas.md)). Una media, **F5** (rendimiento): con una academia de unos 600 alumnos y un cierre de día completo recuperado, «Clases por completar» tardaba de 5 a 10 s y, con doce pedidos a la vez, la API respondía 500; corregida en esta misma entrega, con una prueba propia del backend que no es protegida. Sin comprobar en el ataque: la cuenta bloqueada, el permiso sin pago a la misma hora y la otra academia en las listas (solo las cubren las pruebas protegidas), el cambio de horario con F por la API, la semilla, la web, dos procesos de la API y k6. La web no pasó por el ataque adversarial. Deuda, baja: el último día del mes, después de la última clase, el aviso del alumno sigue diciendo «Pídelas en recepción antes del 31», aunque ya no quede ninguna clase por programar; y la condición de `horarios_con_clase` está repetida en `backend/src/modulos/recuperables/lectura-extras.ts` (la vista no se usa porque su unión interna no aguanta una academia que las estadísticas no conocen). No trae migraciones, paquetes ni variables nuevas.
- **Antes del lanzamiento:** el punto 15 de la D-43 (clases extra, varias por día y pase al mes siguiente), con sus avisos (P11): es la [045](045-clases-extra/spec.md), aprobada por Bryan el 26/12/2026, en dos entregas.

## Cambios del 29/12/2026 (D-44 y D-45)

| # | Historia | Ruta crítica | Estado |
| --- | --- | --- | --- |
| 046 | Lote de ajustes: marca Mybra Tech, «Contáctanos:», enlaces, datos de pago y logo por defecto | No | ✅ |
| 047 | Carnets: entrenador con foto, PDF con frente y dorso y descarga de todos | ✅ | En `main`: 047a (PR #95) y 047b (PR #97) |
| 048 | Apariencia por academia: colores e imágenes de fondo | ✅ | En `main`: 048a (PR #96) y 048b (PR #98, unida sin una corrida completa de CI en verde: GitHub dejó de iniciar los trabajos por facturación) |
| 049 | Límite de alumnos activos por academia | Sí | Implementada; pendiente de unir (rama `claude/awesome-brahmagupta-502d7b`) |

### Notas

- **047 · Carnets** (D-44, puntos 2, 4, 9 y 11, y D-45, puntos 2, 3, 5, 11, 12 y 13; [`spec.md`](047-carnets/spec.md)). La **047a** (criterios 1 a 28: el carnet y la foto del entrenador, y el carnet impreso con frente y dorso) está unida a `main` (PR #95, desde la rama `claude/047-carnets`). La **047b** (descargar todos los carnets, criterios 29 a 43) está en `main` (PR #97), con la ronda 1 del ataque adversarial, la revisión y la suite; su PDF del lote ya recibe los colores de la academia (`239b2a50`, ver la nota de la 048).
  - **Deuda de la 047a** (ronda 1 del ataque, 30/12/2026; las medias y las bajas no abren ronda, D-31; el detalle está en [`rondas.md`](047-carnets/rondas.md)). Sin fallas críticas ni altas.
    - **R1-1** (media, **resuelta en la 047b**): un logo dañado en el almacén (un PNG con la cabecera sana y los datos alterados) termina el proceso de la API al dibujar el PDF del carnet. La subida siempre recodifica la imagen, así que el archivo tiene que corromperse en disco. Ya pasaba antes de la 047. Resuelta en `backend/src/modulos/alumnos/logo-para-carnet.ts`: el logo se decodifica con `sharp` y se revisan los trozos del PNG; si falla, el PDF sale sin logo y sin dorso.
    - **R1-2** (baja): mientras se reemplaza una foto, una lectura puede salir con «Foto pendiente», porque se lee la clave y el archivo se borra antes de abrirlo. Arreglo: si la lectura falla, releer la clave una vez.
    - **R1-3** (baja): con un `COMMIT` incierto y otra subida en medio puede quedar un archivo huérfano (criterio 13). La lógica es la de la foto del alumno. Arreglo: si la clave releída no es la nueva ni la anterior, borrar también la anterior.
    - **R1-4** (baja): un `{id}` mal codificado (con `%`) responde 400 y no el 404 del criterio 5, igual que en las rutas de alumnos. No revela nada. Arreglo: aceptarlo en la spec.
  - **Deuda de la 047b** (ronda 1 del ataque, 31/12/2026; sin fallas críticas ni altas, y no hay segunda ronda, D-31; el detalle está en [`rondas.md`](047-carnets/rondas.md)):
    - **B-2 (media):** un almacén lento, por debajo de los 15 s por foto, retiene el único turno de la descarga sin un plazo total.
    - **B-3 (baja):** si el cliente corta justo mientras se escribe la auditoría, queda la auditoría sin archivo (nunca al revés).
    - **B-4 (baja):** quien recibe a goteo retiene archivos en memoria, sin tope de envíos por persona (heredado de la 044).
    - **B-6 (baja):** `GET /api/carnets/resumen` ignora un parámetro que no espera en vez de responder 400.
  - **Menores de la revisión de la 047a** (estado tras la 047b):
    - La condición «entrenador con carnet» (`rol` `ENTRENADOR` y `estado` `ACTIVO`) estaba escrita cuatro veces. **Resuelta en la 047b**: una sola definición, en `backend/src/modulos/carnets/entrenador-con-carnet.ts`, que usan la lista, el carnet, la foto y el lote.
    - `Miniatura`, en `frontend/src/modulos/carnet/PaginaCarnetsDeEntrenadores.tsx`, duplica `FotoDelCarnet` de `frontend/src/modulos/carnet/PiezasDelCarnet.tsx`: la misma lógica con otro tamaño. **Sigue abierta**: la 047b no la tocó. Conviene una sola pieza, con el tamaño como parámetro.
  - **Menores de la revisión de la 047b** (no abren ronda):
    - Con un logo dañado, `GET /api/carnets/resumen` dice `conDorso: true` aunque el PDF sale sin dorso: el resumen mira si hay clave de logo en la base, y el PDF sale sin dorso si el archivo no se puede leer.
    - La consulta de la clave del logo está escrita tres veces: en `leerClaveDeLogo` (`carnets/lectura-del-lote.ts`), en `carnets/carnet-entrenador.service.ts` y en `alumnos/carnet.service.ts`.
    - El comparador por apellidos (`Intl.Collator('es')`, con nombres e id) está duplicado en `carnets/lectura-del-lote.ts` y en `carnets/carnet-entrenador.service.ts`; hay una tercera copia en `alumnos/dominio/lista.ts`.
    - Los colores literales de las líneas de corte (`#75869c`, grosor 0,7 y trazo punteado) se repiten en `carnets/pdf/carnets-lote-pdf.ts` y en `alumnos/pdf/tarjeta.ts`.
    - En `frontend/src/modulos/alumnos/PaginaAlumnos.tsx`, el estado `rechazo` no se limpia tras un 401 o un 403 pasajero: la lista queda oculta hasta volver a abrir la pantalla.
  - **Prueba intermitente, ajena a la 047** (vista una vez en la suite completa, sin investigar): `backend/test/integracion/reportes-asistencia/sesion-con-turno.test.ts`, de la 034 (el «control» de su criterio 33), esperaba 4 elementos y recibió 3. Pasa 22 de 22 cuando corre sola, dos veces.

- **048 · Apariencia por academia** (D-44, puntos 6 y 7; D-45, puntos 2 y 13; D-46, punto 3; [`spec.md`](048-apariencia-academia/spec.md), criterios 1 a 40). Dos entregas. La **048a** (colores, criterios 1 a 20) está en `main` (PR #96): los criterios 16 y 17 para el carnet del alumno y el del entrenador ya cuentan con la 047a en `main`, y el 17 para la descarga de todos lo cubre la 047b. La **048b** (imágenes de fondo, criterios 21 a 40) está en `main` (PR #98). Ronda 1 del ataque adversarial de la 048a y de la 048b ([`rondas.md`](048-apariencia-academia/rondas.md)): sin fallas críticas ni altas.
  - **Deuda de la 048a** (ronda 1, 30/12/2026; las medias y las bajas no abren ronda, D-31):
    - **F1 (baja), sigue.** Una suspensión confirmada mientras se guardan colores no detiene el `PUT`: responde 200 y audita. Es el riesgo que ya aceptó la 002 (AR3-3). La 048b ya tiene el bloqueo de suspensión para las imágenes (`academias/bloqueo-de-estado.ts`), pero guardar colores no lo toma, así que F1 sigue abierta para los colores.
    - **F2 (baja), sigue.** Si se cierra «Apariencia» con el guardado en curso, al reabrir puede mostrar colores viejos y pisar los de otro Superadmin (`plataforma/hooks.ts`, `DialogoApariencia.tsx`). El cambio de 199da30 hace que el formulario no se edite mientras se guarda, pero «Cerrar» sigue activo, así que el riesgo no desaparece.
  - **Deuda de la 048b** (ronda 1, 31/12/2026; las medias y las bajas no abren ronda, D-31; el detalle está en [`rondas.md`](048-apariencia-academia/rondas.md)):
    - **R1-1 (media).** Si la sesión de plataforma se cierra mientras se recibe o guarda una imagen, el `PUT` responde 200, cambia la imagen y audita. Causa: `apariencia/fondos.service.ts`, `actorSuperadmin`, no relee `version_token`. Guardar colores se comporta igual.
    - **R1-2 (baja).** Un `GET` público entre leer la fila y leer el archivo, durante un cambio, puede dar 404 pasajero. Es la misma deuda R1-2 de la 022.
    - **Falta E2E** a 360 px de ancho con imagen en `/solicitud/{token}`, y de los pasos 2 y siguientes de la inscripción.
  - **Cambio visible en todas las academias: la marca del menú.** La marca de la opción activa del menú (la barra de 24 × 4 px y, en la PC, el punto) pasó de aqua `#2ec4c6` a aqua profundo `#0b7a7e`, que es el color de los botones, también en las academias sin colores elegidos. Con un color de botones elegido, la marca sigue ese color.
  - **Para la 047b (hecho en `239b2a50`):** su PDF del lote recibe los colores de la academia, leídos una sola vez en la misma transacción (criterio 17 de la 048). La 048a ya lo hacía para el carnet del alumno y el del entrenador.
  - **Migraciones:** `20261231140000_apariencias_academia` (048a) y `20261231150000_fondos_academia` (048b): tablas nuevas, sin datos ni conversiones, así que no hace falta recrear la base. No traen paquetes ni variables nuevas.

- **049 · Límite de alumnos activos por academia** (D-44, punto 10; D-45, puntos 5 a 9; D-47; [`spec.md`](049-limite-alumnos/spec.md), criterios 1 a 25). Implementada en la rama `claude/awesome-brahmagupta-502d7b`: **pendiente de unir**, sin ✅. Ronda 1 del ataque adversarial ([`rondas.md`](049-limite-alumnos/rondas.md)): sin fallas críticas ni altas.
  - **Deuda de la 049** (ronda 1, 31/12/2026; las medias y las bajas no abren ronda, D-31; el detalle está en [`rondas.md`](049-limite-alumnos/rondas.md)):
    - **F1 (media).** Los envíos en cola de una academia con límite esperan el bloqueo `limite-alumnos:` sin `lock_timeout`: el envío no fija `esperaMaximaDeBloqueoMs` (`inscripciones/inscripciones.service.ts`). Con un bloqueo provocado, pueden agotar las conexiones y dar 500 en otra academia.
    - **F2 (media).** Si se pierde la respuesta del envío que tomó el último lugar, al recargar el formulario se ven las inscripciones cerradas, aunque la solicitud existe. Cumple el criterio 22. Bryan decidió el 31/12/2026 dejarlo como está.
    - **F3 (baja).** Un `PUT` del límite o un envío en espera se confirma después de suspender la academia: `limite-alumnos.service.ts` no usa `exigirAcademiaActivaHastaConfirmar` (`academias/bloqueo-de-estado.ts`), que sí usan las imágenes de fondo (048b).
  - **Pendiente antes de unir:** las pruebas protegidas de integración (`backend/test/integracion/limite-alumnos/`) las corre la CI del PR, y hay que confirmarlas en verde. Revisar también el commit `a3fbe63`, posterior a la implementación de la API, que corrige una prueba protegida del criterio 8 (`conteo.test.ts`): aprobaba con quien no tenía la caja abierta. Las afirmaciones no cambian.
  - **Migración** `20261231160000_limite_alumnos`: una tabla nueva, sin datos ni conversiones, así que no hace falta recrear la base. No trae paquetes ni variables nuevas.

## Después del MVP

- **Fase 3:** en curso; ver la sección «Fase 3: inteligencia del negocio» (D-42).
- **Fase 4:** PWA, QR dinámico y certificados.
- **Último módulo:** facturación electrónica SUNAT (D-09), por academia (D-23).

## Pendiente técnico

- **Hecho (`e9103cd`, 26/11/2026): integración continua en trabajos paralelos.** Aprobado por Bryan el 26/11/2026. La
  integración del backend se reparte en 4 trabajos (`integracion`, con `--shard` de Vitest, D-31), cada uno con su propio
  PostgreSQL. El trabajo de Linux, que el 25/11/2026 había pasado a 90 minutos como solución provisional, vuelve a 60, y
  cada trabajo de integración tiene 60.
- **Pruebas de integración: una base por proceso.** Las pruebas de integración comparten una sola base de datos y chocan si dos procesos corren a la vez. En la revisión de la 008b, 10 pruebas de `verificacion-aprobar-007b.test.ts` fallaron en la suite completa por eso; repetido solo, ese archivo pasa 26 de 26. Conviene una base por proceso.
- **Entorno: `.env` con `NODE_ENV=development` (hallazgo de la 021a, 08/12/2026).** `npm run build` con el `.env` local dejó un bundle de desarrollo: `loadEnv` de Vite lee `NODE_ENV=development` de `.env`, y en el `dist` aparecen las marcas de React de desarrollo. Además, en `.env.example`, `SUPERADMIN_NOMBRE` tiene espacios sin comillas, y `. ./.env` falla en bash. La 021 no cambia `.env.example`; queda pendiente.
