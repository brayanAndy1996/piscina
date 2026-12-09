# 021b · Recepción y caja

- **Historia:** segunda entrega de la [021 · Diseño visual](spec.md) (DR-9). Plan en [`plan-021b.md`](plan-021b.md) y
  tareas en [`tasks-021b.md`](tasks-021b.md).
- **Requerimientos:** RNF-01 (PC para recepción, celular para el resto), RNF-10, RNF-12; HU-07 (cobro en efectivo),
  HU-08 y HU-09 (verificar el comprobante), HU-25 a HU-27 (caja), HU-34 (ajuste); sección 2.1 (matriz de permisos).
  D-03, D-04, D-14, D-31.
- **Decisiones de la 021 que aplica:** DR-5 (tres anchos, tablas a tarjetas, botones al alcance del pulgar, 44 px), DR-7
  (animaciones), DR-8 (el ticket impreso no cambia), DR-11 (foco), DR-12 (duraciones), DR-13 (inicio sin tarjetas), DR-16
  (la asistencia con QR es de la 021c, no de esta entrega), DR-17 (inicio de recepción solo con rutas existentes), DR-19
  (formato de montos). Respeta los criterios 1 a 50 de la 021a y las pruebas protegidas de la 006, 007a, 015 a 019.
- **Referencia:** [`referencia/Recepcion.dc.html`](referencia/Recepcion.dc.html) (inicio de recepción) y
  [`referencia/Main.dc.html`](referencia/Main.dc.html) (guía de estilo). `Asistencia.dc.html` es de la 021c (DR-16).
- **Ruta crítica:** no. Es apariencia de pantallas que sí son de la ruta crítica (caja, cobros, verificación); por eso
  rigen las reglas obligatorias de abajo.
- **Estado:** aprobada por Bryan el 08/12/2026 (PQ-B1 a PQ-B3 con la propuesta; ver el final). Decisiones técnicas DT-19 a DT-33 en
  [`plan-021b.md`](plan-021b.md). Ajustada tras la revisión de la 021b-1 (criterios 54, 58, 70, 84 y 86; desvíos de
  estilo en «Riesgos aceptados»).

## Objetivo

Que la secretaria y el administrador trabajen en la PC de recepción, en una tablet o en el celular con la apariencia de la
guía: un inicio que dice de un vistazo cómo va la caja de hoy, cuántos comprobantes esperan verificación y cuántas
solicitudes siguen activas; y las pantallas de caja, pagos, ticket, solicitudes, alumnos, mensualidades y clases
particulares migradas a los tokens y componentes de la 021a, con totales que cuentan, un check al aprobar o cobrar y una
sacudida al rechazar. Nada de lo que hace cada pantalla cambia.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Reglas
obligatorias, como en la 021a:

- No cambia ninguna petición de las pantallas existentes, respuesta, contrato, permiso ni regla. El inicio de recepción
  solo usa rutas que ya existen, con los mismos hooks y claves de caché que sus pantallas (criterio 57).
- Ninguna prueba protegida se modifica, borra ni debilita, y todas pasan.
- Las pruebas no protegidas no se modifican, salvo las del criterio 83, con su motivo y sin quitar comprobaciones.
- Se conservan los roles, los nombres accesibles, los textos (salvo los de los criterios 66 y 70), el orden de los
  controles en el DOM y la estructura de listas (`ul > li` sin envoltorios, `dt`/`dd` con su padre de hoy).

## Pantallas de la entrega

| Pantalla | Ruta | Quién | Ancho de página (DT-32) |
| --- | --- | --- | --- |
| Inicio de recepción | `/panel` | Admin, Secretaria | amplio |
| Caja del día, apertura y sus diálogos | `/panel/caja` | Admin, Secretaria | amplio |
| Historial y detalle de caja | `/panel/cajas`, `/panel/cajas/:id` | Admin (la Secretaria ve su caja) | amplio |
| Pagos por verificar, aprobar, rechazar, visor del comprobante | `/panel/pagos` | Admin, Secretaria | amplio |
| Ticket en pantalla (la impresión no cambia) | `/panel/pagos/:id/ticket` | Admin, Secretaria | normal |
| Solicitudes y sus diálogos (cobrar, ajustar, código, cancelar, foto) | `/panel/solicitudes` | Admin, Secretaria | amplio |
| Alumnos: buscador | `/panel/alumnos` | Admin, Secretaria | normal |
| Alumno: carnet, ficha, datos médicos, asistencia del mes, mensualidad, progreso, fotos y uso de imagen, recuperables, foto, regenerar QR, asistencia posterior | `/panel/alumnos/:id` | Admin, Secretaria | normal |
| Mensualidades: renovar, cambiar horario | `/panel/mensualidades` | Admin, Secretaria | amplio |
| Clases particulares: cobrar, registrar, programar, autorizar | `/panel/clases-particulares` | Admin, Secretaria | amplio |

Los componentes compartidos que estas pantallas usan se migran aquí una sola vez, aunque también aparezcan en pantallas
de la 021c o la 021d (DT-30): `VistaCarnet`, `QrDelCarnet` y `BotonDescargarPdf` (también en «Mi carnet»);
`ListaDeAsistencia` (también en el panel del alumno y del entrenador); `SeccionProgreso` y `CargaDelProgreso` (también
en el progreso del alumno y del entrenador); `SeccionFotos`, `GaleriaPorMes` y `VisorDeFoto` (también en la ficha del
entrenador); `CampoFoto` y `CapturaCamara` (también en la inscripción pública); `LineasDeDescuento` y
`CampoCodigoDescuento` (también en la inscripción pública). La lista exacta de archivos está en `plan-021b.md`.

Queda fuera de esta entrega el componente `TicketImpreso` (dentro de `PaginaTicket.tsx`): no se toca hasta la 021e
(DT-31), para que la impresión siga igual (criterio 5 de la 021a).

## Inicio de recepción: rutas existentes (DR-17)

Lo que muestra `Recepcion.dc.html` y si entra, ruta por ruta:

| Dato de la referencia | Ruta de hoy | Permiso | ¿Entra? |
| --- | --- | --- | --- |
| Saludo, fecha y frase con los pendientes | — (la fecha es de Lima en la web; los pendientes salen de las filas siguientes) | — | Sí: fecha y cuentas, sin repetir el nombre (criterio 52) |
| «Cobrado hoy» y número de cobros | `GET /api/cajas/actual` (`resumen.ingresos` y `movimientos`) | `ABRIR_CERRAR_CAJA` | Sí, como «Ingresos» de la caja abierta y su número de ingresos |
| «Caja de hoy por método» (barras) | `GET /api/cajas/actual` (`resumen.ingresos` por método) | `ABRIR_CERRAR_CAJA` | Sí |
| Estado de la caja («Caja abierta · 8:02») | `GET /api/cajas/actual` (`estado`, `abiertaEn`, `deOtroDia`) | `ABRIR_CERRAR_CAJA` | Sí, en el bloque de la caja (no en la cabecera: criterio 21 de la 021a) |
| «Pagos por verificar» y su tabla | `GET /api/pagos/pendientes` (hasta 200, los más antiguos primero) | `VERIFICAR_PAGOS` | Sí: número y los 5 más antiguos, sin acciones (PQ-B1) |
| «Solicitudes nuevas» | `GET /api/solicitudes?estado=ACTIVAS` (hasta 200) | `REGISTRAR_INSCRIPCION_Y_COBRO` | Sí, como «Solicitudes activas» con su desglose por estado |
| «2 reservan el último cupo» | ninguna: la lista no trae el aforo de la clase | — | No |
| «Asistencias hoy» y tardanzas | ninguna: no hay lista de asistencias del día de la academia (solo `POST` y la consulta por alumno) | — | No (dashboard de la Fase 3) |
| «Clases de hoy» con su aforo | `GET /api/clases` y `GET /api/clases/ocupacion` existen, pero son solo del Admin (`CONFIGURAR_PLANES_HORARIOS_AFORO`) y dan la ocupación del mes, no la del día | Admin | No (PQ-B2) |
| Buscador en la cabecera | la búsqueda de alumnos existe, pero pedirla desde el marco viola el criterio 21 de la 021a | — | No: el buscador sigue en «Alumnos y carnets» |
| Aprobar y Rechazar en la tabla del inicio | `POST /api/pagos/{id}/aprobar` y `/rechazar` | `VERIFICAR_PAGOS` | No (PQ-B1): el inicio enlaza a la bandeja |

## Diseño por pantalla y ancho

Anchos de la 021a: celular < 640 px, tablet 640 a 1023 px, PC ≥ 1024 px. En los tres, sin desborde y con controles de 44
px.

- **Inicio de recepción.** PC: sección de la cuenta a todo el ancho y debajo tres tarjetas en fila (Caja, Comprobantes
  por verificar, Solicitudes activas). Tablet: la caja a todo el ancho y las otras dos lado a lado. Celular: una columna
  en ese orden. Las tarjetas entran escalonadas; no se elevan al pasar el cursor (no son enlaces enteros).
- **Caja del día.** PC y tablet: título, botones de la caja arriba como hoy, el resumen con las tres tarjetas de esperado
  por método en fila y los movimientos como filas (número y hora, concepto con el alumno o la descripción, método, monto a
  la derecha). Celular: tarjetas de esperado apiladas, movimientos como tarjetas, y los botones en la barra de acciones
  fija abajo (criterio 62).
- **Historial de caja.** Filtro de fechas en una fila desde tablet y apilado en el celular; las cajas como filas en PC y
  tarjetas en el celular. Detalle: como la caja del día, con los cierres como tarjetas.
- **Pagos por verificar.** Tarjetas en todos los anchos (DT-28): dos columnas en PC, una en tablet y celular; en cada
  tarjeta, persona, rótulo, método, monto destacado, operación y botones «Ver el comprobante», «Rechazar» y «Aprobar»
  (en el celular, a todo el ancho y apilados).
- **Ticket en pantalla.** Columna normal con el ticket al centro; «Imprimir» en la barra de acciones en el celular.
- **Solicitudes.** Filtro como control segmentado (desplazable por dentro en el celular, sin desbordar la página);
  tarjetas en dos columnas en PC y una en tablet y celular; los botones de cada tarjeta se reparten en filas.
- **Alumnos.** Buscador arriba; resultados como filas en PC y tarjetas en el celular. Ficha: columna normal, el carnet
  destacado arriba y las secciones como tarjetas en el orden de hoy.
- **Mensualidades.** Filtros arriba; los grupos por día con sus alumnos como filas en PC y tarjetas en el celular.
- **Clases particulares.** Pestañas como control segmentado; listas de clases y personas como tarjetas.
- **Diálogos.** El `Modal` de la 021a (hoja desde abajo en el celular, al centro desde tablet); sus botones en una fila
  desde tablet y apilados a todo el ancho en el celular, en el orden de hoy.

## Criterios de aceptación de la 021b

La numeración sigue la de [`spec.md`](spec.md) (criterios 1 a 50 de la 021a).

### A. Inicio de recepción

51. **Quién lo ve.** En `/panel`, si el usuario puede (`puede` sobre `MATRIZ_PERMISOS`) `ABRIR_CERRAR_CAJA`,
    `VERIFICAR_PAGOS` o `REGISTRAR_INSCRIPCION_Y_COBRO` (hoy el Admin y la Secretaria), debajo de la sección de la cuenta
    se dibuja el resumen de recepción, con un bloque por permiso: «Caja de hoy» (`ABRIR_CERRAR_CAJA`), «Comprobantes por
    verificar» (`VERIFICAR_PAGOS`) y «Solicitudes activas» (`REGISTRAR_INSCRIPCION_Y_COBRO`). Un bloque sin su permiso no
    se dibuja ni pide nada. El inicio del Entrenador y del Alumno queda como en la 021a. _(prueba obligatoria)_
