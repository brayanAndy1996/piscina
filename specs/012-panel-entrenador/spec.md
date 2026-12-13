# 012 · Panel del entrenador y ficha del alumno

- **Historias y requerimientos:** HU-18 (horario semanal y diario del entrenador, con el nivel y los inscritos de cada
  clase; al elegir una clase, la lista de alumnos), HU-20 (ficha de sus alumnos: datos generales, médicos y alergias
  destacados y en solo lectura; historial de asistencia), RN-18 (el entrenador solo ve a sus propios alumnos), RN-21
  (los datos médicos y las alergias los ven la secretaria, el administrador y el entrenador del alumno, y se destacan en
  la ficha), RN-10 (cada clase tiene su entrenador), sección 2.1 (matriz: «Ver la ficha de sus alumnos: Admin, Secretaria,
  Entrenador (solo los suyos)»; «Ver reportes de asistencia: Entrenador, sus clases»; «Registrar asistencia: Entrenador
  no»), 4.6 (proceso de seguimiento: el entrenador ve sus clases y alumnos y abre la ficha en solo lectura), 8.7
  (pantallas del entrenador: mi horario, mis clases, ficha del alumno), RNF-01 (celular del entrenador), RNF-05 y Ley 29733
  (datos de salud y de menores: acceso restringido), RNF-12 (America/Lima). D-08, D-13, D-23, D-28, D-29, D-31.
- **Decisiones que esta historia aplica:** DT-13 de la [spec 009](../009-asistencia/spec.md) (la consulta del mes suma el
  alcance `SUS_CLASES` en la 012); «Fuera de alcance» de la [spec 004](../004-planes-clases-aforo/spec.md) («Al
  entrenador (su horario, HU-18): 012»); «Fuera de alcance» de la [spec 005](../005-inscripcion-publica/spec.md) («Ficha
  del alumno para el personal y datos médicos en pantalla: 007 y 012»; la 007 no la construyó); criterio 38 de la
  [spec 010](../010-mensualidades/spec.md) y `agregada_en` (010c); el precedente de la
  [spec 011](../011-panel-alumno/spec.md) (rutas sin id de quien pide, `no-store`, inventario de escrituras).
- **Ruta crítica:** en parte. Es crítico que el entrenador solo vea a sus alumnos y solo lo que le corresponde de ellos
  (RN-18, RN-21, Ley 29733), que no escriba nada, y el aislamiento entre academias (D-23). El horario, los textos, los
  bordes de Lima y las pantallas llevan prueba obligatoria sin ser críticos.
- **Estado:** implementada el 29/11/2026; ronda adversarial 1 sin fallas críticas, altas ni medias; **pendiente de unir a
  `main`**. Aprobada por Bryan el 29/11/2026, con la propuesta de las nueve preguntas (P1 a P9, que son DR-1 a DR-9 de
  esta spec, en «Resueltas»); el orquestador aceptó DT-1 a DT-20 del plan el mismo día, y DT-21 a DT-24 durante la
  implementación.
- **Entregas:** una sola (cabe en el tope de unas 800 líneas de la D-31 y tiene una sola superficie de ataque: «sus
  alumnos»).

## Objetivo

Que el entrenador vea en su celular qué clases dicta cada día de la semana, con el nivel y cuántos alumnos tiene, la
lista de alumnos de cada clase y la ficha de cada uno con sus datos médicos y alergias bien visibles, para cuidarlos en la
piscina. Solo de sus alumnos y solo para leer. Con la misma ficha, recepción ve por fin los datos médicos que ya guarda la
inscripción (RN-21, problema P2 de la sección 3.3).

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Quiénes son «sus alumnos» (1 a 3):** una sola definición, con el mes de Lima y la asignación de clases de ahora; el
  entrenador sale de la sesión. Un error aquí muestra datos médicos de menores a quien no debe (RN-18, Ley 29733).
- **Permisos y aislamiento (4 a 7):** el entrenador no entra a las rutas del personal ni ve alumnos de otro entrenador o
  de otra academia; un alumno que no es suyo es un 404 igual al de un id inexistente (sección 2.1, D-23).
- **No escribe (8 y 9):** las rutas nuevas son de solo lectura y la cuenta del entrenador no escribe nada fuera de su
  contraseña (sección 2.1: el entrenador no registra asistencia ni cobra).
- **Datos sensibles (11, 14, 15, 19 y 21):** cada respuesta lleva solo lo decidido en DR-1 y DR-6; nada de pagos, tokens ni
  datos que no le tocan; la asistencia es solo la de sus clases (RN-21, RNF-05, sección 2.1 «sus clases»).

Llevan _(prueba obligatoria)_, sin ser críticos: 10, 12, 13, 16 a 18, 20 y 22 (API y contratos), 23 a 26 (web, con
pruebas de componentes) y 27 (E2E). El 28 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones): **«ahora» y hoy**
(`RELOJ.ahora()` y su fecha en America/Lima), **mes en curso (M)** y **mes anterior (M−1)**. Además:

- **Entrenador de la sesión:** el usuario de la sesión, con rol `ENTRENADOR` leído de la base en cada petición (002).
  Nunca se toma de la dirección, la consulta, el cuerpo ni una cabecera.
- **Clases del entrenador:** las filas de `clases` de la academia de la sesión con `entrenador_id` igual al entrenador
  de la sesión y `activo = true`, tal como están en el momento de la lectura. Vale la asignación de ahora: no hay
  historial de asignaciones (DR-4, DT-4 del plan).
