# 022 · Logo de la academia

- **Historias y requerimientos:** D-22 (el nombre, el teléfono y el logo de la academia se leen de la configuración, sin
  tocar el código), D-23 (cada academia tiene su propia identidad visual y nunca ve los datos de otra), D-29 (el
  Superadmin no ve los datos internos de las academias), D-21 y D-25 (`AlmacenArchivos` y `sharp`), D-27 (nombre corto en
  la dirección pública), matriz de permisos 2.1 («Configurar planes, horarios y aforo»: solo el administrador; permiso
  `CONFIGURAR_ACADEMIA` de la 003), RN-22 y RNF-06 (auditoría de los cambios de configuración). Los requerimientos v1.4 no
  tienen una HU del logo: el pedido sale de D-22.
- **Decisiones anteriores que se respetan:** DR-5 de 003 (el logo se dejó para después de `AlmacenArchivos`), DR-3 y DR-10
  de 021 (marca por academia: logo y nombre; el logo va en esta historia; el lugar quedó listo en `MarcaAcademia` y
  `Distintivo`, criterios 31 y 121 de 021), DR-8 de 021 (el ticket impreso no cambia), DR-4 de 001 (una academia
  suspendida responde 403 en sus rutas públicas), criterios 34 a 37 de 005 y 22 a 27 de 008b (lector binario,
  validación y recodificación de imágenes, guardar primero y borrar lo anterior después de confirmar).
- **Ruta crítica:** en parte. Suma una entrada pública nueva y una subida de archivos que se sirven sin sesión, con
  aislamiento entre academias y un permiso de un solo rol. La parte de pantallas no es crítica.
- **Estado:** aprobada por Bryan el 16/12/2026, con las propuestas de PQ-1 a PQ-7 (al final). La 022a está unida a `main` (PR 60, 17/12/2026); la 022b (carnet y ticket) está construida, en PR (pendiente de unirse a `main`).

## Objetivo

Hoy todas las academias se ven con el mismo distintivo genérico (un cuadro aqua con una ola). Con esta historia, el
administrador de cada academia sube el logo de su academia desde Configuración, y el logo aparece en la cabecera del
panel, en las páginas públicas de su academia (inscripción, consulta y seguimiento) y en su página de ingreso. Lo puede
cambiar o quitar cuando quiera; sin logo, todo sigue como hoy.

El logo es, como el nombre y el teléfono, información pública de la academia: cualquiera que conozca su nombre corto lo
puede ver. Lo que se protege es que **nadie más que el administrador de esa academia lo cambie**, que la imagen guardada
sea siempre una imagen limpia generada por el servidor y que la dirección pública **no sirva ningún otro archivo**: ni
fotos, ni comprobantes, ni multimedia, ni el logo de otra academia por otro camino.

## Definiciones

- **Logo vigente:** el que tiene la academia en `logos_academia` (criterio 1), o ninguno.
- **Versión:** un UUID nuevo por cada logo guardado. Forma parte de la clave del archivo y de la `ETag` de la dirección
  pública. No es el id de la academia ni la clave del almacén.
- **Dirección pública del logo:** `GET /api/a/{nombreCorto}/logo` (criterio 14).
- **Entrega 022a:** criterios 1 a 30 y 34 a 36. **Entrega 022b:** criterios 31 a 33, solo si Bryan la aprueba (PQ-1).

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_. Justificación por grupo:

- **Aislamiento entre academias (1 a 3, 6, 11 a 13, 15):** el logo es por academia; una escritura con la sesión de A no
  puede tocar el logo de B, y la RLS lo vuelve a comprobar. La clave del archivo queda atada a la academia en la base.
- **Permisos y datos sensibles (4, 12, 13):** solo el administrador cambia, quita o consulta el logo desde la
  configuración; secretaria, entrenador, alumno y Superadmin no (matriz 2.1, D-29).
- **Entradas públicas (5, 7, 8, 14 a 20):** la imagen la sube una persona y la sirve una dirección sin sesión. Se valida el
  tipo real, el tamaño y las dimensiones; se vuelve a codificar para quitar metadatos y cualquier contenido extra; la
  dirección no acepta claves ni rutas del cliente, no se puede recorrer y respeta la suspensión de la academia.
- **Auditoría (10, 12):** el cambio de la identidad pública de la academia queda con quién y cuándo, como los demás cambios
  de configuración (003).
- **Concurrencia (9):** dos cambios a la vez no dejan una referencia a un archivo que no existe.

No son críticos: la sección de Configuración (21 a 23), cómo se dibuja la marca (24 a 29), la 022b (31 a 33) y la
documentación. Llevan _(prueba obligatoria)_ donde se indica; las escribe quien implementa.

## Criterios de aceptación

### A. Datos (022a)

