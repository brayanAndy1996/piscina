# 021e · Administración, configuración y retiro del puente de la paleta

- **Historia:** quinta y última entrega de la [021 · Diseño visual](spec.md) (DR-9). Plan en
  [`plan-021e.md`](plan-021e.md) y tareas en [`tasks-021e.md`](tasks-021e.md).
- **Requerimientos:** RNF-01 (celular), RNF-10 (navegadores), RNF-12 (español, Lima y soles); sección 2.1 (matriz de
  permisos), solo para no cambiarla. Pantallas de HU-17 (clases y grilla), RN-09 y RN-11 (aforo), RN-25 y HU-34 (precio
  y descuentos), HU-05 y RN-02 (restablecer contraseña) y los días de cierre y recuperaciones de la 017, solo su
  apariencia. D-03, D-14, D-29, D-31.
- **Decisiones de la 021 que aplica:** DR-1 y DR-2 (estilo y colores), DR-5 (tres anchos, 44 px, botones al alcance
  del pulgar), DR-7 y DR-12 (animaciones), DR-8 (ticket impreso igual), DR-11 (foco), DR-15 (componentes propios),
  DR-18 (capturas locales), DR-19 (montos). Respeta los criterios 1 a 160 de la 021a a la 021d, sus decisiones técnicas
  DT-1 a DT-71 y las pruebas protegidas de la 005, 007, 013 a 020 que pasan por estas pantallas.
- **Referencia:** no hay diseño de referencia para estas pantallas. Se aplica la guía de estilo
  ([`referencia/Main.dc.html`](referencia/Main.dc.html)) con los componentes de la 021a a la 021d.
- **Ruta crítica:** no. Es la apariencia de pantallas que sí son de la ruta crítica en su comportamiento (tabla de
  abajo). Rigen las reglas obligatorias de la 021b a la 021d.
- **Estado:** aprobada por Bryan el 09/12/2026, con las propuestas de PQ-E1 a PQ-E4 (al final); el orquestador confirmó
  las decisiones técnicas DT-72 a DT-86 de [`plan-021e.md`](plan-021e.md).

## Objetivo

Que el administrador vea con la apariencia de la guía las pantallas que todavía usan la paleta por defecto de Tailwind:
usuarios, restablecer contraseña, configuración, planes, clases, códigos de descuento, días de cierre, cambios de nivel,
pagos a entrenadores y el ticket en pantalla. Con eso, ninguna pantalla depende del puente de paleta (DT-8): se borra, y
una prueba impide que vuelva a aparecer un color, una sombra o un radio sueltos. Además, el control de archivo deja de
mostrar el texto del navegador («Choose file» en un equipo en inglés) y la guía de uso describe el sistema que el
usuario ve hoy. Nada de lo que hace cada pantalla cambia: ni la API, ni los contratos, ni los permisos, ni las
validaciones, ni los mensajes, ni los pasos.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Pero
estas pantallas tocan la ruta crítica en su comportamiento, que no cambia:

| Pantalla | Ruta crítica de su comportamiento | Lo que la 021e no toca |
| --- | --- | --- |
| Usuarios y restablecer contraseña | Autenticación (contraseña inicial igual al DNI, cambio obligatorio, desbloqueo; RN-02, D-07, D-10) y permisos (la Secretaria solo restablece alumnos) | Quién puede qué, qué se envía, mensajes y confirmaciones |
| Configuración | Asistencia (tolerancia de tardanza, D-11), autenticación (intentos y bloqueo), aforo (días de prioridad de renovación, D-06), pagos (datos de Yape y transferencia) | La base de llenado, qué campos se envían y cómo se validan (criterios 27 a 30 de la 003) |
| Clases | Aforo (RN-11): bajar el aforo por debajo de los inscritos pide confirmación | El diálogo «El aforo es menor que los inscritos», su cuerpo con `confirmarAforoMenor` y los 409 |
| Planes | Cálculo del cobro (precio con IGV, D-03) | Validación y envío del precio |
| Códigos de descuento | Cálculo del cobro (RN-25, HU-34) | Tipos, valores, vigencias y su formato |
| Días de cierre y recuperaciones | Asistencia (durante un cierre no se marca asistencia ni se descuentan clases; 017) | Clases afectadas, recuperaciones, anulación |
| Cambios de nivel | Permisos | Aprobar y rechazar, con sus motivos |
| Pagos a entrenadores | Caja (egreso desde la caja abierta, idempotencia) | Clave de idempotencia, origen del dinero, anulación |
| Ticket | Pagos (DR-8) | Datos del ticket y su impresión |
| `CampoFoto` y «Subir fotos» | Entradas públicas (JPG o PNG de hasta 5 MB, HU-08) y multimedia (D-14) | `accept`, validación, límites, claves de idempotencia |

Reglas obligatorias, como en la 021b a la 021d:

- No cambia ninguna petición, respuesta, contrato, permiso, validación ni regla. Las pantallas piden lo mismo, en el
  mismo orden, con los mismos cuerpos, cabeceras y claves de idempotencia (criterios 169, 172, 181 y 189).
- Ninguna prueba protegida se modifica, borra ni debilita, y todas pasan.
- Las pruebas no protegidas no se modifican (criterio 201). No se prevé ningún ajuste: el diseño de abajo conserva
  todo lo que esas pruebas leen. Si alguna falla por la estructura nueva, se para y se avisa.
- Se conservan los roles, los nombres accesibles, los textos (salvo los tres botones del criterio 182 y 185, PQ-E4), los
  títulos, el orden de los controles en el DOM y la estructura de listas (`ul > li` sin envoltorios, `li` con el texto
  que hoy buscan las pruebas).

## Pantallas de la entrega

| Pantalla | Ruta | Quién (sin cambios) | Ancho |
| --- | --- | --- | --- |
| Usuarios: lista, «Nuevo usuario» y las acciones de cada cuenta (diálogo de acción) | `/panel/usuarios` | Administrador | Normal |
| Restablecer contraseña | `/panel/restablecer` | Administrador y Secretaria | Normal |
| Configuración | `/panel/configuracion` | Administrador | Normal |
| Planes: lista, nuevo y editar | `/panel/planes` | Administrador | Normal |
| Clases: grilla semanal, nueva, editar y aforo menor que los inscritos | `/panel/clases` | Administrador | Amplio (DT-79) |
| Códigos de descuento: lista, nuevo y editar | `/panel/descuentos` | Administrador | Normal |
| Días de cierre: lista, nuevo, anular y clases afectadas | `/panel/cierres` | Quien tiene `REGISTRAR_DIAS_CIERRE` | Normal |
| Detalle del cierre y recuperación | `/panel/cierres/:id` | El mismo | Normal |
| Cambios de nivel: lista y rechazar | `/panel/cambios-de-nivel` | Quien tiene `MODIFICAR_HORARIO_ALUMNO` | Normal |
| Pagos a entrenadores: lista, registrar y anular | `/panel/pagos-entrenadores` | Administrador | Normal |
| Ticket en pantalla (la vista de impresión no cambia) | `/panel/pagos/:id/ticket` | Recepción | Normal |

