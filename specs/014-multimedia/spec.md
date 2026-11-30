# 014 · Multimedia por alumno y mes

- **Historias y requerimientos:** HU-22 (el entrenador sube fotos y videos de cada alumno cada mes; organizados por alumno
  y por mes; límites de tamaño y formatos JPG, PNG y MP4; solo la cuenta del alumno ve su galería, además del
  administrador y del entrenador que la subió; no es pública ni se comparte con la clase; consentimiento de imagen del
  padre o apoderado para los menores), RN-19 (fotos y videos por mes y por alumno; solo los ven la cuenta del alumno, el
  administrador y el entrenador que los subió; sin galerías por clase ni públicas), sección 2.1 («Subir fotos y videos»:
  administrador y entrenador; «Ver fotos y videos del alumno»: administrador, entrenador «los que sube», alumno «solo los
  suyos»; la secretaria no), 2 (el alumno ve «su multimedia»), 4.6 (paso 4: el entrenador sube las fotos y videos del mes),
  8.7 (pantallas: «subida de multimedia» del entrenador; «galería» del alumno), 9.1 (`MULTIMEDIA`), Q11, RNF-05 (datos de
  menores: consentimiento expreso y acceso restringido), RNF-08, RNF-09 (almacenamiento con límites por archivo), RNF-12.
  D-07 (consentimiento `IMAGEN` con fecha, IP y versión), D-14 (el panel del alumno es de solo lectura), D-19 y D-21
  (`AlmacenArchivos`, hosting por decidir), D-23, D-25 (`sharp`), D-28, D-29, D-31; DR-7 de 005 (casilla opcional de uso de
  imagen «que usará la 014»).
- **Decisiones que esta historia aplica:** «Reglas para las historias siguientes» de la
  [spec 012](../012-panel-entrenador/spec.md) (`leerAlumnoDelEntrenador` en la misma transacción que la escritura;
  inventario de escrituras del entrenador) y de la [spec 013](../013-evaluaciones-nivel/spec.md); criterio 15 de la
  [spec 011](../011-panel-alumno/spec.md); criterios 34 a 37 y 61 a 66 de la [spec 005](../005-inscripcion-publica/spec.md)
  y 22 a 27 de la [spec 008](../008-carnet-qr/spec.md) (lector binario, `sharp`, `AlmacenArchivos`); «Archivos (005b)» y
  «Escrituras de usuarios de la academia (002)» de `docs/arquitectura.md`.
- **Ruta crítica:** sí, casi toda. Es crítico quién ve y quién borra cada archivo (RN-19, sección 2.1), que nada se suba
  sin consentimiento de imagen (HU-22, RNF-05), que una imagen de un menor no salga con sus metadatos ni quede servible
  después de borrarla, que no haya una dirección que se pueda adivinar o recorrer, la entrada de archivos y el aislamiento
  entre academias y entre alumnos (D-23). Los bordes de Lima, el límite por mes, los contratos y las pantallas llevan
  prueba obligatoria sin ser críticos.
- **Estado:** implementada (014a), con dos rondas adversariales y la revisión hechas; pendiente de unir a `main`. Aprobada por Bryan el 30/11/2026, con la propuesta de las nueve
  preguntas (P1 a P9, que son DR-1 a DR-9 de esta spec, en «Resueltas»), los cambios a pruebas protegidas A1 a A3 y la
  partición; el orquestador aceptó DT-1 a DT-19 del plan y el riesgo aceptado de los archivos sin fila el mismo día.
  Ronda adversarial 1 (30/11/2026): una falla alta (F-1), que agregó el criterio 33, y dos bajas (F-2, deuda para la 014b;
  F-3, corregida). Ronda 2 (30/11/2026): sin fallas críticas ni altas; una baja (F-4), deuda para la 014b. El detalle de las
  dos rondas está en `rondas.md`.
- **Alcance de esta carpeta:** solo la entrega **014a**. La 014b (videos) tendrá su propia carpeta.
- **Entregas (decidido por Bryan el 30/11/2026, DR-1):** **014a**, fotos, consentimiento y galería: los criterios 1 a 33
  de esta spec. **014b**, videos: se especifica aparte (`specs/014b-videos/`) junto con la elección del hosting (D-21), porque cambia la interfaz
  `AlmacenArchivos` (archivos de cientos de MB que no caben en memoria), pide servir por rangos para que el video se pueda
  adelantar y depende del hosting (D-21). Ver «Fuera de alcance».

## Objetivo

Que el entrenador (y el administrador) guarden cada mes fotos del progreso de un alumno, y que la familia las vea en el
panel del alumno, sin que nadie más pueda verlas: ni otro entrenador, ni la secretaria, ni otro alumno, ni otra
academia. Solo de alumnos con autorización de uso de imagen, y con la posibilidad de retirarla.

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 y 2):** RLS, privilegios mínimos, llaves compuestas, clave del archivo atada a su academia y a su alumno,
  estados que solo avanzan, y el consentimiento registrado por recepción (D-23, D-07).
- **Permisos y aislamiento (3 a 8):** cada ruta para la celda de la matriz que le toca; quién ve cada archivo; el 404
  idéntico; sin direcciones adivinables; el inventario de escrituras del entrenador (A1); dos academias.
- **Subida (9 a 11, 14 y 15):** recodificación sin metadatos, entrada de archivos, consentimiento obligatorio, ningún
  archivo servible sin su fila visible, y el orden de bloqueos frente a la revocación y los cambios de horario.
- **Lectura (18 a 20):** la galería del alumno sale de la sesión, el archivo se sirve solo a quien lo puede ver, y las
  respuestas no llevan claves ni datos sensibles.
- **Borrado, consentimiento y limpieza (21, 24, 25 y 33):** quién borra, que lo borrado deja de servirse y su archivo se
  borra, la revocación, la tarea de limpieza sin mezclar academias, y que una subida descartada a mitad de camino no deje
  archivos para siempre (criterio 33, ataque ronda 1).

Llevan _(prueba obligatoria)_, sin ser críticos: 12, 13, 16, 17, 22, 23, 26 y 27 (API, dominio y contratos), 28 a 30
(web, con pruebas de componentes) y 31 (E2E). El 32 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («ahora» y hoy, **mes en
curso (M)**) y las de la [spec 012](../012-panel-entrenador/spec.md#definiciones) (**entrenador de la sesión**,
**alumno del entrenador**). Además:

- **Archivo multimedia:** una fila de `multimedia`: un alumno, un mes (año y mes de Lima, el M del momento de la subida),
  quién lo subió y su estado. En la 014a, el tipo es siempre `FOTO`. Guarda dos archivos en `AlmacenArchivos`: la foto
  (JPEG de como mucho 1 600 píxeles de lado mayor) y su miniatura (como mucho 400).
- **Estados:** `SUBIENDO` (fila reservada mientras se guardan los archivos; nadie la ve), `VISIBLE`, `ELIMINADA` (la
  borró alguien o la borró una revocación) y `DESCARTADA` (la subida no terminó). Solo avanzan: `SUBIENDO` → `VISIBLE` o
  `DESCARTADA`; `VISIBLE` → `ELIMINADA`.
- **Consentimiento de imagen vigente:** la fila de `consentimientos` del alumno con `tipo = 'IMAGEN'` y el `aceptado_en`
  más reciente (DT-12 del plan), venga de la inscripción (005) o de recepción (criterio 24). El alumno **tiene
  consentimiento** si esa fila existe y su `aceptado` es `true` (DR-5).
- **Quién ve un archivo** (RN-19, sección 2.1), siempre de la academia de la sesión y solo en estado `VISIBLE`:
  - **administrador:** todos;
  - **entrenador:** los que subió él, mientras el alumno sea alumno del entrenador (DR-9);
  - **alumno (y apoderado, RN-29):** los de su propio alumno, de cualquier autor;
  - **nadie más:** ni la secretaria, ni otro entrenador del mismo alumno, ni el Superadmin (D-29), ni otra cuenta de alumno.
