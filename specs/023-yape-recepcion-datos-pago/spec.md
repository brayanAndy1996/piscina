# 023 · Pago por Yape desde recepción y datos de pago al inscribirse

- **Historias y requerimientos:** HU-01 (inscripción), HU-07 (cobro en recepción), HU-08 (comprobante de Yape o
  transferencia), HU-09 (verificación), RN-01, RN-04, RN-11, RN-28, RNF-05, RNF-06, RNF-12; D-04, D-05, D-07, D-08,
  D-19, D-20, D-23, D-29, D-31, **D-34** y **D-35**. Cambia la DR-7 de la 007 (por D-34).
- **Decisiones que esta historia aplica:** las reglas de `docs/arquitectura.md` «Escrituras de usuarios de la academia»
  (DT-5 de 002), «Cupo de una clase» (004), «Inscripción pública, reserva y seguimiento (005a)», las de la caja (006:
  el Yape entra a la caja al aprobarlo) y las de la 007 (`pagos`, número de operación, bandeja, confirmación).
- **Ruta crítica:** **023a sí; 023b en parte.** La 023a crea una escritura de pagos con sesión (verificación de pagos,
  aforo tras un rechazo, idempotencia, archivos y aislamiento). En la 023b son críticos lo que se expone en la ruta
  pública de seguimiento, el enlace a WhatsApp (que no debe filtrar el token) y el aislamiento de la búsqueda; la
  configuración, la confirmación, el correo simulado y los textos no lo son.
- **Estado:** borrador (10/12/2026). Decisiones P1 a P8 aprobadas por Bryan el 10/12/2026 (D-34 y D-35).
- **Entregas (dos PR desde esta carpeta, como la 005):** **023a** (criterios 1 a 23) y **023b** (criterios 24 a 38),
  en ese orden; la 023b empieza con la 023a unida.

## Objetivo

Hoy, quien paga con Yape en el mostrador solo puede subir el comprobante desde su propio enlace (DR-7 de 007). Con esta
historia recepción registra el Yape o la transferencia de una solicitud con la foto del comprobante, y el pago queda en
«Pagos por verificar» como cualquier otro (023a). Además, la persona que se inscribe ve desde el primer momento cómo
pagar: el número de Yape, el monto, el WhatsApp de la academia para enviar el comprobante y hasta cuándo se le guarda el
cupo; y recepción encuentra una solicitud por su código, DNI o nombre (023b).

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **023a: permisos, entrada y aislamiento (1 a 5):** matriz 2.1, academia de la sesión, lector binario antes de leer el
  cuerpo, errores que no filtran datos (D-23, D-29, RNF-06).
- **023a: reglas del pago (6 a 13):** estado, monto exacto, fecha en Lima, número de operación sin duplicados, cupo y
  descuento tras un rechazo, escritura sin caja y auditoría (RN-04, RN-28, D-04, D-07). Es «Pagos y verificación» de
  CLAUDE.md.
- **023a: idempotencia, carreras y archivos (14 a 16):** un doble clic no registra dos pagos; carreras con el enlace
  público, el efectivo y la cancelación; el comprobante es evidencia y no se pierde ni queda huérfano con su pago.
- **023a: lo existente que sigue igual (18 y 23):** la bandeja, la aprobación (caja, cuenta y carnet) y el rechazo; E2E
  del flujo completo.
- **023b (26, 27 y 33):** el WhatsApp de la academia solo se expone en la ruta pública cuando la persona puede pagar; el
  enlace a WhatsApp no lleva ni filtra el token; la búsqueda no mezcla academias ni deja pasar comodines.

Llevan _(prueba obligatoria)_, sin ser críticos: 17 (provisional, P-1), 19 a 22, 24, 25, 28 a 32 y 34 a 37. El 38 lo
verifica el revisor.

## Definiciones

- **Solicitud registrable:** una solicitud de la academia de la sesión cuyo estado visible (`estadoVisible`, 005 y 007)
  es `PENDIENTE_PAGO` (la reserva no venció con «ahora») o `PAGO_RECHAZADO` (el mes de su matrícula no terminó en Lima).
- **Total a cobrar:** `totalACobrar(matrícula)` (007, criterio 10): con el ajuste y el descuento, redondeado una vez
  hacia arriba al sol (D-03). Es el `monto` del elemento del panel.
- **Hoy y «ahora»:** la fecha y el instante de Lima del reloj inyectable (`RELOJ`), con `hoyEnLima`, sin depender de la
  zona del proceso ni de la base.
- **Comprobante de recepción:** un pago `PENDIENTE_VERIFICACION` de una solicitud con `registrado_por` no nulo (el
  usuario de recepción). El del enlace público tiene `registrado_por` nulo. Para la bandeja y la aprobación son iguales.
- **Número normalizado:** `normalizarNumeroOperacion` (007): sin separadores, en mayúsculas y sin ceros a la izquierda.

## Criterios de aceptación

### Entrega 023a · Recepción registra el Yape o la transferencia (ruta crítica)

#### A. Permisos, entrada y aislamiento

