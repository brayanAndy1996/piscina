# 041 · Entrenador: qué ve y qué se aprueba

- **Historias y requerimientos:** HU-18, HU-20 a HU-22, RN-05, RN-18, RN-19, RN-21, RN-22, RN-29, RNF-05, RNF-06, RNF-12 y sección
  2.1; D-14, D-15, D-23, D-28, D-29, D-31, D-32, D-35, D-41 (punto 2), D-42 (punto 2) y **D-43, punto 16, P6 y P7**.
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43).
- **Specs que cambia:** [012](../012-panel-entrenador/spec.md), [013](../013-evaluaciones-nivel/spec.md) y
  [014](../014-multimedia/spec.md). Detalle en «Impacto en especificaciones anteriores».
- **Ruta crítica:** sí. Permisos, datos de salud y de menores (Ley 29733), panel del alumno y aislamiento entre academias.
- **Estado:** aprobada por Bryan el 22/12/2026, con las dos entregas y las propuestas de P-1 a P-4.

## Objetivo

El entrenador podrá atender a cualquier alumno de la academia, no solo a los de sus clases, viendo de él únicamente lo necesario
para cuidarlo en la piscina. Todo lo que proponga (nivel, evaluación, comentarios y fotos) quedará pendiente hasta que la
secretaria o el administrador lo confirme, y la familia no verá nada antes.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **041a · Ficha limitada y aprobaciones** | Ver a todos con datos limitados, buscador, evaluación y comentarios con aprobación, bandeja única con los cambios de nivel | 1 a 35 | Sí |
| **041b · Fotos con aprobación** | Fotos de cualquier alumno, pendientes hasta aprobarse; la secretaria las ve | 36 a 49 | Sí |

Cada una con su PR y hasta 3 rondas. Entre las dos, el sistema queda coherente: las fotos siguen como hoy, solo para los alumnos
de sus clases. Se parte porque las fotos tienen su propia superficie de ataque (archivos, borrado, limpieza).

## Clasificación de ruta crítica

- **Qué ve el entrenador (1 a 9):** pasa de sus alumnos a todos los menores de la academia; una clave de más es una filtración.
- **Modelo (10 y 11):** lo pendiente no se puede mezclar con lo confirmado ni cruzar academias.
- **Propuestas y resolución (12 a 25):** quién confirma, qué se confirma exactamente, una sola vez y con auditoría.
- **Quién ve cada estado (26 a 28) e inventario de escrituras (30).**
- **Fotos (36 a 46):** imágenes de menores: quién las ve, consentimiento y borrado.

Los demás llevan _(prueba obligatoria)_ o los verifica el revisor.

## Definiciones

Se reutilizan M, M−1, «ahora» y hoy (010); clases del entrenador, alumno del entrenador y aviso médico (012); evaluación, escala y
recomendación (013); estados y límite del mes de las fotos, y consentimiento de imagen vigente (014). A y B son academias; AD, un
administrador; S, una secretaria; E1 y E2, entrenadores de A; X1 tiene una clase con E1 y X2 no tiene ninguna con él.

- **Alumno visible para el entrenador:** cualquier alumno de la academia de la sesión cuyo `estado` no es `CLIENTE` (sin pago
  confirmado todavía no es alumno, RN-05) ni `INACTIVO`. Incluye al que tiene la mensualidad vencida.
- **Alumno de sus clases:** el «alumno del entrenador» de la 012, sin cambios. Decide el horario, la asistencia y las clases.
- **Propuesta:** un cambio de nivel, una evaluación, un comentario o una foto (041b) que envía un entrenador.
- **Estados:** `PENDIENTE` → `CONFIRMADA`, `RECHAZADA` (con motivo) o, solo la evaluación, `REEMPLAZADA` (el entrenador envió otra
  versión). Un comentario confirmado puede pasar a `ANULADA` (P-3). El nivel conserva los suyos: `APROBADA` y `RECHAZADA`.
- **Quien resuelve:** AD o S.

## Qué ve hoy el entrenador y cómo queda

| Dato de hoy | Con D-43 |
| --- | --- |
| Nombres, apellidos, edad y nivel | Sigue, de cualquier alumno |
| Alergias, enfermedades y medicamentos; la marca «Aviso médico» de su lista | Sigue, de cualquier alumno |
| Nombre del apoderado | Sigue, de cualquier alumno |
| **Tipo de sangre, seguro y contacto de emergencia (nombre y teléfono)** | **Fuera** |
| **Teléfono y parentesco del apoderado; la marca «Menor de edad»** (se deduce de la edad) | **Fuera** |
| «Mi horario», quién llegó hoy, «Asistencia de mis clases», recuperaciones, cierres y particulares | Sigue, solo de sus clases (HU-18, D-42) |
| Foto del carnet, evaluaciones anteriores y nivel por estilo; los comentarios confirmados, que son nuevos | De cualquier alumno (P-1) |
| Clases y asistencia dentro de la ficha | Solo si es de sus clases y solo las de sus clases (P-1) |
| Fotos | Las aprobadas de cualquier autor y las suyas pendientes (041b) |

## Criterios de aceptación

### 041a · Qué ve el entrenador

1. **[a] Matriz.** `VER_FICHA_ALUMNO` del entrenador pasa de `SUS_ALUMNOS` a `DATOS_LIMITADOS`; `EDITAR_RENDIMIENTO`, de
   `SUS_ALUMNOS` a `CON_APROBACION`; y nace `APROBAR_PROPUESTAS` con `ADMIN` y `SECRETARIA` en `TODO`. Nada más cambia: el
   entrenador sigue sin `REGISTRAR_ASISTENCIA`, `VER_CARNET` ni las rutas del personal (403, criterio 6 de 012), también con el id
   de X2. _(crítico)_ (sección 2.1, D-43)
2. **[a] A quién ve.** Con la sesión de E1, `GET /api/mis-alumnos/{id}`, `.../evaluaciones` y `.../comentarios` responden 200 para
   X1 y para X2: alumno de E2, sin matrícula en M, con la mensualidad vencida, o con la renovación en verificación. Responden 404
   `NO_ENCONTRADO`, con el cuerpo de la 008 e idéntico byte a byte, para un id que no es UUID, uno que no existe, uno de B, un
   `CLIENTE` y un `INACTIVO`. Las escrituras de 12, 17 y 19 deciden con la misma función, dentro de su transacción. Los agregados
   del criterio 3 de 012 (`?entrenadorId=`, cabeceras, cuerpo) no cambian nada. _(crítico)_ (D-43, RN-05, D-23)
