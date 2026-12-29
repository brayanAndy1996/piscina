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

## 037b · Ronda 1 (23/12/2026): sin críticas ni altas

Se atacaron el QR de Yape (20 formatos de imagen con un lector real, bombas de descompresión, subidas y borrados a la vez, la
cadena de huellas de la auditoría), la imagen pública (token inexistente, de otra academia, vencido o en verificación, límite por
conexión), el teléfono de respaldo del WhatsApp (24 números) y el orden de las pantallas.

- **F3 (media, corregida):** «Actualizar» en el seguimiento dejaba el QR anterior junto al número y el titular nuevos. Se
  corrigió en la misma entrega, sin abrir otra ronda, porque toca adónde va el dinero.
- **F4 (baja, corregida):** un fallo pasajero de la imagen no se recuperaba con «Actualizar».
- **F5 (baja, corregida):** pedir la imagen justo mientras se cambia el QR respondía 404: ahora se vuelve a leer la clave una vez
  (`leerImagenDelQr`).
- **F6 (baja, corregida):** al volver a mostrarse el QR se pintaba un instante una URL ya revocada.
- **F7 (baja, deuda):** una captura muy alargada (por ejemplo, 1080 × 8000) se reduce a 1600 px de alto y el QR queda demasiado
  angosto para leerse. Las capturas y fotos normales de celular se leen bien, y el administrador ve la vista previa antes de
  guardar. Arreglo posible: limitar la proporción o recortar el QR.

No se abre la ronda 2.
