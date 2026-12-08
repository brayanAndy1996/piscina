# 021 · Plan técnico

Historia fuera de la ruta crítica, en cinco entregas (DR-9). Este plan detalla la **021a**: tokens y fuente en
`estilos.css`, puente de paleta, componentes compartidos, marco con menú adaptable por rol, marco público, animaciones
base, capturas y verificación E2E. Solo frontend y E2E: no toca `backend/`, `packages/contratos/`, Prisma ni la API. Al
final, «Cómo se migra una pantalla» fija el método de la 021b a la 021e.

**Estado:** aprobado. Bryan decidió DR-9 a DR-19 el 08/12/2026, todas con la propuesta (`spec.md`, «Decisiones»); este
plan ya las aplica. DT-1 a DT-18 son decisiones técnicas que confirma el orquestador antes de T1 (`tasks.md`, T0).

## Módulos afectados (021a)

- `frontend/package.json`: dependencias `@fontsource-variable/plus-jakarta-sans` (OFL-1.1) y `lucide-react` (ISC).
- `frontend/src/estilos.css`: importaciones, `@theme` (tokens, animaciones, puente), `@utility` de superficies, capa
  base y movimiento reducido. **El bloque `@media print` del ticket no se toca.**
- `frontend/src/componentes/ui.tsx`: los componentes de hoy con la guía, `ESTILO_BOTON.icono`, `Insignia` con `aqua` y
  `latido`; sigue siendo el punto de importación (DT-15) y reexporta los nuevos.
- Nuevos en `frontend/src/componentes/`:
  - `iconos.tsx`: los íconos usados (importados uno a uno de `lucide-react`, siempre `aria-hidden`);
  - `carga.tsx`: `Esqueleto` y `Cargando`;
  - `progreso.tsx`: `Anillo` y `BarraDeProgreso`;
  - `animacion.tsx`: `usePrefiereMenosMovimiento`, `retrasoEscalonado`, `MontoAnimado`, `IconoResultado`,
    `PuntoLatido`;
  - `BarraDeAcciones.tsx`, `MarcaAcademia.tsx` y `superficies.tsx` (`Tarjeta`), si no basta con las utilidades.
- `frontend/src/modulos/panel/`: `opciones.ts` (nuevo: `OPCIONES` sale de `PaginaPanel.tsx` con `icono`, `etiquetaCorta`
  y `principalEnCelular`), `MenuPrincipal.tsx` (nuevo), `ancho.tsx` (nuevo: contexto del ancho de página, DT-9),
  `LayoutPanel.tsx` y `PaginaPanel.tsx`.
- `frontend/src/componentes/MarcoPublico.tsx`, `Telefono.tsx`; `frontend/src/modulos/sesion/RutaConSesion.tsx` (solo su
  `Cargando`), `MensajeDePagina.tsx` y `RequierePermiso.tsx`.
- Pruebas de componentes nuevas en `frontend/src/modulos/panel/` y `frontend/src/componentes/`; las dos pruebas del
  criterio 47.
- `e2e/package.json` (dependencia de desarrollo `@axe-core/playwright`, MPL-2.0; script `capturas`),
  `e2e/pruebas/diseno.spec.ts`, `e2e/playwright.capturas.config.ts`, `e2e/capturas/` (`pantallas.ts`,
  `capturas.spec.ts`, `ejecutar.mjs`) y `.gitignore` (`e2e/capturas/salida/`).
- `docs/arquitectura.md` (documentador; el ajuste por DR-15, sin shadcn/ui, lo hace el orquestador).
- No cambian: `frontend/index.html` (su prueba sigue igual), `frontend/vite.config.ts` (`node_modules` ya está en
  `fs.allow`, así que la fuente se sirve en desarrollo), los `api.ts`, `hooks.ts` y la lógica de cada módulo.

## Diseño

### `estilos.css` (criterios 1 a 5, 35 y 36)