1. **Ruta y permiso.** `PUT /api/solicitudes/{id}/comprobante` lleva `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')`
   (`ADMIN` y `SECRETARIA`, sección 2.1). El cuerpo es la imagen binaria (`image/jpeg` o `image/png`) y los datos van en
   `X-Pago-Datos` (`datosComprobanteSchema`, el contrato del comprobante público). Con una solicitud registrable y datos
   válidos responde **201** con `{ pago, solicitud }` (`respuestaCobroSchema`: `pagoSchema` y el elemento del panel ya
   `EN_VERIFICACION`); un reintento con la misma clave y los mismos datos responde **200** con lo mismo (criterio 14).
   _(crítico)_ (HU-08, D-34)
2. **Quién no puede.** Sin sesión de academia responde 401 sin leer el cuerpo; con el cambio de contraseña pendiente o
   la academia suspendida, lo mismo que las demás rutas del panel (002, 001). `ENTRENADOR` y `ALUMNO` reciben 403
   `SIN_PERMISO` **sin que se lea el cuerpo** (con `Connection: close`), sin guardar archivo, sin escribir y sin auditar.
   El Superadmin no tiene sesión de academia ni ruta aquí (D-29). _(crítico)_ (RN-21, RNF-06)
3. **Aislamiento.** La academia sale solo de la sesión. Un `{id}` de otra academia, uno que no existe y uno que no es
   UUID responden el mismo 404 `NO_ENCONTRADO` (mismo cuerpo y mismas cabeceras), sin guardar archivo, sin escribir y
   sin auditar; un `?academiaId=` o cualquier otro parámetro de la consulta no cambia nada. Toda lectura y escritura
   corre con `conAcademia` y la seguridad a nivel de fila (RLS). Lo que registra recepción de la academia A nunca aparece
   en la bandeja, la lista ni el seguimiento de B. _(crítico)_ (D-23)
4. **Lector binario.** La ruta usa el lector binario de `cuerpo-imagen.ts` con una función propia
   (`esSubidaDeComprobanteDeSolicitudDelPanel`, regex `^/solicitudes/[^/]+/comprobante/?$`, sin distinguir mayúsculas,
   solo `PUT`) y el permiso `REGISTRAR_INSCRIPCION_Y_COBRO`; `esSubidaDeFotoDelPanel` no cambia
   (`/solicitudes/abc/comprobante` sigue sin ser la foto del panel). En orden, antes de buscar la solicitud: sin el
   permiso, pasa al guard sin leer (criterio 2); un tipo distinto de `image/jpeg` o `image/png`, o un
   `Content-Encoding` que no sea `identity`, responde 400 `IMAGEN_NO_VALIDA` sin leer; un `Content-Length` mayor que
   5 242 880 bytes, o un cuerpo sin largo que pasa ese límite, responde 413 `CARGA_EXCESIVA`. Exactamente 5 242 880
   bytes sigue adelante. _(crítico)_ (D-21; criterio 34 de 005)
5. **Datos del pago.** `X-Pago-Datos` debe ser un JSON ASCII de hasta 1024 bytes que cumple `datosComprobanteSchema`
   (estricto): `{ claveIdempotencia, metodo: 'YAPE' | 'TRANSFERENCIA', numeroOperacion, monto, fechaOperacion }`. Sin la
   cabecera, repetida, con bytes fuera de ASCII, demasiado larga o que no es JSON: 400 `SOLICITUD_INVALIDA`; un valor que
   no cumple el esquema (también `EFECTIVO`, un campo de más como `academiaId`, `registradoPor` o `estado`, o un número
   de operación que no se puede normalizar): 400 con `detalles.errores[].campo`. Se decide antes del 404 del `{id}` (como
   la 016a). _(crítico)_ (criterios 36 a 38 de 007)

#### B. Reglas del registro

6. **Orden de las decisiones.** Después del middleware, el guard, el lector binario y `X-Pago-Datos`:
   1. una lectura corta, sin bloquear la solicitud ni tocar archivos: `bloquearActorVigente` (401), la solicitud (404),
      la clave de idempotencia (200 o 409, criterio 14), la fecha de la operación (400, criterio 9) y el estado (409,
      criterio 7);
   2. la imagen, fuera de toda transacción (400 `IMAGEN_NO_VALIDA`, criterio 16), y el archivo guardado;
   3. la transacción: bloqueos (criterio 15), «ahora» después de bloquear las clases, y de nuevo la clave, el estado, el
      monto (criterio 8), el número de operación (criterio 10), tras un rechazo el cupo y el descuento (criterio 11) y el
      DNI del personal (criterio 17); luego la escritura (criterio 12).

   La primera que falla decide la respuesta. Ninguna decisión de la lectura corta guarda un archivo. _(crítico)_