52. **Sección de la cuenta.** Conserva lo del criterio 28: el `h1` con el nombre, la lista de definición «Rol» y
    «Academia» y el enlace «Cambiar contraseña». Con el resumen de recepción suma una línea con la fecha de hoy en Lima,
    por ejemplo «Hoy es lunes 7 de diciembre de 2026» (`useHoyEnLima`, cambia sola a medianoche). No hay saludo con el
    nombre («Buenos días, Rosa»): el nombre ya es el `h1`, y el nombre del usuario y el de la academia no se repiten
    fuera de donde ya están (`CambioDeSesion.test.tsx` busca el aviso por ese texto).
53. **Ancho y entrada.** El inicio de recepción usa el ancho amplio (`useAnchoDePagina('amplio')`, solo cuando se dibuja
    el resumen) y la disposición por ancho de «Diseño por pantalla y ancho». Cada bloque es una `section` con su `h2` y
    entra con `entrar` y `retrasoEscalonado`.
54. **Bloque de la caja.** Usa `useCajaActual` (`GET /api/cajas/actual`):
    - Caja abierta de hoy: `h2` «Caja de hoy», insignia `aqua` «Abierta» y la hora de apertura («desde las 08:02», hora
      de Lima); «Ingresos» con la suma de `resumen.ingresos` (efectivo, Yape y transferencia) en `MontoAnimado`, y «N
      ingresos» con el número de movimientos `INGRESO` («1 ingreso», «0 ingresos»); una `BarraDeProgreso` por método, en
      el orden Efectivo, Yape, Transferencia, con la etiqueta del método, el monto con `formatearSoles` como texto y el
      relleno igual a su parte del total (0 si el total es cero); y el enlace «Ver la caja» (`/panel/caja`).
    - Caja cerrada de hoy: lo mismo con la insignia `gris` «Cerrada» y la frase «La caja de hoy ya está cerrada.».
    - Caja abierta de otro día (`deOtroDia`): `h2` «Caja del DD/MM/AAAA», la insignia `ambar` «Abierta» (sin la hora de
      apertura) junto con la frase en color de atención «Sigue abierta: ciérrala antes de abrir la de hoy.», sus ingresos y
      barras, y «Ver la caja» (revisión de la 021b-1).
    - Sin caja (`caja: null`) o con la de otro día ya cerrada (el mismo caso que `PaginaCaja` trata como «sin caja de
      hoy»): «Todavía no se abrió la caja de hoy.» y el enlace «Abrir la caja» (`/panel/caja`).

    Las sumas y las partes se calculan en céntimos enteros sobre el texto, nunca con coma flotante (DT-20), sin tope de
    cifras enteras: `sumarMontos` y `parteDelTotal` aceptan montos y totales de cualquier largo, así que el total de tres
    ingresos de `9999999999.99` (`29999999999.97`, 11 cifras enteras) pasa a `parteDelTotal` sin error (revisión de la
    021b-1). Los montos usan `tabular-nums`. _(prueba obligatoria)_
55. **Bloque de comprobantes.** Usa `usePagosPendientes` (`GET /api/pagos/pendientes`): `h2` «Comprobantes por
    verificar»; el número con su texto («Ninguno por verificar», «1 por verificar», «7 por verificar» y, si la respuesta
    trae 200, el tope de la bandeja, «200 o más por verificar»), con `PuntoLatido` al lado cuando hay al menos uno; una
    lista `ul` con nombre «Comprobantes más antiguos» con los 5 primeros de la respuesta (ya vienen del más antiguo al más
    nuevo), cada uno con nombre y apellidos, el mismo rótulo que usa la bandeja (código de la solicitud, renovación o
    clase particular), el método y el monto; y el enlace «Ir a la bandeja» (`/panel/pagos`). Sin comprobantes, no hay
    lista. No muestra el DNI, el número de operación ni la imagen, y no tiene botones de aprobar o rechazar (PQ-B1).
    _(prueba obligatoria)_
56. **Bloque de solicitudes.** Usa `useSolicitudes('ACTIVAS')` (la misma consulta que abre `/panel/solicitudes`): `h2`
    «Solicitudes activas»; el número total («Ninguna activa», «1 activa», «5 activas», «200 o más activas» si trae 200);
    el desglose, solo de los estados con al menos una, en este orden: «N por cobrar» (`PENDIENTE_PAGO`), «N en
    verificación» (`EN_VERIFICACION`) y «N con pago rechazado» (`PAGO_RECHAZADO`); y el enlace «Ir a las solicitudes»
    (`/panel/solicitudes`). Sin datos personales. _(prueba obligatoria)_
57. **Peticiones del inicio.** En `/panel`, con los tres permisos, la web pide exactamente: `GET /api/sesion` y
    `GET /api/mi-academia` (como hoy) más `GET /api/cajas/actual`, `GET /api/pagos/pendientes` y
    `GET /api/solicitudes?estado=ACTIVAS` (la misma dirección que hoy pide `PaginaSolicitudes` con el filtro «Activas»),
    cada una una vez al entrar, con los hooks y claves de caché de sus pantallas, sin consultas periódicas nuevas. El
    Entrenador y el Alumno no piden nada nuevo. No se agrega ni cambia ninguna ruta de la API. _(prueba obligatoria)_
58. **Carga, error y sesión del inicio.** Mientras carga, cada bloque muestra `Esqueleto` y un texto propio solo para
    lectores, sin `role="status"` («Cargando el resumen de la caja…», «Cargando los comprobantes…», «Cargando las
    solicitudes…»; no repite los textos de carga de las páginas). Cada bloque muestra sus datos solo con la respuesta
    pedida al entrar (`useRecienPedida`, como `PaginaCaja`): al volver al inicio con la caché llena, sigue con `Esqueleto`
    hasta que llega la respuesta nueva y nunca muestra un instante la caché vieja; una vez a la vista, un `GET` en segundo
    plano no lo oculta (revisión de la 021b-1). Si una consulta falla (salvo 401), el bloque dice «No se
    pudo cargar.» como texto, sin `role="alert"`, y conserva su enlace a la página, que tiene «Reintentar» (DT-21). Un 401
    lleva al ingreso como en las demás páginas (`useAlPerderSesion`). Un bloque que falla no oculta a los otros.