```css
@import 'tailwindcss';
@import '@fontsource-variable/plus-jakarta-sans';

@theme {
  /* Guía de estilo de la 021 (specs/021-diseno-visual/referencia/Main.dc.html). Sin modo oscuro (DR-4): todo es variable. */
  --color-aqua: #2ec4c6;
  --color-aqua-profundo: #0b7a7e;
  --color-aqua-oscuro: #08575a;
  --color-noche: #0f2a43;
  --color-pizarra: #4a5d73;
  --color-fondo: #eef2f6;
  --color-superficie: #ffffff;
  --color-borde-campo: #75869c;
  /* … el resto de colores, radios (--radius-control, --radius-tarjeta, --radius-seccion, --radius-marca) y sombras
     (--shadow-tarjeta, --shadow-seccion, --shadow-relieve, --shadow-primario, --shadow-hundido, --shadow-campo,
     --shadow-presionado, --shadow-elevado, --shadow-menu-activo, --shadow-barra-inferior) del criterio 1 … */
  --ease-suave: cubic-bezier(0.2, 0.8, 0.2, 1);

  --animate-entrar: entrar 450ms var(--ease-suave) both;
  --animate-pop: pop 450ms var(--ease-suave) both;
  --animate-sacudir: sacudir 400ms ease-in-out both;
  --animate-hoja: hoja 300ms var(--ease-suave) both;
  --animate-aparecer: aparecer 200ms var(--ease-suave) both;
  --animate-latido: latido 1.8s ease-out infinite;
  --animate-brillo: brillo 1.3s linear infinite;
  /* … trazo, llenar-barra (scaleX), llenar-anillo (stroke-dashoffset desde una variable), barrido … */
  @keyframes entrar { from { opacity: 0; transform: translateY(12px); } }
  /* … */

  /* Puente de paleta (temporal: 021a a 021e, DT-8). Las pantallas no migradas toman la guía sin tocarlas. */
  --color-sky-50: #eef2f6;
  --color-sky-700: #0b7a7e;
  /* … tabla de DT-8 … */
}

@utility tarjeta { /* superficie, radio 20, sombra tarjeta, borde transparente de 1 px */ }
@utility seccion { /* … */ }
@utility relieve { /* … */ }
@utility hundido { /* … */ }

@layer base {
  :root { color-scheme: light; }
  /* Solo en pantalla: el ticket se imprime con la fuente de hoy (DR-8). */
  @media screen { html { font-family: 'Plus Jakarta Sans Variable', system-ui, sans-serif; } }
  body { background: var(--color-fondo); color: var(--color-noche); }
}

@media (prefers-reduced-motion: reduce) {
  *, ::before, ::after {
    animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
    transition-duration: 0s !important; scroll-behavior: auto !important;
  }
}

/* Impresión del ticket (spec 007a…): el bloque de hoy, sin cambios. */
@media print { … }
```

- Las animaciones solo definen el estado inicial (`from`): con duración 0 cada elemento queda en su estado final, que
  es su estilo normal. `fill-mode: both` evita el parpadeo antes del retraso escalonado.
- El anillo se llena con `stroke-dashoffset` desde una variable CSS (`--desde`) hasta el valor; la barra, con `scaleX`
  desde la izquierda.
- Si `@import` de la fuente en el CSS diera problemas con `@tailwindcss/vite`, se importa en `main.tsx` (las pruebas no
  cargan `main.tsx` ni el CSS, así que no cambian).

### Puente de paleta (criterio 4; DT-8)

Se inventarían los tonos usados (`rg -o "(bg|text|ring|border|outline|accent|divide|fill|stroke|file:bg|file:text)-(sky|slate)-[0-9]+" frontend/src`) y
se redefinen solo esos. Propuesta inicial:

