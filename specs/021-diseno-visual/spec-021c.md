# 021c · Celular del alumno, del entrenador y asistencia

- **Historia:** tercera entrega de la [021 · Diseño visual](spec.md) (DR-9). Plan en [`plan-021c.md`](plan-021c.md) y
  tareas en [`tasks-021c.md`](tasks-021c.md).
- **Requerimientos:** RNF-01 (celular para alumnos y entrenadores), RNF-02 (el resultado de la asistencia en menos de
  2 s), RNF-10, RNF-12; HU-06 (panel del alumno y del apoderado), HU-13 (carnet en el celular), HU-14 y HU-15 (marcar
  asistencia: check verde, alerta roja o amarilla), HU-18 y HU-20 (horario y ficha del entrenador), HU-21 (evaluación),
  HU-39 (mis pagos), HU-38 y RN-30 (asistencia autorizada en otro horario, solo su apariencia); sección 2.1 (matriz de
  permisos). D-08, D-14, D-31.
- **Decisiones de la 021 que aplica:** DR-5 (tres anchos, 44 px, botones al alcance del pulgar), DR-7 y DR-12
  (animaciones y duraciones; el barrido es un bucle), DR-11 (foco), DR-13 (inicio sin tarjetas), DR-14 (barra inferior
  del alumno con «Asistencia» y «Nivel»), DR-16 (la asistencia con QR es de la Secretaria y el Admin; el entrenador no
  marca), DR-17 (solo rutas existentes), DR-19 (formato de montos). Respeta los criterios 1 a 86 de la 021a y la 021b,
  sus decisiones técnicas DT-1 a DT-34 y las pruebas protegidas de la 006 y de la 015 a la 020.
- **Historia 020 (unida a `main` en 0b2161a):** la 021c también migra lo que la 020 agregó en `/panel/asistencia` (el
  botón «Autorizar» bajo la tarjeta amarilla de `FUERA_DE_HORARIO`, el diálogo «Autorizar asistencia fuera de horario» y
  la marca de la tarjeta verde) y dibuja la autorizada en el calendario de «Mi asistencia», sin cambiar su comportamiento
  (criterios 90, 104, 105 y 120). La 020 ya usa los tokens y los componentes de la 021a; la 021c los ajusta a la guía.
- **Referencia:** [`referencia/PanelAlumno.dc.html`](referencia/PanelAlumno.dc.html) (inicio del alumno en el celular),
  [`referencia/Asistencia.dc.html`](referencia/Asistencia.dc.html) (marcado con QR; por DR-16 se aplica a la pantalla de
  recepción, no al entrenador) y [`referencia/Main.dc.html`](referencia/Main.dc.html) (guía de estilo).
- **Ruta crítica:** no. Es apariencia de pantallas que sí son de la ruta crítica en su comportamiento (asistencia, panel
  del alumno y del apoderado, datos de menores y médicos); por eso rigen las reglas obligatorias de abajo, como en la
  021b con la caja y los pagos.
- **Estado:** aprobada por Bryan el 09/12/2026, con las propuestas de PQ-C1 a PQ-C5 (al final); el orquestador confirmó
  las decisiones técnicas. Decisiones técnicas DT-35 a DT-55 en [`plan-021c.md`](plan-021c.md) (DT-53 a DT-55, por
  los defectos del bloque E2E de la 021c).

## Objetivo

Que el alumno, su apoderado y el entrenador usen AquaGestión en el celular con la apariencia de la guía, y que la
secretaria y el administrador marquen la asistencia con el QR en el celular, la tablet o la PC con un resultado que se
entiende de un vistazo. El alumno abre su inicio y ve su carnet, cuántas clases usó, su asistencia del mes en un
calendario y su nivel, y llega a «Asistencia» y «Nivel» desde la barra inferior; el entrenador ve sus clases de hoy al
entrar. La pantalla de asistencia muestra la cámara con la línea del lector, un check que aparece con rebote cuando
queda registrada y una sacudida cuando se rechaza. Nada de lo que hace cada pantalla cambia: ni la API, ni los
contratos, ni los permisos, ni cómo se marca la asistencia.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Reglas
obligatorias, como en la 021a y la 021b:

- No cambia ninguna petición de las pantallas existentes, respuesta, contrato, permiso ni regla. Los dos inicios solo
  suman lecturas de rutas que ya existen, con los mismos hooks y claves de caché que sus pantallas (criterios 93 y 96).
- La lógica de marcado de `PaginaAsistencia` no cambia: lectura, antirrebote, envío, reintento con la misma clave,
  foco de la lectora, encendido y apagado de la cámara, la identidad del intento y la autorización fuera de horario de la
  020 (cuándo sale el botón, la consulta al abrir el diálogo, la clave, el envío y sus respuestas) (criterio 107).
- Ninguna prueba protegida se modifica, borra ni debilita, y todas pasan.
- Las pruebas no protegidas no se modifican, salvo las del criterio 116, con su motivo y sin quitar comprobaciones.
- Se conservan los roles, los nombres accesibles, los textos, el orden de los controles en el DOM y la estructura de
  listas (`ul > li` sin envoltorios, `dt`/`dd` con su padre de hoy). Lo nuevo de los inicios no repite el nombre de la
  cuenta ni el de la academia fuera de donde ya están.

## Pantallas de la entrega

| Pantalla | Ruta | Quién | Ancho de página (DT-32) |
| --- | --- | --- | --- |
| Inicio del alumno y del apoderado | `/panel` | Alumno | normal |
| Mi carnet | `/panel/mi-carnet` | Alumno | normal |
| Inicio del entrenador | `/panel` | Entrenador | normal |
| Mi horario: Hoy, Semana, cierres, recuperaciones y clases particulares | `/panel/mi-horario` | Entrenador | normal |
| Ficha del alumno: datos médicos, datos, apoderado, clases, progreso (con «Recomendar cambio de nivel»), fotos y asistencia | `/panel/mis-alumnos/:id` | Entrenador | normal |
| Evaluación del mes | `/panel/mis-alumnos/:id/evaluacion` | Entrenador | normal |
| Mis pagos | `/panel/mis-pagos` | Entrenador | normal |
| Asistencia: lectora, cámara, búsqueda, resultado y «Autorizar» fuera de horario (con su diálogo) | `/panel/asistencia` | Admin, Secretaria | normal |

Los componentes compartidos que ya migró la 021b (DT-30) no se vuelven a migrar: `VistaCarnet`, `QrDelCarnet`,
`BotonDescargarPdf`, `ListaDeAsistencia`, `SeccionProgreso`, `CargaDelProgreso`, `SeccionFotos`, `GaleriaPorMes`,
`VisorDeFoto`, `DatosMedicos` y `BuscadorDeAlumnos`. Solo suman una propiedad opcional, que únicamente pasa el panel del
alumno: `SeccionProgreso`, para la barra de nivel (criterio 91 y DT-47), y `ListaDeAsistencia`, para el calendario
(criterio 90 y DT-37); sin ella se dibujan igual que hoy. La insignia «Autorizada fuera de horario» que la 020 sumó a
`ListaDeAsistencia` (ya con `Insignia` `ambar`) no cambia. La lista exacta de archivos está en `plan-021c.md`.

Quedan fuera, aunque estén en los mismos módulos: `PaginaCambiosDeNivel` y `DialogoRechazarCambioDeNivel` (pantalla
del Admin y la Secretaria, 021e según la tabla de `spec.md`; DT-49), `PaginaPagosEntrenadores` y sus diálogos (021e) y
`TicketImpreso` (021e, DT-31).