Además, piezas que ya migraron otras entregas y se ajustan aquí: `ESTILO_BOTON.peligro` (criterio 163), la tarjeta del
mes terminado de `PaginaPagos` (criterio 164), `CampoFoto` y `SubirFotos` (criterio 162). La lista exacta de archivos
está en `plan-021e.md`.

## Diseño por pantalla y ancho

| Pantalla | Celular (360 px) | Tablet (768 px) | PC (1280 px) |
| --- | --- | --- | --- |
| Listas (usuarios, planes, códigos, cierres, cambios de nivel, pagos) | Tarjetas apiladas; acciones debajo de los datos, a todo el ancho | Tarjetas; acciones a la derecha | Igual que tablet, en el ancho normal |
| Formularios en diálogo (usuario, plan, clase, código, cierre, pago) | `Modal` como hoja desde abajo; la distribución de campos de hoy | `Modal` centrado; la distribución de hoy (grillas de 2 o 3 columnas donde ya las hay) | Igual que tablet |
| Configuración | Grupos en tarjetas; cada campo con su botón debajo | Cada campo y su botón en una celda de dos columnas | Igual que tablet |
| Clases | Selector de día en dos filas y la tabla con una columna de día | Tabla con los siete días | Igual, con el ancho amplio |
| Ticket | Tarjeta del ticket a todo el ancho | Centrada, 384 px | Igual que tablet |

## Criterios de aceptación de la 021e

Cada criterio es verificable en la web con la API simulada (Vitest) o en el navegador (Playwright), según se indique.

### A. Piezas comunes

161. **Selector de archivo.** Un componente nuevo `SelectorDeArchivo` en `frontend/src/componentes/` dibuja un `input
     type="file"` nativo transparente que cubre un botón falso con el aspecto de `ESTILO_BOTON.secundario`, un ícono de
     imagen o de cámara y un texto en español. El botón falso es un `span` con `aria-hidden`, sin rol ni foco; el input
     conserva su `id`, su `label` (por `htmlFor`), `accept`, `multiple`, `capture`, `aria-invalid`,
     `aria-describedby`, la referencia y el `onChange` que le pase quien lo usa. El anillo de foco (criterio 39) y el
     hover se ven en el botón falso cuando el input tiene el foco o el cursor; con `aria-invalid`, el botón falso toma
     el borde de error. El input mide lo mismo que el botón falso (al menos 46 px de alto). No se agrega ningún
     `button` ni ningún texto con rol (DT-72).
162. **`CampoFoto` y «Subir fotos» (PQ-D4, deuda (d) de la 021c).** `CampoFoto` y los dos controles de `SubirFotos`
     («Subir fotos» y «Tomar una foto») usan `SelectorDeArchivo` en lugar del control nativo con `file:`. Las etiquetas
     visibles, las ayudas, `accept`, `multiple`, `capture="environment"`, la regla `pointer-coarse:block` de «Tomar una
     foto», los avisos, el vaciado del input tras elegir y la vista previa no cambian. Textos del botón falso (PQ-E3):
     «Elegir imagen» en `CampoFoto`, «Elegir fotos» en «Subir fotos» y «Abrir la cámara» en «Tomar una foto». El
     cambio se ve en todas las pantallas que usan `CampoFoto` (inscripción, seguimiento, recepción y ficha) y en la ficha
     del entrenador.
163. **Botón de peligro sin `!` (tarea 021e-T1).** `ESTILO_BOTON.peligro` deja de usar `!`: el borde de 1,5 px en color
     `error`, transparente cuando está desactivado, se logra sin depender del orden de la hoja (DT-73). Los demás
     estilos de botón conservan su aspecto. Las capturas de las pantallas con botones de peligro no cambian.
164. **Tarjeta del mes terminado sin `!` (tarea 021e-T2).** La tarjeta de un pago de un mes terminado en `PaginaPagos`
     conserva su borde de 2 px en color `atencion` con una utilidad nueva `tarjeta-atencion` que le gana a `tarjeta` por
     un selector doble, como `destacada` (DT-74). El aviso de mes terminado conserva su texto. Su captura no cambia.

### B. Usuarios y restablecer contraseña

165. **Lista de usuarios.** El `h1` «Usuarios» (`titulo-pagina`) y «Nuevo usuario» primario, como hoy. «Cargando
     usuarios…» con `Cargando`; el error con su `Alerta` y «Reintentar»; la lista vacía, con su texto, en una tarjeta.
     La lista sigue siendo `ul > li` y cada `li` es la tarjeta (sin envoltorio nuevo entre `ul` y `li`): el `h2`
     «Apellidos, Nombres» con `titulo-tarjeta` (el texto que las pruebas buscan con `closest('li')`), las `Insignia`
     de hoy con sus colores («Tú», «Activo» o «Inactivo», «Bloqueado»), «DNI …» en `font-mono` con `tabular-nums` y el
     rol, el último acceso y «Pendiente de cambiar su contraseña» en `pizarra`. «Restablecer contraseña» y
     «Desactivar» (secundarios) o «Reactivar» (primario) conservan su estilo y su nombre accesible; en el celular van
     debajo de los datos, a todo el ancho. Las tarjetas entran escalonadas (hasta 6).
166. **Nuevo usuario y acciones.** «Nuevo usuario» y el diálogo de acción de cada cuenta («Restablecer contraseña de
     X», «Desactivar a X», «Reactivar a X») usan el `Modal` de la 021a con sus títulos, textos, campos y botones de hoy.
     Conservan sus campos de `ui.tsx` con sus atributos y su distribución de hoy; cambian solo las clases que quedan
     de la paleta (DT-77). Los errores, en `Alerta`.
167. **Restablecer contraseña.** El `h1` «Restablecer contraseña», la introducción, el formulario de búsqueda en una
     tarjeta `seccion` con «DNI de la persona» y «Buscar» o «Buscando…» primario (a todo el ancho en el celular, como
     hoy), las `Alerta` de no encontrado (con la aclaración de la Secretaria) y de error, el aviso «Listo. La
     contraseña de X ahora es su DNI…» en el patrón de éxito con su `role="status"`, y la sección «Persona
     encontrada» como tarjeta con el `h2` del nombre, sus `Insignia`, el DNI y el rol, y el texto de la propia cuenta o
     «Restablecer contraseña» primario. El foco vuelve al DNI tras restablecer, como hoy.
