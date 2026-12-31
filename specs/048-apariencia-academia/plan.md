# 048 · Plan técnico

Dos entregas: **048a** (colores), después de unir la 047, y **048b** (imágenes de fondo), que no depende de la 047 pero sí de
la 048a (contrato `apariencia` y diálogo).

## Módulos afectados

**048a**

- `packages/contratos/src/apariencia.ts` (nuevo), `academias.ts` (`academiaPublicaSchema`), `sesion.ts` (`usuarioSesionSchema`)
  e `index.ts`.
- `backend/prisma/schema.prisma` y una migración: `apariencias_academia`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: las mismas líneas en las dos listas.
- `backend/src/modulos/apariencia/` (nuevo): `lectura.ts`, `apariencia.service.ts`, `apariencia-plataforma.controller.ts`,
  módulo e índice.
- `backend/src/modulos/academias/academia-publica.controller.ts` y
  `backend/src/modulos/autenticacion/sesion-academia.service.ts` y su controlador.
- `backend/src/modulos/alumnos/carnet.service.ts` y el generador del PDF que deje la 047.
- `backend/src/modulos/consulta-auditoria/dominio/catalogo.ts`.
- `frontend/src/estilos.css`, `frontend/src/lib/apariencia.ts` (nuevo), `componentes/FranjaDeAcademia.tsx` (nuevo),
  `MarcoPublico.tsx`, `TarjetaCentrada.tsx`, `modulos/panel/LayoutPanel.tsx`, `modulos/sesion/PaginaIngresarAcademia.tsx`,
  `modulos/carnet/VistaCarnet.tsx`, `modulos/panel-alumno/TarjetaDelCarnet.tsx`, el carnet del entrenador de la 047,
  `modulos/plataforma/PaginaAcademias.tsx` y `DialogoApariencia.tsx` (nuevo).

**048b**

- Una migración: `fondos_academia`, y las dos listas de privilegios.
- `backend/src/comun/http/cuerpo-imagen.ts` y `recodificar-imagen.ts`, y `backend/src/crear-app.ts` (`noLeerCuerpoEn`).
- `backend/src/modulos/configuracion/imagen-de-academia.ts`: admite otro actor y JPEG.
- `backend/src/modulos/apariencia/`: `fondos.service.ts`, `fondo-publico.controller.ts` y `fondo-publico.service.ts`.
- `backend/src/modulos/academias/limite-inicio-sesion.ts` (regla `fondo`) y `proteccion-de-prefijos.ts`.
- `backend/src/infraestructura/registro/opciones-registro.ts`: sin línea por petición para la dirección del fondo.
- `frontend/src/componentes/FondoDeAcademia.tsx` (nuevo), `MarcoPublico.tsx`, `TarjetaCentrada.tsx` y `DialogoApariencia.tsx`.

**No se tocan** `configuracion.service.ts`, `GET /api/mi-academia`, el controlador y el servicio del logo, el ticket, `caja/` ni
`reportes/`.

## Diseño

### Contratos (`apariencia.ts`)

- `COLOR_POR_DEFECTO = { botones: '#0b7a7e', encabezados: '#0b7a7e' }`, `COLOR_FONDO = '#eef2f6'`, `CONTRASTE_MINIMO = 4.5`.
- `contraste(a, b)`, `colorDeBotonesLegible(c)`, `colorDeEncabezadosLegible(c)`, `tonoDeHover(c)` y
  `tonoLegibleMasCercano(c, legible)`: funciones puras. Aquí la coma flotante es correcta: no son montos.
- `colorSchema`: expresión regular anclada y paso a minúsculas, sin `trim`. `coloresDeAcademiaSchema` (entrada del `PUT`) suma
  la regla de contraste con `refine`, así que el 400 sale del `ValidarCon` de siempre, con el campo en `detalles`.
- `coloresElegidosSchema` (`{ colorBotones?, colorEncabezados? }`) para la sesión, y `aparienciaPublicaSchema`, que en la 048b
  suma `fondos?`. Los esquemas de salida solo validan el formato, no el contraste: si mañana cambia la regla, una academia ya
  guardada no deja de funcionar.
