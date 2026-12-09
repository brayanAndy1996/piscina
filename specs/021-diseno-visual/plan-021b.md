# 021b · Plan técnico

Criterios en [`spec-021b.md`](spec-021b.md) (51 a 86). Sigue «Cómo se migra una pantalla» de [`plan.md`](plan.md) y
`docs/arquitectura.md`. Solo frontend y E2E: no se toca `backend/`, `packages/contratos/` ni la base.

## Módulos afectados

**Parte 1 (021b-1): inicio, caja, pagos, ticket y solicitudes.**

- `frontend/src/modulos/panel/`: `PaginaPanel.tsx` (sigue importando `MATRIZ_PERMISOS` de `@aquagestion/contratos`: lo
  pide la prueba protegida `scripts/test/vite-no-sirve-enlaces-ronda2-005b.test.mjs`) y nuevo `InicioDeRecepcion.tsx`
  con su prueba `InicioDeRecepcion.test.tsx`; ajuste de `MarcoPanel.test.tsx` (criterio 83).
- `frontend/src/lib/dinero.ts`: `sumarMontos` y `parteDelTotal` (DT-20), con `dinero.test.ts`.
- `frontend/src/lib/fechas.ts`: `formatearFechaLarga` («lunes 7 de diciembre de 2026», en Lima) si no alcanza lo que hay.
- `frontend/src/modulos/caja/`: `PaginaCaja`, `ResumenCaja`, `ListaMovimientos`, `FormularioApertura`, `DialogoEgreso`,
  `DialogoCierre`, `DialogoReapertura`, `ResultadoDelCierre`, `PaginaHistorialCajas`, `DetalleCaja`, `CierresDeLaCaja`;
  ajuste de `Caja.test.tsx` línea 435.
- `frontend/src/modulos/pagos/`: `PaginaPagos`, `DialogoAprobarPago`, `DialogoRechazarPago`, `VisorComprobante`,
  `PaginaTicket` (sin tocar la función `TicketImpreso`).
- `frontend/src/modulos/solicitudes/`: `PaginaSolicitudes`, `DialogoCobrarEfectivo`, `DialogoAjustarMonto`,
  `DialogoCodigoDeSolicitud`, `DialogoCancelarSolicitud`.
- `frontend/src/modulos/foto/`: `DialogoFoto`, `CampoFoto`, `CapturaCamara`; ajuste de `FotoDelPanel.test.tsx` línea 354.
- `frontend/src/modulos/descuentos/`: `LineasDeDescuento`, `CampoCodigoDescuento` (no `PaginaDescuentos` ni
  `DialogoDescuento`, que son de la 021e).

**Parte 2 (021b-2): alumnos, mensualidades y clases particulares.**

- `frontend/src/modulos/alumnos/`: `PaginaAlumnos`, `BuscadorDeAlumnos`, `PaginaCarnetAlumno`, `SeccionFicha`,
  `DatosMedicos`, `AsistenciaDelMes`, `DialogoRegenerarQr`, `DialogoAsistenciaPosterior`.
- `frontend/src/modulos/carnet/`: `VistaCarnet`, `QrDelCarnet`, `BotonDescargarPdf` (no `PaginaMiCarnet`: 021c).
- `frontend/src/modulos/asistencia/ListaDeAsistencia.tsx` (no el resto del módulo: 021c).
- `frontend/src/modulos/evaluaciones/`: `ProgresoParaRecepcion`, `SeccionProgreso`, `CargaDelProgreso`.
- `frontend/src/modulos/multimedia/`: `SeccionFotos`, `GaleriaPorMes`, `VisorDeFoto`, `SubirFotos`,
  `DialogoBorrarFoto`, `SeccionUsoDeImagen` (no `MisFotos`: 021c).
- `frontend/src/modulos/recuperables/`: `SeccionRecuperables`, `DialogoHabilitar`, `DialogoCancelar`, `DialogoAgendar`,
  `DialogoAnular`.