- **Alumno del entrenador:** una fila de `alumnos` de la academia de la sesión, con `estado` distinto de `CLIENTE` e
  `INACTIVO`, que tiene una matrícula de M en estado `VIGENTE` cuyas `matricula_clases` incluyen al menos una de las
  clases del entrenador (DR-2). No lo son: un cliente, una matrícula `RESERVADA` (reserva de 24 horas o pago en
  verificación), `CANCELADA`, o solo de M−1 o de M+1. M sale de «ahora» en Lima, no de `alumnos.estado` ni de la tarea del
  cierre de mes.
- **Inscritos de una clase del entrenador:** los alumnos del entrenador que tienen esa clase en su matrícula de M. Es el
  largo de la lista de la clase (criterio 10), no la ocupación de cupo de la 005 (que cuenta también reservas).
- **Aviso médico:** `true` si la ficha médica del alumno tiene `alergias`, `enfermedades` o `medicamentos` con al menos un
  carácter visible; `false` en otro caso o sin ficha médica (DR-1).
- **Asistencia de sus clases:** las asistencias y faltas sin cubrir del alumno cuya `clase_id` es una de las clases del
  entrenador (DR-3).

## Criterios de aceptación

### A. Quiénes son sus alumnos

1. **Una sola definición.** Todas las rutas del entrenador deciden con la misma lectura (`leerAlumnosDelEntrenador` y
   `leerAlumnoDelEntrenador`, DT-3 del plan), en la academia de la sesión. Con `RELOJ` fijo el 15/11/2026, el entrenador
   E1 con la clase c1 y E2 con c2, estos alumnos dan:
   - a) matrícula de noviembre `VIGENTE` con c1: es de E1, no de E2;
   - b) matrícula `VIGENTE` con c2: no es de E1;
   - c) matrícula con c1 y c2: es de los dos;
   - d) matrícula `RESERVADA` con c1, con reserva de 24 horas o con un Yape en verificación: no es de E1;
   - e) cliente (`CLIENTE`) con una solicitud en c1: no es de E1;
   - f) matrícula con c1 `CANCELADA`, o solo de octubre (`VIGENTE` o `FINALIZADA`), o solo de diciembre: no es de E1;
   - g) alumno `INACTIVO` (puesto como dueño de las tablas) con matrícula `VIGENTE` con c1: no es de E1.

   Cada caso se comprueba en las tres rutas: está o no en la lista de c1 de `GET /api/mi-horario`, y
   `GET /api/mis-alumnos/{id}` y `.../asistencias` responden 200 o 404. _(crítico)_ (RN-18, DR-2)
2. **Cambios de asignación y de horario.** Con la sesión de E1 abierta:
   - a) el administrador reasigna c1 a E2 (`PATCH /api/clases/{c1}`, 004): la siguiente petición de E1 ya no trae c1 ni
     sus alumnos, y la ficha de un alumno que solo tenía c1 responde 404; E2 lo ve, también su asistencia de c1 anterior
     a la reasignación;
   - b) la secretaria cambia el horario de un alumno de c1 a c2 (`POST /api/matriculas/{id}/horario`, 010c): E1 deja de
     verlo en la siguiente petición y E2 lo ve; si el alumno conserva otra clase de E1, E1 lo sigue viendo;
   - c) el administrador desactiva al entrenador (002): su sesión responde 401.
     _(crítico)_ (RN-18, DR-4)
3. **El entrenador sale de la sesión.** `GET /api/mi-horario` no recibe ningún id. Con la sesión de E1, la respuesta es
   idéntica (estado y cuerpo) con y sin `?entrenadorId=`, `?usuarioId=`, `?academiaId=`, `?claseId=`, un cuerpo JSON con
   esos campos y las cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con el id de E2 o de otra academia. En
   `GET /api/mis-alumnos/{id}` y `.../asistencias`, esos mismos agregados no cambian la respuesta. _(crítico)_ (RN-18,
   D-23)

### B. Permisos y aislamiento

4. **Solo la cuenta del entrenador.** `GET /api/mi-horario` y `GET /api/mis-alumnos/{id}` llevan
   `@Permiso('VER_FICHA_ALUMNO')` y exigen el alcance `SUS_ALUMNOS`; `GET /api/mis-alumnos/{id}/asistencias` lleva
   `@Permiso('VER_REPORTES_ASISTENCIA')` y exige `SUS_CLASES` (DT-2). `ADMIN` y `SECRETARIA` reciben 403 `SIN_PERMISO`
   (su alcance es `TODO`); `ALUMNO`, 403 `SIN_PERMISO`. Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`
   (D-29). Con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`. Una sesión invalidada (se subió
   `version_token`) responde 401. Con la academia suspendida, lo mismo que `GET /api/mi-panel`. Orden: sesión → academia
   → cambio obligatorio → permiso → alcance → `mes` (criterio 19) → alumno del entrenador. _(crítico)_ (sección 2.1,
   D-29)
5. **Un alumno que no es suyo es un 404 igual a uno que no existe.** `GET /api/mis-alumnos/{id}` y `.../asistencias`
   responden 404 `NO_ENCONTRADO`, con el mismo cuerpo de la 008 (`alumnoNoEncontrado`), para: un `{id}` que no es UUID,
   uno que no existe, uno de otra academia, un `CLIENTE`, un alumno de otro entrenador, uno que fue suyo en M−1 y ya no lo
   es, y uno que será suyo en M+1. Los siete cuerpos son idénticos byte a byte. _(crítico)_ (RN-18, D-23)
