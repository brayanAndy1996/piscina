# 021 · Diseño visual, pantallas adaptables y animaciones

- **Historias y requerimientos:** RNF-01 (interfaz adaptable: PC para recepción, celular para alumnos y entrenadores),
  RNF-02 (el check verde de la asistencia en menos de 2 s), RNF-10 (Chrome, Edge, Safari y Firefox recientes), RNF-12
  (español, Lima, soles), HU-13 (carnet en el celular), HU-14 (check verde; alerta roja o amarilla), sección 2.1 (la
  matriz de permisos decide qué ve cada rol). D-14, D-22, D-25, D-27, D-29 y D-31.
- **Decisiones que esta historia respeta:** criterio 44 de la 005 (las páginas públicas no cargan recursos de otros
  dominios) y su prueba `index-html.test.ts`; criterio 45 de la 005 y 24 y 28 de la 003 (nombre y teléfono de la academia
  en la cabecera); criterio 27 de la 007a, DR-4 y DT-14 (impresión del ticket); criterio 48 de la 002 (menú según el
  rol); criterio 19 de la 011 y su equivalente de la 012 (paneles en solo lectura); las pruebas protegidas de la 006
  («Cerrar sesión» cancela las descargas).
- **Referencia aprobada por Bryan el 08/12/2026:** [`referencia/`](referencia/README.md). `Main.dc.html` es la guía de
  estilo (de ahí salen los valores exactos); `Recepcion.dc.html`, `Asistencia.dc.html` y `PanelAlumno.dc.html` son
  pantallas de muestra con datos inventados.
- **Ruta crítica:** no. Es apariencia. No cambia la API, los contratos, la base, los permisos ni la lógica de ninguna
  pantalla; el menú solo muestra u oculta según `MATRIZ_PERMISOS`, y la API sigue decidiendo.
- **Estado:** borrador del 08/12/2026. DR-1 a DR-8 son decisiones de Bryan; DR-9 a DR-19 esperan su respuesta (los
  criterios usan la propuesta como valor provisional). DT-1 a DT-18 están en [`plan.md`](plan.md).
- **Entregas (DR-9):** 021a base (detallada aquí); 021b recepción y caja; 021c celular del alumno, del entrenador y
  asistencia; 021d páginas públicas, ingreso y plataforma; 021e administración y configuración, y retiro del puente de
  paleta. Cada entrega siguiente se detalla en este archivo, en su sección, antes de implementarla, sin pasar de unas 800
  líneas por entrega (D-31).

## Objetivo

Que AquaGestión tenga una sola apariencia, clara y agradable, que se use igual de bien en la PC de recepción, en una
tablet y en el celular del alumno, del apoderado y del entrenador: la interfaz suave aprobada (aqua, azul noche, Plus
Jakarta Sans, toques neumórficos en botones y controles), un menú que se adapta al ancho y al rol, y animaciones cortas
que confirman lo que pasa (un pago aprobado, una asistencia marcada) sin estorbar a quien pidió menos movimiento. La 021a
pone la base: los tokens, los componentes compartidos, el marco con el menú adaptable, el marco público y las
animaciones; las entregas siguientes llevan cada pantalla a la guía.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: no hay pruebas protegidas nuevas ni ronda adversarial (CLAUDE.md, «Fuera de la ruta
crítica… apariencia de las pantallas»). Aun así, la historia toca pantallas de la ruta crítica (caja, cobros,
verificación, asistencia, entradas públicas), por eso estas reglas son obligatorias en todas las entregas:

- No cambia ninguna petición, respuesta, contrato, permiso ni regla. El marco no agrega peticiones a la API (criterio 21).
- Ninguna prueba protegida se modifica, borra ni debilita, y todas pasan (criterio 47).
- Las pruebas no protegidas no se modifican, salvo las que cada entrega nombra, con el motivo y sin quitar ninguna
  comprobación (criterio 47).
- Se conservan los roles, los nombres accesibles, los textos y la estructura de listas de cada pantalla.

Llevan _(prueba obligatoria)_ los criterios que lo dicen: pruebas de componentes con Vitest y E2E con Playwright, no
protegidas.

## Estado actual del frontend

- **Estilos.** Tailwind CSS v4 con `@tailwindcss/vite`. `frontend/src/estilos.css` solo tiene `@import 'tailwindcss'` y
  el bloque `@media print` del ticket. No hay tokens: unas 1 090 clases de color de la paleta por defecto (`sky-*` para
  la marca, `slate-*` para textos y bordes, `red`, `amber` y `emerald` para estados) en 139 archivos de 27 módulos. Hay
  una sola animación (`animate-pulse` en el QR que carga y en el inicio). La fuente es la del sistema.
- **Componentes.** `frontend/src/componentes/ui.tsx`: `ESTILO_BOTON` (`primario`, `secundario`, `peligro`), `Alerta`
  (`role="alert"`), `Aviso` (`role="status"`), `CampoTexto`, `CampoAreaTexto`, `CampoSelect`, `CampoCasilla`,
  `GrupoCasillas`, `Insignia` (`verde`, `ambar`, `gris`, `azul`, `rojo`) y `Modal` (diálogo con foco atrapado, Escape y
  clic en el fondo; ya sube desde abajo en el celular). shadcn/ui, que nombran D-25 y CLAUDE.md, no está instalado (DR-15).
  También `Telefono.tsx` (`TelefonoAcademia`) y `MarcoPublico.tsx`.
- **Marco con sesión.** `RutaConSesion` envuelve las rutas `/panel/*` y `/cambiar-clave` en `LayoutPanel`: una cabecera
  (`<header>`, la única `banner`) con «AquaGestión», el nombre de la academia y su teléfono (de `GET /api/mi-academia`),
  el botón «Cerrar sesión», el aviso de cambio de sesión y un `<main>` de `max-w-4xl`. No hay menú: la navegación son
  las tarjetas de `/panel` (`PaginaPanel`, `<nav aria-label="Opciones">` con `<ul>`), filtradas por permiso y alcance.
- **Marco público.** `MarcoPublico` (inscripción, consulta y seguimiento): cabecera con el nombre y el teléfono de la
  academia (`GET /api/a/{nombreCorto}`), o el mensaje de academia inexistente o suspendida. El ingreso de la academia,
  el de la plataforma, `/` y la página no encontrada tienen su propio `<main>` centrado.
- **Plataforma.** `PaginaAcademias` tiene su propia cabecera y «Cerrar sesión»; el Superadmin no usa `LayoutPanel`.
- **Listas y tablas.** Casi todos los listados son `<ul>`/`<li>` (las pruebas los buscan por `list` y `listitem`); la
  única tabla es `GrillaSemanal` (clases y horarios), con columnas `hidden md:table-cell` en el celular.
- **Formato.** Los montos se escriben `S/ 1,200.00` con `formatearSoles` de los contratos (lo comparten la API y el PDF).
  La referencia los dibuja como «S/ 1 240,00»: es ilustrativo (DR-19).

### Pantallas por rol y entrega

