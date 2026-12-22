# 042 · Edición de los datos del alumno

- **Historias y requerimientos:** HU-01, HU-05, HU-06, RN-01, RN-02, RN-03, RN-05, RN-20 a RN-22, RNF-05, RNF-06, RNF-12 y sección 2.1;
  D-07, D-10, D-14, D-23, D-28, D-29, D-31, D-32, D-35, D-41, D-42 (punto 6) y **D-43, puntos 14 y 4**.
- **Fuente:** [`decision-d43.md`](../037-ajustes-inscripcion-y-panel/decision-d43.md).
- **Specs relacionadas:** [002](../002-autenticacion-roles/spec.md), [005](../005-inscripcion-publica/spec.md),
  [007](../007-pagos/spec.md), [008](../008-carnet-qr/spec.md), [012](../012-panel-entrenador/spec.md),
  [014](../014-multimedia/spec.md), [025](../025-lista-alumnos/spec.md), [029](../029-ajustes-pruebas/ajustes.md) y
  [037](../037-ajustes-inscripcion-y-panel/ajustes.md) (cambio 4).
- **Ruta crítica:** sí. Datos de salud y de menores (Ley 29733), usuario de ingreso y aislamiento entre academias.
- **Estado:** borrador, pendiente de aprobación.

## Objetivo

La secretaria y el administrador podrán corregir cualquier dato personal, médico o del apoderado de un alumno desde su ficha, sin pedir
ayuda técnica. Si cambia el DNI, cambia también su usuario de ingreso. Todo queda en auditoría con el valor anterior y el nuevo, sin que
esos valores aparezcan en ningún otro lugar.

**Una sola entrega.** Es una lectura, una escritura y una pantalla; partirla dejaría el DNI y la cuenta desalineados entre las dos.

## Clasificación de ruta crítica

- **Modelo (1 a 3):** el rol de la app gana permiso para cambiar un DNI y guarda datos de salud en un historial.
- **Quién y a quién (4 a 7):** permisos, datos de menores y aislamiento entre academias.
- **Guardar (8 a 11):** que nada se borre ni se pise sin querer.
- **DNI y cuenta (12 a 20):** acceso; dos personas no pueden terminar con el mismo usuario ni una con la contraseña de otra.
- **Menores (21 a 24):** apoderado, contacto y consentimiento.
- **Auditoría (25 a 28):** exigida por la D-43 y con los datos más sensibles del sistema.
- **Inventarios (30).**

Los demás llevan _(prueba obligatoria)_ o los verifica el revisor.

## Definiciones

A y B son academias; AD, un administrador; S y S2, secretarias; X, un alumno de A con cuenta; V, su DNI de hoy; N, el DNI nuevo.
Hoy, «ahora» y la edad salen del reloj de la API en America/Lima.

- **Alumno editable:** el de la academia de la sesión cuyo `estado` no es `CLIENTE`: `ALUMNO_ACTIVO`, `ALUMNO_VENCIDO` o `INACTIVO` (P-1).
- **Datos editables:**
  - del alumno: DNI, nombres, apellidos, fecha de nacimiento, celular, correo, dirección y grado de estudios;
  - de la ficha médica: tipo de sangre, enfermedades, alergias, medicamentos, seguro y contacto de emergencia (nombre y celular);
  - del apoderado: nombres, apellidos, DNI, celular, parentesco y correo.
- **Cuenta:** la fila de `usuarios` a la que apunta `alumnos.usuario_id`. Guarda una copia del DNI y del nombre.
- **Pasa a ser menor:** con la fecha guardada hoy es mayor de edad y con la fecha enviada hoy es menor.
- **Versión:** la huella SHA-256 de todos los datos editables tal como están guardados. Cambia si cambia cualquiera de ellos.

## Criterios de aceptación

### Modelo

