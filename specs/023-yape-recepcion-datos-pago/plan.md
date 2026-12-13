# 023 · Plan técnico

## Módulos afectados

### 023a

- **`backend/src/modulos/pagos/` (nuevos):**
  - `comprobante-recepcion.service.ts`: el caso de uso del registro (criterios 5 a 17), con el esqueleto de
    `clases-particulares/comprobante.service.ts` (016a) y las reglas de `pagos/comprobante.service.ts` (007b);
  - la ruta `PUT solicitudes/:id/comprobante` en `pagos.controller.ts`, junto a `pago-efectivo` (DT-1).
- **`backend/src/comun/http/cuerpo-imagen.ts`:** `esSubidaDeComprobanteDeSolicitudDelPanel`, sumada a `esSubidaDeImagen`
  y al permiso `REGISTRAR_INSCRIPCION_Y_COBRO` del lector (DT-11). `esSubidaDeFotoDelPanel` no cambia.
- **Reutilizado sin cambios:** `bloquearFilasDelCobro`, `leerDniDeLaSolicitud`, `exigirCupoDeLaMatricula`,
  `exigirUsoAlVolverAPagar`, `totalACobrar`, `estadoVisible`, `leerElementosDelPanel`, `leerPago`,
  `recodificarImagen`, `AlmacenArchivos`, `bloquearActorVigente`, `bloquearClasesParaCupo` y los errores de
  `pagos/errores.ts`.
- **`frontend/src/modulos/solicitudes/`:**
  - `DialogoRegistrarComprobante.tsx` (nuevo), con `CampoFoto`/`useFotoElegida` como `DialogoCobrarClase.tsx`;
  - `api.ts` y `hooks.ts`: `registrarComprobante` y `useRegistrarComprobante` (refresca solicitudes, ocupación y la
    bandeja de pagos);
  - `PaginaSolicitudes.tsx`: el botón y los textos (criterios 20 y 21); `mensajes.ts`: los 409 nuevos.
- **`frontend/src/modulos/inscripcion/ConfirmacionInscripcion.tsx`:** solo el texto de `EnlaceDeRecepcion`
  (criterio 21).
- **Pruebas nuevas (023a):** `backend/test/integracion/pagos-recepcion/` (protegidas), la prueba unitaria de la función
  del lector, la de componentes del diálogo y `e2e/pruebas/yape-recepcion.spec.ts` (protegida).

### 023b

- **`packages/contratos/src/configuracion.ts`:** `whatsappComprobantes` en `CAMPOS_DATOS_DE_PAGO`,
  `CLAVES_CONFIGURACION` (`whatsapp_comprobantes`, tipo `celular`), `ESQUEMAS_DATOS_DE_PAGO` (`telefonoCelularSchema`),
  `datosDePagoSchema` y `actualizarConfiguracionSchema` (DT-7, DT-12).
- **`packages/contratos/src/solicitudes.ts`:** `buscar` opcional en `consultaListaSolicitudesSchema` (criterio 32).
- **`backend/src/modulos/configuracion/dominio/valores.ts`:** el tipo `celular` ya existe; solo la clave nueva.
- **`backend/src/modulos/inscripciones/`:**
  - `seguimiento.service.ts`: sin cambios de código si `datosDePagoDe` recorre `CAMPOS_DATOS_DE_PAGO` (lo hace);
  - `solicitudes.controller.ts` y `solicitudes.service.ts`: leer `buscar` con `parametroCrudo` y pasarlo;
  - `panel-solicitudes.ts`: la condición de búsqueda (DT-9);
  - `inscripciones.service.ts`: la configuración en la transacción del envío y las claves nuevas del correo (DT-10).
