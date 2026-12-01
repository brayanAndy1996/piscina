# Rondas adversariales: 016 · Clases particulares

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 016a · Ronda 1

- **Fecha:** 01/12/2026
- **Código atacado:** el servidor hasta `ff357d5` (incluye la corrección de 8 pruebas protegidas aprobada por Bryan).
- **Qué se atacó:** RN-13 en la base (pagar una clase no autorizada o por otro monto, triggers como app y como dueño);
  cobro y monto; claves de idempotencia cruzadas entre cobros (particular, solicitud y renovación); verificación
  concurrente (aprobar dos veces, aprobar y cancelar); caja (cobro con la caja cerrada o de otro día, cierre a la vez);
  DR-2 (el cliente sigue siendo cliente); orden de bloqueos y `40P01`; horario en America/Lima con el proceso en
  `TZ=Asia/Tokyo`; permisos y aislamiento entre academias; archivos del comprobante; entradas de la lista del
  administrador.
- **Resultado:** sin fallas críticas ni altas, así que no hubo más rondas ni criterios nuevos en `spec.md`.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | baja | `GET /api/clases-particulares` comparaba el tope de 366 días del rango como texto (`gestion.service.ts`, `listar`): con un año de 9635 o más, `sumarDias` da `"10000-01-02"`, que como texto es menor que `"9999-12-31"`, y rechazaba rangos válidos. El tope se mide como diferencia en días entre `hasta` y `desde` (DT-43): `2026-01-01` a `2027-01-02` se acepta. | Se corrige en esta entrega; el criterio 16 ya fija la diferencia en días. |
| F-2 | baja (teórica, no reproducida) | Con ediciones continuas de una `CREADA` que cambian su persona, si `ClaseParticularCambioDePersona` se repitiera más de 3 veces seguidas (DT-25), la respuesta sería un 500 en vez de un 409 o un 200. | Deuda en el backlog. |
| F-3 | baja (ya conocida) | Un usuario del personal puede crearse con el DNI de un cliente que pagó una clase particular (sigue `CLIENTE`, DR-2). Si ese cliente paga después su primera mensualidad, el cobro responde `DNI_DEL_PERSONAL` (regla de la 007). | Deuda en el backlog; la regla es de la 007 y no cambia en esta historia. |

- **Sin fallas en:** RN-13 en la base; cobro y monto; claves cruzadas entre cobros; verificación concurrente; caja; DR-2
  (el cliente sigue siendo cliente); orden de bloqueos; horario en Lima con el proceso en `TZ=Asia/Tokyo`; permisos y
  aislamiento; archivos; entradas de la lista.
