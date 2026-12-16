# 022 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Orden según el flujo de `CLAUDE.md`.

## Especificación y aprobación

- [x] T1 · especificador · `spec.md`, `plan.md`, `tasks.md` y `rondas.md`; backlog en 🟨 «spec por aprobar».
- [ ] T2 · orquestador · Mostrar a Bryan el resumen y PQ-1 a PQ-7 en una sola tanda; anotar las respuestas como DR en
  `spec.md` (las anota el especificador) y decidir si la 022b entra.

## Entrega 022a

### Pruebas protegidas (en rojo)

- [ ] T3 · test-writer · Integración contra PostgreSQL real de la tabla: RLS activada y forzada, políticas, privilegios
  de `aquagestion_app` (sin `DELETE`), `CHECK` de la clave y de las columnas en bloque, también con el dueño de las tablas
  (criterios 1 y 2).
- [ ] T4 · test-writer · Integración de `PUT`, `DELETE` y `GET /api/configuracion/logo`: permisos por rol, Superadmin,
  cambio de contraseña pendiente, academia suspendida, origen de la academia (`?academiaId=`, cabeceras, A contra B),
  orden de comprobaciones, cuerpo no leído sin permiso, imágenes inválidas con sus bordes, recodificación (transparencia,
  EXIF y GPS, `tEXt`, ICC, PNG animado, orientación, bytes pegados al final), guardar primero y borrar después con un
  almacén que falla, concurrencia (dos primeras subidas, subida y quitar), auditoría, respuesta estricta y lo que no cambia
  (criterios 3 a 13).
- [ ] T5 · test-writer · Integración de `GET` y `HEAD /api/a/{nombreCorto}/logo`: academia inexistente y suspendida (con y
  sin `If-None-Match`), sin logo, bytes exactos, recorridos y variantes de la dirección, consulta ignorada, otros
  métodos, cabeceras, `ETag` fuerte, 304, cambio y quitar, `ETag` de otra academia, límite de 120 por minuto con su
  contador propio, archivo ilegible y solo lectura (criterios 14 a 20).
- [ ] T6 · test-writer · Unitarias de `recodificarLogo` y de que `recodificarImagen` devuelve lo mismo que antes
  (criterios 6 y 7).
- [ ] T7 · tester · Confirmar que T3 a T6 fallan por la razón esperada (ruta inexistente, tabla inexistente, función
  inexistente). Commit «Pruebas protegidas (022): logo de la academia (en rojo)».

### Implementación

- [ ] T8 · backend · `packages/contratos/src/logo.ts` (constantes, `logoAcademiaSchema`, `respuestaLogoSchema`) y su
  exportación (criterios 6, 11 y 13).
- [ ] T9 · backend · Migración `logos_academia`, `PRIVILEGIOS_APP`, `scripts/lib/rol-app.mjs` y modelo de Prisma
  (criterios 1 y 2).
- [ ] T10 · backend · `recodificarLogo` y la validación común con `recodificarImagen` (criterios 6 y 7; DT-3 a DT-5).
- [ ] T11 · backend · Lector binario: `esSubidaDeLogo` con `CONFIGURAR_ACADEMIA`, y `noLeerCuerpoEn` (criterios 4 y 5).
- [ ] T12 · backend · `LogoService` y `LogoController`: subir, quitar y leer, con transacciones, bloqueo, auditoría y
  borrado después de confirmar (criterios 4, 8 a 13; DT-6, DT-7, DT-13).
- [ ] T13 · backend · Dirección pública, cabeceras, `ETag` y 304, regla `logo` de `LIMITES_PUBLICOS` y archivo ilegible
  (criterios 14 a 20; DT-2, DT-10, DT-11, DT-14). Commit de la parte del backend.
- [ ] T14 · frontend · `Distintivo` con precarga y cuadro del logo, `MarcaAcademia`, `TarjetaCentrada`, versión en memoria;
  `LayoutPanel`, `MarcoPublico` y `PaginaIngresarAcademia` (criterios 24 a 29; DT-8, DT-9, DT-12).
- [ ] T15 · frontend · `SeccionLogo` y `DialogoQuitarLogo` en Configuración, con sus mensajes (criterios 21 a 23).
- [ ] T16 · frontend · Pruebas de Vitest (no protegidas) de T14 y T15: DOM sin logo igual al de la 021, logo cargado,
  dónde se ve y dónde no, peticiones del marco sin cambios, mensajes de la sección y `?v=` tras guardar o quitar
  (criterios 21 a 29). Commit de la parte de la web.
- [ ] T17 · test-writer · E2E de Playwright del criterio 30 (subir, ver en la cabecera, la inscripción y el ingreso;
  quitar).

### Ataque y revisión

- [ ] T18 · adversarial · Hasta 3 rondas sobre la 022a: subida (tipos disfrazados, SVG, políglotas, bombas de
  descompresión, metadatos), aislamiento (A contra B, la dirección pública como lector de otros archivos, recorridos),
  permisos (cada rol, Superadmin, contraseña pendiente, suspendida), concurrencia, caché y `ETag`, límite. Cada falla
  crítica o alta: criterio nuevo en `spec.md` (especificador), ronda en `rondas.md`, prueba en rojo (test-writer) y
  corrección. Medias y bajas: deuda en el backlog.
- [ ] T19 · orquestador · `git diff` de las pruebas protegidas: ningún commit de implementación las tocó.
- [ ] T20 · revisor · Revisión contra `spec.md` y las convenciones (en paralelo con T21).
- [ ] T21 · tester · Suite completa, lint y tipos (criterio 36).

### Cierre

- [ ] T22 · documentador · `docs/arquitectura.md` (criterio 34), nota de la 026c (criterio 35), comentarios de
  `Distintivo` y `MarcaAcademia`, tareas marcadas y backlog. Último commit.
- [ ] T23 · orquestador · Push, PR hacia `main` y pedir a Bryan unirlo; al unir, 022a en ✅.

## Entrega 022b (solo si se aprueba en PQ-1; no crítica)

- [ ] T24 · backend · Logo en el carnet PDF, leído después de la transacción, sin cambiar `carnetSchema` (criterio 31).
- [ ] T25 · frontend · Logo en `VistaCarnet` (criterio 32) y, si Bryan lo aprueba, en `PaginaTicket` (criterio 33).
- [ ] T26 · backend y frontend · Pruebas necesarias de T24 y T25 (PDF con y sin logo, archivo ilegible, pantalla).
- [ ] T27 · revisor y tester · Revisión y suite completa.
- [ ] T28 · documentador · Documentación y cierre de la 022b.

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo (T3 a T7)
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas (T18)