3. **[a] La ficha.** `GET /api/mis-alumnos/{id}` responde con `fichaDelEntrenadorSchema`, estricto: `hoy`, `mesesDeAsistencia`,
   `alumno` (`id`, `nombres`, `apellidos`, `edad`, `nivel`, `foto`), `fichaMedica` (`alergias`, `enfermedades`, `medicamentos`; o
   `null`), `apoderado` (`nombres`, `apellidos`; o `null`) y `clases` (las de E1 en la matrícula de M; `[]` si no es de sus
   clases). Claves exactas para X1 y X2, un adulto sin apoderado, un menor con todo y un alumno sin ficha médica. La API lee de la
   base solo esas columnas. _(crítico)_ (D-43, RN-21, P-1)
4. **[a] Lo que ninguna respuesta del entrenador lleva.** Con textos únicos sembrados en todos los campos del alumno, el
   apoderado, la ficha médica, los consentimientos, el QR, un pago y la auditoría, ninguna ruta que el entrenador puede llamar
   (`/api/mis-alumnos/…`, `/api/mi-horario/…`, `/api/mis-propuestas`, el reporte de sus clases) trae DNI, fecha de nacimiento,
   teléfonos, correos, dirección, grado, tipo de sangre, seguro, contacto de emergencia, parentesco, pagos, tokens, claves de
   archivo ni las clases del alumno con otro entrenador. Los errores y el registro técnico, tampoco. _(crítico)_ (Ley 29733)
5. **[a] La asistencia sigue siendo de sus clases.** `GET /api/mis-alumnos/{id}/asistencias`, `GET /api/mi-horario` y lo que
   cuelga de él responden lo mismo que hoy: la asistencia de X2 pedida por E1 es 404 aunque su ficha sea 200. Si el administrador
   reasigna la clase de X1 a E2, la siguiente petición de E1 da la ficha con `clases: []` y la asistencia, 404. _(crítico)_ (D-42,
   012 criterios 2 y 19)

### 041a · Buscador

