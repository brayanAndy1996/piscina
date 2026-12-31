# 047 · Carnets: entrenador, carnet impreso y descarga de todos

- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md), **D-44 puntos 2, 4, 9 y 11** (el carnet) y **D-45 puntos 2, 3, 5, 11, 12 y 13**. Cada criterio cita su punto.
- **Historias y requerimientos:** HU-13 (carnet en pantalla y en PDF, con el mismo QR), HU-16 (QR del entrenador); RN-05, RN-06, RN-22; RNF-05, RNF-06, RNF-12; secciones 2.1 y 8.6; D-14, D-20,
  D-21, D-23, D-24, D-29, D-31; Ley 29733.
- **Se apoya en:** [008](../008-carnet-qr/spec.md) (carnet, PDF y foto), [022](../022-logo-academia/spec.md) (logo), [025](../025-lista-alumnos/spec.md) (lista de alumnos),
  [035](../035-asistencia-entrenadores/spec.md) (QR del entrenador), [036](../036-auditoria-avanzada/spec.md) (catálogo) y [044](../044-reporte-inscripciones-en-linea/spec.md) (descarga con imágenes).
- **Ruta crítica:** en parte. DNI, fotos (muchas de menores) y QR que salen del sistema en un archivo; permisos, aislamiento entre academias y auditoría. El dibujo y las pantallas, no.
- **Estado:** **aprobada por Bryan el 30/12/2026**, con la imagen del carnet y P-2 respondida (sin logo, solo el frente). **047a unida a `main`** (PR #95); **047b implementada, en PR** (rama `claude/047b-carnets`).
- **Antes de implementar:** el lote [046](../046-ajustes-marca-y-pagos/ajustes.md) unido a `main`. Cambia `VistaCarnet`, el inicio del panel y los textos de marca que esta historia vuelve a tocar.

- **Diseño aprobado por Bryan:** [`carnet-aprobado.webp`](carnet-aprobado.webp) (hoja A4, frente y dorso), con el nombre, el DNI y el QR tapados porque el repositorio es público. Manda sobre el texto de los
  criterios 17 a 20, salvo las olas donde no hay logo: en el frente va el símbolo de Mybra Tech (23, D-44.11) y el dorso no se imprime (20, P-2).

> **[LOGO]** El logo de Mybra Tech (046, cambio 5) ya está en `main`: `frontend/src/assets/mybratech-simbolo.png`. El criterio 23 ya no espera nada.

## Objetivo

Que el entrenador tenga su carnet, con foto y QR, como el alumno; que el carnet impreso se vea como el de la pantalla y se pueda plastificar por los dos lados; y que recepción imprima de una vez los carnets
de todos los alumnos activos y de los entrenadores, dejando registrado quién se llevó ese archivo.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **047a · Carnet del entrenador y carnet impreso** | Foto y carnet del entrenador, vista «Carnets de entrenadores», tarjeta vertical con frente y dorso para todos | 1 a 28 | En parte |
| **047b · Descargar todos los carnets** | Resumen, archivo por partes, cola, auditoría y hojas a doble cara | 29 a 43 | En parte |

**Por qué se parte:** son dos riesgos distintos (una foto y un permiso nuevos; un archivo masivo con datos de menores) y el lote dibuja tarjetas que la 047a ya dejó hechas y aprobadas. Cada una con su PR y
hasta 3 rondas, en ese orden. Entre las dos el sistema queda coherente: los carnets se descargan de uno en uno.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Base y permiso (1, 2):** la foto es de una persona y de una academia; un permiso de más abriría rutas de alumnos al entrenador.
- **Leer el carnet del entrenador (3 a 8):** DNI, foto y un QR que marca asistencia por otra persona. Es la excepción a la 035 (D-45 punto 11) y no puede ser más ancha.
- **Subir la foto (9 a 14):** archivo de una persona, sin metadatos, en la carpeta de su academia; escritura nueva del entrenador.
- **PDF: acceso, metadatos y QR (15, 16):** el token solo dentro del QR, y el mismo que en pantalla.
- **Descarga de todos (29 a 37):** el archivo con más datos personales del sistema. Un error mezcla academias, pone el QR de un alumno en el carnet de otro, o sale sin que quede quién lo bajó.

Los demás llevan _(prueba obligatoria)_ o los verifica el _(revisor)_.

## Definiciones

«Hoy», «mes en curso (M)» y «ahora» son los de la 010: `RELOJ.ahora()` en America/Lima. A y B son academias; AD, un administrador; S, una secretaria; E1 y E2, entrenadores de A.

- **Personal:** `ADMIN` y `SECRETARIA`. No tienen carnet (D-45 punto 3).
- **Entrenador con carnet:** un usuario de rol `ENTRENADOR` y estado `ACTIVO` (DT-6).
- **Alumno activo para la descarga (D-45 punto 5):** quien tiene una matrícula `VIGENTE` cuyo `anio` y `mes` son M. No se mira `alumnos.estado` ni si el período ya empezó (salvo `CLIENTE`, DT-15).
- **Frente y dorso:** las dos caras de la tarjeta, cada una de 54 × 86 mm en vertical, con las esquinas redondeadas.
- **Línea de corte:** el rectángulo punteado que rodea cada cara a 2 mm, con papel blanco en medio. Mide 58 × 90 mm: ese es el tamaño del papel recortado.
- **Sin logo:** la academia no tiene logo o su archivo no se puede leer.

## Criterios de aceptación

### 047a · A. Base y permiso

1. **[a] Tabla `fotos_entrenadores`.** Una fila por entrenador con foto: `academia_id`, `entrenador_id`, `clave`, `version` (UUID), `actualizado_en` y `actualizado_por`, todas obligatorias. Llave
   primaria `(academia_id, entrenador_id)` y llaves compuestas a `usuarios`, sin cascada. RLS activada y forzada con la política de la forma de la 001. `CHECK`, también para el dueño de las tablas: `clave` es
   exactamente `academias/{academia_id}/entrenadores/{entrenador_id}/foto-{version}.jpg`; una fila que apunte a un archivo de B, de otro entrenador o de un alumno no se puede escribir (23514). La app tiene
   `SELECT`, `INSERT` y `UPDATE` solo de `clave`, `version`, `actualizado_en` y `actualizado_por`; nunca `DELETE`. _(crítico)_ (D-23, D-44.2)
2. **[a] Permiso propio del entrenador.** La matriz suma **una** fila, `MI_CARNET_DE_ENTRENADOR: { ENTRENADOR: 'PROPIO' }`, y pasa de 30 a 31. `VER_CARNET` **no cambia**: `ENTRENADOR` sigue sin celda, y
   todas las rutas de carnets de alumnos (`/api/alumnos/…`, `/api/mi-carnet…`) le siguen respondiendo 403, también con el id de un alumno suyo. _(crítico)_ (2.1, D-45.11)

### 047a · B. Ver el carnet del entrenador

3. **[a] Mi carnet.** `GET /api/mi-carnet-entrenador` da a E1 su carnet (`carnetDeEntrenadorSchema`). Ningún parámetro (`?id=`, `?entrenadorId=`, `?academiaId=`), cabecera ni cuerpo lo cambia por el de otro.
   `ADMIN`, `SECRETARIA` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o solo con la del Superadmin, 401; con la contraseña por cambiar o la academia suspendida, los 403 de siempre. _(crítico)_ (D-44.2, D-29)
4. **[a] «Carnets de entrenadores».** `GET /api/carnets/entrenadores` da al personal los entrenadores con carnet de su academia, por apellidos: `id`, `nombres`, `apellidos`, `dni`, `foto` (miniatura o
   `null`) y `tieneQr`. `ENTRENADOR` y `ALUMNO`, 403; Superadmin o sin sesión, 401. Es la única lista que da a la secretaria el DNI de los entrenadores: `GET /api/usuarios` le sigue respondiendo 403 y
   `GET /api/asistencias-entrenadores` sigue sin DNI. _(crítico)_ (D-45.12)
5. **[a] El carnet de un entrenador, para el personal.** `GET /api/carnets/entrenadores/{id}` responde 200 con el mismo esquema y los mismos datos que ese entrenador ve en el suyo. Un `{id}` que no es UUID, que no
   existe, de B, de un alumno, de una secretaria, de un administrador o de un entrenador desactivado responde el mismo 404 `NO_ENCONTRADO`, con el mismo cuerpo, aquí, en su PDF y en su foto. _(crítico)_ (D-45.11, D-23)
6. **[a] Dos academias.** Con la misma persona (mismo DNI) de entrenadora en A y en B, cada carnet lleva el QR, la foto y el nombre de su academia. Con sesión de A nada de B sale en la lista, el carnet, el PDF ni la
   foto, y nada de B se escribe. Con una transacción de A no se leen ni se escriben filas de `fotos_entrenadores` de B (RLS). El archivo se pide al almacén con la academia de la sesión. _(crítico)_ (D-23)
7. **[a] Qué lleva y qué no.** El carnet trae exactamente la academia (`nombre`), el entrenador (`id`, `nombres`, `apellidos`, `dni`), `foto` y `qr` (`contenido`, `generadoEn`, o `null`). No trae el
   estado de la cuenta, el último acceso, los pagos, la asistencia, las clases, la clave del archivo, la versión de la foto ni ningún dato de alumnos. Prueba: las claves exactas del JSON. _(crítico)_ (D-44.2, RNF-05)
8. **[a] El token, solo dentro del carnet.** `qr.contenido` es `AQE1:` y el token guardado, el mismo de «Mi QR»; al regenerarlo (035), los dos cambian juntos y el anterior no aparece más. El token sale solo en
   `GET /api/mi-horario/qr`, en los dos carnets (3 y 5) y dentro de la imagen del QR de los PDF. No sale en la lista (4), en la respuesta de regenerar, en el día de entrenadores, en la auditoría, en el registro
   técnico (ningún nivel) ni en una dirección. Las lecturas (3 a 5) no escriben ni auditan. `no-store` en todas; `HEAD`, 404. _(crítico)_ (RN-06, D-45.11)

### 047a · C. La foto del entrenador

9. **[a] La suya, sin aprobación.** `PUT /api/mi-carnet-entrenador/foto` (imagen como cuerpo binario) guarda la foto de E1, responde 204 y se ve en su carnet en la siguiente petición, sin pasar por la bandeja de
   aprobaciones ni crear una propuesta. No recibe ningún id. `ADMIN`, `SECRETARIA` y `ALUMNO`, 403. Es la **única** escritura nueva que se le abre al entrenador, y las fotos de alumnos que sube siguen esperando la
   aprobación (041b). _(crítico)_ (D-44.2, cambia D-43.16)
10. **[a] La de un entrenador, por el personal.** `PUT /api/carnets/entrenadores/{id}/foto`, con `REGISTRAR_INSCRIPCION_Y_COBRO`, responde 204. `ENTRENADOR`, también con su propio id, y `ALUMNO`, 403. Los 404, los
    del criterio 5. La foto nueva reemplaza a la anterior, la haya puesto quien la haya puesto. _(crítico)_ (D-44.2, D-45.12)
11. **[a] Orden de las comprobaciones** en las dos rutas, el de la 008b (criterio 24): sesión → academia activa → contraseña → permiso (403 **sin leer el cuerpo**) → tipo y codificación (400 `IMAGEN_NO_VALIDA`; solo
    `image/jpeg` o `image/png`, sin comprimir) → tamaño (413 `CARGA_EXCESIVA`; 5 242 880 bytes exactos pasan) → actor vigente (401) → 404 → la imagen (400: firma, decodificación, lados de 100 a 8000 y 40
    megapíxeles). Ningún rechazo cambia la fila, deja un archivo nuevo ni audita. No cuentan en `LIMITES_PUBLICOS`. _(crítico)_ (D-44.2, 008b)
12. **[a] Lo guardado nunca es lo subido.** Es un JPEG nuevo de como mucho 800 píxeles, con la orientación aplicada y sin EXIF, GPS, XMP, ICC ni comentarios, en la carpeta del criterio 1. Se guarda el archivo
    primero, después la fila en una transacción corta (`bloquearActorVigente` con el entrenador), y al confirmar se borra el anterior. Con un fallo al confirmar se relee la fila antes de borrar nada, como en la 005
    (criterios 61 y 64). Invariante: la fila no existe o apunta a un archivo que existe. _(crítico)_ (RNF-05, D-21, Ley 29733)
13. **[a] Subidas a la vez.** E1 y S suben la primera foto de E1 a la vez, o dos fotos seguidas: las dos responden 204, sin 500 ni `40P01`, y queda un solo archivo, el de la fila. Si AD desactiva a E1 mientras la foto
    espera, E1 recibe 401 y S 404, sin archivo nuevo. _(crítico)_
14. **[a] Quién la ve y qué queda.** La foto del entrenador sale solo en los criterios 3, 4 y 5 y en sus PDF: no en el escáner, el día de entrenadores, los reportes, el horario, el panel del alumno ni otro
    entrenador. Cada subida correcta deja **una** auditoría `ENTRENADOR_FOTO_ACTUALIZADA` (quién, IP, `tieneFoto` antes y después, y `origen`: `PROPIA` o `PERSONAL`), sin la imagen, la clave ni el DNI. _(crítico)_
    (D-45.12, RN-22, RNF-06)

### 047a · D. El carnet impreso (PDF)

15. **[a] Rutas y protecciones.** Las dos rutas del PDF del alumno (008a) no cambian de dirección, permisos, errores ni contenido del QR. Se suman `GET /api/mi-carnet-entrenador/pdf` (permisos y errores del 3) y
    `GET /api/carnets/entrenadores/{id}/pdf` (los del 5). Todas: `application/pdf`, `attachment; filename="carnet.pdf"`, `no-store`; los datos se leen en una transacción que termina antes de dibujar; si el
    generador falla, 500 `ERROR_INTERNO` y nada cambia. Descargar uno no se audita, como hoy. _(crítico)_ (D-44.4, 008a criterio 11)
16. **[a] El token no va como texto.** En los PDF del alumno y del entrenador, los metadatos no llevan nombres, DNI, ids ni token, y ni el token ni `AQ1:` ni `AQE1:` aparecen en ningún flujo, tampoco
    descomprimido. El QR se dibuja con el mismo contenido que devuelve la pantalla en ese momento y las mismas `OPCIONES_QR`. _(crítico)_ (RN-06, D-44.4)
17. **[a] La hoja.** Una sola página A4 vertical. Arriba, centrada y a unos 20 mm del borde, la instrucción «Recorta por la línea punteada, pega el frente y el dorso, y plastifica.». Debajo, el frente y el dorso
    lado a lado y centrados como conjunto, cada uno de 54 × 86 mm con su línea de corte a 2 mm, y 6 mm entre las dos líneas. Nada de color llega a la línea ni la pasa. No hay ningún otro texto: «Datos al …»
    desaparece (DT-9). Tolerancia de 0,5 mm en las medidas. _(prueba obligatoria)_ (D-44.4, imagen)
18. **[a] Frente del alumno.** Fondo muy claro. De arriba abajo:
    - encabezado de color con el logo en un cuadro blanco redondeado y, a su derecha, «CARNET DE ALUMNO» y la academia;
    - foto en un recuadro redondeado, que lo llena sin deformarse; sin foto, una silueta gris con el texto «Foto pendiente» (D-24, D-44.9). A su derecha, el nombre en negrita, «DNI» y el número completo en
      negrita, y «Nivel …» con el estado en una pastilla del color de la pantalla (verde si es «Activo»);
    - «Plan», «Horario» y «Vigencia» en dos columnas; la vigencia, «Del 01/01/2027 al 31/01/2027», **sin** «(vigente hoy)» ni «(no vigente hoy)»; y un separador punteado;
    - el QR en un cuadro blanco con borde, centrado; «Muestra este QR en la entrada de la piscina.» y «QR generado el 28/12/2026 10:59» (Lima).

    Letras de 5 a 9 puntos. Sin matrícula, «Sin matrícula registrada.»; sin QR, «QR sin generar: pide en recepción que lo generen». _(prueba obligatoria)_ (D-44.4, imagen)
19. **[a] Frente del entrenador.** El mismo diseño, con «CARNET DE ENTRENADOR», foto o silueta, nombres y apellidos, DNI, «Entrenador», academia, QR y sus dos textos. Sin nivel, estado, plan, horario ni vigencia.
    _(prueba obligatoria)_ (D-44.2)
20. **[a] Dorso.** Toda la cara del color del encabezado, con las esquinas redondeadas; el logo de la academia, entero y sin deformarse, en un cuadro blanco redondeado de unos 26 mm, centrado a lo ancho y algo por
    encima del centro; y debajo, el nombre de la academia en blanco. Es igual para alumnos y entrenadores y no lleva datos de la persona. **Sin logo no hay dorso** (P-2): la hoja lleva solo el frente, centrado, y
    la instrucción «Recorta por la línea punteada y plastifica.». _(prueba obligatoria)_ (D-44.4, imagen)
21. **[a] El QR se lee en papel.** Mide al menos 25 × 25 mm con su margen blanco, en negro sobre blanco. Impreso al 100 %, un celular y la lectora de recepción lo leen, también plastificado. _(prueba obligatoria la
    medida; la lectura, revisor y Bryan al probar)_ (HU-13)
22. **[a] Textos que no caben.** Un nombre de 80 caracteres, un plan largo, un horario de cinco días con horas distintas o una academia de nombre largo se acortan con «...» dentro de su lugar: nada se
    sale de la tarjeta, tapa el QR ni crea otra página. Todo texto pasa por `textoParaPdf`. Una foto o un logo que no se puede dibujar no rompe el PDF. _(prueba obligatoria)_
23. **[a] Sin logo, el símbolo de Mybra Tech.** En el frente, el cuadro blanco del encabezado lleva el símbolo de Mybra Tech, como en la pantalla (046). Con logo, el PDF no lleva Mybra Tech en ninguna parte. Hasta
    que llegue el archivo, el encabezado sin logo sale solo con los textos. _(prueba obligatoria)_ (D-44.11) **[LOGO]**
24. **[a] Colores.** El encabezado y el dorso usan el color actual (`#0b7a7e` con texto blanco). El generador lo recibe como dato aparte, no dentro del carnet: `carnetSchema` no gana claves. La 048 pondrá el
    de cada academia. _(prueba obligatoria)_ (D-44.6, D-45.13)

### 047a · E. Pantallas y cierre

25. **[a] «Mi carnet» del entrenador.** Se abre con «Ver mi carnet», junto a «Mi QR» en su inicio; el menú sigue con sus cuatro opciones y «Mi QR» no cambia. Muestra la tarjeta con «Carnet de entrenador», foto o «Foto
    pendiente», QR grande, «Descargar PDF» y «Agregar foto» o «Cambiar foto» (archivo o cámara). Se lee en 360 px. _(prueba obligatoria)_ (D-44.2)
26. **[a] «Carnets de entrenadores».** Desde «Alumnos y carnets», un enlace abre `/panel/carnets-de-entrenadores` (personal): foto, nombre, DNI y «Ver carnet», con «Descargar PDF», «Agregar foto» o «Cambiar foto»
    y «Cambiar su QR» (el diálogo de la 035). Sin foto, «Foto pendiente»; sin QR, «QR sin generar». Sin entrenadores, «Todavía no hay entrenadores». Ante un 401 o 403 no queda ningún dato a la vista. _(prueba
    obligatoria)_ (D-45.12)
27. **[a] El diálogo de la foto** es el de la 008b: dice «Entrenador:» en vez de «Alumno:», apaga la cámara al cerrar, no envía dos veces y, con el 204, refresca el carnet y la lista. Un E2E: el
    entrenador sube su foto, S la ve en «Carnets de entrenadores» y descarga el PDF. _(prueba obligatoria)_ (D-44.2)
28. **[a] Documentación.** `docs/arquitectura.md` (tabla, permiso, rutas y tarjeta), la guía de uso (entrenador y recepción) y la de Windows (imprimir «Tamaño real», al 100 %). _(revisor)_

### 047b · F. Quién entra y quién la pide

29. **[b] Alumnos activos.** Con hoy = 12/01/2027 entran a, b, c y d, cada uno una vez:

    | | Caso | ¿Sale? |
    | --- | --- | --- |
    | a | Pagó enero | Sí |
    | b | Pagó enero y su primera clase es el 20/01 | Sí |
    | c | Pagó enero y febrero | Sí, una vez, con los datos de enero |
    | d | Pagó enero, sin foto o sin QR | Sí, con su aviso (criterio 38) |
    | e | Pagó diciembre y no renovó | No |
    | f | Solo pagó febrero | No |
    | g | Reserva, o Yape en revisión, de enero | No |
    | h | Asiste con permiso sin pago | No |
    | i | Enero liberado (matrícula cancelada) | No |

    Un alumno con `estado` `ALUMNO_VENCIDO` y enero pagado sale. Al aprobar g, sale en la siguiente descarga. _(crítico)_ (D-44.9, D-45.5)
30. **[b] El mes es el de Lima.** Con `TZ=UTC` y `TZ=Asia/Tokyo`: el 31/01/2027 a las 23:59:59.999 de Lima salen los de enero; el 01/02 a las 00:00:00.000, solo los que pagaron febrero, aunque la tarea del cierre de
    mes no haya corrido. El mes se decide una vez por petición, después de recibir el turno. _(crítico)_ (RNF-12)
31. **[b] Entrenadores.** Entran todos los entrenadores con carnet (activos), tengan o no clases, foto o QR; van después de los alumnos. Un desactivado, un administrador y una secretaria, no. _(crítico)_ (D-44.9,
    D-45.3; DT-6)
32. **[b] Quién la pide.** `GET /api/carnets/resumen` y `GET /api/carnets/pdf`: `VER_CARNET` con alcance `TODO`. AD y S, 200; `ENTRENADOR` y `ALUMNO`, 403; sin sesión o con la del Superadmin, 401; contraseña por
    cambiar o academia suspendida, los 403 de siempre. El 403 va antes que el 400, y ninguno de estos rechazos lee alumnos ni entrenadores, toma turno ni audita. `no-store`; `HEAD` y otros métodos, 404. _(crítico)_ (D-44.9, 2.1, D-29)
33. **[b] Dos academias.** Con alumnos y entrenadores en A y en B, también la misma persona en las dos, S de A recibe solo tarjetas, cantidades, logo y nombre de A. `?academiaId=`, un parámetro que no sea
    `parte` o `parte` repetido, 400. Cada tabla se filtra por academia además de la RLS; una clave de foto que apunte a la carpeta de B no se lee y sale «Foto pendiente». _(crítico)_ (D-23)

### 047b · G. El archivo

34. **[b] Cada carnet, el de su persona.** Cada tarjeta del lote lleva lo mismo que el PDF individual de esa persona en el mismo instante: sus datos, **su** foto y **su** QR. Se prueba con el generador reemplazado
    (dato por dato, con tres alumnos y dos entrenadores) y con el real, con fotos de distinto color. Solo salen los datos de los criterios 18 y 19: ningún apoderado, teléfono, ficha médica, monto ni id. Vale el
    criterio 16 para todos los tokens del archivo. _(crítico)_ (D-44.4, D-44.9, RNF-05)
35. **[b] Queda registrado, antes de entregarlo.** Con el archivo ya armado y antes de enviar el primer byte se escribe **una** auditoría `CARNETS_DESCARGADOS`: quién, cuándo, IP, cuántos alumnos, cuántos
    entrenadores, qué parte y de cuántas, sin nombres, DNI ni ids. Si no se puede escribir, 500 y no hay archivo. Un 4xx, un fallo del generador o una descarga cortada antes no la escriben. Ver el resumen no se
    registra. Sale en la consulta de la auditoría como «Descargó los carnets», en «Consultas y descargas». _(crítico)_ (D-44.9, RNF-06, Ley 29733)
36. **[b] Por partes y con su propia cola.** Un archivo lleva hasta **180** carnets (20 hojas de frentes). Con más, `parte` va de 1 a N (1 por omisión), en un orden fijo: alumnos por apellidos, nombres e id, y
    después entrenadores, igual. Las partes, juntas, traen a cada persona una vez. Una parte que no existe, o ningún carnet que imprimir, 404 `NO_ENCONTRADO`; `parte` `0`, `-1`, `1.5` o `x`, 400. Su cola es aparte: 1 a
    la vez, 4 en espera, 1 por persona y 2 por academia; pasado el límite, 429 sin leer nada. No frena los reportes ni los PDF individuales. _(crítico)_
37. **[b] Sesión y abandono.** Al recibir el turno se vuelve a comprobar la sesión: si mientras esperaba desactivaron a S, cerraron su sesión o suspendieron la academia, recibe el error de una petición nueva,
    sin archivo ni auditoría. Las fotos se leen con la transacción ya cerrada, de una en una. El archivo vive solo en memoria. Si el cliente corta, se deja de leer y se libera el turno; uno que deja de
    recibir pierde la conexión en 30 s como mucho. _(crítico)_ (044 criterios 2 y 13)
38. **[b] Lo que falta no detiene la descarga.** Sin foto, o con una foto que no se puede leer, la tarjeta sale con la silueta y «Foto pendiente»; sin QR, con «QR sin generar: pide en recepción que lo generen». Una lectura del
    almacén de más de 15 s cuenta como no disponible; a la tercera, 500 y se libera el turno. El registro técnico anota solo la academia y el tipo del error. _(prueba obligatoria)_ (D-44.9)
39. **[b] Las hojas.** A4 vertical, tarjetas a tamaño real en 3 columnas × 3 filas, centradas, con sus líneas de corte a 2 mm; las vecinas comparten la línea, porque separadas no caben 9 con márgenes imprimibles (DT-14): una hoja con hasta 9 frentes y, en la siguiente, los dorsos de esas mismas tarjetas, con las
    columnas en espejo, para que al imprimir a doble cara por el borde largo cada dorso caiga detrás de su frente. Con 10 carnets son 4 hojas: 9 frentes, 9 dorsos, 1 frente (arriba a la izquierda) y 1 dorso (arriba a la
    derecha). En el margen de los frentes: «Imprime a doble cara, por el borde largo, en tamaño real (100 %)». Sin «Datos al …». _(prueba obligatoria)_ (D-44.9)
40. **[b] Academia sin logo.** El archivo trae solo hojas de frentes, y el resumen lo dice (`conDorso: false`). _(prueba obligatoria)_ (D-44.4)

### 047b · H. Pantalla y cierre

41. **[b] «Descargar carnets».** Un botón en «Alumnos y carnets» abre un diálogo: cuántos alumnos activos del mes y cuántos entrenadores, cuántos sin foto y sin QR, si no hay dorso y por qué («Sube el logo en
    Configuración», que solo hace el administrador), cómo imprimir, y el aviso «Este archivo tiene DNI y fotos, también de menores de edad. No lo compartas. Queda registrado quién lo descarga.». Con una parte,
    «Descargar»; con varias, un botón por parte («Parte 1 de 3 · 180 carnets»), una a la vez. Los filtros de la lista no cambian lo que se descarga, y el diálogo lo dice. Con cero carnets, el botón queda
    desactivado. Mensajes propios para 429 y 404, y con 401 o 403 no queda nada a la vista. _(prueba obligatoria)_ (D-44.9)
42. **[b] Rendimiento.** 180 carnets con fotos de 800 píxeles se arman en menos de 30 s y sin que otra petición espere más de 1 s. Se mide y se anota; si no se cumple, se baja el tope. _(revisor)_
    **Medido el 31/12/2026** (nube, 4 núcleos; 178 alumnos y 2 entrenadores con fotos de 640 × 800 y unos 200 KB, logo con transparencia y dorsos; tres descargas seguidas): 7,2 a 7,8 s y 9,7 MB; la petición que
    más esperó mientras tanto, 248 ms. El tope queda en 180.
43. **[b] E2E y documentación.** S descarga los carnets de la semilla y AD ve «Descargó los carnets» en la auditoría. `docs/arquitectura.md`, la guía de uso y la de Windows (doble cara). _(prueba obligatoria el E2E;
    revisor la documentación)_

## Casos límite

- **Mes pagado que todavía no empieza (b):** el carnet muestra ese período, por la regla de `elegirMatriculaDelCarnet` (039b); el lote no tiene otra.
- **Alguien paga entre una parte y otra:** las partes se calculan en cada descarga, así que alguien podría repetirse o faltar (riesgos aceptados).
- **Entrenador que también es alumno:** son dos cuentas y dos carnets; en el lote salen los dos.
- **Entrenador desactivado y reactivado:** vuelve con su foto y su QR.
- **Entrenador sin QR (cuenta antigua o sembrada):** carnet con el aviso; «Cambiar su QR» se lo crea (035).
- **QR regenerado después de imprimir:** el impreso deja de servir, como hoy; el diálogo ya lo avisa.
- **Impresora sin doble cara:** se imprimen las hojas impares y después las pares, o se pega el dorso. Lo explica la guía.
- **Logo muy ancho, muy alto o blanco con fondo transparente:** entero dentro de su cuadro blanco (DT-10).
- **Alumno con la cuenta bloqueada por falta de pago:** no tiene el mes pagado, así que no sale.

## Reglas de negocio aplicables

- **D-44.2 y D-45.11 y 12:** qué lleva el carnet del entrenador, quién sube la foto y quién la ve. **D-44.4:** el carnet impreso. **D-44.9 y D-45.5:** a quién trae la descarga y quién la pide.
- **D-45.3:** la secretaria y el administrador no tienen carnet. **D-45.2:** los demás PDF no cambian de color.
- **RN-05, RN-06, 8.6:** el QR solo con el pago confirmado, sin datos dentro. **D-14:** el alumno sigue sin cambiar su foto. **D-24:** la foto es opcional.
- **Ley 29733:** fotos y DNI, con lo mínimo necesario y con registro de quién se los lleva.

## Contrato

La academia sale siempre de la sesión. Todas responden `Cache-Control: no-store`, y `HEAD` da 404 (`/mi-carnet-entrenador` y `/carnets` se suman a `PREFIJOS_SIN_HEAD`).

| Método y ruta | Entrega | Permiso (alcance) | `ADMIN` | `SECRETARIA` | `ENTRENADOR` | `ALUMNO` | Respuestas |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /api/mi-carnet-entrenador` | a | `MI_CARNET_DE_ENTRENADOR` (`PROPIO`) | 403 | 403 | el suyo | 403 | 200 `carnetDeEntrenadorSchema` |
| `GET /api/mi-carnet-entrenador/pdf` | a | igual | 403 | 403 | el suyo | 403 | 200 `application/pdf` |
| `PUT /api/mi-carnet-entrenador/foto` | a | igual | 403 | 403 | la suya | 403 | 204; 400, 401, 413 |
| `GET /api/carnets/entrenadores` | a | `VER_CARNET` (`TODO`) | sí | sí | 403 | 403 | 200 `carnetsDeEntrenadoresSchema` |
| `GET /api/carnets/entrenadores/{id}` | a | igual | sí | sí | 403 | 403 | 200 `carnetDeEntrenadorSchema`; 404 |
| `GET /api/carnets/entrenadores/{id}/pdf` | a | igual | sí | sí | 403 | 403 | 200 `application/pdf`; 404 |
| `PUT /api/carnets/entrenadores/{id}/foto` | a | `REGISTRAR_INSCRIPCION_Y_COBRO` | sí | sí | 403 | 403 | 204; 400, 401, 404, 413 |
| `GET /api/carnets/resumen` | b | `VER_CARNET` (`TODO`) | sí | sí | 403 | 403 | 200 `resumenDeCarnetsSchema` |
| `GET /api/carnets/pdf?parte=` | b | igual | sí | sí | 403 | 403 | 200 `application/pdf`; 400, 404, 429 |

El Superadmin recibe 401 en todas (D-29) y ninguna existe bajo `/api/plataforma` ni `/api/a`.

```text
carnetDeEntrenadorSchema    { academia: { nombre }, entrenador: { id, nombres, apellidos, dni },
                              foto: 'data:image/jpeg;base64,…' | null, qr: { contenido /* AQE1:… */, generadoEn } | null }
carnetsDeEntrenadoresSchema { entrenadores: [{ id, nombres, apellidos, dni, foto /* miniatura */ | null, tieneQr }] }
resumenDeCarnetsSchema      { mes: 'AAAA-MM', alumnos, entrenadores, sinFoto, sinQr, conDorso, partes: [{ parte, cantidad }] }
```

- **Esquemas:** en `packages/contratos/src/carnets.ts`, nuevo, estrictos; `TOPE_DE_CARNETS_POR_ARCHIVO = 180`. `carnetSchema`, `miQrDeEntrenadorSchema` y `diaDeEntrenadoresSchema` no cambian.
- **Nombre del archivo:** `carnet.pdf` el individual; `carnets.pdf` el lote, o `carnets-1-de-3.pdf` con varias partes. Nunca un nombre ni un DNI.
- **Códigos de error:** ninguno nuevo. **Eventos y correos:** ninguno.
- **Auditoría** (se suma al catálogo de la 036; «Motivo»: no guardan):

  | Operación | Nombre en pantalla | Tipo | Datos que se ven |
  | --- | --- | --- | --- |
  | `ENTRENADOR_FOTO_ACTUALIZADA` (a) | Cambió la foto de un entrenador | Usuarios y contraseñas | Foto (sí o no, antes y después); desde: «Su propio carnet» o «Carnets de entrenadores» |
  | `CARNETS_DESCARGADOS` (b) | Descargó los carnets | Consultas y descargas | Alumnos, entrenadores, parte y partes |

## Cambios al modelo de datos

- **047a.** Tabla `fotos_entrenadores` (criterio 1), con su RLS, sus `CHECK` y sus privilegios en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`. `usuarios` y `qr_entrenadores` no cambian. No hay datos que convertir ni
  bases que recrear.
- **047b.** Ninguno.
- **Archivos nuevos en el almacén:** `academias/{academia}/entrenadores/{entrenador}/foto-{version}.jpg`.

## Fuera de alcance

- Los colores por academia (048): aquí queda el lugar listo. El límite de alumnos (049): su definición de «activo» es otra (D-45.5).
- Elegir qué carnets descargar, o solo los nuevos del mes. Un archivo con los filtros de la lista. Impresoras de tarjetas de PVC.
- Carnet de la secretaria o del administrador (D-45.3). Carnet de un entrenador desactivado.
- Quitar una foto sin poner otra (como en la 008b). Que el entrenador regenere su QR o que el alumno cambie su foto (D-14).
- La foto del entrenador en el escáner, para comprobar quién es: D-45.12 limita quién la ve.
- Rediseñar el carnet del alumno en pantalla: solo comparte piezas con el del entrenador.

## Impacto en especificaciones anteriores

- **008a:** cambia DR-1 (tarjeta horizontal en grises → vertical, con frente y dorso) y el dibujo del criterio 11. **Cambia DR-2:** el PDF ya no dice «Datos al dd/mm/aaaa», porque la hoja aprobada no lo lleva; lo demás de DR-2 sigue (los datos son los del día de la
  descarga y el QR sirve aunque cambien). DR-3 (DNI completo) sigue. Rutas, permisos, `contenidoQr` y metadatos no cambian.
- **008b:** `reemplazarFotoDelAlumno` pasa a apoyarse en una función común, sin cambiar lo que se ve desde fuera; `DialogoFoto` acepta un tercer destino.
- **022b (criterio 31):** el logo del PDF pasa del cuadro de 6 mm al encabezado nuevo y al dorso.
- **035:** su «fuera de alcance» («foto y carnet en PDF del entrenador») deja de valer (D-44.2), y su criterio 3 tiene la excepción del criterio 8 (D-45.11). El escáner, el día y «Mi QR» no cambian.
- **041b y D-43.16:** todo lo que sube el entrenador espera aprobación, **salvo** su propia foto (D-44.2).
- **036:** el catálogo suma dos operaciones. **002:** la matriz pasa de 30 a 31 filas. **025:** la pantalla de alumnos suma un botón y un enlace; `POST /api/alumnos/lista` no cambia.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (047a|047b): …», antes del código y con la decisión en la cabecera del archivo. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa. T es
`backend/test/integracion`.

| Archivo | Entrega | Qué cambia | Por qué |
| --- | --- | --- | --- |
| `packages/contratos/src/permisos.test.ts` | a | Suma la fila `MI_CARNET_DE_ENTRENADOR`; de 30 a 31. Sigue exigiendo que el entrenador no tenga `VER_CARNET` | D-44.2, D-45.11 |
| `packages/contratos/src/caja-turnos-protegido.test.ts`, `T/caja/permisos.test.ts`, `T/caja/historial-permisos.test.ts`, `T/caja-turnos/permisos-aislamiento-turnos.test.ts`, `T/planes-clases/permisos.test.ts`, `T/reportes-inscripciones-en-linea/acceso.test.ts` | a | Solo la cuenta de filas, de 30 a 31 | igual |
| `T/panel-entrenador/inventario-de-escrituras.test.ts` | a | `PERMITIDAS_AL_ENTRENADOR` suma `PUT /api/mi-carnet-entrenador/foto` | D-44.2 |
| `backend/src/infraestructura/prisma/privilegios-app.test.ts` y `scripts/test/rol-app-ronda3.test.mjs` | a | La lista exacta suma `fotos_entrenadores` | D-44.2 |
| `backend/test/utilidades/sembradores.ts` | a | Un sembrador de la tabla, para la prueba de RLS de todas las tablas | D-23 |
| `T/auditoria-consulta/catalogo-de-la-spec.ts` y `catalogo.test.ts` | a y b | Una operación más en cada entrega (hoy son 76; 77 si la 049 entra antes) | D-44.2, D-44.9 |

**Revisadas, no cambian:**

- `T/asistencia-entrenadores/token-fuera-de-sitio.test.ts`: solo pide rutas de `asistencias-entrenadores`, que siguen sin devolver el token. La excepción de D-45.11 se prueba en un archivo nuevo (criterio 8).
- `T/aprobaciones/lo-que-no-lleva.test.ts`: su inventario es de `/api/mis-alumnos`, `/api/mi-horario` y `/api/mis-propuestas`; las rutas nuevas tienen otro prefijo (DT-3). El criterio 7 prueba lo mismo para ellas.
- `T/panel-alumno/inventario-de-escrituras.test.ts`: ninguna escritura nueva deja pasar al alumno.
- Las de `T/carnet/` (`carnet-pdf`, `carnet-permisos`, `carnet-404-aislamiento`, `carnet-contenido`, `carnet-foto`, `qr-*`, `foto-panel-*`): tienen que pasar **sin tocarlas**. También `T/datos-alumno/se-ve-en-todas-partes.test.ts`
  (042), que no es protegida pero busca el DNI y los apellidos en el texto del PDF (DT-13).

**No protegidas que se ajustan:** `backend/src/modulos/alumnos/pdf/carnet-pdf.test.ts` (fija el dibujo anterior y «Datos al …»), `scripts/test/integracion/migraciones.test.mjs`, `Lista.test.tsx`, `MiQr.test.tsx` y las capturas de
`e2e/capturas/pantallas.ts`.

## Riesgos aceptados

- **El archivo de todos los carnets sale del sistema** con DNI, fotos de menores y los QR que marcan asistencia. Lo decidió D-44.9. Lo limitan dos roles, los datos mínimos, el aviso y la auditoría. Una vez
  descargado no se puede proteger ni borrar; si se pierde, se regenera el QR de cada alumno.
- **La secretaria ve el QR del entrenador** y podría marcar por él. Ya podía registrarlo a mano (035), siempre con su nombre en la auditoría de lo que registra.
- **La foto del entrenador no la revisa nadie** (D-44.2). El personal puede cambiarla y queda quién la puso.
- **Datos que envejecen en el papel:** estado, plan, horario y vigencia son los del día de la descarga, y el papel ya no dice de qué día son. La vigencia impresa ayuda a notarlo y el QR sigue sirviendo.
- **Partes calculadas en cada descarga:** con más de 180 carnets, un pago entre dos partes puede repetir o saltar a alguien; se imprime el suyo aparte.
- **Doble cara desalineada:** una impresora puede correrse 1 o 2 mm. Los 2 mm blancos hasta la línea de corte lo absorben: el dorso puede quedar algo descentrado, sin cortarse.
- **La letra del PDF no es la de la pantalla** (DT-13): se parece, pero no es idéntica a la imagen aprobada. Bryan lo ve en los PDF de ejemplo antes de unir la 047a.
- **La cola es por proceso,** como en la 033. **La foto de un entrenador que se va** queda guardada, como las demás (retención pendiente antes de producción, DR-18 de la 005).

## Decisiones

Técnicas, tomadas al especificar; la alternativa descartada está en `plan.md`.

- **DT-1.** La foto vive en una tabla propia, `fotos_entrenadores`, no en `usuarios`.
- **DT-2.** Una fila nueva en la matriz, solo del entrenador; el personal usa `VER_CARNET` (ver) y `REGISTRAR_INSCRIPCION_Y_COBRO` (foto), los mismos que con los alumnos.
- **DT-3.** Rutas propias, `/api/mi-carnet-entrenador` y `/api/carnets/…`, fuera de `/api/mi-horario` y de `/api/alumnos`.
- **DT-4.** Un módulo nuevo, `carnets`; la tarjeta se dibuja en un solo lugar y la usan el PDF individual y el lote.
- **DT-5.** La lista de entrenadores lleva miniaturas de 160 píxeles; el carnet, la foto guardada; el lote, fotos de 300 píxeles.
- **DT-6.** Solo entrenadores activos, como en las listas de la 035: un desactivado no marca ni necesita carnet.
- **DT-7.** 180 por archivo, en partes, con cola propia de los límites de la 044.
- **DT-8.** 54 × 86 mm: la imagen aprobada dice «tamaño real 5,4 × 8,6 cm», y manda sobre los 85,6 mm de la tabla de D-44.
- **DT-9.** Sin «Datos al …» en ninguna hoja, como en la imagen. Cambia DR-2 de la 008.
- **DT-10.** El logo va dentro de un cuadro blanco también en el dorso, como confirma la imagen: así se ve cualquier logo sobre el color.
- **DT-11.** `GET` para la descarga, aunque escriba la auditoría, como la 044.
- **DT-12.** El símbolo de Mybra Tech va en el código del servidor como PNG; `pdfkit` no lee WEBP ni SVG. **[LOGO]**
- **DT-13.** El PDF usa Helvetica, como hoy, y no la letra de la pantalla (Plus Jakarta Sans). Con una letra incrustada, el PDF guarda números de dibujo en vez de letras: las pruebas que leen el DNI y el nombre
  fallarían, y las protegidas que buscan el token como texto pasarían sin comprobar nada.
- **DT-14.** En el lote, las tarjetas vecinas comparten la línea de corte.
- **DT-15.** Un `CLIENTE` queda fuera del lote aunque tuviera una matrícula `VIGENTE`: no tiene carnet (RN-05) y con él fallaría toda la descarga.
- **DT-16.** Sin logo, la hoja del lote dice «Imprime a una sola cara, en tamaño real (100 %)», en vez del texto de doble cara del criterio 39.

## Preguntas abiertas

Ninguna.

- **P-1, cerrada:** la imagen del carnet impreso llegó el 30/12/2026 y los criterios 17 a 21 y 39 la siguen.
- **P-2, cerrada (Bryan, 30/12/2026):** una academia sin logo imprime **solo el frente**, como dice D-44 punto 4, aunque en la imagen el dorso lleve las olas. Al subir su logo, sale con dorso (criterios 20 y 40).

El archivo del logo de Mybra Tech ya está pedido en D-45 punto 4 (criterio 23).
