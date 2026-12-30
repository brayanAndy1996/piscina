# 048 · Apariencia por academia: colores e imágenes de fondo

- **Historias y requerimientos:** D-44 puntos 6 y 7; D-45 puntos 2 y 13; D-46 punto 3; D-22 y D-23 (identidad de cada
  academia y aislamiento), D-29 (el Superadmin no ve los datos internos), D-21 y D-25 (`AlmacenArchivos`, `sharp`), D-27
  (nombre corto), RN-22 y RNF-06 (auditoría). Cambia la DR-3 de la 021.
- **Ruta crítica:** en parte. Aislamiento entre academias, permiso exclusivo del Superadmin, subida de imágenes y su entrega
  sin sesión. Cómo se ven las pantallas no es crítico.
- **Estado:** borrador. Falta la respuesta a P-1 a P-6 (al final).

## Objetivo

Hoy todas las academias se ven con los mismos colores y un fondo liso. El Superadmin podrá elegir, para cada academia, el
color de los botones, el de los encabezados y dos imágenes de fondo (escritorio y celular), con vista previa y sin poder
guardar un color que no se lea. Una academia sin nada elegido usa los colores de siempre y el fondo liso.

## Definiciones

- **Color de los botones:** botones principales, enlaces, opción activa del menú y anillo de foco. Hoy, `#0b7a7e`.
- **Color de los encabezados:** encabezado del carnet (pantalla y PDF) y la franja (criterio 14). Por defecto, `#0b7a7e`.
- **Fondo liso:** `#eef2f6`, el de la 021. No cambia (D-44.6).
- **Contraste:** el de WCAG 2.1, calculado sin redondear. `4,4999` no llega a `4,5`.
- **Forma:** `escritorio` (horizontal) o `celular` (vertical).
- **Páginas con fondo:** `/a/{nombreCorto}/ingresar`, `/inscripcion`, `/solicitud` y `/solicitud/{token}`.
- **Entregas:** **048a**, colores (criterios 1 a 20). **048b**, imágenes de fondo (criterios 21 a 40).

## Clasificación de ruta crítica

| Criterios | Por qué |
| --- | --- |
| 1 a 3 | Validación en la API de un valor que llega a páginas públicas: solo un color exacto, nunca otro texto |
| 5 a 9 | Permisos y aislamiento: solo el Superadmin cambia, y solo en la academia de la dirección; auditoría |
| 10 a 12 | Entrada pública y sesión: cada academia recibe lo suyo, y nada más |
| 21 a 34 | Subida de archivos, entrega sin sesión, aislamiento, auditoría y concurrencia |
| 4, 13 a 20, 35 a 40 | No críticos: apariencia de las pantallas y del PDF. Las pruebas las escribe quien implementa |

## Criterios de aceptación

### A. Qué color se acepta (048a)

1. **Formato.** Un color es `#` y seis dígitos hexadecimales. Se aceptan mayúsculas y minúsculas y se guarda y responde en
   minúsculas. `null` significa «por defecto». Todo lo demás responde 400 `SOLICITUD_INVALIDA`, con el campo en `detalles`, y
   no escribe: `#abc`, ocho dígitos, sin `#`, con espacios, `red`, `rgb(…)`, `url(…)`, texto con `;` o `}`, un número, o un
   campo ausente o de más. _(crítico)_
2. **Color de los botones.** Se acepta solo si tiene contraste de 4,5 o más con el blanco (texto del botón) **y** con el fondo
   liso (enlaces). Si no, 400 `SOLICITUD_INVALIDA` con `campo: "colorBotones"` y el mensaje «Con este color el texto no se
   lee. Elige uno más oscuro.». Bordes: `#6e6e6e` se acepta y `#6f6f6f` no; `#0b7a7e` se acepta; `#dc2626` no (con el fondo
   liso no llega). _(crítico)_ (D-44.6; criterio 38 de la 021)
3. **Color de los encabezados.** Se acepta solo si tiene contraste de 4,5 o más con el blanco. Mismo error, con
   `campo: "colorEncabezados"`. Bordes: `#767676` se acepta y `#777777` no; `#dc2626` se acepta. _(crítico)_