1. **Tabla `logos_academia`.** Una migración crea la tabla con `academia_id` (llave primaria y llave foránea a
   `academias`), `clave` (texto, nulo), `version` (UUID, nulo), `ancho` y `alto` (enteros, nulos), `bytes` (entero,
   nulo), `actualizado_en` (fecha y hora con zona) y `actualizado_por` (nulo, llave compuesta `(academia_id,
   actualizado_por)` → `usuarios (academia_id, id)`). Una fila por academia como mucho; una fila con `clave` nula es una
   academia sin logo. RLS activada y forzada, con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001
   (`academia_id = app_academia_actual()`); en contexto de plataforma no devuelve filas. `aquagestion_app` recibe solo
   `SELECT`, `INSERT` y `UPDATE` (sin `DELETE`), y `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` se amplían igual.
   _(crítico)_ (D-23, DT-1)
2. **Invariantes en la base** (valen también para el dueño de las tablas). `CHECK`: o todas las columnas del logo
   (`clave`, `version`, `ancho`, `alto`, `bytes`) son nulas, o ninguna; `clave` es exactamente
   `'academias/' || academia_id || '/logo/logo-' || version || '.png'`; `ancho` y `alto` van de 1 a 512; `bytes` es
   mayor que 0. Una fila que apunte a un archivo de otra academia, o a una foto o comprobante de la misma, no se puede
   escribir. _(crítico)_ (DT-1)
3. **Lo que no cambia.** `GET /api/a/{nombreCorto}`, `GET /api/mi-academia`, `GET` y `PATCH /api/configuracion` y las rutas
   de la plataforma responden exactamente lo mismo que hoy (las pruebas protegidas de 001, 003, 005 y 023 que fijan sus
   campos no se tocan). `PATCH /api/configuracion` con `logo` sigue respondiendo 400. Una fila con clave `logo` en
   `configuraciones` (la que siembra la prueba de la 003) se sigue ignorando y no se usa como logo. `MATRIZ_PERMISOS` no
   cambia. _(crítico)_ (DT-2, DT-13)

### B. Subir o cambiar el logo: `PUT /api/configuracion/logo` (022a)

4. **Quién puede.** Con sesión de una academia `ACTIVA` y el permiso `CONFIGURAR_ACADEMIA` (solo `ADMIN`). La
   secretaria, el entrenador y el alumno reciben 403 `SIN_PERMISO`; sin sesión, o con solo la cookie del Superadmin, 401
   `NO_AUTENTICADO`; con el cambio de contraseña pendiente o la academia suspendida, el mismo 403 que las demás rutas de
   academia. En todos esos casos el cuerpo no se lee (la conexión se cierra) y no se escribe, no se guarda ningún archivo
   ni se audita. La academia sale siempre de la sesión: `?academiaId=`, `?nombreCorto=`, cabeceras inventadas
   (`X-Academia-Id`) o un cuerpo distinto no cambian a qué academia se escribe. El administrador de A nunca cambia el logo
   de B. _(crítico)_ (matriz 2.1, D-23, D-29)
5. **Orden de las comprobaciones** (la primera que falla decide). (a) Sesión, academia activa, contraseña y permiso, sin
   leer el cuerpo (criterio 4). (b) Tipo y codificación: el tipo de `Content-Type`, sin parámetros, debe ser `image/jpeg`
   o `image/png`, y `Content-Encoding` debe faltar o ser `identity`; si no, 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo.
   (c) Tamaño: más de 5 242 880 bytes responde 413 `CARGA_EXCESIVA`; un `Content-Length` mayor se rechaza sin leer nada, y
   sin `Content-Length` el cuerpo deja de leerse al pasar el límite; exactamente 5 242 880 sigue. (d) Actor vigente: un
   administrador desactivado entre la sesión y la escritura responde 401. (e) Imagen (criterio 6). Es el mismo lector
   binario de la 005b y la 008b, con el permiso `CONFIGURAR_ACADEMIA` para esta ruta. Esta ruta no cuenta en
   `LIMITES_PUBLICOS`. _(crítico)_ (PQ-2, DT-5)
6. **Validación de la imagen.** 400 `IMAGEN_NO_VALIDA`, con el mismo cuerpo `{ codigo, mensaje }` en todos los casos y sin
   escribir, guardar ni auditar, si: el cuerpo está vacío; su firma no es la del tipo declarado (JPEG `FF D8 FF`; PNG
   `89 50 4E 47 0D 0A 1A 0A`); `sharp` no lo decodifica (también una imagen cortada) o lo reconoce como otro formato;
   un lado mide menos de 100 o más de 8000 píxeles, o tiene más de 40 megapíxeles, tal como vienen en el archivo. Los
   límites incluyen el borde. Quedan fuera, entre otros: SVG (también declarado como `image/png` o con firma PNG delante),
   GIF, WebP, AVIF, HEIC, BMP, ICO, TIFF y PDF. Los límites salen de `packages/contratos/src/logo.ts` y los usan la API y la
   web. _(crítico)_ (PQ-2, DT-4, DT-5)