1. **Privilegios y guardas.** El rol de la app gana `UPDATE` de `alumnos.dni` y de `usuarios.dni`, `nombres` y `apellidos`, y nada más.
   Dos triggers limitan esos permisos cuando quien escribe es `aquagestion_app`, y fallan con 23514: cambiar el DNI, los nombres o los
   apellidos de una cuenta que no es `ALUMNO`; cambiar el DNI de una cuenta sin subir su `version_token`; y cambiar el DNI de un alumno
   `CLIENTE`. El rol, la academia, el `id` y `creado_en` siguen en 42501. Las funciones son `SECURITY INVOKER` con `search_path` fijo.
   _(crítico)_ (002 criterio 2, 005 criterio 2)
2. **`cambios_datos_alumno`.** Una fila por edición con la entrada de auditoría, el alumno y dos JSON: los valores anteriores y los
   nuevos. RLS activada y forzada, con la forma del criterio 132 de 001; llaves compuestas a `auditoria` y a `alumnos`; única por entrada de
   auditoría. El rol de la app tiene `INSERT` de la tabla y `SELECT` **solo** de `id`, `academia_id`, `auditoria_id`, `alumno_id` y
   `creado_en`. Como app, leer `valores_antes` o `valores_despues`, `SELECT *`, `UPDATE`, `DELETE` y `TRUNCATE` fallan con 42501; una entrada
   o un alumno de otra academia, con 23503 o 42501. _(crítico)_ (D-43, D-23, Ley 29733)
3. **Consentimientos en recepción (P-2).** Se retira el CHECK `consentimientos_recepcion_solo_imagen`: recepción puede registrar también
   `DATOS_PERSONALES` y `DESLINDE`. Todo lo demás de la tabla sigue igual: `consentimientos_origen`, los dos obligatorios solo con
   `aceptado = true`, y sin `UPDATE` ni `DELETE`. _(crítico)_ (D-07)

### Quién y a quién

4. **Permiso.** Las dos rutas piden `REGISTRAR_INSCRIPCION_Y_COBRO`: AD y S pasan; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o
   solo con la del Superadmin, 401; cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; academia suspendida, 403. Orden: sesión →
   academia → cambio de clave → permiso → cuerpo → alumno. La matriz no cambia. Ningún rechazo escribe ni audita. _(crítico)_ (D-43, D-14,
   D-29)
5. **Leer para editar.** `GET /api/alumnos/{id}/datos` responde 200 con `datosDelAlumnoSchema`, estricto: `hoy`, `version`, `alumno` (`id`,
   `estado` y sus datos editables), `fichaMedica` (siempre un objeto, con `null` en lo que falta, también si el alumno no tiene ficha),
   `apoderado` (o `null`) y `cuenta` (`{ debeCambiarClave }`, o `null` sin cuenta). Sin ids de la cuenta, nivel, foto, QR, tokens,
   consentimientos ni pagos. No escribe, no bloquea y no audita. `GET /api/alumnos/{id}/ficha` no cambia. _(crítico)_
6. **A quién.** Las dos rutas responden 200 para un alumno activo, vencido e inactivo. Un id que no es UUID, uno que no existe, uno de B y
   un `CLIENTE`, con o sin solicitud pendiente, dan el 404 `NO_ENCONTRADO` de la 008, idéntico byte a byte. Editar a un `INACTIVO` no lo
   reactiva. _(crítico)_ (RN-05, P-1, D-23)
7. **Dos academias.** Q es alumna en A y en B con el mismo DNI. Editarla en A no cambia su alumno, su cuenta, su sesión ni su auditoría en
   B, y su sesión de B sigue viva. Ponerle en A un DNI que solo existe en B se acepta. Una `academiaId` en el cuerpo, la consulta o una
   cabecera no cambia nada (en el cuerpo, 400). _(crítico)_ (D-23, D-28)

### Guardar

8. **El cuerpo va completo.** `PUT /api/alumnos/{id}/datos` recibe `editarDatosAlumnoSchema`: `version`, `alumno`, `fichaMedica`,
   `apoderado` (objeto o `null`) y, solo cuando toca, `confirmacionDelApoderado`. Es estricto en todos los niveles y **todas las claves son
   obligatorias**; lo vacío va como `null`. Una clave que falta o que sobra (`nivel`, `estado`, `foto`, `usuarioId`, `rol`, `clave`) es 400
   `SOLICITUD_INVALIDA`: nunca se borra un dato porque el cliente olvidó enviarlo. Cada campo usa las reglas de la inscripción (005, 029,
   037). _(crítico)_