| Ruta | Pantalla (módulos) | Quién | Entrega |
| --- | --- | --- | --- |
| (marcos) | `LayoutPanel` y menú, carga de la sesión, `MensajeDePagina`, `RequierePermiso`, `MarcoPublico` | todos | 021a |
| `/panel` | Inicio: datos de la cuenta (`panel`) | con sesión | 021a; 021b y 021c lo llenan por rol |
| `/panel/solicitudes` | Solicitudes de inscripción: cobrar en efectivo, ajustar, código, cancelar (`solicitudes`) | Admin, Secretaria | 021b |
| `/panel/pagos`, `/panel/pagos/:id/ticket` | Pagos por verificar y ticket en pantalla (`pagos`) | Admin, Secretaria | 021b |
| `/panel/caja`, `/panel/cajas`, `/panel/cajas/:id` | Caja del día, historial y detalle (`caja`) | Admin, Secretaria (su caja) | 021b |
| `/panel/alumnos`, `/panel/alumnos/:id` | Buscador; carnet, ficha, mensualidad, progreso, fotos, recuperables (`alumnos`, `carnet`, `mensualidades`, `evaluaciones`, `multimedia`, `recuperables`, `foto`) | Admin, Secretaria | 021b |
| `/panel/mensualidades` | Mensualidades: renovar, cambiar horario (`mensualidades`) | Admin, Secretaria | 021b |
| `/panel/clases-particulares` | Clases particulares: cobrar, registrar; programar y autorizar (`clases-particulares`) | Admin, Secretaria | 021b |
| `/panel/asistencia` | Asistencia con lectora, cámara o búsqueda (`asistencia`) | Admin, Secretaria | 021c |
| `/panel` del alumno, `/panel/mi-carnet` | Panel del alumno y apoderado; mi carnet (`panel-alumno`, `carnet`, `evaluaciones`, `multimedia`, `recuperables`) | Alumno | 021c |
| `/panel/mi-horario`, `/panel/mis-alumnos/:id`, `…/evaluacion`, `/panel/mis-pagos` | Mi horario, ficha, evaluación, mis pagos (`panel-entrenador`, `evaluaciones`, `multimedia`, `pagos-entrenadores`) | Entrenador | 021c |
| `/`, `/a/:n/ingresar`, `/a/:n/inscripcion`, `/a/:n/solicitud`, `/a/:n/solicitud/:token`, `*` | Estado del sistema, ingreso, inscripción en pasos, consulta, seguimiento, no encontrada (`inicio`, `sesion`, `inscripcion`, `descuentos`, `seguimiento`, `foto`) | público | 021d |
| `/plataforma/ingresar`, `/plataforma/academias` | Plataforma (`plataforma`) | Superadmin | 021d |
| `/cambiar-clave` | Cambiar contraseña (`sesion`) | con sesión | 021d |
| `/panel/usuarios`, `/panel/restablecer` | Usuarios; restablecer contraseña (`usuarios`) | Admin; Secretaria restablece | 021e |
| `/panel/configuracion`, `/panel/planes`, `/panel/clases`, `/panel/descuentos` | Configuración, planes, clases y horarios, descuentos | Admin | 021e |
| `/panel/cierres`, `/panel/cierres/:id`, `/panel/cambios-de-nivel`, `/panel/pagos-entrenadores` | Días de cierre, cambios de nivel, pagos a entrenadores | Admin (cambios de nivel también Secretaria) | 021e |

No hay pantallas de reportes ni dashboard: son de la Fase 3 (backlog). Opciones del menú por rol hoy: Admin 18,
Secretaria 11, Entrenador 2 (Mi horario, Mis pagos), Alumno 1 (Mi carnet).

## Definiciones

- **Anchos.** Celular: menos de 640 px. Tablet: de 640 a 1023 px. PC: desde 1024 px. Son los cortes `sm` y `lg` de
  Tailwind (DT-13). Anchos de verificación: 360, 768 y 1280 px; los bordes 639/640 y 1023/1024 se comprueban en E2E.
- **Opciones del rol.** Las de `OPCIONES` (hoy en `PaginaPanel.tsx`) que el rol puede ver con `puede` y `alcanceDe`, en el
  mismo orden, con el mismo texto y la misma dirección. **Menú del rol:** «Inicio» más sus opciones.
- **Menú corto:** el rol tiene 4 opciones o menos (Entrenador, Alumno). **Menú largo:** más de 4 (Admin, Secretaria).
- **Control:** botón, campo, casilla con su etiqueta, enlace del menú y enlace suelto (fuera de un párrafo). Los enlaces
  dentro de un texto corrido (un teléfono en una frase) no son controles para el tamaño mínimo (excepción de WCAG 2.5.8).
- **Movimiento reducido:** el sistema operativo o el navegador piden `prefers-reduced-motion: reduce`, o la web no puede
  leer esa preferencia (por ejemplo, sin `matchMedia`).
- **Animación de una vez:** se ejecuta una vez al aparecer o al interactuar. **Bucle:** se repite mientras dura un
  estado (latido de lo pendiente, brillo del esqueleto, barrido del lector).
- **Puente de paleta:** redefinir en `@theme` los tonos `sky-*` y `slate-*` de Tailwind con los colores de la guía, para
  que las pantallas aún no migradas tomen la paleta sin tocarlas (DT-8). Se retira en la 021e.
- **Captura:** imagen PNG de una pantalla a un ancho dado, hecha con Playwright y datos inventados (criterio 46).

## Criterios de aceptación de la 021a

### A. Tokens, tipografía y base

1. **Tokens en `@theme`.** `frontend/src/estilos.css` define en `@theme` de Tailwind v4, con nombres en español, todos
   los valores de la guía. Ningún componente de la 021a escribe un color, una sombra o un radio sueltos: usa estos tokens.
   Colores (texto/fondo):
   - marca: aqua `#2EC4C6` (acentos, anillos, barras; nunca texto blanco encima), aqua profundo `#0B7A7E` (botón principal,
     enlaces, activo del menú), aqua oscuro `#08575A` (hover de enlaces y del botón principal);
   - texto: azul noche `#0F2A43` (títulos y texto principal), pizarra `#4A5D73` (secundario y ayudas), tinta del menú
     `#33475E`;
   - superficies: fondo `#EEF2F6`, superficie `#FFFFFF`, menú `#F4F7FA` (hover `#E4EAF1`), superficie suave `#F7F9FC`,
     destacada `#F7FBFC`, campo `#F4F7FA`, hundido `#E7ECF2`, separador `#E3E9F0`, borde suave `#DCE3EC`, borde de campo
     `#75869C`, desactivado `#E3E8EE` con texto `#5B6B80`, punto inactivo `#B7C3D1`, esqueleto `#E3E9F0` y `#F5F8FB`,
     lector `#13283D` con texto `#DDE7F0`;
   - estados (texto sobre fondo): éxito `#146B3A`/`#DFF5E9`; atención `#8A4B00`/`#FFF1D6`; error `#B42318` (texto y borde;
     `#A1221A` en insignias)/`#FDE4E2` (fondo de campo con error `#FFF7F6`); información `#1D4F91`/`#E4EDF9`; aqua
     `#0A6A6D`/`#DDF4F4` (por ejemplo «Caja abierta»);
   - radios: 12 px campos y botones, 20 px tarjetas, 24 px secciones grandes, 14 px marca, 999 px insignias;
   - sombras: tarjeta `6px 6px 16px rgba(150,166,190,.35), -6px -6px 16px #fff`; sección `8px 8px 22px
     rgba(150,166,190,.35), -8px -8px 22px #fff`; relieve `5px 5px 12px rgba(150,166,190,.5), -5px -5px 12px #fff`;
     primario `5px 5px 12px rgba(11,122,126,.3), -4px -4px 10px #fff`; hundido `inset 5px 5px 12px rgba(150,166,190,.5),
     inset -5px -5px 12px #fff`; campo `inset 2px 2px 5px rgba(150,166,190,.35)`; presionado `inset 3px 3px 7px
     rgba(150,166,190,.5), inset -3px -3px 7px #fff`; elevado `10px 12px 26px rgba(150,166,190,.45), -6px -6px 16px #fff`;
     menú activo `4px 4px 10px rgba(150,166,190,.4), -4px -4px 10px #fff`; barra inferior `0 -6px 18px
     rgba(150,166,190,.3)`;
   - curva `cubic-bezier(.2,.8,.2,1)` y las animaciones del criterio 35;
   - capas: contenido < barra inferior y menú < aviso de «Saltar al contenido» < fondo y panel del `Modal` (DT-14).

   No hay modo oscuro (DR-4), pero todo color sale de una variable, para poder agregarlo; `:root` declara
   `color-scheme: light` para que los controles nativos no se oscurezcan con la preferencia del sistema.
