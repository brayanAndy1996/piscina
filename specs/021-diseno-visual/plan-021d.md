# 021d · Plan técnico

Criterios en [`spec-021d.md`](spec-021d.md) (121 a 160). Sigue «Cómo se migra una pantalla» de [`plan.md`](plan.md), las
decisiones DT-1 a DT-55 de la 021a, la 021b y la 021c y `docs/arquitectura.md`. Solo frontend y E2E: no se toca
`backend/`, `packages/contratos/`, `frontend/index.html`, la configuración de Vite ni la base.

## Módulos afectados

**Piezas comunes.**

- `frontend/src/componentes/`: nuevos `Distintivo.tsx` (criterio 121) y `TarjetaCentrada.tsx` (criterio 122);
  `MarcaAcademia.tsx` usa `Distintivo` sin cambiar su DOM; `MarcoPublico.tsx` suma solo `[--alto-barra-inferior:0px]`
  en el contenedor de su contenido (criterio 132, DT-61); `iconos.tsx` suma `TriangleAlert` (estado «Pago rechazado»,
  DT-64); los círculos del indicador son CSS y el check usa `Check`, que ya está.

**Estado del sistema y no encontrada.**

- `frontend/src/modulos/inicio/Inicio.tsx` (`useSalud` no cambia).
- `frontend/src/rutas/PaginaNoEncontrada.tsx`.

**Ingreso y contraseña.**

- `frontend/src/modulos/sesion/`: `PaginaIngresarAcademia.tsx` y `PaginaCambiarClave.tsx`. No cambian `hooks.ts`,
  `api.ts`, los mensajes, el contexto ni `RutaConSesion.tsx` (criterio 128).
- `frontend/src/modulos/plataforma/PaginaIngresar.tsx`.

**Inscripción.**

- `frontend/src/modulos/inscripcion/`: `PaginaInscripcion.tsx` (el indicador puede salir a un componente nuevo
  `IndicadorDeAvance.tsx` en el mismo módulo, sin lógica), `ConfirmacionInscripcion.tsx` y `pasos/PasoMes.tsx`,
  `PasoDatos.tsx`, `PasoFicha.tsx`, `PasoApoderado.tsx`, `PasoPlan.tsx`, `PasoFoto.tsx`, `PasoResumen.tsx`. No cambian
  `campos.ts`, `api.ts`, `hooks.ts`, los mensajes ni `pasos/comun*` (criterio 138).

**Consulta y seguimiento.**

- `frontend/src/modulos/seguimiento/`: `PaginaConsultaSolicitud.tsx`, `PaginaSeguimiento.tsx`, `VistaSeguimiento.tsx`,
  `SeccionComprobante.tsx`, `SeccionFoto.tsx`; nuevo `presentacion-estado.ts` con el ícono y el borde de cada estado
  (DT-64). No cambian `api.ts`, `hooks.ts`, los mensajes ni `lib/estado-solicitud.ts` (criterio 144).

**Plataforma.**

- `frontend/src/modulos/plataforma/`: `PaginaAcademias.tsx`, `DialogosAcademia.tsx`, `FormularioNuevaAcademia.tsx`,
  `DialogoAdministradores.tsx` (con `FormularioNuevoAdministrador` y `ConfirmarRestablecer`). No cambian `api.ts` ni
  `hooks.ts` (criterio 148).

**Pruebas E2E y documentación.**

- `e2e/pruebas/diseno.spec.ts` (bloque nuevo de la 021d), `e2e/capturas/pantallas.ts`, `e2e/capturas/sembrar.ts` (más
  datos y tokens exportados, DT-69).
- Documentación (documentador): `docs/arquitectura.md` y, si describen el aspecto, `docs/guia-local-windows.md` y
  `README.md` (criterio 160).

Son unos 28 archivos de código (2 o 3 nuevos), más 5 archivos de pruebas nuevos y ninguno ajustado.

## Diseño

### Orden de migración

Cada bloque sigue los pasos de «Cómo se migra una pantalla» y, al terminar, ejecuta las pruebas de su módulo antes de
pasar al siguiente.

