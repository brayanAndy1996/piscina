# 021d · Tareas

Cada tarea indica su rol y los criterios de [`spec-021d.md`](spec-021d.md) que cubre. La entrega está fuera de la ruta
crítica: no hay pruebas protegidas nuevas ni ronda adversarial (no hay `rondas.md`). Las tareas van en un solo PR
(PQ-D1); si Bryan prefiere dos, ver «Si se parte en dos PR» al final.

A cada rol se le pasan los criterios de su tarea y las secciones del plan que nombra. La spec entera la leen el
especificador y el revisor.

## Aprobación

- [x] T0 · responsable · Bryan responde PQ-D1 a PQ-D4 (o acepta las propuestas). Si cambia alguna, el especificador
  ajusta los criterios antes de T1.
- [x] T0b · orquestador · Confirmar DT-56 a DT-70 de `plan-021d.md` (o anotar el cambio) antes de T1.

## Capturas de antes

- [x] T1 · test-writer · `e2e/capturas/sembrar.ts` y `e2e/capturas/pantallas.ts`: los datos y estados nuevos del
  criterio 159, abiertos por nombre o expresión y sin enviar los diálogos:
  - cada paso de la inscripción, con «¿Desde cuándo?» si la ventana está abierta y «Apoderado» para un menor;
  - el resumen con un código aplicado y la confirmación;
  - el seguimiento en cada estado y la vista reducida de la consulta;
  - el ingreso con un error y cambiar contraseña en el modo obligatorio;
  - los diálogos de la plataforma.

  La siembra sigue DT-69 (plan, «Verificación E2E»). El commit no lleva ningún cambio visual.
- [x] T2 · tester · `npm run capturas -w @aquagestion/e2e -- antes-021d` sobre T1, en la rama sin cambios visuales.
  Anotar dónde quedaron (no se versionan) (criterio 159).

## Migración (frontend; tras cada bloque, las pruebas de la tabla «Orden de migración» del plan)

- [x] T3 · frontend · Bloque 1:
  - `Distintivo` y `TarjetaCentrada`;
  - `MarcaAcademia` con `Distintivo` y el mismo DOM;
  - `--alto-barra-inferior: 0px` en el contenido de `MarcoPublico`;
  - `TriangleAlert` en `iconos.tsx`.

  (Criterios 121, 122 y 132; DT-56, DT-57 y DT-61.)
- [x] T4 · frontend · Bloque 2: `/` (`Inicio.tsx`) y la página no encontrada (criterios 123 y 124; DT-68).
- [x] T5 · frontend · Bloque 3: ingreso de la academia, ingreso de la plataforma y `PaginaCambiarClave`. No se tocan
  hooks, API, mensajes, contexto, `RutaConSesion` ni los efectos de las páginas (criterios 125 a 128; DT-70).
- [x] T6 · frontend · Bloque 4: inscripción. No se toca la lógica de `PaginaInscripcion` ni `campos.ts`, `api.ts`,
  `hooks.ts`, `pasos/comun*`, `foto/*` ni `descuentos/*` (criterios 129 a 138; DT-58 a DT-63, DT-67).
  - `PaginaInscripcion`: cabecera, el indicador de avance (o `IndicadorDeAvance.tsx`), la tarjeta del paso con
    `entrar` y los botones en `BarraDeAcciones`.
  - Los siete pasos.
  - `CuadroDeMonto` sin `MontoAnimado`.
  - `ConfirmacionInscripcion` con `IconoResultado` y «Tu código» destacado.
- [x] T7 · frontend · Bloque 5: consulta y seguimiento. No se tocan `api.ts`, `hooks.ts`, los mensajes,
  `lib/estado-solicitud.ts` ni `index.html` (criterios 139 a 144; DT-64 y DT-65).
  - `presentacion-estado.ts`.
  - `VistaSeguimiento` con el borde, la insignia con ícono y «Ingresar con mi DNI» primario.
  - `PaginaConsultaSolicitud`, `PaginaSeguimiento`, `SeccionComprobante` y `SeccionFoto`.
- [x] T8 · frontend · Bloque 6: plataforma. No se tocan `api.ts` ni `hooks.ts` (criterios 145 a 148; DT-66).
  - La cabecera de `PaginaAcademias` y la lista con `Insignia` y entrada escalonada.
  - `DialogosAcademia`, `FormularioNuevaAcademia` y `DialogoAdministradores` (con sus formularios).

## Pruebas

- [x] T9 · test-writer · Pruebas nuevas de Vitest (no protegidas) del criterio 158: `Distintivo.test.tsx` (con la
  tarjeta centrada), `IndicadorDeAvance.test.tsx` (o un archivo aparte de `Inscripcion.test.tsx`),
  `ConfirmacionDiseno.test.tsx`, `EstadoSeguimiento.test.tsx` y `PlataformaPeticiones.test.tsx` (peticiones exactas del
  criterio 148). Las pruebas existentes no se tocan. Si una no protegida falla por la estructura nueva, parar y avisar
  al orquestador (criterio 157).
- [x] T10 · test-writer · `e2e/pruebas/diseno.spec.ts`: el bloque de la 021d con su siembra (DT-69), para todas las
  pantallas de la entrega y sus diálogos (criterios 152 a 156 y 158):
  - `revisarZona` a 360, 768 y 1280 px, con las reglas de `axe` del criterio 154;
  - cada paso de la inscripción, el resumen con código y la confirmación;
  - el seguimiento en cada estado alcanzado, con la búsqueda del token, la `meta` de `no-referrer` y el mismo origen;
  - el ingreso con un error y cambiar contraseña obligatorio;
  - los diálogos de la plataforma, abiertos sin enviar;
  - la inscripción a 360 px recorrida con Tab, sin que ningún control enfocado quede bajo la barra.