6. **[a] Buscar por nombre.** `POST /api/mis-alumnos/buscar` con `{ texto }` (de 3 a 60 caracteres y al menos una palabra de 3 o
   más) responde 200 con `{ alumnos: [{ id, nombres, apellidos, edad, nivel }], hayMas }`: solo alumnos visibles de la academia,
   como mucho 20, por apellidos, nombres e id. No distingue mayúsculas ni tildes, y `%`, `_` y `\` son texto. El texto va en el
   cuerpo, no en la dirección, y no queda en ningún registro. _(crítico)_ (D-43)
7. **[a] No sirve para copiar el padrón.** No hay lista sin texto, ni páginas, ni total: solo `hayMas`. `"a e i"`, `"  "`, un texto
   de 2 letras, sin texto o con otra clave (`pagina`, `limite`, `academiaId`) es 400 `SOLICITUD_INVALIDA`. Buscar un DNI real de 8
   dígitos, su apellido junto al DNI o un teléfono da una lista vacía: la búsqueda no lee esas columnas ni confirma que existan.
   Más de 30 búsquedas por minuto del mismo usuario responden 429 `DEMASIADAS_SOLICITUDES`, sin afectar a otro entrenador. `ADMIN`,
   `SECRETARIA` y `ALUMNO`, 403. _(crítico)_ (Ley 29733)
8. **[a] Queda registrado quién abre la ficha de un alumno que no es de sus clases (P-2).** Cuando E1 abre la ficha de X2, se
   escribe una entrada `FICHA_CONSULTADA` (entidad `alumno`, su id, actor E1 e IP, sin datos del alumno), como mucho una por
   entrenador, alumno y día de Lima; si la auditoría falla, la ficha no se entrega (500). La de X1, un 404, las búsquedas y las
   lecturas de recepción no escriben nada. _(crítico)_
9. **[a] Dos academias.** La persona P es entrenadora en A y en B, y Q, alumna en las dos. Con la sesión de A, la búsqueda, la
   ficha, las propuestas y la bandeja no traen nada de B, y los ids de B son 404 y no escriben. Con la transacción de A, leer las
   dos tablas nuevas con ids de B no devuelve filas. Suspender B no cambia las respuestas de A. _(crítico)_ (D-23, D-28)

### 041a · Modelo

10. **[a] `propuestas_evaluacion`.** La tabla de «Cambios al modelo» guarda cada versión que envía el entrenador; `evaluaciones` no
    cambia y tiene **solo lo confirmado**. Como app y como dueño: dos `PENDIENTE` del mismo alumno, mes y entrenador, 23505; las
    reglas de contenido de `evaluaciones` (013), también aquí; un `INSERT` que no es `PENDIENTE` o trae resolución, un cambio de
    contenido, autor, alumno o mes, y resolver dos veces, 23514 (o 42501 como app); una confirmada o rechazada sin quién y cuándo, y una
    rechazada sin motivo, 23514; `DELETE` como app, 42501; alumno, entrenador o quien resuelve de otra academia, 23503; RLS activada y
    forzada con la forma del criterio 132 de 001. _(crítico)_ (D-23, P6)
11. **[a] `comentarios_alumno`.** Las mismas pruebas de estado, llaves, RLS y privilegios. Además: texto de 3 a 1 000 caracteres;
    `ANULADA` solo desde `CONFIRMADA`, con quién, cuándo y motivo; `clave_idempotencia` única por entrenador. _(crítico)_ (P7)

### 041a · Evaluación mensual (P6)

12. **[a] Queda pendiente.** `PUT /api/mis-alumnos/{id}/evaluacion`, con el cuerpo y las validaciones de hoy (013 criterio 9,
    D-32), para cualquier alumno visible, crea la propuesta `PENDIENTE` de (alumno, M, E1) y responde 200 con
    `{ evaluacion: { mes, …campos, actualizadaEn, estado } }`. No toca `evaluaciones`, el nivel ni nada más, ni audita. El mes
    distinto de M sigue en 409 `MES_CAMBIO`. No hay forma de escribir la de otro entrenador ni de confirmar la propia. _(crítico)_
    (D-43)
13. **[a] Otra versión.** Con una `PENDIENTE`, un `PUT` distinto la pasa a `REEMPLAZADA` y crea otra, con otro id. Con el mismo
    contenido que la pendiente, o que la confirmada si no hay pendiente, responde 200 sin escribir. Dos `PUT` a la vez dejan una
    sola `PENDIENTE`, con el contenido completo de uno de los dos; ni 500 ni `40P01`, tampoco junto al marcado de asistencia, el
    cambio de horario o el cierre de mes. _(crítico)_
14. **[a] Confirmar la evaluación.** `POST /api/aprobaciones/evaluaciones/{id}/aprobacion` pasa la propuesta a `CONFIRMADA` y crea o
    reemplaza la fila de `evaluaciones` de (alumno, mes, entrenador) con **exactamente** lo que tenía ese id. `actualizadaEn` es
    cuándo la escribió el entrenador, no cuándo se confirmó. Se puede confirmar después de terminado el mes: queda en su mes. Si el
    entrenador la reemplazó mientras S la leía, 409 `SOLICITUD_YA_RESUELTA` con `estado: 'REEMPLAZADA'`: S nunca confirma algo que
    no vio. _(crítico)_ (P6)
15. **[a] Una corrección no borra lo confirmado.** Con noviembre confirmado, E1 envía otra versión: hasta que se resuelva, el alumno,
    recepción y E2 siguen viendo la confirmada, también en el nivel por estilo. Si se rechaza, la confirmada queda igual y E1 puede
    enviar otra dentro del mes. _(crítico)_
16. **[a] Bordes de Lima.** Con `TZ=Asia/Tokyo`: el 30/11 a las 23:59:59.999 se acepta noviembre y el 1/12 a las 00:00:00.000
    responde `MES_CAMBIO`, también para corregir una rechazada. Un alumno que no renovó sigue visible el 1/12 y admite diciembre.
    _(prueba obligatoria)_ (RNF-12, 013 DR-4)

### 041a · Cambio de nivel

17. **[a] Recomendar a cualquiera.** `POST /api/mis-alumnos/{id}/recomendacion-nivel` sigue como el criterio 14 de 013, para
    cualquier alumno visible. Sigue habiendo una sola pendiente por alumno; con una de E2, E1 recibe `RECOMENDACION_PENDIENTE`.
    Una pendiente no cambia el nivel en ninguna pantalla. _(crítico)_ (D-43, 013)
18. **[a] Aprobar y rechazar no cambian.** `POST /api/cambios-de-nivel/{id}/aprobacion` y `/rechazo` conservan contrato, bloqueos,
    errores y auditoría (013, criterios 17 a 20), y pasan a pedir `APROBAR_PROPUESTAS`. Si recepción ya cambió el nivel
    directamente (029), aunque sea al propuesto, la bandeja muestra el nivel de ahora, aprobar da 409 `NIVEL_DESACTUALIZADO` y solo
    queda rechazar. _(crítico)_ (D-41, 029 criterio 2.8)

### 041a · Comentarios (P7)

19. **[a] Escribir.** `POST /api/mis-alumnos/{id}/comentarios` con `{ texto, claveIdempotencia }` (texto de 3 a 1 000 caracteres, en
    una línea como las observaciones, D-32) crea un comentario `PENDIENTE` y responde 201 con `{ comentario }`; la misma clave con
    el mismo alumno y texto, 200 con el mismo; con otro alumno u otro texto, 409 `CLAVE_YA_USADA`. Con 10 pendientes de E1 en ese
    alumno, 409 `LIMITE_DE_COMENTARIOS`. No se edita: se escribe otro. No audita. _(crítico)_ (D-43)
20. **[a] Confirmar o rechazar un comentario.** `POST /api/aprobaciones/comentarios/{id}/aprobacion` y `/rechazo` (`{ motivo }`, de 3 a
    200). Desde que se confirma, y no antes, lo ven el alumno y su apoderado, el personal y los entrenadores. _(crítico)_ (P7)
21. **[a] Anular uno confirmado (P-3).** `POST /api/aprobaciones/comentarios/{id}/anulacion` con `{ motivo }`: deja de verse desde la
    siguiente petición para la familia, el personal y los demás entrenadores; su autor lo ve «Anulado», con el motivo. Uno
    pendiente, rechazado o ya anulado, 409 `SOLICITUD_YA_RESUELTA`. El entrenador no puede (403). _(crítico)_

### 041a · Bandeja de aprobaciones

22. **[a] Una sola bandeja.** `GET /api/aprobaciones?tipo=NIVEL|EVALUACION|COMENTARIO` (sin `tipo`, todos; otro valor o repetido, 400)
    responde con `bandejaDeAprobacionesSchema`: `pendientes`, de la más antigua a la más nueva y luego por id, como mucho 200;
    `hayMas`; y `totales`, cuántas hay de cada tipo. Cada una lleva `id`, `tipo`, `creadaEn`, el alumno (`id`, `nombres`,
    `apellidos`, `nivel`), el entrenador (nombre) y su contenido: los niveles y el motivo; la evaluación con `confirmada`, la que hoy
    está confirmada de ese mes o `null`; o el texto. Sin DNI ni ficha médica. _(crítico)_ (D-43)
23. **[a] Una sola vez, aunque sean dos personas.** Toda resolución que llega a algo no `PENDIENTE` es 409 `SOLICITUD_YA_RESUELTA` con
    `detalles.estado`, sin escribir ni auditar: doble clic, dos aprobaciones, o aprobar y rechazar a la vez. Exactamente una gana,
    con una sola auditoría. Un id que no es UUID, no existe, es de B o es de otro tipo, 404. Con el alumno `INACTIVO`, aprobar es
    409 `ALUMNO_INACTIVO` y rechazar se puede. En 10 rondas de resolución, reemplazo y cambio de horario simultáneos no hay 500 ni
    `40P01`. _(crítico)_ (RNF-06)
24. **[a] Quién entra.** La bandeja y todas las resoluciones piden `APROBAR_PROPUESTAS`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y
    `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o con la del Superadmin, 401. Las escrituras del entrenador piden `EDITAR_RENDIMIENTO`:
    `ADMIN` y `SECRETARIA`, 403. Orden: sesión → academia → cambio de clave → permiso → celda → cuerpo → recurso. Nadie, tampoco el
    administrador, cambia el contenido al aprobar: un campo de más es 400. _(crítico)_ (sección 2.1, D-29)