2. **Plus Jakarta Sans servida desde el mismo dominio.** La fuente se instala con `@fontsource-variable/plus-jakarta-sans`
   (pesos 400 a 800, `woff2`, `font-display: swap`, subconjuntos por `unicode-range`) y la empaqueta Vite. Ninguna página
   pide recursos a otro dominio: `index.html` no cambia sus recursos y la E2E del criterio 45 comprueba que ninguna
   petición de las pantallas de la 021a sale del origen. Respaldo: `system-ui, sans-serif`. La fuente se aplica en
   pantalla, no en la impresión (criterio 5; DR-6, DT-2). _(prueba obligatoria)_
3. **Escala tipográfica.** Título de página 22 px en celular, 28 px en tablet y 32 px en PC, peso 800 y `-0.02em`;
   sección 18 a 24 px y 700; tarjeta 18 px y 600; texto 16 px en celular y 15 px desde tablet; ayudas y etiquetas de
   campo 13 px y 500 a 600; menú 14 px y 600; barra inferior 12 px (600, la activa 800). Los campos usan 16 px en el
   celular, para que iOS no acerque la página al tocarlos. Los montos y las horas usan cifras de ancho fijo
   (`tabular-nums`). La 021a la aplica a sus marcos y componentes; cada entrega, a sus pantallas.
4. **Puente de paleta.** Los tonos `sky-*` y `slate-*` que usa el código se redefinen con colores de la guía (DT-8:
   `sky-50` es el fondo, `sky-700` el aqua profundo, `sky-800` el aqua oscuro, `sky-900` y `slate-900` el azul noche,
   `slate-600` la pizarra, `slate-300` el borde de campo…). Así, al terminar la 021a, ninguna pantalla conserva el azul
   cielo ni el gris pizarra de Tailwind, sin tocar los 27 módulos. Los colores de estado (`red`, `amber`, `emerald`) no
   se redefinen. Cada tono redefinido conserva un contraste AA con los fondos con los que se usa hoy (criterio 41).
5. **El ticket impreso no cambia (DR-8).** El bloque `@media print` de `estilos.css` queda igual, y la impresión del
   ticket muestra lo mismo que antes: solo el ticket, a todo el ancho del papel de 80 mm o en una columna de 80 mm al
   centro de una hoja A4, con la misma fuente y en negro. El marco, el menú, la barra inferior y los botones no se
   imprimen. Se comprueba con la captura de impresión del criterio 46, antes y después.

### B. Componentes compartidos

Los componentes de `ui.tsx` conservan sus nombres, sus propiedades, sus roles, sus atributos ARIA y sus textos; cambia su
aspecto. Los componentes nuevos se exportan desde `ui.tsx` o desde `componentes/` (DT-15).

6. **Botones (`ESTILO_BOTON`).** Alto mínimo 46 px, radio 12, texto 15 px y 600:
   - `primario`: fondo aqua profundo, texto blanco, sombra primario; hover aqua oscuro;
   - `secundario`: relieve (fondo `#EEF2F6`, texto azul noche, sombra relieve);
   - `peligro`: contorno de 1,5 px y texto error sobre superficie;
   - nuevo `icono`: 46 × 46 px en relieve, con el ícono en aqua profundo y nombre accesible obligatorio;
   - presionado (`:active`): se hunde (escala 0,97 y sombra presionado, 120 ms);
   - desactivado: fondo desactivado, texto `#5B6B80`, sin sombra, `cursor: not-allowed`, sin opacidad;
   - foco: el anillo del criterio 39.
7. **Campos.** `CampoTexto`, `CampoAreaTexto` y `CampoSelect`: alto mínimo 46 px (el área de texto, tres líneas), fondo
   campo, borde de 1 px `#75869C` siempre visible (DR-1), sombra campo, radio 12; etiqueta 13 px y 600 en azul noche;
   ayuda en pizarra; con error, borde de 1,5 px y fondo de error de campo, y el mensaje en error con 500. `CampoCasilla`
   y `GrupoCasillas`: casilla de 20 px con `accent-color` aqua profundo y etiqueta de al menos 44 px de alto; «Marcar
   todo» y «Quitar todo» como enlace en aqua profundo de 44 px. Siguen enlazados `label`, `aria-describedby` y
   `aria-invalid` como hoy.
8. **`Alerta` y `Aviso`.** Mismos roles (`alert` y `status`) y mismo contenido; `Alerta` con los colores de error y
   `Aviso` con los de atención, radio 12, borde de 1 px del color del texto al 30 %.
9. **`Insignia`.** Mismos colores de entrada, ahora con la guía: `verde` éxito, `ambar` atención, `rojo` error (texto
   `#A1221A`), `azul` información, `gris` pizarra sobre hundido; nuevo `aqua`. Radio 999, 12 a 13 px y 600 a 700. El
   texto lleva el significado: nunca solo el color. Propiedad opcional `latido` (criterio 35).
10. **`Modal`.** Igual que hoy: `role="dialog"`, `aria-modal`, título `h2` enlazado, foco en el primer control, foco
    atrapado, Escape y clic en el fondo para cerrar, foco devuelto al cerrar, `ancho` `normal` o `amplio`. En el celular
    es una hoja que entra desde abajo, de todo el ancho, con radio 24 arriba y alto máximo del 90 % de la pantalla; desde
    tablet aparece al centro con radio 24. Fondo azul noche al 50 % que aparece con un fundido. Queda por encima del menú
    y de la barra inferior. No tiene animación de salida: al cerrarse desaparece en el mismo momento que hoy.
11. **Superficies.** Utilidades o componentes `Tarjeta` (superficie, radio 20, sombra tarjeta), sección (radio 24, sombra
    sección), relieve y hundido, con borde transparente de 1 px para que se vean en el modo de alto contraste de Windows
    (`forced-colors`). Las tarjetas que se pueden pulsar se elevan al pasar el cursor (criterio 35).
12. **Carga con esqueleto.** `Esqueleto` (bloques con brillo, `aria-hidden`) y `Cargando` (el esqueleto más el texto de
    carga). `Cargando` conserva el texto exacto y el rol de cada uso de hoy («Cargando…», «Cargando la caja…», «Cargando
    planes…», con `role="status"` donde hoy lo hay y sin él donde hoy no lo hay); el texto puede quedar solo para lectores
    de pantalla. No hay círculos girando. La 021a lo usa en sus marcos; cada entrega, en sus pantallas.
13. **Íconos.** Un juego de íconos de trazo (DT-4) para el menú y los botones. Todo ícono decorativo lleva
    `aria-hidden="true"` y no agrega texto (sin `<title>`), para que el `textContent` y el nombre accesible de los botones
    no cambien. Un botón solo con ícono tiene nombre accesible.