- **Quién borra un archivo** (DR-4): el administrador, cualquiera; el entrenador, los que ve. Nadie más.
- **Límite del mes:** como mucho `MULTIMEDIA_MAXIMO_POR_MES` (20, DR-2) archivos `SUBIENDO` o `VISIBLE` por
  alumno y mes, sumando a todos los que suben.

## Criterios de aceptación

### A. Modelo

1. **Tabla `multimedia`.** La migración `<marca>_multimedia` crea los tipos `tipo_multimedia` (`FOTO`; la 014b agrega
   `VIDEO`) y `estado_multimedia` (`SUBIENDO`, `VISIBLE`, `ELIMINADA`, `DESCARTADA`) y la tabla `multimedia` (`id`,
   `academia_id`, `alumno_id`, `subido_por`, `tipo`, `anio`, `mes`, `estado`, `archivo_clave`, `miniatura_clave`, `ancho`,
   `alto`, `clave_idempotencia`, `creado_en`, `actualizado_en`, `eliminada_en`, `eliminada_por`, `archivos_borrados_en`),
   con:
   - llaves compuestas a `alumnos` (`academia_id`, `alumno_id`) y a `usuarios` (`subido_por` y `eliminada_por`), sin
     cascada; `UNIQUE (academia_id, id)`;
   - únicos `multimedia_archivo_clave_key` y `multimedia_miniatura_clave_key`, y único parcial
     `multimedia_clave_idempotencia_key` (`academia_id`, `subido_por`, `clave_idempotencia`) donde `estado <> 'DESCARTADA'`;
   - `CHECK`: `mes` de 1 a 12 y `anio` de 2000 a 2100; `ancho` y `alto` de 1 a 1 600; las dos claves empiezan con
     `academias/{academia_id}/alumnos/{alumno_id}/multimedia/` de su propia fila; `eliminada_en` y `eliminada_por` no nulos
     si y solo si `estado = 'ELIMINADA'`; `archivos_borrados_en` nulo salvo en `ELIMINADA` o `DESCARTADA`;
   - trigger `multimedia_estados` (`BEFORE INSERT OR UPDATE`, por fila, `SECURITY INVOKER`, `search_path` fijo,
     `REVOKE ALL … FROM PUBLIC`): una fila nueva nace `SUBIENDO`, sin `eliminada_*` ni `archivos_borrados_en` (lección de
     F-1 de la 013); un `UPDATE` solo pasa de `SUBIENDO` a `VISIBLE` o `DESCARTADA`, o de `VISIBLE` a `ELIMINADA`, o pone
     `archivos_borrados_en` cuando estaba nulo, sin cambiar ninguna otra columna salvo esas, `eliminada_*` y
     `actualizado_en`; cualquier otro responde 23514, también al dueño;
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `eliminada_en`, `eliminada_por`,
     `archivos_borrados_en` y `actualizado_en` (`PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).

   Prueba como app y como dueño: una clave con otra academia o con otro alumno, un mes 13, `ELIMINADA` sin `eliminada_por`
   (23514); insertar una fila `VISIBLE` o con `archivos_borrados_en` (23514); volver de `ELIMINADA` a `VISIBLE`, de
   `DESCARTADA` a `VISIBLE`, o cambiar `alumno_id`, `archivo_clave` o `mes` (23514 como dueño; 42501 como app); como app,
   `DELETE` (42501); dos filas con la misma clave de idempotencia y el mismo autor, ninguna `DESCARTADA` (23505); un alumno o
   un usuario de otra academia (23503); como app con la academia A, ninguna fila de B se lee ni se cambia. _(crítico)_
   (RN-19, D-23)
2. **Consentimiento registrado por recepción (A3).** La misma migración cambia `consentimientos`: `solicitud_id` admite
   nulo; nueva columna `registrado_por` (nula, llave compuesta a `usuarios`); `CHECK consentimientos_origen` (exactamente
   uno de `solicitud_id` y `registrado_por`); `CHECK consentimientos_recepcion_solo_imagen` (`registrado_por` nulo o
   `tipo = 'IMAGEN'`); índice (`academia_id`, `alumno_id`, `tipo`, `aceptado_en`). Los privilegios de la app no cambian
   (`SELECT` e `INSERT`: sigue siendo evidencia que solo se agrega). Las filas que ya existen no cambian. Prueba como app y
   como dueño: una fila sin solicitud ni `registrado_por`, o con los dos (23514); una de recepción con `tipo` distinto de
   `IMAGEN` (23514); `registrado_por` de otra academia (23503); `UPDATE` y `DELETE` como app (42501). _(crítico)_ (D-07,
   RNF-05)

### B. Permisos y aislamiento

3. **Quién entra a cada ruta.** Orden: sesión → academia → cambio obligatorio → permiso → celda → cuerpo, cabeceras y
   parámetros → recurso (como el criterio 3 de 013). Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`; con el
   cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que
   `GET /api/mi-panel`. Además:
   - `POST /api/multimedia/alumnos/{id}` y `DELETE /api/multimedia/{id}`: `@Permiso('SUBIR_MULTIMEDIA')`; celda `TODO`
     (administrador) o `SUS_ALUMNOS` (entrenador); `SECRETARIA` y `ALUMNO`, 403 `SIN_PERMISO`;
   - `GET /api/multimedia/alumnos/{id}`, `GET /api/multimedia/{id}/archivo` y `.../miniatura`:
     `@Permiso('VER_MULTIMEDIA')`; celda `TODO` o `LOS_QUE_SUBE`; `SECRETARIA`, 403; `ALUMNO` (celda `PROPIO`), 403;
   - `GET /api/mi-panel/multimedia`, `GET /api/mi-panel/multimedia/{id}/archivo` y `.../miniatura`:
     `@Permiso('VER_MULTIMEDIA')` con celda `PROPIO`; `ADMIN` y `ENTRENADOR`, 403;
   - `GET` y `POST /api/alumnos/{id}/consentimiento-imagen`: `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')` (administrador y
     secretaria); `ENTRENADOR` y `ALUMNO`, 403.

   La celda se lee con el rol de la sesión (DT-4 del plan). Un 401 o un 403 no escribe, no deja archivos ni auditoría, y en
   la subida no lee el cuerpo (criterio 10). `MATRIZ_PERMISOS` no cambia. _(crítico)_ (sección 2.1, D-29)
4. **Quién ve cada archivo.** Escenario en A: alumnos X1 y X2 (hermanos, criterio 4 de 011), el entrenador E1 con X1 en su
   clase, E2 con X1 en otra clase suya, E3 sin X1; fotos de X1 subidas por E1, por E2 y por el administrador; una de X2 de
   E1; una `ELIMINADA`, una `SUBIENDO` y una `DESCARTADA` de X1. Para cada foto y cada sesión (administrador, secretaria,
   E1, E2, E3, X1, X2, Superadmin, alumno de B), la lista y los dos archivos responden lo que dice la definición «Quién ve
   un archivo»:
   - el administrador ve las de X1 y X2, de los tres autores;
   - E1 ve solo las que subió él; E2 solo las suyas; E3 ninguna (404 en la lista de X1 y en cada archivo);
   - X1 ve en `/api/mi-panel/multimedia` las de X1 de los tres autores, y ninguna de X2; X2, al revés;
   - nadie ve la `ELIMINADA`, la `SUBIENDO` ni la `DESCARTADA`;
   - la secretaria y X1 reciben 403 en `/api/multimedia/…`; el Superadmin, 401.

   Si X1 deja de ser alumno de E1 (cambio de horario de 010c, reasignación de la clase de 004, o el día 1 sin renovar),
   desde la siguiente petición E1 recibe 404 en la lista de X1 y en sus archivos; el administrador y X1 las siguen viendo.
   _(crítico)_ (RN-19, sección 2.1, DR-9)
5. **El 404 de lo que no se puede ver.** En las rutas con `{id}` de un alumno, un `{id}` que no es UUID, inexistente, de
   otra academia, de un `CLIENTE` y, para el entrenador, de un alumno que no es suyo, responde 404 con el cuerpo de la 008
   (`alumnoNoEncontrado`). En las rutas con `{id}` de un archivo, un `{id}` que no es UUID, inexistente, de otra academia,
   `SUBIENDO`, `ELIMINADA`, `DESCARTADA` o que la sesión no puede ver (criterio 4) responde 404 `NO_ENCONTRADO` con un
   mismo cuerpo, idéntico byte a byte en todos los casos, sin tocar el almacén. Agregar `?alumnoId=`, `?usuarioId=`,
   `?academiaId=`, `?subidoPor=`, `?estado=`, un cuerpo JSON con esos campos o las cabeceras `X-Usuario-Id`,
   `X-Alumno-Id` y `X-Academia-Id` de otro alumno, de otro entrenador o de otra academia no cambia la respuesta ni lo que se
   escribe. El alumno de las rutas `/api/mi-panel/…` sale de la sesión con `leerAlumnoDeLaSesion` (011); el entrenador, con
   `leerAlumnoDelEntrenador` (012), en la misma transacción que la lectura o la escritura. _(crítico)_ (RN-18, RN-19, D-23)
6. **Sin direcciones adivinables ni recorribles.** Los archivos solo se sirven por las cuatro rutas de archivo del
   criterio 3, con sesión y con la comprobación del criterio 4 en cada petición; no hay direcciones públicas, firmadas ni
   temporales. `archivo_clave`, `miniatura_clave` y cualquier ruta del almacén nunca aparecen en una respuesta, una cabecera
   ni el registro técnico. La clave del almacén lleva un UUID aleatorio propio, distinto del `id` de la fila (DT-6). El `id`
   lo genera el servidor (UUID v4). `GET /api/almacenamiento/{clave}`, `GET /almacenamiento/{clave}` y `GET /{clave}` con
   la clave real de una foto responden 404 sin sus bytes (como el criterio 36 de 005). _(crítico)_ (RN-19: «no hay
   galerías públicas»; HU-22)
7. **Inventario de escrituras (A1).** En la prueba protegida del criterio 9 de 012
   (`backend/test/integracion/panel-entrenador/inventario-de-escrituras.test.ts`), `PERMITIDAS_AL_ENTRENADOR` pasa a
   `['DELETE /api/multimedia/:p', 'POST /api/mis-alumnos/:p/recomendacion-nivel', 'POST /api/multimedia/alumnos/:p',
   'POST /api/sesion/clave', 'PUT /api/mis-alumnos/:p/evaluacion']`, con la nota en la cabecera; nada más de ese archivo
   cambia. `POST /api/alumnos/{id}/consentimiento-imagen` no deja pasar al entrenador, así que esa misma prueba lo pide con
   su sesión y exige 4xx sin cambios. La prueba del criterio 15 de 011 no cambia: ninguna escritura nueva deja pasar al
   `ALUMNO`, y con su sesión responden 4xx sin cambios. _(crítico)_ (sección 2.1, D-14, criterio 9 de 012)
8. **Dos academias.** La persona P (mismo DNI, D-28) es entrenadora en A y en B, y la persona Q es alumna en A y en B, con
   fotos en las dos. Con la sesión de A: ninguna ruta nueva trae ni sirve nada de B; los ids de alumnos y de archivos de B
   responden 404; la subida y el borrado con ids de B no escriben en B ni tocan archivos de B; el consentimiento de Q en B
   no cuenta en A; la galería de Q en A no trae fotos de B. Con la transacción de A, la lectura de `multimedia` con ids de B
   no devuelve filas (RLS). La tarea de limpieza (criterio 25) procesa cada academia en su propia transacción y nunca borra
   un archivo de otra academia. Suspender B no cambia las respuestas de A. _(crítico)_ (D-23, D-28)

### C. Subida

9. **Subir una foto.** `POST /api/multimedia/alumnos/{id}`, con la imagen como cuerpo binario (`Content-Type: image/jpeg`
   o `image/png`) y la cabecera `X-Clave-Idempotencia` (un UUID que genera la web por archivo), para un alumno que la
   sesión puede subir (administrador: un alumno de la academia que no es `CLIENTE`; entrenador: un alumno suyo), con
   consentimiento y con lugar en el límite del mes, responde 201 con `{ multimedia }` (`multimediaSchema`: `id`, `mes`
   (M de Lima), `tipo`, `ancho`, `alto`, `subidaEn`, `subidoPor` (`nombres`, `apellidos`)). Lo guardado nunca es el
   archivo subido: la foto se recodifica con `sharp` como JPEG de como mucho `MULTIMEDIA_LADO_GUARDADO` (1 600) píxeles de
   lado mayor y la miniatura de como mucho `MULTIMEDIA_LADO_MINIATURA` (400), sin agrandar, con la orientación aplicada y
   **sin metadatos** (EXIF, GPS, XMP, ICC, comentarios), con `recodificarImagen` (005b). Prueba: una foto con coordenadas
   GPS y un comentario marcado en su EXIF, un PNG con un trozo `tEXt` marcado y un JPEG con datos después de `FF D9` se
   guardan sin ellos (`sharp(...).metadata()` de lo guardado sin `exif`, `xmp`, `icc` ni `comments`; los bytes no contienen
   el texto marcado); 3 000 × 2 000 → 1 600 × 1 067 y 400 × 267; 300 × 200 no se agranda; la orientación EXIF 6 se aplica.
   No cambia `alumnos`, matrículas, clases, asistencias, evaluaciones ni pagos. _(crítico)_ (HU-22, RNF-05: fotos de
   menores)
10. **Entrada de archivos.** La subida usa el lector binario de la 005b y la 008b (`instalarLectorDeImagen`), con estas
    reglas y este orden:
    - a) sin el permiso `SUBIR_MULTIMEDIA` (secretaria, alumno), el cuerpo no se lee y la conexión se cierra: 403 del guard;
    - b) tipo y codificación: solo `image/jpeg` o `image/png` y `Content-Encoding` ausente o `identity`; si no, 400
      `IMAGEN_NO_VALIDA` sin leer el cuerpo (por ejemplo `image/gif`, `image/heic`, `video/mp4`, `application/json`,
      `multipart/form-data`, `gzip`);
    - c) tamaño: más de `FOTO_TAMANO_MAXIMO` (5 242 880 bytes, DR-1) responde 413 `CARGA_EXCESIVA` sin leer más;
    - d) celda (criterio 3), `X-Clave-Idempotencia` ausente, enviada dos veces o que no es UUID (400 `SOLICITUD_INVALIDA`
      con el campo `X-Clave-Idempotencia`), alumno (404), clave repetida (criterio 13), alumno inactivo (409 `ALUMNO_INACTIVO`,
      solo para el administrador; para el entrenador es el 404 de 012), consentimiento (criterio 11) y límite (criterio 12);
    - e) imagen: 400 `IMAGEN_NO_VALIDA` con el mismo cuerpo de la 005b si el cuerpo está vacío, si su firma no es la del tipo
      declarado, si `sharp` no la decodifica o si sus lados o píxeles salen de `FOTO_LADO_MINIMO`, `FOTO_LADO_MAXIMO` y
      `FOTO_PIXELES_MAXIMOS`.

    Ningún rechazo escribe filas, deja archivos en el almacén ni audita. `GET`, `PUT` y `PATCH` sobre esa dirección
    responden como una ruta inexistente. _(crítico)_ (HU-22, criterio 34 de 005)

    *Nota:* esta regla convive con el criterio 17, que lista `GET /api/multimedia/alumnos/{id}` (200 para quien puede verla).
    Así, en la frase de arriba, `GET` se lee como esa lista y no como ruta inexistente. La regla de ruta inexistente es para
    `PUT`, `PATCH` y `DELETE` sobre esa dirección: responden lo mismo que una ruta que no existe (la prueba compara ambas
    respuestas).
