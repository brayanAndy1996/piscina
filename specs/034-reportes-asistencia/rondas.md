# Rondas adversariales: 034 · Reportes de asistencia y mensualidades

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios críticos de 034a: 1 a 9, 17, 20, 22, 32, 33 y 34. De 034b: 1 a 6, 9, 26, 32 y 33 para R10, R11, R13 y R15.

## Entrega 034a · Ronda 1

- **Fecha:** 22/12/2026.
- **Resultado:** sin fallas críticas ni altas. Una baja (B1), que queda como deuda (a) de la 034a en `specs/backlog.md`, y
  dos observaciones (O1 y O2), que quedan como deuda (b) y (c). No hubo más rondas: la entrega cierra en la ronda 1 (D-31).
- **Alcance del ataque** (T11; criterios 1 a 9, 17, 20, 22 y 32 a 34):
  - rol, alcance y permiso del dato, también al cambiar de rol o de clase durante una descarga;
  - el entrenador con clases ajenas, reasignadas o desactivadas;
  - `alumnoId` de otro alumno o de otra academia, y parámetros;
  - RLS;
  - datos de menores y médicos en el JSON y en los archivos;
  - cuadre con la ficha, el listado y el dashboard en los bordes de día y de mes.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| B1 | Baja | En R7, sin `mes` ni `hasta`, el periodo por omisión se calcula con el «ahora» de antes de abrir la transacción (`acceso-asistencia.ts`), y la lectura toma otro «ahora» dentro de la transacción. En el borde de medianoche de Lima, R7 puede salir con el mes anterior. | Deuda (a) de la 034a en `specs/backlog.md`. La corrección es un solo «ahora» por petición. |
| O1 | Observación | El filtro `entrenadorId` de R4 no mira el rol del usuario, mientras la etiqueta del entrenador exige rol ENTRENADOR. Solo es alcanzable editando la base. | Deuda (b) de la 034a. |
| O2 | Observación | Las lecturas JSON no tienen límite de frecuencia (heredado de la 033). | Deuda (c) de la 034a. |

Las observaciones de la revisión (d a h) y la del tester (i) no son de esta ronda: quedan como deuda de la 034a en
`specs/backlog.md`.

## Entrega 034b

Sin rondas todavía.
