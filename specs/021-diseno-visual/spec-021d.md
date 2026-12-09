# 021d · Páginas públicas, ingreso y plataforma

- **Historia:** cuarta entrega de la [021 · Diseño visual](spec.md) (DR-9). Plan en [`plan-021d.md`](plan-021d.md) y
  tareas en [`tasks-021d.md`](tasks-021d.md).
- **Requerimientos:** RNF-01 (celular), RNF-10 (navegadores), RNF-12 (español, Lima y soles); HU-01 y HU-02 (formulario
  de inscripción y elección de días y horario, solo su apariencia), HU-05 (acceso y cambio de contraseña), HU-08 (pago
  por Yape o transferencia con foto, solo su apariencia); sección 2.1 (matriz de permisos). D-03, D-05 (seguimiento de
  la solicitud), D-14, D-29 (Superadmin), D-31.
- **Decisiones de la 021 que aplica:** DR-1 y DR-2 (estilo y colores), DR-3 y DR-10 (marca: nombre con distintivo
  genérico, sin logo), DR-5 (tres anchos, 44 px, botones al alcance del pulgar), DR-7 y DR-12 (animaciones y
  duraciones), DR-11 (foco), DR-15 (componentes propios), DR-18 (capturas locales), DR-19 (formato de montos). Respeta
  los criterios 1 a 120 de la 021a, la 021b y la 021c, sus decisiones técnicas DT-1 a DT-55, y las pruebas protegidas
  de la 001, 002, 005, 007 y 013 a 020 que pasan por estas pantallas (entre ellas, la E2E `descuentos.spec.ts`).
- **Referencia:** no hay diseño de referencia para estas pantallas (`referencia/` solo tiene la guía, recepción,
  asistencia y el panel del alumno). Se aplica [`referencia/Main.dc.html`](referencia/Main.dc.html) (guía de estilo)
  con los componentes de la 021a.
- **Ruta crítica:** no. Es la apariencia de pantallas que sí son de la ruta crítica en su comportamiento (entradas
  públicas, autenticación, aislamiento entre academias y D-29). Por eso rigen las reglas obligatorias de abajo, como en
  la 021b y la 021c.
- **Estado:** aprobada por Bryan el 09/12/2026, con las propuestas de PQ-D1 a PQ-D4 (al final); el orquestador confirmó
  las decisiones técnicas DT-56 a DT-70 de [`plan-021d.md`](plan-021d.md).

## Objetivo

Que quien todavía no es alumno, y quien entra al sistema, vea AquaGestión con la apariencia de la guía desde la primera
pantalla. El cliente se inscribe en el celular paso a paso, con un indicador que dice en qué paso va y cuántos faltan, y
con «Atrás» y «Siguiente» al alcance del pulgar. Al terminar ve un check y su código bien destacado. Después consulta su
solicitud y entiende su estado de un vistazo, por el color, el ícono y el texto. El alumno y el personal ingresan y
cambian su contraseña en una tarjeta clara. El Superadmin administra las academias en un marco propio, sin datos internos
de ninguna academia (D-29). Nada de lo que hace cada pantalla cambia: ni la API, ni los contratos, ni las validaciones,
ni los límites de archivos, ni los tokens, ni los mensajes, ni los pasos.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Reglas
obligatorias, como en la 021b y la 021c:

- No cambia ninguna petición, respuesta, contrato, permiso, validación ni regla. Las pantallas piden lo mismo, en el
  mismo orden, con los mismos cuerpos, cabeceras y claves de idempotencia (criterios 128, 138, 144 y 148).
- No cambian los límites ni los tipos de archivo (JPG o PNG de hasta 5 MB), el manejo del token de seguimiento (en
  memoria, nunca en el almacenamiento, la dirección del documento ni el título), `no-referrer`, la vista mínima del
  seguimiento ni la del Superadmin (D-29).
- Ninguna prueba protegida se modifica, borra ni debilita, y todas pasan.
- Las pruebas no protegidas no se modifican (criterio 157). Si alguna falla por la estructura nueva, se para y se avisa.
- Se conservan los roles, los nombres accesibles, los textos, los títulos de los documentos, el orden de los controles
  en el DOM y la estructura de listas (`ul > li` sin envoltorios, `dt`/`dd` con su padre de hoy). Ningún texto nuevo
  repite el nombre de la academia, el código de la solicitud, el nombre del cliente ni el correo del Superadmin fuera de
  donde ya están.

## Pantallas de la entrega

| Pantalla | Ruta | Quién | Marco |
| --- | --- | --- | --- |
| Estado del sistema | `/` | Cualquiera | Tarjeta centrada (DT-57) |
| Página no encontrada | `*` | Cualquiera | Tarjeta centrada |
| Ingreso de la academia: normal, cargando, academia suspendida o inexistente, error de carga | `/a/:nombreCorto/ingresar` | Personal, alumno y apoderado | Tarjeta centrada |
| Inscripción: cada paso, el error con código y la confirmación | `/a/:nombreCorto/inscripcion` | Cliente | `MarcoPublico` amplio |
| Consulta de la solicitud con código y DNI | `/a/:nombreCorto/solicitud` | Cliente | `MarcoPublico` |
| Seguimiento con el comprobante y la foto | `/a/:nombreCorto/solicitud/:token` | Cliente | `MarcoPublico` |
| Cambiar contraseña: obligatorio y voluntario | `/cambiar-clave` | Cuentas de academia | Marco del panel (021a) |
| Ingreso de la plataforma | `/plataforma/ingresar` | Superadmin | Tarjeta centrada |
| Academias: lista, «Nueva academia», «Suspender», «Reactivar», «Administradores» (con «Nuevo administrador» y «Restablecer contraseña») | `/plataforma/academias` | Superadmin | Marco propio de la plataforma (DT-66) |

