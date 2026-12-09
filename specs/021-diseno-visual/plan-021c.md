# 021c · Plan técnico

Criterios en [`spec-021c.md`](spec-021c.md) (87 a 120; el 120 va con el bloque D). Sigue «Cómo se migra una pantalla» de [`plan.md`](plan.md), las
decisiones DT-1 a DT-34 de la 021a y la 021b y `docs/arquitectura.md`. Solo frontend y E2E: no se toca `backend/`,
`packages/contratos/` ni la base.

## Módulos afectados

**Inicio del alumno, «Mi carnet» y menú.**

- `frontend/src/modulos/panel/`: `PaginaPanel.tsx` (dibuja el inicio del entrenador; sigue importando `MATRIZ_PERMISOS`
  de `@aquagestion/contratos`, que pide la prueba protegida `scripts/test/vite-no-sirve-enlaces-ronda2-005b.test.mjs`),
  `opciones.ts` (dos accesos con `ancla`), `MenuPrincipal.tsx` (los accesos con ancla como `Link`); ajuste de
  `MarcoPanel.test.tsx` e `InicioDeRecepcion.test.tsx` (criterio 116).
- `frontend/src/componentes/iconos.tsx`: suma `CalendarCheck` y `Medal` (los dos accesos), `Check` y `Clock` (el
  calendario); el aspa ya está (`X`).
- `frontend/src/estilos.css`: solo el orden de «Menú» en la barra del celular (M3, DT-50).
- `frontend/src/modulos/panel-alumno/`: `PanelDelAlumno.tsx`, `MiAsistencia.tsx`, `MisCierres.tsx`,
  `MisRecuperables.tsx`, `MisRecuperaciones.tsx`; nuevos `TarjetaDelCarnet.tsx`, `CalendarioDelMes.tsx`, `calendario.ts`
  (función pura) y `foco.ts` (hook del foco en la sección); pruebas nuevas `InicioDelAlumno.test.tsx`,
  `AccesosDelAlumno.test.tsx` y `calendario.test.ts`; ajuste de `PanelDelAlumno.test.tsx` (criterio 116).
- `frontend/src/modulos/asistencia/ListaDeAsistencia.tsx`: solo la propiedad opcional `calendario` (DT-37); la insignia
  «Autorizada fuera de horario» de la 020 no cambia.
- `frontend/src/modulos/evaluaciones/`: `MiProgreso.tsx` y `SeccionProgreso.tsx` (propiedad opcional `barraDeNivel`,
  DT-47); nueva función pura `posicionDelNivel` en `evaluaciones/etiquetas.ts`, con su prueba `etiquetas.test.ts`.
- `frontend/src/modulos/multimedia/MisFotos.tsx`.
- `frontend/src/modulos/carnet/PaginaMiCarnet.tsx`.

**Entrenador.**

- `frontend/src/modulos/panel-entrenador/`: nuevo `InicioDelEntrenador.tsx` con `InicioDelEntrenador.test.tsx`;
  `PaginaMiHorario`, `ClasesDelDia`, `ClaseDesplegable`, `ListaDeLaClase`, `SemanaDelEntrenador`,
  `MisCierresDelEntrenador`, `MisRecuperacionesEnMisClases`, `MisClasesParticulares`, `PaginaFichaDelEntrenador`,
  `AsistenciaDelAlumno`.
- `frontend/src/modulos/evaluaciones/`: `ProgresoDelEntrenador.tsx`, `DialogoRecomendarNivel.tsx`, `PaginaEvaluacion.tsx`
  (no `PaginaCambiosDeNivel` ni `DialogoRechazarCambioDeNivel`: DT-49).
- `frontend/src/modulos/pagos-entrenadores/PaginaMisPagos.tsx` (no `PaginaPagosEntrenadores` ni sus diálogos).

**Asistencia (Admin y Secretaria).**

- `frontend/src/modulos/asistencia/`: `PaginaAsistencia.tsx`, `LectorCamara.tsx`, `ResultadoAsistencia.tsx`; prueba nueva
  `ResultadoAsistencia.test.tsx` (o un bloque nuevo, sin tocar lo existente, en un archivo aparte de `Asistencia.test.tsx`).
  `CampoLectora.tsx`, `api.ts`, `hooks.ts` y `mensajes.ts` no cambian (criterio 107).
- `frontend/src/modulos/asistencia/fuera-de-horario/` (020): `AutorizacionFueraDeHorario.tsx`, `DialogoAutorizar.tsx` y
  `MarcaFueraDeHorario.tsx`, solo clases y envoltorios (criterio 120). `api.ts`, `hooks.ts`, `mensajes.ts` y
  `FueraDeHorario.test.tsx` no cambian.

**Pruebas E2E y documentación.**