168. **Avisos de la entrega.** Los avisos con `role="status"` que hoy se pintan con `emerald-*` (por ejemplo, «Plan «X»
     creado.», «Plan guardado.», «Clase creada: …», «Cierre del … registrado.», «Cierre anulado…», la recuperación
     asignada o cambiada, «Listo. La contraseña de X…», «Configuración guardada.», el cambio de nivel resuelto y el pago
     registrado o anulado) conservan su elemento, su texto, su `role` y cuándo aparecen, con el patrón de éxito de
     tokens (`rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito`). Los que hoy usan
     `amber-*` (base nueva) pasan al de atención (`atencion`, `atencion-fondo`), y los que usan `sky-*` o `slate-*` como
     recuadro informativo, al de información (`informacion`, `informacion-fondo`). Los enlaces que llevan dentro («Ir a
     la ficha del alumno») quedan en `aqua-profundo`, con `ESTILO_ENLACE` y 44 px de alto.
169. **Usuarios no cambia.** No cambian `usuarios/api.ts`, `hooks.ts`, los mensajes, los esquemas de los formularios ni
     qué roles puede crear o restablecer cada cuenta. En los archivos de las páginas solo cambian clases, envoltorios
     visuales y componentes de presentación (comprobado con `git diff`).

### C. Configuración

170. **Estructura.** El `h1` «Configuración» con `titulo-pagina` y la introducción. Cada grupo sigue siendo su
     `fieldset` de hoy (con su `legend` `sr-only` y `disabled` mientras se guarda), ahora con la utilidad `seccion`, su
     `h2` (`titulo-seccion`) y su descripción en `pizarra`. Desde 768 px, cada campo y su botón («Usar el valor por
     defecto» o «Quitar este dato», con el `sr-only` «de X» de hoy) ocupan una celda de una grilla de dos columnas; en
     el celular, una columna, con el botón debajo del campo. El campo de solo lectura «Nombre de la academia» y el
     teléfono siguen en «Identidad». El orden de los controles en el DOM no cambia (DT-80).
171. **Avisos y guardado.** «Cargando…» pasa a `Cargando` con su texto y `role="status"`. El aviso de base nueva y
     «Configuración guardada.» siguen el criterio 168. La `Alerta` de comprobación y la de error general no cambian. El
     botón «Guardar cambios» o «Guardando…» conserva su texto y cuándo se desactiva; en el celular va en una
     `BarraDeAcciones` pegada abajo, y desde 640 px al final del formulario, a la derecha (DT-80).
172. **Configuración no cambia.** No cambian `configuracion/api.ts`, `hooks.ts`, la base de llenado, `cambiosDe`, qué se
     envía en el `PATCH`, la validación con `actualizarConfiguracionSchema`, los errores por campo ni los efectos de la
     página. Solo cambian clases, envoltorios visuales y componentes de presentación (comprobado con `git diff`).

### D. Planes, clases y descuentos

173. **Planes.** El `h1` «Planes», «Nuevo plan» primario y la introducción sobre el IGV, como hoy. La lista `ul > li`,
     con cada `li` como tarjeta (el primer `listitem` sigue siendo el primer plan): el `h2` del nombre con
     `titulo-tarjeta` y su `Insignia` de estado, el precio grande con `formatearSoles` y `tabular-nums` y «· IGV
     incluido», y las líneas de veces, clases y minutos, días, franjas, niveles y vigencia en `pizarra`. «Editar»
     secundario con su nombre accesible «Editar el plan X». La lista vacía, en una tarjeta con su texto. «Cargando
     planes…» con `Cargando`.
174. **Formulario del plan.** «Nuevo plan» y «Editar plan» conservan el `Modal` amplio, sus campos de `ui.tsx`, sus
     grillas de hoy (tres columnas para veces, clases y duración; dos para la vigencia, desde 640 px) y sus
     `GrupoCasillas`. Cambian solo los dos avisos propios: el de base nueva pasa al patrón de atención con tokens y
     «Plan guardado.» al de éxito, cada uno con su `role="status"`.
175. **Página de clases.** Usa el ancho amplio (`useAnchoDePagina('amplio')`, DT-79). El `h1` «Clases y horarios»,
     «Nueva clase» primario, la introducción, el aviso de clase creada (criterio 168), la `Alerta` de comprobación, la
     grilla vacía con su texto en una tarjeta, el texto «No pudimos cargar los inscritos de cada clase…» (el mismo `p`,
     sin rol) en color `atencion`, y «Cargando clases…» con `Cargando`.
176. **Grilla semanal.** Sigue siendo la misma `table` con su `caption` `sr-only`, sus encabezados de columna (los siete
     días) y de fila (los bloques «HH:MM a HH:MM»), y las clases `hidden md:table-cell` en las columnas de los días que
     no se ven en el celular. La tabla va en una tarjeta con la superficie y el radio de la guía; el encabezado en
     `suave` con texto `noche`; las filas separadas por `separador`. «Sin clases» en `pizarra`, solo en el celular, como
     hoy.
177. **Selector de día (celular).** El grupo «Día de la semana» (`role="group"`) sigue oculto desde 768 px. Sus siete
     botones muestran el nombre completo del día (el de `NOMBRE_DIA`), con letra de 13 px, en una grilla de cuatro
     columnas (dos filas), sobre un fondo `hundido` y con el aspecto de `estiloSegmento(activo)`. Cada botón conserva
     `aria-pressed` y su nombre accesible exacto («Lunes», «Martes»…), que ahora es también su texto visible: desaparece
     la falla de `label-content-name-mismatch` («Lun» no está en «Lunes»). Sin `focus-visible:outline-2` ni
     `text-white` (DT-81).
178. **Botones de clase.** Cada clase es un botón con superficie, radio `control`, un borde `borde-suave` (o
     `desactivado` si está inactiva), `elevar` al pasar el cursor y el anillo de foco de la guía. Muestra el nivel en
     negrita, el nombre corto del entrenador, «Aforo N» o «Inscritos N / M» con `tabular-nums` (en `atencion` si los
     inscritos superan el aforo) y las insignias «Inactiva» (`gris`) y «Entrenador inactivo» (`ambar`). Su
     `aria-label` empieza como hoy («Editar la clase {Nivel} del {día} de {h} a {h}, entrenador X, aforo N[, N
     inscritos][, inactiva][, entrenador inactivo]») y suma al final el texto que se ve en el botón, para que contenga
     el texto visible (PQ-E1, DT-82). El texto visible no cambia.