## Lo que muestra la referencia y si entra (DR-17)

**Inicio del alumno** (`PanelAlumno.dc.html`):

| Dato de la referencia | Ruta de hoy | Permiso | ¿Entra? |
| --- | --- | --- | --- |
| «Hola, Mariela · apoderada» | ninguna: la sesión no dice si quien entra es el alumno o su apoderado | — | No: el `h1` sigue con el nombre de la cuenta |
| Insignia «Al día» en la cabecera | `GET /api/mi-panel` (`mensualidad.estado`) | `VER_CARNET` | Sí, pero dentro de «Mi mensualidad», donde ya está (criterio 89) |
| Carnet con el QR, plan y horario, «Ver en grande» | `GET /api/mi-carnet` | `VER_CARNET` (`PROPIO`) | Sí (PQ-C1; criterio 88) |
| Anillo «Clases usadas 3/12 · Le quedan 9» | `GET /api/mi-panel` (`actual.clasesUsadas`, `clasesTotales`) | `VER_CARNET` | Sí, dentro de «Mi mensualidad» (criterio 89) |
| «Renueva desde el 24/12 para conservar el horario» | ninguna: la API no da la fecha desde la que se renueva | — | No: siguen los textos de hoy |
| Calendario de asistencia con color | `GET /api/mi-panel/asistencias?mes=` | `VER_REPORTES_ASISTENCIA` (`PROPIO`) | Sí (criterio 90) |
| «3 de 3 clases» del mes | ninguna: la API no da las clases programadas del mes | — | No: siguen los totales de hoy |
| «Nivel 1 · Flotación 70 %» | `GET /api/mi-panel/progreso` (nivel general entre tres niveles; no hay subniveles ni porcentaje) | `VER_CARNET` | En parte (PQ-C2; criterio 91) |
| «Última evaluación: 02/12 · Prof.» | la misma | `VER_CARNET` | No se repite: ya está en «Evaluaciones por mes» |
| Barra inferior Inicio, Carnet, Asistencia, Nivel | — (del menú) | — | Sí (DR-14; criterio 94) |

**Asistencia** (`Asistencia.dc.html`):

| Dato de la referencia | ¿Entra? |
| --- | --- |
| Cabecera con la clase («Niños · Nivel 1»), su horario, la tolerancia y el contador «9/12» | No: recepción marca a cualquier alumno y la API decide su clase; la pantalla no elige una clase |
| Visor oscuro con el marco y la línea del lector que sube y baja | Sí (criterio 103), sin el texto «Apunta al QR…» (no se agregan textos; la ayuda de la lectora sigue) |
| Resultado con ícono, título, nombre y detalle | Sí, con los textos de `ResultadoAsistencia` de hoy (criterio 104) |
| (no está en la referencia) «Autorizar» bajo la tarjeta amarilla, su diálogo y la marca en la verde (020) | Sí, con la guía y sin cambiar su comportamiento (criterio 120) |
| «Simular lectura de QR» | No: es de la maqueta |
| «Últimos marcados» | No: no hay ruta con las asistencias del día (dashboard de la Fase 3) |
| Barra del entrenador «Hoy, Escanear, Alumnos, Evaluar» | No (DR-16) |

## Diseño por pantalla y ancho

Anchos de la 021a: celular < 640 px, tablet 640 a 1023 px, PC ≥ 1024 px. En los tres, sin desborde y con controles de 44
px. Todas las pantallas de la entrega usan el ancho normal (56 rem).

- **Inicio del alumno.** Una columna en todos los anchos: la sección de la cuenta, la tarjeta del carnet y las secciones
  del panel en el orden de hoy («Mis datos», «Mi mensualidad», «Cierres y recuperaciones», «Clases recuperables», «Mis
  recuperaciones», «Mi progreso», «Mis fotos», «Mi asistencia») con la frase de solo lectura al final. Desde tablet,
  «Mi mensualidad» pone el anillo a la izquierda y el detalle a la derecha; en el celular, el anillo arriba. Las
  secciones entran escalonadas.
- **Mi carnet.** El carnet de `VistaCarnet` al centro, con «← Volver al inicio» arriba.
- **Inicio del entrenador.** La sección de la cuenta y debajo «Tus clases de hoy», una tarjeta por clase.
- **Mi horario.** «Hoy» y «Semana» como control segmentado; cada clase como tarjeta que se despliega; en «Semana», un
  bloque por día; cierres, recuperaciones y clases particulares como tarjetas.
- **Ficha y evaluación del entrenador.** Columna normal con las secciones como tarjetas en el orden de hoy (los datos
  médicos primero). En la evaluación, «Volver a la ficha» y «Guardar» en la barra de acciones al final del formulario.
- **Mis pagos.** Cada pago como tarjeta: concepto, periodo y fecha a la izquierda; insignia y monto a la derecha desde
  tablet, debajo en el celular.
- **Asistencia.** Una columna en todos los anchos (DT-48): «Escanear» y «Buscar alumno» como control segmentado, la
  lectora, «Usar la cámara» y el visor de la cámara (hasta 24 rem de ancho, centrado), y el resultado debajo, a todo el
  ancho de la columna. En «Buscar alumno», el resultado arriba y la búsqueda debajo, como hoy.
- **Diálogos.** El `Modal` de la 021a, con el ajuste de foco de DT-34.

## Criterios de aceptación de la 021c

La numeración sigue la de [`spec-021b.md`](spec-021b.md) (criterios 51 a 86).

### A. Inicio del alumno y del apoderado

87. **Qué se ve.** En `/panel`, con `VER_CARNET` de alcance `PROPIO` (hoy el Alumno), debajo de la sección de la
    cuenta (criterio 28, sin cambios y sin la línea de la fecha de la 021b) se dibuja `PanelDelAlumno` con la guía. Con el
    panel cargado: la tarjeta del carnet (criterio 88) primero y, después, las secciones de hoy en el mismo orden y con
    los mismos nombres de región, como `seccion` con `titulo-seccion` en su `h2`, entrando con `entrar` y
    `retrasoEscalonado`. La carga («Cargando tu panel…», `role="status"`) pasa a `Cargando` con el mismo texto y rol; el
    error del panel, la alerta de «No pudimos actualizar tu panel…» y «Volver a intentar» quedan con su texto, su rol y
    su lugar. _(prueba obligatoria)_
88. **Tarjeta del carnet (PQ-C1).** Con el panel cargado, una `section` con `h2` «Carnet digital», con el aspecto de
    `VistaCarnet` (banda superior en aqua profundo y cuerpo claro), que usa `useMiCarnet` (`GET /api/mi-carnet`, misma
    clave que «Mi carnet»):
    - con carnet y QR: el QR con `QrDelCarnet` a 144 px (`w-36`), el plan y el horario (`resumenDeHorario`) y la vigencia
      como en `VistaCarnet` («vigente hoy» o «no vigente hoy»);
    - sin QR: la frase de `VistaCarnet` «QR sin generar: pide en recepción que lo generen»; sin matrícula: «Sin matrícula
      registrada.»;
    - mientras carga: `Esqueleto` y el texto solo para lectores «Cargando el carnet…», sin `role="status"`;
    - si falla (salvo 401): «No se pudo cargar el carnet.» como texto, sin `role="alert"` (el error del panel es la única
      alerta posible arriba);
    - en todos los estados, el enlace «Ver el carnet en grande» a `/panel/mi-carnet`, con aspecto de botón secundario.

    No muestra el nombre del alumno, el de la academia, el DNI ni la foto (el `h1` y «Mis datos» ya los tienen). El
    enlace no se llama «Mi carnet» ni encaja con `/Mi carnet/` (lo buscan `Carnet.test.tsx`, `PanelDelAlumno.test.tsx` y
    la E2E `panel-alumno.spec.ts` como único). _(prueba obligatoria)_