- `frontend/src/modulos/mensualidades/`: `PaginaMensualidades`, `SeccionMensualidad`, `DialogoRenovar`,
  `DialogoCambiarHorario`.
- `frontend/src/modulos/clases-particulares/`: `PaginaClasesParticulares`, `ListaDeClases`, `TarjetaDeClase`,
  `ClasesPorCobrar`, `ClasesPorRegistrar`, `BuscadorDePersona`, `FormularioClaseParticular`, `DialogosDeGestion`,
  `DialogoCobrarClase`, `DialogoRegistrarAsistencia`.

**En las dos partes.**

- `frontend/src/componentes/`: solo si hace falta una variante pequeña (por ejemplo, un `Confirmacion` que envuelva el
  `p role="status"` y el `IconoResultado` sin cambiar el `p`); sin cambiar las propiedades de lo que ya existe.
- `e2e/pruebas/diseno.spec.ts` (bloque nuevo de la 021b), `e2e/capturas/pantallas.ts` y, si hace falta,
  `e2e/capturas/sembrar.ts` (más ingresos en la caja, más comprobantes y solicitudes).
- Documentación (documentador): `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md`,
  `docs/guia-de-uso/index.html` (solo los textos de los criterios 66 y 70; criterio 86).

## Diseño

### Orden de migración

Cada bloque sigue los pasos de «Cómo se migra una pantalla» y, al terminar, ejecuta las pruebas de su módulo (y las de
los módulos que usan sus componentes compartidos) antes de pasar al siguiente.

| # | Bloque | Por qué en este orden | Pruebas que se ejecutan al terminar |
| --- | --- | --- | --- |
| 1 | `sumarMontos`, `parteDelTotal` y `formatearFechaLarga` | El inicio los necesita; son puros | `dinero.test.ts`, `fechas` |
| 2 | Caja: `ResumenCaja`, `ListaMovimientos`, `PaginaCaja`, apertura y diálogos | `ResumenCaja` y `ListaMovimientos` los usa también el detalle; cierra `heading-order` | `caja/*.test.tsx` (con las protegidas de la 006), E2E `caja*.spec.ts` |
| 3 | Historial y detalle de caja | Reusa lo del bloque 2 | `HistorialCajas.test.tsx`, `DescargaPdf*.test.tsx`, E2E `caja-historial` |
| 4 | Inicio de recepción | Usa los hooks de caja, pagos y solicitudes, y lo del bloque 1 | `InicioDeRecepcion.test.tsx`, `MarcoPanel.test.tsx`, `Sesion.test.tsx`, `CambioDeSesion.test.tsx`, `Configuracion.test.tsx`, el resto de `panel*` |
| 5 | Pagos: bandeja, aprobar, rechazar, visor | Cierra `label-content-name-mismatch` de pagos | `pagos/*.test.tsx`, E2E de pagos, descuentos y clases particulares |
| 6 | Ticket en pantalla (sin `TicketImpreso`) | Depende del enlace «Imprimir ticket» del bloque 5 | `Ticket.test.tsx`, E2E del ticket |
| 7 | Solicitudes, sus diálogos, foto y componentes de descuento | Cierra `label-content-name-mismatch` de solicitudes; `CampoFoto` y los de descuento también los usa la inscripción pública | `solicitudes/*.test.tsx`, `FotoDelPanel.test.tsx`, pruebas de `inscripcion` y `descuentos`, E2E de solicitudes |
| 8 | Capturas, `diseno.spec.ts` de la parte 1, revisión y cierre de la 021b-1 | — | Suite completa una vez (tester) |
| 9 | Alumnos: buscador | — | `Alumnos.test.tsx` |
| 10 | Ficha: carnet, secciones, progreso, fotos, recuperables | Componentes compartidos con la 021c | `alumnos`, `carnet`, `evaluaciones`, `multimedia`, `recuperables`, `panel-alumno`, `panel-entrenador`; E2E `evaluaciones`, `multimedia`, `recuperaciones*` |
| 11 | Mensualidades | — | `mensualidades/*.test.tsx`, `Renovaciones.test.tsx`, E2E de renovaciones |
| 12 | Clases particulares | — | `clases-particulares/*.test.tsx`, E2E `clases-particulares`, `clases-recuperables` |
| 13 | Capturas, `diseno.spec.ts` de la parte 2, revisión y cierre de la 021b-2 | — | Suite completa una vez (tester) |

