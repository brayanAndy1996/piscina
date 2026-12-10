# 021 · Tareas

Cada tarea indica su rol y los criterios que cubre. Historia fuera de la ruta crítica: no hay pruebas protegidas nuevas
ni ronda adversarial (no hay `rondas.md`). Bryan aprobó DR-9 a DR-19 el 08/12/2026, todas con la propuesta, y los
criterios de la 021a ya las reflejan (DR-11 en el criterio 39, DR-12 en el 35, DR-13 en el 28, DR-14 en el 25, DR-15 en
el 50 y DT-3, DR-18 en el 46, DR-19 en el 3). Las entregas 021b a 021e se detallan en `spec.md` y aquí antes de empezar
cada una.

## 021a · Base

### Aprobación

- [x] T0 · responsable · Bryan aprobó DR-9 a DR-19 el 08/12/2026, cada una con la propuesta.
- [x] T0b · orquestador · Confirmar DT-1 a DT-18 (o anotar el cambio en `plan.md`) antes de T1. Confirmadas sin cambios por el orquestador el 08/12/2026.

### Capturas de antes

- [x] T1 · test-writer · `e2e/playwright.capturas.config.ts`, `e2e/capturas/pantallas.ts` (todas las pantallas del
  inventario), `capturas.spec.ts` y `ejecutar.mjs`; script `capturas` en `e2e/package.json`; `e2e/capturas/salida/` en
  `.gitignore`. Sin ningún cambio visual en el commit (criterio 46).
- [x] T2 · tester · Ejecutar `npm run capturas -w @aquagestion/e2e -- antes` sobre T1 y anotar en la nota de la 021 del
  backlog dónde quedaron (no se versionan). Medir el tamaño del `build` de la web (JS comprimido y archivos) como base
  del criterio 49. (Hecho: tamaño base del `build` de antes: `index.js` 1 505 223 B, `esm.js` 368 470 B, CSS 27 507 B.)

### Base visual

- [x] T3 · frontend · Dependencias `@fontsource-variable/plus-jakarta-sans` y `lucide-react`; `estilos.css` con tokens,
  animaciones, utilidades de superficie, capa base, movimiento reducido y el bloque de impresión intacto (criterios 1 a 3,
  5, 35 y 36; DT-1, DT-2, DT-5, DT-10, DT-13, DT-14, DT-18).
- [x] T4 · frontend · Puente de paleta: inventario de tonos `sky-*` y `slate-*`, tabla en `estilos.css` con el uso de cada
  uno, sin `slate-400` (criterio 4; DT-8).
- [x] T5 · frontend · `ui.tsx` con la guía: botones (con `icono`), campos, casillas, `Alerta`, `Aviso`, `Insignia` (con
  `aqua` y `latido`) y `Modal` (hoja en el celular, centro desde tablet, capas), sin cambiar propiedades, roles ni textos
  (criterios 6 a 10 y 39).
- [x] T6 · frontend · Componentes nuevos: superficies, `Esqueleto` y `Cargando`, íconos, `Anillo`, `BarraDeProgreso`,
  `MontoAnimado`, `IconoResultado`, `PuntoLatido`, `BarraDeAcciones`, `usePrefiereMenosMovimiento` y
  `retrasoEscalonado` (criterios 11 a 18 y 37).

### Marco y menú

- [x] T7 · frontend · `modulos/panel/opciones.ts` (`OPCIONES` con ícono, texto corto y principales; `opcionesDelRol`),
  `MenuPrincipal.tsx` y `LayoutPanel.tsx`: estructura, cabecera con la marca, el teléfono, la ficha del usuario y «Cerrar
  sesión», menú en PC, riel en tablet y barra inferior en el celular con los accesos por rol de DR-14, botón «Menú» solo
  en menú largo, sin menú en el
  cambio obligatorio, impresión (criterios 19 a 27 y 30; DT-6, DT-7, DT-14, DT-17).
- [x] T8 · frontend · Contexto del ancho de página y `PaginaPanel` sin tarjetas (criterios 28 y 29; DT-9).
- [x] T9 · frontend · `MarcaAcademia`, `MarcoPublico`, `TelefonoAcademia`, la carga de `RutaConSesion`,
  `MensajeDePagina` y `RequierePermiso` (criterios 31 a 34).

