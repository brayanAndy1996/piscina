# 015 · Códigos de descuento

- **Historias y requerimientos:** HU-10 (el administrador crea códigos con tipo, valor, fechas, usos máximos, planes y
  estado; solo él crea, edita o desactiva; el código se valida al pagar y se muestra el precio final; cuántas veces se usó
  y cuánto se descontó), RN-12 (solo los crea el administrador; porcentaje o monto fijo, con vigencia y límite de usos),
  HU-34 y RN-25 (el código se aplica sobre el monto proporcional; ajuste del administrador), sección 2.1 (matriz: «Crear
  códigos de descuento: solo Admin»; «Registrar inscripción y cobro: Admin, Secretaria y Cliente»), sección 4.1 («Aplica
  código de descuento opcional» antes del método de pago), módulos 1 y 10 de 8.2, 9.1 (`DESCUENTO`; `PAGO.descuento_id`),
  P8 de 3.3 («los descuentos no están controlados»), RN-01, RN-04, RN-17, RN-22, RN-28, HU-07 a HU-09, HU-12, RNF-06
  (auditoría de descuentos), RNF-12. D-03 (orden del cobro: proporcional sin redondear → ajuste → código → redondeo hacia
  arriba una vez; el monto nunca baja de cero), D-04, D-05, D-23, D-27, D-29, D-31.
- **Decisiones que esta historia aplica:** DR-11 de 007 y DR-6 de 010 («las becas llegan con los códigos de descuento»;
  ver DR-2), criterio 10 de 005 (`calcularTotal` ya admite el descuento), criterio 10 de 007 (`totalACobrar`), «Reglas
  para las historias siguientes» de 010 («los descuentos se aplican también a la renovación, sobre el monto proporcional
  y antes del redondeo»), «Fuera de alcance» de 010d (el código en la inscripción al mes siguiente), y las reglas de
  `docs/arquitectura.md`: «Escrituras de usuarios de la academia (002)», «Planes, clases y cupo (004)», «Inscripción
  pública, reserva y seguimiento (005a)», «Caja del día (006a)» y «Pagos y cobro en recepción (007a)».
- **Ruta crítica:** sí. Toca el cálculo del cobro, los pagos y su verificación, la caja, las entradas públicas, los
  permisos (solo el administrador gestiona los códigos) y el aislamiento entre academias. Las pantallas no son críticas.
- **Estado:** aprobada por Bryan el 30/11/2026: DR-1 a DR-12 con la propuesta y los cambios A1 y A1-bis a pruebas
  protegidas. Durante la implementación se aprobó corregir 19 pruebas protegidas por errores de preparación, sin cambiar
  lo que comprueban (commit 0781b76): la instantánea del aislamiento incluía la fila del actor; una prueba de permisos
  mandaba un GET con cuerpo; el modelo usaba una fila compartida; se esperaba `clasesSinCupo` en lugar de `claseIds`; y
  la reserva de una matrícula `FINALIZADA` violaba el `CHECK` de la 005. Implementada; la ronda adversarial 1 no encontró
  fallas críticas ni altas (`rondas.md`) y la revisión no encontró bloqueantes.
- **Entregas:** una sola (propuesta, DR-12). Alternativa: dos entregas desde esta carpeta, 015a (criterios 1 a 23 y 25 a
  38 sin la renovación) y 015b (criterio 24 y la web de la renovación).

## Objetivo

Que el administrador de cada academia cree promociones controladas (un porcentaje o un monto fijo, con fechas, límite de
usos y planes), que el cliente las use al inscribirse y recepción al cobrar o renovar, y que cada sol descontado quede
calculado según D-03, registrado y contado. Resuelve el problema P8 de la sección 3.3 («los descuentos no están
controlados: pérdida de ingresos»).

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 y 2):** RLS, privilegios mínimos, llaves compuestas e invariantes de los valores en la base (D-23).
- **Permisos y aislamiento (3 a 5):** solo el administrador gestiona; un código de otra academia no existe (D-23, D-29).
- **Gestión (6, 7, 9 y 10):** límites del valor, texto del código y unicidad, edición que no cambia lo ya aplicado, usos
  que nunca quedan por debajo de los usados, auditoría (RN-12, RN-22).
- **Cálculo (11 a 13):** el orden de D-03, el tope y una sola fuente del total para el pago, la caja y el ticket.
- **Validación y usos (14 a 17):** vigencia en Lima, planes, usos totales y por alumno.
- **Flujos de cobro (18 a 24):** inscripción pública y del mes siguiente, recepción, ajuste, efectivo, comprobante y
  renovación.
- **Pagos y concurrencia (25 a 30):** descuento fijo con un pago pendiente, liberación del uso, reintento tras un
  rechazo, el último uso a la vez, idempotencia y orden de bloqueos sin `40P01`.

Llevan _(prueba obligatoria)_, sin ser críticos: 8 (lista y uso), 31 (lo que se ve), 32 (contratos), 33 a 35 (web, con
pruebas de componentes), 36 (semilla) y 37 (E2E). El 38 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («ahora» y hoy, M, M+1,
ocupación) y las de la [spec 010d](../010d-inscripcion-mes-siguiente/spec.md#definiciones) («ahora» de las rutas
públicas: uno por petición). Además:

- **Código:** una fila de `descuentos` de una academia (criterio 1). Su **texto** (`codigo`) es de 4 a 20 caracteres,
  solo `A`–`Z` y `0`–`9` (DR-8).
- **Texto normalizado** (`normalizarCodigoDescuento`, en `packages/contratos`): de lo que escribe la persona se quitan los
  caracteres de espacio (`\s` de JavaScript, también U+00A0 y U+3000) y los guiones `-`, y las letras `a`–`z` pasan a
  mayúsculas. Si lo que queda no cumple `^[A-Z0-9]{4,20}$` (por ejemplo, con `Ñ`, letras de ancho completo, `ı` o un
  carácter invisible), el texto no es válido. No se aplica NFKC ni `toUpperCase` a otros caracteres. `" verano-10 "`,
  `"VERANO 10"` y `"Verano10"` dan `VERANO10`; `"VERANO010"` es otro código.
- **Vigente en el instante t:** `activo` y `fecha_inicio ≤ hoyEnLima(t) ≤ fecha_fin`, las dos fechas incluidas (DR-3).
- **Estado del código** (se calcula al leer con hoy de Lima, no se guarda), el primero que cumpla: `INACTIVO` (no
  `activo`), `VENCIDO` (hoy es posterior a `fecha_fin`), `PROGRAMADO` (hoy es anterior a `fecha_inicio`), `AGOTADO`
  (usos del código ≥ `usos_maximos`), `VIGENTE`.
- **Uso:** una matrícula con `descuento_id` igual al código que está `VIGENTE`, `FINALIZADA`, o `RESERVADA` con
  `reserva_vence_en` nula o posterior a «ahora» (DR-4). Una `CANCELADA` (solicitud cancelada o pago rechazado) o una
  `RESERVADA` vencida no es uso. **Usos del código:** cuántas matrículas de la academia son uso del código. **Usos del
  alumno:** las de un alumno. **Usos confirmados:** los usos cuya matrícula tiene un pago `CONFIRMADO`.
- **Descuento aplicado:** las columnas `descuento_id`, `descuento_tipo` y `descuento_valor` de una matrícula (criterio
  2): el tipo y el valor que tenía el código cuando se aplicó, que ya no cambian aunque el código se edite.
