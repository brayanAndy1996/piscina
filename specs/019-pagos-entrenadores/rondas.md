# Rondas adversariales: 019 · Pagos a entrenadores

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega única · Ronda 1

- **Fecha:** 07/12/2026
- **Código atacado:** la entrega completa (migraciones `20261210120000_concepto_pago_entrenador` y
  `20261210120100_pagos_entrenadores`, interfaz de la caja, módulo `pagos-entrenadores`, contratos, web, semilla y E2E).
- **Qué se atacó:**
  - escapes del rol de la app: `session_replication_role`, `ALTER TABLE … DISABLE TRIGGER`, `CREATE` en `public`, tablas
    temporales y `EXECUTE` de las funciones de los triggers;
  - el trigger diferido `movimientos_caja_pago_entrenador_con_pago` con un cambio del contexto de academia antes del
    `COMMIT`, y las columnas congeladas con `INSERT … ON CONFLICT DO UPDATE`;
  - que la caja refleje el pago: esperado, historial, cierre y PDF;
  - la clave del egreso frente a la de un egreso menor (DT-6);
  - concurrencia e interbloqueos: 48 peticiones simultáneas que mezclan pagos desde caja, egresos menores y
    desactivaciones del entrenador;
  - entradas raras: emojis, pares sustitutos en el corte de la descripción (DT-7), caracteres combinantes, montos y
    periodos en sus bordes, y meses del listado fuera de rango;
  - CSRF, `HEAD`, aislamiento entre academias y entre entrenadores, permisos, idempotencia, anulación doble, «mis pagos»
    sin datos internos y el actor vigente;
  - las horas en America/Lima alrededor de la medianoche con la caja abierta.
- **Resultado:** sin fallas críticas ni altas, así que **no se abre la ronda 2** (D-31). Una falla media (R1-1), que el
  orquestador decidió corregir en esta entrega, y una baja (R1-2), que queda como deuda.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| R1-1 | media (confirmada) | `GET /api/pagos-entrenadores?desde=0000-01&hasta=0000-02` respondía 500 `ERROR_INTERNO` en vez de 400 (criterio 19): `mesSchema` acepta `0000-MM`, `rangoDelListado` lo dejaba pasar cuando llegan los dos extremos, y `'0000-01-01'::date` falla en PostgreSQL (22008). Sin impacto en dinero, datos ni permisos. | No abre ronda. El orquestador decidió corregirla en esta entrega: el listado responde 400 `SOLICITUD_INVALIDA` en `desde` o `hasta` con un mes anterior a `2000-01`, nunca 500 (criterio 19 de `spec.md`, DT-22 de `plan.md`). Commit: `16a8178`. |
| R1-2 | baja (confirmada) | «Ahora» se lee antes de bloquear la caja. Un pago desde caja que espera el bloqueo de la caja justo durante la medianoche de Lima entra a la caja de ayer (201 con `fechaPago` de ayer) en vez de responder 409 `CAJA_DE_OTRO_DIA`. No descuadra la caja: el egreso, el pago y `registrado_en` quedan coherentes entre sí, en la caja que seguía abierta y dentro de su efectivo. Es el mismo patrón que la ruta de egresos de la 006. | Deuda en `specs/backlog.md`. Queda como riesgo conocido en «Riesgos aceptados» de `spec.md`, igual que el egreso de la 006; no cambia criterios críticos. |
| Observación | sin falla | La base confía en la app para `registrado_por`, `anulado_por` y `registrado_en`: el rol de la app podría insertar un pago con otro usuario de la academia como registrante o con fechas lejanas (dentro de los `CHECK`). La spec no lo exige y por la API no se llega. | Sin cambio. |

- **Sin fallas en:**
  - los escapes del rol de la app (replication role, disable trigger, create en `public`, tablas temporales, `EXECUTE`
    de las funciones de trigger): todos rechazados por privilegios;
  - el trigger diferido con cambio de contexto de academia y las columnas congeladas con `ON CONFLICT DO UPDATE`;
  - la caja refleja el pago en el esperado, el historial, el cierre y el PDF;
  - la clave del egreso no choca con la de un egreso menor;
  - la concurrencia: en las 48 peticiones simultáneas, sin 500 ni `40P01`, y la caja coherente;
  - las entradas raras (emojis, pares sustitutos en el corte, combinantes, bordes de montos y periodos), salvo R1-1;
  - CSRF, `HEAD`, aislamiento entre academias y entre entrenadores, permisos, idempotencia, anulación doble, «mis pagos»
    sin datos internos y el actor vigente.
- **Siguiente:** sin ronda 2. R1-1 se corrige en esta entrega; R1-2 pasa como deuda a `specs/backlog.md` (lo anota el
  documentador al cierre). Las pruebas de reproducción del adversarial están fuera del repositorio y no se commitean.
