# 025 · Lista de alumnos con filtros

- **Historias y requerimientos:** HU-13 (hoy, la pantalla «Alumnos y carnets»), HU-11 y 4.5 (estados de la
  mensualidad), HU-18 (horario del entrenador), sección 2.1 (matriz de permisos: «Ver carnet digital y QR», «Ver la ficha
  de sus alumnos», «Ver reportes de asistencia: sus clases»), RN-05, RN-11, RN-18 a RN-21, RN-28, RNF-05, RNF-12; D-14,
  D-23, D-28, D-29, D-31 y **D-35**.
- **Decisiones que esta historia aplica:** las de Bryan del 10/12/2026 (P9 a P14 y P16, nota de la 025 en
  `specs/backlog.md`); las reglas de `docs/arquitectura.md` «Un DNI u otro dato personal se busca con `POST`», la
  definición de «alumno del entrenador» (DR-2 y DT-3 de 012), los estados de la mensualidad (criterio 24 de 010b) y la
  ocupación de una clase (005, 018b, 020). **Cambia la DR-7 de la 012** (por P16: el entrenador ve la asistencia del día).
- **Ruta crítica:** **sí, en las dos entregas.** Una lista de todos los alumnos de la academia con nombres de menores
  (D-35): un error mezcla academias, entrega la lista a quien no debe o deja ver datos protegidos (DNI, salud,
  apoderado). En la 025b, además, el entrenador nunca ve alumnos de clases ajenas.
- **Estado:** aprobada por Bryan (11/12/2026): P-1 a P-6 tal como se propusieron.
- **Entregas (dos PR desde esta carpeta, como la 023):** **025a** (criterios 1 a 24: lista, filtros P9 menos la clase,
  acciones P13) y **025b** (criterios 25 a 40: vista por clase P16, «Ver alumnos (N)» y asistencia del día del
  entrenador). La 025b empieza con la 025a unida.

## Objetivo

Hoy «Alumnos y carnets» solo busca: la secretaria tiene que saber el DNI o el nombre para ver a alguien. Con esta historia
el administrador y la secretaria ven la lista completa de alumnos, ordenada por apellidos y de 50 en 50, la filtran por
nombre o DNI, estado, nivel, estado de la mensualidad y foto, y actúan sobre cada alumno desde su fila (025a). Además ven
quiénes están en cada clase, también quienes tienen el cupo reservado con el pago pendiente, y el entrenador ve en «Mi
horario» quién llegó hoy a sus clases (025b).

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **025a: permisos (1, 2):** solo administrador y secretaria; ni entrenador, ni alumno, ni Superadmin (2.1, D-29).
- **025a: aislamiento entre academias (3):** la academia sale de la sesión y la RLS respalda (D-23, D-28).
- **025a: datos sensibles y de menores (4, 5):** la fila no lleva DNI, salud, apoderado ni contacto, aunque se busque por
  DNI; la lista no escribe ni registra lo buscado (RN-20, RN-21, RNF-05, Ley 29733, D-35).
- **025a: quiénes salen (6):** nunca un `CLIENTE` en la lista general (RN-05).
- **025b: vista por clase (25, 26, 28):** «Pago pendiente» es exactamente el cupo reservado (RN-28) y los ids de otra
  academia no revelan nada.
- **025b: entrenador (32 a 35):** solo sus clases de hoy y sus alumnos; ninguna ruta del personal se le abre (RN-18,
  2.1).

Llevan _(prueba obligatoria)_, sin ser críticos: 7 a 14 (API), 15 a 21 (web, con pruebas de componentes), 22 y 23
(lo existente intacto y E2E); 27, 29 a 31 y 36 a 39. El 24 y el 40 los verifica el revisor.

## Definiciones

- **«Ahora», hoy, mes en curso (M) y mes siguiente (M+1):** los de la 010: `RELOJ.ahora()` y su fecha en America/Lima
  (`hoyEnLima`), sin depender de la zona del proceso ni de la base. M+1 de diciembre es enero del año siguiente.
- **Personal:** las sesiones de academia con rol `ADMIN` o `SECRETARIA` (`VER_CARNET` con alcance `TODO`).
- **Estado del alumno:** `alumnos.estado`: `ALUMNO_ACTIVO` («Activo»), `ALUMNO_VENCIDO` («Vencido», lo pone la tarea del
  cierre de mes) o `INACTIVO` («Inactivo»; hoy ninguna ruta lo pone, P14). `CLIENTE` no es alumno (RN-01, RN-05).
- **Estado de la mensualidad:** el de `elegirMensualidades` (criterio 24 de 010b) para M, con `diasPorVencer` de la
  configuración de la academia (de 1 a 15, 5 por omisión): `AL_DIA` («Al día», lo que P9 llama vigente), `POR_VENCER`,
  `VENCIDO`, `PENDIENTE_VERIFICACION` o `null` («Sin mensualidad»). Es la misma lectura que usan «Mensualidades» (010b) y
  el panel del alumno (011, criterio 10): los tres nunca difieren. Un `INACTIVO` o un `CLIENTE` siempre tienen `null`.
- **Por vencer:** `estaPorVencer` (`mensualidades/dominio/ventana.ts`): hoy está entre el día `último − N + 1` y el último
  del mes, ambos incluidos, y el alumno no pagó M+1.
- **Orden de la lista:** por `apellidos`, después `nombres`, con `Intl.Collator('es')` (como 010b: «Álvarez» junto a
  «Alvarez», «Ñ» después de «N», sin distinguir mayúsculas), y por `id` si empatan.
- **Matrícula que ocupa cupo en una clase y un mes (025b):** la de `contarMatriculasQueOcupan`
  (`matriculas/ocupacion.ts`): de ese mes, con esa clase en `matricula_clases`, y `VIGENTE`, o `RESERVADA` con
  `reserva_vence_en` nula (pago en verificación) o posterior a «ahora» (reserva de 24 horas o hasta fin de mes, D-34).
  Hay como mucho una por persona y mes (`matriculas_alumno_mes_ocupa_cupo_key`).
- **Pago pendiente (025b):** la matrícula que ocupa cupo está `RESERVADA` (P16).
- **Alumno del entrenador y clases del entrenador (025b):** los de la 012 (`leerAlumnosDelEntrenador` y
  `leerClasesDelEntrenador`, `alumnos/alumnos-del-entrenador.ts`), para M.
- **Asistencia de hoy de un alumno en una clase (025b):** la fila de `asistencias` de ese alumno con `clase_id` igual a la
  clase, `fecha` igual a hoy y `tipo` `NORMAL` (puntual o tarde, con su hora de llegada en Lima); si no hay, la falta sin
  cubrir de `inasistencias` con esa clase y esa fecha; si tampoco, «sin registro».

## Criterios de aceptación

### Entrega 025a · Lista con filtros y acciones

#### A. Permisos, aislamiento y datos

