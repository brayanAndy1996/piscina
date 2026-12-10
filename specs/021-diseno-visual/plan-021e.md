# 021e · Plan técnico

Criterios en [`spec-021e.md`](spec-021e.md) (161 a 206). Sigue «Cómo se migra una pantalla» de [`plan.md`](plan.md), las
decisiones DT-1 a DT-71 de la 021a a la 021d y `docs/arquitectura.md`. Solo frontend, E2E y documentación: no se toca
`backend/`, `packages/contratos/`, `frontend/index.html`, la configuración de Vite ni la base.

## Módulos afectados

**Piezas comunes.**

- `frontend/src/componentes/`: nuevo `SelectorDeArchivo.tsx` (criterio 161, DT-72); `ui.tsx` (`BASE_BOTON` y
  `ESTILO_BOTON`, criterio 163, DT-73); `iconos.tsx` suma los íconos de imagen y cámara si no están (`ImageUp` o
  `Image`, `Camera`).
- `frontend/src/estilos.css`: utilidad `tarjeta-atencion` (criterio 164, DT-74), token `--color-borde-ticket`
  (criterio 190, DT-75), borrado del puente y de su comentario (criterio 192). El bloque `@media print` no se toca.
- `frontend/src/modulos/foto/CampoFoto.tsx` y `frontend/src/modulos/multimedia/SubirFotos.tsx` (criterio 162). No
  cambian `foto/validacion.ts`, `foto/hooks.ts`, `multimedia/hooks.ts`, `mensajes.ts` ni `reducirEnNavegador.ts`.
- `frontend/src/modulos/pagos/PaginaPagos.tsx`: solo la clase de la tarjeta del mes terminado (criterio 164).

**Pantallas (los 23 archivos que hoy usan el puente).**

- `usuarios/`: `PaginaUsuarios.tsx`, `PaginaRestablecer.tsx`, `DialogoAccionUsuario.tsx`, `FormularioNuevoUsuario.tsx`.
- `configuracion/PaginaConfiguracion.tsx`.
- `planes/`: `PaginaPlanes.tsx`, `FormularioPlan.tsx`.
- `clases/`: `PaginaClases.tsx`, `GrillaSemanal.tsx`, `FormularioClase.tsx`.
- `descuentos/`: `PaginaDescuentos.tsx`, `DialogoDescuento.tsx`.
- `cierres/`: `PaginaCierres.tsx`, `DetalleCierre.tsx`, `FormularioCierre.tsx`, `DialogoRecuperacion.tsx`,
  `DialogoAnularCierre.tsx`.
- `evaluaciones/`: `PaginaCambiosDeNivel.tsx`, `DialogoRechazarCambioDeNivel.tsx`.
- `pagos-entrenadores/`: `PaginaPagosEntrenadores.tsx`, `DialogoRegistrarPago.tsx`, `DialogoAnularPago.tsx`.
- `pagos/PaginaTicket.tsx` (solo `TicketImpreso`).

No cambian en ningún módulo los `api.ts`, `hooks.ts`, `campos.ts`, `claves.ts`, `mensajes.ts`, `etiquetas.ts` ni
`formato.ts` (criterios 169, 172, 181 y 189).

**Pruebas.**

- Nueva: `frontend/src/sin-paleta-por-defecto.test.ts` (criterio 193, DT-76).
- Nuevas, no protegidas: `componentes/SelectorDeArchivo.test.tsx`, `componentes/EstilosSinImportant.test.ts` (o dentro
  de una existente de `componentes/`), `clases/GrillaDiseno.test.tsx`, `cierres/TextosVisibles.test.tsx` (con cambios
  de nivel) y `lib/foco-a-la-vista.test.ts` (se suman casos; el archivo existe y sus casos de hoy no se tocan)
  (criterio 202).
- `e2e/pruebas/diseno.spec.ts` (bloque nuevo de la 021e), `e2e/utilidades/sembrar-021e.ts` (DT-84),
  `e2e/capturas/pantallas.ts` y, si hace falta, `e2e/capturas/sembrar.ts` y `capturas.spec.ts` (`fullPage: false` para
  los diálogos).

**Documentación (documentador).** `docs/arquitectura.md`, `docs/guia-de-uso/index.html`, `docs/guia-local-windows.md`
y `README.md` si describen el aspecto o los textos que cambian (criterios 205 y 206, DT-85).

