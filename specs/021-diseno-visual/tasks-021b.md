# 021b · Tareas

Cada tarea indica su rol y los criterios de [`spec-021b.md`](spec-021b.md) que cubre. Entrega fuera de la ruta crítica:
no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Las tareas están partidas en dos PR (PQ-B3);
si Bryan prefiere uno solo, T13 a T15 se saltan y la revisión y el cierre se hacen una vez, en T25 a T27.

A cada rol se le pasan los criterios de su tarea y las secciones del plan que nombra; la spec entera la leen el
especificador y el revisor.

## Aprobación

- [x] T0 · responsable · Bryan responde PQ-B1 a PQ-B3 (o acepta las propuestas). Si cambia alguna, el especificador ajusta
  los criterios antes de T1.
- [x] T0b · orquestador · Confirmar DT-19 a DT-33 de `plan-021b.md` (o anotar el cambio) antes de T1. Confirmadas sin cambios por el orquestador el 08/12/2026.

## 021b-1 · Inicio, caja, pagos, ticket y solicitudes

### Capturas de antes

- [x] T1 · test-writer · `e2e/capturas/pantallas.ts`: estados nuevos del criterio 85 (inicio de recepción con datos;
  diálogos de cobrar en efectivo, ajustar monto, aprobar, rechazar, ver el comprobante y cerrar caja, abiertos por
  expresión sin confirmar) y, si hace falta, más datos en `e2e/capturas/sembrar.ts` (ingresos por los tres métodos,
  comprobantes y solicitudes en los tres estados activos). Sin ningún cambio visual en el commit (criterio 85).
- [x] T2 · tester · `npm run capturas -w @aquagestion/e2e -- antes-021b` sobre T1, en la rama sin cambios visuales;
  anotar dónde quedaron (no se versionan) y guardar la impresión del ticket de antes para comparar (criterios 69 y 85).

### Migración (frontend; tras cada bloque, las pruebas de la tabla «Orden de migración» del plan)

- [x] T3 · frontend · Bloque 1: `sumarMontos` y `parteDelTotal` en `lib/dinero.ts` con pruebas unitarias;
  `formatearFechaLarga` en `lib/fechas.ts` si hace falta (criterios 52, 54 y 84; DT-20).
- [x] T4 · frontend · Bloque 2: caja del día (`ResumenCaja` con «Caja del {fecha}» en `h2` y `MontoAnimado`,
  `ListaMovimientos` con `text-error`, `PaginaCaja`, `FormularioApertura`, `DialogoEgreso`, `DialogoCierre`,
  `DialogoReapertura`, `ResultadoDelCierre`), con `BarraDeAcciones` y su orden en el celular (criterios 61 a 63, 76 a
  80 y 82; DT-23 a DT-25, DT-27).
- [x] T5 · frontend · Bloque 3: historial y detalle de caja (`PaginaHistorialCajas`, `DetalleCaja`, `CierresDeLaCaja`),
  sin tocar textos, roles ni el lugar de botones y alertas de las pruebas protegidas de la 006 (criterio 64).
- [x] T6 · frontend · Bloque 4: inicio de recepción (`InicioDeRecepcion` y sus tres bloques en `PaginaPanel`), con la
  fecha de hoy, ancho amplio, carga sin `status`, error sin `alert` y sin choques de nombres (criterios 51 a 59; DT-19,
  DT-21).
- [x] T7 · frontend · Bloque 5: pagos (`PaginaPagos` con «Ver el comprobante» y la sacudida del rechazo,
  `DialogoAprobarPago` con el check, `DialogoRechazarPago`, `VisorComprobante`) (criterios 65 a 69; DT-26, DT-28, DT-29).
- [x] T8 · frontend · Bloque 6: ticket en pantalla (`PaginaTicket` sin tocar `TicketImpreso`, «Imprimir» en la barra de
  acciones) (criterio 69; DT-27, DT-31).
- [x] T9 · frontend · Bloque 7: solicitudes (`PaginaSolicitudes` con «Agregar la foto» y el latido de «En verificación»,
  sus cuatro diálogos con el check del cobro en efectivo, `DialogoFoto`, `CampoFoto`, `CapturaCamara`,
  `LineasDeDescuento`, `CampoCodigoDescuento`) (criterios 70, 71 y 76 a 82; DT-26, DT-29, DT-30).

### Pruebas

- [x] T10 · test-writer · Ajustar solo las tres pruebas no protegidas del criterio 83 (`MarcoPanel.test.tsx` líneas 378 a
  389, `Caja.test.tsx` línea 435, `FotoDelPanel.test.tsx` línea 354), cada una con un comentario «spec 021b, criterio
  83». Si otra prueba no protegida falla por la estructura nueva, parar y avisar al orquestador.
- [x] T11 · test-writer · Pruebas nuevas de Vitest (no protegidas) del criterio 84: `InicioDeRecepcion.test.tsx`
  (permisos, peticiones exactas, estados de la caja, sumas, topes, desglose, errores, sin datos personales ni el nombre
  repetido) y el `IconoResultado` al aprobar, al rechazar y en el cobro en efectivo de la solicitud, con un solo
  `status` en cada resultado.
