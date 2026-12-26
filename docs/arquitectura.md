# Arquitectura de AquaGestión

Resumen técnico de las decisiones D-23 a D-30 de [`decisiones.md`](decisiones.md). Si algo de aquí contradice a
`decisiones.md`, manda `decisiones.md`.

## Vista general

Un solo sistema organizado por módulos, no microservicios. La web y la API se publican en el mismo dominio, así
la cookie de sesión puede ser estricta y no hace falta permitir el acceso desde otros dominios.

```
Navegador (PC de recepción / celular)
        │  mismo dominio:  /       → aplicación React
        │                  /api/*  → API NestJS
        ▼
   API NestJS ── Prisma ──► PostgreSQL (RLS por academia)
        ├── AlmacenArchivos  (disco local → luego S3/R2)
        ├── EnviadorCorreo   (desactivado por defecto; simulado solo en desarrollo; luego el proveedor real)
        └── tareas programadas (faltas desde la 009b; cierre de mes desde la 010b; limpieza de multimedia desde la 014a)
```

## Aislamiento entre academias

- Toda tabla del negocio lleva `academia_id`.
- La API toma la academia de la sesión del usuario (el id de la academia va en el token, en la claim `aca`), o del
  nombre corto de la dirección en el ingreso y en las páginas públicas (`/api/a/{academia}/…`; en la web,
  `/a/{academia}/…`; D-27). Ninguna ruta de academia toma la academia de la dirección.
- Cada consulta corre dentro de una transacción que fija la academia (`set_config`), y PostgreSQL la vuelve a
  comprobar con seguridad a nivel de fila (RLS). Un error en una consulta no puede mostrar datos de otra academia.
- El DNI es único dentro de cada academia (D-28). El Superadmin administra las academias, pero no ve sus datos
  internos (D-29).

Lo que construye la historia 001 (migraciones en `backend/prisma/migrations/` y módulo `infraestructura/prisma/`):

- **Dos roles.** El dueño de las tablas (`DATABASE_URL`) corre las migraciones, la semilla y
  `npm run plataforma:superadmin`. La API se conecta con `aquagestion_app` (`DATABASE_URL_APP`): sin superusuario, sin
  `BYPASSRLS`, sin membresías, sin ser dueño de las tablas y solo con los privilegios que cada tabla necesita.
- **RLS forzada.** Las cinco tablas de 001 (`academias`, `superadmins`, `auditoria`, `auditoria_plataforma` y
  `configuraciones`) tienen `ENABLE` y `FORCE ROW LEVEL SECURITY`, también para el dueño. Las políticas leen dos valores
  de la transacción, con las funciones `app_academia_actual()` (`app.academia_id`) y `app_es_plataforma()`
  (`app.plataforma`):
  - `auditoria` y `configuraciones` solo muestran las filas de la academia de la transacción; en contexto de plataforma
    no devuelven ninguna.
  - `superadmins` y `auditoria_plataforma` solo se ven en contexto de plataforma.
  - `academias` la ven la plataforma y la propia academia; solo la plataforma la crea o la modifica.
- **`BaseDatos` es el único punto de acceso.** Expone `conAcademia(academiaId, trabajo, opciones?)`,
  `comoPlataforma(trabajo, opciones?)`, `resolverAcademia(nombreCorto)` y `comprobarConexion()`. Las opciones son
  `OpcionesTransaccion`: el nivel de aislamiento y, desde la 005b, la espera máxima de los bloqueos (ver «Lo que construye
  la historia 005b»). Cada transacción fija los dos valores de contexto (academia y
  plataforma) con `set_config(…, true)`: solo viven dentro de esa transacción, así que no pasan a la siguiente petición
  que use la misma conexión del pool. Los módulos no usan Prisma directamente; una regla de lint lo impide.
- **Falla cerrada.** `BaseDatos` comprueba una vez por proceso que el rol de la API no tiene atributos ni privilegios que
  permitirían saltarse RLS (superusuario, `BYPASSRLS`, `REPLICATION`, `CREATEROLE`, `CREATEDB`, membresías, `CREATE` o
  `TEMPORARY`, o ser dueño de objetos). Si el rol no es seguro, las operaciones rechazan con `ErrorRolBaseDatosInseguro`
  (500) sin ejecutar nada.
- **Rutas públicas.** `GET /api/a/{nombreCorto}` no tiene sesión. Busca la academia con la función `resolver_academia`, y
  la respuesta solo lleva el nombre corto, el nombre y el teléfono (este desde la 005a, DR-4 de 003), sin id ni estado. Una
  academia suspendida responde 403.
- **Sesión del superadmin.** Entra con la cookie `aq_plataforma` (`HttpOnly`, `SameSite=Strict`, `Path=/api/plataforma`,
  8 horas). Cambiar su clave sube `version_token`, y las sesiones abiertas dejan de valer.
- **Sesión de las academias (002).** Entra con la cookie `aq_sesion` (`HttpOnly`, `SameSite=Strict`, `Path=/api`, y
  `Secure` con `NODE_ENV=production`): 12 horas para el personal y 30 días para el alumno. Es una por navegador; entrar a
  otra academia la reemplaza (DT-3 de 002). La API de la plataforma no la lee. En cada petición, la sesión se comprueba
  contra la base: el usuario existe en la academia, está `ACTIVO` y su `version_token` es el del token. El rol y el
  cambio de contraseña pendiente salen de esa fila, no del token.
- **Auditoría.** Las altas, suspensiones y reactivaciones de academias, y el alta y el restablecimiento del superadmin,
  quedan en `auditoria_plataforma`. Los cambios dentro de una academia van a `auditoria`. Los inicios de sesión solo van
  al registro técnico (DR-7).
- **Lo que no hace la 001:** los usuarios de las academias, su inicio de sesión y el primer administrador de cada
  academia (lo hace la 002, DR-1 de 002). La configuración con sus claves la define la 003 (DR-8 de 001, abajo).
- **Lo que construye la historia 002** (migración `usuarios` y los módulos `autenticacion/` y `usuarios/`):
  - **Tabla `usuarios` con RLS.** Cada cuenta pertenece a una academia (`academia_id`), y el DNI es único dentro de ella
    (D-28). Un rol por cuenta (DR-7 de 002). Subir `version_token` cierra todas sus sesiones.
  - **Ingreso y sesión.** `POST /api/a/{nombreCorto}/sesion` emite la cookie `aq_sesion`; `GET` y `DELETE /api/sesion` la
    leen y la cierran; `POST /api/sesion/clave` cambia la contraseña. El ingreso admitía 10 peticiones por minuto y por IP (la 027 lo
    cambió: 60 peticiones y 10 fallos por minuto por conexión; ver «Proxies de confianza y límites de peticiones (027)»),
    y la cuenta se bloquea 15 minutos tras 5 fallos seguidos (valores por defecto; desde la 003, cada academia los
    configura).
  - **Permisos.** La matriz compartida y los decoradores: ver "Permisos, sesión y datos personales (002)" más abajo.
  - **Gestión de cuentas.** `UsuariosService` en `/api/usuarios`: listar, crear, desactivar, reactivar, buscar por DNI y
    restablecer, cada operación en su transacción y con su auditoría. El superadmin gestiona los administradores de cada
    academia en `/api/plataforma/academias/{id}/administradores`; lo que hace queda en la auditoría de esa academia.

- **Lo que construye la historia 003** (configuración de cada academia, D-23; sin migración: usa la tabla
  `configuraciones` de 001, con su RLS):
  - **Valores y claves.** Cada academia tiene sus valores, guardados en `configuraciones` (una fila por clave, con el JSON
    del valor). La tabla de claves está en `packages/contratos/src/configuracion.ts` (`CLAVES_CONFIGURACION`) y la leen la
    API y la web. Una clave sin fila, o con un valor que no cumple la tabla, vale lo de por defecto; el valor inválido se
    anota en el registro técnico con la academia y la clave, nunca con el valor. Guardar el valor por defecto de una clave
    sin fila no crea la fila, así que un cambio de ese valor en el código llega a las academias que no tienen fila para
    esa clave.
  - **Rutas.** `GET /api/configuracion` y `PATCH /api/configuracion`, con el permiso `CONFIGURAR_ACADEMIA`. El `PATCH` es
    parcial: escribe solo los campos que cambian, en una sola sentencia, y registra un `CONFIGURACION_ACTUALIZADA`
    (entidad `configuracion`, con `datosAntes` y `datosDespues` de los campos cambiados). Sin cambios, no escribe ni
    audita. `GET /api/mi-academia` (`@SoloSesion`, de cualquier rol) da el nombre, el nombre corto y el teléfono de la
    academia de la sesión (D-22).
  - **Permiso.** `CONFIGURAR_ACADEMIA` está en `packages/contratos/src/permisos.ts`, solo con `ADMIN` (`TODO`). La matriz
    pasa de 23 a 24 filas (criterio 26 de 002, que la 003 amplía).
  - **Bloqueo con los valores de la academia.** `intentosInicioSesion` y `minutosBloqueo` sustituyen a las constantes de
    002 en el ingreso y en el cambio de contraseña (`reglasBloqueoDe`, en `autenticacion/dominio/reglas-bloqueo.ts`). Un
    bloqueo ya puesto no cambia si se modifican los valores, y el 423 dice cuántos minutos faltan.
    `REGLAS_BLOQUEO_SUPERADMIN` (5 intentos y 15 minutos) sigue fijo para el superadmin.
  - **Lo que todavía no usa nada.** Los días por vencer y la prioridad de renovación se guardan y se muestran, pero las
    mensualidades (010) aún no los leen. La tolerancia de tardanza la lee la asistencia desde la 009a (ver «Lo que
    construye la historia 009a»). El teléfono se publica en las páginas públicas (ingreso, inscripción y seguimiento)
    desde la 005a (DR-4 de 003).
  - **Datos de ejemplo.** La semilla deja un teléfono de ejemplo en `delfines`, con `ON CONFLICT ... DO NOTHING`: no pisa
    un teléfono que la academia haya cambiado. `tiburones` queda con los valores por defecto.

Tabla de claves (valores por defecto y rangos aprobados en DR-1 de 003):

| Campo de la API | Clave en `configuraciones` | Por defecto | Rango |
| --- | --- | --- | --- |
| `toleranciaTardanzaMinutos` | `tolerancia_tardanza_minutos` | 10 | de 0 a 30 minutos |
| `diasPorVencer` | `dias_por_vencer` | 5 | de 1 a 15 días |
| `diasPrioridadRenovacion` | `dias_prioridad_renovacion` | 5 | de 1 a 15 días |
| `intentosInicioSesion` | `intentos_inicio_sesion` | 5 | de 3 a 10 intentos |
| `minutosBloqueo` | `minutos_bloqueo` | 15 | de 5 a 60 minutos |
| `telefono` | `telefono` | sin teléfono (`null`) | de 6 a 20 caracteres: dígitos, espacios, guiones, paréntesis y un `+` al inicio, con al menos 6 dígitos |

- **Lo que construye la historia 004** (planes y clases de cada academia, D-23; migraciones `<marca>_planes_clases` y
  `<marca>_planes_clases_invariantes`, y los módulos `planes/` y `clases/`):
  - **Tablas `planes` y `clases` con RLS.** Cada fila lleva `academia_id`. Las dos tienen RLS activada y forzada, con
    políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001: solo se ve y se escribe la academia del contexto. Las
    clases no tienen política ni privilegio de `DELETE`: se desactivan (`activo`), no se borran (D8 de 004). Los planes se
    desactivan; desde la 037a se borran solo si nunca tuvieron matrículas (ver «Lo que construye la historia 037a»).
  - **Llaves y restricciones.** `UNIQUE (academia_id, id)` en las dos. La llave foránea compuesta
    `clases (academia_id, entrenador_id)` → `usuarios (academia_id, id)` impide que una clase apunte al entrenador de otra
    academia, aunque la API fallara. Que el usuario sea un `ENTRENADOR` `ACTIVO` lo comprueba la API, porque una llave no
    puede hacerlo (D6 de 004).
  - **Choques del bloque, en la base.** Dos índices únicos parciales (`WHERE activo`: las inactivas no cuentan).
    `clases_entrenador_bloque_activo_key` sobre (academia, entrenador, día, hora de inicio) da `ENTRENADOR_OCUPADO`, y
    `clases_nivel_bloque_activo_key` sobre (academia, nivel, día, hora de inicio) da `CLASE_DUPLICADA` (D4 y DR-3 de 004).
    El nombre del plan es único con `planes_academia_id_nombre_minusculas_key` sobre (academia, `lower(nombre)`), contando
    los inactivos (DR-8 de 004).
  - **Invariantes con `CHECK`** (criterios 4 y 33 de 004), para cualquiera que escriba en la base, también el dueño de las
    tablas: `clases.aforo` de 20 a 50 (hasta la 038b; desde ella la columna ya no existe); `dia_semana` de 1 a 7 (desde la 038a, de 1 a 6); `hora_inicio` un bloque de 08:00 a 19:00 (desde la 038a, de 06:00 a 20:00) y `hora_fin` una hora
    después; `planes.precio` mayor que 0 y distinto de `NaN`; `clases_por_mes` de 1 en adelante; `veces_por_semana` de 1 a 7 (desde la 038a, de 1 a 6);
    `dias_permitidos`, `franjas_permitidas` y `niveles_aplicables` de una sola dimensión que empieza en 1, sin `NULL` y no
    vacíos, con al menos `veces_por_semana` días; y `vigencia_inicio` y `vigencia_fin` finitas, con `vigencia_fin` no
    anterior a `vigencia_inicio`. Prisma no genera los `CHECK`: van a mano en la migración.
  - **Privilegios mínimos.** `aquagestion_app` tiene `SELECT` e `INSERT` en las dos tablas y `UPDATE` solo de las columnas
    que cambian. En `clases` no puede cambiar el nivel, el día ni la hora (DR-4 de 004): para moverla se desactiva y se crea
    otra. Ninguna fila cambia de academia.
  - **Montos.** `precio` es `numeric(10,2)` en la base, `Decimal` en la API y texto en el JSON (`"120.00"`). Ver «Precio y
    clases del mes» en la sección de reglas de más abajo.
  - **Nombre del plan.** `normalizarNombrePlan` (`packages/contratos/src/planes.ts`) se aplica antes de validar, guardar y
    comparar: NFC, espacios Unicode a espacio normal, sin caracteres invisibles (salvo los de control bidireccional, que dan
    400), espacios seguidos colapsados, extremos recortados y NFC al final (criterios 34, 34 a y 34 b de 004). La web usa la
    misma función.
  - **Rutas.** `GET` y `POST /api/planes`, `PATCH /api/planes/{id}`, `GET` y `POST /api/clases`, `PATCH /api/clases/{id}` y,
    desde la 024, `POST /api/clases/lote` (varias clases de una vez; ver «Clases en varios días (024)» más abajo).
    Todas con `@Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')`, así que solo las usa el administrador (DT-2 y DR-7 de 004). El
    `{id}` de los `PATCH` lo valida el servicio después de `bloquearActorVigente`: un id que no es UUID responde el mismo 404
    que uno inexistente o de otra academia (AT-2 de 004). El Superadmin no tiene estas rutas (D-29).
  - **Bloqueo común del cupo.** Hasta la 038b, `bloquearClasesParaCupo(tx, claseIds)`. Desde la 038b, `bloquearHorasParaCupo(tx, horas)`,
    en `backend/src/modulos/clases/cupo.ts` (sin Nest; reexportada en `clases/index.ts`). Ver «Cupo de una hora» más abajo.
  - **Estado del plan.** `VIGENTE`, `PROGRAMADO`, `VENCIDO` o `INACTIVO`, calculado al leer con `estadoDelPlan` y la fecha de
    Lima de `RELOJ` (`hoyEnLima`, D10 de 004). No se guarda.
  - **Auditoría.** `PLAN_CREADO` y `PLAN_ACTUALIZADO` (entidad `plan`), `CLASE_CREADA` y `CLASE_ACTUALIZADA` (entidad
    `clase`), con `datosAntes` y `datosDespues` solo de los campos que cambiaron (D9 de 004).
  - **Web.** `/panel/planes` y `/panel/clases` (grilla semanal; en el celular, un día a la vez), desde el inicio del panel y
    solo para el administrador. Los formularios validan con los esquemas de `packages/contratos` (`horario.ts`, `dinero.ts`,
    `planes.ts` y `clases.ts`).
  - **Semilla.** En `delfines`: un segundo entrenador de ejemplo (DNI `10000005`), dos planes y cinco clases, dos de ellas el
    lunes a las 18:00 con entrenadores distintos. `tiburones` queda sin planes ni clases. Se puede repetir sin duplicar ni
    pisar lo editado. Un plan de ejemplo se reconoce por su nombre: si se renombra, la siguiente ejecución lo vuelve a crear.
- **Lo que construye la historia 005a** (inscripción pública, reserva del cupo y seguimiento de la solicitud; migraciones
  `<marca>_inscripcion_publica` y `<marca>_reserva_dentro_del_mes`; módulos `matriculas/` e `inscripciones/`; la
  especificación está en `specs/005-inscripcion-publica/`. La foto, el panel y la ocupación son de la 005b, más abajo):
  - **Tablas con RLS.** `alumnos`, `apoderados`, `fichas_medicas`, `consentimientos`, `solicitudes_inscripcion`, `matriculas`
    y `matricula_clases` (desde la 038a, `matricula_horarios`; ver «Lo que construye la historia 038a»). Cada fila lleva `academia_id`, la RLS está activada y forzada, y las llaves primarias y las
    compuestas hacia las filas padre incluyen `academia_id`. Los datos de salud (Ley 29733) están en `fichas_medicas`, y los
    del apoderado, en `apoderados`. `consentimientos` es la evidencia de los consentimientos (D-07) y solo admite `INSERT`.
  - **Privilegios.** `aquagestion_app` puede leer e insertar en esas tablas, actualizar solo las columnas que cambian (por
    ejemplo, el estado de la solicitud y de la matrícula) y borrar solo en `apoderados` y, desde la 010c, en `matricula_clases` (desde la 038a, en `matricula_horarios`; el cambio de horario quita las clases que salen; ver «Lo que construye la historia 010c»). `alumnos.foto_clave` ya existe,
    la escribe la foto desde la 005b (ver «Lo que construye la historia 005b», más abajo).
  - **Estados.** Una solicitud está `PENDIENTE_PAGO`, `VENCIDA` o `CANCELADA`. Si su reserva ya venció, se muestra como
    `VENCIDA` aunque la fila diga todavía `PENDIENTE_PAGO`. Una matrícula está `RESERVADA`, `VIGENTE`, `FINALIZADA` o
    `CANCELADA`.
  - **Ocupación** (`matriculas/ocupacion.ts`, sin Nest). Hasta la 038b, `contarOcupacion(tx, claseIds, mes, ahora)` contaba cuántas
    matrículas del mes ocupaban cada clase. Desde la 038b, la ocupación se cuenta por día y hora (`matriculas/ocupacion-por-hora.ts`;
    ver «Cupo de una hora»). `contarInscritos` sigue dando, por clase, la mayor ocupación entre el mes en curso y los siguientes
    (DR-5 de 004), y lo usan los 409 de la clase. Una matrícula ocupa cupo si está `VIGENTE`, o `RESERVADA` con `reserva_vence_en`
    nula (pago en verificación, desde la 007) o posterior a «ahora». Cuentan sin bloquear: quien llama bloquea antes con
    `bloquearHorasParaCupo`.
  - **Cobro** (`matriculas/dominio/cobro.ts`, funciones puras con `Decimal`). `totalDelCobro({ precioPlan, meses, montoAjustado })` da el total: el precio del plan por el mes, redondeado hacia arriba al
    sol entero una sola vez, al final, o el monto ajustado (desde la 039a; antes, `montoProporcional` cobraba lo que quedaba del
    mes, y la 039a lo quitó). `clasesRestantes` cuenta las clases que quedan del mes con la fecha de Lima; desde la 039a, solo
    es un dato informativo. El monto que ve la persona es el que se guarda: si cambió
    desde la cotización, el envío responde 409 `MONTO_CAMBIO`.
  - **Reserva y fin de mes** (`matriculas/dominio/reserva.ts`). `vencimientoDeReserva(ahora)` es lo que ocurra primero entre
    24 horas y las 23:59:59.999 del último día del mes en Lima (DR-1 y DR-12 de 005). La migración
    `<marca>_reserva_dentro_del_mes` agrega el `CHECK matriculas_reserva_dentro_del_mes`: ninguna `reserva_vence_en` puede
    pasar del fin del mes de su matrícula. Por eso una base sembrada con una versión anterior de la rama no migra (ver la
    guía de Windows, «Problemas frecuentes»).
  - **Envío** (`InscripcionesService`, en `inscripciones.service.ts`). Una transacción con este orden: (1) los bloqueos
    consultivos de la conexión y del DNI; (2) las filas del cliente con `FOR UPDATE`; (3) las horas con
    `bloquearHorasParaCupo`, en una sola llamada (desde la 038b; antes, las clases con `bloquearClasesParaCupo`); (4) las
    escrituras y la auditoría. El envío lee «ahora» y valida el mes antes del paso (3): es la excepción conservadora heredada de
    010d (DT-6). Los 409 salen en el orden del
    contrato de 005. La `claveIdempotencia` que manda el formulario hace que un doble clic o un reintento no cree una
    segunda solicitud: responde 409 `SOLICITUD_YA_REGISTRADA`, con el código solo si es de la misma persona.
  - **Código y token** (`inscripciones/dominio/codigos.ts`). El código es `AQ-` y seis caracteres del alfabeto de Crockford.
    El token son 32 bytes aleatorios de `node:crypto` en base64url. Del token **solo se guarda su SHA-256** (`token_hash`):
    aparece en la respuesta 201 y en el correo, y la consulta lo busca por su hash dentro de la academia del nombre corto.
  - **Correo** (`infraestructura/correo/`). La interfaz `EnviadorCorreo` se inyecta con `ENVIADOR_CORREO`. Desde la 028 (D-37),
    con el valor por defecto de `CORREO_PROVEEDOR` el adaptador es `EnviadorCorreoDesactivado`: no envía ni registra nada.
    El simulado, solo en desarrollo y pruebas, registra la plantilla y la academia, nunca el destinatario ni el enlace. El proveedor real se elige
    con el hosting (D-19, D-21). El correo sale **después de confirmar** la transacción, con `enviarSinEsperar`: la
    respuesta no espera al proveedor, y un fallo se registra solo con el tipo del error. Hay un envío por cada destinatario
    distinto (la persona y el apoderado).
  - **Seguimiento** (`SeguimientoService`). `POST /api/a/{nombreCorto}/solicitudes/consulta` con `{ token }` o con
    `{ codigo, dni }`. Lo que no existe o no corresponde responde el mismo 404 `SOLICITUD_NO_ENCONTRADA`. Una solicitud
    `PENDIENTE_PAGO` muestra el nombre, el plan, las clases, el monto y la fecha límite; una `VENCIDA` o `CANCELADA` muestra
    la vista reducida, sin nombre ni fecha límite (DR-14 de 005). La web declara `no-referrer` en `frontend/index.html`,
    para que el token no salga hacia otros sitios.
  - **Límites por conexión** (`comun/http/conexion.ts`, `claveDeConexion`). Una IPv4, también escrita como IPv6 mapeada
    (`::ffff:a.b.c.d`), cuenta por su dirección exacta. Cualquier otra IPv6 cuenta por su bloque /64, en forma canónica.
    Las rutas públicas tienen contadores en memoria de cada instancia (`LIMITES_PUBLICOS`, en
    `modulos/academias/limite-inicio-sesion.ts`). Cuentan cada petición antes de leer el cuerpo, también las que fallan:
    lecturas (la academia y el formulario, 60 por minuto, con `HEAD` en el mismo contador), cotización (30 por minuto), envío
    (10 por hora) y consulta del seguimiento (10 por minuto). Desde la 005b, la foto tiene su propia regla (10 por hora). Además, una conexión tiene como mucho cinco solicitudes sin
    pagar (`LIMITE_RESERVAS_POR_CONEXION`, que se cuentan en la base). Desde la 027, el ingreso de 002 también cuenta
    por esa clave (pregunta R6 cerrada, P-5). Las IPv6 de un bloque mayor que /64 no quedan cubiertas (pregunta R7).
  - **Proxies de confianza (027).** La IP del cliente sale de `X-Forwarded-For` solo si la conexión viene de un proxy de
    `PROXIES_DE_CONFIANZA` (vacía por defecto: sin proxies). Antes de publicar el formulario, el proxy del hosting debe
    quedar como dice la [guía de despliegue](guia-despliegue-proxy.md). Las reglas están en «Proxies de confianza y límites
    de peticiones (027)», más abajo.
  - **Aforo con inscritos (DR-5 de 004; hasta la 038b).** Hasta la 038b, `PATCH /api/clases/{id}` respondía 409
    `AFORO_MENOR_QUE_INSCRITOS` si el aforo bajaba de los inscritos, salvo con `confirmarAforoMenor: true`. Desde la 038b la
    clase no tiene aforo: bajar el cupo de una hora responde 409 `CUPO_MENOR_QUE_INSCRITOS` (ver «Cupo de una hora»). Sigue
    vigente el 409 `CLASE_CON_INSCRITOS` si se desactiva una clase con inscritos. Los inscritos se cuentan después de bloquear
    la hora y la clase. La web los muestra en `/panel/clases` con su diálogo de confirmación, desde la 005b (criterio 46).
  - **Auditoría.** `SOLICITUD_INSCRIPCION_CREADA`, con actor `PUBLICO` (sin usuario) y entidad `solicitud_inscripcion`. Guarda
    el código, el plan, el horario, el mes, las clases, el monto calculado, si el alumno es menor y la fecha de la reserva
    (desde la 039a, sin «si es proporcional»),
    pero nunca el DNI, los datos de salud ni el token. Hasta la 038b, `CLASE_ACTUALIZADA` sumaba `inscritos` y
    `confirmacion` cuando se confirmaba un aforo menor; desde la 038b, el cupo de la hora lo audita `CUPOS_POR_HORA_ACTUALIZADOS`
    (criterio 34 de 038b).
  - **Rutas públicas nuevas.** `GET /api/a/{nombreCorto}/inscripcion`, `POST /api/a/{nombreCorto}/inscripcion/cotizacion`,
    `POST /api/a/{nombreCorto}/inscripcion` (responde 201) y `POST /api/a/{nombreCorto}/solicitudes/consulta`. En la web,
    `/a/{nombreCorto}/inscripcion`, `/a/{nombreCorto}/solicitud` (consulta con código y DNI) y
    `/a/{nombreCorto}/solicitud/{token}` (seguimiento). `GET /api/a/{nombreCorto}` suma `telefono`.
  - **Semilla.** En `delfines`: tres clases de Básico (martes, miércoles y jueves a las 18:00, con el entrenador de DNI
    `10000005`) y tres clientes con solicitud: `AQ-SM0001` (vigente), `AQ-SM0002` (vencida) y `AQ-SM0003` (menor con
    apoderado). Sus reservas vigentes vencen al fin del mes en Lima, los tokens se guardan solo como hash, y repetirla no
    duplica ni pisa lo editado. `tiburones` queda sin solicitudes.
  - **Lo que todavía no trae.** La renovación y el cambio de horario (010). El cobro en efectivo y el paso de cliente a
    alumno llegaron con la 007a, y el pago por Yape o transferencia y su verificación, con la 007b.

- **Lo que construye la historia 005b** (foto de la inscripción y panel de solicitudes; la especificación está en
  `specs/005-inscripcion-publica/`, criterios 34 a 40, 46, 61 a 66 y las partes de la 005b de 28, 33, 43, 44 y 48). No
  tiene migraciones: usa las tablas y los estados que ya creó la 005a.
  - **Foto (`PUT /api/a/{nombreCorto}/solicitudes/foto`).** La imagen va como cuerpo binario, con `Content-Type` `image/jpeg`
    o `image/png`, y el token va en la cabecera `X-Token-Solicitud`, nunca en la dirección. Responde 204 sin cuerpo y con
    `Cache-Control: no-store`. Las comprobaciones van en este orden, y la primera que falla decide:
    1. **Límite por conexión:** 10 subidas por hora, con su propio contador (la regla `foto` de `LIMITES_PUBLICOS`, con la
       clave de conexión, que suma todas las academias). Pasado el límite, 429 `DEMASIADAS_SOLICITUDES` sin leer el cuerpo.
    2. **Tipo y codificación,** antes de leer el cuerpo y de buscar la academia: el tipo de `Content-Type`, sin parámetros,
       debe ser `image/jpeg` o `image/png`, y `Content-Encoding` debe faltar o ser `identity`. Si no, 400 `IMAGEN_NO_VALIDA`.
    3. **Tamaño:** más de 5 242 880 bytes (5 MB) responde 413 `CARGA_EXCESIVA`. Un `Content-Length` mayor se rechaza sin leer
       nada, y sin `Content-Length` el cuerpo deja de leerse al pasar el límite.
    4. **Academia** del nombre corto: 404 `ACADEMIA_NO_ENCONTRADA` o 403 `ACADEMIA_SUSPENDIDA`.
    5. **Token:** sin la cabecera, vacío, repetido, con otra forma, que no existe o que es de otra academia: 404
       `SOLICITUD_NO_ENCONTRADA`, con el mismo cuerpo del seguimiento.
    6. **Solicitud editable,** con la vista completa: 409 `SOLICITUD_NO_EDITABLE` si está vencida o cancelada (también en el
       instante del vencimiento, incluido el tope del fin de mes), si la fila ya no está `PENDIENTE_PAGO` (la solicitud
       anterior de un cliente que volvió) o si el alumno ya no está en `CLIENTE`.
    7. **Imagen:** 400 `IMAGEN_NO_VALIDA` si el cuerpo está vacío, si su firma no es la del tipo declarado (JPEG `FF D8 FF`;
       PNG `89 50 4E 47 0D 0A 1A 0A`), si `sharp` no la puede decodificar (también una imagen cortada), o si sus dimensiones,
       tal como vienen en el archivo, tienen un lado menor de 100 o mayor de 8000 píxeles, o más de 40 megapíxeles. Los
       límites incluyen el borde.

    Los 400 de imagen tienen todos el mismo cuerpo (`{ codigo, mensaje }`, sin `detalles`). Ningún rechazo cambia la foto
    guardada, deja un archivo ni audita. Una foto nueva reemplaza a la anterior, y la vista completa de la solicitud pasa a
    `fotoCargada: true`. Una `PENDIENTE_PAGO` sin vencimiento (pago en verificación, desde la 007) también la acepta. Los
    demás métodos sobre esa dirección responden como una ruta inexistente. Los límites están en
    `packages/contratos/src/fotos.ts` (`FOTO_TIPOS`, `FOTO_TAMANO_MAXIMO`, `FOTO_LADO_MINIMO`, `FOTO_LADO_MAXIMO`,
    `FOTO_PIXELES_MAXIMOS` y `FOTO_LADO_GUARDADO`), y los usan la API y la web.
  - **Recodificación.** La imagen aceptada se vuelve a codificar con `sharp` como JPEG de como mucho 800 píxeles en su lado
    mayor (sin agrandar), con la orientación aplicada y **sin metadatos**: nada de EXIF (ni coordenadas GPS), XMP, ICC ni
    comentarios. Lo que se guarda nunca es el archivo subido.
  - **Transacción de la foto (criterio 37).** Una lectura corta comprueba la solicitud (token y estado), sin bloqueos y sin
    tocar archivos. Después, fuera de toda transacción, se recodifica la imagen y se **guarda primero**, con una clave nueva
    (`academias/{academiaId}/alumnos/{alumnoId}/foto-{uuid}.jpg`): un archivo sin referencia no lo ve nadie, pero una
    referencia a un archivo que no existe, sí. Luego, una transacción toma `alumnos` con `FOR UPDATE` y después
    `solicitudes_inscripcion` con `FOR UPDATE` (el mismo orden que el envío), repite la comprobación de que la solicitud sigue
    editable, lee la clave anterior y guarda la nueva en `alumnos.foto_clave`. **Después de confirmar** se borra el archivo
    anterior. Si la transacción rechaza la subida ella misma (409 o 404), se borra el archivo nuevo y `foto_clave` no cambia.
    Si falla un borrado, queda un aviso en el registro técnico con el tipo del error, y la respuesta sigue siendo 204. La
    subida no escribe en `auditoria`: solo registra un `info` `'Foto de la solicitud guardada'` con la academia.
  - **Confirmación incierta (criterios 61 y 64).** Si la transacción falla con otro error (de la base, de la conexión o del
    `COMMIT`), no se sabe si el `COMMIT` llegó, así que todavía no se borra nada. Se relee `foto_clave` en una transacción
    nueva de la academia que toma `FOR SHARE` sobre la fila del alumno, con una espera máxima de bloqueo de 5 s
    (`FOTO_ESPERA_RELECTURA_MS`). Así espera a que una confirmación en camino termine, y lo que lee después es definitivo.
    Si la clave que hay es la nueva, la foto quedó: 204 y se borra la anterior. Si es otra o es nula, se borra la nueva y la
    respuesta es 500 `ERROR_INTERNO`. Si la relectura falla o la espera se agota (`55P03`), no se borra ningún archivo y la
    respuesta es también 500. En esos casos queda un `warn` `'Confirmación de la foto incierta'`, con la academia y el tipo del
    error. **Invariante:** después de cualquier subida, `foto_clave` es nula o apunta a un archivo que existe. Puede quedar un
    archivo sin referencia (si falla un borrado o la relectura); eso está en «Riesgos aceptados» de la spec.
  - **`BaseDatos`, opción `esperaMaximaDeBloqueoMs`.** `conAcademia(academiaId, trabajo, { esperaMaximaDeBloqueoMs })` fija
    `lock_timeout` con esos milisegundos después de fijar el contexto y antes del trabajo, con `set_config(…, true)`. Es local
    a la transacción, como `SET LOCAL`: la siguiente transacción de la misma conexión vuelve al valor anterior. Admite un entero
    de 1 a 60000; con otro valor lanza `RangeError` sin ejecutar el trabajo. Sin la opción no se fija nada. Se pide así porque
    los módulos no pueden hacer `SET LOCAL` (las reglas de lint lo prohíben). El resto no cambia: 10 s para conseguir una
    conexión y 15 s de duración máxima por transacción.
  - **`AlmacenArchivos` (`infraestructura/almacen-archivos/`).** La interfaz tiene tres operaciones, todas con la academia y
    una clave: `guardar(academiaId, clave, contenido, tipo)`, `leer(academiaId, clave)` y `borrar(academiaId, clave)`. Se
    inyecta con el token `ALMACEN_ARCHIVOS`, como `ENVIADOR_CORREO`. La implementación de disco es `AlmacenArchivosDisco`, con
    `constructor(raiz)`: la API la crea con `ALMACEN_DIRECTORIO`, y las pruebas, con un directorio temporal.
    - **Formato de la clave.** La genera el servidor y nunca viene del cliente. Es `academias/{academiaId}/` seguido de uno o
      más segmentos separados por `/`, cada uno con `^[a-z0-9][a-z0-9_-]*(\.[a-z0-9]+)?$`. `{academiaId}` es el UUID en
      minúsculas que recibe el almacén, y la clave tiene como mucho 255 caracteres ASCII. Quedan fuera `.` y `..`, los
      segmentos vacíos, la barra final, las mayúsculas, los espacios, `%`, `\`, `:`, los bytes nulos y las rutas absolutas.
    - **Rechazos.** Con una clave que no cumple, con un `academiaId` que no es UUID o con una clave de otra academia, las tres
      operaciones devuelven una promesa rechazada, sin crear, leer, cambiar ni borrar nada. También rechazan si la ruta resuelta
      queda fuera de la carpeta de la academia, o si esa carpeta, una carpeta debajo de ella o el propio archivo es un enlace
      simbólico (o una unión de Windows). Los mensajes no llevan la ruta.
    - **Comportamiento.** `guardar` crea las carpetas que falten y escribe primero un archivo temporal en la misma carpeta, para
      renombrarlo después: no quedan archivos a medias con la clave final. `leer` de una clave válida que no existe rechaza;
      `borrar` de una clave válida que no existe resuelve, porque borrar es idempotente.
    - Ninguna ruta sirve ese directorio: `GET /api/almacenamiento/{clave}`, `GET /almacenamiento/{clave}` y `GET /{clave}`
      responden 404.
  - **`ALMACEN_DIRECTORIO` (`infraestructura/entorno/entorno.ts`).** Es la carpeta donde se guardan los archivos. Por defecto,
    `backend/almacenamiento`, que git ignora. Una ruta relativa se toma desde la raíz del repositorio. La resuelve
    `resolverAlmacenDirectorio(valor, { raiz, ruta })`, una función pura que recibe `path.win32` o `path.posix`, así que se
    prueba igual en cualquier sistema. Si el valor no es válido, la API no arranca, y `validarEntorno` nombra la variable sin
    mostrar la ruta. Se rechaza si:
    - tiene un carácter de control (U+0000 a U+001F);
    - (solo con `path.win32`) empieza con dos separadores (los prefijos `\\?\` y `\\.\`, las rutas de red como
      `\\servidor\recurso`, `\??\`), lleva `<`, `>`, `"`, `|`, `?` o `*`, tiene un `:` fuera de la unidad del principio
      (`carpeta\x:datos`, `D:carpeta`), o tiene un segmento que termina en punto o en espacio (`frontend.\public`, que Windows lee
      como `frontend\public`);
    - queda dentro de `frontend/`, `packages/` o `node_modules/` de la raíz, también `frontend/public`. La comparación es por
      segmentos y **no distingue mayúsculas en ningún sistema**. Con `path.win32`, un nombre corto de 8.3 (como `NODE_M~1`)
      coincide con cualquier nombre de esa posición.

    Los nombres cortos no se rechazan por sí solos, porque el directorio temporal de Windows suele tenerlos; un nombre corto
    justo debajo de la raíz (`ALMAC~1`) sí se rechaza, y se escribe el nombre largo. Un enlace, una unión o una unidad creada con
    `subst` que lleve a `frontend/` no se detecta por el texto de la ruta: es un riesgo aceptado, que exige escribir a propósito
    una ruta rara en la configuración.
    - **Nota de hosting: la raíz del repositorio.** `RAIZ_DEL_REPOSITORIO` se calcula desde `__dirname`: son cuatro carpetas hacia
      arriba desde `src/infraestructura/entorno/` (o desde `dist/infraestructura/entorno/`, al compilar a `backend/dist`), es
      decir, la carpeta que contiene `backend/`. Si el hosting copia `dist` a otro lugar, esa cuenta deja de dar la raíz del
      repositorio, y las rutas relativas de `ALMACEN_DIRECTORIO` (y su valor por defecto) caerían en otro sitio. Al elegir el
      hosting (D-21) hay que repasarlo: o se fija `ALMACEN_DIRECTORIO` con una ruta absoluta, o se calcula la raíz de otra forma.
  - **Panel de solicitudes (criterios 38 y 39).** `GET /api/solicitudes?estado=` y `POST /api/solicitudes/{id}/cancelar`, con
    `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')`, es decir, `ADMIN` y `SECRETARIA`. `ENTRENADOR` y `ALUMNO` reciben 403
    `SIN_PERMISO`; sin sesión, 401; y el Superadmin no tiene estas rutas (D-29). La academia sale siempre de la sesión, nunca de
    la dirección ni del cuerpo, así que `?academiaId=` no cambia nada.
    - **Lista.** `estado` puede ser `ACTIVAS` (por defecto), `VENCIDAS`, `CANCELADAS` o `TODAS`, y filtra por el estado visible
      (una `PENDIENTE_PAGO` con la reserva vencida cuenta como `VENCIDA`). Otro valor, uno en minúsculas o el parámetro repetido
      responden 400 `SOLICITUD_INVALIDA` con `detalles.errores[0].campo` igual a `estado`. La lista va de la más nueva a la más
      antigua (`creadaEn` y, a igual fecha, `id`) y trae como mucho 200 después de filtrar. Cada elemento (`solicitudPanelSchema`,
      estricto) tiene `id`, `codigo`, `estado`, `creadaEn`, `reservaVenceEn`, `nombres`, `apellidos`, `dni`, `telefono`,
      `menorDeEdad`, `plan` (`id` y `nombre`), `clases` (día y hora de cada una, las del primer mes), `periodo` (`desde`, `hasta` y `cantidad`; desde la 039b, en lugar de `mes`), `clasesTotales` (las de un mes) y `monto` (texto con dos
      decimales). No lleva datos médicos, apoderado, consentimientos, foto, IP, token ni su hash, ni fecha de nacimiento. Los
      datos personales son los actuales del alumno, también en sus solicitudes anteriores. La lectura no audita.
    - **Cancelación.** Cuerpo `{ motivo }`, de 3 a 200 caracteres visibles. Todo en una sola transacción y en este orden:
      `bloquearActorVigente`, la solicitud con `FOR UPDATE`, su matrícula con `FOR UPDATE` y las horas de esa matrícula con
      `bloquearHorasParaCupo`, en una sola llamada (desde la 038b; antes, las clases con `bloquearClasesParaCupo`). No toma `alumnos`, así que no entra en ciclo ni con el envío ni con la foto.
      Una solicitud `PENDIENTE_PAGO` (vencida o no) pasa a `CANCELADA`, y su matrícula `RESERVADA` pasa a `CANCELADA` con
      `reserva_vence_en` nula: el cupo se libera en ese momento. **Es idempotente:** una solicitud ya cancelada responde 200 sin
      escribir ni auditar, así que dos cancelaciones dejan una sola auditoría. Una fila `VENCIDA` (la solicitud anterior de un
      cliente que volvió, criterio 21 b) responde 409 `SOLICITUD_NO_CANCELABLE`. Un id que no es UUID, que no existe o que es de
      otra academia responde 404 `NO_ENCONTRADO`.
    - **Auditoría exacta.** Una sola entrada `SOLICITUD_INSCRIPCION_CANCELADA`, con entidad `solicitud_inscripcion`, `entidadId`
      el id de la solicitud, actor `USUARIO` (quien cancela), `motivo`, la IP, `datosAntes: { estado }` (el estado visible de
      antes: `PENDIENTE_PAGO` o `VENCIDA`) y `datosDespues: { estado: 'CANCELADA' }`. Nada más: ni DNI, nombres, datos médicos ni
      token.
    - **Sin correo y sin tocar la foto** (respuestas B1 y B2, DR-17 y DR-18). La cancelación no envía correo; el cliente ve
      "Cancelada" en su enlace de seguimiento. `alumnos.foto_clave` y el archivo no cambian, porque ninguna historia borra la foto
      de una solicitud cancelada o vencida hasta que exista la política de retención (Ley 29733).
    - **Ocupación (criterio 40; desde la 038b, criterio 38).** `GET /api/clases/ocupacion`, con
      `@Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')` (solo `ADMIN`), responde desde la 038b `{ mes, horas, clases: [{ claseId,
      inscritos }], sinClase }`: `horas` es la ocupación por día y hora del mes (la misma del dashboard); `clases`, con un
      elemento por cada clase de la academia, activa o no, trae `inscritos` (la misma cifra de los 409 de DR-5, con
      `contarInscritos`); y `sinClase` los horarios sin entrenador. Hasta la 038b respondía `cuposRestantes`, con
      `max(0, aforo − ocupación del mes)`. No audita ni bloquea.
    - **Web.** `/panel/solicitudes` (solo `ADMIN` y `SECRETARIA`) lista con el filtro, muestra los datos de cada solicitud y
      cancela con un diálogo que pide el motivo (botón "Cancelar" de la tarjeta, en las activas y en las vencidas). El inicio del
      panel tiene "Solicitudes de inscripción" y "Nueva inscripción", que abre en otra pestaña el formulario público de la
      academia. Hasta la 038b, la grilla de `/panel/clases` mostraba "inscritos / aforo" con `GET /api/clases/ocupacion`; desde la 038b muestra cada hora como «{ocupados} de {cupo}» o «Cerrada», y los grupos «Sin entrenador asignado» con «Crear clase» (criterio 41 de 038b). El diálogo de aforo menor desapareció con el aforo; el de `CLASE_CON_INSCRITOS` sigue.
      Las claves de las consultas incluyen la identidad de la sesión.
    - **Foto desde recepción (respuesta B5, DR-21).** La secretaria sube la foto en el paso de la foto del formulario público,
      como cualquier cliente. **Cumplida por la 008b:** el panel pone o cambia la foto, con archivo o con la cámara, en el carnet del alumno y en las tarjetas de solicitudes (ver «Lo que construye la historia 008b»).
  - **Servidor de desarrollo de la web (`frontend/vite.config.ts`, criterios 62 y 65).** Por defecto, Vite deja leer por
    `/@fs/` casi todo el repositorio, incluido el almacén. Por eso `server.fs.allow` es una lista cerrada: `frontend/`,
    `packages/contratos/` y el `node_modules/` de la raíz, con `server.fs.strict` en `true`. `server.fs.deny` tiene los valores
    por defecto de Vite 8.3.8 (`.env`, `.env.*`, `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml` y `**/.git/**`) más
    `**/node_modules/@aquagestion` y `**/node_modules/@aquagestion/**`. Hace falta porque npm enlaza cada workspace en
    `node_modules/@aquagestion/` (una unión en Windows), y Vite no resuelve esos enlaces al decidir. La web no usa esa ruta: el
    paquete `@aquagestion/contratos` se resuelve a `packages/contratos/`. Como Vite reemplaza su lista de `deny` si la
    configuración trae una, los valores por defecto se copian a mano. **Si se actualiza Vite, hay que revisar esos valores** (en
    `node_modules/vite/dist/node/chunks/node.js`, `server.fs.deny`) y copiarlos de nuevo. Un paquete nuevo del workspace usa el
    ámbito `@aquagestion/`; si no lo usa, su enlace se suma a `deny`.
  - **Pruebas sin almacén de desarrollo (criterio 63).** Ninguna prueba escribe en `backend/almacenamiento`. Las pruebas del
    backend (`vitest.config.mts`) usan `ALMACEN_DIRECTORIO` en `os.tmpdir()/aqua-almacen-{pid}`: `global-setup-almacen.ts` la
    crea antes y la borra al terminar. Las E2E (`e2e/playwright.config.ts`) arrancan la API con
    `os.tmpdir()/aqua-e2e-almacen-{uuid}`, que `e2e/global-teardown.ts` borra. Las dos limpiezas solo borran lo que tiene ese
    prefijo y está dentro de `os.tmpdir()`. La única excepción es la prueba del criterio 62, que crea y borra su propio archivo
    en una carpeta de academia con UUID nuevo.
  - **Registro técnico (criterios 28 y 53).** `x-token-solicitud` y `referer` se redactan en todo el registro de la API
    (`RUTAS_REDACTADAS`, en `infraestructura/registro/opciones-registro.ts`), con un texto fijo. La línea de la petición de la
    foto no lleva cuerpo ni token, y los fallos de la foto se registran solo con el tipo del error.
- **Lo que construye la historia 006a** (caja del día, D-23; la especificación está en `specs/006-caja/`). Migración
  `20261122120000_caja`, módulo `backend/src/modulos/caja/` y página `/panel/caja`. El historial, el detalle y el PDF del
  cierre son de la 006b (sección «Historial y PDF del cierre (006b)», más abajo), que no tiene migraciones:
  - **Tablas con RLS.** `cajas`, `movimientos_caja` y `cierres_caja`. Cada fila lleva `academia_id`, la RLS está activada y
    forzada, y las políticas de `SELECT` e `INSERT` (y de `UPDATE`, en `cajas` y `cierres_caja`) son de la forma de 001:
    solo se ve y se escribe la academia del contexto. Ninguna tiene política de `DELETE`, y `movimientos_caja` no tiene `UPDATE`: nada se borra y un
    movimiento no cambia (DR-5).
  - **Tipos.** `estado_caja` (`ABIERTA`, `CERRADA`), `tipo_movimiento_caja` (`INGRESO`, `EGRESO`),
    `concepto_movimiento_caja` (`INSCRIPCION`, `MENSUALIDAD`, `CLASE_PARTICULAR`, `EGRESO_MENOR`; la 019 suma `PAGO_ENTRENADOR`, ver «Pagos a entrenadores (019)») y
    `metodo_pago` (`EFECTIVO`, `YAPE`, `TRANSFERENCIA`), que la 007 reutiliza en `pagos`.
  - **Una caja por día y una abierta a la vez (006a; la 030a lo cambia).** `UNIQUE (academia_id, fecha)` (`cajas_academia_id_fecha_key`, DR-1) y el
    índice único parcial `cajas_una_abierta_por_academia` (`WHERE estado = 'ABIERTA'`). El `CHECK` `cajas_fecha_de_lima`
    exige que la `fecha` sea la de Lima de `abierta_en`. La 030a quita los dos índices y pone una caja abierta por persona
    («Caja de cada persona (030a)», más abajo).
  - **Invariantes con `CHECK`** (criterio 4), para cualquiera que escriba en la base: `monto_inicial` no negativo y sin
    `NaN`, y montos de movimiento mayores que 0. Un ingreso tiene concepto de cobro, alumno y pago, y no tiene descripción,
    comprobante ni clave. Un egreso es `EGRESO_MENOR` o `PAGO_ENTRENADOR` (019) en `EFECTIVO`, con descripción y clave, y sin alumno ni pago. En
    `cierres_caja`: `esperado = inicial + ingresos en efectivo − egresos` (sección 4.3; Yape y transferencia no suman, D-04),
    `diferencia = declarado − esperado`, observación obligatoria si la diferencia no es 0, y la reapertura completa (quién,
    cuándo y motivo) o nula, con `reabierto_en >= cerrado_en`.
  - **Un cierre vigente por caja.** Cada cierre es una fila (D1). El índice único parcial `cierres_caja_un_vigente_por_caja`
    (`WHERE reabierto_en IS NULL`) deja como mucho un cierre sin reabrir por caja. La reapertura solo completa las tres
    columnas de reapertura.
  - **Trigger `movimientos_caja_solo_caja_abierta`** (criterio 6, DT-4). Antes de insertar un movimiento toma la fila de la
    caja con `FOR SHARE` y rechaza con `23514` si la caja que ve no está `ABIERTA`. Si no la ve (no existe, es de otra
    academia o la RLS la oculta), deja pasar la fila, y responden la llave compuesta (`23503`) o la política (`42501`)
    (PP1). Es `SECURITY INVOKER`, con `search_path` fijo, y tiene `REVOKE ALL … FROM PUBLIC`, porque nadie la llama a mano. La
    030a amplía sus reglas (la caja de quien registra y el ajuste; criterio 3 de la 030).
  - **Privilegios de `aquagestion_app`** (criterio 2). `cajas`: `SELECT` e `INSERT`, y `UPDATE` solo de `estado` y
    `actualizado_en`. `movimientos_caja`: `SELECT` e `INSERT`. `cierres_caja`: `SELECT` e `INSERT`. La 030a le quita el `UPDATE` de
    `reabierto_por`, `reabierto_en` y `motivo_reapertura`. Ninguna fecha, ningún monto y quién abrió no cambian.
  - **Permiso `REABRIR_CAJA`** (DT-1 de la 006a; la 030a lo quita y lo cambia por `AJUSTAR_CAJA: { ADMIN: 'TODO' }`, con el
    mismo número de filas). En la 006a, `ADMIN: 'TODO'`, y la matriz pasó de 24 a 25 filas (criterio 26 de 002).
    `ABRIR_CERRAR_CAJA` (`ADMIN` y `SECRETARIA`) cubre la consulta de la caja, la apertura, los egresos y el cierre;
    `AJUSTAR_CAJA`, solo los ajustes (030a).
  - **Módulo `backend/src/modulos/caja/`.** `caja.module.ts`, `cajas.controller.ts` y `cajas.service.ts` (apertura, caja
    actual, egreso, cierre y, desde la 030a, ajuste; la reapertura se quitó en la 030a). `movimientos.ts`, sin Nest, tiene las tres funciones de la interfaz de los cobros
    (sección «Caja del día (006a)», más abajo) y sus bloqueos internos. `lectura.ts` arma la caja (resumen, movimientos y cierres). En `dominio/`,
    `esperado.ts` (`calcularResumen` y `calcularDiferencia`, con `Decimal`) y `dia.ts` (`esDeOtroDia` y `esCierreTardio`)
    son funciones puras. `index.ts` reexporta las interfaces y `CajaModule`.
  - **Rutas.** `GET /api/cajas/actual` (la caja abierta, o la de hoy, o `null`; sin bloqueos ni auditoría; desde la 030a, la
    de quien pide), `POST /api/cajas` (apertura), `POST /api/cajas/{id}/egresos`, `POST /api/cajas/{id}/cierre` y, desde la
    030a, `POST /api/cajas/{id}/ajustes`, con `AJUSTAR_CAJA`. La reapertura de la 006a (`POST /api/cajas/{id}/reapertura`) se
    quitó en la 030a y responde 404. Un `{id}` que no es UUID responde 404, como uno que no existe o es de otra academia. Los errores de negocio siguen el orden de «Orden de los errores de negocio» de la spec.
  - **Auditoría.** `CAJA_ABIERTA`, `CAJA_EGRESO_REGISTRADO`, `CAJA_CERRADA` y `CAJA_REABIERTA` (con su motivo; esta última ya no
    se produce desde la 030a), y `CAJA_INGRESO_REGISTRADO` desde la interfaz. La 030a suma `CAJA_AJUSTE_REGISTRADO`. Los montos van como texto con dos decimales, y la IP es nula si no hay. Una
    respuesta 200 de una clave repetida no audita.
  - **Contratos** (`packages/contratos/src/caja.ts` y `dinero.ts`). `montoNoNegativoSchema`, `montoConSignoSchema` (tope
    `9999999999.99` en valor absoluto) y `restarMontos`, que trabaja en céntimos con `bigint`; los esquemas de apertura,
    egreso, cierre y ajuste (`registrarAjusteSchema`, de la 030a; `reabrirCajaSchema` se quitó), y `METODOS_PAGO`. El comprobante del egreso rechaza los caracteres de dirección del texto y
    los separadores, y se guarda `null` si no tiene nada visible (criterio 47).
  - **Web** (`/panel/caja`, en `frontend/src/modulos/caja/`). En la 006a, cuatro estados: sin caja de hoy (formulario de
    apertura), caja de hoy abierta (egresos y cierre), caja abierta de otro día (solo cierre) y caja de hoy cerrada (resultado
    del cierre y, para el administrador, «Reabrir caja»). La 030a cambia la página a «Tu caja» y quita la reapertura (ver «Caja
    de cada persona (030a)»). El cierre muestra el esperado por método antes de contar, y la diferencia mientras se escribe.
    Cada diálogo guarda su clave de idempotencia, y las consultas llevan la identidad de la sesión.
  - **Semilla.** En `delfines`, una caja cerrada del 2026-11-02, abierta y cerrada por la secretaria de ejemplo (DNI
    `10000002`), con un egreso de S/ 15.50 y un cierre con un sobrante de S/ 0.50 y su observación. Las claves de
    idempotencia son fijas: repetir la semilla no duplica nada. `tiburones` queda sin cajas. `/panel/caja` solo muestra tu
    caja de hoy o la abierta, así que esta se ve en el historial (006b). Desde la 030a, la semilla agrega además una caja
    cerrada de hoy del administrador (DNI `10000001`) con un ajuste de S/ 20.00 que corrige la del 2026-11-02.
  - **Lo que llegó después.** Los cobros de la 010 y la 016, y el egreso desde caja
    de la 019 (ver «Pagos a entrenadores (019)», más abajo). Las verificaciones de Yape y transferencia llegaron con la 007b. El historial, el detalle y el PDF del cierre llegaron con la 006b, y la reapertura de un día anterior desde
    la web también (la 030a la quitó).
- **Lo que construye la historia 006b** (historial y PDF del cierre; sin migraciones, con `pdfkit`). Las tres lecturas de
  la caja, con el alcance por rol, los 404 iguales, el PDF por tramos, la cola de generación y la web del historial. Su
  detalle está en «Historial y PDF del cierre (006b)», más abajo.

- **Lo que construye la historia 007a** (cobro en recepción y cuenta del alumno; criterios 1 a 35 y 54 a 59 de `specs/007-pagos/spec.md`, en sus partes de la 007a: el criterio 55 y las partes **[007b]** son de la 007b). Migraciones `20261124180000_estado_solicitud_confirmada`, `20261124180100_pagos` y `20261124190000_pagos_movimiento_confirmado` (en `backend/prisma/migrations/`), el módulo `backend/src/modulos/pagos/`, el id ordenado de la auditoría (`backend/src/modulos/auditoria/id-ordenado.ts`) y las pantallas del cobro, del ajuste, del ticket y del seguimiento. La subida del comprobante de Yape o transferencia, la bandeja y el rechazo son de la 007b:
  - **Tabla `pagos` con RLS.** Cada fila lleva `academia_id`. La RLS está activada y forzada, con tres políticas de la forma de 001: `pagos_leer` (`SELECT`), `pagos_crear` (`INSERT`) y `pagos_modificar` (`UPDATE`), todas con `academia_id = app_academia_actual()`. No hay política de `DELETE`: un pago no se borra. La tabla guarda el monto (`numeric(10,2)`), el método, el concepto, el estado (`estado_pago`: `PENDIENTE_VERIFICACION`, `CONFIRMADO` o `RECHAZADO`), el número de operación escrito y normalizado, la fecha de operación y la clave del comprobante (solo Yape y transferencia), quién registró y quién verificó, las fechas de registro y de verificación, el motivo del rechazo, el número de ticket y la clave de idempotencia. Está completa desde la 007a, para que la 007b no tenga migración.
  - **Llaves compuestas.** `(academia_id, alumno_id)` apunta a `alumnos`; `(academia_id, cobro_id, alumno_id)` apunta a `cobros`, así que un pago es del mismo alumno que su cobro (desde la 039b; antes, `(academia_id, matricula_id, alumno_id)` apuntaba a `matriculas`, que tenía `UNIQUE (academia_id, id, alumno_id)`); `registrado_por` y `verificado_por` apuntan a `usuarios`. `solicitudes_inscripcion` gana `registrada_por`, con su llave a `usuarios`. Ninguna fila apunta a otra academia, aunque la API fallara.
  - **Invariantes con `CHECK` e índices únicos** (criterio 4; valen también para el dueño de las tablas). El monto es mayor que 0 y como mucho `100000.00`. Un pago en efectivo nace `CONFIRMADO`, sin datos de operación. Yape y transferencia llevan número de operación, comprobante y fecha de operación. El número normalizado cumple `^(0|[1-9A-Z][0-9A-Z]{0,29})$`. El estado es coherente con su verificación, su motivo y su ticket: un `CONFIRMADO` tiene ticket; un `RECHAZADO`, motivo; un `PENDIENTE_VERIFICACION`, ninguno de los dos. `verificado_en` no es anterior a `registrado_en`. Los índices únicos son `pagos_un_abierto_por_cobro` (un pago abierto, `PENDIENTE_VERIFICACION` o `CONFIRMADO`, por cobro; desde la 039b; antes, `pagos_un_abierto_por_matricula`, por matrícula), `pagos_numero_operacion_abierto_key` (un número normalizado por academia y método entre los pagos abiertos; uno rechazado no cuenta), `pagos_academia_id_clave_idempotencia_key` y `pagos_academia_id_numero_ticket_key` (un ticket por academia).
  - **Relación con `movimientos_caja`** (criterios 3, 5 y 58; D-04, DT-2). La caja de un pago es la de su movimiento: `pagos` no tiene `caja_id`. Un pago `CONFIRMADO` tiene exactamente un movimiento `INGRESO` con su `pago_id`, del mismo alumno, método, monto y concepto, y todo movimiento con `pago_id` apunta a un pago `CONFIRMADO` igual a él. Lo garantizan dos triggers de restricción diferidos con el mismo nombre, `pagos_confirmado_con_movimiento`, uno en `pagos` y otro en `movimientos_caja`. Son `SECURITY INVOKER`, con `search_path` fijo y `REVOKE ALL … FROM PUBLIC`, y cierran por defecto: si no ven la fila relacionada (por otra academia, por la RLS o porque un `SET CONSTRAINTS … IMMEDIATE` la comprueba antes de que exista), rechazan con `23514`. Nunca dan la transacción por buena por no verla. Leen el estado actual de la fila, no el del evento, así que el orden de las escrituras dentro de la transacción no importa.
    - **Llave diferida.** `movimientos_caja (academia_id, pago_id) → pagos (academia_id, id)` es `DEFERRABLE INITIALLY DEFERRED`, porque el pago en efectivo se inserta después de su movimiento, en la misma transacción. Un `pago_id` que no existe se rechaza con `23503` al confirmar (criterio 3).
    - **Los movimientos no cambian ni se borran.** El trigger por sentencia `movimientos_caja_no_cambian` (`BEFORE UPDATE OR DELETE FOR EACH STATEMENT`) rechaza con `23514` todo `UPDATE` o `DELETE` sobre `movimientos_caja`, también el de un egreso o de un movimiento sin pago, y aunque la sentencia no alcance ninguna fila. Tiene que ser por sentencia: la RLS de `movimientos_caja` no tiene políticas de `UPDATE` ni de `DELETE`, así que para el dueño de las tablas un trigger por fila nunca correría. La app recibe antes `42501` por privilegio. `TRUNCATE` no se rechaza: lo usa la limpieza de las pruebas.
    - **Para una migración futura.** Si una migración necesita un `UPDATE` sobre `movimientos_caja`, tiene que desactivar `movimientos_caja_no_cambian` dentro de su propia migración (`ALTER TABLE movimientos_caja DISABLE TRIGGER movimientos_caja_no_cambian`) y volver a activarlo al terminar (`ENABLE TRIGGER`). El dueño de las tablas puede desactivar un trigger; por eso el cambio queda a la vista en la migración y en su revisión, y no en el código de la API.
    - **Transiciones.** El trigger `pagos_transiciones` (`BEFORE UPDATE`, por fila) deja que un pago `PENDIENTE_VERIFICACION` pase a `CONFIRMADO` o a `RECHAZADO` una sola vez. Un pago resuelto no cambia, ni siquiera con un `UPDATE` que no cambia nada, como app o como dueño (`23514`; criterio 6).
  - **Privilegios de `aquagestion_app`** (criterio 2). En `pagos`: `SELECT` e `INSERT`, y `UPDATE` solo de `estado`, `verificado_por`, `verificado_en`, `motivo_rechazo`, `numero_ticket` y `actualizado_en`; sin `DELETE`. Gana además `UPDATE` de `alumnos.estado` y `alumnos.usuario_id` (el paso a `ALUMNO_ACTIVO`) y del ajuste del monto, que desde la 039b vive en `cobros` (`monto_ajustado` y `motivo_ajuste`; antes, en `matriculas`). No puede cambiar el monto, el método, el número de operación, el comprobante, la fecha de operación, el cobro ni el alumno de un pago, ni la `academia_id` de ninguna fila. `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` se ampliaron igual.
  - **Estado de la solicitud.** `estado_solicitud` suma `CONFIRMADA`, que se guarda en la fila (DT-4). `EN_VERIFICACION` y `PAGO_RECHAZADO` se calculan al leer, con el último pago de la matrícula, y los produce la 007b. `estadoVisible` (en JS) y `estadoVisibleSql` (en SQL) aplican la misma regla. Una solicitud `CONFIRMADA` no es activa, y su matrícula está `VIGENTE`, que ocupa cupo del mes. La vista de seguimiento de `CONFIRMADA` no lleva la foto y muestra el método, el monto, la fecha de confirmación y el número de ticket del pago confirmado (criterio 28). El filtro del panel `CONFIRMADAS` (**Confirmadas**) suma la lista.
  - **Permisos** (DT-12, criterio 8). `AJUSTAR_MONTO_COBRO` con `ADMIN: 'TODO'`: la matriz pasa de 25 a 26 filas (criterio 26 de 002). `REGISTRAR_INSCRIPCION_Y_COBRO` (`ADMIN` y `SECRETARIA`) cubre el cobro en efectivo, el ticket y el panel de solicitudes. Hasta la 039a, el ajuste del monto era solo del administrador (RN-25): la secretaria recibía 403 `SIN_PERMISO`. Desde la 039a,
    `AJUSTAR_MONTO_COBRO` es de `ADMIN` y `SECRETARIA` (ver «Lo que construye la historia 039a»).
  - **Módulo `backend/src/modulos/pagos/`.** `pagos.module.ts`, `pagos.controller.ts` (cobro, ajuste y ticket), `cobros.service.ts` (el cobro en efectivo y el ajuste), `ticket.service.ts` y `errores.ts`. Sin Nest: `confirmacion.ts` (`confirmarPagoEnTransaccion`), `bloqueos.ts` (`leerDniDeLaSolicitud` y `bloquearFilasDelCobro`) y `dominio/total.ts` (`totalACobrar`, pura; la 039a lo quita y el total sale de `totalGuardado`). `index.ts` reexporta lo que usarán la 007b, la 010 y la 016. `dominio/numero-operacion.ts` reexporta `normalizarNumeroOperacion`, la misma función de `packages/contratos/src/pagos.ts` que usan la API, la web y las pruebas.
  - **Orden de bloqueos del cobro** (criterio 19; «Orden de bloqueos con la caja» de la 006). Cobro y ajuste toman las mismas filas en el mismo orden, así que se ordenan entre sí (criterio 12). Con `bloquearActorVigente` como primera sentencia: (1) `usuarios`, el actor, con `FOR SHARE`; (2) el bloqueo consultivo `inscripcion-dni:` + academia + DNI, el mismo del envío de la 005 y de la creación de personal (DT-16); (3) `alumnos`, con `FOR UPDATE`, comprobando que su DNI sea el leído; (4) `solicitudes_inscripcion`; (5) `cobros` (desde la 039b); (6) `matriculas` (todas las del cobro, por id); (7) `pagos`; (8) las horas de cupo, con `bloquearHorasParaCupo` en una sola llamada (desde la 038b; antes, las clases con `bloquearClasesParaCupo`; solo el cobro, porque el ajuste no mueve cupo), y «ahora» se lee después de bloquearlas (DT-10); (9) la caja de quien cobra, al final, dentro de `confirmarPagoEnTransaccion` (`registrarIngresoEnCaja` bloquea su caja
  abierta, 030a), y (10) el bloqueo consultivo `'ticket:' || academia_id` para el número de ticket (030a). El DNI se lee antes, sin bloquear, porque el bloqueo consultivo lo necesita; por eso el hash argon2 de la contraseña inicial se calcula antes de abrir la transacción (criterio 23). Después de la caja solo se insertan filas o se actualizan las que la transacción ya bloqueó.
  - **Cobro en efectivo** (criterios 13 a 19; `POST /api/solicitudes/{id}/pago-efectivo`, cuerpo `{ claveIdempotencia, montoMostrado }`, con `cobrarEnEfectivoSchema`, estricto). Responde 201 con `{ pago, solicitud }`, o 200 con lo mismo si la clave ya cobró esa solicitud con el mismo monto: un doble clic o un reintento no crea otro pago, otro movimiento, otro usuario ni otra auditoría, aunque la caja esté cerrada. Los errores salen en el orden del contrato: actor (401), solicitud (404), clave (`CLAVE_YA_USADA`), estado (`SOLICITUD_YA_PAGADA`, `PAGO_EN_VERIFICACION`, `SOLICITUD_NO_COBRABLE`), monto (`MONTO_CAMBIO`, con el total), cupo (`SIN_CUPO`, para un pago rechazado, que la 007a no produce), DNI del personal (`DNI_DEL_PERSONAL`) y, al final, la caja (`SIN_CAJA_ABIERTA` o `CAJA_DE_OTRO_DIA`). Una `PENDIENTE_PAGO` cuya reserva venció mientras el cobro esperaba las clases responde `SOLICITUD_NO_COBRABLE` (estado `VENCIDA`), no `SIN_CUPO`. Si dos cobros chocan a la vez con una restricción única, el cobro se decide otra vez una sola vez con lo que ya confirmó la otra transacción; si sigue el choque, el 409 sale del nombre de la restricción (`SOLICITUD_YA_PAGADA` o `CLAVE_YA_USADA`).
  - **Ajuste del monto** (criterios 11 y 12; `POST /api/solicitudes/{id}/ajuste-monto`; desde la 039a, `ADMIN` y `SECRETARIA`). Cuerpo `{ montoAjustado, motivo }` (`ajustarMontoSchema`): un entero de soles de `"1"` a `"99999"`, sin céntimos, y un motivo de 3 a 200 caracteres. Responde 200 con `{ solicitud }`. Solo se ajusta una solicitud `PENDIENTE_PAGO` (la 007b suma `PAGO_RECHAZADO`); las demás, incluida `CONFIRMADA`, responden 409 `SOLICITUD_NO_AJUSTABLE`. Guarda `monto_ajustado` y `motivo_ajuste` en el cobro (desde la 039b; antes, en la matrícula), sin tocar el cupo, la reserva ni las clases totales (DR-11), y audita `MATRICULA_MONTO_AJUSTADO` (la acción conserva su nombre; desde la 039b, la entidad es `cobro`) con `datosAntes` y `datosDespues` de `{ montoAjustado, total }`. El mismo monto con el mismo motivo responde 200 sin escribir ni auditar.
  - **Total a cobrar** (criterio 10; D-03, HU-19). `totalGuardado` (`matriculas/dominio/cobro.ts`) sale de lo guardado en el cobro (desde la 039b; en la 039a, en la matrícula; antes lo hacía
    `totalACobrar`, en `dominio/total.ts`). Sin ajuste, es el `monto_calculado` que se cotizó al inscribirse, sin volver a calcularlo con el plan. Con ajuste, es el monto ajustado. `totalDelCobro` (`matriculas/dominio/cobro.ts`) lo redondea hacia arriba al sol entero, una sola vez, al final (hasta la
    039a, `calcularTotal`). Todo el camino usa `Decimal`, y el monto del pago, del movimiento de caja, del seguimiento, del panel y del ticket es ese total.
  - **Paso de cliente a alumno** (criterios 20 a 24; HU-04, RN-01, RN-02). Al confirmar el pago, el alumno pasa de `CLIENTE` a `ALUMNO_ACTIVO` con su cuenta: usuario igual a su DNI y contraseña inicial igual a su DNI, con argon2 y el cambio obligatorio en el primer ingreso. La cuenta la crea `UsuariosService.crearEnTransaccion` (rol `ALUMNO`) y se audita `USUARIO_CREADO` con quien confirma. Un cliente sin pago confirmado no tiene cuenta, así que su DNI no entra. Si ya hay un usuario de la academia con ese DNI (personal, DR-1), el cobro responde 409 `DNI_DEL_PERSONAL` y no escribe nada. Del lado del personal, `POST /api/usuarios` (`crearPersonal`) toma el mismo bloqueo consultivo del DNI y responde 409 `DNI_EN_USO` con el DNI de un alumno que no está en `CLIENTE`, o de un cliente con solicitud activa (criterio 22 b).
  - **Ticket interno** (criterios 25 a 27; HU-07, D-09, DR-4). Cada pago `CONFIRMADO` recibe el siguiente `numero_ticket` de su academia (1, 2, 3…) con `coalesce(max(numero_ticket), 0) + 1`, con el bloqueo consultivo `'ticket:' || academia_id` que toma `confirmarPagoEnTransaccion` después de la caja (030a; en la
  007 lo daba la caja única de la academia, DT-13): no hay saltos ni repetidos aunque cobren varias personas a la vez, y el
  índice único es el respaldo. `GET /api/pagos/{id}/ticket` (`REGISTRAR_INSCRIPCION_Y_COBRO`) responde `{ ticket }` (`ticketSchema`, estricto): la academia y su teléfono, el número, la fecha y hora de la confirmación, el alumno (nombres y apellidos, sin DNI), el concepto, el plan, el periodo (desde la 039b; antes, el mes), el método, el número de operación (solo Yape y transferencia), el total, quién cobró y la leyenda fija «Comprobante interno de pago. No es un comprobante electrónico SUNAT» (`LEYENDA_TICKET`). Un pago pendiente o rechazado, de otra academia o con un id que no es UUID responde 404 `NO_ENCONTRADO`. La lectura no escribe ni audita. La página `/panel/pagos/{id}/ticket` lo imprime con estilos para 80 mm y A4 (DT-14): no se genera ningún archivo. `HEAD` sobre `/api/pagos` responde 404 desde la 007b (DT-15).
  - **Recepción sin los límites por conexión** (criterios 33 a 35; DR-20 de 005, DT-11). Una petición pública a `/api/a/{nombreCorto}/…` con límite propio (`LIMITES_PUBLICOS`: lecturas, cotización, envío, consulta y foto) que trae la cookie `aq_sesion` de un `ADMIN` o una `SECRETARIA` activos, sin cambio de contraseña pendiente y de la academia de ese nombre corto, no suma en esos contadores. El middleware (`proteccion-de-prefijos.ts`) lee esa sesión con una variante de `SesionAcademiaService` que no lanza, y la deja en `req.sesionDeRecepcion`. Cualquier otra cookie (ausente, inválida, vencida, de otra versión del token, de otra academia, de un `ENTRENADOR` o un `ALUMNO`, o con el cambio pendiente) cuenta como antes, y ninguna responde 401 ni 403 por la cookie. El envío con esa sesión llama a `bloquearActorVigente` como primera sentencia (401 `NO_AUTENTICADO` si el actor ya no está vigente), no aplica el límite de cinco solicitudes sin pagar, guarda `registrada_por` y audita `SOLICITUD_INSCRIPCION_CREADA` con actor `USUARIO`. Esas solicitudes no cuentan en el límite de reservas de la conexión (el conteo exige `registrada_por IS NULL`). La foto de recepción tampoco cuenta en su regla. El límite del ingreso (002) no cambia.
  - **Ids de la auditoría ordenados** (criterio 59; `backend/src/modulos/auditoria/id-ordenado.ts`). `idDeAuditoriaOrdenado(fechaHora)` da un UUID versión 7: 48 bits con los milisegundos de la fecha de la fila, 12 bits de un contador que no retrocede dentro del proceso y el resto al azar. `insertarEnAuditoriaDeAcademia` lo usa para `auditoria`, así que, leída `ORDER BY fecha_hora, id`, las filas de un mismo milisegundo salen en el orden en que se registraron. `auditoria_plataforma` sigue con `gen_random_uuid()`: es una pregunta técnica abierta para la historia que la lea (spec 007, «Preguntas técnicas para historias futuras»).
    - Una fecha no válida lanza `RangeError` antes de tocar el estado, que no cambia: no es un `Date` con su valor, es `NaN`, es anterior a 1970 o no cabe en 48 bits. La operación falla y su transacción se revierte; las siguientes siguen bien.
    - Un `Date` se reconoce por su ranura interna, leída con `Date.prototype.getTime` capturado al cargar el módulo, y no con `instanceof`. Un `Date` de otro contexto (`vm`), con el prototipo cambiado o de una subclase vale y da su instante. Un `Proxy`, un primitivo o un objeto que solo imita un `Date` se rechazan sin llamar a sus trampas.
    - Modelo de amenaza (criterio 59 e): el código del mismo proceso que modifica objetos nativos de JavaScript queda fuera. El endurecimiento de la ronda 4 lo dificulta, pero no lo garantiza.
  - **Correo después de confirmar** (criterio 51 a; D-08, D-19). Al confirmar un pago, la plantilla `PAGO_CONFIRMADO` se envía con `enviarSinEsperar`, una vez por cada destinatario distinto: el correo del alumno y, si es menor de edad, el de su apoderado. Lleva el nombre de la academia, el código de la solicitud, la dirección de ingreso (`/a/{nombreCorto}/ingresar`) y el aviso de que el usuario y la contraseña inicial son el DNI. No lleva el DNI ni el token. Si la transacción falla o el cobro es un reintento (200), no se envía nada.
  - **Semilla** (criterio 57). En `delfines`, la solicitud `AQ-SM0001` (DNI `20000001`) tiene un ajuste de monto de ejemplo con su motivo: el total es S/ 60.00, frente al `monto_calculado` de S/ 80.00. Se escribe en el cobro (desde la 039b; antes, en la matrícula) sin pasar por la API, y solo si el cobro no tiene ajuste y su matrícula sigue `RESERVADA` sin cambios, así que repetir la semilla no lo duplica ni pisa un ajuste del administrador. **No escribe auditoría** (`MATRICULA_MONTO_AJUSTADO`), como el resto de los datos de ejemplo: la auditoría registra lo que hacen las personas por la API. En la 007a no se siembran pagos (el Yape pendiente de ejemplo es de la 007b, más abajo), y `tiburones` queda sin pagos. La prueba no protegida de la semilla está en `backend/test/integracion/semilla/semilla-ajuste-pagos.test.ts`.
  - **Lo que todavía no trae.** El carnet (008); las renovaciones y las mensualidades (010); los descuentos (015); los cobros de clases particulares (016). La facturación SUNAT es el último módulo (D-09).
  - **Riesgos aceptados** (spec 007, «Riesgos aceptados», y plan, «Riesgos»). La contraseña inicial es el DNI (RN-02): quien lo conozca puede entrar antes que el alumno, y lo limitan el cambio obligatorio, el bloqueo por intentos y el restablecimiento por la secretaria. `USUARIO_CREADO` guarda el DNI como usuario, también el de un menor; la auditoría es interna de la academia y el DNI es el usuario (RN-02). El ticket no tiene valor tributario hasta el módulo de facturación (D-09), y la leyenda lo dice. Un correo que no llega no se reintenta, como en la 005: el cliente ve el estado en su enlace. El cobro toma la caja al final, así que la caja serializa los cobros de la academia (riesgo ya aceptado en la 006). El middleware lee la sesión de recepción en las rutas públicas: una consulta más por petición con cookie válida. Un código del mismo proceso que modifica objetos nativos queda fuera del modelo de amenaza del id de la auditoría (criterio 59 e).

- **Lo que construye la historia 007b** (Yape y transferencia; criterios 36 a 53 de `specs/007-pagos/spec.md`, las partes [007b] de los criterios 11, 15, 18, 21 y 28 a 32, y el criterio 60, que añadió la ronda 1 del ataque). Sin migraciones: todo cabe en la tabla `pagos` de la 007a.
  - **Subida pública del comprobante** (`comprobante.controller.ts` y `comprobante.service.ts`). `PUT /api/a/{nombreCorto}/solicitudes/comprobante`, sin sesión: el token de la solicitud va en la cabecera `X-Token-Solicitud`, nunca en la dirección; los datos del pago, en `X-Pago-Datos` (JSON); la imagen, como cuerpo binario. `recodificarImagen` (con `sharp`) la vuelve a codificar sin metadatos antes de guardarla con `AlmacenArchivos`. Con un comprobante la reserva no vence (`reserva_vence_en = NULL`), y la subida bloquea siempre las clases de la matrícula antes de decidir (criterio 60).
  - **Bandeja y comprobante** (criterios 45 y 46). `GET /api/pagos/pendientes` (`listarPendientes`, en `verificacion.service.ts`) lista los pagos `PENDIENTE_VERIFICACION` del más antiguo al más nuevo, como mucho 200 (`TOPE_DE_LA_BANDEJA`). `GET /api/pagos/{id}/comprobante` devuelve la imagen de un pago de Yape o transferencia. `HEAD` sobre `/api/pagos` responde 404 (`PREFIJOS_SIN_HEAD`, en `caja/head-sin-ruta.ts`).
  - **Aprobar y rechazar** (criterios 47 a 52; `POST /api/pagos/{id}/aprobacion` y `POST /api/pagos/{id}/rechazo`, en `verificacion.service.ts`). Aprobar llama a `confirmarPagoEnTransaccion` con el método real del pago: el ingreso entra a la caja abierta de hoy y no suma al efectivo (D-04). Audita `PAGO_APROBADO`. Rechazar libera el cupo, audita `PAGO_RECHAZADO` y no necesita caja. Los bloqueos son los de `bloquearFilasDelPago` (`bloqueos.ts`), que parte del DNI leído desde el pago con `leerDatosDelPago`; en la aprobación, la caja va al final.
  - **Correos** (criterio 51 a y b; `avisos.ts`). `avisarPagoConfirmado` y `avisarPagoRechazado` se envían después de confirmar la transacción, una vez por cada destinatario (el alumno y, si es menor, su apoderado), sin DNI ni token.
  - **Datos de pago** (criterio 53). Seis claves de configuración de la academia: `yape_numero`, `yape_titular`, `transferencia_banco`, `transferencia_cuenta`, `transferencia_cci` y `transferencia_titular` (`packages/contratos/src/configuracion.ts`). El seguimiento solo muestra los que tienen valor.
  - **Estados** (criterios 28 a 32). `EN_VERIFICACION` y `PAGO_RECHAZADO` en el seguimiento, el panel, la cancelación, la foto, el cobro en efectivo y el ajuste del monto, que solo admite `PENDIENTE_PAGO` y `PAGO_RECHAZADO`.
  - **Lo que todavía no trae.** La web no ofrece cancelar ni ajustar una solicitud con `PAGO_RECHAZADO`, aunque la API lo permite. El resto de la deuda de la 007b está en `specs/backlog.md`, en la nota de la 007.

- **Lo que construye la historia 008a** (carnet digital y QR; criterios 1 a 21 de `specs/008-carnet-qr/spec.md`, en la entrega 008a). Migración `20261125180000_carnet_qr` (en `backend/prisma/migrations/`), el módulo `backend/src/modulos/alumnos/`, el contenido del QR en `packages/contratos/src/carnet.ts` y las pantallas de `frontend/src/modulos/carnet/` y `frontend/src/modulos/alumnos/`. No hay tabla nueva: el token vive en `alumnos`.
  - **Columnas del token** (criterio 1). `alumnos.qr_token` (`text`: 43 caracteres de base64url, es decir, 32 bytes al azar), `alumnos.qr_generado_en` (`timestamptz(3)`) y `alumnos.qr_clave_idempotencia` (`uuid`, la clave de la última regeneración). Tres `CHECK` valen también para el dueño de las tablas: `alumnos_qr_formato` (el token tiene exactamente esa forma), `alumnos_qr_con_fecha` (el token y su fecha están los dos o ninguno) y `alumnos_cliente_sin_qr` (un `CLIENTE` no tiene token, RN-05). El índice único `alumnos_academia_id_qr_token_key`, sobre `(academia_id, qr_token)`, hace que el token sea único dentro de cada academia.
  - **Relleno y privilegios.** La migración da un token a cada alumno que ya existía y no es `CLIENTE` (DT-3), academia por academia y con su contexto, para que la RLS no deje filas sin tocar. `aquagestion_app` solo tiene `UPDATE` de las tres columnas: `PRIVILEGIOS_APP` (`backend/src/infraestructura/prisma/privilegios-app.ts`) y `scripts/lib/rol-app.mjs` lo reflejan, y sus pruebas lo comprueban.
  - **Generación al confirmar** (criterios 2 y 3). El token nace en el paso 5 de `confirmarPagoEnTransaccion` (`backend/src/modulos/pagos/confirmacion.ts`), cuando un `CLIENTE` pasa a alumno: con el cobro en efectivo o con la aprobación de Yape o transferencia, en la misma transacción que el pago y su ingreso de caja. Lo da `nuevoTokenQr()` (`alumnos/dominio/token-qr.ts`, `randomBytes(32)` en base64url). Una renovación no lo toca, y un cliente sin pago confirmado no tiene QR.
  - **Contenido del QR** (criterio 3). El texto del QR es `AQ1:` más el token, 47 caracteres: `PREFIJO_QR` (`'AQ1:'`), `contenidoQr(token)`, `tokenDelContenidoQr(texto)`, que devuelve el token solo si el texto tiene exactamente esa forma y `null` si no, y `PATRON_TOKEN_QR`. `OPCIONES_QR` (corrección M, margen 4) las usan la web (`QrDelCarnet`) y el PDF, para que el mismo texto dé el mismo QR (DT-5). **La 009 leerá el QR con `tokenDelContenidoQr` y buscará por `(academia_id, qr_token)` en la academia de la sesión**, nunca en la de la dirección.
  - **Rutas y permisos** (criterios 4 a 6, 13, 16 y 18). `GET /api/alumnos/{id}/carnet`, `GET /api/alumnos/{id}/carnet/pdf` y `POST /api/alumnos/buscar`: `VER_CARNET` con alcance `TODO` (administrador y secretaria). `GET /api/mi-carnet` y `GET /api/mi-carnet/pdf`: `VER_CARNET` con alcance `PROPIO` (alumno), sin ningún id, porque la academia y la persona salen de la sesión. `POST /api/alumnos/{id}/carnet/qr`: `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria). `exigirAlcanceDelCarnet` (`alumnos/alcance.ts`) exige que la celda sea la de la ruta antes de cualquier lectura. Un id que no es UUID, que no existe, que es de otra academia o que es de un `CLIENTE` responde el mismo 404 `NO_ENCONTRADO`. `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`) suma `/alumnos` y `/mi-carnet` a `/cajas` y `/pagos`, así que `HEAD` responde 404 ahí.
  - **Carnet y PDF** (criterios 4 a 12; `alumnos/carnet.service.ts` y `alumnos/pdf/carnet-pdf.ts`). `leer` es una lectura en una transacción sin bloqueos: trae al alumno (nunca un `CLIENTE`), el nombre de la academia, sus matrículas `VIGENTE` y `FINALIZADA` con su plan y sus clases, y el QR. La foto se lee del almacén **después** de cerrar la transacción (DT-6); si no se puede leer, el carnet sale sin foto y el registro guarda un aviso con el tipo del error (DT-13). La respuesta pasa por `carnetSchema`, que es estricto. El PDF (`pdfkit`) es una hoja A4 con la tarjeta de 85,6 × 54 mm y el QR de `qrcode` con `OPCIONES_QR`. Se arma en memoria al descargarlo y no se guarda. Sus metadatos son el título y la fecha de creación, sin nombres, DNI ni token.
  - **Regeneración** (criterios 13 a 15; `CarnetService.regenerar`). En una transacción: `bloquearActorVigente`, la fila del alumno con `FOR UPDATE`, un token nuevo distinto del anterior, la clave en `qr_clave_idempotencia` y la auditoría `CARNET_QR_REGENERADO`, con el motivo (de 3 a 200 caracteres), la fecha del QR antes y después, y la IP. Con la misma clave que la última regeneración no escribe ni audita: responde 200 con el carnet tal como está, así que un doble clic no inutiliza el carnet recién impreso (DT-7). El carnet de la respuesta se lee después de confirmar. No hay correo.
  - **Búsqueda** (criterio 16; `POST /api/alumnos/buscar`, `alumnos/busqueda.service.ts`). El texto va en el cuerpo, nunca en la dirección. Con exactamente 8 dígitos busca ese DNI; si no, busca el texto dentro de «nombres apellidos» y de «apellidos nombres», sin distinguir mayúsculas, con `%`, `_` y `\` como texto (`escaparParaLike`). Devuelve como mucho 20 alumnos y `hayMas`. Solo busca alumnos, no `CLIENTE`, y no registra el texto buscado ni audita. Desde la 025a, la pantalla «Alumnos» usa la lista de `POST /api/alumnos/lista` (ver «Lo que construye la historia 025a»); esta búsqueda sigue para la asistencia, y su prueba protegida no cambia.
  - **El token fuera de la auditoría, los registros y las direcciones** (criterio 17). La auditoría de la regeneración guarda solo la fecha del QR anterior y la de la nueva; el token no aparece en ninguna dirección ni en el registro técnico.
  - **Lo que todavía no trae.** La lectura del QR en la entrada (009). La foto desde el panel y con la cámara la trae la 008b (abajo), y la asistencia del alumno en su panel, la 011 (ver «Lo que construye la historia 011»). La deuda de la 008a está en `specs/backlog.md`, en la nota de la 008.

- **Lo que construye la historia 008b** (foto desde el panel y cámara; criterios 22 a 29 de `specs/008-carnet-qr/spec.md`, en la entrega 008b). Sin migraciones ni dependencias nuevas. Las dos rutas están en `backend/src/modulos/alumnos/foto-alumno.service.ts` y `backend/src/modulos/inscripciones/foto-panel.service.ts`; la función común, en `backend/src/modulos/inscripciones/foto-del-alumno.ts`; el lector binario, en `backend/src/comun/http/cuerpo-imagen.ts`, y las pantallas, en `frontend/src/modulos/foto/`.
  - **Las dos rutas** (criterios 22 y 23). `PUT /api/alumnos/{id}/foto` y `PUT /api/solicitudes/{id}/foto`, con `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria), cuerpo binario `image/jpeg` o `image/png`, 204 sin cuerpo y `Cache-Control: no-store` (el middleware de las rutas de academia). La del alumno vale para cualquier alumno de la academia que no sea `CLIENTE`, en cualquier estado. La de la solicitud guarda la foto del alumno de la solicitud si la solicitud admite foto como la pública (`PENDIENTE_PAGO`, `EN_VERIFICACION` o `PAGO_RECHAZADO`) o si está `CONFIRMADA` y el alumno ya no es `CLIENTE`; `VENCIDA` y `CANCELADA` responden 409 `SOLICITUD_NO_EDITABLE`. Una solicitud vieja sin matrícula responde 409 y no 404: la lectura previa usa `LEFT JOIN LATERAL` a la matrícula (DT-17). Un `{id}` que no es UUID o es de otra academia responde 404 `NO_ENCONTRADO`.
  - **El orden de las comprobaciones** (criterio 24). La sesión, la academia activa, el cambio de contraseña pendiente y el permiso responden 401 o 403 sin leer el cuerpo: lo hacen el middleware de acceso de academia y el lector binario, que solo lee el cuerpo si la sesión tiene `REGISTRAR_INSCRIPCION_Y_COBRO`. Después, el lector decide el tipo y la codificación (400 `IMAGEN_NO_VALIDA`) y el tamaño (413 `CARGA_EXCESIVA`, por `Content-Length` o al pasar el límite de 5 MB). El servicio sigue con el actor vigente (401), el alumno o la solicitud (404 `NO_ENCONTRADO`), el 409 de la solicitud y la imagen (400). Estas rutas no cuentan en `LIMITES_PUBLICOS`, y el lector JSON no las toca.
  - **La función común** (criterios 25 y 26; DT-10 y DT-16). `reemplazarFotoDelAlumno` la usan la ruta pública y las dos del panel. Primero, una transacción corta comprueba el actor y el alumno o la solicitud, sin tocar archivos. Después, fuera de transacción, la imagen se recodifica como JPEG sin metadatos (`recodificarImagen`) y se guarda con la clave `academias/{academiaId}/alumnos/{alumnoId}/foto-{uuid}.jpg`. En la transacción de escritura, `confirmar(tx)` bloquea, lee «ahora» después de los bloqueos y devuelve la clave anterior; luego se guardan `foto_clave` y `actualizado_en`, y se audita. Después de confirmar se borra el archivo anterior. Un rechazo propio de la transacción (401, 404 o 409) borra el archivo nuevo; ante una confirmación incierta se relee `foto_clave` con `FOR SHARE`, con espera máxima de 5 s, antes de borrar nada (criterios 61 y 64 de 005). Un borrado que falla deja un `warn` y la respuesta sigue siendo 204.
  - **Orden de bloqueos** (criterio 26 c; DT-14). La foto de la solicitud toma `alumnos` y después `solicitudes_inscripcion`. La cancelación de la 005b (`SolicitudesService.cancelar`) toma ahora también `alumnos` antes que la solicitud: `bloquearActorVigente`, `alumnos`, `solicitudes_inscripcion`, `matriculas`, `pagos` y, desde la 038b, `cupos_por_hora` (`bloquearHorasParaCupo`; antes, `clases`). Así, una subida a una solicitud que se cancela a la vez responde 409 y no deja archivo nuevo.
  - **Auditoría** (criterio 27; DT-15). Cada subida correcta del panel audita una sola entrada `ALUMNO_FOTO_ACTUALIZADA` (entidad `alumno`, con `datosAntes: { tieneFoto }` y `datosDespues: { tieneFoto: true, origen }`), con `origen` `PANEL_ALUMNO` o `PANEL_SOLICITUD`. `origen` va en `datosDespues` porque la tabla `auditoria` no tiene esa columna. Nunca guarda la imagen, la clave ni el DNI. La foto pública sigue sin auditarse (criterio 37 de 005).
  - **Las pantallas** (criterio 28; DT-11). `DialogoFoto` está en el carnet del alumno (`/panel/alumnos/{id}`, «Cambiar foto» o «Agregar foto») y en las tarjetas de solicitudes activas y confirmadas (`/panel/solicitudes`, «Agregar la foto»). Ofrece «Elegir un archivo» (`CampoFoto`) o «Usar la cámara» (`CapturaCamara`, con `getUserMedia` y `canvas` y un JPEG de calidad 0,9; «Tomar foto», «Volver a tomar» y «Usar esta foto»). La cámara se apaga al cerrar el diálogo, al cambiar de opción y al desmontarse. Sin permiso, sin cámara o fuera de `localhost` o HTTPS avisa y deja la opción del archivo.
  - **Lo que todavía no trae.** La deuda de la 008b está en `specs/backlog.md`: R1-1 y R1-2, medias y a resolver antes de producción; R1-3 y R1-4, bajas, y los menores de la revisión. La lectura del QR en la entrada (009) sigue pendiente, y la asistencia del alumno en su panel la trae la 011.

- **Lo que construye la historia 009a** (marcado por QR y manual; criterios 1 a 21 de `specs/009-asistencia/spec.md`, en la entrega 009a). Migración `20261125190000_asistencias` (en `backend/prisma/migrations/`), el módulo `backend/src/modulos/asistencia/`, los contratos de `packages/contratos/src/asistencia.ts`, la pantalla de `frontend/src/modulos/asistencia/` y la función `leerFotoComoData`, que el carnet tenía dentro de su servicio y ahora está en `backend/src/modulos/alumnos/foto-como-data.ts` sin cambiar lo que muestra el carnet. La web suma la dependencia `html5-qrcode`, que se carga solo al encender la cámara.
  - **Tabla `asistencias` con RLS.** Cada fila lleva `academia_id`. La RLS está activada y forzada, con dos políticas de la forma de 001: `asistencias_leer` (`SELECT`) y `asistencias_crear` (`INSERT`), ambas con `academia_id = app_academia_actual()`. No hay política de `UPDATE` ni de `DELETE`: una asistencia no cambia ni se borra. Los tipos son `metodo_asistencia` (`QR`, `MANUAL`), `tipo_asistencia` (`NORMAL`, `RECUPERACION`, `FUERA_HORARIO`, `PARTICULAR`; la 009a solo escribe `NORMAL`, DT-6) y `estado_llegada` (`PUNTUAL`, `TARDE`).
  - **Invariantes en la base** (criterio 1; valen también para el dueño de las tablas). `CHECK`: `asistencias_fecha_de_lima` (la `fecha` es la de Lima de `llegada_en`), `asistencias_registro_despues` (`registrado_en` no es anterior a `llegada_en`) y `asistencias_posterior_coherente` (un registro posterior de la 009b es manual y lleva motivo de 3 a 200 caracteres; una asistencia normal no lleva motivo). Únicos: `asistencias_un_dia_key` (un alumno por día de Lima, salvo las particulares; RN-16), `asistencias_academia_id_clave_idempotencia_key` (una clave por academia), y `(academia_id, id)` y `(academia_id, id, alumno_id, fecha)`, para las llaves de la 009b. Las llaves compuestas hacen que la matrícula sea del mismo alumno y que la clase sea de la misma academia.
  - **Privilegios de `aquagestion_app`** (criterio 1). `SELECT` e `INSERT` en `asistencias`, sin `UPDATE` ni `DELETE`, y `UPDATE (clases_usadas)` en `matriculas`, porque cada asistencia descuenta una clase en su misma transacción. `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` se ampliaron igual.
  - **Ventana y puntualidad** (criterios 9, 10 y 20; D-16, D-11, DT-3). `ventanaDeLaClase` (`backend/src/modulos/asistencia/dominio/ventana.ts`) devuelve `[inicio, fin)` en America/Lima: la clase de 18:00 a 19:00 admite 18:59:59.999 y no 19:00:00.000. `estadoDeLlegada` (`dominio/llegada.ts`) trunca la llegada al minuto y la compara con el inicio más la tolerancia de la academia: con 10 minutos, 18:10:59.999 es `PUNTUAL` y 18:11:00.000 es `TARDE`. La tolerancia la lee `leerConfiguracion(tx)` dentro de la transacción, sin caché.
  - **Orden de validaciones** (criterio 7). `decidirMarcado` (`dominio/validaciones.ts`, pura) decide con la primera que falla: alumno inactivo (`ALUMNO_INACTIVO`, roja); ya marcó hoy (`ASISTENCIA_YA_REGISTRADA`, amarilla); pago en verificación (`PAGO_EN_VERIFICACION`, roja); sin matrícula del día (`MENSUALIDAD_NO_VIGENTE`, roja); sin clases restantes (`SIN_CLASES_RESTANTES`, roja); sin clase hoy o fuera de la ventana (`FUERA_DE_HORARIO`, amarilla); y ocurrencia no incluida en la mensualidad (`CLASE_NO_INCLUIDA`, amarilla: la clase empezó antes de crear la matrícula, DT-14). Antes van, dentro de la transacción, el actor vigente (401), el QR o el alumno (404) y la clave ya usada (200, o 409 `CLAVE_YA_USADA`). Cada rechazo es un 409 con `detalles` que cumplen `rechazoAsistenciaSchema`; no escribe ni audita.
  - **Transacción y orden de bloqueos** (criterio 14). `MarcadoService.marcar` hace una transacción de la academia (`conAcademia`), en este orden: (1) `bloquearActorVigente`; (2) el alumno con `FOR SHARE`, por token (solo `tokenDelContenidoQr` y `(academia_id, qr_token)`, DT-4) o por id; (3) la clave ya usada; (4) la matrícula del día con `FOR UPDATE` (DT-5), buscada con un «ahora» provisional, y con ella tomada, la clave se vuelve a mirar (DT-17); (5) «ahora» después de todos los bloqueos (DT-16), la tolerancia, la asistencia de hoy, el pago en verificación, la clase del día y `decidirMarcado`; (6) si registra, el `INSERT` de la asistencia y el `UPDATE` de `clases_usadas`. No hay `FOR UPDATE` sobre `clases`, porque la asistencia no mueve cupo; el `INSERT` sí toma el bloqueo de llave foránea sobre la clase, y ahí está la falla R1-2 de la ronda 1, que se corrige en la 009b. La foto se lee después de cerrar la transacción (DT-11).
  - **Choques** (criterios 12 y 13). Un choque de `asistencias_un_dia_key` o de la clave se reconoce por el nombre de la restricción, después del `ROLLBACK`, y se vuelve a decidir con lo que ya se confirmó: hasta 2 intentos (DT-17). Una clave usada por otro alumno responde 409 `CLAVE_YA_USADA`; la misma clave del mismo alumno responde 200 con `repetida: true`.
  - **Rutas** (criterios 2, 5, 6 y 18). `POST /api/asistencias/qr` (`registrarAsistenciaQrSchema`) y `POST /api/asistencias/manual` (`registrarAsistenciaManualSchema`), con `REGISTRAR_ASISTENCIA` (administrador y secretaria), responden 201 con `resultadoAsistenciaSchema`, o 200 con el mismo cuerpo y `repetida: true`. El token y el contenido del QR nunca van en la dirección. `HEAD` sobre `/api/asistencias` responde 404: `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`) suma `/asistencias`.
  - **Respuesta** (criterios 15 y 17). `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema` son estrictos y no llevan DNI, token, contenido del QR, fecha de nacimiento, datos médicos, apoderado ni `foto_clave`. La foto va como `data:image/jpeg;base64,…`, o como `null` si no se puede leer.
  - **Lo que todavía no trae.** El registro de faltas, el registro posterior y la consulta del mes (009b); las recuperaciones (018), las clases particulares (016) y la asistencia en otro horario (020). La asistencia del alumno en su panel la trae la 011. La deuda de la 009a está en `specs/backlog.md`.

- **Lo que construye la historia 009b** (faltas, registro posterior y consulta del mes; criterios 22 a 37 de `specs/009-asistencia/spec.md`, en la entrega 009b). Migraciones `20261126120000_inasistencias` y `20261126130000_inasistencias_unico_id` (en `backend/prisma/migrations/`); el servicio y la tarea de faltas, `FaltasService` y `FaltasTarea`, en `backend/src/modulos/asistencia/` (con `TareasAsistenciaModule`); el registro posterior en `MarcadoService`; la consulta del mes en `consulta.service.ts` y `consulta.controller.ts`; la dependencia `@nestjs/schedule`; y, en la web, la sección «Asistencia» y el diálogo del registro posterior, en `frontend/src/modulos/alumnos/` (`AsistenciaDelMes.tsx` y `DialogoAsistenciaPosterior.tsx`).
  - **Tabla `inasistencias`, con su trigger y su RLS** (criterio 22; DT-8). Una fila por falta: el alumno, la matrícula, la clase, la fecha, `registrada_en` y, cuando un registro posterior la cubre, `asistencia_id` y `cubierta_en`. Las llaves compuestas con `academia_id` apuntan a `alumnos`, `matriculas`, `clases` y `asistencias (academia_id, id, alumno_id, fecha)`: una falta solo la cubre una asistencia del mismo alumno y del mismo día. Únicos: `inasistencias_una_por_clase_key`, sobre `(academia_id, alumno_id, clase_id, fecha)` (desde la 038a, `inasistencias_una_por_hora_key`, sobre `(academia_id, alumno_id, fecha, hora_inicio)`, y `clase_id` admite nulos), y `inasistencias_academia_id_id_key`, sobre `(academia_id, id)`, que va en la migración aparte `20261126130000_inasistencias_unico_id` porque la primera ya estaba aplicada. El `CHECK inasistencias_cubierta_coherente` exige que `asistencia_id` y `cubierta_en` sean nulos a la vez o no nulos a la vez. El trigger `inasistencias_se_cubre_una_vez` (`BEFORE UPDATE`, por fila) deja pasar solo la cobertura, de nulos a no nulos: cualquier otro `UPDATE`, también uno que no cambia nada, responde 23514, y eso vale también para el dueño de las tablas. La RLS está activada y forzada, con `inasistencias_leer`, `inasistencias_crear` e `inasistencias_cubrir`, y sin `DELETE`: el rol de la API tiene `SELECT`, `INSERT` y `UPDATE (asistencia_id, cubierta_en)`.
  - **La tarea de faltas** (criterios 23 a 27 y 33; DR-1, DR-4, DT-9). `FaltasTarea` llama a `FaltasService.registrarFaltas` cada 5 minutos (`0 */5 * * * *`) y una vez al arrancar, sin que el arranque espere a la tarea. Una vuelta lee las academias `ACTIVA` con `comoPlataforma` y cierra esa transacción; una suspendida no se procesa. Después hay un `conAcademia` por academia, una tras otra. Cada una empieza con `pg_try_advisory_xact_lock('faltas:' || academia)`: si otra instancia la tiene, la academia se salta en esa vuelta y no se espera. La ventana son ayer y hoy en America/Lima, y una ocurrencia cuenta cuando su fin ya pasó (al terminar la clase, sin espera). Hay una falta por cada alumno con matrícula `VIGENTE` o `FINALIZADA` del mes, con la clase ese día, incluida en la mensualidad (empieza después de crear la matrícula) y que no empieza antes de confirmarse su pago, sin asistencia ese día (salvo las particulares), con clases restantes y no `INACTIVO`. La falta no descuenta clases. Volver a correr la vuelta no crea nada (`ON CONFLICT ON CONSTRAINT inasistencias_una_por_clase_key DO NOTHING`; desde la 038a, `inasistencias_una_por_hora_key`, y también en un horario sin clase). Un error en una academia se registra sin datos de alumnos, y la vuelta sigue con las demás. Cada academia procesada deja un `info` «Faltas registradas» con su id y la cantidad, después de confirmar su transacción.
  - **Orden de bloqueos de la tarea** (criterio 27). Primero, las filas de los alumnos candidatos con `FOR KEY SHARE`, ordenadas por id; después, sus matrículas con `FOR UPDATE`, ordenadas por id; y el `INSERT`, que evalúa otra vez las condiciones con lo ya confirmado. Así, un registro posterior y la tarea sobre el mismo alumno y día terminan sin falta o con la falta cubierta, en cualquier orden. Con una sola instancia no hay excepciones; con relojes desfasados entre varias, queda la falla F1 de la deuda de la 009b (`specs/backlog.md`).
  - **`TAREAS_PROGRAMADAS`** (criterio 33; DT-28 y DT-30). `activas` (por defecto) o `inactivas`; otro valor impide arrancar la API (`validarEntorno`). `AppModule` carga `ScheduleModule.forRoot()` y `TareasAsistenciaModule` solo con `activas`; con `inactivas` no hay ningún `CronJob`. Las pruebas de integración llaman a `registrarFaltas` con un instante fijo, y la API de la E2E corre con `inactivas`. La línea está comentada en `.env.example`.
  - **Registro posterior y su auditoría** (criterios 28 a 30 y 36; D-16, DR-2). `POST /api/asistencias/posterior`, con `REGISTRAR_ASISTENCIA` y el cuerpo `registrarAsistenciaPosteriorSchema` (estricto), usa el caso de uso del marcado con la fecha D en lugar de hoy. `decidirPosterior` (`dominio/validaciones.ts`) decide con la primera validación que falla, en este orden: fecha del mes en curso y no posterior a hoy (`FECHA_NO_PERMITIDA`); alumno inactivo; asistencia ya registrada ese día; matrícula de ese día (`MENSUALIDAD_NO_VIGENTE`); clases restantes; clase ese día (`FUERA_DE_HORARIO`); clase terminada (`CLASE_NO_TERMINADA`); hora de llegada dentro de `[inicio, fin)` (`HORA_FUERA_DE_LA_CLASE`); y clase incluida en la mensualidad (`CLASE_NO_INCLUIDA`). Los tres códigos nuevos son de alerta `AMARILLA` (DT-23). Si registra, inserta la asistencia con `metodo` `MANUAL` y `registro_posterior` `true`, descuenta una clase y, si hay falta de esa clase y fecha (desde la 038a, de esa hora), la cubre en la misma transacción. Responde 201 con `registroPosterior: true`; con la misma clave del mismo alumno y tipo, 200 con `repetida: true`, y con otro alumno o tipo, 409 `CLAVE_YA_USADA`. Cada 201 escribe `ASISTENCIA_POSTERIOR_REGISTRADA` en la auditoría, con quién, cuándo, el motivo, la IP y los datos de la asistencia, sin DNI, nombres ni datos médicos; un reintento y un rechazo no auditan. El marcado normal y las faltas no se auditan (DT-10).
  - **Consulta del mes** (criterio 31). `GET /api/alumnos/{id}/asistencias?mes=AAAA-MM`, con `VER_REPORTES_ASISTENCIA` y alcance `TODO` (administrador y secretaria). El entrenador (`SUS_CLASES`) y el alumno (`PROPIO`) reciben 403 `SIN_PERMISO`, porque sus vistas son de la 012 y la 011. Sin `mes`, es el mes en curso de Lima; un `mes` con otra forma o fuera de 2000-01 a 9999-12 responde 400. Responde `asistenciaDelMesSchema`: la matrícula del mes (`VIGENTE` o `FINALIZADA`, o `null`) y los registros por fecha, con las asistencias (y si cubren una falta) y las faltas sin cubrir. Sin DNI ni motivo; no escribe, no bloquea y no audita.
  - **Orden de bloqueos del marcado y del registro posterior con clases `FOR KEY SHARE`** (criterios 14 y 37; DT-16, DT-17 y DT-22). Entre la matrícula y «ahora», el marcado y el registro posterior toman, en este orden: (1) el actor; (2) el alumno con `FOR SHARE`; (3) la clave ya usada; (4) la matrícula del día con `FOR UPDATE` y, con ella tomada, la clave otra vez; (5) las clases de esa matrícula con `FOR KEY SHARE`, en una sola sentencia sobre `clases` ordenada por id (`bloquearClasesDeLaMatricula`); (6) en el posterior, la falta del día con `FOR UPDATE`; (7) «ahora», leído después de todos los bloqueos. Nunca se bloquea `clases` con `FOR UPDATE` ni con `FOR SHARE`. Hasta la 038b, un cobro que la tenía (`bloquearClasesParaCupo`) hacía esperar al marcado; desde la 038b el cupo se bloquea en `cupos_por_hora` y el marcado solo espera a quien tiene la clase (agenda, otro horario o `PATCH`). Si la espera cruza el fin de la clase, responde 409 `FUERA_DE_HORARIO` sin escribir. Sin matrícula del día no se bloquea ninguna clase. Es la corrección de R1-2 de la ronda 1 de la 009a.
  - **Web** (criterio 32). La sección «Asistencia» de `/panel/alumnos/{id}` muestra el mes en curso o el anterior. El botón «Registrar asistencia posterior» aparece solo a quien tiene `REGISTRAR_ASISTENCIA` y solo en el mes en curso. El diálogo manda una `claveIdempotencia` nueva cada vez que se abre y valida con el mismo esquema que la API; las reglas las decide la API, y la web solo muestra sus rechazos.
  - **Lo que todavía no trae.** La asistencia del entrenador (012); las recuperaciones (018), las clases particulares (016), la asistencia en otro horario (020) y el día de cierre (017). La asistencia en el panel del alumno y del apoderado la trae la 011. La deuda de la 009b está en `specs/backlog.md`.

- **Lo que construye la historia 010a** (renovación con prioridad; criterios 1 a 23, 44 y 45 de `specs/010-mensualidades/spec.md`, en la entrega 010a). Migración `20261126140000_renovaciones` (en `backend/prisma/migrations/`), que solo agrega un `CHECK`; el módulo `backend/src/modulos/mensualidades/`; los contratos de `packages/contratos/src/mensualidades.ts`; el `solicitud: null` de la bandeja de pagos, y las pantallas de `frontend/src/modulos/mensualidades/`. Sin tablas, privilegios, dependencias ni variables nuevas.
  - **El `CHECK` de la migración** (criterio 1; DT-2, DT-11). `matriculas_renovacion_sin_vencimiento`: `solicitud_id IS NOT NULL OR reserva_vence_en IS NULL`. Una matrícula sin solicitud (una renovación) nunca lleva reserva temporal, y la regla vale también para el dueño de las tablas. La app ya inserta matrículas sin solicitud, así que la restricción no pide nada más. Desde la 039b el `CHECK` se borra: lo cubre el disparador `cobros_completos` (solo un cobro con solicitud tiene matrículas con vencimiento).
  - **Ventana y meses** (criterio 3; DR-2, DR-4). `ventanaDeRenovacion` (`mensualidades/dominio/ventana.ts`, pura y en America/Lima) da los últimos `diasPrioridadRenovacion` días del mes en curso (5 por defecto; de 1 a 15, en la configuración). `mesesPermitidos` da el mes en curso (la renovación tardía, DR-4) y, dentro de la ventana, el mes siguiente. El «ahora» se lee después de los bloqueos.
  - **Reservas de prioridad, calculadas al leer** (criterio 9; D-06, DT-3, DT-4). Hasta la 038b, `contarReservasDePrioridad` (`matriculas/ocupacion.ts`) contaba, por clase, los titulares: alumnos que no son `CLIENTE`, con una matrícula `VIGENTE` del mes en curso que incluye la clase y sin matrícula del mes siguiente que ocupe cupo. Desde la 038b, `contarReservasDePrioridadPorHora` (`matriculas/ocupacion-por-hora.ts`) cuenta lo mismo por día y hora, sin importar el nivel (criterio 22 de 038b). No se guardan: el día 1 dejan de existir solas. `clasesDeLaTitularidad` ya no está en el código; su condición pasó a la hora (DR-12).
  - **Regla del cupo libre** (criterios 44 y 45; ataques de las rondas 1 y 2; hasta la 038b, con el aforo de la clase; desde ella, con el cupo de la hora). `cupoLibre` (`mensualidades/dominio/cupo.ts`): en el mes en curso, `aforo − ocupación`; en el mes siguiente, un titular tiene `aforo − ocupación` (las reservas no le restan: compite solo con los demás titulares, y gana el primero que llega), y quien no es titular tiene `aforo − ocupación − reservas`. Nunca se pasa del aforo. Una matrícula de M en verificación no da prioridad; una renovación de M+1 en verificación sí ocupa cupo en M+1, y su alumno deja de ser titular.
  - **Un solo núcleo para el registro** (criterios 8, 12 y 13; DT-22). `nucleo.ts` sirve al efectivo y al comprobante. Orden de bloqueos: `bloquearActorVigente`, el bloqueo consultivo del DNI, el alumno con `FOR UPDATE`, sus matrículas con `FOR UPDATE` (todas, DT-22), `bloquearHorasParaCupo` con las horas elegidas (desde la 038b; antes, `bloquearClasesParaCupo` con las clases), «ahora», las escrituras y, al final, la caja. Las decisiones siguen el orden del criterio 8. Audita `RENOVACION_REGISTRADA` además del pago (DT-18). Responde 201 o, con la misma clave y el mismo pedido, 200 con la renovación ya registrada.
  - **Renovación en efectivo** (criterios 3 a 6; `POST /api/alumnos/{id}/renovacion/efectivo`, con `REGISTRAR_INSCRIPCION_Y_COBRO`). Cobra en la caja abierta de hoy (`SIN_CAJA_ABIERTA` o `CAJA_DE_OTRO_DIA` si no la hay), con el monto de la cotización de la API (`POST .../renovacion/cotizacion`), y da el ticket. Si el alumno está `ALUMNO_VENCIDO` y la matrícula es del mes en curso, pasa a `ALUMNO_ACTIVO` en la misma transacción, dentro de `confirmarPagoEnTransaccion` (DT-27).
  - **Renovación con comprobante** (criterios 7, 8 y 12; `PUT /api/alumnos/{id}/renovacion/comprobante`). El comprobante de Yape o transferencia va en la cabecera `X-Renovacion-Datos` (DT-8), y la imagen, como cuerpo binario, con el lector de `comun/http/cuerpo-imagen.ts` y `recodificarImagen`. La imagen se guarda antes de la transacción; si esta rechaza, el archivo nuevo se borra, y un comprobante guardado nunca se borra después (es evidencia). Ante una confirmación incierta se relee el pago por su id (criterios 61 y 64 de 005). La transacción deja la matrícula `RESERVADA` sin vencimiento, sus clases y el pago `PENDIENTE_VERIFICACION`; no toca la caja ni el estado del alumno hasta que se aprueba.
  - **Oferta** (criterio 2; `GET /api/alumnos/{id}/renovacion`, con `REGISTRAR_INSCRIPCION_Y_COBRO`, DT-9). Trae la mensualidad del mes en curso, los meses permitidos con su ventana y, por clase (hasta la 038b) o por hora (desde la 038b, `horas`), `cuposRestantes` (nunca negativo) y `conPrioridad`. No escribe. La web solo muestra lo que dice la oferta, salvo tres decisiones de fecha que usan el reloj del navegador (deuda, abajo).
  - **Bandeja y correos** (criterios 14 y 15; DT-10). `listarPendientes` (`pagos/verificacion.service.ts`) hace un `LEFT JOIN` con las solicitudes: una renovación sale con `solicitud: null` y la web la muestra como «Renovación de diciembre de 2026». Al aprobar o rechazar, se envían `RENOVACION_CONFIRMADA` o `RENOVACION_RECHAZADA` (`pagos/avisos.ts`) al alumno y, si es menor, a su apoderado, después de confirmar y una vez por dirección (DR-7). En efectivo no hay correo: el alumno recibe su ticket.
  - **Lo que todavía no trae.** El cambio de horario (010c), la inscripción pública al mes siguiente (010d, DR-10) y el ajuste del monto al renovar (039a; antes, los descuentos de la 015; DR-6). El listado de estados y el cierre de mes los cumple la 010b (ver «Lo que construye la historia 010b»). La web todavía usa el reloj del navegador para decidir si el mes es «siguiente», los límites de fecha del comprobante y el texto «se abre el…»; eso debe salir de la oferta de la API. La deuda de la 010a está en `specs/backlog.md`, en la nota de la 010.

- **Lo que construye la historia 010b** (estados de la mensualidad, listado y cierre de mes; criterios 24 a 33 de `specs/010-mensualidades/spec.md`, en la entrega 010b). Sin migraciones, tablas, privilegios, dependencias ni variables nuevas: `TAREAS_PROGRAMADAS` ya existía desde la 009b. El módulo `backend/src/modulos/mensualidades/` suma `dominio/estado.ts`, `listado.controller.ts` y `listado.service.ts`, `cierre-de-mes.service.ts`, `cierre-de-mes.tarea.ts` y `tareas-mensualidades.module.ts`; los contratos están en `packages/contratos/src/mensualidades.ts`, y en la web, `frontend/src/modulos/mensualidades/` tiene `PaginaMensualidades.tsx` (la página de `/panel/mensualidades`) y `SeccionMensualidad.tsx` (la sección «Mensualidad» de la ficha).
  - **Estado de la mensualidad** (criterio 24; `dominio/estado.ts`, función pura). `estadoDeMensualidad` decide, para un alumno y un mes X no posterior a M, `AL_DIA`, `POR_VENCER`, `PENDIENTE_VERIFICACION` o `VENCIDO`, o `null` si el alumno no tiene estado en X y no aparece en el listado. Con la de X pagada: si X es M y hoy está por vencer, `AL_DIA` si la de M+1 está pagada, `PENDIENTE_VERIFICACION` si está en verificación y `POR_VENCER` si no; en otro caso, `AL_DIA`. Sin la de X pagada, pero con la de X en verificación, `PENDIENTE_VERIFICACION`; sin ninguna de las dos y con la de X−1 pagada, `VENCIDO`. Recibe `hoy` ya en Lima.
  - **Listado** (criterios 25 y 26; `GET /api/mensualidades` con `REGISTRAR_INSCRIPCION_Y_COBRO`, que tienen el administrador y la secretaria; DT-9). Una sola lectura de la academia de la sesión, sin bloqueos, sin escribir y sin auditar: las matrículas pagadas o en verificación de X−1, X y, si X es el mes en curso, X+1, de los alumnos que no son `CLIENTE` ni `INACTIVO`. `mes` es M por defecto y no puede ser posterior a M. El filtro `alumnoId` (DT-31, el que usa la ficha) va en la misma consulta SQL; `estado`, `planId`, `nivel` y `claseId` se aplican después; `totales` cuentan por estado con los demás filtros. Como mucho 500 filas (`MAXIMO_DE_FILAS_DEL_LISTADO`); si había más, `hayMas` es `true` (DT-37). La consulta es estricta: un parámetro desconocido, repetido o fuera de rango responde 400 `SOLICITUD_INVALIDA` con el campo (DT-36; `listado.controller.ts` la arma con `URLSearchParams`). Un `alumnoId` de otra academia o inexistente responde 200 con la lista vacía. Sin DNI, datos médicos ni apoderado. El orden de las comprobaciones es el de la 002: sesión, academia activa, cambio de clave obligatorio, permiso, parámetros y listado. `HEAD` responde 404 (`/mensualidades` está en `PREFIJOS_SIN_HEAD`).
  - **La tarea del cierre de mes** (criterios 27 a 30; RN-23, DT-12, DT-32 a DT-35). `CierreDeMesTarea` llama a `CierreDeMesService.cerrar()` cada 15 minutos (`0 */15 * * * *`, nombre `cierre-de-mes`) y una vez al arrancar, sin que el arranque espere a la vuelta. Una bandera en memoria salta una vuelta si la anterior sigue en el mismo proceso; entre instancias lo ordena el bloqueo de cada academia. Vive en `TareasMensualidadesModule`, que `AppModule` carga junto con `ScheduleModule.forRoot()` solo con `TAREAS_PROGRAMADAS=activas`; con `inactivas` no hay ningún `CronJob` de esta tarea. `CierreDeMesService` está en `MensualidadesModule`, que siempre se carga: las pruebas lo llaman directamente, con un instante fijo.
  - **Orden de bloqueos y vuelta por academia** (criterios 27 y 29). Primero, la lista de academias `ACTIVA` con `comoPlataforma`, en una transacción que se cierra. Después, un `conAcademia` por academia, una tras otra; cada una empieza con `pg_try_advisory_xact_lock(hashtextextended('cierre-de-mes:' || academia, 0))`: si otra instancia la tiene, la academia se salta en esa vuelta y no se espera. Luego, sin bloquear, se eligen los alumnos afectados (los que tienen una matrícula `VIGENTE` de un mes anterior a M, y los que cambiarían de estado); con `FOR UPDATE` y por id, esos alumnos; con `FOR UPDATE` y por id, sus matrículas `VIGENTE`; y dos sentencias de muchas filas, limitadas a los alumnos bloqueados, que vuelven a evaluar la condición con el «ahora» leído después de los bloqueos (DT-33 y DT-35). Es el mismo orden alumno → matrícula del marcado, de las faltas, del cobro y de la renovación, así que no hay ciclos. Una academia suspendida no se procesa, tampoco si se suspende entre la lista y su turno. Un error en una academia se registra con `errorParaRegistro`, sin datos de alumnos, y las demás siguen.
  - **Efectos del cierre** (criterios 27 y 28; RN-23). Toda matrícula `VIGENTE` de un mes anterior a M pasa a `FINALIZADA`, conservando `clases_totales` y `clases_usadas`: lo no usado queda como registro y ya no sirve para marcar. Todo alumno `ALUMNO_ACTIVO` sin matrícula `VIGENTE` de ningún mes desde M pasa a `ALUMNO_VENCIDO` (desde la 039b; antes, de M y M+1), y todo `ALUMNO_VENCIDO` con matrícula `VIGENTE` de M pasa a `ALUMNO_ACTIVO`; `CLIENTE` e `INACTIVO` no cambian. Cada academia procesada deja un `info` «Cierre de mes» con su id y las cantidades, sin alumnos ni DNI, después de confirmar su transacción. No audita (no hay actor, DT-12), y volver a correrla no cambia nada.
  - **Web** (criterios 31 y 32). `/panel/mensualidades` es para `REGISTRAR_INSCRIPCION_Y_COBRO` (`RequierePermiso`): filtros de HU-11 (mes, estado, plan, nivel y horario), totales por estado, cada estado con su color, el aviso de `hayMas` y, en cada fila, el enlace a la ficha del alumno; el inicio del panel suma «Mensualidades». Las claves de TanStack Query llevan la academia y el usuario de la sesión. En la ficha, la sección «Mensualidad» pide `GET /api/mensualidades?alumnoId=…` y muestra el estado que dice la API (la web no lo calcula), y «No usó N clases» de la mensualidad del mes anterior (criterio 31; la deuda de la 010b tiene los detalles).
  - **Lo que todavía no trae.** El cambio de horario (010c) y la inscripción pública al mes siguiente (010d, DR-10). La deuda de la 010b está en `specs/backlog.md`, en la nota de la 010.

- **Lo que construye la historia 010c** (cambio de horario y su lectura; criterios 34 a 43 y 46 de `specs/010-mensualidades/spec.md`, en la entrega 010c; desde la 038a, sus tablas son `matricula_horarios` y la clase no se guarda, ver «Lo que construye la historia 038a»). Migraciones `20261127190000_cambio_horario` y `20261127200000_trigger_matricula_clases_bloqueo` (en `backend/prisma/migrations/`). En `backend/src/modulos/mensualidades/` van `horario.service.ts` (el cambio y la lectura), `horario.controller.ts` y `horario-alumno.controller.ts`, `cupo-del-horario.ts` y `dominio/horario.ts`; los contratos `cambiarHorarioSchema` y `horarioDelAlumnoSchema` están en `packages/contratos/src/mensualidades.ts`, y la pantalla, en `frontend/src/modulos/mensualidades/` (`DialogoCambiarHorario.tsx`, que abre `SeccionMensualidad.tsx`).
  - **Rutas y permisos** (criterios 35, 41 y 46). `POST /api/matriculas/{id}/horario` cambia las clases de una matrícula, y `GET /api/alumnos/{id}/horario` trae lo que la pantalla necesita para hacerlo. Las dos son de `MODIFICAR_HORARIO_ALUMNO` (administrador y secretaria): el entrenador y el alumno reciben 403. Un `{id}` que no es UUID, que no existe, que es de otra academia o que es de un `CLIENTE` responde 404 `NO_ENCONTRADO`. `HEAD` responde 404 en estas rutas, porque `/matriculas` y `/alumnos` están en `PREFIJOS_SIN_HEAD`.
  - **El cambio** (criterios 35 a 37, 39 y 40; `HorarioService.cambiar`). `cambiarHorarioSchema` (`{ horario, motivo }` desde la 038b; antes, `{ claseIds, motivo }`; estricto, con el motivo de 3 a 200 caracteres visibles) cambia solo una matrícula de M o de M+1 que esté `VIGENTE` o en verificación; las demás responden 409 `MATRICULA_NO_MODIFICABLE`. Las clases nuevas deben cumplir el plan tal como está hoy y el nivel actual del alumno (DT-20). Cada hora que entra necesita cupo, y si no, 409 `SIN_CUPO` con `detalles.horas` (hasta la 038b, con `detalles.claseIds`); las que se quedan no se vuelven a comprobar. El orden de bloqueos es el del criterio 39: `bloquearActorVigente`, el alumno con `FOR UPDATE`, la matrícula con `FOR UPDATE`, `bloquearHorasParaCupo` con las horas que salen y las que entran (desde la 038b; antes, `bloquearClasesParaCupo` con las clases), «ahora» y las escrituras. Borra las filas de las clases que salen e inserta las que entran con `agregada_en` = «ahora»; no toca `clases_totales`, `clases_usadas`, `monto_calculado`, los pagos ni la caja. Si las clases pedidas son las que ya tiene, responde 200 sin escribir ni auditar (DT-16). Cada cambio escribe una entrada `MATRICULA_HORARIO_CAMBIADO`, con el motivo, la IP y las clases antes y después, sin DNI ni nombres.
  - **Cupo compartido** (criterios 36 y 46; `cuposDelHorario`, en `mensualidades/cupo-del-horario.ts`). El cambio y la lectura usan la misma cuenta (hasta la 038b, `contarOcupacion`, `contarReservasDePrioridad`, `clasesDeLaTitularidad` y `cupoLibre`; desde la 038b, `contarOcupacionPorHora`, `contarReservasDePrioridadPorHora` y `cupoLibre`, por día y hora), sin contar la matrícula que se cambia: en las horas que ya tiene, su propio lugar se resta de la ocupación. El cambio exige 1 o más; la lectura muestra 0 como mínimo. Así, lo que muestra la pantalla y lo que decide el cambio no pueden divergir.
  - **Lectura del horario** (criterio 46; DT-38; `HorarioService.leer`). `GET /api/alumnos/{id}/horario` responde `horarioDelAlumnoSchema` (estricto): el nivel del alumno y, por mes, sus matrículas que el cambio deja cambiar, con el plan tal como está hoy, las clases actuales, `clasesDelPlan` (las clases activas del nivel en los días y franjas del plan), `cuposRestantes` y `conPrioridad`. No escribe ni audita, y no trae datos de otros alumnos, DNI, datos médicos ni apoderado.
  - **Ocurrencia incluida** (criterio 38; amplía DT-14 de 009). `ocurrenciaIncluida` (`asistencia/dominio/validaciones.ts`) recibe `agregadaEn`: una clase agregada cuenta desde ese instante, de forma estricta (un cambio a las 10:00:00.000 deja fuera la ocurrencia de las 10:00). La aplican el marcado (que responde `CLASE_NO_INCLUIDA`) y el registro posterior, y la tarea de faltas la escribe en su SQL (`mc.agregada_en IS NULL OR … > mc.agregada_en`, en `asistencia/faltas.service.ts`). Una clase quitada ya no se marca (`FUERA_DE_HORARIO`) ni genera faltas desde el cambio. Regla para las historias siguientes: quien lea `matricula_clases` (desde la 038a, `matricula_horarios`) para decidir si una ocurrencia está incluida usa también `agregada_en`.
  - **Trigger y matrícula cerrada** (criterio 34; DT-15 y DT-17; desde la 038a, el trigger es `matricula_horarios_solo_matricula_abierta`). La migración `20261127190000_cambio_horario` agrega `matricula_clases.agregada_en` (`timestamptz(3)`, nula en la inscripción y en la renovación), la política `matricula_clases_borrar` (`DELETE` de la academia de la sesión) y el privilegio `DELETE` para `aquagestion_app`, que también suman `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`. El trigger `matricula_clases_solo_matricula_abierta`, `BEFORE INSERT OR DELETE` por fila, `SECURITY INVOKER` y con `search_path` fijo, rechaza con 23514 (`check_violation`, con ese nombre de restricción) cualquier fila cuya matrícula no esté `RESERVADA` ni `VIGENTE`, o que la sesión no vea por ser de otra academia, también para el dueño de las tablas. La migración `20261127200000_trigger_matricula_clases_bloqueo` lee la matrícula con `FOR SHARE` (corrección de F1, ronda 1): si otra transacción la está cerrando, el cambio espera y, al confirmarse el cierre, falla con 23514.
  - **Web** (criterio 42; `frontend/src/modulos/mensualidades/`). En la sección «Mensualidad» de `/panel/alumnos/{id}`, cada matrícula que devuelve la lectura tiene **Cambiar horario**, para quien tiene `MODIFICAR_HORARIO_ALUMNO`. `DialogoCambiarHorario.tsx` toma de esa lectura las matrículas, sus clases y sus cupos, deja elegir entre las `clasesDelPlan`, pide el motivo y avisa cuando las ocurrencias que quedan son menos que las clases restantes. Las clases que ya no están en el plan aparecen en «Ya no disponibles» y solo se pueden quitar. Un `SIN_CUPO` marca las clases «Sin cupo» y las quita de la selección. La web no calcula cupos: los muestra y la API decide.
  - **Lo que todavía no trae.** La inscripción pública al mes siguiente (010d, DR-10). La deuda de la 010c está en `specs/backlog.md`, en la nota de la 010.

- **Lo que construye la historia 010d** (inscripción pública al mes siguiente; criterios 1 a 19 de `specs/010d-inscripcion-mes-siguiente/spec.md`, en la entrega 010d). Sin migraciones, tablas, privilegios, dependencias ni variables nuevas. Toca `packages/contratos/src/inscripcion.ts`, `backend/src/modulos/inscripciones/` (el controlador, el servicio y `estado-visible.ts`), `backend/src/modulos/matriculas/` (`dominio/reserva.ts` y `cupo-para-nuevos.ts`, hasta la 038b; desde ella, `ocupacion-por-hora.ts`), `backend/src/modulos/pagos/cupo.ts`, `backend/src/modulos/mensualidades/cierre-de-mes.service.ts`, `backend/src/modulos/academias/limite-inicio-sesion.ts` y `frontend/src/modulos/inscripcion/` (con `pasos/PasoMes.tsx`, que la 038c sustituye por `pasos/CampoMes.tsx`).
  - **Meses de inscripción** (criterio 1; DR-10 de 010, DT-13). `GET /api/a/{nombreCorto}/inscripcion/meses` (`inscripcion-publica.controller.ts`, `InscripcionesService.leerMeses`) responde `mesesInscripcionSchema`: `hoy`, `meses` y `aperturaMesSiguiente`. M va siempre en `meses`, desde hoy; M+1 va solo con la ventana abierta, desde su día 1 y con `inscripcionHasta` en el último día de M. `aperturaMesSiguiente` es el primer día de la ventana mientras no se abre, y `null` cuando sí. La ventana es `ventanaDeRenovacion` de `mensualidades/dominio/ventana.ts`, con `diasPrioridadRenovacion` leído en la transacción.
  - **Formulario con `?mes=`** (criterio 2; DT-2, DT-5). `GET /api/a/{nombreCorto}/inscripcion` acepta solo `mes` (`consultaFormularioSchema`, estricto: un `mes` repetido o mal escrito responde 400 en ese campo; las demás claves se ignoran, criterio 7 de 005). Sin `mes`, o con M, la respuesta es la de siempre: las claves de la 005 no cambian. Con M+1 permitido, trae los planes vigentes el día 1 y las clases con `cuposParaInscripcionNueva` mayor que 0 (hasta la 038b; desde la 038b, las horas con cupo, y desde la 038c, todos los planes, ver la 038c). Un mes que no está permitido responde 200 con `planes` y `clases` vacíos (hasta la 038b; desde la 038c, con `horas` vacías).
  - **Cotización y envío con `mes`** (criterios 3 a 8; DT-3, DT-4, DT-6). `cotizarInscripcionSchema` trae `mes` opcional (sin él, M). `cotizar` y el envío (`inscripcion.mes`) usan `exigirMesDeInscripcion`: un mes que no es de inscripción responde 409 `MES_CAMBIO` con `detalles.mes` en M. Para M+1, la cotización es `cotizarRenovacion` (desde las 00:00 de Lima del día 1, con el tope del plan). El envío conserva el «ahora» único de la 005 (DT-6) y su orden de bloqueos, y `vencimientoDeReservaDelMes` fija la reserva.
  - **Cupo para inscripciones nuevas** (criterios 6 y 10; DT-8). `cuposParaInscripcionNueva` (hasta la 038b, `matriculas/cupo-para-nuevos.ts`; desde ella, `matriculas/ocupacion-por-hora.ts`, exportada desde `matriculas/index.ts`) calcula `aforo − ocupación` (desde la 038b, `cupo − ocupación`, de cada día y hora) para M y, para M+1, le resta las reservas de prioridad de los titulares (`contarReservasDePrioridad`, con el mes en curso; desde la 038b, `contarReservasDePrioridadPorHora`). Como una inscripción nueva nunca es titular (`esTitular: false`), no toma los lugares apartados. La usan el formulario (informativo, sin bloquear), el envío y `exigirCupoDeLaMatricula` (`pagos/cupo.ts`), al cobrar o subir un comprobante tras un rechazo: quien escribe ya bloqueó las horas con `bloquearHorasParaCupo` (hasta la 038b, las clases con `bloquearClasesParaCupo`).
  - **Vencimiento de la reserva del mes** (criterio 4; DT-7, DT-14). `vencimientoDeReservaDelMes(ahora, { anio, mes })` (`matriculas/dominio/reserva.ts`, pura) da el menor entre `ahora` más 24 horas y las 23:59:59.999 de Lima del último día del mes de la matrícula. Para M+1 son siempre 24 horas, aunque crucen el día 1 o el fin de año. `vencimientoDeReserva(ahora)` no cambia para M: ahora delega en la función del mes de «ahora».
  - **Estado visible tras un rechazo** (criterios 9 y 10; DT-9). `estadoVisible` y `estadoVisibleSql` (`inscripciones/estado-visible.ts`) comparan meses con el índice `anio * 12 + mes`: una solicitud cuyo último pago está `RECHAZADO` y cuya matrícula es de M o posterior sigue en `PAGO_RECHAZADO` (así se puede subir otro comprobante, D-05), y pasa a `VENCIDA` después. El SQL aplica la misma regla al filtrar la lista del panel, y esa lista filtrada por `PAGO_RECHAZADO` lo prueba (criterio 10).
  - **Regla del cierre de mes** (criterio 11; DT-10, DR-2). En `cierre-de-mes.service.ts`, el `NOT EXISTS` de la matrícula `VIGENTE` de `ALUMNO_ACTIVO` mira cualquier mes desde M (desde la 039b; antes, `IN (M, M+1)`) con el índice `anio × 12 + mes − 1`: quien pagó cualquier mes desde M sigue `ALUMNO_ACTIVO`. Las demás condiciones (`ALUMNO_VENCIDO → ALUMNO_ACTIVO` y `FINALIZADA`) no cambian.
  - **Asistencia del alumno nuevo** (criterio 12). Sin cambios de código: la 009 decide con la matrícula del día, así que antes del día 1 el marcado responde 409 `MENSUALIDAD_NO_VIGENTE`. La prueba fija ese comportamiento para el alumno nuevo.
  - **Límite público** (criterio 14; DT-11). `/inscripcion/meses` está en la regla `lectura` de `LIMITES_PUBLICOS` (`academias/limite-inicio-sesion.ts`): 60 por minuto, con el mismo contador que el formulario.
  - **Web** (criterios 17 y 18; `pasos/PasoMes.tsx`, hasta la 038c; desde ella, el mes va en el paso del plan, ver la 038c). Con dos meses, el primer paso «¿Desde cuándo?» (hasta la 038c) ofrece «Este mes, desde hoy» o el mes siguiente completo, desde el día 1, sin sugerir ninguno (DR-5). Cambiar de mes descarta el plan, las clases y la cotización (hasta la 038c; desde ella, conserva el plan, los días y la hora si siguen libres), y `MES_CAMBIO` vuelve a pedir los meses y la oferta. `SIN_CLASES_EN_EL_MES` con `aperturaMesSiguiente` dice desde qué fecha se abre el mes siguiente (DR-4). El seguimiento, la lista de solicitudes y la bandeja de pagos dicen «Diciembre de 2026, desde el 1/12» con `formatearMesDeInscripcion` (`frontend/src/lib/fechas.ts`) cuando el mes todavía no empieza.
  - **Lo que todavía no trae.** Nada de la 010 queda fuera. La deuda de la 010d está en `specs/backlog.md`, en la nota de la 010: el verificador de pruebas protegidas, el mensaje de la API para `SIN_CLASES_EN_EL_MES`, la prueba del flujo completo en Windows y la dependencia de `matriculas` en `mensualidades/dominio`.

- **Lo que construye la historia 011** (panel del alumno y del apoderado; criterios 1 a 21 de `specs/011-panel-alumno/spec.md`, en la entrega 011). Migración `20261128100000_panel_alumno` (en `backend/prisma/migrations/`), que solo agrega el índice único de `alumnos`. El módulo nuevo es `backend/src/modulos/panel-alumno/` (`mi-panel.controller.ts`, `mi-panel.service.ts`, `alcance.ts` y `dominio/mensualidad-del-panel.ts`); los contratos están en `packages/contratos/src/panel-alumno.ts` (y `edadEnFecha`, en `inscripcion.ts`); la web, en `frontend/src/modulos/panel-alumno/` (`PanelDelAlumno.tsx` y `MiAsistencia.tsx`), y `ListaDeAsistencia.tsx`, en `frontend/src/modulos/asistencia/`. Sin dependencias nuevas en la API ni en la web, y sin variables nuevas; el paquete `e2e/` declara `pg` y `@node-rs/argon2` (ver la guía).
  - **Rutas sin id** (criterios 2 y 3; DT-1, DT-6). `GET /api/mi-panel` (`VER_CARNET`) y `GET /api/mi-panel/asistencias?mes=AAAA-MM` (`VER_REPORTES_ASISTENCIA`), con alcance `PROPIO`. El alumno sale de la sesión: ningún id, parámetro, cuerpo o cabecera lo cambia. Las respuestas llevan `Cache-Control: no-store` (DT-8). `/mi-panel` está en `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`), así que `HEAD` responde 404.
  - **Alumno de la sesión** (criterio 2; DT-17). `leerAlumnoDeLaSesion` (`alumnos/alumno-de-la-sesion.ts`) es la única fuente: la fila de `alumnos` de la academia de la transacción, con el `usuario_id` de la sesión y un estado distinto de `CLIENTE`. Sin fila, 404 (el mismo de la 008). Con dos filas, falla cerrada: un error interno, sin datos.
  - **Índice único** (criterio 1; DT-3). `alumnos (academia_id, usuario_id)`, en `schema.prisma` y en la migración. Los `NULL` no chocan, así que los clientes sin cuenta no. Sin cambios de privilegios ni de RLS.
  - **Permisos reutilizados** (criterio 3; DT-2). `VER_CARNET` y `VER_REPORTES_ASISTENCIA`, con alcance `PROPIO` (hoy, solo del `ALUMNO`). `exigirAlcancePropio` (`panel-alumno/alcance.ts`) responde 403 `SIN_PERMISO` a administrador, secretaria y entrenador. La matriz de la 002 no cambia.
  - **Estado de la mensualidad compartido** (criterios 8 a 10; DT-4, DT-18, DT-20). `mensualidades/lectura-de-estado.ts` (`leerMensualidadesParaEstado`) es la lectura del listado y del panel. Trae también `desde` y `hasta`, que el panel muestra y el listado no expone. `elegirMensualidades` (`mensualidades/dominio/mensualidad-elegida.ts`) elige `estado`, `actual` y `siguiente` con la misma regla para los dos. `siguiente` sale de M+1 aunque `estado` sea `null`.
  - **Asistencia del mes** (criterio 12; DT-5, DT-19). `ConsultaDeAsistenciaService.delMesDelUsuario` (`asistencia/consulta.service.ts`) usa `leerDelMes`, la lectura de la consulta de recepción, y responde `asistenciaDelMesSchema`. `mes` se valida con zod sobre el valor crudo, así que el 400 trae el campo `mes`. El controlador de 009b no cambió.
  - **Web** (criterios 18 y 19; DT-7, DT-10, DT-22). `PanelDelAlumno` está en `/panel` (`frontend/src/modulos/panel/PaginaPanel.tsx`), solo para quien tiene `VER_CARNET` con alcance `PROPIO`. `ListaDeAsistencia` (totales y lista) la comparten la ficha de recepción (`AsistenciaDelMes.tsx`) y `MiAsistencia`. Dice «Venció el» para `VENCIDO`. No usa el reloj del navegador: el mes en curso y los meses vienen de la API.
  - **Solo lectura** (criterios 14 y 15). Las dos rutas no escriben, no bloquean y no auditan. El inventario de escrituras (criterio 15) recorre los manejadores de la aplicación y exige que el alumno no pueda escribir en ninguno, salvo su contraseña.
  - **Sembrador de la E2E** (criterio 20; DT-21). `e2e/utilidades/sembrar-panel.ts` siembra por SQL, con una fecha de hoy fijada, el alumno, su hermano con el mismo apoderado, la matrícula del mes en curso y una asistencia. `e2e/pruebas/sembrar-panel.spec.ts` prueba el sembrador en los bordes del mes (el día 1 y el cambio de año).
  - **Lo que todavía no trae.** El aviso de pago verificado o rechazado (HU-33, DR-5). El nivel por estilo y la evolución los trae la 013, en «Mi progreso». La deuda de la 011 está en `specs/backlog.md`, en la nota de la 011: B-1 y B-2 (preguntas para Bryan), el tamaño del chunk de la web y las academias que dejan las E2E en la base de pruebas.

- **Lo que construye la historia 012** (panel del entrenador y ficha del alumno; criterios 1 a 28 de `specs/012-panel-entrenador/spec.md`, en la entrega 012). Sin migraciones, tablas, privilegios, dependencias ni variables nuevas. El módulo nuevo es `backend/src/modulos/panel-entrenador/` (`mi-horario.controller.ts`, `mis-alumnos.controller.ts`, `mi-horario.service.ts`, `ficha-del-entrenador.service.ts`, `alcance.ts` y `panel-entrenador.module.ts`). Las lecturas compartidas van en `backend/src/modulos/alumnos/` (`alumnos-del-entrenador.ts` y `ficha.ts`), y la ficha de recepción también (`ficha.controller.ts` y `ficha.service.ts`, en `AlumnosModule`). El filtro de clases está en `asistencia/consulta.service.ts`; los contratos, en `packages/contratos/src/panel-entrenador.ts`, y la web, en `frontend/src/modulos/panel-entrenador/` (`PaginaMiHorario.tsx` y `PaginaFichaDelEntrenador.tsx`), con `DatosMedicos.tsx` y `SeccionFicha.tsx` en `frontend/src/modulos/alumnos/`.
  - **Rutas sin id de quien pide** (criterios 3, 10 y 18; DT-1, DT-2, DT-14). `GET /api/mi-horario` (`VER_FICHA_ALUMNO`), `GET /api/mis-alumnos/{id}` (la misma celda) y `GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM` (`VER_REPORTES_ASISTENCIA`). El entrenador sale de la sesión: ningún `?entrenadorId=`, `?usuarioId=`, `?academiaId=`, cuerpo ni cabecera cambia el resultado. Las cuatro rutas nuevas (las tres del entrenador y la ficha de recepción) llevan `Cache-Control: no-store`, y `/mi-horario` y `/mis-alumnos` están en `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`), así que `HEAD` responde 404.
  - **«Sus alumnos» en una sola función** (criterios 1 y 2; DT-3, DT-5, DT-21, DT-24). `leerClasesDelEntrenador`, `leerAlumnosDelEntrenador` y `leerAlumnoDelEntrenador` (`alumnos/alumnos-del-entrenador.ts`) son la única fuente: un alumno es del entrenador si tiene una matrícula `VIGENTE` del mes en curso de Lima con alguna clase activa suya, y no es `CLIENTE` ni `INACTIVO`. La RLS por academia sigue filtrando las tablas; el filtro por entrenador vive solo en la API. Un id que no es UUID, o que no es de ese entrenador, responde el 404 de la 008 (`alumnoNoEncontrado`).
  - **Lecturas en `REPEATABLE READ`** (DT-7). Cada ruta del panel y la ficha de recepción corre en una sola transacción `conAcademia(..., { aislamiento: 'RepeatableRead' })`, sin bloqueos ni escrituras: una reasignación confirmada a mitad de la lectura no muestra datos a quien ya no debe. La foto se lee del almacén después de cerrar la transacción (DT-12).
  - **Filtro de clases en la consulta del mes** (criterio 19; DT-9, DT-22; DR-3). `leerDelMes` recibe `{ claseIds }` y filtra las asistencias y las faltas por `clase_id = ANY(...)`; sin él, la lectura es la de la 009b y la 011, sin cambios. `ConsultaDeAsistenciaService.delMesDelEntrenador` exige que `mes` sea M o M−1 (de Lima, con un solo «ahora») antes de buscar al alumno, y responde 400 con el campo `mes` si no lo es.
  - **Ficha de recepción** (criterio 21; DR-6, DT-10, DT-23). `GET /api/alumnos/{id}/ficha` (`FichaController`, en `AlumnosModule`) exige `VER_FICHA_ALUMNO` con alcance `TODO` (`exigirAlcanceDeLaFicha`, en `alumnos/alcance.ts`) y responde `fichaDelPersonalSchema`: datos personales, ficha médica y apoderado. Comparte `alumnos/errores.ts` con el carnet. El entrenador recibe 403 `SIN_PERMISO` en esta ruta.
  - **Permisos reutilizados** (criterios 4 a 6; DT-2). `VER_FICHA_ALUMNO` (celda `SUS_ALUMNOS` para el entrenador y `TODO` para administrador y secretaria) y `VER_REPORTES_ASISTENCIA` (celda `SUS_CLASES`). `exigirAlcanceDelEntrenador` (`panel-entrenador/alcance.ts`) responde 403 `SIN_PERMISO` a administrador, secretaria y alumno antes de leer `mes` o el `{id}`. La matriz de la 002 no cambia. Desde la 041a, `VER_FICHA_ALUMNO` del entrenador es `DATOS_LIMITADOS` y `EDITAR_RENDIMIENTO` es `CON_APROBACION` (ver «Lo que construye la historia 041a»).
  - **Inventario de escrituras** (criterio 9; DT-18). `backend/test/integracion/panel-entrenador/inventario-de-escrituras.test.ts` exige que los únicos manejadores de escritura que el guard deja pasar al `ENTRENADOR` sean los de `PERMITIDAS_AL_ENTRENADOR`: hoy, solo `POST /api/sesion/clave` (cambiar su propia contraseña).
  - **Aviso médico** (criterio 13; DT-11). La lista del horario lleva el booleano `avisoMedico`, que `leerAlumnosConAvisoMedico` (`alumnos/ficha.ts`) calcula en la base con `tieneAvisoMedico` (de `packages/contratos/src/panel-entrenador.ts`). Los textos médicos solo salen en la ficha de un alumno.
  - **Web** (criterios 23 a 26; DT-6, DT-15, DT-17). `PaginaMiHorario` está en `/panel/mi-horario`, a la que lleva la opción «Mi horario» de `/panel` (solo con `VER_FICHA_ALUMNO` y alcance `DATOS_LIMITADOS`, desde la 041a): «Hoy» y «Semana», y la lista de alumnos de cada clase, con la marca «Aviso médico». `PaginaFichaDelEntrenador` está en `/panel/mis-alumnos/:id`, con `DatosMedicos` arriba, los datos del alumno, el apoderado, sus clases con este entrenador y la asistencia del mes con `ListaDeAsistencia`. `DatosMedicos` se comparte con `SeccionFicha`, la sección «Ficha» de `PaginaCarnetAlumno` (`/panel/alumnos/:id`), que solo ve quien tiene alcance `TODO`. La web no usa el reloj del navegador: el día, el mes y los meses vienen de la API.
  - **Sembrador de la E2E** (criterio 27; DT-19). `e2e/utilidades/sembrar-entrenador.ts` siembra por SQL, en la base de pruebas, una academia propia, dos entrenadores con su cuenta, tres clases y tres alumnos con matrícula `VIGENTE` del mes en curso de Lima. `e2e/pruebas/panel-entrenador.spec.ts` recorre el flujo completo.
  - **Lo que todavía no trae.** La escritura del entrenador que falta: los videos (014b). Las fotos llegaron con la 014a, y sus pagos recibidos los trae la 019, en solo lectura (`GET /api/mis-pagos`). Las evaluaciones y las recomendaciones llegaron con la 013. La deuda de la 012 está en `specs/backlog.md`, en la nota de la 012: F-1 (un 400 con la codificación mal formada), la unificación de las funciones de alcance y lo demás.

- **Lo que construye la historia 013** (evaluaciones, nivel por estilo y cambio de nivel; criterios 1 a 31 de `specs/013-evaluaciones-nivel/spec.md`, en la entrega 013). Una migración, `20261129120000_evaluaciones_nivel`, con dos tablas nuevas. El módulo nuevo es `backend/src/modulos/evaluaciones/` (`evaluaciones.module.ts`, registrado en `app.module.ts`; DT-1): los controladores `evaluaciones-del-entrenador`, `cambios-de-nivel`, `progreso-del-alumno` y `mi-progreso`; los servicios `evaluacion`, `recomendacion`, `cambio-de-nivel` y `progreso`; `lectura.ts` con las consultas compartidas, `respuestas.ts` con la forma de las respuestas y `errores.ts` con los códigos. Los contratos, en `packages/contratos/src/evaluaciones.ts`, y la web, en `frontend/src/modulos/evaluaciones/`. Sin paquetes ni variables nuevas; `schema.prisma` cambió, así que el cliente de Prisma se regenera con `npm ci`.
  - **Tablas, trigger y migración** (criterios 1 y 2; DT-8, DT-9, DT-10, DT-26). `evaluaciones` tiene una fila por alumno, mes y entrenador, con los nueve campos de la evaluación: el nivel de cada estilo, la resistencia, la respiración, los tiempos de 25 y de 50 m en centésimas y las observaciones. `solicitudes_cambio_nivel` guarda la recomendación con su estado (`PENDIENTE`, `APROBADA` o `RECHAZADA`), y un único parcial deja una sola `PENDIENTE` por alumno. El trigger `solicitudes_cambio_nivel_se_resuelve_una_vez` (`BEFORE UPDATE`) impide resolver dos veces y cambiar una resolución, también para el dueño de la tabla. Las dos tablas tienen llaves compuestas con `academia_id`, `UNIQUE (academia_id, id)`, RLS activada y forzada con políticas de lectura, alta y corrección (sin borrado), y privilegios mínimos para el rol de la API (`PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`, A2). Las marcas de tiempo las pone la API con `RELOJ`.
  - **Rutas del entrenador** (criterios 3 a 15; DT-1, DT-3, DT-4, DT-5, DT-28). `GET /api/mis-alumnos/{id}/evaluaciones`, `PUT /api/mis-alumnos/{id}/evaluacion` y `POST /api/mis-alumnos/{id}/recomendacion-nivel`, con `EDITAR_RENDIMIENTO` y alcance `SUS_ALUMNOS` (desde la 041a, `CON_APROBACION`, para cualquier alumno visible). No llevan el id de una evaluación ni de una recomendación: la fila es siempre la del alumno de la dirección, el mes de Lima en curso y el entrenador de la sesión. El `PUT` responde 409 `MES_CAMBIO` si el mes del cuerpo no es el de Lima en curso, y repetir el mismo contenido no escribe.
  - **Rutas de recepción** (criterios 16 a 19; DT-15, DT-20, DT-21). `GET /api/cambios-de-nivel` (la bandeja: hasta 200 pendientes, de la más antigua, con `hayMas`), `POST /api/cambios-de-nivel/{id}/aprobacion` y `POST /api/cambios-de-nivel/{id}/rechazo`, con `APROBAR_PROPUESTAS` (administrador y secretaria; desde la 041a). Resolver una recomendación que ya no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`.
  - **Rutas del progreso fuera del entrenador** (criterios 21 y 24; DT-12, DT-14). `GET /api/alumnos/{id}/progreso` (recepción, `VER_FICHA_ALUMNO` con alcance `TODO`) y `GET /api/mi-panel/progreso` (el alumno de la sesión, `VER_CARNET` con `PROPIO`; sin ids, sin recomendaciones y sin `actualizadaEn`, DR-8). Las tres lecturas del progreso, también la del entrenador, corren en `REPEATABLE READ`, sin bloqueos y con `Cache-Control: no-store`. `/cambios-de-nivel` está en `PREFIJOS_SIN_HEAD`.
  - **`exigirCeldaDelPermiso`** (criterio 3; DT-13, DT-22, DT-25). Está en `backend/src/modulos/autenticacion/alcance.ts`. Lee la celda del rol en `MATRIZ_PERMISOS` y responde 403 si no es el alcance pedido. Es la primera línea de cada manejador de las rutas nuevas, antes de leer el `{id}` o el cuerpo, que se valida a mano después. Las cinco funciones de alcance anteriores (008, 009b, 011 y 012) no cambian: unificarlas queda para una historia de limpieza.
  - **Permisos reutilizados** (DT-2). `EDITAR_RENDIMIENTO` (`SUS_ALUMNOS`, desde la 041a `CON_APROBACION`) para las tres rutas del entrenador; `APROBAR_PROPUESTAS` (desde la 041a; antes `MODIFICAR_HORARIO_ALUMNO`) para la bandeja y la resolución; `VER_FICHA_ALUMNO` (`TODO`) para el progreso de recepción; `VER_CARNET` (`PROPIO`) para el del alumno. En la 013 no hubo permisos nuevos; la 041a añade `APROBAR_PROPUESTAS` (ver «Lo que construye la historia 041a»).
  - **Auditoría** (criterios 17 y 18; D-14). Aprobar escribe `NIVEL_CAMBIADO` y rechazar escribe `CAMBIO_NIVEL_RECHAZADO`, en la misma transacción que la resolución, con quién, cuándo y lo que cambió (antes y después).
  - **Aprobar solo cambia `alumnos.nivel`** (DR-7, DT-20). Aprobar cambia `alumnos.nivel` y el estado de la propia recomendación, y nada más: no toca matrículas, clases, cupos, asistencias, pagos ni caja, y no llama a `bloquearHorasParaCupo` (hasta la 038b, `bloquearClasesParaCupo`). Las clases del mes no cambian solas; si hace falta, recepción las cambia desde la ficha (010c).
  - **Orden de bloqueos** (DT-6). Las escrituras toman primero el usuario del actor (`bloquearActorVigente`), después el alumno (`FOR UPDATE` en la evaluación desde la 041a (antes `FOR SHARE`); `FOR UPDATE` en la recomendación y en la resolución) y después la recomendación (`FOR UPDATE` en la resolución). «Ahora» se toma después de los bloqueos. En la resolución, la recomendación se lee antes sin bloquear, para conocer a su alumno. El bloqueo del alumno se toma antes de comprobar que es suyo (el 404 llega después): es la DT-6 aceptada, y lo que puede costar es una espera, no un dato. La reasignación de una clase (004) no entra en este orden: es un riesgo aceptado.
  - **Web** (criterios 27 a 29; DT-18). `SeccionProgreso` es la sección «Progreso» que comparten la ficha del entrenador (`ProgresoDelEntrenador`: «Evaluar {mes}» o «Corregir la evaluación de {mes}», y «Recomendar cambio de nivel»), la ficha de recepción (`ProgresoParaRecepcion`) y «Mi progreso» en el panel del alumno (`MiProgreso`). `PaginaEvaluacion` está en `/panel/mis-alumnos/{id}/evaluacion`; `PaginaCambiosDeNivel` y `DialogoRechazarCambioDeNivel` se borraron en la 041a: la bandeja es `PaginaAprobaciones`, en `/panel/aprobaciones` (`/panel/cambios-de-nivel` redirige ahí), y `DialogoRecomendarNivel` es la recomendación desde la ficha. `aUnaLinea` (`campos.ts`) convierte los saltos de línea y los caracteres de control en espacios antes de enviar observaciones y motivos. La fecha límite sale de `ultimoDiaDelMes` (`frontend/src/lib/fechas.ts`), no del reloj del navegador.
  - **Sembrador de la E2E** (criterio 30; DT-19). `e2e/utilidades/sembrar-evaluaciones.ts` siembra por SQL, en la base de pruebas (`DATABASE_URL_PRUEBAS`), un entrenador con su clase, un alumno con matrícula `VIGENTE` del mes de Lima y una secretaria. No depende de la hora ni de la caja.
  - **Lo que todavía no trae.** Los videos (014b); las fotos llegaron con la 014a. La deuda de la 013 está en `specs/backlog.md`, en la nota de la 013: F-1 y F-2 (bajas sobre la base de datos), F-3 (una pregunta para Bryan sobre los tiempos), las observaciones de una línea, `ultimoDiaDelMes` repetido en la E2E y la unificación de las funciones de alcance (DT-25).
- **Lo que construye el lote 029** (ajustes de las pruebas del 18/12/2026, D-38 y D-41; cambios 1 a 4 de `specs/029-ajustes-pruebas/ajustes.md`; el registro de la ronda adversarial del cambio 2, en `rondas.md`). Dos migraciones, `20261218120000_grados_superiores` y `20261218120100_contacto_emergencia_opcional`, y ninguna tabla nueva. Sin paquetes ni variables nuevas; `schema.prisma` cambió, así que el cliente de Prisma se regenera con `npm ci`. La regla de la 013 («aprobar solo cambia `alumnos.nivel`») sigue valiendo para la aprobación de una recomendación; el cambio directo es otra vía, y es la única que puede cambiar también las clases al cambiar de nivel.
  - **Grado de estudios** (cambio 1; criterio 1.2; DT-1). `grado_colegio` suma `SUPERIOR_TECNICO` y `UNIVERSIDAD` antes de `NO_ESTUDIA`, con dos `ALTER TYPE ... ADD VALUE` en su propia migración: PostgreSQL no deja usar un valor nuevo en la misma transacción, y la migración no los usa. `GRADOS_COLEGIO` y `NOMBRE_GRADO_COLEGIO` (`packages/contratos/src/inscripcion.ts`) y el enum `GradoColegio` de `schema.prisma` siguen el mismo orden. Los nombres técnicos no cambian; la etiqueta es «Grado de estudios (opcional)» en el formulario y «Grado de estudios» en la ficha.
  - **Rutas y permisos** (criterios 2.1 a 2.3; HU-21, RN-22, D-41; DT-2). `GET /api/alumnos/{id}/cambio-de-nivel?nivel={N}` lee lo que necesita la pantalla: sin bloqueos, escrituras ni auditoría, con `Cache-Control: no-store`. `POST /api/alumnos/{id}/cambio-de-nivel` cambia el nivel y, si se pide, las clases de una matrícula. Las dos llevan `MODIFICAR_HORARIO_ALUMNO` (administrador y secretaria); el entrenador y el alumno reciben 403 `SIN_PERMISO`. `MATRIZ_PERMISOS` no cambia.
  - **Servicio y controlador** (`backend/src/modulos/evaluaciones/`). `cambio-de-nivel-directo.controller.ts` y `CambioDeNivelDirectoService` (`cambio-de-nivel-directo.service.ts`), registrados en `evaluaciones.module.ts`. Reutilizan la auditoría `NIVEL_CAMBIADO` de la 013 (DT-3). `errores.ts` suma `PLAN_NO_APLICA_AL_NIVEL`; los demás códigos del cambio (`NIVEL_IGUAL_AL_ACTUAL`, `NIVEL_DESACTUALIZADO`, `ALUMNO_INACTIVO`) ya existían en la 013. `lectura.ts` suma `leerRecomendacionPendienteDelAlumno`. Todo corre en una sola transacción, y `nivelActual` (el nivel que vio quien cambia) es el control optimista.
  - **Lógica compartida con la 010c** (`backend/src/modulos/mensualidades/cambio-de-clases.ts`; criterio 2.6). Reúne lo que el cambio de horario y el cambio de nivel con clases comparten: la lectura de las matrículas modificables con su oferta (`leerMatriculasConOferta`), el cupo de las clases que entran (`exigirCupoDeLasQueEntran`), la escritura de `matricula_clases` (`escribirCambioDeClases`; desde la 038a, de `matricula_horarios`) y la respuesta (`responderMatricula`). `horario.service.ts` lo usa desde esta entrega, así que hay una sola cuenta de cupo (RN-11). Las reglas de la 010c (`sePuedeCambiarElHorario`, `validarSeleccion`, `cuposDelHorario` y `bloquearClasesParaCupo`) no cambiaron en la 010c. Desde la 038b, el bloqueo es `bloquearHorasParaCupo` y la cuenta es por hora (ver «Cupo de una hora»).
  - **Orden de bloqueos y de decisiones** (criterios 2.4 y 2.7). Bloqueos: `bloquearActorVigente` (primera sentencia), el alumno con `FOR UPDATE`, la matrícula de `horario` con `FOR UPDATE`, `bloquearHorasParaCupo` con las horas que salen y las que entran en una sola llamada (desde la 038b; antes, `bloquearClasesParaCupo` con las clases), «ahora» y, al final, las decisiones y las escrituras. Decisiones, en ese orden: alumno (404 con el mismo cuerpo si no existe, es de otra academia o es `CLIENTE`) → `ALUMNO_INACTIVO` → `NIVEL_DESACTUALIZADO` → `MATRICULA_NO_MODIFICABLE` (con `horario`) → `PLAN_NO_APLICA_AL_NIVEL` → `SELECCION_NO_VALIDA` (el plan de hoy y el nivel nuevo) → `SIN_CUPO` (solo para las horas que entran, desde la 038b). Ningún rechazo escribe ni audita. Dos cambios a la vez con el mismo `nivelActual`: uno responde 200 y el otro 409 `NIVEL_DESACTUALIZADO`.
  - **Auditoría** (criterio 2.5; RN-22). `NIVEL_CAMBIADO` con `motivo` y sin `solicitudId`: eso distingue el cambio directo de la aprobación de la 013. `MATRICULA_HORARIO_CAMBIADO` se escribe solo si las clases cambiaron; un `horario` igual al que ya tiene no escribe la segunda entrada.
  - **Recomendación pendiente** (criterios 2.8 y 2.10). El cambio directo no la resuelve. Si después se aprueba y el nivel del alumno ya cambió, la 013 responde 409 `NIVEL_DESACTUALIZADO` (criterio 17 de la 013, sin cambio de código). `PaginaCambiosDeNivel.tsx` muestra «El nivel ya cambió a …» y oculta «Aprobar» (desde la 041a, esa bandeja es `PaginaAprobaciones`, en `/panel/aprobaciones`).
  - **Web** (criterio 2.10). `DialogoCambiarNivel.tsx`, con los mensajes de `mensajesCambioDeNivel.ts`, se abre desde `SeccionFicha.tsx` (junto al nivel, en `/panel/alumnos/{id}`) y desde `AccionesDeLaFila.tsx` (el menú «Acciones» de la lista de alumnos, 025a). `ClasesPorDia.tsx` es el selector de clases que comparten «Cambiar horario» y «Cambiar nivel». La lectura va en `frontend/src/modulos/alumnos/api.ts`.
  - **Borrador de la inscripción** (cambio 3; criterios 3.1 a 3.5; DT-4 y DT-5). `frontend/src/modulos/inscripcion/borrador.ts` valida el borrador con zod y define la clave `aquagestion:inscripcion:{nombreCorto}` en `sessionStorage` (nunca `localStorage`), la versión 1 (hoy, la 3; ver la 038c), la vigencia de 2 horas y el aviso de recuperación. `useBorrador.ts` guarda con una espera de 500 ms. `PaginaInscripcion.tsx` restaura los campos, el paso y la `claveIdempotencia`; muestra «Borrar datos y empezar de nuevo» mientras hay algo escrito, y borra el borrador con el 201 del envío y con `SOLICITUD_YA_REGISTRADA`. No guarda la foto, los archivos, la cotización, el código de descuento, el token ni los consentimientos. Un borrador con otra versión, JSON roto, otra forma, más de 2 horas o un `guardadoEn` más de 5 minutos en el futuro se borra y se ignora. Si `sessionStorage` no está disponible, el formulario funciona igual, sin borrador.
  - **Contacto de emergencia opcional** (cambio 4; criterios 4.1 a 4.5; D-41). `fichaMedicaSchema.contactoEmergencia` es `.optional()`, sin `null`. La migración `20261218120100_contacto_emergencia_opcional` deja `contacto_emergencia_nombre` y `contacto_emergencia_telefono` de `fichas_medicas` en `NULL` y agrega el CHECK `fichas_medicas_contacto_completo`, `(contacto_emergencia_nombre IS NULL) = (contacto_emergencia_telefono IS NULL)`: los dos llenos o los dos vacíos. `schema.prisma` tiene `String?`. `inscripciones.service.ts` guarda `NULL` sin contacto, y una inscripción nueva del mismo DNI (D-28) reemplaza la ficha también en eso. `leerFichaMedica` (`backend/src/modulos/alumnos/ficha.ts`) devuelve `null` si las columnas están vacías, y `fichaMedicaVisibleSchema.contactoEmergencia` (`packages/contratos/src/panel-entrenador.ts`) pasa a `{ nombre, telefono } | null`. La ficha del entrenador y la del personal muestran «No registrado» (`DatosMedicos.tsx`). El paso de la ficha se titula «Contacto de emergencia (opcional)» (`PasoFicha.tsx`), y `construirEnvio` (`campos.ts`) omite el objeto si los dos campos están vacíos. El carnet, la bandeja de verificación y la lista de alumnos no muestran el contacto. Desde la 037a, la API exige el contacto a un menor de edad (ver «Lo que construye la historia 037a»).
  - **Lo que todavía no trae.** La reserva de prioridad de M+1 que queda apartada para un titular que cambió de nivel y ya no puede renovar en esa clase (F1 de la ronda 1, media): `contarReservasDePrioridad` (`backend/src/modulos/matriculas/ocupacion.ts`, hasta la 038b) no mira el nivel actual del alumno. Desde la 038b, las reservas de M+1 son por día y hora, sin importar el nivel (criterio 22 de 038b), así que esa parte de la deuda ya no aplica. Queda en la nota de la 029 de `specs/backlog.md`, con las menores del revisor.
- **Lo que construye la historia 014a** (fotos, consentimiento de imagen y galería; criterios 1 a 33 de `specs/014-multimedia/spec.md`, en la entrega 014a; los videos, la 014b, van en su propia carpeta). Una migración, `20261130120000_multimedia`, que crea los tipos `tipo_multimedia` (`FOTO`) y `estado_multimedia`, la tabla `multimedia` y los cambios de `consentimientos`. El módulo nuevo es `backend/src/modulos/multimedia/` (`multimedia.module.ts`, y `tareas-multimedia.module.ts` para la tarea, registrados en `app.module.ts`; DT-1). Sus controladores son `multimedia.controller.ts` (`/api/multimedia`), `mi-multimedia.controller.ts` (`/api/mi-panel/multimedia`) y `consentimiento-imagen.controller.ts` (`/api/alumnos/{id}/consentimiento-imagen`); sus servicios, `subida`, `borrado`, `consentimiento`, `lectura` y `limpieza`; `archivos-en-dos-pasos.ts`, con los pasos de archivo (DT-18); `dominio/`, con `visibilidad.ts`, `limite.ts` y `limpieza.ts`, y `errores.ts`. Los contratos están en `packages/contratos/src/multimedia.ts`, y la web, en `frontend/src/modulos/multimedia/`. El paquete `e2e/` suma `sharp`, que genera las imágenes de prueba. Sin variables nuevas: `TAREAS_PROGRAMADAS=activas` ya existía desde la 009b.
  - **Tablas, trigger y migración** (criterios 1 y 2; DT-9, DT-19, DT-20 y DT-26). `multimedia` tiene llaves compuestas a `alumnos` y a `usuarios` (`subido_por` y `eliminada_por`), `UNIQUE (academia_id, id)` y los únicos de sus claves del almacén con la academia; no tiene `DELETE`. Las claves del archivo y de la miniatura empiezan con `academias/{academia}/alumnos/{alumno}/multimedia/`. El único de idempotencia excluye las `DESCARTADA`. El trigger `multimedia_estados` (`BEFORE INSERT OR UPDATE`) solo admite los cambios de estado de la subida, el borrado y el descarte, y rechaza un `UPDATE` que no cambia nada. En `consentimientos`, `solicitud_id` admite nulo y hay una columna `registrado_por`, con dos `CHECK`: exactamente uno de los dos orígenes, y solo el tipo `IMAGEN` para recepción. RLS activada y forzada, y privilegios mínimos para la API (`PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).
  - **Rutas** (criterios 3 a 8, 17 a 19, 21, 23 y 24; DT-2, DT-4 y DT-5). `POST /api/multimedia/alumnos/{id}`, `GET /api/multimedia/alumnos/{id}`, `GET /api/multimedia/{id}/archivo` y `/miniatura`, y `DELETE /api/multimedia/{id}`: el administrador (celda `TODO`) y el entrenador (celda `SUS_ALUMNOS` para subir y borrar, `LOS_QUE_SUBE` para ver); cada manejador acepta solo sus dos celdas (`celdaDelPermiso`, DT-4). `GET /api/mi-panel/multimedia`, con sus archivos, para el alumno de la sesión (`PROPIO`, solo lectura). `GET` y `POST /api/alumnos/{id}/consentimiento-imagen`, para el administrador y la secretaria (`REGISTRAR_INSCRIPCION_Y_COBRO`). Los archivos se sirven por rutas propias, con sesión en cada petición y `Cache-Control: no-store`, sin direcciones del almacén (DT-5). `/multimedia` está en `PREFIJOS_SIN_HEAD`.
  - **Quién ve y quién borra** (criterios 4 y 21; DR-4 y DR-9; DT-21). Solo se ven las filas `VISIBLE`. Ve el administrador, todas las del alumno. Ve el entrenador, las que subió él, mientras el alumno siga en una de sus clases. Ve el alumno, todas las de su alumno, de cualquier autor, con el nombre de quien las subió. La secretaria recibe 403 y el Superadmin 401 en `/api/multimedia`, y otro entrenador del mismo alumno ve solo las que subió él. Borra el administrador cualquiera, y el entrenador, las que ve. La regla está en `dominio/visibilidad.ts`, y la lista y el archivo la usan igual.
  - **Subida en dos pasos** (criterios 9 a 16 y 33; DT-6 a DT-8, DT-10, DT-18, DT-22 y DT-23). La comprobación previa no escribe nada (permiso, alumno, clave repetida, consentimiento y límite). La imagen se recodifica sin metadatos: la foto con `recodificarImagen`, a 1 600 píxeles, y la miniatura con `reducirJpeg`, a 400. Una transacción reserva la fila `SUBIENDO` con sus claves; los dos archivos se guardan fuera de toda transacción, y otra transacción la pasa a `VISIBLE`. El orden de bloqueos es `usuarios`, `alumnos` (`FOR UPDATE`) y `multimedia`. Si la confirmación no se decide, la relectura es con `FOR SHARE`. Una subida que llega a los 15 minutos de su `creado_en` ya no escribe (DT-22). El límite es de 20 archivos `SUBIENDO` o `VISIBLE` por alumno y mes, de todos los autores (`LIMITE_DE_MULTIMEDIA`), y `X-Clave-Idempotencia` evita los duplicados por autor.
  - **Borrado, revocación y tarea** (criterios 21 a 25 y 33; DT-12, DT-15, DT-17, DT-24, DT-27 y DT-28). Borrar pasa la foto a `ELIMINADA`, con `eliminada_por` y `eliminada_en`; escribe `MULTIMEDIA_ELIMINADA` en la auditoría y, después del `COMMIT`, borra los archivos. Un segundo `DELETE` responde 404 (DT-17). Revocar el consentimiento (`CONSENTIMIENTO_IMAGEN_REGISTRADO`) pasa las fotos `VISIBLE` a `ELIMINADA` y las subidas en curso a `DESCARTADA`. La tarea `limpieza-multimedia` (`LimpiezaMultimediaTarea`, en `limpieza.tarea.ts`) corre cada 15 minutos y una vez al arrancar, con `TAREAS_PROGRAMADAS=activas`. Por cada academia `ACTIVA`, procesa en su propia transacción, con un bloqueo consultivo por academia: si otra instancia lo tiene, se salta. Pasa a `DESCARTADA` las `SUBIENDO` de más de 15 minutos, borra los archivos pendientes (como mucho 200 por academia y vuelta, con un cursor en memoria por academia, DT-28) y anota `archivos_borrados_en` de las `DESCARTADA` solo cuando han pasado 30 minutos desde su `creado_en` y sus dos archivos se han borrado en esa vuelta (DT-27). No escribe auditoría.
  - **Consentimiento de imagen** (criterios 2, 11, 23 y 24; DR-5, DR-6 y DT-12). Sin consentimiento vigente no hay subida (409 `SIN_CONSENTIMIENTO_DE_IMAGEN`). El vigente es la fila `IMAGEN` con el `aceptado_en` más reciente y, a igual hora, el `id` mayor. Lo registran la inscripción (005), con la casilla opcional, y recepción, con `POST /api/alumnos/{id}/consentimiento-imagen`, que guarda `registrado_por` y no tiene solicitud. Registrar lo que ya es vigente no escribe nada. La web muestra «Uso de imagen» en la ficha de recepción, con «Registrar autorización» o «Registrar revocación».
  - **Inventario de escrituras del entrenador** (criterio 7; A1). `PERMITIDAS_AL_ENTRENADOR` pasa de tres a cinco escrituras: suma `POST /api/multimedia/alumnos/:p` y `DELETE /api/multimedia/:p`. El consentimiento no deja pasar al entrenador.
  - **Web** (criterios 28 a 30; DT-11). `SeccionFotos` es la sección «Fotos» de la ficha del entrenador y, en la ficha de recepción, la del administrador. `SubirFotos` achica en el navegador (`reducirEnNavegador.ts`) lo que pasa de 5 MB o de 4 000 píxeles. `VisorDeFoto`, `DialogoBorrarFoto` y `MisFotos` (el panel del alumno, sin botones) completan la galería, y `SeccionUsoDeImagen` está en la ficha de recepción. `frontend/src/modulos/multimedia/permisos.ts` decide qué se muestra; la API vuelve a comprobarlo en cada petición.
  - **Sembrador de la E2E** (criterio 31). `e2e/utilidades/sembrar-multimedia.ts` siembra por SQL los datos del flujo, sin depender de la semilla, y genera las imágenes de prueba con `sharp`, sin fotos reales.
  - **Lo que todavía no trae.** Los videos (014b, DR-1), que van en su propia carpeta junto con el hosting (D-21). Las fotos no se borran solas por antigüedad (DR-8). La deuda de la 014a está en `specs/backlog.md`, en la nota de la 014: F-2 y F-4, para la 014b; M-2, M-9 y las demás.
- **Lo que construyó la historia 015** (códigos de descuento), hasta la 039a. La 039a quitó la tabla `descuentos`, sus rutas,
  su pantalla y sus columnas en `matriculas`. Lo que queda es el ajuste del monto (ver «Lo que construye la historia 039a»).
- **Lo que construye la historia 016** (clases particulares, en dos entregas de `specs/016-clases-particulares/spec.md`: la 016a, con los criterios 1 a 28, 37 a 39 y 41 y la parte [016a] de 42 y 43; y la 016b, con los criterios 29 a 36 y 40 y la parte [016b] de 37, 42 y 43, que se describe en las viñetas [016b] de abajo). La 016a tiene una migración, `20261201120000_clases_particulares`, que crea el tipo `estado_clase_particular`, la tabla `clases_particulares` y los cambios de `pagos`. El módulo nuevo es `backend/src/modulos/clases-particulares/` (`clases-particulares.module.ts`, registrado en `app.module.ts`): `clases-particulares.controller.ts` (`/api/clases-particulares`), `gestion.service.ts` (alta, edición, autorización, reprogramación y cancelación), `cobro.service.ts` (el cobro en efectivo), `comprobante.service.ts` (el comprobante de Yape o transferencia), `lectura.ts` (la lista del administrador y «Por cobrar»), `disponibilidad.ts` (el choque del entrenador), `errores.ts`, `dominio/` (horario, choque y transiciones, sin base de datos) e `index.ts`, que es el contrato público para las historias siguientes. Los contratos están en `packages/contratos/src/clases-particulares.ts`; la web, en `frontend/src/modulos/clases-particulares/`, y el cobro, la bandeja y el ticket, en `frontend/src/modulos/pagos/`.
  - **Tabla `clases_particulares`, transiciones y RLS** (criterios 1 y 2; DT-1 y DT-34). Llaves compuestas a `academias`, `alumnos` (la persona) y `usuarios` (el entrenador, y quién la creó, autorizó y canceló), sin cascada. Los `CHECK` no dependen del reloj: precio de soles enteros de 1 a 99 999, con IGV incluido; duración de 30 a 120 minutos en pasos de 15; inicio de 08:00 a 19:30 en pasos de 15, con fin a más tardar a las 20:00 (RN-09; desde la 038a, inicio de 06:00 a 20:30 y fin a más tardar a las 21:00, P3); y la coherencia del estado con la autorización y la cancelación, que lleva un motivo de 3 a 200 caracteres. El trigger `clases_particulares_transiciones` (`BEFORE UPDATE`, por fila) solo deja `CREADA → AUTORIZADA | CANCELADA`, `AUTORIZADA → PAGADA | CANCELADA` y `PAGADA → REALIZADA`, además de quedarse en el mismo estado (la reprogramación); una `REALIZADA` o `CANCELADA` no cambia nunca; la persona y el precio solo cambian mientras está `CREADA`, y quién autorizó y cuándo no cambia una vez escritos. La RLS está activada y forzada, sin política de `DELETE`: una clase se cancela, no se borra. `aquagestion_app` tiene `SELECT` e `INSERT`, y `UPDATE` solo de los campos que cambian (nunca la academia, quién la creó, cuándo ni la clave de idempotencia), en `PRIVILEGIOS_APP` (`backend/src/infraestructura/prisma/privilegios-app.ts`) y en `scripts/lib/rol-app.mjs`.
  - **Pagos de una clase** (criterio 3; DT-2 y DT-3). `pagos.matricula_id` admitía nulos (desde la 039b, `pagos.cobro_id` hace ese papel) y `pagos.clase_particular_id` es la clase que se paga. Un pago es de un cobro o de una clase, exactamente una de las dos (`pagos_de_cobro_o_clase_particular`; antes, `pagos_de_matricula_o_clase_particular`). Con clase, el concepto es `CLASE_PARTICULAR` (`pagos_clase_particular_concepto`), hay a lo sumo un pago abierto por clase (índice único parcial) y la llave compuesta `(academia_id, clase_particular_id, alumno_id)` asegura que el pago es de la persona de la clase. Los pagos de matrícula no cambian.
  - **RN-13 en la base** (criterio 3; D-03 y D-23). Solo se paga una clase `AUTORIZADA`, por su precio: `pagos_clase_particular_cobrable` (`BEFORE INSERT` en `pagos`) lee la clase con `FOR SHARE` y rechaza con 23514 cualquier otro estado o monto. El trigger diferido `clases_particulares_pago_coherente`, en `clases_particulares` y en `pagos`, se revisa al confirmar la transacción: «pagada» quiere decir «tiene un pago confirmado». Una clase tiene un pago confirmado si y solo si está `PAGADA` o `REALIZADA`, y esas tienen exactamente uno; una `AUTORIZADA` no tiene ninguno confirmado, y una `CREADA` o `CANCELADA` no tiene ningún pago abierto.
  - **Orden de bloqueos** (criterio 26; DT-18, DT-25, DT-26 y DT-44). Actor (`usuarios`, con el entrenador en la misma sentencia cuando se asigna) → persona (`alumnos`) → clase (`clases_particulares`) → pagos de la clase → la caja, al final, dentro de `confirmarPagoEnTransaccion`. En la lista global de la 007a, `clases_particulares` va después de `matriculas` y antes de `pagos`. `bloquearFilasDeLaClase` (en `pagos/bloqueos.ts`) toma la persona, la clase y sus pagos con `FOR UPDATE`, y la usan el cobro, la verificación y la gestión. Quien cambia la persona de una clase bloquea la actual y la nueva en una sola sentencia ordenada por id (DT-26). Las lecturas sin bloqueo que deciden qué bloquear (la persona y el entrenador) van antes; si la persona cambió entre leerla y bloquearla (`ClaseParticularCambioDePersona`), quien llama repite la transacción, hasta 3 veces (DT-25).
  - **Cobro, verificación y caja** (criterios 17 a 26; DT-21 a DT-24, DT-40 y DT-41). El cobro en efectivo (`POST /api/clases-particulares/{id}/pago-efectivo`, con `COBRAR_CLASE_PARTICULAR`) y la aprobación de un Yape o una transferencia usan `confirmarPagoEnTransaccion` con `claseParticularId` en lugar de la matrícula, sin cuenta, solicitud ni matrícula. El comprobante (`PUT /api/clases-particulares/{id}/comprobante`) no consulta la caja: la caja de hoy abierta se exige al aprobar (DT-41), y el ingreso de Yape entra a la caja sin sumar al efectivo esperado (D-04). Cancelar con un pago en verificación responde `PAGO_EN_VERIFICACION`, y una `PAGADA` no se cancela nunca (DT-21). La clave del cobro es idempotente: un doble clic o un reintento no duplica el pago ni el ingreso.
  - **Gestión y auditoría** (criterios 4 a 16; DR-5 a DR-7; DT-23, DT-24, DT-27 y DT-32). `/api/clases-particulares` lo usa solo quien tiene `AUTORIZAR_CLASES_PARTICULARES` (el administrador). Editar solo es posible en `CREADA`; autorizar, en `CREADA` (una `AUTORIZADA`, `PAGADA` o `REALIZADA` responde 200 sin escribir, y una `CANCELADA`, 409); reprogramar, en `AUTORIZADA` (también con un pago en verificación) y en `PAGADA`; cancelar, en `CREADA` y en `AUTORIZADA` sin un pago pendiente. El alta responde 201 la primera vez y 200 con el mismo pedido y la misma clave en el reintento. La auditoría registra `CLASE_PARTICULAR_CREADA`, `_ACTUALIZADA`, `_AUTORIZADA`, `_REPROGRAMADA` y `_CANCELADA`, y los pagos de la clase, con `PAGO_REGISTRADO` (con `claseParticularId`) y `PAGO_APROBADO`.
  - **Choque y horario** (criterios 9 y 10; DR-4, DR-5, DT-10 y DT-28). Al crear, editar, autorizar o reprogramar, el inicio tiene que ser posterior a «ahora» (`RELOJ`, leído después de bloquear) y la fecha no puede estar a más de 366 días; si no, 409 `HORARIO_NO_PERMITIDO` con `PASADO` o `DEMASIADO_LEJOS`. `buscarChoque` (`disponibilidad.ts`, exportado por `index.ts`) mira, con la fila del entrenador ya bloqueada, sus clases particulares no `CANCELADAS` (también las `CREADA`) y sus clases grupales activas del mismo día de la semana. Por eso dos `CREADA` que se cruzan no se pueden autorizar las dos (`ENTRENADOR_OCUPADO`). Las pruebas del horario corren con el proceso en `TZ=Asia/Tokyo` y en UTC.
  - **Lectura, lista y web** (criterios 16, 38 y 39; DT-30, DT-36 a DT-39 y DT-43). La lista del administrador (`GET /api/clases-particulares`) trae un rango de como mucho 366 días, medido en días; si solo viene un extremo, el otro se calcula; tiene un tope de 500. «Por cobrar» (`GET /api/clases-particulares/por-cobrar`) trae las autorizadas de cualquier fecha, con un tope de 200. En `/panel/clases-particulares`, el administrador ve «Todas», «Nueva clase» y «Por cobrar»; la secretaria, solo «Por cobrar», sin pestañas de gestión. La web no calcula fechas: el rango por omisión lo pone la API. El ticket dice «Clase particular · fecha, hora a hora · Entrenador …», y la bandeja de pagos muestra el mismo rótulo.
  - **Helper `consultaCruda`** (DT-45). `comun/http/parametro-crudo.ts` exporta también `consultaCruda(solicitud)`, que lee todos los parámetros de la consulta tal como llegaron: un nombre repetido, o escrito con corchetes (`nombre[]=…`, `nombre[x]=…`), pasa a ser un arreglo que ningún esquema de texto acepta, y un nombre que la API no define queda en el objeto para que el esquema estricto responda 400. Lo usan las listas con varios filtros (clases particulares, asistencia, cajas, solicitudes, mensualidades y los paneles del alumno y del entrenador).
  - **Contrato, semilla y E2E** (criterios 37, 41 y 42; DT-31). `packages/contratos/src/clases-particulares.ts` trae los esquemas de alta, edición, reprogramación, cancelación, consulta y respuesta, y las constantes de los topes. La semilla de `delfines` trae dos clases de ejemplo (`backend/prisma/seed.ts`): la alumna Valeria (DNI `20000001`), con el entrenador de ejemplo (DNI `10000003`), autorizada para el 15/01/2027 a las 10:00, de 60 minutos y por S/ 50, y el cliente Rodrigo (DNI `20000002`), creada para el 16/01/2027 a las 11:00, de 45 minutos y por S/ 40. Repetir la semilla no las duplica ni pisa lo que se haya editado. `tiburones` no tiene clases particulares. `e2e/pruebas/clases-particulares.spec.ts` siembra su propia academia por SQL (`e2e/utilidades/sembrar-clases-particulares.ts`) y, al final, espera unos 60 s para no agotar el límite de ingresos (DT-42).
  - **Asistencia de la sesión (016b; criterio 29; D-07, DT-14, DT-46, DT-47 y DT-54).** Migración `20261203120000_asistencia_particular`. En `asistencias`, `matricula_id` y `clase_id` admiten nulos solo en las filas `PARTICULAR` con `clase_particular_id`, según el `CHECK` `asistencias_particular_coherente` (vale también para el dueño de las tablas). La llave compuesta `(academia_id, clase_particular_id, alumno_id)` apunta a la persona de la clase, y el índice único parcial `asistencias_una_por_clase_particular_key` deja una sola asistencia por clase. El trigger diferido `clases_particulares_asistencia_coherente` exige que una clase `REALIZADA` tenga exactamente una asistencia suya, y que una que no lo está no tenga ninguna. Las filas `PARTICULAR` con matrícula y clase de la 009 siguen valiendo, y el marcado de la 009 responde 409 `CLAVE_YA_USADA` ante la clave de una asistencia particular. Los privilegios de la app no cambian.
  - **Registro de la sesión (016b; criterios 30 a 34; DR-9, DR-13, DT-48 a DT-51).** `POST /api/clases-particulares/{id}/asistencia`, con `REGISTRAR_ASISTENCIA` (administrador y secretaria), está en `clases-particulares/asistencia.service.ts`. En una transacción bloquea el actor y, con `bloquearFilasDeLaClase`, la persona, la clase y sus pagos; inserta la asistencia de tipo `PARTICULAR`, sin matrícula ni clase grupal, y pasa la clase a `REALIZADA`. La ventana la decide `dominio/sesion.ts` en America/Lima: antes del inicio, 409 `CLASE_NO_INICIADA`; durante la clase, un solo clic, con la llegada en «ahora» y su estado según la tolerancia de la academia; desde el fin, registro posterior con `motivo` (`MOTIVO_OBLIGATORIO`, que se decide antes que la hora) y `horaLlegada` dentro de la clase (`HORA_FUERA_DE_LA_CLASE`). Con la misma clave, la misma clase responde 200 con lo mismo; otra asistencia de la misma clase responde `ASISTENCIA_YA_REGISTRADA`, y la clave de otra asistencia, `CLAVE_YA_USADA`. No exige mensualidad al día, no usa el QR y no mira el estado de la persona: una `PAGADA` de una persona `INACTIVO` se registra (DR-13). Audita `ASISTENCIA_PARTICULAR_REGISTRADA`, con el motivo en su columna (DT-51). No descuenta clases ni cuenta para «una por día», y las consultas del mes y la tarea de faltas no la cuentan (criterio 32).
  - **Por registrar (016b; criterio 35; DT-52 y DT-57).** `GET /api/clases-particulares/por-registrar` (`REGISTRAR_ASISTENCIA`) lista las `PAGADA` con fecha de hoy en Lima o anterior, por fecha, hora e id, con tope de 200 (`TOPE_DE_CLASES_POR_REGISTRAR`) y `hayMas`. No mira la ventana: una de hoy que todavía no empieza también aparece, con su hora de inicio. No bloquea, no escribe y no audita.
  - **Mis clases particulares (016b; criterio 36; RN-18, RN-21, DR-10, DT-53 y DT-58).** `GET /api/mi-horario/clases-particulares` (`VER_FICHA_ALUMNO` con alcance `SUS_ALUMNOS`, en `panel-entrenador/mis-clases-particulares.service.ts`) responde `{ hoy, clasesParticulares }` con las suyas `AUTORIZADA`, `PAGADA` o `REALIZADA` desde hoy en Lima, por fecha, hora e id. Cada una lleva la persona (nombres, apellidos, edad, nivel y el aviso médico como booleano), y nunca precio, pagos, DNI ni ficha. El entrenador sale de la sesión (`?entrenadorId=` se ignora) y «sus alumnos» no cambia. La lectura va en `REPEATABLE READ`, sin bloqueos ni auditoría, con `Cache-Control: no-store`. En la web es una sección de solo lectura debajo del horario de `/panel/mi-horario` (`MisClasesParticulares.tsx`).
  - **Web de la sesión (016b; criterios 38 y 40; DT-55 y DT-56).** La pestaña «Por registrar» dice si cada clase todavía no empieza, está en curso o ya terminó. El diálogo «Registrar asistencia» elige su modo con el reloj del navegador en Lima, solo para mostrar: manda la respuesta de la API, y `MOTIVO_OBLIGATORIO` lo cambia a registro posterior. Las pestañas dependen de su permiso: «Todas» y «Nueva clase», de `AUTORIZAR_CLASES_PARTICULARES`; «Por cobrar», de `COBRAR_CLASE_PARTICULAR`; y «Por registrar», de `REGISTRAR_ASISTENCIA`.
  - **Contratos y E2E (016b; criterios 37 y 42, partes [016b]).** `packages/contratos/src/clases-particulares.ts` suma `registrarAsistenciaParticularSchema` (estricto: `claveIdempotencia` obligatoria, y `horaLlegada` y `motivo` opcionales), `respuestaAsistenciaParticularSchema`, `respuestaClasesPorRegistrarSchema` y `misClasesParticularesSchema`. La E2E `e2e/pruebas/clases-particulares.spec.ts` registra con motivo una clase pagada de ayer, sembrada por SQL, y comprueba la vista del entrenador con una clase de mañana ya `REALIZADA`.
  - **Lo que todavía no trae.** Ni códigos de descuento (DR-7 de 015), ni devoluciones ni cancelar una pagada (DR-7), ni el pago desde el enlace de seguimiento ni los correos de aviso (DR-8), ni la clase en el panel del alumno y del apoderado (DR-11). Como riesgos aceptados de la spec: el choque no se revisa al crear una clase grupal, y una devolución de dinero queda fuera del sistema.
- **Lo que construye la historia 017a** (días de cierre; criterios 1 a 22 de `specs/017-dias-cierre-recuperacion/spec.md`, en la entrega 017a; la 017b, con las recuperaciones, va en la misma carpeta, criterios 23 a 42, y se describe en el bloque siguiente). Una migración, `20261205120000_cierres`, que crea los tipos `motivo_cierre` y `estado_cierre`, la tabla `cierres` y los cuatro triggers que se describen abajo. El módulo nuevo es `backend/src/modulos/cierres/` (`cierres.module.ts`, registrado en `app.module.ts`; DT-11): `cierres.controller.ts` (`/api/cierres`), `cierres.service.ts` (registrar y anular, con su auditoría), `lectura.ts` (la lista, el detalle con los afectados y las particulares que se cruzan), `bloqueo.ts` (los dos consultivos de cierres), `dominio/` (`franja.ts`, `afectacion.ts`, `permitido.ts` y `calendario.ts`, sin base de datos), `errores.ts` e `index.ts`, que es el contrato público para las historias siguientes. Los contratos están en `packages/contratos/src/cierres.ts`, y la web, en `frontend/src/modulos/cierres/`.
  - **Tabla `cierres`, RLS y privilegios** (criterio 1; DT-1 y DT-2). Cada fila es un día: «todo el día», sin horas, o una franja en horas enteras con `08:00 ≤ hora_inicio < hora_fin ≤ 20:00` (`cierres_franja_valida`; desde la 038a, `06:00 ≤ hora_inicio < hora_fin ≤ 21:00`). El `detalle` es nulo o de 3 a 200 caracteres visibles, y es obligatorio con `OTRO` (`cierres_detalle_valido`). La `fecha` va de 2000 a 2100, y un cierre `ANULADO` lleva las tres columnas de la anulación, con `anulado_en ≥ registrado_en` (`cierres_anulacion_coherente`). Tiene llaves compuestas a `academias` y a `usuarios` (`registrado_por` y `anulado_por`), sin cascada, y el índice `(academia_id, fecha)`. La RLS está activada y forzada, con políticas de `SELECT`, `INSERT` y `UPDATE`, y sin `DELETE`: un cierre se anula, no se borra. `aquagestion_app` tiene `SELECT` e `INSERT`, y `UPDATE` solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, en `PRIVILEGIOS_APP` (`backend/src/infraestructura/prisma/privilegios-app.ts`) y en `scripts/lib/rol-app.mjs`.
  - **Transiciones y superposición** (criterio 2; DT-21). `cierres_transiciones` (`BEFORE UPDATE`, por fila) deja solo `VIGENTE → ANULADO`: un `ANULADO` no cambia nunca, y la fecha, la franja, el motivo, el detalle, quién registró y cuándo quedan congelados. `cierres_sin_superposicion` (`BEFORE INSERT`) rechaza con 23514 un cierre que se cruza con otro vigente de su academia y fecha. Las dos funciones son `SECURITY INVOKER`, con `SET search_path = pg_catalog, public` y `REVOKE ALL … FROM PUBLIC`.
  - **Defensa en `asistencias` e `inasistencias`** (criterio 3; DT-10). `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (`BEFORE INSERT`, por fila) revisan cada fila con `clase_id`: si la ocurrencia de esa fecha se cruza con un cierre vigente de la academia de la fila, responden 23514, aunque la escritura no pase por la API. Las filas `PARTICULAR` sin `clase_id` no se revisan (DR-6). No son diferidos: leen los cierres bajo la RLS de la transacción, en el mismo contexto de la fila. No toman bloqueo; la serialización la da el consultivo de la API (deuda S-3 de la 017a en `specs/backlog.md`).
  - **Registrar y anular** (criterios 7 a 10; DR-2 a DR-4; DT-14, DT-15, DT-21 y DT-22). `POST /api/cierres` toma `bloquearActorVigente`, el consultivo exclusivo de cierres de la academia y, después, «ahora». La clave de idempotencia responde 200 sin escribir si el pedido es el mismo, y 409 `CLAVE_YA_USADA` si no. El cierre debe empezar después de «ahora» y como mucho 366 días adelante (409 `CIERRE_NO_PERMITIDO`, con `detalles.motivo` `PASADO` o `DEMASIADO_LEJOS`), y no puede cruzarse con otro vigente (409 `CIERRE_SUPERPUESTO`, con `detalles.cierre`). `POST /api/cierres/{id}/anulacion` pide un motivo de 3 a 200 caracteres y pasa el cierre a `ANULADO`; un cierre que ya empezó no se anula (409 `CIERRE_YA_EMPEZO`). `anulado_en` es el mayor entre «ahora» y `registrado_en`, por si el reloj de la app quedó por detrás (F-1 de la ronda 1). Anular no bloquea la fila: el consultivo exclusivo ya serializa la academia. Cada escritura audita en su transacción (`CIERRE_REGISTRADO` o `CIERRE_ANULADO`), con la IP y sin DNI.
  - **Lista, detalle y afectados** (criterios 11 y 12; DT-3, DT-12 y DT-23). `GET /api/cierres?desde=&hasta=` lista los de la academia con su fecha en el rango, de los dos estados, como mucho 500. `GET /api/cierres/{id}` trae el cierre con sus clases afectadas: las `activo` del día de la semana de la fecha cuya ocurrencia se cruza con la franja (un «todo el día» es `[00:00, 24:00)` en Lima). Cada clase lleva sus alumnos, los de la matrícula del mes `VIGENTE` o `RESERVADA` con pago pendiente cuya mensualidad incluye la ocurrencia; se calculan al leer, no se guardan. Trae también las particulares `CREADA`, `AUTORIZADA` o `PAGADA` que se cruzan. No hay DNI, ficha médica, apoderado ni contacto, y un cierre anulado no trae afectados. Ninguna lectura escribe, bloquea ni audita.
  - **Consultivo de cierres y orden de bloqueos** (criterio 16; DT-4, DT-16 y DT-18). `bloqueo.ts` toma `cierres:{academia}` con `pg_advisory_xact_lock` (exclusivo: registrar y anular) o con `pg_advisory_xact_lock_shared` (compartido: marcado, registro posterior, tarea de faltas y escrituras de particulares), llamado con `$executeRaw`, porque las funciones devuelven `void`. El orden general es `usuarios` (`bloquearActorVigente`) → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `cobros` (desde la 039b) → `matriculas` → `clases_particulares` → `pagos` → `cupos_por_hora` (desde la 038b, `bloquearHorasParaCupo`) → `clases` → la caja (`descuentos` estuvo aquí hasta la 039a). Registrar y anular no bloquean ninguna fila después del exclusivo; el marcado, el registro posterior, la tarea de faltas y las escrituras de particulares toman el compartido antes de cualquier otra fila. La lista está en `backend/src/modulos/cierres/index.ts`.
  - **Marcado, registro posterior y faltas** (criterios 13 a 15; DT-6 y DT-19). `CLASE_CERRADA` (alerta `AMARILLA`, en `packages/contratos/src/asistencia.ts`) va después de `FUERA_DE_HORARIO` y antes de `CLASE_NO_INCLUIDA` en el marcado, y después de `FUERA_DE_HORARIO` y antes de `CLASE_NO_TERMINADA` en el registro posterior. `asistencia/dominio/validaciones.ts` recibe `claseCerrada` (ausente = falso). `marcado.service.ts` toma el compartido justo después de `bloquearActorVigente`, lee los cierres del día y responde 409 sin escribir ni auditar. `faltas.service.ts` toma el compartido después de su `pg_try_advisory_xact_lock`, y sus candidatos excluyen las ocurrencias cerradas: el día de cierre no es falta, y las ocurrencias no cerradas del mismo día sí. La clase cerrada no cambia `clases_usadas` ni `clases_totales` (RN-33).
  - **Clases particulares** (criterio 17; DR-6 y DT-20). `clases-particulares/gestion.service.ts` toma el compartido después de `bloquearActorVigente` en crear, editar, autorizar y reprogramar. Una particular cuyo `[inicio, fin)` se cruza con un cierre vigente responde 409 `HORARIO_CERRADO`, con `detalles.cierre`, después de `HORARIO_NO_PERMITIDO` y antes del choque del entrenador. Reprogramar lo revisa siempre; editar, solo si cambian la fecha, la hora o la duración. Una particular ya creada no cambia sola: aparece en «Particulares que se cruzan» del detalle del cierre.
  - **Contratos y web** (criterios 19 y 20; DT-24 a DT-27). `packages/contratos/src/cierres.ts` exporta `MOTIVOS_CIERRE`, `ESTADOS_CIERRE`, `registrarCierreSchema`, `anularCierreSchema`, `cierreSchema`, `respuestaCierresSchema` y `detalleCierreSchema`, todos estrictos; `asistencia.ts` suma `CLASE_CERRADA: 'AMARILLA'`. En la web, `/panel/cierres` (`PaginaCierres.tsx`, con `FormularioCierre.tsx` y `DialogoAnularCierre.tsx`) y `/panel/cierres/:id` (`DetalleCierre.tsx`) van dentro de `RequierePermiso` con `REGISTRAR_DIAS_CIERRE`, y «Días de cierre» aparece en el inicio del panel solo para el administrador. La web no decide nada. El detalle enlaza las particulares a la lista de «Clases particulares», no a cada «Reprogramar» (DT-26), porque la 016 no tiene enlaces profundos.
  - **Semilla y E2E** (criterio 21). `backend/prisma/seed.ts` agrega a `delfines` el cierre de ejemplo (`CIERRES_DE_EJEMPLO`): un feriado de todo el día el lunes 18/01/2027, con clave de idempotencia fija y sin auditoría. Repetir la semilla no lo duplica ni pisa lo que se haya hecho con él. `tiburones` no tiene cierres. `e2e/pruebas/cierres.spec.ts` siembra su propia academia por SQL (`e2e/utilidades/sembrar-cierres.ts`) y no depende de la semilla ni de la hora.
  - **Lo que todavía no trae.** Las recuperaciones, que son la 017b y se describen en el bloque siguiente. La deuda de la 017a está en `specs/backlog.md`, en la nota de la 017.
- **Lo que construye la historia 017b** (recuperaciones de los días de cierre; criterios 23 a 42 de `specs/017-dias-cierre-recuperacion/spec.md`, en la entrega 017b; DR-7 a DR-9, P-1 y D-33). Cuatro migraciones, en este orden: `20261206120000_recuperaciones_cierre` (la tabla, sus restricciones, la RLS, los privilegios y los triggers), `20261206130000_recuperaciones_cierre_otra_academia` (el trigger de coherencia deja que la política de la RLS rechace con 42501 una fila de otra academia), `20261207120000_recuperacion_fuera_de_una_por_dia` (D-33: los índices de «una por día» de `asistencias`) y `20261207130000_recuperaciones_cierre_vigente` (la columna `vigente`, DT-30, y la única migración de datos de la 017, DT-45). El módulo `cierres/` suma `recuperaciones.service.ts` (asignar y cambiar), `dominio/recuperacion.ts` (la hora de fin, la ventana y el motivo por el que no se permite, sin base de datos) y las lecturas de `lectura.ts`. Los contratos están en `packages/contratos/src/cierres.ts`, y la web, en `frontend/src/modulos/cierres/` y en los dos paneles.
  - **Tabla `recuperaciones_cierre`** (criterios 23 y 24; DR-7, DT-5 y DT-30). Una fila es la sesión de reemplazo de una clase afectada por un cierre: una fecha del mismo mes, una hora en punto de 08:00 a 19:00 (desde la 038a, de 06:00 a 20:00) y una hora de duración (`recuperaciones_cierre_bloque`). Tiene `academia_id`, `cierre_id`, `clase_id`, `fecha`, `hora_inicio`, `hora_fin`, quién la asignó y quién la cambió por última vez, y `vigente`, con llaves compuestas a `cierres`, `clases` y `usuarios`, sin cascada. Como mucho una por clase y cierre (`recuperaciones_cierre_una_por_clase_key`) y una vigente por clase y fecha (`recuperaciones_cierre_una_por_dia_key`). Ese último índice es parcial, `WHERE vigente`, porque PostgreSQL no admite una subconsulta al cierre en un índice parcial: por eso la columna `vigente` refleja el estado del cierre. `vigente` nace en verdadero y solo el trigger de la anulación lo pone en falso, así que vale verdadero si y solo si su cierre está `VIGENTE`. La RLS está activada y forzada. `aquagestion_app` tiene `SELECT` e `INSERT`, y `UPDATE` solo de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por`, `actualizado_en` y `vigente`.
  - **Triggers de la recuperación y de la anulación** (criterios 23, 24 y 42; DT-30). `recuperaciones_cierre_coherente` (`BEFORE INSERT OR UPDATE`): una fila nace vigente; su cierre está `VIGENTE` y la clase es una de sus afectadas; la fecha es del mismo mes y no cae en el día de la semana de la clase; la ventana no se cruza con un cierre vigente; el cierre y la clase no cambian; la fecha y las horas no cambian si la clase ya tiene una asistencia o una falta en la fecha anterior; `vigente` solo pasa de verdadero a falso, y solo si el cierre está `ANULADO`; una fila no vigente no cambia ninguna otra columna. `recuperaciones_cierre_al_anular` (`AFTER UPDATE OF estado` en `cierres`) pone `vigente = false` en la misma transacción que anula el cierre. `cierres_anulacion_sin_asistencias` (`BEFORE UPDATE` en `cierres`) no anula si hay una asistencia o una falta en la fecha y la clase de una de sus recuperaciones. `cierres_sin_superposicion` (nueva versión) tampoco deja que un cierre vigente se cruce con la ventana de una recuperación vigente. `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (nuevas versiones) comparan la fila con la ventana de la recuperación vigente de su clase y fecha, en lugar de con las horas de la clase. `asistencias_recuperacion_coherente` (`BEFORE INSERT` en `asistencias`) exige que una `RECUPERACION` sea de una recuperación vigente de esa clase y fecha, y que llegue dentro de su ventana en America/Lima. Las funciones nuevas son `SECURITY INVOKER`, con `search_path` fijo y sin `EXECUTE` para `PUBLIC`.
  - **Índices de «una por día» (D-33)** (criterio 41; DT-44). `asistencias_un_dia_key` se vuelve a crear con `WHERE tipo NOT IN ('PARTICULAR', 'RECUPERACION')`, y `asistencias_una_por_recuperacion_key` admite una sola asistencia por alumno, clase y fecha con `WHERE tipo = 'RECUPERACION'`. La asistencia de una recuperación no cuenta para «una asistencia por día»: el alumno puede ir a su clase normal y a la recuperación el mismo día, y cada una descuenta su clase.
  - **Sesiones del día** (criterio 41; P-1, DT-17 y DT-46). Una sesión es la clase normal del día o una recuperación vigente con esa fecha. `dominio/sesiones.ts` (`elegirSesion`, `esAsistenciaDeLaSesion` y `asistenciaDeLaSesionElegida`, funciones puras) elige la sesión cuya ventana contiene «ahora» o, si ninguna la contiene, la primera. Dos sesiones que empiezan a la misma hora cuentan como una (P-1): la asistencia de una cuenta como la de todas. La clase normal solo gana si su ocurrencia está incluida en la mensualidad; si no, cede ante la recuperación de esa hora (ronda 2, B-2). El marcado, el registro posterior y la consulta del mes (`ORDER BY s.fecha, COALESCE(r.hora_inicio, c.hora_inicio)`) usan esa misma regla.
  - **Faltas de la recuperación** (criterio 31; RN-14; DT-37 y DT-51). La tarea de faltas registra una falta por la clase y la fecha de la recuperación cuando el alumno no va a ella. Quien no va ni a su clase normal ni a la recuperación del mismo día, a distinta hora, recibe dos faltas. Como mucho una falta por hora: la falta de la clase normal no se genera si el alumno tiene a esa hora una asistencia de recuperación, y la de la recuperación no se genera si a esa hora ya cuenta la clase normal incluida o una recuperación que P-1 elige antes.
  - **Asignar y cambiar** (criterios 25 a 28; DR-7 a DR-9; DT-16, DT-28 y DT-44). `PUT /api/cierres/{id}/recuperaciones/{claseId}` (`REGISTRAR_DIAS_CIERRE`) asigna o cambia la recuperación de una clase afectada. Es idempotente por contenido y responde 200 con `{ recuperacion }`. Ni `{id}` ni `{claseId}` pasan por pipes: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia. El orden de bloqueos es `bloquearActorVigente` con el entrenador actual de la clase como objetivo (`usuarios`, DT-28), el consultivo exclusivo de cierres (DT-16), el cierre y la clase (404 si no están) y, después, «ahora», leído con `RELOJ` después de bloquear. Si el entrenador de la clase cambió entre la lectura y el bloqueo, la transacción se repite, hasta 3 intentos (`INTENTOS`). Un rechazo no escribe ni audita, y tampoco un 200 sin cambios. La auditoría es `RECUPERACION_ASIGNADA` la primera vez y `RECUPERACION_CAMBIADA` después, con el motivo y los datos antes y después, sobre la entidad `cierre`. La recuperación es del mismo mes que el cierre, de otro día de la semana que la clase (DR-9), a una hora en punto de 08:00 a 19:00 (desde la 038a, de 06:00 a 20:00, y nunca en domingo), con el mismo entrenador, y no empieza antes de «ahora». Los errores 409 son `HORARIO_NO_PERMITIDO`, con `motivo` `PASADO`, `DOMINGO` (desde la 038a), `OTRO_MES` o `DIA_DE_LA_CLASE` (en ese orden; el código existe también en la 016); `ALUMNOS_CON_CLASE_ESE_DIA`, con `detalles.alumnos` (nombres, sin DNI), si algún alumno de la clase ya tiene otra clase o recuperación ese día; `ENTRENADOR_OCUPADO`, con `choque.tipo` `RECUPERACION`, si el entrenador tiene otra sesión a esa hora; `RECUPERACION_YA_EMPEZO`; `CIERRE_ANULADO`; `MOTIVO_OBLIGATORIO`, al cambiar sin un motivo de 3 a 200 caracteres; y `RECUPERACION_EN_EL_CIERRE`, con `detalles.recuperaciones`, que responde el registro de un cierre que se cruza con una recuperación vigente.
  - **Consulta del mes y paneles** (criterios 34, 36 y 37; DT-33 y DT-34). `GET /api/mi-panel/cierres` (`VER_CARNET`, con alcance propio) y `GET /api/mi-horario/cierres` (`VER_FICHA_ALUMNO`, con el alcance del entrenador) responden `{ hoy, cierres }`, con `Cache-Control: no-store`, en solo lectura y en una transacción `REPEATABLE READ`. El del alumno trae solo las clases de su matrícula `VIGENTE` del mes del cierre, con la recuperación de cada una. El del entrenador trae las clases cuyo `entrenador_id` es el suyo, con su número de alumnos afectados y sin nombres, y no lista las que no tienen alumnos afectados ni recuperación (DT-34).
  - **Web** (criterio 39). En `/panel/cierres/:id`, cada clase afectada dice «Recuperación: …» o «Recuperación por definir», con el botón «Asignar recuperación» o «Cambiar recuperación»; `DialogoRecuperacion.tsx` pide el motivo solo al cambiar. La tarjeta del cierre en la lista suma «N sin recuperación» cuando hay clases sin recuperar. El panel del alumno (`MisCierres.tsx`, en `PanelDelAlumno.tsx`) y «Mi horario» del entrenador (`MisCierresDelEntrenador.tsx`, en `PaginaMiHorario.tsx`) muestran «Cierres y recuperaciones». Las listas de asistencia marcan con «Recuperación» la sesión de ese tipo (`ResultadoAsistencia.tsx` y `ListaDeAsistencia.tsx`).
  - **Semilla y E2E** (criterios 38 y 39). `backend/prisma/seed.ts` agrega `RECUPERACIONES_DE_EJEMPLO`: la clase Intermedio de los lunes a las 19:00 de Mario Castro Vega (`10000003`), que cierra el feriado del 18/01/2027, se recupera el sábado 23/01/2027 de 10:00 a 11:00. La asigna la administradora de ejemplo, con `WHERE NOT EXISTS` y sin auditoría. `e2e/pruebas/recuperaciones.spec.ts` siembra su propia academia (`e2e/utilidades/sembrar-recuperaciones.ts`) y comprueba la asignación del administrador y lo que ve la alumna en su panel.
  - **Lo que todavía no trae.** La 018 (clases recuperables por alumno y agenda en otra clase con cupo), la 020 (asistir a la recuperación de otra clase o en otro horario), la recuperación por alumno, con otro entrenador o de otra duración (DR-7) y el reporte R15 (Fase 3). `asistencias_recuperacion_coherente` solo deja una `RECUPERACION` de una recuperación vigente de un cierre vigente: si la 018 o la 020 la usan para otra cosa, su spec decide con Bryan si cuenta para «una por día», y el trigger y el índice cambian. La deuda de la 017b está en `specs/backlog.md`.
- **Lo que construye la historia 018a** (clases recuperables; criterios 1 a 18 de `specs/018-clases-recuperables/spec.md`, en la entrega 018a; la 018b, la agenda, va en la misma carpeta, criterios 19 a 43, y se describe en el bloque siguiente). Una migración, `20261208120000_clases_recuperables`, que crea el tipo `estado_clase_recuperable`, la tabla `clases_recuperables` y su trigger `clases_recuperables_coherente`. El módulo nuevo es `backend/src/modulos/recuperables/` (`recuperables.module.ts`, registrado en `app.module.ts`; DT-13): `recuperables.controller.ts` (dos controladores: `alumnos/{id}/clases-recuperables`, para la ficha y la habilitación, y `clases-recuperables/{id}/anulacion`), `recuperables.service.ts` (la ficha, habilitar y anular, con su auditoría), `lectura.ts` (las consultas con sus bloqueos, el panel y `resumenParaElEscaneo`), `dominio/` (`meses.ts`, `estado.ts` y `habilitacion.ts`, funciones puras con sus pruebas unitarias), `errores.ts` e `index.ts`, que es el contrato público para la 018b. Los contratos están en `packages/contratos/src/recuperables.ts`, y la web, en `frontend/src/modulos/recuperables/`, con la sección de la ficha, el escaneo y el panel del alumno.
  - **Tabla `clases_recuperables`, RLS y privilegios** (criterio 1; DT-1, DT-2 y DT-3). Cada fila es una habilitación de las clases no usadas de la matrícula del mes anterior: el alumno, su `matricula_origen_id`, `cantidad` (de 1 a 50), `usadas` (de 0 a `cantidad`), `fecha_limite`, `motivo` (de 3 a 200 caracteres con uno visible), `estado` (`VIGENTE` o `ANULADA`), quién la autorizó y cuándo, y, si se anula, quién y cuándo, con su motivo. `VENCIDA` y `AGOTADA` no se guardan: se calculan al leer. Tiene llaves compuestas a `academias`, `alumnos`, `matriculas (academia_id, id, alumno_id)` y `usuarios` (`autorizado_por` y `anulado_por`), sin cascada; los únicos `(academia_id, id)`, `(academia_id, id, alumno_id)` y `(academia_id, clave_idempotencia)`, y el único parcial `clases_recuperables_una_por_matricula_key`, que deja una sola `VIGENTE` por matrícula de origen. La RLS está activada y forzada, con políticas de `SELECT`, `INSERT` y `UPDATE`, y sin `DELETE`. `aquagestion_app` tiene `SELECT` e `INSERT`, y `UPDATE` solo de `usadas`, `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, en `PRIVILEGIOS_APP` (`backend/src/infraestructura/prisma/privilegios-app.ts`) y en `scripts/lib/rol-app.mjs`.
  - **Defensa en la base** (criterio 1; DT-3 y DT-18). Los `CHECK` de la cantidad y de las usadas, de la fecha (de 2000 a 2100 y no anterior a la fecha de Lima de `autorizado_en`), del motivo y de la anulación (`ANULADA` lleva las tres columnas de la anulación, un motivo de 3 a 200 caracteres visibles, `anulado_en ≥ autorizado_en` y `usadas = 0`). El trigger `clases_recuperables_coherente` (`BEFORE INSERT OR UPDATE`, por fila, `SECURITY INVOKER`, `search_path` fijo y `REVOKE ALL … FROM PUBLIC`) exige al insertar que la fila nazca `VIGENTE` con `usadas` 0, que la matrícula de origen esté `FINALIZADA` y que `cantidad` no pase de sus clases no usadas. Al actualizar, `usadas` solo sube de uno en uno mientras la fila está `VIGENTE`, o la fila pasa a `ANULADA` sin cambiar `usadas`; una `ANULADA` no cambia nunca, y las demás columnas no cambian. Si la matrícula no es visible (otra academia o inexistente), el trigger no juzga y responde la llave compuesta (23503, como DT-38 de 017). Después de habilitar, nada en la base impide cambiar la matrícula de origen: es la deuda M-1 de `specs/backlog.md`.
  - **Permisos y rutas** (criterio 2; DR-5, A2 y DT-9). `packages/contratos/src/permisos.ts` suma `HABILITAR_CLASES_RECUPERABLES` (solo `ADMIN`) y `AGENDAR_RECUPERACION` (`ADMIN` y `SECRETARIA`). `GET /api/alumnos/{id}/clases-recuperables` (`AGENDAR_RECUPERACION`) responde la ficha; el `POST` a la misma ruta (`HABILITAR_CLASES_RECUPERABLES`) habilita; `POST /api/clases-recuperables/{id}/anulacion` (`HABILITAR_CLASES_RECUPERABLES`) anula, y `GET /api/mi-panel/clases-recuperables` (`VER_CARNET`, alcance `PROPIO`) responde al alumno o al apoderado de la sesión. Las lecturas van con `Cache-Control: no-store`, y `/clases-recuperables` está en `PREFIJOS_SIN_HEAD` (`backend/src/modulos/caja/head-sin-ruta.ts`). Los inventarios de escrituras del alumno y del entrenador no cambian.
  - **Habilitar** (criterios 5 a 7; DR-1 a DR-3; DT-8). Con `habilitarRecuperablesSchema` (estricto), la transacción toma en este orden: `bloquearActorVigente` (`usuarios`), el alumno con `FOR UPDATE` (`alumnos`), la clave de idempotencia (misma clave y mismo pedido: 200 con la misma habilitación; otro pedido: 409 `CLAVE_YA_USADA`), «ahora» y la matrícula de M−1 con `FOR SHARE` (`matriculas`). `habilitacion.ts` decide en el orden del criterio 5: alumno `INACTIVO`; sin clases no usadas (`SIN_CLASES_NO_USADAS`, con `motivo` `SIN_MATRICULA`, `MES_NO_CERRADO` o `TODAS_USADAS`); ya habilitadas (`YA_HABILITADAS`); cantidad mayor que las no usadas (`CANTIDAD_MAYOR_QUE_NO_USADAS`), y fecha límite fuera de hoy o del último día de M+1 (`FECHA_LIMITE_NO_PERMITIDA`, con `desde` y `hasta`). Inserta la `VIGENTE` con `usadas` 0, responde 201 (200 en un reintento) y audita. Un 23505 de `clases_recuperables_una_por_matricula_key` o de la clave se reintenta una vez: la segunda vuelta decide con lo confirmado. No toca matrículas, asistencias, faltas, cupos, pagos ni caja.
  - **Anular** (criterios 8 y 9; DR-4 y DT-22). Con `anularRecuperablesSchema` (`motivo`), la transacción toma `bloquearActorVigente`, lee la habilitación sin bloquear para saber su alumno (DT-19), toma el alumno con `FOR UPDATE`, la habilitación con `FOR UPDATE` y «ahora». Si ya está `ANULADA`, responde 200 con la anulación que había, sin escribir ni auditar. Con `usadas` mayor que 0, responde 409 `RECUPERABLES_CON_USO`. Si no, la pasa a `ANULADA`, con `anulado_en` igual a «ahora» o a `autorizado_en`, si el reloj de la app quedó por detrás. Editar no existe: se anula y se habilita otra. En esta entrega ninguna ruta suma `usadas`, así que la anulación siempre procede desde la API; eso llega con la agenda (018b).
  - **Auditoría** (criterio 9; RN-22 y 11.4). En la misma transacción, con la IP y sin DNI, sobre la entidad `clase_recuperable`: `CLASES_RECUPERABLES_HABILITADAS` (con el `motivo`, el alumno, el mes de origen, las no usadas, la cantidad y la fecha límite) y `CLASES_RECUPERABLES_ANULADAS` (con el `motivo`, y el estado, la cantidad y las usadas antes y después). Un 200 de reintento y un rechazo no auditan.
  - **Estado visible y disponibles** (criterio 10; DT-2 y DT-23). `estadoVisible` se calcula al leer con «hoy» de Lima: `ANULADA` si está anulada; si no, `VENCIDA` si hoy es posterior a `fecha_limite`; si no, `AGOTADA` si `usadas` iguala a `cantidad`; si no, `VIGENTE`. `disponibles` es `cantidad − usadas` solo en `VIGENTE`. No hay tarea programada: el cambio de día en Lima no escribe nada.
  - **Ficha, escaneo y panel** (criterios 11 a 13; DT-10, DT-21 y DT-23). La ficha (`recuperablesDelAlumnoSchema`) se lee en `RepeatableRead`, sin bloqueos ni auditoría: `mesAnterior` (con las clases totales, las usadas, las no usadas, el estado y `habilitable`) y las habilitaciones de los últimos 12 meses por `autorizado_en`, de la más nueva a la más vieja, sin DNI, ficha médica ni apoderado. El escaneo suma `recuperables` (`disponibles` y `vencenEl`) a `resultadoAsistenciaSchema` y a `rechazoAsistenciaSchema`, solo cuando hay disponibles y el escaneo no es un registro posterior. `resumenParaElEscaneo` lo lee después de «ahora», en la misma transacción y sin bloqueos, y no cambia ninguna decisión ni el orden de las validaciones. El panel del alumno lista las habilitaciones no anuladas cuya fecha límite es de los últimos 60 días o posterior, por fecha límite y, en empate, por mes de origen, sin ids ni quién las autorizó.
  - **Errores** (DT-12). Nuevos: `SIN_CLASES_NO_USADAS`, `YA_HABILITADAS`, `CANTIDAD_MAYOR_QUE_NO_USADAS`, `FECHA_LIMITE_NO_PERMITIDA` y `RECUPERABLES_CON_USO`. Se reutilizan `SOLICITUD_INVALIDA`, `NO_ENCONTRADO` (también para un `{id}` que no es UUID, de otra academia o de un `CLIENTE`), `CLAVE_YA_USADA` (de `pagos/errores.ts`) y `ALUMNO_INACTIVO`.
  - **Web** (criterio 15). En `/panel/alumnos/{id}`, la sección «Clases recuperables» (`SeccionRecuperables.tsx`, para `AGENDAR_RECUPERACION`) muestra el mes anterior y las habilitaciones con su estado. Solo con `HABILITAR_CLASES_RECUPERABLES` ofrece «Habilitar», cuando el mes anterior es habilitable, y «Anular» con motivo (`DialogoHabilitar.tsx` y `DialogoAnular.tsx`). En `/panel/asistencia`, el resultado y el rechazo muestran «Recuperables: 2, vencen el 15/11» (`ResultadoAsistencia.tsx`, con la fecha corta sin ceros a la izquierda). El panel del alumno muestra «Clases recuperables» (`MisRecuperables.tsx`) solo si tiene alguna. La web no decide nada.
  - **Semilla y E2E** (criterio 16). `backend/prisma/seed.ts` agrega `RECUPERABLE_DE_EJEMPLO`: la alumna Camila Sofía Huamán Torres (DNI `20000004`), `ALUMNO_VENCIDO`, con su matrícula del mes anterior `FINALIZADA` (cuatro clases sin usar) y una habilitación `VIGENTE` de dos clases hasta el último día del mes siguiente al de la siembra (DR-2; la 018b cambió esa fecha, F2), autorizada por la administradora de ejemplo. Todo se crea junto y solo si la alumna no existe (se reconoce por su DNI): repetir la semilla no la duplica ni pisa lo que se haya hecho con ella, y no deja auditoría. `tiburones` no tiene habilitaciones. `e2e/pruebas/clases-recuperables.spec.ts` siembra su propia academia por SQL (`e2e/utilidades/sembrar-clases-recuperables.ts`) y no depende de la semilla ni de la hora.
  - **Lo que la 018a no trae.** La agenda (018b, en el bloque siguiente): agendar una recuperación en otra clase del mismo nivel, marcarla, registrar su falta, la ocupación por día en el cupo (hasta la 038b, en el aforo) y los paneles de la agenda. Hasta entonces, nada suma `usadas`. Con la semilla tal como viene, el alumno no ve su panel, porque ninguna cuenta de ejemplo está ligada a un alumno (ver «Probar el panel del alumno» en la guía).
- **Lo que construye la historia 018b** (agenda de recuperación; criterios 19 a 43 de `specs/018-clases-recuperables/spec.md`, en la entrega 018b). La migración `20261209120000_recuperaciones_agendadas` crea el tipo `estado_recuperacion_agendada` y la tabla `recuperaciones_agendadas`; la migración `20261209130000_asistencia_de_agendada` reemplaza la función `asistencias_recuperacion_coherente`, con el mismo trigger y el mismo nombre de restricción. El código nuevo está en `backend/src/modulos/recuperables/` (la agenda, la cancelación por cierre y las lecturas de la agenda), en `matriculas/ocupacion.ts` (el cupo por día), en `asistencia/` (el marcado, el posterior, las faltas y la consulta del mes) y en `panel-alumno/` y `panel-entrenador/` (los paneles). La web está en `frontend/src/modulos/recuperables/` (`DialogoAgendar.tsx` y `DialogoCancelar.tsx`) y en los paneles.
  - **Tabla `recuperaciones_agendadas`** (criterio 19; DT-1 y DT-4). Cada fila es una recuperación de una habilitación en una clase `activo` del nivel del alumno, en una fecha que es el día de la semana de esa clase. Guarda `clase_recuperable_id`, `alumno_id`, `clase_id`, `fecha`, `estado` (`AGENDADA` o `CANCELADA`), `asistencia_id` (nula hasta que se marca), quién la agendó y cuándo y, si se cancela, quién, cuándo y el motivo. Son únicos `(academia_id, id)`, `(academia_id, clave_idempotencia)` y `(academia_id, asistencia_id)`; el parcial `recuperaciones_agendadas_una_por_dia_key` deja una sola `AGENDADA` por alumno y día. Las llaves compuestas van a la habilitación (con su alumno), a `clases`, a `asistencias` (la misma fecha y el mismo alumno) y a `usuarios`, sin cascada. La RLS está activada y forzada; `aquagestion_app` puede leer e insertar, y solo cambiar `estado`, `asistencia_id`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`.
  - **El trigger `recuperaciones_agendadas_coherente`.** Al insertar, la habilitación tiene que estar `VIGENTE`, la fecha no puede pasar de su fecha límite, la clase tiene que estar activa y la fecha tiene que caer en su día de la semana. Al actualizar, solo puede pasar de `AGENDADA` a `CANCELADA` sin asistencia, o llenar `asistencia_id` con una `RECUPERACION` de la misma clase; una `CANCELADA` no cambia nunca.
  - **Cupo por día** (criterios 21 y 22; DT-7; hasta la 038b, con el aforo de la clase). Una recuperación ocupa un lugar en su clase solo ese día. La ocupación de un día es lo que da la 005 (las matrículas que ocupan cupo en el mes) más las agendadas `AGENDADA` de esa clase en esa fecha, tengan o no asistencia. Hasta la 038b, para el aforo del mes, `contarOcupacion` y `contarInscritos` sumaban el mayor número de agendadas de un mismo día con fecha desde hoy (`matriculas/ocupacion.ts`, con `contarAgendadasDelDia`), y por eso la inscripción, la renovación, el cambio de horario, el cobro tras un rechazo, la grilla y el aforo menor no cambian sus llamadores. Hasta la 038b, la agenda decidía con `aforo − matrículas del mes del día − agendadas de la clase ese día − reservas de prioridad (si el día es de M+1) ≥ 1`; desde la 038b, con el cupo de la hora y los extras de todo el día (criterio 29 de 038b).
  - **Agendar y cancelar** (criterios 24 a 27; DR-6 a DR-11). Agendar pide una habilitación con disponibles, una clase del nivel del alumno, una fecha entre hoy y la fecha límite que caiga en el día de la clase, una ocurrencia que no haya empezado ni esté cerrada, y cupo ese día. No exige mensualidad vigente (DR-8). Cancelar, con motivo, deja la unidad disponible y libera el lugar; no se puede si la recuperación ya se asistió (`RECUPERACION_ASISTIDA`) o si su clase ya empezó (`RECUPERACION_YA_EMPEZO`). Las dos auditan en la misma transacción (`RECUPERACION_AGENDADA` y `RECUPERACION_AGENDADA_CANCELADA`). Orden de bloqueos (DT-8): agendar toma `bloquearActorVigente` (`usuarios`), el consultivo **compartido** de cierres, el alumno con `FOR UPDATE`, la habilitación con `FOR UPDATE`, la hora de la clase con `bloquearHorasParaCupo` y después la clase con `bloquearClase` (desde la 038b; antes, `bloquearClasesParaCupo`), y después lee «ahora». Cancelar toma el alumno, la habilitación y la agendada con `FOR UPDATE`, sin consultivo: liberar un lugar no puede pasar del cupo.
  - **El marcado de una agendada** (criterios 28 a 34; DR-8 a DR-10; DT-5, DT-6, DT-10, DT-11 y DT-16). `leerSesionesDelDia` (`asistencia/lectura.ts`) suma a las sesiones del alumno cada agendada `AGENDADA` de una habilitación `VIGENTE` con la fecha de hoy, tenga o no matrícula del día. `elegirSesion` (P-1) elige, a la misma hora, la clase normal incluida, después la recuperación de cierre y después la agendada. Si la sesión es una agendada, `decidirMarcado` no aplica `PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES` (salvo la defensa) ni `CLASE_NO_INCLUIDA`, porque la unidad ya está apartada. El marcado registra una asistencia `RECUPERACION` con la clase de la agendada y la matrícula de origen, llena `asistencia_id` y suma 1 a `usadas` de la habilitación, en una sola transacción (`asistencia/marcado.service.ts`); no toca `clases_usadas` del plan. La respuesta trae `clases` con los contadores de la habilitación y `recuperacionAgendada`. El registro posterior hace lo mismo y exige `usadas + agendadas que apartan < cantidad`. Si la agendada no va, la tarea de faltas registra su falta, que no descuenta nada: la unidad vuelve a estar disponible si la habilitación no ha vencido.
  - **Defensa de las unidades** (criterio 43; DT-26 y DT-28). Si una agendada tiene `usadas ≥ cantidad`, el marcado responde 409 `SIN_CLASES_RESTANTES` (con su mensaje propio) y no escribe; el 23514 del `UPDATE` de `usadas` se traduce al mismo 409 después del `ROLLBACK`, nunca 500. Una agendada de una habilitación que no está `VIGENTE` no es sesión: el marcado y el registro posterior responden lo de la 009 y la 017 sin ella, y la tarea no le registra falta; sigue ocupando su día y su lugar hasta que termina ese día.
  - **Un cierre cancela las agendadas de su franja** (criterio 35; F1 (a), DT-25). Al registrar un cierre, en la misma transacción, cada agendada `AGENDADA` sin asistencia cuya ocurrencia cae en el cierre pasa a `CANCELADA`: el actor es el del cierre; `cancelada_en` es «ahora» (o `agendada_en`, si el reloj quedó por detrás); el motivo es «Cierre del DD/MM/AAAA: feriado», «…: mantenimiento» u «…: otro motivo», sin el detalle del cierre; y la auditoría `RECUPERACION_AGENDADA_CANCELADA` lleva el `cierreId`. Anular el cierre no la revive. La lógica está en `recuperables/cancelar-por-cierre.ts`, que llama `cierres/cierres.service.ts`; `cierres` no importa del `index.ts` de `recuperables` (DT-25: si lo hiciera, habría un ciclo).
  - **Orden de bloqueos del registro de un cierre** (DT-8; cambia el criterio 16 de la 017). `bloquearActorVigente` (`usuarios`) → consultivo **exclusivo** de cierres → las agendadas de la franja, leídas sin bloquear para saber sus alumnos → esos alumnos con `FOR UPDATE` → esas agendadas con `FOR UPDATE` → «ahora» y las decisiones de la 017 → el `INSERT` del cierre → el `UPDATE` de las agendadas → la auditoría. Con el consultivo exclusivo tomado, ninguna agenda, marcado, registro posterior ni tarea de faltas toca la franja; la cancelación manual no toma el consultivo, y el segundo filtro con `FOR UPDATE` la deja fuera. Sin agendadas en la franja, el registro no bloquea ninguna fila, como en la 017.
  - **Lo que la base impide** (criterios 19, 20 y 1). Una agendada nace `AGENDADA` en una habilitación `VIGENTE` y con una fecha que no pasa de la fecha límite. La asistencia de una agendada es una `RECUPERACION` de la misma clase, del mismo alumno y de la matrícula de origen, con la llegada dentro de la ventana de la clase en Lima. `usadas` nunca pasa de `cantidad`.
  - **Lo que todavía no trae.** Mostrar en la ficha de recepción el motivo de una cancelación por cierre (M1 de la ronda 2): recepción ve «Cancelada», y el motivo queda en la base y en la auditoría (deuda en `specs/backlog.md`). Asistir a una recuperación en otra clase o en otro horario, sin agenda, es la 020.

## Fechas y horas de negocio (America/Lima)

- Las fechas y horas de negocio (el día de una asistencia o de una caja, el mes de una mensualidad, un vencimiento, si
  una clase ya empezó) se deciden en la zona America/Lima (RNF-12), nunca en la del servidor.
- La conexión de la API con PostgreSQL trabaja en UTC (spec 001, criterio 98). Los instantes (`now()`, columnas
  `timestamptz`) son correctos, pero `CURRENT_DATE`, `now()::date`, `date_trunc('day', now())` y `LOCALTIME` dan el día
  y la hora de UTC: desde las 19:00 de Lima ya es el día siguiente.
- Por eso la fecha de negocio se calcula en el código, con `@date-fns/tz` en `America/Lima` a partir de la hora del reloj
  inyectable (`RELOJ`), y se pasa a la consulta como parámetro. Si tiene que calcularse en SQL, se escribe la zona:
  `(now() AT TIME ZONE 'America/Lima')::date`.
- Las pruebas de estos cálculos deberán fijar la hora con `RELOJ` en los bordes: 18:59 y 19:00 de Lima, fin de mes y
  la clase de 19:00 a 20:00.
- Las horas de las clases de la 004 (`hora_inicio` y `hora_fin`) son `time` locales de Lima, sin zona: ver «Horas de las
  clases» en «Planes, clases y cupo (004)», más abajo.

## Reglas para las historias siguientes

Estas reglas salen de las rondas del ataque adversarial de la 001 y de la 002. El revisor y el adversarial las comprueban
en cada historia nueva. Los números entre paréntesis son criterios de `specs/001-academias-aislamiento/spec.md`; los de la
002 se citan como «criterio N de 002».

### Escrituras de usuarios de la academia (002, DT-5)

- Toda transacción que escribe a pedido de un usuario de la academia llama a `bloquearActorVigente`
  (`backend/src/modulos/autenticacion/actor-vigente.ts`) dentro de su `conAcademia`, como primera sentencia: antes de leer
  o escribir otra cosa. Alcanza a los cobros, la verificación de pagos, la caja, la asistencia, `crearEnTransaccion` de la
  007 y también a las escrituras que solo tocan la propia fila de quien pide, como un contador o una marca (criterios 56,
  57 y 60 de 002).
- Recibe `{ id, versionToken }` de la sesión de la petición (`SesionVerificada.versionToken`, que entrega
  `@SesionActual()`; `actorDeSesion(sesion)`, del mismo archivo, arma ese actor), y las opciones `registro` e `ip` para el
  registro técnico, que nunca lleva el DNI. Si la función
  lanza el 401 `NO_AUTENTICADO`, la transacción aborta y no se escribe nada. Ese 401 tiene prioridad sobre cualquier 404 o
  409 que la misma transacción fuera a devolver.
- Con dos filas de `usuarios` (quien pide y la persona a la que afecta, por ejemplo al desactivar o restablecer), se pasa
  `objetivoId`: una sola sentencia bloquea las dos filas con `ORDER BY id FOR UPDATE`, y todas las transacciones las toman
  en ese orden. No se bloquean por separado: dos administradores que se desactivan entre sí se esperarían en cruz y
  PostgreSQL abortaría uno con `40P01` (criterio 57 de 002).
- Con `exclusivo: true` la fila de quien pide se bloquea con `FOR UPDATE`, cuando la misma transacción va a escribir esa
  fila (por ejemplo, el contador de un fallo de la clave). Sin `exclusivo`, la fila se bloquea con `FOR SHARE`, que deja
  hacer varias escrituras a la vez al mismo usuario; con `FOR SHARE` seguido de un `UPDATE`, dos peticiones de la misma
  sesión se interbloquearían.
- `permitirCambioPendiente: true` solo en `POST /api/sesion/clave`, que es la ruta que resuelve el cambio obligatorio. En
  cualquier otra ruta, la función exige `debe_cambiar_clave = false`.
- El Superadmin no pasa por esta función (no es una fila de `usuarios`). Sus rutas de plataforma verifican la sesión solo
  al empezar la petición, sin revalidarla dentro de la transacción (AR3-4 de 002), y lo que hacen en una academia se audita
  en la de la academia. Además, conoce la clave inicial de los administradores que crea o restablece (pregunta N11 de 002:
  valor provisional (a), riesgo aceptado, pendiente de Bryan). Si una historia agrega cambios a su cuenta, esto se revisa.

### Permisos, sesión y datos personales (002)

- La sesión se exige a toda ruta de `/api` que no sea `/api/salud`, `/api/plataforma/…` ni `/api/a/…`, con un middleware
  de todo el prefijo que corre antes del lector del cuerpo. La excepción es `DELETE /api/sesion`: no exige sesión ni lee
  el cuerpo y siempre responde 204 (criterios 17 y 54). La sesión sale solo de la cookie `aq_sesion`, nunca de una
  cabecera `Authorization`.
- Cada manejador de una ruta de academia declara `@Permiso('PERMISO')`, con un permiso de la matriz, o `@SoloSesion()`,
  si basta con tener sesión (por ejemplo, para cambiar la propia contraseña). Una ruta de academia sin ninguno de los dos
  responde 403 `SIN_PERMISO` a todos los roles (falla cerrada). `@Permiso` con un permiso que no existe en la matriz falla
  al arrancar la aplicación.
- Quien pide se toma con `@UsuarioActual()` (el `UsuarioAutenticado`: id, academia, rol, nombres, apellidos y
  `debeCambiarClave`). Si el servicio necesita también la versión del token, `@SesionActual()` entrega la
  `SesionVerificada`. El rol y el cambio obligatorio salen de la base en cada petición, no del token.
- La matriz de permisos está en `packages/contratos/src/permisos.ts` (`MATRIZ_PERMISOS` y `puede(rol, permiso)`) y la
  comparten la API y la web. El guard decide solo si el rol pasa; el alcance de cada celda (`SUS_ALUMNOS`, `PROPIO`…) lo
  aplica el servicio de la historia. Una celda vacía significa «no».
- Un DNI u otro dato personal se busca con `POST` y el dato en el cuerpo, validado con su esquema zod, y nunca en la
  dirección: una dirección queda en los registros de acceso del proxy del hosting y en el historial del navegador.
  Ejemplo: `POST /api/usuarios/buscar-por-dni` con `{ dni }` (criterios 34 y 43 de 002). La búsqueda no escribe ni audita
  nada. La lista de alumnos de la 025a (`POST /api/alumnos/lista`) sigue la misma regla: sus filtros viajan en el cuerpo.

### Transacciones

- Dentro de una transacción, cada paso se espera con `await`. No se dejan cadenas sueltas con `.then` ni con `void`
  (criterio 156). Toda promesa que se crea dentro se espera antes de devolver, también la que se guarda en una variable.
- No se pasan funciones `async` a `process.nextTick`, `setImmediate`, `setTimeout`, `setInterval` ni `queueMicrotask`.
  Lo que sea diferido va después de confirmar (criterio 164).
- Dentro de una transacción de la API, las consultas que se lanzan a la vez (`Promise.all`) se ejecutan de una en una, y
  cada una recibe su propio resultado o su propio error (criterio 153). En los comandos y en la semilla (`enPlataforma` y
  `enAcademia`) no se lanzan consultas en paralelo: se encadenan con `await`.
- Un error de la base que se atrapa dentro de la transacción la deja abortada, y la operación falla (criterio 149). Un
  P2025 atrapado por una consulta no la aborta, y una escritura de un modelo que falla no deja nada escrito, aunque tenga
  relaciones anidadas (criterio 158).
- Los duplicados que se esperan se resuelven con `INSERT … ON CONFLICT DO NOTHING RETURNING`, y se mira si volvió una
  fila, como en `AcademiasService.crear`.
- Los bloqueos de transacción (`pg_advisory_xact_lock`) se toman con `$executeRaw`, por ejemplo
  `` await tx.cliente.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(${clave}::bigint)` `` (criterio 155).
- No se actualiza la tabla `academias` desde `conAcademia`: los cambios de una academia se hacen desde `comoPlataforma`,
  y nunca con una escritura anidada hacia `academias`.
- Para leer varias filas por id se usa `findMany({ where: { id: { in: ids } } })`, no
  `Promise.all(ids.map((id) => findUnique(…)))`: con la cola serial de la API, cada `findUnique` va por separado, y
  `findMany` con `in` es una sola consulta.

### Escrituras y errores

- Para escribir muchas filas en una transacción se usan `createMany`, `updateMany`, `deleteMany` o `$executeRaw`, no un
  bucle de escrituras de un modelo. PostgreSQL guarda hasta 64 identificadores de subtransacción por conexión: con más de
  64 escrituras de modelos en una transacción, la conexión desborda esa caché y el servidor se vuelve más lento para
  todas las academias mientras la transacción siga abierta.
- No se usa el tipo `money` de PostgreSQL: los montos van en `numeric` y en `Decimal`, en la base y en el código.
- Un error que se pasa a una excepción de Nest lleva un mensaje propio y `{ cause: error }`, por ejemplo
  `new InternalServerErrorException('No se pudo …', { cause: error })`. Nunca se pasa el error de Prisma ni su mensaje,
  y un error propio no copia el mensaje de otro (criterio 165).

### Errores y registros

- En `backend/src` no se descartan promesas: ni `void` ni funciones `async` sin `await`. Lo exige el lint (criterio 159).
  Un rechazo que llega después de que `trabajo` terminó hace fallar la operación (criterio 160).
- El registro técnico de un error de la base lleva solo el tipo y los códigos, nunca el mensaje de Prisma, que puede
  llevar datos personales (Ley 29733). Se registra con `errorParaRegistro` (criterio 162), y de la pila solo se conservan
  los marcos que siguen al encabezado `nombre: mensaje` (criterio 163).
- Un error nunca lleva el contenido de un archivo, ni un binario, ni una copia de él, ni un `Proxy` de un binario: se
  guarda la clave del archivo en `AlmacenArchivos` (D-19). La `cause` de un error es un valor, nunca una función
  (criterios 167 y 168).
- El registro técnico de las cuentas y de la sesión nunca lleva el DNI, la clave, la clave nueva, la actual, el token ni el
  cuerpo de la petición, en ningún nivel (criterio 43 de 002). Tampoco lo lleva la línea de la petición de `pino-http`.

### Datos, fechas y cachés

- Las fechas de negocio se calculan en America/Lima, con `@date-fns/tz` o con `AT TIME ZONE 'America/Lima'`, como dice la
  sección anterior.
- Los servicios no guardan resultados de consultas en propiedades ni en variables del módulo: otra academia recibiría
  datos que no son suyos, sin pasar por su propia transacción. Si una historia necesita caché, la clave incluye la
  `academia_id` (por ejemplo, `Map<academiaId, …>`), se invalida al escribir y lo decide su especificación.

### Pruebas de RLS «como propietario» (019, A3)

- Una prueba de RLS que corre como propietario debe saltarse cuando `esSuperusuario()` (`backend/test/utilidades/ronda5.ts`)
  es verdadero: PostgreSQL no aplica la RLS a un superusuario, ni forzada, y la integración continua corre con un dueño
  así. La variante «app» corre en todos los entornos.

### Configuración de la academia (003)

- **Leer la configuración en la transacción de la operación.** `leerConfiguracion(tx, { registro? })`
  (`backend/src/modulos/configuracion/lectura.ts`, reexportada en `configuracion/index.ts`) devuelve los seis valores
  efectivos de `tx.academiaId` con una sola consulta dentro de la transacción de quien llama. No tiene caché: cada
  operación la lee con su propia `tx`, y un cambio confirmado se ve en la siguiente. Es una función sin Nest, como
  `insertarEnAuditoriaDeAcademia`, para que cualquier módulo la use sin depender del módulo de configuración. Las
  historias 009a (tolerancia, que ya la usa en el marcado) y 010 (días por vencer y prioridad) la usarán con la `tx` de su operación.
- **Importarla desde `configuracion/lectura`.** `autenticacion` la importa de ese archivo y no del índice del módulo: el
  módulo de configuración usa los decoradores y `bloquearActorVigente` de `autenticacion`, así que importar desde el
  índice crearía un ciclo entre los dos.
- **Orden de bloqueos del `PATCH`.** Primero la fila de quien pide, con `bloquearActorVigente` (`FOR SHARE`); después el
  bloqueo de la academia, con `pg_advisory_xact_lock(hashtextextended('configuracion:' || academiaId))`. Así los cambios
  de una misma academia se ordenan y su auditoría queda encadenada. Ninguna escritura futura debe tomar el bloqueo de la
  academia y luego filas de `usuarios`: dos transacciones se esperarían en cruz.
- **El conteo de fallos no bloquea `configuraciones`.** La lectura de la configuración dentro del conteo de fallos (en el
  ingreso y en el cambio de contraseña) es un `SELECT` sin bloqueo: no toma el bloqueo de la academia ni espera al
  `PATCH` (criterio 17 de 003).
- **La cabecera de la web lleva la identidad de la sesión.** La clave de `useMiAcademia` incluye el `nombreCorto` de la
  academia y el `id` del usuario (`['mi-academia', nombreCorto, id]`). Así, la respuesta de otra academia o de otra
  persona no se reutiliza al cambiar de sesión en el mismo navegador (criterio 28 de 003). Una consulta nueva con datos
  de la academia que muestre el panel sigue la misma regla.

### Planes, clases y cupo (004)

Salen de la historia 004 y de sus tres rondas del ataque adversarial (criterios 22, 23, 31 y 32 de 004). El texto completo
está en `specs/004-planes-clases-aforo/spec.md`, sección «Reglas para las historias siguientes».

- **Cupo de una hora (038b).** El cupo es de toda la piscina en cada hora, igual de lunes a sábado, para todos los niveles y
  planes (D-43, punto 9). La fila de `cupos_por_hora` de cada hora es a la vez el dato y el bloqueo. Toda operación que ocupa,
  libera o mueve cupo (inscripción y su reserva, renovación, cambio de horario o de nivel, cobro y comprobante tras un rechazo,
  recuperación agendada, asistencia en otro horario, recuperación de un cierre y el `PUT` de los cupos) llama a
  `bloquearHorasParaCupo(tx, horas)` con todas las horas que toca, en una sola llamada, después de `bloquearActorVigente` (si hay
  actor) y antes de contar la ocupación, de leer «ahora» o de escribir. Nunca se bloquea una fila de `cupos_por_hora` antes que
  una fila de `usuarios` con `FOR UPDATE` o `FOR SHARE`.
  - Es una sola sentencia `… WHERE academia_id = tx.academiaId AND hora_inicio = ANY(…) ORDER BY hora_inicio FOR UPDATE` en
    `backend/src/modulos/clases/cupo.ts`. Devuelve el cupo de cada hora pedida: 0 si la hora no tiene fila o está cerrada. Las
    horas repetidas no cambian nada, y una lista vacía no ejecuta ninguna sentencia. Dos transacciones que piden `[07, 18]` y
    `[18, 07]` a la vez terminan las dos, sin `40P01`.
  - Quien además bloquea una clase bloquea primero la hora y después la fila de la clase (`leerHoraDeClase` y `bloquearClase`;
    criterio 33 de 038b).
  - **Extras del día** (criterios 21 y 30 b; `leerExtras`, con la definición única `extrasSql`): por cada día y hora, las
    recuperaciones agendadas `AGENDADA`, las asistencias `FUERA_HORARIO` (autorizadas, también las de la agenda) y, por cada
    recuperación de cierre vigente de ese día, los alumnos afectados de su clase. Un alumno cuenta una sola vez por fecha y hora.
    Los extras cuentan desde hoy.
  - **La ocupación del día (020; 038b).** `contarOcupacionDeLaHoraElDia` (`matriculas/ocupacion-por-hora.ts`) cuenta, para una
    fecha y una hora, las matrículas que ocupan cupo ese día más los extras de ese día. Hasta la 038b lo hacía
    `contarOcupacionDelDia` (`matriculas/ocupacion.ts`) por clase. Hasta la 038b, además, la agenda de 018 no contaba las
    autorizadas (DT-6 de 020); desde la 038b, la agenda y la autorización cuentan todos los extras del día.
  - **Afectados de un cierre de M+1** (criterio 30 b): se explican en «Lo que construye la historia 038b», más abajo.
- **Precio y clases del mes.** Los montos son `Decimal`, nunca `number`. En el JSON viajan como texto (`"120.00"`);
  `montoSchema` (`packages/contratos/src/dinero.ts`) los valida (hasta dos decimales, mayor que 0 y como mucho `"99999.99"`,
  sin recortar); la API los convierte con `aDecimal` (`backend/src/comun/dinero`) y la base los guarda en `numeric(10,2)`.
  No se usa `Number(…)`, `parseFloat` ni `+precio` sobre un monto: la coma flotante rompe el cobro (criterio 10 de 004). Una
  matrícula (005, 007, 010) guardará su propio monto (`monto_calculado`) y sus clases totales (`clases_totales`) al crearse,
  y nunca los volverá a leer del plan: así un cambio de precio vale solo para inscripciones y renovaciones nuevas (HU-19).
  `clases_por_mes` es el número de clases del mes del plan y de `clases_totales` de cada matrícula; la base lo exige de 1 en
  adelante. Hasta la 039a era el divisor del cobro proporcional (RN-25); la 039a lo quitó. El precio es el
  monto final con IGV (D-03): ningún cálculo le suma ni le resta nada.
- **Horas de las clases.** `hora_inicio` y `hora_fin` son horas locales de Lima sin zona (`time(0)`). Para saber si una clase
  ya empezó, se compone la fecha de Lima (`hoyEnLima`, de `backend/src/comun/fechas`) con esa hora en America/Lima (con
  `@date-fns/tz`), nunca con la zona del servidor. Se leen con `to_char(hora, 'HH24:MI')`, no con `::text`, que
  puede dar `08:00:00`.
- **El 409 de un choque lo decide el nombre de la restricción.** Un `INSERT` o un `UPDATE` que choca con un índice único
  falla con `23505` y la transacción se revierte. El código sale del nombre de la restricción violada del error de la base
  (`restriccionDeUnicidadViolada`, en `backend/src/infraestructura/prisma/errores-base.ts`), nunca del texto del mensaje,
  después del `ROLLBACK` y sin releer las filas: otra transacción pudo cambiarlas entre medio (criterio 32 de 004). Una
  consulta posterior solo sirve para afinar entre dos 409 (criterio 20 e de 004); si falla, responde `ENTRENADOR_OCUPADO`,
  nunca un 500. Si un choque puede dar dos códigos, no se usa `ON CONFLICT DO NOTHING`: oculta cuál índice chocó, y la
  consulta posterior puede no encontrar nada (así llegó el 500 de la ronda 1). Cuando el choque solo puede dar un 409, vale el patrón de
  «Transacciones» de más arriba: `INSERT … ON CONFLICT DO NOTHING RETURNING` y mirar si volvió una fila (así lo hace el
  nombre único de los planes).
- **Entrenador bloqueado junto con el actor (AT-1 de 004).** `POST /api/clases` y `PATCH /api/clases/{id}` con
  `entrenadorId` llaman a `bloquearActorVigente` con `objetivoId` igual al entrenador: una sola sentencia bloquea las dos
  filas de `usuarios`, ordenadas por id como la desactivación de 002, antes de cualquier fila de `clases`. Sin eso, el
  administrador que crea una clase con el entrenador E mientras lo desactiva se interbloquea (`40P01`, un 500). El `PATCH`
  sin `entrenadorId` bloquea solo al actor (`FOR SHARE`). Excepción: reactivar una clase con el mismo entrenador lee su rol y
  su estado sin bloqueo, porque no cambia `entrenador_id` (D11 de 004).
- **Clases en varios días (024).** `POST /api/clases/lote` crea una clase independiente por cada día de `diasSemana`, con la
  misma hora, nivel y entrenador (hasta la 038b, también el aforo), en **una sola transacción** (todo o nada). Primero llama a `bloquearActorVigente`
  con el entrenador como objetivo (AT-1 de 004) y después hace un `INSERT` por día, **en orden ascendente** y con `await`,
  nunca en paralelo: así dos lotes que chocan se esperan solo en el menor día que comparten. Si un `INSERT` choca, la base da
  el 409 de ese día (`detalles: { diaSemana }`, con el día de la sentencia en curso, `progreso.diaEnCurso`), sin buscar
  choques antes ni releer las clases (una consulta posterior solo afina `ENTRENADOR_OCUPADO` a `CLASE_DUPLICADA`). Si chocan
  varios días, nombra el primero de lunes a domingo (P1 de 024; desde la 038a, de lunes a sábado). Cualquier error revierte la transacción: no queda ninguna
  clase ni ninguna auditoría. Cada clase lleva su `CLASE_CREADA`, igual que una clase sola; no hay registro del lote. No hay
  clave de idempotencia (DT-3 de 024): un reintento tras una respuesta perdida responde 409 con el primer día y no duplica
  nada. «Nueva clase» en la web llama siempre a este endpoint, también con un día (DT-4); `POST /api/clases` queda como estaba.
- **Requisito de entorno: `LC_CTYPE` UTF-8.** El índice sobre `lower(nombre)` depende del locale de la base. Con `C` o
  `POSIX`, `lower('Ó')` no cambia y «NATACIÓN» y «natación» no chocarían (criterio 34 c de 004). Las bases tienen que tener
  un `LC_CTYPE` UTF-8 (`C.UTF-8` o `en_US.utf8`). La prueba `planes-nombre-letras-acentuadas.test.ts` lo detecta.
  `npm run db:crear` no fija el locale: las bases heredan el del servidor, así que no se crean a mano con `C` ni `POSIX`.
- **Vigencia de las clases (031a).** Una clase puede dictarse solo en un tramo de meses. Toda oferta y toda escritura que
  lee clases filtra con la regla única (`claseVigenteEnMes`, o su fragmento SQL `claseVigenteEnMesSql`), y no solo con
  `activo`. Ver «Lo que construye la historia 031a» más abajo.
- **Apertura anticipada del mes siguiente (031b).** El administrador abre la inscripción de M+1 desde una fecha (una fila por
  mes en `aperturas_inscripcion`). Desde esa fecha, el mes se ofrece completo con los cupos libres (D-06). Ver «Lo que
  construye la historia 031b» más abajo.

### Inscripción pública, reserva y seguimiento (005a)

Salen de la sección «Reglas para las historias siguientes» de `specs/005-inscripcion-publica/spec.md` (criterio 48). Las
reglas que agregó la 005b («Archivos», «Para la 008» y «Fotos de solicitudes no pagadas») están al final de esta sección.

- **Orden de bloqueos.** Si la transacción tiene actor, primero `usuarios`, con `bloquearActorVigente`. El envío público no
  tiene actor: sus bloqueos consultivos van primero, el de la conexión (`'inscripcion-ip:' || academia || ':' ||
  claveDeConexion(ip)`, criterio 60) y después el del DNI (`'inscripcion-dni:' || academia || ':' || dni`), con
  `pg_advisory_xact_lock(hashtextextended(…, 0))`. Luego vienen las filas de `alumnos`, `solicitudes_inscripcion` y
  `matriculas` (`FOR UPDATE`), las horas de cupo (`bloquearHorasParaCupo`, en una sola llamada; hasta la 038b, las clases con `bloquearClasesParaCupo`) y las escrituras. Nunca al revés.
  Las lecturas de `usuarios` sin bloqueo no cuentan.
- **Ocupación.** Hasta la 038b, se contaba con `contarOcupacion` o `contarInscritos` después de `bloquearClasesParaCupo`; desde la 038b, con `contarOcupacionPorHora` después de `bloquearHorasParaCupo`, y con «ahora» de
  `RELOJ`. Una matrícula ocupa cupo si está `VIGENTE`, o `RESERVADA` con `reserva_vence_en` nula o posterior a «ahora».
- **Reservas y fin de mes (DR-12).** Una reserva sin pago vence con `vencimientoDeReserva` (24 horas o el fin del mes en Lima,
  lo que ocurra primero). La base no acepta una `reserva_vence_en` posterior al fin del mes de su matrícula (criterio 56).
  Nunca queda una reserva vigente de un mes ya cerrado.
- **Para la 007.** Al registrar un comprobante, la matrícula queda `RESERVADA` con `reserva_vence_en = NULL` (sin límite,
  RN-28); si la reserva ya había vencido, antes vuelve a pedir cupo (como D-05 tras un rechazo). Con DR-12, la 007 debe
  decidir con el responsable qué pasa con un comprobante que sigue en verificación cuando termina el mes de su matrícula
  (pregunta anotada en `specs/backlog.md`). Al rechazar, la matrícula pasa a `CANCELADA` y el cupo se libera. Al confirmar,
  queda `VIGENTE`: el alumno pasa de `CLIENTE` a `ALUMNO_ACTIVO` y se crea su usuario (HU-04). El total sale de
  `totalGuardado` con lo guardado en la matrícula (`monto_calculado` y `monto_ajustado`; hasta la 039a, `calcularTotal` con
  `precio_plan`, `clases_por_mes_plan` y `clases_totales`), nunca del plan
  (HU-19). Antes de publicar el formulario, las inscripciones y las fotos que envían `ADMIN` o `SECRETARIA` con su sesión
  dejarán de contar en los límites por conexión (criterios 25 y 33; respuesta B4, DR-20). Ese criterio lo cumple la 007a
  (ver «Lo que construye la historia 007a»).
- **Tokens públicos.** Un token que da acceso sin sesión se genera con 32 bytes criptográficos, se guarda solo su SHA-256, se
  busca dentro de la academia del nombre corto y viaja en el cuerpo o en una cabecera, nunca en la dirección de la API. Toda
  cabecera que lo lleve (o que lleve una dirección de la web que lo contenga, como `Referer`) se redacta en el registro
  técnico (criterio 53).
- **Límites de `GET`.** Toda regla de límite por IP para `GET` vale también para `HEAD`, con el mismo contador (criterio 49).
- **Límites por conexión (DR-15).** Toda regla nueva de límite por IP o por conexión cuenta con `claveDeConexion`: IPv4 exacta
  (también la mapeada a IPv6) e IPv6 por bloque /64 (criterios 59 y 60).
- **Vista de seguimiento (DR-14).** El nombre solo aparece en la solicitud vigente del cliente, si no está `VENCIDA` ni
  `CANCELADA`. Si la 007 permite más de una solicitud no vencida ni cancelada por alumno, el nombre va solo en la más
  reciente, y sus estados nuevos deciden con esa misma regla si muestran la vista completa o la reducida (criterio 58).
- **Destinatarios del enlace (DR-13).** El enlace va al correo del alumno y al del apoderado, una vez por dirección distinta
  (criterio 57). Si la 007 vuelve a enviarlo (por ejemplo, tras un rechazo, D-05), usa los mismos destinatarios.
- **Proveedores externos.** Un aviso después de confirmar que llama a un proveedor externo, como el correo, no retiene la
  respuesta (criterio 51). El fallo de un proveedor externo se registra solo con el tipo del error, nunca con su mensaje ni
  sus propiedades, que pueden llevar datos personales (criterio 52).
- **Archivos (005b; criterios 35 a 37 y 61 a 66).** Toda historia que guarda archivos (comprobantes de la 007, multimedia de
  la 014, certificados) usa `AlmacenArchivos`, con una clave que genera el servidor bajo `academias/{academiaId}/…` y nunca
  con un nombre que venga del cliente. Procesa el archivo y lo guarda **antes** de la transacción; la transacción toma las
  filas en el orden de bloqueos (el alumno antes que su solicitud); y **después de confirmar** borra lo que reemplazó. Un
  archivo solo se borra cuando es seguro que nadie lo referencia: si la transacción que guarda la referencia falla sin que se
  sepa si se confirmó, se relee la referencia en otra transacción antes de borrar nada (criterio 61). Esa relectura toma el
  bloqueo de la fila que guarda la referencia (`FOR SHARE`, con espera máxima, criterio 64), para esperar a que la transacción
  original termine; si la espera se agota, no borra nada. Las imágenes que suben las personas se recodifican sin metadatos
  (criterio 35). El almacén nunca vive dentro de lo que sirve la web (`frontend/`, `packages/`, `node_modules/`), y el servidor
  de desarrollo de la web solo sirve esas carpetas, nunca a través de los enlaces de los workspaces en
  `node_modules/@aquagestion/` (criterios 62 y 65). Todo paquete nuevo del workspace usa el ámbito `@aquagestion/`, o su enlace
  se suma a `server.fs.deny`. `ALMACEN_DIRECTORIO` se resuelve con `resolverAlmacenDirectorio` (criterio 66), y una variable de
  ruta nueva que deba quedar fuera de algo aplica las mismas reglas, también las de las formas de ruta de Windows. Las pruebas
  usan un almacén temporal, nunca el de desarrollo (criterio 63). Las claves que arma el servidor no usan nombres reservados de
  Windows (`con`, `nul`, `aux`, `prn`, `com1` a `com9`, `lpt1` a `lpt9`, con o sin extensión) como segmento: hoy todos son fijos,
  UUID o empiezan con un prefijo fijo (`foto-`).
- **Para la 008 (respuesta B5, DR-21).** Agregar la foto desde el panel a una solicitud o a un alumno ya registrado, y tomarla
  con la cámara de la PC, con el mismo proceso de los criterios 35 a 37: recodificación sin metadatos, `AlmacenArchivos`,
  transacción y borrado de la anterior después de confirmar. **Cumplida por la 008b** (ver «Lo que construye la historia 008b»).
- **Fotos de solicitudes no pagadas (respuesta B2, DR-18).** Ninguna historia borra la foto de una solicitud cancelada o vencida
  hasta que exista la política de retención (Ley 29733), que se define antes de producción. Cuando exista, la foto se trata
  como los demás datos de esas personas.

### Caja del día (006a)

Salen de la sección «Reglas para las historias siguientes» de `specs/006-caja/spec.md` (criterio 46), con la nota de la
ronda adversarial 1 sobre la fila del alumno. Valen también las reglas generales de este documento: `bloquearActorVigente`
como primera sentencia, `@Permiso` en cada manejador, `await` en cada paso, sin caché, `errorParaRegistro` y el 409 por el
nombre de la restricción. Las interfaces están en `backend/src/modulos/caja/movimientos.ts`, reexportadas en `caja/index.ts`.

- **Ningún cobro sin la caja abierta de quien opera (007, 016 y 019; 030a).** Todo cobro en efectivo y toda verificación de
  Yape o transferencia llama a `registrarIngresoEnCaja(tx, ingreso, ahora)` dentro de su propia transacción, antes de
  confirmar. La caja es la abierta de `ingreso.usuarioId`. Si lanza `SIN_CAJA_ABIERTA` (quien opera no tiene caja abierta) o
  `CAJA_DE_OTRO_DIA` (un `ErrorNegocio` 409), quien llama lo deja subir y `conAcademia` revierte la
  transacción completa: no queda un pago confirmado sin su movimiento. Una caja de otro día, aunque siga abierta, tampoco
  admite cobros (DR-2). Un pago entra una sola vez: `pagoId` es único en la academia, y una segunda llamada con el mismo
  devuelve el movimiento anterior con `repetido: true`, sin insertar ni auditar. La 007a creó `pagos` y la llave foránea de
  `movimientos_caja.pago_id` (ver «Pagos y cobro en recepción (007a)», más abajo). El egreso desde caja de la 019 llama a `registrarEgresoEnCajaAbierta`, que bloquea la caja abierta de `egreso.usuarioId` y luego llama
  a `registrarEgresoEnCaja`. `leerCajaAbierta(tx, usuarioId, ahora)` (030a) sirve para avisar «Abre tu caja antes de cobrar» sin
  decidir con ella.
- **Orden de bloqueos con la caja.** En toda transacción que registre un ingreso o un egreso, en este orden, y la caja
  siempre al final:
  1. `usuarios`: `bloquearActorVigente` como primera sentencia (DT-5 de 002).
  2. Los bloqueos consultivos que necesite la operación.
  3. La fila del alumno o cliente del cobro, con `FOR UPDATE` (o el modo que use la operación). Va aunque el cobro no
     cambie esa fila, y también en la verificación de un Yape o una transferencia.
  4. Las filas de `solicitudes_inscripcion`, `cobros` (desde la 039b), `matriculas` y `pagos` que toque la operación, en ese orden.
  5. Las horas de cupo, con `bloquearHorasParaCupo` en una sola llamada, y después las clases (desde la 038b; hasta entonces, las clases con `bloquearClasesParaCupo`). Entre las filas de `pagos` y las clases van las recuperaciones (`clases_recuperables`), cuando la operación las toca.
  6. La caja: `registrarIngresoEnCaja` y `registrarEgresoEnCaja` bloquean con `FOR UPDATE` la caja abierta de `usuarioId`
     (030a). Después solo se insertan filas y auditoría; en un cobro, antes del número de ticket, va el bloqueo consultivo
     `'ticket:' || academia_id` (030a).

  Ninguna transacción bloquea la caja y luego otra fila del negocio. La apertura toma antes el bloqueo
  consultivo `'caja:' || academia_id || ':' || usuario_id` (por persona desde la 030a; la reapertura ya no existe), después del
  actor y antes de la fila de la caja; los cobros y los egresos no lo
  toman. Motivo de la fila del alumno: el `INSERT` de un ingreso toma un `FOR KEY SHARE` implícito sobre la fila del alumno
  (llave compuesta) y sobre `usuarios` (`registrado_por`), con la caja ya bloqueada. Si otra transacción tiene la fila del
  alumno con `FOR UPDATE` y espera la caja, las dos se esperan entre sí, y PostgreSQL aborta una con `40P01`. Por eso la
  fila del alumno se bloquea antes, de forma explícita (nota de la ronda adversarial 1).
- **`usuarioId` es el actor ya bloqueado.** `registrarIngresoEnCaja` y `registrarEgresoEnCaja` reciben `usuarioId` y lo
  guardan en `registrado_por`. Ese `INSERT` toma un `FOR KEY SHARE` sobre la fila de `usuarios`, que no espera a nadie,
  porque `usuarioId` es el actor que `bloquearActorVigente` ya bloqueó en la misma transacción. Quien llama pasa el actor de
  la sesión y nunca a otra persona (criterio 48 e).
- **Las interfaces validan sus entradas y lanzan `RangeError` antes de tocar la base** (criterio 48). Son la puerta por la
  que la 007, la 016 y la 019 escriben dinero.
  - `registrarIngresoEnCaja` lanza `RangeError` si `alumnoId`, `pagoId` o `usuarioId` no tienen forma de UUID, o si
    `concepto` o `metodo` no están en su lista (los conceptos de ingreso, `ConceptoIngreso`, que son `CONCEPTOS_MOVIMIENTO` sin `EGRESO_MENOR` ni `PAGO_ENTRENADOR`, y `METODOS_PAGO`). El monto se
    comprueba después de bloquear la caja y de buscar el `pagoId` (criterio 24): sin caja abierta, un monto inválido da
    `SIN_CAJA_ABIERTA`. Si el monto no es válido, lanza `RangeError` sin escribir.
  - `registrarEgresoEnCaja` valida la descripción, el comprobante, la clave de idempotencia, el `usuarioId`, el concepto (`EGRESO_MENOR` o `PAGO_ENTRENADOR`, 019) y el monto con
    las reglas de la ruta, y trabaja con los valores normalizados: la descripción recortada y el comprobante, o `null`.
  - `leerCajaAbierta` no recibe datos de quien llama. No valida nada y no lanza `RangeError`.
  - El mensaje del `RangeError` no lleva el valor, para que no llegue a los registros. No es un `ErrorNegocio`: quien llama
    no lo convierte en un 409.
- **El día es el de Lima.** La caja de hoy se decide con `hoyEnLima(RELOJ.ahora())`, nunca con `CURRENT_DATE`. Una caja de
  otro día, o con fecha futura, no admite movimientos (`esDeOtroDia`).
- **El ingreso guarda el método real y el monto total.** Un Yape entra como `YAPE` y no suma al efectivo esperado (D-04).
  La caja no redondea ni suma IGV: entra el total ya calculado (D-03).

### Historial y PDF del cierre (006b)

Salen de `specs/006-caja/spec.md`: los criterios 40 a 57, las precisiones PQ1 a PQ15 y las decisiones DR-9, DR-13 y DT-7 a
DT-20. Los números de criterio de esta sección son los de esa spec. La 006b no tiene migraciones: lee lo que la 006a ya
guarda. Vale lo de la 006a (`bloquearActorVigente` como primera sentencia en las escrituras, `await` en cada paso, sin caché,
`errorParaRegistro` y las fechas de Lima con `RELOJ`).

- **Rutas y alcance (criterios 7 y 40; PQ1 y PQ2).** `GET /api/cajas?desde=&hasta=` (la lista), `GET /api/cajas/{id}` (el
  detalle) y `GET /api/cajas/{id}/cierres/{numero}/pdf` (el PDF) exigen `VER_REPORTES_FINANCIEROS`. El orden de las
  comprobaciones es el de 002: sesión, academia activa, cambio obligatorio y permiso; después, la consulta o la operación.
  El alcance sale de `MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS[rol]` y no del nombre del rol (`HistorialService`):
  - `TODO` (el administrador) ve todas las cajas de la academia.
  - `SU_CAJA` (la secretaria) ve una caja si la abrió ella o si alguna vez la cerró (algún cierre, vigente o reabierto).
    Desde la 030a ya no ve la caja abierta ni la de hoy de otra persona (DR-9 y DR-13 de la 006b; criterio 30 de la 030).
  - Cualquier otro valor no ve nada.
  - `ENTRENADOR` y `ALUMNO` reciben 403 `SIN_PERMISO`, también con un id o un número inválidos. El Superadmin no tiene estas
    rutas (D-29).
- **Los 404 son iguales (criterios 8 y 41; PQ1 y PQ6).** Un id que no es UUID, uno que no existe, uno de otra academia y uno
  fuera del alcance de la secretaria responden el mismo `NO_ENCONTRADO`, con el mismo cuerpo. En el PDF, también un
  `numero` que no es un entero de 1 a 32767 o que no es de esa caja. Nunca hay 400 ni 403 por el id o el número. La lista
  ignora `?academiaId=` y cualquier parámetro que no sea `desde` o `hasta`. Las tres lecturas no llaman a
  `bloquearActorVigente`, no bloquean filas, no escriben y no auditan.
- **La lista (criterio 40; PQ3 y PQ4).** `desde` y `hasta` se leen tal como llegaron (helper `comun/http/parametro-crudo.ts`,
  más abajo): un valor repetido, con corchetes o vacío responde 400 en ese campo. Sin parámetros son los últimos 31 días
  hasta hoy en Lima. El rango es de como mucho 366 días, y `desde` no puede ser posterior a `hasta`. La respuesta es
  `{ desde, hasta, cajas }`, de la fecha más reciente a la más antigua, en una sola consulta SQL (una sola foto de la base).
  Los totales son las sumas actuales de los movimientos, y `ultimoCierre` es el cierre de mayor número, o `null`. No hay
  paginación: el rango acota la lista a 366 cajas.
- **El PDF (criterios 42 y 43; PQ6 a PQ11).** `pdfkit`, en A4 y con Helvetica. Las cabeceras son las de PQ7:
  `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="cierre-caja-AAAA-MM-DD-N.pdf"` y
  `Cache-Control: no-store`. El documento trae la academia, la fecha de la caja, «Cierre N» (y «Cierre tardío», si lo es), la
  apertura, los movimientos hasta `movimientosHasta`, los totales, el esperado, lo declarado, la diferencia con su resultado,
  la observación, quién cerró y, si el cierre se reabrió antes de la 030a, la reapertura. Nunca muestra un DNI. Desde la
  030a, un ajuste sale como «Ajuste», con su motivo y la caja que corrige.
  - **Fuera de la escritura (criterio 43).** Nada se guarda en el disco ni en la base (DT-2). El servicio lee en una transacción
    corta que solo lee y la termina; el PDF se arma después, así que ninguna conexión queda ocupada mientras se dibuja. Si el
    generador falla, responde 500 `ERROR_INTERNO` y no cambia nada.
  - **Determinista (PQ9 d).** `info.CreationDate` es `cerradoEn`, no la hora de la descarga, y `pdfkit` calcula el `/ID` con
    los datos que recibe en el constructor. Las horas salen en America/Lima. Dos descargas del mismo cierre dan los mismos
    bytes, también con el proceso en `TZ=Asia/Tokyo`. Los bytes cambian solo si cambia un nombre
    (PQ10 muestra los nombres de hoy).
  - **Por tramos (criterio 49 a).** `generarPdfCierre` (`backend/src/modulos/caja/pdf/cierre-pdf.ts`) dibuja en el hilo
    principal, pero en tramos de unos 5 ms medidos con `performance.now()`. Entre tramos cede el bucle con
    `setImmediate`, así que las demás peticiones avanzan mientras se arma un PDF grande. Las llamadas a `pdfkit` son las
    mismas y en el mismo orden, así que los bytes no cambian. No hay `worker_thread`: no toca el build ni el cargador de
    las pruebas.
  - **Texto (PQ11).** Todo texto que sale de los datos pasa por `textoParaPdf` (`pdf/texto-pdf.ts`): se normaliza a NFC y lo
    que no esté entre U+0020 y U+007E, ni entre U+00A0 y U+00FF, se escribe como `?`. El texto va codificado, nunca como
    operadores del PDF.
  - **Generador inyectable (PQ8).** `GENERADOR_PDF_CIERRE` es el token de Nest que `CajaModule` provee con
    `{ generar: generarPdfCierre }`. Las pruebas lo reemplazan con `overrideProvider(GENERADOR_PDF_CIERRE)`. El generador
    recibe `(datos, senal?)`, y uno de un solo parámetro sigue siendo válido. `caja/index.ts` lo reexporta.
  - **Dependencia (DT-3).** `pdfkit` está en `backend/package.json` (y `@types/pdfkit` en las de desarrollo) y en
    `DEPENDENCIAS_BACKEND_PERMITIDAS`. Es JavaScript puro, sin binarios por sistema operativo, así que la instalación en
    Windows no cambia.
- **Cola de generación (criterios 49 b y c, 52; DT-8 y DT-11).** `ColaPdfCierre` (`pdf/cola-pdf.ts`) es una sola instancia
  por proceso de la API, con `LIMITES_PDF_CIERRE = { simultaneos: 2, enEspera: 8, porPersona: 2, porAcademia: 4 }`:
  - como mucho 2 PDF se generan a la vez en todo el proceso, contando todas las academias, y como mucho 8 descargas esperan
    su turno, en orden de llegada;
  - como mucho 2 por persona (`sesion.usuario.id`, no la academia ni la IP) y 4 por academia (`sesion.usuario.academiaId`),
    en curso o en espera;
  - si algún límite se alcanza, responde 429 `DEMASIADAS_SOLICITUDES` con el mensaje de siempre, en JSON, con `no-store` y sin
    `Content-Disposition`. No llama al generador, no escribe y no audita. Los tres 429 son iguales: no dicen qué límite se
    alcanzó;
  - el orden es persona, academia y lugar en la cola. Antes, la forma del id y la del `numero` responden 404 sin tocar la
    cola;
  - cada descarga libera su lugar al terminar, con 200, 404, 500 o abandonada.
  - Los límites son por proceso: con varias instancias de la API, cada una tiene los suyos. Riesgo aceptado: con 4 por
    academia y 10 lugares, si tres o más academias saturan la cola a la vez, otra puede recibir 429.
- **Descargas abandonadas (criterios 51 y 55; DT-10, DT-15, DT-18 y DT-20).** Cortar es que el cliente cierre la conexión
  antes de que la respuesta termine. La conexión de una descarga se da por cerrada si la respuesta se cerró sin terminar
  (`destroyed`, o `closed` sin `writableFinished`), si el socket de la petición está destruido, o si el socket ya leyó el FIN
  del cliente o ya no admite escritura (`readableEnded` o `!writable`). La última condición existe porque Node llama a
  `socket.end()` al leer el FIN, antes de destruir el socket. Con `httpAllowHalfOpen = false`, una descarga viva nunca está en
  ese estado (`conexionCerrada` en `cajas.controller.ts`).
  - **Señal.** El controlador crea un `AbortController` y lo activa con el `close` de la respuesta o con el del socket. El del
    socket avisa también a una petición en pipelining, cuya respuesta todavía no tiene socket. Los oyentes se quitan en un
    `finally`, porque en una conexión keep-alive el socket atiende otras peticiones. La señal llega al turno y al generador.
    Si el cliente corta mientras espera, la descarga sale de la fila y libera su lugar y sus cupos. Si corta mientras se
    genera, el generador deja de dibujar y rechaza con `AbortError`.
  - **Antes del controlador (criterio 55 b).** Lo primero del manejador, antes de la forma del id y de pedir turno, es mirar si
    la conexión ya se cerró. Si es así, la descarga termina sin ocupar nada. Los oyentes se instalan en el mismo paso
    síncrono, sin `await` en medio, para que un corte no se pierda.
  - **Antes de escribir (criterios 55 g y 55 h).** Justo antes del 200, y en el camino del error, se vuelve a mirar la
    conexión además de la señal, sin `await` entre la comprobación y la escritura. Si está cerrada, no se escribe nada, ni
    siquiera un JSON de error, y el error no llega al filtro global. Se registra una línea `info` si el error viene del corte,
    o el error del manejador si no viene de él.
  - **Sin efectos.** Una descarga abandonada no escribe, no audita y no se registra como un 500. Lo que se responde antes de
    llegar al manejador (sesión, academia suspendida, cambio obligatorio y permiso) no cambia.
- **La sesión después de la espera (criterio 53; DT-12).** Al obtener el turno y antes de leer, `HistorialService.pdf` llama
  a `volverAVerificar`. El controlador la enlaza con `SesionAcademiaService.volverAVerificar`, con el permiso
  `VER_REPORTES_FINANCIEROS`. Hace lo mismo que una petición nueva con
  la misma cookie y con los mismos errores: sesión (token, usuario activo y `version_token`), academia activa, cambio
  obligatorio y permiso del rol vigente. Es una lectura: no usa `bloquearActorVigente` ni `FOR SHARE`, no escribe y no audita.
  La descarga usa la sesión recién leída, así que el alcance y el nombre de la academia son los vigentes. Si la comprobación
  falla, la descarga libera su lugar sin leer ni generar. Un cambio posterior a esa comprobación, mientras se lee o se genera,
  no detiene la descarga (riesgo aceptado).
- **`HEAD` no existe en las rutas de la caja (criterio 50; PQ15; DT-9).** Express atiende un `HEAD` con el manejador del
  `GET`. `instalarHeadSinRutasDeCaja` (`caja/head-sin-ruta.ts`) lo intercepta con un middleware de Express, instalado en
  `configurarApp` (`crear-app.ts`) después de la protección de las rutas de academia y antes de las rutas de Nest. Un `HEAD`
  sobre `/api/cajas` y lo que cuelga de ella (con o sin barra final, sin distinguir mayúsculas) responde 404
  `NO_ENCONTRADO` para cualquier rol, sin llamar al servicio, a la base, al generador ni a la auditoría. Sin sesión, con el
  cambio de contraseña pendiente o con la academia suspendida, responde lo mismo que `PATCH`. No es `@Head()` en el
  controlador porque pasaría por el guard de permisos, y el `ENTRENADOR` recibiría 403.
  - **Para la 007 (DT-9).** `HEAD` responde 404 solo en las rutas de la caja. En las demás rutas `GET` (002 a 005) sigue
    llamando al manejador del `GET`. Si la 007 arma archivos (comprobantes o tickets), su revisión adversarial debe mirar
    `HEAD` en esas rutas.
- **Helper `comun/http/parametro-crudo.ts`.** `parametroCrudo(solicitud, nombre)` devuelve el parámetro de la consulta tal como
  llegó: `undefined` si no vino, el texto si vino una vez (también vacío), y un arreglo si se repite o se escribe con
  corchetes. Así un valor repetido no pasa un esquema de texto y responde 400 en ese campo. Lo usan la lista de cajas (006b)
  y el filtro de estado de las solicitudes (005b). Desde la 016a, `consultaCruda(solicitud)` del mismo archivo lee todos los parámetros de la consulta a la vez (ver «Lo que construye la historia 016»).
- **Web (criterios 44 y 54 a 57; PQ12; DT-13, DT-16, DT-17 y DT-19).** `/panel/cajas` (la lista, con los campos «Desde» y
  «Hasta») y `/panel/cajas/:id` (el detalle) van dentro de `RequierePermiso` con `VER_REPORTES_FINANCIEROS`. La opción
  «Historial de caja» del inicio usa `puede(rol, 'VER_REPORTES_FINANCIEROS')`. El detalle reutiliza `ResumenCaja`,
  `ListaMovimientos` y `ResultadoDelCierre` en solo lectura. Desde la 030a no hay «Reabrir caja»: el administrador ve «Cerrar
  caja» en la caja abierta de otra persona, con la misma regla de la API (`ABRIR_CERRAR_CAJA` y alcance `TODO` de
  `VER_REPORTES_FINANCIEROS`).
  - **Registro de descargas en curso** (`frontend/src/lib/descargas-en-curso.ts`). Cada descarga tiene su propio
    `AbortController`, que se registra al pulsar «Descargar PDF» (no al empezar su mutación, que sin conexión queda en pausa).
    `pedirArchivo` acepta una señal opcional. Al terminar, con éxito o sin él, la descarga se quita del registro.
  - **Cuándo se cancela.** `cancelarDescargasEnCurso()` corre en `onMutate` de `useCerrarSesionAcademia`: se cancela al pulsar
    «Cerrar sesión», también sin conexión. Además se cancela cuando la sesión cambia de identidad o se pierde
    (`useVigilanteDeLaSesion` observa `GET /api/sesion`), cuando la página del detalle se desmonta (a la lista, a otra ruta o
    con «atrás») y cuando cambia la caja: `DetalleCaja` monta el contenido con `key={id}`, así que el cambio de id desmonta la
    descarga anterior.
  - **Comprobación final.** Antes de entregar el archivo, la web comprueba que la descarga no se canceló, que no se está
    cerrando la sesión y que la identidad sigue siendo la de la página. Si algo no cuadra, no crea la URL de objeto, no hace
    `click` y no muestra ningún mensaje.
  - **Sin descargas mientras se cierra la sesión (criterio 57 e).** «Se está cerrando la sesión» dura desde que se pulsa
    «Cerrar sesión» hasta que su mutación termina, con éxito o con error (`CLAVE_CERRAR_SESION`, con `useIsMutating` y
    `cliente.isMutating`). Mientras tanto, «Descargar PDF» está desactivado, y ninguna descarga nueva se pide ni se entrega.
    Si el cierre de sesión falla, la sesión sigue abierta y el botón vuelve a estar habilitado.
  - **Errores.** Con 404, «No se encontró el cierre»; con 429, «Hay muchas descargas de PDF en curso. Espera un momento e
    inténtalo de nuevo.»; con 500 u otro error, «No se pudo generar el PDF. Inténtalo de nuevo.»; con 401, el flujo de
    sesión perdida de 002. Una descarga cancelada no muestra ningún mensaje propio.
  - **Consultas y almacenamiento.** Las claves de consulta llevan la identidad de la sesión: la del historial es
    `['cajas-historial', nombreCorto, usuarioId, desde, hasta]` y la del detalle, `['caja', nombreCorto, usuarioId, id]`.
    Nada se guarda en el almacenamiento local.
- **Riesgos aceptados.** Están en la sección «Riesgos aceptados» de la spec: las lecturas de cajas enormes (DT-14; el límite
  general de peticiones por usuario o por academia queda pendiente antes de producción, anotado en `specs/backlog.md`), los
  límites del PDF por proceso, la fuente estándar (solo Latin-1), los nombres de hoy en el PDF y el cierre de sesión en
  otra pestaña.

### Caja de cada persona (030a)

Sale de `specs/030-caja-por-turnos/spec.md` (criterios de la 030a: 1 a 33 y 38, en lo que toca a esta entrega; D-39). Cambia
la caja de la 006a: cada persona abre su propia caja, la reapertura desaparece y el administrador corrige con un ajuste. El
resumen del día y el filtro por persona son de la 030b, en la sección siguiente.

- **Migraciones** (`backend/prisma/migrations/`). `20261219120000_concepto_ajuste` agrega el valor `AJUSTE` a
  `concepto_movimiento_caja` y va sola en su migración: PostgreSQL no deja usar un valor nuevo de un enum en la transacción
  que lo crea. `20261219120100_caja_por_turnos` hace el resto. Las migraciones ya aplicadas no se editan.
- **Índices de `cajas`.** Salen `cajas_una_abierta_por_academia` y `cajas_academia_id_fecha_key`. Entran
  `cajas_una_abierta_por_usuario` (único parcial sobre `(academia_id, abierta_por)` con `WHERE estado = 'ABIERTA'`) y
  `cajas_academia_id_fecha_idx` (no único, sobre `(academia_id, fecha)`). Así hay una caja abierta por persona y puede haber
  varias cajas con la misma fecha.
- **Una caja cerrada no se reabre** (`cajas_cerrada_no_se_reabre`, `BEFORE UPDATE` en `cajas`). Rechaza con `23514` todo
  `UPDATE` que saque de `CERRADA` a una fila, también con el dueño de las tablas. La app pierde el `UPDATE` de
  `reabierto_por`, `reabierto_en` y `motivo_reapertura` en `cierres_caja`, así que lo que lo intente falla con `42501`. Las
  columnas se quedan con la historia de los cierres anteriores.
- **Cada movimiento entra a la caja de quien lo registra** (`movimientos_caja_solo_caja_abierta`, misma función con
  `CREATE OR REPLACE`; criterio 3, DT-2). Lee la caja con `FOR SHARE` y, si la ve, rechaza con `23514`: si no está
  `ABIERTA` (`movimientos_caja_solo_caja_abierta`); si `registrado_por` no es su `abierta_por`
  (`movimientos_caja_de_quien_abrio`); o si es un `AJUSTE` y la caja corregida no está `CERRADA`
  (`movimientos_caja_ajuste_de_caja_cerrada`). Si no la ve, deja pasar la fila y decide la llave (`23503`) o la RLS (`42501`),
  como en la 006a.
- **Forma del ajuste** (criterio 5; RN-22). `movimientos_caja_ingreso_coherente` y `movimientos_caja_egreso_coherente` aceptan
  un `AJUSTE` en `EFECTIVO`, con `descripcion` y `clave_idempotencia`, y sin alumno, pago ni comprobante.
  `movimientos_caja_ajuste_coherente` exige `concepto = 'AJUSTE'` si y solo si hay `caja_corregida_id`, y que la caja
  corregida no sea la propia. `caja_corregida_id` tiene la llave compuesta `(academia_id, caja_corregida_id)` hacia
  `cajas (academia_id, id)`, con `ON DELETE RESTRICT`. `pagos` no tiene concepto `AJUSTE`.
- **Privilegios de `aquagestion_app`** (criterio 1). `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` dicen lo mismo: sin el
  `UPDATE` de la reapertura. La API sigue atendiendo con este rol.
- **La caja de quien opera** (criterios 14 a 19). `leerCajaAbierta(tx, usuarioId, ahora)` devuelve la caja abierta de esa
  persona o `null`, sin bloquear. `registrarIngresoEnCaja`, `registrarEgresoEnCaja` y `registrarEgresoEnCajaAbierta`
  bloquean con `FOR UPDATE` la caja abierta de `usuarioId`, y nunca la de otra persona. Un egreso o un ajuste sobre la caja
  de otra persona, también si quien pide es el administrador, responde 404 `NO_ENCONTRADO`. Las interfaces lanzan
  `RangeError` si `concepto` es `AJUSTE`: el ajuste solo entra por su ruta.
- **Apertura por persona** (criterios 10 a 13). Una caja abierta por persona: si la de hoy ya está abierta, otra apertura de
  esa persona responde 409 `CAJA_YA_ABIERTA` con su caja; si hay una de un día anterior abierta, 409
  `CAJA_PENDIENTE_DE_CIERRE`. `CAJA_DEL_DIA_CERRADA` ya no existe: con la de hoy cerrada, se abre otra (201, con la misma
  fecha). El bloqueo consultivo de la apertura es `'caja:' || academia_id || ':' || usuario_id`. La clave de idempotencia
  pertenece a la caja de quien la abrió (`CLAVE_YA_USADA` si la usa otra persona).
- **Número de ticket** (criterios 20 y 21). `confirmarPagoEnTransaccion` toma, después de `registrarIngresoEnCaja` y antes de
  calcular el número, el bloqueo consultivo `'ticket:' || academia_id` (`pg_advisory_xact_lock(hashtextextended(…))`). Dos
  cobros de cajas distintas no chocan en el número ni se interbloquean.
- **Cierre** (criterios 23 y 24). La caja la cierra quien la abrió. El administrador, que ve todas las cajas según la matriz
  (`VER_REPORTES_FINANCIEROS` en `TODO`), puede cerrar la caja abierta de otra persona contando el efectivo: `cerrado_por` es
  el administrador y se audita `CAJA_CERRADA`. Quien no ve la caja recibe 404. Una caja cerrada no recibe movimientos y
  responde `CAJA_CERRADA`: «La caja está cerrada. Abre una caja nueva para seguir; si hay que corregir algo, el administrador
  registra un ajuste.».
- **Ajuste** (criterios 7 y 25 a 29). `POST /api/cajas/{id}/ajustes`, con `AJUSTAR_CAJA` (solo el `ADMIN`). El cuerpo es
  `registrarAjusteSchema` (estricto): `claveIdempotencia`, `tipo` (`INGRESO` o `EGRESO`), `monto`, `motivo` de 3 a 200
  caracteres y `cajaCorregidaId`. Responde 201 con `{ movimiento, caja }`, en una transacción. El movimiento es `AJUSTE` en
  `EFECTIVO`, sin alumno ni comprobante, y lleva `cajaCorregida: { id, fecha, abiertaPor }`. Se audita
  `CAJA_AJUSTE_REGISTRADO` con el motivo. Orden de los rechazos: 400 por el esquema; 401 por el actor; 404 si la caja no es de
  quien pide; la clave; 409 `CAJA_CERRADA` o `CAJA_DE_OTRO_DIA`; 409 `CAJA_CORREGIDA_NO_VALIDA` si la caja corregida no existe
  en la academia, no está `CERRADA` o es la propia; 409 `EFECTIVO_INSUFICIENTE` si un egreso dejaría el efectivo esperado
  por debajo de cero. Con la misma clave y los mismos datos responde 200, sin otra fila ni otra auditoría, también si la caja
  ya está cerrada. Los ajustes no se editan ni se borran.
- **Alcance de lectura** (criterio 30). `condicionDeAlcance(rol, usuarioId)` (`backend/src/modulos/caja/alcance.ts`, desde la
  030b; antes estaba en `historial.service.ts`) es la única condición para la lista, el detalle y el PDF del historial, y para
  el resumen del día. `TODO` ve todas las cajas. `SU_CAJA` (la secretaria) ve las que abrió y las que cerró alguna vez, y no
  la caja abierta ni la de hoy de otra persona.
- **Web** (criterios 31 a 33; `frontend/src/modulos/caja/`). `PaginaCaja.tsx` se titula «Tu caja»: sin caja, «Abrir tu caja»;
  con la de hoy abierta, «Registrar egreso», «Registrar ajuste» (solo el administrador) y «Cerrar caja»; con la de otro día
  abierta, el aviso y «Cerrar caja»; cerrada hoy, el resultado del cierre y «Abrir otra caja». `DialogoAjuste.tsx` pide si
  entra o sale dinero, el monto, la caja cerrada que se corrige (de los últimos 31 días) y el motivo. En el detalle de una
  caja, el administrador cierra la de otra persona. Los ajustes salen como «Ajuste» con «Corrige la caja del dd/mm/aaaa de
  {persona}». Los avisos de cobro, aprobación, renovación y pago desde caja dicen «Abre tu caja antes de cobrar» (o de
  aprobar, o de pagar).
- **Semilla y E2E** (criterio 38). La semilla de `delfines` deja cerrada la caja de la secretaria del 2 de noviembre de 2026
  y agrega una caja cerrada de hoy del administrador, con un ajuste de S/ 20.00 (`INGRESO`, `EFECTIVO`) que corrige aquella.
  No deja ninguna caja abierta. Las E2E siembran la caja de la secretaria con su sesión.
### Resumen del día (030b)

Sale de `specs/030-caja-por-turnos/spec.md` (criterios 34 a 38, en lo que toca a esta entrega; D-39, punto 4). Solo lee: no
tiene migración, paquetes ni variables nuevos, y empieza con la 030a unida a `main`.

- **Ruta** (criterio 34). `GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD`, con `VER_REPORTES_FINANCIEROS`. Está declarada en
  `cajas.controller.ts` antes de `GET /api/cajas/{id}`, para que `resumen-del-dia` no se lea como un `{id}`. Responde 200 con
  `{ fecha, cajas, totales }`. Sin `fecha`, es hoy en America/Lima; una fecha que no existe o es posterior a hoy responde 400
  en `fecha`. Los demás parámetros, `academiaId` incluido, se ignoran.
- **Servicio** (`backend/src/modulos/caja/resumen-del-dia.service.ts`). Una sola consulta, dentro de `conAcademia` con la
  academia de la sesión, sobre las cajas cuya `fecha` (la de su apertura en Lima) es la pedida. Los montos viajan como texto y
  se suman con `Decimal` (`dominio/resumen-del-dia.ts`). El cierre que se muestra es el vigente (`reabierto_en IS NULL`). Es
  solo lectura: sin `bloquearActorVigente`, sin `FOR UPDATE`, sin escritura y sin auditoría.
- **Alcance compartido** (criterio 30). El resumen usa la misma `condicionDeAlcance` de `backend/src/modulos/caja/alcance.ts`
  que la lista, el detalle y el PDF del historial, así que no muestra nada que el historial no muestre. El administrador ve
  todas las cajas del día; la secretaria, solo las que abrió o cerró alguna vez.
- **Totales** (criterio 36). `cajas` trae una fila por caja, ordenada por `abiertaEn`, con su `cierre` vigente o `null`.
  `totales` suma `montoInicial`, `ingresos`, `egresos` y `esperado` de todas las cajas; `declarado` y `diferencia`, solo de las
  cerradas; y cuenta `cajasAbiertas` y `cajasCerradas`. Una caja abierta el 30/11 y cerrada tarde el 1/12 cuenta en el 30/11.
- **Web** (criterio 37; `frontend/src/modulos/caja/PaginaCajasDelDia.tsx`). `/panel/cajas/dia`, «Cajas del día» en el menú con
  `VER_REPORTES_FINANCIEROS`: el campo «Fecha» (hoy, por defecto, y no se puede pasar de hoy), una fila por caja con su enlace
  al detalle y la fila «Totales del día». La consulta sale de `obtenerResumenDelDia` (`api.ts`) y `useResumenDelDia`
  (`hooks.ts`). El historial suma la columna «Abierta por» y el filtro por persona, que trabaja sobre la lista ya cargada
  (`PaginaHistorialCajas.tsx`), sin pedirla otra vez.
- **Fuera de esta entrega.** La exportación del resumen (R3) es de la Fase 3: aquí solo hay consulta.

### Pagos y cobro en recepción (007a)

Salen de la sección «Reglas para las historias siguientes» de `specs/007-pagos/spec.md`. Valen las reglas generales de este documento: `bloquearActorVigente` como primera sentencia, `@Permiso` en cada manejador, `await` en cada paso, sin caché, `errorParaRegistro` y el 409 por el nombre de la restricción.

- **Confirmar un pago (010, 016).** Todo pago se confirma con `confirmarPagoEnTransaccion`, dentro de la transacción que lo deja `CONFIRMADO`: registra el ingreso en la caja abierta de hoy, numera el ticket y, si es el primer pago del alumno, crea su cuenta y le da el token de su QR (008a). Nadie escribe un pago confirmado a mano, y la base no lo acepta sin su movimiento (criterio 5). Quien llama toma antes los bloqueos del cobro (en «Lo que construye la historia 007a», más arriba) y decide los 409 que van antes de la caja.
- **Orden de bloqueos.** `usuarios` (actor) → consultivo `inscripcion-dni:` → `alumnos` → `solicitudes_inscripcion` → `cobros` (desde la 039b) → `matriculas` → `pagos` → `cupos_por_hora` (`bloquearHorasParaCupo`, si mueve cupo; desde la 038b) → `clases` (si las toca) → la caja, al final. Después de la caja solo se insertan filas o se actualizan las que la transacción ya bloqueó. Ninguna transacción bloquea la caja y luego otra fila del negocio.
- **Movimientos de caja.** `movimientos_caja` no cambia ni se borra (trigger `movimientos_caja_no_cambian`). Una migración que necesite cambiarlos desactiva ese trigger dentro de la migración y lo vuelve a activar al final. No es una vía para el código de la API.
- **Un pago resuelto no cambia** (criterio 6): una corrección es otra operación, con su auditoría.
- **Un pago abierto por cobro** (desde la 039b; antes, por matrícula) y **un número de operación por academia y método entre los pagos abiertos** los garantiza la base; el 409 sale del nombre del índice. El número se compara normalizado con `normalizarNumeroOperacion`.
- **El total sale del cobro** con `totalGuardado` (desde la 039b; antes, de la matrícula, con `totalACobrar` hasta la 039a) (D-03, HU-19); nunca del plan. Cobro y ajuste toman las mismas filas en el mismo orden (criterio 12).
- **Auditoría.** Las filas de `auditoria` se insertan con `insertarEnAuditoriaDeAcademia`, que usa `idDeAuditoriaOrdenado`. Una fecha no válida lanza `RangeError`: la operación falla sin escribir y su transacción se revierte.
- **Correos.** Se envían después de confirmar, con `enviarSinEsperar`: no retienen la respuesta, y nunca llevan el DNI ni el token.
- **Recepción** (DT-11). Una ruta pública que acepta la sesión de recepción la toma de `req.sesionDeRecepcion`, que verifica el middleware. El id del actor nunca sale de la dirección ni del cuerpo.

### «Sus alumnos» y el inventario de escrituras del entrenador (012)

- **«Sus alumnos» tiene una sola fuente.** Toda lectura «de sus alumnos» de las historias siguientes (013 y 014) pasa
  por `leerAlumnoDelEntrenador` o `leerAlumnosDelEntrenador` (`backend/src/modulos/alumnos/alumnos-del-entrenador.ts`), en
  la misma transacción que la escritura. Un alumno que no es suyo es el 404 de la 008. Si una historia cambia quién es
  «suyo» (por ejemplo, la 018 con una recuperación en su clase o la 020 con una asistencia en otro horario), lo decide su
  spec con Bryan y cambia esa función, no una consulta aparte.
- **Inventario de escrituras del entrenador.** Una escritura nueva que deje pasar al `ENTRENADOR` se agrega a la lista
  `PERMITIDAS_AL_ENTRENADOR` del criterio 9 de la 012, en la spec que la crea.

### Multimedia y consentimiento de imagen (014a)

- **Inventario de escrituras del entrenador.** Hoy son cinco: `POST /api/mis-alumnos/{id}/recomendacion-nivel`, `PUT /api/mis-alumnos/{id}/evaluacion` y `POST /api/sesion/clave`, y desde la 014a `POST /api/multimedia/alumnos/{id}` y `DELETE /api/multimedia/{id}` (criterio 7 de la 014). La 019 no suma ninguna: sus pagos recibidos son de solo lectura (`GET /api/mis-pagos`), así que el inventario no cambia.
- **Archivos borrables.** Un archivo que se borra pasa por una fila con estado y `archivos_borrados_en`, y la tarea `limpieza-multimedia` reintenta el borrado. Ningún archivo se sirve sin comprobar en la base que su fila está `VISIBLE` y que la sesión la puede ver: la lista y el archivo usan la misma regla (`backend/src/modulos/multimedia/dominio/visibilidad.ts`).
- **Consentimiento de imagen.** Quien use la imagen de un alumno (por ejemplo, certificados con foto) mira el vigente con la misma regla: la fila `IMAGEN` con el `aceptado_en` más reciente y, a igual hora, el `id` mayor (DT-12 de la 014).

### Códigos de descuento (015; hasta la 039a)

La 039a los quitó: no hay códigos, ni la tabla `descuentos`, ni `CREAR_CODIGOS_DESCUENTO`. El precio es el del plan, con el
ajuste a mano de la 039a (ver «Lo que construye la historia 039a»). Los cobros de clases particulares nunca llevaron códigos
(DR-7 de 015).

### Clases particulares (016)

Salen de «Reglas para las historias siguientes» de `specs/016-clases-particulares/spec.md`.

- **Pagos de cobro o de clase.** Un pago es de un cobro o de una clase particular, nunca de las dos (desde la 039b; antes, de una matrícula). Toda lectura nueva de `pagos` decide si incluye las clases; las que unen con `cobros` (o con `matriculas`, antes de la 039b) ya las dejan fuera.
- **Un cliente puede tener pagos confirmados.** Pagar una clase particular no convierte al cliente en alumno (DR-2): sigue como `CLIENTE`, sin cuenta ni carnet, hasta su primera mensualidad. Ninguna historia puede suponer que un `CLIENTE` no tiene pagos confirmados (ver la deuda F-3 de la 016 en `specs/backlog.md`).
- **Orden de bloqueos.** `clases_particulares` va después de `matriculas` y antes de `pagos` (criterio 26 de la 016). Quien necesita bloquear una clase usa `bloquearFilasDeLaClase`, que ya respeta el orden.
- **Contrato público.** Un pago de clase se confirma con `confirmarPagoEnTransaccion` y `claseParticularId`, sin matrícula. Para el choque del entrenador se usa `buscarChoque`, y para leer una clase, `leerClaseParticular`; los dos los exporta `backend/src/modulos/clases-particulares/index.ts`.
- **Asistencia (016b).** La 016b hace nulas la clase grupal y la matrícula solo en las asistencias `PARTICULAR`; la 018 y la 020 escriben sus asistencias con clase y matrícula (criterio 29 de la 016).
- **Triggers diferidos bajo RLS (DT-59).** Un trigger de restricción diferido que lee una fila bajo la RLS de la transacción rechaza (23514, con el nombre de su restricción) si al confirmar no la ve, en vez de aceptarla: corre en el `COMMIT` con el `app.academia_id` vigente en ese momento, y el rol de la app puede haberlo cambiado o vaciado antes. Toda historia que agregue uno lo prueba cambiando el contexto antes del `COMMIT`. Lo usan `clases_particulares_pago_coherente` (016a) y `clases_particulares_asistencia_coherente` (016b).
- **Pagos a entrenadores (019).** La 019 no lee las clases particulares ni sus precios: el sistema no calcula sueldos (D-02) y solo guarda lo que el administrador registra («Pagos a entrenadores (019)», más abajo).
- **Fase 3 (reportes).** El R10 lee `clases_particulares` con sus pagos y su asistencia.

### Días de cierre (017)

Salen de «Reglas para las historias siguientes» de `specs/017-dias-cierre-recuperacion/spec.md`, y de las decisiones DT-4, DT-5, DT-10, DT-16, DT-18, DT-30, DT-44 y DT-49 de su `plan.md`.

- **Cierres en las escrituras nuevas de sesiones.** Toda escritura nueva que marque asistencia, registre faltas o programe una sesión con hora (018, 020) toma `bloquearCierresCompartido(tx)` después de `bloquearActorVigente` y antes de cualquier otra fila, y rechaza la sesión que cae en un cierre vigente (con `leerCierresVigentesDelDia` y `ocurrenciaCerrada`, que exporta `backend/src/modulos/cierres/index.ts`). Qué código responde lo decide la spec de cada historia.
- **Orden de bloqueos (DT-16).** `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `cobros` (desde la 039b) → `matriculas` → `clases_particulares` → `pagos` → `cupos_por_hora` (desde la 038b) → `clases` → la caja (`descuentos`, hasta la 039a). El consultivo va antes de cualquier fila: con el compartido tomado después de filas, un exclusivo en espera podría encolar a un marcado detrás de la tarea de faltas, y eso cierra un ciclo con la matrícula.
- **Consultivos con `$executeRaw` (DT-18).** `pg_advisory_xact_lock` y `pg_advisory_xact_lock_shared` devuelven `void`, que Prisma no sabe leer con `$queryRaw`: se llaman con `$executeRaw`.
- **Defensa en la base (DT-10).** Los triggers `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` revisan toda fila nueva con `clase_id`, también si la escritura no pasa por la API. Son `BEFORE INSERT` y no diferidos, y no toman bloqueo: la serialización la da el consultivo de la API (deuda S-3 en `specs/backlog.md`).
- **Sesiones con recuperación (017b).** Una sesión es la clase normal del día o una recuperación vigente con esa fecha. El marcado, el registro posterior, la tarea de faltas y la consulta del mes la eligen con `elegirSesion` (`backend/src/modulos/asistencia/dominio/sesiones.ts`, P-1 y DT-17): dos sesiones que empiezan a la misma hora cuentan como una, y la clase normal solo gana si su ocurrencia está incluida en la mensualidad. Una recuperación no cuenta para «una asistencia por día» (D-33), y la tarea de faltas genera como mucho una falta por hora (DT-51).
- **Recuperaciones y anulación (017b).** Una recuperación vigente es una ventana más en las defensas de los cierres: `cierres_sin_superposicion`, `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` la usan en lugar de las horas de la clase. Anular un cierre pone `vigente = false` en sus recuperaciones, en la misma transacción (`recuperaciones_cierre_al_anular`, DT-30), así que libera la fecha, y no se anula si ya hay una asistencia o una falta de esa clase en la fecha de la recuperación (`cierres_anulacion_sin_asistencias`). Las lecturas que unen recuperaciones con asistencias o faltas filtran `r.vigente` (DT-49). Asignar una recuperación toma el consultivo exclusivo, igual que registrar o anular un cierre.
- **Un cierre cancela las agendadas de su franja (018b, criterio 35).** Al registrar un cierre, cada recuperación agendada (`AGENDADA`) cuya ocurrencia cae en él pasa a `CANCELADA` en la misma transacción, con el motivo «Cierre del DD/MM/AAAA: …» y su auditoría. Anular el cierre no la revive, y recepción puede agendar otra si queda una unidad. El registro del cierre cambia su orden de bloqueos: después del consultivo exclusivo toma los alumnos y las agendadas de la franja (DT-8 de la 018; `recuperables/cancelar-por-cierre.ts`, DT-25 de la 018).

### Clases recuperables (018)

Salen de «Reglas para las historias siguientes» de `specs/018-clases-recuperables/spec.md`, y de las decisiones DT-2, DT-3, DT-8, DT-18 y DT-19 de su `plan.md`.

- **Una habilitación no se edita.** Para cambiarla se anula y se habilita otra (DR-4). Fuera de `backend/src/modulos/recuperables/`, solo el marcado de una agendada escribe `clases_recuperables`, y solo para sumar `usadas` (018b, `asistencia/marcado.service.ts`); las historias siguientes leen de ella solo lo que exporta `index.ts` (`resumenParaElEscaneo`, `leerHabilitacionesDelPanel` y `aMiClaseRecuperable`).
- **Orden de bloqueos (DT-8).** `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `cobros` (desde la 039b) → `matriculas` → `clases_recuperables` → `recuperaciones_agendadas` → `clases_particulares` → `pagos` → `cupos_por_hora` (desde la 038b) → `clases` → la caja (`descuentos`, hasta la 039a). Habilitar toma el alumno y después la matrícula de M−1 con `FOR SHARE`; anular toma el alumno y después la habilitación con `FOR UPDATE`. La tarea del cierre de mes (010b) toma alumnos y después matrículas con `FOR UPDATE`, así que no hay ciclos.
- **Quién suma `usadas`.** Solo el marcado de una agendada y su registro posterior (018b, `asistencia/marcado.service.ts`), en la misma transacción que la asistencia y con la habilitación bloqueada. La recuperación descuenta de la habilitación y no de `clases_usadas` del plan (HU-36).
- **Lo que vale al leer.** `estado.ts` calcula el estado visible y los disponibles con «hoy» de Lima. Ninguna tarea cambia el estado guardado: `VENCIDA` y `AGOTADA` no se guardan (DT-2).
- **Matrícula de origen.** Una habilitación solo nace de una matrícula `FINALIZADA` del mes anterior y nunca supera sus clases no usadas. La base lo exige al crear (DT-18); después de habilitar, nada en la base impide cambiar la matrícula de origen (deuda M-1).
- **Permisos.** `HABILITAR_CLASES_RECUPERABLES` es solo del administrador; `AGENDAR_RECUPERACION` es del administrador y de la secretaria. Los paneles del alumno y del apoderado son de `VER_CARNET` con alcance `PROPIO`, en solo lectura.

### Pagos a entrenadores (019)

Salen de las reglas de `specs/006-caja/spec.md` y `specs/007-pagos/spec.md`, de las decisiones DT-1 a DT-28 de `specs/019-pagos-entrenadores/plan.md` y de las «Reglas para las historias siguientes» de su `spec.md`, que están al final de este bloque. El sistema no calcula sueldos ni horas (D-02): solo guarda lo que el administrador registra.

- **Tabla `pagos_entrenadores`, con RLS y privilegios mínimos** (criterio 2; DT-1 y DT-2). Cada fila lleva `academia_id`. La RLS está activada y forzada, con `pagos_entrenadores_leer`, `_crear` y `_modificar` de la forma de 001, y no tiene política de `DELETE`. Guarda el entrenador, el periodo (el primer día del mes; `AAAA-MM` en la API), el monto (`numeric(10,2)`), la fecha de pago, el concepto, el origen (`DESDE_CAJA` o `EXTERNO`), el movimiento de caja (solo con `DESDE_CAJA`), el estado (`CANCELADO` o `ANULADO`), quién registró y cuándo, la anulación y la clave de idempotencia. No tiene columna `metodo`: el pago es en efectivo (RN-31).
  - `aquagestion_app` hace `SELECT` e `INSERT`, y `UPDATE` solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`. Un pago no cambia su monto, su entrenador, su periodo, su fecha, su concepto, su origen ni su academia. Lo mismo está en `PRIVILEGIOS_APP` (`backend/src/infraestructura/prisma/privilegios-app.ts`) y en `scripts/lib/rol-app.mjs`.
  - Los `CHECK` no dependen de la API: monto mayor que 0 y como mucho 99 999.99, con dos decimales; periodo el primer día de un mes entre 2000-01 y 2100-12; fecha de pago no posterior a la fecha de Lima del registro; concepto de 3 a 200 caracteres, con un carácter visible y sin saltos de línea; movimiento si y solo si el origen es `DESDE_CAJA`, y en ese caso, fecha de pago igual a la fecha de Lima del registro; `ANULADO` solo con la anulación completa y un motivo de 3 a 200 caracteres (DT-27).
  - Únicos `(academia_id, id)`, `(academia_id, clave_idempotencia)` y `(academia_id, movimiento_caja_id)`: un egreso es de un solo pago. Llaves compuestas, sin cascada, a `academias`, a `usuarios` (`entrenador_id`, `registrado_por` y `anulado_por`) y a `movimientos_caja (academia_id, id)`.
- **Defensa en la base** (criterio 3; DT-9). `pagos_entrenadores_coherente` (`BEFORE INSERT OR UPDATE`, por fila) exige al insertar que el pago nazca `CANCELADO`, que el entrenador sea un usuario con rol `ENTRENADOR` (si lo ve) y, con `DESDE_CAJA`, que el movimiento sea un egreso `PAGO_ENTRENADOR` en efectivo, del mismo monto, del mismo usuario y de la caja de la fecha de pago. Al actualizar, solo admite pasar de `CANCELADO` a `ANULADO` con las columnas de la anulación; un `ANULADO` no cambia nunca. Si no ve el usuario o el movimiento (otra academia o RLS), no juzga y deja que responda la llave compuesta (23503), como DT-38 de 017. `movimientos_caja_pago_entrenador_con_pago` es un trigger de restricción `AFTER INSERT` en `movimientos_caja`, `DEFERRABLE INITIALLY DEFERRED`: al confirmar, cada egreso `PAGO_ENTRENADOR` debe tener el pago que lo apunta. Es diferido porque el egreso se inserta antes que su pago, en la misma transacción (como en la 007). Como lee bajo RLS, si al confirmar no ve el pago, rechaza en vez de aceptar (DT-59 de 016). Los dos responden 23514 con el nombre de su restricción, y son `SECURITY INVOKER`, con `search_path` fijo y `REVOKE ALL … FROM PUBLIC`.
- **Concepto nuevo y tres restricciones con listas cerradas** (criterio 1; DT-3 y DT-4). La migración `20261210120000_concepto_pago_entrenador` agrega `PAGO_ENTRENADOR` a `concepto_movimiento_caja` y va sola, porque PostgreSQL no deja usar un valor nuevo en la transacción que lo crea. La migración `20261210120100_pagos_entrenadores` reemplaza con su mismo nombre tres restricciones, que pasan de `<> 'EGRESO_MENOR'` a listas cerradas (`IN (…)`), porque con `<>` el valor nuevo entraría como ingreso de caja:
  - `movimientos_caja_egreso_coherente`: un `EGRESO` tiene concepto `EGRESO_MENOR` o `PAGO_ENTRENADOR`; lo demás no cambia (efectivo, con descripción y clave, sin alumno ni pago).
  - `movimientos_caja_ingreso_coherente`: un `INGRESO` tiene concepto `INSCRIPCION`, `MENSUALIDAD` o `CLASE_PARTICULAR`.
  - `pagos_concepto_de_ingreso`: el concepto de un pago de alumno es uno de esos tres.

  En el contrato (`packages/contratos/src/caja.ts`), `CONCEPTOS_MOVIMIENTO` suma `PAGO_ENTRENADOR`, y `CONCEPTOS_EGRESO` lista `EGRESO_MENOR` y `PAGO_ENTRENADOR`. En el backend, `ConceptoIngreso` excluye los dos de egreso, así que `registrarIngresoEnCaja` con `PAGO_ENTRENADOR` lanza `RangeError` antes de tocar la base. No hay migración de datos: las filas que hay cumplen las listas nuevas.
- **Interfaz de la caja** (criterio 16; DT-5). `registrarEgresoEnCaja` (`backend/src/modulos/caja/movimientos.ts`) recibe un `concepto` opcional, `EGRESO_MENOR` por omisión. Lo valida contra `CONCEPTOS_EGRESO` antes de tocar la base, lo compara al buscar la clave de idempotencia y lo escribe como parámetro. `registrarEgresoEnCajaAbierta(tx, egreso, ahora)` no recibe la caja: valida, bloquea con `FOR UPDATE` la caja abierta de `egreso.usuarioId` (030a) y, si no hay ninguna, responde 409 `SIN_CAJA_ABIERTA` con el mensaje «Abre la caja antes de pagar desde caja». Si la hay, sigue como `registrarEgresoEnCaja`, con `CAJA_DE_OTRO_DIA` y `EFECTIVO_INSUFICIENTE`. `CAJA_CERRADA` no puede salir, porque la fila bloqueada está abierta. La ruta `POST /api/cajas/{id}/egresos` no cambia: solo crea `EGRESO_MENOR`.
- **Rutas y permisos** (criterio 4; DT-10; DR-1). Son rutas de academia, con sesión y `Cache-Control: no-store`:
  - `GET /api/pagos-entrenadores` (filtros `entrenadorId`, `desde` y `hasta`, por periodo), `POST /api/pagos-entrenadores` y `POST /api/pagos-entrenadores/{id}/anulacion` llevan `@Permiso('REGISTRAR_PAGOS_ENTRENADORES')`: solo el administrador.
  - `GET /api/mis-pagos` lleva `@Permiso('VER_PAGOS_RECIBIDOS')` con alcance `PROPIO`: solo el entrenador. Sale de la sesión, y ni un parámetro ni una cabecera cambian la respuesta.
  - La academia nunca viene de la dirección ni del cuerpo: un `academiaId`, `cajaId` o `movimientoCajaId` responde 400 sin escribir (criterio 5). Sin sesión, o con solo la cookie del Superadmin, responde 401 (D-29). Un 401 o un 403 no escribe ni audita.
  - `/pagos-entrenadores` y `/mis-pagos` están en `PREFIJOS_SIN_HEAD`: `HEAD`, `PATCH`, `PUT` y `DELETE` responden 404, como una ruta inexistente. La matriz de la 002 no cambia.
- **Registrar** (criterios 8 a 15; DT-6 a DT-8). Cada escritura va en una sola transacción, con este orden de bloqueos (la caja, al final, como en la 006):
  1. `usuarios`: `bloquearActorVigente` es la primera sentencia; al registrar, el entrenador va como `objetivoId`, y las dos filas se bloquean en una sola sentencia (`ORDER BY id FOR UPDATE`).
  2. `pagos_entrenadores`: solo al anular, la fila del pago con `FOR UPDATE`.
  3. La caja: solo al pagar desde caja, la caja abierta de quien paga, con `FOR UPDATE` (`registrarEgresoEnCajaAbierta`;
     030a).
  4. El `INSERT` o el `UPDATE` del pago, y su auditoría.

  Ninguna transacción bloquea la caja y después un pago a un entrenador. «Ahora» se lee después de `bloquearActorVigente` y antes de la caja; esa lectura es el riesgo R1-2 de la ronda 1, que está en la deuda de la 019.

  El orden de las respuestas del registro es: 400 del esquema → 401 (actor vigente) → clave (200 o 409 `CLAVE_YA_USADA`) → `ENTRENADOR_NO_VALIDO`, con su mensaje propio (DT-23; un entrenador inactivo sirve, DR-9) → 400 del periodo o de la fecha frente a hoy → solo desde caja: `SIN_CAJA_ABIERTA` → `CAJA_DE_OTRO_DIA` → `EFECTIVO_INSUFICIENTE` → 201. Un rechazo no escribe ni audita.
- **Idempotencia** (criterio 14; DT-6). La web genera la clave del pago al abrir el diálogo y la reutiliza en los reintentos. Con la misma clave y los mismos datos responde 200 con el pago tal como está; con otros datos, 409 `CLAVE_YA_USADA`. La clave del egreso no es la de la web: es el id del pago, generado en el servidor, así que nunca choca con la de un egreso menor. `pagos_entrenadores_academia_id_movimiento_caja_id_key` impide que un egreso tenga dos pagos. Si dos envíos con la misma clave pasan la comprobación a la vez, la fila del actor los serializa; un choque de la restricción se reconoce después del `ROLLBACK` y se vuelve a decidir con lo confirmado (la regla «El 409 de un choque» de 004): 200 o 409, nunca 500.
- **Anular** (criterio 18; DR-3; DT-20 y DT-25). `POST /api/pagos-entrenadores/{id}/anulacion`, con un motivo de 3 a 200 caracteres, hace `bloquearActorVigente`, toma la fila con `FOR UPDATE` (404 si no existe en la academia o el id no es un UUID) y, si ya está `ANULADO`, responde 200 sin escribir. Si no, `anulado_en` es el mayor entre «ahora» y `registrado_en`, y la auditoría usa esa misma hora. **No toca la caja:** un pago desde caja anulado conserva su egreso, y si el dinero vuelve, el cierre lo muestra como sobrante, explicado en la observación (DR-5 de 006). Ningún movimiento se anula ni se devuelve.
- **Auditoría** (criterios 8 y 18; RN-22). `PAGO_ENTRENADOR_REGISTRADO` y `PAGO_ENTRENADOR_ANULADO`, con entidad `pago_entrenador`. El egreso de un pago desde caja se audita con `CAJA_EGRESO_REGISTRADO`, de la 006. Un 200 de una clave repetida y las lecturas no auditan.
- **Lecturas** (criterios 19 a 21; DT-14, DT-15 y DT-22). Son transacciones de la academia de solo lectura, sin bloqueos. El listado del administrador filtra por periodo: por omisión, de M−11 a M+1 (M es el mes de hoy en Lima); como mucho, 36 meses; sin paginación. Un `entrenadorId` de otra academia da la lista vacía. Un `desde` o un `hasta` anterior a 2000-01 responde 400 `SOLICITUD_INVALIDA`, nunca 500 (R1-1 de la ronda 1). «Mis pagos» trae todos los pagos del entrenador de la sesión (`WHERE entrenador_id = sesión.usuario.id`), sin filtros ni paginación, sin `JOIN` a la caja ni a otros usuarios, y con `miPagoSchema` estricto como segunda barrera: no muestra si el pago salió de la caja, quién lo registró ni el motivo de una anulación (DR-11).
- **Fechas y descripción del egreso** (criterio 10; DT-7). Hoy, M y M+1 se calculan en America/Lima con `hoyEnLima(RELOJ.ahora())`. El periodo va de 2000-01 a M+1. Con `EXTERNO`, la fecha de pago no es futura; con `DESDE_CAJA`, es la fecha de la caja de hoy y no se elige. La descripción del egreso es `Pago a entrenador: {nombres} {apellidos} ({MM}/{AAAA})`; si pasa de 200 unidades UTF-16, se corta el nombre sin partir un par sustituto y se pone `…` antes del periodo (`dominio/descripcion.ts`, función pura). El nombre queda fijo en la caja: si el entrenador cambia de nombre, la caja muestra el de entonces.
- **Web** (criterios 23 a 25). `/panel/pagos-entrenadores` es del administrador («Pagos a entrenadores» en el inicio) y `/panel/mis-pagos`, del entrenador («Mis pagos»), en solo lectura. El formulario muestra el estado de la caja de `GET /api/cajas/actual` como información: la decisión la toma la API. `ListaMovimientos` nombra el concepto sin repetir «Pago a entrenador», y el PDF del cierre lo nombra con `NOMBRE_DE_CONCEPTO`. Los montos se calculan sin coma flotante (criterio 39 de 006).
- **Semilla y E2E** (criterio 26; DT-18). En `delfines`, dos pagos externos `CANCELADO` a Mario Castro Vega (`10000003`), de octubre y noviembre de 2026, y uno `ANULADO` de noviembre («Monto equivocado»), registrados por la administradora de ejemplo (`10000001`). Ninguno sale de la caja, así que el cierre de ejemplo no cambia. Repetir la semilla no duplica nada. La E2E abre la caja, registra un pago desde caja, lo ve en `/panel/caja` y el entrenador lo ve en «Mis pagos».
- **Fuera de alcance.** No calcula sueldos, horas ni montos sugeridos (D-02); no paga por Yape ni por transferencia (RN-31); no edita un pago; no avisa por correo (D-08, D-19); no paga a quien no tiene cuenta de entrenador.
- **Reglas para las historias siguientes** (de `specs/019-pagos-entrenadores/spec.md`):
  - **Egresos de la caja:** un egreso nuevo con su propio concepto sigue el camino de la 019: el valor del enumerado en una migración sola, la restricción `movimientos_caja_egreso_coherente` ampliada, `CONCEPTOS_EGRESO` en el contrato y `registrarEgresoEnCaja` (o `registrarEgresoEnCajaAbierta`) con ese concepto, nunca un `INSERT` propio.
  - **Orden de bloqueos:** `usuarios` (el actor y, si se toca, el entrenador, en una sola sentencia) → … → `pagos_entrenadores` → … → la caja. Ninguna transacción bloquea la caja y después un pago a un entrenador.
  - **Fase 3 (R14):** lee `pagos_entrenadores` con `estado = 'CANCELADO'` por entrenador y periodo; los anulados, aparte.
- **Lo que todavía no trae.** El recibo en PDF del pago (opcional en HU-39, DR-8) y el reporte R14 (Fase 3). La deuda de la 019 está en `specs/backlog.md`, en la nota de la 019.

### Asistencia autorizada en otro horario (020)

Salen de los criterios de `specs/020-asistencia-otro-horario/spec.md` y de las decisiones DT-1 a DT-17 de su `plan.md`. La recepción (la secretaria o el administrador) deja entrar a un alumno a una clase que está en curso y no es la suya, si esa clase tiene un lugar libre ese día. La autorizada es una fila de `asistencias` con `tipo = 'FUERA_HORARIO'`: no hay tabla nueva ni migración (DT-1 y DT-2).

- **Rutas y permisos** (criterios 1 a 3, 20 y 21; DT-4, DT-5 y DT-8). `AutorizacionController` (`backend/src/modulos/asistencia/autorizacion.controller.ts`) lleva dos rutas de academia con `@Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')`, que la matriz 2.1 da al administrador y a la secretaria. El superadmin no tiene ruta aquí (D-29).
  - `POST /api/asistencias/fuera-de-horario` recibe `autorizarAsistenciaSchema`: una unión estricta, por QR (`contenido`) o por `alumnoId`, con `claseId`, `motivo` (de 3 a 200 caracteres) y `claveIdempotencia`. Responde 201 con `resultadoAsistenciaSchema` y `fueraDeHorario`, o 200 con `repetida: true` si la clave ya registró esa autorización. Los 404 son `QR_NO_RECONOCIDO` (por QR) y `NO_ENCONTRADO` (para el alumno y para la clase). Los pasos a a e (`ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA`, `PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE` y `SIN_CLASES_RESTANTES`) llevan `rechazoAsistenciaSchema`, como la tarjeta del escaneo. Los pasos f a i llevan sus propios `detalles` (`EN_SU_HORARIO`, `CLASE_NO_EN_CURSO`, `HORARIO_CERRADO` y `SIN_CUPO`), y la clave usada por otra cosa responde `CLAVE_YA_USADA`.
  - `GET /api/asistencias/fuera-de-horario/clases?alumnoId=` responde `clasesParaAutorizarSchema`: las clases en curso con `cuposLibres` y `nivelDistinto`, la clase normal pendiente de hoy y el nivel del alumno. Es estricta (un parámetro de más da 400), corre en `RepeatableRead`, sin bloqueos, sin escribir ni auditar, con `Cache-Control: no-store`. Es solo una guía: la decisión la toma el `POST`.
  - El método de la asistencia sale de la forma del cuerpo (`QR` o `MANUAL`), y no lo declara el cliente (DT-8). `HEAD` responde 404, porque `/asistencias` está en `PREFIJOS_SIN_HEAD`.
- **Decisión pura** (criterio 4; DT-3). `dominio/autorizacion.ts` tiene `decidirAutorizacion` y `cuposLibres`, sin base de datos ni reloj propio. Decide en este orden: alumno inactivo; asistencia ya registrada hoy; sin matrícula del día (con `PAGO_EN_VERIFICACION` si hay un pago en verificación); sin clases restantes; una sesión propia que contiene «ahora»; clase que no está en curso (`CLASE_INACTIVA`, `OTRO_DIA`, `NO_EMPIEZA` o `YA_TERMINO`); ocurrencia cerrada; y sin cupo. No mira el nivel, los días del plan ni `CLASE_NO_INCLUIDA`.
- **Orden de bloqueos y «ahora»** (criterio 11; DT-3). Una transacción de la academia, en `READ COMMITTED`, con este orden:
  1. `bloquearActorVigente` (su 401 gana a cualquier 404 o 409) y `bloquearCierresCompartido` (017);
  2. el alumno con `FOR SHARE`, por token o por id;
  3. la clave ya usada;
  4. la matrícula del día con `FOR UPDATE`, con el día de un «ahora» provisional, y la clave otra vez: dos envíos con la misma clave esperan aquí;
  5. la hora de C con `bloquearHorasParaCupo(tx, [hora de C])` y después la clase C con `bloquearClase` (`FOR UPDATE`; desde la 038b, en ese orden; antes, `bloquearClasesParaCupo(tx, [C])`);
  6. las faltas del alumno de ese día con `bloquearFaltasDelDia` (`FOR UPDATE`);
  7. «ahora», leído después de todos los bloqueos;
  8. las lecturas, `decidirAutorizacion` y las escrituras.

  Si el día de Lima cambió durante la espera, la matrícula bloqueada no cuenta como la del día. Si la espera cruza el fin de C, la respuesta es `CLASE_NO_EN_CURSO` con `YA_TERMINO`, sin fila. Como en el registro posterior de 009 y en el orden de 018, nadie toma una matrícula después de una clase.
- **Cupo del día** (criterios 6, 12 y 22; RN-11). Hasta la 038b, se registraba solo si `aforo − ocupación de C hoy ≥ 1`, con la ocupación de `contarOcupacionDelDia` leída después de bloquear C. Desde la 038b, se registra solo si el cupo de la hora de C menos la ocupación de esa hora hoy es 1 o más, con `contarOcupacionDeLaHoraElDia` leída después de bloquear la hora (véase «Cupo de una hora»). Un inscrito ausente no libera su lugar (DR-1). La autorizada de hoy ocupa un lugar en todas las operaciones de cupo, y la agenda de 018 no la cuenta (DT-6).
- **Registro, descuento y falta** (criterios 7 a 9 y 14; RN-14, RN-16, RN-30, D-08 y D-11). En la misma transacción se hace un `INSERT` en `asistencias` con `tipo = 'FUERA_HORARIO'`, `clase_id` = C, `matricula_id` = la del día, `metodo` (`QR` o `MANUAL`), `estado_llegada` contra el inicio de C con la tolerancia de la academia (`estadoDeLlegada`, por minuto), `registrado_por` = quien autoriza, `registro_posterior = false` y `motivo` nulo. El motivo va solo a la auditoría (DT-12). Después, `clases_usadas + 1` en la matrícula del día, nunca en las recuperables; y la falta de su clase normal de hoy, si la hay, queda con `asistencia_id` y `cubierta_en` (`cubrirLaFaltaDeSuClase`). No cubre las faltas de recuperaciones de cierre ni de agendadas (D-33).
  - Como es la asistencia del día (DR-2), cuenta para «una por día» como una `NORMAL`: después, el marcado de su clase de ese día, el registro posterior y una segunda autorización responden `ASISTENCIA_YA_REGISTRADA`. Una recuperación del mismo día sí se marca (D-33).
- **Idempotencia y choques** (criterios 10, 13 y 24; CLAUDE.md, «idempotentes»). Con la misma clave, del mismo alumno y de la misma clase, responde 200 con la asistencia guardada: no descuenta, no cubre ni audita otra vez, y `autorizadoPor` es el `registrado_por` de esa fila. Cualquier otro uso de la clave responde 409 `CLAVE_YA_USADA`, sin datos ajenos. `MarcadoService.repetir` trata la clave de una `FUERA_HORARIO` como `CLAVE_YA_USADA`. Un choque de `asistencias_un_dia_key` o de la clave se reconoce por el nombre de la restricción, después del `ROLLBACK`, y se decide de nuevo hasta dos intentos (`INTENTOS_ANTE_UNA_CARRERA`): nunca un 500.
- **Auditoría** (criterio 15; RN-22, 11.4 y R13). Cada 201 escribe en la misma transacción `auditoria.registrarEnAcademia` con `accion: 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA'`, `entidad: 'asistencia'`, `entidadId` = la autorizada, `actorTipo: 'USUARIO'`, `actorId` = quien autoriza, la IP y `datosDespues`: `alumnoId`, `claseId`, `fecha`, `horaLlegada`, `estadoLlegada`, `metodo`, `nivelDistinto`, `motivo` y `faltasCubiertas` (los ids de las faltas cubiertas, o vacío). La repetición, los 4xx y la consulta no auditan. Si la transacción se deshace, no queda nada. El reporte R13 (fase 3) leerá esta acción.
- **Aislamiento y errores** (criterios 16, 17, 20 y 21; D-23, D-29 y RNF-06). Todo corre en la transacción de la academia de la sesión, con RLS forzada. Un QR, un `alumnoId` o un `claseId` de otra academia responden el mismo 404 y no escriben nada. Ningún error repite lo recibido ni lleva el DNI, la ficha médica o el apoderado: `SIN_CUPO` no dice quién ocupa la clase, y `EN_SU_HORARIO` solo muestra la hora de la sesión del propio alumno.
- **Lectura del mes** (criterio 28). `leerDelMes` suma `fueraDeHorario: true` a la fila `FUERA_HORARIO`, sin quién la autorizó ni el motivo, y `faltaCubierta` si cubre una falta, como cualquier asistencia. Sale en la ficha de recepción, en el panel del alumno y del apoderado, y en la vista del entrenador (si la clase y el alumno son suyos), con la etiqueta «Autorizada fuera de horario» de `ListaDeAsistencia`.
- **Web** (criterios 29 a 34; DT-10, DT-11 y DT-13 a DT-16). Vive en `frontend/src/modulos/asistencia/fuera-de-horario/`. El botón «Autorizar» sale debajo de la tarjeta amarilla de `FUERA_DE_HORARIO` solo a quien tiene el permiso. El diálogo pide las clases al abrirse, genera una clave nueva al abrirse y después de cada 4xx (un reintento tras un corte de red usa la misma) y, al terminar, `alRegistrar` pone la respuesta en la zona de resultado de `PaginaAsistencia`, que `ResultadoAsistencia` dibuja como tarjeta verde con `MarcaFueraDeHorario`.
- **Lo que todavía no trae** (sección «Fuera de alcance» de la spec). Autorizar por adelantado (DR-4), registrar después una autorización olvidada (DR-8), mostrar quién autorizó y el motivo en la ficha (DR-10), un límite de autorizaciones (DR-11) y que el entrenador de la clase vea al alumno autorizado (DR-7). La deuda está en `specs/backlog.md`, en la nota de la 020.
- **Reglas para las historias siguientes** (de `specs/020-asistencia-otro-horario/spec.md`):
  - **Cupo:** lo que cuenta el cupo de un día usa `contarOcupacionDeLaHoraElDia` (desde la 038b). Hasta entonces usaba `contarOcupacion`, `contarInscritos` o `contarOcupacionDelDia`. Todas suman las autorizadas. La agenda de 018 no las suma (DT-6).
  - **Clave del marcado:** una clave que registró una `FUERA_HORARIO` no sirve en `/qr`, `/manual` ni `/posterior` (criterio 24).
  - **Bloqueos:** una escritura que mueva el cupo de una hora toma `bloquearHorasParaCupo` (hasta la 038b, `bloquearClasesParaCupo`) después de la matrícula del día, nunca al revés.

## Lo que construye la historia 021a (diseño visual, marco y menú)

La 021a es la base visual de la historia 021 (`specs/021-diseno-visual/`, criterios 1 a 50): tokens, componentes, el marco con el menú por rol y la verificación visual. Solo toca el frontend, el script de capturas y las pruebas E2E: no cambia la API, `packages/contratos/` ni la base. Las pantallas se migran en las entregas 021b a 021e, cada una con los pasos de «Cómo se migra una pantalla».

- **Tokens en `@theme`** (criterios 1 a 3; DT-1). `frontend/src/estilos.css` define los colores de la guía (aqua, aqua profundo, azul noche, pizarra, fondo, superficie y los estados de éxito, atención, error e información), los radios, las sombras neumórficas, los tamaños de texto y las animaciones. Tailwind genera las utilidades desde esos tokens, así que un modo oscuro o un color por academia serían otro juego de valores (DR-3, DR-4). Los componentes usan tokens, no colores sueltos.
- **Superficies y títulos** (criterios 3 y 11; DT-18). Las utilidades `tarjeta`, `seccion`, `relieve` y `hundido` dan la superficie; `destacada` cambia el fondo de las tarjetas y secciones destacadas, y `elevar` sube las tarjetas que se pulsan al pasar el cursor, solo en equipos con cursor. Todas llevan un borde transparente de 1 px, que se ve en el modo de alto contraste de Windows. Los títulos tienen `titulo-pagina`, `titulo-seccion` y `titulo-tarjeta`, y `esqueleto` es el bloque de carga.
- **Fuente local** (criterio 2; DT-2). `@fontsource-variable/plus-jakarta-sans` sirve la fuente desde el mismo dominio, con archivos `woff2` que empaqueta Vite. No hay Google Fonts. La fuente va solo en pantalla (`@media screen`): el ticket impreso conserva la de hoy (DR-8).
- **Íconos** (DT-4). `lucide-react`, con cada ícono importado por su nombre en `componentes/iconos.tsx` (`Icono`, siempre `aria-hidden`). El JavaScript crece solo por los íconos que se usan (criterio 49).
- **Puente de paleta** (criterio 4; DT-8). Fue temporal, de la 021a a la 021e. Los 16 tonos `sky-*` y `slate-*` que usó el código tomaban los colores de la guía, para que las pantallas no migradas no mezclaran dos paletas. La 021e migró las últimas pantallas y lo retiró (véase «Lo que construye la historia 021e»).
- **Componentes propios** (DR-15 de la 021; DT-3 y DT-15). No se adopta shadcn/ui ni otra librería de componentes. `componentes/ui.tsx` sigue siendo el punto de importación: la guía de botones (con `icono`), campos, casillas, `Alerta`, `Aviso`, `Insignia` (con `aqua` y `latido`) y `Modal`, que es una hoja desde abajo en el celular y un cuadro al centro desde 640 px. Lo nuevo va en archivos de `componentes/`: `carga.tsx` (`Esqueleto`, `Cargando`), `progreso.tsx` (`Anillo`, `BarraDeProgreso`), `animacion.tsx` (`MontoAnimado`, `IconoResultado`, `PuntoLatido`, `usePrefiereMenosMovimiento`, `retrasoEscalonado`), `BarraDeAcciones.tsx`, `MarcaAcademia.tsx` y `MarcoPublico.tsx`. `TelefonoAcademia` está en `Telefono.tsx`; `MensajeDePagina` y `RequierePermiso`, en `modulos/sesion/`.
- **Marco y menú** (criterios 19 a 34; DT-6, DT-7, DT-14, DT-17). `modulos/panel/LayoutPanel.tsx` arma el marco de las páginas con sesión: «Saltar al contenido», la cabecera con la marca de la academia y su teléfono, la ficha del usuario, «Cerrar sesión», el menú y `main#contenido`. El menú, `modulos/panel/MenuPrincipal.tsx`, es **un solo menú en el DOM con tres presentaciones**, que elige el CSS de `estilos.css`:
  - celular (menos de 640 px): barra inferior fija;
  - tablet (de 640 a 1023 px): riel de íconos; con menú largo, el botón «Menú» lo despliega con los textos;
  - PC (desde 1024 px): menú lateral con los textos.

  Cada enlace tiene un texto corto visible y su nombre accesible completo (DT-17). Con más de cuatro opciones (`LIMITE_MENU_CORTO`) el menú es largo, como el de Admin y Secretaria: en el celular, la barra muestra las opciones principales y el botón «Menú» abre la hoja con el resto. Con cuatro o menos, el menú es corto, como el de Entrenador y Alumno, y no tiene botón. El menú se cierra al cambiar de página, con Escape (el foco vuelve al botón «Menú») y al tocar fuera. El marco público (`MarcoPublico.tsx`) muestra la marca y el teléfono de la academia, sin menú.
- **Opciones por rol** (`modulos/panel/opciones.ts`). `OPCIONES` tiene, por cada enlace, su permiso y alcance, su ruta, su ícono, su texto y su texto corto, y si va en la barra del celular (`principalEnCelular`, DR-14). `opcionesDelRol(rol)` filtra con la matriz de permisos de siempre (sección 2.1 de los requerimientos), así que el menú no agrega accesos. `PaginaPanel` ya no lista las opciones: dibuja los datos de la cuenta (y, para el alumno, su panel actual). El contenido de cada inicio vuelve en 021b y 021c (DR-13).
- **Ancho de página** (criterio 29; DT-9). `AnchoDePagina` (`modulos/panel/ancho.ts`) vale `normal` por omisión: una columna de `max-w-4xl` centrada, como hoy. Una página migrada llama a `useAnchoDePagina('amplio')` para usar el ancho que deja el menú. En la 021a ninguna página lo usa.
- **Capas** (DT-14). El contenido está en la capa 0; el menú y la barra inferior, en 30; la hoja del menú abierta en el celular, en 40; «Saltar al contenido» y la descripción emergente del riel, en 50; el `Modal`, en 60, así que tapa la barra inferior.
- **Movimiento reducido** (criterio 36; DT-10, DR-7 y DR-12). Una regla global de `estilos.css` con `prefers-reduced-motion: reduce` quita las animaciones y las transiciones. Las animaciones solo definen el estado inicial, así que sin ellas cada elemento queda en su estado final. `MontoAnimado`, el único que anima con JavaScript, usa `usePrefiereMenosMovimiento()` (cuenta como reducido si no hay `matchMedia`) y, con movimiento reducido, muestra el monto final de una vez. Toda animación de una vez dura como mucho 500 ms; los bucles (latido, brillo, barrido) marcan un estado que sigue, y también se apagan con movimiento reducido.
- **Capturas** (criterio 46; DT-11, DR-18). `npm run capturas -w @aquagestion/e2e -- antes` (o `-- despues`) entra con cada rol a una academia sembrada con datos inventados y guarda las pantallas a 360, 768 y 1280 px en `e2e/capturas/salida/<etiqueta>/`, que git ignora. El ticket se captura también en impresión, a 80 mm y en A4. Corre fuera de la integración continua.
- **Verificación E2E** (criterios 2, 36, 38 a 40 y 42 a 45; DT-12). `e2e/pruebas/diseno.spec.ts` recorre `/panel` de Admin, Secretaria, Entrenador y Alumno, y el marco público, a 360, 768 y 1280 px. Comprueba que no hay desplazamiento horizontal; el contraste con `@axe-core/playwright` (la regla `color-contrast`, con movimiento reducido para no medir a mitad de una animación); que los controles miden al menos 44 px; el anillo de foco de 3 px al recorrer con Tab; el cambio de presentación del menú en 639/640 y 1023/1024 px; que las peticiones van solo al mismo origen; y que no hay animaciones en curso con movimiento reducido.
- **Cómo se migra una pantalla (021b a 021e)** (criterio 50). Cada entrega sigue los mismos pasos:
  1. Capturas `antes` de sus pantallas, si cambió algo desde la 021a.
  2. Reemplazar `sky-*`, `slate-*` y los colores sueltos por tokens, utilidades y componentes; los títulos, con `titulo-*`; los montos, con `tabular-nums` (y `MontoAnimado` si la spec lo pide).
  3. No cambiar textos, roles, nombres accesibles, `aria-*`, el orden de los controles ni la estructura de las listas. En PC una lista puede verse como filas de tabla con CSS, y en el celular como tarjetas apiladas.
  4. Cada «Cargando…» pasa a `Cargando` con su texto y su rol. Cada grupo de botones principales pasa a `BarraDeAcciones` si la spec lo pide.
  5. Ejecutar las pruebas del módulo. Si una prueba no protegida falla por la estructura nueva, parar y avisar: la spec de la entrega la nombra.
  6. Capturas `despues`, `diseno.spec.ts` ampliado con sus pantallas y revisión de contraste.
- **Windows.** Las tres dependencias nuevas son JavaScript y archivos `woff2`, sin binarios por sistema operativo. `e2e/capturas/ejecutar.mjs` valida la etiqueta y lanza Playwright con `spawn` (con `shell` en Windows), sin comandos de Unix.
- **Lo que todavía no trae.** Las pantallas no migradas siguieron con sus clases `sky-*` y `slate-*` hasta su entrega, así que la aplicación tuvo un aspecto mixto hasta la 021e (riesgo aceptado en la spec). La marca usó un distintivo genérico hasta la 022a, que trae el logo de la academia (DR-10); el del carnet y el ticket, la 022b. No hay modo oscuro (DR-4). Las deudas de la 021 están en `specs/backlog.md`, en su nota.

## Lo que construye la historia 021b-1 (recepción, caja, pagos, ticket y solicitudes)

La 021b-1 es la primera de las dos entregas de la 021b (`specs/021-diseno-visual/spec-021b.md`, criterios 51 a 71 y 76 a 86 sobre sus pantallas). Migra el inicio de recepción y las pantallas de caja, pagos, ticket y solicitudes a los tokens y componentes de la 021a. Solo toca el frontend, el script de capturas y las pruebas: no cambia ninguna ruta de la API, `packages/contratos/` ni la base, ni las reglas de caja, pagos o aforo.

- **Inicio de recepción** (criterios 51 a 59; DT-19 y DT-21). `frontend/src/modulos/panel/InicioDeRecepcion.tsx` lo dibuja `PaginaPanel` debajo de la sección de la cuenta, si el rol tiene `ABRIR_CERRAR_CAJA`, `VERIFICAR_PAGOS` o `REGISTRAR_INSCRIPCION_Y_COBRO`. Tiene un bloque por permiso, en el ancho amplio:
  - **Caja de hoy** (`ABRIR_CERRAR_CAJA`): `GET /api/cajas/actual`, con `useCajaActual`. Muestra la hora de apertura, los ingresos con una barra por método y «Ver la caja». Si la caja sigue abierta de otro día, lo dice; sin caja de hoy, ofrece «Abrir tu caja» (la de quien entra, desde la 030a).
  - **Comprobantes por verificar** (`VERIFICAR_PAGOS`): `GET /api/pagos/pendientes`, con `usePagosPendientes`. El número y los cinco más antiguos, sin DNI, número de operación ni imagen, y sin botones de aprobar o rechazar; «Ir a la bandeja».
  - **Solicitudes activas** (`REGISTRAR_INSCRIPCION_Y_COBRO`): `GET /api/solicitudes?estado=ACTIVAS`, con `useSolicitudes('ACTIVAS')`. El total y el desglose por cobrar, en verificación y con pago rechazado; «Ir a las solicitudes».

  Son solo esas tres rutas, con los mismos hooks y claves de caché que sus pantallas, y un bloque sin su permiso no pide nada. Cada bloque muestra solo la respuesta pedida al entrar, con `useRecienPedida` (`frontend/src/lib/base-de-llenado.ts`), como `PaginaCaja`: al volver al inicio no aparece lo que quedó en la caché. Si una consulta falla, el bloque dice «No se pudo cargar.» sin `role="alert"` y enlaza a la página, que tiene «Reintentar». Un 401 lleva al ingreso. El inicio solo tiene enlaces: no abre ni cierra la caja y no aprueba ni rechaza (PQ-B1).

- **Sumas en céntimos** (criterio 54; DT-20). `frontend/src/lib/dinero.ts` tiene `sumarMontos(...montos)` y `parteDelTotal(parte, total)`. Trabajan con `bigint` sobre el texto del monto, en céntimos enteros, así que ningún monto pasa por `number`. No tienen tope de cifras enteras: tres ingresos de `9999999999.99` suman `29999999999.97` sin error. Un texto que no es un monto lanza `RangeError`; sin montos, la suma es `0.00`. Las pruebas están en `frontend/src/lib/sumas-en-centimos.test.ts`.

- **Fecha larga** (criterio 52). `formatearFechaLarga` en `frontend/src/lib/fechas.ts` escribe «lunes 7 de diciembre de 2026» a partir de `AAAA-MM-DD`, como texto y sin zona horaria. Una fecha que no existe (`2026-02-31`) lanza `RangeError` en vez de inventar un día. `FechaDeHoy`, en la sección de la cuenta, la usa con `useHoyEnLima`, que cambia sola a medianoche. Las pruebas están en `frontend/src/lib/fecha-larga.test.ts`.

- **Estado de la caja** (criterio 54). `frontend/src/modulos/caja/estado.ts` tiene `esCajaDeOtroDia` y `esCajaCerradaDeOtroDia`, que comparan la caja con el día de hoy en Lima. Las usan `PaginaCaja` y el inicio, así que una caja de ayer que sigue abierta se trata igual en las dos.

- **Barra de acciones en el celular** (criterio 62; DT-27). `BarraDeAcciones` (`frontend/src/componentes/BarraDeAcciones.tsx`) se queda pegada sobre la barra inferior en el celular y vuelve a su lugar desde tablet. En la caja del día y en el ticket va con `max-sm:order-last`: en el DOM sigue antes del resumen, pero en el celular se ve al final. Por eso el orden visual del celular no coincide con el del DOM, un riesgo aceptado en la spec. Cada barra pegada anota su alto en un registro; `<html>` lleva `--alto-barra-acciones` con el mayor, y `estilos.css` lo suma a `scroll-padding-bottom` en el celular, para que el foco con Tab no quede debajo de la barra. La variable se borra solo cuando ya no queda ninguna barra pegada, así que varias barras a la vez no se pisan. Al imprimir no sale (`print:hidden`).

- **Diálogo de cierre con tres colores** (criterio 63; DT-25). `DialogoCierre` muestra la diferencia en vivo en color de éxito si cuadra, de atención si sobra y de error si falta (`COLOR_DEL_RESULTADO`). La palabra («Cuadra», «Sobrante de…», «Faltante de…») dice lo mismo, así que el color no es lo único que lo indica. El monto de un egreso en `ListaMovimientos` usa `text-error`.

- **Pagos y ticket** (criterios 65 a 69; DT-28, DT-29 y DT-31). La bandeja de pagos es una lista de tarjetas en todos los anchos, con «Ver el comprobante», y el visor es un `Modal` amplio. `IconoResultado` pone el check al aprobar y al cobrar en efectivo, y el aspa con sacudida al rechazar. El ticket en pantalla tiene «Imprimir» en la barra de acciones; `TicketImpreso` no cambia, y la impresión sigue igual.

- **Solicitudes** (criterios 70 y 71; DT-26, DT-29 y DT-30). `PaginaSolicitudes` tiene el filtro como control segmentado (`aria-pressed`) y un `article` «Solicitud {código}» por solicitud. Sus diálogos (cobrar en efectivo, ajustar el monto, código de descuento, cancelar y foto) usan los tokens de la 021a. Los componentes compartidos `CampoFoto`, `CapturaCamara`, `LineasDeDescuento` y `CampoCodigoDescuento` ya están migrados también donde los usa la inscripción pública.

- **Textos de las tarjetas** (criterios 66 y 70; DT-26). Para que el texto visible esté dentro del nombre accesible (WCAG 2.5.3, `label-content-name-mismatch`), cambian cinco botones de las tarjetas: «Ver el comprobante» en pagos y, en solicitudes, «Agregar la foto», «Aplicar un código», «Ajustar el monto», «Quitar el código» e «Imprimir el ticket». No cambian los títulos de los diálogos, los botones de confirmar del código («Aplicar código», «Quitar código») ni los enlaces «Imprimir ticket» de los resultados de aprobar y de cobrar.

- **Puente de paleta** (criterio 76; DT-8). Ya no usan `sky-*` ni `slate-*`: el inicio de recepción; la caja del día con sus diálogos; el historial y el detalle de caja; la bandeja de pagos, con el visor y los diálogos de aprobar y rechazar; el ticket en pantalla, salvo `TicketImpreso`; las solicitudes con sus diálogos; y los componentes de foto y descuento que comparten. Siguieron con el puente las pantallas de la 021b-2 (alumnos, mensualidades y clases particulares) y las de las entregas siguientes, hasta que la 021e lo retiró de `estilos.css`.

- **Pruebas** (criterios 79 a 84). Vitest: `InicioDeRecepcion.test.tsx` e `InicioDeRecepcionPermisos.test.tsx` (permisos, peticiones exactas, estados de la caja, sumas, topes, desglose y errores), `BarraDeAcciones.test.tsx`, y las de `sumas-en-centimos.test.ts` y `fecha-larga.test.ts`. E2E: el bloque de la 021b en `e2e/pruebas/diseno.spec.ts` (`axe`, 44 px, foco de 3 px, desborde a 360, 768 y 1280 px, movimiento reducido y la barra de la caja a 360 px). Las pruebas protegidas no se tocan (criterio 83); las tres no protegidas que fijaban la estructura vieja se ajustaron, cada una con un comentario que cita el criterio 83.

- **Lo que todavía no trae.** Aprobar o rechazar desde el inicio (PQ-B1; el inicio enlaza a la bandeja). «Clases de hoy» con su aforo (PQ-B2), «Asistencias hoy» y «reservan el último cupo», que no tienen ruta: van con el dashboard de la Fase 3. El inicio del alumno y del entrenador sigue como en la 021a, y su contenido vuelve en la 021c, igual que la asistencia con QR (DR-16). La parte 2 de la 021b (alumnos, mensualidades y clases particulares) va en la 021b-2; `TicketImpreso` y el retiro del puente, que llegaron con la 021e. El borde del botón de peligro (`ESTILO_BOTON.peligro`) ahora se ve en todas las pantallas que lo usan, también fuera de la 021b: es un desvío aceptado en la revisión (spec-021b, «Riesgos aceptados»).

## Lo que construye la historia 021b-2 (alumnos, mensualidades y clases particulares)

La 021b-2 es la segunda entrega de la 021b (`specs/021-diseno-visual/spec-021b.md`, criterios 72 a 75 y 76 a 86 sobre sus pantallas). Migra el buscador y la ficha de alumnos, las mensualidades y las clases particulares a los tokens y componentes de la 021a, y con ella queda terminada la 021b. Solo toca el frontend, las pruebas E2E y el script de capturas: no cambia ninguna ruta de la API, `packages/contratos/` ni la base, ni las reglas de cobro, asistencia o aforo.

- **Buscador y ficha de alumnos** (criterios 72 y 73; DT-30, DT-32 y DT-33). `PaginaAlumnos` y `BuscadorDeAlumnos` muestran la lista «Alumnos encontrados» como filas en PC y tarjetas en el celular. `BuscadorDeAlumnos` lo usa también la asistencia (`PaginaAsistencia`), que sigue en el puente hasta la 021c. La ficha (`PaginaCarnetAlumno`) tiene el carnet (`VistaCarnet`, `QrDelCarnet` y `BotonDescargarPdf`), las secciones, la asistencia del mes, el progreso, las fotos y las clases recuperables, con sus diálogos. Los componentes que también usa el panel del alumno de la 021c (`SeccionProgreso`, la multimedia y los recuperables) se migran aquí una sola vez. El ancho de estas pantallas es el normal, y la ficha de recepción no lleva el anillo de clases usadas, que es del panel del alumno (DT-32 y DT-33).

- **Mensualidades** (criterio 74; DT-28, DT-29 y DT-32). `PaginaMensualidades` lista los alumnos como filas en PC y tarjetas en el celular, con el ancho amplio. `SeccionMensualidad`, `DialogoRenovar` y `DialogoCambiarHorario` usan los tokens. Una renovación en efectivo confirmada muestra el check (`IconoResultado`) junto a su resultado.

- **Clases particulares** (criterio 75; DT-28, DT-29 y DT-32). `PaginaClasesParticulares` tiene las pestañas como control segmentado, y sus listas de clases y de personas encontradas son tarjetas en todos los anchos. El ancho es amplio. Un cobro confirmado muestra el check junto a su resultado.

- **Texto de las tarjetas** (criterio 75; DT-26). El botón de cada tarjeta de «Por registrar» pasa de «Registrar asistencia» a «Registrar la asistencia», que es el comienzo de su `aria-label`, para que el texto visible esté dentro del nombre accesible (WCAG 2.5.3). El botón de confirmar de `DialogoRegistrarAsistencia` conserva «Registrar asistencia», así que las guías nombran los dos por separado.

- **Foco con teclado** (criterio 86; DT-34). `html { scroll-padding-block: 1rem }` en `frontend/src/estilos.css` deja el anillo de foco de 3 px entero dentro de la ventana al recorrer con Tab; en el celular, la regla de `scroll-padding-bottom` suma 1 rem más, para que el foco no quede debajo de la barra inferior. El `onFocus` del `Modal` (`frontend/src/componentes/ui.tsx`) lleva a la vista el control enfocado con teclado, con 16 px de margen, sin `scrollIntoView`, que jsdom no implementa. Un foco que llega justo después de un clic o un toque en el diálogo no mueve el panel, y un control más alto que el panel se alinea por arriba. Con esto queda corregido el foco cortado en la galería de la ficha (768 y 1280 px) y en el campo «Motivo» de «Cambiar horario» (360 px).

- **Puente de paleta** (criterio 76; DT-8). Las pantallas de la parte 2 ya usan los tokens y quedan fuera del puente `sky-*` y `slate-*`: alumnos y buscador, la ficha con el carnet, el progreso, las fotos y los recuperables, las mensualidades y las clases particulares, con sus diálogos. Lo que seguía en el puente pasó a la 021c (celular del alumno, del entrenador y asistencia), a la 021d (páginas públicas, ingreso y plataforma) y a la 021e (administración y configuración, y el ticket impreso, DT-31), que retiró el puente de `estilos.css`.

- **Pruebas** (criterios 79 a 84). Vitest: `IconoDeRenovacion.test.tsx` (en `frontend/src/modulos/mensualidades/`) e `IconoDeCobroDeClase.test.tsx` (en `frontend/src/modulos/clases-particulares/`) comprueban que el `IconoResultado` aparece con un solo `status` en la renovación en efectivo y en el cobro de clase particular. E2E: el bloque de la 021b de `e2e/pruebas/diseno.spec.ts` suma el buscador con resultados, la ficha, las mensualidades y las clases particulares (`axe`, 44 px, foco de 3 px, desborde a 360, 768 y 1280 px y movimiento reducido). Ninguna prueba existente cambió y las protegidas no se tocaron (criterio 83).

- **Lo que todavía no trae.** Los dos desvíos aceptados en la revisión de la 021b-1 (el borde del botón de peligro y el de la tarjeta de mes terminado en pagos) se resolvieron en la 021e (criterios 163 y 164; `specs/021-diseno-visual/plan-021b.md`, «Tareas que pasan a la 021e»). El panel del alumno, el del entrenador y la asistencia con QR siguieron en el puente hasta la 021c, como en la 021b-1 (DR-16).

## Lo que construye la historia 021c (inicios, asistencia y menú)

La 021c es la entrega de la 021 que cubre el celular del alumno, el inicio del entrenador, «Mi horario» y sus pantallas, y la asistencia (`specs/021-diseno-visual/spec-021c.md`, criterios 87 a 120). Migra esas pantallas a los tokens y componentes de la 021a y suma su contenido a los dos inicios. Solo toca el frontend, las pruebas E2E y el script de capturas: no agrega ni cambia ninguna ruta de la API (el inicio pide las que ya piden sus pantallas, criterio 93), ni `packages/contratos/` ni la base, ni las reglas de cobro, asistencia o aforo.

- **Inicio del alumno** (criterios 87 a 93; DT-40). `PanelDelAlumno` dibuja debajo de la cuenta la tarjeta **Carnet digital** (`TarjetaDelCarnet`), que usa `useMiCarnet`, la misma consulta de «Mi carnet» (`GET /api/mi-carnet`): el QR a 144 px, el plan, el horario, la vigencia y el enlace «Ver el carnet en grande». No muestra el nombre, el DNI ni la foto, que ya están arriba y en «Mis datos». Después siguen las secciones de siempre, con entrada escalonada y tokens. «Mi mensualidad» suma un `Anillo` de clases usadas, que no aparece sin mensualidad actual.
- **Calendario de «Mi asistencia»** (criterio 90; DT-37 a DT-39 y DT-51). `CalendarioDelMes` dibuja el mes en siete columnas, de lunes a domingo. Los días salen de `semanasDelMes` (`panel-alumno/calendario.ts`), que calcula con `Date.UTC` sobre el texto `AAAA-MM`, sin el reloj ni la zona del equipo. Cada registro es un ícono: check en éxito para «Puntual», reloj en atención para «Tarde» y aspa en error para «Falta». Es decorativo (`aria-hidden`): la lista del mes y los totales siguen siendo la versión para lectores. Una asistencia autorizada fuera de horario (de la 020) lleva el ícono de su llegada y un punto ámbar en la esquina, y la leyenda suma «Autorizada fuera de horario» solo si el mes tiene alguna. `ListaDeAsistencia` lo recibe en una propiedad opcional, así que la ficha de recepción y la del entrenador no cambian.
- **Barra de nivel** (criterio 91; DT-47). `SeccionProgreso` acepta `barraDeNivel`, que solo pasa «Mi progreso» del alumno: una barra «Nivel general» con el texto «Básico · 1 de 3» (`posicionDelNivel`, en `evaluaciones/etiquetas.ts`).
- **Accesos con ancla del alumno** (criterio 94; DT-35, DT-36 y DT-54). «Mi asistencia» y «Mi nivel» son opciones de `opciones.ts` con `ancla`, que llevan a `/panel#mi-asistencia` y `/panel#mi-nivel`. Se dibujan como enlace común, sin `aria-current`, porque `NavLink` marcaría el acceso activo en todo `/panel`. Al llegar, `useFocoEnLaSeccion` (`panel-alumno/foco.ts`) pone el foco en el `div` de la sección, con `tabIndex={-1}` y sin que el navegador desplace la página, y `alinearPorArribaEnLaVentana` deja su borde superior bajo el `scroll-padding`: si la sección es más alta que lo visible, se ve su comienzo y no su final.
- **«Menú» a la izquierda en el celular** (criterio 108; DT-50). En el menú largo de Admin y Secretaria, el botón «Menú» queda a la izquierda de «Inicio» en la barra inferior. Es solo CSS (`order` y `grid-column` en `estilos.css`): el DOM no cambia, así que el orden del teclado tampoco (criterio 19). La barra del alumno, con cuatro accesos, queda en Inicio, Carnet, Asistencia y Nivel.
- **Inicio del entrenador** (criterios 95 y 96; DT-41 y DT-42). `InicioDelEntrenador` usa `useMiHorario` (`GET /api/mi-horario`, la misma clave que «Mi horario») y dibuja «Tus clases de hoy»: la fecha de hoy y una tarjeta por clase del día, sin nombres de alumnos ni avisos médicos, con el enlace «Ver el horario completo». Su carga y su error no usan `status` ni `alert`, como el inicio de recepción (`useRecienPedida`), porque `MarcoPanel.test.tsx` lo exige para `/panel`.
- **Asistencia** (criterios 102 a 107; DT-43 a DT-45 y DT-48). `PaginaAsistencia` queda en una columna en los tres anchos. `LectorCamara` pone sobre el visor de `html5-qrcode` una capa de barrido (`aria-hidden`, con `animate-barrido`) que solo se ve con la cámara encendida; la biblioteca no se toca. `ResultadoAsistencia` lleva junto a su título un `IconoResultado`: check en verde (también con «Tarde», que quedó registrada) y aspa con sacudida en rojo y en amarillo. Su `key` sale de un `WeakMap` del objeto de resultado, así que cada respuesta nueva vuelve a animar el ícono sin desmontar la tarjeta. Las fallas, con «Reintentar», no llevan ícono. La lógica de marcado y la de autorizar no cambian.
- **Autorizar fuera de horario** (criterio 120; DT-52). `AutorizacionFueraDeHorario`, `DialogoAutorizar` y `MarcaFueraDeHorario` (de la 020) solo cambian sus clases y envoltorios. Las clases del diálogo son tarjetas seleccionables sobre el `input` de radio nativo, marcadas con `has-[:checked]`. Los textos, roles y pasos no cambian, y `FueraDeHorario.test.tsx` no se toca.
- **Mi carnet, Mi horario y sus pantallas** (criterios 97 a 101; DT-46 y DT-53). `PaginaMiCarnet`; `PaginaMiHorario`, con las pestañas «Hoy» y «Semana» en un control segmentado y las clases desplegables; `PaginaFichaDelEntrenador`, con su asistencia y su progreso; `PaginaEvaluacion`, con `BarraDeAcciones`, y `DialogoRecomendarNivel`; y `PaginaMisPagos`, sin `MontoAnimado`. La vista «Semana» tiene un `h2` «Tu semana» solo para lectores (`sr-only`), antes de los `h3` de cada día, para que `axe` no marque el orden de los encabezados.
- **Foco con teclado en el panel** (criterio 112; DT-55). `LayoutPanel` lleva a la vista entero el control que recibe el foco con Tab si queda en parte fuera de la ventana (por ejemplo, «Observaciones» de la evaluación a 768 y 1280 px). Lo hace con su `onFocus`, que React recibe del `focusin` del DOM. No actúa dentro de un `Modal`, que tiene el suyo, ni tras un clic o un toque. Las funciones están en `frontend/src/lib/foco-a-la-vista.ts`, junto a `desplazamientoParaVerEntero`, que usa el `Modal` (DT-34): el panel y los diálogos aplican la misma regla.
- **Qué pantallas ya no usan el puente** (DT-8 y DT-49). Ya no usan `sky-*` ni `slate-*` los dos inicios, las secciones del alumno, «Mi carnet», la asistencia con las piezas de la 020, «Mi horario» con sus secciones, la ficha, la evaluación y «Recomendar cambio de nivel» del entrenador, y «Mis pagos». Siguieron en el puente, hasta la 021d, las páginas públicas, el ingreso, `/cambiar-clave` y la plataforma. La 021e migró la administración (usuarios, planes, clases, descuentos, configuración, días de cierre, pagos a entrenadores y cambios de nivel, con `PaginaCambiosDeNivel` y `DialogoRechazarCambioDeNivel`, DT-49), el ticket impreso (`TicketImpreso`) y retiró el puente de `estilos.css`.
- **Pruebas** (criterios 116 y 117). Vitest: `InicioDelAlumno.test.tsx`, `AccesosDelAlumno.test.tsx`, `InicioDelEntrenador.test.tsx`, `ResultadoAsistencia.test.tsx`, y las pruebas puras de `calendario.ts` y `etiquetas.ts`. Cinco pruebas no protegidas que fijaban la estructura vieja se ajustaron, cada una con un comentario que cita el criterio 116. E2E: el bloque de la 021c de `e2e/pruebas/diseno.spec.ts`, con su siembra (`e2e/utilidades/sembrar-021c.ts`), comprueba en las pantallas de la entrega `axe`, los 44 px, el foco de 3 px, el desborde a 360, 768 y 1280 px y el movimiento reducido; y además los cuatro accesos del alumno a 360 px y «Menú» a la izquierda de «Inicio» para el Admin. Las capturas `antes-021c` y `despues-021c` (criterio 118) quedan en `e2e/capturas/salida/`, que git ignora.
- **Lo que todavía no trae.** Las pantallas de la 021d y de la 021e siguieron con el puente hasta sus entregas, como se dijo arriba. La cámara no se prueba en la integración continua, así que el barrido se revisa a mano en el celular de Bryan. La guía de uso (`docs/guia-de-uso/`) se revisó al cerrar la 021e, como pide el criterio 119. Las deudas menores de la entrega están en `specs/021-diseno-visual/tasks-021c.md`.

## Lo que construye la historia 021d (páginas públicas, ingreso, inscripción, seguimiento y plataforma)

La 021d migra a los tokens y componentes de la 021a las páginas sin sesión (`/`, la página no encontrada, los dos ingresos, la inscripción y el seguimiento), `/cambiar-clave` y la plataforma (`specs/021-diseno-visual/spec-021d.md`, criterios 121 a 160). Solo toca el frontend, las pruebas E2E y el script de capturas: no cambia `backend/`, `packages/contratos/` ni `frontend/index.html`, y los `api.ts` y `hooks.ts` de esas pantallas quedan como estaban.

- **Distintivo y tarjeta centrada** (criterios 121 y 122; DT-56 y DT-57). `Distintivo` (`componentes/Distintivo.tsx`) es el cuadro aqua con una ola: 44 px en la cabecera y en la marca del panel, que `MarcaAcademia` dibuja con el mismo DOM, y 56 px en las tarjetas centradas. Es decorativo. La historia 022a lo cambia por el logo de la academia cuando la academia tiene uno (véase «Lo que construye la historia 022a»). `TarjetaCentrada` (`componentes/TarjetaCentrada.tsx`) dibuja el único `main` de una página suelta, con una `section` que entra con `animate-entrar` y el distintivo grande arriba. La usan `/`, la página no encontrada y los dos ingresos. El ingreso de la academia no usa `MarcoPublico` (DT-57), así que su nombre va en el `h1`. `/cambiar-clave` tiene su propia `section`, sin el distintivo.
- **Indicador de avance de la inscripción** (criterio 130; DT-58 y DT-59). `IndicadorDeAvance` (`modulos/inscripcion/IndicadorDeAvance.tsx`) muestra «Paso N de M» y una barra que se llena. Desde 640 px, además, lista los pasos con un círculo decorativo cada uno (un check en los hechos, un punto en el actual) unidos por una línea. El texto de cada paso sigue siendo «{n}. {Etiqueta}»; en el celular, el nombre del paso sale en el título de la tarjeta.
- **Barra de botones pegada en el marco público** (criterios 131 y 132; DT-61). En la inscripción, «Atrás» y «Siguiente» (o «Enviar inscripción») van en `BarraDeAcciones`, que en el celular queda pegada al pie de la pantalla. `MarcoPublico` pone `--alto-barra-inferior: 0px`, porque las páginas públicas no tienen la barra inferior del panel y la barra se calcula desde esa variable. Desde 640 px vuelve a su lugar, bajo los campos.
- **Foco a la vista en las páginas públicas** (DT-71). `MarcoPublico` lleva entero a la vista el control que recibe el foco con Tab, igual que `LayoutPanel` (DT-55 de la 021c). Usa `useFocoDeTeclado` y `llevarALaVistaEnLaVentana` de `lib/foco-a-la-vista.ts`, que descuentan el `scroll-padding` de `<html>` (la barra inferior del celular y la barra de acciones pegada). Tras un clic o un toque no actúa, ni dentro de un contenedor fijo o con desplazamiento propio, como el `Modal`.
- **Seguimiento con insignia e ícono** (criterio 141; DT-64). `modulos/seguimiento/presentacion-estado.ts` define, para cada estado, el ícono de la insignia y el color del borde superior de la tarjeta. El texto y el color de la insignia siguen en `ESTADO_EN_PALABRAS` (`lib/estado-solicitud.ts`), que comparten el panel y la bandeja. «Comprobante en revisión» no lleva ícono: su insignia tiene un punto que late.
- **Confirmación de la inscripción.** `ConfirmacionInscripcion` muestra un `IconoResultado` y «Tu código» en una tarjeta destacada.
- **Plataforma** (criterios 145 a 148; DT-66). La cabecera de `PaginaAcademias` lleva el `h1` «Academias» y «Cerrar sesión»; cada academia es una tarjeta con su `Insignia` (Activa, en verde; Suspendida, en ámbar) y entra con una animación escalonada. Los diálogos de la plataforma usan los tokens, y `PlataformaPeticiones.test.tsx` comprueba que las peticiones son las mismas.
- **Qué pantallas usaban el puente** (DT-8). Después de la 021d, el puente (`sky-*` y `slate-*`) lo usaban solo las pantallas de la 021e: la administración (usuarios, planes, clases, descuentos, configuración, días de cierre, pagos a entrenadores y cambios de nivel) y el ticket impreso (`TicketImpreso`, en `modulos/pagos/PaginaTicket.tsx`). Las pantallas de esta entrega ya no lo usaban, y `estilos.css` lo siguió definiendo hasta la 021e.
- **Pruebas** (criterios 152 a 156 y 158; DT-69). Vitest: `Distintivo.test.tsx`, `IndicadorDeAvance.test.tsx`, `ConfirmacionDiseno.test.tsx`, `EstadoSeguimiento.test.tsx` y `PlataformaPeticiones.test.tsx`. E2E: el bloque de la 021d de `e2e/pruebas/diseno.spec.ts`, con su siembra (`e2e/utilidades/sembrar-021d.ts`), comprueba en las pantallas de la entrega `axe`, los 44 px, el desborde a 360, 768 y 1280 px y la inscripción recorrida con Tab a 360 px, sin control enfocado bajo la barra. Las capturas `antes-021d` y `despues-021d` quedan en `e2e/capturas/salida/`, que git ignora.
- **Lo que todavía no trae.** Las pantallas de la 021e (administración, configuración y el ticket impreso) siguieron con el puente hasta la propia 021e, que las migró. La guía de uso (`docs/guia-de-uso/`) se revisó al cerrar la 021e. Las deudas menores de la entrega están en `specs/021-diseno-visual/tasks-021d.md`.

## Lo que construye la historia 021e (administración, configuración y retiro del puente)

La 021e es la última entrega de la 021 (`specs/021-diseno-visual/spec-021e.md`, criterios 161 a 206). Migra a los tokens y componentes de la 021a la administración (usuarios, restablecer contraseña, configuración, planes, clases, códigos de descuento, días de cierre, cambios de nivel y pagos a entrenadores), el ticket en pantalla y las piezas compartidas que faltaban, y retira el puente de paleta. Solo toca el frontend, las pruebas, el script de capturas y la documentación: no cambia ninguna ruta de la API, `packages/contratos/` ni la base, ni los permisos, las validaciones, los mensajes ni los pasos.

- **Selector de archivo** (criterios 161 y 162; DT-72). `SelectorDeArchivo` (`frontend/src/componentes/SelectorDeArchivo.tsx`) dibuja un `input type="file"` nativo transparente encima de un `span` con el aspecto de un botón secundario, un ícono de imagen o de cámara y su texto (PQ-E3: «Elegir imagen», «Elegir fotos» y «Abrir la cámara»). El `span` es `aria-hidden` y no es un botón: el input conserva su `label`, `accept`, `multiple`, `capture`, su referencia y su `onChange`, así que el foco, el toque y `getByLabelText` van al input. `CampoFoto` y `SubirFotos` lo usan en todas sus pantallas, en lugar del control nativo, que mostraba el texto del navegador («Choose file» en un equipo en inglés).
- **Botón de peligro y tarjeta del mes terminado** (criterios 163 y 164; DT-73 y DT-74). `BASE_BOTON` ya no trae borde: cada variante pone el suyo, y `ESTILO_BOTON.peligro` no usa `!`. La tarjeta de un pago de un mes terminado en `PaginaPagos` usa la utilidad `tarjeta-atencion` de `estilos.css`, con un selector doble como `destacada`, así que le gana a `tarjeta` sin `!`.
- **Ticket en pantalla** (criterios 190 y 191; DT-75). `TicketImpreso` usa tokens (`bg-superficie`, `text-noche`, `shadow-tarjeta` y `ring-1 ring-borde-suave`) y no la utilidad `tarjeta`, cuyo borde de 1 px movería la impresión. Su borde punteado es el token `--color-borde-ticket` (`oklch(70.4% 0.04 256.788)`, el mismo gris de siempre). El bloque `@media print` de `estilos.css` no cambió, así que el ticket impreso sale igual (DR-8).
- **Administración y configuración** (criterios 165 a 189; DT-77 a DT-83). Cada pantalla pasa de `sky-*` y `slate-*` a los tokens de su papel, no de su valor (DT-77). Las listas son tarjetas, con cada `li` como tarjeta y su entrada escalonada (DT-78). La página de clases usa el ancho amplio (DT-79): desde tablet, la grilla de siete días; en el celular, un selector de día con el nombre completo de cada uno (DT-81). La configuración va en dos columnas desde 768 px, con «Guardar cambios» en `BarraDeAcciones` (DT-80). El `aria-label` de cada botón de clase suma al final su texto visible (PQ-E1, DT-82). En cierres y cambios de nivel cambia el texto visible de tres enlaces, y su nombre accesible no (PQ-E4, DT-83): «Ver las clases afectadas», «Ver el detalle» y «Ver la ficha».
- **Retiro del puente** (criterio 192; DT-86). Se borraron de `estilos.css` los tonos `sky-*` y `slate-*` del `@theme` y su comentario, al final, cuando ninguna pantalla los usaba.
- **Prueba general sin paleta** (criterios 193 y 194; DT-76). `frontend/src/sin-paleta-por-defecto.test.ts` (entorno `node`) lee los `.ts`, `.tsx` y `.css` de `frontend/src` que no son pruebas, y falla con el archivo, la línea y el texto de cada coincidencia de diez reglas: tonos de la paleta por defecto (también en comentarios y en variables como `--color-sky-50`), blanco y negro sueltos, colores escritos a mano fuera de `estilos.css` (hexadecimales, `rgb`, `hsl` y `oklch`), radios y sombras sueltos, `focus-visible:outline-2` y `animate-pulse`. Tiene una sola excepción, en una lista cerrada y ligada a su regla: `'#ffffff'` en `modulos/multimedia/reducirEnNavegador.ts` (color hexadecimal), el fondo blanco del lienzo donde se achica una foto. La prueba no pasa en vacío: exige leer al menos 100 archivos, entre ellos `estilos.css` y `componentes/ui.tsx`, y que cada regla encuentre una muestra mala escrita en la propia prueba.
- **Pruebas** (criterios 201 a 204). Vitest: `SelectorDeArchivo.test.tsx`, `EstilosSinImportant.test.ts` (sin `!` en `ESTILO_BOTON.peligro` ni en `tarjeta-atencion`), `modulos/clases/GrillaDiseno.test.tsx`, `modulos/cierres/TextosVisibles.test.tsx`, los casos nuevos de `lib/foco-a-la-vista.test.ts` y la prueba general. E2E: el bloque de la 021e de `e2e/pruebas/diseno.spec.ts`, con su siembra (`e2e/utilidades/sembrar-021e.ts`), comprueba `axe`, los 44 px, el foco de 3 px, el desborde a 360, 768 y 1280 px y el movimiento reducido en las pantallas y en sus diálogos; además, la impresión del ticket a 302 y 794 px y el `SelectorDeArchivo` con Tab. «El aforo es menor que los inscritos» (hasta la 038b; desde ella, «El cupo es menor que los inscritos») se abre con un 409 simulado (`page.route`), sin llegar al servidor. Las capturas `antes-021e` y `despues-021e` quedan en `e2e/capturas/salida/`, que git ignora.
- **Lo que todavía no trae.** Las deudas de la 021e están en `specs/021-diseno-visual/spec-021e.md`, en su sección «Deudas», y en la nota de la 021 de `specs/backlog.md`. Con esta entrega la 021 queda construida; se marca terminada al unir su PR.

## Lo que construye la historia 025a (lista de alumnos con filtros)

La 025a (`specs/025-lista-alumnos/`, criterios 1 a 24) reemplaza la búsqueda de «Alumnos y carnets» por la lista de todos los alumnos de la academia: buscar por DNI o nombre, filtrar, ordenar por apellidos, paginar y actuar sobre cada alumno desde su fila. La 025b (la vista por clase y la asistencia de hoy del entrenador) va en su propia entrega. Sin migraciones, tablas, privilegios, dependencias ni variables nuevas.

- **Ruta y permiso** (criterio 1; D-29). `POST /api/alumnos/lista`, con `@Permiso('VER_CARNET')` y `exigirAlcanceDelCarnet(sesion, 'TODO')` antes de leer el cuerpo, en el mismo orden que `POST /api/alumnos/buscar`. Lo usan el administrador y la secretaria; el alumno recibe 403 y el Superadmin, 401. Responde 200 con `Cache-Control: no-store`. `GET`, `PUT`, `PATCH`, `DELETE` y `HEAD` responden 404, como una ruta que no existe. `MATRIZ_PERMISOS` no cambia.
- **Los filtros van en el cuerpo** (criterios 11 a 14; DT-1). `consultaListaAlumnosSchema` es estricto: `texto`, `estado`, `nivel`, `mensualidad`, `conFoto` y `pagina` (de 1 a 10 000). Cualquier otra clave, como `academiaId` o `dni`, responde 400 sin leer nada. El texto buscado viaja en el cuerpo de un `POST` y nunca en la dirección, por la regla de arriba. La pantalla sí pone en la dirección los filtros y la página (`?estado=…&nivel=…&mensualidad=…&foto=…&pagina=…`), para que el enlace de vuelta desde la ficha conserve la vista.
- **Una sola lectura, sin rastro** (criterio 5; RNF-05). `ListaDeAlumnosService` lee en una transacción de la academia de la sesión (`conAcademia`) en `REPEATABLE READ`, con la seguridad por fila (RLS), sin `FOR UPDATE` ni bloqueos consultivos. No escribe, no audita y no registra el texto buscado, ni en el registro de la aplicación ni en la base.
- **El DNI se compara en la base** (criterio 11; DT-5). Con exactamente 8 dígitos, `coincide_dni` se calcula en SQL (`dni = $1`), y la aplicación nunca lee el DNI de las filas. Por eso la respuesta no lo lleva, tampoco cuando se busca por él, y un DNI que no es de la academia responde igual que uno que no existe.
- **El resto, en memoria** (criterios 6 a 9; DT-3). `alumnos/dominio/lista.ts` es puro y tiene pruebas unitarias: la coincidencia por nombre (cada palabra, hasta 5, sin tildes ni mayúsculas, con el texto y el nombre en NFC), los filtros, el orden por apellidos y nombres con `Intl.Collator('es')` (y por `id` si empatan) y la página. La lectura trae a todos los alumnos de la academia con sus matrículas de M−1, M y M+1. Para unos miles de alumnos son milisegundos; si la academia crece mucho, se pasa a SQL sin cambiar el contrato (riesgo aceptado en la spec).
- **Estado de la mensualidad y clientes** (criterios 6 y 9; HU-11 y 4.5). `mensualidad` usa `elegirMensualidades` con la misma lectura que `GET /api/mensualidades` (`leerMensualidadesParaEstado`), para el mes en curso y con los `diasPorVencer` de la academia. Un `CLIENTE` nunca sale en la lista general, ni en `total`, aunque se busque por su DNI o su nombre exacto (con `claseId`, la 025b sí lo muestra: ver abajo).
- **La respuesta** (criterio 4; `listaAlumnosSchema`, estricto). `mes`, `pagina`, `porPagina` (50), `total`, `clase` (`null` en la 025a) y `alumnos`, cada uno con `id`, `nombres`, `apellidos`, `nivel`, `estado`, `mensualidad`, `tieneFoto` y `pagoPendiente` (siempre `false` en la 025a). Ningún DNI, fecha de nacimiento, teléfono, correo, dirección, colegio, ficha médica, apoderado, consentimiento ni motivo de ajuste. El nombre sí, también el de los menores (RN-20, RN-21, D-35).
- **La pantalla** (`frontend/src/modulos/alumnos/`): `PaginaAlumnos.tsx` (búsqueda, filtros, página y avisos), `FiltrosDeLaLista.tsx`, `FilaDeAlumno.tsx` (nombre, nivel, insignias, sin DNI) y `AccionesDeLaFila.tsx` con `DialogosDeLaFila.tsx`: el menú «Acciones» con sus cinco diálogos y los enlaces a las secciones de `/panel/alumnos/{id}`, según el rol. El menú es `componentes/MenuDeAcciones.tsx`, con teclado. Las secciones de la ficha tienen un `id` (`ficha`, `progreso`, `mensualidad`…) a donde llevan los enlaces. Esconder una opción es solo comodidad: cada acción la decide su ruta de la API.
- **Lo que todavía no trae.** La vista por clase, «Ver alumnos (N)» y la asistencia de hoy del entrenador (025b), que cambian la DR-7 de la 012 por P16. Exportar a Excel (P11, Fase 3). Desactivar alumnos (P14). Las deudas están en `specs/backlog.md`, en la nota de la 025.

## Lo que construye la historia 025b (alumnos de una clase y asistencia de hoy del entrenador)

La 025b (`specs/025-lista-alumnos/`, criterios 25 a 40) suma a la lista la vista por clase (quién tiene el cupo de una clase en el mes en curso o en el siguiente) y, para el entrenador, la asistencia de hoy de sus clases en «Mi horario». Sin migraciones, tablas, privilegios, dependencias ni variables nuevas. P16 (Bryan, 10/12/2026) cambia la DR-7 de la 012.

- **La vista por clase en `POST /api/alumnos/lista`** (criterios 25 a 28; P16, D-23). El cuerpo acepta `claseId` (UUID) y `mes` (`EN_CURSO` por omisión, o `SIGUIENTE`; solo con `claseId`). `consultaListaAlumnosSchema` sigue estricto: `mes` sin `claseId` responde 400 con el campo `mes`, y un `claseId` que no es UUID, 400 con el campo `claseId`. El permiso y el alcance no cambian (`VER_CARNET` con `TODO`; el alumno recibe 403 antes de leer el cuerpo). Un `claseId` de otra academia y uno que no existe responden igual: 200 con `clase: null`, `alumnos: []` y `total: 0`. Una clase inactiva de la academia responde con su `clase` (`activo: false`) y sus matrículas, si las hay.
- **Quién sale: las personas con una matrícula que ocupa cupo** (criterio 25; DT-7). `ListaDeAlumnosService` toma las personas con `leerMatriculasQueOcupan` para la clase y el mes: una fila por (clase, persona). `pagoPendiente` es `true` si la matrícula está `RESERVADA` (pago en verificación o reserva sin vencer). Salen también el `CLIENTE` de una inscripción nueva (`estado: 'CLIENTE'` y `mensualidad: null`, P-1) y el `INACTIVO` con matrícula. No salen las matrículas `CANCELADA` o `FINALIZADA`, las `RESERVADA` con la reserva vencida, las de otro mes, las recuperaciones agendadas (018b), las asistencias autorizadas en otro horario (020) ni la prioridad de renovación (D-06).
- **El conteo y la lista comparten el fragmento SQL** (criterio 25; DT-7). En `matriculas/ocupacion.ts`, la función interna `matriculasQueOcupan` lleva el `FROM` y el `WHERE` de «las matrículas que ocupan cupo» (`VIGENTE`, o `RESERVADA` sin `reserva_vence_en` o con una posterior a «ahora»). La usan `contarMatriculasQueOcupan` (el número por clase que cuenta el cupo) y `leerMatriculasQueOcupan` (las personas, con `reservada`). Como es un solo fragmento, el `total` de una clase y las personas que muestra la lista no pueden diferir.
- **Estado, filtros y página como en la lista general** (criterios 27 y 30). La vista usa `elegirMensualidades` con la misma lectura de estados, el mismo orden, los mismos filtros (`texto`, `estado`, `nivel`, `conFoto` y `mensualidad`; un `CLIENTE` solo pasa si no hay filtro de `estado` ni de `mensualidad`) y la misma página. La lectura de estados trae las mensualidades de toda la academia, no solo las de la clase: mejora de rendimiento pendiente, en la deuda de la 025b de `specs/backlog.md`.
- **Las clases para filtrar y contar: `GET /api/alumnos/clases`** (criterio 29; DT-8). `ClasesDeLaListaService`, con `@Get('clases')` en `alumnos.controller.ts`, con `VER_CARNET` y alcance `TODO`, y `Cache-Control: no-store`; los parámetros de la dirección se ignoran. Responde `clasesDeLaListaSchema`: `mes` (M) y las clases **activas** de la academia, ordenadas por día, hora de inicio, nivel e id, cada una con `total` (las personas que ocupan cupo en M) y `pagoPendiente`. No trae entrenador, aforo ni nombres; desde la 038b, `id` es `null` en un grupo «Sin entrenador asignado» (el mismo grupo que filtra con `horario` en `POST /api/alumnos/lista`). Lee en `REPEATABLE READ`, sin bloqueos, con `leerMatriculasQueOcupan`: el `total` de una clase coincide con el de la vista leído en el mismo instante. El entrenador y el alumno reciben 403.
- **La asistencia de hoy del entrenador: `GET /api/mi-horario/asistencia-de-hoy`** (criterios 32 a 36; P16, DT-9 y DT-10). `AsistenciaDeHoyService` (`panel-entrenador/asistencia-de-hoy.service.ts`), con `@Permiso('VER_REPORTES_ASISTENCIA')` y `exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA')`, que exige el alcance `SUS_CLASES`: el entrenador recibe 200; el administrador y la secretaria (`TODO`) y el alumno (`PROPIO`), 403 `SIN_PERMISO`. El entrenador sale solo de la sesión: `?entrenadorId=`, `?claseId=`, `?fecha=` y las cabeceras de id no cambian nada. Lee en una transacción de la academia, en `REPEATABLE READ`, solo lectura, sin bloqueos y sin auditoría. Las clases son las del entrenador cuyo día de la semana es el de hoy en Lima, y sus alumnos son los de `leerAlumnosDelEntrenador` para M, la misma lectura de `GET /api/mi-horario`. Para cada alumno: la asistencia `NORMAL` de esa clase y de hoy (`PUNTUAL` o `TARDE`, con su hora de llegada en Lima); si no hay, la falta sin cubrir de `inasistencias` (`asistencia_id IS NULL`); si tampoco, `SIN_REGISTRO`. La respuesta es `asistenciaDeHoySchema` (estricto), sin nombres, DNI, método, motivo ni quién registró. `GET /api/mi-horario` y `miHorarioSchema` no cambian (criterio 37).
- **El cambio de la DR-7 de la 012** (criterio 40; P16). La DR-7 de la 012 decía que la lista de la clase no mostraba quién marcó asistencia hoy. P16 lo cambia: el entrenador ve la asistencia de hoy de sus clases, por la ruta nueva. La nota está en `specs/012-panel-entrenador/spec.md`, bajo la DR-7.
- **La web** (criterios 30, 31 y 38). En `frontend/src/modulos/alumnos/`: `FiltrosDeLaLista.tsx` (el selector «Clase»), `PaginaAlumnos.tsx` (la cabecera de la clase, con «Mes en curso» y «Mes siguiente», y los textos «Esta clase no tiene alumnos en este mes.» y «No encontramos esa clase.») y `FilaDeAlumno.tsx` (la insignia «Pago pendiente» y la fila de un cliente, con «Inscripción nueva» y «Ver en Solicitudes», sin enlace ni menú). En `frontend/src/modulos/clases/`, `GrillaSemanal.tsx` pone «Ver alumnos (N)» fuera del botón de editar, con los datos que le pasa `PaginaClases.tsx` (`useClasesDeLaLista`). En `frontend/src/modulos/panel-entrenador/`, `PaginaMiHorario.tsx` muestra «Asistencia de hoy» con «Actualizar» solo si hay clases hoy; `ListaDeLaClase.tsx` pone la marca junto al nivel; `hooks.ts` (`useAsistenciaDeHoy`) la pide al entrar y al volver a la pestaña, y `etiquetas.ts` tiene los textos.
- **Ronda 1 y deuda.** La ronda 1 del ataque no tuvo fallas críticas ni altas. Quedan dos fallas bajas en la asistencia de hoy (R1-1, con una pregunta abierta a Bryan, y R1-2) y los menores del revisor. Están en `specs/025-lista-alumnos/rondas.md` y en la nota de la 025 de `specs/backlog.md`.
- **Lo que todavía no trae.** Exportar a Excel (P11, Fase 3) y desactivar alumnos (P14).

## Correo (028): desactivado hasta tener proveedor

La 028 (`specs/028-correo-desactivado/`, D-37) deja el correo apagado por defecto. No cambia qué se envía ni cuándo: inscripción, pagos, verificación y cobros siguen armando los mismos mensajes después de confirmar, y solo cambia qué enviador recibe el token `ENVIADOR_CORREO`. Sin migraciones ni dependencias nuevas.

- **El interruptor** (criterios 1 a 3; DT-2 a DT-4). `validarEntorno` (`backend/src/infraestructura/entorno/entorno.ts`) lee `CORREO_PROVEEDOR`, recortada, y la deja en el campo `CORREO_PROVEEDOR` del `Entorno`, con los valores de `VALORES_DE_CORREO_PROVEEDOR`: `ninguno` o `simulado`. Ausente o en blanco vale `ninguno`, salvo con `NODE_ENV=test`, donde vale `simulado`. `simulado` con `NODE_ENV=production` impide arrancar. Cualquier otro valor también, con un `ErrorEntorno` que nombra la variable y no repite el valor. Sigue las reglas de `TAREAS_PROGRAMADAS` (009b).
- **Quién envía** (criterios 4 a 6; DT-1, DT-7, DT-8). `CorreoModule.registrar(entorno)` (`infraestructura/correo/correo.module.ts`) registra `ENVIADOR_CORREO` con `EnviadorCorreoDesactivado` (`enviador-correo-desactivado.ts`) o con `EnviadorCorreoSimulado`, según el valor. El desactivado no lee ninguna propiedad del mensaje, no escribe en el registro técnico, no guarda nada, no abre conexiones y devuelve una promesa ya resuelta. El simulado no cambia. `overrideProvider(ENVIADOR_CORREO)` reemplaza el enviador en cualquier modo, así que las pruebas que miran los mensajes siguen igual.
- **Lo que la web necesita saber** (criterios 9 y 10; DT-5, DT-9). `GET /api/salud/correo` (`EstadoCorreoController`, `backend/src/modulos/salud/correo.controller.ts`) es pública: sin sesión, sin academia y sin base de datos. Responde 200 con `{ "activo": true }` o `{ "activo": false }`, según el esquema `estadoCorreoSchema` (`packages/contratos/src/correo.ts`, estricto), y `Cache-Control: no-store`. `activo` es `correoActivo(entorno)` (`infraestructura/correo/estado.ts`): verdadero si el proveedor no es `ninguno`, así que el simulado cuenta como activo. Nunca dice el nombre del proveedor ni otra variable.
- **La web** (criterios 11 a 13; DT-6). `useCorreoActivo()` (`frontend/src/lib/correo.ts`) pide esa ruta una vez por carga y devuelve `true` solo con una respuesta 200 válida y `activo: true`. Mientras carga, ante un error o un cuerpo inválido, devuelve `false`: ante la duda, no se promete un correo. Lo usan `PasoDatos.tsx` (la ayuda del campo «Correo (opcional)») y `DialogoRechazarPago.tsx` (el texto explicativo del rechazo). Un error de esta consulta no cierra la sesión ni muestra alertas.
- **Pruebas.** Ninguna prueba protegida cambia (criterio 17). La E2E de Playwright corre la API con `CORREO_PROVEEDOR=ninguno` fijo (DT-10), así que las pantallas se ven como en producción.
- **Lo que todavía no trae.** El adaptador del proveedor real (SMTP u otro), sus credenciales, su remitente y el texto de las plantillas: llegan con la historia que elija el proveedor (P2, con el hosting, D-21). Reenviar los correos que no salieron, una cola de envíos o un registro de entregas.

## Proxies de confianza y límites de peticiones (027)

La 027 (`specs/027-limite-peticiones-proxy/`, criterios 1 a 32; P-1 a P-8, aprobadas por Bryan el 13/12/2026) hace que la API
conozca la IP real del cliente solo a través de los proxies que el servidor declara de confianza, y separa en el ingreso el
límite de peticiones del límite de fallos. Sin migraciones ni dependencias nuevas. La guía para el servidor está en
[`guia-despliegue-proxy.md`](guia-despliegue-proxy.md).

- **La configuración** (criterios 1, 2, 26 y 32; DT-3, DT-11 y DT-14). `validarEntorno` lee `PROXIES_DE_CONFIANZA` con
  `leerProxiesDeConfianza` (`infraestructura/entorno/proxies-de-confianza.ts`). Vacía, que es el valor por defecto, no hay
  proxies: la IP del cliente es la de la conexión. Si no, es una lista separada por comas de IPs exactas, rangos CIDR (IPv4 de
  /8 a /32, IPv6 de /16 a /128) o los nombres `loopback`, `linklocal` y `uniquelocal`. Una IPv6 con una IPv4 escrita con
  puntos solo se acepta como `::ffff:a.b.c.d`. Nunca `true`, `*`, un número de saltos ni un rango más amplio que esos
  mínimos: la API no arranca, con un `ErrorEntorno` que nombra la variable y no repite el valor.
- **Cómo se aplica** (criterios 3 y 10; `crear-app.ts`). `configurarApp` pone `app.set('trust proxy', lista)` antes de instalar
  los límites (con la lista vacía, `false`). Su firma no cambió, y las utilidades de prueba que fijan `loopback` después
  siguen funcionando.
- **De dónde sale la IP** (criterios 4 a 9; DT-1 y DT-2). Solo `X-Forwarded-For`, de derecha a izquierda: la IP del cliente es
  la primera dirección que no es de confianza. `X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP` y `Forwarded` se ignoran
  siempre. Quien llega directo a la API, sin un proxy de la lista, no elige su IP; un proxy de confianza sin cabecera deja la
  IP del socket. Ningún módulo lee `X-Forwarded-For` por su cuenta: `req.ip` es la única fuente de la auditoría, los
  consentimientos, `ip_origen` y el límite de reservas por conexión.
- **La clave de conexión** (criterios 7, 8 y 16; `comun/http/conexion.ts` y `comun/http/ip-del-cliente.ts`). Una IPv4, también
  escrita como IPv6 mapeada, cuenta por su dirección. Cualquier otra IPv6 cuenta por su bloque /64 (P-5; cierra la pregunta
  R6 de la 005). Si la dirección no es una IP, la clave es la compartida `sin-ip-valida` (DT-8) y la API avisa, como mucho
  una vez por minuto y sin el valor recibido (criterio 23).
- **Límites del ingreso** (`POST /api/a/{nombreCorto}/sesion`; criterios 11 a 18 y 31; `modulos/academias/limitador-de-ingreso.ts`,
  con los valores en `limite-inicio-sesion.ts`). Cuentan por conexión y sumando todas las academias:
  - **60 peticiones por minuto.** De la 61.ª en adelante, 429 `DEMASIADAS_SOLICITUDES`, antes de leer el cuerpo y de buscar
    la academia.
  - **10 fallos por minuto.** Un fallo es un ingreso que pasó los límites y no terminó en 200 (DT-5). Con la conexión
    bloqueada, responde 429 también la clave correcta. Los ingresos con éxito no cuentan. Los intentos se cuentan al llegar,
    así que con 30 peticiones simultáneas, como mucho 10 llegan a verificar la clave (criterio 13).
  - **Un rechazo no cuenta en el otro límite** ni alarga el bloqueo (criterio 31). Después de un 429 del ingreso, la conexión
    responde 429 directo durante 1 s, sin tocar el almacén (DT-13). Por eso el fin de un bloqueo puede llegar hasta 1 s tarde.
  - **Lo que no cambia.** El bloqueo de la cuenta (5 intentos y 15 minutos por defecto, en `intentos_fallidos` y
    `bloqueado_hasta`) sigue en la base y vale para todas las conexiones. Los límites no leen el DNI ni la academia (criterio
    17), y una cookie no los apaga (criterio 18).
- **Plataforma y rutas públicas** (criterios 19 y 20). `POST /api/plataforma/sesion` sigue en 10 peticiones por minuto, con la
  clave de conexión, sin límite de fallos aparte y con contadores propios. Las reglas de `LIMITES_PUBLICOS` no cambian sus
  valores ni la excepción de la recepción (007), y cuentan con la misma clave.
- **Contadores en memoria** (criterio 25; PO-6 de 002; P-2). Los límites usan solo `ThrottlerStorage.increment`, en la memoria de
  cada instancia. Un reinicio los pone a cero. Con un solo VPS, que es lo que propone la 026b, no hay efecto; con varias
  instancias, cada una cuenta por su lado. Un almacén que nunca bloquea (el de las pruebas) apaga también los dos límites del
  ingreso. El registro local de fallos y los avisos se barren de forma perezosa, como mucho una vez por minuto, al llegar una
  petición; no hay temporizadores.
- **Registro** (criterios 22 a 24; P-7). Una línea `warn` de pino por bloqueo, la primera petición rechazada de ese bloqueo y no
  cada 429, con `evento: 'limite_de_peticiones'`, la regla (`ingreso`, `ingreso-fallos`, `plataforma` o el nombre de la regla
  pública), la clave de conexión (la IP o su bloque /64) y la ventana en segundos. No lleva el DNI, el usuario, la clave, el
  cuerpo, el token de seguimiento, las cookies, el nombre corto ni el texto de `X-Forwarded-For`. No va a la auditoría (DR-9
  de 002). Al arrancar, una línea `info` con cuántos proxies hay, sin la lista; con `NODE_ENV=production` y la lista vacía, un
  `warn` que pide configurar `PROXIES_DE_CONFIANZA`.
- **Fuera de alcance.** Contadores compartidos entre instancias (P-2); un límite por bloques IPv6 mayores que /64 (R7 de 005;
  P-6); `Retry-After` (DT-12) y los valores de los límites en `.env` (DT-6). Las deudas de la historia están en
  [`specs/backlog.md`](../specs/backlog.md), en la nota de la 027.

## Lo que construye la historia 022a (logo de la academia)

La 022a (`specs/022-logo-academia/`, criterios 1 a 30 y 34 a 36) deja que el administrador de cada academia suba su logo desde Configuración y lo vea en la cabecera del panel, en las páginas públicas de su academia (inscripción, consulta y seguimiento) y en su página de ingreso. Sin logo, todo sigue como con el distintivo genérico de la 021. Cambia la base (una tabla nueva y sus privilegios), el backend, los contratos y la web. No cambian las respuestas de `GET /api/a/{nombreCorto}`, `GET /api/mi-academia` ni de `GET` y `PATCH /api/configuracion` (criterio 3), ni `MATRIZ_PERMISOS`. La 022b, el logo en el carnet y en el ticket, va en su propia entrega (véase «Lo que construye la historia 022b»).

- **Tabla `logos_academia`** (criterios 1 y 2; DT-1; migración `20261216120000_logos_academia`). Una fila por academia, con `academia_id` como llave primaria. `clave`, `version` (UUID), `ancho`, `alto`, `bytes`, `actualizado_en` y `actualizado_por` describen el logo vigente; una fila con la clave nula es una academia sin logo. Tiene RLS activada y forzada, con las políticas `SELECT`, `INSERT` y `UPDATE` de la forma de la 001, y `aquagestion_app` solo recibe `SELECT`, `INSERT` y `UPDATE`, sin `DELETE`; `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` lo reflejan. Los `CHECK` valen también para el dueño de las tablas: las cinco columnas del logo están todas nulas o ninguna; la clave es exactamente `academias/{academia}/logo/logo-{version}.png`, así que una fila no puede apuntar al archivo de otra academia ni a una foto o un comprobante; y `ancho` y `alto` van de 1 a 512.
- **Las tres rutas de Configuración** (criterios 4 a 13; DT-13; `backend/src/modulos/configuracion/logo.controller.ts` y `logo.service.ts`). Las tres piden `CONFIGURAR_ACADEMIA`, así que solo las usa el administrador, y la academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta, las cabeceras ni el cuerpo.
  - `GET /api/configuracion/logo` responde `{ logo: null }` o `{ logo: { ancho, alto, actualizadoEn } }`, con `Cache-Control: no-store`.
  - `PUT /api/configuracion/logo` recibe la imagen como cuerpo (JPEG o PNG, hasta 5 MB) y responde 200 con el logo guardado, 400 `IMAGEN_NO_VALIDA` o 413 `CARGA_EXCESIVA`. El lector binario de `comun/http/cuerpo-imagen.ts` (`esSubidaDeLogo`) comprueba el permiso, el tipo y el tamaño antes de leer el cuerpo: es el mismo lector y los mismos límites que la foto (DT-5).
  - `DELETE /api/configuracion/logo` responde 204 sin cuerpo. Es idempotente: sin logo, no escribe ni audita. Un cuerpo que venga se ignora, salvo que no sea JSON: entonces responde 400 o 413 (deuda R1-3).
  - `PUT` guarda primero el PNG recodificado en el almacén, con una clave nueva. Después, una transacción de la academia toma el actor vigente y la fila (`INSERT … ON CONFLICT DO NOTHING` y `SELECT … FOR UPDATE`, para que dos primeras subidas no choquen), guarda la referencia nueva y audita `LOGO_ACADEMIA_ACTUALIZADO`; el `DELETE` audita `LOGO_ACADEMIA_QUITADO`. Solo después de confirmar borra el archivo anterior (DT-6). Si el actor ya no es vigente, se borra el archivo nuevo; si falla la base, no se borra ninguno y responde 500. Un borrado que falla deja un `warn` sin la clave. Puede quedar un archivo sin referencia (riesgo aceptado): la dirección pública solo sirve el de la fila.
- **Recodificación** (criterios 6 y 7; DT-3 a DT-5; `recodificarLogo` en `backend/src/comun/http/recodificar-imagen.ts`). La validación es la de la foto (`recodificarImagen`): la firma del tipo declarado, `sharp` debe decodificar la imagen (también reconoce una cortada), los lados van de 100 a 8000 píxeles y la imagen tiene 40 megapíxeles como mucho. Quedan fuera SVG (DT-4), GIF, WebP, AVIF, HEIC, BMP, ICO, TIFF y PDF. Lo guardado es un PNG nuevo de como mucho 512 píxeles de lado mayor (sin agrandar), con la orientación aplicada, en sRGB de 8 bits, con la transparencia conservada y sin metadatos: ni EXIF ni GPS, ni XMP, ni perfil ICC, ni texto del PNG. De una imagen animada queda el primer cuadro, y los bytes que vengan después del final de la imagen no llegan al archivo. Los límites están en `packages/contratos/src/logo.ts`, que usan la API y la web.
- **Dirección pública** (criterios 14 a 20; DT-2, DT-10, DT-11 y DT-14; `backend/src/modulos/academias/logo-publico.controller.ts` y `logo-publico.service.ts`). `GET` y `HEAD /api/a/{nombreCorto}/logo` no piden sesión y resuelven la academia con `ResolverAcademiaPipe`, como las demás rutas públicas: una academia inexistente responde 404 y una suspendida, 403, también con `If-None-Match`. El archivo sale solo de la fila de esa academia: la ruta no recibe clave, nombre ni versión del cliente, y la consulta se ignora. Sin logo, o si el almacén no puede leer el archivo, responde 404 `NO_ENCONTRADO` y deja un `warn` sin la clave (DT-11). La respuesta es `image/png` con `X-Content-Type-Options: nosniff`, `Content-Disposition: inline; filename="logo.png"` y `Cache-Control: no-cache`, y lleva una `ETag` fuerte con la versión (DT-14). Con un `If-None-Match` igual, responde 304 sin leer el archivo. Así un cambio o una suspensión se ven en la siguiente carga, sin esperar a que caduque nada (DT-2). La lectura de la fila es una transacción corta, sin bloqueos, y el archivo se lee después de cerrarla. La ruta no escribe, no audita y no deja una línea por petición en el registro técnico (`esPeticionDelLogo` en `infraestructura/registro/opciones-registro.ts`).
  - **Límite.** La regla `logo` de `LIMITES_PUBLICOS` (`modulos/academias/limite-inicio-sesion.ts`) permite 120 `GET` por minuto por conexión, con su propio contador; `HEAD` cuenta en el mismo. Cuenta antes de buscar la academia, también los 304 y los rechazos, y pasado el límite responde 429 `DEMASIADAS_SOLICITUDES` (DT-10). Hasta que se corrija la deuda R1-1, una cookie de recepción (`ADMIN` o `SECRETARIA`) se salta este límite.
- **Dónde se ve y cómo se cambia en la web** (criterios 21 a 29; DT-8, DT-9 y DT-12; `frontend/src/lib/logo.ts`, `componentes/Distintivo.tsx` con `CuadroDeLogo`, `componentes/MarcaAcademia.tsx`, `modulos/configuracion/SeccionLogo.tsx` y `DialogoQuitarLogo.tsx`). `Distintivo` acepta el nombre corto. Con él, precarga la imagen con un `Image` fuera del DOM y solo cuando carga pone en su lugar `CuadroDeLogo`: un cuadro del mismo tamaño que el distintivo (44 px, o 56 px en las tarjetas centradas), con fondo blanco y el logo entero dentro (`object-contain`). Si responde 404, 403 o 429, o falla, el DOM queda como el de la 021. No usa `fetch`, así que las pruebas que cuentan peticiones no cambian (criterio 27). `MarcaAcademia` conserva el nombre de la academia junto al logo. Lo muestran la cabecera del panel (`LayoutPanel`, todos los roles), la cabecera de `MarcoPublico` con datos (inscripción, consulta y seguimiento) y la tarjeta de `/a/{nombreCorto}/ingresar` (`PaginaIngresarAcademia`). No lo muestran `/`, la plataforma del Superadmin (`PaginaAcademias`, D-29) ni los estados de carga, error, academia inexistente o suspendida.
  - `SeccionLogo` va debajo del formulario de Configuración, fuera de él: «Elegir imagen» da paso a la vista previa, con «Guardar logo» y «Cancelar»; «Quitar logo» pide confirmación en `DialogoQuitarLogo`. Tras guardar o quitar, la pestaña usa una versión en memoria (`lib/logo.ts`) como `?v=` en las peticiones del logo, para que el navegador no reutilice la imagen anterior (DT-12). Las demás sesiones lo ven en su siguiente carga de página.
- **Pruebas** (criterios 30 y 36). Integración contra PostgreSQL real en `backend/test/integracion/logo/`, con un almacén en un directorio temporal (`backend/test/utilidades/escenario-logo.ts`): tabla, RLS y `CHECK`, permisos, orden de comprobaciones, recodificación, guardar y borrar, concurrencia, auditoría, dirección pública, límite y archivo ilegible. Hay además unitarias de `recodificarLogo`, pruebas de los contratos, pruebas de Vitest de la web (`Logo.test.tsx` y `SeccionLogo.test.tsx`) y la E2E `e2e/pruebas/logo.spec.ts`. La semilla no trae logos.
- **Ronda 1 y deuda.** La ronda 1 del ataque no tuvo fallas críticas ni altas. Quedan una media y dos bajas: con una cookie de `ADMIN` o `SECRETARIA`, la dirección pública del logo se salta el límite de 120 por minuto, porque la exención de recepción de `proteccion-de-prefijos.ts` no excluye la regla `logo`; un `GET` en vuelo durante un cambio de logo puede dar 404; y un `DELETE` con un cuerpo que no es JSON responde 400 o 413. Están en `specs/022-logo-academia/rondas.md` y en la nota de la 022 de `specs/backlog.md`, con cuatro menores de la revisión.
- **Lo que todavía no trae.** El logo en el carnet (PDF y pantalla) y en el ticket impreso, que trae la 022b (véase más abajo). Tampoco el logo del Superadmin ni en `/` (PQ-4), ni en los correos, el PDF del cierre de caja, los reportes o los certificados, ni el color por academia (DR-3 de la 021).

## Lo que construye la historia 022b (logo en el carnet y en el ticket)

La 022b (`specs/022-logo-academia/`, criterios 31 a 33) pone el logo de la academia en el carnet, en pantalla y en el PDF, y en el ticket impreso. Es la parte no crítica de la historia: Bryan la aprobó en PQ-1 (DR-1). No cambian `carnetSchema`, las rutas, los permisos, la base de datos ni el JSON del ticket.

- **PDF del carnet** (criterio 31; `backend/src/modulos/alumnos/pdf/carnet-pdf.ts`, `carnet.service.ts` y `logo-para-carnet.ts`). Con logo, el encabezado de la tarjeta lleva el logo a la izquierda del nombre de la academia, en un cuadro de 6 mm con el logo entero dentro, y el nombre se acorta al ancho que queda. La fila de `logos_academia` se lee dentro de la transacción del carnet, solo para el PDF (la ruta del JSON no la lee), y el archivo se lee después de cerrarla, como la foto (DT-6 de la 008), con la academia de la sesión. Si el archivo no se puede leer, el PDF sale sin logo y queda un `warn` con la academia y el tipo del error, sin la clave ni la ruta. Sin logo, el PDF es el de siempre.
- **Carnet en pantalla** (criterio 32; `frontend/src/modulos/carnet/VistaCarnet.tsx` y `LogoDeAcademia` en `frontend/src/componentes/Distintivo.tsx`). `VistaCarnet` pone el logo a la izquierda del nombre de la academia en el encabezado del carnet, el que usan **Mi carnet**, la página del carnet de cada alumno y su diálogo desde la lista. `LogoDeAcademia` dibuja el cuadro solo cuando la imagen carga: sin logo no dibuja nada y el encabezado queda como el de siempre.
- **Ticket impreso** (criterio 33; `frontend/src/modulos/pagos/PaginaTicket.tsx`). El logo va encima del nombre de la academia, también al imprimir, sin sombra en el papel. Cambia DR-8 de la 021 y es el único cambio visible del ticket: el número, la leyenda de comprobante interno y la falta del DNI no cambian.
- **Pruebas** (criterios 31 a 33; no protegidas, las escribe quien implementa). Vitest: `backend/src/modulos/alumnos/pdf/carnet-pdf.test.ts` (PDF con y sin logo, y bytes que no son una imagen), `frontend/src/modulos/carnet/LogoEnCarnet.test.tsx` y `frontend/src/modulos/pagos/LogoEnTicket.test.tsx`. Integración contra PostgreSQL real en `backend/test/integracion/carnet/carnet-pdf-logo.test.ts`: el generador recibe el archivo de la academia de la sesión, sin logo no se lee nada, el archivo ilegible deja el PDF sin logo, el logo de otra academia no llega y el JSON no lee el logo. No hay pruebas E2E del logo en el carnet ni en el ticket.
- **Revisión y deuda** (T27 de `specs/022-logo-academia/tasks.md`). La revisión no encontró hallazgos críticos, altos ni medios. Quedan tres deudas bajas en la nota de la 022 de `specs/backlog.md`: `dibujarLogo` solo captura los errores síncronos de `doc.image` (B-5), las pruebas del PDF usan PNG sin transparencia (B-6) y el hueco E2E. La suite local de la 022b pasó sin fallas.
- **Lo que todavía no trae.** El logo no sale en los correos, en el PDF del cierre de caja, en los reportes ni en los certificados (PQ-1), ni en `/` ni en la plataforma del Superadmin (PQ-4).

## Lo que construye la historia 031a (vigencia de las clases)

Sale de `specs/031-inscripcion-anticipada/spec.md` (criterios 1 a 13; D-40) y de `plan.md` (DT-1 a DT-16). Es la primera de las dos entregas de la 031: las clases tienen vigencia por mes. La apertura anticipada del mes siguiente (031b) va en «Lo que construye la historia 031b», más abajo.

- **Modelo** (criterio 1). `clases.vigencia_inicio` y `clases.vigencia_fin` (`date`, nulas, sin valor por defecto). La migración `20261219130000_vigencia_clases` agrega las columnas, el `CHECK clases_vigencia_por_mes` (el inicio es el día 1 de un mes, el fin es el último día de su mes, e inicio ≤ fin cuando hay los dos) y el `UPDATE` de las dos columnas para `aquagestion_app` (`PRIVILEGIOS_APP` de `scripts/lib/rol-app.mjs` dice lo mismo). Las clases que ya existían quedan con las dos nulas: se dictan todos los meses, como antes.
- **El `CHECK` no depende de la zona horaria** (criterio 1, F4 de la ronda 1). El último día del mes se calcula con `date_trunc('month', vigencia_fin::timestamp)`. La primera versión usaba `date_trunc('month', vigencia_fin)` sobre un `date`, que PostgreSQL convierte en `timestamptz`: una fecha histórica podía cambiar de día según la zona de la sesión. La migración `20261219140000_vigencia_clases_sin_zona` borra el CHECK y lo vuelve a crear con el mismo nombre; la migración anterior, ya aplicada, no se edita. Las pruebas como dueño dan el mismo resultado con `UTC`, `America/Lima` y `Asia/Tokyo`.
- **Trigger `matricula_clases_clase_vigente`** (criterio 1, DT-4 y DT-15; desde la 038a ya no existe: `matricula_clases` se borró y la vigencia la calcula la vista `horarios_con_clase`, ver «Lo que construye la historia 038a»). `BEFORE INSERT ON matricula_clases`, por fila, con `SECURITY INVOKER`, `search_path` fijo (`pg_catalog, public`) y `REVOKE ALL … FROM PUBLIC`. Lee la matrícula (`anio`, `mes`) y la clase de la misma academia con la RLS de quien inserta. Si no ve alguna de las dos, o la clase no está vigente en el mes de la matrícula, lanza `23514` (cierra por defecto). Mira solo las fechas: si la clase está activa, lo decide la regla única y la API. No toma bloqueos, porque la API ya bloqueó la clase (hasta la 038b, con `bloquearClasesParaCupo`; hoy, la hora con `bloquearHorasParaCupo` y después la clase).
- **Una sola regla de vigencia** (criterio 2, DT-6). `claseVigenteEnMes(clase, { anio, mes })` (`backend/src/modulos/clases/dominio/vigencia.ts`, pura) es: activa, con `vigencia_inicio` nula o ≤ el día 1 del mes, y con `vigencia_fin` nula o ≥ el día 1 del mes. `claseVigenteEnMesSql(alias, mes)` (`backend/src/modulos/clases/vigencia.ts`) escribe la misma condición como fragmento de SQL. Las dos se prueban con la misma tabla de casos (`dominio/vigencia.test.ts` y `backend/test/integracion/vigencia-clases/regla-unica.test.ts`). El mes es el de Lima (`anioYMesEnLima`), así que la zona del servidor no cambia el resultado.
- **Dónde se filtra por vigencia** (criterios 6 a 9). Cada oferta y cada escritura que lee clases usa la regla:
  - **Formulario público** y «Nueva inscripción» de recepción (`GET /api/a/{nombreCorto}/inscripcion?mes=`, en `inscripcion-publica.controller.ts`): `leerClasesVigentes` (`inscripciones/lectura.ts`) solo trae las clases vigentes en el mes elegido (hasta la 038b; desde ella, la oferta trae horas, y desde la 038c, todos los planes; ver esas historias).
  - **Cotización y envío** (`inscripciones.service.ts`): `marcarClasesNoVigentes` sobre las filas ya bloqueadas. Una clase no vigente da 409 `SELECCION_NO_VALIDA` con el mismo mensaje que una inactiva (DT-7).
  - **Renovación**, en efectivo y con comprobante: la oferta (`mensualidades/renovacion.service.ts`) usa `leerClasesVigentes`, y el registro (`mensualidades/nucleo.ts`, `registrarRenovacion`, que comparten los dos caminos) usa `marcarClasesNoVigentes`.
  - **Cambio de horario** (`mensualidades/horario.service.ts`) y `clasesDelPlan` de `GET /api/alumnos/{id}/horario` (`mensualidades/cambio-de-clases.ts`); cada matrícula usa su propio mes. **Cambio de nivel directo** (`evaluaciones/cambio-de-nivel-directo.service.ts`) usa la misma `clasesDelCambioConVigencia`.
  - **Pago después de un rechazo** (criterios 8 y 8 b; desde la 038b, criterio 26 de 038b): hasta la 038b, `exigirCupoDeLaMatricula` (`pagos/cupo.ts`) contaba como sin cupo una clase no vigente o desactivada, con 409 `SIN_CUPO` y `detalles.clasesSinCupo`. Desde la 038b, una clase inactiva o fuera de vigencia ya no lo impide (el alumno queda sin entrenador) y la función pide el cupo de sus horas, con 409 `SIN_CUPO` y `detalles.horas`. En ambos casos no hay pago, archivo, movimiento de caja ni auditoría. Lo usan el cobro en efectivo (`cobros.service.ts`), el comprobante público (`comprobante.service.ts`) y el de recepción (`comprobante-recepcion.service.ts`).
  - **Agenda de recuperación** (018b: `recuperables/agenda.service.ts` y `lectura-agenda.ts`) y **autorización en otro horario** (020: `asistencia/autorizacion.service.ts` y `lectura-autorizacion.ts`): una clase no vigente en el mes del día se trata como inactiva, con `motivo: 'CLASE_INACTIVA'` (DT-8).
  - **Lo que no filtra, a propósito:** la grilla del administrador, las clases particulares y la ocupación (`contarOcupacion`, `contarInscritos`; desde la 038b, la ocupación por hora), que cuentan lo que hay en cada mes.
- **Crear y editar** (criterios 3 y 11). `POST /api/clases` y `POST /api/clases/lote` aceptan `vigenciaInicio` y `vigenciaFin` (`AAAA-MM` o `null`, opcionales; `packages/contratos/src/clases.ts`). Un fin anterior al inicio responde 400 `SOLICITUD_INVALIDA` en `vigenciaFin`, sin escribir. El año va de 2000 a 2100 en los esquemas de clases (DT-16): fuera de ese rango, 400 en el campo, con «El mes debe ser de un año entre 2000 y 2100.». `mesSchema` no cambia, porque lo comparten otros contratos. `textoDelMes` (`mensualidades/dominio/ventana.ts`) rellena el año con ceros, así que en las clases un año menor que 0100 no da 500. `claseSchema`, `GET /api/clases` y la auditoría `CLASE_CREADA` llevan la vigencia. Los choques del bloque no cambian (P7): una clase activa ocupa su bloque, tenga o no vigencia.
- **Editar la vigencia sin dejar fuera a nadie** (criterio 4, DT-5). `PATCH /api/clases/{id}` acepta `vigenciaInicio` y `vigenciaFin`; solo cambian los que vienen. El orden es `bloquearActorVigente`, `bloquearHorasParaCupo` con la hora de la clase y después la clase, con `bloquearClase` (desde la 038b; antes, `bloquearClasesParaCupo([id])`, como el criterio 22 de 004), «ahora» y la vigencia resultante. Con la fila bloqueada, `mesesConOcupacion` (`matriculas/ocupacion.ts`) lista los meses `AAAA-MM` con ocupación desde el mes en curso: matrículas `VIGENTE` o `RESERVADA` sin vencer, y agendadas o autorizadas desde hoy. `mesesFueraDeVigencia` (pura) dice cuáles quedan fuera. Si hay alguno, 409 `VIGENCIA_CON_INSCRITOS` con `detalles.meses`, sin escribir ni auditar. Si no, 200 con `{ clase }` y un solo `CLASE_ACTUALIZADA` con `datosAntes` y `datosDespues` de lo que cambió; sin cambios, 200 sin escribir ni auditar. Los rechazos se comprueban en este orden: 400 de la forma, 404, 400 si el fin queda antes del inicio, choque de entrenador o de bloque, `CLASE_CON_INSCRITOS` (y, hasta la 038b, `AFORO_MENOR_QUE_INSCRITOS`), y `VIGENCIA_CON_INSCRITOS`. `mesesConOcupacion` usa la misma cuenta por mes que `contarInscritos` (`contarOcupacionPorMes`), para que no haya dos formas de decir qué meses tienen gente.
- **Vigencia y cupo a la vez** (criterio 5). Un envío para el mes siguiente y un `PATCH` que quita ese mes a la misma clase se ordenan con `bloquearHorasParaCupo` (hasta la 038b, con `bloquearClasesParaCupo`). Si el `PATCH` entra primero, el envío responde 409 `SELECCION_NO_VALIDA`; si el envío confirma antes, el `PATCH` responde 409 `VIGENCIA_CON_INSCRITOS` con ese mes. Ninguna matrícula queda en una clase que no se dicta en su mes, y no hay `40P01` ni 500.
- **Permisos y aislamiento** (criterio 10). Editar la vigencia exige `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo `ADMIN`); el Superadmin no entra (D-29). Los meses con ocupación solo cuentan matrículas, agendadas y autorizadas de la academia de la sesión, y el trigger no ve clases de otra academia (D-23). No hay filas nuevas en la matriz de permisos.
- **La web** (criterio 12; `frontend/src/modulos/clases/`). El formulario de crear y el de editar tienen **Vigencia de la clase**, con «Se dicta desde» y «Hasta» (mes y año, opcionales) y la ayuda del criterio 12 (`AYUDA_VIGENCIA`). La grilla dice «Desde ene. 2027», «Hasta dic. 2026» o «Terminó en nov. 2026» (`textosDeVigencia`, en `campos.ts`). El 409 `VIGENCIA_CON_INSCRITOS` lo traduce `mensajeVigenciaConInscritos` y lo pone en el campo que se tocó.
- **Decisiones que conviene conocer.** DT-15: el trigger mira solo las fechas, porque `activo` ya lo cubre la regla única; rechazar las clases inactivas en el trigger cambiaría pruebas de la 005 y de la lista de alumnos. DT-16: el año va de 2000 a 2100 solo en los esquemas de clases; cambiar `mesSchema` tocaba unos quince contratos de otras historias, y rellenar el año con ceros dejaba guardar una clase «desde el año 99». DT-7 y DT-8: en cada lugar, una clase no vigente se trata como una inactiva, sin códigos nuevos.
- **Fuera de esta entrega.** Las fechas exactas a mitad de mes (P6). Dos clases del mismo nivel o del mismo entrenador en el mismo bloque, con vigencias que no se cruzan (P7): siguen chocando. Los cambios programados de una clase. La vigencia en «Mi horario» del entrenador (012) y en el panel del alumno.
- **Deuda** (nota de la 031 en `specs/backlog.md`): F3 (baja, la posición del error en el cambio de horario y de nivel), B1 y B2 (bajas, de la ronda 2), `mesSchema` en otros endpoints (F2 se corrigió solo en clases y en `textoDelMes`) y las menores de la revisión.

## Lo que construye la historia 031b (apertura anticipada)

Sale de `specs/031-inscripcion-anticipada/spec.md` (criterios 14 a 27; D-40) y de `plan.md` (DT-9 a DT-14). Es la segunda entrega de la 031, con la 031a (vigencia de las clases) ya unida a `main` (PR #66). El administrador abre la inscripción del mes siguiente desde la fecha que elige; desde esa fecha el mes se ofrece completo, sin quitarles el lugar a los alumnos actuales (D-06).

- **Tabla `aperturas_inscripcion`** (criterio 14, DT-9). La migración `20261220120000_aperturas_inscripcion` crea una fila por academia y mes, con `anio`, `mes`, `abre_el` (un `date` de Lima; nulo significa «sin apertura»), `actualizado_por`, `creado_en` y `actualizado_en`. Quitar la apertura pone `abre_el` en nulo y no borra la fila. Sin datos iniciales: ninguna academia tiene apertura al migrar.
  - **Únicas y llaves.** `UNIQUE (academia_id, id)` (la forma de 001) y `UNIQUE (academia_id, anio, mes)`, una fila por mes. Dos `PUT` a la vez sobre un mes sin fila chocan en esa restricción; el servicio repite la transacción una vez. La llave a la academia es simple; la de `actualizado_por` es compuesta con `academia_id`, así que solo apunta a un usuario de la misma academia. Ambas van con `ON DELETE RESTRICT`.
  - **CHECK sin zona horaria.** `aperturas_mes_valido` (mes de 1 a 12 y año de 2000 a 2100) y `aperturas_abre_el_mes_anterior`, que exige que `abre_el`, si no es nula, sea un día del mes anterior a (`anio`, `mes`). Trabaja solo con `date` (`make_date` y un `interval` de un mes), así que la zona de la sesión no lo cambia. Con un mes fuera de rango, el error es siempre 23514, no una fecha inválida.
  - **RLS activada y forzada**, con las políticas de la forma de 001 para `SELECT`, `INSERT` y `UPDATE`, todas por la academia del contexto. No hay política de `DELETE`.
  - **Privilegios de `aquagestion_app`.** `SELECT` e `INSERT`, y `UPDATE` solo de `abre_el`, `actualizado_por` y `actualizado_en`; sin `DELETE`. La misma lista está en `scripts/lib/rol-app.mjs` (`PRIVILEGIOS_APP`) y en `backend/src/infraestructura/prisma/privilegios-app.ts`. `npm run db:crear` revisa que el rol no tenga privilegios de más.
  - **Pruebas protegidas.** La A1 de la 031b, aprobada por Bryan el 20/12/2026, suma `aperturas_inscripcion` a las listas exactas de cuatro pruebas: `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`, `scripts/test/integracion/migraciones.test.mjs` y el sembrador de catálogo de `backend/test/utilidades/sembradores.ts`. No se quitó ni debilitó ninguna comprobación.
- **Dominio de `ventana.ts`** (criterios 16 y 18; DT-10 y DT-12). Funciones puras, en America/Lima:
  - `inicioInscripcionMesSiguiente(ahora, dias, abreEl)`: el menor entre `abreEl` y el primer día de la ventana de renovación de M. Desde las 00:00 de Lima de ese día, M+1 está abierto. Sin apertura es el primer día de la ventana, como en la 010d.
  - `mesSiguienteAbierto(ahora, dias, abreEl)`: M+1 está abierto si hoy (día de Lima) es mayor o igual que ese inicio. La ventana de renovación y la apertura cuentan igual.
  - `mesesPermitidos(ahora, dias, abreEl = null)`: M siempre, y M+1 si `mesSiguienteAbierto`. Sin el tercer argumento, da lo mismo que antes de la 031b.
  - Quien llama pasa solo la apertura de M+1 (`leerAperturaDelMesSiguiente`). Una apertura de otro mes no abre nada (criterio 16).
- **Módulo `inscripciones/aperturas/`** (criterios 15, 22 y 23). `AperturasController` expone `/api/inscripciones/aperturas` con `@Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')`: solo el administrador, sin filas nuevas en la matriz. El Superadmin no entra (D-29). La academia sale siempre de la sesión, nunca de la dirección ni del cuerpo, y los esquemas son estrictos. `HEAD` responde 404, porque `/inscripciones` está en `PREFIJOS_SIN_HEAD`.
  - **`GET`** responde `aperturasInscripcionSchema` (`packages/contratos/src/inscripcion.ts`): `hoy` y `meses`, con M+1 y M+2 en orden. Cada mes trae `abreEl`, `ventanaDesde` (el primer día de la ventana del mes anterior), `inscripcionDesde` (el menor entre los dos días) y `abierta` (solo M+1 puede estarlo).
  - **`PUT /{mes}`** con `{ abreEl }`, una fecha o `null`. Un `mes` que no es `AAAA-MM` responde 400; uno que no es M+1 ni M+2, 409 `MES_NO_PERMITIDO` con `detalles.mesesPermitidos`; un `abreEl` que no es un día del mes anterior, 400 `SOLICITUD_INVALIDA` en `abreEl`. Un día ya pasado del mes en curso se acepta: M+1 queda abierto desde ya.
  - **La transacción** empieza con `bloquearActorVigente`, lee «ahora» y bloquea la fila del mes con `FOR UPDATE` antes de leerla. Si el valor no cambia, responde 200 sin escribir ni auditar. Si cambia, crea o actualiza la fila y audita `APERTURA_INSCRIPCION_ACTUALIZADA` (entidad `apertura_inscripcion`, actor `USUARIO`, `datosAntes` y `datosDespues` con `{ mes, abreEl }`). Dos `PUT` a la vez sobre un mes sin fila: el segundo choca con la restricción única del mes, la transacción se revierte y el servicio la repite entera una vez. No se usa `ON CONFLICT DO NOTHING`.
  - La respuesta del `PUT` es la del `GET`, leída en la misma transacción.
- **Lectura de la apertura dentro de la transacción** (criterios 16, 17 y 20; DT-11). `leerAperturaDelMesSiguiente` (`inscripciones/aperturas/lectura.ts`) lee la fila de M+1 en la misma transacción que la configuración, sin bloqueo: un cambio confirmado vale para la petición siguiente. La usan:
  - **Meses de inscripción** (`inscripciones.service.ts`, `leerMeses`): M+1 aparece cuando está abierto; `aperturaMesSiguiente` es el inicio de su inscripción mientras no lo está, y `null` cuando sí.
  - **Formulario, cotización y envío** (`leerFormulario` y `exigirMesDeInscripcion`): la oferta del mes elegido (desde la 038c, los planes son los mismos en cualquier mes y solo las horas dependen de él), y `MES_CAMBIO` con `detalles.mes` igual a M cuando M+1 no está abierto.
  - **Renovación** (`mensualidades/renovacion.service.ts`, en `oferta` y en `cotizar`, y `nucleo.ts`, en `registrarRenovacion`, que comparten el efectivo y el comprobante): los meses permitidos y `ventana.desde` de la oferta.
- **D-06 desde la apertura** (criterio 18, P4). `cuposParaInscripcionNueva` (`matriculas/cupo-para-nuevos.ts`; desde la 038b, `matriculas/ocupacion-por-hora.ts`) ya restaba los lugares apartados de los titulares cuando el mes es M+1, con o sin ventana. Por eso no cambió: desde que M+1 está abierto, una inscripción nueva usa `cupo − ocupación − reservas` (hasta la 038b, `aforo − ocupación − reservas`), y el día 1 las reservas dejan de existir solas, como antes.
- **`fechaOperacion`** (criterio 20). En Yape o transferencia, la fecha de un comprobante de M+1 no puede ser anterior a `inicioInscripcionMesSiguiente` ni posterior a hoy. La regla está en `registrarRenovacion` (`nucleo.ts`); para M sigue siendo el día 1 del mes.
- **Criterio 20 b: el mes por defecto de la renovación** (decisión de Bryan del 20/12/2026, M1 de la ronda 1). Sin `mes`, la oferta (`renovacion.service.ts`, `oferta`) elige M si el alumno no tiene registrada la mensualidad de M (ni `VIGENTE` ni `RESERVADA` en verificación) y M está en `mesesPermitidos`. Si la tiene, elige M+1 cuando está permitido, y si no, M. `mesesPermitidos` no cambia. Antes, con la ventana o la apertura abiertas, un alumno vencido sin la mensualidad de M recibía M+1 por defecto, y si cobraba M+1 seguía vencido en M. `DialogoRenovar` preselecciona el `mes` de la oferta, sin lógica propia.
- **Pagar con semanas de anticipación** (criterio 21). No cambió el cierre de mes ni la asistencia: el cierre de la 010b ya deja activo a quien tiene la matrícula `VIGENTE` de M+1. `pagar-anticipado.test.ts` cubre el pago en efectivo, el cierre de mes, el marcado y la tarea de faltas, con el proceso en `TZ=Asia/Tokyo`.
- **Aislamiento y permisos** (criterios 22 y 23). Todo lee y escribe solo la academia de la transacción (`academia_id` y RLS). `?academiaId=` no cambia nada, y las reservas de prioridad y la ocupación de M+1 solo cuentan matrículas de la academia. Sin filas nuevas en la matriz de permisos.
- **La web del administrador** (criterio 25; `frontend/src/modulos/clases/SeccionAperturas.tsx`, `aperturas.ts` y `hooks.ts`). La sección «Inscripción anticipada» de `/panel/clases` va debajo de la grilla, con una tarjeta por mes (M+1 y M+2). El texto sale de la API: «Abiertas desde el 1/12.» o «Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).». Los botones son «Abrir desde…» (un día del mes anterior; los límites salen del mes, no del reloj del navegador), «Abrir hoy» (solo en el mes anterior, mientras no esté abierto) y «Quitar apertura». Los 400 van junto al campo, y el 409 `MES_NO_PERMITIDO` nombra los meses que la API permite. Las claves de la consulta llevan el nombre corto de la academia y la identidad de la sesión (`useClavesClases`).
- **La web pública y de recepción** (criterio 26; `frontend/src/modulos/inscripcion/pasos/PasoMes.tsx`, hasta la 038c; desde ella, el mes se pregunta en el paso del plan, ver la 038c). El paso «¿Desde cuándo?» aparece mientras M+1 está abierto, por la ventana o por la apertura, con la fecha límite que dice la API. El aviso de `SIN_CLASES_EN_EL_MES` usa `aperturaMesSiguiente` cuando M+1 no está abierto. En la ficha del alumno, «Renovar» ofrece M+1 según `mesesPermitidos` y `ventana.desde` de la API. La excepción es el aviso «La renovación del mes siguiente se abre el …» de `SeccionMensualidad.tsx`, que usa el reloj del navegador (deuda B1 de la ronda 1).
- **E2E** (DT-14). `e2e/pruebas/inscripcion-anticipada.spec.ts` recorre abrir enero, inscribir a una persona y cobrarla en efectivo. Sus inscripciones van por la API con la sesión del administrador, no por el formulario público (ver la deuda).
- **Decisiones que conviene conocer.** DT-9: la apertura se quita con `abre_el` nula, sin `DELETE`; quitarla no toca lo ya inscrito ni lo pagado. DT-11: la apertura se lee sin bloqueo, así que un envío que ya la leyó puede confirmarse después de que el administrador la quite; nunca pasa del aforo (hasta la 038b; desde ella, del cupo de la hora) (riesgo aceptado). DT-13: la pantalla va en `/panel/clases`, con el mismo permiso que los planes, los horarios y el aforo.
- **Deuda** (nota de la 031 en `specs/backlog.md`): B1 de la ronda 1 (el aviso del reloj del navegador), la observación del cambio de horario y de la inscripción al mes en curso durante la apertura (riesgo aceptado), y las menores de la revisión (`menor()` repetido en `aperturas.service.ts` y la E2E que inscribe por API).

## Lo que construye la historia 032 (dashboard del administrador)

Sale de `specs/032-dashboard/spec.md` (criterios 1 a 20; HU-32 y D-42) y de `plan.md` (DT-1 a DT-10). Es una sola entrega y solo
lee: no tiene migraciones, tablas, paquetes ni variables nuevos. La ruta crítica está en los criterios 1 a 6 (permisos,
aislamiento entre academias y datos personales); el resto tiene pruebas obligatorias contra PostgreSQL real.

- **Ruta y permiso** (criterios 1 a 3; DT-1). `GET /api/dashboard` (`backend/src/modulos/dashboard/dashboard.controller.ts`)
  pide el permiso `VER_REPORTES_FINANCIEROS` con alcance `TODO`. Antes de leer la dirección exige que `alcanceDeCajas(rol)` sea `TODO` (`caja/alcance.ts`, la
  misma función del historial y del resumen del día); si no, 403 `SIN_PERMISO`. Hoy solo el administrador tiene ese alcance: la
  secretaria, el entrenador y el alumno reciben 403; sin sesión, o solo con la cookie del Superadmin, 401. `MATRIZ_PERMISOS` no
  cambia. La ruta no recibe parámetros: cualquiera responde 400 `SOLICITUD_INVALIDA`, después del 403. La respuesta lleva
  `Cache-Control: no-store`, `HEAD` responde 404 (`/dashboard` está en `PREFIJOS_SIN_HEAD`) y ninguna respuesta escribe ni audita.
- **Respuesta** (criterio 6). `packages/contratos/src/dashboard.ts` define `consultaDashboardSchema` (objeto vacío estricto) y
  `respuestaDashboardSchema`, estricto en todos sus objetos. Trae solo agregados. Desde la 038b, `ocupacion.horas` trae, por día y hora, `cupo`, `ocupados` y `libres`, sin nombres ni entrenadores (criterio 35 de 038b). Hasta la 038b, traía por clase su id, nivel, día, horas, aforo, ocupados, libres y los nombres de su entrenador. No lleva alumnos, pagos, matrículas, cajas, números de operación ni montos
  individuales.
- **Una sola foto** (criterios 5 y 7; DT-2). `DashboardService.leer` (`backend/src/modulos/dashboard/dashboard.service.ts`) lee
  todo en una sola transacción `REPEATABLE READ` con `conAcademia(academiaId, …, { aislamiento: 'RepeatableRead' })`, sin bloqueos (`FOR UPDATE` ni
  `FOR SHARE`), sin escribir y sin auditar. Cada consulta filtra `academia_id = tx.academiaId`, también en los `JOIN`, y la RLS lo
  refuerza.
- **De dónde sale cada cifra:**
  - **Ingresos de hoy y del mes** (criterios 8 y 9; DT-3). `sumarIngresosPorMetodo(tx, desde, hasta)` (`caja/ingresos.ts`, nueva
    en la 032) suma los movimientos `INGRESO` de todas las cajas de la academia cuya `fecha` (la de Lima de su apertura) está en
    el rango, abiertas o cerradas, de cualquier persona. Hoy es de `hoy` a `hoy`; el mes, del día 1 a hoy. Es la misma cuenta de
    `ingresos` del resumen del día (030b). Los egresos no se restan (P1). `ingresosParaLaRespuesta`
    (`dashboard/dominio/indicadores.ts`) suma el total con `Decimal`.
  - **Alumnos activos y por vencer** (criterios 12 y 13; DT-4 y DT-5). `leerMensualidadesParaEstado(tx, [M−1, M, M+1], null)` y
    `agruparPorMes` (`mensualidades/lectura-de-estado.ts`) son la misma lectura del listado de la 010b. `contarAlumnos` llama a
    `elegirMensualidades` (`mensualidades/dominio/mensualidad-elegida.ts`) por alumno, con `diasPorVencer` de `leerConfiguracion`:
    activo si la mensualidad de M está pagada; por vencer si el estado es `POR_VENCER`. Por eso la cifra es `totales.POR_VENCER`
    del listado. `inicioDePorVencer` calcula `porVencerDesde`: el último día de M menos `diasPorVencer` más 1, y como mínimo el día 1.
  - **Pagos por verificar** (criterio 11). Una consulta sobre `pagos` con `estado = 'PENDIENTE_VERIFICACION'`: cantidad, suma de
    montos como texto y `registrado_en` más antiguo. No tiene el tope de 200 de la bandeja.
  - **Ocupación por clase** (criterio 14; DT-7; hasta la 038b). Las clases de la academia con `claseVigenteEnMesSql('c', M)`
    (`clases/vigencia.ts`, la regla de la 031a), con su entrenador. `contarOcupacion(tx, ids, M, ahora)` (`matriculas/ocupacion.ts`)
    daba los ocupados; `cuposLibres` era `max(0, aforo − ocupados)`, la misma cifra que `cuposRestantes` de `GET /api/clases/ocupacion`.
    Desde la 038b, la ocupación es por hora (`horas`, ver arriba). `armarClases`
    ordena con `ordenDeClases` (`clases/dominio/clase.ts`).
- **Fechas** (criterio 10). «Ahora» viene de `RELOJ`; `hoy` y el mes son los de Lima (`hoyEnLima`), y `generadoEn` es ese mismo
  «ahora». Nada depende de la zona del servidor ni de la de la base.
- **Web** (criterios 16 a 19; `frontend/src/modulos/dashboard/`). `PaginaPanel` monta `IndicadoresDeLaAcademia` solo con el alcance
  `TODO`, antes de `InicioDeRecepcion`; para los demás roles no se monta y no hay petición. `useDashboard` pide la respuesta una vez
  al entrar y con «Actualizar» (DT-6), y la clave lleva la academia y la persona. Ante un 401 o un 403 no queda ninguna cifra a la
  vista. `PaginaMensualidades` acepta `?estado=` como filtro inicial (DT-10); un valor que no es de los cuatro se ignora.
- **Fuera de esta entrega.** Los reportes y su exportación (033 y 034), egresos y saldo neto (P1), la ocupación de M+1 y los
  lugares apartados (P3), la lista de nombres de los alumnos por vencer (P4, que está en Mensualidades) y la actualización
  automática (DT-6). No hay E2E de Playwright (DT-9).
- **Pruebas.** Unitarias: `backend/src/modulos/dashboard/dominio/indicadores.test.ts`. Integración contra PostgreSQL real:
  `backend/test/integracion/dashboard/`. Web: `frontend/src/modulos/dashboard/IndicadoresDeLaAcademia.test.tsx`.
- **Deuda** (nota de la 032 en `specs/backlog.md`): exportaciones que sobran en `clases/index.ts` y `mensualidades/index.ts`, el tipo
  `IngresosPorMetodo` duplicado (caja y contratos), «ahora» tomado antes de la transacción (observación de la ronda 1), la falta de
  «Reintentar» tras un 401 o un 403 (aceptada) y una lectura de mensualidades más amplia de lo que necesita el conteo.

## Lo que construye la historia 033 (reportes de dinero y exportación)

Sale de `specs/033-reportes-dinero/spec.md` (033a: criterios 1 a 7, 9 a 26, 32 a 40 y 41 a 45 para R1, R2 y R3; 033b:
criterios 8, 27 a 31 y 41 a 45 para R8, R9 y R14) y de `plan.md` (DT-1 a DT-27). Son sus dos entregas: la 033a, la base de
exportación y R1 a R3, y la 033b, R8, R9 y R14 sobre esa misma base. Solo leen: ninguna tiene migraciones, tablas ni políticas
nuevas. La única dependencia nueva es `exceljs`, en `backend/`. La ruta crítica está en los criterios 1 a 9, 21, 23, 25, 34 a
38 y 40 (permisos, aislamiento, datos personales, cuadre con la caja y archivos).

- **Módulo** (`backend/src/modulos/reportes/`). `reportes.controller.ts` (`@Controller('reportes')`) tiene `opciones` y las
  seis rutas de reporte (`ingresos`, `ingresos-diarios`, `cierres-caja`, `pagos-yape-transferencia`, `pagos-entrenadores` y,
  hasta la 039a, `descuentos`, que la 039a cambia por `ajustes-de-monto`), y para cada una `/xlsx` y `/pdf`. `acceso.ts` decide en este orden: el
  alcance de `alcanceDeCajas(rol)` (no el nombre del rol), los parámetros con el esquema estricto, el `personaId` propio con
  `SU_CAJA` y el rango con el reloj de Lima. `etiquetas.ts` lee en la misma transacción los nombres de los filtros.
  `reportes.service.ts` lee cada reporte en una sola transacción `conAcademia` con `RepeatableRead`, sin bloqueos ni
  auditoría, y `opciones.service.ts` da las opciones de filtro según el alcance. `dominio/` (periodos, ingresos, cobros, cajas
  y montos) son funciones puras, con `Decimal` en las sumas.
- **Lecturas de caja** (`backend/src/modulos/caja/lecturas-por-rango.ts`, DT-3). Ingresos agregados y con detalle, egresos y
  cajas del rango con su cierre vigente. Usan `condicionDeAlcance`, la misma función del historial y del resumen del día, que
  no cambian.
- **Lecturas de R8, R9 y R14** (033b; DT-23 a DT-25, y DT-3 para las de caja). Cada módulo dueño de sus tablas da su lectura,
  exportada desde su `index.ts`, y el reporte la llama dentro de su transacción: R8, con `contarPagosPorVerificarPorRango` y
  `leerPagosPorVerificarPorRango` (`pagos/lectura-por-rango.ts`); R9 (hasta la 039a, con `contarUsosDeDescuentoPorRango` y `leerUsosDeDescuentoPorRango`; desde ella, con
  `contarCobrosAjustadosPorRango` y `leerCobrosAjustadosPorRango` de `caja/lecturas-por-rango.ts`, la misma consulta que usa R1
  para los cobros con monto ajustado); R14, con `listarPagos` y `contarPagos` (`pagos-entrenadores/lectura.ts`). `listarPagos` de la 019 gana un `estado`
  opcional: sin él, su consulta no cambia.
- **Dominio y documentos de la 033b.** `dominio/pagos-yape.ts`, `dominio/descuentos.ts` (hasta la 039a; desde ella, `dominio/ajustes.ts`) y `dominio/pagos-entrenadores.ts`
  arman los totales con `Decimal`. `exportacion/documentos.ts` tiene una función de documento por reporte
  (`documentoDePagosYapeTransferencia`, `documentoDeUsoDeDescuentos` (desde la 039a, `documentoDeAjustesDeMonto`) y `documentoDePagosAEntrenadores`), que usan por igual el
  JSON, el Excel y el PDF. R8 es la excepción de cajas para la secretaria: con `SU_CAJA` trae todos los pendientes de la
  academia y solo los `RECHAZADO` cuyo `verificado_por` es quien lee (criterio 8). R9 y R14 exigen `TODO` en `acceso.ts`, así
  que a la secretaria le dan 403.
- **Instantes de Lima** (`backend/src/modulos/reportes/dominio/instantes.ts`, criterios 11 y 27). `instantesDelRangoEnLima`
  devuelve el inicio y el fin exclusivo de un rango de días en America/Lima, y R8 filtra `registrado_en` con ese rango: un
  envío del 31/12 a las 23:59 de Lima es del 31. `fechaYHoraAIso` pasa un instante de la base a ISO 8601. Nada depende de la
  zona del proceso ni de la base.
- **Contratos de la 033b** (`packages/contratos/src/reportes.ts`): `consultaPagosYapeTransferenciaSchema` y
  `respuestaPagosYapeTransferenciaSchema`, `consultaDescuentosSchema` y `respuestaUsoDeDescuentosSchema` (la de R9 hasta la 039a, que la cambia por
  `consultaAjustesDeMontoSchema` y `respuestaAjustesDeMontoSchema`; la de la 015
  es `respuestaDescuentosSchema`, DT-23), y `consultaPagosEntrenadoresSchema` y `respuestaPagosEntrenadoresSchema`.
- **Base de exportación** (`backend/src/modulos/reportes/exportacion/`):
  - `documento.ts`: el modelo neutro `DocumentoDeReporte` (título, filtros en palabras, periodo, hojas con columnas, filas y
    fila de total) y los tokens `GENERADOR_EXCEL_REPORTE` y `GENERADOR_PDF_REPORTE`.
  - `documentos.ts`: la función de documento de R1, R2 y R3 (033a) y de R8, R9 y R14 (033b). Es pura: convierte la respuesta ya validada del JSON, la misma
    que ve la pantalla, en el documento. Por eso el Excel y el PDF dicen lo mismo que el JSON.
  - `excel.ts` (`exceljs`, con `writeBuffer`) y `pdf.ts` (`pdfkit`, A4 horizontal, por tramos): los dos generadores. Los
    montos llegan como texto de dos decimales y el Excel los escribe como número con formato `"S/ "#,##0.00`.
  - `exportacion.service.ts` (`ExportacionService.exportar`): pide el turno de la cola, vuelve a comprobar la sesión, lee una
    sola vez, arma el documento fuera de la transacción y genera el archivo. `ultimoArranque` (DT-21) hace que los generadores
    arranquen en el orden de los turnos.
  - `cola.ts` (`ColaDeExportacion`): una instancia por proceso, con los límites de la exportación (2 a la vez, 8 en espera,
    2 por persona y 4 por academia). Extiende la cola genérica `ColaDeGeneracion`, de `caja/pdf/cola-pdf.ts`, que también usa
    el PDF del cierre (`ColaPdfCierre`). Cada una tiene sus propias cuentas.
  - `descarga.ts` (`atenderDescarga`): la respuesta de la descarga abandonable. Escribe las cabeceras con el `Buffer`
    completo y `Cache-Control: no-store`. El archivo se arma en memoria: no se escribe en disco ni pasa por `AlmacenArchivos`.
- **Tope de periodo y de filas** (D-42, punto 7; criterios 10 y 12). `packages/contratos/src/reportes.ts` admite como mucho 12
  meses: `hasta` puede ser `desde` más 12 meses menos un día (`sumarMesesAUnaFecha`). Si no, 400 con «El periodo no puede
  pasar de 12 meses. Consulta o exporta en partes.». El tope de detalle son 5 000 filas (`TOPE_DE_FILAS_DE_REPORTE`): si se
  pasa, 422 antes de armar nada.
- **Archivos externos** (DT-5 b). Ningún código de producción lee `.xlsx` de afuera: el sistema solo escribe archivos en
  memoria. Las pruebas leen solo los que genera el propio sistema.
- **Web** (criterios 41 a 44; `frontend/src/modulos/reportes/`). La ruta `/panel/reportes`, con la opción «Reportes» del menú
  para `VER_REPORTES_FINANCIEROS`, pide `opciones`, muestra el selector y los filtros de cada reporte, y descarga con los
  filtros que se ven. Ante un 401 o un 403 no queda ninguna cifra a la vista. La secretaria ve el aviso «Ves solo tus cajas.» en R1 a R3 y, en
  R8, «Ves todos los pagos pendientes de verificar y solo los rechazados por ti.»; no ve el filtro de persona, R9 ni R14. El
  catálogo (`catalogo.ts`) tiene los seis reportes, y las opciones que da la API deciden cuáles salen.
- **Pruebas.** Unitarias: `backend/src/modulos/reportes/dominio/dominio-reportes.test.ts` y
  `backend/src/modulos/reportes/exportacion/` (`documentos.test.ts` y `generadores.test.ts`). Integración contra PostgreSQL
  real: `backend/test/integracion/reportes/`. Web: `frontend/src/modulos/reportes/Reportes.test.tsx`. De la 033b:
  `backend/src/modulos/reportes/dominio/dominio-reportes-033b.test.ts`, `backend/src/modulos/reportes/exportacion/documentos-033b.test.ts`,
  `packages/contratos/src/reportes.test.ts` y los `*-033b.test.ts` de `backend/test/integracion/reportes/`, con su sembrado en
  `backend/test/utilidades/reportes-033b.ts`.
- **Fuera de esta entrega.** R4 a R7, R10, R11, R13 y R15 (034 y 035); la auditoría de las consultas
  (P5).
- **Deuda** (notas de la 033a y de la 033b en `specs/backlog.md`): el Excel no cede el bucle de eventos, `atenderDescarga`
  repite la descarga del PDF del cierre, hay duplicaciones menores, y falta decidir el corte de las cajas que cerró la
  secretaria (criterio 30 de la 030, pendiente de consultar con Bryan). De la 033b, las columnas «Desde la caja» y «Externo»
  de «Por entrenador» salen vacías por fila (DT-27).

## Lo que construye la historia 034a (reportes de asistencia y «Asistencia de mis clases»)

Sale de `specs/034-reportes-asistencia/spec.md` (034a: criterios 1 a 22 y 31 a 40 para R4, R5 y R7, la vista del entrenador y
las opciones de filtro) y de `plan.md` (DT-1 a DT-29). Solo leen: no hay tablas, migraciones, políticas ni paquetes nuevos. La
ruta crítica está en los criterios 1 a 9, 17, 20, 22, 32, 33 y 34 (permisos y alcance, aislamiento entre academias y entre
alumnos, datos de menores y médicos, cuadre con la ficha, el listado y el dashboard, y archivos).

- **Módulo** (`backend/src/modulos/reportes/`). `reportes-asistencia.controller.ts` (`@Controller('reportes')`) tiene
  `asistencia-general`, `asistencia-alumno`, `mensualidades` y `opciones-asistencia`, y para cada reporte `/xlsx` y `/pdf`,
  con los mismos parámetros y la misma validación. `asistencia/reportes-asistencia.service.ts` lee cada reporte en una sola
  transacción `conAcademia` con `RepeatableRead`, sin bloqueos ni auditoría, con el «ahora» tomado dentro de la transacción;
  cada respuesta se valida con su esquema estricto antes de salir. `asistencia/opciones-asistencia.service.ts` da las opciones
  de filtro, y `asistencia/etiquetas-asistencia.ts` lee en la misma transacción los nombres de los filtros, para la respuesta
  y para los archivos.
- **Acceso por alcance** (`backend/src/modulos/reportes/acceso-asistencia.ts`, DT-2 y DT-17). Es una función pura que usan igual
  la lectura en JSON y las descargas. Decide en este orden: el alcance es la celda de `VER_REPORTES_ASISTENCIA` en
  `MATRIZ_PERMISOS` (`TODO` o `SUS_CLASES`, no el nombre del rol); el permiso del dato, con `puede(rol, permiso)`, es el de la
  pantalla de la que sale el reporte; los parámetros pasan el esquema estricto; con `SUS_CLASES` (solo R4 y las opciones), un
  `entrenadorId` ajeno es 403; y el periodo se calcula con el reloj de Lima. Cualquier otra celda es 403.
- **Lecturas reutilizadas, sin copias.**
  - `leerAsistenciaDelMes` (`backend/src/modulos/asistencia/consulta.service.ts`, exportada por `asistencia/index.ts` del
    módulo de asistencia) es el cuerpo de `delMes` de la 009b, sin cambios de comportamiento. R5 la llama una vez por mes del periodo (como mucho 12) dentro de la misma
    transacción, así que la matrícula y los registros son los de la ficha del alumno y de su panel (criterio 20, DT-8).
  - `armarListado` (`backend/src/modulos/mensualidades/armar-listado.ts`, pura, DT-10) arma el listado de la 010b. El listado corta en 500; R7 no
    corta, y su tope es el de los reportes (5 000, con 422). Las dos usan la misma función, así que los estados y los filtros
    son los mismos (criterio 22).
  - Lecturas por rango en `backend/src/modulos/asistencia/lectura-por-rango.ts`: `leerSesionesPorRango` (las sesiones de R4, con los filtros, el
    alcance del entrenador y `LIMIT` 5 001 en la misma consulta, DT-22) y `leerAlumnoParaReporte` (el alumno de R5, sin DNI ni
    datos de contacto). R7 además lee el estado de cada mensualidad con `leerMensualidadesParaEstado` y los días por vencer con
    `leerConfiguracion`.
- **Dominio** (`backend/src/modulos/reportes/dominio/asistencia.ts`, puro). Sesiones, sumas por clase y totales, promedios y
  porcentajes con `Decimal` (un decimal, mitad hacia arriba, como texto), y los totales de R5 (DT-7). R5 devuelve
  `filtros: null`, porque el alumno es el sujeto del reporte y no un filtro (DT-24).
- **Exportación** (`backend/src/modulos/reportes/exportacion/`). `ExportacionService.exportar` recibe una `DefinicionDeReporte`
  (`definicion.ts`): el permiso con el que vuelve a comprobar la sesión (`VER_REPORTES_ASISTENCIA` para estos tres), cómo
  resuelve y lee la consulta, cómo arma el documento y cómo se llama el archivo (`nombreEnArchivo` y `periodoEnElNombre`, DT-26).
  Los seis de dinero se registran igual que antes, con su permiso; la cola, sus límites y el orden de arranque no cambian
  (DT-5). `documentos-asistencia.ts` tiene una función por reporte (`documentoDeAsistenciaGeneral`,
  `documentoDeAsistenciaAlumno` y `documentoDeMensualidades`) y `documentoDeLecturaDeAsistencia`, que elige la de cada lectura.
  El porcentaje va como número con formato `0.0"%"` (`FORMATO_DE_PORCENTAJE`, en `excel.ts`).
- **Web** (`frontend/src/modulos/reportes/`, criterios 35 a 39). `catalogo.ts` suma el grupo «Asistencia y operación» (R4, R5 y
  R7), y `PaginaReportes.tsx` muestra los dos grupos con sus propias opciones (`opciones` y `opciones-asistencia`). R5 elige al
  alumno con la búsqueda de siempre (`POST /api/alumnos/buscar`). La página `PaginaAsistenciaDeMisClases.tsx` está en
  `/panel/asistencia-de-mis-clases` (`frontend/src/rutas/Rutas.tsx`), con `RequierePermiso` para `VER_REPORTES_ASISTENCIA` con
  alcance `SUS_CLASES`; su opción del menú está en `frontend/src/modulos/panel/opciones.ts` y solo la ve el entrenador. Los
  nombres de reporte que la API manda y el catálogo no conoce no se ofrecen (DT-29).
- **Pruebas.** Unitarias: `backend/src/modulos/reportes/acceso-asistencia.test.ts`,
  `backend/src/modulos/reportes/dominio/asistencia.test.ts`,
  `backend/src/modulos/reportes/exportacion/documentos-asistencia.test.ts`,
  `backend/src/modulos/mensualidades/armar-listado.test.ts` y `packages/contratos/src/reportes-asistencia.test.ts`.
  Integración contra PostgreSQL real: `backend/test/integracion/reportes-asistencia/`, con el sembrado de
  `backend/test/utilidades/reportes-034.ts`. Web: `frontend/src/modulos/reportes/ReportesDeAsistencia.test.tsx`. Sin E2E de
  Playwright (DT-20).
- **Fuera de esta entrega.** R10, R11, R13 y R15 (034b), la asistencia de los entrenadores (035) y la auditoría avanzada (036).
- **Deuda** (notas de la 034a en `specs/backlog.md`, letras a a i): el mes por omisión en el borde de medianoche (a), el filtro
  de entrenador sin rol en R4 (b), la falta de límite de frecuencia en las lecturas JSON (c), la sesión de recuperación de
  cierre con faltas (d), los duplicados y campos menores (e a h) y el tiempo de la CI (i).

## Lo que construye la historia 034b (clases particulares, aforo, excepciones y cierres)

Sale de `specs/034-reportes-asistencia/spec.md` (034b: criterios 23 a 30, y 1 a 6, 9, 11 a 14 y 31 a 40 para R10, R11, R13 y
R15) y de `plan.md` (DT-1 a DT-35). Solo leen: no hay tablas, migraciones, políticas ni paquetes nuevos. La ruta crítica está
en los criterios 1 a 6, 9, 26, 32 y 33: el acceso solo del administrador, el aislamiento entre academias, los datos sensibles
en las respuestas y en los archivos, y el cuadre de la ocupación con el dashboard y con `GET /api/clases/ocupacion`.

- **Módulo** (`backend/src/modulos/reportes/`). `reportes-asistencia.controller.ts` suma doce rutas: `clases-particulares`,
  `ocupacion-aforo`, `excepciones` y `cierres-recuperaciones`, cada una con `/xlsx` y `/pdf`, con los mismos parámetros y la
  misma validación que la 034a. `asistencia/reportes-operacion.service.ts` lee cada reporte en una sola transacción
  `conAcademia` con `RepeatableRead`, con el «ahora» tomado dentro de ella, y valida cada respuesta con su esquema antes de
  salir.
- **Acceso** (`backend/src/modulos/reportes/acceso-asistencia.ts`). Los cuatro piden alcance `TODO` y el permiso del dato de
  su pantalla: `AUTORIZAR_CLASES_PARTICULARES` (R10), `CONFIGURAR_PLANES_HORARIOS_AFORO` (R11), `EXCEPCIONES_ADMINISTRADOR` (R13; hasta la 039a, `AJUSTAR_MONTO_COBRO`) y
  `REGISTRAR_DIAS_CIERRE` (R15). En la matriz, todos son solo del administrador: la secretaria, el entrenador y el alumno
  reciben 403. El periodo sigue el criterio 11: R10 y R15 admiten `hasta` futuro, como mucho hoy + 12 meses − 1 día (DT-12 de
  la 034); R13 no admite fechas futuras; R11 es siempre el mes de hoy, y sus `mes`, `desde` y `hasta` responden 400 (DT-34).
- **Lecturas por módulo dueño**, exportadas por su `index.ts` (DT-35):
  - `clases-particulares/lectura.ts`: el listado de la 016 con su último pago, sin el tope de 500 (R10).
  - `recuperables/lectura.ts` y `recuperables/lectura-agenda.ts`: las habilitaciones de la 018a y las agendadas de la 018b,
    con sus estados (R13).
  - `auditoria/lectura-reportes.ts`: solo `MATRICULA_MONTO_AJUSTADO` y `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA`, por rango, sin
    exponer la tabla de auditoría (R13).
  - `matriculas/lectura-reportes.ts`: el cobro, su plan y su primer mes para cada ajuste de monto (R13; desde la 039b, antes la matrícula).
  - `asistencia/lectura-por-rango.ts`: `leerAsistenciasEnOtroHorario` (R13).
  - `clases/lectura-vigentes.ts` (hasta la 038b; ese archivo ya no existe): `leerClasesVigentesDelMes`, las clases vigentes del mes
    con su aforo y su entrenador. R11 y el dashboard (032) la usaban. Desde la 038b, R11 y el dashboard leen la ocupación por día y
    hora con `leerOcupacionDeLaSemana` (`matriculas/ocupacion-semana.ts`).
  - `cierres/lectura.ts`: `leerCierresDelRango` y `leerClasesAfectadasParaReporte`, que cuenta a los alumnos afectados sin sus
    nombres (R15).
- **Dominio** (`backend/src/modulos/reportes/dominio/operacion.ts`, puro). Las cifras de clases particulares con `Decimal`
  (DT-30), la ocupación por clase (hasta la 038b; desde ella, por día y hora, con `ocupados`, `libres` y el porcentaje sobre el cupo de la hora, criterio 37 de 038b), las excepciones ordenadas por fecha,
  hora e id con sus totales por tipo (DT-31) y los totales de los cierres.
- **Exportación** (`backend/src/modulos/reportes/exportacion/documentos-operacion.ts`). Una función por reporte
  (`documentoDeClasesParticulares`, `documentoDeOcupacionDeAforo`, `documentoDeExcepciones` y
  `documentoDeCierresYRecuperaciones`), con sus hojas: «Clases» y «Por entrenador»; «Clases»; «Excepciones» y «Totales»;
  «Cierres» y «Clases afectadas». `exportacion/formato.ts` pone en palabras los estados, los tipos y los motivos. Los cuatro
  salen por el mismo `ExportacionService` que la 034a (DT-5 de la 034).
- **Contratos** (`packages/contratos/src/reportes-asistencia.ts`). Las consultas estrictas y las respuestas de R10, R11, R13 y
  R15.
- **Web** (`frontend/src/modulos/reportes/`). `catalogo.ts` suma los cuatro reportes al grupo «Asistencia y operación»;
  `consulta.ts` define sus filtros; `ResultadoClasesParticulares.tsx`, `ResultadoOcupacionDeAforo.tsx`,
  `ResultadoExcepciones.tsx` y `ResultadoCierresYRecuperaciones.tsx` muestran los resultados; `visor.tsx` pone «Del mes de …»
  en R11, que no tiene periodo.
- **Pruebas.** Unitarias: `backend/src/modulos/reportes/dominio/operacion.test.ts`,
  `backend/src/modulos/reportes/exportacion/documentos-operacion.test.ts` y `packages/contratos/src/reportes-asistencia-034b.test.ts`.
  Integración contra PostgreSQL real: `backend/test/integracion/reportes-asistencia/` (permisos, RLS, aislamiento, datos
  sensibles, cuadre de la ocupación, cierres, excepciones, clases particulares, archivos y la sesión con turno), con el sembrado
  de `backend/test/utilidades/reportes-034b.ts`. Web: `frontend/src/modulos/reportes/ReportesDeAsistencia.test.tsx`. Sin E2E de
  Playwright (DT-20 de la 034).
- **Fuera de esta entrega.** La asistencia de los entrenadores (035) y la auditoría avanzada (036).
- **Deuda** (notas de la 034b en `specs/backlog.md`, letras a a g): los alumnos afectados de R15 en meses cerrados (a), la
  auditoría mal formada de R13 y su `toLowerCase` (b), las dos consultas por cierre de R15 (c), la clave de React por apellidos
  y nombres (d), el Excel de R11 (e), los nombres que R15 lee y descarta (f) y las pruebas de volumen de la 033 en el entorno
  de la nube (g).

## Lo que construye la historia 037a (lote de ajustes, primera entrega)

Sale de `specs/037-ajustes-inscripcion-y-panel/ajustes.md` (cambios 1, 2, 3, 4, 7 y 8; D-43, puntos 1, 3, 4, 11, 18 y 22) y de
`rondas.md`. Tiene dos migraciones: `20261222120000_ficha_medica_opcional` y `20261222120100_eliminar_planes`. La ruta crítica
está en los cambios 4 y 7: los datos médicos y de menores (Ley 29733), la entrada pública de la inscripción y un `DELETE` nuevo
para el rol de la API, que compite con la inscripción.

- **Ficha médica opcional (cambio 4).** `fichas_medicas.tipo_sangre` admite `NULL`, «no lo indicó». `NO_SABE` («No sé») sigue
  siendo una respuesta distinta (DT-1). `fichaMedicaSchema.tipoSangre` es opcional, y `null` responde 400. La fila de la ficha se
  escribe siempre (`inscripciones.service.ts`). `fichaMedicaVisibleSchema.tipoSangre` es `null` si no se indicó, y la ficha del
  entrenador y la de recepción lo muestran como «No registrado» (`DatosMedicos.tsx`). El nombre del contacto admite 121
  caracteres, los de un apoderado completo (DT-3).
- **Contacto del menor (cambio 4).** `validarDatosDeHoy`, con la fecha de Lima, exige `fichaMedica.contactoEmergencia` a una
  persona menor de edad: 400 `SOLICITUD_INVALIDA`, sin escribir nada. La API no copia los datos del apoderado (DT-2); «Es el
  apoderado» es de la web, que los envía al enviar la inscripción.
- **Pasos (cambio 4).** Hasta la 038c, con un menor, el orden era datos → apoderado → ficha → plan → foto → resumen (desde la 038c, «¿A quién inscribes?» va primero; ver la 038c); con un mayor, no hay
  apoderado (`pasosDeInscripcion`, en `campos.ts`). «Saltar este paso» vacía la ficha, con confirmación si había algo escrito, y
  a un menor le marca «Es el apoderado» (DT-4).
- **Eliminar un plan (cambio 7).** `DELETE /api/planes/{id}`, con `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo el administrador),
  responde 204 con `no-store`. En una transacción: el actor vigente; el plan con `FOR UPDATE` (404 si no existe, es de otra
  academia o el id no es UUID); 409 `PLAN_CON_MATRICULAS` si alguna matrícula de cualquier estado lo usa; 409
  `PLAN_EN_CODIGO_DE_DESCUENTO` si un código lo tenía en `plan_ids` (hasta la 039a, que quita los códigos); y si no hay ninguno, el `DELETE` y la auditoría
  `PLAN_ELIMINADO`. Un rechazo no escribe ni audita (`planes.service.ts`).
- **Base y permisos (cambio 7).** La migración `20261222120100_eliminar_planes` da a `aquagestion_app` el `DELETE` sobre `planes`,
  con la política `planes_borrar` de la forma de 001 (`academia_id = app_academia_actual()`). Las llaves de `matriculas` y de `cobros` (esta, desde la 039b) hacia
  `planes` siguen `RESTRICT`: son la última garantía de que no quede una matrícula ni un cobro sin plan. `PRIVILEGIOS_APP`
  (`privilegios-app.ts`) y `scripts/lib/rol-app.mjs` suman `planes|*|DELETE`. `clases` no cambia: sigue sin `DELETE`.
- **Carrera con la inscripción (cambio 7).** Si el plan se borra mientras se registra una matrícula, la llave responde SQLSTATE
  `23503` (`cobros_academia_id_plan_id_fkey`, desde la 039b, que choca primero porque el cobro se inserta antes; antes, `matriculas_academia_id_plan_id_fkey`). La inscripción (pública o desde recepción) y la renovación lo traducen después
  del `ROLLBACK` a 409 `PLAN_NO_DISPONIBLE`, nunca 500 (`restriccionDeLlaveForaneaViolada`, `errorDeEscritura` y
  `errorDeRestriccion`).
- **Descargar mis fotos (cambio 8).** Sin cambios en el servidor: la descarga usa `GET /api/mi-panel/multimedia/{id}/archivo`, la
  ruta de siempre. El ZIP (`mis-fotos.zip`) se arma en el navegador con `fflate`, sin compresión y de tres en tres (DT-8). Sus
  nombres son `AAAA-MM/foto-AAAA-MM-DD-HHMM.jpg`, en hora de Lima, sin nombres, DNI, autor ni ids. Un 404 salta la foto; cualquier
  otro error corta la descarga. El botón solo está en «Mis fotos» (`VisorDeFoto.tsx` con `origen="propio"`).
- **Ingreso y textos (cambios 1, 2 y 3).** El botón «Inscripción» de `PaginaIngresarAcademia.tsx` aparece con la academia cargada
  y lleva a `/a/{nombreCorto}/inscripcion`. El título del paso de datos es «Datos personales del alumno» (`ETIQUETA_PASO`, que
  usan el título y el indicador de avance). El resumen trae el comentario del descuento por hermanos, con el teléfono de la
  academia (`PasoResumen.tsx`).
- **Pruebas protegidas y ronda adversarial.** Los commits «Pruebas protegidas (037a): …» van antes de la implementación: la ficha
  opcional, el borrado de planes, los privilegios de `DELETE` y la excepción a «ninguna tabla tiene DELETE» de la 001. La ronda 1
  del ataque (`rondas.md`) no encontró fallas críticas ni altas. La deuda media o baja está en la nota del lote de
  `specs/backlog.md`: F1, un código de descuento creado a la vez que se elimina uno de sus planes queda con un id sin plan
  (`exigirPlanes` lee sin bloquear), y F2, un código con un solo plan no permite quitarlo. La 039a quitó los códigos de descuento: F1 y F2 quedan cerradas.
- **Lo que todavía no trae.** Un plan con solo una reserva vencida no se puede eliminar: se desactiva (riesgo aceptado).

## Lo que construye la historia 037b (lote de ajustes, segunda entrega)

Sale de `specs/037-ajustes-inscripcion-y-panel/ajustes.md` (cambios 5 y 6; D-43, punto 12) y tiene una migración nueva,
`20261222120200_qr_yape`. La ruta crítica está en el cambio 6: un QR cambiado desvía el dinero, la imagen pública sale con el
token de una solicitud y la tabla es de cada academia (D-23).

- **Orden de la confirmación y del seguimiento (cambio 5, criterios 5.1 y 5.2).** La confirmación (`ConfirmacionInscripcion.tsx`,
  con `DatosParaPagar`) y el seguimiento (`PaginaSeguimiento.tsx` y `VistaSeguimiento.tsx`) ponen el WhatsApp arriba, después el
  Yape y la cuenta bancaria, y luego el monto, la reserva, el código y el enlace. Los datos de pago solo aparecen con la solicitud
  en `PENDIENTE_PAGO` o `PAGO_RECHAZADO`. `SeccionComprobante.tsx` solo tiene ya el formulario del comprobante.
- **WhatsApp (cambio 5, criterio 5.3).** `BloqueWhatsApp` (`seguimiento/EnlaceWhatsApp.tsx`) usa el WhatsApp de comprobantes y, si
  no hay, el teléfono de la academia solo si es un celular (`celularParaWhatsApp`, en `frontend/src/lib/celular.ts`). Con un fijo no
  hay botón, y la página dice «Llama a la academia al …». El mensaje lleva el código, el primer nombre y el monto, y nada más
  (D-34, P6); lo arma `mensajeDeWhatsApp`.
- **Tabla `qrs_yape_academia` (criterios 6.1 y 6.2; `schema.prisma` y la migración).** Una fila por academia, con `academia_id`
  como llave primaria. `clave`, `version`, `ancho`, `alto`, `bytes`, `sha256` y `actualizado_en` describen el QR vigente, y las seis
  columnas del QR están todas nulas o ninguna. La clave es exactamente `academias/{academia_id}/qr-yape/qr-yape-{version}.png`;
  `ancho` y `alto` van de 1 a 1600 (`QR_YAPE_LADO_GUARDADO`, en `packages/contratos/src/qr-yape.ts`), y `sha256` son 64
  hexadecimales. RLS activada y forzada, con políticas de lectura, alta y cambio por academia. `aquagestion_app` tiene `SELECT`,
  `INSERT` y `UPDATE`, sin `DELETE`; `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` lo reflejan. Quitar el QR pone las columnas en
  nulo y deja la fila.
- **Una clase para el logo y el QR (criterio 6.2).** `ImagenDeAcademia` (`configuracion/imagen-de-academia.ts`) hace el flujo de subir
  o cambiar, quitar y consultar: el archivo nuevo se guarda antes de la transacción, la transacción toma el actor vigente y la fila
  con `FOR UPDATE`, escribe la referencia y audita, y el archivo anterior se borra solo después de confirmar. `LogoService` (022a) y
  `QrYapeService` aportan su definición: tabla, carpeta, auditoría y textos.
- **Las rutas.**
  - `GET /api/configuracion/qr-yape` responde `{ qrYape: { ancho, alto, actualizadoEn } }`, o `{ qrYape: null }` sin QR. `PUT`
    responde 200 con el mismo cuerpo. `DELETE` responde 204 y es idempotente: sin QR no escribe ni audita. Las tres piden
    `CONFIGURAR_ACADEMIA` (solo el administrador), y la academia sale siempre de la sesión, como en el logo.
  - `PUT /api/configuracion/qr-yape` recibe la imagen como cuerpo, JPEG o PNG de hasta 5 MB. El lector binario (`esSubidaDeQrYape`,
    en `comun/http/cuerpo-imagen.ts`) comprueba el permiso antes de leer el cuerpo. `recodificarQrYape`
    (`comun/http/recodificar-imagen.ts`) lo guarda como PNG sin pérdida, de como mucho 1600 píxeles de lado mayor sin agrandar,
    aplanado sobre blanco y sin canal alfa, en sRGB, sin metadatos y solo con el primer cuadro.
  - `GET /api/qr-yape` (`qr-yape.controller.ts`) da el PNG de la academia de la sesión a quien cobra: `REGISTRAR_INSCRIPCION_Y_COBRO`
    (administrador y secretaria). Sin QR responde 404 `NO_ENCONTRADO`. Responde `Content-Type: image/png`, `Cache-Control: no-store`,
    `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` y `Content-Disposition: inline;
    filename="qr-yape.png"` (`enviarImagenDelQr`, en `qr-yape.lectura.ts`).
  - `GET /api/a/{nombreCorto}/solicitudes/qr-yape` es pública y recibe el token solo en la cabecera `X-Token-Solicitud`; un
    `?token=` en la dirección se ignora. Responde el PNG solo si el token es de una solicitud de esa academia que puede pagarse en
    este instante (`puedePagarse`, en `inscripciones/estado-visible.ts`: `PENDIENTE_PAGO` o `PAGO_RECHAZADO`, con la misma regla que
    `datosDePago`) y la academia tiene QR. Cualquier otro caso (token inexistente, de otra academia, vencido, confirmado, en
    verificación, sin QR o con un archivo ilegible) es el mismo 404 `NO_ENCONTRADO`. Una academia suspendida responde 403. No escribe
    ni audita, y el token queda redactado en el registro técnico, como en la subida del comprobante.
  - Las dos imágenes salen de `leerImagenDelQr`: si el QR cambió entre leer la clave y leer el archivo, vuelve a leer la clave una vez.
- **Límite público (criterio 6.6).** La regla `qr-yape` de `LIMITES_PUBLICOS` (`modulos/academias/limite-inicio-sesion.ts`) permite 30
  `GET` por minuto por conexión, con su propio contador. `HEAD` cuenta en el mismo, y los rechazos también.
- **Auditoría con huella (criterio 6.2).** `QR_YAPE_ACTUALIZADO` y `QR_YAPE_QUITADO` (entidad `qr_yape_academia`, con la academia
  como id) guardan en `datosAntes` y `datosDespues` `tieneQr`, `ancho`, `alto` y `sha256`, la huella del PNG guardado. Quitarlo deja
  `datosDespues: { tieneQr: false }`. Así queda registrado qué QR había antes, aunque el archivo ya no exista.
- **Aviso en la consulta (criterio 6.7).** `datosDePagoPublicosSchema` (`packages/contratos/src/qr-yape.ts`) suma a `datosDePago` la
  clave `qrYape: true`, solo si la academia tiene QR y la solicitud puede pagarse; si no, la clave no está. La imagen no viaja en la
  consulta: la web la pide aparte, con el token (`useQrDeSolicitud`).
- **Dónde se ve en la web.** `frontend/src/modulos/qr-yape/` tiene `ImagenQr`, `BotonQrDeRecepcion`, `api.ts` y `hooks.ts`;
  `useImagenDeObjeto` revoca la URL al salir y no guarda nada en la caché ni en el almacenamiento del navegador. La imagen se vuelve a
  pedir con cada respuesta nueva de la consulta: el QR visible es siempre el que acompaña al número y al titular. En Configuración,
  `SeccionQrYape.tsx` (con `DialogoQuitarQrYape.tsx`) va debajo del formulario y antes del logo. En la confirmación y el seguimiento,
  `DatosDePago.tsx` muestra el QR con «Guardar imagen del QR» y, si hay titular, la frase de Yape. En recepción,
  `DialogoRegistrarComprobante`, `DialogoRenovar` y `DialogoCobrarClase` piden la imagen una vez, cuando Yape está elegido
  (`useQrDeRecepcion`), y muestran «Mostrar QR de Yape» (`BotonQrDeRecepcion`), que la abre a pantalla completa.
- **Semilla.** `delfines` tiene un QR de ejemplo de 600 × 600 píxeles que dice que no sirve para pagar (`backend/prisma/seed.ts`).
  Se agrega solo si la academia nunca tuvo una fila de QR, así que repetir `npm run db:preparar` no vuelve a poner uno que el
  administrador quitó o cambió. `tiburones` queda sin QR.
- **Pruebas.** Los commits «Pruebas protegidas (037b): …» van antes de la implementación. Las de integración están en
  `backend/test/integracion/qr-yape/`; las de la web, en `frontend/src/modulos/seguimiento/QrDeYape.test.tsx`,
  `frontend/src/modulos/configuracion/SeccionQrYape.test.tsx` y `frontend/src/lib/celular.test.ts`.
- **Lo que todavía no trae.** El sistema no lee el QR que se sube: si la imagen no es un QR de Yape, solo se ve en la vista previa
  antes de guardar. Un administrador puede cambiar el QR por el de otra cuenta; queda auditado con la huella, y la imagen anterior
  no se guarda (riesgos aceptados de la 037).

## Lo que construye la historia 040 (cierre de caja por método y por denominación)

Sale de `specs/040-cierre-caja/spec.md` (criterios 1 a 28; D-43, punto 17 y P8; P-1 a P-3) y de `plan.md` (DT-1 a DT-9). Tiene una
migración nueva, `20261223051812_cierre_por_metodo`. La ruta crítica está en el cierre (qué se guarda, quién cierra y la clave de
idempotencia), en los montos en efectivo y en las lecturas: un resultado `MIXTO` no puede salir como «Cuadra».

- **Columnas de `cierres_caja` (criterio 1, DT-1 y DT-2).** Once columnas `smallint` para el desglose (`moneda_010`, `moneda_020`,
  `moneda_050`, `moneda_1`, `moneda_2`, `moneda_5`, `billete_10`, `billete_20`, `billete_50`, `billete_100` y `billete_200`), cuatro
  `numeric(12,2)` (`declarado_yape`, `declarado_transferencia`, `diferencia_yape` y `diferencia_transferencia`) y `recibido_por`
  (`text`), todas `NOT NULL`. `monto_declarado` y `diferencia` siguen siendo el efectivo. La diferencia total y el resultado no se
  guardan: se calculan de las tres.
- **`CHECK` de la base (criterio 2, P8).** Nuevos: `cierres_caja_desglose_valido` (cada cantidad, de 0 a 9 999),
  `cierres_caja_desglose_cuadra` (`monto_declarado` es la suma del desglose), `cierres_caja_diferencia_yape_cuadra` y
  `cierres_caja_diferencia_transferencia_cuadra` (la diferencia es el declarado menos el esperado de su método) y
  `cierres_caja_recibido_por_valido` (de 3 a 120 caracteres y no solo espacios). Se amplían, con el mismo nombre,
  `cierres_caja_montos_finitos`, `cierres_caja_montos_no_negativos` y `cierres_caja_diferencia_con_observacion`: si una de las tres
  diferencias no es cero, hace falta `observacion`.
- **Privilegios (criterio 3).** RLS, índices, llaves, triggers y `PRIVILEGIOS_APP` no cambian. `aquagestion_app` conserva `SELECT` e
  `INSERT` sobre `cierres_caja`: un `UPDATE` de cualquiera de las columnas nuevas falla con `42501`.
- **Una sola suma (criterio 4, DT-3).** `sumarDesglose(desglose)` (`packages/contratos/src/denominaciones.ts`) suma en céntimos
  enteros (`bigint`) y devuelve un texto con dos decimales. `DENOMINACIONES` es la única lista de las once denominaciones: la usan el
  esquema, la suma y la web. La API convierte el resultado con `aDecimal` (`cajas.service.ts`) y nunca lee un total del cliente.
- **Diferencias y resultado en un solo lugar (criterio 5, DT-4).** `calcularDiferencias(declarado, esperado)`
  (`backend/src/modulos/caja/dominio/esperado.ts`) da la diferencia de cada método, la total y el resultado: `CUADRA`, `SOBRANTE`,
  `FALTANTE` o `MIXTO` («Sobra y falta», con sobrante y faltante aunque la total sea cero). `diferenciasDelCierre` y
  `montosDelCierre` (`backend/src/modulos/caja/dominio/cierre.ts`) arman la parte común del cierre para el detalle, «Tu caja», el
  historial, el resumen del día y R3, así que ninguna lectura calcula el resultado mirando solo el efectivo. La total se muestra,
  pero nunca decide si la caja cuadra. La especificación llama `cierreDeMontos` a esa función; el código la llama `montosDelCierre`.
- **Montos de diez en diez céntimos (criterio 15, P-1 y DT-7).** En los contratos y las interfaces, no en la base.
  `montoEnEfectivoSchema` (`packages/contratos/src/dinero.ts`) lo usan el egreso menor, el ajuste y el pago `DESDE_CAJA`;
  `montoInicialSchema`, la apertura. En el dominio, `validarMonto` con `enEfectivo` (`backend/src/modulos/caja/movimientos.ts`)
  rechaza lo que no es múltiplo de 0.10 antes de tocar la base. `cajas` y `movimientos_caja` no tienen `CHECK` nuevo: el cobro sigue
  siendo siempre sol entero.
- **Cierre (criterios 6 a 11, DT-8).** `cerrar` (`cajas.service.ts`) mantiene el orden y los bloqueos de siempre: actor, caja con
  `FOR UPDATE`, clave, estado, resumen y último movimiento visto. Después suma el desglose, calcula las diferencias contra el esperado
  de los tres métodos leído con la caja bloqueada, exige observación si alguna no cuadra, inserta el cierre, pasa la caja a
  `CERRADA` y audita. Un reintento con la misma clave compara las once cantidades, los dos declarados (`"88"` y `"88.00"` son iguales)
  y el nombre recortado; la observación y `ultimoMovimientoVisto` no cuentan. La aprobación de un Yape bloquea la caja de quien
  aprueba (`registrarIngresoEnCaja`), así que el `CAJA_CAMBIO` cubre también los Yape.
- **Auditoría (criterio 14, RN-22).** `CAJA_CERRADA` guarda el desglose, los tres declarados, las tres diferencias, la total y
  `recibidoPor`, con los montos como texto y con quien cerró como actor. El nombre de quien recibe no aparece en el registro técnico,
  ni en un 400 ni en un 500.
- **Lecturas (criterios 17 a 21).** `GET /api/cajas/{id}`, `/actual` y las respuestas de cierre, egreso y ajuste dan el desglose, los
  tres declarados, las diferencias, el resultado y `recibidoPor`. Las listas (`historial.service.ts`) y el resumen del día
  (`resumen-del-dia.service.ts`) llevan, por caja, los declarados y las diferencias de Yape y transferencia, la total y
  `recibidoPor`; el desglose solo sale en el detalle, «Tu caja» y el PDF. Los totales del día suman lo declarado, las diferencias y
  `cajasConDiferencia` (solo las cerradas). El PDF del cierre (`pdf/cierre-pdf.ts`) suma «Lo que entró por método», la diferencia total
  con el resultado, «Efectivo contado» y «Efectivo recibido por»; el nombre pasa por `textoParaPdf`. R3
  (`reportes/exportacion/documentos.ts`) conserva la hoja «Cajas» y suma la hoja «Cierres», con su fila «Total»: su pantalla no muestra
  quién recibió el efectivo, y el Excel y el PDF sí. R1, R2, R8, R14 y el dashboard no cambian: siguen sumando lo registrado, no lo
  declarado.
- **Web (criterios 22 a 27).** `ConteoDeEfectivo.tsx` cuenta por monedas y billetes con su subtotal, y «Efectivo contado» se suma
  solo. `DialogoCierre.tsx` muestra el esperado de los tres métodos antes de contar, pide los declarados y quién recibe, exige la
  observación si algo no cuadra y, ante `CAJA_CAMBIO`, conserva las cantidades escritas. `montos.ts` da el texto de cada diferencia
  (`describirCierre`) para el historial, «Cajas del día» y R3. `ResultadoDelCierre.tsx` y `CierresDeLaCaja.tsx` comparten
  `DatosDelCierre`, que muestran «Tu caja» y el detalle.
- **Semilla (criterio 28).** `backend/prisma/seed.ts` y `backend/carga/sembrar.ts` crean cierres con desglose, los tres declarados y
  quién recibió (nombres inventados). `delfines` conserva su sobrante de S/ 0.50.

## Lo que construye la historia 042 (edición de los datos del alumno)

Sale de `specs/042-edicion-datos-alumno/spec.md` (D-43, puntos 14 y 4) y tiene una migración nueva,
`20261223054940_edicion_datos_alumno`. La ruta crítica está en el DNI: un DNI que puede cambiar toca la cuenta, las sesiones, la
contraseña, la unicidad, los pagos en marcha y los datos de salud y de menores (Ley 29733).

- **Un DNI ya puede cambiar (D-43, punto 14).** Hasta la 042, el DNI de un alumno no cambiaba (002, 005 y 007 lo daban por
  seguro). Ahora la edición lo cambia en la misma transacción que la cuenta y sube su `version_token`, así que las sesiones de la
  cuenta dejan de valer. No cambian la contraseña, el estado, el token del QR ni su fecha.
- **Privilegios y triggers (criterio 1).** `aquagestion_app` gana `UPDATE` de `alumnos.dni` y de `usuarios.dni`, `nombres` y
  `apellidos`, y nada más (`PRIVILEGIOS_APP`, en `backend/src/infraestructura/prisma/privilegios-app.ts`, y
  `scripts/lib/rol-app.mjs`). Dos triggers `BEFORE UPDATE` limitan ese permiso cuando quien escribe es `aquagestion_app`:
  `alumnos_dni_de_cliente`, en `alumnos`, no deja cambiar el DNI de un `CLIENTE`; `usuarios_identidad_de_alumno`, en `usuarios`,
  no deja cambiar el DNI, los nombres o los apellidos de una cuenta que no es `ALUMNO`, ni el DNI sin subir `version_token`. Los
  dos fallan con 23514 y con su nombre de restricción. Son `SECURITY INVOKER`, con `search_path` fijo y `REVOKE ALL … FROM PUBLIC`.
  El dueño de las tablas no está limitado por ellos.
- **`cambios_datos_alumno`: los valores anteriores y nuevos (criterio 2, D-43).** Una fila por edición, unida a su entrada de
  auditoría (única por academia), con `alumno_id`, `valores_antes` y `valores_despues` (`jsonb`: mapas de campo a valor, como
  `{ "alumno.dni": "…" }`, solo de lo que cambió) y `creado_en`. Llaves compuestas a `academias`, `alumnos` y `auditoria`; RLS
  activada y forzada, con las políticas `cambios_datos_alumno_leer` y `cambios_datos_alumno_crear` por `app_academia_actual()`. La
  aplicación tiene `INSERT` y `SELECT` solo de `id`, `academia_id`, `auditoria_id`, `alumno_id` y `creado_en`: `SELECT *`, leer los
  valores, `UPDATE`, `DELETE` y `TRUNCATE` fallan con 42501. La app la escribe con un `INSERT` sin `RETURNING` (`guardarValores`,
  en `datos-escritura.ts`), y el modelo `CambioDatosAlumno` de `schema.prisma` lleva el aviso de no usar su delegado.
- **Dónde están los valores y quién puede leerlos.** Solo en `valores_antes` y `valores_despues`. Ninguna ruta de la API los
  devuelve, ni la auditoría (`ALUMNO_DATOS_EDITADOS` guarda solo los nombres de los campos, como `alumno.dni`) ni el registro
  técnico. Los pueden leer, desde la base, el dueño de las tablas (el usuario de `DATABASE_URL`, que corre las migraciones) y un
  superusuario. Con RLS forzada, el dueño solo ve las filas de la academia que fija la sesión (`app.academia_id`). La 036 los
  mostrará al administrador con su propio `GRANT`, sin mezclarlos en la lista general, la exportación ni el detalle sin pedirlo.
- **Huella de la versión (DT-4).** `version` no es una columna: es el SHA-256 de los datos editables tal como están guardados
  (`huellaDe`, en `dominio/datos-editables.ts`). Cambia si cambia cualquiera de ellos. `actualizado_en` no sirve: cambia con el
  nivel, la foto o el cierre de mes y daría 409 falsos. Una edición sin cambios responde 200 con `cambios: []`, sin escribir, sin
  auditar y sin cerrar sesiones, aunque la `version` sea vieja.
- **Bloqueos y orden con dos DNI (criterio 17).** `bloquearDnis(tx, dnis)` (`inscripciones/bloqueo-dni.ts`) toma un bloqueo
  consultivo por academia y DNI (`pg_advisory_xact_lock`), ordenados por texto y sin repetir. Es el mismo bloqueo de la inscripción
  pública, la creación de personal, el cobro, la verificación, la renovación y la edición de datos. La edición toma, en una
  transacción y en este orden: el actor y la cuenta del alumno (`bloquearActorVigente`, en una sola sentencia por `id`); los dos
  DNI, el de hoy y el nuevo (`bloquearDnis`); el alumno con `FOR UPDATE` (404 si es `CLIENTE`); y luego las escrituras. Así un
  intercambio de DNI entre dos alumnos no se cruza (sin `40P01`). Si el DNI, la cuenta o su contraseña cambiaron mientras se
  preparaba la edición, se repite hasta tres veces y al final responde 409 `DATOS_CAMBIARON`. Los índices únicos
  `alumnos_academia_id_dni_key` y `usuarios_academia_id_dni_key` son la red: su 23505 se traduce a `DNI_EN_USO` después del
  `ROLLBACK`, según el nombre de la restricción (`RESTRICCIONES_DE_DNI`, en `datos.service.ts`). `DNI_EN_USO` dice en `detalles.en`
  si es `ALUMNO`, `INSCRIPCION` (un cliente, también con la solicitud vencida) o `PERSONAL`, y nunca quién.
- **La cuenta.** `UsuariosService.identidadDelAlumno` (`usuarios/usuarios.service.ts`) es el único `UPDATE` de DNI y de nombres
  fuera de la creación: sube `version_token` si el DNI cambia y pone `debe_cambiar_clave` solo si la contraseña elegida es el DNI
  nuevo. No toca `clave_hash`, `estado`, `intentos_fallidos` ni `bloqueado_hasta`: cambiar el DNI no desbloquea.
- **Restablecer y pagos en marcha.** `restablecer` (`usuarios.service.ts`) calcula el hash del DNI que leyó y, con la fila
  bloqueada, compara el DNI: si cambió, no escribe nada y vuelve a empezar, hasta tres veces. Así nunca queda una cuenta con una
  contraseña que es un DNI que ya no es suyo. `bloquearFilas` (`pagos/bloqueos.ts`), que usan los cobros y las verificaciones de
  pagos, devuelve `null` (404) si el DNI leído no es el del `CLIENTE`, cuyo DNI decide la cuenta que se crea (un trigger garantiza
  que no cambia). Para un alumno lo que importa es el bloqueo de su fila (`FOR UPDATE`): un DNI corregido entre la lectura y el
  bloqueo no da 404.
- **Consentimientos de recepción (P-2, criterio 3).** La migración retira el CHECK `consentimientos_recepcion_solo_imagen`.
  Recepción registra también `DATOS_PERSONALES` y `DESLINDE` cuando un alumno pasa a ser menor (`otorgado_por = APODERADO`,
  `registrado_por` la secretaria, la versión, la IP y la hora), e `IMAGEN` solo si el uso de imagen ya estaba autorizado. El resto
  de la tabla no cambia: sin `UPDATE` ni `DELETE`, y ninguna fila anterior cambia.
- **Menores (criterios 21 a 24, RNF-12).** `reglasDeHoy` (`dominio/datos-editables.ts`) decide con la fecha de hoy en America/Lima:
  un menor lleva apoderado y contacto de emergencia; pasar a ser menor exige `confirmacionDelApoderado` con la versión vigente de
  los textos (con otra versión, 409 `TEXTOS_ACTUALIZADOS`); a un mayor no se le agrega apoderado.
- **Contratos y rutas.** `GET /api/alumnos/{id}/datos` y `PUT /api/alumnos/{id}/datos` (`datos.controller.ts`), con
  `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria; la matriz no cambia) y `Cache-Control: no-store`. Esquemas en
  `packages/contratos/src/datos-alumno.ts`: `datosDelAlumnoSchema` (lectura, estricta), `editarDatosAlumnoSchema` (todas las claves
  obligatorias) y `respuestaEdicionDatosSchema`. Error nuevo: `DATOS_CAMBIARON`.
- **Web.** `frontend/src/modulos/alumnos/`: `PaginaEditarDatos.tsx` (en `/panel/alumnos/:id/editar`), `FormularioDatosAlumno.tsx`
  (tres bloques), `campos-datos.ts` (la forma del cuerpo y las reglas de la web), `AvisoDeDatosGuardados.tsx` (el aviso al volver a
  la ficha) y el botón **Editar datos** de `SeccionFicha.tsx`. La salida con cambios, con el botón de volver, «Cancelar» y «Atrás»,
  la controla `frontend/src/lib/salir-con-cambios.ts`. Lo escrito nunca va a la dirección ni al almacenamiento del navegador.
- **Pruebas.** Los commits «Pruebas protegidas (042): …» van antes de la implementación. Las de integración están en
  `backend/test/integracion/datos-alumno/`; las de dominio, en `backend/src/modulos/alumnos/dominio/datos-editables.test.ts`; las de
  la web, en `frontend/src/modulos/alumnos/EditarDatos.test.tsx`, y el E2E, en `e2e/pruebas/editar-datos-alumno.spec.ts`. Ronda
  adversarial: una, sin críticas ni altas (`rondas.md`).
- **Lo que todavía no trae.** Editar a quien todavía no paga (P-1: se corrige al confirmar el pago, o se cancela la solicitud y se
  inscribe de nuevo); ver el historial de valores en pantalla (036); unir dos registros de la misma persona; liberar el DNI de una
  inscripción que nunca se pagó; los datos del personal (`/panel/usuarios`); avisar a la familia del cambio.

## Lo que construye la historia 038a (día y hora del alumno)

Sale de `specs/038-cupo-por-hora/spec.md` (criterios 1 a 15, con el 13 b de la ronda 1; D-43, puntos 9, P3 y P4) y de `plan.md`
(DT-2 a DT-5 y DT-10). Es la primera de las tres entregas de la 038 y cambia el modelo de la matrícula: el horario guarda día,
hora y nivel, y la clase se busca al leer. En esta entrega no cambian el cupo (sigue por clase, con `aforo`) ni los contratos de entrada
(`claseIds`); eso llegó con la 038b y la 038c (ver «Lo que construye la historia 038b», más abajo). Migración `20261223120000_horario_de_matricula`, sin variables nuevas.

- **Tabla `matricula_horarios`** (criterios 1 y 13 b). Reemplaza a `matricula_clases`, que se borra con sus triggers y funciones.
  Una fila por día y hora del horario de la matrícula: `dia_semana` (de 1, lunes, a 6, sábado), `hora_inicio` (un bloque de
  06:00 a 20:00), `nivel` (el del alumno cuando se escribió), `agregada_en` (nula en la inscripción y en la renovación) y
  `nivel_desde` (cuándo cambió el nivel de la fila; nulo si nunca cambió). La llave primaria son `academia_id`, `matricula_id`,
  `dia_semana` y `hora_inicio`; la compuesta apunta a `matriculas`, y hay un índice por (`academia_id`, `dia_semana`,
  `hora_inicio`). RLS activada y forzada, con sus políticas por academia. `aquagestion_app` tiene `SELECT`, `INSERT`, `DELETE` y
  `UPDATE` de `nivel` y `nivel_desde`. El trigger `matricula_horarios_solo_matricula_abierta`, con el mismo `FOR SHARE` que el
  de 010c, rechaza con 23514 agregar, quitar o cambiar una fila si la matrícula no está `RESERVADA` ni `VIGENTE`.
- **Vista `horarios_con_clase`** (criterio 2). Una fila por cada fila del horario, con `clase_id` y `entrenador_id`, o nulos si no
  hay clase unida. La clase unida es la clase activa del mismo nivel, día y hora, vigente en el mes de la matrícula (la regla de
  031a, `claseVigenteEnMes`), y hay como mucho una (el índice único del bloque, de 004). Va con `security_invoker = true`: la RLS
  de las tablas vale para quien consulta. La unión exige la misma academia, así que un horario nunca se une a una clase de otra,
  tampoco leído por el dueño de las tablas.
- **La regla** (criterio 3): una clase se busca con `horarios_con_clase`, nunca por un id guardado en la matrícula. Por eso una
  clase creada después se une sola en la siguiente lectura, sin escribir en la matrícula.
- **Sesión con nivel y hora** (criterio 6). `asistencias` e `inasistencias` guardan `nivel` y `hora_inicio`: las de la clase o las
  del horario, y en una recuperación de cierre, las de la recuperación. `clase_id` admite nulos en `inasistencias` y en la
  asistencia de un horario sin clase. Una asistencia de grupo exige matrícula, nivel y hora; una particular lleva los tres en nulo
  (CHECK de coherencia).
- **Faltas únicas por hora** (criterio 6). La falta es única por alumno, fecha y hora (`inasistencias_una_por_hora_key`), en vez de
  por alumno, clase y fecha, porque sin clase esa unicidad no existía. La tarea de faltas registra también la de un horario sin
  clase (criterio 8). Los triggers de cierre comparan con `hora_inicio` de la fila, así que valen también sin clase.
- **Lo registrado no cambia** (criterio 9; DT-5). Crear o cambiar una clase no reescribe asistencias ni faltas: la historia queda
  con la clase que tenía ese día.
- **Por qué la clase se calcula y no se guarda** (DT-2). Guardar el id de la clase obligaba a actualizar todas las matrículas de su
  bloque al crearla, con las mismas carreras que tienen las inscripciones; la vigencia por mes habría que unirla o soltarla mes a
  mes; y una inscripción pública tendría que escribir clases. Calculada, la inscripción solo escribe su horario y no hay nada que
  sincronizar. El riesgo aceptado: un mes pasado muestra la clase que hoy cumple nivel, día, hora y vigencia, como ya pasa con el
  entrenador (012, DR-4).
- **Días y horas** (criterio 14; P3). Planes y clases son de lunes a sábado (días de 1 a 6). Los bloques de hora de `planes`,
  `clases` y `recuperaciones_cierre` van de 06:00 a 20:00 (el último termina a las 21:00); las franjas de `cierres` van de 06:00 a
  21:00 (`cierres_franja_valida`); y una clase particular empieza entre las 06:00 y las 20:30, en pasos de 15 minutos, y termina a
  más tardar a las 21:00. El contrato responde 400 y la base lo rechaza con 23514. Un plan tiene de 1 a 6 veces por semana. En
  domingo, una clase particular responde 400 en `fecha`, y una recuperación de cierre, 409 con `motivo` `DOMINGO`; un cierre de
  todo el día sí se acepta y no afecta a nada. La migración se detiene si hay domingos en clases, planes, clases particulares o
  recuperaciones, y no los convierte ni los borra (DT-10): la base de desarrollo se recrea (ver la guía de Windows).
- **Consumidores** (criterios 3 a 12). Leen la vista o el horario: la ocupación y la prioridad (`matriculas/ocupacion.ts`); las
  escrituras de inscripción, renovación, horario y nivel, que guardan día, hora y nivel; el marcado (`asistencia/lectura.ts`, donde
  la sesión es la fila del horario); otro horario (`asistencia/lectura-autorizacion.ts`); las faltas (`asistencia/faltas.service.ts`);
  los cierres (`cierres/lectura.ts`, con `horariosSinClase`); el entrenador (`alumnos/alumnos-del-entrenador.ts`, con
  `entrenador_id`); R4 (`asistencia/lectura-por-rango.ts`, por clase o nivel, fecha y hora); y el carnet, el seguimiento, la
  bandeja, el ticket, el panel del alumno, las mensualidades y R7, con `id` nulo donde no hay clase. Un alumno que solo tiene
  horarios sin clase no sale en el panel de ningún entrenador (criterio 11).
- **Lo que no trajo la 038a (hoy resuelto).** En esta entrega la API todavía no creaba un horario sin clase: lo sembraban las pruebas
  y la semilla (`plan.md`, sección 3). La inscripción seguía pidiendo `claseIds`, así que el alumno solo se inscribía en clases
  existentes. Eso lo cambió la 038b: el alumno elige un día y una hora, y puede inscribirse sin clase (ver más abajo).
- **Ronda 1 del ataque adversarial** (`specs/038-cupo-por-hora/rondas.md`). Una falla alta, F1: al cambiar de nivel conservando día
  y hora, el alumno podía heredar recuperaciones de cierre de su clase nueva. La resuelve el criterio 13 b, con `nivel_desde`.
  F2 (baja) la resuelve la 038b; quedan de deuda F3 y F4 (bajas), en la nota de la 038 de `specs/backlog.md`.
- **Pruebas.** La vista y el cambio de nivel con recuperaciones tienen pruebas de integración en
  `backend/test/integracion/dia-y-hora/`; los contratos de horas y días, en `packages/contratos/src/dia-y-hora-038-protegido.test.ts`.

## Lo que construye la historia 038b (cupo por hora)

Sale de `specs/038-cupo-por-hora/spec.md` (criterios 16 a 43; la regla de conteo vigente es la del criterio 30 b, de las rondas 1 a 3 del ataque; D-43, punto 9, y P-1 y P-2) y de `plan.md` (DT-3, DT-6, DT-7 y DT-9). Es la segunda de las tres entregas de la 038: el cupo deja de ser de cada clase y pasa a ser de la hora. `cupos_por_hora` es a la vez el dato y el bloqueo, y todas las vías escriben el `horario` (día y hora) en vez de `claseIds`. Migración `20261223123500_cupos_por_hora`, sin variables nuevas. La 038c (el formulario, con «¿A quién inscribes?») va en su propia entrega y no está en esta.

- **Tabla `cupos_por_hora`** (criterio 16). Una fila por academia y hora: `academia_id`, `hora_inicio` (un bloque de 06:00 a 20:00) y `cupo`, de 1 a 500 o nulo. Nulo quiere decir cerrada, y una hora sin fila también está cerrada: todas las horas nacen cerradas, y nadie puede inscribirse hasta que la academia escribe sus cupos. La RLS está activada y forzada. `aquagestion_app` tiene `SELECT` e `INSERT`, y `UPDATE` solo de `cupo`, `actualizado_por` y `actualizado_en`, sin `DELETE`: la fila es también el bloqueo, así que nunca se borra. `clases` pierde la columna `aforo`, con su `CHECK` y su privilegio.
- **Leer y escribir los cupos** (criterios 17 y 18). `GET /api/configuracion/cupos-por-hora` responde las 15 horas en orden, con `horaInicio`, `horaFin`, `cupo` (o nulo) e `inscritos`. `PUT` recibe `{ cupos: [{ horaInicio, cupo }], confirmarCupoMenor? }`, de 1 a 15 horas sin repetir, y escribe solo esas, todo o nada. El orden es: actor vigente, el consultivo `cupos-por-hora:{academia}` (para que dos `PUT` a la vez se ordenen), `bloquearHorasParaCupo`, contar, escribir y auditar. Sin cambios, responde 200 sin escribir ni auditar. Solo lo puede hacer el administrador (`CONFIGURAR_PLANES_HORARIOS_AFORO`; la matriz de permisos no cambia). El Superadmin no entra (D-29), y `?academiaId=` no cambia nada.
- **Bajar el cupo o cerrar una hora** (criterio 19). Si el cupo nuevo queda por debajo de los inscritos de esa hora, o la hora se cierra o se abre con menos lugares que inscritos, responde 409 `CUPO_MENOR_QUE_INSCRITOS` con `detalles.horas` (todas las que fallan) y no escribe nada. Con `confirmarCupoMenor: true` guarda, y la auditoría lleva `inscritos` y `confirmacion`. Después nadie pierde su lugar: sigue marcando, sus pagos se aprueban y sus faltas se registran. Nadie nuevo entra a esa hora por ninguna vía hasta que la ocupación baje del cupo. Subir un cupo abierto, aunque siga por debajo de los inscritos, no quita nada y no pide confirmar.
- **Bloqueo por hora** (criterio 20; DT-3). `bloquearHorasParaCupo(tx, horas)`, en `backend/src/modulos/clases/cupo.ts`, es una sola sentencia que bloquea con `FOR UPDATE`, ordenadas por hora, las filas de esas horas, y devuelve el cupo de cada una (0 si no hay fila o está cerrada). Toda operación que ocupa, libera o mueve cupo la llama una sola vez, con todas sus horas, antes de contar y de leer «ahora». Dos transacciones con `[07, 18]` y `[18, 07]` terminan las dos.
- **Ocupación y prioridad por hora** (criterios 21 y 22; `matriculas/ocupacion-por-hora.ts`). La ocupación de un día y una hora en el mes X son las matrículas que ocupan con ese día y esa hora en su horario, de cualquier nivel y plan, más el mayor número de extras de un mismo día de X que cae en ese día de la semana, desde hoy. Las clases particulares no cuentan. Las reservas para M+1 son por día y hora, sin importar el nivel, el plan ni si hay clase (D-06). Las funciones son `contarOcupacionPorHora`, `contarOcupacionDeLaHoraElDia`, `contarReservasDePrioridadPorHora`, `cuposParaInscripcionNueva` (lo que queda libre para alguien nuevo, con las reservas restadas) y `contarInscritosPorHora` (la mayor ocupación de la hora entre sus seis días y los meses desde el actual). Cuentan sin bloquear: quien llama ya bloqueó.
- **Extras y afectados de un cierre** (criterios 21 y 30 b; P-1). Por cada día y hora cuentan las recuperaciones agendadas `AGENDADA`, las asistencias `FUERA_HORARIO` y, por cada recuperación de cierre vigente de ese día, los alumnos afectados de su clase. Su única definición está en `extrasSql`, que usan todas las vías. Un alumno cuenta una sola vez por fecha y hora. Los afectados de una recuperación cuyo cierre es de M+1 son, mientras M+1 no empieza, los que ya tienen matrícula de M+1 en esa clase cerrada y los titulares de esa clase que aún no renuevan (sus reservas de su día y hora, con el nivel actual de la clase). Un titular que renueva su propio día y hora no recibe `SIN_CUPO` por esa recuperación. En el cambio de horario o de nivel de quien ya tiene la matrícula de ese mes, sí cuentan.
- **Una sola sentencia después de bloquear** (criterio 30 b). Toda vía lee matrículas, reservas y extras en una sola sentencia, después de bloquear. Así, un alumno que pasa de una cuenta a otra en ese instante (se rechaza su pago, renueva) nunca queda fuera de todas.
- **Excepción del envío público** (DT-6 de 010d). El envío público lee «ahora» y valida el mes elegido antes de bloquear las horas. Es una excepción conservadora heredada de 010d: el resto de las vías bloquean primero y leen «ahora» después (criterio 20).
- **Un solo contrato de horario** (criterios 23 a 25). `horarioElegidoSchema` (`packages/contratos/src/horario.ts`) es una lista de 1 a 6 `{ diaSemana, horaInicio }`, con un elemento por día y sin días repetidos. Reemplaza a `claseIds` en la cotización, el envío, la renovación (cotización, efectivo y comprobante), el cambio de horario y el de nivel; un cuerpo con `claseIds` responde 400. `validarHorario` exige tantos días como veces por semana, dentro de los días y franjas del plan (409 `SELECCION_NO_VALIDA`). `SIN_CUPO` lleva `detalles.horas`, en el orden pedido, y una hora cerrada también da `SIN_CUPO`.
  - En el formulario público, sin sesión de recepción, dos horas distintas dan 409 `SELECCION_NO_VALIDA` en `inscripcion.horario`, con el mensaje «Elige una sola hora para todos los días.», y no escriben nada. Con sesión de `ADMIN` o `SECRETARIA` de la academia, se permiten horas distintas por día.
  - `GET /api/a/{nombreCorto}/inscripcion?mes=` trae `horas`: por cada día y hora abierta, `cuposRestantes` (también con 0). Ya no trae `clases` ni datos de entrenador u ocupación. Funciona sin ninguna clase creada: con cupos y un plan, la inscripción se acepta, se paga y queda «Sin entrenador asignado».
- **Pago después de un rechazo** (criterio 26). Pagar o subir otro comprobante de una solicitud rechazada vuelve a pedir el cupo de sus horas: sin lugar, 409 `SIN_CUPO` sin pago, archivo, caja ni auditoría. Que su clase esté inactiva o fuera de vigencia ya no lo impide.
- **Renovación, cambio de horario y de nivel** (criterios 27 y 28). Las ofertas traen `horas` con `diaSemana`, `horaInicio`, `horaFin`, `cuposRestantes` (sin contar su propio lugar) y `conPrioridad`, solo de los días y franjas del plan. En el cambio de horario, el cupo se comprueba solo en las horas que entran; las que se quedan no, aunque estén cerradas o pasadas de cupo. Un cambio de nivel con `horario` deja las filas con el nivel nuevo, y conservar los mismos días y horas nunca responde `SIN_CUPO`.
- **Recuperación agendada y otro horario** (criterio 29; P-2). Siguen dándose en una clase con entrenador y exigen lugar en la hora de esa clase ese día: la ocupación del día tiene que ser menor que el cupo (con las reservas, si es de M+1). Una hora cerrada da `SIN_CUPO`. Por ahora, no se recupera una clase ni se asiste en otro horario en una hora sin clase con entrenador: se elige una clase, como antes.
- **Recuperación de un cierre** (criterio 30; P-1). Asignar o cambiar la recuperación de una clase exige que sus alumnos afectados quepan en la hora de destino ese día: ocupación del día (sin contar esta recuperación) más afectados, menor o igual que el cupo (con las reservas, si es de M+1). Si no, 409 `SIN_CUPO`, sin escribir. Desde ahí cuenta como extra. Cambiarla por lo mismo que ya tiene responde 200 sin escribir. La operación toma `bloquearHorasParaCupo` después del consultivo de cierres.
- **Clases sin aforo** (criterio 31). Crear, crear en lote y editar una clase ya no llevan `aforo` ni `confirmarAforoMenor` (400 si vienen), y las respuestas no lo traen. Una clase se puede crear en una hora cerrada o llena, y no da cupo. El `PATCH` toma primero la hora de la clase y después su fila.
- **Último cupo a la vez** (criterio 32). Con un lugar libre en (lunes, 07:00), por cada par de estas vías entra exactamente una y la otra recibe `SIN_CUPO`, sin 500 ni `40P01`: inscripción pública, inscripción en recepción, renovación en efectivo, renovación con comprobante, cambio de horario, cambio de nivel con horario, cobro tras un rechazo, comprobante tras un rechazo, recuperación agendada, asistencia en otro horario y recuperación de cierre. Las pruebas comprueban en `pg_locks` que las dos esperan.
- **Orden de bloqueos** (criterio 33). Actor (`usuarios`), consultivo de cierres, consultivos de la conexión y del DNI, `alumnos`, `solicitudes_inscripcion`, `cobros` (desde la 039b), `matriculas`, `pagos`, `clases_recuperables`, `cupos_por_hora` (con `bloquearHorasParaCupo`), `clases`, `inasistencias` y, al final, la caja (`descuentos`, hasta la 039a). Las demás tablas de cada operación conservan el lugar que tenían en su historia.
- **Auditoría** (criterio 34). `CUPOS_POR_HORA_ACTUALIZADOS` (entidad `cupos_por_hora`, con el id de la academia, el actor y la IP; `datosAntes` y `datosDespues` solo con las horas que cambiaron). `MATRICULA_HORARIO_CAMBIADO` lleva `{ horario: [{ diaSemana, horaInicio, nivel }] }` antes y después en el cambio de horario y de nivel; la inscripción y la renovación, `horario`. Un rechazo no audita.
- **Lecturas por hora** (criterios 35 a 39).
  - **Dashboard**: `ocupacion.horas` reemplaza a `ocupacion.clases`. Trae, por día y hora abiertos (o cerrados con gente), `cupo`, `ocupados` y `libres`, sin nombres ni entrenadores. Cada hora enlaza a sus alumnos.
  - **R4** (reportes de asistencia): las sesiones y `porClase` siguen por clase, sin cupo ni porcentaje. El bloque nuevo `porHora` trae, por día y hora, los días con sesiones (`fechas`), el cupo actual, los `asistentes`, el `promedioPorFecha` y el `porcentajeOcupacion`. Con un filtro por clase, nivel o entrenador, y para el alcance `SUS_CLASES`, `porHora` y el porcentaje son `null`.
  - **R11 «Ocupación por hora»**: la misma ruta (`ocupacion-aforo`) y el mismo nombre técnico (DT-9), pero filas por día y hora, con `cupo`, `pagados`, `reservados`, `extras`, `ocupados`, `libres` y `porcentajeOcupacion`. Los filtros son `diaSemana` y `horaInicio`. En el mismo instante, cada fila cuadra con el dashboard y con `GET /api/clases/ocupacion`.
  - **`GET /api/clases/ocupacion`** (solo `ADMIN`): responde `{ mes, horas, clases: [{ claseId, inscritos }], sinClase }`. `sinClase` son los horarios sin entrenador desde M, con sus meses y la mayor cantidad de alumnos.
  - **Lista de alumnos por clase**: el filtro `horario: { diaSemana, horaInicio, nivel? }`, excluyente con `claseId`, muestra un grupo sin entrenador (con nivel) o toda la hora (sin nivel). El filtro de clases suma los grupos «Sin entrenador asignado», con `id` nulo. Permisos y aislamiento, los de la 025.
- **Web** (criterios 40 a 42).
  - En Configuración, solo para el administrador, «Cupos por hora»: una tabla de 06:00 a 21:00 con «Hora», «Cupo» (vacío = «Cerrada») e «Inscritos». La ayuda dice: «El cupo es de toda la piscina en esa hora, igual de lunes a sábado, para todos los niveles y planes. Una hora sin cupo está cerrada.». Solo se envían las horas cambiadas. Si el cupo nuevo queda por debajo de los inscritos, el aviso «El cupo es menor que los inscritos» dice qué horas y cuántos, y añade «Nadie pierde su lugar; no entrarán nuevos hasta que se libere cupo.».
  - Sin ningún cupo escrito, Configuración, Planes y Clases muestran «Falta escribir los cupos por hora: nadie puede inscribirse.», con el enlace «Escribir los cupos».
  - En Clases, la grilla (de lunes a sábado, de 06:00 a 21:00) muestra cada bloque como «{ocupados} de {cupo}» o «Cerrada», y los grupos como «{Nivel} · Sin entrenador asignado · {n} alumnos», con «Crear clase», que abre el formulario con nivel, día y hora puestos. El formulario ya no pide aforo.
  - En el paso del plan, primero se eligen los días del plan y después una sola hora. Con los días incompletos, las horas esperan («Elige primero tus {n} días.»). Una hora llena en cualquiera de los días elegidos sale como «Llena». Un plan sin horas abiertas muestra «Este plan no tiene horarios abiertos por ahora.», con el teléfono de la academia. Con sesión de recepción aparece «Horas distintas por día», también en renovar, cambiar horario y cambiar nivel.
- **Códigos y contrato.** `CUPO_MENOR_QUE_INSCRITOS` (409, nuevo) reemplaza a `AFORO_MENOR_QUE_INSCRITOS`, que desaparece. `SIN_CUPO` cambia sus `detalles` (`horas`). Esquemas nuevos: `cuposPorHoraSchema`, `guardarCuposPorHoraSchema` y `horarioElegidoSchema`; se retiran `claseIdsSchema`, `clasePublicaSchema` y los límites de aforo. El permiso es el mismo, `CONFIGURAR_PLANES_HORARIOS_AFORO`.
- **Semilla y carga** (criterio 43). `delfines` tiene cupo 30 en las horas de 08:00 a 19:00, las que usan sus planes y clases, y una alumna de ejemplo sin entrenador (Camila Huaman Torres, DNI `20000005`, con el plan de 3 veces por semana a las 08:00). `tiburones` no tiene ninguna hora abierta. La semilla solo escribe las horas que no tienen fila (no pisa lo que la academia cambió) y no deja auditoría. Los datos de carga (`backend/carga/sembrar.ts`) también siembran cupos por hora.
- **Riesgos aceptados** (de la spec).
  - Dos inscripciones del lunes y del martes a las 07:00 se esperan unos milisegundos, porque la fila de bloqueo es por hora. Con el volumen medido en la 026, no pesa.
  - Un alumno nuevo que entra a una clase cuya recuperación de cierre todavía no ha pasado también va a esa recuperación, y la fecha puede pasar del cupo. El detalle del cierre muestra cuántos van.
  - Una recuperación de un cierre de M+2 en adelante no cuenta a nadie aún, porque no se sabe quién irá ese mes. Al abrir ese mes conviene revisar el detalle del cierre.
  - La clase no se guarda en la matrícula: un mes pasado muestra la clase que hoy cumple nivel, día, hora y vigencia (criterio de la 038a).
  - El cupo de hoy mide también el pasado en R4, porque no hay historial de cupos.
  - Todas las horas nacen cerradas: una academia que no escriba sus cupos no recibe inscripciones, y la web lo avisa.
- **Fuera de alcance** (de la spec). Cupos distintos por día de la semana, por nivel, por plan o por fecha; un historial de cupos; que las clases particulares ocupen cupo; cambiar el nivel, el día o la hora de una clase creada (DR-4 de 004). Lo que sigue: la 038c (el formulario) y la 039 (varios meses, precio fijo, cierre en línea desde el día 15 y quitar los códigos).
- **Pruebas.** Las pruebas protegidas de la 038b están en `backend/test/integracion/cupos-por-hora/`, `backend/test/integracion/dia-y-hora/`, `backend/test/integracion/reportes-asistencia/` y `frontend/src/modulos/configuracion/CuposPorHora.test.tsx`, junto con las de cada historia que cambió.

## Lo que construye la historia 038c (formulario de inscripción)

Sale de `specs/038-cupo-por-hora/spec.md` (criterios 44 a 52; D-43, puntos 2, 5 y 8) y de `rondas.md` (ronda 1). Es la tercera entrega de la 038: el formulario público empieza por «¿A quién inscribes?», ya no tiene el paso «¿Desde cuándo?», el mes se elige dentro del paso del plan y se ven todos los planes. No hay migraciones, tablas, privilegios, paquetes ni variables nuevas. Toca `packages/contratos/src/inscripcion.ts`, `backend/src/modulos/inscripciones/` (la lectura del formulario, la cotización y el envío) y `frontend/src/modulos/inscripcion/` (los pasos, el paso del plan y el borrador).

- **Contrato de los planes** (criterio 44). `planDeInscripcionSchema` (`packages/contratos/src/inscripcion.ts`) es `planPublicoSchema` más `vigenciaInicio` (fecha o nulo) y `meses` (los meses `AAAA-MM` en que se puede elegir, en orden). Es el tipo de `planes` en `respuestaFormularioInscripcionSchema`. `planPublicoSchema` sigue para la oferta de la renovación, que no cambia.
- **Qué planes trae el formulario** (criterio 44). `GET /api/a/{nombreCorto}/inscripcion` trae todos los planes `VIGENTE` y `PROGRAMADO` de hoy en Lima, tengan o no clases u horas abiertas. Nunca trae los vencidos ni los desactivados. Con `?mes=` los planes son los mismos: lo único que depende del mes son las `horas`, y un mes que no es de inscripción trae `horas: []`.
- **`meses` con la misma regla que la cotización y el envío** (criterio 44). `meses` sale de `vigenteEnElMes` (`inscripciones.service.ts`): para M, el plan tiene que estar vigente hoy; para M+1, el día 1 de ese mes; solo cuentan los meses de inscripción de hoy (`mesesPermitidos`, con la apertura de la 031b). La cotización y el envío llaman a la misma función desde `planDisponible`. Así, un mes que está en `meses` no responde `PLAN_NO_DISPONIBLE`, y uno que no está, sí. Un mes que no es de inscripción responde `MES_CAMBIO`, como antes. `fechaDelPlan` se quitó.
- **Orden de los pasos** (criterio 45). `pasosDeInscripcion` (`campos.ts`): con un menor, `quien → apoderado → datos → ficha → plan → foto → resumen`; con un mayor, lo mismo sin `apoderado`. «¿A quién inscribes?» solo ordena los pasos: la respuesta no se envía ni se guarda en la base, y la edad la decide la fecha de nacimiento.
- **Coherencia con la fecha** (criterio 46). Al salir de «Datos personales del alumno», la web compara la respuesta con la fecha de nacimiento y con el `hoy` que da la API, no con el reloj del navegador. Si no cuadra, no avanza y muestra `AvisoDeEdad`: «Según la fecha de nacimiento, es mayor de edad.», con «Corregir la fecha» o «Inscribir como mayor de edad» (esta cambia `quien` y pide otra vez los consentimientos), o «…es menor de edad: se inscribe con su apoderado.», con «Agregar al apoderado» (conserva lo escrito). El resumen lo vuelve a comprobar antes de enviar. La API sigue decidiendo por la fecha.
- **El DNI del apoderado** (criterio 47). Un DNI igual al del apoderado se avisa en el campo del alumno, en el paso de datos («Este DNI es el del apoderado…»). Un 400 de la API en `apoderado.dni` lleva al paso del apoderado (`pasoDeCampo`).
- **Plan, mes, días y hora** (criterio 48; `pasos/PasoPlan.tsx` y `pasos/CampoMes.tsx`, que sustituye a `pasos/PasoMes.tsx`). El paso pide, en orden, nivel, plan, mes, días y hora. Todos los planes se ven. Los que no aplican al nivel salen desactivados («Para Intermedio y Avanzado»), y los que no tienen meses, también: «Se podrá elegir desde el {fecha}», o «Desde {mes}» si empiezan después (`motivoNoElegible`, en `campos.ts`). La fecha de «Se podrá elegir desde el» es la más temprana que la web conoce: el inicio del plan, o el día en que abre M+1 si el plan ya rige el 1 de ese mes y abre antes. El mes se pregunta solo si el plan tiene dos («Diciembre, desde hoy» o «Enero completo») y no marca ninguno; con uno, lo muestra. Cambiar de mes pide las horas de ese mes y conserva el plan, los días y la hora si siguen libres.
- **Errores** (criterio 49). `MES_CAMBIO`, `PLAN_NO_DISPONIBLE`, `SELECCION_NO_VALIDA`, `SIN_CUPO` y `SIN_CLASES_EN_EL_MES` vuelven al paso del plan, con su mensaje. `MES_CAMBIO` reinicia el mes, el plan y el horario («Cambió el mes desde que empezaste la inscripción. Elige otra vez el plan y el horario.»). `SIN_CUPO` quita las horas llenas y dice cuáles («Se llenó: …»).
- **Cuándo se revisa lo elegido, y por qué nunca se elige por la persona** (criterio 48; `PaginaInscripcion.tsx`, `revisarLoElegido`). Lo elegido (plan, mes, días y hora) se revisa contra la oferta solo desde el paso del plan en adelante: el plan, la foto y el resumen. Antes, nada cambia solo. Se revisa cuando llega una oferta nueva, cuando cambian los meses o las horas del mes, o cuando cambia el paso. Mientras se cotiza o se envía, se espera y se revisa al terminar. Lo que ya no vale se quita. Si el plan ya no se ofrece, la página vuelve al paso del plan con «El plan que elegiste ya no se puede elegir. Elige otro plan y su horario.»; si el mes ya no vale, con «El mes que elegiste ya no está disponible. Revisa el mes y el horario.»; si la hora se llenó, con «El horario que elegiste ya no está disponible. Revisa y elige otra vez.». Nunca se elige otra hora ni otro mes en lugar de la persona: si el mes ya no vale, queda vacío, y si una hora se llena, se quita. La única excepción es la hora única: si ya están todos los días del plan y solo queda una hora abierta para ellos, esa hora va marcada sola (`conUnicaHora`), porque no hay nada que elegir. La razón es que pague lo que eligió (DR-5 de 010d): una oferta nueva no puede cambiarle el mes ni la hora sin que lo sepa.
- **Borrador versión 3** (criterio 50). `VERSION_DEL_BORRADOR` es 3. Guarda, además de lo de antes, la respuesta de «¿A quién inscribes?», el mes, los días y la hora. Un borrador de la versión 1 o 2 se descarta. Al restaurar, con la oferta cargada y sin aviso (`recuperarBorrador`, `conSeleccionVigente`, `sinHorasLlenas`): un plan que ya no está, no es del nivel o no tiene meses se quita con su mes y su horario; un mes que ya no es del plan se quita; una hora llena también. Un paso que ya no existe cae en «Datos» (`pasoRestaurado`). No guarda la foto, el comprobante, la cotización, el código de descuento, el token ni los consentimientos.
- **Lo que no trae.** La fecha «Se podrá elegir desde…» puede no ser la primera real en planes que empiezan del 28 al 31 o que duran pocos días, porque la web no recibe el fin de la vigencia (deuda B2 de la ronda 1, en `specs/backlog.md`).
- **Pruebas.** Las protegidas de la 038c están en `backend/test/integracion/inscripciones/planes-publicos-038c.test.ts`, `packages/contratos/src/planes-publicos-038c-protegido.test.ts` y en `frontend/src/modulos/inscripcion/` (`Inscripcion.test.tsx`, `Borrador.test.tsx`, `campos.test.ts`, `borrador.test.ts` e `IndicadorDeAvance.test.tsx`). El arnés de carga (k6) y el sembrador de capturas eligen un plan que se pueda elegir en el mes.

## Lo que construye la historia 041a (ficha limitada y aprobaciones)

Sale de `specs/041-entrenador-aprobaciones/spec.md` (D-43, punto 16, P6 y P7) y tiene una migración nueva, `20261223161512_propuestas_del_entrenador`. La 041b (fotos con aprobación) va después, con sus propias migraciones. La ruta crítica está en lo que ve el entrenador (datos de salud y de menores, Ley 29733), en que lo pendiente nunca se mezcla con lo confirmado y en el aislamiento entre academias.

- **Alumno visible frente a alumno de sus clases (DT-3).** `leerAlumnoVisible` (`backend/src/modulos/alumnos/alumno-visible.ts`) decide si un alumno es visible para el entrenador: de la academia de la sesión y no `CLIENTE` ni `INACTIVO`, también el de mensualidad vencida. La ficha, las evaluaciones, la recomendación, los comentarios y «Mis propuestas» lo usan. El horario, la asistencia y las clases de la ficha siguen con `leerAlumnosDelEntrenador` (012; desde la 038a, sobre los horarios de la matrícula, ver «Lo que construye la historia 038a»): una lista vacía significa «no es de sus clases», no un error.
- **`evaluaciones` solo tiene lo confirmado (DT-1, DT-2).** Cada versión que envía el entrenador es una fila de `propuestas_evaluacion`, que no cambia después de escribirse (`PENDIENTE`, `CONFIRMADA`, `RECHAZADA`, `REEMPLAZADA`). Tiene llaves compuestas, RLS forzada, un trigger que solo deja los cambios de estado permitidos, ningún `DELETE` y, para la aplicación, un `UPDATE` limitado al estado, la resolución, la anulación (en los comentarios) y `actualizado_en`. Hay como mucho una `PENDIENTE` por alumno, mes y entrenador. Confirmar copia la versión que se leyó, por su id, no la última.
- **Propuestas y comentarios.** Un comentario (`comentarios_alumno`) tiene de 3 a 1 000 caracteres, una `clave_idempotencia` única por entrenador y los estados `PENDIENTE`, `CONFIRMADA`, `RECHAZADA` y `ANULADA` (esta última con quién, cuándo y el motivo). Un entrenador tiene como mucho 10 comentarios pendientes por alumno (`LIMITE_DE_COMENTARIOS`). Lo pendiente de otro entrenador no se muestra (DT-6); la familia y el personal solo ven lo `CONFIRMADA`.
- **Bandeja y resolución.** `GET /api/aprobaciones?tipo=NIVEL|EVALUACION|COMENTARIO` (`aprobaciones/bandeja.service.ts`) lee en `REPEATABLE READ` hasta 200 de cada tipo, por su índice parcial de pendientes, con `hayMas` y `totales`. Aprobar y rechazar pasan por una sola función (`aprobaciones/resolucion.ts`), que responde `{ id, estado }`. Una resolución sobre algo que ya no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`, sin escribir ni auditar. Los cambios de nivel conservan sus rutas (`/cambios-de-nivel`) y su auditoría, con el permiso nuevo.
- **Orden de bloqueos (F-1).** Toda resolución toma primero al entrenador y a quien resuelve, en una sola sentencia ordenada por id (`bloquearActorVigente`); después el alumno con `FOR UPDATE`, la propuesta con `FOR UPDATE`, «ahora», las comprobaciones y las escrituras, y la auditoría. La evaluación del entrenador pasa de `FOR SHARE` a `FOR UPDATE`, como la recomendación, así que las escrituras del mismo alumno se ordenan. Sin ese orden, aprobar una evaluación a la vez que programar una clase particular o desactivar al entrenador daba `40P01`.
- **Inventario y permisos.** La matriz (`packages/contratos/src/permisos.ts`) tiene 29 filas: `VER_FICHA_ALUMNO` del entrenador pasa a `DATOS_LIMITADOS`; `EDITAR_RENDIMIENTO`, a `CON_APROBACION`; y nace `APROBAR_PROPUESTAS`, con `TODO` para `ADMIN` y `SECRETARIA`. El inventario de escrituras del entrenador (`PERMITIDAS_AL_ENTRENADOR`, criterio 9 de la 012) suma `POST /api/mis-alumnos/buscar` y `POST /api/mis-alumnos/:id/comentarios`, y nada más. Las rutas nuevas llevan `Cache-Control: no-store`, y `/aprobaciones` y `/mis-propuestas` están en `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`).
- **Buscador y su límite (DT-5).** `BusquedaDelEntrenadorService` (`alumnos/busqueda-del-entrenador.service.ts`) lee `id`, nombres, apellidos, nivel y fecha de nacimiento de los alumnos visibles (nunca el DNI ni un teléfono) y compara en memoria con `coincidePorNombre` de la 025: tienen que estar todas las palabras del texto, sin distinguir mayúsculas ni tildes. El texto tiene de 3 a 60 caracteres y al menos una palabra de 3 letras. Devuelve como mucho 20 alumnos y `hayMas`, sin páginas ni total. El límite es de 30 búsquedas por minuto y usuario, con `ThrottlerStorage` (clave `buscar-alumnos:{usuarioId}`), antes de la base; al pasarlo responde 429 `DEMASIADAS_SOLICITUDES`. El límite vive en la memoria de cada proceso. El texto va en el cuerpo, no en la dirección ni en el almacenamiento del navegador. La normalización (`comun/busqueda/normalizar.ts`) pliega solo `áéíóúüñ`: es el límite de F-3.
- **Registro de consulta (P-2).** Cuando un entrenador abre la ficha de un alumno que no es de sus clases, `registrarConsultaDeFicha` (`panel-entrenador/registro-de-consulta.ts`) escribe `FICHA_CONSULTADA` (entidad `alumno`, sin datos del alumno): como mucho una por entrenador, alumno y día de Lima, con un bloqueo consultivo. Si la auditoría falla, la ficha no se entrega. Solo cubre la ficha: las evaluaciones y los comentarios del entrenador no escriben esta entrada (la observación de la ronda 1 está en `rondas.md`).
- **Web.** `frontend/src/modulos/aprobaciones/` (`PaginaAprobaciones` en `/panel/aprobaciones`, `TarjetaDeAprobacion`, `ComparacionDeEvaluacion`, `DialogoConMotivo` y `EstadoDePropuesta`, que muestra los estados de todo lo que envía el entrenador), `comentarios/` y `panel-entrenador/` (`PaginaMisAlumnos` en `/panel/mis-alumnos`, `BuscadorDeMisAlumnos` y `MisPropuestas`). `/panel/cambios-de-nivel` redirige a `/panel/aprobaciones`.
- **Lo que todavía no trae.** Las fotos con aprobación (041b). La deuda de la 041a está en `specs/backlog.md`: F-2 (la regla del reenvío, criterios 13 y 27) y F-3 (acentos ajenos al español en el buscador).

## Lo que construye la historia 039a (precio fijo y descuento manual)

Sale de `specs/039-cobro/spec.md` (criterios 1 a 14; D-43, puntos 10, 11 y 13). Es la primera de tres entregas (039a, 039b y 039c). Tiene una migración, `20261224060000_precio_fijo`, que borra los códigos de descuento y agrega quién ajustó un monto y cuándo. La ruta crítica está en el cálculo del cobro, en quién puede cambiar un monto, en el aislamiento de R9 y en la idempotencia de la renovación con ajuste.

- **Un solo cálculo del total (criterios 1 y 2).** `totalDelCobro({ precioPlan, meses, montoAjustado })` (`backend/src/modulos/matriculas/dominio/cobro.ts`, función pura con `Decimal`) es el único cálculo del total: el precio del plan por los meses, redondeado hacia arriba al sol entero una sola vez, o el monto ajustado (un entero de 1 a 99999). Lanza `RangeError` si el precio tiene más de dos decimales, si los meses no van de 1 a 12 o si el ajuste no es válido. En la 039a se llama siempre con `meses: 1`. Cotizar, inscribir y renovar la usan. El precio no depende del día: la matrícula nace con todas las clases del plan (`clases_totales`) y con la fecha de hoy como inicio. `clasesRestantes` solo informa; si no queda ninguna fecha del horario en el mes, responde 409 `SIN_CLASES_EN_EL_MES` (criterio 5).
- **Después de crear la matrícula, el total sale de lo guardado (criterio 4).** `totalGuardado` (y `totalGuardadoDeLaFila`, para las filas que llegan de la base) toma `monto_calculado` y `monto_ajustado`. Lo usan el cobro en efectivo, el comprobante, el seguimiento y el panel de solicitudes; el ticket muestra el monto del pago, que es ese mismo total. Nadie vuelve a calcular con el precio del plan. Si el monto que trae la persona no coincide con ese total, la API responde `MONTO_CAMBIO` o `MONTO_DISTINTO` con el total vigente, sin escribir.
- **Quién ajusta (criterios 8 y 9).** `AJUSTAR_MONTO_COBRO` es de `ADMIN` y `SECRETARIA`. `EXCEPCIONES_ADMINISTRADOR`, solo de `ADMIN`, es el permiso de R13. La matriz sigue con 29 filas: sale `CREAR_CODIGOS_DESCUENTO` y entra este (`packages/contratos/src/permisos.ts`). `POST /api/solicitudes/{id}/ajuste-monto` (`pagos.controller.ts`, `cobros.service.ts`) acepta `montoAjustado` (entero de 1 a 99999) y `motivo` (de 3 a 200 caracteres) solo en `PENDIENTE_PAGO` o `PAGO_RECHAZADO`. Toma primero al actor y después las filas del cobro, en el mismo orden que el cobro; no toca la caja ni el cupo. Guarda `monto_ajustado`, `motivo_ajuste`, `ajustado_por` y `ajustado_en`, que son quién y cuándo del último cambio. Si el monto y el motivo son los que ya tiene, no escribe ni audita. Cada cambio audita `MATRICULA_MONTO_AJUSTADO` con `datosAntes` y `datosDespues` de `{ montoAjustado, total }`. La secretaria puede cambiar un ajuste del administrador y al revés; la auditoría guarda todos.
- **Ajuste al renovar (criterios 10 y 11).** `renovacion/efectivo` y `X-Renovacion-Datos` (el comprobante) aceptan `ajuste: { montoAjustado, motivo }`. `exigirPermisoDeAjuste` (`mensualidades/nucleo.ts`) lo comprueba antes de abrir ninguna transacción: sin `AJUSTAR_MONTO_COBRO`, 403 `SIN_PERMISO`, aunque la persona pueda cobrar; sin motivo, 400. El total es el ajuste, y es lo que se compara con `montoMostrado` o `monto`. La auditoría `RENOVACION_REGISTRADA` lleva `montoCalculado` y `total` siempre, con ajuste o sin él; con ajuste se escribe además `MATRICULA_MONTO_AJUSTADO`, con el motivo, el monto calculado y el ajustado. La idempotencia la decide `decidirLaClave` con `esElMismoPedido`: la misma clave y los mismos datos (alumno, mes, plan, horario, monto, motivo del ajuste y, en el comprobante, fecha y número de operación) responden 200 con `repetida: true`, sin otro pago, otro movimiento ni otra auditoría. Con la misma clave y otro monto, otro motivo o sin el ajuste, 409 `CLAVE_YA_USADA`.
- **Reportes (criterios 12 y 13).** R9 «Ajustes de monto» (`GET /api/reportes/ajustes-de-monto`, con `/xlsx` y `/pdf`; `reportes.controller.ts`) es solo de `TODO` (`acceso.ts`). Sus cobros salen de `cobrosAjustadosDesde` (`caja/lecturas-por-rango.ts`), la misma consulta que usa R1: los ingresos con pago confirmado cuya matrícula tiene `monto_ajustado`, por la fecha de la caja en que entraron. `ajustadoPor` es quien hizo el último cambio de esa matrícula. R1 y R9 suman con `dominio/ajustes.ts` (`totalesDeAjustes`, `armarAjustesDeMonto`), así que el bloque `ajustes` de R1 y los totales de R9 coinciden. El Excel tiene las hojas «Por persona» y «Ajustes». R1 perdió el filtro `codigo` (400 si viene). `opciones.ajustadores` lista a quien hizo algún ajuste de la academia (vacío para la secretaria). R13 (`asistencia/reportes-operacion.service.ts`, `leerExcepciones`) lee cada `MATRICULA_MONTO_AJUSTADO` de la auditoría: un ajuste por cada vez que se hizo, esté pagado o no, también los de las renovaciones.
- **Web (criterios 8 y 14).** «Ajustar el monto» aparece en las solicitudes pendientes de pago (`solicitudes/PaginaSolicitudes.tsx`, `solicitudes/DialogoAjustarMonto.tsx`). «Cambiar el monto» aparece al renovar, con `ResumenDelAjuste` («Precio … · Rebaja … · Total …») (`mensualidades/AjusteDeMonto.tsx`, `mensualidades/DialogoRenovar.tsx`). No quedan pantalla, ruta ni permiso de códigos. En el resumen del formulario público, «Pagas el mes completo y recibes las N clases del plan» y, si en el mes quedan menos fechas de su horario que clases, cuántas quedan (`inscripcion/pasos/PasoResumen.tsx`).
- **Migración (criterio 6).** `20261224060000_precio_fijo` se detiene si hay matrículas, con «Recrea la base de desarrollo» (DT-9: no convierte datos). Borra la tabla `descuentos` con su trigger, sus políticas y la función `descuentos_planes_de_la_academia`, el tipo `tipo_descuento`, y las llaves y el índice de `matriculas` que usaban el descuento. De `matriculas` quita las columnas del descuento, `es_proporcional` y `clases_por_mes_plan`, y el CHECK de clases pasa a `clases_totales >= 1` con `clases_usadas` entre 0 y `clases_totales`. Agrega `ajustado_por` (llave compuesta a `usuarios`), `ajustado_en` y el CHECK `matriculas_ajuste_completo`: los cuatro datos del ajuste van juntos o no van, y el monto es un entero de 1 a 99999. Da a `aquagestion_app` el `UPDATE` de `ajustado_por` y `ajustado_en`. Prisma no conoce los CHECK ni los privilegios: van a mano en la migración.
- **Privilegios (`scripts/lib/rol-app.mjs`).** `PRIVILEGIOS_APP` gana el `UPDATE` de `ajustado_por` y `ajustado_en`, y pierde todo lo de `descuentos`; la API tiene la misma lista en `backend/src/infraestructura/prisma/privilegios-app.ts`. `PRIVILEGIOS_POR_RETIRAR`, en el mismo archivo, reúne lo que la app podía hacer con `descuentos` y con `descuento_id`, `descuento_tipo` y `descuento_valor`. `db:crear` corre antes de migrar, así que una base de una versión anterior todavía lo tiene: `scripts/crear-bases.mjs` lo acepta solo en ese paso, porque la migración lo quita. La API revisa con `PRIVILEGIOS_APP` después de migrar y no lo acepta.
- **Semilla.** No crea códigos. Trae en `delfines` una renovación con rebaja de ejemplo: la mensualidad del mes en curso de la alumna sin entrenador, con S/ 100.00 y el motivo «Rebaja de ejemplo por hermanos», cobrada en efectivo en la caja de la administradora de ejemplo (`backend/prisma/seed.ts`).
- **Lo que todavía no trae.** Vender varios meses y los meses futuros (039b y 039c): la 039b deja listo el modelo de cobros de varios meses, pero la API todavía vende un mes; la venta llega con la 039c. No hay rebaja automática por pagar varios meses ni por hermanos: son ajustes a mano. No hay tope para las rebajas de la secretaria (D-43 no lo pide; R9 es el control). La web no ofrece ajustar una solicitud con pago rechazado, aunque la API lo permite (como en la 007b).
- **Pruebas.** Las protegidas de la 039a son los commits «Pruebas protegidas (039a): …», que van antes de cada implementación.

## Lo que construye la historia 039b (un pago para varios meses, modelo)

Sale de `specs/039-cobro/spec.md` (criterios 15 a 27; D-43, punto 6) y de `specs/039-cobro/plan.md`, sección 2 (DT-2, DT-3, DT-9 y DT-10). Es la segunda de las tres entregas de la 039. Tiene una migración, `20261224120000_cobros`, que crea la tabla `cobros` y cambia `matriculas` y `pagos`. La ruta crítica está en que el dinero de un pago de varios meses cuadre, en que cada mes tenga su lugar y en el aislamiento entre academias.

**La regla central: el dinero está en el cobro; el mes, en la matrícula.** El precio, el monto calculado, el ajuste y la solicitud son del cobro. Cada matrícula es un mes, con su horario, sus clases y su estado. **La API todavía vende un solo mes:** los cobros que crean la web y la API son de un mes; los de varios meses los siembran las pruebas. Vender varios meses llega con la 039c.

- **Tabla `cobros`** (criterio 15). Una fila por cobro: `alumno_id`, `plan_id`, `solicitud_id` (nula en una renovación), `anio` y `mes` (el primero), `meses` (de 1 a 12), `precio_plan`, `monto_calculado`, el ajuste (`monto_ajustado`, `motivo_ajuste`, `ajustado_por`, `ajustado_en`) y las fechas. Tiene RLS activada y forzada, con las políticas `cobros_leer`, `cobros_crear` y `cobros_modificar` (la forma de 001) y sin política de `DELETE`. La aplicación tiene `SELECT` e `INSERT`, y `UPDATE` solo de las columnas del ajuste y de `actualizado_en`. CHECK: `meses` de 1 a 12; `monto_calculado` es `ceil(precio_plan × meses)`, una sola vez (`cobros_monto_calculado`); el ajuste está completo o no existe, y es un entero de 1 a 99999. Una solicitud tiene como mucho un cobro (índice único por academia y solicitud).
- **Un cobro está completo o no existe** (criterio 16). El disparador de restricción diferido `cobros_completos` se revisa al confirmar la transacción: el cobro tiene exactamente `meses` matrículas, una por mes, seguidas desde su primer mes, del mismo alumno, plan y academia (llave compuesta `matriculas (academia_id, cobro_id, alumno_id, plan_id) → cobros`). Se revisa al insertar o cambiar un cobro o su solicitud, y al insertar una matrícula o cambiar su `cobro_id` o su `reserva_vence_en`. Solo un cobro con solicitud tiene matrículas con vencimiento: una renovación nunca es una reserva de 24 horas. Un cobro de noviembre a febrero cruza el año. Con una matrícula de menos o de más, un mes salteado, otro plan u otro alumno, la base responde `23514` o `23503`; con un mes repetido, `23505`. Es `SECURITY INVOKER`, con `search_path` fijo.
- **Un pago es de un cobro** (criterio 17). `pagos.cobro_id` reemplaza a `pagos.matricula_id`. Un pago es de un cobro o de una clase particular, nunca de los dos ni de ninguno (`pagos_de_cobro_o_clase_particular`, `23514`). Como mucho hay un pago abierto (pendiente o confirmado) por cobro (índice único parcial `pagos_un_abierto_por_cobro`, `23505`). El número de operación, la transición única de un pago y «confirmado ⇔ su movimiento de caja» no cambian.
- **Qué se borra** (DT-3). `pagos.matricula_id` y `matriculas.solicitud_id`, en vez de conservarlos con la primera matrícula: una consulta que los siga usando falla al ejecutarse, en lugar de dar un resultado a medias. De `matriculas` se borran también `precio_plan`, `monto_calculado` y las columnas del ajuste; `matriculas.cobro_id` es obligatoria.
- **Periodo** (criterio 18; DT-10). Lo que es de un cobro muestra `periodo: { desde, hasta, cantidad }`, con `desde` y `hasta` en `AAAA-MM` (con un mes, son iguales; `periodoSchema` está en `packages/contratos/src/periodo.ts`). Lo ven la cotización, la renovación registrada, el seguimiento, el panel de solicitudes, la bandeja de pagos, el ticket y los reportes de dinero (R2, R8 y R9), y el correo dice el periodo. Lo que es de un mes concreto (el listado de mensualidades, el horario, R4, R5 y R7) sigue con `mes`.
- **Un pago en una sola lectura** (criterio 27). Un pago se une con su cobro (`pagos.cobro_id`), con la solicitud (`cobros.solicitud_id`) y con sus meses (las matrículas del cobro): una fila por pago. Se sabe si fue en línea cuando la solicitud no tiene `registrada_por` y el pago no tiene `registrado_por`. Es lo que necesita la 044; esta historia no crea su ruta ni su reporte.
- **Caja y reportes** (criterio 26). El ingreso de un cobro entra entero, una sola vez, el día de la caja en que entró. R1, R2 y el cierre de caja lo suman así (`caja/lecturas-por-rango.ts` une `pagos` y `cobros`: una fila por ingreso), y R1 sigue cuadrando con el resumen del día. R13 lista el ajuste de un cobro una vez, no una por mes.
- **Quién lee qué** (`plan.md`, sección 2).
  - Cobro, aprobación, rechazo, cancelación y ajuste (`pagos/bloqueos.ts`, `pagos/cobros.service.ts`, `inscripciones/solicitudes.service.ts`): bloquean la solicitud, el cobro, todas sus matrículas y sus pagos.
  - Confirmación (`pagos/confirmacion.ts`): activa todas las matrículas del cobro y pasa la solicitud a `CONFIRMADA`. Un `ALUMNO_VENCIDO` pasa a `ALUMNO_ACTIVO` si uno de los meses del cobro es el mes en curso.
  - Cupo (`pagos/cupo.ts`, el cobro en efectivo, el comprobante y el de recepción): revisa el lugar de todos los meses del cobro. Si alguno está lleno, `SIN_CUPO` con sus meses; es todo o nada.
  - Estado de la solicitud (`inscripciones/estado-visible.ts`): une por cobro, y decide el primer mes.
  - Panel de solicitudes, seguimiento y bandeja: una fila por solicitud, con las clases y el horario del primer mes.
  - Límite de cinco solicitudes por conexión (`inscripciones.service.ts`): cuenta solicitudes (`count(DISTINCT s.id)`), no matrículas.
  - Mensualidades (`mensualidades/lectura.ts`, `nucleo.ts`): el pago de cada mes sale del cobro de ese mes.
  - Faltas y asistencia (`asistencia/faltas.service.ts`, `asistencia/lectura.ts`): unen el pago por `cobro_id`. Las faltas se registran en cada mes.
  - Caja (R1, R2 y R9, `caja/lecturas-por-rango.ts`) y reportes (`matriculas/lectura-reportes.ts`, `auditoria/lectura-reportes.ts`): leen `cobros`. La auditoría del ajuste tiene entidad `cobro`.
  - Carnet (`alumnos/dominio/matricula-del-carnet.ts`): la matrícula de hoy; si no hay, la próxima pagada; si tampoco, la última pasada.
  - Cierre de mes (`mensualidades/cierre-de-mes.service.ts`): mira cualquier mes desde M (ver abajo).
  - Borrar un plan (`planes.service.ts`): las llaves de `cobros` y de `matriculas` hacia `planes` son `RESTRICT`.
- **Orden de bloqueos** (criterio 27; `plan.md`, secciones 2 y 3). Cobrar, aprobar, rechazar, cancelar y ajustar toman las filas en este orden: `usuarios` (el actor, con `bloquearActorVigente`), el bloqueo consultivo del DNI, `alumnos`, `solicitudes_inscripcion`, `cobros`, `matriculas` (todas las del cobro, por id), `pagos`, las horas de cupo (`bloquearHorasParaCupo`, en una sola llamada con las de todos los meses) y, al final, la caja de quien cobra y el ticket. El ajuste toma las mismas filas, sin horas ni caja. La cancelación toma alumno, solicitud, cobro, matrículas y pagos, y después las horas. Como todas siguen el mismo orden, dos operaciones sobre el mismo cobro esperan una a la otra y no se cruzan.
- **Cierre de mes desde M** (criterio 24). El cierre finaliza las matrículas `VIGENTE` de los meses anteriores a M. Un `ALUMNO_ACTIVO` pasa a `ALUMNO_VENCIDO` si no tiene ninguna matrícula `VIGENTE` de un mes desde M, y un `ALUMNO_VENCIDO` pasa a `ALUMNO_ACTIVO` si tiene una de M. Quien pagó cualquier mes desde M sigue `ALUMNO_ACTIVO` (antes, solo M y M+1). El cierre del 01/02 a las 00:00 de Lima finaliza solo enero. La asistencia, el descuento de clases y las faltas siguen por matrícula y mes: lo que cambia es de dónde sale el pago, que es el cobro.
- **Auditoría sobre el cobro** (criterios 18 y 19). El ajuste (`MATRICULA_MONTO_AJUSTADO`, también al renovar) tiene entidad `cobro` y el id del cobro; sus `datosAntes` y `datosDespues` son `{ montoAjustado, total }`, y la acción conserva su nombre. Confirmar un pago (`PAGO_REGISTRADO` o `PAGO_APROBADO`) lleva el `cobroId` y el `periodo`. La solicitud creada y la renovación registrada siguen con `mes`.
- **Migración `20261224120000_cobros`** (DT-9). No convierte datos: se detiene si hay matrículas, con «Recrea la base de desarrollo», y el mensaje cita la guía de Windows, historia 039b. Crea `cobros` con sus políticas, privilegios y CHECK; quita de `matriculas` y de `pagos` lo que se mueve, y agrega `matriculas.cobro_id` y `pagos.cobro_id`. Prisma no conoce los CHECK, las políticas, los disparadores ni los privilegios: van a mano en la migración. Solo se revierte a mano y sin datos.
- **Pruebas.** Las utilidades `backend/test/utilidades/cobros.ts` y `cobros-sql.ts` siembran cobros de uno, dos, tres y doce meses. Las protegidas de la 039b están en `backend/test/integracion/cobro-039b/` y en los commits «Pruebas protegidas (039b): …».
- **Lo que todavía no trae.** Vender varios meses y los meses futuros: el periodo elegible, la racha, el día 15, las aperturas que se quitan y la liberación de meses son de la 039c.

## Estructura de carpetas

```
piscina/
├── .claude/
│   ├── agents/                   Roles de la metodología
│   ├── hooks/preparar-sesion.mjs Prepara cada sesión en la nube
│   └── settings.json
├── .github/
│   ├── workflows/ci.yml          Revisión automática: Linux con PostgreSQL real, integración en 6 trabajos, Windows y pruebas protegidas
│   └── pull_request_template.md
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/           Incluyen las políticas RLS por academia
│   │   └── seed.ts               Datos inventados: 2 academias de ejemplo, sus usuarios, planes, clases, solicitudes (una con un ajuste de monto), la caja cerrada de `delfines`, una renovación con rebaja de ejemplo (039a; hasta entonces, dos códigos de descuento) y sus dos clases particulares de ejemplo, un cierre de ejemplo (el feriado del 18/01/2027), su recuperación y una clase recuperable de ejemplo (018a) y su recuperación agendada de ejemplo (018b), y tres pagos a un entrenador de ejemplo (019)
│   ├── src/
│   │   ├── main.ts · app.module.ts
│   │   ├── comun/                Guards de rol, decorador de academia, filtros de error, dinero y fechas en Lima
│   │   ├── infraestructura/
│   │   │   ├── prisma/           Cliente que fija la academia en cada transacción (RLS)
│   │   │   ├── almacen-archivos/ Interfaz + disco local
│   │   │   ├── correo/           Interfaz, envío desactivado (por defecto, 028) y envío simulado (solo desarrollo y pruebas)
│   │   │   └── reloj/            Hora actual inyectable, para probar bordes de horario
│   │   └── modulos/
│   │       ├── academias/        Alta de academias, Superadmin; la dirección pública del logo (022a, `logo-publico.controller.ts`)
│   │       ├── salud/            `GET /api/salud` (000) y `GET /api/salud/correo` (028, `correo.controller.ts`)
│   │       ├── autenticacion/ · usuarios/ · auditoria/ · configuracion/ (022a: el logo, `logo.controller.ts` y `logo.service.ts`; 037b: el QR de Yape, `qr-yape.controller.ts`, `qr-yape.service.ts` y `qr-yape.lectura.ts`, y la clase común `imagen-de-academia.ts`)
│   │       ├── planes/ · clases/ · matriculas/ · inscripciones/ · caja/ · pagos/ · alumnos/ (022b: el logo del PDF del carnet, `logo-para-carnet.ts`; 025a: `lista.service.ts` y `dominio/lista.ts`; 025b: `clases-de-la-lista.service.ts`) · asistencia/ · panel-alumno/ · panel-entrenador/ · evaluaciones/ · multimedia/ · clases-particulares/ · cierres/ · recuperables/ · pagos-entrenadores/ · dashboard/   (004, 005a, 005b, 006a, 006b, 007a, 007b, 008a, 008b, 009a, 011, 012, 013, 014a, 015, 016a, 017a, 017b, 018a, 018b, 019, 020, 029 y 032; matriculas/ no tiene controlador; caja/ tiene el historial, el detalle y el PDF de la 006b, en `pdf/`)
│   │       │   recuperables/ (018a y 018b; DT-13): `recuperables.module.ts`, `recuperables.controller.ts`, `recuperables.service.ts` (habilitar y anular), `agenda.service.ts` (agendar y cancelar), `cancelar-por-cierre.ts` (un cierre cancela las agendadas de su franja, DT-25), `lectura.ts` y `lectura-agenda.ts` (ficha, panel, escaneo, oferta, detalle y sesiones del día), `errores.ts` e `index.ts`; `dominio/`: `meses.ts`, `estado.ts`, `habilitacion.ts`, `agenda.ts` y `motivo-cancelacion.ts`, puros y con pruebas unitarias
│   │       │   pagos-entrenadores/ (019; DT-12): `pagos-entrenadores.module.ts`, `pagos-entrenadores.controller.ts` y `mis-pagos.controller.ts`, `pagos-entrenadores.service.ts` (registrar y anular), `lectura.ts` (el listado y «mis pagos»), `errores.ts` e `index.ts`; `dominio/`: `periodo.ts`, `descripcion.ts` y `rango.ts`, puros y con pruebas unitarias
│   │       │   asistencia/ (020; DT-4): `autorizacion.controller.ts` (las dos rutas), `autorizacion.service.ts` (el caso de uso y la consulta de las clases en curso), `lectura-autorizacion.ts`, `errores-autorizacion.ts` y `dominio/autorizacion.ts` (`decidirAutorizacion` y `cuposLibres`, puros y con pruebas unitarias)
│   │       └── <modulo>/         Un módulo por área (planes, clases, caja, pagos, asistencia…)
│   │           ├── <modulo>.module.ts · .controller.ts · .service.ts
│   │           └── dominio/      Cálculos puros + sus pruebas unitarias (*.test.ts)
│   ├── test/
│   │   ├── integracion/<modulo>/ Pruebas contra PostgreSQL real
│   │   └── utilidades/           Crear academias y datos de prueba, limpiar la base
│   └── almacenamiento/           Fotos y logos subidos en desarrollo: la carpeta por defecto de `ALMACEN_DIRECTORIO` (ignorado por git)
├── frontend/
│   └── src/
│       ├── main.tsx · App.tsx
│       ├── rutas/                Rutas públicas, rutas por rol y protección por sesión
│       ├── modulos/<modulo>/     Páginas, componentes y hooks de cada área
│       ├── componentes/          Compartidos (DR-15 de la 021: componentes propios, sin shadcn/ui): ui.tsx con la guía de estilo, diseño, tablas, formularios
│       ├── api/                  Cliente HTTP + TanStack Query
│       └── lib/                  Formato de soles, fechas y horas de Lima; `correo.ts` (`useCorreoActivo`, 028) y `logo.ts` (022a)
├── packages/contratos/src/       Esquemas zod y tipos, uno por módulo
├── e2e/                          Playwright: flujos críticos completos
├── scripts/                      En Node: verificar pruebas protegidas, crear bases, etc.
├── specs/
│   ├── _plantillas/
│   ├── backlog.md                Lista ordenada de historias
│   └── NNN-nombre/               spec.md · plan.md · tasks.md
├── docs/                         Requerimientos, decisiones, metodología, arquitectura, guía local para Windows
├── docker-compose.yml            Solo PostgreSQL, para la PC del responsable
├── .env.example                  Sin secretos
├── .gitattributes                Finales de línea LF
├── .nvmrc                        Node 22 LTS
├── package.json                  Workspaces y comandos comunes
├── CLAUDE.md
└── README.md
```

Las pruebas unitarias del dominio van junto al código; las de integración, en `backend/test/`, porque necesitan la
base de datos.

## Desarrollo en la nube y pruebas en Windows (D-26)

|               | Nube (sesiones de Claude)                                            | PC del responsable (Windows)         |
| ------------- | -------------------------------------------------------------------- | ------------------------------------ |
| PostgreSQL    | El instalado en el contenedor (no hay Docker)                        | `docker compose up -d`               |
| Configuración | `.env` con `DATABASE_URL` (dueño) y `DATABASE_URL_APP` (la API)      | El mismo `.env`, con sus valores     |
| Al empezar    | `preparar-sesion.mjs`: enciende PostgreSQL, crea el rol `aquagestion_app` y las bases de desarrollo y de pruebas, instala dependencias y aplica migraciones | `git pull` → `npm ci` → `npm run env:completar` si cambió `.env.example` → `npm run db:migrar` (o `db:preparar`, si la historia crea un rol o una base) → `npm run dev` |

- Node 22 LTS en la nube, en la integración continua y en la PC (`.nvmrc` y `engines`).
- `.gitattributes` fija LF para que Windows no altere los archivos.
- La integración continua también instala y compila en Windows, porque Prisma, `sharp` y `@node-rs/argon2` traen
  binarios distintos por sistema operativo.
- `preparar-sesion.mjs` solo actúa en la nube; en la PC no hace nada.
- La integración continua (`.github/workflows/ci.yml`) tiene seis trabajos de integración del backend, `integracion (1/6)`
  a `(6/6)`, en paralelo y con `--shard` de Vitest (D-31). Cada uno tiene su propio PostgreSQL, así que no comparten base.
  `linux` corre el resto de los proyectos de Vitest, el formato, el lint, los tipos, la compilación y el E2E; `windows`,
  el formato, los tipos, la compilación y las pruebas unitarias; `pruebas-protegidas` verifica el rango de cada PR.