6. **Las rutas del personal siguen cerradas.** Con la sesión de E1 y el id de un alumno suyo, responden 403
   `SIN_PERMISO`, como hasta ahora: `GET /api/alumnos/{id}/carnet`, `/carnet/pdf`, `/asistencias`, `/horario`,
   `/renovacion` y `/ficha` (criterio 21), `POST /api/alumnos/buscar`, `GET /api/mensualidades?alumnoId={id}`,
   `GET /api/clases`, `GET /api/clases/ocupacion`, `GET /api/mi-panel` y `GET /api/mi-carnet`. _(crítico)_ (sección 2.1)
7. **Dos academias.** La persona P (mismo DNI, D-28) es entrenadora en A y en B, con clases y alumnos distintos. Con la
   sesión de A, ninguna ruta del entrenador trae nada de B, y los ids de alumnos y clases de B responden 404 o no
   aparecen. Con la transacción de A, la lectura de los alumnos del entrenador con el id de usuario de P en B no devuelve
   filas (RLS). Suspender B no cambia las respuestas de A. _(crítico)_ (D-23, D-28)

### C. Solo lectura

8. **Las rutas nuevas no escriben.** Después de llamar 20 veces a cada ruta del entrenador y a `GET /api/alumnos/{id}/ficha`,
   ninguna fila de `usuarios`, `alumnos`, `apoderados`, `fichas_medicas`, `clases`, `matriculas`, `matricula_clases`,
   `pagos`, `asistencias`, `inasistencias`, `movimientos_caja` ni `auditoria` cambia (comparación del contenido de cada
   tabla, como dueño), y no se registra auditoría. Cada lectura corre en una sola transacción de la academia
   `REPEATABLE READ` (DT-7), sin `FOR UPDATE`, `FOR SHARE` ni bloqueos consultivos. `POST`, `PUT`, `PATCH` y `DELETE`
   sobre `/api/mi-horario`, `/api/mis-alumnos/{id}`, `.../asistencias` y `/api/alumnos/{id}/ficha` responden 404 como una
   ruta inexistente. _(crítico)_ (DR-5)
9. **La cuenta del entrenador solo cambia su contraseña.** Una prueba recorre todos los manejadores de la aplicación real
   con un método distinto de `GET`, `HEAD` y `OPTIONS`, fuera de `/api/a/…`, `/api/plataforma/…` y `/api/salud`, y sin
   `DELETE /api/sesion` (como el criterio 15 de 011):
   - el único que el guard de permisos deja pasar al rol `ENTRENADOR` (por `@SoloSesion()` o por un `@Permiso` cuya
     fila tiene celda para `ENTRENADOR`) es `POST /api/sesion/clave`;
   - cada uno de los demás, pedido con la sesión de un entrenador (cambio de clave hecho), sin cuerpo o con `{}` y con los
     parámetros de la dirección llenos con ids que existen en su academia (un alumno suyo, su matrícula, su clase, un
     pago, la caja), responde 4xx y no cambia ninguna fila (la comparación del criterio 8).

   Si una historia futura (013, 014) agrega una escritura que deja pasar al entrenador, esta prueba falla hasta que su
   spec la agregue a la lista. _(crítico)_ (sección 2.1, DR-5)

### D. Horario (HU-18)

10. **Mi horario.** `GET /api/mi-horario` responde 200 con `miHorarioSchema` (estricto, «Contrato»): `hoy`
    (`AAAA-MM-DD`), `diaSemanaHoy` (1 a 7, lunes a domingo), `mes` (`AAAA-MM`, M) y `clases`: las clases del entrenador,
    ordenadas por día, hora de inicio e id, cada una con `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `inscritos`
    y `alumnos` (los alumnos del entrenador en esa clase, ordenados por apellidos, nombres e id). `inscritos` es el largo
    de `alumnos`. Una clase sin alumnos sale con `inscritos: 0`. Las clases inactivas y las de otros entrenadores no
    salen; un entrenador sin clases recibe `clases: []`. _(prueba obligatoria)_ (HU-18)
11. **Lo que lleva cada alumno de la lista.** Cada elemento de `alumnos` lleva exactamente `id`, `nombres`, `apellidos`,
    `edad` (`edadEnFecha` con hoy en Lima), `nivel` y `avisoMedico` (definición). Prueba con textos únicos sembrados en
    el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección y el grado del alumno; en todos los campos del
    apoderado y de la ficha médica; en los consentimientos, el QR, la foto, un pago por Yape con número de operación, un
    ajuste de monto con motivo y un registro posterior con motivo: ninguno aparece en el cuerpo, ni el aforo, el plan, el
    estado de la mensualidad o los datos de otros entrenadores. _(crítico)_ (RN-21, RNF-05, DR-1)
12. **Bordes de Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`: el domingo 29/11/2026 a las 23:59:59.999 de Lima,
    `hoy` es `2026-11-29` y `diaSemanaHoy` 7; el lunes 30/11 a las 19:30 (ya es 1/12 en UTC), `hoy` `2026-11-30`,
    `diaSemanaHoy` 1 y `mes` `2026-11`, con los alumnos de noviembre; el 1/12 a las 00:00:00.000, `mes` `2026-12`: quien
    no renovó ya no está y quien renovó para diciembre sí, aunque la tarea del cierre de mes no haya corrido. _(prueba
    obligatoria)_ (RNF-12)