Los componentes compartidos que ya migró la 021a o la 021b no se vuelven a migrar: `MarcoPublico` (salvo la variable
del criterio 132), `MensajeDePagina`, `TelefonoAcademia`, `CampoFoto`, `CapturaCamara`, `CampoCodigoDescuento`,
`LineasDeDescuento`, `Modal` y los de `ui.tsx`. La lista exacta de archivos está en `plan-021d.md`.

Quedan fuera, aunque compartan módulo: `PaginaDescuentos` y `DialogoDescuento` (021e), y `lib/estado-solicitud.ts`, que
comparten el panel y la bandeja y no cambia (DT-64).

## Diseño por pantalla y ancho

| Pantalla | Celular (360 px) | Tablet (768 px) | PC (1280 px) |
| --- | --- | --- | --- |
| `/`, no encontrada, ingresos | Tarjeta a todo el ancho con 16 px de margen | Tarjeta centrada de 384 px (`max-w-sm`) | Igual que tablet |
| Inscripción | Paso en una tarjeta; «Paso X de N» y barra; «Atrás» y «Siguiente» pegados abajo (PQ-D3) | Indicador con los pasos en círculos; botones al final de la tarjeta | Igual que tablet, con el ancho amplio del marco |
| Confirmación | Check, título, código destacado y enlace en tarjetas apiladas | Igual, más aire | Igual que tablet |
| Consulta y seguimiento | Tarjeta de la solicitud con el estado arriba; comprobante y foto debajo | Igual que celular | Igual; los datos en dos columnas dentro de la tarjeta |
| Cambiar contraseña | Tarjeta dentro del marco del panel | Igual | Igual, con el ancho del formulario de hoy |
| Plataforma | Cabecera propia; academias en tarjetas apiladas; acciones debajo del nombre | Igual, acciones a la derecha | Igual que tablet |

## Criterios de aceptación de la 021d

Cada criterio es verificable en la web con la API simulada (Vitest) o en el navegador (Playwright), según se indique.

### A. Piezas comunes

121. **Distintivo.** El cuadro con las olas de `MarcaAcademia` (aqua profundo, ícono `Waves`, `aria-hidden`) pasa a un
     componente `Distintivo`, que `MarcaAcademia` usa sin cambiar su DOM ni sus clases: las pruebas de la 021a de la
     marca y del marco público pasan igual. `Distintivo` acepta un tamaño (`normal`, el de hoy, y `grande`, de 56 px)
     y no tiene texto ni rol (DT-56).
122. **Tarjeta centrada.** Un componente `TarjetaCentrada` dibuja un `main` con el fondo de la guía que centra una
     `section` con la utilidad `seccion`, el `Distintivo` grande arriba y la entrada `entrar`. Lo usan `/`, la página no
     encontrada y los dos ingresos, que hoy dibujan cada uno su `main` y su `section`. Cada página conserva su `h1`, su
     texto y el ancho de hoy (`max-w-sm`); el `main` sigue siendo uno solo por página (DT-57).

### B. Estado del sistema y página no encontrada

123. **`/`.** La tarjeta centrada muestra el `h1` «AquaGestión» con `titulo-pagina` y debajo el mismo `p` con
     `role="status"` y `aria-live="polite"` de hoy, con los mismos cuatro textos. El punto de color pasa a tokens:
     «Comprobando el sistema…» con `PuntoLatido` (en lugar de `animate-pulse`), «Sistema en línea» con un punto
     `exito`, «Sin conexión con la base de datos» con un punto `atencion` y «No se pudo contactar al servidor» con uno
     `error`; el texto, en `noche` o `pizarra`, con contraste AA. La página sigue sin enlaces, con un solo `status`, sin
     la palabra `/plataforma` en el HTML y con el título «AquaGestión» (DT-68).
124. **No encontrada.** La tarjeta centrada con el `h1` «Página no encontrada», el texto «La dirección que abriste no
     existe.» y el enlace «Volver al inicio» (`href="/"`) con el aspecto del botón primario (`ESTILO_BOTON.primario`),
     sin `focus-visible:outline-2` ni `text-white`.

### C. Ingreso y contraseña

125. **Ingreso de la academia.** La tarjeta centrada (no `MarcoPublico`, para no repetir el nombre: DT-57) muestra el
     `h1` con el nombre de la academia, «Ingresa con tu DNI», `TelefonoAcademia`, los campos «DNI» y «Contraseña» con sus
     atributos de hoy (`inputMode="numeric"`, `autoComplete`, `type="password"`), la `Alerta` de error, el botón
     «Ingresar» o «Ingresando…» primario a todo el ancho y los dos párrafos de ayuda con sus textos exactos. Mientras
     carga, `Cargando` con el texto «Cargando…» visible y `role="status"`. Con la academia suspendida o inexistente, el
     `h1` sigue siendo «AquaGestión» y el mensaje sigue con `role="alert"`; con el error de carga, la `Alerta` y
     «Reintentar». Un solo `alert` por error, como hoy.
