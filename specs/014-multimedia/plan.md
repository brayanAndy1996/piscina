# 014 · Plan técnico

Entrega **014a** (fotos, consentimiento y galería), de ruta crítica, sobre la 013 en `main`. Una migración (tabla
`multimedia` y cambio de `consentimientos`), un módulo nuevo (`multimedia`), diez rutas (tres escrituras y siete
lecturas), una tarea programada, las pantallas del entrenador, del alumno y de recepción, y tres cambios a pruebas
protegidas (A1 a A3 de `spec.md`). Esta carpeta cubre solo la 014a; los videos quedan para la 014b, con su propia carpeta y
junto con el hosting (DR-1).

**Estado:** implementada (014a), con dos rondas adversariales y la revisión hechas; pendiente de unir a `main`. Bryan aprobó el 30/11/2026 la propuesta de P1 a P9 (DR-1 a DR-9 de
`spec.md`), los cambios a pruebas protegidas A1 a A3 y la partición; el orquestador aceptó DT-1 a DT-19 tal como están aquí
y el riesgo aceptado de los archivos sin fila. DT-20 a DT-26 se decidieron durante la implementación, DT-27 con el criterio 33 de la ronda 1, y DT-28 durante la revisión.

## Módulos afectados

- `backend/prisma/schema.prisma` y `backend/prisma/migrations/<marca>_multimedia/migration.sql` (criterios 1 y 2).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: los privilegios de `multimedia`.
- `backend/src/modulos/multimedia/` (nuevo; DT-1):
  - `dominio/` (puro): `visibilidad.ts` (quién ve y quién borra, a partir de la celda, el autor y «suyo»), `limite.ts`;
  - `lectura.ts` (sin Nest): `leerMultimediaDelAlumno(tx, alumnoId, filtro)`, `leerArchivoVisible(tx, id, filtro)`,
    `leerConsentimientoVigente(tx, alumnoId)`, `contarDelMes(tx, alumnoId, mes)`;
  - `subida.service.ts` (criterios 9 a 16), `borrado.service.ts` (21 y 22), `consentimiento.service.ts` (23 y 24),
    `lectura.service.ts` (17 a 19), `limpieza.service.ts` y `limpieza.tarea.ts` (25);
  - `archivos-en-dos-pasos.ts` (DT-18): reservar, guardar, confirmar, relectura incierta y borrado sin fallar;
  - controladores: `multimedia.controller.ts` (`@Controller('multimedia')`: `POST alumnos/:id`, `GET alumnos/:id`,
    `GET :id/archivo`, `GET :id/miniatura`, `DELETE :id`), `mi-multimedia.controller.ts` (`@Controller('mi-panel')`:
    `GET multimedia`, `GET multimedia/:id/archivo`, `GET multimedia/:id/miniatura`) y
    `consentimiento-imagen.controller.ts` (`@Controller('alumnos')`: `GET` y `POST :id/consentimiento-imagen`);
  - `errores.ts` (`SIN_CONSENTIMIENTO_DE_IMAGEN`, `LIMITE_DE_MULTIMEDIA`, `SUBIDA_EN_CURSO`; `CLAVE_YA_USADA` y
    `ALUMNO_INACTIVO` con los mismos códigos de 009);
  - `multimedia.module.ts` y `tareas-multimedia.module.ts` (solo con `TAREAS_PROGRAMADAS=activas`), en `app.module.ts`.
- `backend/src/modulos/autenticacion/alcance.ts`: `celdaDelPermiso(sesion, permiso)` junto a `exigirCeldaDelPermiso`
  (DT-4).
- `backend/src/comun/http/cuerpo-imagen.ts`: `esSubidaDeMultimedia` (`POST /multimedia/alumnos/{id}`), sumada a
  `esSubidaDeImagen`, con la comprobación previa de `SUBIR_MULTIMEDIA` (como la de la 008b con
  `REGISTRAR_INSCRIPCION_Y_COBRO`).
- `backend/src/comun/http/recodificar-imagen.ts`: `reducirJpeg(jpeg, ladoMaximo)` para la miniatura (DT-13), sin cambiar
  `recodificarImagen`.
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/multimedia'` en `PREFIJOS_SIN_HEAD`.
- `backend/src/modulos/alumnos/`: se reutilizan `leerAlumnoDelEntrenador` (012), `leerAlumnoDeLaSesion` (011) y
  `alumnoNoEncontrado` (008), sin cambios.