25. **[a] Auditoría.** Confirmar, rechazar y anular escriben una entrada (`EVALUACION_CONFIRMADA`, `EVALUACION_RECHAZADA`,
    `COMENTARIO_CONFIRMADO`, `COMENTARIO_RECHAZADO`, `COMENTARIO_ANULADO`; el nivel conserva las suyas) con el actor, la IP, los ids
    del alumno y del entrenador, el estado antes y después y el motivo. Sin el texto del comentario ni la evaluación, que pueden hablar de
    salud. Un 4xx no audita. _(crítico)_ (RN-22, RNF-06)

### 041a · Quién ve cada estado

26. **[a] La familia no ve nada antes.** Con la sesión del alumno y una propuesta suya de cada tipo en cada estado:
    `GET /api/mi-panel/progreso` responde byte a byte lo mismo antes y después de enviar, reemplazar o rechazar cualquiera (también
    `estilos` y `nivel`), y `GET /api/mi-panel/comentarios` trae solo los `CONFIRMADA`: `{ comentarios: [{ texto, entrenador, escritoEn }],
    hayMas }`, del más nuevo al más antiguo, como mucho 200, sin ids, estado, motivo ni quién confirmó. No hay aviso ni contador de pendientes. El
    alumno sale de la sesión: un hermano no ve al otro, y los agregados del criterio 21 de 013 no cambian nada. Solo lectura: otro
    método, 404. _(crítico)_ (D-14, P7, RN-29)
27. **[a] Lo que ve cada entrenador.** De cualquier alumno visible, E1 ve lo confirmado de todos y lo **suyo** en cualquier estado, con el
    motivo si se rechazó. De E2 no ve pendientes, rechazos ni motivos; solo que hay un cambio de nivel pendiente y a qué nivel, porque
    le impide recomendar (`pendienteDeOtro: { nivelPropuesto } | null`). `miEvaluacionDelMes` es su última versión de M que no fue
    reemplazada, con `estado` y `motivoRechazo`; `evaluaciones` y `estilos` salen solo de lo confirmado. Nunca se le dice quién
    resolvió. _(crítico)_ (D-43)
28. **[a] Lo que ve recepción.** `GET /api/alumnos/{id}/progreso` no cambia: lo confirmado y todas las recomendaciones.
    `GET /api/alumnos/{id}/comentarios` (`VER_FICHA_ALUMNO` en `TODO`) trae los confirmados con su `id`, para anularlos; `ENTRENADOR` y
    `ALUMNO`, 403. Lo pendiente está en la bandeja. _(crítico)_ (P7)
29. **[a] «Mis propuestas».** `GET /api/mis-propuestas` da a E1 lo suyo de cualquier alumno: lo pendiente y lo rechazado en los
    últimos 30 días, del más nuevo al más antiguo, como mucho 100, con el tipo, el alumno (`id` y nombre), el estado, el motivo del
    rechazo y las fechas. Nada de E2 y nada de un alumno que ya no es visible. _(prueba obligatoria)_
30. **[a] Inventario y cabeceras.** `PERMITIDAS_AL_ENTRENADOR` (012, criterio 9) suma `POST /api/mis-alumnos/buscar` (no escribe) y
    `POST /api/mis-alumnos/:p/comentarios`, y nada más; el del alumno (011, criterio 15) no cambia. Todas las rutas nuevas llevan
    `no-store` y `HEAD` responde 404 (`/aprobaciones` y `/mis-propuestas` en `PREFIJOS_SIN_HEAD`). _(crítico)_ (D-14)
31. **[a] Entrenador desactivado.** Con pendientes de E1, el administrador lo desactiva: E1 recibe 401; sus propuestas siguen en la
    bandeja con su nombre y se aprueban o rechazan igual; lo confirmado sigue visible. Una propuesta suya que se envía a la vez que la
    desactivación, o se guarda antes o es 401. _(prueba obligatoria)_ (002)

### 041a · Web y documentación

32. **[a] Entrenador.** El menú suma «Alumnos» (`/panel/mis-alumnos`): el buscador («Escribe al menos 3 letras del nombre»; con
    `hayMas`, «Hay más resultados: escribe el nombre completo») y «Mis propuestas». La ficha muestra primero alergias, enfermedades y
    medicamentos; dice «En una emergencia, avisa a recepción: allí están los teléfonos.»; y muestra clases y asistencia solo si es de
    sus clases. «Evaluar», «Recomendar cambio de nivel» y «Escribir un comentario» avisan «Lo verá la familia cuando recepción lo
    confirme», y cada cosa suya lleva «Pendiente», «Confirmada» o «Rechazada: {motivo}». Una rechazada del mes ofrece «Corregir y
    enviar de nuevo». Con la ficha de X2 no se pide la asistencia y, en la 041a, un 404 de las fotos oculta la sección. _(prueba
    obligatoria, de componentes)_
33. **[a] Recepción.** «Cambios de nivel» pasa a «Aprobaciones» (`/panel/aprobaciones`; la dirección anterior redirige), con filtros
    por tipo y sus totales. Cada tarjeta muestra todo lo que se va a confirmar; una corrección muestra al lado lo que hoy ve la
    familia. «Aprobar» y «Rechazar» (con motivo). Un 409 dice «Otra persona ya la resolvió» o «El entrenador envió otra versión:
    revísala» y recarga. La ficha del alumno suma «Comentarios», con «Anular». _(prueba obligatoria, de componentes)_
34. **[a] Familia y E2E.** «Mi progreso» suma «Comentarios de los entrenadores», con la fecha y el nombre; sin ninguno, no aparece.
    E2E: E1 busca a X2, ve su alergia y no ve teléfonos; envía la evaluación, un comentario y un cambio de nivel; el alumno todavía
    no ve nada; S confirma la evaluación y el nivel y rechaza el comentario; el alumno ve lo confirmado y E1, el motivo del rechazo.
    _(prueba obligatoria)_
