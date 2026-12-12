# Rondas adversariales: 023 · Pago por Yape desde recepción y datos de pago al inscribirse

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## 023a · Ronda 1 (10/12/2026)

**Atacado:** aislamiento (ids de otra academia, RLS, clave del archivo), permisos (lector binario, actor desactivado),
número de operación (NFKC, Unicode, entre métodos y orígenes), monto (`Decimal`, formatos), estados y carreras (orden de
bloqueos con el efectivo, el comprobante público, la aprobación y el rechazo), archivos (huérfanos, falla del almacén),
fechas en Lima (zonas del servidor, medianoche y fin de mes) y datos estrictos.

**Resultado:** sin fallas críticas ni altas; no se abre otra ronda (D-31). Fallas bajas, como deuda en el backlog:

- **R1-1 (baja).** Dos cabeceras `X-Pago-Datos` que Node une con «, » y forman un JSON válido se aceptan (201); el
  criterio 5 pide 400 ante una cabecera repetida. Igual en la ruta pública de la 007b (deuda heredada). Arreglo: contar
  las apariciones con `req.headersDistinct` o `rawHeaders`.
- **R1-2 (baja).** Si un reintento con la misma clave responde 200 con el pago ya `CONFIRMADO` o `RECHAZADO`, el diálogo
  sigue diciendo «Queda en Pagos por verificar». Arreglo: mostrar el estado real del pago.
- **R1-3 (baja).** La fecha por omisión y la máxima del diálogo salen del reloj del navegador, no de la API (como en
  `DialogoCobrarClase`, `DialogoRenovar` y `useHoyEnLima` de caja). La API sigue decidiendo bien.
- **Observación (heredada):** un total de exactamente S/ 100000.00 no se puede registrar por comprobante (`montoSchema`).

## 023b · Ronda 1 (11/12/2026)

**Atacado:** criterio 26 (estados, bordes de la reserva y del mes en Lima, token o código y DNI de otra academia,
valores inválidos guardados, lecturas públicas, correo), criterio 27 (codificación del mensaje con caracteres
especiales, Unicode y bidi; `rel`, referrer; el token en la confirmación no se guarda), criterios 32 y 33 (comodines,
inyección, parámetros repetidos o en arreglo, textos raros, permisos, cambio de contraseña pendiente, rendimiento con
3 000 solicitudes: 17 a 41 ms) y criterio 24 (permisos, validación, auditoría, `null`).

**Resultado:** sin fallas críticas ni altas; no se abre otra ronda (D-31). Como deuda en el backlog:

- **R1-4 (baja).** La búsqueda por nombre no encuentra nombres guardados en NFD (letra y tilde por separado, por
  ejemplo al pegar «Begoña» desde otra aplicación): `translate` solo traduce las letras precompuestas. Se encuentra por
  código o DNI. Arreglo: `normalize(..., NFC)` antes del `translate`, o normalizar a NFC al guardar.
- **Observación (sin falla, D-35).** Con textos cortos y `estado=TODAS`, el administrador y la secretaria pueden llegar a
  solicitudes más allá del tope de 200. Esos roles ya ven esos datos; si se quiere limitar o auditar, lo decide Bryan.