7. **Recodificación.** Lo guardado nunca es el archivo subido: es un PNG nuevo generado por `sharp` con la orientación
   aplicada, de como mucho 512 píxeles en su lado mayor (sin agrandar), en sRGB de 8 bits por canal, **con la
   transparencia conservada** y **sin metadatos**: nada de EXIF (ni coordenadas GPS), XMP, perfil ICC, comentarios ni
   fragmentos de texto del PNG (`tEXt`, `iTXt`, `zTXt`). De una imagen con varios cuadros (PNG animado) queda solo el
   primero. Los bytes que vengan después del final de la imagen (un archivo «políglota» con HTML, JavaScript o ZIP
   pegado) no llegan al archivo guardado. _(crítico)_ (PQ-2, DT-3)
8. **Guardar primero y borrar después.** El archivo recodificado se guarda, fuera de toda transacción, con una clave nueva
   `academias/{academiaId}/logo/logo-{version}.png` generada por el servidor. Luego, una transacción de la academia toma el
   actor vigente y la fila de `logos_academia` de la academia (creándola si no existe, criterio 9), lee la clave anterior,
   guarda la nueva con su `version`, `ancho`, `alto`, `bytes`, `actualizado_en` y `actualizado_por`, y audita (criterio
   10). **Después de confirmar** se borra el archivo anterior, si había. Si la transacción rechaza ella misma (401 del actor
   vigente), se borra el archivo nuevo y la fila no cambia. Si la transacción falla con otro error (de la base, la conexión
   o el `COMMIT`), no se borra ningún archivo y la respuesta es 500 `ERROR_INTERNO`. Un borrado que falla deja un `warn`
   en el registro técnico con la academia y el tipo del error, nunca la clave ni la ruta, y la respuesta no cambia.
   **Invariante:** después de cualquier subida, la fila tiene `clave` nula o apunta a un archivo que existe. Puede quedar
   un archivo sin referencia (riesgos aceptados). _(crítico)_ (DT-6)
9. **Cambios a la vez.** Dos subidas simultáneas de la misma academia, o una subida y un «quitar» simultáneos, terminan
   con un único estado final, el de la última transacción confirmada: la fila apunta a un archivo que existe (o es nula),
   cada operación confirmada audita una sola vez y el archivo que quedó reemplazado se borra después de confirmar. La
   primera subida de una academia sin fila tampoco choca: dos primeras subidas a la vez responden 200 las dos, sin 500.
   Una subida de A y otra de B a la vez no se bloquean ni se mezclan. _(crítico)_ (DT-6)
10. **Auditoría de la subida.** Cada subida confirmada escribe una sola entrada `LOGO_ACADEMIA_ACTUALIZADO` en `auditoria`
    de la academia (entidad `logo_academia`, id de la entidad igual al id de la academia), con el actor, la IP,
    `datosAntes: { tieneLogo, ancho, alto }` (con `ancho` y `alto` nulos si no había) y `datosDespues: { tieneLogo: true,
    ancho, alto }`. Nunca guarda la imagen, la clave, la versión, el nombre del archivo subido, su tamaño original ni su
    tipo. Un rechazo no audita. _(crítico)_ (RN-22, RNF-06, PQ-7)
11. **Respuesta.** 200 con `respuestaLogoSchema` (estricto): `{ logo: { ancho, alto, actualizadoEn } }`, con `ancho` y
    `alto` del PNG guardado y `actualizadoEn` en ISO 8601. Sin id de la academia, clave, versión ni `bytes`.
    `Cache-Control: no-store`. _(crítico)_

### C. Quitar el logo: `DELETE /api/configuracion/logo` (022a)

12. **Quitar.** Mismos permisos, rechazos y origen de la academia que el criterio 4. Sin cuerpo (uno que venga se
    ignora). En una transacción: actor vigente, la fila con `FOR UPDATE`; si tiene logo, deja sus columnas en nulo
    (`actualizado_en` y `actualizado_por` se actualizan) y audita `LOGO_ACADEMIA_QUITADO` (entidad `logo_academia`,
    `datosAntes: { tieneLogo: true, ancho, alto }`, `datosDespues: { tieneLogo: false }`). Después de confirmar borra el
    archivo (un fallo deja un `warn`, como en el criterio 8). Responde 204 sin cuerpo y con `Cache-Control: no-store`.
    **Es idempotente:** sin logo (sin fila o con la fila en nulo) responde 204 sin escribir ni auditar, así que dos
    «quitar» seguidos dejan una sola auditoría. _(crítico)_ (PQ-3, PQ-7)