89. **Mi mensualidad con anillo.** Con una mensualidad actual (`estado` y `actual` no nulos), la región «Mi mensualidad»
    suma un `Anillo` con `valor` `clasesUsadas`, `total` `clasesTotales`, nombre «Usó N de M clases» y el texto «N/M»;
    la insignia del estado, el plan, la lista «Días y horas de tus clases», la frase «Clases: N de M usadas · te quedan
    K», el vencimiento y los avisos quedan con su texto, en la misma región y en el mismo orden. Sin mensualidad actual
    (inscrito para el mes siguiente, sin mensualidad o inactivo) no hay anillo. _(prueba obligatoria)_
90. **Mi asistencia con calendario.** Con los datos del mes cargados, «Mi asistencia» dibuja, entre los totales (`dl`) y
    la lista del mes (o la frase de mes sin registros), un calendario del mes elegido (después de los totales para que
    la primera palabra «Puntual» de la región siga siendo la del total: `panel-alumno.spec.ts`, línea 47; DT-37): siete
    columnas de lunes a domingo con sus iniciales, los días del mes en su día de la semana (calculado del texto
    `AAAA-MM`, sin el reloj del navegador ni la zona del equipo) y, en cada día con registros, el fondo y un ícono por
    registro: «Puntual» con éxito y check, «Tarde» con atención y reloj, «Falta» con error y aspa (DT-38), y debajo la
    leyenda con los tres íconos y sus palabras. Un día con más de un registro lleva un ícono por registro y el fondo del
    primero de la lista. Una asistencia autorizada en otro horario (`fueraDeHorario`, 020) lleva el ícono de su llegada
    (check o reloj) y, además, una marca ámbar en la esquina de la celda; si el mes tiene alguna, la leyenda suma esa
    marca con «Autorizada fuera de horario» (DT-51). El calendario es decorativo (`aria-hidden="true"`, DT-37): la
    lista «Asistencia de {mes}», los totales y sus `dt`/`dd` siguen iguales y son la versión para lectores. Al cambiar
    de mes, el calendario es el del mes nuevo. _(prueba obligatoria)_
91. **Mi progreso con barra de nivel (PQ-C2).** En «Mi progreso» del alumno (no en la ficha del entrenador ni en la de
    recepción), debajo de «Nivel: {nivel}», una `BarraDeProgreso` con la etiqueta «Nivel general», el texto «{nivel} ·
    N de 3» (Básico 1, Intermedio 2, Avanzado 3, en el orden de `NIVELES`) y el relleno N/3 (33, 67 o 100). No hay
    porcentaje de avance dentro del nivel: la API no lo da. El resto de la sección no cambia.
92. **Las demás secciones.** «Mis datos», «Cierres y recuperaciones», «Clases recuperables», «Mis recuperaciones» y «Mis
    fotos» con tokens: cada `li` como tarjeta interior (`superficie suave`, radio de control, borde separador), con sus
    textos, `data-testid`, `data-estado`, insignias y listas de hoy. Sus estados de error (alerta y «Volver a intentar»)
    y de vacío no cambian. «Mis fotos» abre `VisorDeFoto` como hoy.
93. **Peticiones del inicio del alumno.** En `/panel`, el Alumno pide lo de hoy (`GET /api/sesion`, `GET
    /api/mi-academia`, `GET /api/mi-panel` y sus rutas de asistencia del mes, progreso, cierres, recuperables,
    recuperaciones agendadas y multimedia) más `GET /api/mi-carnet`, una vez al entrar, con los hooks y claves de sus
    pantallas, sin consultas periódicas nuevas y sin ningún id. Los demás roles no piden ninguna de esas rutas. No se
    agrega ni cambia ninguna ruta de la API. _(prueba obligatoria)_
94. **«Mi asistencia» y «Mi nivel» en el menú del alumno (DR-14).** `OPCIONES` suma, después de «Mi carnet», dos
    accesos solo del alumno, que llevan a partes de su inicio (DT-35):
    - «Mi asistencia» (texto corto «Asistencia»), con `VER_REPORTES_ASISTENCIA` de alcance `PROPIO`, a
      `/panel#mi-asistencia`;
    - «Mi nivel» (texto corto «Nivel»), con `VER_CARNET` de alcance `PROPIO`, a `/panel#mi-nivel`.

    Ningún otro rol los ve. Son enlaces sin estado activo: nunca llevan `aria-current`, así que en `/panel` solo
    «Inicio» lo lleva (criterio 22). Los nombres accesibles son «Mi asistencia» y «Mi nivel», con minúscula después de
    «Mi»: ninguno encaja con `/Asistencia/` (`Asistencia.test.tsx`, línea 135, comprueba que el Alumno no tiene un enlace
    así) y el texto corto está contenido en el nombre (criterio 26). En el celular la barra queda
    con Inicio, Carnet, Asistencia y Nivel; en tablet, el riel corto con los cuatro; en PC, el menú lateral con los
    textos completos. Al tocar uno, desde `/panel` o desde otra página, se llega a `/panel` y, cuando la sección ya está
    dibujada, el foco pasa a su contenedor (`tabIndex={-1}`, sin anillo, como `main#contenido`) sin que el navegador
    desplace la página, y la ventana se desplaza para dejar el borde superior de la sección justo bajo el
    `scroll-padding` superior, aunque la sección sea más alta que lo visible: su comienzo queda a la vista y no debajo de
    la barra inferior (DT-54); cada toque lo repite. Si el panel no carga (por ejemplo, 404), no
    pasa nada más. _(prueba obligatoria)_

### B. Inicio del entrenador

95. **Tus clases de hoy (PQ-C3).** En `/panel`, con `VER_FICHA_ALUMNO` de alcance `SUS_ALUMNOS` (hoy el Entrenador),
    debajo de la sección de la cuenta, una `section` con `h2` «Tus clases de hoy» que usa `useMiHorario` (`GET
    /api/mi-horario`, misma clave que «Mi horario»):
    - la fecha de hoy de la API con `formatearFechaLarga` y mayúscula inicial («Lunes 30 de noviembre de 2026»; nunca
      «Hoy es…», que `InicioDeRecepcion.test.tsx` prohíbe fuera del inicio de recepción);
    - una lista con una tarjeta por clase de `diaSemanaHoy`, en el orden de la respuesta: «{inicio} a {fin}» con
      `tabular-nums`, el nivel y «N alumnos» (`textoDeAlumnos`); sin nombres de alumnos, sin avisos médicos y sin
      botones;
    - sin clases hoy: «Hoy no tienes clases»; sin ninguna clase asignada: «Todavía no tienes clases asignadas» (los
      textos de `etiquetas.ts`), sin lista;
    - el enlace «Ver el horario completo» a `/panel/mi-horario`.

    _(prueba obligatoria)_