- `packages/contratos/src/multimedia.ts` (nuevo) y su exportación en `index.ts` (criterio 27).
- `frontend/src/modulos/multimedia/` (nuevo): `SeccionFotos.tsx` (entrenador y administrador), `MisFotos.tsx`,
  `VisorDeFoto.tsx`, `SubirFotos.tsx` (con `reducirEnNavegador.ts`, DT-11), `SeccionUsoDeImagen.tsx`, `api.ts`, `hooks.ts`
  y sus pruebas.
- `frontend/src/modulos/panel-entrenador/PaginaFichaDelEntrenador.tsx`, `frontend/src/modulos/panel-alumno/PanelDelAlumno.tsx`
  y `frontend/src/modulos/alumnos/PaginaCarnetAlumno.tsx`.
- `e2e/pruebas/multimedia.spec.ts` y `e2e/utilidades/sembrar-multimedia.ts` (criterio 31).
- Pruebas protegidas que cambian (A1 a A3): `backend/test/integracion/panel-entrenador/inventario-de-escrituras.test.ts`,
  `backend/test/integracion/inscripciones/tablas.test.ts`, `backend/src/infraestructura/prisma/privilegios-app.test.ts`,
  `scripts/test/rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts` y
  `scripts/test/integracion/migraciones.test.mjs`.
- `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md` y `specs/backlog.md` (criterio 32, documentador).

## Diseño

### Tabla y migración (criterios 1 y 2)

```sql
CREATE TYPE tipo_multimedia AS ENUM ('FOTO');                       -- la 014b: ALTER TYPE … ADD VALUE 'VIDEO' (DT-19)
CREATE TYPE estado_multimedia AS ENUM ('SUBIENDO', 'VISIBLE', 'ELIMINADA', 'DESCARTADA');

CREATE TABLE multimedia (
  id uuid PRIMARY KEY,                                              -- lo genera la API (randomUUID), sin valor por defecto
  academia_id uuid NOT NULL, alumno_id uuid NOT NULL, subido_por uuid NOT NULL,
  tipo tipo_multimedia NOT NULL, anio smallint NOT NULL, mes smallint NOT NULL,
  estado estado_multimedia NOT NULL DEFAULT 'SUBIENDO',
  archivo_clave text NOT NULL, miniatura_clave text NOT NULL, ancho smallint NOT NULL, alto smallint NOT NULL,
  clave_idempotencia uuid NOT NULL,
  creado_en timestamptz(3) NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  eliminada_en timestamptz(3), eliminada_por uuid, archivos_borrados_en timestamptz(3),
  CONSTRAINT multimedia_claves_de_su_alumno CHECK (
    archivo_clave LIKE 'academias/' || academia_id || '/alumnos/' || alumno_id || '/multimedia/%'
    AND miniatura_clave LIKE 'academias/' || academia_id || '/alumnos/' || alumno_id || '/multimedia/%')
  -- más: mes, anio, ancho, alto, eliminada_* ⇔ ELIMINADA, archivos_borrados_en solo en ELIMINADA o DESCARTADA
);
CREATE UNIQUE INDEX multimedia_clave_idempotencia_key
  ON multimedia (academia_id, subido_por, clave_idempotencia) WHERE estado <> 'DESCARTADA';
CREATE INDEX multimedia_academia_id_alumno_id_idx ON multimedia (academia_id, alumno_id, anio, mes) WHERE estado IN ('SUBIENDO', 'VISIBLE');
CREATE INDEX multimedia_pendientes_idx ON multimedia (academia_id, creado_en)
  WHERE estado = 'SUBIENDO' OR (estado IN ('ELIMINADA', 'DESCARTADA') AND archivos_borrados_en IS NULL);
```

`UNIQUE (academia_id, id)`, únicos de las dos claves, llaves compuestas a `alumnos` y a `usuarios` (`subido_por`,
`eliminada_por`), índice de `subido_por`. Políticas `multimedia_leer`, `_crear` y `_modificar` con
`academia_id = public.app_academia_actual()`, sin `DELETE` (las tablas del negocio no tienen política `DELETE`; aquí no
hace falta: el borrado es un cambio de estado y el archivo se borra del almacén, DT-7). El trigger `multimedia_estados`
sigue a `solicitudes_cambio_nivel_se_resuelve_una_vez` (013), pero también en `INSERT` (F-1 de la 013): compara cada
columna con `IS DISTINCT FROM` y responde 23514 con el nombre de la restricción.