11. **Sin consentimiento no se sube nada.** Si el alumno no tiene consentimiento de imagen vigente (no hay fila `IMAGEN`, o
    la más reciente tiene `aceptado = false`, sea de la inscripción o de recepción), la subida responde 409
    `SIN_CONSENTIMIENTO_DE_IMAGEN`, sin escribir ni dejar archivos, para el administrador y para el entrenador, sea menor o
    adulto (DR-5). Pruebas: un alumno que no marcó la casilla en la inscripción; uno que la marcó y después recepción
    registró la revocación (criterio 24); uno sin la casilla que después recepción autorizó (se acepta); un consentimiento
    aceptado de otro alumno o de la misma persona en otra academia no cuenta. _(crítico)_ (HU-22, RNF-05, Ley 29733)
12. **Límite del mes.** Con `MULTIMEDIA_MAXIMO_POR_MES` archivos `SUBIENDO` o `VISIBLE` del alumno en M (de cualquier
    autor), la subida responde 409 `LIMITE_DE_MULTIMEDIA` con `detalles.maximo`. Las `ELIMINADA` y `DESCARTADA` no cuentan.
    Con 19, dos subidas a la vez para el mismo alumno (de dos entrenadores): una responde 201 y la otra 409, y quedan 20.
    _(prueba obligatoria)_ (RNF-09, DR-2)