7. **Estado.** Solo se registra en una solicitud registrable. Con el estado visible calculado con «ahora» (en la lectura
   corta y otra vez en la transacción, después de los bloqueos):
   - `CONFIRMADA` → 409 `SOLICITUD_YA_PAGADA`;
   - `EN_VERIFICACION` → 409 `PAGO_EN_VERIFICACION` (ya hay un comprobante en revisión, del enlace o de recepción);
   - `VENCIDA` (también en el instante exacto `reserva_vence_en = ahora`, y una `PAGO_RECHAZADO` de un mes ya terminado)
     o `CANCELADA` → 409 `SOLICITUD_NO_COBRABLE` con `detalles: { estado }`, el mismo código del cobro en efectivo del
     panel (DR-10 de 007: la persona vuelve a inscribirse; DT-3).

   _(crítico)_ (RN-28, D-34 P4)
8. **Monto exacto.** `monto` debe ser igual al total a cobrar (comparación de `Decimal`, `42` = `42.00`). Si no, 409
   `MONTO_DISTINTO` con `detalles: { total }` (dos decimales) y nada cambia. Ni pagos parciales ni de más (DR-6 de 007).
   Si el administrador ajustó el monto o se aplicó o quitó un código mientras recepción llenaba el formulario, decide el
   total con lo ya confirmado al bloquear. _(crítico)_ (D-03)
9. **Fecha de la operación.** `fechaOperacion` no puede ser posterior a hoy en Lima ni anterior al día en Lima en que se
   creó la solicitud; si no, 400 `SOLICITUD_INVALIDA` con el campo `fechaOperacion`. Los bordes se prueban con el reloj
   inyectable en 23:59:59 y 00:00:00 de Lima, con el proceso en otra zona horaria (por ejemplo `TZ=UTC` y
   `TZ=Asia/Tokyo`). _(crítico)_ (RNF-12, D-04)
10. **Número de operación sin duplicados.** No puede existir otro pago `PENDIENTE_VERIFICACION` o `CONFIRMADO` de la
    academia, del **mismo método**, con el mismo número normalizado, venga de donde venga (enlace público, recepción,
    renovación o clase particular). Si existe, 409 `NUMERO_OPERACION_YA_USADO`, sin `detalles` (no dice de quién es). Se
    tratan como el mismo número, por ejemplo, `" 0001 2345 "`, `"1-2345"` y `"12345"`, o `"abc12"` y `"ABC12"`. El mismo
    número en un Yape y en una transferencia se acepta (DR-9 de 007), y el de un pago `RECHAZADO` se puede volver a usar.
    Con dos registros a la vez del mismo número para solicitudes distintas, uno responde 201 y el otro 409 (lo decide el
    índice `pagos_numero_operacion_abierto_key`, nunca un 500). _(crítico)_ (D-07)
11. **Cupo y descuento tras un rechazo.** Con la solicitud `PAGO_RECHAZADO` (su matrícula está `CANCELADA` y su cupo se
    liberó), el registro vuelve a pedir el cupo de todas sus clases con `exigirCupoDeLaMatricula` (409 `SIN_CUPO` con
    `clasesSinCupo`) y, si tiene un código, su uso con `exigirUsoAlVolverAPagar` (409 `DESCUENTO_NO_APLICABLE`), igual
    que el comprobante público y el cobro en efectivo. Con la reserva vigente (`PENDIENTE_PAGO`) el cupo ya es suyo y no
    se cuenta. Nunca hay más inscritos que el aforo, aunque recepción registre para una rechazada a la vez que otra
    persona toma el último cupo (inscripción pública, renovación, cambio de horario u otro registro): uno responde 201 y
    el otro su 409. _(crítico)_ (RN-11, RN-28)
12. **Lo que se escribe.** En una sola transacción:
    - un pago `PENDIENTE_VERIFICACION`, concepto `INSCRIPCION`, con el método, el monto igual al total, el número de
      operación como se escribió (recortado) y su normalizado, la fecha de la operación, la clave del comprobante, la IP
      de origen, `registrado_por` = el usuario de recepción, `registrado_en` = «ahora», la clave de idempotencia en
      minúsculas y `verificado_por`, `verificado_en`, `numero_ticket` y `caja_id` nulos;
    - la matrícula pasa a `RESERVADA` con `reserva_vence_en` nulo (RN-28: con el comprobante en revisión la reserva no
      vence);
    - la auditoría `PAGO_COMPROBANTE_REGISTRADO` (entidad `pago`, actor `USUARIO` con su id, la IP y `datosDespues:
      { matriculaId, metodo, monto, numeroOperacionNormalizado, fechaOperacion }`, sin DNI ni datos de la persona).

    No cambia la fila de la solicitud, no crea la cuenta ni el carnet y no envía correos. _(crítico)_ (RN-22, D-34)
13. **Sin caja.** Registrar el comprobante no exige la caja abierta ni toca `cajas` ni `movimientos_caja`: funciona con la
    caja cerrada, sin caja de hoy y con la caja de un día anterior abierta. El ingreso entra recién al aprobar, a la caja
    abierta de ese momento (D-04, criterio 18). _(crítico)_ (D-04)