179. **Formulario de la clase.** «Nueva clase» y «Editar clase» conservan el `Modal`, sus campos y su distribución. Al
     editar, el recuadro con «{Nivel} · {Día} de {h} a {h}» y «El nivel, el día y la hora no se cambian…» pasa a una
     tarjeta `hundido` con texto `noche` y `pizarra`. Los avisos de base nueva (atención) y de guardado (éxito) con su
     `role="status"`. «Cargando entrenadores…» sigue siendo el texto de una `<option>`. El diálogo «El aforo es menor
     que los inscritos» conserva su título, sus dos párrafos (en `pizarra`), su `Alerta`, «Volver» y «Confirmar» o
     «Guardando…» en el mismo orden; el mensaje de «mover a los inscritos o cancelar sus solicitudes», con su texto.
180. **Códigos de descuento.** El `h1` «Códigos de descuento», «Nuevo código» primario y la lista `ul > li`, con cada
     `li` como tarjeta: el `h2` del código en `font-mono` con `break-all` y su `Insignia` de estado, la descripción, el
     valor grande con el formato de hoy, la vigencia, los planes y los usos con `tabular-nums`, y «Editar» y
     «Desactivar» o «Reactivar» (o «Guardando…») con sus estilos y nombres accesibles de hoy; su `Alerta`. La lista
     vacía, en una tarjeta. «Cargando códigos…» con `Cargando`. El diálogo «Nuevo código» o «Editar código» conserva su
     `Modal` amplio y sus campos; «Cargando planes…» con `Cargando` (`role="status"`) y «No hay cambios que guardar.»
     en el patrón de información con tokens, con su `role="status"`.
181. **Planes, clases y descuentos no cambian.** No cambian los `api.ts`, `hooks.ts`, `campos.ts`, mensajes ni
     `descuentos/formato.ts` de los tres módulos; tampoco el manejo de `AFORO_MENOR_QUE_INSCRITOS` y
     `CLASE_CON_INSCRITOS`, ni el reenvío con `confirmarAforoMenor`, ni `diaDeLaSemanaEnLima`. Solo cambian clases,
     envoltorios visuales, componentes de presentación y, en los botones de clase, la cola del `aria-label` del
     criterio 178 (comprobado con `git diff`).

### E. Días de cierre, cambios de nivel y pagos a entrenadores

182. **Días de cierre.** El `h1` «Días de cierre», «Registrar cierre» primario y la introducción. «Registrar cierre»
     abre, en la misma página, la sección «Registrar un cierre» (no es un diálogo) como tarjeta `seccion` con
     `FormularioCierre`, cuyo recuadro informativo pasa al patrón de información con tokens. El formulario «Filtros de
     los cierres» va en una tarjeta con sus tres campos en una columna en el celular y en tres desde 640 px, y «Quitar
     los filtros». La lista `ul aria-label="Cierres"` con un `article` por `li`, como tarjeta: el `h2` «Cierre del …»
     con su `Insignia`, el horario y el motivo, el detalle, las clases afectadas o la anulación, en `pizarra` y con
     `tabular-nums`. El texto visible del enlace de cada tarjeta pasa a ser el comienzo de su nombre accesible, que no
     cambia (PQ-E4, DT-83): «Ver clases afectadas» pasa a «Ver las clases afectadas» y «Ver detalle» a «Ver el
     detalle». La `Alerta` de lista desactualizada, el texto vacío en una tarjeta, «Se muestran los primeros 500…» y
     «Cargando cierres…» con `Cargando`.
183. **Detalle del cierre.** El `h1` «Cierre del …» y «Anular cierre» con el estilo de peligro; las secciones «Datos del
     cierre» (con su `Insignia`, el horario y el `dl` de hoy), «Clases afectadas» y «Particulares que se cruzan» como
     tarjetas `seccion` con su `h2` (`titulo-seccion`). Cada clase afectada es una tarjeta `hundido` con su horario, nivel,
     día, entrenador y alumnos (la `Insignia` «Pago por verificar»), «Recuperación: …» en `exito` o «Recuperación por
     definir» en `atencion`, y «Asignar recuperación» o «Cambiar recuperación» secundario con su nombre accesible de
     hoy. Cada particular que se cruza, una tarjeta con el fondo de atención; «Ir a clases particulares» secundario. El
     texto del cierre anulado en una tarjeta. «Cargando el cierre…» con `Cargando`.
184. **Diálogos del cierre.** «Anular cierre» y la recuperación conservan su `Modal`, sus textos (en `pizarra`), sus
     campos y sus botones. La alerta propia de la recuperación (su `div` con `role="alert"`, que contiene una lista)
     toma el aspecto de `Alerta` con tokens sin cambiar su elemento ni su contenido.
185. **Cambios de nivel.** El `h1` «Cambios de nivel», «Actualizar» o «Actualizando…» secundario, la introducción, el
     aviso de hecho (criterio 168) con «Ir a la ficha del alumno» y la `Alerta` de aprobar. La lista
     `ul aria-label="Cambios de nivel por resolver"` con un `article` «Cambio de nivel de X» por `li`, como tarjeta: el
     nombre en `titulo-tarjeta`, «Pendiente» como `Insignia` `ambar` con `latido`, «{Nivel actual} → {Nivel
     propuesto}», y el `dl` de «Recomendado por», «Fecha» (`tabular-nums`) y «Motivo». Las acciones «Ver la ficha»,
     «Rechazar» y «Aprobar» o «Aprobando…», en ese orden; el texto visible de «Ver ficha» pasa a «Ver la ficha»,
     comienzo de su nombre accesible «Ver la ficha de X», que no cambia (PQ-E4, DT-83). La lista vacía, «Se muestran
     las N más antiguas.» y «Cargando los cambios de nivel…» con `Cargando`. El diálogo «Rechazar el cambio de nivel de
     X» conserva su `Modal`, su texto, su motivo y sus botones.
186. **Pagos a entrenadores.** El `h1` «Pagos a entrenadores», «Registrar pago» primario, el formulario «Filtros de los
     pagos» en una tarjeta y la lista `ul aria-label="Pagos"` con un `article` por `li`, como tarjeta: el `h2` del
     entrenador con su `Insignia` («Anulado» `gris` o «Cancelado» `verde`), el monto con `formatearSoles` y
     `tabular-nums` (con `line-through` en el mismo elemento cuando está anulado, como hoy), periodo y fecha de pago,
     concepto, origen, quién lo registró y la anulación, en `pizarra`; «Anular» secundario con su nombre accesible de
     hoy. «Cargando pagos…» con `Cargando`.