| # | Bloque | Por qué en este orden | Pruebas que se ejecutan al terminar |
| --- | --- | --- | --- |
| 1 | `Distintivo`, `TarjetaCentrada`, `MarcaAcademia`, variable de `MarcoPublico`, íconos | Los usan los bloques 2 a 6 | `componentes/*.test.tsx`, `Distintivo.test.tsx`; E2E `diseno` (bloque de la 021a) |
| 2 | `/` y no encontrada | Pequeños; prueban la tarjeta centrada | `Inicio.test.tsx`, `Rutas.test.tsx`; E2E `inicio` |
| 3 | Ingreso de la academia, ingreso de la plataforma y cambiar contraseña | Comparten la tarjeta centrada | `sesion/*.test.tsx`, `Plataforma.test.tsx`, `panel/MarcoPanel.test.tsx`; E2E `autenticacion`, `plataforma` y una que ingrese por la página con `pulsarIngresar` (por ejemplo `caja`) |
| 4 | Inscripción: página, indicador, barra de botones, pasos y confirmación | Lo más grande y lo que más ve el cliente | `inscripcion/*.test.tsx`, `foto/*.test.tsx`, `descuentos/*.test.tsx`; E2E `descuentos` (protegida, recorre la inscripción) |
| 5 | Consulta y seguimiento: tarjeta de la solicitud, comprobante y foto | Usa la confirmación como modelo | `seguimiento/*.test.tsx`, `panel-alumno/*.test.tsx` (comparten `ESTADO_EN_PALABRAS`); E2E `descuentos` (protegida) |
| 6 | Plataforma: marco, lista y diálogos | Independiente del resto | `plataforma/*.test.tsx`; E2E `plataforma`, `autenticacion` |
| 7 | Capturas, `diseno.spec.ts` de la 021d, revisión y cierre | — | Suite completa una vez (tester) |

Si Bryan elige dos PR (PQ-D1), la 021d-1 son los bloques 1 (solo la variable de `MarcoPublico` y los íconos), 4 y 5, y
la 021d-2 son el resto del bloque 1 y los bloques 2, 3 y 6; el bloque 7 se hace en cada una con sus pantallas.

### Piezas comunes (criterios 121 y 122; DT-56 y DT-57)

- `Distintivo({ tamano = 'normal' })` devuelve el `span` `aria-hidden` con el ícono `Waves` que hoy está dentro de
  `MarcaAcademia`, con las mismas clases en `normal` (`size-11 rounded-marca bg-aqua-profundo text-sobre-aqua
  shadow-relieve`) y `size-14` en `grande`. `MarcaAcademia` lo usa con `normal`: su DOM es el mismo.
- `TarjetaCentrada({ children, ancho = 'sm' })`: `main` con `min-h-dvh grid place-items-center px-4 py-8` y una
  `section` `seccion w-full max-w-sm animate-entrar` con `Distintivo grande` centrado arriba y los hijos debajo. Las
  páginas que la usan quitan su propio `main` y su `section`; el `h1` y el resto los pone cada página.

### Estado del sistema (criterio 123; DT-68)

`PRESENTACION` cambia solo sus clases: el punto de «comprobando» pasa a `PuntoLatido` (decorativo, ya `aria-hidden`), y
los otros tres a un `span` `size-2.5 rounded-full` con `bg-exito`, `bg-atencion` o `bg-error`. El texto queda en
`text-noche` (el color lo lleva el punto y el significado, el texto). El `p` con `role="status"` es el mismo elemento en
los cuatro estados, para que el lector anuncie el cambio.

### Ingresos y contraseña (criterios 125 a 128)

- `PaginaIngresarAcademia`: la `Tarjeta` local pasa a `TarjetaCentrada`; el resto del árbol y los efectos no cambian.
  «Cargando…» pasa a `Cargando` con `textoVisible`, como `MarcoPublico`.
- `PaginaIngresar` de la plataforma: igual, con `TarjetaCentrada`.
- `PaginaCambiarClave`: la `section` pasa a `seccion` con el ancho de hoy; los botones siguen en `flex-col-reverse
  sm:flex-row` (sin `BarraDeAcciones`: DT-70); «Cancelar» con `ESTILO_BOTON.secundario`.

### Indicador de avance (criterio 130; DT-58 y DT-59)

```
nav[aria-label="Avance de la inscripción"]
  p.tabular-nums            «Paso 3 de 6»
  div[aria-hidden] pista hundido > div relleno aqua-profundo (width %, transition-[width] duration-500)
  ol.hidden.sm:grid (grid-cols-N)
    li[aria-current="step"?]
      span[aria-hidden] círculo: hecho = bg-aqua-profundo + Check; actual = ring aqua-profundo + punto; falta = hundido
      span «3. Plan y horario»
```