Son unos 32 archivos de código (1 nuevo de producción y 1 de prueba general), más 4 o 5 archivos de pruebas nuevos y
ninguno ajustado.

## Diseño

### Orden de migración

Cada bloque sigue «Cómo se migra una pantalla» y, al terminar, ejecuta las pruebas de su módulo.

| # | Bloque | Por qué en este orden | Pruebas que se ejecutan al terminar |
| --- | --- | --- | --- |
| 1 | `SelectorDeArchivo`, `CampoFoto`, `SubirFotos`, `ESTILO_BOTON.peligro`, `tarjeta-atencion` | Piezas compartidas con pantallas ya migradas: conviene verlas primero en las capturas | `componentes/*.test.tsx`, `foto/*.test.tsx`, `multimedia/*.test.tsx`, `panel-entrenador/*.test.tsx`, `pagos/*.test.tsx`; E2E `multimedia`, `descuentos` (protegida) |
| 2 | Usuarios y restablecer | Pequeño; fija el patrón de lista en tarjetas | `usuarios/*.test.tsx` |
| 3 | Configuración | Formulario largo con la barra pegada | `configuracion/*.test.tsx` |
| 4 | Planes, descuentos | Listas y diálogos parecidos | `planes/*.test.tsx`, `descuentos/*.test.tsx`; E2E `descuentos` (protegida) |
| 5 | Clases y grilla | La pantalla más distinta (tabla, ancho amplio, PQ-E1) | `clases/*.test.tsx` |
| 6 | Cierres y detalle | Muchas clases sueltas en `DetalleCierre` | `cierres/*.test.tsx`; E2E `cierres`, `recuperaciones`, `recuperaciones-agendadas`, `clases-recuperables` (protegidas) |
| 7 | Cambios de nivel y pagos a entrenadores | Independientes | `evaluaciones/*.test.tsx`, `pagos-entrenadores/*.test.tsx`; E2E `pagos-entrenadores` (protegida) |
| 8 | Ticket, borrado del puente y prueba general | El puente solo se borra cuando ninguna pantalla lo usa | `pagos/*.test.tsx`, `sin-paleta-por-defecto.test.ts`; E2E `diseno` (bloque 021b-1, ticket) |
| 9 | Capturas, bloque E2E de la 021e, revisión, guía de uso y cierre | — | Suite completa una vez (tester) |

Si Bryan elige dos PR (PQ-E2), la 021e-1 son los bloques 2 a 7 y la 021e-2 los bloques 1 y 8; el bloque 9 se hace en
cada una con sus pantallas y la guía de uso va en la 021e-2.

### Cómo se traducen las clases del puente (DT-77)

Las pantallas usan hoy `sky-*` y `slate-*` con los valores del puente. Se reemplazan por el token con el mismo papel
(no siempre el mismo valor: el texto de cuerpo pasa de `slate-700` a `pizarra`, como en las entregas anteriores):

| Hoy | Pasa a |
| --- | --- |
| `h1` `text-2xl font-semibold text-slate-900` | `titulo-pagina` |
| `h2` de tarjeta `text-lg font-semibold text-slate-900` | `titulo-tarjeta`; `h2` de sección de página, `titulo-seccion` |
| `text-slate-900`, `text-slate-800` | `text-noche` |
| `text-slate-700`, `text-slate-600` | `text-pizarra` |
| `text-slate-500` | `text-texto-desactivado` (o `pizarra` si es texto que se lee) |
| Enlace `text-sky-800 underline` | `ESTILO_ENLACE` |
| `rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100` (tarjeta) | `tarjeta p-4` (o `seccion` si agrupa un formulario) |
| `rounded-2xl bg-white p-6 text-center … ring-1 ring-sky-100` (vacío) | `tarjeta p-6 text-center text-pizarra` |
| `rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100` (tarjeta interna) | `hundido p-3` |
| `rounded-lg bg-sky-50 px-3 py-2 text-sky-900 ring-1 ring-sky-100` (recuadro informativo) | `rounded-control border border-informacion/25 bg-informacion-fondo px-3 py-2 text-informacion` |
| `rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200` | `rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito` |
| `rounded-2xl bg-amber-50 p-4 text-amber-900 ring-1 ring-amber-200` | `rounded-tarjeta border border-atencion/30 bg-atencion-fondo p-4 font-medium text-atencion` |
| `rounded-2xl bg-slate-50 p-4 text-slate-800 ring-1 ring-slate-200` («No hay cambios…») | `rounded-tarjeta border border-informacion/25 bg-informacion-fondo p-4 text-informacion` |
| `rounded-lg bg-red-50 … text-red-800 ring-1 ring-red-200` (alerta propia) | Las clases de `Alerta` (`rounded-control border border-error/30 bg-error-fondo … text-error`), mismo elemento |
| `text-emerald-900` / `text-amber-900` / `text-amber-800` sueltos | `text-exito` / `text-atencion` |
| `accent-sky-700` | `accent-aqua-profundo` |
| `focus-visible:outline-2 … outline-sky-700` | Se quita (la regla global `:focus-visible` de `estilos.css`) o `focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo` |
| `rounded-lg`, `rounded-xl`, `rounded-2xl`, `rounded-full` (chips) | `rounded-control`, `rounded-tarjeta`, `rounded-seccion` según el papel |

