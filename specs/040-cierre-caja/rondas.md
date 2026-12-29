# Rondas adversariales: 040 · Cierre de caja por método y por denominación

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto de los
subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten en criterios de
`spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios críticos de 040: 1 a 21 (la web y la semilla, 22 a 28, no son de ruta crítica).

## Entrega 040 · Ronda 1

- **Fecha:** 23/12/2026.
- **Resultado:** sin fallas críticas ni altas. Tres bajas (B1 a B3), que quedan como deuda (a), (b) y (c) de la 040 en
  `specs/backlog.md`. No hubo más rondas: la entrega cierra en la ronda 1 (D-31).
- **No es falla:** el «N° de cobros» del PDF incluye los ajustes de ingreso, por decisión del plan (sección 4 de `plan.md`):
  así «Entró» es siempre la suma de lo contado. La guía de uso lo dice.
- **Pruebas protegidas corregidas:** dos pruebas protegidas tenían defectos propios, `backend/test/integracion/caja/cierre-040-registro-tecnico.test.ts`
  y `backend/test/integracion/cierre-por-metodo/modelo-privilegios.test.ts`. Se corrigieron en el commit `3035131`; la regla que
  comprueban no cambia.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| B1 | Baja | Si otra persona cierra la caja mientras se cuenta, el diálogo desaparece sin aviso. | Deuda (a) de la 040. |
| B2 | Baja | El error «Explica la diferencia…» sigue a la vista al volver a cuadrar, hasta enviar. | Deuda (b) de la 040. |
| B3 | Baja | Los nombres fuera de Latin-1 salen con «?» en el PDF. Es el límite ya conocido de la 006b. | Deuda (c) de la 040. |