### D. Consultar el logo desde la configuración: `GET /api/configuracion/logo` (022a)

13. **Lectura para el administrador.** Mismos permisos y origen de la academia que el criterio 4. Responde 200 con
    `respuestaLogoSchema` admitiendo `logo: null` (`{ logo: null }` sin logo), con `Cache-Control: no-store`. No escribe
    ni audita. Con la sesión de A nunca responde datos del logo de B, ni con `?academiaId=` de B. `HEAD` responde como en
    las demás rutas de academia. _(crítico)_

### E. Dirección pública: `GET /api/a/{nombreCorto}/logo` (022a)

14. **Academia de la dirección.** Sin sesión (una cookie que venga se ignora y no cambia nada). El nombre corto se resuelve
    con `ResolverAcademiaPipe`, como las demás rutas públicas: uno con formato inválido o que no existe responde 404
    `ACADEMIA_NO_ENCONTRADA`; una academia suspendida, 403 `ACADEMIA_SUSPENDIDA`, también si la petición trae
    `If-None-Match` (criterio 17): el logo de una academia suspendida deja de servirse en ese momento. Mayúsculas y barra
    final se tratan como en las demás rutas públicas. _(crítico)_ (D-27, DR-4 de 001)
15. **Solo el logo vigente de esa academia.** Con logo, responde 200 con los bytes exactos del PNG guardado para esa
    academia. Sin logo, 404 `NO_ENCONTRADO` con cuerpo JSON. La ruta **no recibe ninguna clave, nombre de archivo, versión,
    id ni ruta** del cliente: el archivo sale solo de la fila de `logos_academia` leída con la academia del nombre corto, y
    el almacén vuelve a exigir la carpeta de esa academia. Por eso:
    - `/api/a/{nombreCorto}/logo/{cualquier cosa}`, `/logo.png`, `/logo/..`, `/logo/%2e%2e/…`, `/logo%2f..`,
      `/logo%5c..`, `/logo;x` y variantes responden como una ruta inexistente (404), sin leer ningún archivo;
    - la consulta (`?clave=`, `?v=`, `?academiaId=`, `?ruta=`) se ignora: el archivo servido es siempre el mismo;
    - con el nombre corto de A nunca sale el logo de B, ni una foto, un comprobante o un archivo de multimedia de A o de B.
    `POST`, `PUT`, `PATCH` y `DELETE` sobre esa dirección responden como una ruta inexistente. _(crítico)_ (D-23)
16. **Cabeceras de la imagen.** `Content-Type: image/png` (siempre, sin depender de lo que se subió),
    `X-Content-Type-Options: nosniff`, `Content-Disposition: inline; filename="logo.png"`, `Content-Length` correcto,
    `Cache-Control: no-cache` (el navegador puede guardarla, pero pregunta cada vez) y `ETag` fuerte `"{version}"`. La `ETag`
    no lleva el id de la academia ni la clave. Sin `Set-Cookie`. Se conservan las cabeceras de seguridad globales
    (`helmet`), incluida `Cross-Origin-Resource-Policy: same-origin`. `HEAD` responde las mismas cabeceras sin cuerpo.
    _(crítico)_ (DT-2, DT-14)
17. **Revalidación.** Con `If-None-Match` igual a la `ETag` vigente, 304 sin cuerpo y sin leer el archivo. Después de
    cambiar el logo, la `ETag` anterior responde 200 con el logo nuevo; después de quitarlo, 404. La `ETag` del logo de B
    pedida en la dirección de A no da 304. Así, un cambio o una suspensión se ven en la siguiente carga de cualquier
    página, sin esperar a que caduque nada. _(crítico)_ (DT-2)
18. **Límite por conexión.** Una regla nueva `logo` en `LIMITES_PUBLICOS`: `GET` (y `HEAD`, en el mismo contador) sobre
    `/{nombreCorto}/logo`, 120 por minuto por conexión, con la clave de conexión de la 005a y la 027. Cuenta cada petición
    antes de buscar la academia, también los 304 y los rechazos. Pasado el límite, 429 `DEMASIADAS_SOLICITUDES`. Las demás
    reglas no cambian. _(crítico)_ (DT-10)
19. **Archivo ilegible.** Si la fila apunta a un archivo que el almacén no puede leer, responde 404 `NO_ENCONTRADO` (la web
    muestra el distintivo genérico) y deja un `warn` con la academia y el tipo del error, sin la clave ni la ruta. Nunca un
    500 con detalles. _(crítico)_ (DT-11)
20. **Solo lectura.** La dirección pública no escribe en la base, no audita y no deja una línea por petición en el
    registro técnico. La lectura de la fila es una transacción corta de la academia sin bloqueos, y el archivo se lee
    después de cerrarla. _(crítico)_

### F. Web: Configuración (022a)

