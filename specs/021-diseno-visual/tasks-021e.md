# 021e · Tareas

Cada tarea indica su rol y los criterios de [`spec-021e.md`](spec-021e.md) que cubre. La entrega está fuera de la ruta
crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Las tareas van en un solo PR
(PQ-E2); si Bryan prefiere dos, ver «Si se parte en dos PR» al final.

A cada rol se le pasan los criterios de su tarea y las secciones del plan que nombra. La spec entera la leen el
especificador y el revisor.

## Aprobación

- [x] T0 · responsable · Bryan responde PQ-E1 a PQ-E4 (o acepta las propuestas). Si cambia alguna, el especificador
  ajusta los criterios antes de T1.
- [x] T0b · orquestador · Confirmar DT-72 a DT-86 de `plan-021e.md` (o anotar el cambio) antes de T1.

## Capturas de antes

- [x] T1 · test-writer · `e2e/capturas/sembrar.ts`, `pantallas.ts` y `capturas.spec.ts`: los datos y estados nuevos del
  criterio 204, abiertos por nombre o expresión y sin enviar:
  - los diálogos del criterio 198, capturados con `fullPage: false` (deuda menor de la 021d);
  - la sección «Registrar un cierre» abierta;
  - la grilla de clases a 360 px con otro día elegido;
  - el seguimiento con la sección del comprobante y la ficha del entrenador con «Subir fotos».

  El commit no lleva ningún cambio visual.
- [x] T2 · tester · `npm run capturas -w @aquagestion/e2e -- antes-021e` sobre T1, en la rama sin cambios visuales.
  Anotar dónde quedaron (no se versionan) (criterio 204).
  - Quedaron en `e2e/capturas/salida/antes-021e/` (git la ignora; con `_resumen.json`), 387 capturas: 61 de las nuevas
    de T1 en 21 pantallas (20 en los tres anchos y `clases-otro-dia` solo a 360 px) y el resto de las ya existentes.
  - Omitidas: `inscripcion-mes` en los tres anchos (3). La ventana de renovación no está abierta (el formulario no
    tiene el paso «¿Desde cuándo?» fuera de los últimos días del mes): deuda conocida de la 021d. Por eso la corrida
    termina con código 1; no es una falla de T1. Nada quedó sin sembrar (`sinSembrar` vacío).
  - Los diálogos de T1 llevan `fullPage: false` (campo `soloVentana` de `Pantalla`); `clases-otro-dia` usa `soloAnchos`.

## Migración (frontend; tras cada bloque, las pruebas de la tabla «Orden de migración» del plan)

- [x] T3 · frontend · Bloque 1, piezas compartidas (criterios 161 a 164; DT-72 a DT-74):
  - `SelectorDeArchivo` y los íconos de imagen y cámara en `iconos.tsx`;
  - `CampoFoto` y `SubirFotos` con el selector y los textos de PQ-E3, sin tocar su lógica (tarea 021e del PQ-D4);
  - `BASE_BOTON` sin borde y cada variante con el suyo; `peligro` sin `!` (tarea 021e-T1 de `tasks.md`);
  - `tarjeta-atencion` en `estilos.css` y en `PaginaPagos` (tarea 021e-T2 de `tasks.md`).
- [x] T4 · frontend · Bloque 2: usuarios y restablecer (criterios 165 a 169).
- [x] T5 · frontend · Bloque 3: configuración, con la grilla de dos columnas y la barra de guardar (criterios 168 y 170
  a 172; DT-80).
- [x] T6 · frontend · Bloque 4: planes y descuentos (criterios 173, 174, 180 y 181).
- [x] T7 · frontend · Bloque 5: clases, grilla, selector de día y formulario (criterios 175 a 179 y 181; DT-79, DT-81 y
  DT-82).
- [x] T8 · frontend · Bloque 6: días de cierre, detalle, formulario y diálogos (criterios 182 a 184 y 189; DT-83).
- [x] T9 · frontend · Bloque 7: cambios de nivel y pagos a entrenadores (criterios 185 a 189; DT-83).
- [x] T10 · frontend · Bloque 8 (criterios 190 a 192 y 194; DT-75 y DT-86):
  - `TicketImpreso` y `--color-borde-ticket`;
  - comprobar con la búsqueda del criterio 76 (abajo) que no queda nada en `frontend/src`;
  - borrar el puente de `estilos.css` y su comentario, sin nombrar tonos de la paleta en ningún comentario.

## Pruebas

