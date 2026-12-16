# 022 · Plan técnico

Entregas: **022a** (criterios 1 a 30 y 34 a 36; en parte crítica) y **022b** (criterios 31 a 33; no crítica, solo si
Bryan la aprueba en PQ-1). Este plan detalla la 022a; la 022b se describe al final.

## Módulos afectados

- `backend/prisma/migrations/<marca>_logos_academia/`: tabla, `CHECK`, RLS, políticas y privilegios.
- `backend/src/infraestructura/prisma/` (`PRIVILEGIOS_APP`) y `scripts/lib/rol-app.mjs`: la tabla nueva.
- `packages/contratos/src/logo.ts` (nuevo) e `index.ts`: constantes y esquemas del contrato.
- `backend/src/comun/http/recodificar-imagen.ts`: `recodificarLogo` (nueva) y una validación común con
  `recodificarImagen`, sin cambiar lo que esta devuelve.
- `backend/src/comun/http/cuerpo-imagen.ts`: `esSubidaDeLogo` y el permiso `CONFIGURAR_ACADEMIA` para esa ruta.
- `backend/src/modulos/configuracion/`: `logo.controller.ts`, `logo.service.ts` (subir, quitar, leer) y su registro en el
  módulo; acciones de auditoría.
- `backend/src/modulos/academias/`: la ruta pública `GET /api/a/{nombreCorto}/logo` (en `academia-publica.controller.ts` o
  un controlador propio) y la regla `logo` en `limite-inicio-sesion.ts`.
- `frontend/src/componentes/`: `Distintivo.tsx`, `MarcaAcademia.tsx`, `TarjetaCentrada.tsx` y un hook
  `useLogoDeAcademia` (o `lib/logo.ts`) con la versión en memoria del criterio 28.
- `frontend/src/modulos/panel/LayoutPanel.tsx`, `frontend/src/componentes/MarcoPublico.tsx`,
  `frontend/src/modulos/sesion/PaginaIngresarAcademia.tsx`.
- `frontend/src/modulos/configuracion/`: `SeccionLogo.tsx`, `DialogoQuitarLogo.tsx`, `api.ts` y `hooks.ts`.
- `e2e/`: la prueba del logo.
- 022b: `backend/src/modulos/alumnos/pdf/carnet-pdf.ts`, `alumnos/carnet.service.ts`,
  `frontend/src/modulos/carnet/VistaCarnet.tsx`, `frontend/src/modulos/pagos/PaginaTicket.tsx`.

## Diseño

### Subida (`PUT /api/configuracion/logo`)

1. El middleware de las rutas de academia deja la sesión (401, academia suspendida y cambio de contraseña pendiente
   responden sin leer el cuerpo).
2. El lector binario reconoce la ruta (`esSubidaDeLogo`: `PUT` y `/configuracion/logo`, sin distinguir mayúsculas ni
   barra final) y exige `CONFIGURAR_ACADEMIA`; sin él, cierra la conexión y deja que el guard responda 403. Luego tipo,
   codificación y tamaño, como hoy.
3. `LogoService.subir(sesion, cuerpo, tipo, ip)`:
   - una lectura corta (`conAcademia`) comprueba el actor vigente, sin bloqueos;
   - fuera de transacción, `recodificarLogo(cuerpo, tipo)` valida y devuelve `{ png, ancho, alto }`;
   - `version = randomUUID()`; `almacen.guardar(academiaId, 'academias/{academiaId}/logo/logo-{version}.png', png,
     'image/png')`;
   - transacción (`conAcademia`): `bloquearActorVigente`; `INSERT INTO logos_academia (academia_id, actualizado_en)
     VALUES (…) ON CONFLICT (academia_id) DO NOTHING`; `SELECT … FOR UPDATE` de la fila; `UPDATE` con la clave nueva;
     auditoría `LOGO_ACADEMIA_ACTUALIZADO`; devuelve la clave anterior y lo que se responde;
   - después de confirmar, `almacen.borrar` de la clave anterior (un fallo, `warn`);
   - si la transacción rechaza ella misma (401), `almacen.borrar` de la nueva; con otro error, no se borra nada y la
     respuesta es 500 (DT-6).