- `e2e/pruebas/diseno.spec.ts` (bloque nuevo de la 021c y el ajuste de las líneas 715 a 725), `e2e/capturas/pantallas.ts`
  y, si hace falta, `e2e/capturas/sembrar.ts` (una clase del entrenador en el día de hoy de Lima, un alumno sin
  mensualidad y uno con su clase en otro día de la semana para los resultados rojo y amarillo (`FUERA_DE_HORARIO`, que
  trae «Autorizar»), un pago anulado del entrenador, una foto, una evaluación y una autorizada del alumno en el mes
  anterior, sembrada por SQL como en `asistencia-otro-horario.spec.ts`).
- Documentación (documentador): `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md` (criterio 119).

Son unos 41 archivos de código (5 nuevos), más 6 archivos de pruebas nuevos y 4 ajustados (5 ajustes).

## Diseño

### Orden de migración

Cada bloque sigue los pasos de «Cómo se migra una pantalla» y, al terminar, ejecuta las pruebas de su módulo antes de
pasar al siguiente.

| # | Bloque | Por qué en este orden | Pruebas que se ejecutan al terminar |
| --- | --- | --- | --- |
| 1 | `calendario.ts` y `posicionDelNivel` | Puras; las usan los bloques 2 y 3 | `calendario.test.ts`, la prueba del nivel |
| 2 | Inicio del alumno: `PanelDelAlumno`, tarjeta del carnet, anillo, secciones, `MisFotos` | Lo que más ve el alumno | `panel-alumno/*.test.tsx`, `carnet/*.test.tsx`, `multimedia/*.test.tsx`, `cierres/*.test.tsx`, `recuperables/*.test.tsx`; E2E `panel-alumno`, `cierres`, `recuperaciones*`, `clases-recuperables` |
| 3 | «Mi asistencia» con calendario (y la marca de la autorizada) y «Mi progreso» con barra | Usa el bloque 1 y las propiedades nuevas de componentes compartidos | `panel-alumno`, `alumnos/AsistenciaDelMes*.test.tsx`, `evaluaciones/*.test.tsx`, `panel-entrenador/*.test.tsx`, `fuera-de-horario/FueraDeHorario.test.tsx` (comparten `ListaDeAsistencia` y `SeccionProgreso`); E2E `asistencia-otro-horario` |
| 4 | Accesos «Mi asistencia» y «Mi nivel», foco en la sección y M3 | Dependen de los contenedores del bloque 3 | `panel/*.test.tsx`, `Asistencia.test.tsx`, `AccesosDelAlumno.test.tsx`; E2E `diseno` (bloque de la 021a) |
| 5 | «Mi carnet» | Pequeño; cierra lo del alumno | `carnet/*.test.tsx`, `panel-alumno` |
| 6 | Asistencia: página, cámara con barrido, resultado, «Autorizar», su diálogo y la marca (020) | Independiente del resto | `asistencia/**/*.test.tsx` (con `FueraDeHorario.test.tsx`); E2E `asistencia*` (con `asistencia-otro-horario`), `recuperaciones*`, `clases-recuperables` |
| 7 | Inicio del entrenador | Usa `useMiHorario` | `InicioDelEntrenador.test.tsx`, `panel/*.test.tsx`, `PanelDelEntrenador.test.tsx` |
| 8 | «Mi horario» y sus secciones | — | `panel-entrenador/*.test.tsx`, `cierres/*.test.tsx`, `clases-particulares/*.test.tsx`; E2E `panel-entrenador`, `cierres`, `recuperaciones-agendadas` |
| 9 | Ficha del entrenador, evaluación, recomendar nivel | — | `panel-entrenador`, `evaluaciones`, `multimedia`; E2E `evaluaciones`, `multimedia` |
| 10 | «Mis pagos» | — | `PagosEntrenadores.test.tsx`; E2E `pagos-entrenadores` (protegida) |
| 11 | Capturas, `diseno.spec.ts` de la 021c, revisión y cierre | — | Suite completa una vez (tester) |

Si Bryan elige dos PR (PQ-C5), la 021c-1 son los bloques 1 a 6 y la 021c-2 los bloques 7 a 10; el bloque 11 se hace en
cada una con sus pantallas.

### Inicio del alumno (criterios 87 a 93)

- `PanelDelAlumno` conserva su árbol: la alerta de error de actualización, «Mis datos», «Mi mensualidad», `MisCierres`,
  `MisRecuperables`, `MisRecuperaciones`, `MiProgreso`, `MisFotos`, `MiAsistencia` y la frase de solo lectura. Suma
  `TarjetaDelCarnet` como primer hijo después de la alerta. Las secciones pasan a `ESTILO_SECCION` (o `seccion`) con
  `titulo-seccion` y entran con `entrar` y `retrasoEscalonado(i)` hasta el sexto hermano.