`consentimientos`: `ALTER COLUMN solicitud_id DROP NOT NULL`, `ADD COLUMN registrado_por uuid`, su llave compuesta a
`usuarios`, los dos `CHECK` del criterio 2 (`NOT VALID` no hace falta: todas las filas actuales tienen solicitud) y el
índice para el vigente. `GRANT INSERT` sobre la tabla ya cubre la columna nueva.

### Subida (criterios 9 a 16; DT-7, DT-8)

`POST /api/multimedia/alumnos/:id` (`SubidaService.subir`):

0. Antes de Nest, el lector binario: sesión y `SUBIR_MULTIMEDIA` (si no, pasa sin leer y con `Connection: close`), tipo,
   codificación y tamaño. Después, el guard.
1. En el controlador: `celdaDelPermiso(sesion, 'SUBIR_MULTIMEDIA')` (`TODO` o `SUS_ALUMNOS`; otra, 403) y la cabecera
   `X-Clave-Idempotencia` (400). Nada de esto toca la base.
2. **Comprobación previa** (transacción corta, sin bloqueos ni escrituras): actor vigente, alumno (404), clave repetida
   (200 con la existente, o 409), inactivo, consentimiento y límite. Así un alumno ajeno no gasta CPU de `sharp`.
3. **Imagen**, fuera de toda transacción: `recodificarImagen(cuerpo, tipo, 1600)` y `reducirJpeg(foto, 400)` (400
   `IMAGEN_NO_VALIDA`). Se generan `id`, el UUID de las claves y las dos claves (DT-6).
4. **Reserva** (transacción 1): `bloquearActorVigente` → `alumnos` `FOR UPDATE` → «ahora» y M → alumno del entrenador
   (`leerAlumnoDelEntrenador`) o del administrador (no `CLIENTE`; `INACTIVO`, 409) → clave repetida → consentimiento
   vigente → límite (`contarDelMes`, con la fila del alumno bloqueada, así dos subidas se ordenan) → `INSERT` `SUBIENDO`
   con `anio`/`mes` de M. Un 23505 del único de idempotencia (no debería pasar con el bloqueo) se traduce, después del
   `ROLLBACK`, por el nombre del índice (regla de 004).
5. **Archivos:** `almacen.guardar` de la foto y de la miniatura. Si falla: `DESCARTADA` en una transacción corta (si eso
   también falla, la tarea la descarta), borrado sin fallar de lo que se haya guardado, y 500.
6. **Confirmación** (transacción 2): `bloquearActorVigente` → `alumnos` `FOR UPDATE` → «ahora» y M → «suyo» o alumno de
   la academia → consentimiento → `UPDATE multimedia SET estado = 'VISIBLE' … WHERE id = … AND estado = 'SUBIENDO'`. Si no
   actualiza (la revocación la descartó) o una comprobación falla: `DESCARTADA` en la misma transacción, y después del
   `COMMIT` se borran los dos archivos; responde el 401, 404 o 409 que corresponde.
7. Error que no decidió la transacción 2: relectura con `FOR SHARE` y `esperaMaximaDeBloqueoMs` (criterio 61 de 005):
   `VISIBLE`, 201; `SUBIENDO`, `DESCARTADA` y borrado; si la relectura falla, 500 sin borrar nada (lo resuelve la tarea).

Orden de bloqueos (DT-8): `usuarios` (actor) → `alumnos` → `multimedia`. El cambio de horario (010c), el cierre de mes,
la evaluación (013), el borrado y la revocación también empiezan por el alumno, así que no hay ciclos. La tarea de limpieza
no bloquea `alumnos` y toma `multimedia` con `SKIP LOCKED`.

### Borrado y revocación (criterios 21 y 24)