13. **Reintentos sin duplicados.** La misma `X-Clave-Idempotencia` del mismo autor: con la foto `VISIBLE` del mismo
    alumno, 200 con esa misma foto, sin procesar la imagen ni escribir; con la de otro alumno, 409 `CLAVE_YA_USADA`; con
    una `SUBIENDO`, 409 `SUBIDA_EN_CURSO`; con una `ELIMINADA`, 409 `CLAVE_YA_USADA` (DT-9); con una `DESCARTADA`, se sube
    como nueva. Dos peticiones a la vez con la misma clave: una 201 y la otra 200 o 409
    `SUBIDA_EN_CURSO`, una sola fila. La clave de otro autor no choca. _(prueba obligatoria)_ (RNF-01: el celular del
    entrenador junto a la piscina)
14. **Ningún archivo servible sin su fila visible.** La subida va en dos pasos (DT-7 del plan): una transacción reserva la
    fila `SUBIENDO` con las claves; después se guardan los dos archivos; otra transacción vuelve a comprobar (actor,
    alumno, consentimiento) y la pasa a `VISIBLE`. Inyectando fallos:
    - si guardar un archivo falla: 500 `ERROR_INTERNO` sin datos del archivo, la fila queda `DESCARTADA` (o la descarta la
      tarea) y no queda ningún archivo con su clave al terminar la tarea;
    - si la segunda transacción la rechaza ella misma (401, 404, 409): la fila queda `DESCARTADA` y los dos archivos se
      borran;
    - si la segunda transacción falla sin saberse si se confirmó: se relee el estado con `FOR SHARE` y espera máxima (como
      el criterio 61 de 005); `VISIBLE`, 201; `SUBIENDO`, se descarta y 500; si la relectura falla, no se borra nada y la
      tarea decide después;
    - con el proceso muerto entre los dos pasos, la fila `SUBIENDO` nunca se sirve y la tarea la descarta y borra sus
      archivos (criterio 25).

    En ningún caso una ruta de archivo sirve bytes de una fila que no está `VISIBLE`. _(crítico)_ (RNF-05; «Archivos
    (005b)» de `docs/arquitectura.md`)
15. **Concurrencia y orden de bloqueos.** Las escrituras siguen el orden de DT-8 del plan: `bloquearActorVigente` → la
    fila del alumno `FOR UPDATE` → «ahora» y M → alumno del entrenador o del administrador → filas de `multimedia` →
    escrituras. Pruebas deterministas, sin `40P01` ni 500:
    - una subida a la vez que la revocación del consentimiento (criterio 24): si la revocación se confirma primero, la
      subida responde 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`, su fila queda `DESCARTADA` y no queda foto visible; si la subida
      se confirma primero, la revocación la elimina;
    - una subida del entrenador a la vez que un cambio de horario (010c) que saca al alumno de su clase: si el cambio se
      confirma antes de la segunda transacción, 404 y `DESCARTADA`;
    - una subida a la vez que el borrado de otra foto del mismo alumno, y dos borrados de la misma foto: terminan, con una
      sola auditoría por foto;
    - una subida a la vez que la tarea de limpieza: la tarea no descarta una fila `SUBIENDO` de menos de 15 minutos.

    _(crítico)_ (RN-19, «Escrituras de usuarios de la academia» de 002)
16. **Bordes de Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`: el 30/11/2026 a las 19:30 de Lima (ya es 1/12
    en UTC) la foto queda en `2026-11`; a las 23:59:59.999, en noviembre; el 1/12 a las 00:00:00.000, en diciembre, y el
    entrenador solo sube si el alumno renovó en una de sus clases. El límite cuenta las del mes de la foto. Si la primera
    transacción cae el 30/11 y la segunda el 1/12, la foto queda en noviembre y la segunda transacción comprueba «alumno del
    entrenador» con diciembre (DT-10). _(prueba obligatoria)_ (RNF-12, DR-3)

### D. Ver

17. **Lista para el administrador y el entrenador.** `GET /api/multimedia/alumnos/{id}` responde 200 con
    `multimediaDelAlumnoSchema` (estricto): `mesEnCurso`, `alumno` (`id`, `nombres`, `apellidos`), `consentimientoImagen`
    (booleano), `subidasDelMes` (`usadas` y `maximo`, del alumno en M, de todos los autores) y `multimedia` (las que la
    sesión ve, criterio 4, ordenadas por mes descendente, `subidaEn` descendente e id; cada una con `multimediaSchema`). Una
    lectura `REPEATABLE READ`, sin bloqueos ni escrituras. El administrador recibe 200 también con un alumno `INACTIVO`.
    _(prueba obligatoria)_ (HU-22)
18. **La galería del alumno.** `GET /api/mi-panel/multimedia` responde 200 con `miMultimediaSchema` (estricto):
    `consentimientoImagen` y `multimedia` (todas las `VISIBLE` del alumno de la sesión, de cualquier autor y mes,
    incluido M, ordenadas como en el criterio 17). La respuesta es idéntica con los agregados del criterio 5. Hermanos: con
    la sesión de X1 no aparece nada de X2, y `GET /api/mi-panel/multimedia/{id de X2}/archivo` responde 404. Sin alumno de
    la sesión, 404 (011). Un alumno `INACTIVO` ve su galería (DR-4 de 011). Después de 20 lecturas de las tres rutas de
    `/api/mi-panel/multimedia`, ninguna tabla cambia y no hay auditoría; `POST`, `PUT`, `PATCH` y `DELETE` sobre ellas
    responden 404 como una ruta inexistente. _(crítico)_ (RN-19, RN-29, D-14, DR-7)
19. **Servir el archivo.** Las rutas `.../archivo` y `.../miniatura` responden 200 con los bytes guardados de la foto o de
    la miniatura, `Content-Type: image/jpeg`, `Content-Length`, `Cache-Control: no-store`,
    `X-Content-Type-Options: nosniff`, `Content-Disposition: inline` y `Cross-Origin-Resource-Policy: same-origin` (como
    `GET /api/pagos/{id}/comprobante` de 007b). La comprobación del criterio 4 corre en una transacción corta; el archivo se
    lee después, fuera de ella, con la academia de la sesión. Si el almacén falla, 500 `ERROR_INTERNO` sin la clave ni la
    ruta, con un `error` en el registro solo con la academia y el tipo del error. Una foto borrada responde 404 desde la
    petición siguiente al borrado, aunque su archivo todavía no se haya borrado del almacén. _(crítico)_ (RN-19)