- **Tarjeta del carnet (DT-40).** Componente propio, no `VistaCarnet`: usa `useMiCarnet()` y `QrDelCarnet` con
  `className="w-36"`, el nombre del plan, el horario con `resumenDeHorario` y la vigencia con el mismo texto de
  `VistaCarnet` (sin nivel, nombre, DNI, foto ni academia). Banda superior `bg-aqua-profundo text-sobre-aqua` con el `h2` «Carnet
  digital»; cuerpo `superficie`. El enlace «Ver el carnet en grande» con `ESTILO_ENLACE` de botón secundario.
  `useAlPerderSesion(consulta.error)` para el 401. Estados según el criterio 88, sin `Alerta` ni `role="status"`.
- **Anillo.** Dentro de `MiMensualidad`, envolviendo el detalle de hoy en una grilla `sm:grid-cols-[auto_1fr]` sin mover
  nodos de texto ni cambiar el padre de la insignia ni de «Estado de la mensualidad» (lo leen pruebas con
  `parentElement`). `Anillo` con `valor`, `total`, `nombre={`Usó ${u} de ${t} clases`}` y `texto={`${u}/${t}`}`.
- **Peticiones.** `useMiCarnet` es el mismo hook de «Mi carnet» (misma clave): al pasar a esa pantalla se reutiliza la
  caché y vuelve a pedir como hoy. Ninguna consulta nueva tiene `refetchInterval`.

### Calendario del mes (criterio 90; DT-37 a DT-39)

- `calendario.ts` exporta `semanasDelMes(mes: string): (number | null)[][]`: valida `AAAA-MM`, calcula el día de la
  semana del día 1 con `Date.UTC` y `getUTCDay()` (lunes 0 … domingo 6), y devuelve semanas de 7 celdas con los huecos
  en `null`. No usa `new Date()` sin argumentos ni la zona del equipo. Ejemplos de la prueba unitaria: 2026-06 empieza en
  lunes (sin huecos); 2026-11 empieza en domingo (seis huecos, seis semanas); 2028-02 tiene 29 días; 2026-08 (31 días,
  empieza en sábado) ocupa seis semanas. Un texto que no es `AAAA-MM` lanza `RangeError`.
- `CalendarioDelMes` recibe `mes` y `registros` (los de `GET /api/mi-panel/asistencias`), agrupa por `fecha` en el orden
  de la lista y dibuja un `div aria-hidden="true"` con la fila de iniciales (L, M, M, J, V, S, D), la grilla y la leyenda.
  Cada registro da un ícono: `PUNTUAL` → `Check` en `exito`, `TARDE` → `Clock` en `atencion`, `FALTA` → `X` en `error`
  (DT-38); el fondo suave de la celda es el del primer registro del día. Los números del día con `tabular-nums`.
- **La autorizada (020, DT-51).** Un registro `ASISTENCIA` con `fueraDeHorario: true` da el ícono de su llegada (check o
  reloj) y, además, un punto ámbar (`atencion`) de 8 px en la esquina superior derecha de la celda. La leyenda suma
  «Autorizada fuera de horario» con ese punto solo si algún registro del mes lo tiene. Es el mismo texto de la insignia de
  la lista: dentro de «Mi asistencia» solo lo buscan acotado a la fila del día (`asistencia-otro-horario.spec.ts`, líneas
  139 a 145) y en la ficha de recepción, que no lleva calendario, se cuenta en la región (línea 130).
- `ListaDeAsistencia` suma `calendario?: ReactNode`, que dibuja entre el `dl` de los totales y la lista (o la frase de
  mes sin registros). Solo `MiAsistencia` lo pasa; la ficha de recepción y la del entrenador no cambian.
- **Por qué decorativo y después de los totales.** La información ya está en la lista y en los totales, que son la
  versión para lectores; una grilla accesible repetiría cada día. Testing Library y Playwright encuentran texto aunque
  esté en `aria-hidden`: la leyenda («Puntual», «Tarde», «Falta») va después del `dl` para que la primera coincidencia de
  «Puntual» en la región siga siendo la del total (`panel-alumno.spec.ts`, línea 47). Ninguna prueba de Vitest busca esas
  palabras ni «Autorizada fuera de horario» sin acotar dentro del panel del alumno (revisado al especificar, también con
  el código de la 020: `FueraDeHorario.test.tsx` la busca sin acotar solo en `/panel/asistencia` y en una
  `ListaDeAsistencia` sin calendario).

### Barra de nivel (criterio 91; DT-47)