Las listas: cada `li` recibe las clases de la tarjeta (sin envoltorio nuevo), `animate-entrar` y
`style={retrasoEscalonado(i)}` (DT-78). Las acciones en `flex flex-col gap-2 sm:flex-row md:shrink-0`, como hoy.

### Selector de archivo (criterios 161 y 162; DT-72)

```
div.relative (w-full sm:w-auto, inline-grid)
  input[type=file].peer.absolute.inset-0.size-full.cursor-pointer.opacity-0   ← id, label, accept, multiple, capture,
                                                                                aria-*, ref y onChange de quien lo usa
  span[aria-hidden]  aspecto de ESTILO_BOTON.secundario sin sus variantes propias de foco y disabled, con
                     peer-hover:bg-menu-hover
                     peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-aqua-profundo
                     peer-disabled:bg-desactivado peer-disabled:text-texto-desactivado peer-disabled:shadow-none
                     peer-aria-invalid:border-[1.5px] peer-aria-invalid:border-error
                     pointer-events-none
    Icono (imagen o cámara, aria-hidden) + texto
```

- El input va antes que el `span` en el DOM (lo exige `peer-*`) y, por ser `absolute`, queda encima y recibe el clic y
  el toque. Al tener `opacity: 0`, su propio anillo (la regla global) no se ve; el visible es el del `span`.
- La E2E (`fallasDelAnillo`) mide el estilo calculado del elemento con el foco, que es el input: su `outline` de la regla
  global cumple 3 px, 2 px y aqua profundo, y `elementFromPoint` en su centro devuelve el propio input (no queda tapado).
  `controlesPequenos` mide el input, que tiene el tamaño del `span` (46 px de alto).
- Props: las del `input` (sin `type` ni `className`) más `texto` e `icono: 'imagen' | 'camara'`. React 19 pasa `ref`
  como prop.
- `CampoFoto` conserva su `label` arriba y el aviso debajo; `SubirFotos` conserva sus dos `label` y su ayuda. Se borra
  `ESTILO_ENTRADA` y las clases `file:` de los dos.

### Botón de peligro (criterio 163; DT-73)

`BASE_BOTON` pierde `border border-transparent`. Cada variante pone su borde: `primario`, `secundario` e `icono`, `border
border-transparent`; `peligro`, `border-[1.5px] border-error disabled:border-transparent`. Sin dos utilidades del mismo
grupo en la misma variante, el resultado no depende del orden de la hoja. Se busca en `frontend/src` que nadie sume otra
clase de borde a `ESTILO_BOTON.*` (hoy nadie lo hace).

### Tarjeta del mes terminado (criterio 164; DT-74)

```css
@utility tarjeta-atencion {
  &.tarjeta {
    border: 2px solid var(--color-atencion);
  }
}
```

`PaginaPagos` cambia `border-2! border-atencion!` por `tarjeta-atencion`. El selector doble `.tarjeta-atencion.tarjeta`
le gana a `.tarjeta` sin `!`, como `destacada`.

### Ticket (criterios 190 y 191; DT-75)