187. **Registrar pago.** El `Modal` amplio «Registrar pago» conserva sus campos, textos y botones. Los botones de
     «Sugerencias» pasan a radio `control`, borde `borde-suave`, fondo `superficie` y texto `noche`, con hover `suave`,
     44 px de alto y el anillo de la guía (sin `rounded-full` ni `focus-visible:outline-2`). El `fieldset` «Origen del
     pago» con su `legend` en `noche`; cada `OpcionDeOrigen` es una tarjeta seleccionable con su radio nativo
     (`accent-aqua-profundo`) y `has-[:checked]` (borde aqua profundo, fondo `estado-aqua-fondo` y anillo de 1 px), como
     `PasoMes`. `EstadoDeLaCaja` usa `Cargando` con «Consultando la caja…» visible y sin rol, como hoy, y su aviso con
     `role="status"` pasa al patrón de información. «Confirmar el pago» conserva su `Modal`, su `dl` con el monto en
     `tabular-nums` y su recuadro informativo en el patrón de información.
188. **Anular pago.** El `Modal` «Anular pago» con su texto (en `pizarra`), su motivo y sus botones de hoy.
189. **Cierres, cambios de nivel y pagos no cambian.** No cambian sus `api.ts`, `hooks.ts`, `campos.ts`, `claves.ts`,
     mensajes ni etiquetas; ni la clave de idempotencia de «Registrar pago», ni la consulta de la caja, ni qué se envía
     al aprobar, rechazar o anular. Solo cambian clases, envoltorios visuales, componentes de presentación y los tres
     textos visibles de los criterios 182 y 185 (comprobado con `git diff`).

### F. Ticket, puente y prueba general

190. **Ticket en pantalla.** `TicketImpreso` pasa a `bg-superficie`, texto `noche`, radio `tarjeta`, `shadow-tarjeta` y
     `ring-1 ring-borde-suave`, sin la utilidad `tarjeta` (su borde de 1 px movería la impresión) (DT-75). El borde
     punteado de los datos pasa a un token nuevo `--color-borde-ticket` con el mismo valor que hoy
     (`oklch(70.4% 0.04 256.788)`). Los textos, el orden y los datos del ticket no cambian.
191. **La impresión no cambia.** El bloque `@media print` de `estilos.css` no se toca. Con `emulateMedia('print')`, a
     302 y 794 px, el ticket tiene los mismos estilos calculados que antes: radio 0, sin sombra, fondo blanco, texto
     negro, sin relleno, el mismo ancho y el borde punteado con el mismo color (comparado con un elemento de prueba con
     `oklch(70.4% 0.04 256.788)`). _(prueba obligatoria en E2E)_
192. **Retiro del puente.** Se borra de `@theme` el bloque «Puente de paleta» (`--color-sky-*` y `--color-slate-*`) y
     su comentario. Ningún comentario de `estilos.css` nombra tonos de la paleta por defecto. La aplicación se ve igual
     (las capturas de `despues-021e` no muestran ningún color de Tailwind por defecto).
193. **Prueba general sin paleta.** Una prueba de Vitest nueva, `frontend/src/sin-paleta-por-defecto.test.ts` (entorno
     `node`), lee todos los archivos `.ts`, `.tsx` y `.css` de `frontend/src` salvo `*.test.ts` y `*.test.tsx`, y falla
     con el archivo, la línea y el texto de cada coincidencia de:
     - un tono de la paleta por defecto: `(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}`
       (también en comentarios y en nombres de variables CSS como `--color-sky-50`);
     - blanco o negro sueltos: `\b(bg|text|ring|border|outline|fill|stroke|divide|from|via|to|accent|caret|decoration|placeholder)-(white|black)\b`;
     - colores escritos a mano (`#[0-9a-fA-F]{3,8}\b`, `rgba?\(`, `hsla?\(`, `oklch\(`) fuera de `estilos.css`;
     - radios y sombras sueltos: `rounded(-[trblse]{1,2})?-(xs|sm|md|lg|xl|2xl|3xl|4xl)\b` y
       `shadow-(2xs|xs|sm|md|lg|xl|2xl)\b`;
     - `focus-visible:outline-2\b` y `animate-pulse`.

     Las excepciones son una lista cerrada en la prueba, cada una con su archivo, su texto exacto y su motivo; al
     cerrar la 021e tiene una sola: `'#ffffff'` en `multimedia/reducirEnNavegador.ts`, el fondo del lienzo donde se
     achica la foto, que no es un estilo (DT-76). La prueba no pasa en vacío: comprueba que leyó al menos 100 archivos,
     entre ellos `estilos.css` y `componentes/ui.tsx`, que cada expresión encuentra una muestra mala escrita en la
     propia prueba y que una muestra buena con tokens no da coincidencias. Funciona igual en Windows (rutas con
     `node:path` y `fileURLToPath`, separadores normalizados en los mensajes).
194. **`outline-2` y `text-white` en todo el frontend.** Con la prueba del criterio 193 en verde se da por cerrada la
     deuda de la 021a («las pantallas no migradas conservan `focus-visible:outline-2` y `text-white` sueltos»). No
     quedan `focus-visible:outline-2`, `text-white` ni `bg-white` en `frontend/src` (fuera de las pruebas).

### G. Comunes a todas las pantallas de la entrega

195. **Escala y cifras.** `h1` con `titulo-pagina`, `h2` de sección con `titulo-seccion`, títulos de tarjeta con
     `titulo-tarjeta`; montos, fechas, horas, DNI, códigos, aforos, inscritos y cantidades con `tabular-nums`. Los
     enlaces «← Volver al inicio» con `ESTILO_ENLACE`.
196. **Carga.** Cada texto de carga de la entrega pasa a `Cargando` con el mismo texto visible y el mismo rol
     (`role="status"` donde hoy lo hay y sin él donde no): «Cargando usuarios…», «Cargando…» (configuración; sigue
     siendo el único `status` de la página mientras carga), «Cargando planes…» (en la página de planes y en el diálogo
     del código), «Cargando clases…», «Cargando códigos…», «Cargando cierres…», «Cargando el cierre…», «Cargando los
     cambios de nivel…», «Cargando pagos…» y «Consultando la caja…» (sin rol). El texto queda en un solo elemento,
     como hoy, para las pruebas que lo buscan con `findByText`. «Cargando entrenadores…», texto de una `<option>`, y
     «Buscando…», texto de un botón, quedan igual. No quedan `animate-pulse` ni círculos girando.