4. Respuesta 200 con `respuestaLogoSchema`.

### Quitar (`DELETE /api/configuracion/logo`)

Transacción: `bloquearActorVigente`, `SELECT … FOR UPDATE` de la fila; si tiene `clave`, `UPDATE` a nulos y auditoría
`LOGO_ACADEMIA_QUITADO`. Después de confirmar, `almacen.borrar` de la clave anterior. 204. Sin fila o sin clave: 204 sin
escribir.

### Lectura del administrador (`GET /api/configuracion/logo`)

Lectura en una transacción de la academia sin bloqueos. `{ logo: null }` o `{ logo: { ancho, alto, actualizadoEn } }`.

### Dirección pública (`GET /api/a/{nombreCorto}/logo`)

1. `LIMITES_PUBLICOS` cuenta la petición (regla `logo`, `GET`, `/^\/[^/]+\/logo\/?$/i`, 120 por minuto). `HEAD` entra en
   el mismo contador, como en las lecturas de hoy.
2. `ResolverAcademiaPipe`: 404 o 403.
3. `conAcademia(academia.id, tx => SELECT clave, version FROM logos_academia WHERE academia_id = …)` (RLS además).
   Sin `clave`: 404 `NO_ENCONTRADO`.
4. Si `If-None-Match` coincide con `"{version}"`: 304 con `ETag` y `Cache-Control`, sin leer el archivo.
5. Después de cerrar la transacción, `almacen.leer(academia.id, clave)`. Si falla: `warn` y 404.
6. 200 con el `Buffer`, `Content-Type: image/png`, `Content-Length`, `ETag`, `Cache-Control: no-cache`,
   `X-Content-Type-Options: nosniff` y `Content-Disposition: inline; filename="logo.png"`. Se responde con el objeto de
   Express (`@Res()`), sin pasar por el serializador JSON; hay que asegurar que el `ETag` débil automático de Express no
   reemplace al fuerte y que la comprobación de frescura de Express no conteste antes con otro criterio (fijar la `ETag`
   antes de enviar, o desactivar `etag` en esta respuesta).
7. La clave nunca sale de la fila: no hay parámetros en la ruta además de `nombreCorto`, y la consulta se ignora.

### Recodificación (`recodificarLogo`)

- Misma validación que `recodificarImagen` (firma, `sharp` con `limitInputPixels` y `failOn: 'error'`, formato
  reconocido igual al declarado, lados y megapíxeles), extraída a una función común para no duplicarla. `recodificarImagen`
  sigue devolviendo exactamente lo mismo.
- Salida: `sharp(…, { pages: 1 }).rotate().resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
  .toColourspace('srgb').ensureAlpha().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer({ resolveWithObject:
  true })`, sin `withMetadata` ni `keepMetadata`. Sin `flatten`: la transparencia se conserva. `ancho` y `alto` salen de
  `info`.
- Un fallo de cualquier tipo es el mismo 400 `IMAGEN_NO_VALIDA`.

### Web

- `Distintivo({ tamano, nombreCorto? })`: con `nombreCorto`, un efecto crea `new Image()`, le asigna la dirección y, en
  `onload`, guarda en estado que cargó; en `onerror` o al desmontarse, nada. El `img` del DOM se dibuja solo con el estado
  «cargó», dentro de un `span` del mismo tamaño (`size-11` o `size-14`), `bg-superficie rounded-marca shadow-relieve`, y el
  `img` con `size-full object-contain p-1`, `alt=""` y sin `aria-hidden` adicional (el `span` ya es `aria-hidden`). Así, en
  jsdom (que no carga imágenes) y sin logo, el DOM es el de la 021.
- La versión en memoria (criterio 28): un estado compartido por la pestaña (contexto o un pequeño almacén con
  `useSyncExternalStore`) con clave `nombreCorto`; `SeccionLogo` lo cambia al guardar o quitar, y `Distintivo` lo agrega
  como `?v=`.