4. **Tonos que salen solos.** El hover es cada canal por 0,714, redondeado: con `#0b7a7e` da `#08575a`, el de hoy. El anillo
   de foco es el color de los botones, y la sombra del botón, ese color al 30 %. No se guardan ni viajan.
   _(prueba obligatoria)_

### B. Elegir los colores: Superadmin (048a)

5. **Consultar.** `GET /api/plataforma/academias/{id}/apariencia` responde 200 con `{ colorBotones, colorEncabezados }`, cada
   uno un color o `null`. Una academia sin fila guardada responde los dos en `null`. No escribe. _(crítico)_
6. **Guardar.** `PUT /api/plataforma/academias/{id}/apariencia/colores` con los dos campos guarda los dos y responde 200 con
   lo mismo que el `GET`. Es todo o nada: si uno no sirve, no se guarda ninguno. Los dos en `null` devuelven la academia a los
   colores por defecto. Solo cambia la academia de la dirección. _(crítico)_
7. **Auditoría.** Cada cambio deja una fila en la auditoría de **esa** academia, en la misma transacción: acción
   `COLORES_DE_ACADEMIA_CAMBIADOS`, entidad `apariencia_academia` con el id de la academia, actor `SUPERADMIN` con su id, IP y
   los dos colores antes y después. Enviar los mismos valores responde 200 sin escribir ni auditar. Con dos cambios a la vez,
   el «antes» del segundo es el «después» del primero. Si la auditoría falla, los colores no cambian. _(crítico)_
8. **Permisos y aislamiento.** _(crítico)_
   - a) Sin sesión de plataforma, o con la cookie de un `ADMIN`, una `SECRETARIA`, un `ENTRENADOR` o un `ALUMNO`, todas las
     rutas de `/api/plataforma/academias/{id}/apariencia` responden 401 sin leer ni escribir.
   - b) Ninguna ruta de la academia cambia su apariencia. `PATCH /api/configuracion` con `colorBotones`, `colorEncabezados` o
     `apariencia` responde 400.
   - c) Con un id que no existe o no es un UUID, 404 `ACADEMIA_NO_ENCONTRADA`; con una academia suspendida, 403
     `ACADEMIA_SUSPENDIDA`, como en la 002.
   - d) `?academiaId=`, `?nombreCorto=` y las cabeceras inventadas no cambian a qué academia se escribe.
9. **Defensas en la base.** El rol de la API con el contexto de A no lee, crea ni cambia la fila de B; sin contexto o con el
   de plataforma no ve ninguna; nunca puede borrar. La base rechaza un color que no sea `#` y seis hexadecimales en
   minúsculas, también al dueño de las tablas. _(crítico)_

### C. Qué recibe la web (048a)

10. **Páginas públicas.** `GET /api/a/{nombreCorto}` agrega `apariencia` **solo si la academia tiene algo elegido**, y dentro
    solo lo elegido: `{ colorBotones?, colorEncabezados? }` (la 048b suma `fondos`). Sin nada elegido, la respuesta es
    exactamente la de hoy. Una academia suspendida o inexistente responde el 403 o el 404 de hoy, sin colores. _(crítico)_
11. **Panel.** Las tres respuestas con la sesión (`POST /api/a/{nombreCorto}/sesion`, `GET /api/sesion` y
    `POST /api/sesion/clave`) agregan `usuario.academia.apariencia` con la misma regla, solo con los colores. Vale para todos
    los roles, con el cambio de contraseña pendiente y con la cuenta bloqueada. Con la sesión de A nunca llegan los de B.
    _(crítico)_
12. **Lo que no cambia.** `GET /api/mi-academia`, `GET` y `PATCH /api/configuracion`, `AcademiaResumen`, `carnetSchema`, el
    logo (022) y `MATRIZ_PERMISOS`. El marco del panel no hace ninguna petición nueva (criterio 21 de la 021). Ninguna
    respuesta de estas trae el id de la academia, quién cambió la apariencia ni cuándo. _(crítico)_

### D. Dónde se ven los colores (048a)