Si Bryan prefiere un solo PR (PQ-B3), los bloques 8 y 13 se juntan al final.

### Inicio de recepción (criterios 51 a 59)

- `PaginaPanel` dibuja la sección de la cuenta de la 021a y, si el rol puede alguno de los tres permisos, la línea de la
  fecha y `InicioDeRecepcion`. `InicioDeRecepcion` llama `useAnchoDePagina('amplio')` (se monta solo para esos roles,
  así el hook no es condicional) y dibuja `BloqueCaja`, `BloqueComprobantes` y `BloqueSolicitudes`, cada uno solo con
  su permiso y con su propio hook, para que un bloque sin permiso no pida nada.
- Cada bloque decide si muestra sus datos con `useRecienPedida(consulta)` (`lib/base-de-llenado.ts`), igual que
  `PaginaCaja`: con la caché llena de una visita anterior sigue con `Esqueleto` hasta la respuesta pedida al entrar, y
  una vez a la vista no se oculta por un `GET` en segundo plano (criterio 58; revisión de la 021b-1).
- Hooks de hoy, sin cambios: `useCajaActual` y `useHoyEnLima` (`caja/hooks.ts`), `usePagosPendientes` (`pagos/hooks.ts`)
  y `useSolicitudes('ACTIVAS')` (`solicitudes/hooks.ts`). Mismas claves: al pasar del inicio a la pantalla, la caché se
  reutiliza y la pantalla vuelve a pedir como hoy (`refetchOnMount: 'always'`).
- El estado «sin caja de hoy» se calcula con la misma condición que `PaginaCaja` (`caja === null` o cerrada de otro
  día); si esa condición vive dentro de `PaginaCaja`, se extrae a una función de `caja/` que usen los dos.
- El rótulo de cada comprobante sale de la misma función que usa `PaginaPagos`; si hoy está dentro de la página, se
  extrae a `pagos/` sin cambiar su resultado.
- Carga: `Cargando` con `rol={null}` y texto solo para lectores. Error: un `p` sin rol con «No se pudo cargar.» y el
  enlace del bloque. `useAlPerderSesion(consulta.error)` en cada bloque.
- Barras: `BarraDeProgreso` con `etiqueta` del método (`ETIQUETA_METODO`), `texto` con `formatearSoles` y `porcentaje` de
  `parteDelTotal`.

### Sumas en céntimos (DT-20)

`sumarMontos(...montos: string[]): string` valida cada texto como monto de lectura (dos decimales), suma en `bigint`
sobre céntimos y devuelve dos decimales; con un texto que no es monto lanza `RangeError` (como `restarMontos` de los
contratos). `parteDelTotal(parte: string, total: string): number` devuelve un entero de 0 a 100,
`(parte × 100 + total / 2) / total` en `bigint`, y 0 si el total es cero. Ninguna usa `Number` ni `parseFloat` sobre
soles.

Ninguna de las dos tiene tope de cifras enteras (revisión de la 021b-1): el patrón con que validan cada texto acepta
cualquier largo de la parte entera (sin ceros a la izquierda, salvo `0`) y uno o dos decimales, y no el tope de diez
cifras del monto de lectura. Así, la suma de tres ingresos de `9999999999.99` (`"29999999999.97"`) se pasa como total
a `parteDelTotal` sin `RangeError`. `bigint` no se desborda; el límite de lo que llega lo pone la API.

### Barra de acciones en el celular (DT-27)