La línea entre círculos es un pseudo-elemento o un borde del `li`, sin nodos con texto. El número de cada paso sigue en
el texto del `li`, no en el círculo, para no repetirlo.

### Paso y barra de botones (criterios 131 y 132; DT-60 y DT-61)

- El contenido del paso va en un `div` con `animate-entrar`. Como cada paso es un componente distinto, React lo monta de
  nuevo al cambiar de paso y la animación vuelve a correr sin `key`; el formulario y el `h2` no se desmontan.
- Los botones van en `<BarraDeAcciones>` dentro del `form`: «Atrás» (o el `span` vacío de hoy) y el envío, en ese orden.
  En el celular la barra queda `sticky` abajo; `MarcoPublico` pone `--alto-barra-inferior: 0px` en su contenido para que
  la barra se pegue al borde y no a 76 px. `scroll-padding-bottom` de `<html>` sigue leyendo la variable de `:root`
  (4,75 rem) más `--alto-barra-acciones`: en las páginas públicas sobra margen, no falta, así que el foco nunca queda
  debajo de la barra.

### Resumen y confirmación (criterios 136 y 137; DT-62 y DT-63)

- `CuadroDeMonto` (compartido por el resumen y la confirmación) pasa a `destacada`; el total con `text-3xl font-bold
  tabular-nums` y sin `MontoAnimado`.
- La confirmación pone `IconoResultado tipo="exito"` en un contenedor con el `h1` al lado (fila en tablet, columna en el
  celular), fuera del `h1`. «Tu código» pasa a `destacada` con el código en `text-2xl font-mono tabular-nums`.

### Seguimiento (criterios 139 a 144; DT-64 y DT-65)

`presentacion-estado.ts` exporta, por estado, el ícono (`Clock`, ninguno con latido, `Check`, `TriangleAlert`,
`CalendarX`, `X`) y la clase del borde superior (`border-t-4 border-atencion`, `border-informacion`, `border-exito`,
`border-pizarra`). `VistaSeguimiento` dibuja `<Insignia color={ESTADO_EN_PALABRAS[estado].color} latido={estado ===
'EN_VERIFICACION'}>{icono}{texto}</Insignia>`: el ícono es un hijo decorativo y el texto queda como nodo de texto propio
del `span`. «Ingresar con mi DNI» pasa a `ESTILO_BOTON.primario`. El `dl` pasa a `grid sm:grid-cols-2` sin mover sus
`div`.

### Plataforma (criterios 145 a 148; DT-66)

La cabecera sigue dentro de `PaginaAcademias`: `header` `bg-superficie shadow-tarjeta` con `Distintivo`, el `p`
«AquaGestión · Plataforma», el correo `truncate` y «Cerrar sesión». El estado de cada academia pasa del `span` con
clases sueltas a `Insignia`. Los diálogos ya usan `Modal`: cambian las clases de sus contenidos.

### Verificación E2E (criterios 152 a 156 y 158; DT-69)

- `diseno.spec.ts` suma `test.describe('021d …')` con su `beforeAll`, que reutiliza `e2e/capturas/sembrar.ts` y
  `e2e/utilidades/` para una academia con:
  - datos de Yape y de transferencia configurados con `PATCH /api/configuracion` como Admin;
  - planes y clases con cupos, y una clase llena (insignia «Llena»);
  - solicitudes en cada estado: pendiente (la API pública), en revisión (comprobante por la API pública), rechazada
    (rechazo de la Secretaria), confirmada (cobro en efectivo con la caja abierta), cancelada (`POST
    /api/solicitudes/{id}/cancelar`) y vencida (la reserva movida al pasado por SQL, como hace la E2E de la 020 con la
    asistencia), con sus tokens guardados con `guardarSiembra`;
  - una cuenta nueva con `debe_cambiar_clave` (creada por el Admin, sin cambiarle la contraseña) para el modo
    obligatorio, y otra para el ingreso con error (un solo intento fallido, lejos del bloqueo);
  - una academia creada y suspendida por el Superadmin, para la insignia «Suspendida» y el diálogo «Reactivar».