59. **Sin acciones y sin choques de nombres.** El inicio solo tiene enlaces: no abre ni cierra la caja, no cobra, no
    aprueba ni rechaza. Ningún enlace ni encabezado nuevo tiene un nombre igual a una opción del menú, ni que encaje con
    las expresiones que usan las pruebas de hoy sobre `/panel` (`/^Caja/`, `/Pagos por verificar/`, `/Solicitudes de
    inscripción/`, `/Asistencia/`, `/^Mensualidades/`, `/^Historial de caja/`, `/Alumnos y carnets/`, `/Clases
    particulares/` y las demás del criterio 22): de ahí «Ver la caja», «Abrir la caja», «Ir a la bandeja» e «Ir a las
    solicitudes». No agrega `nav`, `role="status"` ni `role="alert"`, y no dibuja listas cuando no hay datos.
60. **Guía del inicio.** La guía local (`docs/guia-local-windows.md`) y el `README.md` dejan de describir el inicio con
    tarjetas para la Secretaria y el Admin: se llega a cada pantalla por el menú, y el inicio muestra el resumen de este
    criterio (deuda de la 021a, backlog).

### B. Caja

61. **Caja del día.** `PaginaCaja` con la guía: `h1` «Caja del día» con la escala del criterio 3; el mensaje de lo hecho
    (`p` con `role="status"`, mismo texto) con los colores de éxito; los avisos y alertas de hoy con `Aviso` y `Alerta`;
    «Cargando la caja…» con `Cargando` (mismo texto y rol). `ResumenCaja` (región «Resumen de la caja»): «Caja del
    {fecha}» pasa de `p` a `h2` con el mismo texto (DT-24; corrige `heading-order`), la insignia «Abierta» o «Cerrada»,
    y las tres tarjetas `li` de «Efectivo esperado», «Yape esperado» y «Transferencia esperada» (con su `h3`) con el
    monto grande en `MontoAnimado` y, debajo, el mismo detalle que hoy tiene cada tarjeta. `ListaMovimientos` (lista «Movimientos»): mismos `li` y
    textos; el monto de un egreso con el token de error (`text-error`, DT-25) y el de un ingreso en azul noche. Las
    barras por método no van aquí, solo en el inicio (DT-23).
62. **Botones de la caja en la barra de acciones.** «Registrar egreso», «Cerrar caja» y «Reabrir caja» van en
    `BarraDeAcciones`, en el mismo lugar del DOM (antes del resumen). En el celular se ven al final del contenido, fijos
    sobre la barra inferior mientras se desplaza la página; desde tablet, arriba como hoy (DT-27). La frase para la
    secretaria con la caja cerrada («La caja de hoy ya está cerrada…») queda donde está. El botón «Abrir caja» de
    `FormularioApertura` va en `BarraDeAcciones` al final del formulario. Ningún control con el foco queda tapado por la
    barra de acciones ni por la barra inferior.
63. **Apertura, egreso, cierre y reapertura.** `FormularioApertura` (región «Abrir caja»), `DialogoEgreso`,
    `DialogoCierre` (diferencia en vivo con su palabra «Cuadra», «Sobrante de…» o «Faltante de…» y el color de éxito,
    atención o error: el texto lleva el significado), `DialogoReapertura` y `ResultadoDelCierre` (región «Resultado del
    cierre», `h2` «Cierre de caja» y sus `h3`) con tokens y componentes de la 021a; mismos campos, etiquetas, textos,
    roles y orden. «Revisando la caja…» con `Cargando` (mismo texto y rol).
64. **Historial y detalle.** `PaginaHistorialCajas`: filtro con `CampoTexto` y «Filtrar»; la lista «Cajas» como filas en
    PC y tarjetas en el celular; el enlace de cada caja con el anillo de foco de la 021a (hoy `focus-visible:outline-2`).
    `DetalleCaja`: `h1` «Detalle de la caja», «← Volver al historial de caja», `ResumenCaja` como en el criterio 61,
    movimientos como en la caja del día y `CierresDeLaCaja` con un `article` «Cierre N» por cierre como tarjeta. Los
    botones «Descargar PDF del cierre N» (texto «Descargar PDF» o «Preparando el PDF…»), «Reabrir caja», el campo «Motivo
    de la reapertura», los mensajes y las alertas dentro de cada `article` no cambian de texto, rol ni lugar (pruebas
    protegidas de la 006); no se agrega ninguna `Alerta`.

### C. Pagos y ticket

65. **Bandeja.** `PaginaPagos`: `h1` «Pagos por verificar», «Actualizar», la lista «Pagos por verificar» con un
    `article` «Pago de …» por pago como tarjeta (DT-28): nombre, rótulo, insignia del método, monto destacado con
    `tabular-nums`, número y fecha de operación, envío, descuento o clase particular si los hay, y el aviso de mes
    terminado como hoy. Botones «Ver el comprobante» (secundario), «Rechazar» (peligro) y «Aprobar» (primario), con sus
    `aria-label` de hoy. «Cargando pagos…» con `Cargando`.
66. **Nombre visible contenido en el accesible (deuda de `axe`).** El texto visible del botón del comprobante pasa de «Ver
    comprobante» a «Ver el comprobante», para que esté contenido en su nombre accesible («Ver el comprobante de …», que
    no cambia) y `label-content-name-mismatch` no falle (WCAG 2.5.3; DT-26).
67. **Rechazo con sacudida.** Al rechazar un pago, el mensaje de lo hecho (`p` con `role="status"`, mismo texto) aparece
    con `IconoResultado tipo="error"` al lado (aspa y sacudida de 400 ms, decorativo, fuera del `p`). `DialogoRechazarPago`
    con la guía: campo del motivo, botón de peligro, mismos textos.
68. **Aprobación con check.** En `DialogoAprobarPago`, el resultado «Pago aprobado: …» (`p` con `role="status"`, mismo
    texto) aparece en color de éxito con `IconoResultado tipo="exito"` al lado (rebote y check de 450 ms, decorativo,
    fuera del `p`), en el mismo momento que hoy (criterio 37). «Cerrar» y el enlace «Imprimir ticket» con el aspecto de
    botón y 44 px. Antes de aprobar: «Revisando la caja…» con `Cargando`, la alerta de caja cerrada y «Ir a la caja» como
    hoy.
