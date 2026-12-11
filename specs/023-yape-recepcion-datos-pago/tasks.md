# 023 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Dos entregas: la 023a (ruta crítica) y la 023b (en
parte), cada una en su PR.

## Entrega 023a · Recepción registra el Yape o la transferencia

- [x] T1 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/pagos-recepcion/`: permisos
  (401, 403 sin leer el cuerpo), aislamiento (404 idéntico, otra academia), lector binario (tipo, 413, límite exacto),
  `X-Pago-Datos`, orden de las decisiones, estado, monto, fecha en Lima con `TZ` distinto, número de operación
  (normalización, entre métodos, de otros orígenes, a la vez), cupo y descuento tras un rechazo (último cupo a la vez),
  escritura y auditoría, sin caja, idempotencia (doble clic simultáneo), carreras con el enlace público, el efectivo y
  la cancelación, archivo (borrado al rechazar, metadatos, falla del almacén), bandeja y aprobación sin cambios
  (criterios 1 a 16, 18 y 19).
- [x] T2 · test-writer · Prueba unitaria de `esSubidaDeComprobanteDeSolicitudDelPanel` y de `esSubidaDeImagen` con la
  ruta nueva (criterio 4).
- [x] T3 · test-writer · E2E protegida `e2e/pruebas/yape-recepcion.spec.ts`: inscribir desde recepción, registrar el
  Yape, aprobar, ticket y carnet; número repetido (criterio 23).
- [x] T4 · tester · Confirmar que T1 a T3 fallan por la razón esperada. Commit «Pruebas protegidas (023): … (en rojo)».
- [x] T5 · backend · `cuerpo-imagen.ts`: función nueva, `esSubidaDeImagen` y el permiso del lector (criterio 4, DT-11).
- [x] T6 · backend · `ComprobanteRecepcionService`: lectura corta, imagen y archivo, transacción con bloqueos, reglas,
  escritura, auditoría, reintento y relectura incierta (criterios 5 a 16, DT-2, DT-3, DT-13).
- [x] T7 · backend · Ruta `PUT solicitudes/:id/comprobante` en `pagos.controller.ts` y registro del servicio en el módulo
  (criterios 1 a 3, DT-1, DT-4).
- [x] T8 · backend · Criterio 17 (DNI del personal, DR-11) con su prueba de integración no protegida.
- [x] T9 · frontend · `DialogoRegistrarComprobante.tsx`, `api.ts`, `hooks.ts`, `mensajes.ts` y el botón en
  `PaginaSolicitudes.tsx`, con su prueba de componentes (criterio 20).
- [x] T10 · frontend · Textos de `/panel/solicitudes` y de `EnlaceDeRecepcion`; actualizar
  `ConfirmacionRecepcion.test.tsx` (criterio 21).
- [x] T11 · backend · Semilla: si hace falta para la E2E, un sembrador de prueba (no la semilla de desarrollo). **No hizo falta:** la E2E usa la siembra por SQL que ya existía (`e2e/utilidades/sembrar-descuentos.ts`), que crea su propia academia.
- [x] T12 · adversarial · Ataque de la 023a (máx. 3 rondas, D-31); `rondas.md`.
- [x] T13 · revisor y tester (a la vez) · Revisión y suite completa con lint y tipos (criterio 38).
- [x] T14 · documentador · Guía de uso y guía local: registrar un Yape desde Solicitudes; marcar tareas; backlog.

## Entrega 023b · Datos de pago al inscribirse y búsqueda

- [ ] T15 · test-writer · Pruebas protegidas: el WhatsApp en la consulta del seguimiento solo con `PENDIENTE_PAGO` o
  `PAGO_RECHAZADO`, solo con valor y nunca de otra academia (criterio 26); el enlace a WhatsApp con su mensaje, sin
  token ni DNI y con `rel="noopener noreferrer"` (criterio 27, prueba de componentes); la búsqueda sin mezclar academias
  y con comodines escapados (criterio 33).
- [ ] T16 · tester · Confirmar T15 en rojo. Commit «Pruebas protegidas (023): … (en rojo)».
- [ ] T17 · backend · Contratos: `whatsappComprobantes` y `buscar` (criterios 24 y 35, DT-7, DT-12).
- [ ] T18 · backend · Configuración y seguimiento con el WhatsApp (criterios 24 y 26).
- [ ] T19 · backend · Búsqueda en `GET /api/solicitudes` (criterios 32 y 33, DT-9).
- [ ] T20 · backend · Correo `SEGUIMIENTO_SOLICITUD` con monto, Yape y WhatsApp (criterio 30, DT-10).
- [ ] T21 · backend · Semilla con el WhatsApp de ejemplo y `semilla-configuracion.test.ts` (criterio 36).
- [ ] T22 · frontend · Campo de configuración (criterio 25).
- [ ] T23 · frontend · `EnlaceWhatsApp` y `mensajeDeWhatsApp`; bloque en el seguimiento (criterios 27 y 28).
- [ ] T24 · frontend · Confirmación con la consulta por token, datos de pago, aviso de 24 horas o fin de mes y «Paga …
  en recepción» una sola vez; actualizar `InscripcionCodigo.test.tsx` si hace falta (criterio 29).
- [ ] T25 · frontend · Texto del paso de la foto (criterio 31).
- [ ] T26 · frontend · Búsqueda en `/panel/solicitudes` (criterio 34).
- [ ] T27 · adversarial · Ataque de los criterios críticos de la 023b (26, 27 y 33).
- [ ] T28 · revisor y tester (a la vez) · Revisión y suite completa con lint y tipos (criterio 38).
- [ ] T29 · documentador · Guías (criterio 37), tareas y backlog.

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (023a: T1 a T4)
- [ ] Pruebas escritas por test-writer y confirmadas en rojo (023b: T15 y T16)
- [x] Pruebas en verde tras la implementación (023a)
- [ ] Pruebas en verde tras la implementación (023b)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (023a: T12)
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas (023b: T27)