- **`backend/prisma/seed.ts`:** el WhatsApp de ejemplo de `delfines` (criterio 36).
- **`frontend/src/modulos/`:**
  - `configuracion/PaginaConfiguracion.tsx`: el campo (criterio 25; la sección ya recorre los campos);
  - `seguimiento/SeccionComprobante.tsx`: el bloque de WhatsApp dentro de `DatosDePagoDeLaAcademia`, exportado para la
    confirmación; un `EnlaceWhatsApp` compartido con el armado del mensaje (`mensajeDeWhatsApp`, función pura);
  - `inscripcion/ConfirmacionInscripcion.tsx` e `InscripcionPublica` (o donde se monte): la consulta con el token en
    memoria y los textos (criterio 29);
  - `inscripcion/pasos/PasoFoto.tsx`: el texto (criterio 31);
  - `solicitudes/PaginaSolicitudes.tsx`, `hooks.ts` y `api.ts`: la búsqueda (criterio 34).
- **Pruebas no protegidas que se actualizan (023b):** `backend/test/integracion/semilla/semilla-configuracion.test.ts`
  (lista exacta de claves de `delfines`), `frontend/src/modulos/inscripcion/InscripcionCodigo.test.tsx` y
  `seguimiento/SeguimientoDescuento.test.tsx` si cambia el texto alrededor de «Paga … en recepción» (la frase se
  conserva), `ConfirmacionRecepcion.test.tsx` (criterio 21, 023a).
- **Lista al cierre de la 023b** (pruebas no protegidas creadas o actualizadas; commits `366420b`, `92e18fb` y `2cbe673`):
  - backend: `backend/src/modulos/inscripciones/dominio/busqueda-solicitudes.test.ts` (nueva, unitaria de la búsqueda),
    `backend/test/integracion/inscripciones/busqueda-solicitudes-023b.test.ts` y
    `backend/test/integracion/inscripciones/correo-datos-de-pago-023b.test.ts` (nuevas),
    `backend/src/modulos/configuracion/dominio/valores.test.ts`, `backend/test/integracion/pagos/datos-de-pago-007b.test.ts`
    y `backend/test/integracion/semilla/semilla-configuracion.test.ts` (actualizadas);
  - contratos: `packages/contratos/src/datos-pago-023b.test.ts` (nueva);
  - frontend: `frontend/src/modulos/configuracion/ConfiguracionDatosDePago.test.tsx` (actualizada: el campo, criterio 25),
    `frontend/src/modulos/inscripcion/ConfirmacionDatosDePago.test.tsx` y `frontend/src/modulos/inscripcion/PasoFoto.test.tsx`
    (nuevas), `frontend/src/modulos/inscripcion/ConfirmacionDiseno.test.tsx` (actualizada: el aviso de la reserva),
    `frontend/src/modulos/seguimiento/SeguimientoWhatsApp.test.tsx` y `frontend/src/modulos/solicitudes/BusquedaDeSolicitudes.test.tsx`
    (nuevas);
  - sin cambios en la 023b: `InscripcionCodigo.test.tsx`, `SeguimientoDescuento.test.tsx` y `ConfirmacionRecepcion.test.tsx`.
    La frase «Paga … en recepción» se conservó, así que no hizo falta tocarlas.
- **Protegidas de la 023b** (T15, commit `88819f1`, en rojo; no se modificaron después):
  `backend/test/integracion/datos-pago-023b/whatsapp-seguimiento.test.ts`,
  `backend/test/integracion/datos-pago-023b/busqueda-solicitudes.test.ts`,
  `frontend/src/modulos/seguimiento/EnlaceWhatsApp.test.tsx` y `frontend/src/enlace-whatsapp-referrer.test.ts`.

## Diseño

### `PUT /api/solicitudes/{id}/comprobante` (023a)

Antes del controlador: el middleware de academia (sesión), el lector binario (permiso, tipo y tamaño) y el guard.

1. **Controlador.** Toma `req.body` (Buffer), el tipo de `Content-Type` (`tipoDeMedio`), `X-Pago-Datos` crudo, el `{id}`
   crudo y la IP. Responde 201 o 200 según `creado`.
2. **`leerDatos`.** La de la 016a (ASCII, ≤ 1024 bytes, JSON, `datosComprobanteSchema`); luego
   `normalizarNumeroOperacion`.
