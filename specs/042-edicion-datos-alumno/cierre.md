# 042 · Edición de los datos del alumno: textos de cierre

Este archivo tiene los textos de los archivos compartidos que la conversación de la 042 no edita: `specs/backlog.md`,
`docs/arquitectura.md` y `README.md`. Bryan se los pasa a la conversación que los mantiene. Donde dice
**[resultado de las rondas]** va el resultado del ataque adversarial y de la suite, que todavía no existen.

Dónde va cada texto:

1. `specs/backlog.md`: la fila de la tabla y la nota en «### Notas», después de la nota de la 037 y antes de «Antes del lanzamiento».
2. `docs/arquitectura.md`: la sección, después de «Lo que construye la historia 037b» y antes de «Estructura de carpetas».
3. `README.md`: la entrada, después del párrafo de la 037a y la 037b y antes de «Cómo levantarlo en Windows».

El criterio 35 (documentación) y la tarea T17 quedan abiertos hasta que estos textos entren en `main`.

## 1. Nota para `specs/backlog.md`

Fila de la tabla (reemplaza la de la 042; al unir su PR pasa a ✅):

```
| 042 | Edición de los datos del alumno | Sí | 🟨 |
```

Nota, en «### Notas»:

```
- **042 · Edición de los datos del alumno** (D-43, puntos 14 y 4; [`spec.md`](042-edicion-datos-alumno/spec.md)). Una entrega,
  de ruta crítica: datos de salud y de menores (Ley 29733), usuario de ingreso y aislamiento entre academias. Migración
  `20261223054940_edicion_datos_alumno`. Estado: en revisión; pasa a ✅ al unir su PR. Ronda 1 del ataque adversarial
  (`rondas.md`): [resultado de las rondas]. Deuda (no abre ronda, D-31): [resultado de las rondas]. Riesgos aceptados de la
  spec: hasta la 036, los valores anteriores y nuevos solo se leen desde la base, con el dueño de las tablas; el historial
  guarda datos de salud para siempre (lo pide la D-43); un DNI correcto ocupado por una inscripción que nunca se pagó no se
  puede usar desde la web (cancelar la solicitud no lo libera; unir registros es otra historia); una secretaria puede cambiar el
  DNI y restablecer la contraseña de un alumno (ya podía restablecerla, 002); la familia no recibe aviso del cambio de usuario
  (D-08, D-37).
```

## 2. Sección para `docs/arquitectura.md`

```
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
  adversarial y suite: [resultado de las rondas].
- **Lo que todavía no trae.** Editar a quien todavía no paga (P-1: se corrige al confirmar el pago, o se cancela la solicitud y se
  inscribe de nuevo); ver el historial de valores en pantalla (036); unir dos registros de la misma persona; liberar el DNI de una
  inscripción que nunca se pagó; los datos del personal (`/panel/usuarios`); avisar a la familia del cambio.
```

## 3. Entrada para `README.md`

```
**042 · Edición de los datos del alumno** está implementada y en revisión; pasa a ✅ al unir su PR. Ronda del ataque
adversarial y suite: [resultado de las rondas]. Trae:

- **Editar datos:** la secretaria y el administrador corrigen los datos personales, la ficha médica y el apoderado de un alumno
  desde su ficha, con **Editar datos**. Se guarda todo junto o nada.
- **Cambiar el DNI:** el DNI es el usuario de ingreso. Al cambiarlo, el alumno entra con el DNI nuevo, sus sesiones se cierran y
  su contraseña no cambia; el QR sigue igual. El sistema no avisa a la familia: lo recuerda la pantalla.
- **Menores:** un menor lleva apoderado y contacto de emergencia. Si la fecha corregida lo hace menor, el apoderado confirma los
  textos y queda registrado a su nombre.
- **Historial:** cada edición queda en auditoría con los campos que cambiaron, sin los valores. Los valores anteriores y nuevos se
  guardan en una tabla que la aplicación escribe y no puede leer.
- **Migración:** `20261223054940_edicion_datos_alumno`. Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`.
  Sin variables ni paquetes nuevos.
- **Lo que todavía no trae:** editar a quien todavía no paga, ver el historial en pantalla (036), unir dos registros de la misma
  persona o liberar un DNI de una inscripción que nunca se pagó.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 042» en la guía local.
```