69. **Visor del comprobante y ticket.** `VisorComprobante`: `Modal` amplio con la imagen contenida en el ancho y en el
    alto disponibles, sin desborde a 360 px; «Cargando la imagen…» con `Cargando`. `PaginaTicket`: enlace de vuelta, `h1`
    «Ticket N.º X», «Imprimir» en `BarraDeAcciones` (DT-27), «Cargando el ticket…» con `Cargando`, error con `Alerta` y
    «Reintentar» como hoy. `TicketImpreso` no cambia (DT-31) y la impresión sigue idéntica (criterio 5 de la 021a).

### D. Solicitudes

70. **Lista de solicitudes.** `PaginaSolicitudes`: filtro como control segmentado (botones con `aria-pressed`, 44 px, el
    anillo de foco de la 021a en vez de `focus-visible:outline-2`); lista «Solicitudes» con un `article` «Solicitud
    {código}» por solicitud como tarjeta: código, insignia del estado (la de «En verificación» con `latido`), persona,
    plan, clases, mes, monto con `tabular-nums`, vencimiento de la reserva, ajuste, descuento y pago como hoy; botones de
    hoy con sus estilos. Para que cada texto visible esté al inicio de su nombre accesible, que no cambia
    (`label-content-name-mismatch`, WCAG 2.5.3; DT-26), cambian los textos visibles de estos botones y enlaces de cada
    tarjeta:

    | Hoy | Pasa a | Nombre accesible (no cambia) |
    | --- | --- | --- |
    | «Agregar foto» | «Agregar la foto» | «Agregar la foto de la solicitud {código}» |
    | «Aplicar código» | «Aplicar un código» | «Aplicar un código a la solicitud {código}» |
    | «Ajustar monto» | «Ajustar el monto» | «Ajustar el monto de la solicitud {código}» |
    | «Quitar código» | «Quitar el código» | «Quitar el código de la solicitud {código}» |
    | «Imprimir ticket» | «Imprimir el ticket» | «Imprimir el ticket de la solicitud {código}» |

    No cambian los títulos de los diálogos (el de la foto sigue «Agregar foto»), los botones de confirmar dentro de los
    diálogos de código («Aplicar código», «Quitar código», sin `aria-label`) ni los enlaces «Imprimir ticket» de los
    resultados de aprobar y de cobrar (sin `aria-label`). «Cargando solicitudes…» con `Cargando`.
71. **Diálogos de solicitudes.** `DialogoCobrarEfectivo`, `DialogoAjustarMonto`, `DialogoCodigoDeSolicitud` (con
    `LineasDeDescuento` y `CampoCodigoDescuento`), `DialogoCancelarSolicitud` y el diálogo de la foto (`DialogoFoto`,
    `CampoFoto`, `CapturaCamara`) con la guía; mismos campos, textos y roles. «Calculando el monto…» sigue en línea
    (`span`). Un cobro en efectivo confirmado muestra su resultado (`role="status"`, mismo texto) con `IconoResultado
    tipo="exito"` al lado (DT-29); dentro del resultado sigue habiendo un solo `status`.

### E. Alumnos, mensualidades y clases particulares

72. **Buscador de alumnos.** `PaginaAlumnos` y `BuscadorDeAlumnos` con la guía; la lista «Alumnos encontrados» como filas
    en PC y tarjetas en el celular, con el `h2` del nombre; el enlace de cada alumno con el anillo de foco de la 021a (hoy
    `focus-visible:outline-2`) y la elevación al pasar el cursor.
73. **Ficha del alumno.** `PaginaCarnetAlumno`: `VistaCarnet` (`article` «Carnet de …», `h2` con el nombre, QR,
    «Preparando el QR» con `Esqueleto` y el mismo texto) como tarjeta destacada; botones del carnet (foto, PDF, regenerar
    QR) de 44 px; `SeccionFicha`, `DatosMedicos`, `AsistenciaDelMes` (con `ListaDeAsistencia`; la región «Asistencia», la
    lista del mes y los `dt`/`dd` con su padre de hoy), `SeccionMensualidad` (región «Mensualidad»), `ProgresoParaRecepcion`
    (sin campos ni botones), `SeccionFotos` con `GaleriaPorMes` (anillo de foco de la 021a en vez de `outline-2`),
    `VisorDeFoto`, `SubirFotos`, `DialogoBorrarFoto`, `SeccionUsoDeImagen`, `SeccionRecuperables` y sus cuatro diálogos,
    `DialogoRegenerarQr`, `DialogoAsistenciaPosterior` y `DialogoFoto` con la guía, en el mismo orden de secciones y de
    encabezados. Cada «Cargando …» de la ficha con `Cargando` (mismo texto y rol). Sin anillo de clases en esta entrega
    (DT-33).
74. **Mensualidades.** `PaginaMensualidades`: el único `status` («Mensualidades de … Hoy es …») igual; filtros con el
    anillo de foco de la 021a (hoy `outline-2`); los grupos por día y la lista «Alumnos» como filas en PC y tarjetas en el
    celular; `DialogoRenovar` (región «Cotización», «Código de descuento (opcional)») y `DialogoCambiarHorario` con la
    guía. Una renovación en efectivo confirmada muestra `IconoResultado tipo="exito"` junto a su resultado (DT-29).
75. **Clases particulares.** `PaginaClasesParticulares` y sus componentes (`ListaDeClases`, `TarjetaDeClase`,
    `ClasesPorCobrar`, `ClasesPorRegistrar`, `BuscadorDePersona`, `FormularioClaseParticular`, `DialogosDeGestion`,
    `DialogoCobrarClase`, `DialogoRegistrarAsistencia`) con la guía: pestañas como control segmentado, listas «Clases por
    registrar» y «Personas encontradas» como tarjetas, un solo `status` donde hoy hay uno. Un cobro confirmado de una clase
    particular muestra `IconoResultado tipo="exito"` junto a su resultado (DT-29). En cada tarjeta de «Por registrar»
    el botón dice «Registrar la asistencia» (DT-26); el de confirmar del diálogo sigue diciendo «Registrar asistencia».

