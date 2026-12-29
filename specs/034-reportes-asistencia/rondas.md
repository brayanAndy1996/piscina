# Rondas adversariales: 034 · Reportes de asistencia y mensualidades

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios críticos de 034a: 1 a 9, 17, 20, 22, 32, 33 y 34. De 034b: 1 a 6, 9, 26, 32 y 33 para R10, R11, R13 y R15.

## Entrega 034a · Ronda 1

- **Fecha:** 22/12/2026.
- **Resultado:** sin fallas críticas ni altas. Una baja (B1), que queda como deuda (a) de la 034a en `specs/backlog.md`, y
  tres observaciones (O1 a O3): O1 y O2 quedan como deuda (b) y (c), y O3 se resolvió con una aclaración al criterio 35. No hubo más rondas: la entrega cierra en la ronda 1 (D-31).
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
| O3 | Observación | Un 401 o 403 en cualquiera de las dos listas de opciones vacía toda la pantalla de Reportes (criterio 39), mientras el criterio 35 pide que, si una falla, la otra se siga mostrando. | Aclarado en el criterio 35: vale para errores distintos de 401 y 403; ante esos manda el 39. |

Las observaciones de la revisión (d a h) y la del tester (i) no son de esta ronda: quedan como deuda de la 034a en
`specs/backlog.md`.

## Entrega 034b · Ronda 1

- **Fecha:** 22/12/2026.
- **Resultado:** sin fallas críticas ni altas. Una media (M1), que queda como deuda (a) de la 034b en `specs/backlog.md`; una
  baja (B1), que queda como deuda (b); y una baja plausible (dos consultas por cierre en R15), que queda como deuda (c). No
  hubo más rondas: la entrega cierra en la ronda 1 (D-31).
- **Alcance del ataque** (T19; criterios 1 a 6, 9, 26, 32 y 33):
  - los cuatro reportes, para la secretaria y el entrenador, también con el rol cambiado durante una descarga;
  - otra academia y RLS;
  - montos y motivos en los archivos;
  - ocupación en el borde del mes.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| M1 | Media | En R15, `alumnosAfectados` da 0 para los cierres de meses ya cerrados, porque sus matrículas pasan a `FINALIZADA` y el conteo solo cuenta las `VIGENTE`. Es coherente con 017 (criterio 30), pero el reporte pierde la cifra. Una clase desactivada después de un cierre también desaparece del reporte. | Deuda (a) de la 034b en `specs/backlog.md`: viene de 017 y de R15. |
| B1 | Baja | En R13, un registro de auditoría `MATRICULA_MONTO_AJUSTADO` mal formado hace que el reporte responda 500. Solo se alcanza editando la base a mano. El revisor añadió que `reportes-operacion.service.ts:265` llama `matriculaId.toLowerCase()`, que lanza `TypeError` si `entidad_id` es nulo (misma familia). | Deuda (b) de la 034b, junto con ese `toLowerCase`. |
| — | Baja (plausible) | R15 hace dos consultas por cierre (las de las clases afectadas y las de sus alumnos). No se midió. | Deuda (c) de la 034b. |

Verificado sin falla: con `TZ=Asia/Tokyo`, R11, el dashboard y `GET /api/clases/ocupacion` coinciden en el borde de mes, y el
dashboard no cambió al pasar a `leerClasesVigentesDelMes`.

Las observaciones de la revisión (d a f) y la del tester (g) no son de esta ronda: quedan como deuda de la 034b en
`specs/backlog.md`.