13. **Botones, enlaces y menú.** En el panel y en las páginas públicas de la academia, el color elegido reemplaza al aqua
    profundo en los botones principales y su sombra, los enlaces, los íconos de los botones de ícono, las casillas y opciones
    marcadas, la barra de pasos de la inscripción, la opción activa del menú con su marca, «Saltar al contenido» y el anillo de
    foco. También en los diálogos y menús flotantes. No cambian el fondo, los textos, los botones secundarios ni de peligro,
    los colores de estado, ni las barras, anillos y puntos aqua (P-6). _(prueba obligatoria)_
14. **Franja.** Una franja de 8 px de alto, de lado a lado, con el color de los encabezados, en el borde superior del panel
    (todos los roles) y de las páginas públicas de la academia, incluido el ingreso. Es decorativa: sin texto, sin rol y oculta
    a los lectores de pantalla. No se imprime ni produce desplazamiento horizontal. Sin color elegido, usa el de por defecto.
    _(prueba obligatoria; P-1)_
15. **Solo en su academia.** Sin colores elegidos se usan los de por defecto. Al pasar de la academia A a la B en la misma
    pestaña (otra página pública o un cambio de sesión), nunca quedan los colores de A. Las pantallas del Superadmin, `/`, la
    página no encontrada, el ingreso de una academia inexistente o suspendida y las páginas sin sesión usan siempre los de por
    defecto y no llevan franja. El primer dibujo con datos de la academia ya sale con sus colores: no se ve antes el aqua. Un
    cambio se ve en la siguiente carga de página, o al volver a la ventana del panel. _(prueba obligatoria)_
16. **Carnet en pantalla.** El encabezado del carnet del alumno, el de «Carnet digital» en su inicio y el del entrenador (047)
    usan el color de los encabezados, con texto blanco. _(prueba obligatoria)_
17. **Carnet en PDF.** El encabezado del frente y el fondo del dorso usan el color de los encabezados, con texto blanco, en el
    carnet del alumno, el del entrenador y la descarga de todos (047). El color se lee en la misma transacción que los datos
    del carnet; en la descarga de todos, una sola vez. Las medidas, el contenido y las protecciones de la 047 no cambian, ni
    «sin logo, solo el frente» (D-46.3). _(prueba obligatoria)_
18. **Diálogo «Apariencia».** En la lista de academias, cada academia activa tiene el botón «Apariencia», que abre un diálogo
    con los dos colores. _(prueba obligatoria)_
    - a) Cada color se elige con el selector del navegador o escribiendo su código, y muestra «Por defecto» si no hay elegido.
    - b) La vista previa cambia al momento: botón normal y con el cursor encima, enlace, opción activa del menú, franja y
      encabezado del carnet, con el nombre de la academia y el símbolo de Mybra Tech. No muestra el logo ni ningún dato interno
      (D-29). El resto de la pantalla del Superadmin no cambia de color.
    - c) Con un color que no se lee, dice el mensaje del criterio 2, desactiva «Guardar colores» y ofrece «Usar un tono más
      oscuro», que pone el tono más parecido que sí se lee (cada canal por 0,99, 0,98… hasta el primero que pasa).
    - d) «Restablecer» vuelve los dos a «Por defecto» en la vista previa; se aplica al guardar.
    - e) Al guardar dice «Colores guardados.». Si falla, muestra el error y no se pierde lo elegido.
19. **Se lee con cualquier color aceptado.** Con el color de los botones en el borde (`#6e6e6e`) y el de los encabezados en el
    suyo (`#767676`), `axe` no da fallas de contraste en el ingreso, la inscripción, el inicio del panel, la lista de alumnos y
    el carnet. _(prueba obligatoria)_
20. **Auditoría visible.** El administrador ve la operación como «Cambió los colores de la academia», tipo Configuración,
    hecha por «Mybra Tech», con los colores anteriores y los nuevos («Por defecto» si es `null`), también en el Excel.
    _(prueba obligatoria: el catálogo de la 036 la exige)_

### E. Guardar las imágenes: Superadmin (048b)