21. **Sección «Logo».** En `/panel/configuracion` (que ya es solo del administrador), una sección propia «Logo», fuera del
    formulario de la configuración: no cambia «Guardar cambios», ni el aviso de cambios sin guardar, ni las pruebas de la
    003 y la 023 sobre ese formulario. Muestra la vista previa del logo vigente (el cuadro del criterio 24) o, sin logo,
    el distintivo genérico con el texto «Tu academia todavía no tiene logo.». Lee `GET /api/configuracion/logo`.
    _(prueba obligatoria)_
22. **Subir.** `SelectorDeArchivo` «Elegir imagen» (`accept="image/jpeg,image/png"`) y, al elegir, una vista previa local
    con «Guardar logo» y «Cancelar». Antes de enviar, la web rechaza con un mensaje junto al campo un tipo distinto de
    JPEG o PNG («Elige una imagen JPG o PNG.») y un archivo de más de 5 MB («La imagen pesa más de 5 MB.»). Con la
    respuesta: 200 → «Logo guardado.» (`role="status"`) y la vista previa y la cabecera muestran el logo nuevo sin
    recargar (criterio 28); 400 → «La imagen no es válida. Sube un JPG o PNG de al menos 100 × 100 píxeles.»; 413 → el
    mensaje del peso; otros errores → el mensaje general con «Reintentar». El botón queda desactivado mientras envía. Un
    texto de ayuda dice: «JPG o PNG de hasta 5 MB. Se verá en un cuadro pequeño: un logo cuadrado y con fondo transparente
    se ve mejor.». _(prueba obligatoria)_ (PQ-2, PQ-5)
23. **Quitar.** Con logo, «Quitar logo» abre un diálogo de confirmación («¿Quitar el logo? Tu academia volverá a mostrar
    el distintivo genérico.», «Quitar» y «Cancelar»). Al confirmar, 204 → «Logo quitado.» y la vista previa y la cabecera
    vuelven al distintivo. _(prueba obligatoria)_ (PQ-3)

### G. Web: dónde se ve el logo (022a)

24. **El cuadro del logo.** `Distintivo` acepta el nombre corto de la academia. Con él, pide el logo con un objeto `Image`
    fuera del DOM (`/api/a/{nombreCorto codificado}/logo`, más `?v=` del criterio 28 si lo hay) y, **solo cuando carga**,
    dibuja en lugar del cuadro aqua un `img` decorativo (`alt=""`, sin rol) dentro de un cuadro del mismo tamaño (44 px
    `normal`, 56 px `grande`), con fondo de superficie blanca, el radio de la marca, sombra de relieve y el logo entero
    dentro (`object-contain`, sin recortar ni deformar). Mientras carga, si responde 404, 403, 429 o falla, el DOM es
    exactamente el de la 021 (las pruebas de `Distintivo` y `MarcaAcademia` de la 021 pasan sin cambios). Sin nombre corto
    no pide nada. _(prueba obligatoria)_ (DT-8, DT-9, PQ-5)
25. **El nombre se sigue viendo.** El logo no reemplaza el nombre de la academia ni «AquaGestión»: `MarcaAcademia` y los
    encabezados conservan su texto, sus roles y su nombre accesible. _(prueba obligatoria)_ (PQ-6)
26. **Dónde.** Muestran el logo: la cabecera del panel (`LayoutPanel`, todos los roles, también con el cambio de
    contraseña obligatorio), con el nombre corto de la sesión; la cabecera de `MarcoPublico` en el estado con datos
    (inscripción, consulta y seguimiento); y la tarjeta de `/a/{nombreCorto}/ingresar` en el estado con datos (cuadro
    `grande`). **No** lo muestran: `/`, el ingreso y las páginas de la plataforma (`PaginaAcademias` sigue con el
    distintivo genérico, D-29), la página no encontrada y los estados de carga, error, academia inexistente o suspendida.
    _(prueba obligatoria)_ (PQ-1, PQ-4)
27. **Sin peticiones de más.** El logo se pide con la imagen, no con `fetch`: las pruebas que cuentan las peticiones del
    marco (`MarcoPanel.test.tsx`, `InicioDeRecepcion.test.tsx`, `InicioDelEntrenador.test.tsx`, `PlataformaPeticiones`)
    no cambian. Las páginas de la plataforma no piden nada bajo `/api/a/`. _(prueba obligatoria)_ (DT-8)
28. **Al cambiarlo, se ve enseguida.** Después de guardar o quitar el logo, la web cambia en memoria un valor de versión
    (`actualizadoEn`, o un contador al quitar) que va como `?v=` en las peticiones del logo de esa pestaña, para que el
    navegador no reutilice la imagen anterior. Las demás sesiones ven el cambio en su siguiente carga de página
    (criterio 17). _(prueba obligatoria)_ (DT-12)