1. **Ruta y permiso.** `POST /api/alumnos/lista` lleva `@Permiso('VER_CARNET')` y exige el alcance `TODO` con
   `exigirAlcanceDelCarnet` **antes de validar el cuerpo** (como `POST /api/alumnos/buscar`). El cuerpo es
   `consultaListaAlumnosSchema` (contrato) y responde **200** con `listaAlumnosSchema` y `Cache-Control: no-store`. Con
   sesiones válidas de A: `ADMIN` y `SECRETARIA`, 200; `ENTRENADOR`, 403 `SIN_PERMISO`; `ALUMNO`, 403 `SIN_PERMISO` también
   con un cuerpo inválido o con su propio nombre. Sin sesión, o solo con la cookie del Superadmin (`aq_plataforma`), 401
   `NO_AUTENTICADO` (D-29); con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con A suspendida,
   403 `ACADEMIA_SUSPENDIDA`; una sesión invalidada (`version_token` subido), 401. Orden: sesión → academia → cambio
   obligatorio → permiso → alcance → cuerpo → lectura. `GET`, `PUT`, `PATCH`, `DELETE` y `HEAD` sobre la ruta responden
   404 como una ruta inexistente. `MATRIZ_PERMISOS` no cambia. _(crítico)_ (2.1, D-29)
2. **Inventario del alumno.** La prueba protegida del criterio 15 de la 011
   (`backend/test/integracion/panel-alumno/inventario-de-escrituras.test.ts`) suma `POST /api/alumnos/lista` a
   `PERMITIDAS_AL_ALUMNO` y lo pide con la sesión de un alumno, sin cuerpo y con `{}`: responde 403 y no cambia ninguna
   fila. Es el único cambio de esa prueba y lo hace el test-writer con la aprobación de P-6. La prueba equivalente del
   entrenador (criterio 9 de 012) no cambia: `VER_CARNET` no tiene celda para `ENTRENADOR`. _(crítico)_ (criterio 15 de
   011, P-6)
3. **Aislamiento entre academias.** La academia sale solo de la sesión. Dadas A y B con alumnos, y la persona P con el
   mismo DNI en las dos (D-28), con nombres distintos en cada una:
   - a) la lista de A nunca trae alumnos de B, con o sin filtros, en ninguna página, y `total` cuenta solo los de A;
   - b) buscar en A el DNI de P trae solo la P de A; buscar en A un nombre que solo existe en B da `total: 0`;
   - c) un cuerpo con `academiaId` (de A o de B) responde 400 sin leer nada; un `?academiaId=<B>` en la dirección se
     ignora;
   - d) suspender B no cambia la respuesta de A;
   - e) toda lectura corre con `conAcademia` (RLS): con la transacción de A, la lectura de la lista con el id de un alumno
     o de una matrícula de B no devuelve filas de B.

   _(crítico)_ (D-23, D-28)
4. **Lo que lleva cada fila.** Cada elemento de `alumnos` tiene exactamente `id`, `nombres`, `apellidos`, `nivel`,
   `estado`, `mensualidad`, `tieneFoto` y `pagoPendiente` (contrato; en la 025a `pagoPendiente` es siempre `false`). La
   respuesta tiene exactamente `mes`, `pagina`, `porPagina`, `total`, `clase` (en la 025a, siempre `null`) y `alumnos`.
   Prueba con textos únicos sembrados en el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección y el colegio
   del alumno; en todos los campos del apoderado y de la ficha médica; en los consentimientos, el `qr_token`, la
   `foto_clave`, un pago por Yape con número de operación, un ajuste de monto con motivo, un código de descuento y una
   asistencia posterior con motivo: ninguno aparece en el cuerpo, **tampoco cuando se busca por ese DNI** (el DNI buscado
   no vuelve en la respuesta). Ni la edad ni si es menor. Los nombres y apellidos sí, también de menores (D-35). _(crítico)_
   (RN-20, RN-21, RNF-05, D-35, P10)
5. **Solo lectura y sin rastro de lo buscado.** Después de 20 llamadas con y sin filtros, ninguna fila de `alumnos`,
   `apoderados`, `fichas_medicas`, `matriculas`, `matricula_clases`, `pagos`, `asistencias`, `inasistencias`, `clases`,
   `usuarios` ni `auditoria` cambia (comparación del contenido, como dueño) y no se audita. La lectura corre en una sola
   transacción de la academia `REPEATABLE READ`, sin `FOR UPDATE`, `FOR SHARE` ni bloqueos consultivos. El texto buscado
   (un DNI o un nombre) no aparece en el registro de la aplicación (`pino`) ni en ninguna tabla, también cuando la
   petición falla con 400. _(crítico)_ (RNF-05, regla de arquitectura «Un DNI … se busca con `POST`»)
6. **Quiénes salen.** Sin filtros, la lista son todos los alumnos de la academia con `estado` `ALUMNO_ACTIVO`,
   `ALUMNO_VENCIDO` o `INACTIVO`, tengan o no mensualidad. Un `CLIENTE` (solicitud pendiente, con el pago en verificación,
   rechazado o cancelado) **nunca** sale ni cuenta en `total`, aunque se busque por su DNI o su nombre exacto; cuando su
   primer pago se confirma (RN-01), sale en la siguiente petición. _(crítico)_ (RN-01, RN-05)

#### B. Orden, paginación y estado de la mensualidad

7. **Orden.** Los alumnos van en el «Orden de la lista» (definición). Prueba con «Álvarez», «Alvarez», «alvarado»,
   «Núñez», «Nuñez», «Ortiz» y dos alumnos con apellidos y nombres idénticos (los ordena el `id`). El orden no depende de
   la ordenación de la base ni del orden de inserción. _(prueba obligatoria)_ (P9)
8. **Paginación.** `porPagina` es siempre 50. `pagina` es un entero de 1 a 10 000 (1 por omisión); `total` es la cantidad
   de alumnos que cumplen los filtros. La página k trae los alumnos de las posiciones `50·(k−1)+1` a `50·k` del orden. Con
   121 alumnos: la 1 y la 2 traen 50, la 3 trae 21 y la 4 trae `alumnos: []` con `total: 121` (200, no 400). Recorrer las
   páginas da cada alumno exactamente una vez. `pagina` `0`, `-1`, `1.5`, `"2"`, `null` o `10001` responden 400
   `SOLICITUD_INVALIDA` con el campo `pagina`. _(prueba obligatoria)_ (P9)
9. **Estado de la mensualidad en la fila.** `mensualidad` es el estado de la mensualidad de M (definición), calculado con
   la misma lectura que `GET /api/mensualidades` (`leerMensualidadesParaEstado`, `agruparPorMes` y `elegirMensualidades`).
   Para cada alumno de una semilla que cubre los cuatro estados y `null` (pagó M; pagó M y está por vencer; pagó M y ya
   pagó M+1; pagó M y M+1 está en verificación; no pagó M y pagó M−1; M en verificación; no pagó ni M ni M−1; `INACTIVO`
   con M pagada), la fila coincide con la fila de `GET /api/mensualidades` del mismo alumno (o `null` si ahí no sale). `mes`
   de la respuesta es M. _(prueba obligatoria)_ (HU-11, criterio 10 de 011)