- **Base del descuento** (D-03, pasos 2 y 3): el `monto_ajustado` de la matrícula si lo tiene; si no, el valor exacto
  `precio_plan × clases_totales ÷ clases_por_mes_plan`, sin redondear (`baseProporcional`, de la 005).
- **Total sin descuento:** el total a cobrar del criterio 10 de 007, sin cambios: `monto_ajustado` si lo hay; si no,
  `monto_calculado`.
- **Total a cobrar** (amplía el criterio 10 de 007): sin descuento aplicado, el total sin descuento. Con descuento
  aplicado, `calcularTotal({ base, descuento })` (la base del descuento, el porcentaje o el monto fijo restado sin
  redondear, y el redondeo hacia arriba al sol entero una sola vez); si da menos de S/ 1, es S/ 1 (DR-2).
- **Monto descontado:** total sin descuento − total a cobrar, en soles enteros. Es lo que ve la persona («Descuento:
  −S/ 4») y lo que suma la lista de códigos.
- **Aplicar un código:** validarlo y, si se acepta, escribir el descuento aplicado en la matrícula. Pasa en el envío del
  formulario (005, 010d), en el registro de una renovación (010a) y en recepción sobre una solicitud (criterio 21). La
  cotización lo valida sin escribir.
- **Motivos de rechazo de un código,** en este orden, el primero que falla: `NO_EXISTE` (texto no válido, no existe en la
  academia o no está `activo`), `NO_VIGENTE` (hoy de Lima fuera de sus fechas), `NO_APLICA_AL_PLAN` (el plan elegido no
  está en sus planes), `AGOTADO` (usos del código ≥ `usos_maximos`) y `LIMITE_DEL_ALUMNO` (usos del alumno ≥
  `usos_por_alumno`; solo cuando se conoce al alumno). Todos responden 409 `DESCUENTO_NO_APLICABLE` con
  `detalles: { motivo }` (DR-10).

## Criterios de aceptación

### A. Modelo

1. **Tabla `descuentos`.** La migración `<marca>_descuentos` crea el tipo `tipo_descuento` (`PORCENTAJE`, `MONTO_FIJO`)
   y la tabla `descuentos` (`id`, `academia_id`, `codigo`, `descripcion` nula, `tipo`, `valor numeric(10,2)`,
   `fecha_inicio date`, `fecha_fin date`, `usos_maximos integer`, `usos_por_alumno smallint` nulo, `plan_ids uuid[]` nulo
   —nulo es «todos los planes»—, `activo`, `creado_por`, `creado_en`, `actualizado_en`), con:
   - únicos `descuentos_academia_id_codigo_key` (`academia_id`, `codigo`), que cuenta también los inactivos, y
     `(academia_id, id)`; llaves compuestas a `academias` y a `usuarios` (`creado_por`), sin cascada;
   - `CHECK`: `codigo ~ '^[A-Z0-9]{4,20}$'`; `PORCENTAJE` con `valor` entero de 1 a 99; `MONTO_FIJO` con `valor` de 0.01
     a 99999.99; ningún `valor` `NaN`; `fecha_fin >= fecha_inicio`, años de 2000 a 2100; `usos_maximos` de 1 a 10000;
     `usos_por_alumno` nulo o de 1 a 100; `descripcion` nula o de 1 a 200 caracteres con uno visible; `plan_ids` nulo o
     de una dimensión, que empieza en 1, con 1 a 50 elementos y sin `NULL` (`descuentos_plan_ids_validos`);
   - trigger `descuentos_planes_de_la_academia` (`BEFORE INSERT OR UPDATE OF plan_ids`, por fila, `SECURITY INVOKER`,
     `search_path` fijo, `REVOKE ALL … FROM PUBLIC`), que ignora los `NULL` (DT-27) y comprueba en este orden: cada id
     de `plan_ids` es un plan de la misma academia que la fila (lo que la fila no ve por la RLS no cuenta), si no, 23503;
     y ningún plan se repite, si no, 23514 (el mensaje nombra `descuentos_plan_ids_sin_repetir`, que no es una
     restricción de la tabla; DT-35);
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `descripcion`, `tipo`, `valor`, `fecha_inicio`,
     `fecha_fin`, `usos_maximos`, `usos_por_alumno`, `plan_ids`, `activo` y `actualizado_en` (nunca `codigo`,
     `academia_id` ni `creado_por`), en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`.

   Prueba como app y como dueño: dos filas con el mismo código en la academia (23505), aunque una esté inactiva; el mismo
   código en dos academias (se acepta); `"verano10"`, `"VER"`, un porcentaje de 0, de 100 o de 10.50, un monto fijo de 0
   o `NaN`, `fecha_fin` anterior a `fecha_inicio`, `usos_maximos` 0, `plan_ids` vacío o con `NULL` (23514, del `CHECK`);
   un plan repetido en `plan_ids` (23514, del trigger); un plan de otra academia o inexistente en `plan_ids` (23503, del
   trigger, también si además se repite); como app, `DELETE` y `UPDATE` de `codigo` o `academia_id` (42501);
   como app con la academia A, ninguna fila de B se lee ni se cambia. _(crítico)_ (RN-12, HU-10, D-23)
2. **El descuento en la matrícula.** La misma migración suma a `matriculas` `descuento_id uuid` nulo, con la llave
   compuesta `(academia_id, descuento_id)` → `descuentos (academia_id, id)`, `descuento_tipo tipo_descuento` nulo y
   `descuento_valor numeric(10,2)` nulo, con el `CHECK matriculas_descuento_completo` (las tres nulas o las tres no nulas,
   y el valor en los rangos del criterio 1 según su tipo). `aquagestion_app` gana `UPDATE` de esas tres columnas; el resto
   de sus privilegios sobre `matriculas` no cambia. Prueba como app y como dueño: un descuento de otra academia (23503);
   el id sin tipo, un porcentaje de 100 (23514); las matrículas existentes quedan sin descuento y su total no cambia.
   _(crítico)_ (HU-10, D-03, D-23)

### B. Permisos y aislamiento

3. **Quién entra a cada ruta.** Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y
   parámetros → recurso (el de la 002). Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`; con el cambio de
   clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo de 002. Además:
   - `GET /api/descuentos`, `POST /api/descuentos` y `PATCH /api/descuentos/{id}`: `@Permiso('CREAR_CODIGOS_DESCUENTO')`,
     solo `ADMIN` (DR-1); `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
   - `PUT` y `DELETE /api/solicitudes/{id}/descuento`: `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')` (administrador y
     secretaria); `ENTRENADOR` y `ALUMNO`, 403;
   - los campos nuevos de la cotización, el envío, la renovación y la cotización de la renovación conservan el acceso de
     sus rutas (público y recepción; `REGISTRAR_INSCRIPCION_Y_COBRO` en la renovación).

   Un 401 o un 403 no escribe ni audita. `MATRIZ_PERMISOS` no cambia (la fila `CREAR_CODIGOS_DESCUENTO` ya existe). Las
   pruebas protegidas de los inventarios de escrituras del alumno (criterio 15 de 011) y del entrenador (criterio 9 de
   012) no cambian: con sus sesiones, las escrituras nuevas responden 4xx sin cambios. `/descuentos` va en
   `PREFIJOS_SIN_HEAD`. _(crítico)_ (sección 2.1, RN-12, HU-10, D-29)