13. **Aviso médico.** Unitarias de `tieneAvisoMedico`: `true` con alergias, enfermedades o medicamentos con texto
    visible; `false` sin ficha, con los tres en `null`, vacíos o solo con espacios o caracteres invisibles (los de
    `texto.ts`), y con solo `tipoSangre`, `seguro` o contacto de emergencia. _(prueba obligatoria)_ (RN-21, DR-1)

### E. Ficha del alumno para el entrenador (HU-20)

14. **Lo que lleva la ficha.** `GET /api/mis-alumnos/{id}` responde 200 con `fichaDelEntrenadorSchema` (estricto): `hoy`,
    `mesesDeAsistencia` (`[M, M−1]`), `alumno` (`id`, `nombres`, `apellidos`, `edad`, `esMenor`, `nivel`, `foto`),
    `fichaMedica` (`tipoSangre`, `alergias`, `enfermedades`, `medicamentos`, `seguro`, `contactoEmergencia` con `nombre` y
    `telefono`; o `null` si no tiene), `apoderado` (`nombres`, `apellidos`, `parentesco`, `telefono`; o `null`) y `clases`
    (las clases del entrenador que el alumno tiene en su matrícula de M: `id`, `nivel`, `diaSemana`, `horaInicio`,
    `horaFin`, ordenadas por día y hora). Prueba de las claves exactas para un adulto sin apoderado y para un menor con
    apoderado y ficha completa. _(crítico)_ (HU-20, RN-21, DR-1)
15. **Lo que no lleva la ficha.** Con los textos únicos del criterio 11: no aparecen el DNI, la fecha de nacimiento, el
    teléfono, el correo, la dirección ni el grado del alumno; ni el DNI ni el correo del apoderado; ni consentimientos,
    `qr_token` o contenido del QR, `foto_clave`, código o token de seguimiento, plan, montos, pagos, método o número de
    operación, ajuste de monto o su motivo, motivo de un registro posterior, quién registró una asistencia, ni las clases
    del alumno con otros entrenadores. _(crítico)_ (RNF-05, Ley 29733, DR-1)
16. **Clases y meses.** `clases` no trae las clases del alumno que dicta otro entrenador; después de un cambio de horario
    (010c), trae las de ahora. `mesesDeAsistencia` es siempre M y M−1, del más nuevo al más viejo. _(prueba obligatoria)_
    (HU-20, DR-2)
17. **Foto.** `alumno.foto` es `data:image/jpeg;base64,…` con la foto del alumno, leída con `leerFotoComoData` después de
    cerrar la transacción, o `null` si no tiene o no se puede leer (con el `warn` de la 008, sin la clave). Un fallo del
    almacén no cambia el 200. _(prueba obligatoria)_ (D-24, DR-1)
18. **Cabeceras, `HEAD` y registro técnico.** Las respuestas 200 de las rutas del entrenador y de la ficha de recepción
    llevan `Cache-Control: no-store`. `HEAD` sobre `/api/mi-horario` y `/api/mis-alumnos/…` responde 404 sin leer la base
    (los dos prefijos se suman a `PREFIJOS_SIN_HEAD`). Con el registro técnico en `debug`, ninguna línea de estas
    peticiones lleva nombres, edades, textos de la ficha médica ni el cuerpo de la respuesta. _(prueba obligatoria)_
    (Ley 29733, criterio 43 de 002)

### F. Asistencia de sus clases (HU-20)

19. **Asistencia del mes en sus clases.** `GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM` (sin `mes`, M) responde 200
    con `asistenciaDelMesSchema` (009b, sin cambios): `mes`, `matricula` (clases totales, usadas y restantes de la
    matrícula `VIGENTE` o `FINALIZADA` del alumno en ese mes, o `null`) y `registros`, con solo las asistencias y faltas
    sin cubrir de las clases del entrenador. Prueba: un alumno con c1 (de E1) y c2 (de E2), con asistencias, faltas y un
    registro posterior en las dos; la respuesta a E1 es igual a la de `GET /api/alumnos/{id}/asistencias` del mismo mes e
    instante pedida por el administrador, quitando los registros de c2; ningún registro de c2 aparece. `mes` distinto de
    M y de M−1, con otra forma o repetido responde 400 `SOLICITUD_INVALIDA` con el campo `mes`, antes de buscar al alumno.
    _(crítico)_ (sección 2.1 «sus clases», DR-2, DR-3)
20. **Bordes de la asistencia en Lima.** Con `RELOJ` fijo y `TZ=Asia/Tokyo`: la asistencia de la clase de 19:00 a 20:00
    del 30/11/2026 marcada a las 19:05 sale en `2026-11` y la consulta sin `mes` a las 19:30 es la de `2026-11`; el 1/12 a
    las 00:00:00.000, sin `mes` es `2026-12` y `mes=2026-11` se acepta (es M−1) si el alumno renovó y sigue en una clase
    del entrenador. _(prueba obligatoria)_ (RNF-12)

### G. Ficha para recepción (DR-6)