- [x] T11 · test-writer · `frontend/src/sin-paleta-por-defecto.test.ts` (criterio 193; DT-76), con la lista cerrada de
  excepciones (una sola: `reducirEnNavegador.ts`) y las comprobaciones de que no pasa en vacío. Se escribe antes de T10
  y se confirma que falla por el puente y por los archivos sin migrar; con T10 hecho, pasa.
- [x] T12 · test-writer · Pruebas nuevas de Vitest (no protegidas) del criterio 202:
  - `SelectorDeArchivo.test.tsx`;
  - las clases de `ESTILO_BOTON.peligro` y de la tarjeta del mes terminado, sin `!`;
  - `GrillaDiseno.test.tsx`: los siete días con su nombre visible y `aria-pressed`; el `aria-label` de cada clase que
    empieza como hoy y contiene el texto visible;
  - los textos visibles de cierres y cambios de nivel como comienzo de su nombre accesible;
  - casos nuevos en `lib/foco-a-la-vista.test.ts` para `llevarALaVistaEnLaVentana` y `alinearPorArribaEnLaVentana`
    (deuda (b) de la 021c), sin tocar los de hoy.

  Las pruebas existentes no se tocan. Si una no protegida falla por la estructura nueva, parar y avisar al orquestador
  (criterio 201).
- [x] T13 · test-writer · `e2e/utilidades/sembrar-021e.ts` y el bloque de la 021e en `e2e/pruebas/diseno.spec.ts`
  (criterios 191, 197 a 200 y 203; DT-84):
  - `revisarZona` a 360, 768 y 1280 px en cada pantalla de la entrega y con cada diálogo del criterio 198 abierto;
  - «El aforo es menor que los inscritos» con `page.route` (409 simulado), cerrado con «Volver»;
  - la grilla a 360 px recorriendo los siete días;
  - la impresión del ticket a 302 y 794 px con los estilos calculados del criterio 191;
  - el `SelectorDeArchivo` en el seguimiento, en recepción y en la ficha del entrenador (anillo en el `span` y 44 px).

## Capturas de después, revisión y cierre

- [x] T14 · tester · `npm run capturas -w @aquagestion/e2e -- despues-021e`. Comparar con las de antes e informar al
  frontend lo que haya que corregir (criterio 204). Las de `ticket-impresion` deben verse iguales.
  - Capturas: 387 en `e2e/capturas/salida/despues-021e/` (git la ignora), las mismas que en `antes-021e`; omitidas las 3
    de `inscripcion-mes`, como antes (deuda de la 021d). La impresión del ticket se comprueba con estilos calculados en
    la E2E (criterio 191).
  - Revisión: sin hallazgos críticos ni altos. Cuatro menores, corregidos en el commit `bc198fc`.
- [x] T15 · orquestador · Comprobar con `git diff` (criterios 169, 172, 181, 189 y 201):
  - ninguna prueba, protegida o no, cambió (salvo las nuevas de T11 a T13 y los casos sumados a
    `foco-a-la-vista.test.ts`);
  - no cambiaron `backend/`, `packages/contratos/`, `frontend/index.html`, ni los `api.ts`, `hooks.ts`, `campos.ts`,
    `claves.ts`, mensajes, etiquetas y `formato.ts` de los módulos de la entrega, ni `foto/validacion.ts`,
    `multimedia/reducirEnNavegador.ts`, `lib/fechas.ts`;
  - el bloque `@media print` de `estilos.css` no cambió;
  - en las páginas, solo cambian clases, envoltorios visuales, componentes de presentación, la cola del `aria-label`
    de los botones de clase y los tres textos visibles de PQ-E4.
  - Resultado: sin cambios en `backend/`, `packages/contratos/` ni `frontend/index.html`; ninguno de los `api.ts`,
    `hooks.ts`, `campos.ts`, `claves.ts`, `mensajes.ts`, `etiquetas.ts` ni `formato.ts` cambió; pruebas protegidas
    intactas. La 021e tiene 21 commits desde `dfaa5b5` (sin contar 3 merges).
- [x] T16 · revisor y tester, a la vez.
  - Revisor: contra la spec y la guía de estilo; la prueba del criterio 193 en verde y su lista de excepciones; la
    guía de uso contra `opciones.ts`. Su resultado está en T14.
  - Tester: suite completa, E2E, lint, tipos y `npm run build`, una vez (criterio 201).
  - Resultado del tester: formato, lint, tipos y `npm run build` sin fallas; Vitest por proyecto, 12480 pasadas y 0
    fallas; E2E, 653 de 653; pruebas protegidas correctas. `backend-integracion` no terminó en la nube por límite de
    tiempo (6456 pasadas y 0 fallas hasta ahí): queda para la CI.