| Tono | Pasa a | Uso típico hoy |
| --- | --- | --- |
| `sky-50` | `#EEF2F6` fondo | fondo de páginas y marcos |
| `sky-100` | `#DCE3EC` borde suave | anillo de tarjetas, fondo de botón de archivo |
| `sky-300` | `#2EC4C6` aqua | anillo de la clase activa de la grilla |
| `sky-700` | `#0B7A7E` aqua profundo | botón primario, selección, foco |
| `sky-800` | `#08575A` aqua oscuro | enlaces, títulos de tarjeta |
| `sky-900` | `#0F2A43` azul noche | títulos de páginas públicas |
| `slate-50` | `#F7F9FC` | fondos suaves |
| `slate-100` | `#E7ECF2` hundido | fondos de chips y del QR que carga |
| `slate-200` | `#E3E9F0` separador | separadores |
| `slate-300` | `#75869C` borde de campo | borde de los campos y botones hechos a mano |
| `slate-500` | `#5B6B80` | textos tenues |
| `slate-600` | `#4A5D73` pizarra | textos secundarios |
| `slate-700` | `#33475E` | textos de cuerpo |
| `slate-800`, `slate-900` | `#0F2A43` azul noche | textos principales |

- **`slate-400` no se redefine:** es el borde punteado del ticket impreso (DR-8).
- `red`, `amber` y `emerald` no se redefinen: ya cumplen AA y una prueba fija `text-red-800` (021b).
- Después del puente, la captura y `axe` de todas las pantallas (criterio 41): si un par del puente baja de AA, se ajusta
  el tono del puente; las fallas que ya existían se anotan para la entrega de su pantalla.
- Cada línea del puente lleva un comentario con su uso. La 021e lo borra y agrega una prueba (Vitest en entorno `node`,
  como `index-html.test.ts`) que falla si un archivo de `frontend/src` usa `sky-`, `slate-` u otro color de la paleta por
  defecto, o un color hexadecimal fuera de `estilos.css`.

### Componentes (criterios 6 a 18)

- `ESTILO_BOTON` sigue siendo un objeto de cadenas de clases; se suma `icono`. Presionar:
  `active:scale-[.97] active:shadow-presionado transition duration-[120ms]`. Foco (DR-11):
  `focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo`, igual en campos, enlaces
  del menú y tarjetas que se pulsan. Desactivado: `disabled:bg-desactivado disabled:text-texto-desactivado
  disabled:shadow-none`.
- `Modal`: misma lógica. El panel lleva `max-sm:animate-hoja sm:animate-aparecer` y el fondo un fundido; `z-60`. Sin
  animación de salida: el componente se desmonta como hoy.
- `Cargando({ texto, rol = 'status' | null, variante, textoVisible })`: con `rol="status"` envuelve todo en el mismo
  elemento con rol de hoy; el esqueleto va `aria-hidden`. Cada uso de hoy se reemplaza en la entrega de su pantalla,
  copiando su texto y su rol.
- `usePrefiereMenosMovimiento()`: `true` si no hay `window.matchMedia` o si `(prefers-reduced-motion: reduce)` coincide;
  escucha los cambios. Lo usa `MontoAnimado` (lo demás es CSS).
- `MontoAnimado({ monto })`: parsea el texto a céntimos enteros (`"1240.00"` → `124000`); con `requestAnimationFrame`
  interpola durante 500 ms desde el valor anterior (o 0), redondea a céntimos enteros y arma el texto con
  `formatearSoles`. Mientras cuenta: `<span aria-hidden>` con el valor en curso, que nunca es el final, más
  `<span class="sr-only">` con el final; en el cuadro final, un solo `<span>` con el final. Con movimiento reducido, un
  solo `<span>` con el final desde el inicio. Se cancela el cuadro pendiente al desmontar y al cambiar el monto
  (`StrictMode`).
- `retrasoEscalonado(i)`: `{ animationDelay: `${Math.min(i, 5) * 50}ms` }`.
- Íconos (DT-4), uno por opción en `opciones.ts`, por ejemplo: Inicio `House`, Solicitudes `ClipboardList`, Pagos por
  verificar `BadgeCheck`, Alumnos y carnets `IdCard`, Mensualidades `CalendarClock`, Clases particulares `UserRound`, Días
  de cierre `CalendarX`, Cambios de nivel `TrendingUp`, Asistencia `ScanLine`, Mi carnet `IdCard`, Mi horario
  `CalendarDays`, Nueva inscripción `UserPlus`, Caja `Wallet`, Pagos a entrenadores `HandCoins`, Mis pagos `Coins`,
  Historial de caja `History`, Usuarios `UsersRound`, Restablecer contraseña `KeyRound`, Configuración `Settings`, Planes
  `Layers`, Códigos de descuento `Percent`, Clases y horarios `CalendarRange`, Menú `Menu`, Cerrar sesión `LogOut`. El
  desarrollador confirma que existen en la versión instalada.

