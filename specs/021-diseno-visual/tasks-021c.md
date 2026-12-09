# 021c · Tareas

Cada tarea indica su rol y los criterios de [`spec-021c.md`](spec-021c.md) que cubre. Entrega fuera de la ruta crítica:
no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Las tareas están en un solo PR (PQ-C5); si
Bryan prefiere dos, ver «Si se parte en dos PR» al final.

A cada rol se le pasan los criterios de su tarea y las secciones del plan que nombra; la spec entera la leen el
especificador y el revisor.

## Aprobación

- [x] T0 · responsable · Bryan responde PQ-C1 a PQ-C5 (o acepta las propuestas). Si cambia alguna, el especificador ajusta
  los criterios antes de T1.
- [x] T0b · orquestador · Confirmar DT-35 a DT-55 (DT-53 a DT-55 tras el bloque E2E) de `plan-021c.md` (o anotar el cambio) antes de T1.

## Capturas de antes

- [x] T1 · test-writer · `e2e/capturas/pantallas.ts`: estados nuevos del criterio 118 (inicio del alumno con datos,
  inicio del entrenador con clases de hoy, «Mi horario» en «Semana» y con una clase desplegada, ficha con «Recomendar
  cambio de nivel» abierto, evaluación, «Mis pagos» con un pago cancelado y uno anulado, asistencia con resultados del
  buscador, con el resultado rojo, con el amarillo de `FUERA_DE_HORARIO` con «Autorizar» y con el diálogo «Autorizar
  asistencia fuera de horario» abierto sin enviar; «Mi asistencia» en el mes de la autorizada), abiertos por nombre o
  expresión; y, si hace falta, más datos en `e2e/capturas/sembrar.ts` (plan, sección «Verificación E2E»). Sin ningún
  cambio visual en el commit.
- [x] T2 · tester · `npm run capturas -w @aquagestion/e2e -- antes-021c` sobre T1, en la rama sin cambios visuales;
  anotar dónde quedaron (no se versionan) (criterio 118).

## Migración (frontend; tras cada bloque, las pruebas de la tabla «Orden de migración» del plan)

- [x] T3 · frontend · Bloque 1: `semanasDelMes` en `panel-alumno/calendario.ts` y `posicionDelNivel` en
  `evaluaciones/etiquetas.ts`, con sus pruebas unitarias (criterios 90, 91 y 117; DT-39, DT-47).
- [x] T4 · frontend · Bloque 2: inicio del alumno: `PanelDelAlumno` con secciones de la guía y entrada escalonada,
  `TarjetaDelCarnet`, anillo en «Mi mensualidad», `MisCierres`, `MisRecuperables`, `MisRecuperaciones`, `MisFotos`
  (criterios 87 a 89, 92, 93 y 109 a 111; DT-40).
- [x] T5 · frontend · Bloque 3: `CalendarioDelMes` (con la marca ámbar de la autorizada y su línea de leyenda) y la
  propiedad `calendario` de `ListaDeAsistencia` en `MiAsistencia`; `barraDeNivel` de `SeccionProgreso` en `MiProgreso`
  (criterios 90 y 91; DT-37, DT-38, DT-47, DT-51).
- [x] T6 · frontend · Bloque 4: accesos «Mi asistencia» y «Mi nivel» (`opciones.ts` con `ancla`, `Link` en
  `MenuPrincipal`, íconos en `iconos.tsx`), contenedores con `id` y `useFocoEnLaSeccion`; «Menú» a la izquierda en el
  celular en `estilos.css` (criterios 94 y 108; DT-35, DT-36, DT-50).
- [x] T7 · frontend · Bloque 5: `PaginaMiCarnet` (criterio 97).
- [x] T8 · frontend · Bloque 6: asistencia: `PaginaAsistencia` con el control segmentado y `TarjetaParaMarcar`,
  `LectorCamara` con el marco y la capa del barrido, `ResultadoAsistencia` con tokens, insignias e `IconoResultado` con su
  `key`; las piezas de la 020 (`AutorizacionFueraDeHorario`, `DialogoAutorizar` con las clases como tarjetas
  seleccionables, `MarcaFueraDeHorario`), solo sus clases; sin tocar la lógica de marcado ni la de autorizar (criterios
  102 a 107 y 120; DT-43 a DT-45, DT-48, DT-52).
