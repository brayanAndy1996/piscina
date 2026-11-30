# 014 · Tareas

Cada tarea indica su rol y los criterios que cubre. Son de la entrega **014a** (fotos, consentimiento y galería); la 014b
(videos) tendrá su carpeta. Empiezan con la spec aprobada por Bryan el 30/11/2026 (DR-1 a DR-9, A1 a A3) y DT-1 a DT-19 aceptadas por el
orquestador. Los commits de pruebas protegidas dicen «Pruebas protegidas (014): … (en rojo)», y las pruebas llevan al
inicio `// spec: 014-multimedia (pruebas protegidas)` (DT-16).

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde P1 a P9 y aprueba A1 a A3; el orquestador acepta DT-1 a DT-19.
  **Hecho (30/11/2026):** Bryan aprobó la propuesta de las nueve (DR-1 a DR-9 de `spec.md`), A1, A2, A3 y la partición
  (014a ahora; 014b, videos, con el hosting); el orquestador aceptó DT-1 a DT-19 y el riesgo aceptado de los archivos sin
  fila. Ningún criterio cambió de contenido.

## Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar qué pruebas protegidas fijan lo que cambia: las cuatro listas de A2,
  el inventario de la 012 (A1), las columnas de `consentimientos` (A3), `PREFIJOS_SIN_HEAD`, las rutas del lector binario
  (`esSubidaDeImagen`) y las tareas programadas. Si alguna otra lo fija, parar y avisar al orquestador. (Impacto en
  especificaciones anteriores)