### Pruebas

- [x] T10 · test-writer · Ajustar solo las dos pruebas no protegidas del criterio 47 (`PanelDelAlumno.test.tsx` líneas
  405 a 411 y `PanelDelEntrenador.test.tsx` líneas 520 a 525), sumando los enlaces del marco, con un comentario que cite
  «spec 021, criterio 47». Si otra prueba no protegida falla por la estructura nueva, parar y avisar al orquestador.
- [x] T11 · test-writer · Pruebas de componentes nuevas (Vitest, no protegidas): marco y menú por rol, cambio obligatorio,
  sin peticiones nuevas, `MontoAnimado`, movimiento reducido y `Cargando` (criterio 48).
- [x] T12 · test-writer · `e2e/pruebas/diseno.spec.ts` con `@axe-core/playwright` (criterios 2, 36, 38 a 40 y 42 a 45;
  DT-12). Dos pruebas en rojo por un defecto real de la 021a: contraste del botón «Menú» desplegado a 768 px (4,22:1 en lugar de 4,5:1; ADMIN y SECRETARIA).
- [x] T13 · frontend · Ejecutar las pruebas de lo tocado (`frontend`, `diseno.spec.ts`, las E2E de caja y plataforma) y
  corregir hasta que pasen sin tocar más pruebas. (Hecho para `frontend` y las E2E de caja, plataforma y las demás que tocan el marco; `diseno.spec.ts` aún no existe: es de T12.)

### Capturas de después y contraste

- [x] T14 · tester · `npm run capturas -w @aquagestion/e2e -- despues`; `axe` sobre todas las pantallas capturadas
  (criterio 41) y la impresión del ticket antes y después (criterio 5). Informa al frontend lo que el puente haya bajado
  de AA y anota en el backlog lo que ya fallaba, por entrega.
- [x] T15 · frontend · Ajustar el puente con lo que informe T14 (criterio 41). (Hecho con los hallazgos de la revisión de la 021a: menú que reaparece abierto, foco detrás de la barra inferior, descripción emergente del riel con foco, alto del menú lateral, fondos sin herencia, tokens `sobre-aqua` y `esqueleto`.)

### Revisión y cierre

- [x] T16 · orquestador · `git diff` para confirmar que ninguna prueba protegida cambió y que las no protegidas solo
  cambian donde dice el criterio 47.
- [x] T17 · revisor y tester, a la vez · Revisión contra la spec, la guía y las convenciones (sin colores sueltos en los
  archivos de la 021a); suite completa, E2E, lint, tipos y `npm run build` (una vez en la entrega); tamaño del `build`
  frente a T2 (criterios 47 y 49).
- [x] T18 · documentador · `docs/arquitectura.md` (tokens, componentes, marco y menú, puente, cómo se migra una pantalla),
  nota de la 021 en `specs/backlog.md`, tareas marcadas y último commit (criterio 50). Por DR-15 (sin shadcn/ui), el
  orquestador ajusta D-25, CLAUDE.md y la estructura de carpetas de `arquitectura.md`.

## 021b · Recepción y caja

- [ ] Detallar criterios, pantallas y pruebas que se ajustan en `spec.md`, y sus tareas aquí, antes de empezar.

## 021c · Celular del alumno, del entrenador y asistencia

- [ ] Detallar criterios, pantallas y pruebas que se ajustan en `spec.md`, y sus tareas aquí, antes de empezar.

## 021d · Páginas públicas, ingreso y plataforma

- [ ] Detallar criterios, pantallas y pruebas que se ajustan en `spec.md`, y sus tareas aquí, antes de empezar.

## 021e · Administración, configuración y retiro del puente

- [ ] Detallar criterios, pantallas y pruebas que se ajustan en `spec.md`, y sus tareas aquí, antes de empezar.
- [x] 021e-T1 · frontend · Quitar `border-transparent` de la base de `ESTILO_BOTON` para `peligro` y dejar de usar `!` en su
  borde (desvío aceptado en la revisión de la 021b-1; ver `plan-021b.md`). Hecho en la 021e (criterio 163, DT-73).
- [x] 021e-T2 · frontend · Lo mismo con `border-2! border-atencion!` del aviso «mes terminado» en pagos. Hecho en la 021e
  (criterio 164, DT-74).