197. **Foco y tamaño.** Todo control de estas pantallas y de sus diálogos, también el `SelectorDeArchivo` en recepción,
     la inscripción, el seguimiento y la ficha del entrenador, muestra el anillo de 3 px en aqua profundo con 2 px de
     separación (criterio 39) y mide al menos 44 px de alto, y de ancho si es solo un ícono (criterio 40), en los tres
     anchos. En el celular, ningún control enfocado con el teclado queda detrás de la barra del criterio 171 ni de la
     barra inferior. _(prueba obligatoria en E2E)_
198. **Sin desborde.** A 360, 768 y 1280 px, `scrollWidth` no supera el ancho de la ventana en cada pantalla de la
     tabla, con la sección «Registrar un cierre» abierta y con estos diálogos abiertos: «Nuevo usuario», «Restablecer
     contraseña de X» (desde usuarios y desde restablecer), «Desactivar a X», «Nuevo plan», «Editar plan», «Nueva
     clase», «Editar clase», «Nuevo código», «Editar código», «Anular cierre», la recuperación, «Rechazar el cambio de
     nivel de X», «Registrar pago», «Confirmar el pago» (con el formulario lleno, sin confirmar) y «Anular pago». «El
     aforo es menor que los inscritos» solo se abre tras un 409 de la API (hace falta una clase con más de 20
     inscritos): en la E2E, `page.route` responde a ese `PATCH` con el 409 `AFORO_MENOR_QUE_INSCRITOS` y el diálogo se
     cierra con «Volver», sin confirmar (DT-84). La
     tabla de clases, si no cabe, se desplaza dentro de su contenedor. Los nombres, motivos y códigos largos cortan
     línea dentro de su tarjeta. _(prueba obligatoria en E2E)_
199. **`axe` sin fallas.** Con movimiento reducido, `axe` sobre `main` de cada pantalla de la entrega y sobre el diálogo
     abierto en los diálogos del criterio 198, con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y
     `best-practice`, más `label-content-name-mismatch` activada a mano, no da violaciones. Se cierran las fallas que ya
     existían en clases y cierres (deuda de la 021a). Si aparece otra que no se puede corregir sin cambiar textos, roles
     o nombres, se para y se avisa. _(prueba obligatoria en E2E)_
200. **Movimiento.** Solo las animaciones del catálogo de la 021a: `entrar` con `retrasoEscalonado` (hasta 6 hermanos)
     en las tarjetas de las listas, `elevar` en los botones de clase y en las tarjetas que se pulsan, el latido de
     «Pendiente» en cambios de nivel y las de `Modal` y `Cargando`. No se usa `IconoResultado`: son mensajes de trámite
     (DT-29). Ninguna animación retrasa un resultado, cambia un texto o un rol ni desmonta nada; con movimiento reducido
     no hay animaciones ni transiciones en curso, tampoco con un diálogo abierto. _(prueba obligatoria en E2E)_

### H. Verificación, documentación y guía de uso

201. **Lo existente sigue pasando.** La suite completa (Vitest, E2E, lint, tipos y `npm run build`) pasa. Las pruebas
     protegidas no cambian; entre ellas, las E2E `pagos-entrenadores`, `cierres`, `descuentos`, `recuperaciones`,
     `recuperaciones-agendadas` y `clases-recuperables`, y la E2E `multimedia` (`getByLabel('Subir fotos')`). Las pruebas
     no protegidas tampoco cambian: no se prevé ningún ajuste. Entre ellas, `Usuarios.test.tsx`, `Configuracion*.test.tsx`,
     `Planes.test.tsx`, `Clases.test.tsx` (también las líneas 245 a 257 de `hidden md:table-cell` y los botones de día
     «Lunes», «Martes», «Miércoles»), `Ocupacion.test.tsx` (también el `aria-label` con «28 inscritos»),
     `Descuentos.test.tsx`, `Cierres.test.tsx`, `Recuperaciones.test.tsx`, `Evaluaciones.test.tsx`,
     `PagosEntrenadores.test.tsx` (también `line-through`), `Pagos.test.tsx`, `PanelDelEntrenador.test.tsx` (la lista
     exacta de botones de la ficha y los prohibidos: el selector de archivo no agrega botones) y las pruebas de
     `foto/` y `multimedia/`. Si al implementar alguna falla por la estructura nueva, se para y se avisa al orquestador,
     que la agrega aquí con su motivo antes de tocarla.
202. **Pruebas nuevas (no protegidas), Vitest.**
     - `SelectorDeArchivo`: el input conserva el `label`, `accept`, `multiple`, `capture` y la referencia; el botón falso
       es `aria-hidden` y no es un botón; `onChange` recibe los archivos; `getByLabelText` encuentra el input;
     - `ESTILO_BOTON.peligro` y la tarjeta del mes terminado: sin `!` en sus clases;
     - grilla: los siete botones de día con su nombre completo como texto visible y `aria-pressed` solo en el elegido; el
       `aria-label` de cada botón de clase empieza como hoy y contiene el texto visible del botón;
     - cierres y cambios de nivel: el texto visible de «Ver las clases afectadas», «Ver el detalle» y «Ver la ficha» es el
       comienzo de su nombre accesible;
     - `foco-a-la-vista.ts`: pruebas de `llevarALaVistaEnLaVentana` y `alinearPorArribaEnLaVentana` (deuda (b) de la
       021c) con `getBoundingClientRect` e `innerHeight` simulados: no mueve la ventana si el control ya se ve entero,
       la mueve lo justo si queda bajo la barra o arriba de la ventana;
     - la prueba general del criterio 193.
203. **Pruebas nuevas, Playwright.** Un bloque nuevo en `e2e/pruebas/diseno.spec.ts` para la 021e, con su propia
     siembra (DT-84): planes, clases con inscritos (una inactiva y una con el entrenador inactivo), códigos, un cierre
     vigente con clases afectadas y otro anulado, un cambio de nivel pendiente, un pago a entrenador anulado y otro
     vigente, y un usuario inactivo. Comprueba los criterios 197 a 200 en cada
     pantalla y diálogo de la entrega, la grilla a 360 px recorriendo los siete días, la impresión del ticket (criterio
     191) y el `SelectorDeArchivo` en el seguimiento, en recepción y en la ficha del entrenador (anillo visible en el
     botón falso con Tab y 44 px).