- Por pantalla y ancho (360, 768, 1280): `revisarZona` (axe con las reglas del criterio 154, 44 px, desborde, animaciones
  en curso con movimiento reducido y anillo de foco), y en el seguimiento, la búsqueda del token en el texto, el título,
  el almacenamiento y las cookies, y la `meta` de `no-referrer`.
- La inscripción a 360 px se recorre con Tab y Playwright: cada control enfocado tiene su `getBoundingClientRect().bottom`
  por encima del `top` de la barra pegada. Los diálogos de la plataforma se abren y se cierran sin enviar.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-56.** `Distintivo` sale de `MarcaAcademia` con el mismo DOM y suma el tamaño `grande` | Copiar el cuadro en cada tarjeta; usar `MarcaAcademia` sin nombre | Copiarlo repite clases que la 021e tendría que seguir; `MarcaAcademia` sin nombre pone el texto «AquaGestión», que se repetiría con el `h1` de `/` y de los ingresos |
| **DT-57.** `TarjetaCentrada` para `/`, no encontrada y los dos ingresos; el ingreso de la academia no usa `MarcoPublico` | Poner el ingreso de la academia en `MarcoPublico` | El marco pone el nombre de la academia en la cabecera y el ingreso lo tiene en su `h1`: se repetiría, y `Sesion.test.tsx` busca el nombre como `h1` de nivel 1 |
| **DT-58.** El indicador es una lista con círculos decorativos y la barra `aria-hidden` de hoy, sin `BarraDeProgreso` | `BarraDeProgreso` con `role="progressbar"` | «Paso N de M» ya dice el avance; un `progressbar` repetiría la información y sumaría un rol que las pruebas no esperan |
| **DT-59.** El texto de cada `li` sigue siendo «{n}. {Etiqueta}» y el círculo no tiene texto | Número dentro del círculo y etiqueta aparte | Con el número en el círculo, el lector leería el número dos veces o la etiqueta sin él; el texto de hoy se conserva |
| **DT-60.** La entrada del paso usa el montaje natural de cada componente de paso, sin `key` | `key={paso}` en la tarjeta | Una `key` en la tarjeta desmontaría el `h2` que recibe el foco y el `fieldset`, y cambiaría la lógica del foco (criterio 138) |
| **DT-61.** «Atrás» y «Siguiente» en `BarraDeAcciones`, con `--alto-barra-inferior: 0px` en `MarcoPublico` | Una barra pegada propia de la inscripción; cambiar `BarraDeAcciones` | La barra de la 021b ya resuelve el `scroll-padding` del foco (DT-27); su `bottom` lee la variable, así que basta con anularla donde no hay barra inferior |
| **DT-62.** El total de «Monto a pagar» sin `MontoAnimado` | Total que cuenta, como en la caja | La E2E protegida `descuentos.spec.ts` lee el primer «S/ N.NN» del texto de la región; una cifra que cuenta daría otro valor mientras anima, y el cliente necesita leer el monto exacto de entrada |
| **DT-63.** El check (`IconoResultado`) solo en la confirmación de la inscripción | Check también al enviar el comprobante o subir la foto | La confirmación es el único resultado que cambia de pantalla; los otros ya tienen su `Aviso` o su insignia, y un ícono más sumaría un elemento a las regiones que las pruebas leen |
| **DT-64.** El ícono y el borde de cada estado viven en `seguimiento/presentacion-estado.ts`; `ESTADO_EN_PALABRAS` no cambia | Sumar el ícono a `ESTADO_EN_PALABRAS` | `lib/estado-solicitud.ts` lo comparten el panel del alumno y la bandeja de solicitudes, ya migrados; cambiarlo tocaría pantallas fuera de la entrega |
| **DT-65.** «Ingresar con mi DNI» con aspecto de botón primario | Dejarlo como enlace en el texto | Es la acción siguiente del cliente confirmado y debe medir 44 px; sigue siendo un enlace con el mismo nombre y `href` |
| **DT-66.** La cabecera de la plataforma sigue dentro de `PaginaAcademias` | Un `MarcoPlataforma` aparte | Hay una sola página con sesión en la plataforma; un marco aparte sería una abstracción sin segundo uso y movería el botón de cerrar sesión, que las pruebas buscan |
| **DT-67.** Las tarjetas seleccionables de mes y plan son el `label` con el radio nativo de hoy, marcadas con `has-[:checked]` | Un `role="radio"` propio o un control segmentado | Como DT-52: conserva los nombres y roles que fijan las pruebas (también la protegida `descuentos.spec.ts`) y el manejo de las flechas del navegador |
| **DT-68.** En `/`, el punto de «comprobando» con `PuntoLatido` y no con `Cargando` | `Cargando` con el texto «Comprobando el sistema…» | `Cargando` dibuja su propio `status`; `Inicio.test.tsx` exige un solo `status`, que es el `p` que cambia de texto |
| **DT-69.** La siembra del bloque E2E de la 021d alcanza cada estado de la solicitud por la API y solo «Vencida» por SQL, y guarda sus tokens con `guardarSiembra` | Sembrar todos los estados por SQL; probar solo «Pendiente» | Por la API se prueba lo que de verdad ve el cliente; la reserva vencida depende del reloj y la API de las E2E no lo fija (como DT-9 de la 020) |
| **DT-70.** Los formularios cortos (ingresos, cambiar contraseña, consulta, comprobante, foto y diálogos) no llevan `BarraDeAcciones` | Barra pegada en todos los formularios | Caben en una pantalla del celular; una barra pegada taparía parte de formularios que ya se ven enteros |
| **DT-71.** `MarcoPublico` lleva a la vista el control que recibe el foco del teclado con `useFocoDeTeclado` y `llevarALaVistaEnLaVentana` (de `lib/foco-a-la-vista.ts`), igual que `LayoutPanel` | Una copia de la lógica en la inscripción; subirlo a `index.html` o a un `useEffect` global | Chromium no desplaza con Tab un campo de texto cuyo cursor ya se ve, y el `textarea` «Alergias (opcional)» quedaba cortado 3 px a 1280×800 (DT-55 de 021c). La función ya descuenta el `scroll-padding` de `<html>`, que incluye `BarraDeAcciones` (`--alto-barra-acciones`), y `MarcoPublico` anula `--alto-barra-inferior`, así que la barra de la inscripción tampoco tapa el campo |