`posicionDelNivel(nivel)` devuelve 1, 2 o 3 según el índice en `NIVELES`. `SeccionProgreso` suma `barraDeNivel?: boolean`;
con `true` dibuja, debajo del `p` «Nivel: …», una `BarraDeProgreso` con `etiqueta="Nivel general"`, `texto={`${NOMBRE_NIVEL[nivel]}
· ${n} de 3`}` y `porcentaje={Math.round((n * 100) / 3)}` (33, 67, 100). Solo `MiProgreso` la pasa.

### Accesos con ancla y foco (criterio 94; DT-35 y DT-36)

- `Opcion` suma `ancla?: boolean`. Las dos opciones nuevas van después de «Mi carnet», con `principalEnCelular: true`,
  `etiquetaCorta` «Asistencia» y «Nivel», íconos `CalendarCheck` y `Medal`, y `ruta: () => '/panel#mi-asistencia'` y
  `'/panel#mi-nivel'`. `opcionesDelRol` las filtra con el permiso y el alcance como a las demás.
- `MenuPrincipal` dibuja una opción con `ancla` como `Link` (no `NavLink`): `NavLink` compara solo la ruta y marcaría
  activo el acceso en todo `/panel` (criterio 22). Mismas clases, `data-secundaria` y descripción emergente.
- `PanelDelAlumno` envuelve `MiAsistencia` en `<div id="mi-asistencia" tabIndex={-1} className="outline-none">` y
  `MiProgreso` en `<div id="mi-nivel" tabIndex={-1} …>`. Son `div` entre secciones, no dentro de listas.
- `useFocoEnLaSeccion(listo)` (`panel-alumno/foco.ts`): con `useLocation()`, en un efecto que depende de `location.key`
  y de `listo` (el panel cargado), si `location.hash` es `#mi-asistencia` o `#mi-nivel` y el elemento existe, le da
  `focus({ preventScroll: true })` y desplaza la ventana a mano para dejar el borde superior de la sección justo bajo el
  `scroll-padding` superior (DT-54: el navegador alinearía por abajo una sección más alta que lo visible). Cada toque crea una
  ubicación con otra `key` (React Router reemplaza la entrada cuando el destino es el mismo), así que el foco se repite.
  Sin `scrollIntoView` (jsdom no lo tiene). Con el panel en error, `listo` es falso y no pasa nada.

### «Menú» a la izquierda en el celular (criterio 108; DT-50)

En `estilos.css`, fuera de las consultas de tablet y PC (que ya fijan `order: 0` y `grid-column: auto`): las secundarias
pasan a `order: 0`, el botón «Menú» a `order: 1` con `grid-column: 1 / span var(--tramo, 15)`, y con
`.menu[data-largo='true']` «Inicio» deja de forzar la columna 1 (`grid-column: auto / span var(--tramo, 15)`). Con la hoja
cerrada, las secundarias están ocultas y la barra queda «Menú, Inicio, …»; con la hoja abierta, las secundarias siguen
arriba en su orden y la fila de la barra empieza con «Menú». El menú corto (sin botón) no cambia: «Inicio» sigue primero.
El DOM no cambia. Se verifica con la E2E del criterio 117 (a 360 px, `x` de «Menú» menor que la de «Inicio») y con la
prueba de la 021a de la barra del Admin a 360 px, que no debe cambiar.

### Inicio del entrenador (criterios 95 y 96; DT-41 y DT-42)

- `PaginaPanel` dibuja `InicioDelEntrenador` si `MATRIZ_PERMISOS.VER_FICHA_ALUMNO[rol] === 'SUS_ALUMNOS'`.
- `InicioDelEntrenador` usa `useMiHorario()` y `useRecienPedida(consulta)`; `useAlPerderSesion(consulta.error)`.
  Filtra `clases` por `diaSemana === diaSemanaHoy`, en el orden de la respuesta. La fecha: `formatearFechaLarga(hoy)` con
  la primera letra en mayúscula. Lista `ul > li` (tarjetas sin envoltorio), cada `li` con la hora («{inicio} a {fin}»,
  `tabular-nums`), `NOMBRE_NIVEL[nivel]` como `Insignia` `aqua` y `textoDeAlumnos(inscritos)`. Textos vacíos de
  `etiquetas.ts`. Enlace «Ver el horario completo» con `ESTILO_ENLACE` de botón secundario.
- Carga: `Esqueleto` y un `span` `sr-only` con «Cargando tus clases de hoy…», sin rol. Error: `p` sin rol «No se pudo
  cargar.» y el mismo enlace al horario.
- `MarcoPanel.test.tsx` (criterio 21) pasa a abrir `/cambiar-clave` también para el Entrenador, como DT-22 para Admin y
  Secretaria: esa prueba sigue probando solo al marco, y `InicioDelEntrenador.test.tsx` fija lo que pide `/panel`.

### Asistencia (criterios 102 a 107 y 120; DT-43 a DT-45, DT-48)