126. **Ingreso de la plataforma.** La tarjeta centrada con el `h1` «AquaGestión», «Ingreso a la plataforma», los campos
     «Correo» (`type="email"`) y «Contraseña», la `Alerta` con el mensaje de hoy y el botón «Ingresar» primario a todo el
     ancho. No muestra nombres de academias ni enlaces a ellas.
127. **Cambiar contraseña.** Dentro del marco del panel, el formulario en una tarjeta `seccion` con el `h1`
     «Cambiar contraseña» (`titulo-pagina`), el texto del modo obligatorio o del voluntario, los tres campos con su ayuda
     exacta, la `Alerta` de 423 y la general, y los botones de hoy: «Guardar contraseña nueva» primario y, solo en el
     modo voluntario, el enlace «Cancelar» con el aspecto del botón secundario. En el modo obligatorio la página sigue sin
     ningún enlace. El orden de los botones en el DOM no cambia.
128. **La autenticación no cambia.** No cambian `sesion/hooks.ts`, `sesion/api.ts`, `sesion/mensajes*`, el contexto de
     la sesión, `RutaConSesion`, `plataforma/api.ts`, `plataforma/hooks.ts`, ni los efectos de las páginas que limpian la
     caché al entrar (`removeQueries` del ingreso de la academia, `clear()` del de la plataforma), ni a dónde lleva cada
     ingreso, ni el esquema y la clasificación de errores de `PaginaCambiarClave`. En los archivos de las páginas solo
     cambian clases, envoltorios visuales y componentes de presentación; el orquestador lo comprueba con `git diff`.

### D. Inscripción

129. **Estructura.** Dentro de `MarcoPublico` amplio, una cabecera con el `h1` «Inscripción» (`titulo-pagina`), la
     introducción de hoy y el enlace «Consulta tu solicitud» dentro de su párrafo. Debajo, el indicador de avance
     (criterio 130) y el paso en una tarjeta `seccion`. «Cargando el formulario…» pasa a `Cargando` con el mismo texto y
     `role="status"`; el error de carga conserva su `Alerta` y «Reintentar».
130. **Indicador de avance.** El `nav` «Avance de la inscripción» conserva el `p` «Paso {n} de {total}» (un solo
     elemento con ese texto) y la barra decorativa (`aria-hidden`), ahora con la pista `hundido`, el relleno en aqua
     profundo y una transición del ancho de 500 ms. La lista ordenada sigue oculta en el celular y desde 640 px muestra
     cada paso con un círculo decorativo (`aria-hidden`, sin texto): el hecho con un check sobre aqua profundo, el actual
     con borde aqua profundo y punto relleno, y el que falta en `hundido`, unidos por una línea. El texto de cada `li`
     sigue siendo «{n}. {Etiqueta}» y el actual conserva `aria-current="step"`. No se usa `BarraDeProgreso` ni
     `role="progressbar"` (DT-58, DT-59).
131. **El paso.** La tarjeta del paso conserva el `h2` con la etiqueta del paso, que recibe el foco al avanzar o
     retroceder con la lógica de hoy, el `Aviso`, el `fieldset` deshabilitado mientras se espera y el bloque de error con
     código («Continuar sin el código» y «Consultar mi solicitud con el código y mi DNI»). El contenido del paso entra
     con `entrar` cada vez que cambia de paso, sin `key` nueva ni desmontar el formulario (DT-60).
132. **Botones del paso.** «Atrás» (secundario) y el botón de envío (primario, con sus textos de hoy: «Siguiente»,
     «Calculando…», «Cargando…», «Enviando…», «Enviar inscripción», «Confirmar el nuevo monto y enviar») van en una
     `BarraDeAcciones`: en el celular quedan pegados abajo de la ventana, sin taparse con el teclado ni con el foco; desde
     640 px, al final de la tarjeta. `MarcoPublico` pone `--alto-barra-inferior` en 0 dentro de su contenido, porque las
     páginas públicas no tienen barra inferior. El orden en el DOM sigue siendo «Atrás» y luego el envío (PQ-D3, DT-61).
133. **Pasos de datos.** «¿Desde cuándo?»: cada mes es una tarjeta seleccionable hecha con su `label` y su radio
     nativo, con la elegida marcada con `has-[:checked]` (borde y fondo aqua suave, sin quitar el radio). «Datos
     personales», «Ficha médica» y «Apoderado»: campos de `ui.tsx` en una columna en el celular y dos desde 768 px donde
     hoy van juntos, con las leyendas de sus `fieldset` como `titulo-tarjeta` y los errores con `role="alert"` y color
     `error`. «Cargando los planes y los cupos de ese mes…» pasa a `Cargando` con su texto y su rol (DT-67).
134. **Plan y horario.** El campo «Nivel» como hoy; cada plan es una tarjeta seleccionable (radio nativo,
     `has-[:checked]`) con su nombre en `titulo-tarjeta` y «N veces por semana · N clases al mes · S/ X al mes» con
     `tabular-nums`. Cada día es un grupo (`role="group"` con el nombre del día) en una tarjeta interna con sus
     horarios como casillas seleccionables; «Llena» pasa a `Insignia` `gris` y «N cupos» a texto `pizarra` con
     `tabular-nums`. «Elegiste N de M.» conserva su `aria-live`. Los nombres accesibles de radios y casillas no cambian.