4. **Aislamiento entre academias.** Con las academias A y B, cada una con su `VERANO10` de distinto valor, y `SOLO10` solo
   en B: en el formulario, la cotización, el envío, la renovación y recepción de A, `VERANO10` aplica el de A y `SOLO10`
   responde `NO_EXISTE`, sin leer ni escribir nada de B; los usos de A no cuentan en B; `GET /api/descuentos` de A no
   lista los de B; `PATCH` o `PUT …/descuento` con un id de B responde 404 `NO_ENCONTRADO`; `?academiaId=`, un
   `academiaId` en el cuerpo (400, campo de más) o en una cabecera no cambian nada. _(crítico)_ (D-23, D-27)
5. **Actor vigente e ids.** En las rutas con `{id}`, un id que no es UUID, que no existe o de otra academia responde el
   mismo 404 `NO_ENCONTRADO`, con el mismo cuerpo, sin escribir. Toda escritura llama a `bloquearActorVigente` como
   primera sentencia de su transacción: un actor desactivado o con la versión de token cambiada responde 401 antes que
   cualquier 404 o 409, sin escribir. _(crítico)_ (DT-5 de 002, AT-2 de 004)

### C. Gestión por el administrador

6. **Crear un código.** `POST /api/descuentos` con `crearDescuentoSchema` (estricto: `codigo`, `descripcion?`, `tipo`,
   `valor`, `fechaInicio`, `fechaFin`, `usosMaximos`, `usosPorAlumno` —entero o `null`—, `planIds` —1 a 50 UUID sin
   repetidos, o `null` para todos—, `activo?`, por defecto `true`) responde 201 con `{ descuento }` (criterio 8). Reglas
   (DR-2, DR-4, DR-8): `PORCENTAJE` con `valor` entero de `"1"` a `"99"` (también escrito con «.00», como `"10.00"`;
   `"10.50"` responde 400: DT-47); `MONTO_FIJO` con `montoSchema` (hasta dos
   decimales, de `"0.01"` a `"99999.99"`); `fechaInicio ≤ fechaFin` (400 en `fechaFin`); `usosMaximos` de 1 a 10000;
   `usosPorAlumno` de 1 a 100 o `null`. Un campo fuera de esas reglas, 400 `SOLICITUD_INVALIDA` con el campo. Un plan que
   no es de la academia, 409 `PLANES_NO_ENCONTRADOS` con `detalles.planIds`, sin escribir. Un texto ya usado en la
   academia (también por uno inactivo, comparado normalizado), 409 `CODIGO_DESCUENTO_DUPLICADO`, decidido por el nombre
   de la restricción después del `ROLLBACK`. _(crítico)_ (HU-10, RN-12)
7. **Texto del código.** El `codigo` del alta pasa por la normalización (definición) antes de validar, guardar y
   comparar; uno no válido responde 400 en `codigo`. Pruebas: `" verano-10 "` se guarda `VERANO10`; con `VERANO10` ya
   creado, `"verano 10"` y `"VERANO-10"` responden `CODIGO_DESCUENTO_DUPLICADO`; `"VERAÑO10"`, `"ＶＥＲＡＮＯ10"`,
   `"VERANO​10"`, `"ıNVIERNO"` y uno de 21 caracteres responden 400. Al aplicar (criterios 18 a 24), el texto que
   escribe la persona pasa por la misma función y, si no es válido, responde `NO_EXISTE` (no 400); un texto de más de 40
   caracteres responde 400 en ese campo. Dos altas simultáneas con `"verano10"` y `"VERANO-10"`: una 201 y la otra 409.
   _(crítico)_ (DR-8)
8. **Lista con estado y uso.** `GET /api/descuentos` responde `{ descuentos, hayMas }`: como mucho 500 códigos de la
   academia, del más reciente al más antiguo (`hayMas` si había más). Cada uno trae `id`, `codigo`, `descripcion`,
   `tipo`, `valor` (texto con dos decimales), `fechaInicio`, `fechaFin`, `usosMaximos`, `usosPorAlumno`, `planes`
   (`[{ id, nombre }]`, o `null` para todos), `activo`, `estado` (definición, con hoy de Lima), `usos`, `usosConfirmados`
   y `montoDescontado` (la suma del monto descontado de los usos confirmados). No escribe, no bloquea y no audita.
   Ejemplo: un código de 10 % con dos usos confirmados (S/ 42 → S/ 38 y S/ 100 → S/ 90) y una reserva vigente: `usos` 3,
   `usosConfirmados` 2, `montoDescontado` `"14.00"`; al vencer la reserva, `usos` 2. _(prueba obligatoria)_ (HU-10, DR-11)
9. **Editar, desactivar y reactivar.** `PATCH /api/descuentos/{id}` con `actualizarDescuentoSchema` (estricto; los campos
   del alta salvo `codigo`, todos opcionales; `codigo` responde 400 por campo de más) responde 200 con `{ descuento }`.
   `descripcion: null` quita la descripción (DT-34). El servicio valida el resultado completo (por ejemplo, cambiar
   `tipo` exige `valor`, y las fechas se comparan con las guardadas): si el `PATCH` cambia una sola fecha y queda antes o
   después de la guardada, el 400 sale en el campo enviado (`fechaInicio` o `fechaFin`); si manda las dos, en
   `fechaFin`. En una transacción: `bloquearActorVigente`, el código con `FOR UPDATE`, los usos con «ahora» y la
   escritura. `usosMaximos` menor que los usos actuales responde 409 `USOS_MENORES_QUE_LOS_USADOS` con
   `detalles.usos`, sin escribir; así, los usos nunca pasan de `usos_maximos` (también con el criterio 27). Lo editado vale
   solo para lo que se aplique después: las matrículas con el descuento aplicado conservan su tipo y su valor (criterio
   25). Desactivar (`activo: false`) hace que el código responda `NO_EXISTE` desde la petición siguiente; reactivarlo lo
   devuelve. Sin cambios, 200 sin escribir ni auditar. No hay `DELETE` (DR-8). _(crítico)_ (HU-10, RN-12)
10. **Auditoría de la gestión.** El alta escribe `DESCUENTO_CREADO` (entidad `descuento`, `entidadId` el `id` del código, actor el
    administrador, `datosDespues` con todos los campos) y cada `PATCH` con cambios, `DESCUENTO_ACTUALIZADO` con
    `datosAntes` y `datosDespues` solo de los campos que cambiaron, en la misma transacción, con la IP. Un rechazo no
    audita. _(crítico)_ (RN-22, RNF-06)

### D. Cálculo del total

11. **Orden de D-03.** El total a cobrar (definición) aplica el descuento sobre la base sin redondear y redondea una sola
    vez, al final. Pruebas unitarias con `Decimal` (plan de S/ 100.00 y 12 clases salvo que se diga otra cosa):
    - 5 clases, 10 %: 41.666… × 0.90 = 37.50 → **S/ 38** (tabla de D-03); sin descuento, S/ 42; descontado, S/ 4;
    - 1 clase, 30 %: 8.333… × 0.70 = 5.83 → **S/ 6** (no S/ 7, que saldría de redondear antes: 9 × 0.70 = 6.30);
    - 5 clases, monto fijo de S/ 5.50: 41.666… − 5.50 = 36.17 → **S/ 37**; descontado, S/ 5;
    - con `monto_ajustado` 35 y 10 %: 31.50 → **S/ 32** (el código va después del ajuste, D-03);
    - plan de S/ 120.50, 12 de 12, 10 %: 108.45 → **S/ 109**; sin descuento, S/ 121;
    - plan de S/ 100.00, 12 de 12, 99 %: **S/ 1**.

    Ningún paso usa `number`. `calcularTotal` (criterio 10 de 005) no cambia y sus pruebas protegidas tampoco.
    _(crítico)_ (D-03, HU-34, RN-25)
