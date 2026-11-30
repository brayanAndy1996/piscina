# Rondas adversariales: 015 · Códigos de descuento

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 015 · Ronda 1

- **Fecha:** 30/11/2026
- **Código atacado:** HEAD `f14a645`.
- **Qué se atacó:** cálculo y redondeo único; usos con concurrencia en el último uso (dos `PUT …/descuento` y dos
  renovaciones a la vez); orden de bloqueos y normalización del texto; alta y edición de códigos; aislamiento entre
  academias y RLS, y permisos; solicitudes pagadas o rechazadas; vigencia en America/Lima; idempotencia de la
  renovación; entrada pública.
- **Resultado:** sin fallas críticas ni altas, así que no hubo más rondas ni criterios nuevos en `spec.md`.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| B-1 | baja | En la renovación con comprobante, un código no ASCII sin escapar en la cabecera `X-Renovacion-Datos` responde 400 `SOLICITUD_INVALIDA` en vez de 409 `DESCUENTO_NO_APLICABLE` con `NO_EXISTE` (criterio 7). Viene de la regla previa de la cabecera, en `renovacion-comprobante.service.ts` (`leerDatos`). La web manda el código ya normalizado. | Deuda en el backlog. |
| B-2 | baja | `GET /api/descuentos` trae a memoria todas las filas de uso (`lectura.ts`, `leerDescuentosConUsos`); habría que agrupar en SQL. | Deuda en el backlog; aceptado en «Riesgos» de `plan.md`. |
| B-3 | baja | La cotización pública distingue `NO_VIGENTE` (un código programado) y `NO_APLICA_AL_PLAN` de `NO_EXISTE`, lo que da pistas a quien prueba códigos. | Riesgo aceptado por DR-10; deuda en el backlog. |

- **Sin fallas en:** cálculo y redondeo único; usos con concurrencia en el último uso (dos `PUT` y dos renovaciones a la
  vez); orden de bloqueos y normalización; alta y edición; aislamiento y RLS, y permisos; solicitudes pagadas o
  rechazadas; vigencia en Lima; idempotencia de la renovación; entrada pública.