- `MarcaAcademia({ nombre, nombreCorto?, children })` pasa `nombreCorto` al `Distintivo`. `LayoutPanel` le pasa
  `usuario.academia.nombreCorto`; `MarcoPublico`, el `nombreCorto` de la dirección solo en el estado con datos;
  `TarjetaCentrada({ nombreCorto? })` lo pasa al `Distintivo grande`, y solo `PaginaIngresarAcademia` lo usa, en el estado
  con datos.
- `SeccionLogo` va debajo del formulario de la configuración, como una `section` propia con su `h2` «Logo», usa
  `SelectorDeArchivo`, `URL.createObjectURL` para la vista previa local (y `revokeObjectURL` al cambiar o desmontar) y
  envía el `File` como cuerpo binario con su `Content-Type`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tabla propia `logos_academia`, una fila por academia, con `CHECK` que ata la clave a la academia y a la versión | Una clave `logo` en `configuraciones`; columnas en `academias` | La 003 fija con pruebas protegidas que `PATCH /api/configuracion` rechaza `logo` y que `GET /api/configuracion` no lo devuelve; `academias` solo la escribe la plataforma (RLS de 001). D-17: cada historia crea sus tablas |
| **DT-2.** Una dirección pública binaria `GET /api/a/{nombreCorto}/logo` con `no-cache` y `ETag`; la web la usa con una imagen | Sumar `logoUrl` a `GET /api/a/{nombreCorto}` y `GET /api/mi-academia`; el logo como `data:` dentro del JSON; dirección con la versión y `immutable` | Pruebas protegidas de 001, 003, 005 y 023 fijan los campos exactos de esas respuestas, y pruebas del marco cuentan sus peticiones. El `data:` agranda cada lectura pública. `immutable` necesita conocer la versión (otro `fetch`) y deja copias tras una suspensión |
| **DT-3.** Se guarda PNG de hasta 512 px, con transparencia | JPEG aplanado sobre blanco, como la foto; WebP | Los logos suelen tener fondo transparente; `pdfkit` (carnet, 022b) no lee WebP. 512 px alcanza para 56 px a 3× y para el carnet impreso |
| **DT-4.** Sin SVG | Aceptar SVG y rasterizarlo con `sharp` | Un SVG es un documento con scripts, referencias externas y entidades; rasterizarlo abre `librsvg` a archivos de desconocidos y no aporta nada a un cuadro de 44 px |
| **DT-5.** Mismo lector binario y mismos límites de entrada que la foto (5 MB, 100 a 8000 px, 40 MP) | Límites propios más bajos (por ejemplo 2 MB) | Un solo lector con un solo tamaño máximo (`express.raw` con `FOTO_TAMANO_MAXIMO`); menos código nuevo en una entrada crítica. Se nombran como `LOGO_*` para poder cambiarlos después |
| **DT-6.** Guardar primero, `INSERT … ON CONFLICT DO NOTHING` + `SELECT … FOR UPDATE` para serializar, borrar lo anterior después de confirmar; con un error incierto no se borra nada | Bloqueo consultivo por academia; la relectura con `FOR SHARE` de la foto (criterios 61 y 64 de 005) | La fila que se crea y se bloquea serializa también la primera subida. La relectura no compensa en un archivo público de 512 px: lo peor es un archivo sin referencia |
| **DT-7.** Sin clave de idempotencia | `X-Clave-Idempotencia` como en multimedia | No mueve dinero, cupos ni asistencias; un doble envío deja el mismo logo y dos auditorías |
| **DT-8.** La web precarga con `new Image()` y solo pone el `img` en el DOM cuando cargó | Un `img` oculto con `onError` | Sin logo, o en jsdom, el DOM queda igual al de la 021: sus pruebas no cambian y no hay un ícono roto |
| **DT-9.** Cuadro del mismo tamaño que el distintivo, `object-contain`, fondo blanco | Cuadro ancho; recortar al centro | La cabecera no se mueve al cargar y no cambia en los tres anchos; no se pierde parte del logo (PQ-5) |
| **DT-10.** Regla `logo` de 120 por minuto por conexión, con su propio contador | Compartir el contador `lectura` (60) | Cada carga de página pública ya usa una lectura; compartirlo bajaría a la mitad lo que puede navegar una persona. 120 cubre a varias personas tras la misma conexión de la academia |
| **DT-11.** Archivo ilegible → 404 y `warn` | 500 | La web cae al distintivo; un 500 en una dirección pública no da información útil al visitante |
| **DT-12.** `?v=` en memoria de la pestaña tras guardar o quitar; la ruta ignora la consulta | Recargar la página; versión en la dirección | El navegador reutiliza la imagen de la misma dirección dentro del documento aunque tenga `no-cache` |
| **DT-13.** Rutas bajo `/api/configuracion/logo` con `CONFIGURAR_ACADEMIA` | Un permiso nuevo `CAMBIAR_LOGO`; rutas bajo `/api/mi-academia` | El logo es parte de la configuración de la academia (D-22) y ya tiene permiso; `mi-academia` es de cualquier rol |
| **DT-14.** `ETag` = versión (UUID) | Hash del contenido; `ETag` débil automática de Express | La versión ya cambia con cada logo y no revela la academia ni la clave; no hace falta leer el archivo para el 304 |