35. **[a] Documentación.** `docs/arquitectura.md` (alumno visible frente a alumno de sus clases, «`evaluaciones` solo tiene lo
    confirmado», bandeja, inventario y permisos), la guía y `README.md`, cuando la 034b esté en `main`. _(revisor)_

### 041b · Fotos con aprobación

36. **[b] Modelo.** `estado_multimedia` suma `PENDIENTE` y `RECHAZADA`, y `multimedia`, `resuelta_por`, `resuelta_en` y
    `motivo_rechazo`. El trigger acepta solo `SUBIENDO` → `PENDIENTE`, `VISIBLE` o `DESCARTADA`; `PENDIENTE` → `VISIBLE`, `RECHAZADA` o
    `ELIMINADA`; `VISIBLE` → `ELIMINADA`. Fallan con 23514, como app y como dueño: una `VISIBLE` sin quién y cuándo la aprobó, una
    `RECHAZADA` sin motivo, volver a `PENDIENTE` y resolver dos veces. RLS, llaves compuestas y privilegios por columna, como hoy.
    _(crítico)_ (D-23)
37. **[b] Matriz.** `VER_MULTIMEDIA` suma `SECRETARIA: 'TODO'` (P-4) y el entrenador pasa a `APROBADAS_Y_SUYAS`; `SUBIR_MULTIMEDIA` del
    entrenador pasa a `CON_APROBACION`. `SUS_ALUMNOS` y `LOS_QUE_SUBE` salen de `ALCANCES`. La secretaria **no** sube ni borra: 403 sin
    leer el cuerpo. _(crítico)_ (D-43)
38. **[b] Quién ve cada foto.** Para la lista, el archivo y la miniatura; todo lo demás es el 404 idéntico del criterio 5 de 014, sin
    tocar el almacén:

    | Estado | AD y S | Su autor | Otro entrenador | El alumno | Otro alumno, B |
    | --- | --- | --- | --- | --- | --- |
    | `PENDIENTE` | sí | sí | 404 | 404 | 404 |
    | `VISIBLE` | sí | sí | sí | sí | 404 |
    | `RECHAZADA` | no | en su lista, con el motivo y sin imagen | 404 | 404 | 404 |
    | `SUBIENDO`, `DESCARTADA`, `ELIMINADA` | no | no | 404 | 404 | 404 |

    Para el entrenador, siempre que el alumno sea visible. Sus rechazadas salen en la lista solo durante el mes en que las subió. El
    alumno recibe 404 en la miniatura y el archivo de una pendiente aunque tenga el id. _(crítico)_ (RN-19, D-43)
39. **[b] Subir.** Un entrenador sube fotos de cualquier alumno visible y quedan `PENDIENTE`; las del administrador quedan `VISIBLE` al
    instante, con él como quien resolvió. Lo demás de los criterios 9 a 16 de 014 no cambia: consentimiento antes y después de
    guardar, sin metadatos, dos pasos, y reintento con la misma clave (200 con la suya pendiente o aprobada; 409 `CLAVE_YA_USADA`
    si se rechazó). La relectura de una confirmación incierta trata `PENDIENTE` como confirmada. _(crítico)_ (HU-22)
40. **[b] Límite del mes.** `PENDIENTE` cuenta en las 20 por alumno y mes, sumando a todos los autores; `RECHAZADA`, no. Con 19, dos
    entrenadores a la vez: una 201 y la otra 409. _(crítico)_ (014 DR-2)