135. **Foto.** El paso «Foto (opcional)» conserva sus textos y usa `CampoFoto` sin cambios (JPG o PNG de hasta 5 MB,
     cámara o galería); solo cambia la tarjeta que lo envuelve.
136. **Resumen.** El cuadro «Monto a pagar» es una tarjeta `destacada` con «Monto a pagar por {mes}», el total en grande
     con `tabular-nums` y `formatearSoles`, `LineasDeDescuento`, el texto del proporcional o del mes completo y «El precio
     ya incluye IGV.». El total no usa `MontoAnimado`: el primer «S/ N.NN» del texto de la región sigue siendo el total
     (DT-62). «Lo que elegiste» sigue como `dl` en una tarjeta; `CampoCodigoDescuento` y los consentimientos
     (`CampoCasilla`) como hoy, en su `fieldset`.
137. **Confirmación.** Arriba, `IconoResultado` de éxito (pop y trazo), fuera del `h1` «Tu solicitud quedó registrada»;
     el `Aviso` de guardar el código; las líneas de la foto con sus roles de hoy. «Tu código» es una tarjeta `destacada`
     con el código en grande, `font-mono` y `tabular-nums`, en un solo elemento con ese texto, y «Copiar código». «Tu
     enlace» conserva el enlace completo (que corta línea), «Copiar enlace» y «Ver el seguimiento de mi solicitud» como
     botón secundario. Los avisos «Copiado» y «No se pudo copiar…» conservan su `role="status"`. El enlace de recepción
     sigue saliendo solo al Admin y a la Secretaria de esa academia. El token aparece solo donde aparece hoy (DT-63).
138. **La inscripción no cambia.** No cambian `inscripcion/campos.ts`, `api.ts`, `hooks.ts`, los errores y sus mensajes,
     `pasos/comun*`, `foto/*` ni `descuentos/*`; en `PaginaInscripcion` no cambian la clave de envío, la cotización, el
     envío, los manejadores de errores, el efecto del foco ni `avanzar`. En los archivos de los pasos y de la
     confirmación solo cambian clases, envoltorios visuales y componentes de presentación (comprobado con `git diff`).

### E. Consulta y seguimiento

139. **Consulta.** El `h1` «Consulta tu solicitud», el formulario en una tarjeta con «Código de la solicitud»
     (`placeholder` AQ-XXXXXX) y «DNI», las `Alerta` de hoy, el botón «Consultar» o «Buscando…» primario y, con
     resultado, la tarjeta de la solicitud (criterio 141). El enlace «Ir al formulario de inscripción» sigue dentro de su
     párrafo.
140. **Seguimiento.** «Buscando tu solicitud…» pasa a `Cargando` con su texto y `role="status"`. El título del documento
     sigue siendo «Seguimiento de tu solicitud · AquaGestión» y vuelve al anterior al salir. El `h1` «Seguimiento de tu
     solicitud», la tarjeta de la solicitud, la sección del comprobante (en `PENDIENTE_PAGO` y `PAGO_RECHAZADO`), la de
     la foto, el `Aviso`, «Actualizar» o «Actualizando…» como botón secundario y «No se pudo actualizar.» con su
     `role="alert"`. El error conserva su `h1`, su `Alerta` y su enlace o «Reintentar».
141. **Tarjeta de la solicitud.** El `article` «Tu solicitud» es una tarjeta con un borde superior de 4 px del color del
     estado: atención en «Pendiente de pago» y «Pago rechazado», información en «Comprobante en revisión», éxito en «Pago
     confirmado» y `pizarra` en «Vencida» y «Cancelada». Arriba, «Hola, {nombre}» (solo si hay nombre), «Código de la
     solicitud» y el código en `font-mono`, y la `Insignia` del estado con el color de `ESTADO_EN_PALABRAS` y un ícono
     decorativo dentro: reloj en pendiente, latido (`Insignia latido`) en revisión, check en confirmado, triángulo de
     atención en rechazado, calendario tachado en vencida y aspa en cancelada (DT-64). La insignia sigue siendo un
     `span` cuyo texto propio es el del estado. La explicación de cada estado como hoy; en «Pago confirmado», «Ingresar
     con mi DNI» con el aspecto del botón primario (DT-65). Los datos siguen en su `dl` (Plan, Días y horas, Mes,
     Clases, Monto con `LineasDeDescuento`, Pago, Comprobante, Reserva hasta), con `tabular-nums` en montos y fechas, en
     una columna en el celular y en dos desde 768 px. En la vista reducida, el texto del `article` sigue empezando por
     «Código de la solicitud» y no hay saludo.
142. **Comprobante.** La región «Pagar con Yape o transferencia» es una tarjeta con su `h2`; los datos de la academia
     («Datos para pagar con Yape» y «… por transferencia») son tarjetas `hundido` con su `h3` y su `dl`, y el número de
     Yape y la cuenta con `tabular-nums`. El formulario conserva sus cuatro campos, sus límites de fecha, `CampoFoto` con
     «Imagen del comprobante (cámara o galería)», «JPG o PNG de hasta 5 MB.», el error «Elige la imagen del
     comprobante.» con `role="alert"` y el botón «Enviar comprobante», «Enviando…» o «Reintentar el envío» primario. No
     cambian la clave de idempotencia, el bloqueo de envíos dobles, la validación de la fecha ni los mensajes.