29. **Impresión y anchos.** El cuadro del logo mide lo mismo que el distintivo, así que la cabecera no se mueve al cargar
    ni cambia en los tres anchos; sigue sin imprimirse (`print:hidden` de la cabecera). El ticket impreso no cambia en la
    022a (DR-8 de 021). _(prueba obligatoria)_

### H. Pruebas y documentación (022a)

30. **Pruebas protegidas** de los criterios críticos, contra PostgreSQL real y un almacén en un directorio temporal: tabla,
    RLS y `CHECK` (1 y 2, también con el dueño de las tablas); contratos sin cambios (3); permisos por rol y origen de la
    academia (4, 12 y 13); orden de comprobaciones (5); imágenes inválidas, incluidos un SVG, un PNG con un SVG o HTML
    pegado, un GIF renombrado, una imagen cortada y los bordes de 99, 100, 8000 y 8001 píxeles (6); recodificación, con
    un PNG con transparencia, un JPEG con EXIF y GPS, un PNG con `tEXt` e ICC, un PNG animado y un JPEG con orientación 6
    (7); guardar primero y borrar después, con un almacén que falla al guardar y al borrar (8); concurrencia (9);
    auditoría (10 y 12); dirección pública, recorridos, consulta ignorada, cabeceras, 304 y suspensión (14 a 17); límite
    (18); archivo ilegible (19). Unitarias de la función de recodificación. Una E2E de Playwright: el administrador sube un
    logo (generado con `sharp` en la prueba), lo ve en su cabecera, en `/a/{nombreCorto}/inscripcion` y en el ingreso; lo
    quita y vuelve el distintivo. La semilla no trae logos.

### I. Carnet y ticket (022b, solo si se aprueba PQ-1)

31. **Carnet en PDF.** Con logo, el encabezado de la tarjeta del PDF (`carnet-pdf.ts`) lleva el logo a la izquierda del
    nombre de la academia, en un cuadro de 6 mm de alto con el logo entero dentro, y el nombre se acorta al ancho que
    queda. La fila se lee en la transacción del carnet y el archivo después de cerrarla (como la foto, DT-6 de 008); si no
    se puede leer, el PDF sale sin logo y queda un `warn`. `carnetSchema` no cambia. Sin logo, el PDF es el de hoy.
    _(prueba obligatoria)_
32. **Carnet en pantalla.** `VistaCarnet` muestra el cuadro del logo (criterio 24) junto al nombre de la academia, con el
    nombre corto de la sesión. Sin logo, como hoy. _(prueba obligatoria)_
33. **Ticket.** `PaginaTicket` muestra el logo (cuadro `normal`) encima del nombre de la academia, también al imprimir.
    Cambia DR-8 de 021 y solo se hace si Bryan lo aprueba. El JSON del ticket no cambia (pruebas protegidas de 007).
    _(prueba obligatoria)_ (PQ-1)

### J. Cierre (022a)

34. **Documentación.** `docs/arquitectura.md` suma «Lo que construye la historia 022a»: la tabla, las tres rutas de
    configuración, la dirección pública con su caché y su límite, la recodificación y dónde se ve el logo. El comentario de
    `Distintivo` y `MarcaAcademia` deja de decir «la historia 022 lo mostrará».
35. **Prueba de carga.** La nota de la 026c en el backlog suma la dirección del logo a la repetición de la medición.
36. **Calidad.** Lint, tipos y la suite completa en verde, también en Windows en la integración continua (`sharp` ya está).

## Casos límite

- Un administrador sube el mismo archivo dos veces seguidas (doble clic): las dos subidas se confirman, quedan dos
  auditorías y el resultado visible es el mismo (DT-7).
- Un PNG de 100 × 8000 píxeles: se acepta y se guarda de unos 6 × 512 (sin agrandar ni deformar); se ve como una línea
  delgada en el cuadro. La vista previa avisa al administrador antes de guardar (PQ-5).
- Una imagen de 300 × 300: se guarda de 300 × 300 (no se agranda).
- Un PNG con paleta y transparencia o en escala de grises: se guarda como PNG RGBA de 8 bits.
- Un JPEG CMYK: se convierte a sRGB.
- La academia se suspende con un logo: la dirección pública responde 403 y el logo deja de verse en la siguiente carga;
  al reactivarla vuelve, porque la fila no se toca.
- Un nombre corto que es una palabra reservada o con caracteres raros: 404, como hoy.
- Un administrador desactivado mientras sube: 401 y se borra el archivo nuevo.
- La fila de `configuraciones` con clave `logo` que haya quedado de pruebas: se ignora.
- Un proxy o navegador que guardó la imagen: con `no-cache` siempre pregunta antes de usarla.
- `If-None-Match: *` o con varias ETag: se responde según la norma HTTP (304 si alguna coincide con la vigente).