### Menú y marco (criterios 19 a 30; DT-6, DT-7, DT-17)

`opciones.ts`:

```ts
export interface Opcion {
  permiso: Permiso;
  alcance?: Alcance;
  texto: string;          // el de hoy: es el nombre accesible y lo usan las pruebas
  etiquetaCorta: string;  // visible en el riel y la barra inferior; contenida en `texto` (WCAG 2.5.3)
  icono: ComponenteIcono;
  principalEnCelular?: boolean; // Solicitudes, Pagos por verificar y Caja (DR-14)
  externa?: boolean;
  ruta: (nombreCorto: string) => string;
}
export const OPCIONES: readonly Opcion[] = [/* mismo orden que hoy */];
export function opcionesDelRol(rol: RolUsuario): Opcion[] { /* puede + alcanceDe, como hoy */ }
export const LIMITE_MENU_CORTO = 4;
```

Estructura (un solo árbol; las tres presentaciones son CSS):

```tsx
<div className="marco"> {/* grid: PC [248px 1fr]; tablet [76px 1fr]; celular una columna */}
  {!debeCambiarClave && <a href="#contenido" className="saltar">Saltar al contenido</a>}
  <header>{/* MarcaAcademia + TelefonoAcademia · ficha del usuario (sm+) · Cerrar sesión */}</header>
  {!debeCambiarClave && (
    <nav aria-label="Menú principal" data-largo={largo} data-abierto={abierto}>
      {largo && <button type="button" aria-expanded={abierto} aria-controls={idOpciones}>Menú</button>}
      <NavLink to="/panel" end>Inicio</NavLink>
      <nav id={idOpciones} aria-label="Opciones">
        {opciones.map((o) => <EnlaceDeMenu key={o.texto} opcion={o} />)}
      </nav>
    </nav>
  )}
  {/* aviso de cambio de sesión y alerta de cierre fallido, como hoy */}
  <main id="contenido" tabIndex={-1}><AnchoDePagina>{children}</AnchoDePagina></main>
</div>
```

- `EnlaceDeMenu`: `NavLink` (o `<a target="_blank" rel="noopener noreferrer">` si `externa`) con
  `<Icono aria-hidden />`, `<span aria-hidden="true" className="lg:hidden">{etiquetaCorta}</span>` y
  `<span className="max-lg:sr-only">{texto}</span>`. El nombre accesible es siempre `texto` (DT-17). Con el riel
  desplegado o en la hoja del celular, el texto completo se ve.
- Las opciones no principales llevan `data-secundaria`; en el celular, con el menú largo cerrado, se ocultan con
  `display: none` (no reciben foco); abierto, se muestran como hoja sobre la barra.
- Estado `abierto` en `MenuPrincipal`: se cierra al cambiar `location.pathname`, con Escape (devuelve el foco al botón),
  con `pointerdown` fuera del `nav` y al pasar a PC.
- PC: el `nav` es `sticky top-0` con alto de pantalla y desplazamiento propio. Celular: `fixed bottom-0 inset-x-0`,
  `z-30`, `padding-bottom: env(safe-area-inset-bottom)`; el `main` lleva `padding-bottom` del alto de la barra más ese
  margen.
- La cabecera ocupa las dos columnas en PC con su propia grilla (`[248px 1fr]`), para que la marca quede sobre el menú
  y la ficha y «Cerrar sesión» a la derecha. No hay `<h1>` en la cabecera: el nombre de la academia es un `<p>`, como hoy.