`BorradoService.borrar`, en un `conAcademia`: `bloquearActorVigente` → la fila de `multimedia` sin bloqueo (para saber su
alumno; 404 si no es UUID, no existe o no está `VISIBLE`) → `alumnos` `FOR UPDATE` → `multimedia` `FOR UPDATE` → «ahora»
→ `puedeBorrar` (dominio: `TODO`, o `SUS_ALUMNOS` con autor igual al actor y `leerAlumnoDelEntrenador` en M) → `UPDATE`
a `ELIMINADA` → auditoría. Después del `COMMIT`: `almacen.borrar` de las dos claves y, si las dos resolvieron, `UPDATE …
SET archivos_borrados_en` en una transacción corta.

`ConsentimientoService.registrar`: `bloquearActorVigente` → `alumnos` `FOR UPDATE` → «ahora» → vigente → `INSERT` en
`consentimientos` con `aceptado_en = max(ahora, vigente.aceptado_en + 1 ms)` (DT-12) → si es revocación, `UPDATE` de las
`VISIBLE` a `ELIMINADA` y de las `SUBIENDO` a `DESCARTADA` (devuelve las claves) → auditoría. Después del `COMMIT`, el
mismo borrado de archivos que el borrado, foto por foto, sin que un fallo cambie la respuesta.

### Lecturas y archivos (criterios 17 a 19; DT-5, DT-14)

- **Listas:** `conAcademia(…, { aislamiento: 'RepeatableRead' })`. Administrador: alumno no `CLIENTE` y todas sus
  `VISIBLE`. Entrenador: `leerAlumnoDelEntrenador` con M y sus `VISIBLE` (`subido_por` = sesión). Alumno:
  `leerAlumnoDeLaSesion` y todas las `VISIBLE` del alumno. Nombres del autor por `JOIN usuarios`. Cada respuesta pasa por
  su esquema estricto con `parse`.
- **Archivos:** transacción corta que decide con `leerArchivoVisible` (el mismo filtro que la lista, en la misma consulta:
  `id`, `estado = 'VISIBLE'` y la regla de la sesión) y devuelve solo la clave; fuera de ella, `almacen.leer`; respuesta
  con `@Res()` y las cabeceras del criterio 19 (como `GET /api/pagos/{id}/comprobante`). La clave no sale de la función.
- **Sin dirección adivinable:** las direcciones llevan el `id` de la fila; el almacén usa otra clave aleatoria (DT-6); toda
  lectura comprueba la sesión. Cuando llegue el hosting (D-21), el almacén real tiene que ser privado: sin acceso público
  ni direcciones firmadas hacia el navegador.

### Tarea de limpieza (criterio 25; DT-15)

`LimpiezaMultimediaTarea` sigue a `FaltasTarea` (009b): `@Cron('0 */15 * * * *')`, una vuelta al arrancar, bandera
`enCurso`, academias `ACTIVA` con `comoPlataforma`. Por academia, `conAcademia` con `pg_try_advisory_xact_lock` (clave
propia de la tarea y la academia): si otra instancia la tiene, se salta. Transacción 1: `SUBIENDO` vencidas →
`DESCARTADA` (`FOR UPDATE SKIP LOCKED`, condición repetida) y lectura de las claves pendientes de borrar (como mucho 200
por vuelta). Fuera de la transacción: `almacen.borrar` de cada clave. Transacción 2: `archivos_borrados_en` de las que se
borraron; de las `DESCARTADA`, solo las que ya pasaron el margen de DT-27 (criterio 33). «Ahora» con `RELOJ`, para probar con la hora fija.

### Procesamiento de la imagen (criterio 9; DT-13)

- **Admitido (014a):** JPEG y PNG, hasta 5 242 880 bytes, de 100 a 8 000 píxeles por lado y como mucho 40 megapíxeles
  (las constantes de `fotos.ts`). La web achica antes las más grandes (DT-11). Sin HEIC, WebP, GIF ni video.
- **Guardado:** `recodificarImagen` con 1 600 (orientación aplicada, fondo blanco para la transparencia, sRGB, JPEG calidad
  85 con mozjpeg, sin metadatos) y `reducirJpeg` sobre ese JPEG a 400 para la miniatura. `ancho` y `alto` son los de la foto
  guardada (`metadata()` del resultado). `sharp.cache(false)` ya está.
- **Claves:** `academias/{academiaId}/alumnos/{alumnoId}/multimedia/foto-{uuid}.jpg` y `.../miniatura-{uuid}.jpg`, con el
  mismo UUID aleatorio, distinto del `id` (DT-6). Cumplen el patrón de `AlmacenArchivosDisco` y no usan nombres reservados de
  Windows.