El contenedor de la página pasa a `flex flex-col gap-*`; la `BarraDeAcciones` lleva `max-sm:order-last` (o equivalente)
para quedar visualmente al final del contenido en el celular, donde su `sticky` funciona; desde `sm` vuelve a su lugar
(`sm:order-none`, ya es `static`). El DOM no se mueve. Los diálogos (`Modal`, capa 60) siguen por encima. El margen de
desplazamiento inferior del celular (`scroll-padding-bottom` de `estilos.css`) suma el alto de la barra de acciones en
las páginas que la usan (variable CSS fijada por la propia barra o una clase de página), para que el foco no quede
tapado.

**Varias barras a la vez.** La variable `--alto-barra-acciones` (en `<html>`) admite más de una `BarraDeAcciones`
montada, por ejemplo la de la caja y la de `FormularioApertura`, o una que se desmonta mientras otra se monta:

- Cada barra pegada (`position: sticky`, solo en el celular) registra su alto en un registro común del módulo; la
  variable vale el mayor alto entre las barras pegadas.
- Cuando una barra deja de estar pegada (cambio de ancho) o se desmonta, sale del registro y la variable se recalcula
  con las que quedan; solo se borra cuando ya no queda ninguna pegada.
- Una prueba de Vitest (no protegida, `BarraDeAcciones.test.tsx`) lo fija: con dos barras pegadas de distinto alto la
  variable vale la mayor; al desmontar la mayor pasa a la otra; al desmontar la última se borra; desmontar una no la
  borra mientras quede otra.

### Listas como filas o como tarjetas (DT-28)

- Filas en PC: el `li` usa `grid` con columnas fijas desde `lg` y apila en el celular; no hay fila de encabezados con
  texto. Movimientos, cajas del historial, alumnos encontrados, alumnos de mensualidades y la lista corta del inicio.
- Tarjetas en todos los anchos: pagos por verificar, solicitudes, clases particulares, cierres.
- Nunca un `div` entre `ul` y `li` (`Evaluaciones.test.tsx` recorre `list.children`); la grilla se aplica al `ul`.

### Confirmaciones (DT-29)

Un componente pequeño (por ejemplo `Confirmacion`) dibuja `IconoResultado` y, al lado, el `p role="status"` con el texto
de hoy (o recibe el `p` como hijo), sin envolver el texto en otro elemento con rol. Se usa en: resultado de aprobar,
mensaje de rechazo (con `tipo="error"`), cobro en efectivo confirmado, renovación en efectivo confirmada y cobro de clase
particular confirmado. Los mensajes de la caja («Caja abierta con…», «Egreso registrado…») solo cambian a colores de
éxito, sin ícono.

### Verificación E2E (criterios 79 a 82, 62)

- `diseno.spec.ts` suma `test.describe('021b …')` con su propio `beforeAll`, que reutiliza las funciones de
  `e2e/capturas/sembrar.ts` y `e2e/utilidades/` para una academia con caja abierta con ingresos por los tres métodos, un
  egreso, comprobantes pendientes, solicitudes en los tres estados activos y un ticket.
- Por pantalla de la entrega, rol (Admin; Secretaria en inicio, caja, pagos y solicitudes) y ancho (360, 768, 1280):
  `AxeBuilder` sobre `main` (y sobre `[role="dialog"]` con el diálogo abierto) con las etiquetas del criterio 81 y
  `label-content-name-mismatch` activada; controles de 44 px y anillo de foco de 3 px con las funciones que ya tiene el
  archivo (`controlesPequenos`, `elementoConFoco`), ampliadas a `main`; `sinDesborde`; `animacionesEnCurso` con
  `reducedMotion: 'reduce'`, también tras abrir el resultado de aprobar (sin confirmar en datos compartidos: se aprueba
  un comprobante sembrado solo para esa prueba).