- Todo lo del marco fuera de `main` lleva `print:hidden`; en impresión la grilla pasa a una columna.
- `PaginaPanel` ya no usa `OPCIONES`: dibuja solo los datos de la cuenta y, para el alumno, `PanelDelAlumno`.

### Ancho de página (criterio 29; DT-9)

`AnchoDePagina` es un contexto con `'normal' | 'amplio'`. Por omisión, `main` centra una columna de `max-w-4xl` (56 rem,
como hoy). Una página migrada llama `useAnchoDePagina('amplio')` (que lo fija al montar y lo restablece al desmontar) para
usar todo el ancho del área de contenido. En la 021a ninguna página lo usa.

### Capturas (criterio 46; DT-11)

- `e2e/playwright.capturas.config.ts` reutiliza la configuración de `playwright.config.ts` (servidores, base de
  pruebas, Chromium) con `testDir: './capturas'`, sin reintentos ni reporte HTML.
- `e2e/capturas/pantallas.ts`: la lista del inventario de `spec.md` (nombre, ruta, rol y, si hace falta, cómo llegar a un
  estado: un diálogo abierto, el menú abierto). Cada entrega la completa con sus pantallas.
- `e2e/capturas/capturas.spec.ts`: siembra una academia con datos inventados (reutiliza `e2e/utilidades/` y
  `ayudas-caja.ts`), entra con cada rol y, por pantalla y ancho (360 × 780, 768 × 1024 y 1280 × 800), guarda
  `page.screenshot({ fullPage: true, animations: 'disabled' })` en `salida/<etiqueta>/<pantalla>-<ancho>.png`. El ticket
  se captura además con `page.emulateMedia({ media: 'print' })` a 302 px (80 mm) y a 794 px (A4).
- `e2e/capturas/ejecutar.mjs <etiqueta>`: valida la etiqueta (`[a-z0-9-]+`), la pasa por la variable de entorno
  `CAPTURAS_ETIQUETA` y ejecuta `playwright test -c playwright.capturas.config.ts` con `child_process.spawn`
  (`shell: process.platform === 'win32'`). Script: `"capturas": "node capturas/ejecutar.mjs"`.
- Las de `antes` se toman con la primera tarea, cuando la rama solo tiene el script y ningún cambio visual.

### Verificación E2E (criterios 2, 36, 38 a 40 y 42 a 45; DT-12)

`e2e/pruebas/diseno.spec.ts`, con una academia sembrada y un usuario por rol:

- Por rol (Admin, Secretaria, Entrenador, Alumno) y ancho (360, 768, 1280) en `/panel`, y en el marco público: sin
  desborde (`scrollWidth <= innerWidth`); `AxeBuilder` con la regla `color-contrast` sin violaciones (con
  `reducedMotion: 'reduce'` para no medir a mitad de una animación); todo control visible de al menos 44 px (botones,
  campos, `summary`, enlaces del menú y enlaces que no están dentro de un `p`; casillas por su `label`).
- Foco: con `Tab` se recorren el marco y el menú; cada `document.activeElement` tiene `outline-style` distinto de `none`
  y ancho de al menos 3 px; el primero es «Saltar al contenido».
- Menú largo: a 768 y a 360 se abre «Menú», no hay desborde, Escape lo cierra y el foco vuelve al botón.
- Bordes: a 639, 640, 1023 y 1024 px, qué presentación del menú está visible (criterio 43).
- Peticiones: `page.on('request')` registra que todas van al origen de la web (criterio 45).
- Movimiento reducido: con `reducedMotion: 'reduce'`, `document.getAnimations()` no tiene animaciones corriendo después
  de cargar.

### Cómo se migra una pantalla (021b a 021e)

1. Capturas `antes` de sus pantallas (si cambió algo desde la 021a).
2. Reemplazar clases `sky-*`, `slate-*` y colores sueltos por tokens, utilidades y componentes de la 021a; los títulos
   con la escala del criterio 3; los montos con `tabular-nums` (y `MontoAnimado` donde la spec de la entrega lo pida).