12. **Nunca menos de S/ 1.** Si el descuento deja el total en S/ 0 o menos, el total a cobrar es S/ 1 (DR-2): 5 clases
    con un monto fijo de S/ 50 → S/ 1, descontado S/ 41; mes completo de S/ 100 con S/ 100 fijo → S/ 1. Ningún flujo
    crea un pago de S/ 0 ni un movimiento de caja de S/ 0. _(crítico)_ (D-03, RN-01, criterio 4 de 007)
13. **Una sola fuente del total.** `totalACobrar` (de la 007) recibe también el descuento aplicado y los datos de la base
    (`precio_plan`, `clases_por_mes_plan`, `clases_totales`), y es la única función que decide el total de una matrícula:
    el monto del pago, el de su movimiento de caja, el `montoMostrado` que compara el cobro (409 `MONTO_CAMBIO`), el
    `monto` que compara el comprobante (409 `MONTO_DISTINTO`), el seguimiento, el panel de solicitudes, la bandeja, el
    ticket y la auditoría salen de ella. Sin descuento, su resultado es el de hoy (las pruebas protegidas del criterio 10
    de 007 no cambian). _(crítico)_ (D-03, HU-19, criterio 10 de 007)

### E. Validación al aplicar

14. **Motivos y su orden.** Al cotizar o aplicar, el código se valida con los motivos de la definición, en su orden, y
    el primero que falla responde 409 `DESCUENTO_NO_APLICABLE` con `detalles: { motivo }`, sin escribir ni auditar. Un
    código inactivo responde igual que uno que no existe (byte a byte). Un código que falla por varios motivos (vencido y
    agotado) responde el primero (`NO_VIGENTE`). La cotización no conoce al alumno y no comprueba `LIMITE_DEL_ALUMNO`.
    _(crítico)_ (HU-10, DR-10)
