# 019 · Pagos a entrenadores

- **Historias y requerimientos:** HU-39 (el administrador registra cada pago: entrenador, periodo, monto, fecha y
  concepto; elige el origen: «desde caja» crea un egreso en la caja abierta del día y aparece en su cierre, «externo» no
  afecta la caja; el entrenador ve su historial como «Cancelado» y, opcionalmente, un recibo en PDF; el sistema no calcula
  sueldos ni horas), RN-31, RN-35, Q10 y Q18 (11.2), supuesto 7 (11.1), 9.1 (`PAGO_ENTRENADOR`), sección 2.1 (filas
  «Registrar pagos a entrenadores» y «Ver sus pagos recibidos»), RN-17, RN-22, HU-26, HU-27, sección 4.3, RNF-05,
  RNF-06 y RNF-12. D-02, D-03, D-23, D-29, D-31 y D-32 (textos en una línea).
- **Decisiones que esta historia aplica:** la spec 006 (criterios 4 b, 17 a 22, 24, 33, 47 y 48, DR-4, DR-5 y DR-11, y
  sus «Reglas para las historias siguientes»: «Ningún cobro sin la caja abierta (007, 016, 019)» y «Orden de bloqueos con
  la caja»), el actor vigente (DT-5 de 002) con objetivo (criterio 57 de 002), `ENTRENADOR_NO_VALIDO` (criterio 7 de 004)
  y la regla «El 409 de un choque» de 004.
- **Ruta crítica:** en parte. Son críticos el egreso de la caja (ninguno en una caja cerrada o de otro día, nunca más que
  el efectivo, idempotente, atómico con el pago), los permisos, el aislamiento entre academias y entre entrenadores, la
  defensa en la base y la auditoría. El listado del administrador, las pantallas, la semilla y la documentación no lo son.
- **Estado:** aprobada por Bryan el 07/12/2026 (DR-1 a DR-11 como se propusieron; A1, A2 y A3, este último el mismo día, tras el fallo de la integración continua). El orquestador aceptó DT-1 a DT-21 de `plan.md` ese día, y DT-22 a DT-28 después de la ronda 1 (`rondas.md`).
- **Entregas:** una sola (DT-21). La spec queda muy por debajo de las 800 líneas de la D-31.

## Objetivo

Que el administrador de cada academia deje constancia de cada pago en efectivo que hace a un entrenador (RN-31), y que
el entrenador lo vea en su cuenta como «Cancelado», para confirmar que está al día. Si el dinero sale del cajón de
recepción, el pago crea en la misma transacción el egreso de la caja abierta del día, que aparece en su cierre; si sale de
otro lado, no toca la caja (RN-35). El sistema no calcula sueldos ni horas (D-02): solo guarda lo que el administrador
registra.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 a 3):** el concepto nuevo de la caja sin abrir los ingresos ni los cobros, la tabla con RLS y privilegios
  mínimos, y la base que exige «pago desde caja ⇔ su egreso igual» aunque la escritura no pase por la API (D-23, RN-17).
- **Permisos y aislamiento (4 a 7):** solo el administrador registra y anula, solo el entrenador ve lo suyo, el Superadmin
  no ve nada (sección 2.1, D-29); nada cruza entre academias ni entre entrenadores; una cuenta desactivada no mueve
  dinero (DT-5 de 002). Un sueldo ajeno a la vista es una filtración de datos.
- **Registrar (8 a 17):** es dinero que sale de la caja. Un egreso en una caja cerrada o de otro día, mayor que el
  efectivo, duplicado por un doble clic o sin su pago (o un pago desde caja sin su egreso) descuadra el cierre (RN-17,
  RN-22, criterios 19 a 22 y 33 de 006). Las fechas se deciden en America/Lima.
- **Anular (18):** cambia lo que ve el entrenador y queda en auditoría; no puede mover la caja (DR-5 de 006).
- **Lo que ve el entrenador (20 y 21):** solo lo suyo, en solo lectura y sin datos internos (RNF-05).

Llevan _(prueba obligatoria)_, sin ser críticos: 19 (listado del administrador), 22 (contratos), 23 a 25 (web, con
pruebas de componentes), 26 (semilla y E2E) y 27 (lo existente no cambia). El 28 (documentación) lo verifica el revisor.

## Definiciones

- **«Ahora» y hoy:** `RELOJ.ahora()` leído dentro de la transacción, después de `bloquearActorVigente` y antes de
  bloquear la caja (riesgo R1-2 en «Riesgos aceptados»); hoy es `hoyEnLima(ahora)`.
  **M** es el mes de hoy en Lima, y **M+1**, el siguiente.
- **Periodo:** el mes y año al que corresponde el pago, `AAAA-MM` en la API (DR-4). En la base, el primer día de ese mes.
- **Pago desde caja:** `origen = 'DESDE_CAJA'`. Crea un egreso `PAGO_ENTRENADOR` en la caja abierta de la academia, que
  debe ser de hoy; su `fecha_pago` es la fecha de esa caja.
- **Pago externo:** `origen = 'EXTERNO'`. No crea ni lee nada de la caja; su `fecha_pago` la indica el administrador.
- **Efectivo disponible:** el esperado en efectivo de la caja abierta (criterio 27 de 006): monto inicial + ingresos en
  efectivo − egresos. Yape y transferencia no cuentan.
- **Estado del pago:** `CANCELADO` (pagado, el «Cancelado» de HU-39) o `ANULADO` (registrado por error, DR-3).
- **Descripción del egreso:** el texto que el pago desde caja deja en el movimiento (DT-7): `Pago a entrenador:
  {nombres} {apellidos} ({MM}/{AAAA})`, cortado a 200 caracteres si hace falta.

## Criterios de aceptación

En estos criterios, A y B son dos academias activas; E1 y E2, dos entrenadores de A; C, la caja de A. Los montos viajan
como texto con dos decimales y se calculan con `Decimal`. «Sin escribir» quiere decir: sin filas nuevas ni cambiadas en
`pagos_entrenadores`, `movimientos_caja`, `cajas` ni `auditoria`.

### A. Modelo

1. **Concepto nuevo de la caja.** La migración `<marca>_concepto_pago_entrenador` agrega `PAGO_ENTRENADOR` al tipo
   `concepto_movimiento_caja`, sola en su migración (DT-3). La migración `<marca>_pagos_entrenadores` reemplaza, con el
   mismo nombre, tres restricciones:
   - `movimientos_caja_egreso_coherente`: un `EGRESO` tiene concepto `EGRESO_MENOR` o `PAGO_ENTRENADOR`; lo demás no cambia
     (efectivo, con descripción y clave, sin alumno ni pago);
   - `movimientos_caja_ingreso_coherente`: un `INGRESO` tiene concepto `INSCRIPCION`, `MENSUALIDAD` o `CLASE_PARTICULAR`;
     lo demás no cambia;
   - `pagos_concepto_de_ingreso`: el concepto de un pago de alumno es uno de esos tres.

   Prueba como app y como dueño: un `EGRESO` `PAGO_ENTRENADOR` en efectivo, con descripción y clave, se acepta (en una
   transacción que inserta también su pago, por el criterio 3 b); con `YAPE`, sin descripción, sin clave o con
   `alumno_id`, 23514; un `INGRESO` `PAGO_ENTRENADOR` y una fila de `pagos` con `PAGO_ENTRENADOR`, 23514. Los casos de
   hoy de `caja/checks.test.ts` y `pagos/checks-indices.test.ts` siguen pasando. _(crítico)_ (RN-35, HU-26; criterio 4 b
   de 006 y 4 b de 007)