21. **Datos.** Como mucho una imagen vigente por academia y forma. La base exige, también al dueño de las tablas: la forma es
    `escritorio` o `celular`; los datos de la imagen están todos o ninguno; la clave es exactamente
    `academias/{academia_id}/fondos/{forma}-{version}.jpg` de esa misma fila; `ancho` y `alto`, de 1 a 1920; `bytes`, mayor que
    0. RLS y privilegios como en el criterio 9. _(crítico)_
22. **Subir o cambiar.** `PUT /api/plataforma/academias/{id}/apariencia/fondos/{forma}`, con la imagen como cuerpo binario,
    responde 200 con lo mismo que el `GET`. Los permisos son los del criterio 8, y sin sesión el cuerpo no se lee. Otra forma
    responde 404. Cambiar una forma no toca la otra ni los colores. Desde aquí, el `GET` del criterio 5 agrega
    `fondos: { escritorio, celular }`, cada uno `null` o `{ ancho, alto, version, actualizadoEn }`. _(crítico)_
23. **Orden de las comprobaciones.** (a) Sesión, sin leer el cuerpo. (b) `Content-Type` debe ser `image/jpeg` o `image/png`, y
    `Content-Encoding` faltar o ser `identity`; si no, 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo. (c) Más de 5 242 880 bytes,
    413 `CARGA_EXCESIVA`, sin leer de más; exactamente 5 242 880 sigue. (d) Academia: 404 o 403. (e) Imagen. Es el mismo lector
    binario de las demás subidas. _(crítico)_
24. **Imagen válida.** Rige el criterio 6 de la 022: firma igual al tipo declarado, que `sharp` la decodifique, de 100 a 8000
    píxeles por lado y como mucho 40 megapíxeles, con los bordes incluidos. Si no, 400 `IMAGEN_NO_VALIDA` sin escribir, guardar
    ni auditar. No se rechaza por ser pequeña o de la otra forma (P-5). _(crítico)_
25. **Se guarda otra imagen, no la subida.** Un JPEG nuevo de `sharp`, con la orientación aplicada, de como mucho 1920 píxeles
    en su lado mayor (sin agrandar), en sRGB, con lo transparente en blanco y **sin metadatos** (EXIF, GPS, XMP, ICC,
    comentarios). De una imagen animada queda el primer cuadro. Lo que venga pegado después de la imagen no se guarda.
    _(crítico)_ (D-44.7)
26. **Guardar primero y borrar después.** Rige el criterio 8 de la 022: archivo nuevo con clave del servidor, fuera de toda
    transacción; transacción con la fila y la auditoría; y, después de confirmar, se borra el anterior. Si la transacción
    rechaza porque la academia se suspendió, se borra el nuevo. Con otro error no se borra nada y la respuesta es 500. La fila
    nunca apunta a un archivo que no existe, y la clave y la ruta no salen en el registro técnico. _(crítico)_
27. **Cambios a la vez.** Dos subidas de la misma forma, o una subida y un «quitar», terminan en el estado de la última
    confirmada, sin 500 y con una auditoría por cambio, también si es la primera imagen. Las dos formas, y dos academias, no se
    mezclan. _(crítico)_
28. **Auditoría.** `FONDO_DE_ACADEMIA_ACTUALIZADO` y `FONDO_DE_ACADEMIA_QUITADO`, en la auditoría de esa academia, con actor
    `SUPERADMIN`, IP y, antes y después, `{ forma, tieneFondo, ancho, alto }`. Nunca la imagen, la clave, la versión ni el
    nombre del archivo. El administrador las ve como «Cambió la imagen de fondo» y «Quitó la imagen de fondo», con la forma
    («Escritorio» o «Celular»). _(crítico)_
29. **Quitar.** `DELETE` sobre la misma dirección responde 204, borra el archivo después de confirmar y audita. Es idempotente:
    sin imagen responde 204 sin escribir ni auditar. No lee el cuerpo, sea cual sea su tipo. _(crítico)_

### F. Entrega de las imágenes (048b)

