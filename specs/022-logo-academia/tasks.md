# 022 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Orden según el flujo de `CLAUDE.md`.

## Especificación y aprobación

- [x] T1 · especificador · `spec.md`, `plan.md`, `tasks.md` y `rondas.md`; backlog en 🟨 «spec por aprobar».
- [x] T2 · orquestador · Mostrar a Bryan el resumen y PQ-1 a PQ-7 en una sola tanda; anotar las respuestas como DR en
  `spec.md` (las anota el especificador) y decidir si la 022b entra.

## Entrega 022a

### Pruebas protegidas (en rojo)

- [x] T3 · test-writer · Integración contra PostgreSQL real de la tabla: RLS activada y forzada, políticas, privilegios
  de `aquagestion_app` (sin `DELETE`), `CHECK` de la clave y de las columnas en bloque, también con el dueño de las tablas
  (criterios 1 y 2).
- [x] T4 · test-writer · Integración de `PUT`, `DELETE` y `GET /api/configuracion/logo`: permisos por rol, Superadmin,
  cambio de contraseña pendiente, academia suspendida, origen de la academia (`?academiaId=`, cabeceras, A contra B),
  orden de comprobaciones, cuerpo no leído sin permiso, imágenes inválidas con sus bordes, recodificación (transparencia,
  EXIF y GPS, `tEXt`, ICC, PNG animado, orientación, bytes pegados al final), guardar primero y borrar después con un
  almacén que falla, concurrencia (dos primeras subidas, subida y quitar), auditoría, respuesta estricta y lo que no cambia
  (criterios 3 a 13).
- [x] T5 · test-writer · Integración de `GET` y `HEAD /api/a/{nombreCorto}/logo`: academia inexistente y suspendida (con y
  sin `If-None-Match`), sin logo, bytes exactos, recorridos y variantes de la dirección, consulta ignorada, otros
  métodos, cabeceras, `ETag` fuerte, 304, cambio y quitar, `ETag` de otra academia, límite de 120 por minuto con su
  contador propio, archivo ilegible y solo lectura (criterios 14 a 20).
- [x] T6 · test-writer · Unitarias de `recodificarLogo` y de que `recodificarImagen` devuelve lo mismo que antes
  (criterios 6 y 7).
- [x] T7 · tester · Confirmar que T3 a T6 fallan por la razón esperada (ruta inexistente, tabla inexistente, función
  inexistente). Commit «Pruebas protegidas (022): logo de la academia (en rojo)».

### Implementación

- [x] T8 · backend · `packages/contratos/src/logo.ts` (constantes, `logoAcademiaSchema`, `respuestaLogoSchema`) y su
  exportación (criterios 6, 11 y 13).
- [x] T9 · backend · Migración `logos_academia`, `PRIVILEGIOS_APP`, `scripts/lib/rol-app.mjs` y modelo de Prisma
  (criterios 1 y 2).
- [x] T10 · backend · `recodificarLogo` y la validación común con `recodificarImagen` (criterios 6 y 7; DT-3 a DT-5).
- [x] T11 · backend · Lector binario: `esSubidaDeLogo` con `CONFIGURAR_ACADEMIA`, y `noLeerCuerpoEn` (criterios 4 y 5).
- [x] T12 · backend · `LogoService` y `LogoController`: subir, quitar y leer, con transacciones, bloqueo, auditoría y
  borrado después de confirmar (criterios 4, 8 a 13; DT-6, DT-7, DT-13).
- [x] T13 · backend · Dirección pública, cabeceras, `ETag` y 304, regla `logo` de `LIMITES_PUBLICOS` y archivo ilegible
  (criterios 14 a 20; DT-2, DT-10, DT-11, DT-14). Commit de la parte del backend.
- [x] T14 · frontend · `Distintivo` con precarga y cuadro del logo, `MarcaAcademia`, `TarjetaCentrada`, versión en memoria;
  `LayoutPanel`, `MarcoPublico` y `PaginaIngresarAcademia` (criterios 24 a 29; DT-8, DT-9, DT-12).