204. **Capturas.** `e2e/capturas/pantallas.ts` suma los diálogos del criterio 198, abiertos sin enviar, capturados con
     `fullPage: false` (deuda menor de la 021d), la grilla de clases a 360 px con otro día elegido y el
     `SelectorDeArchivo` en el seguimiento y en la ficha del entrenador. Se toman las de `antes-021e` sobre `main` al
     empezar y las de `despues-021e` al terminar (DR-18). Las de `ticket-impresion` deben verse iguales.
205. **Documentación.** `docs/arquitectura.md` (sección de la 021) anota que el puente ya no existe, la prueba general
     y su lista de excepciones, `SelectorDeArchivo`, `tarjeta-atencion` y `--color-borde-ticket`, y quita lo que dice
     que queda para la 021e. Si `docs/guia-local-windows.md` o `README.md` describen el aspecto de estas pantallas o
     los textos «Ver clases afectadas», «Ver detalle» y «Ver ficha», se corrigen. La nota de la 021 en
     `specs/backlog.md` registra el cierre de la historia.
206. **Guía de uso.** `docs/guia-de-uso/` describe el sistema de hoy:
     - el inicio de cada rol con el menú lateral o la barra inferior y sin las tarjetas que quitó la 021a (DR-13);
     - cada ruta «Panel → X» se escribe con la opción del menú que la lleva, con su texto exacto de
       `frontend/src/modulos/panel/opciones.ts` (por ejemplo, «Mi carnet» y «Mi horario»);
     - los textos nuevos de los botones de cierres y cambios de nivel (criterios 182 y 185) y del selector de archivo
       (criterio 162);
     - nada de lo que el sistema hace cambia en la guía: solo cómo se llega y qué se ve.

## Casos límite

- Nombre de usuario, plan, motivo de cierre, código de descuento o motivo de un cambio de nivel muy largo a 360 px:
  corta línea dentro de su tarjeta; el código en `font-mono` corta con `break-all`.
- Grilla con dos clases en el mismo bloque y día: dos botones apilados dentro de la celda, cada uno con 44 px.
- Clase con más inscritos que aforo (tras bajar el aforo con confirmación): «Inscritos N / M» en `atencion`; el
  `aria-label` incluye «N inscritos» como hoy.
- Clase inactiva con el entrenador inactivo: las dos insignias, que cortan línea dentro del botón; el `aria-label` termina
  con su texto visible.
- Grilla en el celular el domingo: el selector empieza en el día de hoy en Lima (`diaDeLaSemanaEnLima`, sin cambios),
  que puede estar en la segunda fila.
- Ocupación que no llega o falla: los botones muestran «Aforo N» y el aviso de hoy; el `aria-label` sin inscritos.
- Configuración con el aviso de base nueva o el de guardado: aparecen cuando aparecen hoy; la barra del celular no
  tapa los avisos ni los campos con el teclado abierto (`scroll-padding-bottom`, DT-27).
- Configuración mientras se guarda: los `fieldset` desactivados y el botón con su texto de hoy.
- «Registrar pago» con la caja cerrada o de otro día: el aviso de `EstadoDeLaCaja` con su texto; las opciones de
  origen se pueden elegir o no como hoy; una opción desactivada se ve con `desactivado`.
- Pago anulado: el monto tachado y la insignia; la lista conserva el orden.
- Ticket con descuento y con clase particular: las líneas de hoy; la impresión igual.
- `SelectorDeArchivo` con un archivo que no sirve: el aviso de hoy con `role="alert"` y el botón falso con el borde de
  error; el input se vacía como hoy para volver a elegir el mismo archivo.
- «Tomar una foto» en una PC (sin `pointer: coarse`): sigue oculto.
- Selector de archivo en Safari de iOS: el input transparente recibe el toque y abre el selector del sistema.
- Doble clic en «Guardar», «Registrar pago», «Confirmar» del aforo o «Anular»: la misma protección de hoy.
- Movimiento reducido: las tarjetas aparecen sin entrada; el latido de «Pendiente» queda fijo.
- `StrictMode`: las entradas escalonadas y el latido no se duplican ni se quedan a medias.

## Reglas de negocio aplicables

- RN-09, RN-11, HU-17: la grilla muestra los bloques de 1 hora de 08:00 a 20:00 y el aforo; la 021e solo cambia su
  apariencia. Bajar el aforo por debajo de los inscritos sigue pidiendo confirmación.
- RN-25, HU-34, D-03 y DR-19: precios y descuentos con `formatearSoles` e «incluye IGV», sin cambios.
- RN-02, D-07 y D-10: restablecer la contraseña la deja igual al DNI con cambio obligatorio; sin cambios.
- Días de cierre y recuperaciones (017): sin cambios; durante un cierre no se marca asistencia ni se descuentan clases.
- DR-8: el ticket se imprime igual.
- RNF-12: fechas y horas como las da la API o `lib/fechas`, en Lima; la 021e no calcula fechas.

## Contrato

- **Endpoints:** ninguno nuevo ni modificado.
- **Eventos:** ninguno.
- **Permisos:** sin cambios.

## Cambios al modelo de datos

- Ninguno.

## Fuera de alcance

- Cualquier cambio de API, contratos, base, permisos, validaciones, mensajes o pasos.
- El logo de la academia (DR-10, historia 022) y el nombre de la academia en tres líneas a 360 px en la cabecera: es del
  marco y se revisa con el logo.
- **(a) de la 021c**, el QR del carnet sin matrícula: cambia lo que ve el alumno, no solo el aspecto.
- **(c) de la 021c**, la carga en frío de `/panel#mi-asistencia` en Safari: se revisa en el celular de Bryan.
- **(d) de la 021c**, «Registrar asistencia» activo para un alumno con «No puede ingresar»: es comportamiento de la
  ruta crítica (asistencia); propuesta: anotarlo como deuda de la 009 en el backlog, no aquí.
- M7 (`main#contenido` sin anillo a propósito) y M8 (`display: contents` en Safari antiguo): menores, se quedan.
- De la 021d: la captura de `inscripcion-mes` con la ventana cerrada, el recorrido sin la cookie de recepción, el
  `ancho="md"` sin uso de `TarjetaCentrada`, el artefacto de `sticky` en las capturas, la insignia «Llena» sin E2E y
  `npm test` de la raíz sin salida. Solo entra la de capturar los diálogos con `fullPage: false` (criterio 204).
- La deuda del backend con `backend/almacenamiento/academias` (revisión de la 021b-2): no es de apariencia.
- `frontend/index.html` y la configuración de Vite: fuera de la prueba del criterio 193.
- Modo oscuro y color por academia.

## Impacto en especificaciones anteriores