20. **Lo que no llevan las respuestas.** Con textos únicos sembrados (DNI, fecha de nacimiento, teléfono, correo y
    dirección del alumno; apoderado; ficha médica; QR; foto del carnet; la IP y la versión de los consentimientos; el DNI y
    el correo del entrenador): ninguna respuesta nueva los lleva, ni `archivo_clave`, `miniatura_clave`, `estado`,
    `clave_idempotencia`, `eliminada_por`, el id de quien subió o borró, ni datos de otros alumnos. La galería del alumno
    tampoco lleva `subidasDelMes`. _(crítico)_ (RNF-05, Ley 29733, DR-1 de 012)

### E. Borrar

21. **Borrar una foto.** `DELETE /api/multimedia/{id}` (sin cuerpo o `{}`; otro cuerpo, 400 `SOLICITUD_INVALIDA` después
    de la celda), en una transacción con el orden del criterio
    15: si la sesión la puede borrar (definición «Quién borra un archivo»), pasa a `ELIMINADA` con `eliminada_por` (el
    actor) y `eliminada_en` («ahora»), escribe una sola entrada `MULTIMEDIA_ELIMINADA` (entidad `multimedia`, `entidadId`,
    actor `USUARIO`, IP, `datosAntes: { estado: 'VISIBLE', alumnoId, mes }`, `datosDespues: { estado: 'ELIMINADA' }`, sin
    claves ni nombres) y responde 204. **Después de confirmar** borra los dos archivos del almacén y pone
    `archivos_borrados_en`; si el almacén falla, la respuesta no cambia y la tarea lo reintenta (criterio 25). Lo que no
    puede borrar (o ya no está `VISIBLE`) responde el 404 del criterio 5, sin escribir: el entrenador con la foto de otro
    autor (también la del administrador o de otro entrenador del mismo alumno) o de un alumno que ya no es suyo; un segundo
    `DELETE` de la misma foto. La secretaria y el alumno, 403 (criterio 3). _(crítico)_ (RN-19, RNF-05, DR-4)
22. **Lo que borrar no hace.** Borrar no libera la clave de idempotencia (criterio 13) pero sí un lugar del límite del mes
    (criterio 12). No cambia ninguna otra fila. No hay ruta para restaurar una foto borrada ni para cambiar su mes o su
    alumno. _(prueba obligatoria)_ (DR-4)

### F. Consentimiento de imagen

23. **Consultar el consentimiento.** `GET /api/alumnos/{id}/consentimiento-imagen` responde 200 con
    `consentimientoImagenSchema` (estricto): `esMenor` (con la fecha de nacimiento y hoy en Lima, como 005) y `vigente`
    (`aceptado`, `otorgadoPor` (`TITULAR` o `APODERADO`), `origen` (`INSCRIPCION` o `RECEPCION`) y `registradoEn`; o
    `null`), sin IP, versión ni quién lo registró. Un `{id}` que no es UUID, inexistente, de otra academia o de un
    `CLIENTE`: 404 `NO_ENCONTRADO`. _(prueba obligatoria)_ (D-07, HU-22)
24. **Registrar una autorización o una revocación.** `POST /api/alumnos/{id}/consentimiento-imagen` con
    `registrarConsentimientoImagenSchema` (estricto: `aceptado`, booleano), en una transacción: `bloquearActorVigente` → la
    fila del alumno `FOR UPDATE` → «ahora» → el vigente. Si `aceptado` es igual al vigente (o es `false` sin vigente),
    responde 200 con `{ vigente }` sin escribir. Si no, inserta una fila de `consentimientos` (`tipo = 'IMAGEN'`,
    `solicitud_id` nulo, `registrado_por` el actor, `version` la vigente de `VERSION_CONSENTIMIENTOS`, IP, `aceptado`,
    `otorgado_por` `APODERADO` si es menor y `TITULAR` si no, `aceptado_en` posterior al del vigente, DT-12), escribe una
    sola entrada `CONSENTIMIENTO_IMAGEN_REGISTRADO` (`datosAntes: { aceptado }` o `null`, `datosDespues: { aceptado,
    otorgadoPor, multimediaEliminada }`) y responde 201 con `{ vigente }`. **Revocar** (`aceptado: false` con un vigente
    aceptado), en la misma transacción, pasa todas las fotos `VISIBLE` del alumno a `ELIMINADA` (con el actor como
    `eliminada_por`) y las `SUBIENDO` a `DESCARTADA`, y `multimediaEliminada` es la cantidad de las `VISIBLE` que pasaron a
    `ELIMINADA`; después de confirmar borra los archivos de las `ELIMINADA` como el criterio 21, y los de las `DESCARTADA`
    sin anotar `archivos_borrados_en` (criterio 33) (DR-6). Un alumno `INACTIVO` se acepta. 404 como el criterio 23. _(crítico)_ (HU-22, D-07,
    RNF-05, Ley 29733, DR-5, DR-6)

### G. Limpieza

25. **Tarea de limpieza.** `LimpiezaMultimediaTarea` corre cada 15 minutos y una vez al arrancar (con
    `TAREAS_PROGRAMADAS=activas`, como la de faltas de 009b): lee las academias `ACTIVA` con `comoPlataforma` y procesa
    cada una en su propia transacción de la academia, con un bloqueo consultivo por academia; el fallo de una no detiene a
    las demás. En cada una:
    - las filas `SUBIENDO` con `creado_en` de hace más de `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` (15) pasan a `DESCARTADA`
      (tomadas con `FOR UPDATE SKIP LOCKED` y con la condición repetida en el `UPDATE`);
    - para las `ELIMINADA` con `archivos_borrados_en` nulo, y para las `DESCARTADA` que ya pasaron el margen del criterio
      33, después de confirmar esa transacción, borra los dos archivos (borrar es idempotente) y pone
      `archivos_borrados_en` en otra; si el almacén falla, queda para la siguiente vuelta, con un `warn` solo con la
      academia y el tipo del error.

    Pruebas (llamando al servicio, sin el reloj del sistema): una `SUBIENDO` de 14:59 no se toca y una de 15:01 se descarta;
    los archivos de una `ELIMINADA` cuyo borrado falló se borran en la vuelta siguiente; dos vueltas a la vez no se pisan;
    en A y B, cada vuelta solo toca filas y archivos de su academia; la tarea no escribe auditoría. _(crítico)_ (D-23,
    RNF-05)

### H. Detalles de la API y contratos

26. **Cabeceras, `HEAD` y registro técnico.** Las respuestas 200 y 201 de las rutas nuevas llevan
    `Cache-Control: no-store`. `HEAD` sobre `/api/multimedia/…` responde 404 sin leer la base (`/multimedia` se suma a
    `PREFIJOS_SIN_HEAD`; `/alumnos` y `/mi-panel` ya están). Con el registro técnico en `trace`, ninguna línea de una
    subida, una lectura, un borrado o una vuelta de la tarea lleva nombres, claves, rutas del almacén, el cuerpo ni bytes
    de la imagen (tampoco en base64). _(prueba obligatoria)_ (Ley 29733, criterio 43 de 002)
27. **Contratos compartidos.** En `packages/contratos/src/multimedia.ts`: `MULTIMEDIA_MAXIMO_POR_MES`,
    `MULTIMEDIA_LADO_GUARDADO`, `MULTIMEDIA_LADO_MINIATURA`, `MULTIMEDIA_SUBIDA_VENCE_MINUTOS`, `TIPOS_MULTIMEDIA`,
    `multimediaSchema`, `multimediaDelAlumnoSchema`, `miMultimediaSchema`, `consentimientoImagenSchema` y
    `registrarConsentimientoImagenSchema`. Los tipos y el tamaño de la foto se reutilizan de `fotos.ts`. Unitarias: los
    esquemas rechazan una clave de más (por ejemplo `archivoClave` en `multimediaSchema`, `alumnoId` en
    `registrarConsentimientoImagenSchema`). _(prueba obligatoria)_