9. **Todo o nada.** Alumno, ficha, apoderado, cuenta, consentimientos, auditoría e historial se escriben en una transacción; si algo falla,
   no queda nada. Se escriben solo las filas que cambian. No cambian nunca el nivel, el estado, la foto, el QR, las matrículas, los pagos,
   las asistencias, las solicitudes ni los consentimientos anteriores. _(crítico)_
10. **Sin cambios y reintentos.** Si lo enviado, ya normalizado, es igual a lo guardado, responde 200 con `cambios: []`, sin escribir, sin
    auditar y sin cerrar sesiones, aunque la `version` sea vieja. Por eso un doble clic o un reintento del mismo envío no repite nada: dos
    envíos iguales a la vez dejan una sola edición y una sola entrada de auditoría. Un espacio de más, un celular con guiones o un correo en
    mayúsculas no son un cambio. _(crítico)_
11. **Dos personas a la vez.** S y S2 abren al mismo alumno; S guarda el celular y S2, las alergias. La segunda en llegar recibe 409
    `DATOS_CAMBIARON` y no escribe nada: nunca se pierde lo que guardó la primera. Un cambio de nivel, de foto, de horario o de estado
    entre medio no produce ese 409. En 10 rondas de dos ediciones distintas simultáneas hay siempre un 200 y un 409, sin 500 ni `40P01`.
    _(crítico)_

### DNI y cuenta

12. **Cambiar el DNI cambia el usuario y cierra las sesiones.** Con X dentro de su panel, S cambia V por N. En la misma transacción, el
    alumno y la cuenta quedan con N y sube `version_token`: la siguiente petición de X es 401 y su cookie ya no vale. X entra con N y su
    **misma contraseña**. Con V recibe el mismo 401 `CREDENCIALES_INVALIDAS` de un DNI que no existe. Un ingreso con V que ya se estaba
    verificando no termina en sesión. No cambian la contraseña, el estado de la cuenta, el token del QR ni su fecha: el carnet impreso
    sigue marcando asistencia. _(crítico)_ (D-43, RN-02, RN-06)
13. **Cambiar el nombre también llega a la cuenta.** Los nombres y apellidos nuevos se copian a la cuenta en la misma transacción, sin
    cerrar sesiones; X los ve en su siguiente petición. Ningún otro dato toca la cuenta. _(crítico)_
14. **Contraseña inicial y bloqueo.** Si X todavía no cambió su contraseña inicial, sigue siendo la que tenía (su DNI anterior) y al entrar
    con N se le sigue exigiendo cambiarla. El `GET` lo dice (`cuenta.debeCambiarClave: true`) para que recepción lo avise. Si la cuenta estaba
    bloqueada por intentos fallidos, sigue bloqueada hasta su hora: cambiar el DNI no es una forma de desbloquear. _(crítico)_ (D-43,
    HU-05, D-10)
15. **La contraseña no puede quedar igual al usuario.** Si la contraseña que X ya había elegido es N (por ejemplo, su DNI verdadero cuando
    estaba mal registrado), la edición se guarda, la contraseña no cambia y se le exige cambiarla al entrar. La auditoría, el
    registro técnico y la web no dicen que coincidían. _(crítico)_ (RN-02, 002 criterio 58)
16. **Único en la academia.** N se rechaza con 409 `DNI_EN_USO`, sin escribir nada, si ya lo tiene otra persona de A:
    `detalles.en` dice `ALUMNO`, `INSCRIPCION` (un `CLIENTE`, también con la solicitud vencida) o `PERSONAL` (activo o inactivo). Nunca
    dice quién. El DNI del apoderado puede repetirse con el de otras personas, como hoy, pero no puede ser el del alumno (400 en
    `apoderado.dni`). _(crítico)_ (RN-03, D-28)