14. **Anillo y barra de progreso.** `Anillo` (valor y total, por ejemplo clases usadas) y `BarraDeProgreso` (por ejemplo
    caja por método o avance de nivel): pista hundida, relleno aqua (o el color que se indique), y siempre el valor en
    texto (`8/12`, `70 %`); el SVG del anillo tiene `role="img"` y un nombre como «Usó 3 de 12 clases». Se llenan al
    aparecer (criterio 35).
15. **Monto que cuenta.** `MontoAnimado` muestra un monto (texto de la API, como `"1240.00"`) con `formatearSoles` y, al
    aparecer o al cambiar, cuenta hasta él en 500 ms. Cuenta en céntimos enteros, nunca con coma flotante sobre soles.
    Mientras cuenta, el número que se ve es `aria-hidden` y el valor final está para los lectores de pantalla; al
    terminar queda un solo elemento con el texto final, y en ningún momento hay dos elementos con ese texto. Con
    movimiento reducido muestra el valor final desde el primer dibujo. _(prueba obligatoria)_
16. **Confirmación y rechazo.** `IconoResultado` con `tipo` `exito` (círculo de éxito que aparece con un rebote y un check
    que se dibuja, 450 ms) o `error` (aspa, y el contenedor se sacude 400 ms). Son decorativos: el texto del resultado
    lleva el significado.
17. **Punto de latido.** Un punto aqua de 14 px que late, para marcar lo que espera atención, siempre junto a un texto.
18. **Barra de acciones.** `BarraDeAcciones` para los botones principales de una pantalla: en el celular queda fija abajo,
    sobre la barra inferior y al alcance del pulgar, con el contenido de la página despejado para que nada quede tapado;
    desde tablet vuelve a su lugar. No cambia el orden del DOM. La 021a la deja lista; las entregas la usan.

### C. Marco del panel y menú adaptable

19. **Estructura del marco.** `LayoutPanel` dibuja, en este orden del DOM: el enlace «Saltar al contenido» (visible solo
    con el foco, lleva a `main#contenido`, que recibe el foco con `tabIndex={-1}`); la cabecera `<header>` (la única
    `banner`); `<nav aria-label="Menú principal">` con el botón «Menú» (solo en menú largo, criterio 24), el enlace
    «Inicio» y `<nav aria-label="Opciones">` con las opciones del rol; el aviso de cambio de sesión y la alerta de cierre
    fallido, como hoy; y `<main id="contenido">`. El marco, cabecera y menú incluidos, no agrega encabezados, listas ni
    elementos de lista (los enlaces del menú van directo dentro de los `nav`: `Planes.test.tsx` y `Descuentos.test.tsx`
    cuentan los `listitem` de la página), `article`, regiones con nombre, campos, formularios ni elementos con
    `role="status"` o `role="alert"` permanentes (`Configuracion.test.tsx` busca un único `status`). _(prueba
    obligatoria)_
20. **Cabecera.** Contiene, en todos los anchos: la marca (criterio 31) con el nombre de la academia como texto propio
    (de `GET /api/mi-academia` o de la sesión, como hoy) y el teléfono con «Teléfono:» y su enlace `tel:` (como hoy, solo
    si hay teléfono); y el botón «Cerrar sesión». Desde tablet suma la ficha del usuario: iniciales (`aria-hidden`), primer
    nombre y primer apellido, y la etiqueta del rol. El botón «Cerrar sesión» es uno solo en el DOM, con `textContent`
    exacto «Cerrar sesión» (o «Cerrando…» mientras cierra), visible en todos los anchos y con el mismo comportamiento: las
    pruebas protegidas de la 006 pasan sin cambios. La cabecera no es fija al desplazarse. _(prueba obligatoria)_
21. **Sin peticiones nuevas.** El marco solo pide lo que pide hoy (`GET /api/mi-academia`, con la misma clave y la misma
    condición). El menú sale de `MATRIZ_PERMISOS`, sin consultar la API: no hay contadores ni estado de la caja en el
    menú ni en la cabecera. _(prueba obligatoria)_
22. **Contenido del menú.** «Inicio» lleva a `/panel`. `nav "Opciones"` contiene exactamente las opciones del rol, en el
    orden de `OPCIONES`, con su `href` y con el nombre accesible igual al texto de hoy («Solicitudes de inscripción»,
    «Pagos por verificar», «Alumnos y carnets», «Mensualidades», «Clases particulares», «Días de cierre», «Cambios de
    nivel», «Asistencia», «Mi carnet», «Mi horario», «Nueva inscripción», «Caja», «Pagos a entrenadores», «Mis pagos»,
    «Historial de caja», «Usuarios», «Restablecer contraseña», «Configuración», «Planes», «Códigos de descuento» y
    «Clases y horarios»). «Nueva inscripción» se abre en otra pestaña (`target="_blank"`, `rel="noopener noreferrer"`).
    Cada enlace del menú existe una sola vez en el DOM, en cualquier ancho: el cambio entre menú lateral, riel y barra
    inferior es de CSS y del estado abierto o cerrado, nunca una segunda copia. El de la página actual lleva
    `aria-current="page"` («Inicio» solo en `/panel`). _(prueba obligatoria, por rol)_
23. **PC (desde 1024 px).** Menú lateral fijo de unos 248 px, fondo menú, radio 24 y sombra sección: cada acceso con su
    ícono y su texto completo, 44 px de alto, radio 12; el activo en aqua profundo sobre superficie con sombra de menú
    activo y su punto aqua. La marca queda arriba, alineada sobre el menú, y la ficha del usuario y «Cerrar sesión», a la
    derecha. Si el menú no entra en el alto, se desplaza solo él. El botón «Menú» no se ve.
24. **Tablet (de 640 a 1023 px).** Riel lateral de íconos. Menú largo: el riel muestra «Inicio» y todas las opciones
    solo con ícono (nombre accesible completo y descripción emergente al pasar el cursor o con el foco) y, arriba, el
    botón «Menú» (`aria-expanded`, `aria-controls`), que despliega el riel con los textos sobre el contenido; se cierra con
    el mismo botón, con Escape (el foco vuelve al botón), al tocar fuera o al cambiar de página. Menú corto: el riel
    muestra cada acceso con su ícono y su texto corto debajo, sin botón «Menú».
25. **Celular (menos de 640 px).** Barra inferior fija de 76 px (más el margen seguro del equipo), fondo superficie suave
    y sombra de barra inferior, con los accesos en columnas iguales: ícono y texto corto de 12 px, el activo en aqua
    profundo con una marca aqua de 24 × 4 px. Menú corto: «Inicio» y todas las opciones. Menú largo: «Inicio», las tres
    opciones principales del rol (DR-14) y el botón «Menú», que abre una hoja sobre la barra con el resto de las opciones
    (se cierra como en el criterio 24). El contenido deja libre el alto de la barra para que nada quede debajo.
26. **Texto corto.** En el riel y en la barra inferior, el texto visible puede ser corto («Solicitudes», «Pagos»,
    «Alumnos», «Carnet», «Horario»), siempre contenido en el nombre accesible, que sigue siendo el texto completo en todos
    los anchos (WCAG 2.5.3). En el menú lateral de PC se ve el texto completo.