10. **Bordes de Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`, `diasPorVencer` 5 y un alumno que pagó
    diciembre de 2026 y no enero: el 26/12/2026 a las 23:59:59.999 de Lima es `AL_DIA`; el 27/12 a las 00:00:00.000,
    `POR_VENCER`; el 31/12 a las 19:30 (ya 01/01 en UTC), `POR_VENCER` y `mes` `2026-12`; el 01/01/2027 a las
    00:00:00.000, `VENCIDO` y `mes` `2027-01`, aunque la tarea del cierre de mes no haya corrido. Otro que pagó enero antes
    del 01/01 pasa a `AL_DIA` en ese instante. Con `diasPorVencer` 15 en febrero de 2027, `POR_VENCER` desde el 14/02; con
    1, solo el 28/02. Un cambio de `diasPorVencer` en Configuración vale en la siguiente petición. _(prueba obligatoria)_
    (4.5, RNF-12, D-23)

#### C. Filtros (P9)

11. **Búsqueda por DNI o nombre.** `texto` es opcional; se recorta; vacío o solo espacios no filtra; con 2 a 60
    caracteres visibles y sin caracteres de control filtra; si no, 400 con el campo `texto`. Un alumno coincide si:
    - **DNI:** el texto son exactamente 8 dígitos y es su DNI (no hay coincidencia parcial de DNI); o
    - **nombre:** cada palabra del texto (hasta 5; las demás se ignoran) aparece dentro de «nombres apellidos», sin
      distinguir mayúsculas ni tildes (`á é í ó ú ü ñ` como `a e i o u u n`), con el texto y el nombre normalizados a NFC
      (un nombre guardado en NFD también se encuentra).

    `%`, `_` y `\` se buscan como texto: `%%` no trae a todos. El DNI se compara en la base y nunca se lee hacia la
    aplicación (DT-5). Ejemplos: «perez ana» encuentra a «Ana María Pérez Soto»; «12345678» encuentra solo al de ese DNI;
    «1234567» no busca por DNI. _(prueba obligatoria)_ (P9, P10, D-35)
12. **Estado, nivel y foto.** `estado` (`ALUMNO_ACTIVO`, `ALUMNO_VENCIDO` o `INACTIVO`), `nivel` (`BASICO`,
    `INTERMEDIO` o `AVANZADO`, el nivel general del alumno, D-15) y `conFoto` (`true`: con foto; `false`: sin foto) son
    opcionales; cada uno deja solo a los alumnos que lo cumplen. `estado: 'CLIENTE'`, un nivel por estilo, un booleano en
    texto (`"true"`) o `null` responden 400 con su campo. _(prueba obligatoria)_ (P9, D-24)
13. **Estado de la mensualidad.** `mensualidad` es opcional: `AL_DIA`, `POR_VENCER`, `VENCIDO`,
    `PENDIENTE_VERIFICACION` o `SIN_MENSUALIDAD` (los de `mensualidad: null`). Deja solo a los alumnos con ese estado en M,
    con los mismos bordes del criterio 10. Otro valor, 400 con el campo `mensualidad`. _(prueba obligatoria)_ (P9, P-4)
14. **Combinación y cuerpo estricto.** Los filtros se combinan con «y»: `total` y las páginas cuentan solo a quienes
    cumplen todos. `{}` y un cuerpo sin `pagina` dan la página 1 sin filtros. El esquema es estricto: cualquier clave que
    no sea del contrato (`academiaId`, `dni`, `orden`, `porPagina`, `limite`…) o un cuerpo que no es un objeto JSON
    responde 400 sin leer nada. Las pruebas protegidas de la 025a no usan `claseId` ni `mes` como ejemplo de clave
    desconocida (la 025b las agrega). _(prueba obligatoria)_ (P9)

#### D. Web (P12, P13)

15. **La pantalla reemplaza a «Alumnos y carnets».** `/panel/alumnos` (con `RequierePermiso` de `VER_CARNET` y `TODO`)
    tiene el título «Alumnos» y, al abrirse, muestra la página 1 sin filtros. El acceso del menú conserva el texto
    «Alumnos y carnets» (DT-15). Arriba, un formulario de búsqueda (`role="search"`) con el campo «Buscar por DNI o
    nombre» (ayuda: «Escribe al menos 2 letras o los 8 dígitos del DNI.») y el botón «Buscar» (el único botón con ese
    nombre en la página); la búsqueda se aplica al enviarlo y «Quitar búsqueda» la limpia. El texto **nunca** va en la
    dirección de la página; los demás filtros y la página sí (`?estado=…&nivel=…&mensualidad=…&foto=con|sin&pagina=…`), y
    un valor desconocido en la dirección se ignora. La lista es una `ul` con el nombre accesible «Alumnos encontrados»; en
    cada fila, con el menú cerrado, el único enlace es el nombre («Apellidos, Nombres») hacia `/panel/alumnos/{id}`. La
    prueba E2E protegida de la 023 (`e2e/pruebas/yape-recepcion.spec.ts`, paso del carnet) pasa sin tocarla.
    _(prueba obligatoria, de componentes)_ (P12, D-35)
16. **Qué muestra cada fila.** El nombre (enlace), «Nivel {nivel}», la insignia del estado del alumno
    (`ETIQUETA_ESTADO_ALUMNO`), la de la mensualidad (`ETIQUETA_ESTADO_MENSUALIDAD`, o «Sin mensualidad» en gris) y «Con
    foto» o «Foto pendiente» (como hoy). Nunca el DNI (P10). Encima de la lista: «{total} alumnos» («1 alumno»); sin
    resultados: «No hay alumnos que coincidan con la búsqueda y los filtros.»; sin ningún alumno en la academia: «Todavía
    no hay alumnos.». _(prueba obligatoria, de componentes)_ (P9, P10)
17. **Filtros y páginas en la pantalla.** Los filtros «Estado», «Nivel», «Mensualidad» y «Foto» son selectores con la
    opción «Todos» y se aplican al cambiarlos; «Quitar filtros» vuelve a «Todos» y deja la búsqueda. Cambiar la búsqueda o
    un filtro vuelve a la página 1. Debajo de la lista: «Página X de Y» con «Anterior» y «Siguiente» (desactivados en los
    extremos); con una sola página no se muestran. La clave de la consulta lleva los filtros, la página y la identidad de
    la sesión; mientras llega la página nueva se sigue viendo la anterior con un aviso de carga, y un error de red no borra
    la lista (aviso «No pudimos actualizar la lista. Lo que ves puede estar desactualizado.» y «Volver a intentar»).
    _(prueba obligatoria, de componentes)_ (P9)
18. **Menú «Acciones» por fila.** Cada fila tiene un botón «Acciones» (nombre accesible «Acciones de {nombres}
    {apellidos}», con `aria-haspopup="menu"` y `aria-expanded`) que abre un menú que se usa con teclado (flechas, Inicio,
    Fin, Escape devuelve el foco al botón; un clic fuera lo cierra). Opciones, cada una solo si el rol de la sesión la
    puede usar (`puede` y `alcanceDe`), en este orden:
    - en diálogo: «Ver carnet» (`VER_CARNET` `TODO`); «Agregar foto» o «Cambiar foto» según `tieneFoto`
      (`REGISTRAR_INSCRIPCION_Y_COBRO`); «Renovar» (`REGISTRAR_INSCRIPCION_Y_COBRO`, no se muestra a un `INACTIVO`);
      «Cambiar horario» (`MODIFICAR_HORARIO_ALUMNO`); «Regenerar QR» (`REGISTRAR_INSCRIPCION_Y_COBRO`);
    - enlaces a su sección en `/panel/alumnos/{id}`, con las mismas condiciones con que `PaginaCarnetAlumno` muestra cada
      sección: «Ficha» y «Progreso» (`VER_FICHA_ALUMNO` `TODO`), «Mensualidad» y «Uso de imagen»
      (`REGISTRAR_INSCRIPCION_Y_COBRO`), «Fotos» (`veFotosDelAlumno`), «Clases recuperables» (`AGENDAR_RECUPERACION`),
      «Asistencia» (`VER_REPORTES_ASISTENCIA` `TODO`).

    Con un rol de prueba sin `REGISTRAR_INSCRIPCION_Y_COBRO` (matriz simulada en la prueba de componentes) no salen foto,
    renovar, regenerar ni sus secciones. Esconder es solo comodidad: cada acción la sigue decidiendo su ruta de la API.
    _(prueba obligatoria, de componentes)_ (P13)
19. **Los diálogos.** Cada acción abre el diálogo que ya existe, sin cambiar sus reglas: «Ver carnet», `VistaCarnet` con
    «Descargar PDF» (`useCarnetDelAlumno`, se pide al abrir); foto, `DialogoFoto` con destino el alumno; «Renovar»,
    `DialogoRenovar` con la oferta de `useOfertaRenovacion` pedida al abrir (si no hay meses para renovar: «No hay meses
    para renovar ahora.»); «Cambiar horario», la lista de matrículas de M y M+1 de `GET /api/alumnos/{id}/horario` con
    «Cambiar horario de {mes}» que abre `DialogoCambiarHorario` (sin matrículas: «Este alumno no tiene una mensualidad
    cuyo horario se pueda cambiar.»); «Regenerar QR», `DialogoRegenerarQr`. Al cerrar un diálogo el foco vuelve al botón
    «Acciones» de su fila. Después de guardar una foto, una renovación, un cambio de horario o un QR, la lista se vuelve a
    pedir y se muestra el aviso de éxito de hoy (`role="status"`). Un 404 del alumno en cualquier diálogo dice «Este
    alumno ya no está disponible.» y vuelve a pedir la lista. _(prueba obligatoria, de componentes)_ (P13)
20. **Enlaces a las secciones.** Las secciones de `/panel/alumnos/{id}` tienen un `id` estable (`ficha`, `progreso`,
    `mensualidad`, `uso-de-imagen`, `fotos`, `clases-recuperables`, `asistencia`) y la página, al cargar con un `#` que
    coincide, desplaza la vista a esa sección y le da el foco (con `tabindex="-1"` en su título) cuando la sección ya se
    dibujó. El enlace «← Volver a la búsqueda» de esa página pasa a «← Volver a la lista de alumnos» y vuelve a
    `/panel/alumnos` con los filtros que tenía (historial del navegador). _(prueba obligatoria, de componentes)_ (P13)