- [x] T12 · test-writer · `e2e/pruebas/diseno.spec.ts`: bloque de la 021b con su siembra, para las pantallas de la parte 1
  (inicio, caja, historial, detalle, pagos, ticket, solicitudes; Admin y Secretaria donde aplica) y sus diálogos:
  `axe` con las reglas del criterio 81, 44 px, foco de 3 px, desborde a 360/768/1280, movimiento reducido (también tras
  aprobar un comprobante propio de la prueba) y la barra de acciones de la caja a 360 px (criterios 62 y 79 a 82).

### Capturas de después, revisión y cierre de la 021b-1

- [x] T13 · tester · `npm run capturas -w @aquagestion/e2e -- despues-021b-1`; comparar con las de antes las pantallas de
  la parte 1 y la impresión del ticket (debe ser idéntica) e informar al frontend lo que haya que corregir (criterios 69
  y 85).
- [x] T14 · orquestador, luego revisor y tester a la vez · `git diff` para confirmar que ninguna prueba protegida cambió
  y que las no protegidas solo cambian donde dice el criterio 83. Revisor: contra la spec y la guía, con la búsqueda de
  clases prohibidas en los archivos de la parte 1 (criterio 76; ver abajo). Tester: suite completa, E2E, lint, tipos y
  `npm run build`, una vez (criterio 83).
- [x] T15 · documentador · `docs/arquitectura.md` (inicio de recepción, sumas en céntimos, barra de acciones en el
  celular, pantallas que ya no usan el puente), `docs/guia-local-windows.md` y `README.md` (inicio sin tarjetas para
  Secretaria y Admin; «Ver el comprobante» y «Agregar la foto»), los dos textos en `docs/guia-de-uso/index.html`, tareas
  marcadas y último commit (criterios 60 y 86). El orquestador actualiza la nota de la 021 en `specs/backlog.md`.

## 021b-2 · Alumnos, mensualidades y clases particulares

### Capturas de antes

- [x] T16 · test-writer · `e2e/capturas/pantallas.ts`: resultados del buscador de alumnos (escribir el DNI sembrado y
  buscar) y, si hace falta, un alumno con fotos, recuperables y mensualidad para la ficha. Sin cambios visuales.
- [x] T17 · tester · `npm run capturas -w @aquagestion/e2e -- antes-021b-2` sobre `main` con la 021b-1 unida.

### Migración (frontend)

- [x] T18 · frontend · Bloque 9: `PaginaAlumnos` y `BuscadorDeAlumnos` (criterio 72).
- [x] T19 · frontend · Bloque 10: ficha del alumno con `VistaCarnet`, `QrDelCarnet`, `BotonDescargarPdf`, `SeccionFicha`,
  `DatosMedicos`, `AsistenciaDelMes`, `ListaDeAsistencia`, `SeccionMensualidad`, `ProgresoParaRecepcion`,
  `SeccionProgreso`, `CargaDelProgreso`, multimedia, recuperables y diálogos; ejecutar también las pruebas de
  `panel-alumno`, `panel-entrenador`, `carnet` y `evaluaciones` (criterio 73; DT-30, DT-33).
- [x] T20 · frontend · Bloque 11: mensualidades con el check de la renovación en efectivo (criterio 74; DT-29).
- [x] T21 · frontend · Bloque 12: clases particulares con el check del cobro (criterio 75; DT-29).

### Pruebas

- [x] T22 · test-writer · Vitest: `IconoResultado` en la renovación en efectivo y en el cobro de clase particular, con un
  solo `status` (criterio 84). Si una prueba no protegida falla por estructura, parar y avisar.
- [x] T23 · test-writer · `diseno.spec.ts`: las pantallas de la parte 2 (buscador con resultados, ficha, mensualidades,
  clases particulares) en el bloque de la 021b (criterios 79 a 82). Escrita. Las 3 pruebas que fallaban por defectos de la
  app (foco fuera de la ventana en la galería de la ficha a 768 y 1280 px y en «Cambiar horario» a 360 px) se corrigieron
  en 9c66678; `diseno.spec.ts` pasa 330/330.

### Capturas de después, revisión y cierre de la 021b-2

- [x] T24 · tester · `npm run capturas -w @aquagestion/e2e -- despues-021b-2`; comparar e informar (criterio 85).
- [x] T25 · orquestador · `git diff` de pruebas protegidas y no protegidas (criterio 83).
- [x] T26 · revisor y tester, a la vez · Revisión de la parte 2 con la búsqueda del criterio 76 sobre todos los archivos de
  la 021b; suite completa, E2E, lint, tipos y `npm run build`, una vez.
- [x] T27 · documentador · `docs/arquitectura.md` (pantallas de la parte 2 fuera del puente), tareas marcadas y último
  commit (criterio 86). El orquestador actualiza la nota de la 021 en `specs/backlog.md` (021b terminada).

## Búsqueda del criterio 76 (revisor)

Sobre los archivos de `plan-021b.md` de la parte que se revisa, sin contar las pruebas ni la función `TicketImpreso`, no
debe haber coincidencias de:

```
(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}
\b(bg|text|ring|border)-(white|black)\b
#[0-9a-fA-F]{3,8}\b|rgba?\(
rounded-(sm|md|lg|xl|2xl|3xl)\b|shadow-(sm|md|lg|xl|2xl)\b
focus-visible:outline-2\b|animate-pulse
```