### I. Web

28. **Entrenador.** En `/panel/mis-alumnos/{id}` (012) se suma la sección «Fotos»: las suyas de ese alumno agrupadas por
    mes (miniaturas que abren la foto), «Subir fotos» (elige una o varias del celular o la cámara; JPG o PNG) con «N de 20
    este mes», y «Borrar» con confirmación en cada una. Antes de subir, la web achica en el navegador cada imagen de más de
    5 MB o de más de 4 000 píxeles de lado (DT-11) y manda una `X-Clave-Idempotencia` por archivo, que reutiliza al
    reintentar. Sin consentimiento: «{Nombre} no tiene autorización de uso de imagen. Pide a recepción que la registre.» y
    no hay botón. Mensajes claros para `LIMITE_DE_MULTIMEDIA`, `IMAGEN_NO_VALIDA`, 413 y 404. El mes sale de la API
    (`mesEnCurso`). _(prueba obligatoria, componentes)_ (HU-22, RNF-01)
29. **Alumno y apoderado.** En `/panel`, la cuenta `ALUMNO` suma «Mis fotos»: la galería por mes, con el nombre de quien
    subió cada foto, y la foto completa al tocarla. Sin fotos: «Todavía no hay fotos.». Sin consentimiento, además: «Para
    que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.». Sin botones de subir ni borrar (D-14).
    _(prueba obligatoria, componentes)_ (RN-19, D-14)
30. **Recepción.** En `/panel/alumnos/{id}`: quien tiene `REGISTRAR_INSCRIPCION_Y_COBRO` ve «Uso de imagen: autorizado» o
    «no autorizado» (con el origen y la fecha) y «Registrar autorización» o «Registrar revocación»; la revocación avisa
    antes «Se borrarán las N fotos de {nombre}. No se puede deshacer.». Quien tiene `VER_MULTIMEDIA` con celda `TODO` (el
    administrador) ve además «Fotos», con todas, subir y borrar, como el criterio 28. La secretaria no ve «Fotos».
    _(prueba obligatoria, componentes)_ (sección 2.1, DR-5, DR-6)

    *Nota:* la revocación la registra la secretaria, que no ve las fotos: su aviso no lleva el número y dice «Se borrarán
    todas las fotos de {nombre}. No se puede deshacer.». Quien sí las ve, el administrador, recibe el número, y con una o
    ninguna foto el aviso cambia («Se borrará la foto de {nombre}. No se puede deshacer.»; «{nombre} todavía no tiene
    fotos. Se retirará la autorización.»). Lo decide `avisoDeRevocacion` en la web.
31. **Flujo completo.** Una prueba E2E con Playwright: la secretaria registra la autorización de un alumno sin la casilla;
    el entrenador ingresa, abre a su alumno y sube una foto; el alumno ingresa y la ve en «Mis fotos»; otro entrenador no
    encuentra al alumno; el administrador la borra y el alumno ya no la ve. Sembrado por SQL (como DT-19 de 013).
    _(prueba obligatoria, E2E)_ (HU-22)
32. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 014»: tabla, estados, rutas, quién ve y quién
    borra, la subida en dos pasos, la tarea de limpieza, el inventario de escrituras del entrenador con sus cinco entradas
    y el cambio de `consentimientos`), la guía de Windows («Probar las fotos»), las líneas «Lo que todavía no trae» de la
    012 y la 013 en `docs/arquitectura.md` y `README.md`, y la nota de la 014 en `specs/backlog.md` (incluido lo pendiente
    de la 014b, la retención, los riesgos aceptados de esta spec y la deuda de las rondas). Las tres «Reglas para las
    historias siguientes» de esta spec van en `docs/arquitectura.md`: el inventario de escrituras, los archivos borrables y
    el consentimiento de imagen. La guía de uso es la guía de Windows (`docs/guia-local-windows.md`). _(revisor)_

### J. Agregados por el ataque

33. **Una subida descartada no deja archivos para siempre** (ataque ronda 1, F-1). Una fila que pasa de `SUBIENDO` a
    `DESCARTADA` (por la revocación del criterio 24, por la tarea del criterio 25 o por la propia subida) no queda con
    `archivos_borrados_en` anotado mientras su subida todavía pueda escribir archivos. Para eso (DT-27 del plan):
    - la subida no escribe ningún archivo si ya pasaron `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` (15) desde el `creado_en` de su
      fila (DT-22): borra lo que haya escrito y responde 500;
    - la revocación y la propia subida pueden borrar los archivos de una `DESCARTADA`, pero nunca anotan su
      `archivos_borrados_en`;
    - solo la tarea anota `archivos_borrados_en` de una `DESCARTADA`, y solo si su `creado_en` es anterior a «ahora» menos
      `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` más `MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS` (15; en total, 30 minutos), después de
      haber borrado sus dos archivos en esa misma vuelta. El margen es mayor que el tiempo máximo de una escritura del
      almacén.

    Si la subida escribe sus archivos después de que la fila se descartó, y su propio borrado falla o el proceso muere, una
    vuelta posterior de la tarea borra esos archivos. Al terminar esa vuelta no queda ningún archivo con la clave de una
    fila que no está `VISIBLE`. Pruebas con `RELOJ` fijo y fallos inyectados en el almacén (como
    `AlmacenDeFallosDePrueba`):
    - a) la revocación descarta la fila entre la reserva y el guardado; la subida escribe los dos archivos y su borrado
      falla. Al terminar, la fila sigue `DESCARTADA` con `archivos_borrados_en` nulo; una vuelta de la tarea a los
      29:59 minutos del `creado_en` no lo anota; una a los 30:01 borra los dos archivos y lo anota. Después de esa vuelta,
      el almacén no tiene archivos del alumno;
    - b) lo mismo cuando la tarea vence la fila (a los 15:01) mientras la subida está detenida antes de guardar;
    - c) el proceso muere después de escribir los archivos de una fila ya descartada (los archivos se escriben directo en
      el almacén con sus claves): la vuelta posterior a los 30 minutos los borra;
    - d) una subida cuyo guardado empieza a los 15:01 del `creado_en` no escribe nada y responde 500.

    _(crítico)_ (RNF-05, Ley 29733, DR-6; criterios 14 y 25)

## Casos límite

- **Alumno con dos entrenadores:** cada uno sube y ve solo las suyas; el alumno y el administrador ven todas; el límite
  del mes es uno solo para los dos (DR-2).
- **Entrenador reasignado o alumno que no renovó:** el entrenador deja de ver y de borrar lo que subió (DR-9); las fotos
  siguen para el alumno y el administrador.
- **Entrenador desactivado:** 401 desde la siguiente petición (002); sus fotos siguen visibles para el alumno y el
  administrador.
- **Menor que cumple 18:** el consentimiento que dio el apoderado sigue vigente hasta que se registre otro.
- **Revocación y nueva autorización:** las fotos borradas por la revocación no vuelven; desde la autorización se puede
  subir otra vez.
- **Formulario abierto al cambiar el mes:** la foto queda en el mes en que se reservó la fila (criterio 16).
- **Academia suspendida:** la tarea no la procesa; sus filas pendientes se limpian al reactivarla.
- **Alumno `INACTIVO`:** no es alumno de ningún entrenador (012); el administrador ve sus fotos, no sube (409
  `ALUMNO_INACTIVO`) y puede borrar; el alumno ve su galería (DR-4 de 011).
- **Foto de un cliente** (`CLIENTE`, sin pago confirmado): no hay subida (404); la foto del carnet es otra cosa (005, 008).

