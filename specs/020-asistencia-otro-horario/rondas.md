# Rondas adversariales: 020 · Asistencia autorizada en otro horario

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega única · Ronda 1

- **Fecha:** 08/12/2026
- **Código atacado:** contratos (`eb70bbf`), dominio y ocupación (`2b9631a`), rutas `POST /api/asistencias/fuera-de-horario`
  y `GET /api/asistencias/fuera-de-horario/clases` (`ad5e4b9`) y la web (`90c4ec0`).
- **Qué se atacó:**
  - el orden de bloqueos y el «ahora» leído después de bloquear (criterio 11, DT-3), con posibles ciclos frente al
    marcado, la tarea de faltas, la agenda, la inscripción, la renovación, el cambio de horario, el `PATCH` del aforo, la
    desactivación y los cierres;
  - el último cupo: seis autorizaciones simultáneas por dos lugares, y que todas las operaciones de cupo cuenten las
    autorizadas del día;
  - el descuento y la regla de una por día: el mismo alumno autorizado a la vez en tres clases, más un marcado manual y
    uno por QR;
  - la idempotencia: la misma clave tres veces a la vez, por QR y manual, con otro actor y otro motivo;
  - la falta cubierta y la tarea de faltas; cierres de la 017 y recuperaciones de la 018;
  - horas en America/Lima con el proceso en otra zona; permisos (Superadmin, entrenador) y aislamiento entre academias;
  - entradas raras (`null`, listas, las dos identidades, motivo invisible, UUID en mayúsculas, id de 100 000
    caracteres) y la auditoría.
- **Resultado:** sin fallas críticas ni altas, así que **no se abre la ronda 2** (D-31).

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| R1-1 | Baja | Un alumno autorizado hoy en C cuenta dos veces si ese mismo día se cambia su horario a C: el cambio responde `SIN_CUPO` aunque cabría. Es conservador: nunca deja pasar el aforo y se resuelve a medianoche. | Deuda. Arreglo posible: en `contarExcepcionesPorFecha` no contar la `FUERA_HORARIO` de un alumno cuya matrícula del mes ya incluye la clase. |
| R1-2 | Baja (sin reproducir) | Tras un error de red, el diálogo conserva la clave (DT-11) aunque cambie la clase elegida; si el primer envío se registró, el segundo recibe `CLAVE_YA_USADA`. No duplica nada. | Deuda. Arreglo posible: clave nueva al cambiar la clase o el motivo. |
| R1-3 | Baja (sin reproducir) | Si llega otro escaneo mientras el diálogo envía, el diálogo se desmonta: la autorización se registra pero su tarjeta verde no se muestra. No duplica nada. | Deuda. |