21. **Ficha completa para el administrador y la secretaria.** `GET /api/alumnos/{id}/ficha`, con
    `@Permiso('VER_FICHA_ALUMNO')` y alcance `TODO`, responde 200 con `fichaDelPersonalSchema` (estricto): `alumno`
    (`id`, `dni`, `nombres`, `apellidos`, `fechaNacimiento`, `edad`, `esMenor`, `telefono`, `correo`, `direccion`,
    `gradoColegio`, `nivel`, `estado`), `fichaMedica` (los campos del criterio 14, o `null`) y `apoderado` (`nombres`,
    `apellidos`, `dni`, `parentesco`, `telefono`, `correo`, o `null`). Sin consentimientos, QR, `foto_clave`, seguimiento,
    pagos ni montos. `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; las demás respuestas de acceso, las del criterio 4. Un
    `{id}` que no es UUID, inexistente, de otra academia o de un `CLIENTE`: 404 `NO_ENCONTRADO`. Con A y B, el alumno de B
    con la sesión de A responde 404. `HEAD`, 404 (`/alumnos` ya está en `PREFIJOS_SIN_HEAD`). _(crítico)_ (RN-21, sección
    2.1, D-23)

### H. Contratos

22. **Contratos compartidos.** En `packages/contratos/src/panel-entrenador.ts`: `miHorarioSchema`,
    `claseDeMiHorarioSchema`, `alumnoDeMiClaseSchema`, `fichaMedicaVisibleSchema`, `fichaDelEntrenadorSchema` y
    `fichaDelPersonalSchema`, estrictos; y `tieneAvisoMedico` (criterio 13). Pruebas unitarias: rechazan una clave de más
    (por ejemplo, `dni` dentro de `alumno` de la ficha del entrenador o de un alumno de la lista, `correo` dentro de su
    `apoderado`). _(prueba obligatoria)_

### I. Web

23. **Inicio y mi horario.** En `/panel`, la cuenta `ENTRENADOR` (alcance `SUS_ALUMNOS` de `VER_FICHA_ALUMNO`) ve la
    opción «Mi horario», que lleva a `/panel/mi-horario`:
    - **Hoy** (por defecto): las clases de `diaSemanaHoy`, cada una con la hora, el nivel y «N alumnos»; si no tiene,
      «Hoy no tienes clases»;
    - **Semana:** las clases de lunes a domingo, con los mismos datos;
    - al tocar una clase, la lista de sus alumnos con nombre, edad, nivel y la marca «Aviso médico» cuando corresponde;
      cada nombre lleva a `/panel/mis-alumnos/{id}`.

    El día, el mes y la semana salen de la API (`hoy`, `diaSemanaHoy`, `mes`), nunca del reloj del navegador. Las claves
    de TanStack Query llevan la identidad de la sesión. El personal y el alumno no ven la opción. _(prueba obligatoria,
    componentes)_ (HU-18, RNF-01)
24. **Ficha para el entrenador.** `/panel/mis-alumnos/{id}` muestra arriba, destacados, los datos médicos: alergias,
    enfermedades y medicamentos (o «Sin datos registrados»), tipo de sangre, seguro y el contacto de emergencia con su
    teléfono como enlace `tel:`; después, nombre, edad, nivel, foto (o «Foto pendiente»), el apoderado con su teléfono si
    lo tiene, sus clases con este entrenador y la asistencia con un selector de mes (`mesesDeAsistencia`), con
    `ListaDeAsistencia` (011). No tiene campos de texto ni botones para editar, registrar asistencia, subir o cambiar nada;
    sus acciones son el selector de mes y «Volver a mi horario». Un 404 muestra «No encontramos a este alumno entre los
    tuyos.»; un 401 lleva al ingreso; otro error ofrece «Volver a intentar». _(prueba obligatoria, componentes)_ (HU-20,
    RN-21)
25. **Solo lectura en la web del entrenador.** Las páginas `/panel/mi-horario` y `/panel/mis-alumnos/{id}` no tienen
    campos de texto, ni botones o enlaces para editar, registrar asistencia, cobrar, cambiar horario o subir archivos.
    Muestran «Para corregir un dato del alumno, avisa a recepción.». _(prueba obligatoria, componentes)_ (DR-5)
26. **Ficha en recepción (DR-6).** En `/panel/alumnos/{id}`, quien tiene `VER_FICHA_ALUMNO` con alcance `TODO` ve la
    sección «Ficha», con los datos médicos destacados primero (como en el criterio 24), los datos personales y el
    apoderado, en solo lectura. _(prueba obligatoria, componentes)_ (RN-21)
27. **Flujo completo.** Una prueba E2E con Playwright: el entrenador ingresa en `/a/{academia}/ingresar` con su DNI,
    cambia la contraseña obligatoria, ve en «Mi horario» su clase con «2 alumnos», abre la lista, ve «Aviso médico» en el
    alumno con alergia, abre su ficha y ve la alergia; no ve al alumno de otro entrenador en ninguna lista, y al abrir a
    mano `/panel/mis-alumnos/{id de ese alumno}` ve «No encontramos a este alumno entre los tuyos.». _(prueba
    obligatoria, E2E)_ (HU-18, HU-20, RN-18)
28. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 012»: rutas, definición de «sus alumnos»,
    permisos reutilizados, el inventario de escrituras del entrenador y la regla para las historias siguientes de
    «Reglas para las historias siguientes» de esta spec), la guía de Windows («Ver el panel del entrenador») y la nota de
    la 012 en `specs/backlog.md`. _(revisor)_

## Casos límite

- **Día 1 del mes:** quien no renovó deja de ser alumno del entrenador a las 00:00 de Lima, aunque la tarea del cierre de
  mes no haya corrido. Si renueva el día 3, vuelve a aparecer en ese momento.
- **Últimos días del mes:** quien ya renovó para M+1 en otra clase sigue en la de M hasta fin de mes; en la nueva aparece
  el día 1.
- **Pago en verificación:** un alumno vencido que renueva M con Yape no aparece hasta que se aprueba (tampoco puede marcar
  asistencia, `PAGO_EN_VERIFICACION` de 009).
- **Alumno con clases de dos entrenadores:** los dos lo ven; cada uno ve solo sus clases en la ficha y solo la asistencia
  de sus clases.
- **Reasignación de una clase a mitad de mes:** el nuevo entrenador ve la asistencia de esa clase desde el día 1 del mes,
  también la de antes de la reasignación (DR-4).
- **Clase sin alumnos:** sale en el horario con «0 alumnos» y una lista vacía.
- **Sin ficha médica:** `fichaMedica: null`, `avisoMedico: false`; la web dice «Sin ficha médica registrada. Avisa a
  recepción.».
- **Adulto sin apoderado:** `apoderado: null`; la web no muestra la sección.
- **Entrenador sin clases o con todas inactivas:** `clases: []`; la web dice «Todavía no tienes clases asignadas».
- **Domingo:** `diaSemanaHoy` 7; las clases de los domingos existen si el administrador las creó (004).
- **Entrenador desactivado o con la clave restablecida:** 401 en la siguiente petición (002).

## Reglas de negocio aplicables

- RN-18: el entrenador solo ve a sus propios alumnos (definición «Alumno del entrenador»).
- RN-21: los datos médicos y las alergias los ven la secretaria, el administrador y el entrenador del alumno, destacados.
- HU-18 y HU-20: horario semanal y diario con nivel e inscritos; lista de alumnos; ficha en solo lectura con historial.
- Sección 2.1: ficha «solo los suyos»; asistencia «sus clases»; el entrenador no registra asistencia, no cobra ni ve
  carnets.
- RNF-05 y Ley 29733: acceso restringido a datos de salud y de menores (DR-1).
- D-23 y D-28: cada academia aparte, aunque la persona sea la misma.

## Reglas para las historias siguientes

Para documentar en `docs/arquitectura.md` (criterio 28):

- **«Sus alumnos» tiene una sola fuente.** Toda ruta que deje al entrenador leer o escribir algo de un alumno (013
  evaluaciones con `EDITAR_RENDIMIENTO`, 014 multimedia con `SUBIR_MULTIMEDIA`) decide con `leerAlumnoDelEntrenador`, en
  la misma transacción que la escritura; un alumno que no es suyo es el 404 de la 008. Si una historia cambia quién es
  «suyo» (por ejemplo, la 018 con una recuperación en su clase o la 020 con una asistencia en otro horario), lo decide su
  spec con Bryan y cambia esa función, no una consulta aparte.
- **Inventario de escrituras del entrenador.** Una escritura nueva que deje pasar al `ENTRENADOR` se agrega a la lista del
  criterio 9 en la spec que la crea.

## Contrato

- **Endpoints:**
  - `GET /api/mi-horario` → 200 `miHorarioSchema`: `{ hoy, diaSemanaHoy, mes, clases: ClaseDeMiHorario[] }`, con
    `ClaseDeMiHorario = { id, nivel, diaSemana, horaInicio, horaFin, inscritos, alumnos: AlumnoDeMiClase[] }` y
    `AlumnoDeMiClase = { id, nombres, apellidos, edad, nivel, avisoMedico }`. Errores: 401, 403 (`SIN_PERMISO`,
    `CAMBIO_DE_CLAVE_OBLIGATORIO`).
  - `GET /api/mis-alumnos/{id}` → 200 `fichaDelEntrenadorSchema`:
    `{ hoy, mesesDeAsistencia: [M, M−1], alumno: { id, nombres, apellidos, edad, esMenor, nivel, foto: string | null },
    fichaMedica: FichaMedicaVisible | null, apoderado: { nombres, apellidos, parentesco, telefono } | null,
    clases: { id, nivel, diaSemana, horaInicio, horaFin }[] }`, con
    `FichaMedicaVisible = { tipoSangre, alergias, enfermedades, medicamentos, seguro, contactoEmergencia: { nombre,
    telefono } }` (los textos opcionales en `null`). Errores: los anteriores y 404 `NO_ENCONTRADO`.
  - `GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM` → 200 `asistenciaDelMesSchema` (009b). Errores: los anteriores y
    400 `SOLICITUD_INVALIDA` (campo `mes`).
  - `GET /api/alumnos/{id}/ficha` (DR-6) → 200 `fichaDelPersonalSchema`:
    `{ alumno: { id, dni, nombres, apellidos, fechaNacimiento, edad, esMenor, telefono, correo, direccion, gradoColegio,
    nivel, estado }, fichaMedica: FichaMedicaVisible | null, apoderado: { nombres, apellidos, dni, parentesco, telefono,
    correo } | null }`. Errores: 401, 403, 404.
  - Todas con `Cache-Control: no-store`.
- **Eventos:** ninguno. Sin correos.
- **Permisos:** `VER_FICHA_ALUMNO` (`SUS_ALUMNOS` para el entrenador; `TODO` para la ficha de recepción) y
  `VER_REPORTES_ASISTENCIA` (`SUS_CLASES`). Sin cambios en `MATRIZ_PERMISOS` (DT-2).

## Cambios al modelo de datos

- Ninguno. Sin migración, tablas, columnas, índices, privilegios ni políticas: las lecturas usan lo que crearon la 004
  (`clases` y su índice parcial por entrenador y bloque), la 005 (`alumnos`, `apoderados`, `fichas_medicas`,
  `matriculas`, `matricula_clases`) y la 009 (`asistencias`, `inasistencias`), todas con RLS y `SELECT` para la app. Si la
  implementación necesitara un índice (por ejemplo, `clases (academia_id, entrenador_id)` para las inactivas), se agrega
  aquí antes de tocar el código.

## Fuera de alcance

- Evaluaciones, nivel por estilo y recomendar cambio de nivel (013, HU-21); fotos y videos (014, HU-22); pagos recibidos
  (019, HU-39); asistencia del propio entrenador (Fase 3, HU-16, D-02).
- Registrar la asistencia de su clase (DR-5) o ver quién marcó hoy (DR-7, cambiada por P16 en la 025b: ver su nota): la matriz no le da `REGISTRAR_ASISTENCIA`, y el
  reporte de asistencia por clase (R4) es de la Fase 3.
- Recuperaciones, días de cierre y asistencias en otro horario en el horario del entrenador (017, 018 y 020; HU-41: «el
  entrenador también la ve en el suyo»).
- Entrenador suplente o historial de asignaciones por fecha (DR-4).
- Datos propios del entrenador (teléfono, especialidad), que la 002 y la 004 dejaron para la 012 (DR-9).
- Editar la ficha médica o los datos del alumno desde cualquier pantalla (ninguna HU lo pide en esta historia).
- Que el administrador vea el horario de un entrenador como él lo ve (ya tiene `/panel/clases`, 004).
- Registro en auditoría de quién consulta una ficha (DR-8).
- Un límite de peticiones propio: es el pendiente general de la 006 (DT-14 de 006).

## Impacto en especificaciones anteriores

- **009 (DT-13, criterio 31):** el alcance `SUS_CLASES` llega por una ruta nueva. `GET /api/alumnos/{id}/asistencias` no
  cambia (el entrenador sigue en 403, criterio 6). `leerDelMes` recibe un filtro opcional de clases (DT-9 del plan) sin
  cambiar la respuesta de la 009b ni de la 011; sus pruebas protegidas no se tocan y se corren por archivo.
- **004 («Fuera de alcance»):** se cumple el horario del entrenador; los datos propios del entrenador no se hacen (DR-9).
- **005 («Fuera de alcance»):** la ficha con datos médicos para el personal llega con el criterio 21 (DR-6).
- **008 (criterio 19) y 009b (criterio 32):** `/panel/alumnos/{id}` suma la sección «Ficha» (DR-6); lo demás de la página
  no cambia.
- **011:** sin cambios. Las rutas nuevas son `GET`, así que el inventario del alumno (criterio 15 de 011) no cambia; el
  alumno recibe 403 en todas (criterios 4 y 21).
- **002 (matriz, criterio 26):** no cambia (DT-2).
- **`PREFIJOS_SIN_HEAD`** (`caja/head-sin-ruta.ts`) suma `/mi-horario` y `/mis-alumnos`.

## Riesgos aceptados

- **Asignación sin historial (DR-4):** quién es el entrenador de una clase es lo que dice `clases.entrenador_id` ahora. El
  nuevo entrenador ve la asistencia de esa clase anterior a la reasignación, y el anterior deja de verla. La auditoría de
  la 004 guarda quién reasignó y cuándo.
- **Datos médicos en el celular del entrenador (RNF-01):** quedan en pantalla mientras la sesión esté abierta (12 horas
  para el personal, 002). Lo mitigan `no-store`, que cerrar sesión limpia la caché de la web (002) y que la ficha solo se
  carga al abrirla.
- **Lecturas sin auditoría (DR-8):** como el resto de las lecturas del sistema; RN-22 y RNF-06 piden auditar escrituras.
- **Sin límite de peticiones propio:** como el resto de la API con sesión (DT-14 de 006).

## Decisiones

- Las decisiones técnicas (DT-1 a DT-24) están en «Decisiones» de [`plan.md`](plan.md), cada una con su alternativa; el
  orquestador aceptó DT-1 a DT-20 el 29/11/2026 y DT-21 a DT-24 durante la implementación. Las decisiones del responsable
  (DR-1 a DR-9) están en «Resueltas».
- Resuelto por los documentos, sin pregunta: el entrenador no registra asistencia ni cobra (sección 2.1); la ficha es de
  solo lectura y los datos médicos van destacados (HU-20, RN-21, 4.6); la ficha del personal es de `ADMIN` y `SECRETARIA`
  con alcance total (sección 2.1); cada clase tiene un solo entrenador (RN-10, modelo de la 004).

## Preguntas abiertas

Ninguna. Las nueve preguntas de negocio (P1 a P9) quedaron resueltas: ver «Resueltas».

## Resueltas

Decisiones del responsable. Bryan aprobó la propuesta de cada pregunta el 29/11/2026.

- **DR-1 (pregunta P1). Qué ve el entrenador en la ficha.** HU-20 dice «datos generales, médicos y de alergias»; RN-21 le
  da los médicos; RNF-05 pide acceso restringido a los datos de salud y de menores. **Decidido por Bryan el 29/11/2026 (la
  propuesta):** nombre, edad, nivel y foto (para reconocerlo en la piscina); la ficha médica completa con el contacto de
  emergencia; del apoderado, solo nombre, parentesco y teléfono (para una emergencia); y en la lista de la clase, la
  marca «Aviso médico» cuando hay alergias, enfermedades o medicamentos. No ve DNI, fecha de nacimiento, teléfono, correo,
  dirección ni colegio del alumno, ni el DNI ni el correo del apoderado, ni pagos. Alternativa descartada: lo mismo que
  recepción (todo), o solo los datos médicos, sin apoderado ni foto. _(Criterios 11, 13 a 15, 17 y 24.)_
- **DR-2 (pregunta P2). Quiénes son sus alumnos y si ve los de meses pasados.** **Decidido por Bryan el 29/11/2026 (la
  propuesta):** sus alumnos son los que tienen pagada la mensualidad del mes en curso con al menos una de sus clases; no
  los clientes, ni quien tiene el pago en verificación, ni los inactivos. Quien deja de ser su alumno (no renovó o se
  cambió de horario) desaparece de su panel. De un alumno suyo, ve la asistencia del mes en curso y del anterior, como
  recepción. Alternativa descartada: que también vea a sus alumnos de meses pasados, con su ficha, aunque ya no estén en
  su clase. _(Definición «Alumno del entrenador»; criterios 1, 5, 14, 16 y 19.)_
- **DR-3 (pregunta P3). Asistencia de sus clases o toda.** La matriz dice «Ver reportes de asistencia: sus clases».
  **Decidido por Bryan el 29/11/2026 (la propuesta):** en la ficha, el entrenador ve solo la asistencia y las faltas de
  sus clases; si el alumno va los martes con otro entrenador, esos días no le salen. Alternativa descartada: toda la
  asistencia del alumno en el mes. _(Definición «Asistencia de sus clases»; criterio 19.)_
- **DR-4 (pregunta P4). Cambio de entrenador y suplente.** El sistema guarda un entrenador por clase, sin fechas.
  **Decidido por Bryan el 29/11/2026 (la propuesta):** vale el de ahora. Si el administrador reasigna la clase, el nuevo
  entrenador ve a esos alumnos y su asistencia de esa clase desde ese momento, incluida la anterior, y el anterior deja de
  verlos. No hay suplente: si alguien cubre una clase, el administrador se la reasigna por esos días y luego la devuelve.
  Alternativa descartada: guardar el historial de entrenadores por clase y fecha, con suplentes por día (una historia
  aparte, más grande). _(Definición «Clases del entrenador»; criterio 2; «Riesgos aceptados»; DT-4.)_
- **DR-5 (pregunta P5). Si registra algo desde su panel.** **Decidido por Bryan el 29/11/2026 (la propuesta):** no; en la
  012 todo es de solo lectura. Las evaluaciones llegan con la 013, las fotos y videos con la 014 y sus pagos recibidos con
  la 019; la asistencia la sigue marcando recepción (matriz). Alternativa descartada: dejarle marcar la asistencia de su
  clase, lo que cambia la matriz y la 009. _(Criterios 8, 9 y 25.)_
- **DR-6 (pregunta P6). Ficha con datos médicos también para recepción.** Hoy la ficha de recepción
  (`/panel/alumnos/{id}`) no muestra los datos médicos ni el apoderado que se guardan en la inscripción. **Decidido por
  Bryan el 29/11/2026 (la propuesta):** se suma en esta historia la sección «Ficha» para el administrador y la secretaria,
  con todos los datos personales, del apoderado y médicos, en solo lectura. Alternativa descartada: dejarla para otra
  historia y que la 012 sea solo del entrenador. _(Criterios 21 y 26; DT-10.)_
- **DR-7 (pregunta P7). Quién llegó hoy.** **Decidido por Bryan el 29/11/2026 (la propuesta):** la lista de la clase no
  dice quién marcó asistencia hoy; eso es el reporte R4 de la Fase 3. Alternativa descartada: mostrar en la lista de la
  clase de hoy «Llegó 18:05», «Tarde» o «Aún no». _(«Fuera de alcance».)_
  **Nota (cambio por P16):** desde la 025b, el entrenador ve quién llegó hoy a sus clases, con la hora de llegada, en
  `GET /api/mi-horario/asistencia-de-hoy` (criterios 32 a 38 de [`specs/025-lista-alumnos/spec.md`](../025-lista-alumnos/spec.md)).
  P16 de Bryan (10/12/2026) cambia esta DR-7; `GET /api/mi-horario` no cambia. La decisión de arriba queda como historia.
- **DR-8 (pregunta P8). Registro de quién mira una ficha.** **Decidido por Bryan el 29/11/2026 (la propuesta):** no se
  registra; la auditoría es de escrituras (RN-22). Alternativa descartada: registrar cada consulta de una ficha con datos
  médicos (quién y cuándo), como evidencia para la Ley 29733, con una escritura en cada lectura. _(«Fuera de alcance» y
  «Riesgos aceptados».)_
- **DR-9 (pregunta P9). Teléfono y especialidad del entrenador.** La 002 y la 004 dejaron «datos propios del entrenador»
  para la 012, pero ninguna HU de esta historia los usa. **Decidido por Bryan el 29/11/2026 (la propuesta):** no en la
  012; si hacen falta, una historia pequeña del administrador. Alternativa descartada: agregarlos aquí (migración en
  `usuarios` y pantalla de usuarios). _(«Fuera de alcance» e «Impacto en especificaciones anteriores».)_