## Reglas de negocio aplicables

- **D-22:** el logo se lee de la configuración de la academia y se cambia sin tocar el código; sin logo, identidad
  genérica.
- **D-23:** cada academia tiene su propia identidad visual; ninguna ve ni cambia la de otra.
- **D-29:** el Superadmin no tiene estas rutas ni ve el logo en la plataforma (PQ-4).
- **Matriz 2.1 y `CONFIGURAR_ACADEMIA` (003):** solo el administrador configura la academia.
- **RN-22 y RNF-06:** los cambios de configuración quedan auditados.
- **DR-4 de 001:** una academia suspendida responde 403 en sus rutas públicas.

## Contrato

- **Esquemas** (`packages/contratos/src/logo.ts`, exportados en `index.ts`):
  - `LOGO_TIPOS` (`image/jpeg`, `image/png`), `LOGO_TAMANO_MAXIMO` (5 242 880), `LOGO_LADO_MINIMO` (100),
    `LOGO_LADO_MAXIMO` (8000), `LOGO_PIXELES_MAXIMOS` (40 000 000), `LOGO_LADO_GUARDADO` (512). Los cuatro primeros valen
    lo mismo que los de la foto (`fotos.ts`), porque el lector binario es el mismo (DT-5).
  - `logoAcademiaSchema`: `z.strictObject({ ancho: entero 1..512, alto: entero 1..512, actualizadoEn: fecha ISO })`.
  - `respuestaLogoSchema`: `z.strictObject({ logo: logoAcademiaSchema.nullable() })`. El `PUT` siempre trae `logo` no nulo.
- **Endpoints:**

  | Método y ruta | Permiso | Entrada | Salida |
  | --- | --- | --- | --- |
  | `GET /api/configuracion/logo` | `CONFIGURAR_ACADEMIA` | — | 200 `respuestaLogoSchema`, `no-store` |
  | `PUT /api/configuracion/logo` | `CONFIGURAR_ACADEMIA` | cuerpo binario `image/jpeg` o `image/png`, hasta 5 MB | 200 `respuestaLogoSchema`, `no-store` |
  | `DELETE /api/configuracion/logo` | `CONFIGURAR_ACADEMIA` | — | 204, `no-store` |
  | `GET` y `HEAD /api/a/{nombreCorto}/logo` | pública | `If-None-Match` opcional | 200 `image/png`, 304, 403, 404, 429 |

- **Errores:** `IMAGEN_NO_VALIDA` (400), `CARGA_EXCESIVA` (413), `NO_AUTENTICADO` (401), `SIN_PERMISO` (403),
  `ACADEMIA_SUSPENDIDA` (403), `ACADEMIA_NO_ENCONTRADA` (404), `NO_ENCONTRADO` (404), `DEMASIADAS_SOLICITUDES` (429),
  `ERROR_INTERNO` (500). Todos existen hoy.
- **Auditoría:** `LOGO_ACADEMIA_ACTUALIZADO` y `LOGO_ACADEMIA_QUITADO`, entidad `logo_academia`.
- **Eventos y correo:** ninguno.
- **Permisos:** sin cambios en `MATRIZ_PERMISOS`; el Superadmin no tiene rutas nuevas.

## Cambios al modelo de datos

- Tabla nueva `logos_academia` (criterios 1 y 2), con RLS activada y forzada, sus políticas, sus `CHECK` y los
  privilegios mínimos de `aquagestion_app` (`SELECT`, `INSERT`, `UPDATE`).
- `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` suman la tabla.
- Archivos nuevos en el almacén: `academias/{academiaId}/logo/logo-{version}.png`.
- Ningún cambio en `academias`, `configuraciones` ni en las tablas de la plataforma.

## Fuera de alcance

- El color por academia (DR-3 de 021, más adelante).
- Que el Superadmin ponga o vea el logo (PQ-4).
- El logo en correos (apagados, D-37), en el PDF del cierre de caja, en los reportes y en los certificados.
- Un favicon o un título de pestaña por academia.
- Recortar o editar el logo en la web; achicarlo en el navegador antes de subirlo.
- Formatos SVG, GIF, WebP, AVIF y HEIC (PQ-2, DT-4).
- Una tarea programada que borre archivos de logo sin referencia (riesgos aceptados).
- El nombre de la academia en tres líneas a 360 px en la cabecera (deuda (d) de la 021c): se revisa con el logo, pero
  solo si el cuadro del logo lo empeora; el cuadro mide lo mismo que el distintivo, así que no debería.

## Impacto en especificaciones anteriores

- **003:** no cambia el contrato de la configuración; la sección «Logo» va fuera de su formulario. Cierra la pregunta N5
  (DR-5 de 003).