- [x] T15 · frontend · `SeccionLogo` y `DialogoQuitarLogo` en Configuración, con sus mensajes (criterios 21 a 23).
- [x] T16 · frontend · Pruebas de Vitest (no protegidas) de T14 y T15: DOM sin logo igual al de la 021, logo cargado,
  dónde se ve y dónde no, peticiones del marco sin cambios, mensajes de la sección y `?v=` tras guardar o quitar
  (criterios 21 a 29). Commit de la parte de la web.
- [x] T17 · test-writer · E2E de Playwright del criterio 30 (subir, ver en la cabecera, la inscripción y el ingreso;
  quitar).

### Ataque y revisión

- [x] T18 · adversarial · Hasta 3 rondas sobre la 022a: subida (tipos disfrazados, SVG, políglotas, bombas de
  descompresión, metadatos), aislamiento (A contra B, la dirección pública como lector de otros archivos, recorridos),
  permisos (cada rol, Superadmin, contraseña pendiente, suspendida), concurrencia, caché y `ETag`, límite. Cada falla
  crítica o alta: criterio nuevo en `spec.md` (especificador), ronda en `rondas.md`, prueba en rojo (test-writer) y
  corrección. Medias y bajas: deuda en el backlog.
- [x] T19 · orquestador · `git diff` de las pruebas protegidas: ningún commit de implementación las tocó.
- [x] T20 · revisor · Revisión contra `spec.md` y las convenciones (en paralelo con T21).
- [x] T21 · tester · Suite completa, lint y tipos (criterio 36).
  Resultado local del tester: en verde format, lint, tipos, build, contratos, eslint, scripts, frontend, backend-unit,
  scripts-integracion, aislados y E2E (663 de 663), y la integración del backend de las carpetas logo, aislamiento,
  configuracion, academias, pagos, caja, inscripciones, paneles, agenda, cierres, descuentos y planes-clases. El resto de la
  integración del backend corre en la CI, también en Windows: el criterio 36 queda completo cuando esa corrida pase.

### Cierre

- [x] T22 · documentador · `docs/arquitectura.md` (criterio 34), nota de la 026c (criterio 35), comentarios de
  `Distintivo` y `MarcaAcademia`, tareas marcadas y backlog. Último commit.
- [x] T23 · orquestador · Push, PR hacia `main` y pedir a Bryan unirlo; al unir, 022a en ✅. PR 60 unido a `main` el 17/12/2026 (merge `bbf550a`).

## Entrega 022b (aprobada por Bryan en DR-1 y PQ-1; no crítica)

- [x] T24 · backend · Logo en el carnet PDF, leído después de la transacción, sin cambiar `carnetSchema` (criterio 31). Commit `43c5be7`.
- [x] T25 · frontend · Logo en `VistaCarnet` (criterio 32) y en `PaginaTicket` (criterio 33, aprobado por Bryan en PQ-1). Commit `989ab19`.
- [x] T26 · backend y frontend · Pruebas necesarias de T24 y T25 (PDF con y sin logo, archivo ilegible, pantalla y ticket). Van en los commits `43c5be7` y `989ab19`.
- [x] T27 · revisor y tester · Revisión y suite completa. Revisión sin hallazgos críticos, altos ni medios; quedan tres deudas bajas en la nota de la 022 de `specs/backlog.md` (B-5, B-6 y el hueco E2E). Suite local de la 022b sin fallas: format, lint, tipos, build, frontend 2138, backend-unit 3011, contratos, eslint y scripts; integración de carnet, logo y pagos 1757; E2E de logo, carnet y ticket 239. Pruebas protegidas intactas: ningún commit de la 022b las toca.
- [x] T28 · documentador · Documentación y cierre de la 022b: `docs/arquitectura.md` (sección «Lo que construye la historia 022b»), README, guía de uso, guía local, backlog y el estado de `spec.md`. Último commit.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (T3 a T7)
- [x] Pruebas en verde tras la implementación
  CI del PR 60 (commit `d83a011`) en verde: Linux, Windows, integración 1 a 4 y pruebas protegidas (T21, criterio 36). La 022b no es crítica: su revisión es T27.
- [x] Ataque adversarial sin fallas abiertas (T18)
  Ronda 1: sin fallas críticas ni altas. R1-1 (media), R1-2 y R1-3 (bajas) quedan como deuda en `specs/backlog.md`.