14. **Idempotencia.** La clave de idempotencia es única por academia entre todos los pagos. Con una clave ya usada:
    - si su pago es de la misma matrícula, con el mismo método, monto, fecha de la operación y número normalizado,
      responde 200 con el `{ pago, solicitud }` actuales, sin escribir ni auditar, y sin conservar archivo nuevo (si ya
      lo guardó, lo borra);
    - si no, 409 `CLAVE_YA_USADA`.

    Dos envíos simultáneos con la misma clave (doble clic) dejan un solo pago, un solo archivo referenciado y una sola
    auditoría; uno responde 201 y el otro 200. _(crítico)_
15. **Carreras con la misma solicitud.** La transacción bloquea en el orden de la regla: `bloquearActorVigente` →
    consultivo del DNI → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `pagos` → `bloquearClasesParaCupo` (todas
    las clases de la matrícula, en una sola llamada, siempre) → tras un rechazo, el código de descuento. Ninguna carrera
    responde 500 ni `40P01`:
    - recepción y el enlace público a la vez (claves distintas): queda a lo sumo un pago pendiente; el otro responde 409
      `PAGO_EN_VERIFICACION` y su archivo se borra;
    - recepción y el cobro en efectivo: uno gana; el otro responde 409 `PAGO_EN_VERIFICACION` o `SOLICITUD_YA_PAGADA`;
    - recepción y la cancelación: uno gana; el registro responde 409 `SOLICITUD_NO_COBRABLE` o la cancelación 409
      `SOLICITUD_CON_PAGO_PENDIENTE`;
    - recepción y el ajuste de monto o el código: decide el criterio 8.
    - recepción en el instante en que vence la reserva: decide «ahora» leído después de bloquear (criterio 7).

    _(crítico)_
16. **El comprobante.** La imagen se valida (firma, `sharp`, lados y megapíxeles; si no sirve, 400 `IMAGEN_NO_VALIDA` sin
    `detalles`) y se vuelve a codificar como JPEG de como mucho 2000 px de lado, sin metadatos (EXIF, GPS), fuera de toda
    transacción. Se guarda en `AlmacenArchivos` con una clave del servidor
    (`academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg`) **antes** de la transacción. Si la transacción
    rechaza (cualquier 4xx o un índice único), el archivo nuevo se borra; si no se sabe si el `COMMIT` llegó, se relee el
    pago por su id con `FOR SHARE` y espera acotada, y se conserva solo si el pago quedó. Un comprobante referenciado por
    su pago nunca se borra (es evidencia). Si el almacén falla al guardar: 500 sin la ruta del archivo y la base no
    cambia. `GET /api/pagos/{id}/comprobante` lo devuelve igual que el del enlace. _(crítico)_ (criterio 40 de 007)
17. **DNI del personal (provisional, pregunta P-1).** Si el alumno de la solicitud todavía es cliente (sin cuenta) y ya
    existe un usuario de la academia con su DNI, el registro responde 409 `DNI_DEL_PERSONAL` sin escribir (su aprobación
    respondería siempre ese 409, DR-1 de 007). _(prueba obligatoria)_ (DR-1 de 007; R2-1 de la 007b)
18. **Bandeja, aprobación y rechazo sin cambios.** El comprobante de recepción aparece en `GET /api/pagos/pendientes` con
    las mismas claves de siempre (`pagoPendienteSchema` no cambia: sin quién lo registró), se ve con
    `GET /api/pagos/{id}/comprobante` y se resuelve como cualquier otro:
    - **aprobar** (`VERIFICAR_PAGOS`) exige la caja de hoy abierta; el pago pasa a `CONFIRMADO` con su ticket, el ingreso
      entra a esa caja con su método (no suma al efectivo esperado), la solicitud queda `CONFIRMADA`, se crea la cuenta del
      alumno y su carnet, y sale el correo de pago confirmado;
    - **rechazar** libera el cupo y deja la solicitud `PAGO_RECHAZADO`, con su correo.

    La misma persona que lo registró puede aprobarlo si tiene `VERIFICAR_PAGOS` (D-34 P2). _(crítico)_ (HU-09, D-04)
19. **Lo que se ve después.** El elemento de la solicitud en `GET /api/solicitudes` queda `EN_VERIFICACION`, con `pago`
    (método, estado, monto, número de operación y fecha de la operación) y `reservaVenceEn: null`. El seguimiento público
    de esa solicitud muestra la vista `EN_VERIFICACION` de siempre, sin decir quién lo registró. _(prueba obligatoria)_

#### C. Web y contratos (023a)