21. **Sesión y errores.** Un 401 en la lista lleva al ingreso como el resto del panel (`useAlPerderSesion`); un 403
    muestra «No tienes permiso para ver la lista de alumnos.»; un 400 de un filtro (dirección manipulada) vuelve a «Todos» y
    a la página 1. El entrenador y el alumno no ven el acceso del menú ni la página (`RequierePermiso`). _(prueba
    obligatoria, de componentes)_ (2.1)

#### E. Lo que ya existe, E2E y documentación

22. **Intactos.** `POST /api/alumnos/buscar`, `buscarAlumnosSchema`, `resultadoBusquedaAlumnosSchema` y
    `BuscadorDeAlumnos` (que sigue usando la asistencia) no cambian; las pruebas de la 008 (protegidas y no protegidas) y
    de la 009 pasan sin tocarlas. `GET /api/mensualidades`, `/panel/mensualidades` y `PaginaCarnetAlumno` (salvo los `id`
    y el enlace del criterio 20) no cambian. Las pruebas de componentes de `Alumnos.test.tsx` y las E2E no protegidas que
    usan «Alumnos y carnets» (`diseno.spec.ts`, `capturas/pantallas.ts`) se ajustan sin quitar lo que comprueban.
    _(prueba obligatoria)_ (P12, D-35)
23. **E2E.** Con la semilla E2E, la secretaria abre «Alumnos y carnets», ve la página 1 ordenada por apellidos, filtra por
    «Mensualidad: Al día» y por nivel (los bordes de «Por vencer» los cubren las pruebas de la API, criterio 10), busca a una alumna por parte
    del nombre sin tilde, abre «Acciones», «Ver carnet» (ve el QR) y «Agregar foto» (sube una imagen y la fila pasa a «Con
    foto»); el administrador sigue «Ficha» y llega a esa sección. La comprobación de axe de la página pasa en 360 y 1280 px.
    _(prueba obligatoria)_
24. **Documentación.** La guía de uso (sección de alumnos y carnets), la guía local (`docs/guia-local-windows.md`) y
    `docs/arquitectura.md` (sección de alumnos: la ruta nueva, que la búsqueda de la 008 sigue igual y por qué el texto
    va en el cuerpo) describen la lista, sus filtros y el menú de acciones. _(verificación del revisor)_

### Entrega 025b · Alumnos de una clase y asistencia del día del entrenador (P16)

#### F. Vista por clase (API)