- **014b (videos, DR-1):** necesita `guardarFlujo`, `leerRango` y `tamano` en `AlmacenArchivos` y en `AlmacenArchivosDisco`,
  un lector que escriba el cuerpo a un archivo temporal y no a memoria, respuestas `206` con `Range`, y la recodificación
  para quitar la ubicación (ffmpeg, a aprobar entonces). Se especifica con el hosting (D-21). Nada de eso entra en la 014a.

### Efectos después del commit

- Borrar archivos (borrado, revocación, descarte de la confirmación): siempre después del `COMMIT`, sin cambiar la
  respuesta si fallan; la tarea los reintenta (`archivos_borrados_en` nulo).
- Guardar archivos: entre la reserva y la confirmación, nunca dentro de una transacción.
- No hay correos ni otros avisos.

### Web (criterios 28 a 30; DT-11)

`SeccionFotos` recibe la lista y, según la celda de la sesión (de `MATRIZ_PERMISOS`, solo para mostrar), ofrece subir y
borrar. Las miniaturas son `<img src="/api/multimedia/{id}/miniatura">` (la cookie viaja sola, mismo origen); el visor
carga `/archivo`. `SubirFotos` usa `<input type="file" accept="image/jpeg,image/png" multiple>` (con `capture` en el
celular), achica en un `canvas` lo que pase de 5 MB o de 4 000 píxeles y sube los archivos de a uno, cada uno con su clave
guardada en el estado hasta recibir 201 o 200. Las claves de TanStack Query llevan la academia, el usuario y el alumno;
subir, borrar y registrar el consentimiento invalidan la lista y el consentimiento.

## Decisiones

Cada DT la acepta el orquestador (decisiones técnicas menores, D-31).

