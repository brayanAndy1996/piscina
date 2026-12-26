# 041a · Ficha limitada y aprobaciones: textos de cierre

Los textos ya se pasaron a los documentos con la 038b (`specs/backlog.md`, `docs/arquitectura.md` y `README.md`); las dos frases de `CLAUDE.md` (sección 4), con la 039a, tras confirmarlas Bryan el 24/12/2026.

Este archivo tiene los textos de los archivos compartidos que la conversación de la 041 no edita: `specs/backlog.md`, `docs/arquitectura.md`, `README.md`, y las frases de `CLAUDE.md` y de `docs/requerimientos.md` que la D-43 cambia. Bryan se los pasa a la conversación que los mantiene. Los números de línea son los de esta entrega (23/12/2026); si otra conversación cambia esos archivos antes, se busca el texto citado.

El criterio 35 (documentación) y la tarea T17 quedan abiertos hasta que estos textos entren en `main`.

Dónde va cada texto:

1. `specs/backlog.md`: la fila de la tabla (reemplaza la de la 041a) y la nota en «### Notas», después de la nota de la 038 y antes de «Antes del lanzamiento».
2. `docs/arquitectura.md`: la sección nueva, después de «Lo que construye la historia 042» y antes de «Estructura de carpetas»; y los reemplazos de las frases de la 013 que hoy son falsas (líneas 616 y 620 a 630).
3. `README.md`: la entrada nueva, después del párrafo de la 042 y antes de «Cómo levantarlo en Windows»; y los reemplazos de las líneas 385, 386, 397, 399 y 610.
4. Lo que queda fuera de esta conversación: `CLAUDE.md` y `docs/requerimientos.md` (al final).

## 1. Nota para `specs/backlog.md`

Fila de la tabla (reemplaza la de la 041a; al unir su PR pasa a ✅):

```
| 041a | Entrenador: datos limitados y aprobaciones | Sí | 🟨 |
```

Nota, en «### Notas» (después de la de la 038, antes de «Antes del lanzamiento»):

```
- **041a · Entrenador: datos limitados y aprobaciones** (D-43, punto 16, P6 y P7; [`spec.md`](041-entrenador-aprobaciones/spec.md)). Primera de dos entregas de ruta crítica: el entrenador ve de cualquier alumno de la academia solo lo que necesita para cuidarlo y lo busca por nombre; lo que evalúa, recomienda o comenta queda pendiente hasta que recepción lo confirma. Migración `20261223161512_propuestas_del_entrenador`. Estado: en revisión; pasa a ✅ al unir su PR. Ronda 1 del ataque adversarial (`rondas.md`): sin críticas ni altas; una media (F-1, corregida en 396ef440, con su prueba `interbloqueo-con-el-entrenador.test.ts`) y dos bajas que quedan como deuda. **Deuda:** F-2, reenviar una evaluación igual a la confirmada después de rechazar otra del mismo mes deja la ficha del entrenador en «Rechazada» hasta fin de mes (los criterios 13 y 27 tienen que fijar la regla; la familia ve lo correcto); F-3, el buscador no pliega acentos ajenos al español (`À`, `Ç`; viene de la 025 y afecta también a la lista de recepción). Comprobaciones de cierre del orquestador sobre 6dec0a20: sin fallas nuevas (`rondas.md`). Riesgos aceptados de la spec: todo entrenador ve los datos médicos de todos los alumnos (D-43), mitigado por los tres datos, el buscador sin lista y con límite, y el registro de consulta (P-2); el límite de búsquedas no impide copiar nombres con paciencia; en una emergencia el entrenador no tiene teléfonos; aprobar puede atrasarse, y una rechazada tras fin de mes se pierde; el límite por usuario vive en memoria de cada proceso, como en la 027. No trae la 041b (fotos con aprobación).
```

## 2. Sección para `docs/arquitectura.md`

Va después de «Lo que construye la historia 042» y antes de «Estructura de carpetas»:

```
## Lo que construye la historia 041a (ficha limitada y aprobaciones)

Sale de `specs/041-entrenador-aprobaciones/spec.md` (D-43, punto 16, P6 y P7) y tiene una migración nueva, `20261223161512_propuestas_del_entrenador`. La 041b (fotos con aprobación) va después, con sus propias migraciones. La ruta crítica está en lo que ve el entrenador (datos de salud y de menores, Ley 29733), en que lo pendiente nunca se mezcla con lo confirmado y en el aislamiento entre academias.

- **Alumno visible frente a alumno de sus clases (DT-3).** `leerAlumnoVisible` (`backend/src/modulos/alumnos/alumno-visible.ts`) decide si un alumno es visible para el entrenador: de la academia de la sesión y no `CLIENTE` ni `INACTIVO`, también el de mensualidad vencida. La ficha, las evaluaciones, la recomendación, los comentarios y «Mis propuestas» lo usan. El horario, la asistencia y las clases de la ficha siguen con `leerAlumnosDelEntrenador` (012, sin cambios): una lista vacía significa «no es de sus clases», no un error.
- **`evaluaciones` solo tiene lo confirmado (DT-1, DT-2).** Cada versión que envía el entrenador es una fila de `propuestas_evaluacion`, que no cambia después de escribirse (`PENDIENTE`, `CONFIRMADA`, `RECHAZADA`, `REEMPLAZADA`). Tiene llaves compuestas, RLS forzada, un trigger que solo deja los cambios de estado permitidos, ningún `DELETE` y, para la aplicación, un `UPDATE` limitado al estado, la resolución, la anulación (en los comentarios) y `actualizado_en`. Hay como mucho una `PENDIENTE` por alumno, mes y entrenador. Confirmar copia la versión que se leyó, por su id, no la última.
- **Propuestas y comentarios.** Un comentario (`comentarios_alumno`) tiene de 3 a 1 000 caracteres, una `clave_idempotencia` única por entrenador y los estados `PENDIENTE`, `CONFIRMADA`, `RECHAZADA` y `ANULADA` (esta última con quién, cuándo y el motivo). Un entrenador tiene como mucho 10 comentarios pendientes por alumno (`LIMITE_DE_COMENTARIOS`). Lo pendiente de otro entrenador no se muestra (DT-6); la familia y el personal solo ven lo `CONFIRMADA`.
- **Bandeja y resolución.** `GET /api/aprobaciones?tipo=NIVEL|EVALUACION|COMENTARIO` (`aprobaciones/bandeja.service.ts`) lee en `REPEATABLE READ` hasta 200 de cada tipo, por su índice parcial de pendientes, con `hayMas` y `totales`. Aprobar y rechazar pasan por una sola función (`aprobaciones/resolucion.ts`), que responde `{ id, estado }`. Una resolución sobre algo que ya no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`, sin escribir ni auditar. Los cambios de nivel conservan sus rutas (`/cambios-de-nivel`) y su auditoría, con el permiso nuevo.
- **Orden de bloqueos (F-1).** Toda resolución toma primero al entrenador y a quien resuelve, en una sola sentencia ordenada por id (`bloquearActorVigente`); después el alumno con `FOR UPDATE`, la propuesta con `FOR UPDATE`, «ahora», las comprobaciones y las escrituras, y la auditoría. La evaluación del entrenador pasa de `FOR SHARE` a `FOR UPDATE`, como la recomendación, así que las escrituras del mismo alumno se ordenan. Sin ese orden, aprobar una evaluación a la vez que programar una clase particular o desactivar al entrenador daba `40P01`.
- **Inventario y permisos.** La matriz (`packages/contratos/src/permisos.ts`) tiene 29 filas: `VER_FICHA_ALUMNO` del entrenador pasa a `DATOS_LIMITADOS`; `EDITAR_RENDIMIENTO`, a `CON_APROBACION`; y nace `APROBAR_PROPUESTAS`, con `TODO` para `ADMIN` y `SECRETARIA`. El inventario de escrituras del entrenador (`PERMITIDAS_AL_ENTRENADOR`, criterio 9 de la 012) suma `POST /api/mis-alumnos/buscar` y `POST /api/mis-alumnos/:id/comentarios`, y nada más. Las rutas nuevas llevan `Cache-Control: no-store`, y `/aprobaciones` y `/mis-propuestas` están en `PREFIJOS_SIN_HEAD` (`caja/head-sin-ruta.ts`).
- **Buscador y su límite (DT-5).** `BusquedaDelEntrenadorService` (`alumnos/busqueda-del-entrenador.service.ts`) lee `id`, nombres, apellidos, nivel y fecha de nacimiento de los alumnos visibles (nunca el DNI ni un teléfono) y compara en memoria con `coincidePorNombre` de la 025: tienen que estar todas las palabras del texto, sin distinguir mayúsculas ni tildes. El texto tiene de 3 a 60 caracteres y al menos una palabra de 3 letras. Devuelve como mucho 20 alumnos y `hayMas`, sin páginas ni total. El límite es de 30 búsquedas por minuto y usuario, con `ThrottlerStorage` (clave `buscar-alumnos:{usuarioId}`), antes de la base; al pasarlo responde 429 `DEMASIADAS_SOLICITUDES`. El límite vive en la memoria de cada proceso. El texto va en el cuerpo, no en la dirección ni en el almacenamiento del navegador. La normalización (`comun/busqueda/normalizar.ts`) pliega solo `áéíóúüñ`: es el límite de F-3.
- **Registro de consulta (P-2).** Cuando un entrenador abre la ficha de un alumno que no es de sus clases, `registrarConsultaDeFicha` (`panel-entrenador/registro-de-consulta.ts`) escribe `FICHA_CONSULTADA` (entidad `alumno`, sin datos del alumno): como mucho una por entrenador, alumno y día de Lima, con un bloqueo consultivo. Si la auditoría falla, la ficha no se entrega. Solo cubre la ficha: las evaluaciones y los comentarios del entrenador no escriben esta entrada (la observación de la ronda 1 está en `rondas.md`).
- **Web.** `frontend/src/modulos/aprobaciones/` (`PaginaAprobaciones` en `/panel/aprobaciones`, `TarjetaDeAprobacion`, `ComparacionDeEvaluacion`, `DialogoConMotivo` y `EstadoDePropuesta`, que muestra los estados de todo lo que envía el entrenador), `comentarios/` y `panel-entrenador/` (`PaginaMisAlumnos` en `/panel/mis-alumnos`, `BuscadorDeMisAlumnos` y `MisPropuestas`). `/panel/cambios-de-nivel` redirige a `/panel/aprobaciones`.
- **Lo que todavía no trae.** Las fotos con aprobación (041b). La deuda de la 041a está en `specs/backlog.md`: F-2 (la regla del reenvío, criterios 13 y 27) y F-3 (acentos ajenos al español en el buscador).
```

### Reemplazo de las frases de la 013 (`docs/arquitectura.md`, líneas 616 y 620 a 630)

El bloque «Lo que construye la historia 013» y la última viñeta de la 012 describen permisos y páginas que la 041a cambió o borró. Se reemplazan estas frases (cada una aparece una vez):

- Línea 616: «(solo con `VER_FICHA_ALUMNO` y alcance `SUS_ALUMNOS`)» → «(solo con `VER_FICHA_ALUMNO` y alcance `DATOS_LIMITADOS`, desde la 041a)». Es la opción «Mi horario», que ya no usa `SUS_ALUMNOS`.
- Línea 622: «con `EDITAR_RENDIMIENTO` y alcance `SUS_ALUMNOS`» → «con `EDITAR_RENDIMIENTO` y alcance `SUS_ALUMNOS` (desde la 041a, `CON_APROBACION`, para cualquier alumno visible)».
- Línea 623: «con `MODIFICAR_HORARIO_ALUMNO` (administrador y secretaria)» → «con `APROBAR_PROPUESTAS` (administrador y secretaria; desde la 041a)».
- Línea 626: «`EDITAR_RENDIMIENTO` (`SUS_ALUMNOS`) para las tres rutas del entrenador; `MODIFICAR_HORARIO_ALUMNO` para la bandeja y la resolución» → «`EDITAR_RENDIMIENTO` (`SUS_ALUMNOS`, desde la 041a `CON_APROBACION`) para las tres rutas del entrenador; `APROBAR_PROPUESTAS` (desde la 041a; antes `MODIFICAR_HORARIO_ALUMNO`) para la bandeja y la resolución». Y «No hay permisos nuevos, así que la matriz de la 002 no cambia.» → «En la 013 no hubo permisos nuevos; la 041a añade `APROBAR_PROPUESTAS` (ver «Lo que construye la historia 041a»).».
- Línea 629: «`FOR SHARE` en la evaluación» → «`FOR UPDATE` en la evaluación desde la 041a (antes `FOR SHARE`)».
- Línea 630: «`PaginaCambiosDeNivel`, en `/panel/cambios-de-nivel`, con `DialogoRechazarCambioDeNivel`» → «`PaginaCambiosDeNivel` y `DialogoRechazarCambioDeNivel` se borraron en la 041a: la bandeja es `PaginaAprobaciones`, en `/panel/aprobaciones` (`/panel/cambios-de-nivel` redirige ahí)».

## 3. Entrada para `README.md`

Va después del párrafo de la 042 y antes de «Cómo levantarlo en Windows»:

```
**041a · Entrenador: datos limitados y aprobaciones** está implementada y en revisión; pasa a ✅ al unir su PR. Ronda del ataque adversarial: una, sin fallas críticas ni altas (dos bajas quedan como deuda en `specs/backlog.md`). Trae:

- **Cualquier alumno:** el entrenador ve la ficha de cualquier alumno de la academia que no sea cliente ni esté inactivo, con sus alergias, enfermedades, medicamentos y el nombre del apoderado. No ve el DNI, los teléfonos, el tipo de sangre, el seguro ni el contacto de emergencia. Sus clases y su asistencia aparecen solo si el alumno es de sus clases.
- **Buscar y proponer:** **Alumnos** busca por nombre (como mucho 20 resultados y 30 búsquedas por minuto) y muestra **Mis propuestas**: lo que envió y sigue pendiente, y lo rechazado en los últimos 30 días.
- **Lo que envía queda pendiente:** la evaluación del mes, el cambio de nivel y los comentarios no los ve la familia hasta que recepción los confirma. Una corrección no borra lo confirmado.
- **Aprobaciones:** recepción tiene una sola bandeja en **Aprobaciones** (`/panel/aprobaciones`; la dirección anterior redirige), con filtros por tipo. Aprueba o rechaza cada propuesta, con motivo al rechazar, una sola vez y con auditoría, y anula comentarios confirmados con un motivo.
- **La familia:** **Comentarios de los entrenadores** en **Mi progreso**, solo con los confirmados.
- **Una migración:** `20261223161512_propuestas_del_entrenador`, con las tablas `propuestas_evaluacion` y `comentarios_alumno`; `evaluaciones` guarda solo lo confirmado. Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`. Sin variables nuevas; un paquete de desarrollo nuevo (`cross-env`, para el lint).
- **Lo que todavía no trae:** las fotos con aprobación (041b). La deuda de la 041a está en `specs/backlog.md`: la regla del reenvío de una evaluación (criterios 13 y 27) y los acentos ajenos al español en el buscador.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 041a» en la guía local.
```