2. **Tabla `pagos_entrenadores`.** La migración `<marca>_pagos_entrenadores` crea los tipos `origen_pago_entrenador`
   (`DESDE_CAJA`, `EXTERNO`) y `estado_pago_entrenador` (`CANCELADO`, `ANULADO`) y la tabla con `id`, `academia_id`,
   `entrenador_id`, `periodo date`, `monto numeric(10,2)`, `fecha_pago date`, `concepto text`, `origen`,
   `movimiento_caja_id uuid` nula, `estado` (por omisión `CANCELADO`), `registrado_por`, `registrado_en timestamptz(3)`,
   `anulado_por`, `anulado_en` y `motivo_anulacion` nulas, `clave_idempotencia uuid` y `actualizado_en`, con:
   - únicos `(academia_id, id)`, `pagos_entrenadores_academia_id_clave_idempotencia_key` y
     `pagos_entrenadores_academia_id_movimiento_caja_id_key` (un egreso es de un solo pago); índice
     `(academia_id, entrenador_id, periodo)`;
   - llaves compuestas, sin cascada, a `academias`, a `usuarios` (`entrenador_id`, `registrado_por`, `anulado_por`) y a
     `movimientos_caja (academia_id, id)`;
   - `CHECK`: `monto` mayor que 0, como mucho `99999.99`, con dos decimales y no `NaN`; `periodo` es el primer día de un
     mes entre `2000-01-01` y `2100-12-01`; `fecha_pago` entre `2000-01-01` y `2100-12-31` y no posterior a la fecha de
     Lima de `registrado_en`; `concepto` de 3 a 200 caracteres, con un carácter visible y sin saltos de línea;
     `movimiento_caja_id` no nulo si y solo si `origen = 'DESDE_CAJA'`; con `DESDE_CAJA`, `fecha_pago` igual a la fecha de
     Lima de `registrado_en`; `ANULADO` si y solo si las tres columnas de la anulación están llenas, con
     `motivo_anulacion` de 3 a 200 caracteres y uno visible, y `anulado_en ≥ registrado_en`;
   - RLS activada y forzada, con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma del criterio 132 de 001, sin
     `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y
     `actualizado_en` (también en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).

   Prueba como app y como dueño: cada `CHECK` con su borde (monto `0.00`, `0.01`, `99999.99`, `100000.00` y `NaN`;
   periodo `2026-11-02`; concepto de 2 y 201 caracteres o con `\n`; `fecha_pago` del día siguiente a la fecha de Lima de
   `registrado_en = 2026-12-01T04:59:59.999Z`; `DESDE_CAJA` sin movimiento y `EXTERNO` con movimiento; anulación
   incompleta); dos pagos con el mismo movimiento (23505); otra academia (23503); como app, `DELETE` y `UPDATE` de
   `monto`, `entrenador_id`, `periodo` o `academia_id` (42501); con la academia A, ninguna fila de B se lee ni se cambia.
   _(crítico)_ (RN-31, RN-35, 9.1, D-23)
3. **Coherencia en la base.**
   - a) El trigger `pagos_entrenadores_coherente` (`BEFORE INSERT OR UPDATE`, por fila) exige, al insertar: `estado`
     `CANCELADO` y sin anulación; que `entrenador_id` sea un usuario con rol `ENTRENADOR`; y, con `DESDE_CAJA`, que el
     movimiento sea un `EGRESO` `PAGO_ENTRENADOR` en `EFECTIVO`, del mismo monto, registrado por el mismo usuario y en una
     caja cuya `fecha` es `fecha_pago`. Al actualizar, solo admite `CANCELADO` → `ANULADO` con las columnas de la
     anulación y `actualizado_en`; ninguna otra columna cambia y un `ANULADO` no cambia nunca. Si algo no se cumple,
     23514 con el nombre del trigger. Si no ve el usuario o el movimiento (otra academia o RLS), no juzga y deja que
     responda la llave (23503), como DT-38 de 017.
   - b) El trigger de restricción `movimientos_caja_pago_entrenador_con_pago` (`AFTER INSERT` en `movimientos_caja`,
     `DEFERRABLE INITIALLY DEFERRED`) exige que, al confirmar, cada movimiento `PAGO_ENTRENADOR` tenga un pago que lo
     apunte. Si no, 23514.

   Las funciones son `SECURITY INVOKER`, con `SET search_path = pg_catalog, public` y `REVOKE ALL … FROM PUBLIC`
   (criterio 124 de 001). Prueba como app y como dueño: un pago con el id de un administrador o de un alumno como
   entrenador; un pago desde caja con un movimiento `EGRESO_MENOR`, de otro monto, de otro usuario o de una caja de otro
   día; un pago insertado ya `ANULADO`; un `UPDATE` de `ANULADO` a `CANCELADO` o que cambia el concepto; un egreso
   `PAGO_ENTRENADOR` sin pago al confirmar. Todos fallan con 23514. _(crítico)_ (RN-35, RN-17, D-23)

### B. Permisos y aislamiento

4. **Permisos.** La matriz no cambia: ya tiene `REGISTRAR_PAGOS_ENTRENADORES: { ADMIN: 'TODO' }` y
   `VER_PAGOS_RECIBIDOS: { ENTRENADOR: 'PROPIO' }`.
   - `GET /api/pagos-entrenadores`, `POST /api/pagos-entrenadores` y `POST /api/pagos-entrenadores/{id}/anulacion` llevan
     `@Permiso('REGISTRAR_PAGOS_ENTRENADORES')`: `SECRETARIA`, `ENTRENADOR` y `ALUMNO` reciben 403 `SIN_PERMISO` (DR-1).
   - `GET /api/mis-pagos` lleva `@Permiso('VER_PAGOS_RECIBIDOS')` con alcance `PROPIO`: `ADMIN`, `SECRETARIA` y `ALUMNO`
     reciben 403 `SIN_PERMISO`.

   Orden: sesión → academia activa → cambio obligatorio → permiso → cuerpo y parámetros → recurso (el de 002). Sin
   sesión, o con solo la cookie del Superadmin, 401 `NO_AUTENTICADO` (D-29). Un 401 o un 403 no escribe ni audita.
   `/pagos-entrenadores` y `/mis-pagos` van en `PREFIJOS_SIN_HEAD`: `HEAD` responde 404, y `PATCH`, `PUT` y `DELETE`
   sobre esas direcciones responden 404 como una ruta inexistente. Los inventarios de escrituras del alumno (criterio 15
   de 011) y del entrenador (criterio 9 de 012) no cambian. _(crítico)_ (sección 2.1, D-29)
5. **Aislamiento entre academias.** Dados pagos y cajas en A y en B, con un `ADMIN` de A:
   - un `entrenadorId` de un entrenador de B responde 409 `ENTRENADOR_NO_VALIDO`, con el mismo cuerpo, byte a byte, que un
     id que no existe (criterio 11);
   - la anulación del id de un pago de B responde 404 `NO_ENCONTRADO`, con el mismo cuerpo que un id que no existe y que
     uno que no es UUID;
   - el listado nunca trae pagos de B, aunque se filtre por el id de un entrenador de B (lista vacía), y un parámetro
     `academiaId` responde 400;
   - un pago desde caja nunca usa la caja de B: si A no tiene caja abierta y B sí, responde 409 `SIN_CAJA_ABIERTA`;
   - un cuerpo con `academiaId`, `cajaId` o `movimientoCajaId` responde 400 sin escribir.

   La persona P (mismo DNI, D-28) es entrenadora en A y en B, con pagos en las dos: con la sesión de A, `GET
   /api/mis-pagos` trae solo los de A. Con la transacción de A, la lectura de pagos con el id de usuario de P en B no
   devuelve filas (RLS). Las filas y la auditoría de B no cambian. _(crítico)_ (D-23, D-28)
6. **Aislamiento entre entrenadores.** `GET /api/mis-pagos` no recibe ningún id: el entrenador sale de la sesión. Con la
   sesión de E1, agregar `?entrenadorId=<E2>`, `?id=<un pago de E2>` o las cabeceras `X-Usuario-Id` y `X-Entrenador-Id`
   con el id de E2 no cambia la respuesta, que es la misma, byte a byte, que sin ellos (como el criterio 3 de 012). E1
   nunca ve un pago de E2, tampoco cuando los dos tienen pagos del mismo periodo y el mismo día. _(crítico)_ (sección 2.1:
   «ver sus pagos recibidos»; RNF-05)
7. **Quien pide sigue vigente.** Registrar (externo y desde caja) y anular llaman a `bloquearActorVigente` como primera
   sentencia de su transacción; al registrar, con el entrenador como `objetivoId` (DT-8). Prueba de carrera determinista,
   como la del criterio 9 de 006: la prueba desactiva al `ADMIN` en una transacción sin confirmar; el administrador envía
   un pago externo, un pago desde caja y una anulación válidos, que quedan esperando; la prueba confirma. Los tres
   responden 401 `NO_AUTENTICADO` sin escribir. Lo mismo si solo sube `version_token`. _(crítico)_ (DT-5 de 002)

### C. Registrar un pago

8. **Pago externo.** Dado E1 de A, cuando el `ADMIN` envía `POST /api/pagos-entrenadores` con `{ claveIdempotencia,
   entrenadorId: E1, periodo: '2026-11', monto: '1200.00', concepto: 'Sueldo de noviembre', origen: 'EXTERNO',
   fechaPago: '2026-11-30' }`, entonces responde 201 con `{ pagoEntrenador }` (`pagoEntrenadorSchema`): `estado:
   'CANCELADO'`, `origen: 'EXTERNO'`, `movimientoCaja: null`, `anulacion: null`, el entrenador (`id`, `nombres`,
   `apellidos`, `activo`), `registradoPor` y `registradoEn`, sin DNI. Registra `PAGO_ENTRENADOR_REGISTRADO` (entidad
   `pago_entrenador`, `entidadId` el id, actor `USUARIO`, IP) con `datosDespues: { entrenadorId, periodo, monto,
   fechaPago, concepto, origen, movimientoCajaId: null }`. No toca la caja: con la caja abierta, cerrada, de otro día o sin
   caja, `cajas` y `movimientos_caja` no cambian. El monto se guarda tal como llega (`'1200.5'` se guarda `1200.50`): el
   sistema no lo calcula, no lo sugiere ni lo redondea (D-02; el redondeo de D-03 es del cobro). _(crítico)_ (HU-39,
   RN-31, RN-35, RN-22)
9. **Validación.** Responden 400 `SOLICITUD_INVALIDA` con el campo, sin escribir ni auditar:
   - `claveIdempotencia` o `entrenadorId` que no son UUID;
   - `periodo` que no es `AAAA-MM` (`'2026-13'`, `'2026-1'`, `'2026-11-01'`, `''`, `202611`);
   - `monto` que no cumple `montoSchema` (`'0'`, `'0.00'`, `'-5'`, `'5.555'`, `5`, `'1e2'`, `' 5'`, `'100000'`, `null`);
   - `concepto` que no cumple `textoVisibleSchema` de 3 a 200 en una línea (de 2 o 201 caracteres, con `\n`, con U+202E,
     con U+2028 en medio, solo espacios o solo U+200B);
   - `origen` distinto de `DESDE_CAJA` o `EXTERNO`;
   - con `EXTERNO`, `fechaPago` ausente o que no es una fecha real (`'2026-02-30'`); con `DESDE_CAJA`, `fechaPago`
     presente (la fecha la pone la caja, DR-5);
   - cualquier campo de más (`academiaId`, `estado`, `cajaId`, `movimientoCajaId`, `metodo`, `registradoPor`).

   El concepto se guarda, se audita y se compara recortado. _(crítico)_ (HU-39; reglas de texto de los criterios 76 y 77
   de 001; D-32)
10. **Periodo y fecha frente a hoy en Lima.** Se deciden en el servicio con «ahora», después de la clave y del entrenador.
    Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` y en `TZ=UTC`:
    - a) **`fechaPago` no es futura (DR-5):** a las `2026-12-01T04:59:59.999Z` (23:59:59.999 del 30/11 en Lima),
      `'2026-12-01'` responde 400 en `fechaPago` y `'2026-11-30'` responde 201; a las `2026-12-01T05:00:00Z`,
      `'2026-12-01'` responde 201.
    - b) **`periodo` hasta M+1 (DR-4):** a las `2026-12-01T04:59:59.999Z` (M es `2026-11`), `'2027-01'` responde 400 en
      `periodo` y `'2026-12'` responde 201; a las `2026-12-01T05:00:00Z`, `'2027-01'` responde 201. Lo mismo en el cambio
      de año: a las `2027-01-01T04:59:59.999Z`, `'2027-02'` responde 400, y a las `2027-01-01T05:00:00Z`, 201.
    - c) `periodo` anterior a `2000-01` y `fechaPago` anterior a `2000-01-01` responden 400 en su campo. Si los dos
      fallan a la vez, el 400 lleva los dos errores, `periodo` primero (DT-24).

    _(crítico)_ (RNF-12; «Fechas y horas de negocio» de `docs/arquitectura.md`)