- A 360 px en `/panel/caja`: la barra de acciones está dentro de la ventana, encima de la barra inferior, y al recorrer con
  Tab ningún elemento enfocado queda debajo de ella.
- Diálogos por nombre accesible con expresión (`/^Aprobar el pago de/`), porque `abrirDialogo` de las capturas busca el
  nombre exacto.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-19.** El inicio usa `useCajaActual`, `usePagosPendientes` y `useSolicitudes('ACTIVAS')` tal como están, un hook por bloque | Una ruta nueva `GET /api/inicio` con todo junto | DR-17 (solo rutas existentes) y cero cambios en la API; las claves compartidas evitan pedir dos veces al pasar a la pantalla |
| **DT-20.** `sumarMontos` y `parteDelTotal` en `frontend/src/lib/dinero.ts`, en céntimos con `bigint` | Agregarlas a `packages/contratos`; sumar con `Number` | Tocar los contratos está fuera de alcance de una historia visual; `Number` pasa por coma flotante (regla de montos) |
| **DT-21.** Carga sin `role="status"` y error sin `role="alert"` ni «Reintentar» en el inicio; el enlace del bloque lleva a la página, que sí reintenta | `Cargando` con `status` y `Alerta` con «Reintentar» | `MarcoPanel.test.tsx` (líneas 284, 285 y 298) exige que `/panel` no tenga `status`, `alert` ni listas cuando la API simulada responde 404; un resumen que no carga no es una alerta urgente |
| **DT-22.** La prueba de «sin peticiones nuevas» del marco pasa a `/cambiar-clave` para Admin y Secretaria, y una prueba nueva fija lo que pide `/panel` | Sumar las tres rutas a lo esperado en la misma prueba | Así la prueba del marco sigue probando solo al marco, y la del inicio, solo al inicio |
| **DT-23.** Las barras por método van solo en el inicio; `ResumenCaja` conserva sus tres tarjetas con `MontoAnimado` | Barras dentro de cada `li` de `ResumenCaja` | Cada barra lleva su monto en texto: en `ResumenCaja` duplicaría montos dentro de los `li` que `Caja.test.tsx` cuenta (`getAllByText('S/ 88.00')` con largo 2) |
| **DT-24.** «Caja del {fecha}» de `ResumenCaja` pasa de `p` a `h2` | Bajar los `h3` a `h4`; cambiar el `h1` | Corrige `heading-order` en caja, detalle, egreso y secretaria con un solo cambio, sin tocar el texto ni los `h3` que buscan las pruebas |
| **DT-25.** Monto de egreso con `text-error`; `Caja.test.tsx` línea 435 cambia a esa clase | Conservar `text-red-800` | La regla de tokens (criterio 76) y la prueba de la 021e prohíben la paleta por defecto; la prueba comprueba lo mismo con el token |
| **DT-26.** Para `label-content-name-mismatch` (WCAG 2.5.3), cambia el texto visible para que el `aria-label` empiece por él: «Ver el comprobante» en pagos y, en las tarjetas de `PaginaSolicitudes`, «Agregar la foto», «Aplicar un código», «Ajustar el monto», «Quitar el código» e «Imprimir el ticket» (las cuatro últimas, revisión de la 021b-1); los `aria-label` quedan. En la 021b-2, el botón de las tarjetas de «Por registrar» en clases particulares pasa de «Registrar asistencia» a «Registrar la asistencia», que es el comienzo de su `aria-label`; el botón de confirmar del diálogo conserva «Registrar asistencia» | Cambiar los `aria-label` para que empiecen con el texto de hoy | Los `aria-label` los usan muchas pruebas (`Ver el comprobante de …` en las de pagos, renovaciones, descuentos y clases particulares; `Agregar la foto de la solicitud …` cinco veces en `FotoDelPanel.test.tsx`); el texto visible solo una (línea 354) |
| **DT-27.** `BarraDeAcciones` en caja, apertura y ticket, en su lugar del DOM y al final con `order` solo en el celular, con margen de desplazamiento. `--alto-barra-acciones` admite varias barras a la vez: vale la mayor altura entre las pegadas y solo se borra cuando no queda ninguna, con su prueba («Varias barras a la vez») | Mover los botones al final en el DOM; barra `fixed`; una sola barra dueña de la variable, que la borra al desmontarse | Mover el DOM cambia el orden de los controles (regla de la 021); `fixed` tapa contenido y no sigue el flujo. `sticky` solo se queda abajo si el elemento está al final de su contenedor. Si cada barra borra la variable al desmontarse, la que sigue a la vista se queda sin margen y el foco puede quedar tapado |
| **DT-28.** Pagos, solicitudes, clases particulares y cierres como tarjetas en todos los anchos; movimientos, cajas, alumnos y mensualidades como filas en PC, sin fila de encabezados | Tabla visual con encabezados en todos los listados | Las tarjetas de pagos y solicitudes tienen datos variables (descuento, ajuste, clase particular, avisos) que no caben en columnas; una fila de encabezados suma textos («Método», «Monto») que chocan con `getByText` de las pruebas |
| **DT-29.** Check en los cobros confirmados (aprobar, efectivo de solicitud, renovación en efectivo, clase particular) y sacudida al rechazar; la caja solo cambia de color | Check solo al aprobar; check también en la caja | DR-7 pide «check de confirmación» para lo que confirma un cobro; en la caja los mensajes son de trámite y las pruebas protegidas de la 006 son estrictas con sus `status` y `alert` |
| **DT-30.** Los componentes compartidos se migran una vez, en la primera entrega que los muestra | Dejarlos para la 021c o la 021d; duplicarlos | Duplicar es deuda; dejarlos haría que las pantallas de la 021b sigan con el puente. Sus pruebas en otros módulos se ejecutan en el bloque correspondiente |
| **DT-31.** `TicketImpreso` no se toca hasta la 021e | Migrarlo ahora | Su aspecto en pantalla es el del papel y el bloque `@media print` depende de su estructura; se migra con el retiro del puente y la comparación de impresión |
| **DT-32.** Ancho amplio en inicio, caja, historial y detalle, pagos, solicitudes, mensualidades y clases particulares; normal en alumnos, ficha y ticket | Amplio en todas | Las listas y tarjetas aprovechan el ancho de la PC; la ficha y el ticket se leen mejor en 56 rem |
| **DT-33.** Sin anillo de clases usadas en la ficha de recepción | Ponerlo ya en `SeccionMensualidad` | Suma un `role="img"` con un nombre nuevo y textos que no están en la ficha de hoy; el anillo es del panel del alumno (021c) |
| **DT-34.** Con teclado, el control enfocado se ve entero. `html { scroll-padding-block: 1rem }` en `estilos.css` (y 1rem más en `scroll-padding-bottom` en el celular) evita que el anillo de foco quede cortado al borde de la ventana. El `onFocus` del `Modal` lleva a la vista el control enfocado con teclado (`:focus-visible`), con 16 px de margen; no mueve el panel si el foco llega menos de 300 ms después de un clic o un toque en el diálogo, y un control más alto que el panel se alinea por arriba | `scrollIntoView` en el `Modal` | jsdom no implementa `scrollIntoView`, así que llamarlo rompe las pruebas que enfocan campos dentro de un diálogo; con `scrollTop` y `getBoundingClientRect` el mismo ajuste no depende de esa función. Corrige el foco cortado en la galería de la ficha (768 y 1280 px) y en el campo «Motivo» de «Cambiar horario» (360 px), hallazgos de la revisión de la 021b-2 |

