# Rondas adversariales: 030 · Caja por turnos

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## 030a · Ronda 1 (19/12/2026): sin críticas ni altas

Se atacaron el backend de la 030a: cobros y verificaciones con la caja de otra persona, de otro día o cerrada (incluido
el borde de la medianoche de Lima), aperturas, cierres, egresos y ajustes simultáneos, el número de ticket con varias
cajas, el orden de bloqueos, la reapertura por cualquier ruta y por escritura directa, el ajuste (caja corregida
inválida, de otra academia o abierta, doble clic con "20" y "20.00", efectivo negativo, campos de más), el alcance de
lectura de la secretaria y el aislamiento entre academias. Todo responde como pide `spec.md`.

- **F1 (baja, deuda, viene de la 006):** con el rol de la API, un `INSERT` de una caja ya `CERRADA` o un
  `UPDATE cajas SET estado = 'CERRADA'` sin cierre vigente se aceptan. No se llega por la API. Arreglo posible: un
  disparador o una restricción diferida que exija el cierre vigente.
- **F2 (baja, deuda, solo pruebas):** `GET /api/cajas/actual` con dos cajas cerradas hoy con el mismo `abierta_en`
  no tiene orden definido. Arreglo posible: `id` como desempate en el `ORDER BY`.

No se abre la ronda 2.

## 030b · Ronda 1 (19/12/2026): sin críticas ni altas

Se atacó el resumen del día (`GET /api/cajas/resumen-del-dia`):
- el alcance por rol y el traslado de `condicionDeAlcance` a `alcance.ts`, que quedó idéntico, así que la lista, el
  detalle y el PDF no cambian;
- el aislamiento entre academias, con parámetros en la dirección;
- permisos y sesión, `HEAD` y los métodos que no se usan;
- la fecha en America/Lima: bordes de medianoche, proceso en `TZ=UTC` y `TZ=Asia/Tokyo`, y fechas inválidas, repetidas,
  vacías o con corchetes;
- los totales en `Decimal`, sin `-0.00`, con cierres reabiertos de antes de la 030 y ajustes de otro día;
- el rendimiento: una sola consulta, sin bloqueos.

Todo responde como piden los criterios 34 y 35.

- **F1 (media, deuda, viene de la 030a):** si antes de la 030 S1 cerró una caja de S2 y esa caja se reabrió y quedó
  abierta, S1 sigue viendo esa caja en la lista, el detalle, el PDF y el resumen, con sus cobros en vivo. La causa es
  que la rama «cerró alguna vez» de `condicionDeAlcance` acepta también los cierres reabiertos. Solo pasa con datos de
  antes de la 030, y la guía pide cerrar todas las cajas antes de actualizar. Arreglo posible: exigir
  `k.reabierto_en IS NULL` o `c.estado = 'CERRADA'` en esa rama. Antes hay que precisar el criterio 30: la prueba
  protegida `c2` acepta «la cerró alguna vez».
- **Observación (no es falla):** un ajuste cuenta en el día de la caja donde se registra, no en el de la caja que
  corrige. Es lo que pide la spec. Si se quiere un aviso en el resumen de la caja corregida, iría al backlog.

No se abre la ronda 2.