## Reglas de negocio aplicables

- HU-22 y RN-19: por alumno y por mes; formatos y límites; solo el alumno, el administrador y el entrenador que la subió;
  sin galerías públicas ni por clase; consentimiento de imagen del apoderado para los menores.
- Sección 2.1: suben el administrador y el entrenador; ven el administrador, el entrenador (las que sube) y el alumno (las
  suyas); la secretaria no.
- D-07 y DR-7 de 005: el consentimiento `IMAGEN` es evidencia con fecha, IP y versión; la casilla de la inscripción es
  opcional.
- D-14: el panel del alumno es de solo lectura. D-21: archivos detrás de `AlmacenArchivos`. D-23 y D-28: cada academia
  aparte.

## Reglas para las historias siguientes

Para documentar en `docs/arquitectura.md` (criterio 32):

- **Inventario de escrituras del entrenador:** hoy son cinco (criterio 7). La 019 suma las suyas en su spec, con el mismo
  cambio a la prueba protegida de 012.
- **Archivos borrables:** un archivo que se borra pasa por una fila con estado y `archivos_borrados_en`, y la tarea de
  limpieza reintenta el borrado; ningún archivo se sirve sin comprobar en la base que su fila está visible para la sesión.
- **Consentimiento de imagen:** quien use la imagen de un alumno (por ejemplo, certificados con foto) mira el vigente con
  la misma regla (DT-12).

## Contrato

- **Endpoints** (todos con `Cache-Control: no-store`):
  - `POST /api/multimedia/alumnos/{id}` ← JPEG o PNG (hasta 5 242 880 bytes) y `X-Clave-Idempotencia` → 201 o 200
    `{ multimedia }`. Errores: 400 `IMAGEN_NO_VALIDA` y `SOLICITUD_INVALIDA`, 401, 403, 404, 409
    `SIN_CONSENTIMIENTO_DE_IMAGEN`, `LIMITE_DE_MULTIMEDIA`, `CLAVE_YA_USADA`, `SUBIDA_EN_CURSO` y `ALUMNO_INACTIVO`, 413.
  - `GET /api/multimedia/alumnos/{id}` → 200 `multimediaDelAlumnoSchema`. Errores: 401, 403, 404.
  - `GET /api/multimedia/{id}/archivo` y `GET /api/multimedia/{id}/miniatura` → 200 `image/jpeg`. Errores: 401, 403, 404.
  - `DELETE /api/multimedia/{id}` → 204. Errores: 400, 401, 403, 404.
  - `GET /api/mi-panel/multimedia` → 200 `miMultimediaSchema`; `GET /api/mi-panel/multimedia/{id}/archivo` y
    `.../miniatura` → 200 `image/jpeg`. Errores: 401, 403, 404.
  - `GET /api/alumnos/{id}/consentimiento-imagen` → 200 `consentimientoImagenSchema`. Errores: 401, 403, 404.
  - `POST /api/alumnos/{id}/consentimiento-imagen` ← `{ aceptado }` → 201 o 200 `{ vigente }`. Errores: 400, 401, 403, 404.
- **Eventos:** ninguno. Sin correos.
- **Permisos:** `SUBIR_MULTIMEDIA` (`TODO` y `SUS_ALUMNOS`), `VER_MULTIMEDIA` (`TODO`, `LOS_QUE_SUBE` y `PROPIO`; hoy sin
  rutas) y `REGISTRAR_INSCRIPCION_Y_COBRO`. Sin cambios en `MATRIZ_PERMISOS`.
- **Auditoría:** `MULTIMEDIA_ELIMINADA` y `CONSENTIMIENTO_IMAGEN_REGISTRADO` (criterios 21 y 24). La subida no se audita:
  la fila guarda quién y cuándo (DR-4).
- **Tarea programada:** `LimpiezaMultimediaTarea`, cada 15 minutos (criterio 25).

## Cambios al modelo de datos

- Migración `<marca>_multimedia`: tipos `tipo_multimedia` y `estado_multimedia`; tabla `multimedia` con sus llaves,
  únicos, `CHECK`, trigger, índices, RLS y privilegios (criterio 1); cambios en `consentimientos` (criterio 2); modelos en
  `schema.prisma`. `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` suman los privilegios de `multimedia`.
- Sin datos que migrar: los consentimientos existentes quedan como están (origen `INSCRIPCION`).

## Fuera de alcance

- **Videos (014b, DR-1):** subida de MP4, su recodificación para quitar la ubicación, su reproducción por rangos y la
  interfaz `AlmacenArchivos` con flujos en lugar de `Buffer`. Se especifica en su propia carpeta junto con la elección del
  hosting (D-21), con la dependencia nueva (ffmpeg) aprobada entonces y el tope de tamaño y duración que se fije.
- Que el alumno o el apoderado suban, borren o autoricen desde el panel (D-14).
- Galerías por clase, compartir fotos o enlaces públicos (RN-19).
- Restaurar una foto borrada; descargar todas las fotos de un mes en un archivo.
- Borrado automático por antigüedad (DR-8): va con la política de retención pendiente antes de producción (DR-18 de 005).
- Registrar quién mira cada foto (como DR-8 de 012).
- Un límite de peticiones propio (DT-14 de 006).

## Impacto en especificaciones anteriores

- **012 (criterio 9, prueba protegida, A1):** `PERMITIDAS_AL_ENTRENADOR` suma las dos escrituras (criterio 7).
- **005 (criterio 1, prueba protegida, A3):** `backend/test/integracion/inscripciones/tablas.test.ts` pasa
  `consentimientos.solicitud_id` a `obligatoria: false` y suma `registrado_por` nula, con la nota en la cabecera. El
  criterio 14 de 005 no cambia: la inscripción sigue guardando una fila por tipo aceptado, con su solicitud.
- **001, 005 y 009 (listas exactas, A2):** las pruebas que fijan las tablas de `public`, los privilegios de
  `aquagestion_app`, los tipos y un sembrador por tabla con `academia_id` suman `multimedia` y sus dos tipos, con la nota
  en la cabecera y sin quitar nada: `backend/src/infraestructura/prisma/privilegios-app.test.ts`,
  `scripts/test/rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts` y
  `scripts/test/integracion/migraciones.test.mjs`. El test-writer comprueba antes si otra prueba protegida fija las
  columnas de `consentimientos`, la lista de `PREFIJOS_SIN_HEAD`, las rutas del lector binario o las tareas programadas;
  si la fija, para y avisa al orquestador.
- **005b, 007b, 008b y 010a (lector binario):** `esSubidaDeImagen` suma la ruta de la subida, con su permiso; las rutas
  anteriores no cambian. Sus pruebas se corren por archivo.
- **011:** sin cambios en la prueba protegida del criterio 15; el panel suma «Mis fotos» (criterio 29), sin acciones.
- **012 y 013 (web, sin pruebas protegidas):** la ficha del entrenador y la de recepción suman sus secciones (criterios 28
  y 30); sus pruebas de componentes se ajustan.

## Riesgos aceptados

- **Archivos sin fila después de una caída en el peor momento:** si la base no responde ni para releer (criterio 14), un
  archivo puede quedar en el almacén sin fila que lo nombre. Nunca se sirve (no hay ruta sin fila) y la reserva previa de
  la fila hace que casi siempre la tarea lo encuentre. Barrer el almacén entero pide listar archivos, que la interfaz no
  tiene: se decide con el hosting (D-21).
- **Reasignación de la clase a la vez que una subida:** como DT-6 de 013, la segunda transacción vuelve a comprobar «sus
  alumnos», pero una reasignación confirmada en el mismo instante puede dejar la foto subida por quien era el entrenador
  un momento antes. Él deja de verla en la siguiente petición.
- **Fotos en el celular del entrenador:** `no-store` y el cierre de sesión de 002 lo mitigan; las capturas de pantalla no
  se pueden impedir.