17. **Carreras por un DNI.** Con pruebas deterministas, en los dos órdenes:
    - dos alumnos que pasan a N a la vez: un 200 y un 409 `DNI_EN_USO`;
    - editar a N y, a la vez, una inscripción pública o de recepción con N: gana una sola (`DNI_YA_REGISTRADO` o `DNI_EN_USO`);
    - editar a N y, a la vez, crear a un trabajador con N: gana una sola;
    - X pasa de V a N mientras otro pasa de N a V: ninguno queda con un DNI repetido, y no hay `40P01`;
    - una inscripción con V que espera a que termine el cambio de V a N se acepta después: V quedó libre.

    Nunca un 500, dos personas con el mismo DNI, ni un alumno con un DNI y su cuenta con otro. _(crítico)_
18. **Restablecer la contraseña.** Restablecer después del cambio deja como contraseña N, no V. Si el restablecimiento leyó V y el cambio se
    confirmó antes de que escribiera, vuelve a empezar y deja N: nunca queda una cuenta cuya contraseña es un DNI que ya no es suyo.
    _(crítico)_ (HU-05)
19. **Pagos en marcha.** Aprobar o rechazar un pago, renovar, cambiar el horario o marcar asistencia de X mientras se cambia su DNI termina
    bien en los dos órdenes, nunca con un 404 falso ni un 500. La confirmación del pago de un `CLIENTE` crea su cuenta con el DNI del
    alumno, como hoy. _(crítico)_ (007 criterio 20)
20. **Seguimiento de la solicitud.** El enlace con el token sigue funcionando. La consulta por código y DNI pasa a pedir N, y con V da el
    404 de siempre. _(crítico)_ (D-05)

### Menores y apoderado

21. **Un menor lleva apoderado y contacto.** Si con la fecha enviada la persona es menor hoy, guardar exige `apoderado` y
    `fichaMedica.contactoEmergencia`; si falta alguno, 400 `SOLICITUD_INVALIDA` con el campo que falta, los dos a la vez si faltan los dos.
    Vale también para quien ya era menor. El contacto puede ser el mismo apoderado: la API no lo copia, lo exige. _(crítico)_ (D-43 punto 4,
    RN-20)
22. **Pasar a ser menor (P-2).** Exige además `confirmacionDelApoderado: { version }`, con la que S declara que el apoderado aceptó los
    textos vigentes para menores. Sin ella, 400 en ese campo; con otra versión, 409 `TEXTOS_ACTUALIZADOS`; si no toca, 400. Al guardar se
    agregan las filas `DATOS_PERSONALES` y `DESLINDE` con `otorgado_por = APODERADO`, `registrado_por` S, la versión, la IP y «ahora». Si el
    uso de imagen está autorizado, se agrega también `IMAGEN`, aceptada por el apoderado y posterior a la vigente (014 DT-12). Sin
    autorización vigente no se crea ninguna. Ninguna fila anterior cambia y ninguna foto se borra. _(crítico)_ (D-07, RNF-05)
23. **Mayores de edad.** A un mayor no se le agrega un apoderado que no tenía (400 en `apoderado`). El que ya tiene, porque cumplió 18 o
    se corrigió la fecha, se conserva, se corrige o se quita con `null`; nunca se quita solo. Cambiar o quitar al apoderado no vuelve a pedir
    consentimientos ni borra los que dio. _(crítico)_ (RN-20)
24. **Bordes de Lima.** Con `TZ=Asia/Tokyo`: la víspera de sus 18 a las 23:59:59.999 la persona es menor y a las 00:00:00.000, mayor;
    nacida un 29 de febrero, cumple el 1 de marzo en año no bisiesto. Una fecha futura o de hace más de 100 años es 400. _(crítico)_
    (RNF-12)

### Auditoría

25. **La entrada dice qué cambió, no los valores.** Cada edición escribe una sola entrada `ALUMNO_DATOS_EDITADOS` (entidad `alumno`, su id,
    el actor, la IP y la hora) con `datosDespues: { campos, sesionesCerradas, pasaASerMenor, consentimientos }`; `campos` son nombres, como
    `alumno.dni` o `fichaMedica.alergias`. Ni un DNI, nombre, teléfono, dato médico o contraseña. Un 4xx y una edición sin cambios no
    escriben nada. _(crítico)_ (RN-22, RNF-06)