- **021a, criterio 4 y DT-8:** el puente se retira, como estaba previsto. **Criterio 6:** el botón de peligro conserva
  su aspecto sin `!` (criterio 163).
- **021b, criterio 65:** la tarjeta del mes terminado conserva su borde (criterio 164). **DT-31:** el ticket se migra
  aquí. **Criterio 76:** su búsqueda pasa a ser una prueba (criterio 193).
- **021d, PQ-D4:** se resuelve con el criterio 162; `CampoFoto` cambia de aspecto en la inscripción y el seguimiento.
- **002 (usuarios), 003 (configuración), 004 (planes, clases y aforo), 005 (foto de la inscripción), 007 (ticket),
  013 (cambios de nivel), 015 (descuentos), 017 (cierres y recuperaciones) y 019 (pagos a entrenadores):** mismas
  pantallas, textos (salvo PQ-E4), roles y peticiones.
- **014 (multimedia):** «Subir fotos» conserva su etiqueta, su `accept` y su lógica; solo cambia el aspecto del control.

## Riesgos aceptados

- **Botón falso del selector de archivo.** El texto visible («Elegir imagen») no es el nombre accesible del input (su
  `label`), igual que el control nativo hoy. Un usuario de control por voz dice la etiqueta, que se ve encima. La regla
  `label-content-name-mismatch` no aplica a controles con `label`. Si Bryan prefiere conservar el control nativo, se
  quita el criterio 161 y PQ-D4 queda cerrada sin cambio.
- **`aria-label` más largo en los botones de clase (PQ-E1).** El lector repite el nivel y el entrenador. Se acepta a
  cambio de cumplir WCAG 2.5.3 sin tocar las pruebas que leen el `aria-label`.
- **Cambio de tres textos visibles (PQ-E4).** La guía de uso y la guía local se corrigen en el mismo PR (criterios 205
  y 206).
- **Pantallas sin referencia de diseño.** Se diseñan con la guía; las capturas de antes y después las revisa Bryan.
- **La prueba general puede dar falsos positivos** con palabras que coincidan por casualidad (por ejemplo, un nombre de
  archivo). Se resuelven con una excepción en la lista cerrada, con su motivo, revisada por el revisor.

## Decisiones

- Técnicas, para el orquestador: DT-72 a DT-86 en [`plan-021e.md`](plan-021e.md).

## Preguntas abiertas

- **PQ-E1. ¿Cómo se arregla `label-content-name-mismatch` en los botones de clase de la grilla?** Hoy el `aria-label`
  («Editar la clase Básico del lunes de 18:00 a 19:00, entrenador Paula Fuentes, aforo 30, 28 inscritos») no contiene
  el texto que se ve («Básico · Paula Fuentes · Inscritos 28 / 30»). Las pruebas leen ese `aria-label`.
  - **Propuesta (A):** conservar el `aria-label` de hoy y sumarle al final el texto visible. No cambia ninguna prueba
    ni lo que se ve; el lector repite el nivel y el entrenador.
  - Alternativa (B): no tocar el botón y excluirlo de la regla en la E2E, como riesgo aceptado (incumple WCAG 2.5.3).
  - Alternativa (C): rehacer el botón para que el nombre salga del contenido, con textos ocultos intercalados; cambia el
    `aria-label` que lee `Ocupacion.test.tsx`, que habría que ajustar.

  Provisional: la propuesta.
- **PQ-E2. ¿Un PR o dos?** La 021e toca unos 32 archivos de código (2 nuevos) y la guía de uso, como la 021d. Propuesta:
  un solo PR. Alternativa: 021e-1 (usuarios, configuración, planes, clases, descuentos, cierres, cambios de nivel y
  pagos: criterios 165 a 189) y 021e-2 (selector de archivo, botón de peligro, mes terminado, ticket, puente, prueba
  general y guía de uso: criterios 161 a 164 y 190 a 194), cada una con los criterios 195 a 206 sobre sus pantallas;
  el puente solo se puede borrar en la segunda (`tasks-021e.md` dice cómo partirla). Provisional: la propuesta.
- **PQ-E3. ¿Qué dice el botón propio del selector de archivo?** Propuesta: «Elegir imagen» donde se elige una sola
  foto o un comprobante (`CampoFoto`), «Elegir fotos» en «Subir fotos» y «Abrir la cámara» en «Tomar una foto», con un
  ícono de imagen o de cámara. Son distintos de las etiquetas que ya existen («Elegir una foto», «Subir fotos», «Tomar
  una foto») para que ninguna búsqueda por texto encuentre dos elementos. Alternativa: conservar el control nativo
  (texto del idioma del navegador). Provisional: la propuesta.
- **PQ-E4. ¿Se pueden cambiar tres textos visibles para cumplir `label-content-name-mismatch`?** «Ver clases afectadas»
  pasa a «Ver las clases afectadas», «Ver detalle» a «Ver el detalle» (días de cierre) y «Ver ficha» a «Ver la ficha»
  (cambios de nivel). Sus nombres accesibles, que leen las pruebas protegidas de cierres y recuperaciones, no cambian.
  Propuesta: sí, como DT-26 en la 021b. Alternativa: cambiar el nombre accesible, que rompe pruebas protegidas (no se
  puede). Provisional: la propuesta.

## Deudas

Todas son de severidad media o baja: ninguna abre ronda (D-31) ni frena el cierre de la 021e. Las deudas anteriores de la 021 siguen en su nota de [`backlog.md`](../backlog.md), donde estas se repiten.

- **Configuración a 768 px.** Los campos de Configuración no quedan alineados en ese ancho.
- **`TarjetaCentrada` con `ancho="md"`.** La opción existe, pero ninguna pantalla la usa.
- **«Tapado» en E2E.** La comprobación de que un control no queda tapado solo mira el centro del control, no todo su contorno.
- **Captura `inscripcion-mes`.** Se omite porque la ventana de renovación estaba cerrada al tomar las capturas.
- **Cookie de recepción en la siembra E2E.** La cookie que deja la siembra oculta el límite 429, así que las pruebas E2E no lo ven.
- **Insignia «Llena».** No tiene prueba E2E.
- **`npm test` en la raíz.** Se cuelga en el contenedor de la nube. La suite se corrió por partes: Vitest y E2E completos, y la integración del backend, que no terminó en la nube y queda para la integración continua.
- **«Registrar asistencia» de un alumno bloqueado.** El caso pasa a la spec 009; la 021e no lo cambia.
- **Pruebas de rol y RLS con `SET ROLE`.** En la nube se saltan por falta del permiso `CREATEROLE`; corren en la integración continua y en Docker.