30. **Dirección pública.** `GET` y `HEAD /api/a/{nombreCorto}/fondo/{forma}` responden, sin sesión, el JPEG vigente de esa
    academia y esa forma. _(crítico)_
    - a) Sin imagen de esa forma, 404 `NO_ENCONTRADO`: no se sirve la otra en su lugar; eso lo decide la web.
    - b) Un nombre corto inexistente, 404 `ACADEMIA_NO_ENCONTRADA`; una academia suspendida, 403 `ACADEMIA_SUSPENDIDA`, también
      con `If-None-Match`.
    - c) El archivo sale solo de la fila leída con esa academia. La consulta (`?v=`, `?clave=`, `?academiaId=`) se ignora. Otra
      forma, un segmento de más, `..`, `%2f` o `%5c` responden 404 sin leer ningún archivo.
    - d) Con el nombre corto de A nunca sale la imagen de B, ni un logo, una foto, un comprobante o el QR de Yape de nadie.
    - e) Los demás métodos responden como una ruta inexistente.
31. **Cabeceras y caché.** `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline;
    filename="fondo.jpg"`, `Content-Length`, `Cache-Control: no-cache` y `ETag: "{version}"`, sin `Set-Cookie`. Con la `ETag`
    vigente, 304 sin leer el archivo; después de cambiarla, 200 con la nueva; después de quitarla, 404. La `ETag` de otra
    academia o de la otra forma no da 304. _(crítico)_
32. **Límite por conexión.** Regla propia `fondo`: 120 por minuto, sumando las dos formas y `HEAD`, contada antes de buscar la
    academia; después, 429. Una cookie de sesión no la salta, tampoco la de recepción. Las demás reglas no cambian.
    _(crítico)_ (evita repetir la deuda R1-1 de la 022)
33. **Solo lectura.** No escribe, no audita y no deja una línea por petición en el registro técnico. Si el archivo no se puede
    leer, 404 `NO_ENCONTRADO` y un `warn` con la academia y el tipo del error, sin la clave ni la ruta. _(crítico)_
34. **Qué imágenes hay.** `apariencia.fondos` de `GET /api/a/{nombreCorto}` trae `{ escritorio?, celular? }` con la versión de
    cada imagen que existe, y no aparece si no hay ninguna. No trae la clave, el tamaño ni la fecha. La sesión no lo trae.
    _(crítico)_

### G. Dónde se ven las imágenes (048b)

35. **Cuál se muestra.** En las páginas con fondo: con la pantalla vertical (alto mayor o igual que el ancho), la de celular;
    con la horizontal, la de escritorio. Al girar, cambia sin recargar. Con una sola imagen, se usa en los dos casos. Se
    descarga solo la que se muestra. Llena la pantalla sin deformarse (se recorta lo que sobra, centrada) y queda quieta al
    desplazarse. _(prueba obligatoria)_
36. **Siempre se lee.** Un velo del color del fondo liso, al 35 %, cubre toda la imagen. Además, **ningún texto ni control se
    dibuja directamente sobre la imagen**: el ingreso va en su tarjeta, y la cabecera, el contenido y el pie de las demás
    páginas, sobre un panel opaco del color del fondo liso. En el celular, el panel deja ver la imagen en un margen de 12 px a
    los lados y de 16 px arriba. Se comprueba con una imagen negra, una blanca y una de cuadros, a 360, 768 y 1280 px, sin
    desplazamiento horizontal. _(prueba obligatoria; P-4)_
37. **Dónde no.** Sin imágenes, el fondo es el liso y las páginas se ven como hoy. No hay imagen en el panel, en las pantallas
    del Superadmin (salvo la vista previa), en `/`, en la página no encontrada, ni en los estados de carga, error, academia
    inexistente o suspendida. Al pasar de A a B, nunca queda la imagen de A. No se imprime. _(prueba obligatoria)_
38. **No estorba.** La página se puede usar antes de que llegue la imagen, y nada se mueve cuando llega. Si falla, queda el
    fondo liso, sin ícono de imagen rota ni mensaje. Es decorativa para los lectores de pantalla. _(prueba obligatoria)_
