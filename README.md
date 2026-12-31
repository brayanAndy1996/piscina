# Mybra Tech · Sistema de gestión para academias de natación

Sistema web de gestión para academias de natación en Perú, pensado para varias academias en una misma instalación
(D-23): inscripción en línea, cobros y caja, verificación de pagos por Yape o transferencia, carnet digital con QR,
asistencia, mensualidades, rendimiento de los alumnos y un panel de consulta para alumnos y apoderados.

## Qué está construido

**000 · Esqueleto** está unida a `main` y deja la base técnica:

- **API** (NestJS, en `/api`):
  - `GET /api/salud`: responde 200 si la API y la base de datos responden, y 503 si la base no responde, en menos de
    3 segundos.
  - Errores con un formato común (`NO_ENCONTRADO`, `ERROR_INTERNO`), cabeceras de seguridad con `helmet` y sin CORS,
    porque la web y la API comparten dominio.
  - Registros en JSON, con los valores de cookies y credenciales ocultos. Valida la configuración al arrancar, sin
    mostrar valores.
  - Reloj inyectable (`RELOJ`) para controlar la hora en las pruebas.
- **Web** (React, en `/`): la página de inicio muestra el título "Mybra Tech" y el estado del sistema ("Sistema en
  línea", "Sin conexión con la base de datos", entre otros). Las rutas desconocidas muestran "Página no encontrada"
  con un enlace para volver al inicio.
- **Calidad y método:** Vitest, ESLint, Prettier, `husky` con `lint-staged`, verificación de pruebas protegidas y de
  secretos, hook de sesión para la nube (D-26) e integración continua en GitHub Actions: Linux con PostgreSQL real,
  Windows y pruebas protegidas.
- **Pruebas E2E** con Playwright: comprueban que la web abre y muestra "Sistema en línea".

**001 · Academias y aislamiento** está unida a `main`. Trae:

- **Academias:** cada academia tiene un nombre y un nombre corto (de 3 a 30 caracteres, en minúsculas, que no se puede
  cambiar; D-27). La plataforma la crea, la lista, la suspende con un motivo obligatorio y la reactiva. Una academia
  suspendida conserva sus datos.
- **Superadmin:** su cuenta se crea, y su clave se restablece, con `npm run plataforma:superadmin`; no hay registro por
  la web (D-29). Inicia sesión en `/plataforma/ingresar`, con una cookie `httpOnly` de 8 horas. Cinco intentos fallidos
  seguidos bloquean la cuenta 15 minutos, y hay un límite de 10 peticiones por minuto desde una misma conexión (027).
- **Aislamiento entre academias:** la API se conecta con el rol `aquagestion_app`, sin superusuario ni `BYPASSRLS`.
  PostgreSQL filtra las tablas por academia con seguridad a nivel de fila (RLS), también para el dueño de las tablas.
  Cada transacción fija la academia o el contexto de plataforma, y si el rol no es seguro, la API no atiende datos.
  Detalles en [`docs/arquitectura.md`](docs/arquitectura.md).
- **Auditoría:** las altas, suspensiones y reactivaciones de academias, y el alta y el restablecimiento del superadmin,
  quedan en la auditoría de la plataforma. Los inicios de sesión van solo al registro técnico. Todavía no hay pantalla
  para verla.
- **Configuración:** la tabla de configuración por academia existe; sus claves y valores por defecto son de la 003.
- **Ruta pública:** `GET /api/a/{nombreCorto}` devuelve el nombre de una academia activa, sin su id ni su estado (desde la 005a, también su teléfono). Responde
  404 si no existe y 403 si está suspendida.
- **Datos de ejemplo:** `npm run db:semilla` (y `npm run db:preparar`) crea, si no existen, las academias `delfines`
  ("Academia de Natación Los Delfines") y `tiburones` ("Club de Natación Tiburones") y el superadmin de desarrollo. Los
  usuarios de ejemplo de cada academia son de la 002.
- **Web:** `/plataforma/ingresar` y `/plataforma/academias`, para crear, suspender y reactivar academias y para cerrar
  sesión. `/plataforma` lleva a la lista.
- **Pruebas E2E de la plataforma:** `e2e/pruebas/plataforma.spec.ts`, con Playwright. El superadmin ingresa, crea,
  suspende y reactiva una academia, y cierra sesión. A 360 px, la plataforma se ve completa, sin desplazamiento
  horizontal.

**002 · Autenticación y roles por academia** está unida a `main` (17/11/2026). Trae:

- **Ingreso por academia:** `/a/{nombreCorto}/ingresar`, con el DNI y la contraseña. La sesión va en la cookie `aq_sesion`
  (`HttpOnly`, `SameSite=Strict`): 12 horas para el personal y 30 días para el alumno. "Cerrar sesión" la cierra en todos
  los dispositivos de esa cuenta.
- **Contraseñas:** la inicial es el DNI, y se cambia al primer ingreso (y después, desde el panel). Tiene de 8 a 128
  caracteres, distintos del DNI y de la actual, y se guarda con argon2. Cinco intentos fallidos seguidos bloquean la cuenta
  15 minutos por defecto (desde la 003, cada academia los configura), y un restablecimiento la desbloquea. El ingreso
  admite 10 peticiones por minuto desde una misma IP (contador
  en memoria de cada instancia); desde la 027, son 60 peticiones y 10 fallos por minuto por conexión.
- **Roles:** administrador, secretaria, entrenador y alumno, con un rol por cuenta (DR-7 de 002). El DNI es único dentro de
  cada academia (D-28). La matriz de permisos está en `packages/contratos/src/permisos.ts`; la API la aplica con un guard, y
  una ruta de academia sin permiso declarado responde 403.
- **Personal:** en `/panel/usuarios`, el administrador lista (también a los inactivos), crea, desactiva, reactiva y
  restablece. En `/panel/restablecer`, el administrador y la secretaria (esta, solo a alumnos) buscan por DNI y restablecen
  la contraseña.
- **Superadmin:** en `/plataforma/academias`, el botón **Administradores** de cada academia muestra sus administradores,
  crea uno y restablece su contraseña. La pregunta N11 sigue abierta: quien crea o restablece un administrador conoce su
  clave inicial, que es su DNI.
- **Auditoría:** crear, desactivar, reactivar y restablecer cuentas, y cambiar la contraseña, quedan en la auditoría de la
  academia. Los inicios de sesión solo van al registro técnico, sin DNI ni claves. Todavía no hay pantalla para verla.
- **Datos de ejemplo:** `npm run db:semilla` crea un usuario por rol en `delfines` y un administrador en `tiburones`, con
  DNIs inventados y la contraseña inicial igual al DNI. Desde la 003, también deja un teléfono de ejemplo en `delfines`.
  Los detalles están en la guía.
- **Pruebas E2E de la autenticación:** `e2e/pruebas/autenticacion.spec.ts`. El superadmin crea una academia y su
  administrador; el administrador cambia su contraseña y crea una secretaria, que también debe cambiarla al entrar.

**003 · Configuración de la academia** está unida a `main`. Trae:

- **Valores de cada academia:** la tolerancia de tardanza, los días para marcar una mensualidad "por vencer", los intentos
  fallidos antes del bloqueo, la duración del bloqueo y el teléfono (desde la 039c, sin los días de prioridad para renovar,
  que se quitan). Sin valor
  guardado, vale el valor por defecto. Las claves y los rangos están en [`docs/arquitectura.md`](docs/arquitectura.md).
- **Pantalla:** `/panel/configuracion`, con la opción **Configuración** del menú del panel, solo para el administrador.
  La cabecera del panel muestra el nombre y el teléfono de la academia.
- **Bloqueo del ingreso con valores propios:** los intentos y la duración del bloqueo son de cada academia, y también
  valen para el cambio de contraseña. Un bloqueo que ya está puesto no cambia si se modifican los valores, y el mensaje
  dice cuántos minutos faltan. El bloqueo del superadmin sigue fijo (5 intentos y 15 minutos).
- **API:** `GET` y `PATCH /api/configuracion` (solo el administrador) y `GET /api/mi-academia` (nombre, nombre corto y
  teléfono de la academia de la sesión). Cada cambio guardado queda en la auditoría de la academia.
- **Quién lo usa:** los días por vencer los lee la 010b (los días de prioridad los leían la 010a y la 010d hasta la 039c). La tolerancia de
  tardanza la lee la asistencia desde la 009a. El teléfono se ve en el panel y, desde la 005a, en las páginas públicas.
- **Datos de ejemplo:** la semilla deja un teléfono de ejemplo en `delfines`; `tiburones` queda con los valores por
  defecto.

Todavía no trae los permisos de cada módulo (cada historia aplica su alcance), el alta de las cuentas de alumno (la 007a la crea al confirmar un pago), la pantalla de auditoría (Fase 3), la recuperación de la contraseña por correo (se pide en recepción), el logo ni el cambio del nombre de la academia (DR-2 y DR-5 de 003), ni el cambio del
DNI, del nombre o del rol de una cuenta.

**004 · Planes y clases con aforo** está unida a `main` (19/11/2026).
Trae:

- **Planes** (`/panel/planes`, solo el administrador): nombre único en la academia (no distingue mayúsculas, ni espacios o
  caracteres invisibles que se ven iguales); de 1 a 6 veces por semana; de 1 a 31 clases por mes; duración de 15 a 60
  minutos (60 por defecto, informativa); precio con IGV incluido, de S/ 0.01 a S/ 99,999.99 y con hasta dos decimales; días,
  franjas (bloques de 1 hora) y niveles permitidos; vigencia opcional, y activo o inactivo. El estado (Vigente, Programado,
  Vencido o Inactivo) se calcula con la fecha de Lima. Los planes se desactivan; desde la 037a, un plan que nunca tuvo
  alumnos se puede eliminar (ver la 037a más abajo).
- **Clases y horarios** (`/panel/clases`): la semana, de lunes a sábado, en una grilla de 06:00 a 21:00, en bloques de 1 hora (en el celular, un
  día a la vez). Cada clase tiene nivel (Básico, Intermedio o Avanzado), día, bloque, entrenador y aforo de 20 a 50 (hasta la 038b; desde ella, la clase no tiene aforo y el cupo es de la hora). Un
  entrenador no tiene dos clases en el mismo bloque, y hay como mucho una clase por nivel en cada bloque: la base lo
  garantiza. Se cambian el entrenador, el aforo (hasta la 038b), la vigencia (desde la 031a) y si la clase está activa; el nivel, el día
  y la hora no se cambian (para moverla, se desactiva y se crea otra). Las clases tampoco se borran.
- **Cupo:** todavía no hay inscritos. Esta historia deja el bloqueo común del cupo (`bloquearClasesParaCupo`, hasta la 038b; desde ella, `bloquearHorasParaCupo`) y sus reglas
  para las historias siguientes, en [`docs/arquitectura.md`](docs/arquitectura.md).
- **API:** `GET` y `POST /api/planes`, `PATCH /api/planes/{id}`, `GET` y `POST /api/clases` y `PATCH /api/clases/{id}`,
  todas con el permiso `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo el administrador). Cada cambio queda en la auditoría de la
  academia.
- **Datos de ejemplo:** `delfines` tiene un segundo entrenador, dos planes y cinco clases, dos de ellas el lunes a las
  18:00 (la 005a suma tres más). `tiburones` queda sin planes ni clases.
- **Lo que todavía no trae:** el horario del entrenador (012) y los días de cierre (017). Las inscripciones y las reservas llegan con la 005a (abajo).

**005a · Inscripción pública, reserva y seguimiento** está unida a `main` (PR #8, 20/11/2026).
Trae:

- **Formulario público** en `/a/{nombreCorto}/inscripcion`, sin sesión, para el celular y para la PC de recepción. Pasos:
  datos personales, ficha médica, apoderado (solo si la persona es menor de 18 años), plan y horario, y resumen con los
  consentimientos. Desde la 037a, el apoderado va antes de la ficha, y la ficha médica es opcional (ver la 037a más abajo). Desde la 038c, la primera pregunta es «¿A quién inscribes?» (ver la 038c).
  Hasta la 038b se ofrecían solo las clases con cupo del nivel elegido, una por día; desde la 038b, las horas con cupo, y desde la 038c, todos los planes (ver esas historias). El monto es el precio del plan por el mes, con IGV incluido y redondeado hacia arriba al sol entero,
  sea cual sea el día en que se inscribe (hasta la 039a, entrar a mitad de mes costaba proporcional).
- **Reserva del cupo:** al enviar, la solicitud reserva su lugar con un código (`AQ-` y seis caracteres) y un enlace de
  seguimiento. La reserva vence a las 24 horas o al fin del mes en Lima, lo que ocurra primero. Ninguna clase pasa de su
  cupo (de la clase hasta la 038b; de la hora desde ella), aunque dos personas tomen el último lugar a la vez.
- **Seguimiento:** `/a/{nombreCorto}/solicitud/{token}`, con el enlace, y `/a/{nombreCorto}/solicitud`, con el código y el
  DNI. El enlace lleva un token aleatorio, y la base guarda solo su SHA-256. El correo con el enlace está apagado por
  defecto (028): hoy no sale ningún correo, y el enlace se ve en la pantalla de confirmación.
- **Límites por conexión:** lecturas, cotización, envío y consulta tienen su propio límite, y una conexión tiene como mucho
  cinco solicitudes sin pagar. Las IPv6 se agrupan por bloque /64. Detalles en
  [`docs/arquitectura.md`](docs/arquitectura.md).
- **API nueva:** `GET /api/a/{nombreCorto}/inscripcion`, `POST /api/a/{nombreCorto}/inscripcion/cotizacion`,
  `POST /api/a/{nombreCorto}/inscripcion` y `POST /api/a/{nombreCorto}/solicitudes/consulta`. `GET /api/a/{nombreCorto}`
  suma el teléfono. `PATCH /api/clases/{id}` acepta `confirmarAforoMenor` y responde 409 si el aforo baja de los inscritos (hasta la 038b; desde ella, el cupo de la hora se confirma con `confirmarCupoMenor`)
  o si se desactiva una clase con inscritos (DR-5 de 004).
- **Teléfono público:** la página de ingreso, la de inscripción y la de seguimiento muestran el teléfono de la academia
  (DR-4 de 003).
- **Datos de ejemplo:** `delfines` suma tres clases de Básico (martes a jueves, a las 18:00) y tres clientes con solicitud
  (`AQ-SM0001`, `AQ-SM0002` y `AQ-SM0003`). `tiburones` queda sin solicitudes.
- **Variables de entorno:** esta historia no agrega ninguna a `.env.example`.
- **Detrás de un proxy:** `PROXIES_DE_CONFIANZA`, en el `.env` del servidor, declara qué proxies son de confianza. Vacía,
  que es el valor por defecto y lo correcto en tu PC, la API usa la dirección de la conexión. En el servidor, el proxy debe
  quedar como dice la [guía de despliegue](docs/guia-despliegue-proxy.md) (027).
- **Cómo probarla en tu PC:** con `npm run dev` encendido, abre http://localhost:5173/a/delfines/inscripcion. El paso a paso
  está en la guía, en «Probar la inscripción pública». Las pruebas automáticas corren con `npm test` (necesita PostgreSQL) y
  con `npm run test:unit`.
- **Lo que todavía no trae:** la renovación y el cambio de horario (010). El cobro en efectivo y el paso a alumno llegaron con la 007a, y el pago por Yape o transferencia, con la 007b.

**005b · Foto de la inscripción y panel de solicitudes** está construida y unida a `main`. Trae:

- **Foto opcional en el formulario:** en el paso **Foto (opcional)**, antes del resumen, la persona elige una imagen JPG o PNG
  de hasta 5 MB. Ve una vista previa, y la página avisa antes de subirla si el tipo o el tamaño no sirven. La foto se sube sola
  después de crear la solicitud. Si la subida falla, la solicitud queda creada y el enlace de seguimiento permite subirla de nuevo.
- **La API comprueba la imagen** (que sea un JPEG o un PNG de verdad, que se pueda decodificar, de 100 a 8000 píxeles por lado y
  como mucho 40 megapíxeles) y la guarda como JPEG de como mucho 800 píxeles, **sin metadatos** (sin EXIF ni coordenadas GPS).
  Lo guardado nunca es el archivo subido. Cada conexión puede subir 10 fotos por hora.
- **Seguimiento con foto:** mientras la solicitud sea editable (pendiente de pago y no vencida), el enlace de seguimiento muestra
  "Foto cargada" o permite subir o cambiar la foto. Con la vista reducida no hay control para subirla.
- **Panel de solicitudes** en `/panel/solicitudes`, para `ADMIN` y `SECRETARIA`: lista las solicitudes con el filtro Activas,
  Vencidas, Canceladas o Todas, con los datos de contacto, el plan, los días y las horas, el monto y la fecha límite de la reserva.
  **Cancelar** pide un motivo, libera el cupo y deja su auditoría. La persona no recibe correo, y su foto no se borra.
- **«Nueva inscripción»** en el menú del panel abre, en otra pestaña, el formulario público de la academia, para inscribir a
  alguien en recepción. Desde recepción, la foto se elige en ese mismo paso.
- **Ocupación:** la grilla de `/panel/clases` muestra "inscritos / aforo" (hasta la 038b; desde ella, «{ocupados} de {cupo}» por hora), y al bajar el aforo (desde la 038b, el cupo de la hora) por debajo de los inscritos, o al
  desactivar una clase con inscritos, la web pide confirmación o explica qué hacer (DR-5 de 004).
- **Almacén de archivos (`ALMACEN_DIRECTORIO`):** las fotos se guardan en la carpeta que indica esta variable, que por defecto es
  `backend/almacenamiento` (ignorada por git). Ninguna ruta de la API ni del servidor de desarrollo la sirve. La API no arranca si
  la ruta cae dentro de `frontend/`, `packages/` o `node_modules/`, o si tiene una forma de ruta que Windows no admite. Detalles en
  la guía, en «Dónde se guardan las fotos».
- **Dependencia nueva:** `sharp`, que recodifica las imágenes. Sus binarios de Windows vienen con `npm ci`.
- **Sin migraciones:** la 005b usa las tablas y los estados que ya creó la 005a.
- **Lo que todavía no trae:** agregar la foto después desde el panel y tomarla con la cámara de la PC (008); ver la foto desde la
  web (008, con el carnet); y la política de retención de las fotos de solicitudes no pagadas, que se define antes de producción.

La historia 005 (la 005a y la 005b) está en [`specs/005-inscripcion-publica/`](specs/005-inscripcion-publica/spec.md). Su estado
está en [`specs/backlog.md`](specs/backlog.md).

**006a · Caja del día** está construida y unida a `main`; la 030a cambió la apertura, la reapertura y el alcance (ver la 030a más abajo). Trae:

- **Apertura:** la secretaria o el administrador abren su caja del día con su monto inicial, que puede ser cero. Desde la
  030a, cada persona tiene su propia caja abierta: pueden estar varias abiertas en la academia, pero solo una por persona.
  Si la caja de un día anterior sigue abierta, hay que cerrarla antes de abrir la de hoy.
- **Egresos:** siempre en efectivo, con una descripción (de 3 a 200 caracteres), un monto y un comprobante opcional (hasta
  60 caracteres, por ejemplo «Boleta B001-123»). No pueden superar el efectivo esperado: el sistema responde 409
  `EFECTIVO_INSUFICIENTE`. Los movimientos no se editan ni se borran.
- **Cierre:** antes de contar, la caja muestra el esperado por método: efectivo, Yape y transferencia (estos dos no suman
  al efectivo). Al declarar el efectivo contado, la diferencia se ve mientras se escribe, y si no cuadra, la observación es
  obligatoria. El cierre guarda una foto de lo calculado y su resultado: cuadra, sobrante o faltante. Un cierre de una caja
  de un día anterior queda marcado como «tardío».
- **Sin reapertura (desde la 030a):** una caja cerrada no se vuelve a abrir, y la ruta de reapertura ya no existe (404).
  Cada cierre queda guardado, también los de las cajas que se reabrieron antes de la 030a. Un error que se descubre después
  del cierre se corrige con un ajuste del administrador (030a).
- **Ningún movimiento en una caja cerrada ni de otro día:** la aplicación lo comprueba con la fecha de Lima, y la base de
  datos rechaza además cualquier movimiento en una caja que no esté abierta (un trigger).
- **Auditoría:** cada apertura, egreso, cierre y ajuste queda en la auditoría de la academia, con quién, cuándo y qué.
  Todavía no hay pantalla para verla.
- **Web:** `/panel/caja`, con la opción **Caja** del menú del panel, para el administrador y la secretaria. Muestra
  **Tu caja**, la de quien entra.
- **API:** `GET /api/cajas/actual`, `POST /api/cajas`, `POST /api/cajas/{id}/egresos` y `POST /api/cajas/{id}/cierre`.
  La 030a suma `POST /api/cajas/{id}/ajustes`, solo para el administrador (`AJUSTAR_CAJA`), y quita la reapertura:
  `POST /api/cajas/{id}/reapertura` responde 404.
- **Interfaz para los cobros:** `registrarIngresoEnCaja`, `registrarEgresoEnCaja`, `registrarEgresoEnCajaAbierta` y `leerCajaAbierta` (en
  `backend/src/modulos/caja/`) son la forma en que la 007, la 016 y la 019 registran dinero en la caja. Los cobros en efectivo ya la usan
  desde la 007a; los de Yape y transferencia llegaron con la 007b. Sus reglas están en [`docs/arquitectura.md`](docs/arquitectura.md).
- **Datos de ejemplo:** `delfines` tiene una caja cerrada de la secretaria del 2 de noviembre de 2026, con un egreso de
  S/ 15.50 y un sobrante de S/ 0.50. Desde la 030a, tiene también una caja cerrada de hoy del administrador con un ajuste de
  S/ 20.00 que corrige la del 2 de noviembre. `/panel/caja` solo muestra tu caja, así que esas se ven en el historial
  (`/panel/cajas`, desde la 006b). `tiburones` queda sin cajas.
- **Sin paquetes ni variables nuevas.** La migración es `20261122120000_caja`.
- **Lo que llegó después:** los cobros de la 010 y la 016, y el egreso desde caja de los
  pagos a entrenadores (019). Las verificaciones de Yape y transferencia llegaron con la 007b. El historial y el PDF llegaron con la 006b.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, entra como la secretaria y pulsa **Caja**. El paso a paso está
  en la guía, en «Probar la caja del día».

**006b · Historial y PDF del cierre** está construida, encima de la 006a, y unida a `main`. Trae:

- **Historial:** `/panel/cajas`, con la opción **Historial de caja** del menú del panel, para el administrador y la
  secretaria. Lista las cajas entre dos fechas. Sin fechas, muestra los últimos 31 días hasta hoy, en la hora de Lima;
  el rango puede ser de como mucho 366 días. Cada caja muestra su estado, quién la abrió, los ingresos por método, los
  egresos y el último cierre (lo declarado, la diferencia y si fue tardío).
- **Alcance:** el administrador ve todas las cajas de la academia. La secretaria ve las que abrió y las que cerró alguna
  vez; desde la 030a, ya no ve la caja abierta ni la de hoy de otra persona. Lo que no le corresponde no aparece en la
  lista, y un enlace directo responde como si la caja no existiera.
- **Detalle:** `/panel/cajas/:id` muestra la caja con sus movimientos y todos sus cierres, cada uno con su reapertura si la
  tuvo (solo los cierres anteriores a la 030a). Es de solo lectura, salvo que el administrador cierre desde aquí la caja
  abierta de otra persona (030a).
- **PDF del cierre:** un botón **Descargar PDF** por cada cierre. El PDF (A4) trae la academia, la fecha de la caja, los
  movimientos hasta el cierre, los totales, el esperado, lo declarado, la diferencia, la observación y quién cerró. Se
  arma al pedirlo y no se guarda en ningún lado. Solo muestra caracteres latinos: lo demás sale como `?` en el PDF, aunque
  en la pantalla se vea bien.
- **Límites de descarga:** la API arma pocos PDF a la vez (2, con 8 en espera), y cada persona y cada academia tienen un
  cupo chico. Si aparece «Hay muchas descargas de PDF en curso», espera unos segundos y vuelve a pulsar.
- **Dependencia nueva:** `pdfkit` (y `@types/pdfkit` en desarrollo). No hay migración ni variables nuevas, y la semilla no
  cambia.
- **Lo que todavía no trae:** la facturación SUNAT (último módulo). Los reportes exportables y el dashboard son de la Fase 3. Las verificaciones de Yape y transferencia llegaron con la 007b. Los cobros de la 010 y la 016, y el egreso desde caja de los pagos a entrenadores (019), llegaron después.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, entra como el administrador o la secretaria y pulsa **Historial
  de caja**. El paso a paso está en la guía, en «Probar el historial y el PDF del cierre».

La historia 006 (la 006a y la 006b) está en [`specs/006-caja/`](specs/006-caja/spec.md). Su estado está en
[`specs/backlog.md`](specs/backlog.md).

**007a · Cobro en recepción y cuenta del alumno** está construida. Falta la verificación final (la suite completa, el lint, los tipos y la integración continua en Windows) y el PR para unirse a `main`. Trae:

- **Cobro en efectivo** en `/panel/solicitudes`, con el botón **Cobrar en efectivo**, para el administrador y la secretaria. Exige tu caja abierta (la de quien cobra): sin ella, la web dice «Abre tu caja antes de cobrar» y la API responde 409 `SIN_CAJA_ABIERTA`. El cobro confirma el pago, registra su ingreso en la caja (suma al efectivo esperado), deja al alumno como `ALUMNO_ACTIVO` con su cuenta y la matrícula `VIGENTE`, todo en una sola transacción. Un doble clic no cobra dos veces.
- **Cuenta del alumno:** su usuario y su contraseña inicial son su DNI, y el sistema le pide cambiar la contraseña al entrar. Si el DNI ya es de alguien del personal de la academia, el cobro responde 409 `DNI_DEL_PERSONAL` y no escribe nada.
- **Total a cobrar:** sale de lo guardado en el cobro (desde la 039b; antes, en la matrícula), redondeado hacia arriba al sol entero una sola vez. Si el monto cambió mientras la persona cobra, la API responde 409 `MONTO_CAMBIO` y la web muestra el total nuevo.
- **Ajuste del monto** (la secretaria y el administrador, con **Ajustar el monto**; hasta la 039a, solo el administrador): un monto entero de soles y un motivo. Solo se ajusta antes de cobrar, y queda en la auditoría de la academia.
- **Ticket interno** en `/panel/pagos/{id}/ticket`, para imprimir en papel de 80 mm o A4: número correlativo por academia, sin DNI y con la leyenda «Comprobante interno de pago. No es un comprobante electrónico SUNAT».
- **Seguimiento:** la solicitud confirmada aparece como **Pago confirmado**, con el método, la fecha, el número de ticket y el enlace para ingresar con el DNI. En el panel, el filtro **Confirmadas** la lista.
- **Recepción sin los límites por conexión:** las peticiones con la sesión de la secretaria o del administrador no cuentan en los límites por conexión de la inscripción ni en el de cinco reservas sin pagar. Cada solicitud que inscribe recepción queda registrada con el usuario que la inscribió.
- **Tabla de pagos en la base:** un pago confirmado no se guarda sin su movimiento de caja, y un pago resuelto no cambia. La base ya admite Yape y transferencia; su flujo llegó con la 007b.
- **Correo de pago confirmado** después de confirmar, al alumno y, si es menor, a su apoderado. Hoy está apagado por defecto (028): no sale ni se registra ningún correo.
- **Auditoría:** el cobro, el ajuste y las inscripciones de recepción quedan auditados. Los ids de la auditoría de la academia siguen el orden del instante en que se registraron.
- **Datos de ejemplo:** `delfines` tiene un ajuste de monto de ejemplo en la solicitud `AQ-SM0001`. Los datos de ejemplo no se auditan.
- **Lo que todavía no trae:** el carnet (008); las renovaciones y las mensualidades (010). La facturación SUNAT es el último módulo.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, entra como la secretaria, abre tu caja y pulsa **Solicitudes de inscripción**. El paso a paso está en la guía, en «Probar el cobro en efectivo, el ajuste y el ticket».

**007b · Yape y transferencia** está construida y pasó la suite completa, el E2E, el lint, el formato, los tipos y el build. Falta el PR para unirse a `main` y que pase la integración continua en Windows. Trae:

- **Pagar desde el seguimiento:** cuando la solicitud está en **Pendiente de pago** o en **Pago rechazado**, el enlace de seguimiento muestra **Pagar con Yape o transferencia**, con los datos de pago de la academia y el formulario del comprobante: método, número de operación, monto (igual al total a pagar), fecha de la operación y una imagen JPG o PNG de hasta 5 MB. La consulta con código y DNI solo muestra el estado: el formulario está en el enlace de seguimiento que da la inscripción.
- **Número de operación sin duplicados:** un número ya usado en un pago abierto del mismo método no se acepta otra vez, aunque se escriba con espacios, con ceros al inicio o en minúsculas. La web dice «Ese número de operación ya se registró».
- **Comprobante en revisión:** mientras la academia lo revisa, el seguimiento dice **Comprobante en revisión** y el cupo sigue reservado, sin fecha de vencimiento.
- **Bandeja «Pagos por verificar»** (`/panel/pagos`, para el administrador y la secretaria): los comprobantes pendientes, del más antiguo al más nuevo, con **Ver el comprobante**, **Aprobar** y **Rechazar**. Aprobar exige tu caja abierta («Abre tu caja antes de aprobar el pago»); confirma el pago, crea la cuenta del alumno si es nuevo, registra el ingreso como Yape o transferencia (no suma al efectivo) y ofrece **Imprimir ticket**. Rechazar pide un motivo de 3 a 200 caracteres, que ve el cliente en su seguimiento y en su correo; libera el cupo y no necesita caja.
- **Datos de pago** en **Configuración** (grupo **Datos de pago**): número y titular del Yape; banco, número de cuenta, CCI y titular de la transferencia. Desde la 023b, también el WhatsApp de la academia para enviar comprobantes (ver la 023). Los que quedan vacíos no se muestran al cliente.
- **Correos:** el de pago rechazado iría al alumno y, si es menor, a su apoderado, después de rechazar. Hoy está apagado (028): no sale ningún correo, y el motivo lo ve el cliente en su seguimiento.
- **Datos de ejemplo:** `delfines` tiene un Yape pendiente de verificación para la solicitud `AQ-SM0003` (DNI `20000003`), con un comprobante de ejemplo, y datos de pago de ejemplo.
- **Lo que todavía no trae:** la web no ofrece cancelar ni ajustar una solicitud con pago rechazado, aunque la API lo permite; el carnet (008); las renovaciones y las mensualidades (010).
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, el paso a paso está en la guía, en «Probar el pago con Yape o transferencia».

La historia 007 (la 007a y la 007b) está en [`specs/007-pagos/`](specs/007-pagos/spec.md). Su estado está en
[`specs/backlog.md`](specs/backlog.md).

**008a · Carnet digital y QR** está construida y pasó la suite completa, el E2E, el lint, los tipos, el build y las pruebas protegidas. Falta el PR para unirse a `main` y que pase la integración continua en Windows. Trae:

- **Mi carnet** (`/panel/mi-carnet`, para el alumno): su carnet con la academia, la foto o «Foto pendiente», el nombre, el DNI, el nivel, el plan, el horario, la vigencia y el QR, grande para mostrarlo en la entrada de la piscina. Es de solo lectura, y lo ve también con la matrícula vencida. **Descargar PDF** baja el carnet para imprimirlo.
- **Alumnos y carnets** (`/panel/alumnos`, para el administrador y la secretaria): desde la 025a, esta pantalla es la lista de alumnos de la 025 (ver esa entrada). La búsqueda `POST /api/alumnos/buscar` de esta historia sigue para la asistencia. Cada alumno lleva a su carnet (`/panel/alumnos/{id}`), con **Descargar PDF** y **Regenerar QR**.
- **PDF del carnet** (`carnet.pdf`): una hoja A4 con la tarjeta de 85,6 × 54 mm, lista para recortar, y debajo «Datos al» con la fecha. Lleva el DNI completo y el mismo QR de la pantalla. No se guarda: se arma al descargarlo.
- **El QR nace al pagar:** cuando un cliente pasa a alumno (cobro en efectivo, o aprobación de Yape o transferencia), recibe su QR, con 43 caracteres al azar y sin datos de la persona. El contenido del QR es `AQ1:` más ese token. Un cliente sin pago confirmado no tiene QR, y la base no lo acepta.
- **Regenerar QR** (solo el administrador y la secretaria): pide un motivo de 3 a 200 caracteres. El QR anterior deja de valer en la misma operación, y un doble clic no genera dos QR nuevos. La regeneración queda en la auditoría de la academia.
- **Foto pendiente:** un alumno sin foto muestra «Foto pendiente» en la búsqueda y en el carnet. La foto que se subió en la inscripción aparece en el carnet cuando la inscripción está confirmada.
- **Lo que todavía no trae:** agregar o cambiar la foto desde el panel y con la cámara (008b) y la lectura del QR en la entrada (009). La asistencia del alumno en su panel la trae la 011. La web del carnet todavía no tiene pruebas E2E (deuda en `specs/backlog.md`).
- **Datos de ejemplo:** la semilla no cambia. El carnet aparece cuando se confirma una solicitud de ejemplo: `AQ-SM0001` (cobro en efectivo) o `AQ-SM0003` (aprobación de su Yape).
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, el paso a paso está en la guía, en «Probar el carnet y el QR».

**008b · Foto desde el panel y cámara** está construida y pasó las pruebas protegidas, el E2E, el lint, los tipos y el build. La suite completa la corre la integración continua del PR, que falta para unirse a `main`. Trae:

- **Foto desde el carnet** (`/panel/alumnos/{id}`, para el administrador y la secretaria): el botón dice **Agregar foto** si el alumno no tiene foto, y **Cambiar foto** si ya tiene una. El diálogo ofrece **Elegir un archivo** (un JPG o un PNG, con su vista previa; si pesa más de 5 MB, la página lo avisa antes de subirlo) o **Usar la cámara**. Con la cámara, **Tomar foto** la congela, **Volver a tomar** la descarta y **Usar esta foto** la guarda.
- **Foto desde una solicitud** (`/panel/solicitudes`): en las tarjetas activas y confirmadas, **Agregar la foto** abre el mismo diálogo. Las vencidas y las canceladas no tienen el botón. Por ahora, el botón dice «Agregar la foto» aunque la solicitud ya tenga foto (deuda de la 008b).
- **La cámara** necesita el permiso del navegador y un contexto seguro: `localhost` o HTTPS. Al cerrar el diálogo, al cambiar de opción o al salir de la página, la cámara se apaga. Sin permiso o sin cámara, la web dice «No se pudo usar la cámara. Revisa el permiso del navegador o elige un archivo.»
- **Lo que se guarda:** la foto se recodifica como JPEG sin metadatos (EXIF, GPS, XMP y los demás) y se guarda en la carpeta de la academia dentro de `ALMACEN_DIRECTORIO`; la foto anterior se borra después de confirmar. Cada cambio queda en la auditoría de la academia, con quién lo hizo, cuándo y si fue desde el carnet o desde la solicitud.
- **Lo que todavía no trae:** la lectura del QR en la entrada (009). La asistencia del alumno en su panel la trae la 011. Las deudas de la 008b (dos medias, que se resuelven antes de producción; dos bajas, y los menores de la revisión) están en `specs/backlog.md`.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, el paso a paso está en la guía, en «Probar la foto desde el panel».

La historia 008 (la 008a y la 008b) está en [`specs/008-carnet-qr/`](specs/008-carnet-qr/spec.md). Su estado está en
[`specs/backlog.md`](specs/backlog.md).

**009a · Asistencia por QR y manual** está unida a `main` (PR #18, 26/11/2026). Pasó las pruebas protegidas, el ataque adversarial (una ronda, sin fallas críticas ni altas), la suite completa, el E2E, el lint, el formato, los tipos y el build. Trae:

- **Marcar la asistencia** en `/panel/asistencia`, con la opción **Asistencia** del menú del panel, para el administrador y la secretaria. **Escanear** lee el QR del carnet con la lectora USB (el campo **Lectora de QR**, que se vacía en cada lectura) o con **Usar la cámara**. **Buscar alumno** busca por DNI o nombre y, en cada resultado, ofrece **Registrar asistencia**.
- **El resultado** ocupa la pantalla. En verde, **Asistencia registrada**, con la foto (o «Foto pendiente»), el nombre, el nivel, la clase de hoy, **Puntual** o **Tarde**, «Llegó a las HH:MM» y «Le quedan X de Y». En rojo, **No puede ingresar** y el motivo, como «No tiene una mensualidad vigente.». En amarillo, **Atención**, con el motivo y el detalle, como «Su clase empieza a las 18:00.» o «Marcó a las 18:05 (Puntual, con el QR).».
- **Las reglas:** la asistencia solo se marca mientras dura la clase del alumno, desde su hora de inicio (incluida) hasta la de fin (excluida), en la hora de Lima. Una por día (desde la 045a, una por hora). Es puntual hasta la tolerancia de la academia (10 minutos por defecto) y tarde después. Cada asistencia descuenta una clase de la mensualidad. Sin mensualidad vigente, sin clases restantes, con el alumno inactivo o con el pago en verificación, no se registra.
- **El QR:** un QR de otra academia, inventado o regenerado responde siempre igual: «El QR no corresponde a ningún alumno de esta academia.».
- **Sin duplicados:** un doble clic o un reintento con la misma clave no registra dos veces. `POST /api/asistencias/qr` y `POST /api/asistencias/manual` responden 201, o 200 con `repetida: true`. La web ignora la misma lectura durante 5 segundos.
- **Auditoría:** el marcado normal no se audita: la fila de la asistencia guarda quién, cuándo y cómo. `HEAD` sobre `/api/asistencias` responde 404.
- **Dependencia nueva:** `html5-qrcode` (2.3.8) en la web, que se carga solo al encender la cámara. Migración `20261125190000_asistencias`.
- **Datos de ejemplo:** la semilla no cambia. Para probarla hace falta una clase en curso (ver la guía).
- **Lo que todavía no trae:** las faltas, el registro posterior y la consulta del mes, que son de la 009b (abajo); las recuperaciones (018), las clases particulares (016) y la asistencia en otro horario (020). La asistencia del alumno en su panel la trae la 011. Las dos fallas medias de la ronda 1 del ataque (R1-1 y R1-2) las corrige la 009b, y el resto de la deuda está en `specs/backlog.md`.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, entra como la secretaria y pulsa **Asistencia**. El paso a paso está en la guía, en «Probar la asistencia».

**009b · Faltas, registro posterior y consulta del mes** está unida a `main` (PR #19, 26/11/2026). Pasó las pruebas protegidas, el ataque adversarial (una ronda, sin fallas críticas ni altas), la revisión, el E2E, el lint, los tipos y el build. La suite completa la corre la integración continua del PR sobre la versión final, porque la última corrida local compartió la base con otra. Trae:

- **Faltas.** Al terminar cada clase, el sistema registra la falta de quien no vino, sin descontar clases. Lo hace una tarea programada cada 5 minutos y al encender la API, para las clases de ayer y de hoy, en la hora de Lima. No hay falta si el alumno marcó ese día, si ya no tenía clases o estaba inactivo, o si se inscribió o pagó después de que empezó la clase.
- **Asistencia del mes** (`/panel/alumnos/{id}`, sección **Asistencia**, para el administrador y la secretaria): el mes en curso o el anterior, en **Mes**. Cada día de clase aparece con **Puntual**, **Tarde** o **Falta**, la clase («Clase de 18:00 a 19:00») y la hora de llegada («Llegó a las 18:05», con «· Manual» si se marcó buscando al alumno o «· Posterior» si se registró después). Arriba están los totales: **Puntual**, **Tarde**, **Faltas** y **Clases restantes**.
- **Registrar asistencia posterior** (solo en el mes en curso): el botón abre el diálogo con **Día de la clase** (las faltas del mes, o **Otro día de este mes** con la **Fecha de la clase**), la **Hora de llegada**, dentro de la clase, y el **Motivo**, de 3 a 200 caracteres, que queda en la auditoría. Descuenta una clase y, si había falta, la cubre. Al registrar, dice «Se registró la asistencia del 27/11/2026 a las 18:05 (Puntual).». Un doble clic no registra dos veces.
- **Rechazos.** La API decide, y el diálogo muestra su motivo debajo del campo que falla, o arriba si no es de un campo: «La fecha debe ser de este mes y no puede ser posterior a hoy.», «La clase todavía no terminó: durante la clase se marca con el QR o de forma manual.», «La hora de llegada debe estar dentro de la clase.» o «El alumno ya tiene su asistencia registrada ese día.».
- **Consulta del mes:** `GET /api/alumnos/{id}/asistencias?mes=AAAA-MM`, para el personal de recepción. No trae DNI ni motivos. El entrenador y el alumno reciben 403 por ahora.
- **Dependencias y migraciones:** `@nestjs/schedule` en la API. Migraciones `20261126120000_inasistencias` y `20261126130000_inasistencias_unico_id`. La variable `TAREAS_PROGRAMADAS` (`activas` por defecto; `inactivas` apaga las tareas programadas, la de faltas y, desde la 010b, la del cierre de mes, como en las pruebas).
- **Lo que todavía no trae:** la asistencia del entrenador (012), las recuperaciones (018), la asistencia en otro horario (020) y el día de cierre (017). La asistencia en el panel del alumno y del apoderado la trae la 011. La deuda de la 009b, con F1 a resolver antes de correr varias instancias, está en `specs/backlog.md`.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, entra como la secretaria, abre un alumno en **Alumnos y carnets** y baja a la sección **Asistencia**. El paso a paso está en la guía, en «Probar la asistencia».

La historia 009 (la 009a y la 009b, unidas a `main`) está en [`specs/009-asistencia/`](specs/009-asistencia/spec.md). Su estado está en
[`specs/backlog.md`](specs/backlog.md).

**010a · Renovación con prioridad** está construida y unida a `main` (26/11/2026, PR #20). Pasó las pruebas protegidas, dos rondas del ataque adversarial (sin fallas críticas ni altas abiertas), la revisión, el E2E, el lint, los tipos y el build. La suite completa, que el tester corrió sobre `8f80c9a`, tuvo una sola falla intermitente por la carga de una prueba (está en la deuda); la integración continua del PR la corre sobre la versión final. Trae:

- **La mensualidad del alumno** (`/panel/alumnos/{id}`, sección **Mensualidad**, para el administrador y la secretaria): el estado del alumno, la mensualidad del mes en curso con su plan y sus clases, y **Renovación**, con los meses que se pueden renovar. Si no hay ninguno, dice «No hay meses por renovar: el alumno ya tiene su mensualidad registrada, pagada o por verificar.».
- **La ventana de prioridad** (hasta la 039c; desde ella no hay ventana, y el lugar de quien ya pagó queda apartado todo el
  tiempo). En los últimos días del mes (5 por defecto; la configuración de la academia la cambiaba de 1 a 15), la sección dice, por ejemplo, «La renovación del mes siguiente está abierta del 26/11/2026 al 30/11/2026: el lugar de cada alumno vigente queda apartado para él hasta el día 1.». Quien tiene su mensualidad del mes en curso pagada conserva su lugar en sus clases para el mes siguiente, y el diálogo marca esas clases con **Su horario**. Si una clase no tiene lugar, dice **Llena**.
- **Renovar** (el botón **Renovar**): el diálogo **Renovar la mensualidad** elige el **Mes a renovar**, el plan y las clases, y muestra el monto del mes: el precio del plan (hasta la 039a, era proporcional). Desde la 039a, **Cambiar el monto** pone otro monto con su motivo, para quien puede ajustar. Con **Método de pago** en **Efectivo**, el botón **Cobrar** registra la renovación en tu caja abierta, y «Renovación registrada» ofrece **Imprimir ticket**. Sin caja abierta, dice «Abre tu caja antes de cobrar.». Con **Yape** o **Transferencia bancaria**, recepción sube la foto del comprobante, escribe el **Número de operación**, la **Fecha de la operación** y el **Monto pagado (S/)**, y pulsa **Enviar a verificación**: la renovación queda pendiente hasta que se apruebe.
- **La bandeja** (**Pagos por verificar**): la renovación aparece como «Renovación de diciembre de 2026», sin código de solicitud. Al aprobarla, queda vigente y su ingreso entra a la caja de quien la aprueba; al rechazarla, queda cancelada, se libera el cupo y se puede registrar otra renovación del mismo mes. En los dos casos, el alumno recibe un correo, y su apoderado también si es menor de edad, sin credenciales.
- **Reglas de la renovación:** el cupo nunca se pasa (hasta la 038b, el aforo de la clase), aunque dos personas tomen el último lugar a la vez. Un número de operación no se repite, aunque se escriba con espacios, ceros o mayúsculas distintas. Un alumno inactivo no renueva, y un alumno vencido que paga la mensualidad del mes en curso vuelve a estar activo.
- **Migración:** `20261126140000_renovaciones`, un `CHECK` que impide que una renovación lleve vencimiento de reserva. No hay dependencias ni variables nuevas.
- **Lo que todavía no trae:** el listado de estados y el cierre de mes (010b), el cambio de horario (010c), la inscripción pública al mes siguiente (010d) y el ajuste de monto al renovar (039a). La deuda de la 010a (menores de la revisión y la prueba intermitente) está en `specs/backlog.md`.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, entra como la secretaria, abre un alumno en **Alumnos y carnets** y baja a **Mensualidad**. El paso a paso está en la guía, en «Probar la renovación de la mensualidad».

**010b · Estados de la mensualidad y cierre de mes** está unida a `main` (PR #21, 27/11/2026). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas abiertas), la revisión y la suite completa (18530 pasan y 0 fallan). Trae:

- **El estado de cada mensualidad** en la ficha del alumno (sección **Mensualidad**): **Al día**, **Por vencer**, **Pendiente de verificación** o **Vencido**, según las mensualidades pagadas o en verificación.
- **El listado de mensualidades** (`/panel/mensualidades`, para el administrador y la secretaria): filtros por mes, estado, plan, nivel y horario, y totales por estado. Muestra como mucho 500 filas; si hay más, lo avisa.
- **El cierre de mes:** cada 15 minutos, las matrículas `VIGENTE` de un mes anterior pasan a `FINALIZADA`, y los alumnos que no tienen una mensualidad vigente de este mes ni de uno posterior pasan a `ALUMNO_VENCIDO` (desde la 039b; antes, solo miraba este mes y el siguiente). Cada academia se cierra por su cuenta. No se audita, porque no hay un actor que lo haga; `TAREAS_PROGRAMADAS=inactivas` lo apaga, como las demás tareas programadas.
- **Sin migraciones ni variables nuevas.**
- **Lo que todavía no trae:** nada de la 010b. La deuda de la 010b está en `specs/backlog.md`, en la nota de la 010.

**010c · Cambio de horario** está unida a `main` (PR #22, 27/11/2026). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas abiertas), la revisión y la suite completa (18817 pasan, 0 fallan y 95 se saltan; el E2E, 6 de 6). Trae:

- **Cambiar horario** (en **Alumnos y carnets**, en la sección **Mensualidad** de cada mensualidad, para el administrador y la secretaria): el diálogo **Cambiar horario** elige las clases del plan de esa mensualidad, pide un motivo de 3 a 200 caracteres y avisa si con el nuevo horario quedan menos clases de las que le faltan por usar. El cambio no cobra nada: el monto y las clases ya usadas no cambian.
- **Las reglas del cambio:** solo la mensualidad del mes en curso o del siguiente, vigente o en verificación. Cada hora nueva necesita cupo (hasta la 038b, cada clase nueva), y el cupo nunca se pasa. Desde el cambio, la asistencia y las faltas siguen el horario nuevo: una clase agregada cuenta solo desde ese momento, y una quitada ya no se marca ni genera faltas. Cada cambio queda en la auditoría, con su motivo.
- **Migraciones:** `20261127190000_cambio_horario` y `20261127200000_trigger_matricula_clases_bloqueo`. Un trigger impide cambiar las clases de una matrícula cerrada, también para el dueño de la base de datos. No hay dependencias ni variables nuevas.
- **Lo que todavía no trae:** nada de lo que prometía la 010c. La inscripción pública al mes siguiente es de la 010d (abajo). La deuda de la 010c está en `specs/backlog.md`, en la nota de la 010.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, abre un alumno con su mensualidad en **Alumnos y carnets** y pulsa **Cambiar horario** en la sección **Mensualidad**. El paso a paso está en la guía, en «Probar el cambio de horario».

**010d · Inscripción pública al mes siguiente** está unida a `main` (28/11/2026, PR #23). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas de ninguna severidad), la revisión (seis menores corregidos) y la suite completa (19 223 pasan, 0 fallan y 95 se saltan; el E2E, 6 de 6). Trae:

- **El mes siguiente en el formulario público** (`/a/{nombreCorto}/inscripcion`, y **Nueva inscripción** de recepción): durante la ventana de renovación, el paso **¿Desde cuándo?** ofrecía **Este mes, desde hoy** o el mes siguiente completo, desde el día 1 (hasta la 038c; desde ella, el mes se elige en el paso del plan, ver la 038c). Fuera de la ventana, el formulario es el de siempre. Desde la 039c no hay ventana ni apertura: se elige cualquier mes de M a M+12, en el paso del plan, como dice la 039c.
- **Solo los lugares libres:** quien se inscribe para el mes siguiente toma los lugares que no están apartados para los alumnos que renuevan. El cupo de la hora nunca se pasa (hasta la 038b, el aforo de la clase), aunque varias personas pidan el último lugar a la vez.
- **Reserva y pago:** el cupo queda reservado 24 horas, también si la reserva cruza el día 1. Al aprobar el pago, la persona pasa a alumno de inmediato, con la mensualidad del mes siguiente, que empieza el día 1. Un pago rechazado deja la solicitud en **Pago rechazado** y permite subir otro comprobante, si todavía hay lugar.
- **El mes en el seguimiento, en las solicitudes y en la bandeja:** «Diciembre de 2026, desde el 1/12», cuando el mes todavía no empieza.
- **El cierre de mes** no vence a quien ya pagó el mes siguiente.
- **Sin migraciones, paquetes ni variables nuevas.**
- **Lo que todavía no trae:** nada de la 010. La deuda de la 010d está en `specs/backlog.md`, en la nota de la 010.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, abre http://localhost:5173/a/delfines/inscripcion. Hasta la 039c hacía falta estar en los últimos días del mes, o cambiar **Días de prioridad para renovar** en **Configuración**; desde la 039c, cualquier día, en el paso del plan. El paso a paso está en la guía, en «Probar la inscripción de uno o varios meses». Todavía no está probada en la PC de Windows de Bryan.

La historia 010 (la 010a, la 010b y la 010c, unidas a `main`; y la 010d en [`specs/010d-inscripcion-mes-siguiente/`](specs/010d-inscripcion-mes-siguiente/spec.md), todas unidas a `main`) está en [`specs/010-mensualidades/`](specs/010-mensualidades/spec.md). Su estado está en [`specs/backlog.md`](specs/backlog.md).

**011 · Panel del alumno y apoderado** está unida a `main` (29/11/2026, PR #24). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas), la revisión (siete menores corregidos) y la suite completa (19 444 pasan, 0 fallan y 95 se saltan; el E2E, 7 de 7, y 10 de 10 con las pruebas del sembrador). Trae:

- **El panel en `/panel`** para el alumno y su apoderado, que usan la misma cuenta: sus datos (nombres, DNI, edad y nivel), su mensualidad (estado, plan, días y horas de las clases, clases usadas y restantes, vencimiento y el mes siguiente) y su asistencia del mes, día por día, con **Puntual**, **Tarde** o **Falta**. El mes se elige entre los que tuvo mensualidad.
- **Solo su alumno:** `GET /api/mi-panel` y `GET /api/mi-panel/asistencias` no reciben ningún id; el alumno sale de la sesión. Ningún id, parámetro, cuerpo o cabecera muestra a otro alumno ni a otra academia.
- **Solo lectura:** el panel no tiene campos ni acciones de edición. Para corregir datos o cambiar el horario, recepción. La contraseña se cambia desde el inicio.
- **Lo que no muestra:** la ficha médica, los datos del apoderado, el teléfono, el correo, la dirección ni la fecha de nacimiento (la edad sí). El carnet y el QR siguen en **Mi carnet**.
- **Una migración:** `20261128100000_panel_alumno`, con un índice único en `alumnos` (una cuenta, un alumno por academia). Sin dependencias ni variables nuevas en la API ni en la web; `e2e/` declara `pg` y `@node-rs/argon2`, así que la actualización pide `npm ci`.
- **Lo que todavía no trae:** el aviso de pago verificado o rechazado (HU-33, DR-5). El nivel por estilo y la evolución los trae la 013, en «Mi progreso». La deuda de la 011 está en `specs/backlog.md`: dos preguntas para Bryan sobre la mensualidad en verificación (B-1 y B-2), el tamaño del chunk de la web y las academias que dejan las E2E en la base de pruebas.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, cobra en efectivo la inscripción de **AQ-SM0001** y entra con el DNI `20000001`. El paso a paso está en la guía, en «Probar el panel del alumno». Todavía no está probada en la PC de Windows de Bryan.

**012 · Panel del entrenador y ficha del alumno** está unida a `main` (29/11/2026, PR #25). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas, altas ni medias), la revisión (un hallazgo importante y ocho menores corregidos) y la suite completa (19 720 pasan, 0 fallan y 95 se saltan; el E2E, 14 de 14 en tres corridas seguidas). Trae:

- **Mi horario** (`/panel/mi-horario`) para el entrenador: sus clases de hoy o de la semana, con el nivel y los alumnos de cada clase. Son sus alumnos quienes tienen pagada la mensualidad del mes en curso en una de sus clases; los clientes, los inactivos y quien tiene el pago en verificación no salen.
- **Solo sus clases:** `GET /api/mi-horario` y `GET /api/mis-alumnos/{id}/asistencias` no reciben ningún id del entrenador; él sale de la sesión. Un alumno que no es de sus clases responde 404 en la asistencia, igual que uno que no existe. Desde la 041a, `GET /api/mis-alumnos/{id}` (la ficha limitada) responde para cualquier alumno visible, con las clases solo si son suyas.
- **La ficha del alumno para el entrenador** (`/panel/mis-alumnos/{id}`): desde la 041a, la ficha limitada de cualquier alumno de la academia que no sea cliente ni esté inactivo (ver la entrada de la 041a más abajo). Trae las alergias, las enfermedades y los medicamentos arriba; el nombre, la edad, el nivel y la foto; el apoderado (nombre y apellidos); sus clases con este entrenador y su asistencia en esas clases del mes en curso y del anterior. No ve el DNI, la fecha de nacimiento, los teléfonos, los correos, la dirección, el grado, el tipo de sangre, el seguro, el contacto de emergencia, el parentesco ni los pagos.
- **Aviso médico** en la lista de cada clase, cuando la ficha tiene alergias, enfermedades o medicamentos.
- **Solo lectura:** el entrenador no marca asistencia, no cobra y no ve carnets. Sus rutas no escriben nada, salvo que cambie su propia contraseña.
- **La ficha para recepción:** la sección **Ficha** de la página de cada alumno, para el administrador y la secretaria, con los datos médicos, los personales y el apoderado, en solo lectura (`GET /api/alumnos/{id}/ficha`).
- **Sin migraciones, paquetes ni variables nuevas.**
- **Lo que todavía no trae:** los videos de la 014b, que también son escrituras del entrenador (las fotos llegaron con la 014a, y las evaluaciones y las recomendaciones, con la 013). Sus pagos recibidos los trae la 019, en solo lectura. La deuda de la 012 está en `specs/backlog.md`, en la nota de la 012: F-1 (un 400 con la codificación mal formada), la unificación de las funciones de alcance y lo demás.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, entra con el DNI `10000003` (Mario Castro Vega) y cobra en efectivo **AQ-SM0001** para que aparezca un alumno en su horario. El paso a paso está en la guía, en «Ver el panel del entrenador». Todavía no está probada en la PC de Windows de Bryan.

**013 · Evaluaciones, nivel por estilo y cambio de nivel** está unida a `main` (30/11/2026, PR #26). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas), la revisión (dos hallazgos importantes y seis menores corregidos) y la suite completa (20 344 pasan, 0 fallan y 95 se saltan; el E2E, 15 de 15 en tres corridas). Trae:

- **La evaluación del mes:** el entrenador registra, para cada alumno suyo, el nivel de crol, espalda, pecho y mariposa, la resistencia, la respiración, los tiempos de 25 y de 50 m y las observaciones. Solo se evalúa el mes en curso, hasta su último día, y solo a sus alumnos (desde la 041a, a cualquier alumno de la academia, con lo que envía pendiente hasta que recepción lo apruebe). Guardar lo mismo dos veces no escribe de nuevo.
- **La recomendación de cambio de nivel:** el entrenador propone subir o bajar de nivel a un alumno suyo. Solo puede haber una propuesta pendiente por alumno; si el mismo entrenador repite la misma, recibe la que ya existe.
- **Recepción aprueba o rechaza:** en **Aprobaciones** (`/panel/aprobaciones`; la dirección anterior redirige), el administrador y la secretaria aprueban o rechazan cada propuesta, con motivo al rechazarla, una sola vez y con auditoría. Aprobar cambia el nivel del alumno y no toca sus matrículas, clases ni cupos: si hace falta, sus clases se cambian desde su ficha (010c).
- **El progreso en tres lugares:** la sección **Progreso** en la ficha del alumno, para el entrenador y para recepción, y **Mi progreso** en el panel del alumno y del apoderado: el nivel general, el de cada estilo («Sin evaluar» si no hay evaluación) y las evaluaciones mes a mes. El alumno no ve las recomendaciones.
- **Una migración:** `20261129120000_evaluaciones_nivel`, con las tablas `evaluaciones` y `solicitudes_cambio_nivel`, la seguridad a nivel de fila y los privilegios mínimos. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas.
- **Lo que todavía no trae:** los videos (014b); las fotos llegaron con la 014a. La deuda de la 013 está en `specs/backlog.md`, en la nota de la 013: F-1 y F-2 (dos bajas sobre la base de datos), F-3 (una pregunta para Bryan sobre los tiempos) y lo demás.
- **Cómo probarla en tu PC:** con `npm run dev` encendido y el alumno de **AQ-SM0001** cobrado, como en la 012, sigue «Probar las evaluaciones» en la guía: el entrenador `10000003` evalúa y recomienda, la secretaria `10000002` aprueba, y Valeria (`20000001`) ve su progreso en **Mi progreso**. Todavía no está probada en la PC de Windows de Bryan.

**014a · Multimedia: fotos, consentimiento de imagen y galería** está implementada (30/11/2026) y unida a `main` (PR #27). Pasó las pruebas protegidas, dos rondas del ataque adversarial (la primera, con una falla alta corregida; la segunda, sin fallas críticas ni altas) y la revisión. Trae:

- **Fotos por alumno y mes:** el entrenador sube fotos de cualquier alumno visible (desde la 041b, quedan pendientes hasta que recepción las apruebe) (JPG o PNG de hasta 5 MB; la web achica las más grandes antes de subirlas). Son 20 por alumno y mes como máximo, sumando las de todos los que suben. La API las guarda como JPEG de 1 600 píxeles de lado y una miniatura de 400, sin metadatos.
- **Consentimiento de imagen:** sin autorización de uso de imagen no se sube nada. La secretaria o el administrador la registran o la retiran en la ficha del alumno; al retirarla se borran todas sus fotos, también las pendientes, después de un aviso.
- **Quién ve y quién borra:** el administrador ve todas; el entrenador, las aprobadas de cualquiera y las suyas pendientes, y borra las suyas; el alumno, solo las aprobadas de su alumno, con el nombre de quien las subió; la secretaria ve todas, sin subir ni borrar (desde la 041b). Borra el administrador cualquiera, y el entrenador, las suyas.
- **Subida en dos pasos y limpieza:** la foto se reserva, se guarda y se confirma en tres pasos. Si una subida se corta, la tarea `limpieza-multimedia`, cada 15 minutos, descarta lo que quedó a medias y borra sus archivos.
- **Rutas:** `/api/multimedia/…` para el administrador y el entrenador; `/api/mi-panel/multimedia/…` para el alumno, solo de lectura; y `/api/alumnos/{id}/consentimiento-imagen` para el administrador y la secretaria. Los archivos se sirven con sesión en cada petición y sin caché.
- **Web:** **Fotos** en la ficha del entrenador (de cualquier alumno visible), del administrador y de la secretaria (solo para mirar, desde la 041b), **Mis fotos** en el panel del alumno y **Uso de imagen** en la ficha de recepción.
- **Una migración:** `20261130120000_multimedia`, con la tabla `multimedia` y el cambio de `consentimientos`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas.
- **Lo que todavía no trae:** los videos (014b), que van en su propia carpeta junto con el hosting. Las fotos no se borran solas por antigüedad (DR-8). La deuda de la 014 está en `specs/backlog.md`, en la nota de la 014: el tiempo límite de las escrituras del almacén (F-4) y la memoria con subidas en paralelo (F-2), para la 014b.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar las fotos» en la guía: la secretaria `10000002` registra la autorización de Valeria (`20000001`), el entrenador `10000003` sube una foto y Valeria la ve en **Mis fotos**. Todavía no está probada en la PC de Windows de Bryan.

**015 · Códigos de descuento** (hasta la 039a): la 039a los quitó. Desde entonces, la rebaja es un ajuste del monto a mano (ver la 039a).

**016a · Clases particulares: generar, autorizar y cobrar** está implementada (01/12/2026) y unida a `main` (PR #30). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Gestión del administrador** (`/panel/clases-particulares`, solo para el administrador): busca a la persona por DNI o nombre (un alumno o un cliente, no una persona dada de baja), elige entrenador, fecha, hora, duración y precio en soles enteros, y guarda la clase como **Creada** o la deja **Autorizada** con **Guardar y autorizar**. Una creada se edita, se autoriza o se cancela; una autorizada se reprograma o se cancela; una pagada solo se reprograma.
- **Choque del entrenador:** no se puede programar una clase que se cruce con otra clase particular del entrenador (no cancelada) ni con sus clases grupales activas del mismo día de la semana.
- **Cobro en recepción:** la secretaria cobra la autorizada en efectivo, con su caja abierta, o con Yape o transferencia. El comprobante pasa por **Pagos por verificar** hasta que se aprueba o se rechaza. El ticket dice «Clase particular», y el ingreso entra a la caja de quien cobra.
- **Lo que la base garantiza:** solo se paga una clase autorizada, por su precio, y una clase está pagada si y solo si tiene un pago confirmado. Un pago es de un cobro o de una clase, nunca de las dos (desde la 039b; antes, de una matrícula).
- **Una migración:** `20261201120000_clases_particulares`, con la tabla `clases_particulares`, sus restricciones, la seguridad a nivel de fila y los cambios de `pagos`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas. La semilla de `delfines` trae dos clases de ejemplo, de Valeria (autorizada) y Rodrigo (creada).
- **Lo que todavía no trae:** sin códigos de descuento (DR-7 de 015), sin devoluciones ni cancelar una pagada (DR-7), sin pago desde el enlace de seguimiento (DR-8) y sin la clase en el panel del alumno y del apoderado (DR-11). La deuda de la 016 está en `specs/backlog.md`, en la nota de la 016.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar las clases particulares» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**016b · Clases particulares: sesión realizada y panel del entrenador** está implementada (04/12/2026) y unida a `main` (PR #31). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Registrar que la sesión se dio:** en **/panel/clases-particulares**, la pestaña **Por registrar** (del administrador y de la secretaria) lista las clases pagadas de hoy y de días anteriores, de la más antigua a la más nueva. Durante la clase, **Registrar la asistencia** la anota con un clic: la llegada es la hora de ahora, puntual o tarde según la tolerancia de la academia (10 minutos por omisión), y la clase pasa a **Realizada**. Después de la clase, pide la hora de llegada y un motivo, y queda anotado como registro posterior en la auditoría. Antes de la hora de inicio no se puede registrar.
- **Asistencia de tipo particular:** no descuenta clases de ninguna mensualidad, no entra en la regla de una asistencia por hora, no usa el QR y no exige mensualidad al día. Una clase no se registra dos veces.
- **Mis clases particulares** (en **/panel/mi-horario**, para el entrenador): debajo de su horario, sus clases particulares autorizadas, pagadas o realizadas desde hoy, con el día, la hora, el nombre, la edad, el nivel y el aviso médico de la persona. Sin precio, pagos ni ficha, y solo de lectura.
- **Lo que la base garantiza:** una clase `REALIZADA` tiene exactamente una asistencia, y una que no lo está no tiene ninguna. Los triggers que lo revisan al confirmar también rechazan cuando no ven la clase (DT-59).
- **Dos migraciones:** `20261203120000_asistencia_particular` (la asistencia de la sesión en `asistencias`) y `20261204120000_triggers_clase_particular_sin_contexto`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas.
- **Lo que todavía no trae:** lo mismo que la 016a (códigos de descuento, devoluciones, pago desde el enlace de seguimiento y la clase en el panel del alumno y del apoderado).
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar las clases particulares» en la guía, que cubre el registro de la sesión y «Mis clases particulares». Todavía no está probada en la PC de Windows de Bryan.

**017a · Días de cierre** está implementada (04/12/2026) y unida a `main` (PR #32). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Registrar un cierre:** en **/panel/cierres**, el administrador registra un día completo o una franja de horas en punto, de 06:00 a 21:00, con su motivo (feriado, mantenimiento u otro) y un detalle. Solo se registra hacia adelante, y no se cruza con otro cierre vigente.
- **Ver lo que afecta:** cada cierre muestra sus clases afectadas, y su detalle lista esas clases con sus alumnos y las clases particulares que se cruzan.
- **Anular:** con un motivo, antes de que empiece. Sus clases vuelven a ser normales.
- **Efectos en la asistencia:** en un cierre no se marca asistencia (la pantalla dice «La piscina está cerrada a esta hora.»), no se registran faltas y la clase no descuenta ninguna clase de la mensualidad. Tampoco se puede crear, autorizar ni reprogramar una clase particular en una franja cerrada, ni editarla si cambia su horario.
- **Lo que la base garantiza:** dos cierres vigentes no se cruzan, un cierre anulado no vuelve a cambiar, y un trigger rechaza una asistencia o una falta nueva dentro de un cierre vigente, aunque no pase por la API.
- **Una migración:** `20261205120000_cierres`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas. La semilla de `delfines` trae un feriado de ejemplo el 18/01/2027.
- **Lo que todavía no trae:** las recuperaciones, que son la 017b y se describen abajo. La deuda de la 017 está en `specs/backlog.md`, en la nota de la 017.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar los días de cierre» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**017b · Recuperaciones de los días de cierre** está implementada (05/12/2026) y unida a `main` (PR #33). Pasó las pruebas protegidas, dos rondas del ataque adversarial (la primera encontró una falla alta, que Bryan resolvió con la decisión D-33; la segunda, sin fallas críticas ni altas) y la revisión. Trae:

- **Asignar la recuperación de cada clase afectada:** en el detalle de un cierre, en **/panel/cierres/:id**, el administrador elige la fecha y la hora de la recuperación (del mismo mes, otro día de la semana que la clase, de lunes a sábado, de 06:00 a 20:00, con el mismo entrenador). Puede cambiarla con un motivo, hasta que empiece.
- **Verla en los paneles:** el alumno ve en su panel **Cierres y recuperaciones**, con cuándo se recupera cada clase de su mensualidad. El entrenador ve lo mismo en **Mi horario**, con el número de alumnos afectados y sin nombres. Los dos son de solo lectura.
- **Una asistencia por sesión:** la recuperación no entra en la regla de una asistencia por hora (D-33; hasta la 045a, la regla era por día): el alumno puede ir a su clase normal y a la recuperación el mismo día, a horas distintas, y cada una descuenta su clase. Si empiezan a la misma hora, cuentan como una (P-1), y la tarea de faltas registra como mucho una falta por hora.
- **Lo que la base garantiza:** una recuperación vigente por clase y fecha, una por clase y cierre, y una sola asistencia por alumno en cada recuperación. Anular un cierre libera la fecha de sus recuperaciones, y no se anula si ya hay una asistencia o una falta en ella.
- **Cuatro migraciones:** `20261206120000_recuperaciones_cierre`, `20261206130000_recuperaciones_cierre_otra_academia`, `20261207120000_recuperacion_fuera_de_una_por_dia` y `20261207130000_recuperaciones_cierre_vigente`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas. La semilla de `delfines` trae una recuperación de ejemplo: la clase de Intermedio de los lunes a las 19:00 se recupera el 23/01/2027.
- **Lo que todavía no trae:** la clase recuperable por alumno y su agenda en otra clase con cupo (018), asistir a la recuperación de otra clase o en otro horario (020), y la recuperación por alumno, con otro entrenador o de otra duración (DR-7). La deuda de la 017b está en `specs/backlog.md`.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar las recuperaciones» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**018a · Clases recuperables** está unida a `main` (PR #35, 05/12/2026). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Pasar las clases no usadas del mes anterior:** en la ficha de un alumno, el administrador (y, desde la 045b, también la secretaria) pasa cuántas (como máximo, las no usadas), hasta qué fecha y por qué. Desde la 045b, la fecha límite es como mucho el último día del mes en curso; antes era el último día del mes siguiente, y un pase ya guardado con otra fecha la conserva. Solo hay un pase vigente por mes (en la base sigue siendo una habilitación); para cambiarlo, se anula y se pasa otro.
- **Anular:** con un motivo, y queda en la auditoría.
- **Vencimiento:** desde el día siguiente a la fecha límite, las clases que sobran dejan de estar disponibles. No hay ninguna tarea programada: se calcula al leer, con la fecha de Lima.
- **Verlas:** la secretaria y el administrador las ven en la ficha del alumno. Al escanear, el resultado dice «Recuperables: 2, vencen el 15/12».
- **El alumno y su apoderado** las ven en su panel, en solo lectura, sin ids ni quién las autorizó.
- **Lo que la base garantiza:** nunca más clases habilitadas que las no usadas de la matrícula de origen, una sola habilitación vigente por matrícula, y que una habilitación no cambia salvo sus clases usadas (de una en una) y su anulación.
- **Una migración:** `20261208120000_clases_recuperables`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas. La semilla de `delfines` trae una alumna de ejemplo con una habilitación: Camila Sofía Huamán Torres, con la mensualidad vencida.
- **Lo que la 018a no trae:** la agenda (018b, abajo): agendar una recuperación en otra clase del mismo nivel con cupo, marcarla y registrar su falta. Sin la agenda, nada suma las clases usadas, así que anular siempre se puede.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar las clases recuperables» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**018b · Agenda de recuperación** está unida a `main` (PR #36, 06/12/2026). Pasó las pruebas protegidas, dos rondas del ataque adversarial (la segunda, sin fallas críticas ni altas) y la revisión. Trae:

- **Agendar una recuperación:** la secretaria y el administrador agendan una clase recuperable en otra clase del mismo nivel, con cupo, en una fecha entre hoy y la fecha límite. Ocupa un lugar en esa clase solo ese día, y ese día cuenta para el cupo de la hora (hasta la 038b, el aforo de la clase): ninguna inscripción, renovación ni cambio de horario puede pasar del cupo.
- **Cancelar:** con un motivo, antes de que empiece la clase. La clase vuelve a estar disponible.
- **Marcar y faltar:** la recuperación se marca dentro de su hora, como cualquier clase, y descuenta de las clases recuperables, no del plan. Si el alumno no va, queda como falta, y la clase recuperable vuelve a estar disponible hasta la fecha límite.
- **Un cierre la cancela:** si un cierre cubre la hora de una recuperación agendada, la recuperación pasa a cancelada y el motivo queda en la auditoría. Anular el cierre no la revive.
- **Los paneles:** el alumno y su apoderado ven sus recuperaciones en «Mis recuperaciones», en solo lectura. El entrenador ve en «Mi horario» quién recupera en sus clases, sin acceso a la ficha.
- **Dos migraciones:** `20261209120000_recuperaciones_agendadas` y `20261209130000_asistencia_de_agendada`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas.
- **Lo que todavía no trae:** asistir a una recuperación en otra clase o en otro horario, sin agenda (020). Mostrar el motivo de una cancelación por cierre en la ficha queda como deuda, en `specs/backlog.md`.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar la agenda de recuperación» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**019 · Pagos a entrenadores** está unida a `main` (PR #37, 07/12/2026). Trae:

- **Registrar un pago a un entrenador:** en **/panel/pagos-entrenadores**, el administrador registra un pago en efectivo: el entrenador, el periodo (el mes, como «noviembre 2026»), el monto, el concepto y el origen. **Desde caja** crea un egreso en la caja abierta de quien lo registra, que aparece en su cierre. **Externo** no toca la caja, y su fecha es la que indica el administrador: hoy o una anterior, nunca futura. Si el entrenador ya tiene un pago de ese periodo, la web avisa, pero no lo impide. Un entrenador desactivado también puede recibir un pago, y la web lo marca «(inactivo)».
- **Anular:** con un motivo, que queda en la auditoría. El entrenador lo ve como «Anulado». Anular no devuelve el dinero a la caja: si el dinero vuelve, el cierre lo muestra como sobrante.
- **Mis pagos:** en **/panel/mis-pagos**, el entrenador ve sus pagos en solo lectura, como «Cancelado» o «Anulado», con el periodo, la fecha, el concepto y el monto. No ve si salieron de la caja ni quién los registró.
- **Lo que la base garantiza:** un pago desde caja no existe sin su egreso igual en la caja, y un egreso de pago no existe sin su pago. Un pago anulado no vuelve a cambiar. Ningún pago desde caja entra en una caja cerrada, de otro día, ni por más efectivo del que hay.
- **Dos migraciones:** `20261210120000_concepto_pago_entrenador` y `20261210120100_pagos_entrenadores`. Hace falta `npm ci` y `npm run db:preparar` (ver la guía). Sin variables nuevas. La semilla de `delfines` trae tres pagos externos de ejemplo a Mario Castro Vega: dos cancelados (octubre y noviembre de 2026) y uno anulado.
- **API nueva:** `GET` y `POST /api/pagos-entrenadores` y `POST /api/pagos-entrenadores/{id}/anulacion`, solo para el administrador; `GET /api/mis-pagos`, solo para el entrenador, que ve sus propios pagos.
- **Lo que todavía no trae:** el recibo en PDF del pago (opcional en HU-39, DR-8) y el reporte R14 exportable (Fase 3). No hay pagos por Yape o transferencia: RN-31 dice efectivo. La deuda de la 019 está en `specs/backlog.md`, en la nota de la 019.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar los pagos a entrenadores» en la guía: el administrador `10000001` registra y anula pagos, y el entrenador `10000003` (Mario Castro Vega) los ve en **Mis pagos**. Todavía no está probada en la PC de Windows de Bryan.

**020 · Asistencia autorizada en otro horario** está unida a `main` (PR #44, 09/12/2026). Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Autorizar desde el escaneo o la búsqueda:** cuando el alumno llega fuera de su horario, la tarjeta amarilla muestra el botón **Autorizar**, que solo ven la secretaria y el administrador. El diálogo lista las clases que están en curso ahora, con sus cupos y su entrenador. Si una clase es de otro nivel, lo avisa, sin bloquear. El motivo es obligatorio, de 3 a 200 caracteres.
- **Solo con cupo y en curso:** la clase tiene que ser de hoy, estar activa y en curso, no estar cerrada y tener un lugar libre ese día. Ese lugar queda ocupado ese día y cuenta en todas las operaciones de cupo (inscripciones, renovaciones y cambios de horario), igual que una recuperación agendada.
- **Queda como su asistencia del día:** aparece como **Autorizada fuera de horario**, con quién la autorizó. Descuenta una clase del plan del mes y cubre la falta de su clase normal de hoy, si la hay. Después, el alumno ya no puede marcar esa clase: el diálogo lo avisa antes de confirmar.
- **Auditoría:** cada autorización guarda quién, cuándo, la clase, la hora de llegada y el motivo. Un doble clic o un reintento no la registra dos veces.
- **Se ve en:** la ficha de recepción, el panel del alumno y del apoderado (en «Mi asistencia») y la vista del entrenador, cuando la clase y el alumno son suyos.
- **Sin migraciones, dependencias ni variables nuevas.** Las rutas nuevas son `POST /api/asistencias/fuera-de-horario` y `GET /api/asistencias/fuera-de-horario/clases`, con el permiso de siempre.
- **Lo que todavía no trae:** autorizar por adelantado, registrar después una autorización que se olvidó, mostrar quién autorizó en la ficha, un límite de autorizaciones y que el entrenador de la clase vea al alumno autorizado. La deuda está en `specs/backlog.md`, en la nota de la 020.
- **Cómo probarla en tu PC:** con `npm run dev` encendido, sigue «Probar la asistencia autorizada en otro horario» en la guía. Todavía no está probada en la PC de Windows de Bryan.

**021a · Diseño visual: base** está construida y unida a `main` (PR #41, 08/12/2026). Trae:

- **Tokens y componentes:** los colores, la tipografía, las sombras y las animaciones de la guía de estilo están en `frontend/src/estilos.css`. Los componentes propios (botones, campos, `Modal`, `Cargando`, `Anillo`, `MontoAnimado` y otros) están en `frontend/src/componentes/`, sin librería de componentes (DR-15 de la 021). La fuente Plus Jakarta Sans viene con la propia web, sin Google Fonts.
- **Menú por rol:** un solo menú, con tres formas: una barra inferior en el celular, un riel de íconos en tablet y un menú lateral con los textos en PC. Admin y Secretaria tienen menú largo: en el celular, la barra muestra las opciones principales y el resto va detrás del botón «Menú». Entrenador y Alumno tienen menú corto, con todas sus opciones en la barra. Las opciones de cada rol salen de la misma matriz de permisos de siempre.
- **Inicio:** el inicio de cada rol muestra los datos de la cuenta. Desde la 021b-1, el de la secretaria y el del administrador suman el resumen de recepción: tu caja, los comprobantes por verificar y las solicitudes activas, cada uno con un enlace a su pantalla. Las pantallas se abren desde el menú. Desde la 021c, el del alumno y el del entrenador suman su contenido (ver «Pantallas de la 021c»).
- **Pantallas de la 021b:** la recepción (inicio, caja, pagos, ticket y solicitudes), los alumnos y su ficha, las mensualidades y las clases particulares ya usan los tokens y componentes de la 021a. Un cobro confirmado muestra el check, y con Tab el control enfocado queda entero a la vista, también dentro de los diálogos.
- **Pantallas de la 021c:** los dos inicios ya tienen su contenido. El del alumno muestra el carnet con su QR, el anillo de la mensualidad, el calendario de «Mi asistencia» (con la marca de las clases autorizadas fuera de horario) y la barra de nivel; el del entrenador, «Tus clases de hoy». «Mi carnet», «Mi horario» con sus secciones, la ficha y la evaluación del entrenador, «Mis pagos» y la asistencia (cámara, resultado y «Autorizar» fuera de horario) usan los tokens y componentes de la 021a. Desde el menú del alumno se llega a «Mi asistencia» y a «Mi nivel», y en el celular, en el menú del Admin y de la Secretaria, «Menú» queda a la izquierda de «Inicio».
- **Pantallas de la 021d:** las páginas sin sesión (`/`, la página no encontrada y los dos ingresos), `/cambiar-clave`, la inscripción, el seguimiento y la plataforma usan los tokens y componentes de la 021a. La inscripción muestra «Paso N de M», una barra que se llena y, desde 640 px, la lista de pasos; sus botones quedan pegados abajo en el celular. El seguimiento marca cada estado con un ícono en su insignia (salvo «Comprobante en revisión», que late) y un borde de color. La plataforma lista cada academia en una tarjeta con su insignia. Con Tab, el campo enfocado se lleva entero a la vista también en las páginas públicas.
- **Lo que todavía no trae:** el logo de la academia (lo trae la 022a; el del carnet y el ticket, la 022b) y el modo oscuro, que no se adopta (DR-4). Las deudas están en `specs/backlog.md`, en la nota de la 021.
- **Capturas:** `npm run capturas -w @aquagestion/e2e -- antes` (o `-- despues`) guarda las pantallas del panel en `e2e/capturas/salida/`, que no se versiona.

**021e · Administración, configuración y retiro del puente** está construida, en PR (pendiente de unirse a `main`; la 021 se marca ✅ al unirlo). Trae:

- **Administración y configuración:** las pantallas de administración (usuarios, restablecer contraseña, configuración, planes, clases, códigos de descuento (hasta la 039a), días de cierre, cambios de nivel y pagos a entrenadores) y el ticket en pantalla usan los tokens y componentes de la 021a. Lo que hace cada una no cambia: la API, los permisos, las validaciones y los mensajes son los mismos, y el ticket impreso sale igual.
- **Textos que cambian:** los botones de foto dicen «Elegir imagen», «Elegir fotos» y «Abrir la cámara», en lugar del texto del navegador. Los botones de los días de cierre dicen «Ver las clases afectadas» y «Ver el detalle», y el de los cambios de nivel dice «Ver la ficha» (sus nombres accesibles no cambian).
- **Botón de peligro y mes terminado:** el botón de peligro tiene su propio borde, y la tarjeta de un pago de un mes terminado lleva el borde de atención.
- **Retiro del puente:** `estilos.css` ya no tiene los tonos `sky-*` ni `slate-*`. La prueba `frontend/src/sin-paleta-por-defecto.test.ts` impide colores, sombras y radios sueltos en el código, con una sola excepción, documentada en la propia prueba.
- **Guía de uso:** el inicio se describe sin tarjetas, el menú se explica en cada ancho y las pantallas se llegan con «Menú → {opción}».
- **Lo que todavía no trae:** las deudas están en `specs/021-diseno-visual/spec-021e.md`, en su sección «Deudas», y en la nota de la 021 de `specs/backlog.md`.
- **Cómo verla en tu PC:** con `npm run dev` encendido, compara las pantallas con la guía de uso (`docs/guia-de-uso/index.html`). Todavía no está probada en la PC de Windows de Bryan.

**023 · Pago por Yape desde recepción y datos de pago al inscribirse** está unida a `main` (la 023a con el PR #51 y la 023b con el PR #52, 11/12/2026). Trae:

- **Recepción registra el Yape o la transferencia** (023a): en **Solicitudes de inscripción**, el botón **Registrar el Yape o la transferencia** guarda la foto del comprobante con las mismas reglas que el del enlace de seguimiento (monto igual al total, número de operación sin repetir, fecha entre el día de la solicitud y hoy). Queda en **Pagos por verificar**: registrarlo no pide caja, y aprobarlo sí. Si el cliente tiene el DNI de una persona del personal, responde 409 y no guarda nada.
- **WhatsApp de la academia** (023b): en **Configuración** (grupo **Datos de pago**), un celular de 9 dígitos que empieza con 9. Si lo llenas, la página de seguimiento y la confirmación de la inscripción lo muestran junto a los datos de pago. El enlace abre WhatsApp con un mensaje ya escrito (código, primer nombre y monto); el sistema no envía nada por WhatsApp (D-08, aclarada por D-34).
- **Datos de pago al inscribirse** (023b): la confirmación muestra el monto a pagar, el Yape, la transferencia y el aviso de que el cupo queda reservado 24 horas o hasta fin de mes. El correo de seguimiento llevaría el monto, el Yape y el WhatsApp, cuando tienen valor, y no los datos de transferencia; hoy no sale (028).
- **Foto de la inscripción:** es la foto del alumno para su carnet, no el comprobante de pago.
- **Búsqueda en Solicitudes** (023b): «Buscar por código, DNI o nombre», sin distinguir mayúsculas ni tildes, con hasta 5 palabras; se combina con el filtro de estado.
- **Datos de ejemplo:** la semilla agrega a `delfines` un WhatsApp de ejemplo solo si la academia no tiene datos de pago de ejemplo: una base nueva lo recibe; una base que ya tenía los de la 007b, no.
- **Lo que todavía no trae:** el horario de atención (D-34), los envíos o el consentimiento de WhatsApp (D-08), reenviar el enlace de seguimiento desde recepción y mostrar en la bandeja quién registró el comprobante. Las deudas están en `specs/backlog.md`, en la nota de la 023.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, los pasos están en la guía local, en «Probar el pago con Yape o transferencia» y en «Después de traer la historia 023b», y en la guía de uso, en «Solicitudes de inscripción» y «Seguimiento de la solicitud».

**024 · Crear una clase en varios días** está terminada, pendiente de unirse a `main`; la 024 se marca ✅ al unirla. Trae:

- **Varios días en «Nueva clase»** (`/panel/clases`): las casillas **Días** (de lunes a sábado, con **Marcar todo**; desde la 038a, sin domingo) reemplazan al selector de día. El botón dice **Crear clase** con un día y **Crear N clases** con varios. Con un solo día también se usa el lote.
- **Una clase por día, todo o nada:** `POST /api/clases/lote` crea una clase independiente por cada día, con la misma hora, nivel y entrenador (hasta la 038b, también el aforo), en una sola transacción. Si un día choca, no se crea ninguna y el 409 nombra el primer día que choca, de lunes a sábado, con `detalles: { diaSemana }`.
- **Auditoría:** una `CLASE_CREADA` por clase creada, igual que con una clase sola.
- **Lo que no cambia:** «Editar clase» sigue con un solo día y sin casillas. `POST /api/clases` queda en la API con sus mismas respuestas; la web ya no lo usa.
- **Sin migraciones, paquetes ni variables nuevas.** Los datos de ejemplo no cambian.
- **Lo que todavía no trae:** editar, desactivar o reactivar varias clases a la vez; una hora, un nivel o un entrenador distinto por día dentro del lote; avisar antes de enviar qué días chocan, o nombrar todos los días que chocan a la vez. Las deudas están en `specs/backlog.md`, en la nota de la 024.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, sigue «Después de traer la historia 024» en la guía local y «Clases y horarios» en la guía de uso. Todavía no está probada en la PC de Windows de Bryan.

**025 · Lista de alumnos con filtros** está terminada en sus dos entregas (025a y 025b), pendiente de unirse a `main`; la 025 se marca ✅ al unirla. Trae:

- **Lista de alumnos** (`/panel/alumnos`, la pantalla **Alumnos**; el menú sigue diciendo **Alumnos y carnets**): todos los alumnos de la academia, por apellidos y de 50 en 50, con «Página X de Y». Ninguna fila muestra el DNI. La ven solo el administrador y la secretaria, y los clientes que todavía no pagaron no salen en esta lista (sí en la vista de una clase, ver abajo).
- **Búsqueda por DNI o nombre:** el DNI completo (8 dígitos) busca a ese alumno; el nombre busca cada palabra dentro de «nombres apellidos», sin distinguir mayúsculas ni tildes. El texto va en el cuerpo de un `POST` (`/api/alumnos/lista`) y nunca en la dirección.
- **Filtros** de estado (Activo, Vencido, Inactivo), nivel, mensualidad (Al día, Por vencer, Vencido, Pendiente de verificación, Sin mensualidad) y foto, que se combinan entre sí.
- **Menú «Acciones» por fila:** ver el carnet, agregar o cambiar la foto, renovar, cambiar el horario y regenerar el QR en diálogo, y enlaces a las secciones de la ficha (Ficha, Progreso, Mensualidad, Uso de imagen, Fotos, Clases recuperables y Asistencia). Cada opción sale solo si el rol la puede usar, y la API decide igual cada acción.
- **Lectura sin rastro:** la lista solo lee los datos de la academia de la sesión (RLS), no escribe, no audita y no registra lo buscado. `POST /api/alumnos/buscar` (008) sigue igual, porque lo usa la asistencia.
- **Vista por clase** (025b): en **Alumnos**, el filtro **Clase** muestra a quién tiene su cupo en esa clase, con **Mes en curso** o **Mes siguiente**. Lleva **Pago pendiente** si el cupo está reservado y el pago no está confirmado. Un cliente que todavía no es alumno sale como **Inscripción nueva**, sin menú «Acciones» y con el enlace **Ver en Solicitudes**. En **Clases**, cada clase tiene **Ver alumnos (N)**, con el número que sale de `GET /api/alumnos/clases`. La lista de la clase usa `POST /api/alumnos/lista` con `claseId` y `mes`; el número y la lista salen de la misma regla de quién ocupa cupo.
- **Asistencia de hoy del entrenador** (025b): en **Mi horario**, cada alumno de las clases de hoy lleva **Puntual · HH:MM**, **Tarde · HH:MM**, **Falta** o **Sin registro**, y el botón **Actualizar** vuelve a pedir la asistencia. Es solo lectura (`GET /api/mi-horario/asistencia-de-hoy`, con `VER_REPORTES_ASISTENCIA` y solo sus clases).
- **Lo que todavía no trae:** exportar a Excel (P11, Fase 3); desactivar alumnos (P14). Las deudas están en `specs/backlog.md`, en la nota de la 025.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, sigue «Después de traer la historia 025b» en la guía local, y «Ver los alumnos de una clase» y «Ver quién llegó hoy» en la guía de uso (la lista está en «Ver la lista y buscar a un alumno»).

**028 · Correo desactivado hasta tener proveedor** está terminada, pendiente de unirse a `main`; la 028 se marca ✅ al unirla. Trae:

- **Correo apagado por defecto:** `CORREO_PROVEEDOR` en el `.env` del servidor vale `ninguno` si no se pone. Con `ninguno`, el sistema no envía, no intenta enviar y no registra ningún correo. `simulado` solo sirve en desarrollo y pruebas, y la API no arranca con él en producción: registra una línea por envío, sin destinatario ni enlace.
- **La web no promete correos mientras está apagado:** `GET /api/salud/correo` dice si la instalación manda correos. El campo «Correo (opcional)» del formulario sigue, sin la ayuda que dice que llega el enlace, y el rechazo de un pago se adapta a eso.
- **Renovación rechazada:** el diálogo pide avisarle al alumno el motivo, porque hoy el correo no se envía.
- **Lo que no cambia:** qué se envía y cuándo (seguimiento, pago confirmado o rechazado, renovación) queda como estaba, para cuando exista el proveedor. Ninguna prueba protegida cambia.
- **Lo que todavía no trae:** el proveedor real (SMTP u otro), sus credenciales y el texto de las plantillas, que llegan con el hosting (P2, D-21). Reenviar los correos que no salieron. Las deudas están en `specs/backlog.md`, en la nota de la 028.
- **Cómo probarlo en tu PC:** con `npm run dev` encendido, sigue «Después de traer la historia 028» y «El correo (CORREO_PROVEEDOR)» en la guía local.

**027 · Límite de peticiones detrás del proxy** está construida, pendiente de unirse a `main`; la 027 se marca ✅ al unirla. Pasó las pruebas protegidas y la revisión. Tuvo dos rondas del ataque adversarial: la primera encontró una falla alta y una media, que se corrigieron; la segunda no encontró fallas críticas, altas ni medias. Trae:

- **IP real detrás de un proxy:** `PROXIES_DE_CONFIANZA` en el `.env` del servidor, vacía por defecto. Con una lista, la API toma la IP del cliente de `X-Forwarded-For` solo si la conexión viene de un proxy de la lista, y lee esa cabecera de derecha a izquierda. Nunca `true`, `*` ni un número de saltos: la API no arranca con ellos. Vacía, la IP es la de la conexión y no cambia nada.
- **Límites del ingreso por conexión:** 60 peticiones por minuto y 10 fallos por minuto (un ingreso que no termina en 200), sumando todas las academias. Un rechazo de un límite no cuenta en el otro. Las IPv6 se agrupan por bloque /64. El Superadmin sigue con 10 peticiones por minuto.
- **Registro:** una línea de aviso por bloqueo, con la regla y la clave de conexión, y sin DNI, clave, cuerpo ni token. Al arrancar, una línea con cuántos proxies hay.
- **Variables de entorno:** `PROXIES_DE_CONFIANZA`, comentada en `.env.example`. Sin ella, nada cambia en tu PC.
- **Corrida de carga:** `misma-ip`, directa y con `--detras-de-proxy`, cumple en la nube: código de salida 0, todas las fases coinciden y ninguna respuesta 5xx. H-5 queda resuelto por la 027: [informe](specs/027-limite-peticiones-proxy/informes/2026-12-13-027-nube.md).
- **Lo que todavía no trae:** contadores compartidos entre instancias (P-2) y un límite por bloques IPv6 mayores que /64 (P-6). Las deudas están en `specs/backlog.md`, en la nota de la 027.
- **Cómo probarla en tu PC:** sin cambios. La guía local tiene «Después de traer la historia 027», y el servidor tiene su guía en [`docs/guia-despliegue-proxy.md`](docs/guia-despliegue-proxy.md).

**022a · Logo de la academia** está unida a `main` (PR 60, 17/12/2026). Trae:

- **Logo en Configuración:** el administrador sube un JPG o un PNG de hasta 5 MB desde **Configuración**, en la sección **Logo**, debajo del formulario; puede cambiarlo o quitarlo. El archivo se guarda como PNG de hasta 512 píxeles, con la transparencia y sin metadatos; el original no se guarda.
- **Dónde se ve:** en la cabecera del panel, en la cabecera de la inscripción, la consulta y el seguimiento de la academia, y en su página de ingreso. Sin logo, sigue el distintivo genérico. `/` y la plataforma del Superadmin no lo muestran.
- **Dirección pública:** `GET /api/a/{nombreCorto}/logo`, sin sesión, con revalidación por `ETag` y 120 peticiones por minuto por conexión. Una academia suspendida responde 403.
- **Tabla y permisos:** `logos_academia`, con RLS y `CHECK` en la base. Solo `CONFIGURAR_ACADEMIA` (el administrador) puede cambiar el logo.
- **Lo que todavía no trae:** el logo en el carnet y en el ticket, que trae la 022b (abajo). Las deudas de la ronda adversarial y de la revisión están en `specs/022-logo-academia/rondas.md` y en la nota de la 022 de `specs/backlog.md`.
- **Cómo verlo en tu PC:** sigue «Probar el logo de la academia» en la guía local (`docs/guia-local-windows.md`).

**022b · Logo en el carnet y en el ticket** está construida, en PR (pendiente de unirse a `main`; la 022 se marca ✅ al unirla). Trae:

- **Carnet en pantalla:** el logo de la academia va a la izquierda de su nombre, en el encabezado del carnet: en **Mi carnet**, en la página del carnet de cada alumno y en su diálogo desde la lista. Sin logo, el encabezado es el de siempre.
- **PDF del carnet:** el mismo logo va a la izquierda del nombre, en un cuadro de 6 mm con el logo entero dentro. Si el archivo no se puede leer, el PDF sale sin logo y el servidor deja un aviso en el registro. `carnetSchema` no cambia.
- **Ticket impreso:** el logo va encima del nombre de la academia, también al imprimir. Es el único cambio visible del ticket (cambia DR-8 de la 021): el número, la leyenda y el resto no cambian.
- **Lo que todavía no trae:** el logo no sale en los correos, en el PDF del cierre de caja, en los reportes ni en los certificados, ni en `/` ni en la plataforma del Superadmin (PQ-1 y PQ-4). Las deudas de la revisión y el hueco de las pruebas E2E están en la nota de la 022 de `specs/backlog.md`.
- **Cómo verlo en tu PC:** sigue «Probar el logo de la academia» en la guía local; el paso a paso incluye el carnet y el ticket.

**029 · Lote de ajustes de las pruebas (18/12/2026)** está unido a `main` (PR #63, 19/12/2026). Pasó la ronda 1 del ataque adversarial del cambio de nivel, sin fallas críticas ni altas. Trae:

- **Grado de estudios:** el campo opcional del formulario suma «Superior técnico» y «Universidad», entre «5.° de secundaria» y «No estudia». La ficha dice «Grado de estudios».
- **Cambiar nivel:** el administrador y la secretaria cambian el nivel general de un alumno desde su ficha o desde el menú **Acciones** de la lista, con un motivo y auditoría. Si el plan de su mensualidad es para el nivel nuevo, puede cambiar también sus clases de ese mes, con las mismas reglas de cupo que «Cambiar horario». El entrenador no lo ve.
- **Recomendación obsoleta:** si el nivel del alumno ya cambió, la bandeja de **Aprobaciones** dice «El nivel ya cambió a…» y no deja aprobar la recomendación; solo se puede rechazar.
- **Borrador de la inscripción:** lo escrito en el formulario público se conserva si recargas la página, en esa misma pestaña, hasta 2 horas. Se borra al enviar, con **Borrar datos y empezar de nuevo** o al cerrar la pestaña. No guarda la foto, los archivos ni los consentimientos.
- **Contacto de emergencia opcional:** la inscripción se envía sin él, salvo la de un menor de edad desde la 037a (ver la 037a más abajo). Si se llena, van juntos el nombre y el celular, y las fichas sin contacto dicen «No registrado».
- **Dos migraciones:** `20261218120000_grados_superiores` y `20261218120100_contacto_emergencia_opcional`, sin tablas nuevas. Hace falta `npm ci` y `npm run db:preparar`.
- **Lo que todavía no trae:** la reserva de prioridad de M+1 que queda apartada para un alumno que cambió de nivel (F1, media). Está en la nota de la 029 de `specs/backlog.md`.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 029» en la guía local.

**030a · Caja de cada persona** está construida y unida a `main` (PR #64, 19/12/2026). La 030b también está unida (PR #65), así que la 030 está completa.
Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Trae:

- **Una caja por persona:** cada persona con permiso de caja (la secretaria o el administrador) abre **su propia caja**, con
  su monto inicial. Pueden estar varias abiertas a la vez en la academia, pero solo una por persona, y un usuario puede abrir
  varias el mismo día, una después de otra. Si su caja de un día anterior sigue abierta, hay que cerrarla antes de abrir otra.
- **Tu caja:** `/panel/caja` muestra **Tu caja**, la de quien entra. Sin caja, muestra **Abrir tu caja**. Si ya cerró la de
  hoy, muestra el resultado del cierre y **Abrir otra caja**. No hay reapertura.
- **Cada movimiento entra a la caja de quien lo hace:** los cobros en efectivo, las aprobaciones de Yape o transferencia, los
  egresos y los pagos a entrenadores desde caja van a la caja abierta de quien opera. Sin caja propia abierta no se cobra ni
  se aprueba: la web dice «Abre tu caja antes de cobrar», y la API responde 409 `SIN_CAJA_ABIERTA`. La base también rechaza
  un movimiento que no sea de quien abrió la caja.
- **Sin reapertura:** una caja cerrada no se vuelve a abrir, ni desde la API ni desde la base. La ruta de reapertura responde
  404 y el permiso `REABRIR_CAJA` se cambia por `AJUSTAR_CAJA`.
- **Ajuste:** el administrador corrige un error ya cerrado con **Registrar ajuste**, en su caja abierta: entra o sale
  efectivo, con un monto, un motivo de 3 a 200 caracteres y la caja cerrada que corrige (de los últimos 31 días). Aparece como
  «Ajuste» en la caja y en el cierre, y queda en la auditoría como `CAJA_AJUSTE_REGISTRADO`. Un egreso no puede dejar el
  efectivo en negativo, y un ajuste no se edita ni se borra: se corrige con otro en sentido contrario.
- **Cerrar la caja de otra persona:** el administrador puede cerrar la caja abierta de otra persona, por ejemplo la de una
  secretaria que se fue sin cerrarla, contando el efectivo. La secretaria solo cierra la suya.
- **Alcance:** el administrador ve todas las cajas de la academia. La secretaria ve las que abrió y las que cerró alguna vez,
  y no ve la caja abierta de otra persona.
- **Dos cajas a la vez:** cada cobro entra a su caja sin tocar la de otra persona. Los dos cobros a la vez esperan un
  instante por el número de ticket, que sigue sin saltos ni repetidos.
- **Migraciones:** `20261219120000_concepto_ajuste` (el concepto `AJUSTE`, sola en su migración) y
  `20261219120100_caja_por_turnos` (índices, la columna `caja_corregida_id`, los `CHECK` y los triggers). Hace falta
  `npm run db:preparar`. `npm ci` no hace falta: no hay paquetes ni variables nuevos.
- **Datos de ejemplo:** la semilla de `delfines` deja la caja de la secretaria del 2 de noviembre cerrada, y una caja cerrada
  de hoy del administrador con el ajuste de S/ 20.00 que la corrige. La semilla no deja ninguna caja abierta.
- **Lo que trae la 030b:** el resumen del día («Cajas del día») y el filtro por persona del historial, que se describen abajo.
- **Cómo probarlo en tu PC:** sigue «Probar la caja del día» y «Probar dos cajas a la vez» en la guía local.

**030b · Resumen del día** está construida y unida a `main` (PR #65, 19/12/2026). Pasó la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Trae:

- **Cajas del día:** `/panel/cajas/dia`, en el menú con «Cajas del día», para quien ve los reportes financieros. Eliges el día (hoy, por defecto) y ves una fila por caja: quién la abrió, su horario, el efectivo, el Yape y la transferencia esperados, lo contado y la diferencia, y una fila de totales. Cada caja cuenta en el día en que se abrió, aunque se haya cerrado después.
- **Alcance:** el administrador ve todas las cajas del día, y la secretaria, solo las que abrió o cerró. El historial y el resumen usan la misma regla (`backend/src/modulos/caja/alcance.ts`).
- **Solo lectura:** `GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD` no bloquea, no escribe y no audita. Los montos se suman con `Decimal`; lo contado y la diferencia suman solo las cajas cerradas.
- **Historial de caja:** la columna «Abierta por» y un filtro por persona, que trabaja sobre la lista que ya está en pantalla.
- **Migraciones:** ninguna. Tampoco hay paquetes ni variables nuevos.
- **Lo que todavía no trae:** la exportación del resumen, que es de la Fase 3. La deuda de la 030b (F1, media, y una menor) está en `specs/backlog.md`, en la nota de la 030.
- **Cómo probarlo en tu PC:** sigue «Probar dos cajas a la vez» en la guía local, que termina con «Cajas del día».

**031a · Vigencia de las clases** está unida a `main` (PR #66). La 031b completa la 031 (abajo).
Pasó las pruebas protegidas, dos rondas del ataque adversarial (la primera, con una falla alta, que se corrigió; la segunda,
sin fallas críticas ni altas), la revisión y las pruebas. Trae:

- **Desde y hasta qué mes:** cada clase puede tener **Se dicta desde** y **Hasta**, en mes y año, o ninguno. Sin ellos, se
  dicta todo el año, como antes. Una clase de enero no se ofrece ni se usa en diciembre, y una que termina en diciembre no
  se ofrece para enero.
- **Crear y editar:** el formulario de **Nueva clase** y el de **Editar clase** tienen la **Vigencia de la clase**. La grilla
  dice «Desde ene. 2027», «Hasta dic. 2026» o «Terminó en nov. 2026». El año va de 2000 a 2100.
- **Sin dejar a nadie fuera:** no se guarda un cambio que dejaría sin su clase a alumnos de un mes con ocupación. La web
  dice «Tiene alumnos en diciembre de 2026: muévelos antes de cambiar la vigencia.» (409 `VIGENCIA_CON_INSCRITOS`).
- **Una sola regla:** la inscripción pública, la renovación en efectivo y con comprobante, el cambio de horario y de nivel, la
  agenda de recuperación y la autorización en otro horario solo usan las clases vigentes en el mes que corresponde. Después
  de un rechazo, una clase desactivada o fuera de su vigencia cuenta como sin cupo (409 `SIN_CUPO`; hasta la 038b. Desde ella, ya no lo impide: el alumno queda sin entrenador). La base rechaza además
  una matrícula en una clase que no se dicta en su mes.
- **Lo que trae después:** la apertura anticipada del mes siguiente, de la 031b (abajo). Las deudas de las dos rondas están
  en la nota de la 031 de `specs/backlog.md`.
- **Migraciones:** `20261219130000_vigencia_clases` y `20261219140000_vigencia_clases_sin_zona`. Hace falta `npm ci` (el
  esquema de Prisma cambió) y `npm run db:preparar`. La semilla no cambia.
- **Cómo probarlo en tu PC:** sigue «Probar la vigencia de las clases» en la guía local.

**031b · Apertura anticipada del mes siguiente** está unida a `main` (PR #67), y con ella la 031 queda completa (desde la 039c, la apertura ya no existe: la quita la 039c, criterio 41 de la 039):
el mes siguiente se abre cuando decide el administrador, sin esperar a los últimos días del mes. Pasó las pruebas
protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas; la media que apareció, el mes por defecto de la
renovación, se corrigió con el criterio 20 b, por decisión de Bryan) y la revisión. Trae la E2E de abrir enero, inscribir y
cobrar. Trae:

- **Abrir el mes siguiente:** en **Clases y horarios**, la sección **Inscripción anticipada** (debajo de la grilla) tiene una
  tarjeta para el mes siguiente y otra para el que le sigue. El administrador elige desde qué día del mes anterior se
  inscriben los clientes nuevos (**Abrir desde…**), o abre hoy (**Abrir hoy**), y puede quitarla (**Quitar apertura**).
- **Desde la apertura:** el formulario público y **Nueva inscripción** ofrecen el mes completo, con los cupos libres. Los
  lugares de los alumnos que ya estudian siguen apartados hasta el día 1 (D-06). Sin apertura, todo es como antes.
- **Renovar desde la apertura:** la renovación del mes siguiente se abre desde esa fecha, en efectivo o con comprobante. La
  fecha de la operación no puede ser anterior a ella.
- **Mes por defecto de la renovación:** si el alumno no tiene la mensualidad del mes en curso, la oferta propone ese mes; si ya
  la tiene, propone el siguiente (criterio 20 b).
- **Quién puede:** solo el administrador (`CONFIGURAR_PLANES_HORARIOS_AFORO`). La secretaria, el entrenador y el alumno reciben
  403, y el Superadmin no entra (D-29). No hay filas nuevas en la matriz de permisos.
- **Lo que no cambia:** quitar la apertura no borra lo que ya se inscribió ni lo que ya se pagó. Abrir un mes no le quita el
  lugar a quien ya estudia.
- **Auditoría:** cada cambio de la apertura queda como `APERTURA_INSCRIPCION_ACTUALIZADA`, con el mes y la fecha antes y después.
- **Migraciones:** `20261220120000_aperturas_inscripcion`, que crea la tabla `aperturas_inscripcion` (una fila por academia y
  mes, con RLS y sin `DELETE`). Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`. La semilla no cambia.
- **Lo que todavía no trae:** inscribirse para dos meses adelante (P2) ni elegir varios meses en una inscripción (P3). El
  administrador sí puede dejar programada la apertura del mes que sigue al siguiente. Lo que queda abierto de la 031b (un aviso
  que usa el reloj del navegador, dos menores y un riesgo aceptado) está en la nota de la 031 de `specs/backlog.md`.
- **Cómo probarlo en tu PC:** sigue «Probar la inscripción anticipada» en la guía local. Esa sección se quitó con la 039c, que borra las aperturas (criterio 41 de la 039): hoy no hay nada que abrir.

**032 · Dashboard del administrador** está unida a `main` (PR #69). Pasó las pruebas protegidas, una ronda del ataque
adversarial (sin fallas), la revisión y las pruebas. Trae:

- **Indicadores de la academia:** al entrar a `/panel`, el administrador ve arriba de su inicio cinco bloques: ingresos de
  hoy y del mes (en efectivo, Yape y transferencia), alumnos activos, pagos por verificar, alumnos por vencer y la
  ocupación de cada clase del mes. Cada bloque enlaza a su pantalla.
- **Solo el administrador:** `GET /api/dashboard` exige `VER_REPORTES_FINANCIEROS` con alcance `TODO`. La secretaria, el
  entrenador, el alumno y el Superadmin no lo ven. No hay migraciones, paquetes ni variables nuevos.
- **Cifras que cuadran:** los ingresos son los de Cajas del día; los alumnos activos y por vencer, los del listado de
  Mensualidades; y los cupos libres de cada clase, los de la ocupación de clases (hasta la 038b; desde ella, por día y hora). Todo se lee en una sola foto de la base,
  sin bloquear nada.
- **Lo que todavía no trae:** los reportes y su exportación (033 y 034), los egresos y el saldo neto, y la actualización
  automática. La deuda de la 032 está en la nota de la historia en `specs/backlog.md`.
- **Cómo verlo en tu PC:** entra como administrador. La guía de uso lo explica en «Indicadores de la academia», dentro de
  «Panel de inicio».

**033a · Reportes de dinero (primera entrega)** está unida a `main` (PR #70). Pasó las pruebas protegidas, una ronda del
ataque adversarial (sin fallas críticas ni altas), la revisión y las pruebas. Trae:

- **Pantalla Reportes** (`/panel/reportes`): ingresos y egresos (R1), ingresos diarios (R2) y cierres de caja (R3), con filtros por persona, método y plan (el filtro por código se quitó con la 039a) y rangos de hasta 12 meses.
- **Descarga en Excel y PDF:** los archivos se arman en memoria, nunca se guardan, y llevan el encabezado con los filtros.
  Un periodo sin movimientos dice «Sin datos en el periodo».
- **Permisos:** el administrador ve todo; la secretaria, solo su caja; el entrenador, el alumno y el Superadmin, nada. Sin
  migraciones; paquete nuevo `exceljs`.
- **Lo que todavía no trae:** pagos pendientes y rechazados, uso de descuentos (R9, que la 039a cambia por ajustes de monto) y pagos a entrenadores (033b). La deuda está en la
  nota de la 033a en `specs/backlog.md`.
- **Cómo verlo en tu PC:** la guía de uso lo explica en «Reportes».

**033b · Reportes de dinero (segunda entrega)** está unida a `main` (PR #71). Pasó las pruebas protegidas, una ronda del
ataque adversarial (sin fallas críticas ni altas), la revisión y las pruebas. Trae:

- **Tres reportes más en Reportes:** pagos por Yape y transferencia (R8), ajustes de monto (R9; hasta la 039a, uso de descuentos) y pagos a entrenadores
  por meses (R14), con descarga en Excel y PDF.
- **Permisos:** la secretaria ve R8 con todos los pendientes y solo los rechazados por ella; R9 y R14 son solo del
  administrador. Sin migraciones ni paquetes nuevos.
- **Lo que todavía no trae:** los reportes de asistencia y mensualidades (034). La deuda está en la nota de la 033b en
  `specs/backlog.md`.

**034a · Reportes de asistencia (primera entrega)** está unida a `main` (PR #72). Pasó las pruebas protegidas, una
ronda del ataque adversarial (sin fallas críticas ni altas), la revisión y las pruebas. Trae:

- **Tres reportes de asistencia** en la pantalla Reportes, en el grupo «Asistencia y operación»: la asistencia general por
  clase y por sesión (R4), la asistencia de un alumno mes a mes (R5) y las mensualidades de un mes (R7), con descarga en
  Excel y PDF.
- **«Asistencia de mis clases»** para el entrenador (`/panel/asistencia-de-mis-clases`): R4 solo de sus clases de ahora, sin
  nombres de alumnos.
- **Permisos:** el administrador y la secretaria ven los tres; el entrenador, solo R4 de sus clases; el alumno y el
  Superadmin, nada. Sin migraciones ni paquetes nuevos.
- **Lo que todavía no trae:** clases particulares, ocupación de aforo, excepciones y cierres (034b; la ocupación de aforo pasó a ser por hora en la 038b). La deuda está en la
  nota de la 034a en `specs/backlog.md`.
- **Cómo verlo en tu PC:** la guía de uso lo explica en «Reportes», con la vista del entrenador al final.

**034b · Reportes de clases particulares, aforo, excepciones y cierres (segunda entrega)** está unida a `main` (PR #73).
Pasó las pruebas protegidas, una ronda del ataque adversarial (sin fallas críticas ni altas) y la revisión. Las pruebas pasan,
salvo tres de volumen de la 033 que responden 500 en el entorno de la nube (la deuda está en la nota de la 034b en
`specs/backlog.md`). Trae:

- **Cuatro reportes del administrador** en el grupo «Asistencia y operación» de la pantalla Reportes: las clases particulares
  (R10), la ocupación de aforo del mes (R11; desde la 038b, por día y hora), las excepciones del administrador (R13) y los cierres con sus recuperaciones
  (R15), con descarga en Excel y PDF.
- **Permisos:** solo el administrador los ve; la secretaria, el entrenador y el alumno reciben 403. Sin migraciones ni paquetes
  nuevos.
- **Cuadre:** la ocupación coincide con el dashboard y con `GET /api/clases/ocupacion`; las clases particulares, con la lista de
  la 016; los cierres, con la pantalla de cierres.
- **Lo que todavía no trae:** la asistencia de los entrenadores (035) y la auditoría avanzada (036). La deuda está en la nota de
  la 034b en `specs/backlog.md`.
- **Cómo verlo en tu PC:** la guía de uso lo explica en «Reportes», en el grupo «Asistencia y operación», solo para el
  administrador.

**037a y 037b · Lote de ajustes: inscripción, ficha médica, planes, fotos, confirmación y QR de Yape** están unidas a `main` (PR #74). La 037a y la 037b pasaron la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Son las dos entregas del lote 037 (D-38 y D-43). Trae:

- **Ingreso:** en la página de ingreso de la academia, el botón **Inscripción** para quien todavía no es alumno.
- **Inscripción:** el paso de datos se llama **Datos personales del alumno**, y el resumen explica el descuento por hermanos con el teléfono de la academia. El tipo de sangre es opcional. Para un menor, el apoderado va antes de la ficha y el contacto de emergencia es obligatorio; la casilla **Es el apoderado** usa sus datos. **Saltar este paso** vacía la ficha.
- **Planes:** `DELETE /api/planes/{id}` elimina un plan que nunca tuvo alumnos. Si lo tuvo, responde 409 y la web ofrece desactivarlo. La base lo garantiza con la llave `RESTRICT` de las matrículas.
- **Fotos:** en **Mis fotos**, **Descargar** baja una foto, y **Descargar todas** baja un ZIP armado en el navegador. El servidor no cambia.
- **Confirmación y seguimiento (037b):** el WhatsApp va arriba; después, el Yape (con su QR) y la cuenta bancaria, y luego el monto, la reserva, el código y el enlace. Los datos de pago solo salen mientras la solicitud espera el pago.
- **WhatsApp (037b):** un solo bloque, «¿Dudas o ya pagaste? Escríbenos por WhatsApp», con el número para comprobantes o, si no hay, el teléfono de la academia cuando es un celular. Con un fijo, solo dice que llame a la academia.
- **QR de Yape (037b):** el administrador lo sube, lo cambia y lo quita en **Configuración**. Quien paga lo ve y lo guarda en su confirmación y en su seguimiento, con el token de su solicitud, y recepción lo muestra con **Mostrar QR de Yape** al cobrar con Yape. Cada cambio queda auditado con la huella SHA-256 del archivo.
- **Tres migraciones:** `20261222120000_ficha_medica_opcional` y `20261222120100_eliminar_planes` (037a), y `20261222120200_qr_yape` (037b). Hace falta `npm ci` (hay un paquete nuevo, `fflate`, y el esquema de Prisma cambió) y `npm run db:preparar`, que aplica las tres y pone el QR de ejemplo de `delfines` (ver la guía). Sin variables nuevas.
- **Lo que todavía no trae:** el sistema no lee el QR que se sube: si la imagen no es de Yape, solo se nota en la vista previa. Un administrador puede cambiar el QR por el de otra cuenta; queda auditado.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 037a» y «Después de traer la historia 037b» en la guía local.

**040 · Cierre de caja por método y por denominación** está unida a `main` (PR #75).
Trae:

- **Cierre por tres métodos:** quien cierra cuenta el efectivo por monedas y billetes (de S/ 0.10 a S/ 200), declara el Yape y la
  transferencia que entraron a su caja y escribe quién recibe el efectivo. La caja cuadra solo si cuadran los tres métodos. Si no
  cuadra, se cierra con una observación. El resultado puede ser «Cuadra», «Sobrante», «Faltante» o «Sobra y falta».
- **Montos de diez en diez céntimos:** la apertura, los egresos, los ajustes y los pagos a entrenador desde caja aceptan solo
  múltiplos de S/ 0.10. Los cobros siguen siendo soles enteros.
- **Lecturas:** el detalle, «Tu caja», el historial, «Cajas del día», R3 y el PDF del cierre muestran los tres métodos y quién
  recibió el efectivo. R3 suma la hoja «Cierres» en el Excel y en el PDF.
- **Auditoría:** `CAJA_CERRADA` guarda el desglose, los tres declarados, las diferencias y quién recibió.
- **Una migración nueva,** `20261223051812_cierre_por_metodo`. Hace falta `npm ci` (el esquema de Prisma cambió) y
  `npm run db:preparar`. Sin paquetes ni variables nuevas.
- **Lo que todavía no trae:** la deuda está en la nota de la 040 en `specs/backlog.md`: el diálogo que desaparece si otra persona
  cierra la caja, el error de la observación que sigue visible y los nombres fuera de Latin-1 en el PDF.
- **Cómo verlo en tu PC:** la guía de uso lo explica en «Tu caja», «Historial de cajas» y «Cajas del día», y la guía local en
  «Después de traer la historia 040».

**042 · Edición de los datos del alumno** está unida a `main` (PR #76). Ronda del ataque
adversarial: una, sin fallas críticas ni altas. Trae:

- **Editar datos:** la secretaria y el administrador corrigen los datos personales, la ficha médica y el apoderado de un alumno
  desde su ficha, con **Editar datos**. Se guarda todo junto o nada.
- **Cambiar el DNI:** el DNI es el usuario de ingreso. Al cambiarlo, el alumno entra con el DNI nuevo, sus sesiones se cierran y
  su contraseña no cambia; el QR sigue igual. El sistema no avisa a la familia: lo recuerda la pantalla.
- **Menores:** un menor lleva apoderado y contacto de emergencia. Si la fecha corregida lo hace menor, el apoderado confirma los
  textos y queda registrado a su nombre.
- **Historial:** cada edición queda en auditoría con los campos que cambiaron, sin los valores. Los valores anteriores y nuevos se
  guardan en una tabla que la aplicación escribe y no puede leer. Desde la 036b, la aplicación lee solo las dos columnas sin los datos de salud, para «Ver datos anteriores».
- **Migración:** `20261223054940_edicion_datos_alumno`. Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`.
  Sin variables ni paquetes nuevos.
- **Lo que todavía no trae:** editar a quien todavía no paga, ver el historial en pantalla (la 036b lo trae, sin los datos de salud), unir dos registros de la misma
  persona o liberar un DNI de una inscripción que nunca se pagó.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 042» en la guía local.

**038a · Día y hora del alumno** está unida a `main` (PR #77). Pasó tres rondas del ataque adversarial (dos fallas altas, corregidas con el criterio 13 b; lo demás queda como deuda en la nota de la 038 de `specs/backlog.md`) y la revisión. Es la primera entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Trae:

- **Horario de la matrícula:** cada día y hora de una matrícula se guarda con su nivel en `matricula_horarios`, y la clase con entrenador se busca al leer. Si no hay clase para ese día y hora, el alumno queda sin entrenador: sigue marcando, su falta se registra y, cuando se crea la clase, se une sola.
- **«Sin entrenador asignado»:** la web lo muestra en la asistencia, en la mensualidad, al renovar, al cambiar de horario o de nivel, en las solicitudes, en R4 y en el detalle de un cierre. Los horarios sin clase de un cierre no llevan recuperación hasta que exista su clase.
- **Horas y días:** bloques de 1 hora de 06:00 a 20:00 (terminan a las 21:00) en planes, clases, cierres, recuperaciones y clases particulares. No hay domingo en planes, clases, recuperaciones ni clases particulares, y la base también lo exige. Un plan tiene de 1 a 6 veces por semana.
- **Faltas por hora:** una falta por alumno, fecha y hora, también sin clase.
- **Una migración:** `20261223120000_horario_de_matricula`. Hace falta `npm ci` y `npm run db:preparar`, que aplica la migración y corre la semilla (ver la guía). Sin variables nuevas. Si la base de desarrollo tiene algo en domingo, la migración se detiene y hay que recrearla.
- **Lo que no trajo (resuelto en la 038b):** la inscripción seguía en clases existentes, con el aforo por clase y el formulario de antes. Por eso, desde la web, todavía no se podía crear un horario sin clase; la 038b lo permite.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 038a» en la guía local.

**038b · Cupo por hora** está unida a `main` (PR #79). Pasó tres rondas del ataque adversarial, con fallas altas en las tres, todas sobre la recuperación de un cierre; quedaron corregidas en el criterio 30 b, y la deuda está en la nota de la 038 de `specs/backlog.md`. Es la segunda entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Trae:

- **Cupo por hora:** la piscina tiene un cupo para cada hora, de lunes a sábado, igual para todos los niveles y planes. El administrador lo escribe en **Configuración**, en **Cupos por hora**. Una hora sin cupo está cerrada, y una academia que todavía no escribe sus cupos no recibe inscripciones (la web lo avisa).
- **Sin aforo por clase:** las clases ya no tienen aforo. Si se baja el cupo de una hora, o se cierra, por debajo de sus inscritos, la web pide confirmar: nadie pierde su lugar, pero nadie nuevo entra hasta que se libere cupo.
- **Un día y una hora:** el alumno elige sus días y una sola hora, y puede inscribirse aunque la clase todavía no exista. Queda como «Sin entrenador asignado» y se une sola cuando se crea la clase. Con sesión de recepción se pueden elegir horas distintas por día.
- **Todas las vías miden la hora:** la inscripción, la renovación, el cambio de horario y de nivel, el cobro, el comprobante, las recuperaciones (de cierre y agendadas) y la asistencia en otro horario usan el cupo de cada hora. Dos personas que toman el último lugar a la vez no pasan del cupo, y no hay errores de base de datos (`40P01`).
- **Recuperaciones de cierre:** asignar una recuperación exige que sus alumnos quepan en la hora de destino ese día. Los titulares que renuevan conservan su lugar.
- **Dashboard, reportes y lista:** el dashboard y R11 muestran la ocupación por día y hora; R4 trae el bloque `porHora`; la lista de alumnos puede filtrar por hora.
- **Grilla de clases:** cada bloque muestra «ocupados de cupo» o «Cerrada», y los grupos sin entrenador tienen su botón «Crear clase».
- **Una migración:** `20261223123500_cupos_por_hora`. Hace falta `npm run db:preparar` (ver la guía), que aplica la migración y corre la semilla. Todas las horas nacen cerradas. Sin variables nuevas.
- **Semilla:** `delfines` abre de 08:00 a 19:00 con cupo 30 y tiene una alumna de ejemplo sin entrenador; `tiburones` queda con todas sus horas cerradas.
- **Lo que todavía no trae:** los cupos distintos por día, por nivel o por fecha. El formulario con «¿A quién inscribes?» y todos los planes llega en la 038c (ver abajo).
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 038b» en la guía local.

**038c · Formulario de inscripción** está unida a `main` (PR #81). Es la tercera entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Pasó la ronda 1 del ataque adversarial sin fallas críticas ni altas: tres medias y las bajas se corrigieron (ver [`rondas.md`](specs/038-cupo-por-hora/rondas.md)). Trae:

- **«¿A quién inscribes?» primero:** es el primer paso, con «A un menor de edad» o «A mí (soy mayor de edad)». Con sesión de recepción, la segunda opción dice «A una persona mayor de edad». Con un menor, el apoderado va antes de los datos del alumno. La respuesta no se guarda en la base: la fecha de nacimiento es la que decide.
- **Sin «¿Desde cuándo?»:** si la fecha no cuadra con la respuesta, el formulario no avanza y lo dice, con «Corregir la fecha», «Inscribir como mayor de edad» o «Agregar al apoderado». Al enviar lo vuelve a comprobar con la fecha de hoy que da el servidor.
- **Todos los planes:** se ven todos los planes vigentes o programados. Los que no son del nivel elegido, o no se pueden elegir este mes, salen desactivados con su motivo («Para Intermedio y Avanzado», «Desde marzo de 2027», por ejemplo).
- **El mes dentro del plan:** el paso del plan pide nivel, plan, mes, días y hora. El mes solo se pregunta si el plan tiene dos («Diciembre, desde hoy» o «Enero completo»), y no se marca ninguno por la persona.
- **Lo elegido se revisa con la oferta nueva** solo desde el paso del plan. Si ya no vale, la página vuelve al plan y lo dice. Nunca se elige otra hora ni otro mes en su lugar.
- **Borrador versión 3:** guarda la respuesta de «¿A quién inscribes?», el mes, los días y la hora. Un borrador de la versión 1 o 2 se descarta.
- **Sin migraciones ni variables nuevas.** Sigue «Después de traer la historia 038c» en la guía local.
- **Límite conocido:** la fecha «Se podrá elegir desde…» puede no ser la primera real en planes que empiezan del 28 al 31 o que duran pocos días (deuda B2 en `specs/backlog.md`).

**041a · Entrenador: datos limitados y aprobaciones** está unida a `main` (PR #78). Ronda del ataque adversarial: una, sin fallas críticas ni altas (dos bajas quedan como deuda en `specs/backlog.md`). Trae:

- **Cualquier alumno:** el entrenador ve la ficha de cualquier alumno de la academia que no sea cliente ni esté inactivo, con sus alergias, enfermedades, medicamentos y el nombre del apoderado. No ve el DNI, los teléfonos, el tipo de sangre, el seguro ni el contacto de emergencia. Sus clases y su asistencia aparecen solo si el alumno es de sus clases.
- **Buscar y proponer:** **Alumnos** busca por nombre (como mucho 20 resultados y 30 búsquedas por minuto) y muestra **Mis propuestas**: lo que envió y sigue pendiente, y lo rechazado en los últimos 30 días.
- **Lo que envía queda pendiente:** la evaluación del mes, el cambio de nivel y los comentarios no los ve la familia hasta que recepción los confirma. Una corrección no borra lo confirmado.
- **Aprobaciones:** recepción tiene una sola bandeja en **Aprobaciones** (`/panel/aprobaciones`; la dirección anterior redirige), con filtros por tipo. Aprueba o rechaza cada propuesta, con motivo al rechazar, una sola vez y con auditoría, y anula comentarios confirmados con un motivo.
- **La familia:** **Comentarios de los entrenadores** en **Mi progreso**, solo con los confirmados.
- **Una migración:** `20261223161512_propuestas_del_entrenador`, con las tablas `propuestas_evaluacion` y `comentarios_alumno`; `evaluaciones` guarda solo lo confirmado. Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`. Sin variables nuevas; un paquete de desarrollo nuevo (`cross-env`, para el lint).
- **Deuda** (en `specs/backlog.md`): la regla del reenvío de una evaluación (criterios 13 y 27) y los acentos ajenos al español en el buscador.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 041a» en la guía local.

**041b · Entrenador: fotos con aprobación** está unida a `main` (PR #80). Ronda del ataque adversarial: una, sin críticas, altas ni medias (cuatro bajas, deuda en `specs/backlog.md`). Trae:

- **Lo que sube el entrenador queda pendiente:** cualquier alumno visible, con el límite de 20 fotos por alumno y mes (las pendientes cuentan). La familia no la ve hasta que recepción la aprueba.
- **La secretaria:** ve las fotos de todos los alumnos, sin subirlas ni borrarlas, y aprueba o rechaza cada una en **Aprobaciones** (filtro **Fotos**), una por una o con **Aprobar las N** de un mismo alumno.
- **Rechazar borra la foto:** el motivo (de 3 a 200 caracteres, también en la base) queda; el archivo se borra del almacén después de confirmar, y una tarea reintenta lo que falle.
- **Quién ve qué:** el entrenador, las aprobadas de cualquier alumno visible y las suyas pendientes (y sus rechazadas del mes); el alumno, solo las aprobadas de su alumno.
- **Retirar la autorización** borra también las pendientes. Aprobar una foto sin autorización vigente da 409.
- **Dos migraciones:** `20261224000030_estados_de_foto` y `20261224000031_fotos_con_aprobacion`, en ese orden. Hace falta `npm ci` y `npm run db:preparar`. Sin variables nuevas.
- **Lo que todavía no trae:** los videos (014b). La deuda de la 041b está en `specs/backlog.md`: F-2, «Mis propuestas» corta en 100 sin avisar; F-3 y F-4, los homónimos entre entrenadores.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 041b» en la guía local.

**039a · Cobro: precio fijo, sin códigos y descuento manual** está unida a `main` (PR #82). Ataque adversarial: una ronda, sin fallas críticas ni altas. Es la primera de las tres entregas de la 039 (D-43, puntos 10, 11 y 13). Trae:

- **Precio fijo:** el precio del plan por el mes, sea cual sea el día de la inscripción. Quien se inscribe a mitad de mes paga el mes completo y recibe todas las clases del plan; si quedan menos fechas de su horario en ese mes, el cuadro lo dice. El cálculo es `totalDelCobro`, una función pura con `Decimal`. Después de crear la matrícula, el total sale de lo guardado.
- **Sin códigos de descuento:** se quitan las rutas `/api/descuentos`, la pantalla, el permiso `CREAR_CODIGOS_DESCUENTO` y los campos de código del formulario, de recepción, de la renovación y de los reportes. Las rutas que ya no existen responden 404, y un `codigoDescuento` en el cuerpo responde 400.
- **Ajuste del monto a mano:** la secretaria y el administrador cambian el monto de una solicitud pendiente de pago con **Ajustar el monto**, con un motivo. Al renovar, **Cambiar el monto** pone el monto y el motivo, y la pantalla muestra «Precio S/ … · Rebaja S/ … · Total S/ …». Quién ajustó y cuándo queda en la matrícula, y cada ajuste, en la auditoría. Repetir una renovación con la misma clave no duplica nada.
- **Reportes:** R9 «Ajustes de monto», solo para el administrador: los cobros ajustados que ya están pagados, con sus rebajas, recargos y quién los hizo. R1 suma los mismos totales en su bloque `ajustes`. R13 lista cada ajuste, también los de las renovaciones, y ahora tiene su propio permiso, `EXCEPCIONES_ADMINISTRADOR`, que solo tiene el administrador.
- **Una migración:** `20261224060000_precio_fijo`. Borra la tabla `descuentos` y sus columnas en `matriculas`, y agrega quién ajustó y cuándo. **Se detiene si hay matrículas:** hay que recrear la base de desarrollo y la de pruebas (ver la guía). Las bases de una versión anterior todavía tienen los privilegios de los códigos; `PRIVILEGIOS_POR_RETIRAR`, en `scripts/lib/rol-app.mjs`, los acepta solo antes de migrar. Hace falta `npm ci`, porque el esquema de Prisma cambió. Sin variables nuevas.
- **Deuda de la 037 cerrada:** F1 y F2 eran de los códigos de descuento, y la 039a los quita.
- **Datos de ejemplo:** la semilla no crea códigos. Trae una renovación con rebaja de ejemplo (S/ 100, «Rebaja de ejemplo por hermanos») cobrada en la caja de la administradora de ejemplo.
- **Lo que todavía no trae:** vender varios meses y los meses futuros (039b y 039c); la 039b deja listo el modelo y la venta llega con la 039c. Las rebajas por pagar varios meses o por hermanos son ajustes a mano; no hay ninguna regla automática.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 039a» en la guía local.

**039b · Cobro: un pago para varios meses (modelo)** está unida a `main` (PR #83). Ataque adversarial: una ronda, sin críticas ni altas; deuda baja en [`rondas.md`](specs/039-cobro/rondas.md). Es la segunda de las tres entregas de la 039 (D-43, punto 6; criterios 15 a 27). Trae:

- **Una tabla de cobros:** un cobro es lo que se paga de una vez: un alumno, un plan, un horario y de 1 a 12 meses seguidos, con una matrícula por mes. El dinero (el precio, el monto calculado, el ajuste y la solicitud) está en el cobro; el mes, en la matrícula.
- **Un cobro completo o no existe:** la base comprueba, al confirmar, que cada cobro tenga exactamente sus meses, seguidos, del mismo alumno y del mismo plan. Un pago es de un cobro, y como mucho hay un pago abierto por cobro.
- **Varios meses en los mismos lugares:** confirmar, rechazar, volver a pagar, vencer y cancelar, la asistencia, las faltas, el cierre de mes, el carnet, el panel, el ticket, la caja y los reportes leen el cobro y sus meses. Un ingreso de varios meses cuenta una sola vez.
- **`periodo` en lugar de `mes`** donde lo que se muestra es de un cobro: `desde`, `hasta` y `cantidad`. Con un mes, no cambia nada para quien usa la web.
- **La API todavía vende un solo mes.** Vender varios meses llega con la 039c.
- **Una migración:** `20261224120000_cobros`. Se detiene si hay matrículas: hay que recrear la base de desarrollo y la de pruebas (ver la guía). Hace falta `npm ci`, porque el esquema de Prisma cambió.
- **Lo que todavía no trae:** vender varios meses y los meses futuros (039c): el periodo elegible, la regla del día 15, las aperturas que se quitan y la liberación de meses.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 039b» en la guía local. Quien trae la 039a y la 039b juntas recrea las bases una sola vez.

**039c · Cobro: varios meses y meses futuros** está unida a `main` (PR #84). Ataque adversarial: una ronda sobre el servidor (la web todavía no existía), sin críticas ni altas; una media, corregida. Deuda, baja, en [`rondas.md`](specs/039-cobro/rondas.md). Es la tercera y última entrega de la 039 (D-43, puntos 6, 7 y 20; criterios 28 a 53). Trae:

- **Varios meses, de 1 a 12, desde cualquier mes de M a M+12:** la inscripción y la renovación reciben `mes` y `meses`, y el cambio de horario puede aplicarse a ese mes y a los siguientes (`aplicarA`). El formulario pregunta «¿Desde qué mes?» y «¿Cuántos meses?», y muestra el total con su periodo, por ejemplo «3 meses · enero a marzo de 2027 · S/ 300». Todo se cobra junto, en un solo cobro y con un solo pago.
- **Cupo en todos los meses, o en ninguno:** un lugar se aparta en cada mes de la racha, o no se aparta en ninguno (`SIN_CUPO` con los meses que están llenos). Quien pagó el mes en curso conserva su hora en los meses futuros: esa prioridad se calcula en cada lectura, y el día 1 la pierde quien no pagó el mes que empieza.
- **Desde el día 15,** el mes en curso solo se inscribe en recepción. El formulario lo avisa con «faltan dos semanas» y, del 22 en adelante, «falta una semana».
- **Sin aperturas ni días de prioridad:** se quitan «Inscripción anticipada» de Clases y el campo «Días de prioridad para renovar» de Configuración. La renovación se puede hacer cualquier día.
- **Cambiar el horario «en adelante»:** «Este mes y los siguientes ya pagados» cambia el horario de los meses registrados desde el mes elegido, todo o nada.
- **Liberar meses (solo administrador):** deja libre el lugar de los meses que la persona no va a usar, con un motivo. **No devuelve dinero ni cambia la caja**; si se devuelve dinero, es un egreso aparte. Queda en la auditoría.
- **«Pagado hasta»:** la ficha, el listado de mensualidades, la renovación y el panel del alumno dicen hasta qué día está pagado.
- **Nivel en meses futuros:** al cambiar de nivel, los meses pagados por delante pasan solos al nivel nuevo, sin pedir cupo.
- **Una migración:** `20261225120000_sin_aperturas`. Borra la tabla de aperturas y la clave de días de prioridad, y agrega `matriculas.liberada_en`, que marca las matrículas liberadas. **No convierte datos y no hace falta recrear la base.** Hace falta `npm ci`, porque el esquema de Prisma cambió.
- **Datos de ejemplo:** `delfines` tiene dos alumnos con meses pagados por delante, inventados: Lucía Ramos Ortiz (tres meses) y Joaquín Salazar Nieto (un mes futuro).
- **Lo que todavía no trae:** renovar o pagar desde el panel del alumno (D-14), ni clases extra, ni devolver dinero. El listado de mensualidades no muestra a quien solo tiene meses futuros pagados (la 043a lo cubre con «Por empezar»), y el panel del alumno solo muestra los cierres de este mes y del siguiente; esta segunda cosa está en `specs/backlog.md` (deuda de la 039c). La corrida de carga con ofertas de 12 meses cumple todas las metas medidas, sin medir el QR ([informe](specs/026-pruebas-de-carga/informes/2026-12-25-039c-nube.md)).
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 039c» en la guía local.

**043a · Avisos, bloqueo y reactivación de la cuenta** está en `main` (PR #85). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas; una media, corregida (F1). La web no pasó por el ataque adversarial. Deuda, baja, en [`rondas.md`](specs/043-pagos-pendientes/rondas.md). Es la primera de las dos entregas de la 043 (D-43, punto 20; criterios 1 a 21). Trae:

- **Aviso en el panel del alumno:** «Renueva tu plan o tu cuenta será bloqueada» desde el primer día de deuda, y del día 13 al 15, la cuenta regresiva («Tu cuenta se bloqueará en 3 días…», «en 2 días», «mañana»). Los días se cuentan desde el último día del último mes pagado. Si tu mensualidad terminó y tienes un comprobante en revisión, la cuenta sigue abierta y dice «Estamos revisando tu pago.».
- **Bloqueo a los 15 días:** desde el día 16 la cuenta queda bloqueada, sin ninguna tarea de fondo: se decide en cada petición con el reloj de Lima, también en una sesión que ya estaba abierta. Solo responden la sesión, la contraseña, `mi-cuenta` y `mi-academia`; el resto da 403 `CUENTA_BLOQUEADA_POR_PAGO`. Entrar con la contraseña correcta sigue siendo posible.
- **Pantalla de cuenta bloqueada:** «Tu cuenta está bloqueada por falta de pago», hasta cuándo pagó, el teléfono o WhatsApp de la academia si están configurados, y «Cambiar contraseña». No hay menú.
- **Pagar no reactiva:** si alguien bloqueado paga, el bloqueo se guarda en la misma transacción. La secretaria o el administrador pulsan **Reactivar cuenta** en la ficha del alumno, también al terminar «Renovar» o al aprobar el pago. Un pago en revisión no sirve para reactivar.
- **Listas en Mensualidades:** **Por reactivar**, los bloqueados que ya pagaron, y **Por empezar**, quienes solo tienen meses pagados que todavía no empiezan. Aparecen debajo de los totales, en el mes en curso. Los cuatro estados no cambian.
- **Una migración:** `20261226120000_bloqueos_cuenta`, con la tabla `bloqueos_cuenta` y un índice para los pagos en revisión. No convierte datos y no hace falta recrear la base. Hace falta `npm ci`, porque el esquema de Prisma cambió.
- **Deuda de la 039c cerrada:** la F2 (el listado de mensualidades no mostraba a quien solo tiene meses futuros pagados) queda resuelta: ahora sale en «Por empezar».
- **Datos de ejemplo:** `delfines` tiene tres alumnos con cuenta, inventados: Andrea Flores Díaz (con aviso), Bruno García León (bloqueado) y Carla Herrera Poma (ya pagó y se reactiva desde su ficha).
- **Deuda** (en `specs/backlog.md`): la F2 de la 043a (si el bloqueo empieza por un rechazo o una liberación, la fecha de bloqueo es el día 16 de la deuda y no el día en que la cuenta dejó de funcionar; no cambia el acceso), la consulta de bloqueos con cientos de abiertos a la vez (informe de carga) y una dirección inexistente bajo `/panel`, que muestra «Página no encontrada» también con la cuenta bloqueada.
- **Lo que todavía no trae:** no hay avisos por correo ni por WhatsApp (D-08 y D-37).
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 043a» y «Probar los avisos y el bloqueo de la cuenta» en la guía local.

**043b · Asistencia sin pago** está en `main` (PR #86). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas. Una baja, F2, se corrige en esta entrega: con el mes ya pagado, la ficha seguía anunciando asistencias por descontar que ningún pago iba a descontar. La web no pasó por el ataque adversarial. Deuda, baja, en [`rondas.md`](specs/043-pagos-pendientes/rondas.md). Es la segunda y última entrega de la 043 (D-43, punto 19 y P9; criterios 22 a 39). Trae:

- **Permiso con tope:** la secretaria o el administrador permiten que un alumno asista sin haber pagado el mes en curso, con un tope de 1 a 31 clases. Vale solo ese mes, y solo si el alumno tiene un mes pagado con su horario, o el mes en curso en verificación. Repetir el mismo tope no cambia nada; cambiarlo conserva lo ya usado y no puede bajar de ello. Se retira en cualquier momento y se puede dar de nuevo.
- **Escáner:** con el permiso vigente, el QR y la búsqueda marcan la asistencia en la hora de su horario de siempre, si queda lugar. El resultado dice «Sin pago: 1 de 4. Avisa a los padres.». Sin permiso, o con el tope agotado o retirado, responde con el rechazo de siempre, que dice cuántas clases usó.
- **Cupo:** cada asistencia sin pago ocupa un lugar ese día y esa hora, y el cupo nunca se pasa, ni con dos personas sobre el último lugar.
- **Pendientes de avisar:** cada asistencia sin pago queda pendiente. En el menú de recepción, **Asistencias sin pago** muestra a quién falta avisar, del más antiguo al más nuevo, y **Ya avisé** marca las que se avisaron, con quién y cuándo. El sistema no envía ningún mensaje (D-08 y D-37).
- **Descuento al pagar:** al confirmar el pago de un mes, en efectivo o al aprobar un Yape o una transferencia, las asistencias sin pago de ese mes se descuentan del plan, en la misma transacción. Si asistió a más clases que las del plan, se descuentan las más antiguas. El monto no cambia, y el pago de un mes no descuenta las de otro.
- **Cuenta:** con un permiso vigente, la cuenta no se bloquea, tampoco después del día 15, y muestra el aviso de renovación. Al agotarlo, retirarlo o terminar el mes, vuelve la regla normal. Dar el permiso a una cuenta bloqueada la abre mientras dure.
- **Dos migraciones:** `20261227120000_tipo_asistencia_sin_pago` agrega el tipo `SIN_PAGO` en su propia migración, porque PostgreSQL no deja usar un valor nuevo en la misma transacción que lo crea. `20261227120100_permisos_sin_pago` crea `permisos_sin_pago` y `asistencias_sin_pago`, con seguridad a nivel de fila y privilegios mínimos. **No convierte datos y no hace falta recrear la base.** Hace falta `npm ci`, porque el esquema de Prisma cambió.
- **Datos de ejemplo:** `delfines` tiene una alumna con permiso, inventada: Camila Sofía Huamán Torres (DNI `20000004`), con 4 clases en el mes de la siembra.
- **Deuda** (en `specs/backlog.md`): la consulta de asistencias sin pago tarda más si la base no tiene estadísticas (recién cargada o restaurada; el autovacuum lo corrige en cerca de un minuto; **resuelta en la 045a**, commit `3901eb21`); el entrenador no recibe la marca de sin pago, pero una asistencia del mes anterior sin matrícula le deja deducir que ese mes no se pagó (solo de sus alumnos); la base acepta un detalle que apunta a un permiso de otro mes, o un contador `usadas` menor que lo asistido, aunque la API no lo alcanza; y «Renovar» anuncia todas las asistencias sin pago, también las que el pago no descontará. Pregunta abierta, D1: el horario del permiso sale del último mes pagado, aunque sea futuro.
- **Lo que todavía no trae:** permisos para el mes siguiente (cada mes hay que darlo de nuevo), cobrar esas clases (lo decide el dueño fuera del sistema), pasar a un alumno a inactivo, autorizar otro horario o registrar después una asistencia sin pago, y varias asistencias por día (D-43, punto 15). No hay avisos por correo ni por WhatsApp (D-08 y D-37).
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 043b» y «Probar la asistencia sin pago» en la guía local.

**044 · Reporte de inscripciones en línea** ya está en `main` (PR #87). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas. Dos medias, F1 (un archivo que no se recibía se quedaba en memoria) y F2 (una lectura del almacén que no terminaba dejaba sin este reporte a todas las academias), se corrigieron en la misma entrega. La web no pasó por el ataque adversarial. Deuda, baja, en [`rondas.md`](specs/044-reporte-inscripciones-en-linea/rondas.md). Es el reporte de D-43, punto 21 y P10; criterios 1 a 18 en [`spec.md`](specs/044-reporte-inscripciones-en-linea/spec.md). Trae:

- **Quién lo ve:** en **Reportes**, en el grupo **Dinero**, al final: **Inscripciones en línea**. Solo lo ve el administrador: la secretaria recibe 403 también si pide la dirección directamente.
- **Qué entra:** las inscripciones que la persona envió sola desde la página y cuyo Yape o transferencia ya se aprobó. La fecha es la de la caja en que entró el pago. Si recepción registró el voucher (por WhatsApp o en el mostrador), también entra, y la columna «Comprobante enviado por» dice «Recepción» (P-1). No entran los pagos pendientes o rechazados (están en R8), los pagados en efectivo, las inscripciones que hizo recepción, ni las renovaciones y las clases particulares.
- **Datos:** DNI, celular, plan, periodo, método, número y fecha de la operación, monto, quién envió el comprobante y quién lo verificó. No salen la ficha médica, la fecha de nacimiento, el correo, la dirección, el colegio ni los ids de los archivos (P-2).
- **Excel con voucher y foto:** cada fila lleva su voucher y la foto actual del alumno, o «Sin foto» si no tiene. En pantalla solo se ve si hay foto. El archivo lleva arriba el aviso de datos personales y de menores de edad.
- **Por partes:** un archivo admite 200 inscripciones. Si el periodo tiene más, hay un botón por parte, partido por fechas. Un día con más de 200 no cabe en un archivo: sale sin botón, con su explicación.
- **Auditoría:** cada archivo entregado queda registrado con quién, cuándo, desde qué IP, las fechas y la cantidad, sin nombres ni DNI (P-3). Ver el reporte en pantalla no se registra.
- **Cola propia:** el archivo se arma de uno en uno, en su propia cola, así que los demás reportes no esperan.
- **Sin migraciones:** ni el esquema ni la semilla cambian; no hace falta `npm ci` ni `npm run db:preparar`.
- **Deuda** (en `specs/backlog.md`): **F3**, si cambian la foto mientras se arma el archivo, sale «No disponible»; volver a descargar lo arregla. Y una sospecha sin comprobar: un nombre como `_x003D_1+1` podría verse como fórmula en Excel. **F4** queda aceptada: si un administrador pasa a secretaria mientras se arma, recibe el archivo. El sistema no cambia roles, y desactivarlo, cerrar su sesión o suspender la academia sí lo impiden.
- **Lo que todavía no trae:** PDF, un `.zip` con las imágenes, el envío por correo o su programación, el voucher o la foto dentro del reporte en pantalla, y filtros por plan, método o persona. La pantalla para ver quién descargó es de la 036.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 044» y «Probar el reporte de inscripciones en línea» en la guía local.

**045a · Clases extra y varias por día** ya está en `main` ([PR #88](https://github.com/brayanAndy1996/piscina/pull/88)). Ataque adversarial: dos rondas, sobre el servidor. La ronda 1 tuvo una falla alta y una baja, corregidas en la misma entrega; la ronda 2 no tuvo críticas ni altas. La web no pasó por el ataque adversarial. Deuda, baja, en [`rondas.md`](specs/045-clases-extra/rondas.md). Es la primera de las dos entregas de la 045 (D-43, punto 15; criterios 1 a 24 en [`spec.md`](specs/045-clases-extra/spec.md)). Trae:

- **Una asistencia por hora:** no se puede marcar dos veces la misma hora, pero sí dos clases el mismo día si son a horas distintas. La base y la API lo garantizan.
- **Clases extra:** recepción asigna, cambia y quita las clases extra del mes de un alumno, en otros días u horas, con su nivel, su entrenador y su lugar. Son varias a la vez, todo o nada, y nunca más que las que faltan programar.
- **Cuántas faltan:** la ficha dice, por ejemplo, «Le quedan 12 · 5 en su horario · faltan programar 7». Cada clase extra ocupa un lugar en su hora ese día.
- **Escáner:** «Clase extra», «También tiene clase de … a …: vuelve a marcarla a esa hora» y «Autorizar otra clase» cuando el alumno ya registró su asistencia.
- **Al completar el plan:** las extras que sobran se quitan solas, liberan su lugar y quedan en la auditoría.
- **Reportes y panel:** la asistencia del mes y R5 marcan «Clase extra»; R13 no las lista, porque están dentro del plan. El panel del alumno las muestra, también varias en un mismo día.
- **Dos migraciones:** `20261228120000_asistencia_una_por_hora` y `20261228120100_clases_extra`. **No convierten datos y no hace falta recrear la base.** Hace falta `npm ci`, porque el esquema de Prisma cambió.
- **Datos de ejemplo:** Lucía Ramos Ortiz (`delfines`, DNI `20000006`) recibe hasta dos clases extra del mes en curso.
- **Medición:** en la nube, con la carga de la 026 y 661 extras, el marcado da p95 de 21 a 56 ms; la ficha, de 14 a 15 ms; la oferta, de 30 a 77 ms, y asignar cinco a la vez, de 161 a 204 ms.
- **Deuda** (en `specs/backlog.md`): **F3**, si la hora se llenó por una extra de hoy ya terminada, cambiar el horario del alumno a esa hora responde «sin cupo» hasta el día siguiente; **F4**, si la recuperación de un cierre cae a la hora de una extra y el alumno va, la ficha y su panel la muestran como «Falta» (R5 lo dice bien); **O1**, pregunta para el responsable: con el plan completo, una recuperación de cierre asignada después a la hora de una recuperable no se usa (responde «sin clases restantes»; es el orden de la 018b). Otras bajas: mover una extra cuyas fechas ya superan lo que le queda se rechaza (sí se puede quitar); el entrenador ve las extras con la etiqueta «Recuperación»; «Autorizar otra clase» en su propia clase ya marcada dice que la marque con el escaneo normal; con el alumno inactivo, la ficha ofrece asignar y el diálogo dice que no quedan clases; y el aviso «puede ir a las dos» sale también si le queda una sola clase.
- **Deuda cerrada:** la F1 de la 043b (la lista de asistencias sin pago era lenta sin estadísticas) queda resuelta: de más de 30 s con 1 200 pendientes, a 14 ms.
- **Lo que no trae:** el pase de clases al mes siguiente, la lista «Clases por completar» y el aviso del alumno, que son la 045b (abajo). Las clases extra de un mes futuro tampoco entran.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 045a» y «Probar las clases extra» en la guía local.

**045b · Pase al mes siguiente y avisos** ya está en `main` ([PR #89](https://github.com/brayanAndy1996/piscina/pull/89)). Es la segunda y última entrega de la 045 (D-43, punto 15; criterios 25 a 34 en [`spec.md`](specs/045-clases-extra/spec.md)). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas; una media, F5 (la lista «Clases por completar» era lenta con una academia grande), se corrigió en la misma entrega ([`rondas.md`](specs/045-clases-extra/rondas.md)). La web no pasó por el ataque adversarial. Trae:

- **Pasar clases:** la secretaria también pasa las clases no usadas del mes anterior de un alumno, igual que el administrador. Es el mismo pase de la 018a: no hay otra tabla ni otra ruta.
- **Hasta cuándo valen:** la fecha límite va de hoy al último día del mes en curso. Un pase guardado con otra fecha más lejana la conserva. Una clase pasada que vence sin usarse se pierde y no se vuelve a pasar.
- **Sin mensualidad:** se pueden pasar, agendar y marcar las clases pasadas aunque el alumno no haya pagado el mes en curso. No abren la cuenta ni reemplazan la mensualidad; el horario normal del alumno sigue rechazado sin ella.
- **«Clases por completar»:** en el menú de recepción, con las pestañas «Este mes» (a quién le faltan clases por programar) y «Del mes pasado» (clases no usadas que todavía no se pasaron). Cada fila lleva a la ficha del alumno. La ven el administrador y la secretaria.
- **Pasar desde la ficha:** en la sección «Clases recuperables», el botón «Habilitar» pasa a llamarse **Pasar clases de** y el mes anterior (por ejemplo, «Pasar clases de noviembre»). El diálogo trae todas las clases no usadas y el último día del mes en curso, y avisa que la familia verá el motivo.
- **Aviso del alumno:** en su panel, «Te faltan programar 3 clases de marzo. Pídelas en recepción antes del 31 de marzo.» Con 0 clases por programar, no sale nada. El sistema no envía mensajes: el aviso se ve al entrar.
- **Rutas nuevas:** `GET /api/clases-por-completar` (`AGENDAR_RECUPERACION`) y `GET /api/mi-panel/clases-por-programar` (la sesión del alumno, con alcance propio).
- **Datos de ejemplo:** Ximena Torres Campos (`delfines`, DNI `20000011`), sin cuenta de acceso, sale en las dos listas. La semilla la crea una sola vez, con las matrículas del mes en que se siembra.
- **Sin migraciones, paquetes ni variables nuevas.** Hace falta `npm run db:preparar`, que corre la semilla.
- **Deuda** (en `specs/backlog.md`): el último día del mes, después de la última clase, el aviso sigue diciendo «Pídelas en recepción antes del 31»; y la condición de `horarios_con_clase` está repetida en `backend/src/modulos/recuperables/lectura-extras.ts`.
- **Lo que no trae:** los avisos por WhatsApp o correo (D-08 y D-37), pasar clases antes de que cierre el mes o más de un mes adelante, y cobrar o devolver dinero por clases no usadas.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 045b» y «Probar el pase de clases y los avisos» en la guía local.

**035a · Asistencia de los entrenadores: marcar** ya está en `main` ([PR #90](https://github.com/brayanAndy1996/piscina/pull/90)). Es la primera de las dos entregas de la 035 (D-42, puntos 4 y 5; HU-16 y HU-17; criterios 1 a 22 en [`spec.md`](specs/035-asistencia-entrenadores/spec.md)). Ataque adversarial: tres rondas. La 1 encontró cuatro altas y la 2, una, corregidas en la misma entrega; la 3 no tuvo críticas ni altas ([`rondas.md`](specs/035-asistencia-entrenadores/rondas.md)). Trae:

- **QR propio de cada entrenador:** se genera al crear su cuenta, con el prefijo `AQE1:` y 32 bytes al azar, sin datos de la persona. «Mi QR», en su inicio, lo muestra para imprimir.
- **Escáner:** el mismo escáner de «Asistencia» reconoce el QR del entrenador. Muestra su nombre en grande, la clase, la hora y si llegó puntual o tarde. Con clases seguidas, dice hasta qué hora vale.
- **A mano, reemplazo y anulación:** la secretaria o el administrador registran una llegada o un reemplazo con motivo, y anulan una asistencia con motivo. Todo queda en la auditoría, y no se borra nada.
- **Falta:** si el titular no marca, la falta aparece al terminar la clase, y la tarea `faltas` la registra cada 5 minutos. Si otro la cubrió, queda anotado quién.
- **Cambiar el QR:** recepción lo cambia con motivo, y el anterior deja de servir.
- **Pestaña «Entrenadores»** en «Asistencia», con el día y las clases de cada entrenador.
- **Una migración nueva:** `20261229120000_asistencia_entrenadores`. No convierte datos y no hace falta recrear la base. Hace falta `npm ci` y `npm run db:preparar`.
- **Lo que no trae:** el reporte R6, Excel, PDF y «Mi asistencia» (la 035b). Tampoco hay marca de salida ni sueldos (D-02).
- **Deuda** (en `specs/backlog.md`, con el resto): la principal, R2-5: reactivar una academia suspendida trae las faltas de hoy y de ayer de sus entrenadores. Y dos entrenadores que dictan a la misma hora no pueden cubrirse uno al otro como reemplazo (`ENTRENADOR_OCUPADO`).
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 035a» y «Probar la asistencia de los entrenadores» en la guía local.

**035b · Asistencia de los entrenadores: consultar** ya está en `main` ([PR #91](https://github.com/brayanAndy1996/piscina/pull/91)). Es la segunda y última entrega de la 035 (D-42, puntos 2, 4 y 5; criterios 23 a 31 en [`spec.md`](specs/035-asistencia-entrenadores/spec.md)). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas; una media, R1-1, sobre el periodo de 12 meses de R6, corregida en la misma entrega ([`rondas.md`](specs/035-asistencia-entrenadores/rondas.md)); su estado está en la nota de la 035b en `specs/backlog.md`. Trae:

- **Reporte R6 «Asistencia de entrenadores»** en «Reportes», grupo «Asistencia y operación»: por entrenador, las clases dictadas, los reemplazos, las tardanzas, las faltas, las faltas reemplazadas y las clases particulares; y una fila por cada clase terminada. Con Excel y PDF. Lo ven el administrador y la secretaria.
- **«Mi asistencia»** del entrenador, desde «Mi QR»: sus clases y sus totales de este mes y del anterior. No dice quién lo reemplazó ni trae motivos.
- **Un solo cálculo:** la pantalla «Entrenadores», R6 y «Mi asistencia» salen de la misma lectura y de la misma regla, así que cuadran.
- **Lo que no trae:** sueldos, horas pagadas ni montos (D-02). Tampoco hay marca de salida.
- **Deuda** (en `specs/backlog.md`): R1-2 a R1-4 de `rondas.md`.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 035b» y «Probar el reporte de asistencia de entrenadores y «Mi asistencia»» en la guía local.

**036a · Auditoría avanzada: consultar** ya está en `main` ([PR #92](https://github.com/brayanAndy1996/piscina/pull/92)). Es la primera de las dos entregas de la 036 (D-42, punto 6; criterios 1 a 21 en [`spec.md`](specs/036-auditoria-avanzada/spec.md)). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas; una media, corregida en la misma entrega ([`rondas.md`](specs/036-auditoria-avanzada/rondas.md)). Trae:

- **Pantalla «Auditoría»** (`/panel/auditoria`), solo para el administrador, después de «Usuarios»: quién hizo cada operación importante, cuándo y qué cambió. Tiene filtros por fechas, tipo, quién y alumno; la lista de 50 en 50; y el detalle, con lo de antes y lo de después en palabras.
- **Solo consulta:** el registro de `auditoria`, `auditoria_plataforma` y `cambios_datos_alumno` no se puede cambiar ni borrar, ni siquiera como dueño de las tablas (disparadores). La API no tiene ninguna ruta que escriba.
- **Lo que no se muestra:** contraseñas, DNI (la 036b lo muestra solo en «Ver datos anteriores»), QR, códigos de solicitud, ids internos y datos de salud. Lo que el catálogo no conoce no sale.
- **Una migración nueva:** `20261230120000_auditoria_inalterable`, con los disparadores y los índices de la consulta. No cambia ninguna fila ni convierte datos.
- **Lo que no trae:** el Excel de la auditoría y «Ver datos anteriores» de una edición de alumno (la 036b).
- **Deuda** (en `specs/backlog.md`): F2, F3 y V1 de `rondas.md`.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 036a» y «Probar la auditoría» en la guía local.

**036b · Auditoría avanzada: Excel y datos anteriores** ya está en `main` ([PR #93](https://github.com/brayanAndy1996/piscina/pull/93)). Es la segunda y última entrega de la 036 (D-42, punto 6; D-43, puntos 14 y 16; criterios 22 a 31 en [`spec.md`](specs/036-auditoria-avanzada/spec.md)). Ataque adversarial: una ronda, sobre el servidor, sin críticas ni altas; la revisión la aprobó, sin bloqueantes ni importantes ([`rondas.md`](specs/036-auditoria-avanzada/rondas.md)). Trae:

- **«Descargar Excel»** en la pantalla «Auditoría»: baja la lista con los filtros puestos, en una hoja de diez columnas. Hasta 5 000 operaciones; más, sale el aviso y no el archivo. Queda anotado quién lo descargó.
- **«Ver datos anteriores»** en el detalle de «Editó los datos de un alumno»: el valor de antes y el de después de los datos personales, del contacto de emergencia y del apoderado, incluido el DNI. Los datos de salud no se muestran: solo dice que cambiaron. Queda anotado quién los vio.
- **Una migración nueva:** `20261231120000_datos_anteriores_visibles`. Agrega dos columnas calculadas sin los datos de salud y un CHECK con los 21 campos de la edición; no cambia ninguna fila.
- **Lo que no trae:** el PDF, que D-42 no pide.
- **Deuda** (en `specs/backlog.md`): B1 a B3 de `rondas.md`.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 036b» y «Probar el Excel y los datos anteriores de la auditoría» en la guía local.

**046 · Lote de ajustes: marca Mybra Tech, contacto, enlaces, datos de pago y logo por defecto** está construido y unido a `main` ([#94](https://github.com/brayanAndy1996/piscina/pull/94)). Es el lote de ajustes del 29/12/2026 (D-44, puntos 1, 3, 5, 8 y 11; D-45; criterios 1.1 a 5.4 en [`ajustes.md`](specs/046-ajustes-marca-y-pagos/ajustes.md)). El cambio 5 se revisó aparte y la integración continua del PR pasó entera. Trae:

- **Marca «Mybra Tech»:** la pestaña, los encabezados, la página de inicio, el ingreso, el Superadmin, el seguimiento, los Excel y el actor de la auditoría que ve el Superadmin dicen «Mybra Tech». Los nombres internos no cambian (`@aquagestion/*`, las claves `aquagestion:*`, la base de datos, las carpetas y el prefijo del QR), y «mybratech» queda reservado como nombre corto, igual que «aquagestion».
- **«Contáctanos:»** en lugar de «Teléfono:» en las pantallas y en el ticket. Los campos de los formularios siguen diciendo «Teléfono».
- **Enlaces de la academia:** cada fila de la lista de academias tiene **Enlaces**, y al crear una academia se abre sola la ventana con el enlace de ingreso y el de inscripción. Cada uno tiene **Copiar** y **Enviar por WhatsApp**, que abre el mensaje sin número de destino. Los mensajes no traen ningún DNI.
- **Datos de pago más grandes:** en «Tu solicitud quedó registrada» y en el seguimiento, las etiquetas a 18 px y los valores a 20 px; el número de Yape, la cuenta y el CCI, a 24 px, cada uno con **Copiar**.
- **Logo por defecto:** sin logo, el cuadro del encabezado, del ingreso, del panel y del carnet en pantalla muestra el símbolo de Mybra Tech, en lugar de la ola. El Superadmin, la página de inicio y el ícono de la pestaña lo llevan siempre. Con logo, «Mybra Tech» va bajo el nombre de la academia (también en el ingreso) y al pie de la página. El carnet no dice Mybra Tech y el ticket no cambia.
- **Sin migraciones, paquetes ni variables nuevas.**
- **Lo que no trae:** el PDF del carnet no cambia; lo cambia la 047 (criterio 5.4).
- **Cómo probarlo en tu PC:** sigue «Enlaces de la academia» y «Probar el logo de la academia» en la guía local.

**047 · Carnets: entrenador, carnet impreso y descarga de todos** está construida. La **047a** está unida a `main` (PR #95) y la **047b** también ([#97](https://github.com/brayanAndy1996/piscina/pull/97)). Cada entrega pasó la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Sale de D-44 y D-45 (criterios 1 a 43 en [`spec.md`](specs/047-carnets/spec.md)). Trae:

- **Carnet del entrenador:** su foto y su carnet con el QR, en **Mi carnet** (desde su inicio, con **Ver mi carnet**). Recepción lo ve en la lista **Carnets de entrenadores**, y el entrenador cambia su propia foto sin aprobación.
- **Carnet impreso:** una tarjeta vertical de 54 × 86 mm, con su frente y, si la academia tiene logo, su dorso. Sin logo, sale solo el frente. Ya no lleva «Datos al».
- **Descargar carnets (047b):** el administrador y la secretaria bajan en un PDF los carnets de todos los alumnos activos del mes y de los entrenadores con carnet, por partes de 180 y con hojas a doble cara. El archivo se arma en memoria, con una cola de una descarga a la vez, y la auditoría «Descargó los carnets» se escribe antes de entregarlo (quién, cuándo y qué parte; sin nombres ni DNI).
- **Una migración** (en la 047a): `20261231130000_fotos_entrenadores`, que crea la tabla de la foto de cada entrenador y no cambia ninguna fila. La 047b no tiene migraciones ni paquetes nuevos.
- **Lo que no trae:** elegir qué carnets descargar (la lista y sus filtros no cambian el archivo), las impresoras de tarjetas de PVC, y los carnets de la secretaria, del administrador y de un entrenador desactivado.
- **Deuda** (en `specs/backlog.md`): la de las rondas 1 de la 047a y de la 047b.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 047a», «Probar el carnet del entrenador y el carnet impreso» y «Probar la descarga de todos los carnets» en la guía local.

**048a · Colores por academia** está construida y unida a `main` ([#96](https://github.com/brayanAndy1996/piscina/pull/96); la 048 quedó completa con la 048b). Pasó la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Es la primera de las dos entregas de la 048 (D-44, puntos 6 y 7; D-45, puntos 2 y 13; D-46, punto 3; criterios 1 a 20 en [`spec.md`](specs/048-apariencia-academia/spec.md)). Trae:

- **Colores de cada academia:** el Superadmin elige, con el botón **Apariencia** de la lista de academias (solo en las activas), el color de los botones y el de los encabezados. Cada uno se escribe con el selector del navegador o con su código; vacío es «Por defecto». Hay vista previa, **Usar un tono más oscuro** y **Restablecer**, y **Guardar colores** guarda los dos a la vez.
- **Solo colores que se leen:** el de los botones tiene que leerse con blanco y sobre el fondo de la página; el de los encabezados, con blanco. Si no se lee, la API responde 400 con el campo, y la pantalla dice «Con este color el texto no se lee. Elige uno más oscuro.».
- **Dónde se ven:** en el panel y en las páginas públicas de la academia, los botones principales y su sombra, los enlaces, la opción activa del menú, las casillas, el anillo de foco y los diálogos, y la franja de 8 px de arriba con el color de los encabezados. El encabezado del carnet del alumno, el de «Carnet digital» de su inicio y el del entrenador usan el color de los encabezados, en pantalla y en el PDF.
- **La marca del menú cambió en todas las academias:** la de la opción activa pasa del aqua más claro a aqua profundo (`#0b7a7e`, el color de los botones), también en las que no eligieron nada.
- **Auditoría:** cada cambio queda como «Cambió los colores de la academia», con los colores antes y después.
- **Una migración nueva:** `20261231140000_apariencias_academia`, que crea la tabla `apariencias_academia`. No cambia ninguna fila.
- **Sin paquetes ni variables nuevas.**
- **Lo que no trae:** las imágenes de fondo (la 048b, criterios 21 a 40), y los colores en el PDF del cierre de caja, los reportes, los Excel, los correos y el ticket (D-45.2).
- **Deuda** (en `specs/backlog.md`): F1 y F2 de `rondas.md`.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 048a» y «Probar los colores de cada academia» en la guía local.

**048b · Imágenes de fondo por academia** está construida y unida a `main` ([#98](https://github.com/brayanAndy1996/piscina/pull/98)). Pasó la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Es la segunda entrega de la 048 (D-44, punto 7; criterios 21 a 40 en [`spec.md`](specs/048-apariencia-academia/spec.md)). Trae:

- **Dos imágenes por academia:** en el diálogo **Apariencia** de la lista de academias, el Superadmin sube una imagen para **escritorio** (horizontal) y otra para **celular** (vertical). Son JPG o PNG de hasta 5 MB; la API las guarda como JPEG de 1920 píxeles como mucho, sin metadatos y con lo transparente en blanco. Cada una se quita con confirmación, y si solo hay una, se usa en los dos casos.
- **Dónde se ven:** detrás de las páginas públicas de la academia (ingreso, inscripción y seguimiento de la solicitud), con un velo que deja leer el texto y un panel opaco sobre la imagen. La web elige la de escritorio o la de celular según la forma de la pantalla. No aparecen en el panel ni en las pantallas del Superadmin, salvo la vista previa.
- **Entrega sin sesión:** `GET` y `HEAD /api/a/{nombreCorto}/fondo/escritorio` y `…/fondo/celular`, con `ETag` por versión y un límite de 120 por minuto por conexión. Una academia sin imagen de esa forma responde 404, y la web deja el fondo liso.
- **Suspender mientras se sube:** la suspensión espera a que termine la escritura en curso, y una subida que llega después responde 403 y borra su archivo.
- **Auditoría:** «Cambió la imagen de fondo» y «Quitó la imagen de fondo», con la forma. Nunca aparecen la imagen ni su archivo.
- **Una migración nueva:** `20261231150000_fondos_academia`, que crea la tabla `fondos_academia`. No cambia ninguna fila.
- **Sin paquetes ni variables nuevas.**
- **Lo que no trae:** las imágenes en el panel, en el PDF del cierre de caja, los reportes, los Excel, los correos y el ticket (D-45.2).
- **Deuda** (en `specs/backlog.md`): R1-1 y R1-2 de `rondas.md`, y F1 de la 048a.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 048b» y «Probar las imágenes de fondo de cada academia» en la guía local.

**049 · Límite de alumnos por academia** está construido y pendiente de unir, desde la rama `claude/awesome-brahmagupta-502d7b` (la 049 se marca ✅ al unirla). Pasó la ronda 1 del ataque adversarial, sin fallas críticas ni altas. Sale de D-44, punto 10, y de D-45, puntos 5 a 9 (criterios 1 a 25 en [`spec.md`](specs/049-limite-alumnos/spec.md)). Trae:

- **Un límite por academia:** solo el Superadmin lo pone, con el botón **Límite de alumnos** de la lista de academias: un número de 1 a 100 000, o vacío para no tener límite. Si lo baja por debajo de los alumnos activos, se guarda y no saca a nadie: solo no entran personas nuevas.
- **Qué cuenta:** los alumnos activos, con una mensualidad pagada del mes en curso o del siguiente. Para el límite, además cuentan las inscripciones en curso (reservas vigentes y comprobantes en verificación) y los meses pagados posteriores al siguiente.
- **Academia llena:** el formulario público y el envío desde recepción responden 409 `INSCRIPCIONES_CERRADAS`, sin cifras. El formulario dice que no se reciben inscripciones nuevas y muestra el teléfono de la academia. Nada de lo que ya está en marcha se bloquea: cobrar, subir el comprobante, aprobar o rechazar un pago, reintentar un pago rechazado y renovar a un alumno.
- **Consumo para la academia:** el administrador y la secretaria ven «120 de 150 alumnos activos» en el inicio y en la lista de alumnos, con un aviso al 90 % («cerca del límite») o cuando la academia está completa. Es `GET /api/limite-alumnos`.
- **Envíos a la vez:** los envíos de una academia con límite se deciden de uno en uno, con un bloqueo consultivo `limite-alumnos:` por academia. Dos envíos por el último lugar no pasan los dos, y los de otra academia no se esperan.
- **Auditoría:** «Cambió el límite de alumnos», con el límite anterior y el nuevo, en la auditoría de la academia.
- **Una migración nueva:** `20261231160000_limite_alumnos`, que crea la tabla `limites_alumnos`. Sin datos: ninguna academia tiene límite al migrar.
- **Sin paquetes ni variables nuevas.**
- **Lo que no trae:** avisos por correo o WhatsApp, lista de espera, cobrar o pedir la ampliación desde el sistema, y límites para entrenadores, usuarios, archivos o clases particulares.
- **Deuda** (en `specs/backlog.md`): F1, F2 y F3 de `rondas.md`.
- **Cómo probarla en tu PC:** sigue «Después de traer la historia 049» y «Probar el límite de alumnos de cada academia» en la guía local.

## Cómo levantarlo en Windows

La guía paso a paso, escrita para quien no es experto, está en
[`docs/guia-local-windows.md`](docs/guia-local-windows.md).

Requisitos: Git para Windows, Node.js 22 (22.22.3 o más reciente de la rama 22) y Docker Desktop. En PowerShell, dentro
de la carpeta del proyecto:

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

`Copy-Item` y `npm run db:preparar` solo hacen falta la primera vez. Luego abre http://localhost:5173: debe aparecer
**Sistema en línea**.

Si ya tenías el proyecto antes de la historia 001, no vuelvas a copiar `.env.example`: ejecuta `npm ci` y
`npm run env:completar` (agrega las variables nuevas a tu `.env`), y después `npm run db:preparar`. Los pasos completos
están en la guía, en "Después de traer la historia 001".

Si ya tenías la historia 001 y traes la 002, ejecuta `npm ci` y `npm run db:preparar` (aplica las migraciones nuevas y
agrega los usuarios de ejemplo). Los pasos están en la guía, en "Después de traer la historia 002".

Si ya tenías la historia 002 y traes la 003, ejecuta `npm ci` y `npm run db:preparar`: la 003 no tiene migraciones, y la
semilla agrega el teléfono de ejemplo de `delfines`. Los pasos están en la guía, en "Después de traer la historia 003".

Si ya tenías la historia 003 y traes la 004, ejecuta `npm ci` y `npm run db:preparar`: la 004 agrega las tablas de planes y
clases (con sus migraciones), y la semilla suma a `delfines` un segundo entrenador, dos planes y cinco clases de ejemplo.
Los pasos están en la guía, en "Después de traer la historia 004".

Si ya tenías la historia 004 y traes la 005a, ejecuta `npm ci` y `npm run db:preparar`: la 005a agrega las tablas de la inscripción, con sus dos migraciones, y la semilla suma las clases y los clientes de ejemplo. Si `npm run db:preparar` se detiene en «Migrando la base de desarrollo» con el código 23514, tu base es de una versión anterior de esta rama y hay que empezar de cero. Los pasos están en la guía, en "Después de traer la historia 005a".

Si ya tenías la historia 005a y traes la 005b, ejecuta `npm ci`: la 005b agrega `sharp`, que recodifica las fotos, y no tiene
migraciones. Los pasos están en la guía, en "Después de traer la historia 005b".

Si ya tenías la historia 005b y traes la 006a, ejecuta `npm run db:preparar`: la 006a agrega las tablas de la caja, con su
migración, y la semilla suma la caja cerrada de ejemplo de `delfines`. No hay paquetes ni variables nuevas, así que `npm ci`
no hace falta. Los pasos están en la guía, en "Después de traer la historia 006a".

Si ya tenías la historia 006a y traes la 006b, ejecuta `npm ci`: la 006b agrega `pdfkit`, que arma el PDF del cierre. No tiene
migraciones ni variables nuevas, y la semilla no cambia. Los pasos están en la guía, en "Después de traer la historia 006b".

Si ya tenías la historia 006b y traes la 007a, ejecuta `npm run db:preparar`: la 007a agrega la tabla de pagos con sus tres migraciones, y la semilla suma un ajuste de monto de ejemplo en `delfines`. No hay paquetes ni variables nuevas, así que `npm ci` no hace falta. Los pasos están en la guía, en "Después de traer la historia 007a".

Si ya tenías la historia 007a y traes la 007b, ejecuta `npm run db:preparar`: la 007b no tiene migraciones, paquetes ni variables nuevos, y la semilla agrega a `delfines` un Yape pendiente de verificación de ejemplo, sus datos de pago y su comprobante de ejemplo, que se guarda en `ALMACEN_DIRECTORIO`. `npm ci` no hace falta. Los pasos están en la guía, en "Después de traer la historia 007b".

Si ya tenías la historia 007b y traes la 008a, ejecuta `npm ci` y `npm run db:preparar`: la 008a agrega a `alumnos` las columnas del token del QR, con su migración (que da un QR a los alumnos que ya existían), y la dependencia `qrcode`, que `npm ci` instala. La semilla no cambia. Los pasos están en la guía, en "Después de traer la historia 008a".

Si ya tenías la historia 008a y traes la 008b, `git pull` y `npm run dev` bastan: la 008b no tiene migraciones, paquetes ni variables nuevos, y la semilla no cambia. Los pasos están en la guía, en "Después de traer la historia 008b".

## Comandos principales

| Comando                                                                 | Qué hace                                                                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                           | Enciende la API (puerto 3000), la web (puerto 5173) y la compilación de los contratos.                            |
| `npm run build`                                                         | Compila contratos, API y web, en ese orden.                                                                       |
| `npm test`                                                              | Todas las pruebas, incluidas las de integración con PostgreSQL.                                                   |
| `npm run test:unit`                                                     | Las pruebas que no necesitan base de datos.                                                                       |
| `npm run e2e`                                                           | Pruebas E2E con Chromium (la primera vez, `npx playwright install chromium`).                                     |
| `npm run capturas -w @aquagestion/e2e -- antes`                         | Capturas de las pantallas del panel, con `antes` o `despues`. Quedan en `e2e/capturas/salida/`, sin versionar.   |
| `npm run lint`, `npm run typecheck`, `npm run format:check`            | ESLint, tipos de TypeScript y formato con Prettier.                                                               |
| `npm run db:preparar`                                                   | Crea el rol `aquagestion_app` y las bases de desarrollo y de pruebas que falten, aplica las migraciones y la semilla. |
| `npm run db:crear`                                                      | Crea solo el rol `aquagestion_app` y las bases que falten (lo usa `db:preparar`).                                 |
| `npm run db:migrar`, `npm run db:migrar:pruebas`                        | Aplica las migraciones pendientes a la base de desarrollo o a la de pruebas.                                      |
| `npm run db:migracion`                                                  | Crea una migración nueva a partir de un cambio en el esquema de Prisma.                                           |
| `npm run db:semilla`                                                    | Crea las academias de ejemplo, el superadmin de desarrollo, los usuarios de ejemplo, el teléfono de ejemplo de `delfines`, sus planes, clases y clientes con solicitud (con un ajuste de monto de ejemplo y una renovación con rebaja de ejemplo), su caja cerrada de ejemplo y su ajuste de caja, un Yape pendiente de verificación y los datos de pago de ejemplo, si no existen.              |
| `npm run env:completar`                                                 | Agrega a `.env` las variables de `.env.example` que falten, sin cambiar las que ya tienes.                        |
| `npm run plataforma:superadmin`                                         | Crea el superadmin de la plataforma o le restablece la clave, con `SUPERADMIN_CORREO`, `SUPERADMIN_NOMBRE` y `SUPERADMIN_CLAVE`. |
| `npm run verificar:pruebas-protegidas`, `npm run verificar:sin-secretos` | Verificaciones del método y de seguridad del repositorio.                                                         |
| `npm run carga:instalar-k6`, `npm run carga:preparar`, `npm run carga:correr`, `npm run carga:informe`, `npm run carga:dimensionar` | Pruebas de carga (026): instalan k6, preparan la base de carga (nunca la real), corren un escenario, escriben su informe y calculan el dimensionamiento del servidor. Guía en [`docs/guia-carga.md`](docs/guia-carga.md). |

## Cómo funciona

- **Un solo dominio:** la web está en `/` y la API en `/api` (D-25). En desarrollo, Vite reenvía `/api` a la API.
- **Configuración en `.env`:** es una copia de `.env.example`, con valores de desarrollo inventados. No se sube al
  repositorio (D-21).
- **Dos conexiones a la base:** la API se conecta con `DATABASE_URL_APP`, que es el rol `aquagestion_app` y está sujeto
  a la seguridad por academia. Las migraciones, la semilla y los comandos usan `DATABASE_URL`, que es el dueño de las
  tablas.
- **Sesión y datos personales:** la sesión de las academias va en la cookie `aq_sesion`, y la API vuelve a leer en cada
  petición, desde la base, el rol, el estado y el cambio de contraseña pendiente. El DNI se busca con `POST` y nunca va en
  la dirección ni en el registro técnico (002).
- **Mismo sistema en dos lugares:** en la nube, las sesiones de Claude usan un PostgreSQL del contenedor, y un hook
  prepara el entorno al empezar. En la PC del responsable, PostgreSQL corre en Docker (D-18, D-26).
- **Cómo se trabaja:** cada historia tiene su carpeta `specs/NNN-nombre/` (especificación, plan y tareas) y entra al
  proyecto por pull request. Las pruebas protegidas (`// spec: NNN-nombre (pruebas protegidas)`) solo cambian en sus
  propios commits, y la CI lo verifica en cada pull request. Detalles en [`docs/metodologia.md`](docs/metodologia.md).
- **Cupo por hora y choques de clases:** el cupo de cada hora se bloquea con `bloquearHorasParaCupo` (desde la 038b; antes, el de cada clase con `bloquearClasesParaCupo`) antes de contar u escribir, y
  los choques de clases (el mismo entrenador o el mismo nivel en un bloque) los decide la base con índices únicos. Un lote de varios días (024) se escribe en una sola transacción: si un día choca, no queda ninguna clase creada. Las reglas
  para las historias siguientes están en `docs/arquitectura.md`.
- **Días de cierre (017a):** mientras un cierre está vigente, ninguna asistencia ni falta cae en esa clase. La API toma un bloqueo consultivo por academia (`cierres:{academia}`) antes de marcar, registrar faltas o programar una clase particular, y la base rechaza una asistencia o una falta dentro de un cierre vigente. Las reglas están en `docs/arquitectura.md`.
- **Recuperaciones de los días de cierre (017b):** una recuperación es la sesión de reemplazo de una clase afectada por un cierre. No entra en la regla de una asistencia por hora (D-33), así que cada sesión descuenta su clase. Dos sesiones que empiezan a la misma hora cuentan como una (P-1), y la clase normal solo gana si su ocurrencia está incluida en la mensualidad. Las reglas están en `docs/arquitectura.md`.
- **Clases recuperables (018a):** el administrador y, desde la 045b, la secretaria pasan las clases no usadas del mes anterior de un alumno, con cuántas, hasta cuándo (como mucho, el último día del mes en curso) y por qué. La base impide habilitar más de lo no usado, y una habilitación no se edita: se anula y se hace otra. Las reglas están en `docs/arquitectura.md`.
- **Agenda de recuperación (018b):** recepción agenda una clase recuperable en otra clase del mismo nivel con cupo, y el cupo de la hora cuenta ese día (hasta la 038b, el aforo de la clase). Un cierre cancela las agendadas de su franja. Las reglas están en `docs/arquitectura.md`.
- **Pagos a entrenadores (019):** el administrador registra cada pago en efectivo a un entrenador: desde caja, con su egreso en la caja abierta de quien lo registra, o externo, sin tocar la caja. El entrenador ve sus pagos en solo lectura. El pago y su egreso se guardan en la misma transacción, y la base rechaza un egreso de pago sin su pago. Las reglas están en `docs/arquitectura.md`.
- **Asistencia en otro horario (020):** recepción puede dejar entrar a un alumno a una clase que está en curso y no es la suya, si esa clase tiene un lugar libre ese día. Es su asistencia del día: descuenta una clase del plan, se ve como «Autorizada fuera de horario» y queda en la auditoría con el motivo. Las reglas están en `docs/arquitectura.md`.
- **Lista de alumnos y asistencia de hoy (025):** la lista y la vista por clase leen en una sola transacción de la academia, en `REPEATABLE READ`, sin escribir ni auditar. El conteo de cada clase y su vista por clase salen de la misma regla de quién ocupa cupo (`matriculas/ocupacion.ts`), así que coinciden. La asistencia de hoy del entrenador es solo de lectura y solo de sus clases. Las reglas están en `docs/arquitectura.md`.
- **Dinero y caja:** los montos son `Decimal` en la base y en el código, y viajan como texto (`"120.00"`). Las
  transacciones de la caja toman primero al usuario que pide, y la caja al final. Las de los cobros (007a) toman antes las
  filas del alumno, la solicitud, la matrícula, los pagos y las clases. Así ningún cobro entra en una caja que se está cerrando. Las reglas están en
  `docs/arquitectura.md`.
- **Pagos y caja:** un pago confirmado tiene siempre su movimiento de caja, y la base no guarda uno sin el otro. La aprobación de un comprobante (007b) toma antes el alumno, la solicitud, la matrícula y el pago, y la caja al final. Los movimientos de caja no se cambian ni se borran, tampoco el dueño de las tablas, salvo con una migración que desactiva su trigger a propósito. Las reglas están en `docs/arquitectura.md`.
- **Archivos:** las fotos, el logo de la academia y los comprobantes de pago se guardan con `AlmacenArchivos`, en la carpeta de `ALMACEN_DIRECTORIO`, fuera de lo que sirve la web.
  Cada historia que guarda archivos los guarda antes de confirmar la transacción, y borra lo que reemplaza después de confirmar
  (reglas en `docs/arquitectura.md`). Los PDF del cierre de caja (006b) y del carnet (008a) no se guardan: se arman al descargarlos.
- **Varias academias:** cada tabla de negocio lleva `academia_id`, y PostgreSQL filtra por academia con seguridad a nivel
  de fila (D-23). Eso ya está en la 001. Las reglas de fechas, transacciones y errores que siguen las historias nuevas
  están en [`docs/arquitectura.md`](docs/arquitectura.md).
- **Diseño y pantallas (021):** los tokens y la guía de estilo están en `frontend/src/estilos.css`, y los componentes propios en `frontend/src/componentes/`. Cada pantalla se migra con los pasos de «Cómo se migra una pantalla» en [`docs/arquitectura.md`](docs/arquitectura.md).
- **IP del cliente y límites (027):** con `PROXIES_DE_CONFIANZA` vacía (el valor de la PC), la API cuenta con la dirección de la conexión. Con un proxy de la lista, cuenta con la IP real del visitante, que sale de `X-Forwarded-For`. El ingreso a una academia tiene dos límites por conexión (60 peticiones y 10 fallos por minuto), y los contadores viven en la memoria de cada instancia. Las reglas están en [`docs/arquitectura.md`](docs/arquitectura.md) y la guía del servidor, en [`docs/guia-despliegue-proxy.md`](docs/guia-despliegue-proxy.md).
- **Precio y cobro (039a):** `totalDelCobro` (`backend/src/modulos/matriculas/dominio/cobro.ts`) es el único cálculo del total, con `Decimal`: el precio del plan por el mes, redondeado hacia arriba al sol entero una sola vez, o el monto ajustado. Después de crear el cobro, el total sale de lo guardado en él (desde la 039b; en la 039a, en la matrícula). No hay códigos de descuento: el monto se cambia a mano, con motivo, y queda en la auditoría. Las reglas están en `docs/arquitectura.md`.
- **Cuenta y falta de pago (043a):** el estado de la cuenta del alumno sale de una sola función pura, `estadoDeLaCuenta` (`backend/src/modulos/cuentas/dominio/cuenta.ts`), que se calcula en cada petición con el reloj de Lima. La sesión de un alumno la lee con una segunda consulta, y el middleware de las rutas de academia responde 403 `CUENTA_BLOQUEADA_POR_PAGO` a una cuenta bloqueada, salvo las rutas de una lista exacta. Solo se guarda una fila en `bloqueos_cuenta` cuando alguien bloqueado paga, y solo recepción la reactiva. Las reglas están en `docs/arquitectura.md`.
- **Asistencia sin pago (043b):** el permiso lo da recepción, con un tope de clases. El escáner lo usa solo si el mes no está pagado y la hora tiene lugar; la asistencia queda pendiente de avisar y se descuenta del plan cuando el alumno paga ese mes, en la misma transacción del pago. Las reglas están en `docs/arquitectura.md`.
- **Reporte de inscripciones en línea (044):** el administrador lo descarga en Excel, en partes de hasta 200 inscripciones. El archivo se arma en memoria, con las imágenes reducidas y fuera de la transacción de la lectura, y cada descarga queda en la auditoría. Las reglas están en `docs/arquitectura.md`.
- **Clases extra y una asistencia por hora (045a):** recepción asigna, cambia y quita clases extra del mes a un alumno, varias a la vez y todo o nada. Cada asistencia descuenta una clase; al usar la última del plan, las extras que sobran se quitan solas y liberan su lugar. Las reglas están en `docs/arquitectura.md`.
- **Pase de clases y avisos (045b):** la secretaria y el administrador pasan las clases no usadas del mes anterior de un alumno hasta el último día del mes en curso. La lista «Clases por completar» muestra a quién le faltan clases por programar y quién tiene clases sin pasar, y el panel del alumno avisa cuántas le faltan programar. El sistema no envía mensajes. Las reglas están en `docs/arquitectura.md`.
- **Asistencia de los entrenadores (035a):** el QR de cada entrenador lo lee el escáner de recepción, pero va a su propia ruta, y el de los alumnos no cambia. La falta la registra la tarea `faltas`, después de la de los alumnos. Un cambio de clase o de entrenador guarda antes lo pendiente, y `clases.actualizado_en` dice desde cuándo vale ese cambio. Las reglas están en `docs/arquitectura.md`.
- **Consultar la asistencia de los entrenadores (035b):** el reporte R6 y «Mi asistencia» leen lo registrado con una sola función (`leerRegistrosDeEntrenadores`), y la pantalla «Entrenadores» usa la misma regla para decidir si un titular está cubierto. Solo cuentan las clases ya terminadas. Las reglas están en `docs/arquitectura.md`.
- **Auditoría (036a):** la consulta lee `auditoria` por academia, con índices y tramos, y no escribe nada. Lo que se muestra sale de un catálogo cerrado de operaciones (`backend/src/modulos/consulta-auditoria/dominio/catalogo.ts`): lo que no está ahí no se ve. Las reglas están en `docs/arquitectura.md`.
- **Auditoría: Excel y datos anteriores (036b):** el Excel usa la misma descripción que la lista y el detalle, y «Ver datos anteriores» recorre los 21 campos de la edición. La base entrega solo las columnas sin datos de salud (`valores_antes_visibles` y `valores_despues_visibles`). Cada descarga y cada consulta de datos anteriores queda anotada antes de entregar nada. Las reglas están en `docs/arquitectura.md`.

- **Descarga de todos los carnets (047b):** el archivo se arma en memoria y en partes de 180 carnets, con una cola propia (`ColaDeCarnets`: una descarga en curso, cuatro en espera, una por persona y dos por academia). Antes de armarlo se vuelve a comprobar la sesión, y la auditoría se escribe antes de entregarlo. Las reglas están en `docs/arquitectura.md`.

- **Colores por academia (048a):** los colores que elige el Superadmin viajan en la página pública y en las respuestas de la sesión solo si hay algo elegido. La web los pone como variables en la raíz del documento (`frontend/src/lib/apariencia.ts`), y la API y la web comparten la regla de contraste (`packages/contratos/src/apariencia.ts`); la base solo valida el formato. Las reglas están en `docs/arquitectura.md`.

- **Imágenes de fondo por academia (048b):** la API guarda hasta dos JPEG por academia (`fondos_academia`, uno por forma) y los sirve sin sesión en `/api/a/{nombreCorto}/fondo/{forma}`. La web los pone detrás de las páginas públicas (`frontend/src/componentes/FondoDeAcademia.tsx`), sobre un panel opaco. La suspensión y las subidas se coordinan con un bloqueo consultivo (`backend/src/modulos/academias/bloqueo-de-estado.ts`). Las reglas están en `docs/arquitectura.md`.

- **Límite de alumnos (049):** el envío toma el bloqueo consultivo `limite-alumnos:` de la academia, solo si tiene límite y después del bloqueo del DNI. El conteo y la regla de «llena» están en `backend/src/modulos/limite-alumnos/` (`conteo.ts` y `bloqueo.ts`). El cobro, la aprobación y la renovación no lo toman, y `pagos/` y `mensualidades/` no cambian. Las reglas están en `docs/arquitectura.md`.

## Estructura

```
piscina/
├── backend/              API en NestJS; backend/prisma/ tiene el esquema y las migraciones
├── frontend/             Web en React, con Vite y Tailwind CSS
├── packages/contratos/   Esquemas zod y tipos que comparten la API y la web
├── e2e/                  Pruebas E2E con Playwright
├── scripts/              Scripts en Node: bases de datos y verificaciones
├── eslint/               Reglas de ESLint del proyecto (uso de RELOJ, acceso a la base y SQL)
├── specs/                Una carpeta por historia, backlog.md y _plantillas/
├── docs/                 Requerimientos, decisiones, metodología, arquitectura y guía de Windows
├── .claude/              Roles de la metodología y hook de sesión para la nube
├── .github/              CI (workflows/ci.yml) y plantilla de pull request
├── .husky/               Hooks de git: pre-commit y commit-msg
├── docker-compose.yml    PostgreSQL 16 para la PC
└── .env.example          Variables de configuración: copiar a .env
```

La arquitectura objetivo (módulos, aislamiento entre academias, archivos y correo) está en
[`docs/arquitectura.md`](docs/arquitectura.md).

## Documentación

- [`docs/Documentacion_Sistema_Academia_Natacion.pdf`](docs/Documentacion_Sistema_Academia_Natacion.pdf): documento de requerimientos v1.4 (fuente de verdad).
- [`docs/requerimientos.md`](docs/requerimientos.md): el mismo contenido en texto, para buscar y consultar rápido.
- [`docs/decisiones.md`](docs/decisiones.md): decisiones tomadas con el cliente y cambios de requerimientos posteriores
  al v1.4. **Cuando contradicen al documento, mandan las decisiones.**
- [`docs/guia-de-uso/index.html`](docs/guia-de-uso/index.html): guía de uso para quienes usan el sistema (administrador,
  secretaria, entrenador, alumno y apoderado), separada por módulos y con las pantallas dibujadas. Se abre con doble clic
  en un navegador, sin servidor ni internet. Se actualiza cuando entra una historia nueva.
- [`docs/guia-local-windows.md`](docs/guia-local-windows.md): cómo levantar el sistema en Windows, paso a paso, cómo
  entrar a la plataforma, y cómo probar la inscripción pública, la foto, el panel de solicitudes, los planes, las clases, la caja del día, el historial de caja con su PDF, y el cobro en efectivo con su ticket y su ajuste de monto, el pago por Yape o transferencia, el carnet con su QR, la foto desde el panel y con la cámara, y la asistencia con la lectora, la cámara o la búsqueda, la consulta del mes de un alumno y el registro posterior.
- [`docs/guia-carga.md`](docs/guia-carga.md): cómo medir la carga del servidor para unos 2 000 alumnos en 3 a 5 academias:
  instalar k6, preparar la base de carga (nunca la real), correr los escenarios, leer el informe y reportar un hallazgo.
  Está pensada primero para Windows.
- [`docs/guia-despliegue-proxy.md`](docs/guia-despliegue-proxy.md): qué poner en `PROXIES_DE_CONFIANZA` y cómo debe quedar el proxy (Nginx, Caddy o Cloudflare) para publicar la API.

## Forma de trabajo

El proyecto se desarrolla con especificación primero (SDD), pruebas primero en la ruta crítica (TDD), pruebas
adversariales y roles separados. Ver [`docs/metodologia.md`](docs/metodologia.md).

- [`CLAUDE.md`](CLAUDE.md): instrucciones del orquestador, ruta crítica, arquitectura y convenciones.
- [`.claude/agents/`](.claude/agents): los roles (especificador, adversarial, backend, frontend, test-writer,
  revisor, tester y documentador).
- [`docs/arquitectura.md`](docs/arquitectura.md): arquitectura, aislamiento entre academias, fechas y horas de Lima, y
  reglas para las historias siguientes.
- [`specs/backlog.md`](specs/backlog.md): la lista ordenada de historias.
- [`specs/`](specs): una carpeta por historia (`spec.md`, `plan.md`, `tasks.md`), a partir de
  `specs/_plantillas/`.

## Stack (ver D-01 y D-10 en `docs/decisiones.md`)

| Capa | Opción |
|---|---|
| Backend | Node.js 22 + TypeScript con NestJS y Prisma |
| Frontend | React + Vite + Tailwind CSS (responsive; la PWA es de la Fase 4) |
| Base de datos | PostgreSQL 16 |
| Archivos | Disco local en desarrollo (`ALMACEN_DIRECTORIO`), detrás de una interfaz `AlmacenArchivos` (desde la 005b); el proveedor se decide con el hosting (D-21) |
| QR, PDF y Excel | `qrcode`, `pdfkit`, `exceljs`; lectura del QR con `html5-qrcode` |
| Tareas | Tareas programadas en el backend (registro de faltas y cierre de mes) |

Las librerías de negocio se agregan con la historia que las usa.

## Fases (ajustadas según `docs/decisiones.md`)

El producto mínimo viable (MVP) incluye las Fases 1 y 2 (D-13).

1. **Operación básica:** usuarios y roles, planes, clases y cupo por hora (desde la 038b; antes, aforo por clase), inscripción con seguimiento de la solicitud, pagos con
   verificación, carnet QR, asistencia (puntual, tarde, falta), caja, mensualidades, precio fijo del mes y panel del
   apoderado con su asistencia.
2. **Gestión académica:** panel del entrenador, rendimiento y nivel por estilo en el panel del apoderado,
   multimedia, clases particulares, ajustes de monto a mano (en lugar de los códigos de descuento, desde la 039a), recuperaciones, días de cierre, pagos a entrenadores y asistencia
   fuera de horario.
3. **Inteligencia del negocio:** reportes exportables, dashboard, asistencia de profesores y auditoría avanzada.
4. **Extras:** PWA, QR dinámico y certificados.
5. **Facturación electrónica SUNAT** (último módulo).

Los "Puntos por aclarar" de la revisión del documento v1.4 y los cambios posteriores quedaron resueltos en
`docs/decisiones.md`, que manda sobre el documento.