11. **El entrenador del pago.** Un `entrenadorId` que no existe, que es de otra academia o que es de un usuario de A con
    rol `ADMIN`, `SECRETARIA` o `ALUMNO` (también el propio administrador) responde 409 `ENTRENADOR_NO_VALIDO`, con el
    mismo cuerpo byte a byte en los cinco casos, sin escribir ni auditar. Un entrenador `INACTIVO` se acepta (DR-9).
    _(crítico)_ (HU-39; criterio 7 de 004)
12. **Pago desde caja.** Dada la caja abierta de hoy C de A, con efectivo disponible S/ 500.00, cuando el `ADMIN` envía
    el pago del criterio 8 con `origen: 'DESDE_CAJA'`, sin `fechaPago` y con `monto: '300.00'`, entonces, en una sola
    transacción:
    - inserta en C un movimiento `EGRESO`, `PAGO_ENTRENADOR`, `EFECTIVO`, de `300.00`, con la descripción de DT-7
      (con E1 «Mario» «Castro Vega»: `'Pago a entrenador: Mario Castro Vega (11/2026)'`), `comprobante` nulo, `clave_idempotencia` igual al id del pago
      (DT-6), `registrado_por` el administrador y el siguiente `numero` de C;
    - inserta el pago con `fecha_pago` igual a la fecha de C y `movimiento_caja_id` ese movimiento;
    - registra `CAJA_EGRESO_REGISTRADO` (criterio 17 de 006, con su `datosDespues`) y `PAGO_ENTRENADOR_REGISTRADO` con
      `origen: 'DESDE_CAJA'` y el `movimientoCajaId`.

    Responde 201 con `movimientoCaja: { cajaId, fecha, numero }`. Después, `GET /api/cajas/actual` (para el `ADMIN` y
    para la `SECRETARIA`) muestra el movimiento con `concepto: 'PAGO_ENTRENADOR'`, la descripción y `alumno: null`, y el
    resumen con `egresos.efectivo` 300.00 más alto y `esperado.efectivo` en `'200.00'`; Yape y transferencia no cambian.
    _(crítico)_ (HU-39: «se crea automáticamente un egreso en la caja abierta del día»; RN-35, RN-22, HU-26)