26. **Los valores quedan guardados aparte.** En la misma transacción, `cambios_datos_alumno` recibe el valor anterior y el nuevo de cada
    campo que cambió, y solo de esos. Un apoderado agregado o quitado se guarda entero. Con tres ediciones seguidas se puede reconstruir el
    dato original. Las claves de los dos JSON son exactamente `campos`. _(crítico)_ (D-43)
27. **Nadie los ve en otro lugar.** Después de editar todos los campos con textos únicos, ninguna respuesta de la API con las sesiones de
    AD, S, un entrenador, X, otro alumno ni el Superadmin trae los valores anteriores, y el registro técnico no trae ni los anteriores ni los
    nuevos, tampoco con un 400, un 409 o un fallo de la base. Ninguna ruta de esta historia devuelve el historial. _(crítico)_ (Ley 29733)
28. **Sin auditoría no hay cambio.** Si falla la entrada o el historial, la edición entera se deshace, incluida la cuenta, y X conserva su
    sesión. _(crítico)_ (RN-22)

### Lo demás

29. **Se ve en todas partes.** Después de editar, la ficha, el carnet y su PDF, la lista de alumnos (también al buscar por N), las
    mensualidades, las solicitudes, los pagos, el ticket, los reportes, la ficha del entrenador y el panel del alumno muestran los datos
    nuevos, porque los leen al momento. El aviso médico del entrenador cambia con la ficha. Los correos siguientes, si se activan (D-37),
    van a las direcciones nuevas. _(prueba obligatoria)_
30. **Inventarios y cabeceras.** Las listas de escrituras permitidas al alumno (011, criterio 15) y al entrenador (012, criterio 9) no
    cambian: la ruta nueva les responde 403. `Cache-Control: no-store` en las dos rutas, también en los errores; `HEAD` responde 404. El
    DNI nunca va en la dirección. _(crítico)_ (D-14)

### Web y documentación

31. **Pantalla.** La sección «Ficha» suma «Editar datos», que abre `/panel/alumnos/{id}/editar`: tres bloques (Datos personales, Ficha
    médica, Apoderado) en una columna en el celular, con los mensajes de la inscripción y «Guardar cambios» y «Cancelar» siempre a la vista.
    El bloque del apoderado aparece si la fecha es de un menor o si ya hay uno; a un mayor le ofrece «Quitar apoderado». Con un menor, el
    contacto deja de decir «(opcional)» y ofrece «Es el apoderado», marcado si ya coincide. Nada de lo escrito va a la dirección ni al
    almacenamiento del navegador; salir con cambios pide confirmar. Al guardar, vuelve a la ficha con «Se guardaron los cambios.» _(prueba
    obligatoria, de componentes)_
32. **Avisos.** Cambiar el DNI pide confirmar: «Su usuario de ingreso pasará a ser {N}. Se cerrarán sus sesiones y su contraseña no
    cambia.». Después dice «Avísale que ahora entra con {N}.» y, si al abrir la página tenía pendiente
    cambiar su contraseña, «Todavía no cambió su contraseña inicial: el DNI nuevo no le servirá como contraseña. Si quieres que sea el
    nuevo, restablécela.», con el enlace a «Restablecer contraseña». Si cambió el DNI, el nombre o los apellidos: «Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.». Al pasar a menor muestra los textos y la casilla «El
    apoderado los leyó y los aceptó». _(prueba obligatoria, de componentes)_
33. **Errores.** `DNI_EN_USO` se muestra en el campo: «Ese DNI ya es de otro alumno», «…de una inscripción que no se pagó» o «…de una
    persona del personal». `DATOS_CAMBIARON`: «Otra persona cambió estos datos mientras los editabas», con «Ver los datos de ahora», que
    recarga; lo escrito se conserva hasta que la persona lo pulse. Un error de red deja «Guardar» listo para repetir. _(prueba obligatoria,
    de componentes)_