### F. Comunes a todas las pantallas de la entrega

76. **Tokens en vez del puente.** Los archivos de la entrega (lista de `plan-021b.md`), salvo `TicketImpreso`, no usan
    clases de la paleta por defecto de Tailwind (`sky-*`, `slate-*`, `red-*`, `amber-*`, `emerald-*` ni otras), ni
    `bg-white`, `text-white` o `ring-white`, ni colores, sombras o radios sueltos (`#…`, `rgb(…)`, `rounded-2xl`,
    `shadow-sm`), ni `focus-visible:outline-2`: usan los tokens, utilidades y componentes de la 021a (`text-sobre-aqua`
    sobre aqua profundo). Al terminar, estas pantallas ya no dependen del puente de paleta. El revisor lo comprueba con la
    búsqueda de `plan-021b.md`; la prueba general es de la 021e.
77. **Escala y cifras.** `h1` con `titulo-pagina`, `h2` de sección con `titulo-seccion`, títulos de tarjeta con
    `titulo-tarjeta`; montos, horas, fechas y números de operación o de ticket con `tabular-nums`.
78. **Carga.** Cada texto de carga de la entrega («Cargando la caja…», «Cargando el historial…», «Revisando la caja…»,
    «Cargando pagos…», «Cargando el ticket…», «Cargando la imagen…», «Cargando solicitudes…», «Cargando la ficha…»,
    «Cargando el carnet…», «Cargando la asistencia…», «Cargando las mensualidades…», «Cargando la mensualidad…»,
    «Consultando el horario…», «Cargando el uso de imagen…», «Cargando las clases recuperables…», «Cargando las
    recuperaciones agendadas…», «Cargando clases…», «Cargando {…}…» del progreso y los demás de estos archivos) pasa a
    `Cargando` o `Esqueleto` con el mismo texto y el mismo rol (con `role="status"` donde hoy lo hay y sin él donde no).
    No quedan `animate-pulse` ni círculos girando.
79. **Foco y tamaño.** Todo control de estas pantallas y de sus diálogos muestra el anillo de 3 px en aqua profundo con
    2 px de separación (criterio 39) y mide al menos 44 px de alto, y de ancho si es solo un ícono (criterio 40), en los
    tres anchos; los enlaces sueltos con aspecto de botón («Imprimir ticket», «Ir a la caja», «← Volver…») también. Los
    enlaces dentro de un párrafo quedan exceptuados, como en la 021a. _(prueba obligatoria en E2E)_
80. **Sin desborde.** A 360, 768 y 1280 px, `scrollWidth` no supera el ancho de la ventana en cada pantalla de la tabla de
    «Pantallas de la entrega» y con estos diálogos abiertos: registrar egreso, cerrar caja, cobrar en efectivo, aprobar,
    rechazar y el visor del comprobante. Nombres, códigos, números de operación y montos largos cortan línea dentro de su
    tarjeta. _(prueba obligatoria en E2E)_
81. **`axe` sin fallas.** Con movimiento reducido, `axe` sobre `main` de cada pantalla de la entrega (y sobre el diálogo
    abierto en los diálogos del criterio 80), con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y
    `best-practice`, más `label-content-name-mismatch` activada a mano (en `axe` es experimental), no da violaciones. Así se
    cierran las deudas de la 021a: `label-content-name-mismatch` en solicitudes y pagos y `heading-order` en caja,
    detalle de caja, caja con el diálogo de egreso y caja de la secretaria. _(prueba obligatoria en E2E)_
82. **Movimiento.** Las animaciones de la entrega son las del catálogo de la 021a: `entrar` con `retrasoEscalonado` (hasta
    6 hermanos) en las tarjetas del inicio y de las listas, `llenar` en las barras del inicio, `contar` en los totales
    (`MontoAnimado`), `latido` en los comprobantes por verificar y en la insignia «En verificación», `pop` y `trazo` en los
    resultados confirmados, `sacudir` en el rechazo, `elevar` solo en los enlaces de alumnos. Ninguna retrasa un resultado,
    cambia un texto o un rol, ni desmonta nada (criterio 37). Con movimiento reducido no hay animaciones en curso en
    ninguna pantalla de la entrega, ni después de aprobar o rechazar, y los totales muestran su valor final desde el
    primer dibujo. _(prueba obligatoria en E2E)_

### G. Verificación y lo existente

83. **Lo existente sigue pasando.** La suite completa (Vitest, E2E, lint, tipos y `npm run build`) pasa. Las pruebas
    protegidas no cambian. Las no protegidas no cambian salvo estas, con un comentario que cite «spec 021b, criterio 83»
    y sin quitar comprobaciones:
    - `frontend/src/modulos/panel/MarcoPanel.test.tsx`, «sin peticiones nuevas (criterio 21)» (líneas 378 a 389): para
      ADMIN y SECRETARIA, la prueba abre `/cambiar-clave` (una página del marco que no consulta nada) en lugar de
      `/panel`, porque el inicio de recepción pide ahora sus tres rutas (criterio 57), que son de la página y no del
      marco. ENTRENADOR sigue en `/panel`. Lo esperado (solo la sesión y `GET /api/mi-academia`, una vez) no cambia; lo que
      pide `/panel` para el Admin y la Secretaria lo fija la prueba nueva del criterio 84 (DT-22).
    - `frontend/src/modulos/caja/Caja.test.tsx`, línea 435: `toHaveClass('text-red-800')` pasa a
      `toHaveClass('text-error')`. Comprueba lo mismo (el monto del egreso en el color de error), ahora con el token
      (DT-25).
    - `frontend/src/modulos/foto/FotoDelPanel.test.tsx`, línea 354: `toHaveTextContent('Agregar foto')` pasa a
      `toHaveTextContent('Agregar la foto')`, por el cambio de texto visible del criterio 70. El nombre accesible que
      busca la misma prueba no cambia.

    Si al implementar aparece otra prueba no protegida que fije la estructura vieja, se para y se avisa al orquestador,
    que la agrega aquí con su motivo antes de tocarla.