143. **Foto.** La región «Foto» es una tarjeta con el `h2` «Foto del carnet», la `Insignia` «Foto cargada» (`verde`) o
     «Foto pendiente» (`ambar`), `CampoFoto`, la `Alerta` y el botón «Subir foto», «Cambiar foto», «Subiendo…» o
     «Reintentar la subida» primario. La lógica no cambia.
144. **El seguimiento no cambia.** No cambian `seguimiento/api.ts`, `hooks.ts`, sus mensajes, `useTituloDePagina`, el
     `<meta name="referrer" content="no-referrer">` de `frontend/index.html` ni cómo se guarda el token (solo en memoria,
     con la clave de consulta que no se persiste). Ningún texto, atributo `title` o `aria-label` nuevo contiene el token.
     En los archivos de la consulta y del seguimiento solo cambian clases, envoltorios visuales y componentes de
     presentación (comprobado con `git diff`).

### F. Plataforma del Superadmin (D-29)

145. **Marco de la plataforma.** `/plataforma/academias` conserva su cabecera propia, ahora como una barra de
     superficie con sombra suave: `Distintivo`, «AquaGestión · Plataforma», el correo de la cuenta (un solo elemento con
     ese texto, que corta con puntos suspensivos) y «Cerrar sesión» o «Cerrando…» como botón secundario. No usa
     `LayoutPanel`, `MarcoPublico`, `MarcaAcademia` ni el menú por rol; no muestra el nombre de ninguna academia en la
     cabecera (DT-66).
146. **Lista de academias.** El `h1` «Academias» y «Nueva academia» (primario). «Cargando academias…» pasa a `Cargando`
     con su texto y `role="status"` (sigue siendo el único `status`). La lista sigue siendo `ul > li`; cada `li` es una
     tarjeta con el `h2` del nombre (`titulo-tarjeta`), el estado como `Insignia` («Activa» en `verde`, «Suspendida» en
     `ambar`), el nombre corto en `font-mono`, «Creada el …» y, si está suspendida, «Suspendida el … Motivo: …»; las
     acciones («Administradores», «Reactivar» o «Suspender») con sus nombres accesibles de hoy, «Suspender» con el
     estilo de peligro. Las tarjetas entran escalonadas (hasta 6). El texto vacío y el error con «Reintentar» como hoy.
147. **Diálogos.** «Nueva academia», «Suspender», «Reactivar», «Administradores», «Nuevo administrador» y «Restablecer
     contraseña» usan el `Modal` de la 021a con sus títulos, campos, textos y botones de hoy («Suspender academia» con el
     estilo de peligro). En «Administradores», cada `li` es una tarjeta `hundido` con «Apellidos, Nombres», sus insignias
     («Activo», «Inactivo», «Bloqueado»), «DNI …» con `tabular-nums` y «Restablecer contraseña» con su nombre accesible
     de hoy; el aviso de éxito pasa a `Aviso` con su `role="status"` y «Cargando administradores…» a `Cargando`.
148. **D-29 no cambia.** La plataforma pide exactamente lo de hoy (`/api/plataforma/sesion` y
     `/api/plataforma/academias…`), en el mismo orden; no pide nada bajo `/api/a/`, `/api/sesion`, `/api/mi-academia` ni
     otra ruta de academia; no muestra datos internos de ninguna academia. `plataforma/api.ts` y `hooks.ts` no cambian.
     _(prueba obligatoria, de componentes)_

### G. Comunes a todas las pantallas de la entrega

149. **Tokens en vez del puente.** Los archivos de la entrega (lista de `plan-021d.md`) no usan clases de la paleta por
     defecto de Tailwind (`sky-*`, `slate-*`, `red-*`, `amber-*`, `emerald-*` ni otras), ni `bg-white`, `text-white` o
     `ring-white`, ni colores, sombras o radios sueltos, ni `focus-visible:outline-2` ni `animate-pulse`: usan los tokens,
     utilidades y componentes de la 021a. Al terminar, estas pantallas ya no dependen del puente de paleta. El revisor lo
     comprueba con la búsqueda del criterio 76 de la 021b (`tasks-021d.md`) sobre esos archivos.
150. **Escala y cifras.** `h1` con `titulo-pagina`, `h2` de sección con `titulo-seccion`, títulos de tarjeta con
     `titulo-tarjeta`; montos, fechas, DNI, códigos, cupos y «Paso N de M» con `tabular-nums`.
151. **Carga.** Cada texto de carga de la entrega («Cargando…», «Cargando el formulario…», «Cargando los planes y los
     cupos de ese mes…», «Buscando tu solicitud…», «Cargando academias…», «Cargando administradores…» y los demás de
     estos archivos) pasa a `Cargando` con el mismo texto visible y el mismo rol (`role="status"` donde hoy lo hay y sin
     él donde no). Los textos que no son de carga, como «Comprobando el sistema…» de `/` o «Subiendo tu foto…», conservan
     su elemento y su rol. No quedan `animate-pulse` ni círculos girando.