- **Imágenes re-descargadas en cada visita** (`no-store`): más tráfico a cambio de no dejar fotos de menores en cachés.
- **Sin límite de peticiones propio:** como el resto de la API con sesión (DT-14 de 006).

## Decisiones

- Las decisiones técnicas (DT-1 a DT-28) están en «Decisiones» de [`plan.md`](plan.md), cada una con su alternativa; el
  orquestador aceptó DT-1 a DT-19 el 30/11/2026, junto con el riesgo aceptado de los archivos sin fila. DT-20 a DT-26 se
  decidieron ese mismo día, durante la implementación; DT-27, con el criterio 33 de la ronda 1, y DT-28, durante la
  revisión. Las decisiones del
  responsable (DR-1 a DR-9) y los cambios a pruebas protegidas (A1 a A3) están en «Resueltas».
- Resuelto por los documentos, sin pregunta:
  - suben el administrador y el entrenador (matriz, «Subir fotos y videos»), no la secretaria ni el alumno;
  - otro entrenador del mismo alumno **no** ve las fotos que no subió (RN-19: «el entrenador que los subió»; matriz: «los
    que sube»);
  - la secretaria no ve las fotos (matriz) y el Superadmin tampoco (D-29);
  - no hay galerías por clase ni públicas (RN-19, HU-22);
  - el consentimiento de imagen es una fila de `consentimientos` con fecha, IP y versión (D-07), y la casilla de la
    inscripción es opcional (DR-7 de 005).

## Preguntas abiertas

Ninguna. Las nueve preguntas de negocio (P1 a P9) quedaron resueltas: ver «Resueltas».

## Resueltas

Decisiones del responsable. Bryan aprobó la propuesta de cada pregunta el 30/11/2026, junto con la partición en 014a y
014b.

- **DR-1 (pregunta P1). Videos y tamaños.** HU-22 pide MP4 de hasta 200 MB, pero el video de un celular lleva la ubicación
  GPS y quitarla exige recodificarlo con una herramienta nueva (ffmpeg), fuera de D-25; guardar videos grandes depende del
  hosting (D-21). **Decidido por Bryan el 30/11/2026 (la propuesta):** la 014a trae solo fotos (JPG o PNG de hasta 5 MB;
  la web achica las más grandes antes de subirlas); los videos van en una 014b, que se especifica junto con la elección
  del hosting, recodificados para quitar la ubicación y con un tope que se fija entonces. Alternativas descartadas: (a)
  videos ya en la 014, guardados tal como se suben (con su ubicación) hasta 200 MB; (b) no hay videos en el MVP.
  _(«Entregas»; criterio 10 c; «Fuera de alcance»; DT-11, DT-19.)_
- **DR-2 (pregunta P2). Cuántas fotos por alumno y mes.** **Decidido por Bryan el 30/11/2026 (la propuesta):** 20 por
  alumno y mes, sumando a todos los que suben. Alternativa descartada: 20 por cada entrenador, o sin límite.
  _(Definición «Límite del mes»; criterio 12.)_
- **DR-3 (pregunta P3). A qué mes va una foto.** **Decidido por Bryan el 30/11/2026 (la propuesta):** al mes en que se
  sube, en hora de Lima; el 1 de diciembre ya no se puede subir a noviembre. Alternativa descartada: dejar elegir el mes
  anterior durante los primeros 5 días del mes. _(Definición «Archivo multimedia»; criterio 16; DT-10.)_
- **DR-4 (pregunta P4). Quién borra y qué queda.** **Decidido por Bryan el 30/11/2026 (la propuesta):** el entrenador
  borra las suyas mientras el alumno sea suyo, y el administrador cualquiera; la familia no borra desde el panel (D-14) y
  se lo pide al administrador; el archivo se borra de verdad y queda en auditoría quién borró y cuándo; subir no se
  audita, porque la foto ya guarda quién y cuándo. Alternativas descartadas: solo el administrador borra; o nadie borra.
  _(Definición «Quién borra un archivo»; criterios 21 y 22; «Contrato».)_
- **DR-5 (pregunta P5). Sin consentimiento de imagen.** **Decidido por Bryan el 30/11/2026 (la propuesta):** no se sube
  ninguna foto de un alumno sin autorización de uso de imagen, sea menor o adulto (la casilla de la inscripción); si no la
  marcó, o si quiere retirarla, la secretaria o el administrador registran la autorización o la revocación en la ficha,
  después de que la familia firme el papel en recepción. Cambia la tabla de consentimientos de la 005 (A3). Alternativas
  descartadas: (a) no pedirla a los adultos; (b) solo la casilla de la inscripción, sin forma de autorizar ni de retirar
  después. _(Definición «Consentimiento de imagen vigente»; criterios 2, 11, 23, 24 y 30.)_
- **DR-6 (pregunta P6). Fotos al retirar la autorización.** **Decidido por Bryan el 30/11/2026 (la propuesta):** se borran
  todas las fotos de ese alumno en el mismo momento, con un aviso antes. Alternativa descartada: conservarlas y solo
  impedir subir nuevas. _(Criterios 24 y 30.)_
- **DR-7 (pregunta P7). Qué ve el apoderado y cuándo.** **Decidido por Bryan el 30/11/2026 (la propuesta):** todas las
  fotos de su alumno, también las del mes en curso, apenas se suben, con el nombre de quien las subió. Alternativa
  descartada: solo las de meses ya terminados. _(Criterios 18 y 29.)_
- **DR-8 (pregunta P8). Cuánto tiempo se guardan.** **Decidido por Bryan el 30/11/2026 (la propuesta):** mientras exista el
  alumno, sin borrado automático por ahora; el plazo se decide junto con la política de retención pendiente antes de
  producción (DR-18 de 005). Alternativa descartada: borrarlas automáticamente, por ejemplo 12 meses después de que el
  alumno deje de estar activo. _(«Fuera de alcance».)_
- **DR-9 (pregunta P9). El entrenador que deja de tener al alumno.** La matriz dice «los que sube» y `CLAUDE.md` dice que
  el entrenador solo ve a sus alumnos. **Decidido por Bryan el 30/11/2026 (la propuesta):** ve y borra las que subió solo
  mientras el alumno siga en una de sus clases; si se cambia de horario o no renueva, deja de verlas, y el alumno y el
  administrador las siguen viendo. Alternativa descartada: seguir viendo para siempre las que subió. _(Definición «Quién
  ve un archivo»; criterios 4 y 21; «Casos límite».)_

**Cambios a pruebas protegidas.** A1, A2 y A3, aprobados por Bryan el 30/11/2026.

- **A1 (criterio 7). Aprobado por Bryan el 30/11/2026.** El inventario de escrituras del entrenador (criterio 9 de 012) suma `POST /api/multimedia/alumnos/:p`
  y `DELETE /api/multimedia/:p`. Es inevitable: HU-22 y la matriz le dan al entrenador la subida, y la prueba existe para
  fallar cuando aparece una escritura; la 012 ya lo anticipaba. Alternativa descartada: rutas separadas para el
  administrador y el entrenador, que sumarían cuatro entradas, dos de ellas que el guard deja pasar y la celda rechaza.
- **A2 (criterio 1). Aprobado por Bryan el 30/11/2026.** Las cuatro listas exactas de «Impacto en especificaciones anteriores» suman `multimedia` y sus dos
  tipos, sin quitar nada, como hizo la 013.
- **A3 (criterio 2). Aprobado por Bryan el 30/11/2026, con DR-5.** `tablas.test.ts` de 005 pasa
  `consentimientos.solicitud_id` a nula y suma `registrado_por`. Alternativa descartada: guardar la autorización de
  recepción colgada de la última solicitud del alumno, sin tocar la prueba, lo que haría pasar por evidencia de la
  inscripción algo que no lo es.
