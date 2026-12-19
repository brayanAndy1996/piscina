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