## Migraciones

- `<marca>_logos_academia`: `CREATE TABLE logos_academia` (columnas del criterio 1), llave primaria `academia_id`, llave
  foránea a `academias (id)`, llave compuesta `(academia_id, actualizado_por)` → `usuarios (academia_id, id)`, `CHECK` del
  criterio 2, `ENABLE` y `FORCE ROW LEVEL SECURITY`, políticas `logos_academia_leer` (`SELECT`), `logos_academia_crear`
  (`INSERT … WITH CHECK`) y `logos_academia_actualizar` (`UPDATE … USING … WITH CHECK`), todas con
  `academia_id = app_academia_actual()`; `GRANT SELECT, INSERT, UPDATE` a `aquagestion_app`.
- Sin datos: ninguna academia tiene logo al migrar, y la semilla no agrega ninguno.
- Prisma: el modelo `LogoAcademia` en `schema.prisma`, si el resto de las tablas lo tiene.

## Riesgos

- **La `ETag` y el 304 de Express.** Express calcula su propia `ETag` y contesta 304 con `req.fresh`; si no se controla,
  puede responder 304 a una `ETag` de otra versión o reemplazar la fuerte por una débil. La prueba protegida del criterio
  17 lo cubre.
- **`HEAD` en rutas públicas.** Express atiende `HEAD` con el manejador de `GET`; hay que comprobar que no lee el archivo
  de más y que cuenta en el mismo contador.
- **El lector binario se instala antes del lector JSON**, y `noLeerCuerpoEn` de `crear-app.ts` debe sumar la ruta del logo,
  para que el JSON no la toque.
- **`PREFIJOS_SIN_HEAD`**: revisar si `/configuracion` está; el `HEAD` del criterio 13 debe responder como las demás
  rutas de academia.
- **Pruebas de la 021 sobre `Distintivo` y `MarcaAcademia`**: no deben cambiar (DT-8). Si alguna necesita el nombre corto
  nuevo, es una señal de que el DOM cambió.
- **Windows:** `sharp` ya compila en la integración continua de Windows; la ruta del almacén ya está validada (005b).

## 022b (si se aprueba)

- `CarnetService.leer` suma a la transacción la lectura de `logos_academia` (clave) y, después de cerrarla, lee el archivo
  como la foto (`leerFotoComoData` o una función hermana que devuelva el `Buffer`); el `Buffer` va al PDF, no a
  `carnetSchema`. `carnet-pdf.ts` lo dibuja con `doc.image(buffer, x, y, { fit: [ancho, alto] })`.
- `VistaCarnet` usa el `Distintivo` con el nombre corto de la sesión (o `MarcaAcademia`) junto al nombre.
- `PaginaTicket`: el cuadro `normal` encima del nombre, con `print:` sin ocultarlo. Cambia DR-8 de 021.