- `estilos.css`, en `@theme`: `--color-borde-ticket: oklch(70.4% 0.04 256.788); /* borde punteado del ticket impreso: el
  mismo gris de siempre (DR-8) */`.
- `TicketImpreso`: `ticket mx-auto w-full max-w-sm space-y-3 rounded-tarjeta bg-superficie p-5 text-noche shadow-tarjeta
  ring-1 ring-borde-suave` y el `dl` con `border-y border-dashed border-borde-ticket`. No usa la utilidad `tarjeta`, que
  suma `border: 1px solid transparent` y movería 1 px el contenido impreso.
- La impresión: el bloque `@media print` de `.ticket` (fuera de las capas de Tailwind) sigue anulando radio, sombra,
  anillo, fondo, color y relleno, así que lo único que cambia en papel es nada.

### Clases (criterios 175 a 179; DT-79, DT-81 y DT-82)

- `PaginaClases` llama a `useAnchoDePagina('amplio')`, como caja y pagos.
- `GrillaSemanal`:
  - selector de día: `div role="group" aria-label="Día de la semana"` con `hundido grid grid-cols-4 gap-1.5 p-1.5
    md:hidden`; cada botón con `estiloSegmento(dia === diaMovil)`, `text-[13px]` y `justify-center`, el texto
    `NOMBRE_DIA[dia]` y sin `aria-label` (el nombre sale del texto, igual que hoy: «Lunes»). `NOMBRE_CORTO_DIA` se
    borra.
  - tabla: contenedor `tarjeta overflow-x-auto p-0`; `thead tr` con `bg-suave text-noche border-b border-separador`;
    filas con `border-b border-separador`; el `th` de cada bloque en `pizarra` con `tabular-nums`. Las clases
    `hidden md:table-cell` de las columnas no cambian.
  - botón de clase: `elevar block min-h-11 w-full min-w-0 space-y-0.5 rounded-control border p-2 text-left text-xs
    sm:text-sm` con `border-borde-suave bg-superficie text-noche` (activa) o `border-desactivado bg-suave text-pizarra`
    (inactiva), y el anillo de la guía (la regla global, sin `focus-visible:outline-2`). «Inscritos N / M» en
    `text-atencion font-semibold` si supera el aforo.
  - `aria-label`: la etiqueta de hoy, seguida de `, ` y el texto visible armado con las mismas piezas que el contenido
    (nivel, nombre corto, «Aforo N» o «Inscritos N / M», «Inactiva», «Entrenador inactivo»), unidas por comas. `axe`
    normaliza mayúsculas y puntuación, así que el texto visible queda contenido como palabras seguidas. Si en la E2E
    `axe` sigue viendo la falla (por cómo une los `span` de bloque), se ajusta la unión de las piezas, no el texto
    visible.

### Configuración (criterios 170 y 171; DT-80)

- Cada `fieldset` pasa a `seccion space-y-5 p-4 sm:p-6`; los campos del grupo van en `div.grid gap-5 md:grid-cols-2`, y
  cada celda es el `div` de hoy con el campo y su botón (`space-y-2`). El encabezado del grupo ocupa las dos columnas
  (queda fuera de la grilla). El orden en el DOM es el de hoy.
- El botón de guardar va en `<BarraDeAcciones className="sm:justify-end">` dentro del `form`, como en `PaginaEvaluacion`.
  Los avisos (base nueva, guardado, error) quedan antes de la barra, como hoy.

### Cierres y cambios de nivel (criterios 182 a 185; DT-83)

Solo cambia el texto visible de tres enlaces: `{vigente ? 'Ver las clases afectadas' : 'Ver el detalle'}` en
`TarjetaDeCierre` y `Ver la ficha` en la `Tarjeta` de cambios de nivel. Sus `aria-label` no cambian. La «Pendiente» de
cambios de nivel pasa a `<Insignia color="ambar" latido>`.

### Pagos a entrenadores (criterios 186 a 188)

- Las sugerencias: `min-h-11 rounded-control border border-borde-suave bg-superficie px-3 text-sm font-semibold
  text-noche hover:bg-suave` (la regla global dibuja el anillo).
- `OpcionDeOrigen`: el patrón de tarjeta seleccionable de `PasoMes` (`has-[:checked]:border-aqua-profundo
  has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo`), con `has-[:disabled]:`
  en `desactivado` para el origen que no se puede elegir.