25. **Los alumnos de una clase.** `consultaListaAlumnosSchema` suma `claseId` (UUID, opcional) y `mes` (`EN_CURSO` o
    `SIGUIENTE`, solo con `claseId`; `EN_CURSO` por omisión). Con `claseId`, la población de la lista deja de ser «todos
    los alumnos» y pasa a ser **las personas con una matrícula que ocupa cupo en esa clase en ese mes** (definición), una
    fila por persona: con la matrícula `VIGENTE`, `pagoPendiente: false`; con la matrícula `RESERVADA` (reserva sin vencer o
    pago en verificación), `pagoPendiente: true`. Incluye al `CLIENTE` de una inscripción nueva con el pago pendiente,
    con `estado: 'CLIENTE'` y `mensualidad: null` (P-1), y a un `INACTIVO` con matrícula. No incluye: una matrícula
    `CANCELADA`, `FINALIZADA` o `RESERVADA` con la reserva vencida (`reserva_vence_en` ≤ «ahora»), una de otro mes, una
    recuperación agendada (018b) ni una asistencia autorizada en otro horario (020) en esa clase, ni la prioridad de
    renovación (D-06, no es matrícula). `mes` de la respuesta es M o M+1; `clase` es
    `{ id, nivel, diaSemana, horaInicio, horaFin, activo }`. `total` es igual al `total` de esa clase en
    `GET /api/alumnos/clases` (criterio 29) leído en el mismo instante. _(crítico)_ (P16, RN-11, RN-28, D-34)
26. **Bordes de la reserva y del mes.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`: una reserva con `reserva_vence_en = T` sale
    con «Pago pendiente» con «ahora» = T − 1 ms y no sale con «ahora» = T; un Yape en verificación (sin vencimiento) sale
    hasta que se aprueba (pasa a `pagoPendiente: false` en la siguiente petición) o se rechaza (deja de salir, como en la
    ocupación); con «ahora» el 31/12/2026 a las 23:59:59.999 de Lima, `SIGUIENTE` es `2027-01`, y el 01/01/2027 a las 00:00,
    `EN_CURSO` es `2027-01` (quien solo tenía diciembre ya no sale). _(crítico)_ (RN-28, RNF-12)
27. **Filtros con la clase.** Con `claseId` siguen valiendo `texto`, `estado`, `nivel`, `conFoto`, `mensualidad` y la
    paginación, con el mismo orden. Un `CLIENTE` solo pasa si no hay filtro de `estado` ni de `mensualidad` (y sí pasa
    `texto`, `nivel` y `conFoto`). `mes` sin `claseId`, o con otro valor, responde 400 con el campo `mes`; `claseId` que no
    es UUID, 400 con el campo `claseId`. _(prueba obligatoria)_ (P9, P16)
28. **Una clase de otra academia no revela nada.** Un `claseId` de B, uno que no existe y uno de A que no tiene
    matrículas responden 200 con `alumnos: []` y `total: 0`; los dos primeros, además, con `clase: null` y cuerpos idénticos
    byte a byte. Una clase **inactiva** de A responde con su `clase` (`activo: false`) y sus matrículas, si las hubiera.
    Nunca sale una persona de B, aunque B tenga matrículas en una clase con el mismo nivel, día y hora. _(crítico)_ (D-23)
29. **Clases para filtrar y contar.** `GET /api/alumnos/clases` (`@Permiso('VER_CARNET')`, alcance `TODO`, los mismos
    401, 403 y orden del criterio 1; `Cache-Control: no-store`) responde `clasesDeLaListaSchema`: `mes` (M) y `clases`,
    las clases **activas** de la academia ordenadas por día, hora de inicio, nivel (Básico, Intermedio, Avanzado) e id,
    cada una con exactamente `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `total` (personas con matrícula que
    ocupa cupo en M) y `pagoPendiente` (cuántas de ellas con pago pendiente). Sin entrenador, aforo ni nombres. Los
    parámetros de la consulta se ignoran. Solo lectura, `REPEATABLE READ`, sin bloqueos. Con la sesión de un entrenador, 403
    (criterio 35). _(prueba obligatoria; permisos y aislamiento, como los criterios 1 y 3)_ (P16)

#### G. Vista por clase (web)

30. **Filtro «Clase» y vista de la clase.** `/panel/alumnos` suma el selector «Clase» (opciones de
    `GET /api/alumnos/clases`: «Lunes 18:00 a 19:00 · Básico», con «Todas»). Con una clase elegida (`?clase={id}` en la
    dirección, y `&mes=siguiente` si se pide), la pantalla muestra arriba «Alumnos de la clase Básico del lunes de 18:00 a
    19:00 · {Mes año}» y el selector segmentado «Mes en curso» / «Mes siguiente»; las filas con `pagoPendiente` llevan la
    insignia «Pago pendiente» (ámbar). La fila de un `CLIENTE` no tiene enlace ni menú «Acciones» (no tiene carnet,
    RN-05): muestra el nombre, «Inscripción nueva», «Pago pendiente» y el enlace «Ver en Solicitudes» a
    `/panel/solicitudes` (sin datos en la dirección). Un `?clase=` que no es UUID se ignora; con `clase: null` en la
    respuesta: «No encontramos esa clase.» y «Ver todos los alumnos». _(prueba obligatoria, de componentes)_ (P16, P-1)
31. **«Ver alumnos (N)» en Clases.** En `/panel/clases` (administrador), cada clase de la grilla tiene, junto a su botón
    de editar y fuera de él, el enlace «Ver alumnos (N)» a `/panel/alumnos?clase={id}`, con nombre accesible «Ver alumnos
    de la clase {Nivel} del {día} de {hora} a {hora} ({N})». N es el `total` de la clase en `GET /api/alumnos/clases`
    (P-3); mientras no llega, o si falla, el enlace dice «Ver alumnos» sin número. Una clase inactiva no lleva el enlace.
    El botón de editar, la línea «Inscritos X / aforo» y su nombre accesible no cambian. _(prueba obligatoria, de
    componentes)_ (P16, P-2, P-3)

#### H. El entrenador: asistencia del día en «Mi horario»

32. **Ruta y permiso.** `GET /api/mi-horario/asistencia-de-hoy` lleva `@Permiso('VER_REPORTES_ASISTENCIA')` y exige el
    alcance `SUS_CLASES` con `exigirAlcanceDelEntrenador` (como `GET /api/mis-alumnos/{id}/asistencias`). `ENTRENADOR`,
    200; `ADMIN` y `SECRETARIA` (`TODO`) y `ALUMNO` (`PROPIO`), 403 `SIN_PERMISO`; sin sesión o solo con la del Superadmin,
    401; cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; academia suspendida, como `GET /api/mi-horario`.
    El entrenador sale solo de la sesión: la respuesta es idéntica con y sin `?entrenadorId=`, `?usuarioId=`,
    `?academiaId=`, `?claseId=`, `?fecha=` y las cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con ids de
    otro entrenador o de otra academia. `Cache-Control: no-store`; `POST`, `PUT`, `PATCH`, `DELETE` y `HEAD`, 404.
    _(crítico)_ (2.1, RN-18, D-29)