- `PaginaAsistencia`: solo clases y componentes de la guía (`ESTILO_SEGMENTADO`, `estiloSegmento`, `ESTILO_ENLACE`,
  `Cargando`, tokens). Ningún cambio en estado, efectos, manejadores ni el orden del DOM.
- **Barrido (DT-43).** `LectorCamara` envuelve el elemento que usa `html5-qrcode` en un `div relative` con fondo `lector`,
  radio de sección y sombra. La capa es un hermano posterior, `absolute inset-0 pointer-events-none`, `aria-hidden`, con
  el recuadro aqua y un `span` con `animate-barrido`, y solo se dibuja con la cámara encendida (el mismo estado que hoy
  decide mostrar el visor). La biblioteca vacía y rellena su elemento: si la capa estuviera dentro, la borraría. Con
  movimiento reducido, la regla global de `estilos.css` detiene la animación y la línea queda quieta en el centro.
- **Ícono del resultado (DT-44 y DT-45).** En `ResultadoAsistencia`, al lado del `h2` y fuera de él, `IconoResultado` con
  `tipo` `exito` para `verde` y `error` para `rojo` y `amarillo`. Su `key` sale de un `WeakMap` del objeto de resultado a
  un número que crece: cada respuesta nueva (un objeto nuevo) da otra `key` y el ícono se vuelve a montar, con su
  animación, sin desmontar el `article` (el efecto de `scrollIntoView` y las pruebas que guardan el elemento siguen
  iguales). Las fallas (`Alerta` con «Reintentar») no pasan por `ResultadoAsistencia` y no llevan ícono.
- `MARCO` de `ResultadoAsistencia` pasa a tokens: verde con `bg-exito-fondo`, borde `exito` y banda `bg-exito
  text-sobre-aqua`; rojo con `error-fondo`, `error` y la banda en `error`; amarillo con `atencion-fondo`, `atencion` y la
  banda en `atencion`; el texto del cuerpo en `noche`. Cada par se comprueba con `axe` (contraste AA).
  «Puntual», «Tarde» y «Recuperación» como `Insignia` (`verde`, `ambar`, `azul`) con el mismo texto.
- **Una columna (DT-48).** El contenedor de la página sigue en una columna en los tres anchos, con el visor en `max-w-sm
  mx-auto`; el resultado ocupa el ancho de la columna (56 rem como máximo).
- **«Registrando asistencia…»** pasa de `bg-sky-50 … ring-sky-100` a los tokens de información (`informacion-fondo`,
  texto `noche`), el mismo `p` con `role="status"`.

### Autorizar fuera de horario (criterio 120; DT-52)

- `AutorizacionFueraDeHorario`: el `div` del botón toma `[&>button]:w-full sm:[&>button]:w-auto` (o la clase en el
  botón); la condición, el estado `abiertaPara` y las propiedades no cambian. Como el botón está en la zona del
  resultado, el `scrollIntoView` de `PaginaAsistencia` lo lleva a la vista con la tarjeta.
- `DialogoAutorizar`: ya usa `Modal`, `Cargando`, `Alerta`, `Aviso`, `CampoAreaTexto`, `Insignia` y tokens; se cambian solo
  las clases de cada `label` de clase: `rounded-control border border-separador bg-superficie` y, con el radio marcado,
  `has-[:checked]:border-2 has-[:checked]:border-aqua-profundo has-[:checked]:bg-destacada`; sin cupo, `bg-hundido
  text-texto-desactivado`. Las clases del radio ya dan el anillo de 3 px con 2 px de separación (`outline-3`,
  `outline-offset-2`); se conservan. El orden de los botones (`flex-col-reverse` en el celular) no cambia.
- `MarcaFueraDeHorario`: sin cambios de estructura; el texto hereda el color del cuerpo de la tarjeta verde (`noche`).
- La `key` del `IconoResultado` (DT-44) cubre la tarjeta que llega desde el diálogo: `alRegistrar` arma un objeto nuevo
  (`{ ...salida, horaLocal }`), así que el check se repite sin tocar `PaginaAsistencia`.

### Mi horario, ficha, evaluación y mis pagos (criterios 97 a 101)

- Pestañas de «Mi horario»: el `div role="tablist"` toma `ESTILO_SEGMENTADO` y cada `button role="tab"` usa
  `estiloSegmento(aria-selected)`; nada cambia en sus atributos ni en el manejo del teclado de hoy.
- `ClaseDesplegable`: botón con el anillo de la 021a; el triángulo en `text-aqua-profundo`, rotando con `transition` (sin
  animación nueva). `ListaDeLaClase`: enlaces con `min-h-11` y anillo; «Aviso médico» como `Insignia` `ambar`.