96. **Peticiones, carga y error del inicio del entrenador.** En `/panel`, el Entrenador pide `GET /api/sesion`, `GET
    /api/mi-academia` y `GET /api/mi-horario`, una vez cada una, sin consultas periódicas nuevas. El bloque muestra sus
    datos solo con la respuesta pedida al entrar (`useRecienPedida`, como el inicio de recepción). Mientras carga:
    `Esqueleto` con «Cargando tus clases de hoy…» solo para lectores, sin `role="status"`; si falla (salvo 401): «No se
    pudo cargar.» como texto, sin `role="alert"`, con su enlace (DT-21 y DT-41; `MarcoPanel.test.tsx` exige `/panel` sin
    `status` ni `alert` para el Entrenador). Un 401 lleva al ingreso. No agrega `nav`, ni encabezados o enlaces cuyo
    nombre encaje con `/Mi horario/` o `/^Mis pagos/` (los buscan como únicos `PanelDelEntrenador.test.tsx`,
    `panel-entrenador.spec.ts` y la E2E protegida `pagos-entrenadores.spec.ts`). _(prueba obligatoria)_

### C. Pantallas del alumno y del entrenador

97. **Mi carnet.** `PaginaMiCarnet`: «← Volver al inicio» con `ESTILO_ENLACE`, `h1` «Mi carnet» con `titulo-pagina`,
    `VistaCarnet` con «Descargar PDF», la alerta de «No pudimos actualizar tu carnet…» y el error con «Volver a intentar»
    como hoy. «Cargando tu carnet…» con `Cargando` (mismo texto y rol).
98. **Mi horario.** `PaginaMiHorario`: `h1`, la frase «Hoy es … Alumnos de …», `TEXTO_SIN_CLASES_ASIGNADAS` y la frase de
    solo lectura iguales; «Hoy» y «Semana» con el aspecto de `ESTILO_SEGMENTADO` y `estiloSegmento`, conservando
    `role="tablist"`, `role="tab"` y `aria-selected`. `ClasesDelDia`, `ClaseDesplegable` (el botón con
    `aria-expanded`, el anillo de la 021a en vez de `outline-2`, el triángulo en aqua profundo), `ListaDeLaClase` (el
    enlace de cada alumno con 44 px y el anillo de la 021a; «Aviso médico» como insignia `ambar`), `SemanaDelEntrenador`
    (sus `h3` por día y la marca «Hoy», sin `h3` nuevos; se suma un `h2` de la semana antes de los días, para el orden
    de encabezados del criterio 114, DT-53), `MisCierresDelEntrenador`, `MisRecuperacionesEnMisClases` y
    `MisClasesParticulares` con tokens. «Cargando tu horario…» y los demás textos de carga con `Cargando`. Se cierra la
    deuda de la 021a «incompletos de `axe` en mi-horario» (criterio 114).
99. **Ficha del alumno del entrenador.** `PaginaFichaDelEntrenador`: «← Volver a mi horario» con `ESTILO_ENLACE`, `h1`
    con el nombre, `DatosMedicos` primero, las regiones «Datos del alumno», «Apoderado» (con el enlace `tel:` de 44 px) y
    «Tus clases con este alumno» como secciones con tokens; la foto o «Foto pendiente» con tokens; `ProgresoDelEntrenador`
    («Evaluar {mes}», «Recomendar cambio de nivel») y `DialogoRecomendarNivel` con la guía; `SeccionFotos` y
    `AsistenciaDelAlumno` (selector de mes y `ListaDeAsistencia`) con tokens. Mismos textos, roles, enlaces y botones
    (`PanelDelEntrenador.test.tsx` cuenta los botones y los `href`). «Cargando la ficha…» con `Cargando`.
100. **Evaluación.** `PaginaEvaluacion`: «← Volver a la ficha» con `ESTILO_ENLACE`, `h1`, el formulario «Evaluación de
     {mes}» como `seccion`, sus tres `fieldset` con `legend` y los campos de la 021a; el mensaje «Se guardó la
     evaluación…» (`role="status"`) en colores de éxito, sin ícono (DT-29); la alerta de mes terminado y los errores como
     hoy. «Volver a la ficha» y «Guardar» van en `BarraDeAcciones` al final del formulario, en el mismo lugar del DOM y
     con el mismo orden visual de hoy (en el celular, «Guardar» arriba). «Cargando la evaluación…» con `Cargando`.
101. **Mis pagos.** `PaginaMisPagos`: «← Volver al inicio» con `ESTILO_ENLACE`, `h1`, la explicación, la lista «Mis pagos»
     con un `article` por pago como tarjeta: concepto, «Periodo … · Pagado el …», insignia «Cancelado» (`verde`) o
     «Anulado» (`gris`) y el monto con `formatearSoles` y `tabular-nums`. El monto sigue siendo texto en el mismo `p`,
     con `line-through` si está anulado y sin `MontoAnimado` (DT-46; `PagosEntrenadores.test.tsx` líneas 707 y 709). Sin
     botones en `main`. «Cargando tus pagos…» con `Cargando`; vacío y error como hoy.

### D. Asistencia (Admin y Secretaria, DR-16)

102. **Estructura y modos.** `PaginaAsistencia`: «← Volver al inicio» con `ESTILO_ENLACE`, `h1` «Asistencia» con
     `titulo-pagina`, la explicación igual; el grupo «Cómo marcar» con `ESTILO_SEGMENTADO` y `estiloSegmento`,
     conservando `role="group"` y los dos botones con `aria-pressed` («Escanear», «Buscar alumno»); la región «Escanear el
     QR» con `CampoLectora` (sin cambios) y «Usar la cámara» / «Apagar la cámara» (`aria-pressed`) como botón
     secundario; la región «Buscar alumno» con `BuscadorDeAlumnos` y `TarjetaParaMarcar` como tarjeta con tokens (nombre,
     «DNI … · Nivel …» con `tabular-nums`) y su botón primario «Registrar asistencia» con su `aria-label` de hoy.
103. **Cámara con el barrido.** `LectorCamara`: el visor (`role="region"` «Cámara para leer el QR», el mismo elemento que
     usa `html5-qrcode`) dentro de un marco con fondo `lector`, radio de sección y la sombra de la guía. Con la cámara
     encendida, encima del visor, una capa decorativa (`aria-hidden`, sin eventos de puntero, fuera del elemento de la
     biblioteca: DT-43) con el recuadro aqua y la línea del lector que sube y baja con `barrido` (bucle de 2,4 s). Con
     movimiento reducido la línea queda quieta. Mientras enciende, ni capa ni barrido: «Encendiendo la cámara…» con
     `Cargando` (mismo texto y `role="status"`). Si no se puede usar la cámara, la `Alerta` con su mensaje de hoy y sin
     capa.