## Desvíos aceptados en la revisión de la 021b-1

| Desvío | Por qué se acepta | Qué queda para la 021e |
| --- | --- | --- |
| `ESTILO_BOTON.peligro` (`componentes/ui.tsx`, de la 021a) lleva `border-[1.5px]! border-error!` y `disabled:border-transparent!`. Sin el `!`, el `border-transparent` de `BASE_BOTON` dejaba el botón sin borde; con él, el borde de error se ve en todas las pantallas que usan `peligro`, también las que no son de la 021b | Es el aspecto que pide el criterio 6 de la 021a; el cambio de las pantallas fuera de la entrega es solo de apariencia | Tarea 021e-T1 |
| La tarjeta de un pago con mes terminado (`PaginaPagos`) lleva `border-2! border-atencion!`, porque la utilidad `tarjeta` fija `border: 1px solid transparent` | Solo afecta a esa tarjeta y el aviso de mes terminado conserva su texto | Tarea 021e-T2 |

## Tareas que pasan a la 021e

Para copiar a la sección de la 021e de `tasks.md` cuando se detalle esa entrega (esta entrega no toca ese archivo):

- **021e-T1 (frontend).** Quitar `border-transparent` de lo que `peligro` toma de `BASE_BOTON` (por ejemplo, separar el
  borde de la base o darle a `peligro` su propia base) y dejar `ESTILO_BOTON.peligro` sin `!`, con el mismo aspecto: borde
  de 1,5 px en color de error y transparente cuando está desactivado. Criterio 6 de la 021a; las capturas de las
  pantallas con botones `peligro` no cambian.