3. No cambiar textos, roles, nombres accesibles, `aria-*`, el orden de los controles ni la estructura de listas; las
   listas pueden verse como filas en PC (grilla CSS) y como tarjetas en el celular.
4. Cada «Cargando…» pasa a `Cargando` con su texto y su rol; cada grupo de botones principales, a `BarraDeAcciones` si la
   spec lo pide.
5. Ejecutar las pruebas del módulo; si una no protegida falla por estructura, parar y avisar (la spec la nombra).
6. Capturas `despues`, `diseno.spec.ts` ampliado con sus pantallas, y revisión de contraste.

### Multiplataforma (Windows)

- Las tres dependencias nuevas son JavaScript y archivos `woff2`, sin binarios por sistema operativo.
- `ejecutar.mjs` usa `node:path` y `spawn` con `shell` en Windows; ningún script usa sintaxis de variables de entorno de
  Unix ni `cp`, `rm` o `mkdir -p`. La carpeta de salida se crea con `fs.mkdirSync(..., { recursive: true })`.
- Las capturas y `diseno.spec.ts` corren igual en Windows con el Chromium de Playwright (guía de Windows). El trabajo
  `windows` de la integración continua ejecuta las pruebas unitarias nuevas, el formato, los tipos y la compilación.
- Finales de línea LF (`.gitattributes`), como todo el repositorio.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tokens en `@theme` de Tailwind v4, con nombres en español, y superficies con `@utility` | Un archivo de tokens en TypeScript o módulos CSS | Tailwind genera las utilidades desde los tokens y quedan como variables CSS: el modo oscuro y el color por academia serían solo otro juego de valores (DR-3, DR-4) |
| **DT-2.** Fuente con `@fontsource-variable/plus-jakarta-sans`, aplicada solo en pantalla | Google Fonts; pesos estáticos de `@fontsource` | Google Fonts carga recursos de otro dominio (criterio 44 de la 005, `index-html.test.ts`, una CSP con `font-src 'self'` y la privacidad del visitante). La variable es un archivo por subconjunto en vez de cinco. Solo en pantalla para no cambiar el ticket impreso (DR-8) |
| **DT-3.** Componentes propios en `componentes/`, sin librería de componentes (DR-15) | shadcn/ui con Radix | Radix lleva los diálogos a un portal y marca el resto con `aria-hidden`; cambiaría lo que ven las pruebas existentes y las 20 historias hechas |
| **DT-4.** `lucide-react`, importando cada ícono por su nombre | SVG propios; Heroicons | Trazo redondeado como la referencia, licencia ISC, sin peso extra por los íconos que no se usan, compatible con React 19 |
| **DT-5.** Animaciones con CSS (`@theme` y utilidades) más un hook para el conteo | `motion` (antes `framer-motion`) o `react-spring` | Todas las animaciones de la guía son de entrada, de estado o en bucle: CSS basta. Una librería suma unos 30 a 60 KB comprimidos y animaciones de salida que retrasarían el desmontaje que esperan las pruebas |
| **DT-6.** Un solo menú en el DOM, con tres presentaciones por CSS | Tres componentes elegidos con `matchMedia` | jsdom no tiene `matchMedia`; dos copias darían enlaces duplicados en pruebas y E2E (`getByRole` estricto); cambiar de componente al girar el celular perdería el foco |
| **DT-7.** «Inicio» dentro de `nav "Menú principal"` y fuera de `nav "Opciones"` | «Inicio» dentro de `nav "Opciones"`; «Inicio» fuera de los puntos de referencia | Las pruebas de `Carnet.test.tsx` y `Planes.test.tsx` fijan que `nav "Opciones"` tenga exactamente las opciones del rol; un enlace fuera de los puntos de referencia es peor para los lectores de pantalla |
| **DT-8.** Puente de paleta temporal para `sky-*` y `slate-*` (sin `slate-400`) | Dejar cada pantalla como está hasta su entrega; reemplazo masivo de clases en la 021a | Sin el puente, la aplicación mezcla dos paletas durante semanas; el reemplazo masivo toca 139 archivos de una vez, sin revisar cada pantalla |
| **DT-9.** Ancho de página con un contexto, por omisión el de hoy | Un ancho mayor para todas desde la 021a | Las pantallas no migradas están pensadas para 56 rem; estirarlas empeora formularios y listas |
| **DT-10.** Movimiento reducido con una regla CSS global y `usePrefiereMenosMovimiento` (sin `matchMedia` cuenta como reducido) | Solo la variante `motion-safe:` en cada clase | Una regla global no se olvida en ningún componente; sin `matchMedia` no hay animación de JavaScript y las pruebas de jsdom ven el valor final |
| **DT-11.** Capturas con una configuración aparte, fuera de la integración continua, y salida ignorada por git | Capturas dentro de la E2E de la CI; imágenes de referencia versionadas | Unas 90 capturas alargarían la CI; las imágenes pesan, cambian con cada entrega y el repositorio es público |
| **DT-12.** `diseno.spec.ts` con `@axe-core/playwright` y medidas propias | Lighthouse o pa11y | `axe` corre dentro de la misma prueba de Playwright, en Linux y Windows, sin otro servidor |
| **DT-13.** Cortes `sm` (640) y `lg` (1024) de Tailwind, sin redefinir | Cortes propios | Coinciden con DR-5; `md` (768) sigue disponible y lo usa la grilla de clases (`Clases.test.tsx`) |
| **DT-14.** Capas: contenido 0, menú y barra inferior 30, hoja del menú 40, «Saltar al contenido» 50, `Modal` 60 | El `z-10` del `Modal` de hoy | El `Modal` debe tapar la barra inferior fija |
| **DT-15.** `ui.tsx` sigue siendo el punto de importación; lo nuevo va en archivos de `componentes/` | Mover todo a `componentes/ui/` | Cambiaría las importaciones de más de cien archivos sin mejorar nada visible |
| **DT-16.** Ajustar las dos pruebas no protegidas del criterio 47, solo sumando los enlaces del marco | Ocultar el menú cuando no hay `matchMedia` (jsdom) | Sería código que se comporta distinto en las pruebas; las pruebas dejarían de ver el menú real |
| **DT-17.** Texto corto visible con `aria-hidden` y texto completo para lectores en el mismo enlace | `aria-label` con el texto completo | El resultado para el lector es el mismo, pero sin `aria-label` el texto completo sigue en el DOM y se ve en PC sin duplicar el enlace |
| **DT-18.** Borde transparente de 1 px en botones, campos y tarjetas | Nada | En el modo de alto contraste de Windows las sombras desaparecen; el borde transparente se pinta y el control se sigue viendo |