15. **Vigencia en America/Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`, un código con `fecha_inicio`
    2026-12-01 y `fecha_fin` 2026-12-31: a `2026-12-01T04:59:59.999Z` (30/11, 23:59:59.999 de Lima), `NO_VIGENTE`; a
    `2026-12-01T05:00:00.000Z`, se aplica; el 31/12 a las 19:30 de Lima (`2027-01-01T00:30:00.000Z`, ya 1/1 en UTC), se
    aplica; a `2027-01-01T04:59:59.999Z`, se aplica; a `2027-01-01T05:00:00.000Z`, `NO_VIGENTE`. La vigencia se mira con
    la fecha del momento en que se aplica, no con el mes de la mensualidad (DR-3): el 30/11 se aplica a una inscripción o
    renovación de diciembre un código que vence el 30/11. Con un código que vence el 15/12, una cotización a las
    23:59:59.999 del 15/12 y un envío a las 00:00:00.000 del 16/12: el envío responde `NO_VIGENTE` (va antes de
    `MONTO_CAMBIO`). _(crítico)_ (RNF-12, DR-3)
16. **Planes.** Con `plan_ids` igual a `[P1]`, el código aplica a una matrícula de P1 y responde `NO_APLICA_AL_PLAN` con
    P2; con `plan_ids` nulo, aplica a cualquier plan de la academia, también a uno creado después. Se compara con el plan
    de la matrícula (el elegido), no con su precio. _(crítico)_ (HU-10)
17. **Usos totales y por alumno.** Los usos se cuentan con la definición y «ahora», en la transacción que aplica, después
    de bloquear el código. Con `usos_maximos` 2: K1 y K2 aplican (dos usos); K3 recibe `AGOTADO`; vence la reserva de K1
    sin pagar y K3 aplica. Con `usos_por_alumno` 1: el alumno A renueva diciembre con el código y, al renovar enero con el
    mismo código, recibe `LIMITE_DEL_ALUMNO`; si su pago de diciembre se rechaza, el uso se libera y puede usarlo en enero.
    Con `usos_por_alumno` nulo, solo cuenta el límite total. Las matrículas `FINALIZADA` cuentan (un uso de un mes pasado
    sigue siendo uso). _(crítico)_ (RN-12, HU-10, DR-4)

### F. Inscripción pública

18. **Cotización con código.** `POST /api/a/{nombreCorto}/inscripcion/cotizacion` admite `codigoDescuento` opcional. Sin
    él, la respuesta es la de hoy (`{ cotizacion }`, mismas claves). Con él, después de las comprobaciones de la 005 y la
    010d, valida el código (criterio 14, sin `LIMITE_DEL_ALUMNO`, con el plan pedido, sin bloquear ni escribir) y responde
    `{ cotizacion, descuento }`: `cotizacion` igual que sin código (su `monto` es el total sin descuento) y `descuento`
    (`descuentoAplicadoSchema`: `codigo` normalizado, `tipo`, `valor`, `totalSinDescuento`, `montoDescontado` y `total`).
    Si el código no aplica, 409 `DESCUENTO_NO_APLICABLE`. La cotización sigue en la regla `cotizacion` de
    `LIMITES_PUBLICOS` (30 por minuto). _(crítico)_ (HU-10, 4.1, D-03)
19. **Envío con código.** `POST /api/a/{nombreCorto}/inscripcion` admite `inscripcion.codigoDescuento` opcional. Con él,
    `inscripcion.montoMostrado` debe ser el `total` con descuento. En la transacción del envío, después de
    `bloquearClasesParaCupo` y del cupo, se bloquea el código (`FOR UPDATE`), se valida con «ahora» y el plan, y se
    escribe el descuento aplicado en la matrícula nueva. El envío no valida `LIMITE_DEL_ALUMNO`: un DNI ya registrado
    responde `DNI_YA_REGISTRADO`, así que el envío nunca tiene un alumno con usos; ese límite se aplica en
    `PUT …/descuento` (criterio 21) y en la renovación (criterio 24) (DT-31). Orden de los 409: el de
    la 005 y la 010d, con `DESCUENTO_NO_APLICABLE` después de `SIN_CUPO` y antes de `MONTO_CAMBIO`; `MONTO_CAMBIO` trae la
    cotización y, si hubo código, el `descuento` recalculado. El 201 suma `descuento` (el mismo esquema) solo si hubo
    código; sin código, el 201 es el de hoy. La auditoría `SOLICITUD_INSCRIPCION_CREADA` conserva su `monto` (el total
    sin descuento) y suma `descuento: { descuentoId, codigo, tipo, valor, montoDescontado, total }`. Un rechazo no
    escribe, no audita ni envía correo. _(crítico)_ (HU-10, HU-01, D-03, criterio 19 de 005)
20. **Mes siguiente y «Nueva inscripción».** El envío para M+1 (010d) y el de recepción con su sesión (criterio 34 de
    007) admiten el código con las mismas reglas: la vigencia se mira con la fecha del envío (DR-3) y la base es la del mes
    siguiente desde el día 1. Prueba: el 28/11/2026, con la ventana abierta, plan de S/ 120.00 y 12 clases, lunes,
    miércoles y viernes de diciembre (13 ocurrencias, tope 12) con 10 %: total S/ 108; con un código que vence el 28/11,
    también. _(crítico)_ (DR-10 de 010, DR-3)

### G. Recepción

21. **Aplicar o quitar un código en una solicitud.** `PUT /api/solicitudes/{id}/descuento` con `{ codigo }`
    (`aplicarDescuentoSchema`, estricto) aplica el código a la matrícula de la solicitud, y `DELETE` lo quita. Solo con
    estado visible `PENDIENTE_PAGO` o `PAGO_RECHAZADO`; en los demás, 409 `SOLICITUD_NO_AJUSTABLE` con
    `detalles: { estado }`. Orden: actor (401) → solicitud (404) → estado → código (409 `DESCUENTO_NO_APLICABLE`, con
    `LIMITE_DEL_ALUMNO`). Responde 200 con `{ solicitud }` (el elemento del panel, con su `monto` nuevo y su
    `descuento`). Reemplazar un código por otro libera el uso del anterior y toma el del nuevo, bloqueando los dos códigos
    por id. El mismo código que ya tiene, o quitar cuando no hay, responde 200 sin escribir ni auditar. Audita
    `MATRICULA_DESCUENTO_APLICADO` o `MATRICULA_DESCUENTO_QUITADO` (entidad `matricula`, con `datosAntes` y
    `datosDespues` de `{ descuento, total }`, sin DNI). Con `PAGO_RECHAZADO`, la matrícula está `CANCELADA` y el uso se
    toma al volver a pagar (criterio 27). _(crítico)_ (HU-10, 2.1, RN-22, DR-7)
22. **Ajuste y descuento juntos.** El ajuste del administrador (criterio 11 de 007) y el descuento se combinan en el orden
    de D-03: el ajuste reemplaza la base y el código se aplica sobre él (criterio 11). Ajustar una solicitud con
    descuento recalcula el total; la auditoría `MATRICULA_MONTO_AJUSTADO` guarda el total con descuento. Un ajuste y un
    `PUT …/descuento` simultáneos sobre la misma solicitud terminan los dos, en cualquier orden, sin `40P01`, y el total
    final es el de los dos aplicados. _(crítico)_ (D-03, RN-25)
23. **Cobro y comprobante con descuento.** El cobro en efectivo (007a) y el comprobante público (007b) de una solicitud
    con descuento usan el total a cobrar: el pago, su movimiento de caja y su ticket llevan el total con descuento, y el
    efectivo esperado del cierre suma ese total. Con un `PUT …/descuento` mientras la secretaria tiene el cobro abierto,
    el cobro responde 409 `MONTO_CAMBIO` con el total nuevo; con un comprobante subido con el monto sin descuento, 409
    `MONTO_DISTINTO`. Un cobro y un `PUT …/descuento` simultáneos terminan de uno de dos modos: el cobro primero (201 con
    el total de antes) y el `PUT` con 409 `SOLICITUD_NO_AJUSTABLE`; o el `PUT` primero y el cobro con `MONTO_CAMBIO`.
    Nunca queda un pago con un monto distinto del total de su matrícula. _(crítico)_ (HU-07, HU-08, HU-10, D-03, D-04)

### H. Renovación

24. **Renovación con código.** `POST /api/alumnos/{id}/renovacion/cotizacion`, `POST …/renovacion/efectivo` y la cabecera
    `X-Renovacion-Datos` de `PUT …/renovacion/comprobante` admiten `codigoDescuento` opcional (010a). La cotización
    responde `{ cotizacion }` sin código y `{ cotizacion, descuento }` con él, validando también `LIMITE_DEL_ALUMNO`. El
    registro bloquea el código después de las clases y antes de la caja, lo valida con «ahora» y escribe el descuento en
    la matrícula nueva; `montoMostrado` (efectivo) o `monto` (comprobante) debe ser el total con descuento. El 409
    `DESCUENTO_NO_APLICABLE` va después de `SIN_CUPO` y antes de `MONTO_CAMBIO` o `MONTO_DISTINTO`, y antes de la caja.
    `renovacionRegistradaSchema` suma `descuento` solo si lo hay, y su `total` es el total con descuento.
    `RENOVACION_REGISTRADA` suma el descuento como el criterio 19. Ejemplo: diciembre completo de S/ 120.00 con S/ 20
    fijo: S/ 100, en la caja de hoy. _(crítico)_ (HU-12, HU-10, D-03, «Reglas para las historias siguientes» de 010)

### I. Usos, pagos y concurrencia

25. **El descuento queda fijo.** Una vez aplicado, el tipo y el valor no cambian aunque el administrador edite, desactive
    el código o este venza: con un Yape en verificación de una solicitud con 10 %, el código vence y se desactiva, y la
    aprobación confirma el total con 10 %, sin volver a validar el código, en la caja abierta de ese día (D-04). Igual con
    el cobro en efectivo de una solicitud `PENDIENTE_PAGO` cuya reserva sigue vigente. _(crítico)_ (DR-6, D-04, RN-28)
26. **Cuándo se libera un uso.** El uso deja de contar, sin escribir nada en `descuentos`, cuando la reserva vence, cuando
    recepción cancela la solicitud, cuando se rechaza el pago (la matrícula pasa a `CANCELADA`, 007b) o cuando se quita el
    código (criterio 21). Un pago confirmado nunca libera su uso. Pruebas con `usos_maximos` 1 para cada caso: después de
    liberar, otra persona aplica el código (201). _(crítico)_ (DR-4, RN-28, D-05)
27. **Volver a pagar tras un rechazo.** Al cobrar en efectivo o subir otro comprobante de una solicitud `PAGO_RECHAZADO`
    con descuento, el uso se vuelve a pedir con el código bloqueado (después de `SIN_CUPO`): si los usos del código ya
    llegaron a `usos_maximos`, o los del alumno a `usos_por_alumno`, 409 `DESCUENTO_NO_APLICABLE` con `AGOTADO` o
    `LIMITE_DEL_ALUMNO`, sin pago, sin archivo y sin auditoría; recepción puede quitar el código (criterio 21) y cobrar el
    total sin descuento. La vigencia, el estado `activo` y los planes no se vuelven a mirar: el descuento quedó fijo (DR-5).
    Con usos disponibles, se paga con el descuento aplicado. _(crítico)_ (D-05, DR-5)
28. **El último uso a la vez.** Pruebas deterministas (espera comprobada en `pg_locks`), con `usos_maximos` 1 y sin usos:
    dos envíos públicos con el código: uno 201 y el otro `AGOTADO`; un envío y una renovación en efectivo: uno solo con
    descuento; un `PUT …/descuento` en recepción y un envío; un reintento tras un rechazo (criterio 27) y un envío; un envío
    y un `PATCH` que baja `usosMaximos` o desactiva el código (o el `PATCH` primero y el envío con `AGOTADO` o
    `NO_EXISTE`, o el envío primero y el `PATCH` con 409 o 200; para bajar `usosMaximos`, la prueba parte de 2 con un
    uso tomado y un `PATCH` a 1, DT-30). Después de cada prueba, los usos del código son como mucho
    `usos_maximos`. _(crítico)_ (RN-12; carreras de `CLAUDE.md`)
29. **Idempotencia.** Un doble clic o un reintento nunca toma dos usos ni cambia el descuento: el envío repetido con la
    misma `claveIdempotencia` responde como hoy (`SOLICITUD_YA_REGISTRADA`) y deja un uso; la renovación con la misma clave
    y el mismo pedido, incluido el mismo código normalizado, responde 200 con lo registrado, y con otro código, 409
    `CLAVE_YA_USADA`; el cobro en efectivo con la misma clave responde 200 con el mismo pago (criterio 17 de 007); dos
    `PUT …/descuento` iguales a la vez dejan una auditoría. _(crítico)_ (idempotencia de `CLAUDE.md`)
30. **Orden de bloqueos.** Toda transacción que toma un código lo bloquea con `FOR UPDATE` después de las clases
    (`bloquearClasesParaCupo`) y antes de la caja: `usuarios` (actor) → consultivos → `alumnos` → `solicitudes_inscripcion`
    → `matriculas` → `pagos` → `clases` → `descuentos` (por id, en una sola sentencia si son dos) → la caja. El `PATCH` toma
    `usuarios` y después el código. Pruebas deterministas sin `40P01` ni 500, a la vez sobre el mismo código y las mismas
    clases: un envío público, una renovación en efectivo, un cobro tras un rechazo, un `PUT …/descuento`, un `PATCH` del
    código, un cierre de caja y la tarea del cierre de mes. _(crítico)_ («Orden de bloqueos con la caja» de 006; «Cupo de
    una clase» de 004)

### J. Lo que se ve

31. **Seguimiento, panel, bandeja y ticket.** Con un descuento aplicado, suman `descuento` (`descuentoAplicadoSchema`) y
    su `monto` es el total a cobrar: las vistas del seguimiento (`baseVistaSolicitud`, en todos sus estados), el elemento
    del panel de solicitudes (`solicitudPanelSchema`), la bandeja de pagos (`pagoPendienteSchema`) y el ticket
    (`ticketSchema`: «Precio S/ 42 · Descuento VERANO10 (10 %) −S/ 4 · Total S/ 38»). Sin descuento, ninguna de esas
    respuestas cambia (ninguna clave nueva). No llevan el id del código, `usos_maximos`, los usos ni quién lo creó. Los
    correos no cambian. _(prueba obligatoria)_ (HU-10, DR-9)

### K. Contratos, web, semilla y documentación

32. **Contratos.** `packages/contratos/src/descuentos.ts` (reexportado en el índice): `normalizarCodigoDescuento`,
    `codigoDescuentoEntradaSchema` (texto de 1 a 40), `tipoDescuentoSchema`, `crearDescuentoSchema`,
    `actualizarDescuentoSchema`, `aplicarDescuentoSchema`, `descuentoSchema`, `respuestaDescuentosSchema`,
    `descuentoAplicadoSchema` y `MOTIVOS_DESCUENTO_NO_APLICABLE`; `codigoDescuento?` en `cotizarInscripcionSchema`,
    `inscripcionSchema`, `cotizarRenovacionSchema`, `renovarEnEfectivoSchema` y `datosRenovacionComprobanteSchema`;
    `descuento?` en las respuestas del criterio 31 y en `respuestaCotizacionSchema`,
    `respuestaCotizacionRenovacionSchema`, `respuestaInscripcionCreadaSchema` y `renovacionRegistradaSchema`. Todos
    siguen estrictos. Pruebas de los esquemas y de `normalizarCodigoDescuento` con los casos del criterio 7. _(prueba
    obligatoria)_
33. **Web del administrador.** `/panel/descuentos`, solo con `CREAR_CODIGOS_DESCUENTO` (`RequierePermiso`), con la opción
    «Códigos de descuento» en el inicio del panel: la lista (código, descripción, «10 %» o «S/ 20.00», vigencia, planes,
    «3 de 20 usados», monto descontado y estado con su color), «Nuevo código» y «Editar» (un diálogo con los campos del
    criterio 6, que muestra el texto normalizado mientras se escribe y valida con los esquemas compartidos) y
    «Desactivar» o «Reactivar». Los errores de la API se muestran en su campo. _(prueba obligatoria, componentes)_
34. **Web del formulario y del seguimiento.** En el resumen del formulario (`/a/{nombreCorto}/inscripcion`, también en
    «Nueva inscripción»), «¿Tienes un código de descuento?» con «Aplicar» (cotiza con el código) y «Quitar»; muestra
    precio, descuento y total, y envía el total con descuento como `montoMostrado`. Cada motivo tiene su mensaje (DR-10);
    ante `DESCUENTO_NO_APLICABLE` en el envío, muestra el motivo y ofrece seguir sin el código, y ante `MONTO_CAMBIO`
    usa la cotización y el `descuento` que trae el 409, sin otra consulta, y pide confirmar (DT-43). El seguimiento muestra las líneas del criterio 31. _(prueba obligatoria, componentes)_
35. **Web de recepción.** En el panel de solicitudes, «Aplicar código» y «Quitar código» en las solicitudes
    `PENDIENTE_PAGO` y `PAGO_RECHAZADO`, para quien tiene `REGISTRAR_INSCRIPCION_Y_COBRO`; el diálogo del cobro y la
    bandeja muestran el total con el descuento; el diálogo de la renovación tiene el campo del código con «Aplicar»; el
    ticket imprime las líneas del criterio 31. La web no calcula el descuento: lo muestra y la API decide.
    _(prueba obligatoria, componentes)_
36. **Semilla.** En `delfines`, dos códigos de ejemplo, sin auditoría y sin pisar lo editado: `BIENVENIDA10` (10 %, todo
    2026 y 2027, 100 usos, uno por alumno, todos los planes) y `VERANO20` (S/ 20, de enero a marzo de 2027, 50 usos, solo
    un plan de ejemplo). `tiburones` queda sin códigos. Prueba no protegida de la semilla. _(prueba obligatoria)_
37. **E2E.** `e2e/pruebas/descuentos.spec.ts`: el administrador crea un código; un cliente se inscribe con él desde el
    formulario y ve el total con descuento; recepción abre la caja, cobra en efectivo y el ticket muestra el descuento;
    la lista de códigos muestra un uso confirmado y el monto descontado. Siembra por SQL, sin depender de la semilla.
    _(prueba obligatoria)_
38. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 015» y la regla de los códigos en «Reglas
    para las historias siguientes»), la guía de Windows («Probar los códigos de descuento»), `README.md` y la nota de la
    015 en `specs/backlog.md`. _(revisor)_

## Casos límite

- **El código vence entre la cotización y el envío:** el envío responde `NO_VIGENTE`; la web ofrece seguir sin el código.
- **El código se agota entre la cotización y el envío:** `AGOTADO`; la cotización no reserva usos.
- **Reserva de 24 horas que vence sin pagar:** el uso se libera solo; la persona que vuelve a inscribirse lo pide de nuevo.
- **Código vencido o desactivado con un Yape en revisión:** se aprueba con el descuento (criterio 25).
- **Rechazo y nuevo comprobante sin usos disponibles:** 409 `AGOTADO` en el enlace; recepción quita el código y cobra.
- **Código de monto fijo mayor que el total:** S/ 1 (criterio 12).
- **Ajuste después del descuento, o descuento después del ajuste:** el total es el mismo (D-03, criterio 22).
- **Cambio de horario (010c):** no toca montos ni descuentos.
- **El administrador cambia el valor del código:** las matrículas ya aplicadas no cambian; las nuevas usan el valor nuevo.
- **El administrador quita un plan del código:** lo ya aplicado sigue; las nuevas de ese plan responden `NO_APLICA_AL_PLAN`.
- **Dos códigos a la vez:** no; una matrícula lleva como mucho uno. `PUT …/descuento` con otro código lo reemplaza.
- **Exalumno que vuelve con el formulario:** `DNI_YA_REGISTRADO`, como hoy; el código lo aplica recepción en la renovación.
- **Clase de 19:00 a 20:00 del último día de vigencia:** a las 19:30 de Lima el código sigue vigente (criterio 15).
- **Pago confirmado y el código se edita o se desactiva después:** el ticket muestra el descuento aplicado.

## Reglas de negocio aplicables

- **RN-12 y HU-10:** solo el administrador crea, edita o desactiva; porcentaje o monto fijo, fechas, usos máximos,
  planes y estado; se valida al pagar y se muestra el precio final; cuántas veces se usó y cuánto se descontó.
- **D-03:** el precio incluye IGV; proporcional sin redondear, ajuste, código y redondeo hacia arriba una sola vez. Un
  monto fijo también es un monto final con IGV. Nunca por debajo de cero (aquí, nunca por debajo de S/ 1: DR-2).
- **RN-25 y HU-34:** el código se aplica sobre el monto proporcional (o sobre el ajustado, D-03).
- **RN-28, D-04 y D-05:** la reserva no vence mientras se verifica; el Yape entra a la caja al aprobarlo; tras un
  rechazo, otro comprobante si hay cupo (y, con descuento, si quedan usos: DR-5).
- **RN-22 y RNF-06:** auditoría de las operaciones sobre los descuentos.

## Contrato

**Esquemas:** criterio 32. Los montos van como texto con dos decimales.

| Método y ruta | Permiso | Respuesta | Cambio |
| --- | --- | --- | --- |
| `GET /api/descuentos` | `CREAR_CODIGOS_DESCUENTO` | 200 `respuestaDescuentosSchema` | nueva |
| `POST /api/descuentos` | `CREAR_CODIGOS_DESCUENTO` | 201 `{ descuento }` | nueva |
| `PATCH /api/descuentos/{id}` | `CREAR_CODIGOS_DESCUENTO` | 200 `{ descuento }` | nueva |
| `PUT /api/solicitudes/{id}/descuento` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200 `{ solicitud }` | nueva |
| `DELETE /api/solicitudes/{id}/descuento` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200 `{ solicitud }` | nueva |
| `POST /api/a/{nombreCorto}/inscripcion/cotizacion` | público | 200 `{ cotizacion, descuento? }` | `codigoDescuento?` |
| `POST /api/a/{nombreCorto}/inscripcion` | público y recepción | 201 `{ solicitud }` (+ `descuento?`) | `codigoDescuento?` |
| `POST /api/alumnos/{id}/renovacion/cotizacion` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 200 `{ cotizacion, descuento? }` | `codigoDescuento?` |
| `POST /api/alumnos/{id}/renovacion/efectivo` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 201 o 200 | `codigoDescuento?` |
| `PUT /api/alumnos/{id}/renovacion/comprobante` | `REGISTRAR_INSCRIPCION_Y_COBRO` | 201 o 200 | `codigoDescuento?` en la cabecera |

`descuentoAplicadoSchema`: `{ codigo, tipo, valor, totalSinDescuento, montoDescontado, total }`.

**Errores nuevos (409):** `DESCUENTO_NO_APLICABLE` (`detalles.motivo`: `NO_EXISTE`, `NO_VIGENTE`, `NO_APLICA_AL_PLAN`,
`AGOTADO`, `LIMITE_DEL_ALUMNO`), `CODIGO_DESCUENTO_DUPLICADO`, `USOS_MENORES_QUE_LOS_USADOS` (`detalles.usos`) y
`PLANES_NO_ENCONTRADOS` (`detalles.planIds`). Se reutilizan `SOLICITUD_INVALIDA`, `NO_ENCONTRADO`,
`SOLICITUD_NO_AJUSTABLE`, `MONTO_CAMBIO`, `MONTO_DISTINTO`, `SIN_CUPO` y `CLAVE_YA_USADA`.

**Auditoría:** `DESCUENTO_CREADO`, `DESCUENTO_ACTUALIZADO` (entidad `descuento`), `MATRICULA_DESCUENTO_APLICADO` y
`MATRICULA_DESCUENTO_QUITADO` (entidad `matricula`); `SOLICITUD_INSCRIPCION_CREADA` y `RENOVACION_REGISTRADA` suman
`descuento`. **Permisos:** sin filas nuevas. **Correos:** sin cambios. **Límites públicos:** sin reglas nuevas.

## Cambios al modelo de datos

Migración `<marca>_descuentos` (criterios 1 y 2): tipo `tipo_descuento`; tabla `descuentos` con sus `CHECK`, el trigger
`descuentos_planes_de_la_academia`, RLS y privilegios; en `matriculas`, `descuento_id`, `descuento_tipo` y
`descuento_valor`, con su llave compuesta, `matriculas_descuento_completo` y el `UPDATE` de esas columnas para
`aquagestion_app`. Sin migración de datos. `pagos` no cambia: su `monto` ya es el total, y el descuento se lee de la
matrícula (DT-2).

## Fuera de alcance

- **Inscripción gratuita (S/ 0) o beca completa** (DR-2): necesita un flujo sin pago ni caja; historia aparte.
- **Clases particulares (016):** los códigos son por plan (HU-10); la 016 decide si los usa (DR-7).
- **Aplicar el código desde el enlace de seguimiento** (DR-7).
- **Reporte R9 exportable** y el filtro por código de los reportes de ingresos (HU-29, R1): Fase 3 (DR-11).
- **Borrar códigos** (DR-8) y combinar dos códigos en una matrícula.
- **Desglose del IGV del descuento:** con el módulo de facturación (D-03, D-09).

## Impacto en especificaciones anteriores

- **005 y 010d:** `codigoDescuento?` en la cotización y el envío, y `descuento?` en sus respuestas (criterios 18 a 20).
  Sin código, las respuestas y el orden de los 409 no cambian, así que sus pruebas protegidas tampoco; el test-writer lo
  comprueba (claves exactas del 201 y de la cotización, orden de los 409). `calcularTotal` no cambia.
- **007:** `totalACobrar` recibe el descuento (criterio 13); el reintento tras un rechazo pide el uso (criterio 27); el
  ticket, el panel y la bandeja suman `descuento?`; `MATRICULA_MONTO_AJUSTADO` guarda el total con descuento. Sin
  descuento, nada cambia.
- **010a:** la cotización, el registro y `esElMismoPedido` suman el código (criterios 24 y 29).
- **011 y 012:** los inventarios de escrituras no cambian (criterio 3).
- **004 (prueba no protegida):** `frontend/src/modulos/planes/Planes.test.tsx` se cambió para incluir
  `/panel/descuentos` en los enlaces del inicio del administrador (criterio 33).
- **A1 (cambio a pruebas protegidas, aprobado por Bryan el 30/11/2026).** Las pruebas de listas exactas suman la tabla `descuentos`,
  el tipo `tipo_descuento` y el `UPDATE` de las tres columnas de `matriculas`, sin quitar nada y con la nota en la
  cabecera, como A2 de 013: `backend/src/infraestructura/prisma/privilegios-app.test.ts`,
  `scripts/test/rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts` y
  `scripts/test/integracion/migraciones.test.mjs`. El test-writer comprueba antes si otra prueba protegida fija
  `PREFIJOS_SIN_HEAD`, la lista de tipos o las claves de las respuestas que cambian; si la fija, para y avisa.
- **A1-bis (cambio a pruebas protegidas, aprobado por Bryan el 30/11/2026).** Las listas exactas de `matriculas` suman
  la llave `descuento_id` y las columnas `descuento_id`, `descuento_tipo` y `descuento_valor` (criterio 2), sin quitar
  nada y con la nota en la cabecera, como A1: `backend/test/integracion/inscripciones/tablas.test.ts`,
  `backend/test/integracion/inscripciones/privilegios.test.ts` y `backend/test/integracion/asistencia/privilegios.test.ts`
  (DT-33).

## Riesgos aceptados

- **Adivinar códigos:** son textos promocionales; la cotización pública (30 por minuto y por conexión) permite probar
  códigos. Mitiga: 4 caracteres como mínimo, límite de usos y por alumno, y la web recomienda códigos largos para becas.
- **Reservas que agotan un código:** como con el cupo, 24 horas de reserva sin pagar ocupan un uso; el límite de 5
  reservas por conexión y el vencimiento lo acotan.
- **El descuento no se puede cambiar con un pago abierto** lo controla la API (estado de la solicitud), no la base
  (DT-16); el `monto` del pago, que sí protege la base, no cambia.
- **«Ahora» único en la petición pública** (DT-6 de 010d): una petición que espera bloqueos en el cambio de día decide
  con el instante en que llegó; puede aceptar un código que venció mientras esperaba como mucho unos segundos.

## Decisiones

Técnicas, propuestas por el especificador para el orquestador; el detalle y la alternativa descartada de cada una están
en `plan.md`: DT-1 (`plan_ids` como arreglo con trigger), DT-2 (el descuento aplicado en la matrícula), DT-3 (usos
calculados al leer), DT-4 (bloqueo de la fila del código), DT-5 (`totalACobrar` con el descuento y el tope),
DT-6 (claves nuevas solo con descuento), DT-7 (texto ASCII normalizado), DT-8 (un 409 con motivo), DT-9 (rutas de
recepción), DT-10 (rutas de gestión), DT-11 (estado calculado), DT-12 (código en el envío), DT-13 (código en la
renovación), DT-14 (el uso al volver a pagar), DT-15 (acciones de auditoría), DT-16 (sin trigger del descuento con pago
abierto), DT-17 (monto descontado calculado), DT-18 (sin límite público nuevo), DT-19 (módulo `descuentos`) y DT-20 (E2E). DT-21 a DT-33 son decisiones del orquestador del 30/11/2026 para los huecos que encontró el test-writer,
y DT-34 a DT-47, las que tomó durante la implementación y la revisión (`plan.md`).

## Preguntas abiertas

Resueltas: Bryan aprobó el 30/11/2026 la propuesta de cada una (DR-1 a DR-12), que pasa a ser regla de la
especificación; las alternativas quedan solo como registro.

- **DR-1. ¿Quién ve la lista de códigos?** La matriz dice que solo el administrador los crea. **Propuesta:** solo el
  administrador ve la lista, sus usos y lo descontado; la secretaria solo aplica el código que le da el cliente y ve el
  descuento en la solicitud y el ticket. Alternativa: la secretaria también ve la lista, sin poder cambiarla.
- **DR-2. ¿Cuánto puede descontar un código y puede dejar el cobro en S/ 0?** D-03 dice que el monto nunca queda por
  debajo de cero, y la 007 y la 010 dijeron que «las becas llegan con los códigos». Pero hoy todo alumno nace de un pago
  confirmado (RN-01) y un pago de S/ 0 no existe (ni en la caja). **Propuesta:** porcentaje entero de 1 % a 99 % y monto
  fijo con céntimos hasta S/ 99 999.99; el total nunca baja de S/ 1 (si el descuento cubre todo, se cobra S/ 1). Una
  beca completa (S/ 0, sin cobro ni caja) queda para una historia aparte. Alternativa: permitir 100 % y S/ 0 en esta
  historia, con un «cobro de S/ 0» que confirma sin caja (cambia reglas ya construidas de pagos y caja).
- **DR-3. ¿Qué fecha cuenta para la vigencia?** **Propuesta:** la del día en que se aplica el código (Lima, del primer al
  último día incluidos), aunque la mensualidad sea del mes siguiente: un código que vence el 30/11 sirve para inscribirse
  el 30/11 a diciembre. Alternativa: el mes de la mensualidad debe caer dentro de la vigencia.
- **DR-4. ¿Cómo se cuentan los usos?** **Propuesta:** límite total obligatorio (1 a 10 000) y, opcional, un límite por
  alumno (el formulario propone 1). Un uso cuenta desde que se aplica mientras la inscripción guarda su lugar (pendiente
  de pago o en verificación) y cuando ya está pagada; se libera si la reserva vence, se cancela o se rechaza el pago.
  Alternativas: (b) contar solo los pagos confirmados (podría haber más personas con descuento que usos); (c) no liberar
  nunca un uso.
- **DR-5. Tras un pago rechazado, ¿el descuento se respeta al volver a pagar?** **Propuesta:** sí, con el mismo valor,
  aunque el código haya vencido, siempre que todavía queden usos; si otra persona tomó el último, no se puede pagar con
  descuento hasta que recepción lo quite. Alternativa: respetarlo siempre, aunque se pase del límite de usos.
- **DR-6. Si el código vence o se desactiva con un pago en verificación.** **Propuesta:** el descuento queda fijo y la
  secretaria aprueba el pago con el monto que el cliente pagó. Alternativa: volver a validar el código al aprobar y
  rechazar el pago si ya no vale.
- **DR-7. ¿Dónde se puede usar un código?** **Propuesta:** en el formulario de inscripción (también al mes siguiente y en
  «Nueva inscripción»), en recepción sobre una solicitud sin pagar (aplicar o quitar) y en la renovación (efectivo y
  Yape). No desde el enlace de seguimiento, y no en clases particulares (los códigos son por plan). Alternativas: también
  desde el enlace de seguimiento antes de subir el comprobante; también en clases particulares (016).
- **DR-8. Texto y edición del código.** **Propuesta:** letras y números, de 4 a 20; no importan mayúsculas, espacios ni
  guiones (`verano-10` es `VERANO10`); no se repite en la academia, ni siquiera con uno desactivado; el texto no se
  edita, lo demás sí y solo vale para lo que se aplique después; no se borra, se desactiva; no se pueden poner menos usos
  máximos que los ya usados. Alternativas: reutilizar el texto de un código desactivado; poder borrar un código sin usos.
- **DR-9. ¿Qué ve el cliente?** **Propuesta:** en la cotización, el seguimiento y el ticket, el precio, la línea
  «Descuento VERANO10 (10 %): −S/ 4» y el total. El descuento mostrado es la diferencia entre los totales redondeados
  (S/ 42 − S/ 38). Alternativa: mostrar solo el total.
- **DR-10. ¿Qué dice el sistema si el código no sirve?** **Propuesta:** el motivo: «no existe», «fuera de fecha», «no
  aplica a este plan», «ya no tiene usos» o «ya lo usaste»; un código desactivado se informa como «no existe».
  Alternativa: un solo mensaje («código no válido») para todo, que da menos pistas a quien prueba códigos.
- **DR-11. ¿Y el reporte de uso?** HU-10 pide cuántas veces se usó y cuánto se descontó. **Propuesta:** la lista de
  códigos lo muestra (usos, usos pagados y monto descontado); el reporte R9 exportable a Excel y PDF y el filtro por
  código en los reportes de ingresos llegan con los reportes (Fase 3). Alternativa: el R9 exportable en esta historia.
- **DR-12. ¿Una o dos entregas?** **Propuesta:** una sola (la spec cabe en el tope de la D-31). Alternativa: 015a (todo
  salvo la renovación) y 015b (renovación con código).

## Reglas para las historias siguientes

- **Total de una matrícula:** sale siempre de `totalACobrar` con el descuento aplicado (criterio 13); nadie recalcula el
  descuento por su cuenta.
- **Orden de bloqueos:** `descuentos` va después de `clases` y antes de la caja (criterio 30).
- **016 (clases particulares):** si Bryan decide que usan códigos (DR-7), suma `clase_particular` a los planes del
  código y usa la misma validación y el mismo conteo de usos.
- **Fase 3 (reportes):** el R9 y los filtros por código leen `matriculas.descuento_*` y el monto descontado de la
  definición (DR-11).
- **Facturación (D-09):** el comprobante SUNAT desglosa el IGV desde el total con descuento (D-03).