Reemplazos de frases que hoy son falsas (`README.md`). Las líneas 399 y 610 son las pedidas; las demás también quedan viejas con la 041a:

- Línea 399: «en **Cambios de nivel** (`/panel/cambios-de-nivel`)» → «en **Aprobaciones** (`/panel/aprobaciones`; la dirección anterior redirige)».
- Línea 610: «la bandeja de **Cambios de nivel** dice» → «la bandeja de **Aprobaciones** dice».
- Línea 397: «y solo a sus alumnos.» → «y solo a sus alumnos (desde la 041a, a cualquier alumno de la academia, con lo que envía pendiente hasta que recepción lo apruebe).».
- Línea 385 y 386, la viñeta «Solo sus alumnos» del entrenador. La línea 386 completa pasa a ser: «- **Solo sus clases:** `GET /api/mi-horario` y `GET /api/mis-alumnos/{id}/asistencias` no reciben ningún id del entrenador; él sale de la sesión. Un alumno que no es de sus clases responde 404 en la asistencia, igual que uno que no existe. Desde la 041a, `GET /api/mis-alumnos/{id}` (la ficha limitada) responde para cualquier alumno visible, con las clases solo si son suyas.». La línea 385 no cambia.

## 4. Fuera de esta conversación (no se editan aquí)

- **`CLAUDE.md`**, línea 122 («el entrenador solo ve a sus alumnos», en «Permisos y datos sensibles»): «el entrenador ve de cualquier alumno de la academia solo lo que necesita para cuidarlo; lo que escribe queda pendiente hasta que recepción lo confirme». Línea 148 («un entrenador que pide la ficha de un alumno que no es suyo», en «Aislamiento entre alumnos»): «un entrenador que pide la ficha de un alumno de otra academia, un cliente o un inactivo, o la asistencia de un alumno que no es de sus clases».
- **`docs/requerimientos.md`**: RN-18 (línea 298, «El entrenador solo ve y edita el rendimiento de sus propios alumnos»), RN-21 (línea 302) y la fila del entrenador de la sección 2.1 (línea 73 y siguientes), según la D-43 (punto 16). RN-19 (línea 299) y la pregunta Q11 (línea 1175) sobre quién ve las fotos cambian con la 041b.
- **`docs/decisiones.md`**: la D-43 ya existe (línea 664). No encontré P-1 a P-4 en su texto; si deben quedar ahí, lo decide el orquestador.
- **Specs 012, 013 y 014**: el apartado «Impacto» de la 041 las cita; sus textos no se tocan aquí.

---

# 041b · Fotos con aprobación: textos de cierre

Los textos de los apartados 1 a 3 ya se pasaron a `specs/backlog.md`, `docs/arquitectura.md` y `README.md` con la 039c. Los del apartado 4 (`CLAUDE.md` y `docs/requerimientos.md`), también, tras confirmarlos Bryan el 26/12/2026.

Lo de arriba (041a) no cambia. Estos son los textos de la 041b, de los mismos archivos compartidos. Los números de línea son los de `main` y de la rama de esta entrega (24/12/2026); si otra conversación cambia esos archivos antes, se busca la frase citada, no el número. Las frases marcadas «(041a)» las vuelve falsas la 041a y su apartado no las recogía; se citan aquí para que el cierre de la 041 quede completo. El criterio 49 y la tarea T26 quedan abiertos hasta que estos textos entren en `main`.

Dónde va cada texto:

1. `specs/backlog.md`: la fila de la 041b (reemplaza la que hoy dice ⬜) y la nota en «### Notas», después de la de la 041a.
2. `docs/arquitectura.md`: la sección «Lo que construye la historia 041b», después de la de la 041a y antes de «Estructura de carpetas»; y los reemplazos de las frases de la 012, la 013 y la 014 que la 041 vuelve falsas.
3. `README.md`: la entrada de la 041b, después de la de la 041a (o, si esta no ha entrado, después del párrafo de la 042 y antes de «Cómo levantarlo en Windows»); y los reemplazos de la 014a (líneas 407, 408, 409 y 412).
4. `CLAUDE.md` y `docs/requerimientos.md`: los reemplazos del apartado 4.

## 1. Nota para `specs/backlog.md`

Fila de la tabla (reemplaza la de la 041b; al unir su PR pasa a ✅):

```
| 041b | Entrenador: fotos con aprobación | Sí | 🟨 |
```

Nota, en «### Notas» (después de la de la 041a):