13. **Sin caja, caja de otro día o sin efectivo.** Con `DESDE_CAJA`, después del 400, del 401, de la clave, del
    entrenador y de las fechas:
    - a) si A no tiene caja abierta (ninguna, o la de hoy ya cerrada), 409 `SIN_CAJA_ABIERTA` (mensaje: «Abre la caja
      antes de pagar desde caja»);
    - b) con la caja de A abierta el 30/11 y nunca cerrada, a las `2026-12-01T05:00:00Z`, 409 `CAJA_DE_OTRO_DIA` con
      `detalles: { cajaId, fecha }`; a las `2026-12-01T04:59:59.999Z` se acepta, con `fechaPago` `'2026-11-30'`; lo mismo
      con `TZ=Asia/Tokyo` y en el cambio de año;
    - c) con efectivo disponible S/ 300.00, un pago de `'300.01'` responde 409 `EFECTIVO_INSUFICIENTE` con
      `detalles: { disponible: '300.00' }`, y uno de `'300.00'` se acepta y deja el esperado en `'0.00'`. Los ingresos por
      Yape y transferencia no cuentan como disponible.

    En los tres casos no queda pago, ni movimiento, ni auditoría: la transacción completa se revierte. _(crítico)_ (RN-17,
    RN-35, criterios 19 a 21 de 006, DR-4 de 006)
14. **Doble clic y reintento.** Dado un pago registrado con la clave K, otro envío con la clave K y los mismos datos
    (concepto recortado, `'300'` y `'300.00'` son el mismo monto) responde 200 con `{ pagoEntrenador }` tal como está
    ahora (también si ya está anulado), sin otro pago, otro movimiento ni otra auditoría, aunque la caja ya esté cerrada,
    sea de otro día o el entrenador esté inactivo: la clave se mira antes que el entrenador, las fechas y la caja. Con la
    clave K y otro entrenador, periodo, monto, concepto, origen o `fechaPago`, 409 `CLAVE_YA_USADA` sin escribir. Dos
    envíos simultáneos con la misma clave dejan un pago, un movimiento (si es desde caja) y una auditoría de cada acción;
    uno responde 201 y el otro 200, nunca 500 ni `40P01`. Una clave de B no choca con una de A, y la clave de un egreso
    menor de A usada como clave del pago tampoco choca (DT-6). _(crítico)_ (regla de idempotencia de `CLAUDE.md`)
15. **Concurrencia con la caja.** Pruebas deterministas, con la espera comprobada en `pg_locks` o `pg_stat_activity`:
    - a) **el cierre primero:** la prueba bloquea C (`FOR UPDATE`) sin confirmar; se envía un cierre válido por la API, que
      espera, y después un pago desde caja, que también espera; la prueba libera. El cierre responde 200 y el pago 409
      `SIN_CAJA_ABIERTA`, sin pago, movimiento ni auditoría;
    - b) **el pago primero:** igual, en el orden inverso y con el `ultimoMovimientoVisto` de antes del pago: el pago
      responde 201 y el cierre 409 `CAJA_CAMBIO`;
    - c) **dos salidas a la vez:** con S/ 500.00 disponibles, dos pagos desde caja de `'300.00'` con claves distintas (y
      también un pago y un egreso menor de `'300.00'`): uno responde 201 y el otro 409 `EFECTIVO_INSUFICIENTE`;
    - d) **el entrenador a la vez:** un pago a E1 y la desactivación de E1 (`POST /api/usuarios/{id}/desactivar`)
      terminan los dos, y el pago responde 201 (DR-9);
    - e) en ningún caso hay 500 ni `40P01`; nunca queda un movimiento en una caja `CERRADA`, ni un pago desde caja sin su
      movimiento, ni un movimiento `PAGO_ENTRENADOR` sin su pago; el esperado guardado en el cierre es la suma de los
      movimientos hasta `movimientosHasta`.

    _(crítico)_ (RN-17; criterio 33 de 006; «aforo y caja en transacciones sin carreras» de `CLAUDE.md`)
16. **Interfaces de la caja.** Amplían los criterios 24 y 48 de 006, en `backend/src/modulos/caja/movimientos.ts`:
    - a) `registrarEgresoEnCaja` acepta `concepto` opcional, `'EGRESO_MENOR'` (por omisión) o `'PAGO_ENTRENADOR'`; otro
      valor lanza `RangeError` antes de tocar la base. La clave repetida compara también el concepto: la misma clave con
      otro concepto responde 409 `CLAVE_YA_USADA`. La auditoría `CAJA_EGRESO_REGISTRADO` no cambia de forma.
    - b) `registrarEgresoEnCajaAbierta(tx, egreso, ahora)` (el egreso sin `cajaId`; reexportada en `caja/index.ts`) bloquea
      la caja `ABIERTA` de `tx.academiaId` con `FOR UPDATE`, como `registrarIngresoEnCaja`: si no hay, lanza 409
      `SIN_CAJA_ABIERTA`; si la hay, sigue como `registrarEgresoEnCaja` con esa caja (`CAJA_DE_OTRO_DIA`,
      `EFECTIVO_INSUFICIENTE`). Si un cierre confirma mientras espera, ve que no hay caja abierta (criterio 15 a).
    - c) `registrarIngresoEnCaja` con `concepto: 'PAGO_ENTRENADOR'` lanza `RangeError` sin tocar la base, como con
      `EGRESO_MENOR` (criterio 48 c de 006).
    - d) `POST /api/cajas/{id}/egresos` sigue creando solo `EGRESO_MENOR`: un cuerpo con `concepto` sigue respondiendo 400
      (criterio 18 de 006).

    Pruebas de integración que llaman a cada función dentro de `conAcademia`, con el reloj fijo y la caja de hoy abierta,
    como el criterio 48 d de 006. _(crítico)_ (RN-17, RN-35)