27. **Cambio de contraseña obligatorio.** Con `debeCambiarClave`, el marco no muestra el menú ni «Saltar al contenido»:
    la página no tiene ningún enlace (como hoy, prueba `Sesion.test.tsx`), solo la cabecera con «Cerrar sesión». El cambio
    voluntario (`/cambiar-clave` sin la marca) muestra el menú normal.
28. **Inicio (`/panel`) sin tarjetas (DR-13).** La página ya no dibuja la cuadrícula de tarjetas ni el aviso «Por ahora no
    hay más opciones…»: la navegación es el menú. Conserva el `h1` con el nombre, la lista de definición «Rol» y
    «Academia», el enlace «Cambiar contraseña» y, para el alumno, `PanelDelAlumno` tal como está. Se ve con la guía:
    sección destacada con el saludo y los datos de la cuenta.
29. **Ancho del contenido.** Las pantallas no migradas conservan una columna de contenido de 56 rem como máximo (como
    hoy), dentro del área que deja el menú; las entregas siguientes pueden pedir el ancho amplio para una pantalla (DT-9).
    Ningún ancho de la 021a produce desplazamiento horizontal (criterio 42).
30. **Impresión desde el panel.** Cabecera, menú, barra inferior, «Saltar al contenido» y avisos llevan `print:hidden`, y
    el área de contenido no deja márgenes del menú al imprimir (criterio 5).

### D. Marcos públicos y mensajes

31. **Marca de la academia (DR-3, DR-10).** `MarcaAcademia` muestra un distintivo genérico (cuadro de 38 a 44 px, radio 14,
    fondo aqua profundo, ícono de ola blanco, `aria-hidden`), el nombre de la academia y, debajo, «AquaGestión» en
    pizarra. Deja preparado el lugar del logo, que no se muestra en esta historia. El nombre aparece una sola vez en el
    marco.
32. **`MarcoPublico`.** Mismo comportamiento, textos y roles: cabecera (`banner`) con la marca y «Teléfono:» con su
    enlace; academia inexistente o suspendida con su mensaje; error con «Reintentar»; carga con esqueleto y el
    `role="status"` «Cargando…». Fondo de la guía, columna `normal` o `amplio` como hoy, sin menú.
33. **Mensajes de página.** La carga de la sesión (`RutaConSesion`, `role="status"` «Cargando…»), `MensajeDePagina` (sin
    sesión, academia suspendida, error con «Reintentar») y `RequierePermiso` («No tienes permiso para ver esta página»,
    «Volver al inicio») se ven con la guía, con los mismos textos, encabezados y roles.
34. **Teléfono.** `TelefonoAcademia` conserva «Teléfono:» y el enlace `tel:`; el enlace va en aqua profundo, subrayado.

### E. Animaciones

35. **Catálogo.** Las animaciones se definen una vez (CSS, DT-5) y las entregas las aplican:

    | Nombre | Qué hace | Duración y curva | Dónde (ejemplos) |
    | --- | --- | --- | --- |
    | entrar | sube 12 px y aparece | 450 ms, suave | secciones y tarjetas al cargar, filas nuevas |
    | escalonado | retraso de 50 ms entre hermanos, hasta 6 | — | indicadores, tarjetas, filas |
    | elevar | sube 3 px y sombra elevado al pasar el cursor | 200 ms | tarjetas que se pulsan |
    | presionar | escala 0,97 y sombra presionado | 120 ms | botones |
    | pop | escala de 0,6 a 1,08 y a 1 | 450 ms, suave | check de confirmación, insignia que cambia |
    | trazo | el check se dibuja | 450 ms, empieza a los 250 ms | confirmación |
    | sacudir | ±6 px a los lados | 400 ms | resultado rechazado |
    | llenar | anillo o barra de 0 a su valor | 500 ms (DR-12) | clases usadas, caja por método |
    | contar | número de 0 (o del valor anterior) al nuevo | 500 ms | totales de caja e indicadores |
    | hoja | entra desde abajo | 300 ms, suave | `Modal` en el celular, hoja del menú |
    | aparecer | escala 0,96 a 1 y fundido | 200 ms | `Modal` desde tablet |
    | latido | halo aqua que crece y se apaga | bucle de 1,8 s | lo pendiente |
    | brillo | brillo que recorre el esqueleto | bucle de 1,3 s | carga |
    | barrido | línea del lector que sube y baja | bucle de 2,4 s | cámara de asistencia (021c) |

    Toda animación de una vez dura entre 120 y 500 ms; los bucles solo marcan un estado que sigue (DR-12).
36. **Movimiento reducido.** Con movimiento reducido no se mueve, escala, sacude, late ni brilla nada: cada elemento
    aparece directo en su estado final, los totales muestran su valor sin contar y los bucles se detienen. Sin
    `matchMedia` (por ejemplo, en jsdom) cuenta como movimiento reducido. _(prueba obligatoria: Vitest con y sin la
    preferencia, y E2E con `reducedMotion: 'reduce'`, sin animaciones en curso en las pantallas de la 021a)_
37. **Las animaciones no cambian el comportamiento.** No desmontan ni vuelven a montar componentes (nada usa la ruta como
    `key` para animar un cambio de página), no retrasan la desaparición de un diálogo, aviso o fila, no cambian textos,
    roles ni nombres accesibles, y no bloquean la interacción: se puede pulsar un botón mientras su tarjeta entra.
    `elevar` solo actúa en equipos con cursor (la variante `hover` de Tailwind v4). El check de confirmación no demora el
    resultado: aparece junto con él (RNF-02).

### F. Accesibilidad, verificación y lo existente

38. **Contraste.** Texto normal 4,5:1 y texto grande 3:1 sobre su fondo real; bordes de campo, anillo de foco, íconos
    que son el único contenido de un control y la marca del acceso activo, 3:1 (WCAG 1.4.3 y 1.4.11). Pares comprobados en
    la guía: azul noche sobre fondo 13:1; pizarra sobre superficie 6,8:1 y sobre fondo 6,0:1; blanco sobre aqua profundo
    5,1:1; aqua profundo sobre superficie 5,1:1 y sobre fondo 4,6:1; borde de campo sobre campo 3,5:1 y sobre fondo
    3,3:1; insignias de éxito 5,8:1, atención 6,1:1 y error 6,3:1. El aqua `#2EC4C6` no lleva texto encima ni es el único
    indicador de nada (blanco sobre aqua 2,1:1). Los anillos y barras llevan su valor en texto, así que el relleno aqua no
    necesita 3:1. _(prueba obligatoria: `axe` sin fallas de `color-contrast` en las pantallas de la 021a)_
39. **Foco visible (DR-11).** Todo control muestra un anillo al recibir el foco con el teclado: 3 px en aqua profundo con
    2 px de separación (el aqua de la referencia no llega a 3:1). No hay `outline: none` sin reemplazo. _(prueba
    obligatoria: en E2E se recorre el marco con Tab en los tres anchos y cada elemento enfocado tiene anillo visible)_
40. **Tamaño táctil.** Todo control visible mide al menos 44 px de alto, y de ancho si es solo un ícono, también en PC
    (DR-5). Los 38 px de la referencia (acciones de fila, control segmentado) suben a 44. _(prueba obligatoria en E2E)_
41. **Contraste del puente.** Las capturas de todas las pantallas (criterio 46) se revisan con `axe` después del puente:
    las fallas de contraste nuevas que cause el puente se corrigen en el puente; las que ya existían quedan anotadas para
    la entrega de su pantalla.