104. **Resultado con check o sacudida.** `ResultadoAsistencia` conserva el `article` «Resultado: {título}», su
     `data-color` (`verde`, `rojo`, `amarillo`), el `h2` con el título («Asistencia registrada», «No puede ingresar»,
     «Atención»), la foto o «Foto pendiente», el nombre, el nivel y todos sus textos (clase, recuperación, «Llegó a las
     …», «Le quedan N de M», recuperables, «ya estaba registrada», motivo y detalle del rechazo). Cambia el aspecto:
     - colores con los tokens de estado: verde con éxito, rojo con error y amarillo con atención (fondo suave, borde y
       banda del título del color del estado, texto con contraste AA); el color nunca va solo (HU-14);
     - al lado del `h2`, fuera de él, `IconoResultado`: `tipo="exito"` (rebote y check) en verde, también con «Tarde»;
       `tipo="error"` (aspa y sacudida) en rojo y en amarillo (DT-45). Es decorativo (`aria-hidden`) y no cambia el
       nombre del `article` ni del `h2`;
     - «Puntual» como `Insignia` `verde` y «Tarde» como `Insignia` `ambar` (DT-38); «Recuperación» como `Insignia` `azul`;
     - la marca de la autorizada (`MarcaFueraDeHorario`, 020) sigue en su lugar, entre la línea de la clase y la de la
       llegada, con su `Insignia` `ambar` «Autorizada fuera de horario», «Autorizada por …» y «Clase de otro nivel.» (criterio
       120).

     El resultado y su ícono aparecen en el mismo momento que hoy, sin esperar a la animación (RNF-02, criterio 37). Cada
     resultado nuevo repite la animación del ícono aunque sea del mismo color, también la tarjeta verde que llega desde
     «Autorizar y registrar» y la roja o amarilla que el diálogo devuelve a la zona de resultado; el `article` no se
     desmonta por eso (DT-44). _(prueba obligatoria)_
105. **Registro en curso, avisos y fallas.** «Registrando asistencia…» (`p` con `role="status"`), el aviso de lectura
     ignorada (`Aviso`), la falla (`Alerta`) con «Reintentar» y la zona con `aria-live="polite"` quedan con su texto, su
     rol, su lugar y su orden; cambian a tokens. Las fallas (por ejemplo «El QR no corresponde a ningún alumno de esta
     academia.» o un error de red) no llevan ícono ni sacudida: no son un resultado de HU-14 (DT-45). La 021c no agrega
     ningún `role="status"` ni `role="alert"` en la pantalla.
106. **Tamaño y alcance en el celular.** A 360 px, «Escanear», «Buscar alumno», «Usar la cámara», «Reintentar», cada
     «Registrar asistencia» y «Autorizar» miden al menos 44 px; el visor y el resultado caben en el ancho sin desborde;
     el resultado (con «Autorizar» debajo, en la misma zona) se lleva a la vista como hoy (`scrollIntoView` con `block:
     'nearest'`) y no queda debajo de la barra inferior.
107. **La lógica de marcado no cambia.** En `PaginaAsistencia.tsx`, `LectorCamara.tsx`, `CampoLectora.tsx`, `api.ts`,
     `hooks.ts` y `mensajes.ts` no cambian `VENTANA_ANTIRREBOTE_MS`, `enviar`, `leerQr`, `registrarManual`,
     `reintentar`, `cambiarModo`, la `identidad` del intento, el `alRegistrar` de la autorización, los efectos de foco y
     de desplazamiento, los mensajes ni el encendido y apagado de la cámara. En `fuera-de-horario/` no cambian la
     condición del botón ni su estado (`AutorizacionFueraDeHorario`), ni en `DialogoAutorizar` la consulta al abrir, la
     clave, el bloqueo del doble envío, la validación, los `onError` ni los mensajes. `CampoLectora`, `api.ts`,
     `hooks.ts`, `mensajes.ts` y los `api.ts`, `hooks.ts` y `mensajes.ts` de `fuera-de-horario/` no cambian. El revisor lo
     comprueba con `git diff`: en esos archivos solo cambian clases, envoltorios visuales y la `key` del ícono.
120. **Autorizar fuera de horario con la guía (020).** Se numera 120 para no correr la numeración; va con el bloque D.
     Sin cambiar textos, roles, orden del DOM ni comportamiento de la 020 (criterios 29 a 34 de su spec):
     - **Botón «Autorizar»:** sigue en su lugar, debajo del `article` amarillo de `FUERA_DE_HORARIO` y dentro de la zona del
       resultado, solo para quien tiene `AUTORIZAR_ASISTENCIA_OTRO_HORARIO`; botón primario de 44 px, a todo el ancho en el
       celular y de su ancho desde tablet.
     - **Diálogo «Autorizar asistencia fuera de horario»:** el `Modal` de la 021a (ancho amplio, foco de DT-34), con el
       encabezado «{nombre} · Nivel {nivel}», `Cargando` «Cargando las clases en curso…», la `Alerta` con «Cancelar» y
       «Reintentar», «No hay clases en curso en este momento.» con solo «Cerrar», el grupo «Clases en curso» con sus
       `input type="radio"` nativos, los avisos (`Aviso`), «Motivo» con su ayuda y su error, la `Alerta` del envío y
       «Cancelar» y «Autorizar y registrar» («Registrando…» al enviar) en el mismo orden. Cada clase es una tarjeta
       seleccionable con tokens (superficie, borde separador, radio de control); la elegida con borde de 2 px en aqua
       profundo y fondo `destacada`; la que no tiene cupo, atenuada con la `Insignia` `gris` «Sin cupo»; «Otro nivel» como
       `Insignia` `ambar` (DT-52). El radio muestra el anillo de foco de la 021a. No se agrega ningún botón al diálogo (la
       prueba de la 020 cuenta un solo botón cuando no hay clases).
     - **Marca en la tarjeta verde:** la del criterio 104.

     `FueraDeHorario.test.tsx` (no protegida) y la E2E `asistencia-otro-horario.spec.ts` pasan sin cambios.

### E. Menú en el celular

108. **«Menú» en el orden del teclado (M3, PQ-C4).** En el celular, con el menú largo (Admin y Secretaria), el botón
     «Menú» se dibuja en la primera columna de la barra inferior, a la izquierda de «Inicio», para que el orden visual
     coincida con el del teclado (en el DOM ya va antes de «Inicio», criterio 19). Con la hoja abierta también queda a la
     izquierda de la fila de la barra, para que no salte al abrir o cerrar; las opciones de la hoja (arriba de la barra y
     en su orden), el riel de tablet y el menú de PC no cambian. Así se cierra la deuda M3 de la 021a.

### F. Comunes a todas las pantallas de la entrega

109. **Tokens en vez del puente.** Los archivos de la entrega (lista de `plan-021c.md`) no usan clases de la paleta por
     defecto de Tailwind (`sky-*`, `slate-*`, `red-*`, `amber-*`, `emerald-*` ni otras), ni `bg-white`, `text-white` o
     `ring-white`, ni colores, sombras o radios sueltos (`#…`, `rgb(…)`, `rounded-2xl`, `shadow-sm`), ni
     `focus-visible:outline-2` ni `animate-pulse`: usan los tokens, utilidades y componentes de la 021a. Al terminar,
     estas pantallas ya no dependen del puente de paleta. El revisor lo comprueba con la búsqueda del criterio 76 de la
     021b (`tasks-021b.md`) sobre esos archivos.
110. **Escala y cifras.** `h1` con `titulo-pagina`, `h2` de sección con `titulo-seccion`, títulos de tarjeta con
     `titulo-tarjeta`; montos, horas, fechas, DNI y contadores («N/M», «N alumnos») con `tabular-nums`.
111. **Carga.** Cada texto de carga de la entrega («Cargando tu panel…», «Cargando tu asistencia…», «Cargando tu
     carnet…», «Cargando tu horario…», «Cargando la ficha…», «Cargando la evaluación…», «Cargando tus pagos…»,
     «Encendiendo la cámara…», los de cierres, recuperaciones y clases particulares del entrenador y los demás de estos
     archivos) pasa a `Cargando` o `Esqueleto` con el mismo texto y el mismo rol (con `role="status"` donde hoy lo hay y
     sin él donde no). No quedan `animate-pulse` ni círculos girando.