- `incomplete` de `axe` en «Mi horario»: se revisan en la E2E del criterio 114 con la barra inferior oculta o con el
  elemento llevado a la vista antes de medir; lo que quede se corrige con tokens de contraste o se anota con su motivo.
- `PaginaEvaluacion`: `BarraDeAcciones` envuelve el `div` de «Volver a la ficha» y «Guardar» donde está hoy en el DOM
  (DT-27 de la 021b), sin `order` nuevo: ya está al final del formulario.
- `PaginaMisPagos`: cada `article` como `tarjeta` con grilla `sm:grid-cols-[1fr_auto]`; el `p` del monto conserva
  `line-through` cuando está anulado (DT-46).

### Verificación E2E (criterios 112 a 115 y 117)

- `diseno.spec.ts` suma `test.describe('021c …')` con su `beforeAll`, que reutiliza `e2e/capturas/sembrar.ts` y
  `e2e/utilidades/` para una academia con: un alumno con mensualidad actual, registros puntual, tarde y falta en el mes,
  una evaluación y una foto; un entrenador con una clase en el día de hoy de Lima (calculado con `@date-fns/tz`) con ese
  alumno, una clase particular y un pago cancelado y otro anulado; una autorizada del alumno el día 14 del mes anterior
  (por SQL, como la E2E de la 020, para no depender del día en que corre; la prueba elige ese mes en «Mi asistencia»); y, para la asistencia, un
  alumno sin mensualidad (resultado rojo) y uno con su clase en otro día de la semana (resultado amarillo de
  `FUERA_DE_HORARIO`, con «Autorizar»), registrados con «Buscar alumno».
- Por pantalla, rol y ancho (360, 768, 1280): `AxeBuilder` sobre `main` (y sobre `[role="dialog"]` con el diálogo
  abierto), `controlesPequenos`, `elementoConFoco`, `sinDesborde` y `animacionesEnCurso` con `reducedMotion: 'reduce'`,
  también con el resultado rojo a la vista.
- El diálogo de autorizar se abre desde la tarjeta amarilla y se cierra sin enviar. Su contenido depende de la hora a la
  que corre (la API de las E2E no fija el reloj): la prueba acepta la lista de clases en curso o «No hay clases en curso
  en este momento.» y mide lo que haya. El envío y sus respuestas no van en E2E (DT-9 de la 020).
- A 360 px: el Alumno ve cuatro accesos en la barra; tocar «Asistencia» deja el foco en `#mi-asistencia` y su caja
  `getBoundingClientRect().top` dentro de la ventana y su borde superior por encima de la barra inferior. Con el Admin,
  la `x` de «Menú» es menor que la de «Inicio» (PQ-C4).
- La cámara no se prueba en E2E (no hay cámara en la integración continua); el barrido se prueba en Vitest con
  `html5-qrcode` simulado, como hoy.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-35.** «Mi asistencia» y «Mi nivel» son accesos del menú a partes del inicio (`/panel#mi-asistencia`, `/panel#mi-nivel`), con `ancla: true` en `OPCIONES` y dibujados como `Link` | Páginas nuevas `/panel/mi-asistencia` y `/panel/mi-nivel`; `NavLink` | DR-14 pide los accesos y DR-17 solo rutas existentes; páginas nuevas duplicarían secciones y sus consultas. `NavLink` marcaría activo el acceso en cualquier `/panel` y rompería el criterio 22 |