33. **Qué trae.** Responde `asistenciaDeHoySchema` (estricto): `hoy`, `diaSemanaHoy` y `clases`: las clases del
    entrenador cuyo `diaSemana` es el de hoy (ordenadas por hora e id), cada una con exactamente `claseId` y `alumnos`; cada
    alumno, con exactamente `alumnoId`, `estado` (`PUNTUAL`, `TARDE`, `FALTA` o `SIN_REGISTRO`) y `horaLlegada` (`HH:MM`
    en Lima con `PUNTUAL` o `TARDE`; `null` con los otros dos), según la «Asistencia de hoy» (definición). Los alumnos de
    cada clase son **exactamente** los de esa clase en `GET /api/mi-horario` en el mismo instante (alumnos del entrenador
    de M, criterio 1 de 012): ni un cliente, ni una reserva, ni un inactivo, ni quien solo recupera o asiste autorizado en
    esa clase. Una falta cubierta por un registro posterior sale como la asistencia (`PUNTUAL` o `TARDE`). Una asistencia
    del alumno en otra clase, en otro horario o en una clase particular no cambia su estado en esta clase (DR-3 de 012).
    Sin nombres, DNI, edad, método, motivo, quién registró ni datos médicos (los nombres ya vienen en
    `GET /api/mi-horario`). _(crítico)_ (P16, RN-18, RN-21, DR-3 de 012)
34. **Nunca alumnos ni clases ajenas.** Con E1 (clase c1, hoy) y E2 (clase c2, hoy, a la misma hora): la respuesta de E1
    no trae c2 ni a sus alumnos, aunque un alumno esté en c1 y en c2 (en c1 sale con su asistencia de c1). Si el
    administrador reasigna c1 a E2, la siguiente petición de E1 ya no trae c1. La persona P, entrenadora en A y en B
    (D-28), con la sesión de A no ve nada de B. Con la transacción de A, la lectura con el id de usuario de P en B no
    devuelve filas (RLS). _(crítico)_ (RN-18, D-23, DR-4 de 012)
35. **Las rutas del personal siguen cerradas y nada se escribe.** Con la sesión de un entrenador, `POST /api/alumnos/lista`
    (con y sin `claseId` de una clase suya) y `GET /api/alumnos/clases` responden 403 `SIN_PERMISO`, sin leer el cuerpo.
    Después de 20 llamadas a `GET /api/mi-horario/asistencia-de-hoy`, ninguna tabla cambia ni se audita (como el criterio 8
    de 012); la lectura corre en `REPEATABLE READ`, sin bloqueos. La prueba de inventario del entrenador (criterio 9 de 012)
    pasa sin cambios. _(crítico)_ (2.1, DR-5 de 012)
36. **Bordes de Lima.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`: el domingo 13/12/2026 a las 23:59:59.999 de Lima trae las
    clases del domingo (`diaSemanaHoy` 7) y el lunes 14/12 a las 00:00:00.000, las del lunes con todos en `SIN_REGISTRO`;
    el lunes 14/12 a las 19:30 (ya martes en UTC) sigue siendo lunes; la clase de 19:00 a 20:00 con una llegada a las 19:10
    muestra `PUNTUAL` o `TARDE` según la tolerancia (lo decidió el marcado, 009) y `horaLlegada` `19:10`; la falta que la
    tarea registra después del fin de la clase pasa a `FALTA` en la siguiente petición. Una asistencia de ayer nunca cuenta.
    _(prueba obligatoria)_ (RNF-12, D-11, D-16)
37. **`GET /api/mi-horario` intacto.** `miHorarioSchema` y la respuesta de `GET /api/mi-horario` no cambian (lo fijan las
    pruebas protegidas de la 012). _(prueba obligatoria)_ (DT-9)

#### I. El entrenador (web), E2E y documentación

38. **Asistencia de hoy en la lista de la clase.** En `/panel/mi-horario`, la lista de cada clase de hoy (en «Hoy» y en
    «Semana») muestra en cada alumno, junto a su nivel: «Puntual · 18:04», «Tarde · 18:15», «Falta» o «Sin registro» (con
    insignia verde, ámbar, roja o gris; el texto lleva el significado). Sobre las listas de hoy, «Asistencia de hoy» con el
    botón «Actualizar»; la asistencia se vuelve a pedir al volver a la pestaña. Las clases de otros días no muestran
    asistencia. Si la asistencia no llega, las listas se ven como hoy con el aviso «No pudimos cargar la asistencia de
    hoy.»; un alumno que está en la lista y no en la asistencia sale sin estado. Lo demás de la lista (edad, nivel, «Aviso
    médico», enlace a la ficha) no cambia (P-5). _(prueba obligatoria, de componentes)_ (P16)
39. **E2E.** Con la semilla E2E: el administrador abre Clases, sigue «Ver alumnos (N)» de una clase con una alumna pagada y
    una inscripción con el Yape en verificación, ve las dos (la segunda con «Pago pendiente» e «Inscripción nueva») y cambia
    a «Mes siguiente»; la secretaria llega a la misma vista con el filtro «Clase»; la secretaria registra la asistencia
    de la alumna y el entrenador de la clase ve «Puntual · HH:MM» en «Mi horario» tras «Actualizar». axe pasa en 360 y 1280
    px. _(prueba obligatoria)_
40. **Documentación.** La guía de uso (clases, alumnos y panel del entrenador), la guía local y `docs/arquitectura.md`
    (vista por clase, la ruta de conteo, la ruta del entrenador y que la DR-7 de 012 cambió por P16). _(verificación del
    revisor)_

## Casos límite

- **Academia sin alumnos:** `total: 0`, «Todavía no hay alumnos.» (criterio 16).
- **Página más allá de la última:** 200 con `alumnos: []` (criterio 8); la web vuelve a la última página.
- **Un alumno cambia mientras se pagina** (se inscribe uno nuevo entre la página 1 y la 2): puede repetirse o saltarse uno
  en el borde; cada petición es una foto coherente (`REPEATABLE READ`). Riesgo aceptado.
- **Búsqueda de 8 dígitos que no es un DNI de la academia:** `total: 0`; el mismo cuerpo que un DNI de otra academia.
- **Un nombre con «ñ» o tildes guardado en NFD** (pegado desde otra aplicación): se encuentra (criterio 11). Corrige,
  solo en esta lista, la deuda R1-4 de la 023b.
- **Alumno `ALUMNO_VENCIDO` que renovó con Yape:** su estado sigue «Vencido» hasta que se aprueba el pago (lo cambia
  `pagos/confirmacion.ts`) y la mensualidad dice «Pendiente de verificación»: son dos datos distintos y los dos se
  muestran.
- **`INACTIVO`:** sale en la lista general con «Sin mensualidad» y sin «Renovar» (criterio 18).
- **Vista por clase de una clase sin nadie:** «Esta clase no tiene alumnos en este mes.»; `total: 0`.
- **Persona con matrícula en M en la clase y otra en M+1 en otra clase:** sale en M en esta clase y en M+1 en la otra.
- **Cliente con dos solicitudes:** a lo sumo una matrícula ocupa cupo por mes (índice), así que sale una vez.
- **Día de cierre (017) en la clase de hoy:** nadie marca ni se registran faltas; todos quedan en «Sin registro». La
  sección «Días de cierre» de «Mi horario» ya lo explica.
- **Entrenador sin clases hoy:** `clases: []`; la web no muestra «Asistencia de hoy».
- **Alumno en dos clases del mismo entrenador hoy:** sale en las dos, cada una con su propia asistencia (RN-16 hace que
  solo una tenga asistencia normal).

## Reglas de negocio aplicables

- **P9:** filtros por DNI o nombre, estado del alumno, nivel, clase u horario, estado de la mensualidad y foto; 50 por
  página, por apellidos. **P10:** sin DNI en la lista. **P11:** sin exportar. **P12:** reemplaza «Alumnos y carnets»;
  `POST /api/alumnos/buscar` se queda. **P13:** menú «Acciones» con cinco diálogos y enlaces a secciones, ocultos según
  permisos. **P14:** no hay «desactivar alumno». **P16:** «Ver alumnos (N)», pagados y pago pendiente, mes siguiente;
  el entrenador ve nombre, nivel y asistencia del día de sus clases.
- **Sección 2.1:** «Ver carnet digital y QR» (administrador y secretaria; el alumno, el suyo); «Ver la ficha de sus
  alumnos» y «Ver reportes de asistencia: sus clases» (entrenador).
- **RN-01, RN-05:** un cliente no es alumno ni tiene carnet. **RN-11, RN-28:** el cupo queda reservado mientras el pago
  está pendiente. **RN-18:** el entrenador solo ve a sus alumnos. **RN-20, RN-21, RNF-05, Ley 29733:** datos de menores,
  salud y apoderado protegidos. **D-35:** nombres visibles para el personal.
- **HU-11, 4.5 y criterio 24 de 010b:** estados de la mensualidad; **D-23:** «días por vencer» por academia.
- **D-14, D-29, D-23, D-28.**

## Contrato

### Rutas

| Método y ruta | Permiso y alcance | Entrada | Éxito | Entrega |
| --- | --- | --- | --- | --- |
| `POST /api/alumnos/lista` | `VER_CARNET`, `TODO` | `consultaListaAlumnosSchema` (cuerpo JSON) | 200 `ListaAlumnos` | 025a (025b suma `claseId` y `mes`) |
| `GET /api/alumnos/clases` | `VER_CARNET`, `TODO` | ninguna | 200 `ClasesDeLaLista` | 025b |
| `GET /api/mi-horario/asistencia-de-hoy` | `VER_REPORTES_ASISTENCIA`, `SUS_CLASES` | ninguna | 200 `AsistenciaDeHoy` | 025b |

Todas: academia de la sesión, `Cache-Control: no-store`, solo lectura, sin auditoría, `HEAD` 404 (`/alumnos` y
`/mi-horario` ya están en `PREFIJOS_SIN_HEAD`). Errores: 400 `SOLICITUD_INVALIDA` con `detalles.errores[].campo`, 401
`NO_AUTENTICADO`, 403 `SIN_PERMISO`, `CAMBIO_DE_CLAVE_OBLIGATORIO` o `ACADEMIA_SUSPENDIDA`. Ningún código nuevo.

### Esquemas compartidos (`packages/contratos/src/lista-alumnos.ts`, exportados en `index.ts`)

- `consultaListaAlumnosSchema` (estricto): `texto?` (`textoVisibleSchema`, 2 a 60, recortado; vacío equivale a ausente),
  `estado?` (`estadoConCarnetSchema`), `nivel?` (`nivelNatacionSchema`), `mensualidad?`
  (`[...ESTADOS_MENSUALIDAD, 'SIN_MENSUALIDAD']`), `conFoto?` (booleano), `pagina?` (entero de 1 a 10 000). La 025b suma
  `claseId?` (UUID) y `mes?` (`EN_CURSO` | `SIGUIENTE`, con un `superRefine` que exige `claseId`).
- `alumnoDeLaListaSchema` (estricto): `id`, `nombres`, `apellidos`, `nivel`, `estado`
  (`CLIENTE` | `ALUMNO_ACTIVO` | `ALUMNO_VENCIDO` | `INACTIVO`), `mensualidad` (`estadoMensualidadSchema.nullable()`),
  `tieneFoto`, `pagoPendiente`. Completo desde la 025a, para que la 025b no cambie claves (DT-6).
- `claseDeLaListaSchema` (estricto): `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `activo`.
- `listaAlumnosSchema` (estricto): `mes` (`mesSchema`), `pagina`, `porPagina` (literal 50), `total`, `clase`
  (`claseDeLaListaSchema.nullable()`), `alumnos` (como mucho 50).