20. **Registrar desde Solicitudes.** En `/panel/solicitudes`, con `REGISTRAR_INSCRIPCION_Y_COBRO`, las tarjetas
    `PENDIENTE_PAGO` y `PAGO_RECHAZADO` muestran «Registrar Yape o transferencia» junto a «Cobrar en efectivo», con el
    nombre accesible «Registrar el Yape o la transferencia de la solicitud {código}» (no debe contener «Cobrar en
    efectivo la solicitud», que busca la E2E protegida de la 015, `descuentos.spec.ts:211`). El diálogo
    muestra el código, el nombre y el total, y pide: método (Yape o transferencia), número de operación, monto (con el
    total ya escrito), fecha de la operación (por omisión, hoy en Lima según la API; mínima, el día de la solicitud;
    máxima, hoy) y la foto del comprobante (archivo o cámara, con vista previa y aviso si no es JPG o PNG o pasa de
    5 MB, antes de enviar). No exige la caja abierta. Genera la clave de idempotencia al abrir y no la cambia entre
    intentos; mientras envía no deja enviar otra vez. Al terminar dice «Comprobante registrado. Queda en Pagos por
    verificar.» y, con `VERIFICAR_PAGOS`, ofrece «Verificar ahora» (enlace a `/panel/pagos`). Los 409 se muestran con su
    mensaje (`MONTO_DISTINTO` con el total actual) y la lista se vuelve a pedir; las claves de consulta llevan la
    identidad de la sesión. _(prueba obligatoria, de componentes)_ (D-34)
21. **Textos de recepción.** La introducción de `/panel/solicitudes` dice que recepción cobra en efectivo o registra el
    comprobante de Yape o transferencia, que queda en «Pagos por verificar». El aviso de recepción de la confirmación de
    la inscripción (criterio 34 de 007) dice que en las solicitudes se cobra en efectivo o se registra el Yape; el texto
    del enlace «Ir a cobrar en las solicitudes» no cambia. _(prueba obligatoria, de componentes)_
22. **Contratos.** No cambia ningún esquema existente: la ruta usa `datosComprobanteSchema`, `CABECERA_DATOS_PAGO` y
    `respuestaCobroSchema`. La web arma la cabecera con la misma función que el seguimiento (JSON con los no ASCII
    escapados). _(prueba obligatoria)_
23. **E2E.** Con la caja abierta, la secretaria inscribe desde «Nueva inscripción», registra el Yape con una imagen
    desde Solicitudes, lo aprueba en «Pagos por verificar» y la solicitud queda `CONFIRMADA` con su ticket y el carnet
    del alumno disponible; un segundo registro con el mismo número de operación para otra solicitud muestra el aviso de
    número ya usado. _(crítico, E2E)_ (HU-07 a HU-09)

### Entrega 023b · Datos de pago al inscribirse y búsqueda de solicitudes (en parte)

#### D. WhatsApp de la academia

24. **Configuración.** Los datos de pago de la configuración (criterio 53 de 007) suman `whatsappComprobantes` (clave
    `whatsapp_comprobantes`, etiqueta «WhatsApp de la academia para enviar comprobantes»): celular peruano de 9 dígitos
    que empieza con 9, con el mismo esquema que `yapeNumero` (se guardan los 9 dígitos, sin espacios ni guiones). Es
    opcional y propio: no se toma del teléfono de la academia ni lo cambia. `PATCH /api/configuracion` lo guarda o lo
    quita con `null` (`CONFIGURAR_ACADEMIA`, solo el administrador; auditoría `CONFIGURACION_ACTUALIZADA` como hoy);
    `GET` lo devuelve solo si tiene valor. Valores inválidos: 400 sin escribir. _(prueba obligatoria)_ (D-34 P5)
25. **Pantalla de configuración.** La sección «Datos de pago» de `/panel/configuracion` muestra el campo nuevo con su
    ayuda («Celular al que la persona envía la foto del comprobante. Déjalo vacío para no mostrarlo.»). _(prueba
    obligatoria, de componentes)_
26. **Seguimiento.** `POST /api/a/{nombreCorto}/solicitudes/consulta` devuelve `whatsappComprobantes` dentro de
    `academia.datosDePago` con las mismas reglas que los demás datos de pago: solo si tiene valor y solo con la
    solicitud `PENDIENTE_PAGO` o `PAGO_RECHAZADO`. Con `EN_VERIFICACION`, `CONFIRMADA`, `VENCIDA` o `CANCELADA` no
    aparece; una academia sin datos de pago responde exactamente lo de hoy (`{ nombre, telefono }`); el de una academia
    nunca aparece en la consulta de otra. `GET /api/a/{nombreCorto}` no expone datos de pago. _(crítico)_ (D-05, D-23)
27. **Enlace a WhatsApp.** Donde se muestra el WhatsApp (criterios 28 y 29), hay un enlace «Enviar comprobante por
    WhatsApp» a `https://wa.me/51{9 dígitos}?text={mensaje}` (el texto con `encodeURIComponent`). El mensaje dice: «Hola,
    les envío el comprobante de pago de la solicitud {código} de {nombre}, por {monto}.», donde {nombre} es `nombres` de
    la vista de seguimiento (el primer nombre, DR-9 de 005) y {monto} el total a pagar con el formato de la web
    («S/ 42.00»). Nunca lleva el DNI, el enlace de seguimiento, el token ni datos de salud. El enlace abre en otra
    pestaña con `rel="noopener noreferrer"`, para que WhatsApp no reciba la dirección de la página, que lleva el token
    (además de `<meta name="referrer" content="no-referrer">` de `frontend/index.html`, que debe seguir). El sistema no
    envía nada por WhatsApp ni guarda consentimiento (D-08, D-34). _(crítico)_ (D-34 P6)