| **DT-36.** El foco pasa al contenedor de la sección (`div` con `id` y `tabIndex={-1}`) en un efecto que depende de `location.key` y del panel cargado | Dejar que el navegador vaya al ancla; `scrollIntoView` | En una SPA el navegador no salta al ancla después de dibujar; sin mover el foco, el teclado y el lector se quedan en el menú. jsdom no tiene `scrollIntoView` |
| **DT-37.** El calendario es decorativo (`aria-hidden`) y va entre los totales y la lista, con una propiedad opcional de `ListaDeAsistencia` | Una grilla accesible (`role="grid"` o tabla); ponerlo antes de los totales | La lista y los totales ya dicen lo mismo; una grilla accesible repetiría cada día con nombres nuevos. Antes de los totales, la leyenda «Puntual» sería la primera coincidencia de `panel-alumno.spec.ts`, línea 47 |
| **DT-38.** Puntual con éxito y check, Tarde con atención y reloj, Falta con error y aspa; en el resultado de la asistencia, «Puntual» insignia `verde` y «Tarde» `ambar` | Un solo color por día; «Tarde» en verde | Son los colores que ya usa `ListaDeAsistencia` (verde, ámbar, rojo); el ícono lleva el significado además del color (HU-14) |
| **DT-39.** `semanasDelMes` calcula con `Date.UTC` sobre el texto `AAAA-MM` | `new Date(año, mes)` en hora local; `date-fns` con zona | Una fecha local depende de la zona del equipo; el día de la semana de un día civil no depende de la zona, y `Date.UTC` lo da sin librerías |
| **DT-40.** La tarjeta del carnet es un componente propio con `QrDelCarnet` | Reusar `VistaCarnet` con una variante compacta | `VistaCarnet` muestra el nombre, el DNI, la foto y la academia, que el inicio ya tiene en el `h1` y en «Mis datos» (criterio 88); una variante cambiaría un componente compartido que usan recepción y «Mi carnet» |
| **DT-41.** En el inicio del entrenador, carga sin `role="status"` y error sin `role="alert"`, con `useRecienPedida` | `Cargando` con `status` y `Alerta` con «Reintentar» | `MarcoPanel.test.tsx` exige `/panel` sin `status` ni `alert` para el Entrenador con la API en 404; es la misma regla que DT-21 en el inicio de recepción |
| **DT-42.** La prueba «sin peticiones nuevas» del marco abre `/cambiar-clave` también para el Entrenador | Sumar `GET /api/mi-horario` a lo esperado del marco | Como DT-22: la prueba del marco prueba solo al marco, y la del inicio, solo al inicio |
| **DT-43.** La capa del barrido es hermana del elemento de `html5-qrcode`, encima con `absolute`, y solo con la cámara encendida | Dibujarla dentro del elemento de la biblioteca; dibujarla siempre | La biblioteca reemplaza el contenido de su elemento; dibujada siempre, se vería un lector activo con la cámara apagada |
| **DT-44.** La `key` del `IconoResultado` sale de un `WeakMap` del objeto de resultado | Un contador en `PaginaAsistencia`; `key` en el `article` | El contador toca la lógica de marcado (criterio 107); una `key` en el `article` lo desmonta en cada resultado y cambia lo que ven `scrollIntoView` y las pruebas que guardan el elemento |
| **DT-45.** Check en verde (también con «Tarde», porque quedó registrada); aspa y sacudida en rojo y en amarillo; sin ícono en las fallas | Ícono de atención propio para el amarillo; ícono en las fallas | `IconoResultado` solo tiene `exito` y `error` (021a); HU-14 distingue registrado o no. Una falla de red o un QR ajeno no es un resultado y ya tiene su `Alerta` |
| **DT-46.** «Mis pagos» sin `MontoAnimado` | Montos animados como en la caja | `PagosEntrenadores.test.tsx` (líneas 707 y 709) busca el monto y su `line-through` en el mismo elemento; una lista de pagos cerrados no necesita animar cifras |
| **DT-47.** `SeccionProgreso` suma `barraDeNivel?: boolean`, que solo pasa `MiProgreso` | Barra en las tres fichas; un componente aparte en el panel | Las fichas de recepción y del entrenador ya tienen sus acciones y pruebas; un componente aparte quedaría fuera de la región «Mi progreso» |
| **DT-48.** La asistencia queda en una columna en los tres anchos | Dos columnas en PC (cámara a la izquierda y resultado a la derecha) | Conserva el orden del DOM y el `scrollIntoView` del resultado; en la tablet de recepción el resultado se lee mejor ancho |
| **DT-49.** `PaginaCambiosDeNivel` y `DialogoRechazarCambioDeNivel` quedan para la 021e | Migrarlos ahora porque están en `evaluaciones/` | Son pantallas del Admin y la Secretaria, fuera del celular del alumno y del entrenador; la tabla de `spec.md` las pone en la 021e |
| **DT-50.** «Menú» a la izquierda en la barra del celular solo con CSS (`order` y `grid-column`), también con la hoja abierta | Mover el botón en el DOM después de «Inicio»; dejarlo a la derecha | Moverlo en el DOM cambia el orden del teclado (criterio 19); con la hoja abierta a la derecha y cerrada a la izquierda el botón saltaría al tocarlo |
| **DT-51.** En el calendario, la autorizada lleva el ícono de su llegada y un punto ámbar en la esquina, con su línea en la leyenda solo si el mes tiene alguna | Un ícono propio en vez del de la llegada; no distinguirla | Lo que el alumno quiere saber es si asistió y si llegó a tiempo, y eso no cambia; la marca dice además que fue en otra clase, como la insignia ámbar de la lista. Una línea de leyenda fija confundiría a quien nunca tuvo una |
| **DT-52.** Las clases del diálogo de autorizar son tarjetas seleccionables hechas con el `label` y el `input type="radio"` nativo de hoy, con la elegida marcada con `has-[:checked]` | Un control segmentado o un `role="radio"` propio | El radio nativo conserva los nombres y roles que fija `FueraDeHorario.test.tsx` y el manejo de las flechas del navegador; solo cambian las clases |
| **DT-53.** En «Mi horario», vista «Semana», `SemanaDelEntrenador` lleva un `h2` de la semana antes de los `h3` de cada día (bloque E2E de la 021c: `heading-order`, criterio 114) | Bajar los días a `p` o subirlos a `h2` | `axe` pide que un `h3` no siga a un `h1` sin `h2` en medio; cambiar el nivel de los días rompe la estructura que fija el criterio 98 (y las pruebas que buscan esos `h3`), mientras que sumar un `h2` arriba no toca nada de lo que ya existe |
| **DT-54.** Accesos «Asistencia» y «Nivel» del alumno: `useFocoEnLaSeccion` enfoca la sección con `focus({ preventScroll: true })` y desplaza la ventana a mano (`window.scrollTo`) para dejar el borde superior de la sección justo bajo el `scroll-padding` superior; sin `scrollIntoView` (jsdom no lo tiene) (bloque E2E de la 021c, criterio 94) | Dejar el desplazamiento del navegador al enfocar | La sección suele ser más alta que lo visible y el navegador, al enfocarla, la alinea por abajo: el comienzo de la sección (su `h2`) queda fuera de la vista o bajo la barra, que es justo lo que el acceso debía mostrar |
| **DT-55.** En el panel, un manejador de `focusin` en el layout desplaza la ventana para mostrar entero el control enfocado con teclado cuando queda en parte fuera de lo visible (por ejemplo «Observaciones» de la evaluación a 768 y 1280 px), con la misma lógica que el `Modal` (DT-34), en una función compartida con él; no actúa dentro de un `Modal` (ya lo hace el suyo) ni tras un clic (bloque E2E de la 021c, criterio 112) | Arreglarlo solo en `PaginaEvaluacion`; relajar la regla de foco del criterio 112 | El defecto es general (cualquier control junto a la barra de acciones o al borde de la ventana puede quedar a medias) y un arreglo por página se repetiría en cada pantalla; relajar la regla dejaría el foco a medias a la vista, que es lo que el criterio protege. Tras un clic el control ya está a la vista y mover la ventana sorprendería |