- `clasesDeLaListaSchema` (estricto, 025b): `mes` y `clases` de `{ id, nivel, diaSemana, horaInicio, horaFin, total,
  pagoPendiente }`.
- `asistenciaDeHoySchema` (estricto, 025b, en `panel-entrenador.ts`): `hoy`, `diaSemanaHoy` y `clases` de
  `{ claseId, alumnos: { alumnoId, estado, horaLlegada }[] }`, con `horaLlegada` no nula si y solo si el estado es
  `PUNTUAL` o `TARDE`.
- Constantes: `ALUMNOS_POR_PAGINA = 50`, `PAGINA_MAXIMA_LISTA = 10000`. `buscarAlumnosSchema`, `miHorarioSchema`,
  `respuestaOcupacionSchema` y los demás no cambian.

### Eventos

Ninguno.

## Cambios al modelo de datos

Ninguno: sin migraciones, columnas, índices, políticas ni privilegios nuevos (DT-16 del plan). Las lecturas usan los
índices `alumnos (academia_id, estado)`, `matriculas (academia_id, anio, mes, estado)`,
`matricula_clases (academia_id, clase_id)`, `asistencias (academia_id, fecha)` e `inasistencias (academia_id, alumno_id,
fecha)`, y la RLS que ya tienen esas tablas.

## Fuera de alcance

- Exportar a Excel (P11, Fase 3) y reportes de mensualidades por fecha (HU-31).
- Desactivar o reactivar alumnos (P14).
- Editar datos del alumno desde la lista; acciones en lote.
- Elegir otra cantidad por página u otro orden.
- Un filtro por día u hora que junte varias clases (DT-17: el filtro es por clase).
- Mostrar las recuperaciones agendadas o las asistencias autorizadas de otra clase en la vista por clase.
- Para el entrenador: asistencia de días pasados en la lista de la clase (ya la ve en la ficha de cada alumno, 012),
  registrar asistencia (2.1) y ver alumnos de otras clases.
- Registrar quién consulta la lista (DR-8 de 012: la auditoría es de escrituras).

## Impacto en especificaciones anteriores

- **008, criterio 19 (`/panel/alumnos`):** la búsqueda se reemplaza por la lista (P12). La ruta y su prueba protegida no
  cambian (criterio 22). El texto del enlace de vuelta del carnet cambia (criterio 20).