112. **Foco y tamaño.** Todo control de estas pantallas y de sus diálogos muestra el anillo de 3 px en aqua profundo con
     2 px de separación (criterio 39) y mide al menos 44 px de alto, y de ancho si es solo un ícono (criterio 40), en los
     tres anchos; los enlaces sueltos con aspecto de botón («Ver el carnet en grande», «Ver el horario completo», «←
     Volver…», «Evaluar {mes}», «Volver a la ficha») también. Los enlaces dentro de un párrafo quedan exceptuados. Los
     contenedores que reciben el foco por programa (criterio 94) no llevan anillo, como `main#contenido` (M7). Un control
     enfocado con el teclado que queda en parte fuera de lo visible (por ejemplo «Observaciones» de la evaluación a 768
     y 1280 px) se muestra entero: en el panel, un manejador de `focusin` del layout desplaza la ventana con la misma
     lógica que el `Modal` (DT-34), compartida con él; no actúa dentro de un `Modal` ni tras un clic (DT-55). _(prueba
     obligatoria en E2E)_
113. **Sin desborde.** A 360, 768 y 1280 px, `scrollWidth` no supera el ancho de la ventana en cada pantalla de la tabla
     de «Pantallas de la entrega», en «Semana» y con una clase desplegada en «Mi horario», con el resultado rojo y el
     amarillo (con «Autorizar» debajo) en la asistencia, con resultados del buscador de la asistencia, y con estos
     diálogos abiertos: «Recomendar cambio de nivel», el visor de una foto de «Mis fotos» y «Autorizar asistencia fuera de
     horario» (con la lista de clases en curso o con «No hay clases en curso…», según la hora en que corre: la API de las
     E2E no fija el reloj). Nombres, planes, conceptos y motivos largos
     cortan línea dentro de su tarjeta. _(prueba obligatoria en E2E)_
114. **`axe` sin fallas.** Con movimiento reducido, `axe` sobre `main` de cada pantalla de la entrega (y sobre el diálogo
     abierto en los diálogos del criterio 113), con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y
     `best-practice`, más `label-content-name-mismatch` activada a mano, no da violaciones. En «Mi horario», además, cada
     resultado `incomplete` de `color-contrast` se corrige o, si es un falso positivo de `axe` (por ejemplo, texto que la
     barra inferior tapa al medir), queda anotado con su motivo en la revisión: así se cierra la deuda de la 021a.
     _(prueba obligatoria en E2E)_
115. **Movimiento.** Las animaciones de la entrega son las del catálogo de la 021a: `entrar` con `retrasoEscalonado`
     (hasta 6 hermanos) en las secciones de los inicios y las tarjetas de las listas, `llenar` en el anillo y la barra de
     nivel, `pop` y `trazo` en el check de la asistencia, `sacudir` en el rechazo y `barrido` en la cámara encendida.
     Ninguna retrasa un resultado, cambia un texto o un rol, ni desmonta nada (criterio 37). Con movimiento reducido no
     hay animaciones en curso en ninguna pantalla de la entrega, tampoco con un resultado de asistencia a la vista ni con
     el diálogo de autorizar abierto. La 021c no agrega animaciones a la autorización (la 020 no las tiene).
     _(prueba obligatoria en E2E)_

### G. Verificación y lo existente

116. **Lo existente sigue pasando.** La suite completa (Vitest, E2E, lint, tipos y `npm run build`) pasa. Las pruebas
     protegidas no cambian (entre ellas, las E2E de `pagos-entrenadores`, `clases-recuperables`, `cierres`,
     `recuperaciones` y `recuperaciones-agendadas`, que pasan por el panel del alumno, «Mi horario», «Mis pagos» y la
     asistencia). Tampoco cambian las no protegidas de la 020, `FueraDeHorario.test.tsx` y `asistencia-otro-horario.spec.ts`,
     que fijan el botón «Autorizar», el diálogo (un solo botón sin clases), la marca y la insignia de la lista, y buscan
     «Autorizada fuera de horario» dentro de la fila del día (la leyenda del calendario no choca: criterio 90). Las no protegidas no cambian salvo estas, con un comentario que cite «spec 021c, criterio 116» y sin
     quitar comprobaciones:
     - `frontend/src/modulos/panel/MarcoPanel.test.tsx`, línea 53: `OPCIONES_POR_ROL.ALUMNO` suma `['Mi asistencia',
       '/panel#mi-asistencia']` y `['Mi nivel', '/panel#mi-nivel']` después de «Mi carnet» (criterio 94).
     - `frontend/src/modulos/panel/MarcoPanel.test.tsx`, «sin peticiones nuevas (criterio 21)» (líneas 378 a 392): el
       Entrenador también abre `/cambiar-clave`, como el Admin y la Secretaria, porque su inicio pide ahora `GET
       /api/mi-horario`, que es de la página y no del marco (DT-42). Lo esperado no cambia.
     - `frontend/src/modulos/panel/InicioDeRecepcion.test.tsx`, «el Entrenador en /panel solo pide la sesión y mi
       academia» (líneas 256 a 263): lo esperado suma `GET /api/mi-horario` y el título dice que pide su horario y nada de
       recepción (criterio 96).
     - `frontend/src/modulos/panel-alumno/PanelDelAlumno.test.tsx`, «solo lectura» (líneas 408 a 413): la lista de `href`
       suma `'/panel#mi-asistencia'`, `'/panel#mi-nivel'` y un segundo `'/panel/mi-carnet'` (el de «Ver el carnet en
       grande»); la lista de botones no cambia.
     - `e2e/pruebas/diseno.spec.ts`, «ALUMNO: el menú es «Inicio» y «Mi carnet» en los tres modos» (líneas 715 a 725):
       pasa a cuatro enlaces y también comprueba «Mi asistencia» y «Mi nivel».

     Si al implementar aparece otra prueba no protegida que fije la estructura vieja, se para y se avisa al orquestador,
     que la agrega aquí con su motivo antes de tocarla.
117. **Pruebas nuevas (no protegidas).** Vitest:
     - inicio del alumno: tarjeta del carnet con QR, sin QR, sin matrícula y con error (sin `alert`), sin nombre, academia
       ni DNI; anillo con su nombre; sin anillo sin mensualidad actual; calendario del mes (días en su columna, un ícono
       por registro, la marca de la autorizada y su leyenda solo si el mes la tiene, cambio de mes); barra de nivel;
       peticiones exactas (criterio 93);
     - accesos «Mi asistencia» y «Mi nivel»: solo para el Alumno, sin `aria-current` en `/panel`, y el foco en la sección
       al tocarlos desde `/panel` y desde `/panel/mi-carnet`;
     - inicio del entrenador: clases de hoy, sin clases hoy, sin clases asignadas, error sin `alert` ni `status`,
       peticiones exactas, sin «Hoy es» y sin enlaces que encajen con `/Mi horario/` o `/^Mis pagos/` fuera del menú;
     - asistencia: `IconoResultado` de éxito en verde (con «Puntual» y con «Tarde») y de error en rojo y amarillo; ninguno
       en una falla; un solo `article`; ningún `status` ni `alert` nuevo; con dos resultados verdes seguidos el ícono es
       otro elemento y el `article` es el mismo; tras «Autorizar y registrar», la tarjeta verde con el check y la marca, y
       el ícono es otro elemento; la capa del barrido solo con la cámara encendida y siempre `aria-hidden`;
     - las funciones puras del calendario y del nivel (plan), como pruebas unitarias (meses que empiezan en lunes y en
       domingo, febrero de un año bisiesto, mes de 31 días que ocupa seis semanas).

     Playwright: un bloque nuevo en `e2e/pruebas/diseno.spec.ts` para la 021c, con su propia siembra, que comprueba los
     criterios 112 a 115 en las pantallas de la entrega (Alumno, Entrenador, Admin y Secretaria en la asistencia), los
     cuatro accesos del alumno a 360 px (tocar «Asistencia» deja la sección a la vista y el foco no queda debajo de la
     barra) y, con PQ-C4, que a 360 px «Menú» queda a la izquierda de «Inicio».