- [x] T9 · frontend · Bloque 7: `InicioDelEntrenador` en `PaginaPanel` (criterios 95 y 96; DT-41).
- [x] T10 · frontend · Bloque 8: «Mi horario» (`PaginaMiHorario`, `ClasesDelDia`, `ClaseDesplegable`, `ListaDeLaClase`,
  `SemanaDelEntrenador`, `MisCierresDelEntrenador`, `MisRecuperacionesEnMisClases`, `MisClasesParticulares`) (criterio
  98).
- [x] T11 · frontend · Bloque 9: ficha del entrenador (`PaginaFichaDelEntrenador`, `AsistenciaDelAlumno`,
  `ProgresoDelEntrenador`, `DialogoRecomendarNivel`) y `PaginaEvaluacion` con `BarraDeAcciones` (criterios 99 y 100).
- [x] T12 · frontend · Bloque 10: `PaginaMisPagos` (criterio 101; DT-46).

## Pruebas

- [x] T13 · test-writer · Ajustar solo las cinco pruebas no protegidas del criterio 116 (`MarcoPanel.test.tsx` línea 53
  y líneas 378 a 392, `InicioDeRecepcion.test.tsx` líneas 256 a 263, `PanelDelAlumno.test.tsx` líneas 408 a 413,
  `diseno.spec.ts` líneas 715 a 725), cada una con un comentario «spec 021c, criterio 116» y sin quitar comprobaciones
  (DT-42). `FueraDeHorario.test.tsx` y `asistencia-otro-horario.spec.ts` (020) no se tocan. Si otra prueba no
  protegida falla por la estructura nueva, parar y avisar al orquestador.
- [x] T14 · test-writer · Pruebas nuevas de Vitest (no protegidas) del criterio 117: `InicioDelAlumno.test.tsx`,
  `AccesosDelAlumno.test.tsx`, `InicioDelEntrenador.test.tsx`, `ResultadoAsistencia.test.tsx` (o un archivo aparte de
  `Asistencia.test.tsx`; incluye el check tras «Autorizar y registrar» y el calendario con una autorizada) y, si T3 no
  las dejó completas, `calendario.test.ts` y `etiquetas.test.ts`.
- [x] T15 · test-writer · `e2e/pruebas/diseno.spec.ts`: bloque de la 021c con su siembra, para todas las pantallas de la
  entrega (Alumno, Entrenador, Admin y Secretaria en la asistencia) y sus diálogos: `axe` con las reglas del criterio
  114 (y los `incomplete` de «Mi horario»), 44 px y foco de 3 px, desborde a 360/768/1280, movimiento reducido (también
  con el resultado rojo a la vista), el resultado amarillo con «Autorizar» y su diálogo abierto sin enviar (lista o «No
  hay clases en curso…», según la hora), los cuatro accesos del Alumno a 360 px con el foco en la sección y fuera de la
  barra, y «Menú» a la izquierda de «Inicio» para el Admin a 360 px (criterios 108, 112 a 115 y 120).

## Capturas de después, revisión y cierre

- [x] T16 · tester · `npm run capturas -w @aquagestion/e2e -- despues-021c`; comparar con las de antes e informar al
  frontend lo que haya que corregir (criterio 118).
- [x] T17 · orquestador · `git diff` para confirmar que ninguna prueba protegida cambió, que las no protegidas solo
  cambian donde dice el criterio 116 y que en los archivos de la asistencia (también los de `fuera-de-horario/`) solo
  cambian clases, envoltorios visuales y la `key` del ícono (criterios 107, 116 y 120).
- [x] T18 · revisor y tester, a la vez · Revisor: contra la spec y la guía, con la búsqueda del criterio 109 (abajo) sobre
  los archivos de `plan-021c.md`, y los `incomplete` de `axe` en «Mi horario» anotados con su motivo (criterio 114).
  Tester: suite completa, E2E, lint, tipos y `npm run build`, una vez (criterio 116).