3. **Lectura corta** (`conAcademia`, sin bloquear la solicitud): `bloquearActorVigente`; la fila de la solicitud por id
   (un id que no es UUID se trata como «no existe» sin consultar: 404); la clave (`leerPagoDeLaClave` +
   `esElMismoComprobante` de la 007b: misma matrícula, método, monto, fecha y número normalizado → 200 con
   `respuestaDe`; otra cosa → 409); la fecha (`hoyEnLima(ahora)` y `hoyEnLima(s.creado_en)`); el estado
   (`estadoVisible` → 409, DT-3).
4. **Imagen:** `recodificarImagen(cuerpo, tipo, COMPROBANTE_LADO_GUARDADO)`; `pagoId = randomUUID()`; clave
   `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg`; `almacen.guardar`. Si falla, 500 sin causa.
5. **Transacción** (`conAcademia`, con un reintento ante `pagos_academia_id_clave_idempotencia_key` o
   `pagos_un_abierto_por_matricula`, como la 016a, DT-13):
   1. `bloquearActorVigente` (otra vez: es la transacción de escritura, DT-5 de 002);
   2. `leerDniDeLaSolicitud` y `bloquearFilasDelCobro` (consultivo del DNI → alumno → solicitud → matrícula → pagos);
   3. `bloquearClasesParaCupo(tx, filas.claseIds)`, siempre;
   4. `ahora = reloj.ahora()`;
   5. la clave otra vez (200 o 409);
   6. el estado otra vez (`estadoVisible` con las filas bloqueadas) → 409;
   7. el monto (`totalACobrar(filas.matricula)`) → 409 `MONTO_DISTINTO`;
   8. el número de operación (la consulta de la 007b) → 409;
   9. si `PAGO_RECHAZADO`: `exigirCupoDeLaMatricula` y `exigirUsoAlVolverAPagar`;
   10. si el alumno es cliente: el `EXISTS` de `usuarios` con su DNI → 409 `DNI_DEL_PERSONAL` (criterio 17, DR-11;
       sin bloqueo, como el paso 1 de `confirmarPagoEnTransaccion`);
   11. `INSERT` del pago (`registrado_por = actor.id`, `ip_origen`), `UPDATE` de la matrícula (`RESERVADA`, sin
       vencimiento) y la auditoría `PAGO_COMPROBANTE_REGISTRADO` con actor `USUARIO`;
   12. `respuestaDe(tx, ahora, solicitudId, pagoId)`: `leerPago` y `leerElementosDelPanel({ id })`.
6. **Después:** si la transacción rechazó (`ErrorNegocio`, academia, índice único mapeado con `rechazoDeLaBase` de la
   007b), borrar el archivo y relanzar; si fue un 200, borrar el archivo; con otro error, la relectura `FOR SHARE` de la
   007b (`ESPERA_RELECTURA_MS`). Sin correos ni otros efectos.

### Búsqueda (023b)

`leerElementosDelPanel(tx, ahora, { filtro, buscar })` agrega `AND (…)` con las alternativas que apliquen:

- `s.codigo = ${codigo}` si el texto, en mayúsculas y sin espacios, cumple `^(AQ-?)?[0-9A-HJKMNP-TV-Z]{6}$` (el código se
  arma como `AQ-` y los 6 últimos);
- `a.dni = ${dni}` si son 8 dígitos;
- siempre, para cada palabra (hasta 5): `translate(lower(a.nombres || ' ' || a.apellidos), 'áéíóúüñ', 'aeiouun') LIKE
  '%' || ${palabraNormalizada} || '%' ESCAPE '\'`, con `%`, `_` y `\` escapados en TypeScript y la palabra pasada por la
  misma normalización (minúsculas y `translate` equivalente).

Todo como parámetros de `Prisma.sql`, nunca concatenado. El índice no hace falta con el tope de 200 y el volumen de una
academia; si crece, se evalúa `pg_trgm` en otra historia.

### WhatsApp y confirmación (023b)

- **Mensaje** (`mensajeDeWhatsApp({ codigo, nombre, monto })`, función pura en el frontend):
  `Hola, les envío el comprobante de pago de la solicitud ${codigo} de ${nombre}, por ${formatearSoles(monto)}.`;
  enlace `https://wa.me/51${numero}?text=${encodeURIComponent(mensaje)}`.