17. **El pago aparece en el cierre.** Con un pago desde caja de `'300.00'` en C: el cierre de C cuenta los 300.00 en
    `egresos.efectivo` y en el esperado (criterios 27 a 29 de 006), el detalle de C (`GET /api/cajas/{id}`, 006b) lo
    muestra, y el PDF del cierre lo lista con su descripción. Anular después el pago (criterio 18) no cambia el resumen de
    C ni un cierre ya hecho. _(crítico)_ (HU-39: «el pago aparece en su cierre»; HU-27)

### D. Anular

18. **Anular un pago (DR-3).** Dado un pago `CANCELADO` de A, cuando el `ADMIN` envía `POST
    /api/pagos-entrenadores/{id}/anulacion` con `{ motivo }` (`textoVisibleSchema` de 3 a 200, en una línea), entonces
    responde 200 con `{ pagoEntrenador }`: `estado: 'ANULADO'` y `anulacion: { anuladoPor, anuladoEn, motivo }`, con
    `anulado_en` igual al mayor entre «ahora» y `registrado_en` (DT-20). Registra `PAGO_ENTRENADOR_ANULADO` (entidad
    `pago_entrenador`) con `motivo`, `datosAntes: { estado: 'CANCELADO' }` y `datosDespues: { estado: 'ANULADO' }`.
    - Si el pago fue desde caja, no se crea ningún movimiento y la caja no cambia, esté abierta o cerrada (DR-5 y DR-11 de
      006): si el dinero vuelve al cajón, se ve como sobrante en el cierre y se explica en su observación.
    - Anular un pago ya `ANULADO` responde 200 con la anulación original, sin escribir ni auditar, aunque llegue otro
      motivo. Dos anulaciones simultáneas dejan una sola auditoría.
    - Un id de B, uno que no existe y uno que no es UUID: 404 `NO_ENCONTRADO`, el mismo cuerpo. Un `motivo` inválido
      responde 400 antes que el 404. Orden: 400 → 401 (actor no vigente) → 404 → 200.
    - El motivo se guarda, se audita y se devuelve recortado. `anuladoPor` es la persona `{ id, nombres, apellidos }`,
      como `registradoPor`.

    _(crítico)_ (RN-22, RNF-06; DR-5 y DR-11 de 006)

### E. Lecturas

19. **Listado del administrador.** `GET /api/pagos-entrenadores?entrenadorId=&desde=AAAA-MM&hasta=AAAA-MM` responde 200
    con `{ desde, hasta, pagos }`: los pagos de A con `periodo` entre `desde` y `hasta`, de todos los entrenadores o del
    indicado, `CANCELADO` y `ANULADO`, ordenados por `periodo` descendente, `fechaPago` descendente, `registradoEn`
    descendente e `id`. Sin `desde` ni `hasta`, de M−11 a M+1 (DT-14); con uno solo, el otro se completa (DT-22).
    Responden 400 `SOLICITUD_INVALIDA` con el campo: `desde` posterior a `hasta`; un rango de más de 36 meses; un mes que
    no es `AAAA-MM`; un `desde` o un `hasta` anterior a `2000-01` (también `0000-01`), nunca 500 (ataque ronda 1, R1-1);
    un `entrenadorId` que no es UUID; un parámetro repetido o que no es del contrato. Un `entrenadorId` que no es de A
    devuelve la lista vacía. Cada pago sigue
    `pagoEntrenadorSchema` (criterio 8). _(prueba obligatoria)_ (HU-39; R14 de la sección 10 como referencia)
20. **Mis pagos.** `GET /api/mis-pagos` responde 200 con `{ pagos }`: todos los pagos del entrenador de la sesión, cada
    uno con exactamente `id`, `periodo`, `monto`, `fechaPago`, `concepto` y `estado` (`CANCELADO` o `ANULADO`; DR-11),
    ordenados como el criterio 19. Sin pagos, `pagos: []`. No lleva el origen, la caja, la descripción del egreso, quién
    registró ni el motivo de la anulación: prueba con textos únicos sembrados en esos datos, que no aparecen en el cuerpo.
    _(crítico)_ (HU-39, RN-31, sección 2.1, RNF-05)
21. **Las lecturas no escriben.** Después de llamar 20 veces a `GET /api/pagos-entrenadores` y a `GET /api/mis-pagos`,
    ninguna fila de `pagos_entrenadores`, `movimientos_caja`, `cajas`, `usuarios` ni `auditoria` cambia (comparación del
    contenido, como dueño). Cada lectura corre en una transacción de la academia, sin `FOR UPDATE`, `FOR SHARE` ni
    bloqueos consultivos. `POST`, `PUT`, `PATCH` y `DELETE` sobre `/api/mis-pagos` responden 404. _(crítico)_ (sección 2.1;
    como el criterio 8 de 012)

### F. Contratos, web, semilla y documentación

22. **Contratos.** `packages/contratos/src/pagos-entrenadores.ts` (nuevo, reexportado en `index.ts`), todos estrictos:
    `ORIGENES_PAGO_ENTRENADOR`, `ESTADOS_PAGO_ENTRENADOR`, `LIMITES_PAGO_ENTRENADOR`, `registrarPagoEntrenadorSchema`
    (unión discriminada por `origen`), `anularPagoEntrenadorSchema`, `filtroPagosEntrenadoresSchema`,
    `pagoEntrenadorSchema`, `respuestaPagoEntrenadorSchema`, `respuestaListaPagosEntrenadoresSchema`, `miPagoSchema` y
    `respuestaMisPagosSchema` («Contrato»). En `caja.ts`, `CONCEPTOS_MOVIMIENTO` suma `PAGO_ENTRENADOR` y se agrega
    `CONCEPTOS_EGRESO` (`EGRESO_MENOR`, `PAGO_ENTRENADOR`). Pruebas de contrato con los casos del criterio 9.
    _(prueba obligatoria)_
23. **Web del administrador.** `/panel/pagos-entrenadores` («Pagos a entrenadores» en el inicio, con
    `puede(rol, 'REGISTRAR_PAGOS_ENTRENADORES')`; a los demás roles, el «sin permiso» de 002):
    - a) la lista con filtros (entrenador, desde, hasta): entrenador, periodo («noviembre 2026»), fecha, monto
      (`formatearSoles`), concepto, origen («Desde caja · caja del 07/12, N.º 5» o «Externo») y estado («Cancelado», o
      «Anulado» con su motivo);
    - b) «Registrar pago»: entrenador (de `GET /api/usuarios`, los activos primero y los inactivos con «(inactivo)»),
      periodo (por omisión, el mes actual), monto, concepto (con sugerencias que no obligan, DR-7) y origen. Con «Desde
      caja», muestra el estado de la caja de `GET /api/cajas/actual` («Caja del 07/12 abierta · efectivo disponible
      S/ 500.00», o «No hay caja abierta»), como información: decide la API. Con «Externo», la fecha (por omisión hoy, sin
      fechas futuras). Si el entrenador ya tiene un pago `CANCELADO` del mismo periodo, un aviso que no bloquea (DR-6).
      Antes de enviar, un resumen para confirmar. La clave se genera al abrir el formulario y un reintento la reutiliza;
    - c) los errores: `ENTRENADOR_NO_VALIDO`, `SIN_CAJA_ABIERTA`, `CAJA_DE_OTRO_DIA`, `EFECTIVO_INSUFICIENTE` (con el
      disponible), `CLAVE_YA_USADA` y los 400 en su campo;
    - d) «Anular», con motivo y confirmación, solo en los `CANCELADO`.

    Los montos se calculan sin coma flotante (criterio 39 de 006). _(prueba obligatoria, de componentes)_