42. **Sin desborde horizontal.** A 360, 768 y 1280 px, `document.documentElement.scrollWidth` no supera el ancho de la
    ventana en `/panel` de cada rol, en una página de contenido largo (`/panel/caja` o `/panel/solicitudes`), con el menú
    abierto en tablet y celular, y en el marco público. La E2E de la caja (`verificarSinDesplazamientoHorizontal`) y la
    de la plataforma siguen pasando. _(prueba obligatoria en E2E)_
43. **Modos del menú en los bordes.** A 639 px se ve la barra inferior y no el riel; a 640 y a 1023, el riel; a 1024, el
    menú lateral con textos y sin botón «Menú». _(prueba obligatoria en E2E)_
44. **Navegación con teclado y lector.** Con Tab se llega a «Saltar al contenido», a la cabecera, al menú y al contenido,
    en ese orden; Escape cierra el menú desplegado y devuelve el foco al botón «Menú»; el foco nunca queda detrás de la
    barra inferior ni en un acceso oculto de un menú cerrado (los accesos ocultos por CSS no reciben el foco).
    _(prueba obligatoria en E2E)_
45. **Sin recursos de otros dominios.** En las pantallas de la 021a, todas las peticiones del navegador van al mismo
    origen (fuente incluida). _(prueba obligatoria en E2E)_
46. **Capturas.** Un script de Playwright (`npm run capturas -w @aquagestion/e2e -- <etiqueta>`, en Node, también en
    Windows) siembra datos inventados y guarda una captura por pantalla del inventario y por ancho (360, 768 y 1280) en
    `e2e/capturas/salida/<etiqueta>/<pantalla>-<ancho>.png`, con las animaciones detenidas; más la vista de impresión del
    ticket. `e2e/capturas/salida/` está en `.gitignore`: las capturas no se versionan. Antes de tocar nada se hacen las
    de `antes` sobre `main`; al terminar cada entrega, las de `despues` (DR-18). No forman parte de la E2E de la
    integración continua.
47. **Lo existente sigue pasando.** La suite completa (Vitest, E2E, lint, tipos y `npm run build`) pasa. Las pruebas
    protegidas no cambian. Las no protegidas no cambian, salvo estas dos, que solo suman a su inventario los enlaces del
    marco nuevo y no quitan ninguna comprobación (el panel sigue en solo lectura y sin botones nuevos):
    - `frontend/src/modulos/panel-alumno/PanelDelAlumno.test.tsx`, «no tiene campos ni botones de edición…» (líneas
      405 a 411): la lista de `href` pasa de `['/cambiar-clave', '/panel/mi-carnet']` a `['#contenido', '/cambiar-clave',
      '/panel', '/panel/mi-carnet']` (el enlace «Mi carnet» se muda de la tarjeta al menú; se suman «Inicio» y «Saltar al
      contenido»). La lista de botones (`['Cerrar sesión']`) no cambia: el menú corto no tiene botón «Menú».
    - `frontend/src/modulos/panel-entrenador/PanelDelEntrenador.test.tsx`, «la ficha no tiene campos de texto…» (líneas
      520 a 525): la lista de `href` suma `'#contenido'`, `'/panel'`, `'/panel/mi-horario'` (el del menú, además del de
      «Volver a mi horario») y `'/panel/mis-pagos'`. La lista de botones no cambia.

    Si al implementar aparece otra prueba no protegida que fije la estructura vieja, se para y se avisa al orquestador,
    que la agrega aquí con su motivo antes de tocarla.
48. **Pruebas nuevas (no protegidas).** Vitest: el marco y el menú por rol (criterios 19 a 22 y 27: enlaces, orden,
    nombres, `aria-current`, un solo enlace por opción, botón «Menú» solo en menú largo con `aria-expanded` y Escape,
    ninguna petición nueva); `MontoAnimado` y el movimiento reducido (15 y 36); `Cargando` conserva texto y rol (12).
    Playwright: `e2e/pruebas/diseno.spec.ts` para los criterios 2, 36, 38 a 40 y 42 a 45 en `/panel` de Admin, Secretaria,
    Entrenador y Alumno y en el marco público, con `@axe-core/playwright`.
49. **Peso.** El JavaScript de la web no crece más de 20 KB comprimido con gzip (íconos importados uno a uno, sin
    librería de animaciones); la fuente son archivos `woff2` aparte, de los que el navegador baja solo los subconjuntos
    que usa. El tester informa el tamaño antes y después en la revisión.
50. **Documentación.** `docs/arquitectura.md` describe los tokens, los componentes compartidos, el marco y el menú, el
    puente de paleta y las reglas para migrar una pantalla (plan, «Cómo se migra una pantalla»); la nota de la 021 en
    `specs/backlog.md` registra el avance. Si Bryan aprueba DR-15, el orquestador ajusta D-25, CLAUDE.md y la estructura de
    carpetas de `arquitectura.md` (que hoy dice `componentes/ui/ shadcn/ui`).

## Entregas siguientes (alcance y criterios de alto nivel)

Reglas comunes, que cada entrega repite como criterios al detallarse: capturas `antes` y `despues` de sus pantallas;
cada pantalla usa tokens y componentes de la 021a en vez de clases `sky-*`/`slate-*` o colores sueltos; conserva textos,
roles, nombres accesibles, listas como listas (en PC pueden verse como filas de tabla con CSS, en el celular como tarjetas
apiladas) y la única tabla como tabla; sin desborde a 360, 768 y 1280 px; controles de 44 px; contraste AA con `axe`;
animaciones del catálogo con movimiento reducido; la suite pasa y cada prueba no protegida que se ajuste se nombra con su
motivo. Ninguna cambia la API: si una pantalla de la referencia necesita datos que la API no da, se queda fuera (DR-17).

### 021b · Recepción y caja

- **Pantallas:** inicio de la Secretaria y del Admin; caja del día con sus diálogos, historial y detalle; solicitudes con
  sus diálogos; pagos por verificar con aprobar, rechazar y el visor del comprobante; ticket en pantalla (la impresión no
  cambia); alumnos (buscador, carnet y ficha con sus secciones); mensualidades; clases particulares.
- **Criterios de alto nivel:** el inicio de recepción como en `Recepcion.dc.html`, con lo que ya dan las rutas existentes
  (DR-17); totales de caja que cuentan; barras de la caja por método que se llenan; latido en «Por verificar»; check al
  aprobar y sacudida al rechazar; listas con aspecto de tabla en PC y tarjetas en el celular; botones principales en la
  barra de acciones del celular; ancho amplio para el inicio.
- **Pruebas que probablemente se ajustan:** `Caja.test.tsx` línea 435 (`toHaveClass('text-red-800')`): o se conserva la
  clase o pasa a la del token de error, con su motivo.

### 021c · Celular del alumno, del entrenador y asistencia

- **Pantallas:** panel del alumno y apoderado (resumen, carnet destacado, anillo de clases usadas, asistencia del mes,
  progreso, fotos, recuperables y cierres); mi carnet; mi horario, ficha y evaluación del entrenador; mis pagos;
  asistencia con lectora, cámara o búsqueda.
- **Criterios de alto nivel:** el panel del alumno como en `PanelAlumno.dc.html` (anillo, calendario con color y texto,
  barra de nivel); la asistencia como en `Asistencia.dc.html` para quien hoy la registra, Secretaria y Admin (DR-16):
  barrido del lector, check que aparece con rebote para «Puntual» y «Tarde», sacudida y alerta roja o amarilla para lo
  rechazado (HU-14), en menos de 2 s (RNF-02); barra inferior del alumno con «Asistencia» y «Nivel» si Bryan lo aprueba
  (DR-14), lo que suma enlaces y ajusta otra vez el inventario de `PanelDelAlumno.test.tsx`.