118. **Capturas.** `e2e/capturas/pantallas.ts` suma: el inicio del alumno con datos (mensualidad actual, registros de
     asistencia del mes, progreso con evaluación, una foto), el inicio del entrenador con clases de hoy, «Mi horario» en
     «Semana» y con una clase desplegada, la ficha con «Recomendar cambio de nivel» abierto, la evaluación, «Mis pagos» con
     un pago cancelado y uno anulado, y la asistencia con resultados del buscador, con el resultado rojo, con el
     amarillo de `FUERA_DE_HORARIO` (con «Autorizar») y con el diálogo «Autorizar asistencia fuera de horario» abierto sin
     enviar (abiertos por nombre o expresión; un rechazo no registra asistencia). Se toman las de `antes` sobre `main`
     al empezar y las de `despues` al terminar (DR-18).
119. **Documentación.** `docs/arquitectura.md` (sección de la 021) anota lo que suma la 021c: los dos inicios y sus rutas,
     los accesos con ancla del alumno, el calendario decorativo (con la marca de la autorizada), el barrido y el ícono del
     resultado, y qué pantallas ya no usan el puente (también las piezas de la 020). `docs/guia-local-windows.md` y el
     `README.md` dejan de describir el inicio del alumno y del entrenador con tarjetas u opciones en el inicio (por ejemplo, «En el inicio del panel, pulsa **Mi carnet**» y «En
     /panel aparece la opción **Mi horario** (…)»): se llega por el menú, y el inicio muestra lo de los criterios 87 a 96
     (deuda de la 021a, backlog). La nota de la 021 en `specs/backlog.md` registra el avance; la guía de uso se revisa al
     cerrar la 021e.

## Casos límite

- Alumno inactivo, sin mensualidad o inscrito solo para el mes siguiente: «Mi mensualidad» como hoy y sin anillo; el
  calendario y la tarjeta del carnet se dibujan igual.
- `clasesTotales` igual a 0 o `clasesUsadas` mayor que `clasesTotales`: el anillo queda vacío o lleno (lo acota
  `Anillo`) y el texto dice los números de la API.
- Mes que empieza en domingo (noviembre de 2026: seis huecos antes del día 1) o de 31 días que ocupa seis semanas;
  febrero de 2028 (29 días). El calendario no depende de la zona horaria del equipo.
- Un día con una falta y una recuperación, o con dos clases: dos íconos en la celda; la lista los detalla.
- Mes elegido sin registros: el calendario sin marcas y «No hay asistencias ni faltas en …» como hoy.
- Carnet sin QR, sin matrícula, con la matrícula no vigente hoy, o 404: la tarjeta lo dice sin alerta y conserva «Ver el
  carnet en grande».
- Tocar «Mi asistencia» antes de que el panel cargue: el foco llega cuando la sección aparece; con el panel en error no
  pasa nada; tocar dos veces seguidas vuelve a llevar a la sección.
- Alumno a 360 px con la barra inferior: la sección a la que lleva el acceso queda a la vista, no debajo de la barra
  (`scroll-padding` de DT-34); si es más alta que lo visible, se ve su comienzo, no su final (DT-54).
- Entrenador sin clases hoy, sin ninguna clase o con muchas clases hoy: la lista crece; la tarjeta no desborda.
- Medianoche con el inicio del entrenador abierto: la fecha y las clases son las de la respuesta (`hoy`, `diaSemanaHoy`
  de la API); cambian al volver a entrar.
- Dos lecturas seguidas con el mismo resultado (dos alumnos puntuales): el check se repite en la segunda; una respuesta
  repetida (200) también muestra el check.
- Un resultado amarillo de «ya marcó hoy» o de «fuera de horario»: aspa y sacudida, con su texto de hoy en atención;
  con «fuera de horario» y el permiso, «Autorizar» debajo (sin animación propia).
- Autorización que termina en verde: el check y su rebote, con la marca ámbar; si el diálogo devuelve un rechazo de
  negocio (por ejemplo `MENSUALIDAD_NO_VIGENTE`), la tarjeta roja o amarilla con aspa y sacudida, como el escaneo.
- Diálogo de autorizar con muchas clases en curso o nombres largos a 360 px: la lista se desplaza dentro del `Modal` y
  cada tarjeta corta línea; los botones quedan a la vista al llegar a ellos con el teclado (DT-34).
- Mes de «Mi asistencia» con una autorizada y una falta el mismo día no puede darse (la autorizada cubre la falta, 020);
  con una autorizada tarde, reloj y marca ámbar.
- Lectura con otra en curso: «Registrando asistencia…» y el aviso a la vez, como hoy; sin ícono hasta el resultado.
- Cámara sin permiso, sin cámara o fuera de HTTPS: la alerta de hoy, sin capa ni barrido; la lectora sigue.
- Celular apaisado o teclado abierto en la evaluación: la barra de acciones no tapa el campo enfocado (DT-27, DT-34).
  A 768 y 1280 px, «Observaciones» enfocado con el teclado se ve entero (DT-55).
- Nombre, plan, concepto o motivo muy largo a 360 px: corta línea dentro de su tarjeta.
- `StrictMode`: el ícono, el anillo y la barra no se duplican ni se quedan a medias.

## Reglas de negocio aplicables

- Sección 2.1 y `MATRIZ_PERMISOS`: «Mi asistencia» y «Mi nivel» salen de `VER_REPORTES_ASISTENCIA` y `VER_CARNET` con
  alcance `PROPIO`, que son los permisos de sus rutas en la API; el inicio del entrenador sale de `VER_FICHA_ALUMNO` con
  `SUS_ALUMNOS`. La API sigue decidiendo.
- D-14 y Ley 29733: el panel del alumno y del apoderado sigue en solo lectura, sin botones nuevos; el inicio del
  entrenador no muestra nombres de alumnos ni avisos médicos; la tarjeta del carnet no repite el DNI ni la foto.
- HU-14 y RNF-02: verde con check si quedó registrada; rojo (no puede ingresar) o amarillo (atención) con aspa y
  sacudida; el resultado aparece sin esperar a la animación y el texto lleva el significado.
- RN-30 y HU-38 (020): solo el Admin y la Secretaria ven «Autorizar»; la API decide el cupo, el nivel y el motivo. La 021c
  solo cambia su aspecto.
- HU-13: el QR se dibuja con `QrDelCarnet` y `OPCIONES_QR`, como en «Mi carnet»; el token no se muestra.
- DT-7 de la 011 y RNF-12: el mes, el día de hoy y el calendario salen de los datos de la API, en Lima, nunca del reloj del
  navegador.
- D-03 y DR-19: los montos de «Mis pagos» con `formatearSoles`, sin cambios.

## Contrato