- [x] T19 · documentador · `docs/arquitectura.md` (inicios del alumno y del entrenador, accesos con ancla, calendario
  decorativo, barrido e ícono del resultado, pantallas que ya no usan el puente), `docs/guia-local-windows.md` y
  `README.md` (cómo se llega a las pantallas del alumno y del entrenador), tareas marcadas y último commit (criterio
  119). El orquestador actualiza la nota de la 021 en `specs/backlog.md` (021c terminada, deudas M3, `axe` de
  mi-horario, guías del inicio y `outline-2`/`text-white` cerradas).

## Búsqueda del criterio 109 (revisor)

La misma del criterio 76 de la 021b. Sobre los archivos de código de `plan-021c.md`, sin contar las pruebas, no debe
haber coincidencias de:

```
(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}
\b(bg|text|ring|border)-(white|black)\b
#[0-9a-fA-F]{3,8}\b|rgba?\(
rounded-(sm|md|lg|xl|2xl|3xl)\b|shadow-(sm|md|lg|xl|2xl)\b
focus-visible:outline-2\b|animate-pulse
```

`estilos.css` y `iconos.tsx` quedan fuera de la búsqueda: el primero define los tokens y el segundo solo reexporta
íconos.

## Si se parte en dos PR (PQ-C5)

- **021c-1 · Alumno, menú y asistencia:** T1 y T2 con las pantallas del alumno y de la asistencia; T3 a T8; T13 sin el
  ajuste de `InicioDeRecepcion.test.tsx` ni el del Entrenador en `MarcoPanel.test.tsx` (líneas 378 a 392); T14 sin
  `InicioDelEntrenador.test.tsx`; T15 con esas pantallas; T16 a T19 sobre esos archivos (etiquetas `antes-021c-1` y
  `despues-021c-1`).
- **021c-2 · Entrenador:** T1 y T2 con las pantallas del entrenador (`antes-021c-2`, sobre `main` con la 021c-1 unida);
  T9 a T12; los dos ajustes del criterio 116 que quedaron; `InicioDelEntrenador.test.tsx`; las pantallas del entrenador
  en el bloque de la 021c de `diseno.spec.ts`; T16 a T19 sobre esos archivos (`despues-021c-2`).

## Deudas menores al cerrar la 021c (T19)

No bloquean la entrega. El orquestador las recoge en la nota de la 021 de `specs/backlog.md`.

De la 021c:

- **(a) Carnet sin matrícula y con QR.** `TarjetaDelCarnet` (`frontend/src/modulos/panel-alumno/TarjetaDelCarnet.tsx`)
  dibuja el QR solo dentro del bloque de la matrícula: si `matricula` es `null` y el carnet trae QR, no se ve.
  `VistaCarnet` sí lo dibuja. El criterio 88 no lo pide, pero conviene que las dos tarjetas hagan lo mismo.
- **(b) Pruebas de `foco-a-la-vista.ts`.** `frontend/src/lib/foco-a-la-vista.test.ts` prueba solo
  `desplazamientoParaVerEntero`. Faltan pruebas de `llevarALaVistaEnLaVentana` (el `onFocus` de `LayoutPanel`) y de
  `alinearPorArribaEnLaVentana` (`panel-alumno/foco.ts`), que son las que mueven la ventana. Las E2E del bloque de la
  021c comprueban el resultado en el navegador, no cada función.
- **(c) Carga en frío de `/panel#mi-asistencia`.** `useFocoEnLaSeccion` lleva la ventana a «Mi asistencia» cuando el
  panel ya cargó. Si las secciones de encima (la tarjeta del carnet, «Mis datos», «Mi mensualidad», cierres,
  recuperables, recuperaciones, progreso y fotos) terminan de cargar después, empujan la sección hacia abajo. Safari no
  tiene *scroll anchoring* que lo corrija, así que la sección puede quedar fuera de la vista o bajo la barra. Se revisa
  en el celular de Bryan (`plan-021c.md`, «Riesgos», foco programático).

De entregas anteriores, no de la 021c (la 021c no las cambia):

- **(d) Ya existentes.** «Registrar asistencia» sigue activo en la búsqueda para un alumno con «No puede ingresar». El
  control nativo de «Subir fotos» muestra su texto en inglés. El nombre de la academia ocupa tres líneas en la cabecera
  a 360 px.