- `EstadoDeLaCaja`: `<Cargando texto="Consultando la caja…" rol={null} variante="linea" />` y el aviso con el patrón de
  información.

### Prueba general sin paleta (criterios 193 y 194; DT-76)

```
// @vitest-environment node
// raíz = fileURLToPath(new URL('.', import.meta.url))   → frontend/src
// archivos = recorrido recursivo con readdirSync(…, { withFileTypes: true }) de .ts, .tsx y .css, sin *.test.ts(x)
// relativa = path.relative(raíz, archivo).split(path.sep).join('/')
// REGLAS = [{ nombre, expresion (global), soloFueraDeEstilos?: true }, …]          ← las cinco del criterio 193
// EXCEPCIONES = [{ archivo: 'modulos/multimedia/reducirEnNavegador.ts', texto: "'#ffffff'", motivo: 'fondo del lienzo…' }]
// buscar(texto, relativa) → [{ regla, linea, coincidencia }] sin las excepciones
// it('lee el frontend'):   archivos.length >= 100, incluye 'estilos.css' y 'componentes/ui.tsx'
// it('cada regla encuentra su muestra mala'):  'bg-sky-700', 'text-white', '#0b7a7e', 'rounded-2xl', 'focus-visible:outline-2', …
// it('una muestra con tokens no da coincidencias'): 'bg-aqua-profundo text-sobre-aqua rounded-control shadow-tarjeta focus-visible:outline-3'
// it('ningún archivo usa la paleta por defecto'):  expect(todas las coincidencias).toEqual([])  ← el mensaje lista archivo:línea y el texto
// it('cada excepción sigue existiendo'):  cada excepción aparece en su archivo (si se borra el código, se borra la excepción)
```

La lectura es con `readFileSync(…, 'utf8')` y se parte por `\n` (con `\r?` para Windows). No depende de `git` ni de
herramientas de Unix.

### Verificación E2E (criterios 191, 197 a 200 y 203; DT-84)

- `diseno.spec.ts` suma `test.describe('021e: administración, configuración y ticket (criterios 191 y 197 a 200)')` con
  su `beforeAll`, que llama a `e2e/utilidades/sembrar-021e.ts`: una academia con planes, clases (una inactiva y otra
  con el entrenador inactivo, más inscritos en alguna para ver «Inscritos N / M»), códigos, un cierre vigente con
  clases afectadas y una recuperación, otro anulado, un cambio de nivel pendiente (recomendado por un entrenador por la
  API), un pago a entrenador vigente y otro anulado, un usuario inactivo y un pago en efectivo con su ticket.
- Por pantalla y ancho (360, 768 y 1280): `revisarZona` (axe con las reglas del criterio 199, 44 px, desborde,
  animaciones en curso con movimiento reducido y anillo de foco). Con cada diálogo del criterio 198 abierto, lo mismo
  sobre `[role="dialog"]`. «El aforo es menor que los inscritos» se abre con `page.route` sobre el `PATCH` de la clase,
  que responde 409 `AFORO_MENOR_QUE_INSCRITOS` con `{ inscritos: 28 }`; no llega al servidor.
- La grilla a 360 px: se pulsa cada día y la columna visible cambia; `revisarZona` con dos días distintos.
- El ticket en impresión: `emulateMedia({ media: 'print' })` a 302 y 794 px; se comparan los estilos calculados de
  `.ticket` y del `dl` con los valores del criterio 191, y el color del borde con el de un `div` de prueba con
  `border-color: oklch(70.4% 0.04 256.788)` agregado a la página.
- El `SelectorDeArchivo`: en el seguimiento (pendiente de pago), en una pantalla de recepción con `CampoFoto` y en la
  ficha del entrenador con «Subir fotos», Tab hasta el input y el `span` hermano tiene `outline-width` 3 px en aqua
  profundo; el input mide al menos 44 px. Se reutilizan siembras de la 021b, 021c y 021d si ya existen.

### Guía de uso (criterio 206; DT-85)

- La guía es un solo `docs/guia-de-uso/index.html` (con su `estilos.css`). Hoy tiene 88 «Panel → X» y describe el
  inicio con tarjetas (líneas 1204 a 1269, aprox.).