24. **Web del entrenador.** `/panel/mis-pagos` («Mis pagos» en el inicio, para el alcance `PROPIO` de
    `VER_PAGOS_RECIBIDOS`) lista sus pagos en solo lectura: periodo, fecha, concepto, monto y estado («Cancelado», o
    «Anulado» con el monto tachado). Sin formularios ni botones de acción. A los demás roles, el «sin permiso» de 002.
    _(prueba obligatoria, de componentes)_
25. **La caja nombra el concepto.** En `/panel/caja` y en el detalle del historial, un movimiento `PAGO_ENTRENADOR` se lee
    con su descripción (sin repetir «Pago a entrenador»), en rojo como egreso; el PDF del cierre lo nombra igual
    (`NOMBRE_DE_CONCEPTO` suma `PAGO_ENTRENADOR: 'Pago a entrenador'`). _(prueba obligatoria, de componentes y unitaria del
    PDF)_
26. **Semilla y E2E.** La semilla de `delfines` agrega, sin duplicar al volver a correr, dos pagos externos a Mario
    Castro Vega (periodos `2026-10` y `2026-11`, `CANCELADO`) y uno `ANULADO` (`2026-11`, motivo «Monto equivocado»);
    ninguno desde caja (DT-18). Una E2E: el administrador abre la caja, registra un pago desde caja, lo ve en
    `/panel/caja` con su descripción, y el entrenador entra y lo ve en «Mis pagos» como «Cancelado». _(prueba obligatoria)_
27. **Lo existente no cambia.** Sin pagos a entrenadores, las respuestas de la caja, los cobros y la verificación son las
    de hoy, y sus pruebas siguen pasando sin más cambios que A1 y A2. _(prueba obligatoria)_
28. **Documentación.** `docs/arquitectura.md` suma «Pagos a entrenadores (019)»: la tabla, la interfaz
    `registrarEgresoEnCajaAbierta`, el concepto nuevo, el orden de bloqueos y las reglas para las historias siguientes.
    El README suma las rutas nuevas si lista las rutas. _(revisor)_

## Casos límite

- **Caja abierta de ayer a las 00:05:** el pago desde caja responde `CAJA_DE_OTRO_DIA`; primero se cierra la caja de ayer
  y se abre la de hoy (criterio 13 b). El pago externo sí se registra.
- **Pago desde caja a las 19:30 de Lima:** en UTC ya es el día siguiente; la caja sigue siendo de hoy y `fechaPago` es
  la de Lima (criterios 12 y 13 b).
- **Caja cerrada por error a mediodía:** `SIN_CAJA_ABIERTA` hasta que el administrador la reabra (DR-1 de 006).
- **Pago igual a todo el efectivo:** se acepta y el esperado queda en `'0.00'`; un céntimo más, 409 (criterio 13 c).
- **Caja con mucho Yape y poco efectivo:** el pago desde caja solo puede usar el efectivo.
- **Adelanto del mes siguiente:** periodo M+1 se acepta; M+2 no (DR-4).
- **Dos pagos al mismo entrenador por el mismo periodo** (quincenas, adelanto y saldo, clases particulares): se aceptan;
  la web avisa sin bloquear (DR-6).
- **Entrenador desactivado:** se le puede pagar (liquidación); no lo ve mientras su cuenta esté inactiva y, si se
  reactiva, lo ve (DR-9).
- **Pago desde caja anulado:** el egreso sigue en la caja; si el dinero vuelve, el cierre muestra un sobrante que se
  explica en la observación (criterio 18, DR-3).
- **Doble clic en «Registrar» con la caja cerrada entre los dos clics:** el segundo responde 200 con el pago ya
  registrado (criterio 14).
- **Nombre muy largo del entrenador:** la descripción del egreso se corta a 200 caracteres sin partir un carácter
  (DT-7).
- **El entrenador cambia de nombre después:** la descripción del egreso guarda el nombre del momento del pago; las
  pantallas de pagos muestran el nombre de hoy.

## Reglas de negocio aplicables

- **RN-31, supuesto 7 y Q10:** el pago es en efectivo y fuera del sistema; el administrador registra fecha, periodo,
  monto y concepto; el entrenador lo ve como cancelado; el sistema no calcula sueldos (D-02).
- **RN-35 y Q18:** el administrador decide el origen: desde caja (egreso en la caja abierta del día) o externo (no afecta
  la caja).
- **HU-39:** desde caja requiere la caja abierta y el pago aparece en su cierre.
- **RN-17, HU-26, HU-27 y sección 4.3:** una caja cerrada no admite movimientos; los egresos salen del efectivo; el
  esperado y el cierre (spec 006).
- **RN-22, RNF-06:** el registro y la anulación quedan en auditoría (quién, cuándo y qué), y el egreso, en la de la caja.
- **Sección 2.1, D-23, D-29, RNF-05:** solo el administrador registra; solo el entrenador ve lo suyo; el Superadmin no ve
  pagos ni caja.

## Contrato

Todas las rutas son de academia, piden sesión y responden con `Cache-Control: no-store`. Los cuerpos y las consultas
usan esquemas estrictos.

| Método y ruta | Permiso | Entrada | Éxito | Errores |
| --- | --- | --- | --- | --- |
| `GET /api/pagos-entrenadores` | `REGISTRAR_PAGOS_ENTRENADORES` | `filtroPagosEntrenadoresSchema` | 200 `{ desde, hasta, pagos }` | 400, 401, 403 |
| `POST /api/pagos-entrenadores` | `REGISTRAR_PAGOS_ENTRENADORES` | `registrarPagoEntrenadorSchema` | 201 `{ pagoEntrenador }`; 200 si repite la clave | 400, 401, 403, 409 `CLAVE_YA_USADA`, `ENTRENADOR_NO_VALIDO`, `SIN_CAJA_ABIERTA`, `CAJA_DE_OTRO_DIA`, `EFECTIVO_INSUFICIENTE` |
| `POST /api/pagos-entrenadores/{id}/anulacion` | `REGISTRAR_PAGOS_ENTRENADORES` | `anularPagoEntrenadorSchema` | 200 `{ pagoEntrenador }` | 400, 401, 403, 404 |
| `GET /api/mis-pagos` | `VER_PAGOS_RECIBIDOS` (`PROPIO`) | — | 200 `{ pagos }` | 401, 403 |