#### E. Lo que ve la persona al inscribirse

28. **Página de seguimiento.** En `PENDIENTE_PAGO` y `PAGO_RECHAZADO`, junto a los datos de pago, si hay
    `whatsappComprobantes`: «¿Prefieres enviarlo por WhatsApp?», el número y el enlace del criterio 27. Sin ese dato no se
    muestra nada de WhatsApp. El formulario para subir el comprobante desde la página no cambia. _(prueba obligatoria, de
    componentes)_ (D-34 P8)
29. **Pantalla de confirmación.** Al recibir el 201 de la inscripción, la confirmación pide
    `POST /api/a/{nombreCorto}/solicitudes/consulta` con el token que ya tiene en memoria (no lo guarda en el navegador
    ni en la dirección) y muestra, además de lo de hoy:
    - los datos de pago de la academia que tengan valor (el mismo bloque del seguimiento: Yape con su número y titular,
      transferencia con banco, cuenta, CCI y titular), el monto a pagar y, si hay WhatsApp, el criterio 27;
    - el aviso «Tu cupo queda reservado 24 horas o hasta fin de mes, lo que ocurra primero», con la fecha y hora exactas
      de `reservaVenceEn` (hora de Lima), como hoy.

    La frase «Paga {total} en recepción» sigue en un solo elemento de texto y aparece **una sola vez** en la página (la
    fija la E2E protegida de la 015, `e2e/pruebas/descuentos.spec.ts:186`); se le agrega «o por Yape o transferencia».
    Tampoco se agrega otra región «Monto a pagar» ni otro elemento con la etiqueta «Descuento aplicado» (la misma E2E los
    busca como únicos); el bloque nuevo muestra el monto como texto. Si la
    consulta falla o no trae datos de pago, la confirmación se ve como hoy, sin error. La respuesta 201 de
    `POST /api/a/{nombreCorto}/inscripcion` no cambia. _(prueba obligatoria, de componentes)_ (D-34 P8)
30. **Correo de seguimiento.** El correo `SEGUIMIENTO_SOLICITUD` (D-05, envío simulado D-19) suma a sus `datos`, solo los
    que tienen valor: `monto` (el total a pagar con dos decimales, con el descuento si lo hay), `yapeNumero`,
    `yapeTitular` y `whatsappComprobantes`. La configuración se lee con `leerConfiguracion(tx)` dentro de la transacción
    de la inscripción, sin caché. El correo se sigue enviando después de confirmar y sin esperar; el registro del envío
    simulado sigue sin el destinatario, el enlace ni el token. _(prueba obligatoria)_ (D-34 P8)
31. **Paso de la foto.** El paso de la foto del formulario dice que es **la foto del alumno para su carnet** (su rostro),
    opcional, y que **no** es el comprobante de pago, que se envía después de inscribirse. _(prueba obligatoria, de
    componentes)_ (D-20, D-24)

#### F. Búsqueda en Solicitudes

32. **Búsqueda.** `GET /api/solicitudes` acepta `buscar` además de `estado`. Se recorta; ausente o vacío no filtra; con 2
    a 60 caracteres, sin caracteres de control y en una sola aparición, filtra; si no, 400 `SOLICITUD_INVALIDA` con el
    campo `buscar`. Una solicitud coincide si se cumple cualquiera de:
    - **código:** el texto en mayúsculas y sin espacios es `AQ-XXXXXX`, `AQXXXXXX` o `XXXXXX` (6 caracteres del alfabeto
      de Crockford) y es el código de la solicitud;
    - **DNI:** el texto son 8 dígitos y es el DNI del alumno;
    - **nombre:** cada palabra del texto (hasta 5, separadas por espacios) aparece en «nombres apellidos» del alumno, sin
      distinguir mayúsculas ni tildes (`á é í ó ú ü ñ` se comparan como `a e i o u u n`).

    Se combina con el filtro de estado (por omisión `ACTIVAS`); el orden (de la más nueva a la más antigua) y el tope de
    200 no cambian. Los demás parámetros se siguen ignorando. Los nombres del alumno se muestran al personal (D-35).
    _(prueba obligatoria)_ (D-35)