| # | Decisión | Alternativa descartada | Motivo |
| --- | --- | --- | --- |
| DT-1 | Módulo nuevo `multimedia`, con sus controladores en `multimedia`, `mi-panel` y `alumnos`. Importa de `alumnos`, `autenticacion`, `auditoria` y `comun` (y `VERSION_CONSENTIMIENTOS` de los contratos); solo lo importa `app.module.ts`. | Repartir las rutas entre `panel-entrenador`, `panel-alumno` y `alumnos`. | Una sola superficie para atacar y revisar, como DT-1 de 013. |
| DT-2 | Una sola familia de rutas `/api/multimedia/…` para el administrador y el entrenador, donde la celda del rol decide el alcance; el alumno usa `/api/mi-panel/multimedia/…`. | Rutas por audiencia (`/api/mis-alumnos/{id}/multimedia` y `/api/alumnos/{id}/multimedia`), como la 013. | `SUBIR_MULTIMEDIA` tiene celda para el entrenador, así que el guard dejaría pasar al entrenador también por las rutas del administrador: el inventario de A1 tendría cuatro entradas, dos de ellas rechazadas solo por la celda. Con una familia son dos, y las dos son de verdad suyas. |
| DT-3 | Permisos reutilizados: `SUBIR_MULTIMEDIA` (subir y borrar), `VER_MULTIMEDIA` (listas y archivos) y `REGISTRAR_INSCRIPCION_Y_COBRO` (consentimiento, administrador y secretaria). | Un permiso nuevo `REGISTRAR_CONSENTIMIENTOS`. | La matriz ya tiene las dos filas de multimedia; el consentimiento se recoge en la inscripción, que es de recepción. Un permiso nuevo cambia la prueba protegida de la matriz (criterio 26 de 002). |
| DT-4 | `celdaDelPermiso(sesion, permiso)` devuelve la celda del rol (o `undefined`); cada manejador de `/api/multimedia` acepta solo sus dos celdas y responde 403 con cualquier otra. `exigirCeldaDelPermiso` se usa en `/api/mi-panel/multimedia` (`PROPIO`) y en el consentimiento (`TODO`). | Dos manejadores por ruta. | Nest no enruta por rol; la decisión queda en una función pura con pruebas, en la primera línea del manejador. |
| DT-5 | La API sirve los bytes en rutas propias, con sesión en cada petición y `no-store`. | `data:` en el JSON (como la foto de la ficha, 012) o direcciones firmadas del almacén. | 20 fotos en `data:` son varios MB por lectura; una dirección firmada se puede copiar y compartir, y depende del hosting. |
| DT-6 | La clave del almacén lleva un UUID aleatorio propio, distinto del `id` público. | Usar el `id` en la clave. | Si el almacén real (D-21) quedara expuesto por error, conocer el `id` no bastaría para armar la dirección del archivo. |
| DT-7 | Subida en dos pasos: fila `SUBIENDO` → archivos → `VISIBLE`; el borrado es un cambio de estado más el borrado del archivo, y la tarea reintenta. | El patrón de la foto del alumno (archivo antes y una sola transacción) con borrado físico de la fila (`DELETE` con política). | Con la fila reservada, todo archivo tiene quién lo nombre y la tarea lo puede limpiar; sin ella, un archivo huérfano no lo encuentra nadie sin listar el almacén. Sin `DELETE`, la tabla sigue la regla de las tablas del negocio y queda la evidencia de quién borró. |
| DT-8 | Orden de bloqueos `usuarios` → `alumnos` `FOR UPDATE` → `multimedia`; «ahora» después de bloquear. | Un bloqueo consultivo por alumno, o bloquear solo las filas de `multimedia`. | La fila del alumno ordena el límite, el consentimiento, la revocación y el cambio de horario con la misma regla que ya usan 010c y 013. |
| DT-9 | El único de idempotencia excluye solo las `DESCARTADA`: una clave de una foto borrada sigue reservada. | Un único sin condición, o que también libere las `ELIMINADA`. | Un reintento tardío de una subida que alguien ya borró no debe volver a subirla; una subida que no terminó sí se puede reintentar con la misma clave. |
| DT-10 | El mes de la foto se fija en la reserva; la confirmación comprueba «suyo» con el M de ese momento. | Volver a calcular el mes en la confirmación. | La fila ya tiene sus claves y su lugar en el límite de ese mes; «suyo» siempre se decide con el mes de ahora (012). |
| DT-11 | La web achica en el navegador (canvas a JPEG) las imágenes de más de 5 MB o de más de 4 000 píxeles antes de subir; la API mantiene 5 MB, 8 000 píxeles y 40 megapíxeles. | Subir el límite de la API a 15 MB. | Las fotos de los celulares actuales pasan de 5 MB o de 40 megapíxeles; achicarlas en el celular ahorra datos junto a la piscina y no cambia el lector binario ni sus pruebas. |
| DT-12 | Consentimiento vigente: la fila `IMAGEN` con mayor `aceptado_en` y, a igual hora, mayor `id`; la de recepción se guarda con `aceptado_en = max(ahora, vigente + 1 ms)`. | Una columna de secuencia en `consentimientos`. | Con el reloj fijo de las pruebas, dos registros seguidos tendrían la misma hora; así el orden es estricto sin otra columna en una tabla de la 005. |
| DT-13 | Foto de 1 600 píxeles y miniatura de 400, ambas JPEG sin metadatos; la miniatura sale de la foto ya recodificada. | Una sola versión, o guardar el original. | La galería del celular carga miniaturas livianas; el original lleva los metadatos y nunca se guarda. |
| DT-14 | Listas en `REPEATABLE READ`, sin bloqueos; archivos con una transacción corta y la lectura del almacén fuera; `no-store`; `/multimedia` en `PREFIJOS_SIN_HEAD`. | Leer el archivo dentro de la transacción. | Como DT-7 y DT-14 de 012 y DT-6 de 008: la transacción no espera al disco. |
| DT-15 | Tarea cada 15 minutos, por academia `ACTIVA`, con bloqueo consultivo y sin auditoría; como mucho 200 archivos por academia y vuelta. | Limpiar solo en la petición siguiente, sin tarea. | Sin tarea, una caída deja filas `SUBIENDO` y archivos de fotos borradas para siempre. |
| DT-16 | Marca de las pruebas protegidas: `// spec: 014-multimedia (pruebas protegidas)`; commits «Pruebas protegidas (014): …». | `014a-…`. | Tres dígitos sin letra: el verificador la reconoce (deuda (a) de la 010d). |
| DT-17 | Un segundo `DELETE` de la misma foto responde 404, como cualquier foto que ya no se ve. | 204 también la segunda vez. | Responder 204 a una foto ya borrada diría que existió a quien quizá ya no la puede ver; la web trata el 404 después de borrar como hecho. |
| DT-18 | Los pasos de archivo (reserva, guardado, confirmación, relectura incierta, borrado sin fallar) van en `archivos-en-dos-pasos.ts` del módulo, sin tocar las tres copias de 005b, 007b y 010a. | Unificar ahora las cuatro copias. | Tocar las anteriores cambia código y pruebas de historias unidas; la unificación queda en la deuda de la 007b y la 010a. |
| DT-19 | `tipo_multimedia` nace solo con `FOTO`; la 014b agrega `VIDEO`. | Los dos valores ya, como el modelo 9.1. | Que la base no acepte un video mientras no exista su proceso; agregar un valor a un tipo es una línea en la migración de la 014b. |
| DT-20 | `multimedia.id` lleva `DEFAULT gen_random_uuid()` (la API puede pasar su propio `randomUUID()`) y los únicos de las claves del almacén incluyen la academia: `UNIQUE (academia_id, archivo_clave)` y `UNIQUE (academia_id, miniatura_clave)`. La tarea se llama `limpieza-multimedia` y su servicio es `LimpiezaMultimediaService.limpiar(ahora)` en `modulos/multimedia/limpieza.service.ts`. | `id` sin valor por defecto y únicos de una sola columna, como decía este plan. | Lo exige la prueba protegida `aislamiento/catalogo-unicidad.test.ts` (criterios 126 y 131 de la 001); el nombre fija la prueba del criterio 25 y A4. Decidida por el orquestador el 30/11/2026, a partir de las pruebas protegidas. |
| DT-21 | `leerArchivoVisible` decide con `puedeVer` (dominio) y, para el entrenador, con `leerAlumnoDelEntrenador` en la misma transacción corta, antes de devolver la clave. | Un filtro SQL propio de «suyo» dentro de la consulta del archivo. | «Sus alumnos» tiene una sola fuente (regla de la 012); la regla de quién ve queda en una función pura con pruebas, igual para la lista y para el archivo. Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-22 | Subida vencida: si al ir a guardar ya pasaron `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` desde el `creado_en` de la fila, la subida no escribe, borra lo que haya escrito y responde 500 `ERROR_INTERNO`. | Escribir igual y dejar que la confirmación decida. | Acota cuándo una subida puede escribir archivos, que es la base del margen de DT-27. Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-23 | Choque del único de idempotencia (23505) que el bloqueo no evitó: se relee y se decide una vez más con las reglas del criterio 13; si vuelve a chocar, 409 `CLAVE_YA_USADA`. | Reintentar sin tope, o responder 409 al primer choque. | Un reintento basta para el caso real (dos pedidos con la misma clave); sin tope, un choque raro podría encadenar reintentos. Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-24 | `multimediaEliminada` de la revocación (criterio 24) cuenta solo las `VISIBLE` que pasaron a `ELIMINADA`; las `SUBIENDO` descartadas no cuentan. | Contar también las `SUBIENDO`. | Es el número de fotos que la familia veía y que se borran; una subida a medio camino nunca fue una foto. Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-25 | Sin índice propio en `consentimientos.registrado_por`. | Un índice parcial `WHERE registrado_por IS NOT NULL`. | Prisma no modela índices parciales y la columna solo se usa para la llave; la búsqueda del vigente usa el índice (`academia_id`, `alumno_id`, `tipo`, `aceptado_en`). Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-26 | El trigger `multimedia_estados` rechaza (23514) un `UPDATE` que no cambia nada. | Dejar pasar un `UPDATE` sin cambios. | Toda escritura de la API cambia el estado o `archivos_borrados_en`; un `UPDATE` vacío solo tocaría `actualizado_en` y escondería un error de la API. Decidida por el orquestador el 30/11/2026, durante la implementación. |
| DT-27 | Margen de borrado de las `DESCARTADA` (criterio 33, ataque ronda 1, F-1). La revocación, la tarea y la propia subida pasan una fila de `SUBIENDO` a `DESCARTADA` sin anotar `archivos_borrados_en`; la revocación y la subida pueden intentar borrar sus archivos, sin anotar nada. Solo la tarea anota `archivos_borrados_en` de una `DESCARTADA`, en una vuelta en la que su `creado_en` es anterior a «ahora» − (`MULTIMEDIA_SUBIDA_VENCE_MINUTOS` + `MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS`), es decir, 30 minutos, y después de haber borrado sus dos archivos en esa misma vuelta (fuera de la transacción, como el resto de los borrados); si un borrado falla, no anota. Con DT-22, una subida solo puede escribir antes de los 15 minutos de su `creado_en` más lo que tarde una escritura del almacén; el margen de 15 minutos es mayor que eso. `MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS` vive en el backend (`multimedia/dominio/limpieza.ts`), no en los contratos: la web no lo usa. Las `ELIMINADA` no cambian: sus archivos ya estaban escritos (venían de `VISIBLE`), así que se anotan apenas se borran. | (a) Que la subida vuelva a mirar el estado justo antes de escribir; (b) un bloqueo de la fila durante el guardado. | (a) Deja la misma carrera entre la lectura y la escritura; (b) retiene una transacción abierta mientras se escribe en el disco, contra DT-14 y la regla de «Archivos (005b)». El margen no depende del orden exacto: alcanza con que ninguna subida pueda escribir después de él. |
| DT-28 | Cursor en memoria por academia en la cola de limpieza (corrección M-3 de la revisión). Si una vuelta llena su límite de 200 archivos, la siguiente de esa academia empieza después del último id que tomó (un `Map` en `LimpiezaMultimediaService`); si una vuelta no llena el límite, el cursor se borra. Al reiniciar el proceso, el cursor vuelve al principio: no se pierde nada, porque las filas pendientes siguen en la base. | Contar los intentos de cada fila (una columna nueva, con su migración), o anotar el fallo en `actualizado_en`. | Sin cursor, una fila que el almacén no puede borrar y que siempre sale primera deja sin limpiar a las demás de su academia, vuelta tras vuelta. Contar intentos exigía una migración, y el trigger `multimedia_estados` rechaza un `UPDATE` que solo toca `actualizado_en` (DT-26). Decidida por el orquestador durante la revisión. |

