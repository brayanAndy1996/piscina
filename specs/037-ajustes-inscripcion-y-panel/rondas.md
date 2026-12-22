# Rondas adversariales: 037 · Lote de ajustes del 21 y 22/12/2026

Registro de los ataques a los cambios de nivel C del lote, según D-31 y D-38. Lo leen el especificador y el adversarial. Como
máximo 3 rondas por entrega. Las fallas críticas o altas se convierten en criterios de `ajustes.md`; las medias o bajas quedan
como deuda en la nota del lote en `specs/backlog.md`.

## 037a · Ronda 1 (22/12/2026): sin críticas ni altas

Se atacaron la ficha médica opcional y el contacto del menor (13 contactos inválidos por la vía pública y la de recepción, el
reintento con la misma clave, cuatro envíos a la vez con el mismo DNI, los 18 años de quien nació un 29 de febrero, la casilla
«Es el apoderado»), la eliminación de planes (ids raros, permisos, aislamiento, 60 planes con eliminaciones, inscripciones y
ediciones a la vez, el comprobante de una renovación que pierde la carrera) y la descarga de fotos.

- **F1 (media, deuda):** un código de descuento que se crea a la vez que se elimina uno de sus planes queda con un id sin plan, y
  desactivarlo o editarlo responde 500 hasta que se le vuelven a elegir los planes. Causa: `exigirPlanes`
  (`backend/src/modulos/descuentos/descuentos.service.ts`) lee los planes sin bloquearlos, y el `PATCH` siempre escribe
  `plan_ids`. Amplía el riesgo aceptado del lote. Los códigos se eliminan en la 039.
- **F2 (baja, deuda, leída en el código):** un código con un solo plan no permite quitarlo (exige al menos uno), así que ese
  plan solo se puede eliminar si antes se le pone otro; el mensaje tampoco dice de qué código se trata.

No se abre la ronda 2.