84. **Pruebas nuevas (no protegidas).** Vitest:
    - inicio de recepción: bloques según el permiso (Admin, Secretaria; ninguno para Entrenador y Alumno); peticiones
      exactas del criterio 57; caja abierta, cerrada, de otro día y sin caja; sumas y partes en céntimos (por ejemplo
      `"0.10"` + `"0.20"` = `S/ 0.30`, total cero, montos de más de 99 999); números y tope de 200; desglose de
      solicitudes; 5 comprobantes como mucho, sin DNI ni número de operación; error de un bloque sin `role="alert"` y sin
      ocultar a los otros; ningún texto con el nombre del usuario fuera del `h1`;
    - las funciones de suma y de parte en céntimos (DT-20), como pruebas unitarias, con montos sin tope de cifras
      enteras (criterio 54): `sumarMontos('9999999999.99', '9999999999.99', '9999999999.99')` da `"29999999999.97"`, y
      `parteDelTotal('9999999999.99', '29999999999.97')` da 33 sin lanzar error;
    - `IconoResultado` presente al aprobar, al rechazar y en los cobros del criterio 71, 74 y 75, sin cambiar el único
      `status` del resultado.

    Playwright: un bloque nuevo en `e2e/pruebas/diseno.spec.ts` para la 021b, con su propia siembra, que comprueba los
    criterios 79 a 82 en las pantallas de la entrega con Admin y Secretaria, y el criterio 62 a 360 px (la barra de
    acciones de la caja queda visible abajo y el foco no queda tapado).
85. **Capturas.** `e2e/capturas/pantallas.ts` suma el inicio de recepción con datos (caja abierta con ingresos, comprobantes
    y solicitudes), los resultados del buscador de alumnos y estos diálogos: cobrar en efectivo, ajustar monto, aprobar,
    rechazar, ver el comprobante y cerrar caja, abiertos por nombre o expresión, sin confirmar nada (no cambian datos). Se
    toman las de `antes` sobre `main` al empezar y las de `despues` al terminar (DR-18), y se revisa a mano que la
    impresión del ticket sea idéntica.
86. **Documentación.** `docs/arquitectura.md` (sección de la 021) anota lo que suma la 021b: el inicio de recepción y sus
    tres rutas, las funciones de suma en céntimos, la barra de acciones con su orden visual en el celular y qué pantallas
    ya no usan el puente. Los textos que cambian en los criterios 66 y 70 («Ver comprobante» → «Ver el comprobante» en
    pagos; «Agregar foto» → «Agregar la foto», «Aplicar código» → «Aplicar un código», «Ajustar monto» → «Ajustar el
    monto», «Quitar código» → «Quitar el código» e «Imprimir ticket» → «Imprimir el ticket» en las tarjetas de
    solicitudes) se usan con su forma nueva en `docs/guia-local-windows.md`, `docs/arquitectura.md`, el `README.md` y la
    guía de uso, donde se refieran a esos botones (no a los que el criterio 70 deja igual). La guía local y el `README.md`
    además corrigen el inicio (criterio 60); el resto de la revisión de la guía de uso sigue para el cierre de la 021e
    (backlog). La nota de la 021 en `specs/backlog.md` registra el avance.

## Casos límite

- Caja abierta con ingresos solo en efectivo: las barras de Yape y transferencia en 0 % con «S/ 0.00»; caja recién abierta
  sin movimientos: total «S/ 0.00», «0 ingresos» y las tres barras en 0 %.
- Montos grandes (por ejemplo `"123456.78"`): el total y las barras no desbordan a 360 px y la suma no pierde céntimos.
- Partes que no suman 100 por el redondeo (33 + 33 + 33): se aceptan; cada barra lleva su monto en texto.
- La caja cambia mientras el inicio está abierto (otra persona cobra): se actualiza al volver a la pestaña
  (`refetchOnWindowFocus` de hoy) y `MontoAnimado` cuenta desde el valor anterior.
- Medianoche con el inicio abierto: la fecha cambia sola; la caja de ayer sigue abierta y el bloque pasa a «Caja del
  DD/MM/AAAA» cuando la API la marque `deOtroDia` al volver a pedirla.
- Exactamente 200 comprobantes o solicitudes: «200 o más».
- Un comprobante sin solicitud (renovación o clase particular): rótulo de la bandeja, sin código.
- Un Admin que además es el único usuario: ve los tres bloques; una Secretaria a la que en el futuro se le quite un
  permiso: ve solo los bloques que puede.
- Nombre de persona o código muy largo en una tarjeta de pago o solicitud a 360 px: corta línea, sin empujar los botones.
- Imagen del comprobante muy alta o muy ancha: se ve entera dentro del `Modal` en los tres anchos.
- Caja del día en el celular con el teclado abierto en un diálogo: el `Modal` tapa la barra de acciones (capas de DT-14).
- Imprimir el ticket desde el celular: la barra de acciones no se imprime (`print:hidden`).
- `StrictMode`: el conteo de los totales y el check no se duplican.

## Reglas de negocio aplicables

- Sección 2.1 y `MATRIZ_PERMISOS`: cada bloque del inicio depende de su permiso; la API sigue decidiendo.
- D-04 y RN-17: un Yape suma a la caja al verificarlo; el inicio muestra lo que dice `resumen.ingresos`, sin recalcular.
- D-03 y DR-19: montos con `formatearSoles`; sumas en céntimos enteros.
- D-14 y Ley 29733: el inicio no muestra DNI, teléfono ni datos médicos; `DatosMedicos` sigue visible solo donde hoy.
- RNF-12: fecha de hoy en America/Lima, en español.

## Contrato

- **Endpoints:** ninguno nuevo ni modificado. El inicio usa `GET /api/cajas/actual`, `GET /api/pagos/pendientes` y
  `GET /api/solicitudes?estado=ACTIVAS`, que ya existen.
- **Eventos:** ninguno.
- **Permisos:** sin cambios.