- **011, criterio 15:** `PERMITIDAS_AL_ALUMNO` suma `POST /api/alumnos/lista` (criterio 2, P-6). Es un cambio en una prueba
  protegida que hace el test-writer con la aprobación de Bryan; el orquestador lo verá en el `git diff` de protegidas.
- **012, DR-7 y «Fuera de alcance»:** el entrenador ve quién llegó hoy (P16), por una ruta nueva; `GET /api/mi-horario` no
  cambia. El comentario de `ListaDeLaClase.tsx` («No dice quién llegó hoy») se actualiza.
- **004 y 005b (Clases):** la grilla suma «Ver alumnos (N)» fuera del botón de cada clase; `GET /api/clases/ocupacion` y
  su esquema no cambian.
- **010b:** la lectura del estado se reutiliza sin cambios.
- **E2E no protegidas** (`diseno.spec.ts`, `capturas/pantallas.ts`) que abren `/panel/alumnos`: se ajustan (criterio 22).

## Riesgos aceptados

- **Filtrar y ordenar en memoria** (DT-3): cada petición lee a todos los alumnos de la academia y sus matrículas de M−1, M
  y M+1. Para unos miles de alumnos son milisegundos; si una academia crece mucho, se pasa a SQL sin cambiar el contrato.
- **Paginación por posición:** entre dos páginas puede repetirse o saltarse un alumno si la lista cambió (casos límite).
- **Enumeración por la búsqueda:** el personal puede recorrer todos los nombres (ya los ve todos, D-35); el DNI solo se
  confirma con los 8 dígitos exactos, como en la 008.
- **N y «Inscritos X / aforo» pueden diferir** (P-3): miden cosas distintas y la pantalla lo explica.
- **Lecturas sin auditoría:** como el resto del sistema (DR-8 de 012).

## Decisiones

- **P9 a P14 y P16 de Bryan (10/12/2026):** ver «Reglas de negocio aplicables». Son el punto de partida.
- **Decisiones técnicas propuestas (DT-1 a DT-18):** en `plan.md`, cada una con su alternativa descartada.
- **Decisiones técnicas de la 025b** (la numeración sigue la del plan, DT-1 a DT-18):
  - **DT-19 (propuesta pendiente de aprobación de Bryan).** La E2E del criterio 39 siembra por SQL la asistencia de hoy de
    la alumna, con lo que dejaría la secretaria al registrarla, y no por la UI. Las E2E no fijan el reloj y la asistencia
    solo se puede marcar con la clase en curso; es el mismo criterio que la E2E de la 020 (`asistencia-otro-horario`). Lo
    que se lee (`GET /api/mi-horario/asistencia-de-hoy`), la pantalla y «Actualizar» son los reales; la hora de llegada es
    fija (18:04). **Alternativa descartada:** marcar por la UI, que depende de la hora en que corre la prueba.
  - **DT-20.** Los contratos protegidos de la 025b (`claseId`, `mes`, `clasesDeLaListaSchema` y `asistenciaDeHoySchema`)
    van en `packages/contratos/src/lista-alumnos-025b-protegido.test.ts`, no en `lista-alumnos-protegido.test.ts`, que es
    el de la 025a. Así cada entrega tiene su archivo de pruebas protegidas y la 025b no toca lo ya entregado. **Desvía de
    T18** («mismo archivo de T1»). **Alternativa descartada:** añadir la sección al archivo de la 025a.
- Resuelto por los documentos, sin pregunta: «por vencer» usa `diasPorVencer` de la configuración (D-23, 010b); los
  estados del alumno son los de hoy (P14); el entrenador ve la asistencia del día (P16 cambia la DR-7 de 012).

## Preguntas resueltas

- **P-1. ¿Salen en la vista por clase los clientes de una inscripción nueva con el pago pendiente?** P16 dice «los que
  tienen el cupo reservado con pago pendiente»; la mayoría son inscripciones nuevas, que todavía son clientes (sin carnet
  ni ficha). **Propuesta:** sí, con «Inscripción nueva» y «Pago pendiente», sin menú «Acciones» y con «Ver en
  Solicitudes»; cuentan en N. Nunca salen en la lista general. **Aprobada por Bryan (11/12/2026).** (criterios 25 y 30).
- **P-2. La secretaria y la vista por clase.** Clases (`/panel/clases`) es solo del administrador (2.1: «Configurar
  horarios»), pero P16 dice «administrador y secretaria». **Propuesta:** la API sirve a los dos; el botón «Ver alumnos
  (N)» está en Clases (administrador) y la secretaria llega a la misma vista con el filtro «Clase» de la lista. Alternativa
  descartada: abrir Clases en solo lectura a la secretaria (cambia la pantalla y el menú de la 004). **Aprobada por Bryan (11/12/2026).**.
- **P-3. Qué cuenta N en «Ver alumnos (N)».** **Propuesta:** las personas que muestra la vista del mes en curso (pagados
  más pago pendiente), para que N coincida con la lista. La grilla seguirá mostrando «Inscritos X / aforo», que es otra
  cuenta (el mayor entre este mes y los siguientes, más recuperaciones y autorizadas del día con más, 005b y 018b); un
  texto de ayuda en Clases lo aclara. Alternativa: usar el mismo número de «Inscritos». **Aprobada por Bryan (11/12/2026).**
- **P-4. Valores del filtro de mensualidad.** P9 nombra vigente, por vencer y vencida; el sistema ya tiene «Al día»,
  «Por vencer», «Vencido», «Pendiente de verificación» y «sin estado» (010b). **Propuesta:** los cinco, con «Al día» como
  vigente y «Sin mensualidad» para quien no pagó ni este mes ni el anterior (o es inactivo); «Vencida» sigue siendo la de
  010b (pagó el mes pasado y no este), igual que en Mensualidades y en el panel del alumno. **Aprobada por Bryan (11/12/2026).**
- **P-5. «Aviso médico» en la lista del entrenador.** P16 dice «sin datos médicos», pero la lista de la clase ya muestra
  la marca «Aviso médico» (DR-1 de 012, RN-21: el entrenador puede verlos, y sirve en la piscina). **Propuesta:** se
  mantiene; lo nuevo (la asistencia) no lleva ningún dato médico. **Aprobada por Bryan (11/12/2026).**.
- **P-6. Permiso de la lista y una prueba protegida de la 011.** Bryan fijó `VER_CARNET` con alcance `TODO`. Como la
  ruta es `POST` (el DNI no va en la dirección), la prueba protegida del inventario del alumno (011, criterio 15) exige
  que el responsable apruebe sumarla a su lista. **Propuesta:** aprobarlo (criterio 2); el alumno sigue en 403.
  Alternativa: `REGISTRAR_INSCRIPCION_Y_COBRO` (los mismos dos roles hoy, sin tocar la prueba). **Aprobada por Bryan (11/12/2026).**

## Preguntas abiertas

Ninguna.