152. **Foco y tamaño.** Todo control de estas pantallas y de sus diálogos muestra el anillo de 3 px en aqua profundo con
     2 px de separación (criterio 39) y mide al menos 44 px de alto, y de ancho si es solo un ícono (criterio 40), en los
     tres anchos; también las tarjetas seleccionables, las casillas de horario y los enlaces con aspecto de botón. Los
     enlaces dentro de un párrafo quedan exceptuados. El `h2` del paso, que recibe el foco por programa, no lleva anillo.
     En el celular, ningún control enfocado con el teclado queda detrás de la barra del criterio 132.
     _(prueba obligatoria en E2E)_
153. **Sin desborde.** A 360, 768 y 1280 px, `scrollWidth` no supera el ancho de la ventana en cada pantalla de la
     tabla, en cada paso de la inscripción (con y sin «¿Desde cuándo?» y «Apoderado»), en el resumen con un código
     aplicado, en la confirmación, en el seguimiento en cada estado que la siembra alcance (criterio 158), en el ingreso
     con un error y con estos diálogos abiertos: «Nueva academia», «Suspender», «Reactivar», «Administradores», «Nuevo
     administrador» y «Restablecer contraseña». El enlace completo, los nombres, los planes y los motivos largos cortan
     línea dentro de su tarjeta. _(prueba obligatoria en E2E)_
154. **`axe` sin fallas.** Con movimiento reducido, `axe` sobre `main` de cada pantalla de la entrega (y sobre el diálogo
     abierto en los diálogos del criterio 153), con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y
     `best-practice`, más `label-content-name-mismatch` activada a mano, no da violaciones. Las fallas que ya existían y
     aparezcan al medir se corrigen en la entrega sin cambiar textos, roles ni nombres; si una no se puede corregir sin
     cambiarlos, se para y se avisa. _(prueba obligatoria en E2E)_
155. **Movimiento.** Las animaciones de la entrega son las del catálogo de la 021a: `entrar` en las tarjetas centradas,
     en el contenido de cada paso y, con `retrasoEscalonado` (hasta 6 hermanos), en las academias; la transición del
     ancho de la barra de avance; `pop` y `trazo` en el check de la confirmación; latido en «Comprobando el sistema…» y
     en «Comprobante en revisión». Ninguna retrasa un resultado, cambia un texto o un rol, ni desmonta nada (criterio
     37). Con movimiento reducido no hay animaciones ni transiciones en curso en ninguna pantalla de la entrega, tampoco
     en la confirmación ni con un diálogo abierto. _(prueba obligatoria en E2E)_
156. **Sin otros dominios ni token a la vista.** En las pantallas públicas y de ingreso, todas las peticiones del
     navegador van al mismo origen (fuente incluida). En el seguimiento, el token no aparece en el texto de la página,
     en el título ni en `localStorage`, `sessionStorage` o las cookies, y la página tiene `<meta name="referrer"
     content="no-referrer">` (criterio 44 de la 005). _(prueba obligatoria en E2E)_

### H. Verificación y lo existente

157. **Lo existente sigue pasando.** La suite completa (Vitest, E2E, lint, tipos y `npm run build`) pasa. Las pruebas
     protegidas no cambian (entre ellas, la E2E `descuentos.spec.ts`, que recorre la inscripción, lee el total de «Monto a
     pagar» y el código de «Tu código»). Las pruebas no protegidas tampoco cambian: no se espera ningún ajuste. Entre
     ellas, `Inicio.test.tsx`, `Rutas.test.tsx`, `Sesion.test.tsx`, `Bloqueo.test.tsx`, `Inscripcion.test.tsx`,
     `InscripcionCodigo.test.tsx`, `ConfirmacionRecepcion.test.tsx`, `Seguimiento*.test.tsx`, `Plataforma.test.tsx`,
     `Administradores.test.tsx`, y las E2E `inicio`, `autenticacion` y `plataforma`. Si al implementar alguna falla por
     la estructura nueva, se para y se avisa al orquestador, que la agrega aquí con su motivo antes de tocarla.
158. **Pruebas nuevas (no protegidas).** Vitest:
     - `Distintivo` y `TarjetaCentrada`: decorativo sin texto, un solo `main`, el `h1` de cada página;
     - indicador de avance: el círculo del hecho, del actual y del que falta, `aria-current="step"` solo en el actual,
       el texto de cada `li` y un solo «Paso N de M», al avanzar y al volver;
     - confirmación: `IconoResultado` de éxito fuera del `h1`, el código en un solo elemento, ningún `status` ni
       `alert` nuevo;
     - seguimiento: la insignia de cada estado con su ícono decorativo y su texto propio exacto, el latido solo en
       «Comprobante en revisión», el borde del estado, la vista reducida sin saludo y empezando por «Código de la
       solicitud», el token fuera del texto, de los atributos y del título;
     - plataforma: las peticiones exactas al entrar, al abrir cada diálogo y al cerrar sesión (criterio 148); la
       insignia de cada estado.

     Playwright: un bloque nuevo en `e2e/pruebas/diseno.spec.ts` para la 021d, con su propia siembra (DT-69), que
     comprueba los criterios 152 a 156 en las pantallas de la entrega y sus diálogos, la inscripción completa a 360 px
     con la barra del criterio 132 (cada control enfocado con Tab queda por encima de ella) y el seguimiento en cada
     estado que la siembra alcance.