39. **En el diálogo «Apariencia».** Dos secciones, «Fondo para escritorio» (sugerida 1920 × 1080) y «Fondo para celular»
    (sugerida 1080 × 1920). Cada una muestra la imagen vigente o «Sin imagen», y permite elegir, ver la vista previa con el
    velo y una tarjeta de ejemplo, «Guardar imagen», «Cambiar» y «Quitar», con confirmación. _(prueba obligatoria)_
    - a) Antes de enviar rechaza otro tipo («Elige una imagen JPG o PNG.») y más de 5 MB («La imagen pesa más de 5 MB.»).
    - b) Avisa, sin impedir guardar, si la imagen es de la otra forma o si su lado mayor mide menos de 1280 píxeles: «Esta
      imagen puede verse borrosa o muy recortada.» (P-5).
    - c) Con una sola imagen dice «Se usará también en el celular.» o «Se usará también en el escritorio.».
    - d) Las imágenes y los colores se guardan por separado. La lista de academias no pide ninguna imagen: solo el diálogo.
40. **E2E.** El Superadmin pone dos colores y las dos imágenes a la academia A. En A se ven en el ingreso y la inscripción, y
    cambia la imagen al girar la pantalla; el panel tiene los colores y la franja. En B no cambia nada. Al restablecer y quitar,
    A vuelve a verse como antes. La primera parte (colores) se escribe en la 048a. _(prueba obligatoria)_

## Casos límite

- **Negro (`#000000`):** se acepta. El hover queda igual, porque no hay un tono más oscuro.
- **Elegir a mano `#0b7a7e`:** se guarda como elegido. Se ve igual que «Por defecto» y sale en la respuesta.
- **Rojo en los botones:** se acepta si se lee. Los botones de peligro siguen distintos (contorno, sin relleno).
- **Pantalla cuadrada:** cuenta como vertical.
- **Imagen cuadrada en cualquiera de las dos formas:** se acepta y se recorta para llenar.
- **PNG con transparencia:** las partes transparentes quedan blancas.
- **Suspender y reactivar:** la dirección de la imagen responde 403 y la apariencia vuelve sola al reactivar, porque la fila no
  se toca.
- **La academia se suspende mientras se sube:** 403 y se borra el archivo nuevo.
- **Dos clics en «Guardar imagen»:** se guardan las dos, con dos auditorías y el mismo resultado visible (como DT-7 de la 022).
- **Recepción en «Nueva inscripción»:** es la página pública, así que también lleva fondo y colores.
- **Ticket y «Mi QR» impresos:** sin colores, franja ni fondo, como hoy.

## Reglas de negocio aplicables

- D-44.6: solo el Superadmin elige los colores; vista previa y «Restablecer»; hover y foco solos; no se guarda un color que no
  se lea; el fondo no cambia; panel, páginas públicas y carnet.
- D-44.7: dos imágenes, según la forma de la pantalla; con una sola, en los dos casos; con velo; JPG o PNG de hasta 5 MB,
  reducidas y sin EXIF; cada academia muestra solo las suyas.
- D-45.2: el PDF del cierre de caja y los reportes siguen sin los colores de la academia.
- D-45.13: el color de los encabezados también va en una franja del panel y de las páginas públicas.
- D-23, D-29, RN-22 y RNF-06: aislamiento, el Superadmin no ve datos internos, y auditoría.

## Contrato

Esquemas zod estrictos en `packages/contratos/src/apariencia.ts`, con las constantes, el contraste y los tonos derivados, que
usan la API y la web.

| Método y ruta | Quién | Entrada | Salida |
| --- | --- | --- | --- |
| `GET /api/plataforma/academias/{id}/apariencia` | Superadmin | — | 200 `{ colorBotones, colorEncabezados }`; 048b: más `fondos` |
| `PUT …/{id}/apariencia/colores` | Superadmin | `{ colorBotones: color \| null, colorEncabezados: color \| null }` | 200, como el `GET` |
| `PUT …/{id}/apariencia/fondos/{forma}` (048b) | Superadmin | binario `image/jpeg` o `image/png`, hasta 5 MB | 200, como el `GET` |
| `DELETE …/{id}/apariencia/fondos/{forma}` (048b) | Superadmin | — | 204 |
| `GET` y `HEAD /api/a/{nombreCorto}/fondo/{forma}` (048b) | público | `If-None-Match` opcional | 200 `image/jpeg`, 304, 403, 404, 429 |
| `GET /api/a/{nombreCorto}` | público | sin cambios | agrega `apariencia` opcional |
| `POST /api/a/{nombreCorto}/sesion`, `GET /api/sesion`, `POST /api/sesion/clave` | como hoy | sin cambios | agregan `usuario.academia.apariencia` opcional |

