# 041a · Ficha limitada y aprobaciones: textos de cierre

Este archivo tiene los textos de los archivos compartidos que la conversación de la 041 no edita: `specs/backlog.md`, `docs/arquitectura.md`, `README.md`, y las frases de `CLAUDE.md` y de `docs/requerimientos.md` que la D-43 cambia. Bryan se los pasa a la conversación que los mantiene. Los números de línea son los de esta entrega (23/12/2026); si otra conversación cambia esos archivos antes, se busca el texto citado.

El criterio 35 (documentación) y la tarea T17 quedan abiertos hasta que estos textos entren en `main`.

Dónde va cada texto:

1. `specs/backlog.md`: la fila de la tabla (reemplaza la de la 041a) y la nota en «### Notas», después de la nota de la 038 y antes de «Antes del lanzamiento».
2. `docs/arquitectura.md`: la sección nueva, después de «Lo que construye la historia 042» y antes de «Estructura de carpetas»; y los reemplazos de las frases de la 013 que hoy son falsas (líneas 616 y 620 a 630).
3. `README.md`: la entrada nueva, después del párrafo de la 042 y antes de «Cómo levantarlo en Windows»; y los reemplazos de las líneas 385, 386, 397, 399 y 610.
4. Decisiones técnicas (DT-11 a DT-14): para el apartado «Decisiones» de `spec.md`.
5. Lo que queda fuera de esta conversación: `CLAUDE.md` y `docs/requerimientos.md` (al final).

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
- **Una migración:** `20261223161512_propuestas_del_entrenador`, con las tablas `propuestas_evaluacion` y `comentarios_alumno`; `evaluaciones` guarda solo lo confirmado. Hace falta `npm ci` (el esquema de Prisma cambió) y `npm run db:preparar`. Sin variables ni paquetes nuevos.
- **Lo que todavía no trae:** las fotos con aprobación (041b). La deuda de la 041a está en `specs/backlog.md`: la regla del reenvío de una evaluación (criterios 13 y 27) y los acentos ajenos al español en el buscador.
- **Cómo probarlo en tu PC:** sigue «Después de traer la historia 041a» en la guía local.
```

Reemplazos de frases que hoy son falsas (`README.md`). Las líneas 399 y 610 son las pedidas; las demás también quedan viejas con la 041a:

- Línea 399: «en **Cambios de nivel** (`/panel/cambios-de-nivel`)» → «en **Aprobaciones** (`/panel/aprobaciones`; la dirección anterior redirige)».
- Línea 610: «la bandeja de **Cambios de nivel** dice» → «la bandeja de **Aprobaciones** dice».
- Línea 397: «y solo a sus alumnos.» → «y solo a sus alumnos (desde la 041a, a cualquier alumno de la academia, con lo que envía pendiente hasta que recepción lo apruebe).».
- Línea 385 y 386, la viñeta «Solo sus alumnos» del entrenador. La línea 386 completa pasa a ser: «- **Solo sus clases:** `GET /api/mi-horario` y `GET /api/mis-alumnos/{id}/asistencias` no reciben ningún id del entrenador; él sale de la sesión. Un alumno que no es de sus clases responde 404 en la asistencia, igual que uno que no existe. Desde la 041a, `GET /api/mis-alumnos/{id}` (la ficha limitada) responde para cualquier alumno visible, con las clases solo si son suyas.». La línea 385 no cambia.

## 4. Decisiones técnicas (para el apartado «Decisiones» de `spec.md`)

Numeración propuesta (DT-11 a DT-14); la numera el orquestador.

- **DT-11. El buscador cuenta todas las palabras.** `coincidePorNombre` exige que estén todas las palabras del texto, en vez de cualquiera; las palabras de más no se ignoran, para que «a e ana» no liste a casi todos los alumnos.
- **DT-12. «Mis propuestas»: los 30 días aplican solo a lo rechazado.** Lo pendiente sale siempre; lo rechazado, solo si se resolvió en los últimos 30 días (`DIAS_DE_RECHAZADAS`), como mucho 100 (`TOPE_DE_MIS_PROPUESTAS`).
- **DT-13. Una evaluación antigua sin propuesta se lee `CONFIRMADA`.** Una evaluación de antes de la 041a, sin ninguna versión, es la confirmada del mes para el entrenador (`progreso.service.ts`).
- **DT-14. El lint usa un tope de 6 GB.** `package.json` pasa `--max-old-space-size=6144` a Node en el script `lint`, con `cross-env` (dependencia de desarrollo nueva: el criterio 96 de la 001 exige que el comando siga siendo `eslint . --max-warnings 0`), porque `main` ya usaba 3,9 de los 4 GB que da Node por defecto y la 041a lo cruza. Las reglas del lint no cambian. En la rama no hay `cross-env`: si se quiere usarlo, es un cambio de código aparte.

## 5. Fuera de esta conversación (no se editan aquí)

- **`CLAUDE.md`**, línea 122 («el entrenador solo ve a sus alumnos», en «Permisos y datos sensibles»): «el entrenador ve de cualquier alumno de la academia solo lo que necesita para cuidarlo; lo que escribe queda pendiente hasta que recepción lo confirme». Línea 148 («un entrenador que pide la ficha de un alumno que no es suyo», en «Aislamiento entre alumnos»): «un entrenador que pide la ficha de un alumno de otra academia, un cliente o un inactivo, o la asistencia de un alumno que no es de sus clases».
- **`docs/requerimientos.md`**: RN-18 (línea 298, «El entrenador solo ve y edita el rendimiento de sus propios alumnos»), RN-21 (línea 302) y la fila del entrenador de la sección 2.1 (línea 73 y siguientes), según la D-43 (punto 16). RN-19 (línea 299) y la pregunta Q11 (línea 1175) sobre quién ve las fotos cambian con la 041b.
- **`docs/decisiones.md`**: la D-43 ya existe (línea 664). No encontré P-1 a P-4 en su texto; si deben quedar ahí, lo decide el orquestador.
- **Specs 012, 013 y 014**: el apartado «Impacto» de la 041 las cita; sus textos no se tocan aquí.