- **Sin cambios de permisos:** el entrenador no escanea (DR-16).

### 021d · Páginas públicas, ingreso y plataforma

- **Pantallas:** `/` (estado del sistema); ingreso de la academia y de la plataforma; inscripción en pasos con su
  confirmación, el código de descuento y la foto; consulta y seguimiento con el comprobante y la foto; cambio de
  contraseña; página no encontrada; plataforma del Superadmin (academias y sus diálogos), con su propio marco sin datos
  de academias (D-29).
- **Criterios de alto nivel:** pasos de la inscripción con indicador de avance; formulario cómodo en el celular; estados
  de la solicitud con insignias de color y texto; ninguna página pública carga recursos de otro dominio ni muestra el
  token (criterio 44 de la 005); el seguimiento conserva `no-referrer` y su vista mínima.

### 021e · Administración, configuración y retiro del puente

- **Pantallas:** usuarios y restablecer contraseña; configuración; planes; clases y horarios (la grilla semanal);
  códigos de descuento; días de cierre y su detalle; cambios de nivel; pagos a entrenadores.
- **Criterios de alto nivel:** formularios de dos columnas desde tablet; la grilla semanal sigue siendo tabla, con un
  día a la vista en el celular; al terminar, ningún archivo de `frontend/src` usa clases de la paleta por defecto de
  Tailwind ni colores sueltos (una prueba lo comprueba) y el puente de paleta se retira.
- **Pruebas que probablemente se ajustan:** `Clases.test.tsx` líneas 250 a 257 (`hidden md:table-cell`) si cambia la
  forma de ocultar columnas; `PagosEntrenadores.test.tsx` líneas 237, 707 y 709 (`line-through`) no deberían cambiar.

## Casos límite

- Nombre de academia o de usuario muy largo: corta en varias líneas en la cabecera, sin empujar «Cerrar sesión» fuera de
  la pantalla a 360 px.
- 18 opciones del Admin en un riel o en una pantalla baja (celular apaisado): el menú se desplaza por dentro; la página
  no.
- Celular apaisado (menos de 640 px de alto): la barra inferior sigue fija y el contenido despejado.
- Zoom del navegador al 200 % en PC: el ancho útil pasa a tablet o celular y el menú cambia de modo; nada se corta.
  320 px (reflujo de WCAG 1.4.10) no es un ancho de verificación, pero no debe ocultar contenido.
- Teclado: con el menú desplegado, Tab recorre sus accesos; al cerrarlo, el foco vuelve al botón.
- Equipos táctiles sin cursor: no hay estados que solo aparezcan con el cursor (las descripciones emergentes del riel
  también salen con el foco y el nombre accesible no depende de ellas).
- Alto contraste de Windows (`forced-colors`): botones, campos y tarjetas conservan un borde visible.
- La fuente no carga: se ve con la del sistema, sin texto invisible (`swap`).
- Cambio de sesión en otra pestaña con el menú abierto: el aviso y la navegación a `/panel` funcionan como hoy; el menú se
  cierra y se recalcula con el rol nuevo.
- `StrictMode` en desarrollo (efectos dos veces): las animaciones y el conteo no se duplican ni se quedan a medias.
- Imprimir desde cualquier página del panel: no salen el menú ni la barra inferior (criterio 30).
- Un monto que cambia mientras cuenta: el conteo sigue hacia el valor nuevo y termina en él.

## Reglas de negocio aplicables

- Sección 2.1 y `MATRIZ_PERMISOS`: el menú muestra solo lo que el rol puede ver, con el alcance de hoy; la API decide.
- D-14: el panel del alumno y del apoderado sigue en solo lectura; el menú no agrega acciones.
- D-22: identidad genérica mientras no haya logo; el nombre y el teléfono salen de la configuración.
- D-29: el Superadmin no ve datos internos de ninguna academia; su marco no usa `LayoutPanel` ni el menú de academia.
- HU-14 y RNF-02: check verde al marcar, alerta roja (vencida o sin clases) o amarilla (fuera de horario o duplicada); la
  animación no demora el resultado.
- RNF-12: textos en español; montos con `formatearSoles` sin cambios (DR-19); fechas y horas como hoy.

## Contrato

- **Endpoints:** ninguno nuevo ni modificado. El marco usa `GET /api/mi-academia` como hoy; el marco público,
  `GET /api/a/{nombreCorto}` como hoy.
- **Eventos:** ninguno.
- **Permisos:** sin cambios. El menú usa `puede` y `alcanceDe` sobre `MATRIZ_PERMISOS` (`@aquagestion/contratos`).

## Cambios al modelo de datos

- Ninguno.

## Fuera de alcance

- Logo de la academia (DR-10) y color por academia (DR-3): otra historia.
- Modo oscuro (DR-4).
- Buscador de alumnos en la cabecera, contadores en el menú y estado de la caja en la cabecera, que aparecen en la
  referencia: piden datos al marco en cada página (criterio 21). Si Bryan los quiere, van en la 021b solo en el inicio de
  recepción, con las rutas existentes.
- Indicadores que necesiten rutas nuevas (dashboard de la Fase 3) (DR-17).
- Cambiar permisos, textos, el orden de las opciones del menú o el formato de montos y fechas.
- PDFs (carnet, cierre de caja) y correos: los genera la API y no cambian.
- PWA, íconos de la aplicación y pantalla de inicio (Fase 4).
- Interruptor (switch) de la guía: ningún formulario lo usa hoy; si una entrega lo necesita, su pista lleva borde de 3:1.

## Impacto en especificaciones anteriores

- **002, criterio 48 (inicio con menú según el rol):** el menú se muda de las tarjetas de `/panel` al marco, con el
  mismo filtro y el mismo `nav "Opciones"`.
- **003, criterios 24 y 28; 005, criterio 45:** nombre y teléfono siguen en la cabecera (`banner`), con la misma petición.
- **005, criterio 44:** la fuente se sirve desde el mismo dominio.
- **006, pruebas protegidas de «Cerrar sesión»:** un solo botón, mismo texto y comportamiento.
- **007a, criterio 27, DR-4 y DT-14:** la impresión del ticket no cambia (criterio 5).
- **011, criterio 19, y 012:** los paneles siguen en solo lectura; dos pruebas suman los enlaces del marco (criterio 47).
- **D-25 y CLAUDE.md (shadcn/ui):** ver DR-15.

## Riesgos aceptados

- **Aspecto mixto entre entregas.** Hasta la 021e conviven pantallas migradas y no migradas. El puente de paleta lo
  reduce: todas toman los colores de la guía desde la 021a.
- **El puente cambia el significado de `sky-*` y `slate-*`.** Es temporal, está comentado en `estilos.css` y lo retira
  la 021e con una prueba que impide volver a usarlos.
- **jsdom no aplica CSS.** Las pruebas de componentes ven el menú entero en cualquier ancho; los modos del menú, el
  desborde, el foco y el contraste se prueban en E2E con un navegador real.
- **La barra inferior fija puede tapar un elemento** al que Playwright quiere hacer clic a 360 px. Lo mitiga el espacio
  libre del criterio 25; las E2E de hoy corren a 1280 px salvo las dos de desborde.
- **El contraste de las sombras neumórficas no se mide con `axe`.** Los botones y tarjetas se identifican por su texto y
  su borde; los pares de color están calculados en el criterio 38.