## Migraciones

- `<marca>_multimedia` (una sola): comprobación del rol `aquagestion_app`; tipos; tabla, llaves, únicos, índices, `CHECK`,
  la función y el trigger (`REVOKE ALL … FROM PUBLIC`, `SECURITY INVOKER`, `search_path` fijo), RLS activada y forzada con
  sus políticas, `GRANT` mínimos; cambios en `consentimientos`. Reversible a mano: quitar la tabla, la función y los tipos,
  y volver `solicitud_id` a `NOT NULL` después de quitar las filas de recepción.
- `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` suman, con el comentario «Historia 014»: `multimedia`: `SELECT`, `INSERT`
  y `UPDATE` de `estado`, `eliminada_en`, `eliminada_por`, `archivos_borrados_en` y `actualizado_en`. `consentimientos`
  no cambia. `FUNCIONES_APP` no cambia.

## Riesgos

- **Cambios a pruebas protegidas (A1 a A3):** el test-writer los hace en un commit propio «Pruebas protegidas (014): …»,
  con la nota en la cabecera de cada archivo y sin quitar nada. El orquestador revisa con `git diff` que la implementación
  no los toque después.
- **Lógica por celda dentro de un manejador (DT-4):** es donde el adversarial va a buscar; la cubren los criterios 3 a 5 con
  todas las combinaciones de rol y autor.
- **Memoria:** el lector binario ya limita a 5 MB por petición; `sharp` decodifica hasta 40 megapíxeles. Varias subidas a la
  vez de un mismo entrenador suman memoria; la web las manda de a una.
- **Almacén lento o caído:** la subida responde 500 y la fila queda para la tarea; las listas siguen respondiendo, y los
  archivos, 500.
- **Escrituras sin tiempo límite (F-4, ronda 2, baja):** no hay tiempo límite para las escrituras en el almacén, y el margen de 30 minutos de DT-27 supone que ninguna dura más de 15. Una escritura que se alargue puede terminar después de que la tarea haya borrado y anotado la fila, y dejar un archivo sin fila que lo nombre. Deuda para la 014b, que cambia `AlmacenArchivos` (ver `rondas.md`).
- **Tamaño de la spec:** unas 620 líneas, dentro del tope de la D-31; la 014b va en su propia carpeta.