**Orden del registro:** 400 del esquema → 401 (actor vigente) → clave (200 o 409 `CLAVE_YA_USADA`) →
`ENTRENADOR_NO_VALIDO` → 400 de `fechaPago` o `periodo` frente a hoy → solo desde caja: `SIN_CAJA_ABIERTA` →
`CAJA_DE_OTRO_DIA` → `EFECTIVO_INSUFICIENTE` → 201.

**Esquemas** (`packages/contratos/src/pagos-entrenadores.ts`):

- `registrarPagoEntrenadorSchema`: `{ claveIdempotencia: uuid, entrenadorId: uuid, periodo: mesSchema, monto:
  montoSchema, concepto: textoVisibleSchema(3 a 200) }` más `{ origen: 'DESDE_CAJA' }` o `{ origen: 'EXTERNO', fechaPago:
  fechaSchema }`.
- `anularPagoEntrenadorSchema`: `{ motivo: textoVisibleSchema(3 a 200) }`.
- `filtroPagosEntrenadoresSchema`: `entrenadorId?`, `desde?` y `hasta?` (`AAAA-MM`), uno por parámetro.
- `pagoEntrenadorSchema`: `{ id, entrenador: { id, nombres, apellidos, activo }, periodo, monto, fechaPago, concepto,
  origen, estado, movimientoCaja: { cajaId, fecha, numero } | null, registradoPor: { id, nombres, apellidos },
  registradoEn, anulacion: { anuladoPor: { id, nombres, apellidos }, anuladoEn, motivo } | null }`.
- `miPagoSchema`: `{ id, periodo, monto, fechaPago, concepto, estado }`.

**Interfaz del backend** (`backend/src/modulos/caja/movimientos.ts`, criterio 16):

```ts
type ConceptoEgreso = 'EGRESO_MENOR' | 'PAGO_ENTRENADOR';
interface EgresoEnCaja { cajaId; claveIdempotencia; descripcion; monto: Decimal; comprobante: string | null;
                         usuarioId; ip; concepto?: ConceptoEgreso }   // concepto por omisión EGRESO_MENOR
function registrarEgresoEnCaja(tx, egreso: EgresoEnCaja, ahora): Promise<MovimientoRegistrado>;
function registrarEgresoEnCajaAbierta(tx, egreso: Omit<EgresoEnCaja, 'cajaId'>, ahora): Promise<MovimientoRegistrado>;
```

**Errores:** ninguno nuevo. Se reutilizan `SOLICITUD_INVALIDA`, `NO_ENCONTRADO`, `CLAVE_YA_USADA`,
`ENTRENADOR_NO_VALIDO` (con su mensaje para el pago, DT-23), `SIN_CAJA_ABIERTA` (con su mensaje para el pago), `CAJA_DE_OTRO_DIA`, `EFECTIVO_INSUFICIENTE` y
los de sesión, academia y permisos.

**Auditoría:** `PAGO_ENTRENADOR_REGISTRADO` y `PAGO_ENTRENADOR_ANULADO` (entidad `pago_entrenador`); el egreso, con
`CAJA_EGRESO_REGISTRADO` de la 006. Las lecturas y los 200 de una clave repetida o de un pago ya anulado no auditan.

**Eventos, correos y tareas:** ninguno. No hay efectos secundarios después de confirmar (sin correo ni PDF; D-19, DR-8).

## Cambios al modelo de datos

- **Migración `<marca>_concepto_pago_entrenador`:** solo `ALTER TYPE concepto_movimiento_caja ADD VALUE
  'PAGO_ENTRENADOR'` (DT-3).
- **Migración `<marca>_pagos_entrenadores`:** tipos `origen_pago_entrenador` y `estado_pago_entrenador`; tabla
  `pagos_entrenadores` (criterio 2); triggers `pagos_entrenadores_coherente` y
  `movimientos_caja_pago_entrenador_con_pago` (criterio 3); las tres restricciones del criterio 1, reemplazadas con su
  mismo nombre; RLS y privilegios. Sin migración de datos.
- **9.1:** `PAGO_ENTRENADOR` se ajusta: lleva `academia_id`, la clave, `registrado_en` y la anulación; no lleva `metodo`
  (siempre efectivo por RN-31, DT-1); `origen` usa `DESDE_CAJA` en lugar de `CAJA`.

## Fuera de alcance

- **Recibo en PDF del pago** (HU-39, «opcionalmente»): queda para después (DR-8).
- **Reporte R14 exportable:** Fase 3. El listado del criterio 19 es la consulta en pantalla.
- **Calcular sueldos, horas o montos sugeridos** (D-02) y la asistencia de los entrenadores (HU-16, Fase 3).
- **Pagar por Yape o transferencia:** RN-31 dice efectivo.
- **Editar un pago** o devolver su egreso a la caja con un movimiento de reversa (DR-3; DR-5 y DR-11 de 006).
- **Avisar al entrenador por correo** (D-08, D-19).
- **Pagos a quien no tiene una cuenta de entrenador** (por ejemplo, un administrador que también enseña).

## Impacto en especificaciones anteriores

- **006:** el criterio 4 b admite el egreso `PAGO_ENTRENADOR` y cierra el ingreso a él (criterio 1 de esta spec);
  `registrarEgresoEnCaja` suma `concepto` y se agrega `registrarEgresoEnCajaAbierta` (criterio 16); `ConceptoIngreso`
  excluye también `PAGO_ENTRENADOR` (48 c de 006). La ruta de egresos, el esperado, el cierre y el historial no cambian;
  la web y el PDF nombran el concepto nuevo (criterio 25).
- **007:** `pagos_concepto_de_ingreso` pasa a una lista cerrada de tres conceptos (criterio 1); la 007 no cambia de
  comportamiento.
- **002 y 012:** la matriz no cambia. El inicio del panel suma «Pagos a entrenadores» y «Mis pagos».
- **A1 (cambio a pruebas protegidas).** Las listas exactas suman la tabla `pagos_entrenadores`, sus dos tipos y sus
  privilegios, sin quitar nada y con la nota en la cabecera (como A1 de 016, 017 y 018):
  `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`,
  `scripts/test/integracion/migraciones.test.mjs`, `backend/test/utilidades/sembradores.ts` (un sembrador de un pago
  externo a un entrenador nuevo) y los `vaciar…` que truncan `usuarios` o `movimientos_caja`, por las llaves nuevas.
- **A2 (cambio a pruebas protegidas).** Las listas exactas de valores de `concepto_movimiento_caja` de
  `backend/test/integracion/caja/tablas.test.ts` (006) y `backend/test/integracion/pagos/tablas.test.ts` (007) suman
  `PAGO_ENTRENADOR`. El test-writer revisa antes si otra prueba protegida fija la lista de `CONCEPTOS_MOVIMIENTO`, la
  definición de las tres restricciones del criterio 1, la firma de `registrarEgresoEnCaja`, `PREFIJOS_SIN_HEAD`, la lista
  de acciones de auditoría o las opciones del inicio del panel: si alguna lo hace, para y avisa (sería otro cambio A).