- **Monto del mensaje y de la confirmación:** el `monto` de la vista de seguimiento (ya es el total con descuento, 015).
- **Confirmación:** al montar con el 201, `useMutation` (o `useQuery` sin reintentos) de la consulta por token; el token
  vive solo en el estado de React que ya lo tiene. Mientras carga, la confirmación se ve como hoy; si falla, también.
- **Correo:** en la transacción de `enviar`, `leerConfiguracion(tx)` solo si `destinatariosDelEnlace(datos)` no es
  vacío; `enviarCorreos` recibe `{ monto, yapeNumero?, yapeTitular?, whatsappComprobantes? }` y los suma a `datos` solo
  con valor.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** La ruta va en `pagos.controller.ts` con un servicio nuevo `ComprobanteRecepcionService`. | Ponerla en `SolicitudesController` (inscripciones). | El cobro en efectivo de la solicitud ya vive en pagos y comparte bloqueos, errores y respuesta. |
| **DT-2.** Servicio nuevo con el esqueleto de la 016a; no se toca `pagos/comprobante.service.ts`. | Generalizar `registrarEnTransaccion` de la 007b con un actor opcional. | El comprobante público tiene pruebas protegidas extensas; cambiarlo arriesga regresiones. La duplicación ya es deuda anotada (007b y 010a) y se limpia en una historia propia. |
| **DT-3.** `VENCIDA` y `CANCELADA` responden 409 `SOLICITUD_NO_COBRABLE` con `{ estado }`. | `SOLICITUD_NO_EDITABLE`, el código de la ruta pública. | La regla de P4 es la misma («no con la reserva vencida»); en el panel el cobro en efectivo ya usa `SOLICITUD_NO_COBRABLE` y la web ya lo explica («la persona debe volver a inscribirse»), mientras que el mensaje de `SOLICITUD_NO_EDITABLE` dice «Acércate a recepción». **El orquestador puede invertirlo** sin cambiar nada más. |
| **DT-4.** La respuesta es `respuestaCobroSchema` (`{ pago, solicitud }`). | La vista de seguimiento, como la ruta pública. | Es lo que el panel necesita para refrescar la tarjeta, igual que el efectivo. |
| **DT-5.** Datos en `X-Pago-Datos` con la regla ASCII de la 016a. | `multipart/form-data`. | Mismo lector binario y mismo contrato en las tres rutas con sesión; sin dependencias nuevas. |
| **DT-6.** La bandeja no muestra «Registrado por recepción». | Sumar `registradoPor` a `pagoPendienteSchema`. | La prueba protegida `pagos-007b-protegido.test.ts:248` rechaza a propósito «quién lo registró»; cambiarla exige una decisión del responsable y un commit de pruebas protegidas. Queda en la auditoría. |
| **DT-7.** El WhatsApp es un séptimo dato de pago, dentro de `datosDePago`. | Una clave aparte `academia.whatsapp` en la consulta. | Hereda sin código las reglas del criterio 53 de 007 (solo con valor y solo si puede pagar); las pruebas protegidas con `toEqual({ nombre, telefono })` no cambian porque esas academias no tienen datos de pago. |
| **DT-8.** La confirmación pide la consulta con el token en memoria. | Sumar los datos al 201, o exponerlos en `GET /api/a/{nombreCorto}`. | El 201 lo fijan `envio-correcto.test.ts:77-85` e `inscripcion-010d-protegido.test.ts:218-240`; la lectura pública de la academia no debe llevar datos de pago (decisión del orquestador). |
| **DT-9.** Búsqueda: OR de código, DNI exacto y palabras del nombre, sin tildes con `translate`, `LIKE` escapado, hasta 5 palabras. | `unaccent` o `pg_trgm`; DNI por prefijo. | Sin extensiones nuevas ni migración; el DNI exacto evita listar por dígitos sueltos; con tope de 200 el costo es acotado. |
| **DT-10.** La configuración para el correo se lee dentro de la transacción de la inscripción, solo si hay destinatarios. | Leerla después del `COMMIT` en otra transacción. | Una sola lectura corta, sin caché (regla de la 003); el correo sigue saliendo después de confirmar. |
| **DT-11.** Función propia del lector binario para la ruta nueva. | Ampliar `esSubidaDeFotoDelPanel`. | `cuerpo-imagen.test.ts:110` fija que `/solicitudes/abc/comprobante` no es la foto del panel. |
| **DT-12.** Nombre `whatsappComprobantes` / `whatsapp_comprobantes`. | `whatsapp` a secas. | Dice para qué es y no se confunde con el teléfono. |
| **DT-13.** Un reintento de la transacción ante el índice de la clave o de «un pago abierto por matrícula». | Mapear el choque directo a 409, como la 007b. | Así un doble clic que cruza las dos transacciones responde 200 y no 409 (criterio 14), igual que la 016a. |
| **DT-14.** Con más de 5 palabras en `buscar`, solo cuentan las 5 primeras (no es un 400); el enlace a WhatsApp y su mensaje se prueban por comportamiento en el seguimiento y la confirmación, y `ConfirmacionInscripcion` conserva sus propiedades de hoy (las fija la prueba protegida). Sin número de WhatsApp, la página no muestra la palabra «WhatsApp». | 400 con la sexta palabra. | El tope solo acota el costo; ignorar el resto no filtra de más ni da error a quien pega un nombre largo. |