## Migraciones

- Ninguna de base de datos.

## Riesgos

- **Pruebas no protegidas que fijan estructura.** Las conocidas: `MarcoPanel.test.tsx` (lista de opciones por rol, sin
  `status` ni `alert` en `/panel`, peticiones del marco), `InicioDeRecepcion.test.tsx` (peticiones del Entrenador),
  `PanelDelAlumno.test.tsx` (`href` y botones de solo lectura, regiones), `Carnet.test.tsx` (`/Mi carnet/` único),
  `Asistencia.test.tsx` (sin enlace `/Asistencia/` para el Alumno; `within(resultado)` con «Puntual» y «Tarde»; un solo
  `article`), `PanelDelEntrenador.test.tsx` (cuenta botones y `href`; `/Mi horario/` único), `PagosEntrenadores.test.tsx`
  (`line-through`), `Evaluaciones.test.tsx` (`list.children`), `diseno.spec.ts` (menú del Alumno),
  `FueraDeHorario.test.tsx` (botón «Autorizar» único; nombres de los radios; un solo botón en el diálogo sin clases;
  «Autorizada fuera de horario» antes de «Puntual» en la lista) y `asistencia-otro-horario.spec.ts` (la insignia una sola
  vez en la región de la ficha de recepción; sin botón `/autorizar/i` en el panel del alumno). Ante cualquier otra, se
  para (criterio 116).
- **Texto dentro de `aria-hidden`.** Testing Library y Playwright lo encuentran: la leyenda del calendario y los números
  de los días no deben chocar con búsquedas sin acotar; por eso el calendario va después de los totales.
- **El orden de la barra con la hoja abierta (M3).** Si `order` y `grid-column` dejan un hueco o mueven las secundarias,
  la E2E de la 021a lo detecta; si no se resuelve sin tocar el DOM, se deja como estaba y PQ-C4 vuelve a Bryan.
- **Foco programático y `scroll-padding`.** Con DT-54 el desplazamiento de los accesos se calcula a mano leyendo el
  `scroll-padding` superior, y con DT-55 el del foco con teclado en el panel; si Safari lo lee distinto, la sección o el
  control pueden quedar bajo la barra: se revisa en el celular de Bryan y, si pasa, se anota como deuda.
- **Siembra de la hora.** La clase de hoy del entrenador depende del día de Lima en que corre la prueba: se siembra con
  el día de la semana de hoy en Lima, no con uno fijo.
- **Diálogo de autorizar según la hora.** En E2E muestra la lista o «No hay clases en curso…» según la hora en que corre;
  el aspecto de la lista lo cubren las capturas tomadas en horario de clases y las pruebas de Vitest, y no se fija el
  reloj de la API (fuera de alcance, DT-9 de la 020).