- **021:** criterio 31 y 121: el lugar del logo se usa. `Distintivo` suma un parámetro opcional; sin él, su DOM no cambia.
  Si se aprueba la 022b con el ticket, cambia DR-8 de 021 (PQ-1).
- **005b y 008b:** el lector binario (`cuerpo-imagen.ts`) suma la ruta del logo con su permiso; las demás rutas siguen
  igual. La función de recodificación de la foto (`recodificarImagen`) no cambia su resultado (sus pruebas protegidas
  siguen igual).
- **005a y 027:** `LIMITES_PUBLICOS` suma la regla `logo`; las demás reglas no cambian.
- **026:** la repetición 026c mide también la dirección del logo.

## Riesgos aceptados

- **Archivos sin referencia.** Si falla un borrado o la confirmación es incierta, queda un PNG de como mucho 512 px en la
  carpeta de la academia, que nadie puede pedir (la dirección pública solo sirve el de la fila). Se acepta, como con la
  foto (005b); una limpieza puede venir con el hosting.
- **Un 404 en la consola** del navegador en las academias sin logo, en cada carga de página. Es cosmético; se acepta para
  no cambiar `GET /api/a/{nombreCorto}` ni `GET /api/mi-academia`, que fijan pruebas protegidas (DT-2).
- **Una pregunta más por carga de página** (normalmente un 304 sin cuerpo) en vez de una imagen que no caduca. Se acepta a
  cambio de que un cambio o una suspensión se vean enseguida.
- **Un logo ofensivo o ajeno** lo puede subir el administrador de su propia academia. Queda en la auditoría con quién y
  cuándo; el sistema no revisa el contenido de la imagen.
- **Doble subida:** sin clave de idempotencia, un doble clic deja dos auditorías con el mismo resultado visible. No mueve
  dinero, cupos ni asistencias (DT-7).
- **Un PNG de 512 px con fotos dentro** puede pesar varios cientos de KB. Se sirve con revalidación, así que se descarga
  una vez por navegador y cambio.

## Decisiones

Las DT están en `plan.md`.

- **DR-1 a DR-7 (PQ-1 a PQ-7), de Bryan el 16/12/2026:** aprobadas tal como se propusieron en «Preguntas abiertas». DR-1 deja la 022b aprobada, para después de la 022a.

## Preguntas abiertas

- **PQ-1. ¿Dónde se muestra el logo?** Propuesta: en la **022a**, la cabecera del panel (todos los roles), las páginas
  públicas de la academia (inscripción, consulta y seguimiento) y su página de ingreso. En una **022b** aparte y no
  crítica, el carnet (PDF y pantalla) y el ticket impreso; el ticket cambia DR-8 de 021, así que Bryan decide si entra.
  No se muestra en la plataforma del Superadmin, en `/`, en correos ni en el PDF del cierre de caja. Valor provisional:
  se construye la 022a; la 022b espera la respuesta.
- **PQ-2. ¿Qué formatos y qué tamaño?** Propuesta: JPG o PNG de hasta 5 MB y de 100 a 8000 píxeles por lado, los mismos
  límites que la foto del alumno (mismo lector y mismas validaciones). Se guarda como PNG de hasta 512 píxeles,
  conservando la transparencia y sin metadatos. **Sin SVG** (puede llevar scripts y referencias externas, y `pdfkit` no lo
  dibuja), ni GIF, WebP o HEIC.
- **PQ-3. ¿Se puede quitar el logo?** Propuesta: sí, con «Quitar logo» y una confirmación; la academia vuelve al
  distintivo genérico y queda en la auditoría.
- **PQ-4. ¿El Superadmin puede poner o ver el logo, por ejemplo al crear la academia?** Propuesta: no. Lo sube solo el
  administrador de cada academia, y la plataforma sigue con el distintivo genérico (D-29: el Superadmin administra las
  academias, no su contenido). Valor provisional: no.
- **PQ-5. ¿Qué forma tiene el cuadro?** Propuesta: un cuadro del mismo tamaño que el distintivo actual (44 px en la
  cabecera, 56 px en el ingreso), fondo blanco y el logo entero dentro, sin recortar. Un logo muy ancho se verá pequeño;
  la vista previa lo muestra antes de guardar y la ayuda recomienda uno cuadrado. Sin límite de proporción. Alternativa:
  un cuadro más ancho (hasta tres veces el alto), que mueve un poco la cabecera.
- **PQ-6. ¿El nombre de la academia se sigue mostrando junto al logo?** Propuesta: sí, siempre. Muchos logos no traen el
  nombre legible a 44 px, y el nombre es el texto que leen los lectores de pantalla.
- **PQ-7. ¿El cambio del logo queda en la auditoría?** Propuesta: sí, quién y cuándo lo cambió o lo quitó, con sus
  dimensiones, sin guardar la imagen; igual que los demás cambios de configuración (003).