- **021e-T2 (frontend).** Dejar el borde de atención de la tarjeta de mes terminado en pagos sin `!` (`border-2!
  border-atencion!`), con una variante de `tarjeta` o una utilidad que le gane sin depender del orden de la hoja, como
  `destacada`. Criterio 65; el aspecto no cambia.

## Migraciones

- Ninguna de base de datos.

## Riesgos

- **Pruebas no protegidas que fijan estructura.** Las conocidas: `Caja.test.tsx` (`closest('li')`, `closest('p')`,
  regiones, `getAllByText('S/ 88.00')` con largo 2), `HistorialCajas.test.tsx` (`article` «Cierre N» con su alerta
  dentro), `Pagos.test.tsx` y afines (nombres de `article`, botones y diálogos), `Solicitudes.test.tsx` (cuatro
  `article`, un `status` dentro del resultado), `AsistenciaDelMes.test.tsx` (`dt` y su `parentElement`),
  `SeccionFicha.test.tsx` (orden de `h2, h3`, sin campos ni botones), `Mensualidades.test.tsx` (un solo `status`,
  `parentElement` de «Estado de la mensualidad»), `ClasesParticulares.test.tsx` (un `article`, un `status`),
  `Evaluaciones.test.tsx` (`list.children`), `MarcoPanel.test.tsx` (sin `status`, `alert` ni listas en `/panel` con 404),
  `Sesion.test.tsx` (un solo texto «Rol»), `CambioDeSesion.test.tsx` (nombre y academia fuera de la cabecera y del `h1`;
  orden de las llamadas). Ante cualquier otra, se para (criterio 83).
- **Pruebas protegidas de la 006 y E2E de la 015 a la 019.** No hay `Alerta` nueva en caja ni en detalle; `ResumenCaja`
  conserva la región y los `li` con su `h3`; los textos «Caja abierta con S/ 500.00.» y el `p` «Total» del ticket no
  cambian.
- **`MontoAnimado` y `getByText` en Vitest.** Sin `matchMedia` (jsdom) muestra el valor final en un solo elemento, así que
  las búsquedas exactas siguen funcionando.
- **`sticky` con `order` en Safari.** Se revisa en las capturas a 360 px; si falla, la barra queda en su lugar del DOM
  (arriba) y se anota como deuda.
- **El inicio pide 3 rutas más** en cada visita a `/panel` del Admin y la Secretaria: son livianas (topes de 200) y ya se
  piden al abrir cada pantalla.
- **Capturas con datos que cambian.** Los diálogos de las capturas se abren sin confirmar; la aprobación de la E2E usa su
  propio comprobante sembrado.