- **Errores:** ninguno nuevo. `SOLICITUD_INVALIDA`, `IMAGEN_NO_VALIDA`, `CARGA_EXCESIVA`, `NO_AUTENTICADO`,
  `ACADEMIA_NO_ENCONTRADA`, `ACADEMIA_SUSPENDIDA`, `NO_ENCONTRADO` y `DEMASIADAS_SOLICITUDES`.
- **Eventos y correos:** ninguno.
- **Permisos:** sin filas nuevas en la matriz. Las rutas de plataforma llevan `Cache-Control: no-store`, como hoy.

## Cambios al modelo de datos

- **048a, tabla `apariencias_academia`:** `academia_id` (llave primaria y foránea a `academias`, sin borrado en cascada),
  `color_botones` y `color_encabezados` (texto nulo con `CHECK` de formato), `creado_en` y `actualizado_en`.
- **048b, tabla `fondos_academia`:** llave primaria `(academia_id, forma)`, `clave`, `version`, `ancho`, `alto`, `bytes` y
  `actualizado_en`, con los `CHECK` del criterio 21.
- Las dos con RLS activada y forzada con la forma de la 001, sin política de borrado, y el rol de la API con `SELECT`,
  `INSERT` y `UPDATE`, sin `DELETE`. Sin datos al migrar. Ninguna función ni vista nueva.
- Archivos nuevos: `academias/{academia_id}/fondos/{forma}-{version}.jpg`.

## Fuera de alcance

- Que el administrador de la academia elija colores o imágenes, o los vea en su configuración.
- Cambiar el color por defecto de todas las academias desde la pantalla (P-3).
- Color del fondo, tipografía, modo oscuro, ícono de la pestaña y título por academia.
- Colores de la academia en el ticket, el PDF del cierre de caja, los reportes, los Excel y los correos (D-45.2).
- Imagen de fondo en el panel; varias imágenes, videos o recortar en la web.
- Elegir la apariencia en el formulario de crear academia: nace con la de por defecto.
- Las deudas de la 022 (R1-1 y demás), aunque el código esté al lado.

## Impacto en especificaciones anteriores

- **047 (en curso en `claude/047-carnets`):** la 048a **depende de ella**. Los criterios 16 y 17 cambian el color por defecto
  del encabezado y del dorso por el de la academia, en el carnet del alumno, el del entrenador y la descarga de todos. Esta
  especificación se escribió sin poder leer la de la 047 (está en otra rama): antes de aprobar la 048a hay que comprobar que
  su generador recibe el color como dato, o que el cambio es pequeño, y que su texto del encabezado es blanco. Los criterios 1
  a 15 y toda la 048b no dependen de la 047.
- **049 (aprobada, se implementa después):** sin dependencia de reglas. Las dos agregan un botón a la lista de academias, líneas
  a las listas de privilegios y operaciones al catálogo de la 036.
- **021:** la DR-3 (color único) cambia. El criterio 38 (contraste) se mantiene y pasa a ser la regla para aceptar un color.
- **022:** sin cambios en el logo. Su criterio 27 (la plataforma no pide nada bajo `/api/a/`) sigue para la lista; el diálogo
  «Apariencia» pide como imagen las de la dirección pública.
- **001, 002, 005:** `GET /api/a/{nombreCorto}` y las respuestas de la sesión tienen un campo opcional más. Las pruebas que
  fijan sus campos usan academias sin apariencia y no cambian.
- **036:** el catálogo suma una operación en la 048a y dos en la 048b. Sus pruebas, y las que fijan la lista exacta de tablas y
  privilegios, se actualizan en un commit propio «Pruebas protegidas (048): …».

## Riesgos aceptados

- **Archivos sin referencia.** Si falla un borrado o la confirmación es incierta, queda un JPEG que nadie puede pedir. Igual
  que en la 022.