159. **Capturas.** `e2e/capturas/pantallas.ts` suma: cada paso de la inscripción (con «¿Desde cuándo?» cuando la
     ventana de renovación está abierta y con «Apoderado» para un menor), el resumen con un código aplicado, la
     confirmación, el seguimiento en cada estado que la siembra alcance (también la vista reducida de la consulta con
     código y DNI), el ingreso con un error, cambiar contraseña en el modo obligatorio, y los diálogos de la plataforma
     («Suspender», «Reactivar», «Administradores», «Nuevo administrador» y «Restablecer contraseña»), abiertos sin
     enviar. Se toman las de `antes-021d` sobre `main` al empezar y las de `despues-021d` al terminar (DR-18).
160. **Documentación.** `docs/arquitectura.md` (sección de la 021) anota lo que suma la 021d: `Distintivo`,
     `TarjetaCentrada`, el indicador de avance, la barra de pasos pegada abajo en el marco público, la insignia con
     ícono del seguimiento y qué pantallas ya no usan el puente (después de la 021d, solo las de la 021e). Si
     `docs/guia-local-windows.md` o `README.md` describen el aspecto de estas pantallas, se corrigen; los pasos no
     cambian. La nota de la 021 en `specs/backlog.md` registra el avance.

## Casos límite

- Nombre de academia, plan, nivel o motivo de suspensión muy largo a 360 px: corta línea dentro de su tarjeta; en la
  cabecera de la plataforma, el correo largo se corta con puntos suspensivos.
- Inscripción de un menor con «¿Desde cuándo?»: 7 pasos. Entre 640 y 768 px, las etiquetas del indicador ocupan dos
  líneas sin desbordar; en el celular solo se ven «Paso X de 7» y la barra.
- Teclado del celular abierto en un campo: la barra de «Atrás» y «Siguiente» queda sobre el teclado o se desplaza con la
  página, sin tapar el campo enfocado (`scroll-padding-bottom` con `--alto-barra-acciones`, DT-27).
- Error con código de descuento al enviar: el bloque de error aparece en la tarjeta y la barra sigue con «Confirmar el
  nuevo monto y enviar» cuando corresponde; el foco va adonde va hoy.
- Doble clic en «Siguiente», «Enviar inscripción», «Enviar comprobante» o «Subir foto»: la misma protección de hoy; la
  animación no agrega ni quita estados.
- Paso del plan sin cupos en un horario: la casilla deshabilitada con la insignia «Llena»; el contraste del texto
  deshabilitado cumple AA o queda excluido por `axe` como hoy.
- Plan sin días con horarios: el texto de hoy dentro de la tarjeta.
- Confirmación con la foto que falla al subir: la `Alerta` de hoy; el check de la confirmación igual aparece, porque la
  solicitud sí quedó registrada.
- Seguimiento con el comprobante rechazado: la insignia «Pago rechazado» con el triángulo, en atención, y la sección del
  comprobante para volver a enviar; con la reserva vencida, «Vencida» sin sección de comprobante.
- Academia sin datos de Yape ni de transferencia configurados: la sección del comprobante como hoy, sin las tarjetas de
  datos.
- Seguimiento con el token inválido o expirado: el error de hoy, con el título de la página igual y sin el token.
- `/cambiar-clave` en el modo obligatorio: el marco del panel sin menú ni barra inferior; la página sin enlaces.
- Academia suspendida en su ingreso: `h1` «AquaGestión», el mensaje con `role="alert"` y sin campos.
- Ninguna academia en la plataforma: el texto vacío de hoy, en una tarjeta, sin insignias.
- Movimiento reducido: el indicador cambia de paso sin transición; el check aparece ya dibujado; el latido queda fijo.
- `StrictMode`: el check, la entrada del paso y el latido no se duplican ni se quedan a medias.

## Reglas de negocio aplicables

- D-05 y criterio 44 de la 005: el seguimiento no guarda el token, declara `no-referrer`, no carga recursos de otros
  dominios y no muestra el token en el título; la vista reducida no saluda por el nombre.
- HU-01, HU-02 y RN-28: los pasos, los cupos y la reserva los decide la API; la 021d solo cambia su apariencia.
- HU-05, RN-02, D-07 y D-10: la contraseña inicial, el cambio obligatorio y el bloqueo no cambian; solo su apariencia.
- HU-08: el comprobante sigue siendo JPG o PNG de hasta 5 MB, con número de operación, monto y fecha.
- D-29: el Superadmin no ve datos internos de las academias; su marco no muestra datos de ninguna.
- D-03 y DR-19: los montos con `formatearSoles` e «El precio ya incluye IGV.», sin cambios.
- RNF-12: fechas y meses como los da la API, en Lima; la 021d no calcula fechas.

## Contrato

- **Endpoints:** ninguno nuevo ni modificado. Ninguna pantalla pide algo distinto de lo que pide hoy.
- **Eventos:** ninguno.
- **Permisos:** sin cambios.

## Cambios al modelo de datos

- Ninguno.

## Fuera de alcance

- Cualquier cambio de API, contratos, base, permisos, validaciones, límites de archivos, tokens, mensajes o pasos.
- Una línea de tiempo de estados en el seguimiento (PQ-D2).
- Botón propio para elegir archivo. El control nativo de `CampoFoto` muestra el texto del idioma del navegador (en
  inglés en la integración continua, en español en un celular en español). Se deja como está y se revisa en la 021e
  junto con «Subir fotos» (deuda (d) de la 021c), porque `CampoFoto` es compartido con recepción (PQ-D4).