## Capturas de después, revisión y cierre

- [x] T11 · tester · `npm run capturas -w @aquagestion/e2e -- despues-021d`. Comparar con las de antes e informar al
  frontend lo que haya que corregir (criterio 159).
- [x] T12 · orquestador · Comprobar con `git diff` (criterios 128, 138, 144, 148 y 157):
  - ninguna prueba, protegida o no, cambió (salvo las nuevas de T9 y T10);
  - no cambiaron `backend/`, `packages/contratos/`, `frontend/index.html`, ni los `api.ts`, `hooks.ts` y mensajes de
    `sesion/`, `inscripcion/`, `seguimiento/` y `plataforma/`;
  - tampoco cambiaron `inscripcion/campos.ts`, `foto/*`, `descuentos/*`, `lib/estado-solicitud.ts` ni `RutaConSesion`;
  - en las páginas, solo cambian clases, envoltorios visuales y componentes de presentación.
- [x] T13 · revisor y tester, a la vez.
  - Revisor: contra la spec y la guía, con la búsqueda del criterio 149 (abajo) sobre los archivos de `plan-021d.md`.
  - Tester: suite completa, E2E, lint, tipos y `npm run build`, una vez (criterio 157).
- [x] T14 · documentador · Último commit y tareas marcadas (criterio 160).
  - `docs/arquitectura.md`: `Distintivo`, `TarjetaCentrada`, el indicador de avance, la barra de pasos en el marco
    público, la insignia con ícono del seguimiento y qué pantallas quedan en el puente (solo las de la 021e).
  - `docs/guia-local-windows.md` y `README.md`, si describen el aspecto de estas pantallas.

  El orquestador actualiza la nota de la 021 en `specs/backlog.md`: 021d terminada, y `outline-2` y `text-white`
  cerrados en sus pantallas.

## Búsqueda del criterio 149 (revisor)

Es la misma del criterio 76 de la 021b. Sobre los archivos de código de `plan-021d.md`, sin contar las pruebas, no debe
haber coincidencias de:

```
(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}
\b(bg|text|ring|border)-(white|black)\b
#[0-9a-fA-F]{3,8}\b|rgba?\(
rounded-(sm|md|lg|xl|2xl|3xl)\b|shadow-(sm|md|lg|xl|2xl)\b
focus-visible:outline-2\b|animate-pulse
```

`iconos.tsx` queda fuera de la búsqueda porque solo reexporta íconos.

## Si se parte en dos PR (PQ-D1)

- **021d-1 · Inscripción, consulta y seguimiento:**
  - T1 y T2 con esas pantallas (`antes-021d-1`);
  - de T3, solo la variable de `MarcoPublico` y `TriangleAlert`;
  - T6 y T7;
  - de T9, las pruebas del indicador, la confirmación y el seguimiento;
  - T10 con esas pantallas;
  - T11 a T14 sobre esos archivos (`despues-021d-1`).
- **021d-2 · Tarjeta centrada, ingresos, contraseña y plataforma:**
  - T1 y T2 con esas pantallas (`antes-021d-2`, sobre `main` con la 021d-1 unida);
  - el resto de T3, más T4, T5 y T8;
  - de T9, `Distintivo.test.tsx` y `PlataformaPeticiones.test.tsx`;
  - esas pantallas en el bloque de la 021d de `diseno.spec.ts`;
  - T11 a T14 sobre esos archivos (`despues-021d-2`).

## Deudas que toca la 021d

- **`focus-visible:outline-2` y `text-white` sueltos (021a).** Se cierran en las pantallas de la entrega (criterio 149).
  La 021e lo verifica en todo el frontend.
- **Fallas de `axe` previas.** El backlog no asigna ninguna a la 021d. Si aparecen al medir, se corrigen en la entrega
  (criterio 154).
- **Control nativo de archivo con texto en inglés (deuda (d) de la 021c).** No se toca en la 021d (PQ-D4). Pasa a la
  021e junto con «Subir fotos».
- **Guía de uso.** Se revisa al cerrar la 021e, como dice la nota de la 021.

## Deudas menores de la 021d

- Las capturas de la plataforma miden decenas de miles de px de alto porque la base de capturas acumula academias, y los diálogos quedan enterrados en medio; capturar los diálogos con `fullPage: false` o limitar la lista (`e2e/capturas/capturas.spec.ts`).
- `inscripcion-mes-*` no se captura cuando la ventana de renovación está cerrada; usar en `e2e/capturas/pantallas.ts` el mismo enrutado de dos meses (`conDosMeses`) que la E2E.
- El bloque E2E de la 021d mide las páginas públicas con la cookie de recepción en `/api/a/**` (`conCookieDeRecepcion` de `e2e/utilidades/sembrar-021d.ts`) para no gastar el límite por IP; ninguna prueba ve el estado 429 en pantalla. Dejar un recorrido sin cookie cuando el límite lo permita.
- `TarjetaCentrada` tiene `ancho="md"` que ninguna página usa (solo su prueba).
- Las capturas de página completa muestran la barra de pasos pegada a mitad de la página (artefacto de `sticky` en la captura, no un defecto).
- La insignia «Llena» del plan no tiene E2E: solo aparece tras un 409 `SIN_CUPO`.
- En este contenedor, `npm test` de la raíz (todos los proyectos de Vitest) quedó dos horas sin salida; la suite del frontend pasa sola (1804) y el CI corre la integración en tandas. Investigar si se repite.