- **Imagen ofensiva o con derechos de otro.** La sube el Superadmin y queda en la auditoría; el sistema no revisa el contenido.
- **Peso.** Una imagen de 1920 píxeles pesa de 200 a 700 KB. Se descarga una sola, no bloquea la página y después se revalida.
- **Teclado en navegadores antiguos de Android.** Al abrirse el teclado, la ventana puede quedar más ancha que alta y cambiar
  a la imagen de escritorio mientras se escribe. Es solo visual.
- **Panel ya abierto.** Conserva los colores anteriores hasta volver a la ventana o recargar.
- **Colores parecidos a los de estado.** Una academia puede elegir un rojo o un verde. Los estados siempre llevan texto.

## Decisiones

- **DR-1.** Dos entregas: la 048b no espera a la 047, y cada una tiene un ataque acotado. Descartado: una sola entrega.
- **DR-2.** `apariencia` viaja solo si hay algo elegido, en respuestas que la web ya pide. Descartado: una ruta nueva para los
  colores, que mostraría primero el aqua y agregaría una petición al panel; y un campo obligatorio, que rompería las pruebas
  protegidas de la 001, la 002 y la 005.
- **DR-3.** El panel los recibe con la sesión y no con `GET /api/mi-academia`, que no se pide con el cambio de contraseña
  pendiente y llega después del primer dibujo.
- **DR-4.** Tablas propias, no `configuraciones` (es lo que edita el administrador) ni `academias` (solo se escribe como
  plataforma, y la auditoría de la academia va en la misma transacción). Igual que la DR-1 de la 049.
- **DR-5.** Una academia suspendida no admite ver ni cambiar su apariencia hasta reactivarla, y su botón no se muestra, como en
  la 002 y la 049.
- **DR-6.** Se guarda JPEG y no PNG: son fotos a pantalla completa y un PNG pesaría varias veces más.
- **DR-7.** Texto sobre superficies opacas y velo ligero. Con el texto directo sobre la imagen, un velo que asegure la lectura
  con cualquier foto tendría que taparla casi entera (cerca del 90 %).

## Preguntas abiertas

- **P-1. ¿Cómo es la franja (D-45.13)?** Propuesta: una banda delgada de 8 px, de lado a lado, en el borde superior de la
  página, sin texto encima. Se ve en todas las academias: las que no eligieron color la llevan en el aqua de hoy. Alternativa:
  pintar todo el encabezado, con el nombre y el teléfono en blanco.
- **P-2. ¿Y si el color de la academia es claro (amarillo, celeste)?** Propuesta: el texto encima es siempre blanco, así que un
  color claro no se puede guardar, y la pantalla ofrece «Usar un tono más oscuro» con el más parecido que sí se lee.
  Alternativa: aceptar colores claros con texto oscuro en los botones; los enlaces seguirían sin leerse sobre el fondo claro.
- **P-3. «Los colores por defecto para todas» (D-44.6), ¿son los de hoy?** Propuesta: sí, el aqua actual (`#0b7a7e`), fijo en
  el sistema. Cada academia lo usa mientras no se le elija otro. No hay una pantalla para cambiar el color por defecto de todas
  a la vez.
- **P-4. ¿Cuánto se ve la imagen en la inscripción y el seguimiento?** Propuesta: el formulario va sobre un panel liso y la
  imagen se ve alrededor. En el ingreso se ve casi toda; en una computadora, a los lados; en el celular, la inscripción y el
  seguimiento solo la dejan ver en los bordes. Alternativa: sin panel, con un velo muy fuerte: la imagen se vería en todo el
  fondo, pero casi borrada.
- **P-5. ¿Se rechaza una imagen pequeña o de la forma equivocada?** Propuesta: no; se avisa y el Superadmin decide, porque los
  tamaños de la D-44 son sugeridos. Solo se rechaza la que mide menos de 100 píxeles por lado, como en el logo.
- **P-6. ¿Las barras de progreso, los anillos y el punto de «pendiente», hoy en aqua claro, cambian con la academia?**
  Propuesta: no. La D-44 nombra botones, enlaces, menú activo y encabezados. Con un color muy distinto puede quedar algún
  detalle aqua en el panel; si molesta al probarlo, va en un lote de ajustes.