## Migraciones

- Ninguna (criterio «Cambios al modelo de datos» de `spec.md`).

## Pruebas protegidas existentes que fijan lo que no debe cambiar

Ninguna se modifica. Estas las debe respetar la implementación:

- `e2e/pruebas/descuentos.spec.ts` (015): en la confirmación, `getByText('Paga S/ … en recepción')` (línea 186, una
  sola coincidencia y en un solo elemento), la región «Monto a pagar» (línea 56) y la etiqueta «Descuento aplicado»
  (línea 185), únicas (criterio 29); en Solicitudes, el botón `Cobrar en efectivo la solicitud {código}` (línea 211,
  coincidencia parcial del nombre: el botón nuevo no debe contener ese texto, criterio 20).
- `backend/test/integracion/inscripciones/seguimiento.test.ts:99,106` (005) y
  `backend/test/integracion/pagos/seguimiento-confirmada.test.ts:105` (007): `toEqual` de `academia` sin datos de
  pago (criterio 26, DT-7).
- `packages/contratos/src/pagos-007b-protegido.test.ts:248` (007): `pagoPendienteSchema` rechaza `registradoPor`
  (DT-6).
- `backend/test/integracion/inscripciones/envio-correcto.test.ts:77-85` y
  `packages/contratos/src/inscripcion-010d-protegido.test.ts:218-240`: el 201 de la inscripción (DT-8).
- `backend/test/integracion/inscripciones/correo.test.ts`, `correo-simulado.test.ts` y
  `correo-destinatarios-respuestas-ronda1.test.ts` (005): el código y el enlace viajan en `datos`; el registro simulado
  no lleva destinatario, enlace ni token (criterio 30: solo se suman claves).
- `backend/test/integracion/panel-alumno/inventario-de-escrituras.test.ts` (011) y su par de la 012: recorren todas las
  escrituras registradas; la ruta nueva entra sola y debe responder 403 a `ALUMNO` y `ENTRENADOR` sin leer el cuerpo.
- `backend/src/comun/http/cuerpo-imagen.test.ts:110` (no lleva la marca, pero se trata como fija): DT-11.

## Riesgos

- **Duplicación** con `pagos/comprobante.service.ts` y la 016a (DT-2): se acepta y se anota como deuda.
- **El diálogo usa la fecha de hoy de la API** (`useHoyEnLima`), no la del navegador (deuda de la 010a).
- **Consulta extra en la confirmación** (DT-8): una petición pública más por inscripción, dentro de los límites.
- **Búsqueda sin índice** (DT-9): aceptable con el volumen de una academia y el tope de 200.