- El documentador reemplaza cada «Panel → X» por «Menú → {texto de la opción}» con el texto exacto de `opciones.ts`
  (por ejemplo, «Menú → Mi carnet»); en el celular la opción está en la barra inferior o en «Menú», y la guía lo dice
  una vez, en la introducción, no en cada paso.
- Corrige la descripción del inicio de cada rol (sin tarjetas), los textos de los tres enlaces del criterio 182 y 185
  y el control de archivo («Elegir imagen», «Elegir fotos», «Abrir la cámara»).
- No cambia lo que la guía dice que hace el sistema. Si encuentra una diferencia de comportamiento entre la guía y el
  sistema, la anota como pregunta en el PR, no la corrige por su cuenta.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-72.** `SelectorDeArchivo`: el input nativo transparente encima de un `span` decorativo, con el anillo en el `span` por `peer-focus-visible` | Un `<button>` que llama a `input.click()` con el input oculto | Un `button` nuevo rompe `PanelDelEntrenador.test.tsx`, que fija la lista exacta de botones de la ficha y prohíbe los que digan «subir»; además el input oculto no recibe el foco y las pruebas que usan `getByLabelText(…)` y `setInputFiles` sobre el input dejarían de encontrarlo o necesitarían otro camino |
| **DT-73.** El borde sale de `BASE_BOTON` y cada variante pone el suyo | Seguir con `!`; una base aparte solo para `peligro` | Sin dos utilidades del mismo grupo en una variante no hay conflicto de orden; una base aparte duplicaría 300 caracteres de clases |
| **DT-74.** `tarjeta-atencion` con selector doble sobre `tarjeta` | `ring-2 ring-atencion`; seguir con `!` | El anillo se suma a la sombra de `tarjeta` y no ocupa lugar, así que la tarjeta se vería distinta; el selector doble es el patrón de `destacada` |
| **DT-75.** El ticket con clases sueltas de tokens y un token propio para su borde punteado, sin la utilidad `tarjeta` | Usar `tarjeta`; usar `border-borde-campo` para el borde | `tarjeta` suma un borde de 1 px que la impresión no anula; otro gris cambiaría el ticket impreso (DR-8) |
| **DT-76.** Prueba general en Vitest (entorno `node`) que lee los archivos, con las cinco reglas del criterio 76 ampliadas y una lista cerrada de excepciones | Una regla de ESLint; un script aparte en `scripts/` | Vitest ya corre en la integración continua y en Windows sin configuración nueva; una regla de ESLint para clases dentro de cadenas necesita un complemento; un script aparte podría no correrse |
| **DT-77.** Tabla de traducción del puente a tokens por papel, no por valor | Reemplazar cada tono por el token del mismo valor | El puente asignaba valores, no papeles (por ejemplo, `slate-700` es `tinta-menu` por valor pero texto de cuerpo por papel); las entregas anteriores usaron `pizarra` para el texto secundario |
| **DT-78.** Cada `li` de las listas es la tarjeta, con entrada escalonada | Una tarjeta dentro de cada `li` | Las pruebas buscan textos con `closest('li')` y cuentan `listitem`; un nodo más no cambia eso, pero menos nodos es más simple y es lo que hicieron la 021b y la 021d |
| **DT-79.** Ancho amplio solo en clases | Ancho amplio en todas las listas | La grilla de siete días necesita el ancho; las listas de tarjetas se leen mejor en el ancho normal |
| **DT-80.** Configuración en dos columnas desde 768 px, con «Guardar cambios» en `BarraDeAcciones` | Una columna siempre; el botón al final sin pegarse | El formulario tiene varios grupos de campos, cada uno con su botón: en dos columnas se ve casi entero en una tablet; en el celular es largo y DR-5 pide el botón al alcance del pulgar |
| **DT-81.** Días con el nombre completo en una grilla de 4 columnas en el celular | `ESTILO_SEGMENTADO` con desplazamiento horizontal; seguir con «Lun» y excluir la regla | Con desplazamiento, el día de hoy puede quedar fuera de la vista; «Lun» no está contenido en «Lunes» y `axe` lo marca; «Miércoles» a 13 px cabe en una columna de 80 px |
| **DT-82.** El `aria-label` de cada clase suma al final su texto visible (PQ-E1) | Excluir la regla; nombre desde el contenido con textos ocultos | Ver PQ-E1: es la única opción que cumple WCAG 2.5.3 sin cambiar el `aria-label` que lee `Ocupacion.test.tsx` ni las expresiones de `Clases.test.tsx` |
| **DT-83.** En cierres y cambios de nivel cambia el texto visible, no el nombre accesible (PQ-E4) | Cambiar el `aria-label` | El nombre accesible lo leen pruebas protegidas (`cierres.spec.ts`, `recuperaciones.spec.ts`), que no se tocan; como DT-26 de la 021b |
| **DT-84.** Siembra propia del bloque E2E de la 021e por la API y `page.route` solo para el 409 del aforo | Sembrar una clase con más de 20 inscritos; probar ese diálogo solo con Vitest | Llenar una clase pide 21 inscripciones cobradas; el 409 simulado muestra el mismo diálogo y no llega al servidor |
| **DT-85.** La guía usa «Menú → {opción}» con los textos de `opciones.ts` y explica una vez dónde está el menú en cada ancho | Describir el camino en cada ancho en cada paso | 88 rutas con tres variantes harían la guía ilegible; la diferencia entre anchos es una sola regla |
| **DT-86.** El puente se borra al final (bloque 8), después de que la búsqueda del criterio 76 no encuentre nada en las pantallas | Borrarlo primero para ver qué se rompe | Con el puente borrado primero, todas las pantallas sin migrar se ven sin colores mientras dura la entrega y las capturas intermedias no sirven |