41. **[b] Aprobar.** `POST /api/aprobaciones/fotos/{id}/aprobacion`: `PENDIENTE` → `VISIBLE`, desde ahí la ve la familia. Con el
    alumno bloqueado vuelve a mirar el consentimiento: sin él, 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`. Valen 23 a 25, con
    `MULTIMEDIA_APROBADA` y `MULTIMEDIA_RECHAZADA`; una foto que el entrenador borró antes responde `SOLICITUD_YA_RESUELTA` con
    `estado: 'ELIMINADA'`; una `SUBIENDO` o `DESCARTADA`, 404. _(crítico)_ (D-43, RNF-05)
42. **[b] Rechazar borra el archivo.** `/rechazo` con motivo: `RECHAZADA`, y después de confirmar se borran la foto y la miniatura; si el
    almacén falla, la respuesta no cambia y la tarea de limpieza lo reintenta. Queda la fila con el motivo. _(crítico)_ (Ley 29733)
43. **[b] Retirar la autorización.** Revocar el consentimiento (014, criterio 24) también elimina las `PENDIENTE`; `multimediaEliminada`
    suma las dos. A la vez que una aprobación: si gana la revocación, aprobar es 409; si gana la aprobación, la revocación la
    elimina. Nunca queda una foto visible sin consentimiento. _(crítico)_ (014 DR-6)
44. **[b] Borrar.** El administrador borra cualquier `VISIBLE` o `PENDIENTE`; el entrenador, las que subió él, en los dos estados y sin
    aprobación, mientras el alumno sea visible (014 DR-4). La de otro, 404. Audita como hoy, con el estado anterior. _(crítico)_
45. **[b] Galería del alumno.** `GET /api/mi-panel/multimedia` conserva su contrato: solo `VISIBLE`, sin estado, sin contar pendientes. Es
    idéntica byte a byte antes y después de que suban o rechacen una suya. _(crítico)_ (D-14)
46. **[b] Bandeja y lista.** La bandeja suma `FOTO` (mes, ancho y alto; la imagen se pide a la ruta de siempre) y «Mis propuestas»,
    también. `GET /api/multimedia/alumnos/{id}` suma `estado` y `motivoRechazo` en cada foto, solo para el personal y el entrenador.
    `subidasDelMes` incluye las pendientes. _(crítico)_
47. **[b] Limpieza.** La tarea reintenta también los archivos de las `RECHAZADA`; nunca toca los de una `PENDIENTE`, por vieja que sea. Los
    márgenes de `SUBIENDO` y `DESCARTADA` (014, criterio 33) no cambian. _(prueba obligatoria)_
48. **[b] Web.** «Fotos» en la ficha del entrenador, de cualquier alumno: las aprobadas con su autor y las suyas con «Pendiente» o
    «Rechazada: {motivo}». En «Aprobaciones», las fotos seguidas del mismo alumno y entrenador van juntas, con la imagen grande al
    tocarla, «Aprobar» y «Rechazar» en cada una y «Aprobar las {n}», que las manda una por una y dice cuáles no se pudieron. La
    secretaria ve «Fotos» en la ficha del alumno, sin subir ni borrar. _(prueba obligatoria, de componentes)_
49. **[b] E2E y documentación.** E1 sube una foto de X2; el alumno no la ve; S la aprueba; el alumno la ve; otra se rechaza y E1 lee el
    motivo. `docs/arquitectura.md`, la guía y `README.md`, como 35. _(prueba obligatoria; revisor lo demás)_

## Casos límite

- **Rechazo después de fin de mes:** esa evaluación ya no se puede corregir (013 DR-4). La bandeja, de la más antigua a la más nueva, ayuda a no
  llegar a eso.
- **Dos entrenadores evalúan al mismo alumno:** dos propuestas, dos evaluaciones (013 DR-3), aunque ninguno lo tenga en su clase.
- **El alumno deja de ser visible con pendientes:** siguen en la bandeja; con `INACTIVO` solo se pueden rechazar.
- **Homónimos:** la búsqueda muestra edad y nivel; en la ficha, la foto del carnet (P-1).
- **Alergia escrita en un comentario u observación:** la ve la familia si se confirma; por eso no va a la auditoría.
- **Bandeja con más de 200:** al resolver aparecen las siguientes; el filtro por tipo permite saltarse lo atascado.
- **Academia suspendida:** nada se resuelve; al reactivarla sigue igual.

## Reglas de negocio aplicables

- D-43, 16, P6 y P7. Cambia RN-18 (solo sus alumnos), RN-19 (la secretaria ve fotos; el entrenador, las aprobadas de otros) y RN-21 (los
  datos médicos, a todo entrenador, pero solo tres).
- Siguen: HU-21 (evaluación mensual), D-15 (el nivel por estilo no cambia el general), D-14 (panel en solo lectura), D-32, D-41 punto
  2 (cambio directo de nivel), D-42 punto 2 (asistencia de sus clases) y el consentimiento de imagen (HU-22, 014 DR-5).

## Contrato

| Ruta | Permiso | Cambio |
| --- | --- | --- |
| `GET /api/mis-alumnos/{id}` | `VER_FICHA_ALUMNO` (`DATOS_LIMITADOS`) | Claves del criterio 3; cualquier alumno visible |
| `POST /api/mis-alumnos/buscar` | igual | Nueva. 200, 400, 429 |
| `GET /api/mis-alumnos/{id}/evaluaciones` | `EDITAR_RENDIMIENTO` (`CON_APROBACION`) | `miEvaluacionDelMes` suma `estado` y `motivoRechazo`; `recomendacion` es la suya; `pendienteDeOtro` |
| `PUT /api/mis-alumnos/{id}/evaluacion`, `POST …/recomendacion-nivel` | igual | Cualquier alumno visible; la evaluación responde con `estado` |
| `GET` y `POST /api/mis-alumnos/{id}/comentarios`; `GET /api/mis-propuestas` | igual | Nuevas |
| `GET /api/aprobaciones` | `APROBAR_PROPUESTAS` | Nueva |
| `POST /api/aprobaciones/{evaluaciones\|comentarios\|fotos}/{id}/{aprobacion\|rechazo}`; `…/comentarios/{id}/anulacion` | igual | Nuevas. 200 con `{ id, estado }`; 400, 404, 409 |
| `POST /api/cambios-de-nivel/{id}/…`; `GET /api/cambios-de-nivel` | igual | Solo el permiso; la web deja de usar el `GET` |
| `GET /api/alumnos/{id}/comentarios` | `VER_FICHA_ALUMNO` (`TODO`) | Nueva |
| `GET /api/mi-panel/comentarios` | `VER_CARNET` (`PROPIO`) | Nueva |
| `/api/multimedia/…` (041b) | `SUBIR_MULTIMEDIA`, `VER_MULTIMEDIA` | 37 a 46 |

**Esquemas:** `packages/contratos/src/aprobaciones.ts` y `comentarios.ts` (nuevos), y `panel-entrenador.ts`, `evaluaciones.ts`,
`multimedia.ts` y `permisos.ts`; todos estrictos. `fichaMedicaVisibleSchema` queda solo para el personal.

**Errores nuevos:** `LIMITE_DE_COMENTARIOS`. **Eventos:** ninguno; tampoco correos (D-08, D-37).

## Cambios al modelo de datos

- **041a.** Tipo `estado_propuesta` (`PENDIENTE`, `CONFIRMADA`, `RECHAZADA`, `REEMPLAZADA`, `ANULADA`).
  - `propuestas_evaluacion`: `id`, `academia_id`, `alumno_id`, `entrenador_id`, `anio`, `mes`, los nueve campos de `evaluaciones`,
    `estado` (sin `ANULADA`), `resuelta_por`, `resuelta_en`, `motivo_rechazo`, `creado_en`, `actualizado_en`. Único parcial por
    (`academia_id`, `alumno_id`, `anio`, `mes`, `entrenador_id`) en `PENDIENTE`.
  - `comentarios_alumno`: `id`, `academia_id`, `alumno_id`, `entrenador_id`, `texto`, `estado` (sin `REEMPLAZADA`), la resolución,
    `anulada_por`, `anulada_en`, `motivo_anulacion`, `clave_idempotencia`, `creado_en`, `actualizado_en`.
  - En las dos: llaves compuestas sin cascada, trigger `BEFORE INSERT OR UPDATE` de estados, RLS forzada sin `DELETE`; el rol de la app con
    `SELECT`, `INSERT` y `UPDATE` solo del estado, la resolución y `actualizado_en`.
  - `evaluaciones` y `solicitudes_cambio_nivel`: sin cambios.
- **041b.** Los dos valores del enumerado (en su propia migración), las tres columnas de `multimedia`, el trigger, los `CHECK`, los
  dos índices parciales que nombran estados y el privilegio de las columnas nuevas.
- El sistema no está lanzado: las evaluaciones y fotos de ejemplo que ya existen quedan como confirmadas; las fotos, con su autor como
  quien las resolvió.

## Fuera de alcance

- Videos (014b); que el administrador o la secretaria escriban evaluaciones, comentarios o corrijan los del entrenador.
- Que la familia responda comentarios o reciba avisos de lo confirmado (D-08, D-37).
- Que el entrenador retire una propuesta de nivel o un comentario (013 DR-6): recepción la rechaza. Una foto suya sí la borra.
- Corregir evaluaciones de meses cerrados; anular una evaluación confirmada; aprobar varias cosas en una sola petición.
- La ficha desde «Clases particulares» y «Recuperaciones» del entrenador (el buscador la cubre).
- La edición de datos por recepción (042) y los reportes de propuestas.

## Impacto en especificaciones anteriores

- **012:** cambian los criterios 1, 2 y 5 (la ficha ya no depende de la clase), 4, 9, 14, 15 y 24; DR-1 y DR-2 quedan para el horario y la
  asistencia, y DR-8 («no se registra quién mira») cambia por P-2. **013:** 4, 5, 7, 8, 10, 12, 16 y 29, y DR-6 en
  quién recomienda. **014:** 1, 3, 4, 5, 7, 12, 17, 20, 21, 24, 25 y 30, y DR-7 y DR-9. **025b, 029 y 034:** ninguno.
- **037:** la 041 no depende de ella.
  - Si se une primero, su `tipoSangre: null` en la ficha del entrenador (4.4 y 4.9) desaparece con la 041: esos casos se quedan solo en
    la ficha del personal.
  - Si se une después, su cambio en la ficha del entrenador ya no aplica. La descarga de fotos (cambio 8) usa la galería y la ruta de
    hoy: solo ve `VISIBLE`, en cualquier orden. Las dos tocan `DatosMedicos.tsx` y `VisorDeFoto.tsx`.
- **038:** la 041 no depende de ella.
  - Si se une primero, su criterio 11 cambia aquí: un alumno «Sin entrenador asignado» pasa a 200 en la ficha y las evaluaciones (041a)
    y en las fotos (041b), y sigue fuera del horario, la asistencia de hoy y la asistencia de la ficha.
  - Si se une después, su criterio 11 se escribe solo para esas tres; lo demás ya es de la 041. `alumnos-del-entrenador.ts` lo
    cambia solo la 038: aquí «alumno visible» es otra función.
- **039:** también cambia la matriz; la segunda en unirse actualiza `permisos.test.ts` y su número de filas. **040:** ninguno.
  **042:** ninguno; el entrenador ve los datos ya editados.
- **`CLAUDE.md`, RN-18, RN-19, RN-21 y la sección 2.1:** «el entrenador solo ve a sus alumnos» y quién ve la multimedia se actualizan en
  `docs/` al cierre, con la D-43.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (041): …», antes de implementar. Rutas desde `backend/test/integracion/` si no se dice otra.

| Entrega | Archivos | Motivo |
| --- | --- | --- |
| a | `packages/contratos/src/permisos.test.ts` | Dos celdas, dos alcances y una fila nuevos (de 28 a 29), y la prueba «solo ve a sus alumnos» (1) |
| a | `panel-entrenador/ficha-del-entrenador` | Claves exactas: lo que hoy exige (sangre, seguro, contacto, teléfono) pasa a la lista de lo prohibido (3, 4) |
| a | `panel-entrenador/sus-alumnos`, `alumno-ajeno-es-404`, `cambios-de-asignacion`, `entrenador-de-la-sesion`, `permisos` | La ficha de un alumno de otro entrenador, de M−1 o de M+1 pasa de 404 a 200 con `clases: []`. Sus casos de horario y asistencia no se tocan (2, 5) |
| a | `panel-entrenador/inventario-de-escrituras` | Dos entradas (30) |
| a | `evaluaciones/alumno-ajeno-es-404`, `permisos` | El 404 queda para inexistente, B, `CLIENTE` e `INACTIVO` (2) |
| a | `evaluaciones/evaluacion-del-mes`, `evaluacion-concurrencia`, `aislamiento-academias` | El `PUT` escribe en `propuestas_evaluacion`; los casos «dejó de ser suyo → 404» pasan a 200, salvo `INACTIVO` (12, 13) |
| a | `evaluaciones/recomendacion`, `resolucion-concurrencia`, `sin-datos-sensibles` | Solo donde usan un alumno ajeno como 404, leen la fila del `PUT` o las claves de la lectura del entrenador (17, 27) |
| a | `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`, `scripts/test/integracion/migraciones.test.mjs`, `backend/test/utilidades/sembradores.ts` | Listas exactas: suman las dos tablas y el tipo |
| a | La del criterio 11 de la 038, si ya está en `main` | Ver «Impacto» |
| b | `permisos.test.ts`; `privilegios-app`, `rol-app-ronda3` | Las dos filas de multimedia y sus alcances; tres columnas con `UPDATE` (37) |
| b | `multimedia/multimedia-modelo`, `multimedia-reglas` | Estados, columnas y transiciones (36) |
| b | `multimedia/permisos`, `quien-ve-cada-archivo`, `el-404-es-identico`, `servir-el-archivo` | La secretaria pasa a 200 en las lecturas; la tabla del criterio 38; la foto aprobada de otro autor ya no es 404 |
| b | `multimedia/borrado` | El autor borra aunque el alumno no sea de su clase; suma las pendientes (44) |
| b | `multimedia/subida-concurrencia`, `subida-consentimiento`, `subida-en-dos-pasos`, `subida-recodificacion`, `descartada-sin-huerfanos`, `aislamiento-academias` | La subida de un entrenador termina en `PENDIENTE`; el alumno ajeno ya no es 404 (39) |
| b | `multimedia/galeria-del-alumno`, `consentimiento-registro`, `limpieza`, `sin-datos-sensibles`, `sin-direcciones-adivinables` | Suman pendientes y rechazadas; `estado` deja de estar prohibido en la lista del personal y sigue prohibido en la galería (43 a 47) |

Las utilidades absorben parte: `escenario-multimedia.ts` llena la resolución de una foto `VISIBLE`. Los casos que se quitan se reemplazan por
el nuevo límite, nunca se borran sin más. **No cambian:** `contenido-del-horario`, `asistencia-de-sus-clases`, `asistencia-de-hoy*`,
`ficha-del-personal`, `solo-lectura` y `aislamiento-academias` de 012; `evaluaciones-modelo`, `evaluaciones-reglas`, `solicitudes-*`,
`resolucion`, `mi-progreso` y `panel-solo-lectura` de 013; las de `cambio-nivel` (029), `consentimientos-recepcion` y el inventario de 011. No
protegidas que se ajustan: `contenido-del-progreso`, `evaluacion-en-lima`, `lo-que-no-hace-la-recomendacion`, `ficha-clases-y-meses`,
`limite-y-reintentos`, `lista-borrado-y-consulta`, `bordes-de-lima`, `ficha-sin-contacto-029`, `alcance*.test.ts`, `visibilidad.test.ts`, las de
componentes y los E2E `evaluaciones`, `multimedia`, `panel-entrenador` y `diseno`. Si el test-writer encuentra otra protegida, para y avisa.

## Riesgos aceptados

- **Todo entrenador ve los datos médicos de todos los alumnos.** Es lo decidido en D-43. Lo mitigan los tres datos, el buscador sin
  lista y con límite, y el registro de P-2.
- **El límite de búsquedas no impide copiar nombres con paciencia:** los frena y los hace visibles, no imposibles.
- **En una emergencia, el entrenador no tiene teléfonos.** Los tiene recepción; la ficha se lo recuerda (32).
- **Aprobar puede atrasarse:** la familia ve la evaluación más tarde, y una rechazada tras fin de mes se pierde.
- **Las pendientes de un entrenador ocupan el límite de fotos de todos** (40): recepción las resuelve o el administrador las borra.
- **El límite por usuario vive en memoria** de cada proceso, como los de la 027.

## Decisiones

Técnicas, aceptadas por el orquestador; la alternativa descartada está en `plan.md`.

- **DT-1.** Las evaluaciones pendientes van en otra tabla: `evaluaciones` queda solo con lo confirmado y ninguna lectura de hoy puede filtrar una pendiente.
- **DT-2.** Cada versión es una fila inmutable; se confirma por id, así que nadie confirma algo que cambió mientras lo leía.
- **DT-3.** «Alumno visible» es una función nueva; «alumno de sus clases» no se toca.
- **DT-4.** Un permiso, `APROBAR_PROPUESTAS`, para toda la bandeja. Las rutas de resolver un cambio de nivel no se mueven.
- **DT-5.** La búsqueda va por `POST` y compara en memoria con las funciones de la 025; nunca lee el DNI.
- **DT-6.** Un entrenador no ve lo pendiente de otro; lo pendiente todavía no es un dato confirmado del alumno.
- **DT-7.** Un `INACTIVO` no es visible y sus propuestas solo se rechazan, igual que hoy (012 DR-2, 013).
- **DT-8.** La foto rechazada pierde su archivo y conserva la fila con el motivo.
- **DT-9.** El lote de fotos lo arma la web con una petición por foto: cada una con su bloqueo, su auditoría y su error.
- **DT-10.** Enviar una propuesta no se audita: la fila guarda quién y cuándo (013 DR-10).
- **DT-11. El buscador cuenta todas las palabras.** `coincidePorNombre` exige que estén todas las palabras del texto, en vez de cualquiera; las palabras de más no se ignoran, para que «a e ana» no liste a casi todos los alumnos.
- **DT-12. «Mis propuestas»: los 30 días aplican solo a lo rechazado.** Lo pendiente sale siempre; lo rechazado, solo si se resolvió en los últimos 30 días (`DIAS_DE_RECHAZADAS`), como mucho 100 (`TOPE_DE_MIS_PROPUESTAS`).
- **DT-13. Una evaluación antigua sin propuesta se lee `CONFIRMADA`.** Una evaluación de antes de la 041a, sin ninguna versión, es la confirmada del mes para el entrenador (`progreso.service.ts`).
- **DT-14. El lint usa un tope de 6 GB.** `package.json` pasa `--max-old-space-size=6144` a Node en el script `lint`, con `cross-env` (dependencia de desarrollo nueva: el criterio 96 de la 001 exige que el comando siga siendo `eslint . --max-warnings 0`), porque `main` ya usaba 3,9 de los 4 GB que da Node por defecto y la 041a lo cruza. Las reglas del lint no cambian.
- **DT-15. Índice parcial para la bandeja.** La bandeja lee las fotos `PENDIENTE` por `multimedia_por_aprobar_idx` (`academia_id`,
  `creado_en`, `id`, solo `PENDIENTE`), en el orden de la bandeja, y el mismo índice sirve para contarlas. Sin él, cada vuelta de la
  bandeja recorrería todas las fotos de la academia (migración `20261224000031_fotos_con_aprobacion`).
- **DT-16. El motivo de 3 a 200 caracteres también en la base.** El `CHECK` `multimedia_resolucion_coherente` exige el motivo de una
  `RECHAZADA` con esa longitud, además de `motivoDeResolucionSchema` en la API. Un rechazo sin motivo o fuera de ese rango no se guarda
  aunque la API falle.
- **DT-17. El autor de una foto se reconoce por su nombre en la web.** El criterio 46 no pide el id de quien subió, y los esquemas
  (`autorDeMultimediaSchema` y `entrenadorDeLaAprobacionSchema`) no lo llevan: la bandeja y la lista de fotos traen solo nombres y
  apellidos. Por eso la web agrupa las fotos y decide «Borrar» comparando nombres, mientras la API decide siempre por id. De ahí salen
  F-3 y F-4 de `rondas.md`. Si se quiere cambiar, el id entra en el contrato, no en la web.

## Preguntas abiertas

Ninguna. Decidido por Bryan el 22/12/2026, con la propuesta:

- **P-1.** La ficha del entrenador lleva además la foto del carnet y las evaluaciones, los comentarios confirmados y el nivel por
  estilo de cualquier alumno; las clases y la asistencia, solo de sus clases (criterios 3, 5 y 27).
- **P-2.** Se registra qué entrenador abre la ficha de un alumno que no es de sus clases, una vez al día por alumno (criterio 8;
  cambia DR-8 de 012 solo en ese caso).
- **P-3.** La secretaria o el administrador anulan un comentario confirmado, con motivo y auditoría (criterio 21).
- **P-4.** La secretaria ve las fotos pendientes y las aprobadas, sin subir ni borrar (criterios 37 y 38).