- [x] T2 · test-writer · A1, A2 y A3: `PERMITIDAS_AL_ENTRENADOR` con las cinco escrituras; `multimedia` y sus tipos en
  `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `sembradores.ts` y `migraciones.test.mjs`; `solicitud_id` nula y
  `registrado_por` en `tablas.test.ts` de 005; con la nota en la cabecera de cada archivo y sin quitar nada (criterios 1,
  2 y 7).
- [x] T3 · test-writer · Modelo: `CHECK`, claves atadas a su academia y alumno, trigger en `INSERT` y `UPDATE`, únicos,
  privilegios y RLS de `multimedia`; los dos `CHECK` nuevos de `consentimientos`; como app y como dueño (criterios 1 y 2).
- [x] T4 · test-writer · Permisos y su orden en las diez rutas; la matriz de quién ve cada archivo (administrador,
  secretaria, E1, E2, E3, X1, X2, Superadmin, alumno de B) en listas y archivos; el 404 idéntico; los agregados en la
  consulta y las cabeceras; sin direcciones al almacén; dos academias (criterios 3 a 6 y 8).
- [x] T5 · test-writer · Subida: recodificación sin metadatos (GPS, `tEXt`, datos tras `FF D9`), tamaños de foto y
  miniatura, orientación; entrada de archivos con su orden y la conexión cerrada sin permiso; sin consentimiento (los
  cuatro casos); ningún archivo servible sin fila `VISIBLE` con fallos inyectados del almacén y de la segunda
  transacción; concurrencia con la revocación, el cambio de horario, el borrado y la tarea, sin `40P01` (criterios 9 a 11,
  14 y 15).
- [x] T6 · test-writer · Lectura: la galería sale de la sesión (hermanos, `INACTIVO`, agregados), 20 lecturas sin cambios
  y otros métodos en 404; cabeceras y bytes del archivo, almacén caído; lo que no llevan las respuestas (textos únicos y
  claves) (criterios 18 a 20).
- [x] T7 · test-writer · Borrado y consentimiento: quién borra y quién no (otro autor, alumno que ya no es suyo, segundo
  `DELETE`), auditoría, archivo borrado después del `COMMIT` y reintento de la tarea; registrar autorización y revocación,
  repetición sin escribir, `otorgado_por` por la edad, `aceptado_en` estricto, fotos eliminadas por la revocación
  (criterios 21 y 24).
- [x] T8 · test-writer · Tarea de limpieza llamando al servicio con `RELOJ` fijo: el borde de 15 minutos, el reintento,
  dos vueltas a la vez, A y B, sin auditoría (criterio 25).
- [x] T9 · tester · Confirmar que T2 a T8 fallan por la razón esperada (las listas de A1 a A3 fallan hasta la migración y
  las rutas); commit «Pruebas protegidas (014): … (en rojo)».

## Implementación

- [x] T10 · backend · Contratos de `multimedia.ts` y sus pruebas unitarias (criterio 27).
- [x] T11 · backend · Migración, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 1 y 2).
- [x] T12 · backend · `celdaDelPermiso` (DT-4); dominio de visibilidad y borrado con unitarias; `esSubidaDeMultimedia` en el
  lector binario; `reducirJpeg` (criterios 3, 4, 10; DT-13).
- [x] T13 · backend · Módulo `multimedia`: `archivos-en-dos-pasos.ts` y la subida con la comprobación previa, la imagen, la
  reserva, los archivos y la confirmación (criterios 5, 9 a 16; DT-6 a DT-10, DT-18).
- [x] T14 · backend · Listas, archivos y galería del alumno; `/multimedia` en `PREFIJOS_SIN_HEAD` (criterios 17 a 20 y 26;
  DT-5, DT-14).
- [x] T15 · backend · Borrado, consulta y registro del consentimiento con la revocación, y auditoría (criterios 21 a 24;
  DT-12, DT-17).
- [x] T16 · backend · Tarea de limpieza y su módulo de tareas (criterio 25; DT-15).
- [x] T17 · backend · Pruebas de integración no protegidas: límite del mes con carrera (12), reintentos con la clave (13),
  bordes de Lima con `TZ=Asia/Tokyo` (16), contenido de las listas (17), lo que no hace el borrado (22), consulta del
  consentimiento (23), cabeceras, `HEAD` y registro técnico en `trace` (26). Correr por archivo las de 005b, 007b, 008b,
  010a, 011, 012 y 013 que tocan el lector binario o las fichas.
- [x] T18 · frontend · `SeccionFotos`, `SubirFotos` con el achicado en el navegador, `VisorDeFoto`, `MisFotos` y
  `SeccionUsoDeImagen`; en la ficha del entrenador, el panel del alumno y la ficha de recepción; ajustar las pruebas de
  componentes de la 011 a la 013 (criterios 28 a 30; DT-11).
- [x] T19 · frontend · E2E del flujo completo con el sembrador por SQL y una imagen de prueba inventada (criterio 31).

## Ataque, revisión y cierre

- [x] T20 · adversarial · Ataque de la 014a (hasta 3 rondas, D-31; registro en `rondas.md`): ids de fotos y de alumnos de
  otro autor, de otro alumno, de un hermano, de otra academia y de filas `SUBIENDO`, `ELIMINADA` o `DESCARTADA`, en listas,
  archivos y borrado; otro entrenador del mismo alumno; la secretaria, el alumno y el Superadmin en cada ruta; imágenes
  poliglotas, con metadatos, enormes en píxeles, cortadas, con otro tipo declarado y cuerpos troceados; la clave de
  idempotencia reutilizada; el límite en carrera; subidas a la vez que la revocación, un cambio de horario o una
  reasignación; el borde del mes en Lima; la tarea con varias academias y relojes desfasados; claves o rutas del almacén en
  respuestas y registros.
- [x] T21 · revisor y tester (a la vez) · Revisión contra la spec y las convenciones (ciclos de importación de DT-1); suite
  completa, lint y tipos. Antes, el orquestador revisa con `git diff` que ningún commit de implementación tocó las pruebas
  protegidas.
- [x] T22 · documentador · `docs/arquitectura.md`, la guía de Windows («Probar las fotos»), `README.md` y la nota de la 014
  en `specs/backlog.md` (con lo pendiente de la 014b, la retención de DR-8 y los archivos sin fila de «Riesgos aceptados»);
  marcar estas tareas (criterio 32).

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [x] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas críticas ni altas abiertas

## Cierre

Estado al cerrar la 014a (30/11/2026), según `git log f1f32d6..HEAD`.

- **Marcadas:** T0 a T22. T1, con DT-20 (`6713379`) y el criterio A4 (`e7c62a2`); T2 a T9, en `63ac880` (en rojo), con tres pruebas corregidas en `e0021e3`; T10, `067232c`; T11, `05a3660`; T12, `e876b51`; T13 a T16, `c791635`; T17, `306a31e`; T18, `4fd4b9f`; T19, `e2cf818` y `4d7f53f`; T20, el ataque de la ronda 1 en `d4b7753` y `48180a6`, y la ronda 2 en `rondas.md`; T22, el commit de este cierre.
- **T21:** revisor sin hallazgos bloqueantes (1 importante y 13 menores, corregidos en `4f8e796` y `dabccc1`; M-2 y M-9 quedan como deuda). Tester en `48180a6`: suite completa 763 de 763 archivos (20.964 pruebas, 95 omitidas por entorno), lint, tipos y build en verde, E2E 16 de 16 en tres corridas y pruebas protegidas intactas. Tras las correcciones, cada parte corrió sus pruebas y la E2E (17 de 17).