- Mostrar la contraseña, un medidor de fuerza de la contraseña, una portada comercial en `/` y datos nuevos en la
  plataforma.
- El logo de la academia (DR-10, historia 022).
- `MarcoPublico`, `MensajeDePagina`, `TelefonoAcademia` (021a; solo la variable del criterio 132 y el foco a la vista de DT-71); `CampoFoto`,
  `CapturaCamara`, `CampoCodigoDescuento` y `LineasDeDescuento` (021b).
- `PaginaDescuentos`, `DialogoDescuento` y el resto de administración y configuración (021e).
- La prueba general que impide la paleta por defecto y el retiro del puente (021e).

## Impacto en especificaciones anteriores

- **021a, criterios 31 a 34:** `MarcoPublico` suma la variable `--alto-barra-inferior: 0px` en su contenido
  (criterio 132) y lleva a la vista el control enfocado con el teclado, como el panel (DT-71, por un defecto que halló la E2E de
  la entrega); su aspecto y sus pruebas no cambian. `MarcaAcademia` pasa a usar `Distintivo` sin cambiar su DOM
  (criterio 121).
- **005, criterios 43 a 45 y 58:** mismas pantallas públicas (formulario, seguimiento y teléfono), textos, roles y
  datos; el seguimiento conserva la vista mínima, `no-referrer` y el token en memoria.
- **002, criterio 47, y 001, criterios de la web de la plataforma:** mismo ingreso, mismo cambio obligatorio y mismas
  peticiones; solo cambia la apariencia.
- **007, 013, 016 y 017 (comprobante, foto, código de descuento):** sin cambios de comportamiento.
- **021b y 021c:** nada; la 021d no toca pantallas del panel salvo el contenido de `/cambiar-clave`.

## Riesgos aceptados

- **Pruebas que fijan textos o estructura.** Se mitiga con la regla de no envolver `li`, no mover nodos de texto ni
  sumar textos en las regiones que las pruebas leen («Monto a pagar», «Tu código», «Tu solicitud») y con la parada del
  criterio 157.
- **Barra pegada abajo en la inscripción.** En el celular puede tapar un control al que Playwright o el usuario
  llega con un clic. Se mitiga con `scroll-padding-bottom` (DT-27) y se comprueba con la E2E protegida
  `descuentos.spec.ts` y el bloque de la 021d. Si la protegida falla por la barra y no se resuelve sin tocarla, la barra
  queda al final de la tarjeta, sin pegarse, y PQ-D3 vuelve a Bryan.
- **Estados del seguimiento sin ruta en las E2E.** «Cancelada» se alcanza con la API (`POST
  /api/solicitudes/{id}/cancelar`); «Vencida» depende del reloj y se siembra por SQL, como la E2E de la 020 (DT-69). Si
  no se puede, se cubre con Vitest y queda anotado.
- **Sin referencia de diseño.** Estas pantallas se diseñan con la guía; las capturas de antes y después las revisa Bryan.

## Decisiones

- Técnicas, para el orquestador: DT-56 a DT-70 en [`plan-021d.md`](plan-021d.md).

## Preguntas abiertas

- **PQ-D1. ¿Un PR o dos?** La 021d toca unos 28 archivos de código (2 nuevos), casi todos con cambios de clases, menos
  que la 021c. Propuesta: un solo PR. Alternativa: 021d-1 (inscripción, consulta y seguimiento: criterios 129 a 144) y
  021d-2 (`Distintivo`, tarjeta centrada, `/`, no encontrada, ingresos, cambiar contraseña y plataforma: criterios 121 a
  128 y 145 a 148), cada una con los criterios 149 a 160 sobre sus pantallas (`tasks-021d.md` dice cómo partirla).
  Provisional: la propuesta.
- **PQ-D2. ¿Una línea de tiempo de estados en el seguimiento?** Propuesta: no. Los estados no son lineales (rechazado
  vuelve a pendiente, vencida y cancelada cortan el camino) y una línea de tiempo sumaría textos de estados que no son
  el actual, que chocan con las pruebas que buscan el estado dentro de la tarjeta. En su lugar, la insignia con ícono,
  el borde del color del estado y el latido en «Comprobante en revisión» (criterio 141). Alternativa: una línea de tres
  pasos (Inscripción, Pago, Confirmada) decorativa. Provisional: la propuesta.
- **PQ-D3. ¿«Atrás» y «Siguiente» pegados abajo en el celular durante la inscripción?** DR-5 pide los botones
  principales al alcance del pulgar, y el formulario es largo. Propuesta: sí, con la `BarraDeAcciones` de la 021b
  (criterio 132). Alternativa: al final de la tarjeta, como hoy. Provisional: la propuesta.
- **PQ-D4. ¿Botón propio para elegir el archivo del comprobante y de la foto?** El control nativo muestra el texto en el
  idioma del navegador. Propuesta: no en la 021d; se revisa en la 021e junto con «Subir fotos», porque `CampoFoto` es
  compartido con recepción y en un celular en español el texto ya sale en español. Alternativa: hacerlo ahora en
  `CampoFoto` (cambia también recepción). Provisional: la propuesta.