## Migraciones

- Ninguna de base de datos. Las «migraciones» de esta historia son de pantallas, una entrega por grupo («Cómo se migra
  una pantalla»).

## Riesgos

- **Redefinir colores por defecto en `@theme`.** Tailwind v4 lo admite con el mismo nombre de variable; se comprueba en
  el `build` que `bg-sky-700` salga con el valor nuevo. Si una clase con opacidad (`bg-sky-900/50`) se ve rara, se ajusta
  en el puente.
- **Orden de `@import` con `@tailwindcss/vite`.** Si la fuente no se resuelve desde el CSS, va en `main.tsx` (DT-2).
- **`axe` y las animaciones.** Medir a mitad de una entrada da falsos contrastes: `diseno.spec.ts` emula movimiento
  reducido para `axe`.
- **Barra inferior y clics de Playwright a 360 px.** El `main` deja libre el alto de la barra; si una E2E existente a 360
  px choca con la barra, se revisa el espacio, no la prueba.
- **Hover en pantallas táctiles.** La variante `hover:` de Tailwind v4 ya solo aplica con cursor; las descripciones
  emergentes del riel también salen con `focus-visible`.
- **El conteo y `StrictMode`.** El efecto se monta dos veces en desarrollo: cada `requestAnimationFrame` se cancela en la
  limpieza.
- **Inventario de pruebas.** Si otra prueba no protegida fija la estructura vieja, se para y se avisa (criterio 47).