```
- **041b · Entrenador: fotos con aprobación** (D-43, punto 16, P-4; [`spec.md`](041-entrenador-aprobaciones/spec.md)). Segunda y última entrega de la 041: lo que sube el entrenador queda pendiente hasta que recepción lo aprueba o lo rechaza, y la secretaria ve las fotos sin subirlas ni borrarlas. Migraciones `20261224000030_estados_de_foto` y `20261224000031_fotos_con_aprobacion`. Estado: en revisión; pasa a ✅ al unir su PR. Ronda 1 del ataque adversarial (`rondas.md`): sin críticas, altas ni medias; cuatro bajas: F-1 corregida en la misma entrega y tres como deuda. **Deuda:** F-2, «Mis propuestas» corta en 100 sin avisar (sin `hayMas`), así que un rechazo reciente puede quedar fuera; F-3, dos entrenadores con el mismo nombre y apellidos salen en una sola tarjeta de fotos cuando van seguidas, porque la bandeja no trae el id del entrenador (aprobar sigue siendo por foto y la auditoría es correcta); F-4, con homónimos, la web ofrece «Borrar» en una foto aprobada de otro entrenador, y la API responde 404. Lo que no se probó: el lote de «Aprobar las {n}» cuando la sesión pasa a otra persona con sesión válida. Riesgo aceptado de la spec: las pendientes de un entrenador ocupan el límite de fotos de todos (recepción las resuelve o el administrador las borra). La deuda de la 041a (F-2 y F-3) sigue abierta.
```

## 2. `docs/arquitectura.md`

### 2.1 Sección nueva

Va después de «Lo que construye la historia 041a» y antes de «Estructura de carpetas»:

```
## Lo que construye la historia 041b (fotos con aprobación)

Sale de `specs/041-entrenador-aprobaciones/spec.md` (D-43, punto 16, P-4; criterios 36 a 49) y tiene dos migraciones: `20261224000030_estados_de_foto` (los dos valores nuevos del enumerado) y `20261224000031_fotos_con_aprobacion` (columnas, `CHECK`, trigger, índices y privilegios). La ruta crítica está en quién ve cada foto (son imágenes de menores, Ley 29733), en que lo pendiente no lo ve nadie fuera de quien lo subió y el personal, en el borrado de los archivos y en el consentimiento de imagen.

- **Estados y trigger (criterio 36).** `estado_multimedia` suma `PENDIENTE` y `RECHAZADA`. Una fila nace `SUBIENDO` y sin resolver. El trigger `multimedia_estados` acepta solo: `SUBIENDO` → `PENDIENTE`, `VISIBLE` o `DESCARTADA`; `PENDIENTE` → `VISIBLE`, `RECHAZADA` o `ELIMINADA`; `VISIBLE` → `ELIMINADA`; y anotar una vez `archivos_borrados_en` en una fila que ya no se sirve (`ELIMINADA`, `DESCARTADA` o `RECHAZADA`). Cualquier otro cambio responde 23514, como app y como dueño, con un mensaje sin datos. `multimedia` tiene `resuelta_por`, `resuelta_en` y `motivo_rechazo`. Un `CHECK` exige quién y cuándo en `VISIBLE`, y en `RECHAZADA` además un motivo de 3 a 200 caracteres (DT-16).
- **Dos migraciones, separadas.** PostgreSQL no deja usar un valor nuevo de un enumerado en la transacción que lo crea. `20261224000031` usa `PENDIENTE` y `RECHAZADA` en sus `CHECK`, en el trigger y en los índices, así que va después y en su propio archivo (el mismo caso que `concepto_ajuste` antes de `caja_por_turnos`). Las `VISIBLE` que ya existían quedan resueltas por su autor, en el momento en que se subieron. Para eso se desactivan `FORCE ROW LEVEL SECURITY` y el trigger solo alrededor de ese `UPDATE`, todo en la transacción de la migración.
- **Quién ve cada foto (criterio 38).** `puedeVer` (`multimedia/dominio/visibilidad.ts`) decide la imagen, y `leerArchivoVisible` la usa para el archivo y la miniatura; la lista usa la misma regla. El administrador y la secretaria ven las `VISIBLE` y las `PENDIENTE`. El entrenador, con el alumno visible, ve las `VISIBLE` de cualquier autor y las `PENDIENTE` que subió él; en la lista, además, sus `RECHAZADA` solo del mes en que las subió, sin imagen. El alumno ve solo las `VISIBLE` de su alumno, de cualquier autor, sin estado. Lo que la sesión no puede ver responde el 404 idéntico de la 008 (`alumnoNoEncontrado`), sin tocar el almacén.
- **Subida (criterios 39 y 40).** El entrenador sube de cualquier alumno visible y la foto queda `PENDIENTE`. El administrador sube y queda `VISIBLE` al instante, con él como quien resolvió. Una confirmación incierta se relee con `FOR SHARE` y, si la fila está `PENDIENTE` o `VISIBLE`, responde 201. El límite de 20 por alumno y mes (`LIMITE_DE_MULTIMEDIA`) cuenta `SUBIENDO`, `PENDIENTE` y `VISIBLE`, de todos los autores; las `RECHAZADA` no cuentan.
- **Resolución (criterios 41 a 43).** Aprobar, rechazar y borrar siguen el orden común de la bandeja (`aprobaciones/resolucion.ts`): el entrenador de la foto con `bloquearActorVigente`, el alumno con `FOR UPDATE`, la foto con `FOR UPDATE` (`multimedia/resolucion-de-fotos.ts`), «ahora», las comprobaciones, la escritura y la auditoría (`MULTIMEDIA_APROBADA`, `MULTIMEDIA_RECHAZADA` y `MULTIMEDIA_ELIMINADA`, sin claves ni nombres). Aprobar vuelve a mirar el consentimiento con el alumno bloqueado: sin él, 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`. Una foto que ya no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con su `estado` (`ELIMINADA`, si la borró el entrenador o la revocación); una `SUBIENDO` o `DESCARTADA`, 404.
- **Borrar archivos al rechazar, y limpieza (criterios 42 y 47).** Rechazar confirma la fila (`RECHAZADA`, con motivo) y, después del `COMMIT`, `ArchivosEnDosPasos.borrarYAnotar` borra la foto y su miniatura del almacén. Si el almacén falla, la respuesta no cambia: la fila queda con `archivos_borrados_en` nulo y la tarea `limpieza-multimedia` la reintenta, como a las `ELIMINADA`. La limpieza nunca toca los archivos de una `PENDIENTE`, por vieja que sea. Los márgenes de `SUBIENDO` y `DESCARTADA` no cambian.
- **Consentimiento (criterio 43; DR-6).** Revocar el consentimiento elimina en la misma transacción las `VISIBLE` y las `PENDIENTE` del alumno (`multimediaEliminada` cuenta las dos) y descarta las `SUBIENDO`; los archivos se borran después de confirmar. Registrar el consentimiento toma el alumno con `FOR UPDATE`, igual que aprobar: si gana la revocación, aprobar responde 409, y si gana la aprobación, la revocación la elimina. Nunca queda una foto visible sin autorización.
- **Permisos (`packages/contratos/src/permisos.ts`).** `SUBIR_MULTIMEDIA` del entrenador pasa de `SUS_ALUMNOS` a `CON_APROBACION`. `VER_MULTIMEDIA` suma `SECRETARIA: 'TODO'` y el entrenador pasa a `APROBADAS_Y_SUYAS`. `SUS_ALUMNOS` y `LOS_QUE_SUBE` salen de `ALCANCES`. La secretaria recibe 403 al subir y al borrar. La matriz sigue con 29 filas: la 041b no añade ninguna (`APROBAR_PROPUESTAS` es de la 041a).
- **Bandeja y lista (criterio 46).** La bandeja suma `FOTO` (mes, ancho y alto; la imagen se pide a la ruta de siempre) y lee las pendientes por el índice parcial `multimedia_por_aprobar_idx` (DT-15). La bandeja y la lista de fotos traen el nombre de quien subió, no su id (DT-17): la web agrupa las fotos y decide «Borrar» por nombre, y la API decide siempre por id. `GET /api/multimedia/alumnos/{id}` suma `estado` y `motivoRechazo` en cada foto, solo para el personal y el entrenador. La galería del alumno no cambia: solo `VISIBLE`, sin estado.
- **Web.** `frontend/src/modulos/aprobaciones/` suma `GrupoDeFotos`, `VisorDeFotoPendiente` y `agrupar.ts` (las fotos seguidas del mismo alumno y entrenador van en una tarjeta, con «Aprobar las {n}»). `frontend/src/modulos/multimedia/permisos.ts` decide qué se muestra (`veFotosDelAlumno`, `subeFotos`, `subeConAprobacion` y `puedeBorrarFoto`), y `EstadoDePropuesta` pinta «Pendiente» o «Rechazada: …» en la galería.
- **Lo que todavía no trae.** Los videos (014b). La deuda de la 041b está en `specs/backlog.md`: F-2 a F-4 (`rondas.md`).
```

### 2.2 Reemplazos de frases de la 012, la 013 y la 014 que la 041 vuelve falsas

Cada cita es el texto actual de `main`; el número de línea puede cambiar si otra conversación edita antes. «(041a)» marca lo que cambia la 041a y que su apartado no recogía.

- Línea 613 (041a): «(celda `SUS_ALUMNOS` para el entrenador y `TODO` para administrador y secretaria)» → «(celda `DATOS_LIMITADOS` para el entrenador y `TODO` para administrador y secretaria, desde la 041a)».
- Línea 646 (041b): «`multimedia` tiene llaves compuestas a `alumnos` y a `usuarios` (`subido_por` y `eliminada_por`)» → «`multimedia` tiene llaves compuestas a `alumnos` y a `usuarios` (`subido_por`, `eliminada_por` y, desde la 041b, `resuelta_por`)». Y «El trigger `multimedia_estados` (`BEFORE INSERT OR UPDATE`) solo admite los cambios de estado de la subida, el borrado y el descarte, y rechaza un `UPDATE` que no cambia nada.» → «El trigger `multimedia_estados` (`BEFORE INSERT OR UPDATE`) solo admite los cambios de estado de la subida (a `PENDIENTE`, `VISIBLE` o `DESCARTADA`), la aprobación y el rechazo (`PENDIENTE` → `VISIBLE` o `RECHAZADA`), el borrado (`ELIMINADA`) y la anotación de los archivos borrados (desde la 041b); rechaza un `UPDATE` que no cambia nada, y también una resolución dos veces o una `VISIBLE` sin quién y cuándo.».
- Línea 647 (041b): «el entrenador (celda `SUS_ALUMNOS` para subir y borrar, `LOS_QUE_SUBE` para ver)» → «el entrenador (celda `CON_APROBACION` para subir y borrar, `APROBADAS_Y_SUYAS` para ver, desde la 041b; la secretaria, la celda `TODO` de `VER_MULTIMEDIA`, solo para las lecturas)».
- Línea 648 (041b): la frase que empieza «Solo se ven las filas `VISIBLE`.» y termina «Borra el administrador cualquiera, y el entrenador, las que ve.» → «La regla es la de `puedeVer`: el administrador y la secretaria ven las `VISIBLE` y las `PENDIENTE`; el entrenador, con el alumno visible, las `VISIBLE` de cualquier autor y sus `PENDIENTE`; el alumno, solo las `VISIBLE` de su alumno, de cualquier autor, con el nombre de quien las subió. La secretaria recibe 403 al subir y al borrar, y el Superadmin 401 en `/api/multimedia`. Borra el administrador las `VISIBLE` y las `PENDIENTE` de cualquiera, y el entrenador, las suyas mientras el alumno sea visible (desde la 041b).»
- Línea 649 (041b): «y otra transacción la pasa a `VISIBLE`» → «y otra transacción la pasa a `VISIBLE` (la del administrador) o a `PENDIENTE` (la del entrenador, desde la 041b)»; y «El límite es de 20 archivos `SUBIENDO` o `VISIBLE` por alumno y mes» → «El límite es de 20 archivos `SUBIENDO`, `PENDIENTE` o `VISIBLE` por alumno y mes (desde la 041b; las `RECHAZADA`, no)».
- Línea 650 (041b): «pasa las fotos `VISIBLE` a `ELIMINADA`» → «pasa las fotos `VISIBLE` y `PENDIENTE` a `ELIMINADA`»; y «borra los archivos pendientes» → «borra los archivos pendientes de las `ELIMINADA` y de las `RECHAZADA` (desde la 041b; nunca los de una `PENDIENTE`)».
- Línea 653 (041b): «`SeccionFotos` es la sección «Fotos» de la ficha del entrenador y, en la ficha de recepción, la del administrador.» → «`SeccionFotos` es la sección «Fotos» de la ficha de cualquier alumno visible del entrenador y, en la ficha de recepción, la del administrador y la de la secretaria (solo para mirar, desde la 041b).»
- Línea 680 (041a): «(`VER_FICHA_ALUMNO` con alcance `SUS_ALUMNOS`, en» → «(`VER_FICHA_ALUMNO` con alcance `DATOS_LIMITADOS`, desde la 041a; antes `SUS_ALUMNOS`, en».
- Línea 794 (041b): «el alcance de cada celda (`SUS_ALUMNOS`, `PROPIO`…)» → «el alcance de cada celda (`SUS_CLASES`, `PROPIO`…)».
- Línea 1324 (041a): «Toda lectura «de sus alumnos» de las historias siguientes (013 y 014) pasa por `leerAlumnoDelEntrenador` o `leerAlumnosDelEntrenador`» → añadir al final de la viñeta: «. Desde la 041, la ficha, las evaluaciones, los comentarios y las fotos leen `leerAlumnoVisible` (`alumnos/alumno-visible.ts`); «sus alumnos» queda para el horario, la asistencia y las clases de la ficha».
- Línea 1334 (041a): «Hoy son cinco:» → «Hoy son seis escrituras:», y después de «(criterio 7 de la 014).» añadir «Desde la 041a suma `POST /api/mis-alumnos/{id}/comentarios`; `POST /api/mis-alumnos/buscar` está en la lista, pero no escribe. La 041b no cambia las rutas.».
- Línea 1335 (041b): «que su fila está `VISIBLE` y que la sesión la puede ver» → «que su fila está `VISIBLE` (o `PENDIENTE`, para quien la subió y el personal) y que la sesión la puede ver».

### 2.3 Frase de la 041a que la 041b vuelve falsa

En el texto de la 041a de este archivo (apartado 2, última viñeta, y apartado 3, README), «Lo que todavía no trae» dice que las fotos con aprobación son de la 041b. Al unir la 041b, esa viñeta pasa a ser solo la deuda: «**Deuda.** La deuda de la 041a está en `specs/backlog.md`: F-2 (la regla del reenvío, criterios 13 y 27) y F-3 (acentos ajenos al español en el buscador).».

## 3. `README.md`

### 3.1 Entrada de la 041b

Va después de la entrada de la 041a y antes de «Cómo levantarlo en Windows»:

```
**041b · Entrenador: fotos con aprobación** está implementada y en revisión; pasa a ✅ al unir su PR. Ronda del ataque adversarial: una, sin críticas, altas ni medias (cuatro bajas, deuda en `specs/backlog.md`). Trae:

- **Lo que sube el entrenador queda pendiente:** cualquier alumno visible, con el límite de 20 fotos por alumno y mes (las pendientes cuentan). La familia no la ve hasta que recepción la aprueba.
- **La secretaria:** ve las fotos de todos los alumnos, sin subirlas ni borrarlas, y aprueba o rechaza cada una en **Aprobaciones** (filtro **Fotos**), una por una o con **Aprobar las N** de un mismo alumno.
- **Rechazar borra la foto:** el motivo (de 3 a 200 caracteres, también en la base) queda; el archivo se borra del almacén después de confirmar, y una tarea reintenta lo que falle.
- **Quién ve qué:** el entrenador, las aprobadas de cualquier alumno visible y las suyas pendientes (y sus rechazadas del mes); el alumno, solo las aprobadas de su alumno.
- **Retirar la autorización** borra también las pendientes. Aprobar una foto sin autorización vigente da 409.
- **Dos migraciones:** `20261224000030_estados_de_foto` y `20261224000031_fotos_con_aprobacion`, en ese orden. Hace falta `npm ci` y `npm run db:preparar`. Sin variables nuevas.
- **Lo que todavía no trae:** los videos (014b). La deuda de la 041b está en `specs/backlog.md`: F-2, «Mis propuestas» corta en 100 sin avisar; F-3 y F-4, los homónimos entre entrenadores.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 041b» en la guía local.
```

### 3.2 Reemplazos de la 014a (líneas 407, 408, 409 y 412)

- Línea 407: «el entrenador sube fotos de sus alumnos» → «el entrenador sube fotos de cualquier alumno visible (desde la 041b, quedan pendientes hasta que recepción las apruebe)».
- Línea 408: «al retirarla se borran todas sus fotos, después de un aviso» → «al retirarla se borran todas sus fotos, también las pendientes, después de un aviso».
- Línea 409: «el administrador ve todas; el entrenador, las que subió él mientras el alumno siga en una de sus clases; el alumno, todas las de su alumno, con el nombre de quien las subió. La secretaria no las ve. Borra el administrador cualquiera, y el entrenador, las que ve.» → «el administrador ve todas; el entrenador, las aprobadas de cualquiera y las suyas pendientes, y borra las suyas; el alumno, solo las aprobadas de su alumno, con el nombre de quien las subió; la secretaria ve todas, sin subir ni borrar (desde la 041b). Borra el administrador cualquiera, y el entrenador, las suyas.»
- Línea 412: «**Web:** **Fotos** en la ficha del entrenador y en la del administrador,» → «**Web:** **Fotos** en la ficha del entrenador (de cualquier alumno visible), del administrador y de la secretaria (solo para mirar, desde la 041b),».

### 3.3 Frase de la 041a que la 041b vuelve falsa

En la entrada de la 041a de este archivo (apartado 3, viñeta «Lo que todavía no trae»): «las fotos con aprobación (041b)» → al unir la 041b, la viñeta queda solo con la deuda de la 041a: «**Deuda:** la regla del reenvío de una evaluación (criterios 13 y 27) y los acentos ajenos al español en el buscador.».

## 4. `CLAUDE.md` y `docs/requerimientos.md` (041b)

- `CLAUDE.md`, líneas 123 y 124 («la multimedia solo la ven el alumno, el administrador y el entrenador que la subió»): → «las fotos las ven el alumno (solo las aprobadas), la secretaria, el administrador y el entrenador (las aprobadas de cualquiera y las suyas pendientes; lo pendiente no lo ve la familia)». La frase «el entrenador solo ve a sus alumnos», de la línea 122, es de la 041a.
- `docs/requerimientos.md`, línea 299 (RN-19: «Solo los ve la cuenta del alumno, además del administrador y el entrenador que los subió.»): → «Los ven la cuenta del alumno, la secretaria y el administrador; el entrenador, las aprobadas de cualquiera y las suyas pendientes (D-43, punto 16).».
- `docs/requerimientos.md`, línea 1175 (Q11: «Solo la cuenta del alumno. RN-19 y HU-22»): → «Solo la cuenta del alumno, la secretaria y el administrador; el entrenador, las aprobadas de cualquiera y las suyas pendientes (D-43, punto 16). RN-19 y HU-22». Es una respuesta del cliente: el cambio viene de la D-43, que aprobó Bryan, y hay que confirmarlo con él.
- `docs/requerimientos.md`, línea 635 (HU-22: «Como entrenador, quiero subir fotos y videos de cada uno de mis alumnos cada mes»): → «de cualquier alumno de la academia cada mes, que quedan pendientes hasta que recepción las apruebe (D-43, punto 16)».
- `docs/requerimientos.md`, sección 2.1, filas de las fotos (líneas 92 y 108; la tabla del PDF perdió el formato, así que manda el PDF): en «Subir fotos y videos» el entrenador sigue con ✅, pero de cualquier alumno y con aprobación; en «Ver fotos y videos del alumno», la secretaria pasa a ✅ (solo ver) y el entrenador, a «las aprobadas de cualquiera y las suyas pendientes».