## Cambios al modelo de datos

- Ninguno.

## Fuera de alcance

- Cualquier cambio de API, contratos, base, permisos o lógica de caja, pagos, verificación, cobros o aforo.
- Aprobar o rechazar desde el inicio (PQ-B1); «Clases de hoy» (PQ-B2); «Asistencias hoy» y «reservan el último cupo»
  (no hay ruta: dashboard de la Fase 3).
- Buscador, contadores o estado de la caja en la cabecera o el menú (criterio 21 de la 021a).
- La pantalla de asistencia con QR (021c, DR-16) y el panel del alumno y del entrenador (021c), aunque usen componentes
  migrados aquí.
- `TicketImpreso` y su impresión (021e, DT-31); los PDF del carnet y del cierre.
- Anillo de clases usadas en la ficha (021c lo pone en el panel del alumno; DT-33).
- La prueba general que impide la paleta por defecto y el retiro del puente (021e).

## Impacto en especificaciones anteriores

- **021a, criterio 28 y DR-13:** el inicio del Admin y la Secretaria se llena con el resumen de recepción (previsto en el
  inventario de `spec.md`).
- **021a, criterio 47:** tres pruebas no protegidas más se ajustan (criterio 83).
- **006, 006b, 007a:** misma caja, cierres, PDF, aprobación y ticket; solo cambia la apariencia. La impresión del ticket
  no cambia.
- **008b:** el botón de la foto en las solicitudes dice «Agregar la foto»; la deuda de la 008b (dice «agregar» aunque ya
  haya foto) sigue igual.
- **021a, criterio 6 (`ESTILO_BOTON.peligro`):** el contorno de 1,5 px en color de error, que no se veía, ahora se ve en
  todas las pantallas que usan `peligro`, también en las que no son de la 021b (desvío aceptado en la revisión de la
  021b-1; ver «Riesgos aceptados»).
- **Guías:** la guía local, `docs/arquitectura.md`, el `README.md` y la guía de uso usan los textos nuevos de los
  criterios 66 y 70 (criterio 86).

## Riesgos aceptados

- **Pruebas que fijan textos o estructura.** Muchas pruebas buscan textos exactos, `closest('li')`, `closest('p')`,
  `parentElement` de un `dt`, cuentan `article`, `listitem` o `status`, o recorren `list.children`. Se mitiga con la regla
  de no envolver `li` ni mover nodos de texto, y con la parada del criterio 83.
- **Orden visual distinto del DOM en el celular** para los botones de la caja y del ticket (arriba en el DOM, abajo en
  pantalla). Se acepta porque la barra queda siempre a la vista y el lector la anuncia primero, como una barra de
  herramientas; se compensa con el margen de desplazamiento para que el foco no quede tapado (DT-27).
- **`MontoAnimado` en pruebas E2E con texto exacto.** Mientras cuenta, el número visible es otro; las E2E protegidas usan
  `toContainText` (que reintenta e incluye el valor para lectores), así que pasan. Si una E2E usara texto exacto sin
  reintento, se para y se avisa.
- **Tres consultas más al entrar al inicio.** Son las mismas que hace cada pantalla al abrirse y comparten caché: al ir del
  inicio a la caja no se pide dos veces más de lo que ya se pide hoy. Como la caché es compartida, al volver al inicio
  podría verse un instante lo que quedó de la visita anterior; por eso cada bloque usa `useRecienPedida`, igual que
  `PaginaCaja`, y espera la respuesta nueva (criterio 58).
- **Desvíos de estilo aceptados en la revisión de la 021b-1** (se corrigen en la 021e; tarea en `plan-021b.md`):
  - `ESTILO_BOTON.peligro` (de la 021a) no mostraba su borde porque `BASE_BOTON` trae `border border-transparent`. Se
    corrigió con `!` (`border-[1.5px]! border-error!`, y `disabled:border-transparent!`), así que el borde de error se ve
    en todas las pantallas que usan `peligro`, también las que quedan fuera de la 021b. Se acepta: es el aspecto que pide
    el criterio 6 de la 021a.
  - El aviso de «mes terminado» de la bandeja de pagos marca la tarjeta con `border-2! border-atencion!`, por la misma
    pelea con el borde de la utilidad `tarjeta`.
- **Tamaño de la entrega** (unos 70 archivos). Se mitiga trabajando por bloques en orden y, si Bryan lo aprueba, en dos PR
  (PQ-B3).

## Decisiones

- Técnicas, para el orquestador: DT-19 a DT-33 en [`plan-021b.md`](plan-021b.md).
- DR-16 queda confirmado como 021c: la asistencia con QR no es de esta entrega.

## Preguntas abiertas

- **PQ-B1. ¿Aprobar y rechazar desde el inicio, como en la referencia?** Propuesta: no. El inicio muestra cuántos hay y
  los 5 más antiguos, con «Ir a la bandeja». Aprobar exige ver el comprobante, comparar con el Yape y revisar que la caja
  esté abierta; la bandeja ya hace todo eso y está a un clic. Duplicarlo en el inicio duplica un flujo de la ruta crítica
  y sus pruebas. Decidido por Bryan el 08/12/2026: no.
- **PQ-B2. ¿«Clases de hoy» con su aforo en el inicio del Admin?** La ruta existe solo para el Admin y da la ocupación
  del mes, no la de hoy; la Secretaria no la puede pedir. Propuesta: no; va con el dashboard de la Fase 3, junto con
  «Asistencias hoy» (que no tiene ruta). Decidido por Bryan el 08/12/2026: no.
- **PQ-B3. ¿Dos PR para la 021b?** Propuesta: sí, con esta misma spec. 021b-1: inicio, caja, pagos, ticket y solicitudes
  (criterios 51 a 71 y 76 a 86 sobre esas pantallas). 021b-2: alumnos y ficha, mensualidades y clases particulares
  (criterios 72 a 75 y 76 a 86 sobre esas). Cada parte con sus capturas, su revisión y su cierre; son unos 35 archivos
  cada una y se revisan mejor. Decidido por Bryan el 08/12/2026: dos PR (021b-1 y 021b-2).