## Migraciones

- Ninguna de base de datos.

## Riesgos

- **Pruebas no protegidas que fijan estructura.** Las conocidas:
  - `Usuarios.test.tsx`: `findByText('Soto Rojas, Marta').closest('li')`.
  - `Planes.test.tsx`: `getAllByRole('listitem')[0]`, «Cargando planes…».
  - `Clases.test.tsx`: `toHaveTextContent` sobre los botones de clase, los encabezados con `hidden md:table-cell`, el
    grupo «Día de la semana» con botones «Lunes», «Martes» y «Miércoles» (nombre exacto), y las expresiones del
    `aria-label`.
  - `Ocupacion.test.tsx`: `toHaveTextContent('Inscritos 28 / 30')` y `aria-label` con «28 inscritos».
  - `Configuracion.test.tsx`: un único `status` al cargar, seis botones «Usar el valor por defecto».
  - `PagosEntrenadores.test.tsx`: `line-through` en el elemento del monto, `getAllByRole('listitem')`.
  - `Evaluaciones.test.tsx`: los hijos de las listas.
  - `Cierres.test.tsx`: un solo `article` en cierto estado.
  - `PanelDelEntrenador.test.tsx`: la lista exacta de botones de la ficha y los prohibidos.
  - E2E protegidas: `pagos-entrenadores`, `cierres`, `descuentos`, `recuperaciones`, `recuperaciones-agendadas`,
    `clases-recuperables`; y `multimedia` (`getByLabel('Subir fotos').setInputFiles`).

  Ante cualquier otra, se para (criterio 201).
- **El selector de archivo en Safari de iOS.** Un input transparente encima recibe el toque y abre el selector del
  sistema; es la técnica habitual, pero se revisa en el celular de Bryan. Si falla, el `span` se quita y el input vuelve
  a verse con un estilo propio (sin texto en español), y PQ-E3 vuelve a Bryan.
- **`axe` y el `aria-label` largo.** Si la unión de piezas no basta para `label-content-name-mismatch`, se ajusta la
  unión; si aun así falla, PQ-E1 vuelve a Bryan con la opción (B).
- **Barra pegada en configuración.** Con el teclado abierto en el celular, la barra puede tapar el campo enfocado; se
  mitiga con `scroll-padding-bottom` (DT-27) y `llevarALaVistaEnLaVentana` del marco (DT-71). Si la E2E del criterio
  197 la ve tapando, el botón queda al final del formulario sin pegarse.
- **Falsos positivos de la prueba general.** Cada uno se resuelve con una excepción con motivo, revisada por el revisor;
  ninguna excepción puede ser un estilo.
- **Guía de uso larga.** Son 88 rutas en un solo archivo HTML; el documentador trabaja por secciones y el revisor la
  compara con `opciones.ts`.