- Una prueba comprueba que las constantes son las de `estilos.css`.

### Superadmin (048a)

`apariencia-plataforma.controller.ts` con `SesionPlataformaGuard`. El prefijo ya exige la sesión y pone `no-store`. Todo corre
con `conAcademia(id, …)`, que da el 404 y el 403, como en la 002.

`PUT` de colores, en una transacción: `INSERT … ON CONFLICT DO NOTHING`, leer la fila con `FOR UPDATE`, salir si no hay
cambios, `UPDATE` y `registrarEnAcademia` con actor `SUPERADMIN`. El bloqueo de la fila ordena los cambios simultáneos.

### Lectura

`leerApariencia(tx)` devuelve solo lo elegido, o `undefined`. La usan:

- `AcademiaPublicaController`, en la transacción que ya abre;
- el ingreso, `GET /api/sesion` y el cambio de contraseña, al armar la respuesta. **No** entra en la consulta del middleware de
  sesión, que corre en cada petición: solo se paga en esas tres rutas. `respuestaDe` pasa a recibir la apariencia ya leída;
- el servicio del carnet, en su misma transacción (criterio 17).

### Web: colores

- `estilos.css`: token nuevo `--color-encabezado`, con el valor del aqua profundo. `--color-aqua-oscuro` sigue siendo el hover.
  `--shadow-primario` pasa a `color-mix(in srgb, var(--color-aqua-profundo) 30%, transparent)`: hoy es un literal y Tailwind lo
  copia en cada clase. La marca de la opción activa del menú (`::before` y `::after`) pasa de `--color-aqua` a
  `--color-aqua-profundo`. Los nombres de los tokens y de las clases no cambian: muchas pruebas los usan.
- `useAparienciaDeAcademia(apariencia)` fija `--color-aqua-profundo`, `--color-aqua-oscuro` y `--color-encabezado` en
  `document.documentElement` con `useLayoutEffect`, y los quita al desmontar o cambiar. En la raíz, porque hay contenido en
  portales sobre `body`. Solo escribe valores que cumplen `colorSchema`, con `setProperty`: nunca arma una hoja de estilo con
  texto. Lo llaman `LayoutPanel` (con la sesión) y las páginas públicas (con la academia ya cargada).
- `FranjaDeAcademia`: un `div` con `aria-hidden` y `print:hidden`. En `LayoutPanel` va fuera de la rejilla para llegar de borde
  a borde sin desbordar, y `--alto-cabecera` suma sus 8 px para que el menú lateral siga cabiendo.
- El encabezado del carnet cambia `bg-aqua-profundo` por `bg-encabezado`.
- La vista previa del diálogo fija las mismas variables en su propio contenedor: la pantalla del Superadmin no cambia.

### Imágenes: subida (048b)

- `cuerpo-imagen.ts` suma la ruta
  `/^\/plataforma\/academias\/[^/]+\/apariencia\/fondos\/(escritorio|celular)\/?$/i`. No lleva permiso de la matriz: el
  middleware de `/api/plataforma` ya respondió 401 antes. El comentario del lector lo explica, y una prueba lo cubre.
- `DELETE` de esa ruta entra en `noLeerCuerpoEn`, para no repetir la deuda R1-3 de la 022.
- `recodificarFondo`: `abrirImagenValida` con `pages: 1` y lo mismo que `recodificarImagen` a 1920 píxeles, y devuelve también
  las medidas.
- `ImagenDeAcademia` se generaliza en dos puntos: el **actor** (hoy sale de la sesión de la academia; pasa a ser un objeto con
  el actor de auditoría y una comprobación opcional dentro de la transacción) y el **formato** (`png` o `jpeg`, con su
  extensión). El logo y el QR de Yape conservan su comportamiento: sus pruebas protegidas no se tocan.

### Imágenes: entrega (048b)

Copia del diseño del logo: `ResolverAcademiaPipe`, lectura corta con `conAcademia`, `ETag` con la versión, `coincideConLaVigente`
(se comparte) y el archivo después de cerrar la transacción. Dos rutas literales (`fondo/escritorio` y `fondo/celular`), no un
parámetro: cualquier otra cosa es un 404 sin tocar la base.