34. **E2E.** S corrige el DNI y la alergia de X; X, que estaba dentro, vuelve al ingreso; entra con el DNI nuevo y su contraseña; su carnet
    muestra el DNI nuevo y su QR marca asistencia. S corrige la fecha de otro alumno a una de menor, sin apoderado no puede guardar, y con
    él y el contacto, sí. En una pantalla de celular. _(prueba obligatoria)_
35. **Documentación.** `docs/arquitectura.md` («un DNI ya puede cambiar», orden de bloqueos con dos DNI, dónde están los valores del
    historial y quién puede leerlos), la guía de uso y `README.md`, cuando esos archivos estén libres. _(revisor)_

## Casos límite

- **El DNI correcto lo tiene una inscripción abandonada:** 409 con `INSCRIPCION`. No hay forma de liberarlo en esta historia (ver «Riesgos
  aceptados»).
- **El cumpleaños 18 cae entre abrir y guardar:** decide la fecha de hoy al guardar, no la que vio la web.
- **Alumno sin ficha médica:** la primera edición que trae algún dato médico la crea.
- **Volver a poner el dato anterior:** es otra edición, con su entrada; el DNI anterior solo si nadie lo tomó.
- **Reintento de una inscripción vieja con el DNI anterior:** sigue respondiendo «ya registrada», sin mostrar el código (005).
- **X tiene la sesión abierta y solo cambió su celular:** no la pierde.
- **S se queda sin sesión mientras escribe:** 401 y no se guarda nada; la web lleva al ingreso.

## Reglas de negocio aplicables

- D-43 punto 14: quién edita, qué, con qué auditoría, y qué pasa con el usuario, las sesiones y la contraseña. Punto 4: contacto obligatorio
  para menores.
- RN-02 (usuario = DNI), RN-03 con D-28 (único por academia), RN-05 (el cliente todavía no es alumno), RN-06 (QR), RN-20, RN-21, RN-22, D-07
  (evidencia de los consentimientos) y D-14 (el alumno no edita).

## Contrato

| Ruta | Permiso | Respuestas |
| --- | --- | --- |
| `GET /api/alumnos/{id}/datos` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200 `datosDelAlumnoSchema`; 401, 403, 404 |
| `PUT /api/alumnos/{id}/datos` | igual | 200 `{ datos, cambios }`; 400 `SOLICITUD_INVALIDA`; 401; 403; 404; 409 `DATOS_CAMBIARON`, `DNI_EN_USO`, `TEXTOS_ACTUALIZADOS` |

- **Orden de las decisiones dentro del `PUT`:** actor vigente (401) → alumno (404) → sin cambios (200) → `DATOS_CAMBIARON` → reglas que
  dependen de hoy (400) → `TEXTOS_ACTUALIZADOS` → `DNI_EN_USO`.
- `datos` es lo mismo que devolvería el `GET` después de guardar; `cambios`, los nombres de los campos que cambiaron.
- **Esquemas:** `packages/contratos/src/datos-alumno.ts`, nuevo, con los campos de `inscripcion.ts`.
- **Error nuevo:** `DATOS_CAMBIARON`. `DNI_EN_USO` suma `detalles.en` solo en esta ruta.
- **Eventos:** ninguno. No se envía ningún aviso a la familia (D-08, D-37).

## Cambios al modelo de datos

- **`cambios_datos_alumno`** (nueva): `id`, `academia_id`, `auditoria_id`, `alumno_id`, `valores_antes` y `valores_despues` (`jsonb`, objetos no
  vacíos), `creado_en`. Únicas (`academia_id`, `id`) y (`academia_id`, `auditoria_id`); índice (`academia_id`, `alumno_id`, `creado_en`); llaves
  compuestas sin cascada; RLS forzada con políticas de `SELECT` e `INSERT`.
- **`alumnos` y `usuarios`:** los privilegios y los dos triggers del criterio 1. Ninguna columna nueva.
- **`consentimientos`:** sin `consentimientos_recepcion_solo_imagen`.
- El sistema no está lanzado: no hay datos que migrar.