- [x] T17 · documentador · Último commit y tareas marcadas (criterios 205 y 206; DT-85). Hecho en el commit de cierre:
  - `docs/arquitectura.md`: sin puente, la prueba general y su excepción, `SelectorDeArchivo`, `tarjeta-atencion`,
    `--color-borde-ticket`; quitar lo que dice que queda para la 021e (líneas 1333, 1439 y 1441, aprox.);
  - `docs/guia-de-uso/index.html`: el inicio de cada rol sin tarjetas, «Menú → {opción}» con los textos de
    `opciones.ts`, los textos nuevos de los enlaces y del selector de archivo;
  - `docs/guia-local-windows.md` y `README.md`, si describen el aspecto de estas pantallas o los tres textos que
    cambian;
  - marcar 021e-T1 y 021e-T2 en `tasks.md`.

  El orquestador actualiza la nota de la 021 en `specs/backlog.md`: la 021 terminada (al unirse a `main`, ✅), y las
  deudas de la 021a que cierra (`label-content-name-mismatch` en clases y cierres, `outline-2`/`text-white`, guías).

## Búsqueda del criterio 76 (frontend en T10 y revisor)

Es la de la 021b, ahora sobre todo `frontend/src` sin las pruebas. Antes de borrar el puente no debe haber
coincidencias fuera de `estilos.css` (y en `estilos.css`, solo las del puente):

```
(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}
\b(bg|text|ring|border)-(white|black)\b
#[0-9a-fA-F]{3,8}\b|rgba?\(
rounded-(sm|md|lg|xl|2xl|3xl)\b|shadow-(sm|md|lg|xl|2xl)\b
focus-visible:outline-2\b|animate-pulse
```

Después de T10, la prueba del criterio 193 hace la misma búsqueda (ampliada) en cada ejecución de la suite.

## Si se parte en dos PR (PQ-E2)

- **021e-1 · Pantallas de administración:**
  - T1 y T2 con esas pantallas (`antes-021e-1`);
  - T4 a T9;
  - de T12, la grilla y los textos visibles;
  - de T13, esas pantallas y sus diálogos;
  - T14 a T17 sobre esos archivos (`despues-021e-1`), sin la guía de uso.
- **021e-2 · Piezas compartidas, ticket, puente, prueba general y guía:**
  - T1 y T2 con el selector de archivo, el ticket y los botones de peligro (`antes-021e-2`, sobre `main` con la 021e-1
    unida);
  - T3, T10 y T11;
  - de T12, el selector, los estilos sin `!` y `foco-a-la-vista`;
  - de T13, la impresión del ticket y el selector de archivo;
  - T14 a T17 (`despues-021e-2`), con la guía de uso y el cierre de la historia.

## Deudas que toca la 021e

- **021e-T1 y 021e-T2 (`tasks.md`, de la 021b).** Criterios 163 y 164.
- **PQ-D4 y deuda (d) de la 021c, control de archivo en inglés.** Criterios 161 y 162.
- **`label-content-name-mismatch` en clases y cierres (021a).** Criterios 177, 178, 182 y 185 (también cambios de
  nivel, que tenía la misma falla).
- **`focus-visible:outline-2` y `text-white` sueltos (021a).** Criterios 193 y 194, en todo el frontend.
- **Deuda (b) de la 021c, pruebas de `foco-a-la-vista.ts`.** Criterio 202.
- **Capturas de los diálogos con `fullPage: false` (deuda menor de la 021d).** Criterio 204.
- **Guías (021a): la guía de uso.** Criterio 206.

## Deudas que no toca la 021e

Quedan en la nota de la 021 en `specs/backlog.md` (el orquestador las conserva al cerrar la historia):

- **(a) de la 021c, QR del carnet sin matrícula.** Cambia lo que ve el alumno, no solo el aspecto.
- **(c) de la 021c, carga en frío de `/panel#mi-asistencia` en Safari.** Se revisa en el celular de Bryan.
- **(d) de la 021c, «Registrar asistencia» activo con «No puede ingresar».** Es comportamiento de la asistencia (ruta
  crítica): propuesta de pasarlo a una deuda de la 009 (asistencia).
- **(d) de la 021c, el nombre de la academia en tres líneas a 360 px.** Es del marco; se revisa con el logo (022).
- **M7 y M8 (021a).** Menores, sin cambio.
- **De la 021d:** `inscripcion-mes` con la ventana cerrada, el recorrido sin la cookie de recepción, `ancho="md"` de
  `TarjetaCentrada`, el artefacto de `sticky` en las capturas, la insignia «Llena» sin E2E y `npm test` de la raíz sin
  salida.
- **Backend, `backend/almacenamiento/academias` (revisión de la 021b-2).** No es de apariencia.