- **Endpoints:** ninguno nuevo ni modificado. El inicio del alumno suma `GET /api/mi-carnet` y el del entrenador `GET
  /api/mi-horario`, que ya existen.
- **Eventos:** ninguno.
- **Permisos:** sin cambios en `MATRIZ_PERMISOS`; `OPCIONES` suma dos accesos del alumno filtrados por permisos que ya
  tiene.

## Cambios al modelo de datos

- Ninguno.

## Fuera de alcance

- Cualquier cambio de API, contratos, base, permisos o lógica de asistencia, carnet, evaluaciones o pagos.
- Saludo al apoderado, «Renueva desde…», «N de M clases» del mes, subniveles y porcentaje de avance de nivel (sin datos).
- Cabecera con la clase y su contador, «Últimos marcados» y la barra del entrenador de `Asistencia.dc.html` (sin ruta o
  por DR-16); que el entrenador marque asistencia (DR-16).
- Clases particulares, cierres o recuperaciones en el inicio del entrenador (siguen en «Mi horario»; PQ-C3).
- Reordenar las secciones del panel del alumno (cambiaría el orden de sus controles).
- `PaginaCambiosDeNivel`, `DialogoRechazarCambioDeNivel`, `PaginaPagosEntrenadores` y sus diálogos, y `TicketImpreso`
  (021e); páginas públicas, ingreso y plataforma (021d).
- La prueba general que impide la paleta por defecto y el retiro del puente (021e).
- La insignia «Autorizada fuera de horario» en la ficha de recepción y en la del entrenador (ya está con tokens, 020) y
  cualquier cambio a los textos o pasos de la autorización.

## Impacto en especificaciones anteriores

- **021a, criterios 22 y 25, DR-14:** el menú del alumno pasa de una opción a tres; la barra inferior del celular queda
  con cuatro accesos, como prevé DR-14. Con PQ-C4, «Menú» pasa a la izquierda en la barra del celular de Admin y
  Secretaria (criterio 108).
- **021a, criterio 28 y DR-13:** el inicio del alumno y el del entrenador se llenan (previsto en el inventario de
  `spec.md`).
- **021b, criterio 57:** «El Entrenador y el Alumno no piden nada nuevo» deja de valer en la 021c: piden `GET
  /api/mi-horario` y `GET /api/mi-carnet` (criterios 93 y 96); se ajustan las pruebas del criterio 116.
- **021a, criterio 47, y 021b, criterio 83:** cinco pruebas no protegidas más se ajustan (criterio 116).
- **008, criterio 20; 009a, criterio 19; 011, criterios 18 y 19; 012, criterios 23 y 24; 013, criterios 7, 27 y 28;
  014a, criterio 29; 017b, criterios 37 y 39; 018a y 018b; 019, criterio 24:** mismas pantallas, textos, roles y
  datos; solo cambia la apariencia. El panel del alumno sigue en solo lectura.
- **020, criterios 29 a 34 y 37:** la 020 dejó a la 021c como dueña del aspecto de `/panel/asistencia`. Mismos textos,
  roles, pasos y respuestas; cambian el aspecto del botón, del diálogo y de la marca (criterio 120), y el calendario
  dibuja la autorizada (criterio 90).
- **Guías:** la guía local y el `README.md` corrigen cómo se llega a las pantallas del alumno y del entrenador
  (criterio 119).

## Riesgos aceptados

- **Pruebas que fijan textos o estructura.** Se mitiga con la regla de no envolver `li` ni mover nodos de texto, con los
  nombres elegidos para no chocar con las expresiones de las pruebas (`/Mi carnet/`, `/Asistencia/`, `/Mi horario/`,
  `/^Mis pagos/`) y con la parada del criterio 116.
- **Calendario decorativo.** Con `aria-hidden`, quien usa lector de pantalla no lo recorre; la misma información está en
  la lista del mes y en los totales, justo debajo (DT-37).
- **Una consulta más en cada inicio.** Son las mismas que hace «Mi carnet» y «Mi horario» al abrirse, con la misma clave:
  al pasar del inicio a la pantalla no se pide más de lo que ya se pide hoy.
- **Accesos con ancla en el menú.** «Mi asistencia» y «Mi nivel» no se marcan como página actual (siempre lo es
  «Inicio» en `/panel`); es lo que pide criterio 22 y lo que muestra la referencia.
- **Barrido sin prueba con cámara real.** La integración continua no tiene cámara: la capa se prueba en Vitest con la
  biblioteca simulada y se revisa a mano en el celular de Bryan o con las capturas.
- **Orden visual de la evaluación en el celular.** «Guardar» se ve arriba de «Volver a la ficha» aunque en el DOM va
  después, como hoy (`flex-col-reverse`); la 021c no lo cambia.

## Decisiones

- Técnicas, para el orquestador: DT-35 a DT-55 en [`plan-021c.md`](plan-021c.md).
- DR-16 se mantiene: la referencia de asistencia se aplica a la pantalla de recepción; el entrenador no escanea.

## Preguntas abiertas

- **PQ-C1. ¿El carnet con el QR en el inicio del alumno?** La referencia lo pone arriba de todo. Propuesta: sí, una
  tarjeta con el QR a 144 px, el plan, el horario y la vigencia, y el enlace «Ver el carnet en grande» a «Mi carnet»
  (donde el QR mide 224 px o más y está «Descargar PDF»). Cuesta una consulta más al entrar (`GET /api/mi-carnet`, la
  misma de «Mi carnet»). Alternativa: solo el enlace, sin QR ni consulta. Provisional: la propuesta (criterio 88).
- **PQ-C2. ¿Cómo se muestra el nivel?** La referencia dibuja «Nivel 1 · Flotación 70 %», pero el sistema solo tiene tres
  niveles (Básico, Intermedio, Avanzado), sin subniveles ni porcentaje de avance. Propuesta: una barra con el nivel
  general entre los tres («Intermedio · 2 de 3»), solo en el panel del alumno. Alternativa: sin barra, solo «Nivel:
  Intermedio» como hoy. Provisional: la propuesta (criterio 91).
- **PQ-C3. ¿Qué muestra el inicio del entrenador?** No hay referencia para él. Propuesta: solo «Tus clases de hoy», con la
  hora, el nivel y cuántos alumnos tiene cada clase, y un enlace al horario completo; sin nombres ni avisos médicos.
  Alternativa: sumar sus próximas clases particulares (otra consulta). Provisional: la propuesta (criterio 95).
- **PQ-C4. ¿«Menú» a la izquierda en la barra del celular de la secretaria y el administrador?** Hoy está a la derecha y,
  con el teclado o un lector de pantalla, se llega a él antes que a «Inicio» (deuda M3). Propuesta: pasarlo a la
  izquierda, para que lo que se ve y lo que se recorre vayan en el mismo orden; el resto de la barra no cambia.
  Alternativa: dejarlo a la derecha y aceptar la diferencia. Provisional: la propuesta (criterio 108).
- **PQ-C5. ¿Un PR o dos?** Con las piezas de la 020, la 021c toca unos 41 archivos de código (5 nuevos), parecido a una
  mitad de la 021b, y casi todos son cambios de clases. Propuesta: un solo PR. Alternativa: 021c-1 (inicio del alumno,
  «Mi carnet», menú y asistencia con la autorización) y 021c-2 (entrenador), cada una con sus capturas, su revisión y su
  cierre (`tasks-021c.md` dice cómo partirla).