La regla `fondo` de `LIMITES_PUBLICOS` lleva una marca `sinExencion`, y `proteccion-de-prefijos.ts` no llama a `esDeRecepcion`
en ese caso. La regla `logo` no se toca aquí (es deuda de la 022).

### Imágenes: web (048b)

`FondoDeAcademia` dibuja una capa fija detrás de todo (`aria-hidden`, `print:hidden`) con
`<picture><source media="(orientation: portrait)"><img alt=""></picture>` y el velo encima. El navegador elige y descarga una
sola y la cambia al girar. Con una sola imagen no hay `source`. La dirección lleva `?v={version}`, para no reutilizar en la
pestaña la imagen anterior. `onError` quita la capa.

`MarcoPublico` y `TarjetaCentrada` reciben los fondos. Con imagen, la columna de `MarcoPublico` lleva el panel opaco (criterio
36), y el pie de `TarjetaCentrada`, una base opaca. Sin imagen, el DOM es el de la 048a.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Reusar los tokens actuales y cambiarles el valor | Tokens nuevos para «color de la academia» en todos los componentes | Más de 100 usos y muchas pruebas miran esas clases; el cambio queda en un solo sitio |
| Variables en la raíz del documento | Un contenedor con las variables | Los diálogos y menús en portal quedarían fuera |
| Contraste en un `refine` del esquema compartido | Código de error propio | La web y la API usan la misma regla y el 400 ya trae el campo |
| La base valida solo el formato | Calcular el contraste en un `CHECK` | La regla vive en un solo lugar; el formato basta para que nada raro llegue a la web |
| Dos tablas | Una con las columnas de las dos imágenes | La forma como parte de la llave evita columnas repetidas, y la subida de una no bloquea la otra ni los colores |
| `no-cache` con `ETag` | Caché larga por versión | Una suspensión o un cambio se ven en la siguiente carga, como el logo |
| `<picture>` con `orientation` | Elegir con JavaScript | El navegador descarga una sola y reacciona al girar |
| Dirección pública también para la vista previa | Una ruta de plataforma para la imagen | Menos superficie: es la misma imagen que ya es pública |
| DT-9 (048b). Bloqueo consultivo del estado de la academia (`backend/src/modulos/academias/bloqueo-de-estado.ts`): `suspender` lo toma en exclusiva; subir y quitar fondos lo toman en compartido y releen el estado | Bloquear la fila de `academias` desde el contexto de la academia (`FOR SHARE`) | Las políticas de RLS de `academias` solo permiten bloquear esa fila desde el contexto de la plataforma. Con el bloqueo consultivo, una suspensión confirmada no deja confirmar una subida después, y las subidas no se esperan entre sí |

## Migraciones

- `AAAAMMDDHHMMSS_apariencias_academia` (048a) y `AAAAMMDDHHMMSS_fondos_academia` (048b), con fecha posterior a la última que
  haya en `main` al implementar. Cada una comprueba el rol de la API, crea su tabla con sus `CHECK`, activa y fuerza la RLS con
  tres políticas y concede los privilegios. Sin datos. Se revierten quitando la tabla.

## Riesgos

- **La 047 cambia el PDF y la pantalla del carnet.** Leer su especificación y su código antes de T1. Si ya fijó el color en
  varios sitios, primero se deja en uno.
- **`ImagenDeAcademia` la usan el logo y el QR de Yape.** Se generaliza con sus pruebas protegidas en verde a cada paso.
- **El `PUT` de la imagen en `/api/plataforma` es el primer cuerpo binario de ese prefijo.** Es un punto a atacar: sin sesión,
  con la cookie de una academia, y con mayúsculas o barra final en la dirección.
- **Pruebas con la lista exacta** de tablas, privilegios y operaciones: se actualizan en su propio commit.
- **Capturas y E2E de diseño** (`e2e/pruebas/diseno.spec.ts`): la franja mueve 8 px el contenido; revisar las que miden
  posiciones o comparan la cabecera.
- **Conflictos con la 049:** la lista de academias, el catálogo y las listas de privilegios. Se integra la que llegue segunda.