## Migraciones

- Ninguna de base de datos.

## Riesgos

- **Pruebas no protegidas que fijan estructura.** Las conocidas:
  - `Inicio.test.tsx`: un solo `status`, sin enlaces ni `/plataforma`.
  - `Rutas.test.tsx`: el `h1` y «Volver al inicio» con `href="/"`.
  - `Sesion.test.tsx` y `Bloqueo.test.tsx`: el `h1` con el nombre, los atributos de los campos, la ayuda exacta, un solo
    `alert` y ningún enlace en el modo obligatorio.
  - `Inscripcion.test.tsx`: «Paso N de M» único, el nombre de la academia una vez, `status` y `alert` únicos, las
    regiones «Monto a pagar» y «Lo que elegiste».
  - `InscripcionCodigo.test.tsx`: el total en un `p` dentro de «Monto a pagar».
  - `ConfirmacionRecepcion.test.tsx`: el código exacto en un elemento.
  - `Seguimiento*.test.tsx`: el estado como `span` con su texto exacto, el texto del `article` que empieza por «Código de
    la solicitud», «Hola, …» exacto y el título del documento.
  - `Plataforma.test.tsx` y `Administradores.test.tsx`: textos exactos dentro de cada `li`, el correo una vez, un solo
    `status`, nombres de diálogos y botones.
  - E2E `plataforma`, `autenticacion` e `inicio`, y la protegida `descuentos`.

  Ante cualquier otra, se para (criterio 157).
- **Barra pegada y clics de Playwright.** Si la barra tapa un control al que la E2E protegida hace clic, Playwright
  reintenta con otro desplazamiento; si aun así falla, la barra deja de pegarse y PQ-D3 vuelve a Bryan.
- **`has-[:checked]` en navegadores viejos.** Safari 15.4 y anteriores no tienen `:has()`: la tarjeta elegida no se
  marca, pero el radio nativo se ve y funciona (RNF-10 pide versiones recientes).
- **Siembra de «Vencida».** Mover la reserva al pasado por SQL depende de las columnas de hoy; si cambian, la prueba de
  ese estado se cae, pero no la de los demás (cada estado en su propio `test`).
- **Sin referencia de diseño.** Las capturas de antes y después son la referencia para Bryan.