## Fuera de alcance

- Lo que ya tiene su camino: nivel (029, 013), foto del carnet (008b), autorización de imagen (014), plan y horario (010), QR (008) y
  contraseña (002).
- Editar a un `CLIENTE` antes de que pague (P-1), y los datos del personal (`/panel/usuarios`).
- Que el alumno, su apoderado o el entrenador editen o propongan cambios (D-14, D-43).
- Ver el historial de valores en una pantalla: es de la 036.
- Unir dos registros de la misma persona; pasar a un alumno a `INACTIVO` o reactivarlo; más de un apoderado por alumno.

## Impacto en especificaciones anteriores

- **002:** el criterio 2 («la app no cambia el DNI ni los nombres») queda para el personal; el restablecimiento vuelve a comprobar el DNI
  (18). **005:** el criterio 2, en `alumnos.dni`; el envío público no cambia. **007:** «un DNI no cambia» deja de ser cierto y
  `bloquearFilas` lo exige igual solo a un `CLIENTE` (19). **008:** ninguno en el QR. **012:** la ficha suma «Editar datos»; su contrato no
  cambia. **014:** el criterio 2, en el CHECK que se retira; el registro del uso de imagen no cambia. **025 y 029:** ninguno.
- **037** (aprobada; se espera antes):
  - Si se une primero, como está previsto, la edición admite `tipoSangre: null` y un nombre de contacto de 121 caracteres, y comparte su
    regla «un menor lleva contacto».
  - Si se une después, la 042 trae el largo de 121 (lo necesita «Es el apoderado») y rechaza `tipoSangre: null` con 400, porque la columna
    todavía es obligatoria; la 037a lo abre también aquí. Nada más cambia.
- **041:** la 042 no depende de ella. En cualquier orden, el entrenador ve los datos ya editados, en la ficha completa de hoy o en la
  limitada. Las dos tocan las listas exactas de privilegios y `sembradores.ts`: la segunda en unirse actualiza su rama.
- **038, 039 y 040:** ninguno. **043:** cambiar el DNI no cambia el bloqueo por falta de pago; las dos tocan la sesión.
- **036:** mostrará los valores al administrador (D-42 punto 6). Necesita su propio `GRANT` de las dos columnas y no debe mezclarlos en la lista
  general, en la exportación ni en el detalle sin pedirlo.

### Auditoría: qué lo prohibía y cómo se cumple

Las specs 005, 007, 009, 016 a 018 y 029 piden auditoría «sin DNI ni datos médicos», y sus pruebas revisan las entradas de sus propias
acciones. **Ninguna de esas pruebas cambia:** la entrada nueva también cumple esa regla (25) y los valores que pide la D-43 van en otra tabla
que la aplicación puede escribir pero no leer (2). La única excepción de hoy es `USUARIO_CREADO` (002), que ya guarda el DNI y el nombre; no
se toca.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (042): …», antes de implementar.

| Archivo | Cambio | Motivo |
| --- | --- | --- |
| `backend/test/integracion/usuarios/tabla-usuarios.test.ts` | `COLUMNAS_UPDATE_DE_LA_APP` suma tres columnas; los intentos de `dni`, `nombres` y `apellidos` sobre una secretaria pasan de 42501 a 23514 | La app edita solo cuentas de alumno (1) |
| `backend/test/integracion/inscripciones/privilegios.test.ts` | `UPDATE_EXACTO.alumnos` suma `dni`; el intento sobre un `CLIENTE` pasa de 42501 a 23514 | 1 |
| `backend/test/integracion/pagos/privilegios.test.ts` | `alumnos.dni` sale de «sigue sin UPDATE»; el intento sobre el DNI se hace con el alumno en `CLIENTE` y da 23514 | 1 |
| `backend/test/integracion/carnet/qr-modelo.test.ts` | La lista exacta de columnas suma `dni` (línea ~88) | 1 |
| `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs` | Suman cuatro `UPDATE` por columna y los permisos de la tabla nueva | Listas exactas (1, 2) |
| `scripts/test/integracion/migraciones.test.mjs`, `backend/test/utilidades/sembradores.ts` | Suman `cambios_datos_alumno` | Lista exacta y RLS de todas las tablas (2) |
| `backend/test/integracion/multimedia/consentimientos-recepcion.test.ts` | El CHECK retirado sale de la lista; una fila de recepción `DATOS_PERSONALES` o `DESLINDE` pasa de 23514 a aceptarse, y con `aceptado = false` falla | P-2 (3) |

