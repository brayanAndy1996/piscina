# Rondas adversariales: 041 · Entrenador: qué ve y qué se aprueba

## 041a · Ficha limitada y aprobaciones

Registro según D-31. Como máximo 3 rondas. Las fallas críticas o altas se convierten en criterios de `spec.md`; las medias o bajas
no abren otra ronda: quedan como deuda en las notas de la historia en `specs/backlog.md`.

### Ronda 1 (23/12/2026, sobre el commit dd2b8b3): sin críticas ni altas

El alcance del ataque es el de la T15 de `tasks.md`: claves de más en cualquier ruta del entrenador, volcado del padrón, DNI como
oráculo, pendiente visible en `mi-panel` o en `estilos`, confirmar una versión que cambió, aprobar y rechazar a la vez, e ids de
otro tipo o de otra academia.

- **F-1 (media, corregida en 396ef440):** aprobar una evaluación a la vez que otra operación que bloqueaba al entrenador
  (programar una clase particular, o desactivarlo) daba `40P01` y un 500 a una de las dos. Se revertía entera, sin datos
  dañados. Ahora toda resolución bloquea juntos al entrenador y a quien resuelve, en una sola sentencia ordenada por id, antes
  que el alumno y la propuesta. Su prueba propia es `backend/test/integracion/aprobaciones/interbloqueo-con-el-entrenador.test.ts`.
- **F-2 (baja, deuda):** tras confirmar la evaluación A y rechazar la B del mismo mes, reenviar A responde `CONFIRMADA` sin
  escribir (criterio 13), y la ficha del entrenador sigue diciendo `RECHAZADA` hasta fin de mes: `progreso.service.ts` toma como
  «su última versión» la última propuesta del mes, aunque esté rechazada. La familia ve lo correcto. Hay que decidir la regla en
  la spec (criterios 13 y 27).
- **F-3 (baja, deuda):** el buscador no ignora acentos ajenos al español (`À`, `Ç`). Viene de
  `backend/src/comun/busqueda/normalizar.ts` (025): `CON_TILDE` solo pliega `áéíóúüñ`. Afecta también a la lista de alumnos de
  recepción, que usa la misma función.
- **Observación (no es falla):** el entrenador puede leer las evaluaciones y los comentarios de cualquier alumno visible por
  `GET /api/mis-alumnos/{id}/evaluaciones` y `GET /api/mis-alumnos/{id}/comentarios` sin que quede `FICHA_CONSULTADA`. El
  criterio 8 solo habla de la ficha, que es la única con datos médicos.
- **Aparte, encontrado por los E2E y corregido en c1e7dc9:** la API no arrancaba compilada con `tsc` porque faltaba
  `@Inject(ThrottlerStorage)` en el buscador de alumnos. Las pruebas con SWC no lo veían.

No se abre la ronda 2. Quedan como deuda F-2 y F-3; el texto de la nota para `specs/backlog.md` está en `cierre.md`.

### Comprobaciones de cierre

Hechas por el orquestador sobre el código de 6dec0a20 (23/12/2026). Sin fallas nuevas.

- **F-1:** repetida en 24 combinaciones y 80 rondas de unas 20 operaciones simultáneas: sin 500 ni `40P01`.
- **Bandeja:** con 212 pendientes, el orden, `hayMas` y los totales son correctos.
- **Bordes de Lima:** con `TZ=Asia/Tokyo`, correctos en los bordes del 30/11 al 1/12 y del 31/12 al 1/1.
- **Migración:** aplicada sobre una base con 18 evaluaciones y 9 recomendaciones: los datos anteriores no cambian, y las evaluaciones antiguas sin propuesta se leen `CONFIRMADA`.
- **Buscador:** de 32 búsquedas seguidas, 30 responden 200 y 2 responden 429.
- **No probado:** el cambio de horario completo a la vez que una resolución.

## 041b · Fotos con aprobación

### Ronda 1 (24/12/2026, sobre el commit 2fbec012): sin críticas, altas ni medias

El alcance del ataque es el de la T24 de `tasks.md`: archivo o miniatura de una pendiente con la sesión del alumno, aprobar
durante la revocación, la secretaria que sube o borra, archivos de una rechazada que siguen en el almacén y el límite del
mes con dos entrenadores.

- **F-1 (baja, abierta):** leer el archivo de una foto justo cuando la rechazan, borran o revocan puede dar 500 en vez del
  404 del criterio 38. `LecturaService.archivo` (`backend/src/modulos/multimedia/lectura.service.ts`) decide con
  `leerArchivoVisible` dentro de una transacción y lee el archivo del almacén después, fuera de ella. Si el archivo ya se
  borró, el almacén rechaza y el servicio responde 500 `ERROR_INTERNO`. No se filtra ningún dato, pero no es el 404
  idéntico. **No está corregida en 2fbec012:** no hay ningún cambio que traduzca ese caso a 404, y la prueba
  `multimedia/archivo-desaparecido.test.ts` no existe en la rama ni en las ramas `local/041b-*`, que apuntan al mismo
  commit.
- **F-2 (baja, deuda):** «Mis propuestas» (`backend/src/modulos/panel-entrenador/mis-propuestas.service.ts`) corta en 100
  (`TOPE_DE_MIS_PROPUESTAS`) y la respuesta no trae `hayMas`. Con muchas pendientes, un rechazo reciente puede quedar fuera
  sin que la pantalla lo diga. El criterio 29 pide el tope, no el aviso.
- **F-3 (baja, deuda):** dos entrenadores con el mismo nombre y apellidos salen en una sola tarjeta de fotos si van seguidas
  en la bandeja. `frontend/src/modulos/aprobaciones/agrupar.ts` agrupa por alumno y por nombre del autor, porque la bandeja
  no trae su id (`bandeja.service.ts`, `deFoto`). Aprobar sigue siendo por foto, con su id, y la auditoría sale de la fila
  (`entrenadorId`), así que es correcta.
- **F-4 (baja, deuda):** con homónimos, la web ofrece «Borrar» en una foto aprobada de otro entrenador: `puedeBorrarFoto`
  (`frontend/src/modulos/multimedia/permisos.ts`) compara nombres. La API decide por id (`puedeBorrar` en
  `backend/src/modulos/multimedia/dominio/visibilidad.ts`) y responde 404.

**Resistió** (comprobado por el orquestador sobre 2fbec012): 85 rondas de operaciones simultáneas sin `40P01` ni una foto visible sin consentimiento; el 404 idéntico; el límite de 20 por alumno y mes cuenta las
pendientes; los bordes de mes con `TZ=Asia/Tokyo`; las migraciones sobre datos existentes; la caché de la web tras cerrar
sesión; y el lote de «Aprobar las {n}» con fallos a mitad.

**No probado:** el lote cuando la sesión pasa a otra persona con sesión válida.

No se abre la ronda 2. Quedan como deuda F-1 a F-4; los textos para `specs/backlog.md` están en `cierre.md`.