33. **Búsqueda: aislamiento y comodines.** La búsqueda corre en la misma consulta de la academia de la sesión, con RLS:
    nunca devuelve solicitudes de otra academia, ni con un código, DNI o nombre que existe en otra. `%`, `_` y `\` se
    buscan como texto (escapados en el `LIKE`): `buscar=%%` no lista todo. El texto viaja como parámetro, nunca
    concatenado en el SQL. `ENTRENADOR` y `ALUMNO` siguen recibiendo 403 en esta ruta. _(crítico)_ (D-23)
34. **Web de la búsqueda.** `/panel/solicitudes` tiene el campo «Buscar por código, DNI o nombre» sobre la lista. Busca al
    enviar (Enter o botón «Buscar») y se limpia con «Quitar búsqueda»; se combina con el filtro de estado; la clave de
    consulta lleva la búsqueda; sin resultados dice «No hay solicitudes que coincidan con «{texto}».». _(prueba
    obligatoria, de componentes)_

#### G. Contratos, semilla y documentación (023b)

35. **Contratos.** `CAMPOS_DATOS_DE_PAGO`, `CLAVES_CONFIGURACION`, `datosDePagoSchema`, `configuracionAcademiaSchema` y
    `actualizarConfiguracionSchema` suman `whatsappComprobantes` (opcional). `consultaListaSolicitudesSchema` suma
    `buscar` opcional; `{ estado: 'TODAS', academiaId, limite }` sigue dando `{ estado: 'TODAS' }`.
    `respuestaInscripcionCreadaSchema`, `pagoPendienteSchema` y `vistaSolicitudSchema` no cambian. _(prueba obligatoria)_
36. **Semilla.** La academia `delfines` de la semilla trae un `whatsapp_comprobantes` de ejemplo inventado (`9` y ocho
    dígitos), sin pisar uno cambiado al repetir la semilla; `tiburones` sigue sin configuración. _(prueba obligatoria)_
37. **Guías.** La guía de uso y la guía local para Windows explican cómo registrar un Yape desde Solicitudes, el campo de
    WhatsApp y lo que ve la persona al inscribirse. _(prueba obligatoria: la revisa el documentador)_
38. **Sin cambios no pedidos.** Ninguna prueba protegida existente cambia; la bandeja, la aprobación, el rechazo, el
    cobro en efectivo y el comprobante público siguen respondiendo lo de hoy. _(lo verifica el revisor)_

## Casos límite

- **Reserva que vence durante el registro.** La lectura corta ve `PENDIENTE_PAGO`, pero al bloquear ya venció: 409
  `SOLICITUD_NO_COBRABLE` y el archivo se borra (criterios 7 y 16).
- **Fin de mes en Lima.** La reserva de una inscripción del mes vence a fin de mes (DR-12 de 005); una `PAGO_RECHAZADO`
  pasa a `VENCIDA` cuando el mes de hoy en Lima supera el de la matrícula. La de M+1 (010d) sigue registrable en M.
- **Comprobante en revisión al terminar el mes.** Se puede aprobar después (DR-2 de 007); registrar otro no (409
  `PAGO_EN_VERIFICACION`).
- **Fecha de la operación anterior a la solicitud.** Una persona que yapeó antes de inscribirse: 400 (criterio 9). Si
  pasa, recepción cobra en efectivo o la persona se inscribe otra vez; no se relaja la regla (D-34 P3).
- **Número de operación de una clase particular o una renovación.** Cuenta como usado (criterio 10).
- **Caja cerrada.** Registrar funciona; aprobar no (criterios 13 y 18). La web no pide la caja para registrar.
- **Alumno que ya tiene cuenta.** Si la solicitud es de alguien que ya es alumno, la aprobación no crea otra cuenta
  (007); el criterio 17 no aplica.
- **Búsqueda de seis letras.** «Andrea» cumple el formato del código: se busca como código **y** como nombre (criterio 32),
  así que encuentra a las Andrea.
- **WhatsApp igual al teléfono.** Se permite: son campos distintos y la academia puede usar el mismo número.
- **Seguimiento por código y DNI.** La consulta por `{ codigo, dni }` también devuelve el WhatsApp con las mismas reglas.

## Reglas de negocio aplicables

- **RN-04 y DR-6 de 007:** monto exacto; sin pagos parciales.
- **RN-28:** con el comprobante en revisión, la reserva no vence; el rechazo libera el cupo.
- **D-04:** el Yape entra a la caja abierta al verificarlo, no al registrarlo.
- **D-07 y DR-9 de 007:** número de operación sin duplicados dentro del mismo método.
- **D-08 y D-34:** el sistema no envía nada por WhatsApp; solo muestra el número y un enlace `wa.me`.
- **D-34 (cambia DR-7 de 007):** recepción registra el comprobante con foto y queda pendiente (alternativa (c)).
- **D-35:** el personal ve los nombres de los alumnos; lo sensible sigue protegido.
- **RN-11:** nunca más inscritos que el aforo.

## Contrato

- **Endpoints nuevos:**
  - `PUT /api/solicitudes/{id}/comprobante` (023a): cuerpo binario JPG o PNG (≤ 5 MB), `X-Pago-Datos`
    (`datosComprobanteSchema`); 201 o 200 con `respuestaCobroSchema`. Errores: 400 `SOLICITUD_INVALIDA`,
    `IMAGEN_NO_VALIDA`; 401; 403 `SIN_PERMISO`; 404 `NO_ENCONTRADO`; 409 `SOLICITUD_YA_PAGADA`, `PAGO_EN_VERIFICACION`,
    `SOLICITUD_NO_COBRABLE`, `MONTO_DISTINTO`, `NUMERO_OPERACION_YA_USADO`, `CLAVE_YA_USADA`, `SIN_CUPO`,
    `DESCUENTO_NO_APLICABLE`, `DNI_DEL_PERSONAL`; 413 `CARGA_EXCESIVA`.
- **Endpoints que cambian (023b):**
  - `GET /api/solicitudes?estado=…&buscar=…`: `buscar` opcional (criterio 32).
  - `GET` y `PATCH /api/configuracion`: `whatsappComprobantes` opcional (criterio 24).
  - `POST /api/a/{nombreCorto}/solicitudes/consulta`: `academia.datosDePago.whatsappComprobantes` opcional (criterio 26).
- **Correo:** `SEGUIMIENTO_SOLICITUD` suma claves opcionales a `datos` (criterio 30).
- **Permisos:** `REGISTRAR_INSCRIPCION_Y_COBRO` (registrar y buscar), `VERIFICAR_PAGOS` (aprobar, sin cambios),
  `CONFIGURAR_ACADEMIA` (WhatsApp). Ninguno nuevo; la matriz no cambia.
- **Auditoría:** `PAGO_COMPROBANTE_REGISTRADO` con actor `USUARIO` (criterio 12); `CONFIGURACION_ACTUALIZADA` (24).

## Cambios al modelo de datos

- **Ninguna migración.** `pagos` ya admite `registrado_por` no nulo en un pago pendiente (lo usan la 010a y la 016a). El
  WhatsApp es una clave nueva de `configuraciones` (clave/valor).

## Fuera de alcance

- **Reenviar el enlace de seguimiento** desde recepción (opción B de P1, descartada: solo se guarda el hash del token).
- **Confirmar el Yape al instante** sin la bandeja (alternativa (b) de DR-7 de 007): sigue en dos pasos (D-34 P2).
- **Mostrar en la bandeja quién lo registró:** `pagoPendienteSchema` no cambia (DT-6); queda en la auditoría.
- **Horario de atención** de la academia (D-34 P7).
- **Envíos o consentimiento de WhatsApp** (D-08).
- **Registrar Yape en renovaciones o clases particulares:** ya existen (010a y 016a).
- **Lista de alumnos con filtros** (025) y **crear una clase en varios días** (024).

## Impacto en especificaciones anteriores

- **007:** DR-7 queda reemplazada por D-34 (recepción registra el Yape con foto y queda pendiente). El criterio 54 suma
  «Registrar Yape o transferencia»; los criterios 36 a 53 (comprobante público, bandeja, aprobación y rechazo) no
  cambian. El criterio 53 suma el WhatsApp a los datos de pago (023b).
- **005:** la confirmación (criterio 43) y el paso de la foto cambian sus textos; el 201 no cambia. La lista del panel
  (criterio 38) suma la búsqueda.
- **003:** la configuración suma una clave.
- **008:** el criterio con que se diseñó la búsqueda de alumnos lo cambia D-35, pero se aplica en la 025, no aquí.

## Riesgos aceptados

- **Mismo usuario registra y aprueba.** Aprobado por Bryan (D-34 P2). Mitigación: la auditoría guarda quién registró y
  quién aprobó.
- **Una consulta pública más por inscripción** (criterio 29): cuenta en el límite de 10 consultas por minuto por
  conexión (criterio 33 de 005). Con 10 envíos por hora por conexión, no lo alcanza.
- **Número de operación con controles de espacio** (R1-3 de la 007b): la ruta usa el mismo `numeroOperacionSchema`, así
  que hereda esa deuda baja.
- **Datos personales en el WhatsApp de la academia:** la persona envía su comprobante y su primer nombre a un número de
  la academia, fuera del sistema. Es su decisión y el mensaje no lleva DNI ni salud (D-34 P6).

## Decisiones

- **DR-1 a DR-8:** las P1 a P8 de Bryan del 10/12/2026, recogidas en D-34 (opción A con dos pasos; mismas reglas que el
  comprobante público; no con la reserva vencida; WhatsApp propio en Datos de pago; mensaje con código, nombre y monto;
  sin horario; datos de pago en confirmación, seguimiento y correo con el aviso de 24 horas o fin de mes).
- **DR-9:** la foto del formulario se aclara como foto del alumno para el carnet (aprobado el 10/12/2026).
- **DR-10:** búsqueda por código, DNI o nombre en Solicitudes (código aprobado el 10/12/2026; DNI y nombre, propuesta
  de esta spec en línea con D-35; ver DT-9).
- Las decisiones técnicas (DT-1 a DT-12) están en `plan.md`.

## Preguntas abiertas

- **P-1. DNI del personal al registrar.** Si el cliente de la solicitud tiene el DNI de un usuario del personal, hoy el
  comprobante público se acepta y su aprobación responde siempre 409 `DNI_DEL_PERSONAL` (R2-1 de la 007b, pendiente).
  **Propuesta:** en el registro de recepción, rechazar ya con 409 `DNI_DEL_PERSONAL` (criterio 17), porque recepción
  está con la persona y puede resolverlo; el comprobante público no cambia aquí. **Valor provisional:** se rechaza.