- **La fuente suma peso** a la primera visita; se mitiga con `woff2`, subconjuntos y `swap`.

## Decisiones

Decisiones de Bryan del 08/12/2026, al aprobar la referencia:

- **DR-1.** Interfaz suave tipo dashboard con toques neumórficos solo en botones y controles; contraste WCAG AA en textos
  y controles; los campos llevan borde visible `#75869C`.
- **DR-2.** Colores: aqua `#2EC4C6` para acentos (nunca texto blanco encima), aqua profundo `#0B7A7E` para el botón
  principal y los enlaces, azul noche `#0F2A43` para el texto, pizarra `#4A5D73` para el secundario, fondo `#EEF2F6`,
  superficie `#FFFFFF`; éxito, atención, error e información según la guía.
- **DR-3.** Marca por academia: solo logo y nombre en esta historia; el color por academia, más adelante.
- **DR-4.** Sin modo oscuro, con los tokens como variables de `@theme` para poder agregarlo.
- **DR-5.** Todos los módulos en PC (desde 1024 px, menú lateral completo), tablet (640 a 1023, menú de íconos que se
  abre) y celular (menos de 640, barra inferior con 4 o 5 accesos según el rol, tablas a tarjetas apiladas, botones
  principales al alcance del pulgar). Controles de al menos 44 px.
- **DR-6.** Tipografía Plus Jakarta Sans (cómo se sirve: DT-2).
- **DR-7.** Animaciones en esta historia: entradas escalonadas, elevación al pasar el cursor, botones que se hunden,
  check de confirmación, sacudida en rechazo, anillos y barras que se llenan, esqueletos de carga, latido en lo
  pendiente, modales desde abajo en el celular y al centro en PC, totales que cuentan; de 120 a 500 ms; todas se apagan
  con `prefers-reduced-motion`.
- **DR-8.** El ticket impreso (`@media print`, 007a) no cambia.

Técnicas, para el orquestador: DT-1 a DT-18 en [`plan.md`](plan.md).

## Preguntas abiertas para Bryan

Cada una lleva la propuesta, que los criterios ya usan como valor provisional.

- **DR-9. ¿Cinco entregas?** La historia toca 27 módulos. **Propuesta:** 021a base; 021b recepción y caja; 021c celular
  del alumno, del entrenador y asistencia; 021d páginas públicas, ingreso y plataforma; 021e administración y
  configuración, y retiro del puente. La 021d va aparte porque son las entradas públicas, con muchas pruebas propias.
  **Alternativa:** cuatro, juntando 021d y 021e.
- **DR-10. ¿El logo entra en la 021?** D-22 dice que el logo sale de la configuración, pero no existe dónde guardarlo: la
  003 lo dejó para después (su DR-5) y no hay campo, subida ni dirección pública del logo. Agregarlo cambia la API, la
  base y una entrada pública, que esta historia no puede tocar. **Propuesta:** la 021 muestra el nombre con un distintivo
  genérico de AquaGestión y deja el lugar del logo listo; el logo va en una historia corta propia («022 · Logo de la
  academia», en parte crítica: subida de archivos, dirección pública y aislamiento), que se puede hacer en cualquier
  momento después de la 021a.
- **DR-11. ¿Qué color tiene el anillo de foco?** El aqua de la referencia no llega al 3:1 que pide AA (2,1:1 sobre blanco y
  1,9:1 sobre el fondo). **Propuesta:** anillo de 3 px en aqua profundo con 2 px de separación (5,1:1 y 4,6:1).
  **Alternativa:** doble anillo, aqua por fuera y aqua profundo por dentro.
- **DR-12. ¿Cuánto duran el anillo, la barra y los bucles?** Pediste de 120 a 500 ms, pero la referencia llena el anillo
  en 1,1 s y las barras en 0,8 a 0,9 s, y el latido, el brillo y el barrido se repiten cada 1,3 a 2,4 s. **Propuesta:**
  toda animación de una vez dura como mucho 500 ms (anillo y barra, 500 ms); los bucles quedan con su ritmo porque marcan
  un estado que sigue, y también se apagan con movimiento reducido.
- **DR-13. ¿El menú reemplaza las tarjetas del inicio?** Con el menú en todas las páginas, las tarjetas de `/panel`
  repetirían cada opción. **Propuesta:** el inicio deja las tarjetas; sus descripciones se pierden; el inicio queda con
  los datos de la cuenta hasta que la 021b (recepción) y la 021c (alumno y entrenador) lo llenen. **Alternativa:**
  conservar las tarjetas y ocultar el menú solo en el inicio (no coincide con la referencia).
- **DR-14. ¿Qué accesos tiene la barra inferior del celular?** **Propuesta:** Secretaria y Admin: Inicio, Solicitudes,
  Pagos (por verificar), Caja y «Menú» con el resto. Entrenador: Inicio, Horario y Pagos (mis pagos). Alumno y
  apoderado: Inicio y Carnet; en la 021c se suman «Asistencia» y «Nivel», que llevan a esas partes de su inicio. El orden
  del menú lateral no cambia.
- **DR-15. ¿Se adopta shadcn/ui?** D-25 lo nombra, pero no se instaló: las 20 historias usan componentes propios
  (`ui.tsx`). shadcn/ui trae Radix, que mueve los diálogos a otro lugar del documento y oculta el resto de la página a los
  lectores mientras hay uno abierto; eso cambia lo que ven cientos de pruebas existentes. **Propuesta:** no adoptarlo;
  seguir con componentes propios con la guía, sin librería de componentes; se anota el ajuste en D-25, CLAUDE.md y
  `arquitectura.md`. **Alternativa:** adoptarlo en una historia aparte, con el costo de revisar esas pruebas.
- **DR-16. ¿El entrenador marca asistencia?** La referencia muestra al entrenador escaneando QR, pero HU-14 y la matriz
  2.1 dan el registro de asistencia solo a la Secretaria y al Admin. **Propuesta:** la 021c aplica ese diseño a la
  pantalla de asistencia de la Secretaria y el Admin en celular o tablet; el entrenador no escanea. Si quieres que marque,
  es un cambio de permisos de la ruta crítica, en su propia historia.
- **DR-17. ¿Qué muestra el inicio de recepción?** La referencia tiene «Cobrado hoy», «Pagos por verificar»,
  «Solicitudes nuevas», «Asistencias hoy», «Caja de hoy por método» y «Clases de hoy», y esta historia no cambia la API.
  **Propuesta:** la 021b muestra solo lo que ya dan las rutas existentes (la caja del día, la bandeja de pagos, las
  solicitudes); lo que necesite una ruta nueva queda para el dashboard de la Fase 3. La spec de la 021b confirmará cuáles
  existen.
- **DR-18. ¿Cómo ves las capturas antes y después?** **Propuesta:** con `npm run capturas -w @aquagestion/e2e -- antes`
  en `main` y `-- despues` en la rama, en tu PC o en la nube; quedan en `e2e/capturas/salida/`, sin subirse al
  repositorio. **Alternativa:** que la integración continua las suba como artefacto del PR (cambia `ci.yml`).
- **DR-19. ¿Cambia el formato de los montos?** La referencia escribe «S/ 1 240,00»; el sistema escribe «S/ 1,240.00» con
  la función que comparten la web, la API y el PDF del cierre. **Propuesta:** no cambia; la 021 solo agrega las cifras de
  ancho fijo.