- **A3 (cambio a pruebas protegidas, 07/12/2026).** En la integración continua el dueño de la base es superusuario y
  PostgreSQL no le aplica la RLS, ni forzada; por eso dos pruebas de RLS de
  `backend/test/integracion/pagos-entrenadores/modelo-tabla.test.ts` fallaban solo en su variante «como propietario». Esa
  variante se salta cuando `esSuperusuario()` es verdadero; la de «app» corre en todos los entornos y ninguna aserción
  cambió (commit `1265254`, aprobado por Bryan el 07/12/2026).

## Riesgos aceptados

- **Anular no devuelve el dinero a la caja** (DR-3): un pago desde caja anulado deja su egreso; si el efectivo vuelve, el
  cierre muestra un sobrante que se explica en la observación, como cualquier error de caja (DR-5 de 006).
- **La secretaria ve el nombre y el monto** del pago desde caja en la caja del día y en su PDF (DR-2): es dinero que sale
  de su cajón.
- **La fila del entrenador se bloquea un instante** al registrar (DT-8): una escritura suya en ese momento espera; no hay
  ciclos porque sus transacciones no toman la caja ni la fila del administrador.
- **Listados sin paginación** (DT-14 y DT-15): el volumen es de unas decenas de pagos por entrenador y por año.
- **El nombre del egreso queda fijo:** si el entrenador cambia de nombre, la caja muestra el de entonces.
- **Pago desde caja durante la medianoche de Lima** (R1-2 de la ronda 1, baja, deuda en el backlog): «ahora» se lee
  antes de bloquear la caja, así que un pago que espera ese bloqueo justo al cambiar el día puede entrar a la caja de
  ayer, que seguía abierta (201 con `fechaPago` de ayer), en vez de responder `CAJA_DE_OTRO_DIA`. El egreso, el pago y
  `registrado_en` quedan coherentes y dentro del efectivo, así que la caja no se descuadra. Es el mismo patrón que la
  ruta de egresos de la 006.

## Decisiones

Técnicas, propuestas para el orquestador; el detalle y la alternativa descartada están en `plan.md`: DT-1 a DT-28. El
Superadmin no tiene rutas de pagos ni de caja: lo decide D-29, no es una pregunta.

## Preguntas abiertas para Bryan

Cada una lleva la propuesta, que los criterios ya usan como valor provisional.

- **DR-1. ¿Quién registra y quién ve el listado de pagos?** La matriz 2.1 dice que solo el administrador registra.
  **Propuesta:** el listado también es solo del administrador; la secretaria no lo ve, solo ve el egreso en la caja
  (DR-2). **Alternativa:** que la secretaria registre los pagos desde caja (cambia la matriz).
- **DR-2. ¿Qué ve la secretaria del pago desde caja en la caja y en el cierre?** **Propuesta:** el monto y «Pago a
  entrenador: nombre y apellidos (11/2026)», sin el concepto. Necesita saber a quién salió el dinero para cuadrar el
  cajón. **Alternativa:** solo «Pago a entrenador (11/2026)», sin el nombre.
- **DR-3. ¿Se puede anular o corregir un pago?** **Propuesta:** no se edita. El administrador lo anula con un motivo, que
  queda en auditoría, y registra otro si hace falta. El entrenador lo ve como «Anulado». Si fue desde caja, el egreso no
  se revierte (los movimientos no se anulan y no hay ingresos manuales, DR-5 y DR-11 de 006): si el dinero vuelve, el
  cierre lo muestra como sobrante y se explica. **Alternativas:** que no se pueda anular (un error queda visible para el
  entrenador); o una reversa en la caja (contradice DR-5 y DR-11 de 006).
- **DR-4. ¿Qué es el «periodo»?** **Propuesta:** el mes y el año (`noviembre 2026`), desde enero de 2000 hasta el mes
  siguiente al actual (para un adelanto). Las academias trabajan por mes calendario (supuesto 4 de 11.1).
  **Alternativa:** un rango de fechas (desde y hasta), por ejemplo para quincenas; con la propuesta, la quincena va en
  el concepto.
- **DR-5. ¿Qué fecha lleva el pago?** **Propuesta:** desde caja, la fecha de la caja (hoy); no se elige. Externo, la que
  indica el administrador: hoy o una pasada, nunca futura, porque se registra un pago ya hecho (RN-31).
  **Alternativa:** permitir fechas futuras para pagos programados.
- **DR-6. ¿Puede haber dos pagos al mismo entrenador por el mismo periodo?** **Propuesta:** sí (quincenas, adelanto y
  saldo, clases particulares); la web avisa que ya hay uno, sin impedirlo. **Alternativa:** uno por entrenador y periodo.
- **DR-7. ¿El concepto es texto libre o una lista?** **Propuesta:** texto libre de 3 a 200 caracteres en una línea (como
  la descripción de un egreso), con sugerencias en la web («Sueldo», «Adelanto», «Clases particulares») que no obligan.
  **Alternativa:** una lista cerrada que configura el administrador.
- **DR-8. ¿El recibo en PDF entra ahora?** HU-39 lo pone como opcional. **Propuesta:** no; queda en el backlog, junto
  con el R14 exportable (Fase 3), y la historia queda más chica. **Alternativa:** un PDF por pago, descargable por el
  administrador y por el entrenador.
- **DR-9. ¿Se puede pagar a un entrenador desactivado?** **Propuesta:** sí, por ejemplo su liquidación al salir; la web
  lo marca «(inactivo)». No lo ve hasta que su cuenta se reactive. **Alternativa:** solo a entrenadores activos.
- **DR-10. ¿Hay montos mínimo o máximo?** **Propuesta:** mayor que 0 y hasta S/ 99 999.99, con céntimos, sin redondear;
  desde caja, además, como mucho el efectivo disponible. Sin otro tope (D-02: el sistema no calcula sueldos).
  **Alternativa:** un tope configurable que solo se supere con confirmación.
- **DR-11. ¿Qué ve el entrenador de cada pago?** **Propuesta:** periodo, fecha, concepto, monto y estado («Cancelado» o
  «Anulado»). No ve si salió de la caja o del bolsillo del administrador, quién lo registró ni el motivo de una
  anulación, que son datos internos. **Alternativa:** mostrarle también el motivo de la anulación.
- **A1, A2 y A3:** ver «Impacto en especificaciones anteriores».

## Reglas para las historias siguientes

- **Egresos de la caja:** un egreso nuevo con su propio concepto sigue el camino de la 019: el valor del enumerado en una
  migración sola, la restricción `movimientos_caja_egreso_coherente` ampliada, `CONCEPTOS_EGRESO` en el contrato y
  `registrarEgresoEnCaja` (o `registrarEgresoEnCajaAbierta`) con ese concepto, nunca un `INSERT` propio.
- **Orden de bloqueos:** `usuarios` (actor y, si se toca, el entrenador, en una sola sentencia) → … →
  `pagos_entrenadores` → … → la caja. Ninguna transacción bloquea la caja y después un pago a un entrenador.
- **Fase 3 (R14):** lee `pagos_entrenadores` con `estado = 'CANCELADO'` por entrenador y periodo; los anulados aparte.