**No cambian:** `ficha-del-personal` y los inventarios de escrituras de 011 y 012; `permisos.test.ts` y las que cuentan 28 filas;
`restablecer-clave`, `actor-vigente-carreras`, `dni-unico` y `auditoria-usuarios` de 002; `rls.test.ts` y `rls-todas-las-tablas` de 001 (leen
`academia_id`, que sí se puede leer); `dni-registrado`, `dni-del-personal`, `renovacion-orden-bloqueos`, `consentimiento-registro` y las de
auditoría de las demás historias. Si el test-writer encuentra otra que falla, para y avisa.

## Riesgos aceptados

- **Hasta la 036, los valores anteriores solo se leen desde la base de datos**, con el dueño de las tablas. La entrada de auditoría dice
  quién, cuándo y qué campo.
- **El historial guarda datos de salud para siempre.** Lo pide la D-43 y es lo que prueba qué se cambió. Lo mitigan que la app no puede
  leerlo y que solo guarda lo que cambió.
- **Un DNI correcto ocupado por una inscripción que nunca se pagó no se puede usar.** Es raro y unir registros es otra historia; si aparece, se
  resuelve a mano.
- **Una secretaria puede cambiar el DNI y restablecer la contraseña de un alumno.** Ya podía restablecerla (002); ahora queda además el
  historial.
- **Un DNI liberado puede inscribirse de nuevo.** Es lo correcto si era un error de tipeo.
- **La familia no recibe aviso del cambio de usuario.** No hay correo ni WhatsApp (D-08, D-37); la web se lo recuerda a recepción.

## Decisiones

Técnicas, para que las acepte el orquestador; las alternativas están en `plan.md`.

- **DT-1.** Se reutiliza `REGISTRAR_INSCRIPCION_Y_COBRO`, que ya cubre a quien registra estos mismos datos, la foto y la autorización de imagen.
- **DT-2.** Los valores van en `cambios_datos_alumno`, que la app escribe y no lee.
- **DT-3.** `PUT` con todos los datos y todas las claves obligatorias.
- **DT-4.** La versión es una huella de los datos, no una columna.
- **DT-5.** La contraseña inicial no se cambia sola: la D-43 dice que no cambia. Recepción la restablece si quiere.
- **DT-6.** La web avisa, no la API: no se crean correos ni mensajes.
- **DT-7.** A un mayor con apoderado no se le quita solo; lo decide recepción.
- **DT-8.** Una ruta de lectura propia: así la ficha de la 012 y su contrato protegido no cambian.

## Preguntas abiertas

- **P-1. ¿Se puede editar a quien se inscribió y todavía no paga?** Propuesta: **no.** Todavía no es alumno (RN-05), no tiene cuenta, y su
  confirmación de pago usa el DNI. Si algún dato está mal, se corrige apenas se confirma el pago, o se cancela la solicitud y se inscribe de
  nuevo. Provisional: 404, como la ficha de hoy.
- **P-2. Si al corregir la fecha un alumno pasa a ser menor, ¿quién respalda los consentimientos que dio él mismo?** Propuesta: **la secretaria
  confirma en esa pantalla que el apoderado leyó y aceptó los textos**, y queda registrado a nombre del apoderado (22). En los demás casos
  (cambia el apoderado, se quita, o el alumno pasa a ser mayor) no se vuelve a pedir nada. Provisional: la propuesta. Si la respuesta es «no
  hace falta», salen los criterios 3 y 22 y su prueba protegida no cambia.
