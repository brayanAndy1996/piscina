# 030 · Caja por turnos

- **Historias y requerimientos:** HU-25, HU-26 y HU-27 (cambiadas por **D-39**), RN-17, RN-22, RNF-06,
  RNF-12; sección 2.1 ("Abrir y cerrar caja": administrador y secretaria; "Ver reportes financieros": administrador todo,
  secretaria "parcial, su caja"); sección 4.3 (esperado = inicial + ingresos en efectivo − egresos); sección 8.8 (estados
  de la caja); sección 11.4 (excepciones del administrador con motivo y auditoría); reporte R3 (cierres de caja por fechas
  y por secretaria; solo la consulta, la exportación es de la Fase 3); D-03, **D-04 (adaptada por D-39: "la caja abierta
  de quien verifica")**, D-23, D-25, D-29, D-31.
- **Specs que cambia:** 006 (DR-1, DR-9, DR-13 y los criterios de apertura, cierre, reapertura y alcance), 007 (ticket,
  DT-13; verificación con la caja propia), 019 (la caja del pago desde caja), y las reglas «Ningún cobro sin la caja
  abierta» y «Orden de bloqueos con la caja» de `docs/arquitectura.md`. Detalle en "Impacto en especificaciones
  anteriores".
- **Ruta crítica:** sí. Es el punto "Caja" de `CLAUDE.md` (apertura, ingresos y egresos, cierre, ningún cobro sin caja
  abierta, un Yape entra a la caja abierta al verificarlo), más aislamiento entre academias, permisos y auditoría. La
  web y la documentación no son críticas.
- **Estado:** aprobada por Bryan (18/12/2026), preguntas P1 a P4 resueltas (D-39). **030a unida a `main` (PR #64, 19/12/2026); 030b implementada (19/12/2026), PR pendiente de unir.**

## Objetivo

Hoy la caja es una por academia y una por día. En la academia trabajan varios turnos (por ejemplo, de 8 a 13 h y de 13 a
20 h, o tres), cada trabajador con su propio usuario, y los turnos pueden superponerse. Esta historia hace que **cada
persona abra, use y cierre su propia caja**: todo lo que cobra, verifica, paga o registra entra a su caja, y al cerrar
cuadra solo lo suyo. Se elimina la reapertura (una caja cerrada no vuelve a abrirse) y, en su lugar, el administrador
corrige un error ya cerrado con un **movimiento de ajuste** en su caja abierta, con motivo y auditoría. El administrador
ve todas las cajas y el resumen del día; la secretaria, solo las suyas.

## Decisión del responsable (D-39; 18/12/2026)

1. Cada usuario con `ABRIR_CERRAR_CAJA` (administrador o secretaria) abre **su propia caja**, con su monto inicial.
2. **Varias cajas pueden estar abiertas a la vez** (los turnos se superponen), pero **solo una abierta por usuario**. Un
   usuario puede abrir varias cajas el mismo día, una después de otra.
3. Cada cobro (inscripción, mensualidad, clase particular), egreso, pago a entrenador desde caja y Yape o transferencia
   verificado entra a la **caja abierta de quien hace la operación**. Sin caja abierta propia no se cobra ni se verifica
   (RN-17 y D-04: "la caja abierta de quien verifica").
4. El administrador ve todas las cajas y un resumen consolidado del día; la secretaria ve las suyas.
5. **Se elimina la reapertura.** Un error descubierto después del cierre se corrige con un movimiento de ajuste en una
   caja abierta, con observación y auditoría.
6. El cierre sigue igual, por caja: esperado por método, efectivo declarado, diferencia, observación y PDF.

## Entregas

Dos entregas desde esta carpeta, cada una con su PR (D-31):

| Entrega | Qué trae | Críticos (pruebas protegidas y ataque) | Prueba obligatoria | Revisor |
| --- | --- | --- | --- | --- |
| **030a** · caja de cada persona | modelo, apertura, la caja de quien opera, cierre sin reapertura, ajuste, alcance de la secretaria, ticket | 1 a 30 | 31 a 33 | 38 |
| **030b** · resumen del día | `GET /api/cajas/resumen-del-dia`, "Cajas del día" y el filtro por persona del historial | 34 y 35 | 36 y 37 | 38 |

La 030b solo lee: no tiene migración y empieza con la 030a unida a `main`.

## Clasificación de ruta crítica

- **Modelo (1 a 6):** la base exige una caja abierta por persona, que cada movimiento entre a la caja de quien lo
  registra, que ninguna caja cerrada se reabra y la forma del ajuste, aunque la escritura no pase por la API (D-23, RN-17).
- **Permisos, actor y aislamiento (7 a 9):** el ajuste es solo del administrador; la reapertura deja de existir; nada
  cruza academias.
- **Apertura (10 a 13):** una abierta por persona, sin 500 en las carreras, idempotente.
- **La caja de quien opera (14 a 22):** es el corazón del cambio: un cobro, una verificación, un egreso o un pago a
  entrenador nunca cae en la caja de otra persona ni se hace sin caja propia; dos cobros de cajas distintas no chocan
  en el número de ticket ni se interbloquean.
- **Cierre (23 y 24):** quién cierra qué caja y que una caja cerrada no vuelve a recibir nada.
- **Ajuste (25 a 29):** es dinero que entra o sale de la caja; idempotente, auditado y sin dejar el efectivo negativo.
- **Alcance de lectura (30, 34 y 35):** datos financieros: la secretaria solo ve sus cajas (sección 2.1).

No son críticos, pero llevan _(prueba obligatoria)_: 31 a 33 (web de la 030a y su E2E) y 36 y 37 (cálculo del resumen y
web de la 030b). El 38 (semilla y documentación) lo verifica el revisor.

## Criterios de aceptación

Vocabulario: A y B son dos academias activas; S1 y S2, dos secretarias de A; AD, un administrador de A; "la caja de X"
es la caja con `abierta_por = X`; "hoy" es `hoyEnLima(RELOJ.ahora())`. Los criterios de la spec 006 que no se citan aquí
siguen valiendo, aplicados a cada caja. Los montos viajan como texto con dos decimales y se calculan con `Decimal`.

### A. Modelo y base de datos [030a]

1. **Migraciones.** Dos migraciones nuevas, sin editar las aplicadas:
   - `<marca>_concepto_ajuste`: `ALTER TYPE concepto_movimiento_caja ADD VALUE 'AJUSTE'`, sola en su migración (como DT-3
     de 019).
   - `<marca>_caja_por_turnos`:
     - quita `cajas_una_abierta_por_academia` y `cajas_academia_id_fecha_key`;
     - crea el índice único parcial `cajas_una_abierta_por_usuario` sobre `(academia_id, abierta_por)` con
       `WHERE estado = 'ABIERTA'`, y el índice no único `cajas_academia_id_fecha_idx` sobre `(academia_id, fecha)`;
     - agrega `movimientos_caja.caja_corregida_id uuid NULL`, con la llave compuesta `(academia_id, caja_corregida_id)`
       hacia `cajas (academia_id, id)` (`RESTRICT`);
     - cambia los `CHECK` del criterio 5, el trigger del criterio 3 y agrega el del criterio 4;
     - quita al rol `aquagestion_app` el `UPDATE` de `reabierto_por`, `reabierto_en` y `motivo_reapertura` de
       `cierres_caja` (las columnas se quedan, con su historia).

   Los datos existentes no cambian: cada caja pasa a ser de quien la abrió, y la caja que esté abierta sigue abierta como
   caja de esa persona. `PRIVILEGIOS_APP`, `scripts/lib/rol-app.mjs` y las pruebas de catálogo de 001 se actualizan; la
   API sigue atendiendo (criterio 102 de 001). _(crítico)_ (D-39, D-17, D-23)
2. **Índices.** Con `INSERT` o `UPDATE` directos, como app y como dueño:
   - dos cajas `ABIERTA` de A con distinto `abierta_por` se aceptan; una segunda `ABIERTA` del mismo usuario falla con
     `23505` y la restricción `cajas_una_abierta_por_usuario`;
   - dos cajas de A con la misma `fecha` se aceptan (del mismo usuario o de otro);
   - en B, los mismos valores se aceptan.

   _(crítico)_ (D-39 puntos 1 y 2)
3. **Cada movimiento entra a la caja de quien lo registra, también en la base.** La función
   `movimientos_caja_solo_caja_abierta()` (mismo nombre, `CREATE OR REPLACE`, `SECURITY INVOKER`, solo `search_path`) lee
   la caja con `FOR SHARE` y, si la ve:
   - a) si no está `ABIERTA`, rechaza con `23514` y `movimientos_caja_solo_caja_abierta` (como hoy, criterio 6 de 006);
   - b) si está abierta y `NEW.registrado_por` es distinto de su `abierta_por`, rechaza con `23514` y la restricción
     `movimientos_caja_de_quien_abrio`;
   - c) si `NEW.concepto = 'AJUSTE'`, la caja `caja_corregida_id` tiene que verse y estar `CERRADA`; si no, `23514` y
     `movimientos_caja_ajuste_de_caja_cerrada`.

   Si no ve la caja, deja pasar la fila y deciden la llave (`23503`) o la RLS (`42501`), como PP1 de 006. Pruebas como
   app y como dueño, y la prueba de espera b) del criterio 6 de 006 sigue valiendo. _(crítico)_ (D-39 punto 3)
4. **Una caja cerrada no se reabre nunca, también en la base.** Un trigger `BEFORE UPDATE` en `cajas`,
   `cajas_cerrada_no_se_reabre`, rechaza con `23514` (esa restricción) todo `UPDATE` que deje en otro estado una fila
   que estaba `CERRADA`, como app y como dueño. Como app, un `UPDATE` de `reabierto_por`, `reabierto_en` o
   `motivo_reapertura` en `cierres_caja` falla con `42501`. Los cierres que ya tenían reapertura se siguen leyendo igual
   (detalle y PDF de 006b). _(crítico)_ (D-39 punto 5)
5. **Forma del ajuste en los `CHECK`.** `movimientos_caja_ingreso_coherente` y `movimientos_caja_egreso_coherente` se
   reemplazan con el mismo nombre:
   - un `INGRESO` es de cobro (`INSCRIPCION`, `MENSUALIDAD` o `CLASE_PARTICULAR`, con alumno y pago, sin descripción,
     comprobante, clave ni `caja_corregida_id`, como hoy) **o** un `AJUSTE` en `EFECTIVO`, con `descripcion` y
     `clave_idempotencia`, sin alumno, pago ni comprobante;
   - un `EGRESO` es `EGRESO_MENOR` o `PAGO_ENTRENADOR` (como hoy, sin `caja_corregida_id`) **o** un `AJUSTE` en `EFECTIVO`,
     con `descripcion` y `clave_idempotencia`, sin alumno, pago ni comprobante;
   - el nuevo `movimientos_caja_ajuste_coherente`: `concepto = 'AJUSTE'` si y solo si `caja_corregida_id` no es nulo, y
     `caja_corregida_id <> caja_id`.

   Cada combinación que no cumple falla con `23514`; una `caja_corregida_id` de B falla con `23503`. `pagos` nunca tiene
   concepto `AJUSTE` (su `CHECK` cerrado no cambia). _(crítico)_ (D-39 punto 5, RN-22)
6. **Sin cambios en RLS ni en el resto.** Las políticas, `UNIQUE (academia_id, id)`, la clave por academia, un movimiento
   por pago y un cierre vigente por caja no cambian; las pruebas de 006 de RLS, llaves y `CHECK` del cierre siguen
   pasando. _(crítico)_ (D-23)

### B. Permisos, actor vigente y aislamiento [030a]

7. **Permisos.**
   - La matriz cambia `REABRIR_CAJA` por `AJUSTAR_CAJA: { ADMIN: 'TODO' }` (mismo número de filas).
   - `POST /api/cajas/{id}/ajustes` (`AJUSTAR_CAJA`) responde al `ADMIN`, y 403 `SIN_PERMISO` a `SECRETARIA`,
     `ENTRENADOR` y `ALUMNO`, aunque el id o el cuerpo sean inválidos, sin escribir ni auditar.
   - `POST /api/cajas/{id}/reapertura` deja de existir: responde 404 `NO_ENCONTRADO` a cualquier rol con sesión, igual
     que `PATCH` en esa dirección, sin escribir ni auditar.
   - Las demás rutas de la caja conservan su permiso (criterio 7 de 006). El Superadmin no tiene rutas de caja (D-29).

   _(crítico)_ (sección 2.1, D-39 punto 5)
8. **Quien pide sigue vigente.** El ajuste llama a `bloquearActorVigente` como primera sentencia; la prueba de carrera
   del criterio 9 de 006 suma un ajuste (401 `NO_AUTENTICADO` sin escribir ni auditar) y deja de usar la reapertura.
   _(crítico)_ (DT-5 de 002)
9. **Aislamiento.** Con cajas abiertas en A y en B:
   - un ajuste, egreso o cierre sobre el id de una caja de B responde el 404 de siempre (criterio 8 de 006);
   - un ajuste con `cajaCorregidaId` de una caja cerrada de B responde igual que con un id que no existe (criterio 26);
   - abrir en A no cuenta ninguna caja de B, y un cobro en A nunca usa una caja de B, aunque la persona de A no tenga
     caja y B tenga varias abiertas;
   - un cuerpo con `academiaId`, `abiertaPor`, `usuarioId`, `metodo` (en el ajuste) o cualquier campo fuera del contrato
     responde 400 sin escribir.

   Las filas y la auditoría de B no cambian. _(crítico)_ (D-23)

### C. Apertura [030a]

10. **Cada persona abre la suya.** Dado que S1 y S2 no tienen caja abierta, cuando cada una envía `POST /api/cajas`,
    entonces las dos responden 201 con su caja (`abiertaPor` es quien la abrió) y queda un `CAJA_ABIERTA` por caja. AD
    puede abrir la suya mientras las dos siguen abiertas. Todo lo demás de la apertura es el criterio 10 a 12 de 006.
    _(crítico)_ (D-39 puntos 1 y 2, HU-25)
11. **Una abierta por persona.**
    - Con la caja de hoy de S1 abierta, otra apertura de S1 (otra clave) responde 409 `CAJA_YA_ABIERTA` con
      `detalles: { cajaId, fecha }` de **su** caja.
    - Con una caja de S1 abierta desde un día anterior, responde 409 `CAJA_PENDIENTE_DE_CIERRE` con esa caja: primero la
      cierra (criterio 32 de 006, con `tardio: true`).
    - Las cajas abiertas de otras personas nunca impiden abrir.
    - `CAJA_DEL_DIA_CERRADA` deja de existir: con su caja de hoy ya cerrada, S1 abre otra y responde 201, con la misma
      `fecha`.

    Ningún 409 escribe ni audita. _(crítico)_ (D-39 punto 2)
12. **Aperturas a la vez.** Dos aperturas simultáneas de S1 con claves distintas: exactamente una responde 201 y la otra
    409 `CAJA_YA_ABIERTA`; queda una caja y un `CAJA_ABIERTA`. Aperturas simultáneas de S1, S2 y AD: las tres responden
    201. En 20 rondas, nunca 500 ni `40P01`. _(crítico)_ (regla de carreras de `CLAUDE.md`)
13. **Doble clic.** Como el criterio 16 de 006. Además, si S1 abrió con la clave K y S2 envía una apertura con K (aunque
    el monto sea el mismo), responde 409 `CLAVE_YA_USADA` sin escribir: la clave es de la caja de S1. _(crítico)_ (regla
    de idempotencia de `CLAUDE.md`)

### D. La caja de quien opera [030a]

14. **"Mi caja".** `GET /api/cajas/actual` responde `{ caja }` con la caja `ABIERTA` de quien pide (de hoy o de otro día,
    con `deOtroDia`); si no tiene, la caja de hoy de quien pide cerrada más reciente (mayor `abierta_en`); si tampoco,
    `null`. Nunca devuelve la caja de otra persona: con S1 abierta y S2 sin caja, S2 recibe `null`; AD recibe la suya o
    `null`, nunca la de S1. Forma, orden y lectura sin bloqueos, como el criterio 28 de 006. _(crítico)_ (D-39 punto 3)
15. **Los cobros y las verificaciones entran a la caja de quien los hace.** `registrarIngresoEnCaja(tx, ingreso, ahora)`
    bloquea con `FOR UPDATE` la caja `ABIERTA` de `tx.academiaId` cuyo `abierta_por` es `ingreso.usuarioId`. Por la API:
    - S1 cobra una inscripción en efectivo (007a): el movimiento entra a la caja de S1, aunque S2 y AD tengan las suyas
      abiertas;
    - AD aprueba un Yape (007b): entra a la caja de AD, con método `YAPE`, sin sumar al efectivo (D-04);
    - lo mismo con la renovación en efectivo y su aprobación (010a) y el cobro de una clase particular (016a);
    - S2 sin caja abierta cobra o aprueba: 409 `SIN_CAJA_ABIERTA` aunque S1 tenga la suya abierta, y la transacción
      completa se revierte (no queda pago confirmado, cuenta, carnet, matrícula vigente, movimiento ni auditoría).

    El registro del comprobante por recepción (023a) y el rechazo no tocan la caja, como hoy. _(crítico)_ (D-39 punto 3,
    D-04, RN-17)
16. **La caja de otro día, por persona.** Con la caja de S1 abierta desde el 30/11 y la de S2 abierta el 1/12: a las
    `2026-12-01T05:00:00Z` (00:00 del 1/12 en Lima), un cobro, egreso, ajuste o pago desde caja de S1 responde 409
    `CAJA_DE_OTRO_DIA` con `{ cajaId, fecha }` de la caja de S1, sin escribir; los de S2 se aceptan. A las
    `2026-12-01T04:59:59.999Z`, los de S1 se aceptan. Igual con el proceso en `TZ=Asia/Tokyo`. _(crítico)_ (RN-17, RNF-12;
    criterio 20 de 006)
17. **Egresos solo en la caja propia.** `POST /api/cajas/{C}/egresos`, con C abierta hoy pero de otra persona (también si
    quien pide es `ADMIN`), responde 404 `NO_ENCONTRADO`, con el mismo cuerpo que un id que no existe, sin escribir ni
    auditar. En su propia caja, todo sigue como los criterios 17 a 22 de 006. La interfaz `registrarEgresoEnCaja` hace lo
    mismo: con `usuarioId` distinto del `abierta_por` de la caja, lanza el 404 sin insertar. _(crítico)_ (D-39 punto 3)
18. **Pago a entrenador desde caja.** `registrarEgresoEnCajaAbierta` usa la caja abierta de `egreso.usuarioId`. Con la caja
    de S1 abierta y AD sin caja, un pago desde caja de AD responde 409 `SIN_CAJA_ABIERTA` ("Abre la caja antes de pagar
    desde caja"), sin pago ni movimiento; con la caja de AD abierta, el egreso entra a ella y `fechaPago` es la fecha de
    esa caja (criterios 12 y 13 de 019). _(crítico)_ (D-39 punto 3, RN-35)
19. **Las interfaces.**
    - `registrarIngresoEnCaja` lanza `RangeError` antes de tocar la base si `concepto` es `AJUSTE` (amplía el criterio 48 c
      de 006); `registrarEgresoEnCajaAbierta` y `registrarEgresoEnCaja`, lo mismo: el ajuste solo entra por su ruta.
    - `leerCajaAbierta(tx, usuarioId, ahora)` devuelve la caja abierta de esa persona o `null`, sin bloquear.
    - Las firmas de `registrarIngresoEnCaja`, `registrarEgresoEnCaja` y `registrarEgresoEnCajaAbierta` no cambian;
      `usuarioId` sigue siendo el actor ya bloqueado (criterio 48 e de 006).

    _(crítico)_ (criterio 48 de 006)
20. **El número de ticket no choca entre cajas.** Hoy el `numero_ticket` es seguro porque toda confirmación bloquea la
    única caja abierta de la academia; con varias cajas eso ya no vale. `confirmarPagoEnTransaccion` toma, después de
    `registrarIngresoEnCaja` y antes de calcular el número, el bloqueo consultivo de transacción
    `'ticket:' || academia_id`. Pruebas:
    - a) la prueba toma ese bloqueo en otra conexión; S1 y AD, cada una con su caja, envían a la vez un cobro en efectivo
      y una aprobación; las dos quedan esperando (comprobado en `pg_locks`); al soltar, las dos responden 2xx con tickets
      consecutivos distintos;
    - b) 10 rondas de 4 confirmaciones simultáneas de 4 personas con su caja: nunca 500 ni `40P01`, y los tickets de la
      academia son 1, 2, 3… sin huecos ni repetidos.

    _(crítico)_ (HU-07, D-09; regla de carreras de `CLAUDE.md`)
21. **Cajas distintas no se esperan ni se interbloquean.**
    - Un cobro de S2 mientras se cierra la caja de S1 (la prueba retiene la fila de la caja de S1): el cobro de S2 no
      espera y entra a la caja de S2; el cierre de S1 no responde `CAJA_CAMBIO` por ese cobro.
    - Un cobro de S1 contra el cierre de su propia caja: el criterio 33 de 006, con la caja de S1.
    - La prueba del orden de bloqueos (criterio 26 de 006) con dos personas y sus cajas, más el ajuste: todas terminan,
      nunca `40P01` ni 500.

    _(crítico)_ (regla de carreras de `CLAUDE.md`)
22. **Mensajes.** Los mensajes de `SIN_CAJA_ABIERTA` y `CAJA_DE_OTRO_DIA` no cambian. `CAJA_CERRADA` dice: "La caja
    está cerrada. Abre una caja nueva para seguir; si hay que corregir algo, el administrador registra un ajuste." Ya no
    se producen `CAJA_DEL_DIA_CERRADA` ni `HAY_OTRA_CAJA_ABIERTA`. _(crítico, por ser la respuesta de RN-17)_ (D-39)

### E. Cierre [030a]

23. **Quién cierra cada caja.** S1 cierra la suya como el criterio 29 de 006. S2 sobre la caja de S1: 404 `NO_ENCONTRADO`
    sin escribir. Un `ADMIN` de A puede cerrar la caja abierta de otra persona (por ejemplo, la de una secretaria que se
    fue sin cerrar), contando el efectivo: responde 200, `cerrado_por` es el administrador y `CAJA_CERRADA` lo audita
    (**aprobado por Bryan, P1**). Un `ADMIN` de B: 404. El resto del cierre (criterios 29 a 34 de 006) no cambia.
    _(crítico)_ (HU-27, D-39 punto 6)
24. **Una caja cerrada no vuelve a abrirse.** Después del cierre de C:
    - un egreso, cobro o ajuste en C responde `CAJA_CERRADA` (o `SIN_CAJA_ABIERTA` por la interfaz) sin escribir;
    - `POST /api/cajas/{C}/reapertura` responde 404 (criterio 7);
    - una apertura crea una caja nueva, con otro id, sin tocar C ni su cierre;
    - un reintento del cierre con su clave responde 200 con C `CERRADA` (criterio 34 de 006, sin el caso de la reapertura).

    _(crítico)_ (D-39 punto 5)

### F. Ajuste [030a]

25. **Registrar un ajuste.** Dada la caja abierta de hoy C de AD y una caja cerrada K de A (de cualquier persona), cuando
    AD envía `POST /api/cajas/{C}/ajustes` con `{ claveIdempotencia, tipo, monto, motivo, cajaCorregidaId: K }`, entonces,
    en una transacción, responde 201 con `{ movimiento, caja }` (la forma de `respuestaEgresoSchema`):
    - el movimiento tiene `tipo` (`INGRESO`: aparece dinero; `EGRESO`: falta dinero o se registró de más),
      `concepto: 'AJUSTE'`, `metodo: 'EFECTIVO'`, el monto, `descripcion` igual al motivo recortado, `comprobante: null`,
      `alumno: null`, el siguiente `numero` y `cajaCorregida: { id, fecha, abiertaPor }` de K;
    - la caja trae el resumen ya con el ajuste;
    - registra `CAJA_AJUSTE_REGISTRADO` (entidad `movimiento_caja`) con `motivo` y
      `datosDespues: { cajaId, numero, tipo, monto, cajaCorregidaId }`.

    K y sus cierres no cambian (sus filas son iguales antes y después). _(crítico)_ (D-39 punto 5, sección 11.4, RN-22)
26. **Reglas del ajuste.** En este orden, cada rechazo sin escribir ni auditar:
    1. 400 `SOLICITUD_INVALIDA` por el esquema: `tipo` distinto de `INGRESO` o `EGRESO`; `monto` que no cumple
       `montoSchema`; `motivo` que no cumple `textoVisibleSchema` de 3 a 200; `cajaCorregidaId` o `claveIdempotencia` que
       no son UUID; cualquier campo de más (`metodo`, `concepto`, `comprobante`, `alumnoId`).
    2. 401 por el actor (criterio 8).
    3. 404 `NO_ENCONTRADO` si C no existe, es de B, no es UUID o no es de quien pide (criterio 17).
    4. La clave (criterio 27).
    5. 409 `CAJA_CERRADA` y 409 `CAJA_DE_OTRO_DIA` sobre C.
    6. 409 `CAJA_CORREGIDA_NO_VALIDA` si K no existe en A (o es de B), no está `CERRADA` o es C.
    7. Con `tipo: 'EGRESO'`, 409 `EFECTIVO_INSUFICIENTE` con `{ disponible }` si deja el esperado en efectivo de C por
       debajo de cero (criterio 21 de 006).

    _(crítico)_ (D-39 punto 5)
27. **Doble clic en el ajuste.** Con la clave K ya usada en un ajuste de C, otro envío con K y los mismos `tipo`, `monto`
    (equivalentes: `"20"` y `"20.00"`), motivo recortado y `cajaCorregidaId` responde 200 con el mismo movimiento y la caja
    como está ahora, sin otra fila ni auditoría, aunque C ya esté cerrada. Con K y otros datos, o K de un egreso, 409
    `CLAVE_YA_USADA`. Dos envíos simultáneos con K dejan una fila; uno responde 201 y el otro 200. _(crítico)_ (regla de
    idempotencia de `CLAUDE.md`)
28. **El ajuste en el resumen y el cierre.** Con la caja de AD con S/ 100.00 iniciales, un ajuste `INGRESO` de S/ 20.00 y
    uno `EGRESO` de S/ 5.50, el resumen da ingresos en efectivo `"20.00"`, egresos `"5.50"` y esperado en efectivo
    `"114.50"`; el cierre guarda esos valores y el PDF lista los dos movimientos como "Ajuste" con su motivo y la caja que
    corrigen. `calcularResumen` no cambia. _(crítico)_ (sección 4.3)
29. **Los movimientos siguen sin editarse ni borrarse.** Un ajuste equivocado se corrige con otro ajuste en sentido
    contrario; no hay ruta para cambiar ni borrar un ajuste (criterio 23 de 006). _(crítico)_ (RN-22)

### G. Alcance de lectura [030a]

30. **La secretaria ve sus cajas.** Con `VER_REPORTES_FINANCIEROS: SU_CAJA`, la lista, el detalle y el PDF muestran a la
    secretaria las cajas que abrió y las que cerró alguna vez (cierres anteriores a este cambio). Ya **no** ve la caja
    abierta de otra persona ni la caja de hoy de otra persona (cambia DR-9 y DR-13 de 006): su detalle y su PDF responden
    el 404 de PQ1. El `ADMIN` ve todas. Una sola función de alcance para las tres rutas (y para la 030b). _(crítico)_
    (sección 2.1, D-39 punto 4)

### H. Web de la 030a

31. **"Tu caja" (`/panel/caja`).** Según `GET /api/cajas/actual`:
    - sin caja: "Abrir tu caja" con el monto inicial;
    - abierta de hoy: como hoy (resumen, movimientos, "Registrar egreso", "Cerrar caja"), con el título "Tu caja" y quién
      la abrió; el `ADMIN` ve además "Registrar ajuste";
    - abierta de otro día: el aviso de hoy y "Cerrar caja";
    - cerrada hoy: el resultado del cierre y "Abrir otra caja", **sin** "Reabrir caja".

    El diálogo "Registrar ajuste" pide si entra o sale dinero, el monto, el motivo y la caja cerrada que se corrige
    (elegida de las cajas cerradas de los últimos 31 días de `GET /api/cajas`, con fecha y persona), genera su clave al
    abrirse y muestra los 409 con su mensaje (`CAJA_CORREGIDA_NO_VALIDA`, `EFECTIVO_INSUFICIENTE` con el disponible).
    `DialogoReapertura.tsx` y los textos de `CAJA_DEL_DIA_CERRADA` y `HAY_OTRA_CAJA_ABIERTA` se quitan.
    _(prueba obligatoria, de componentes)_
32. **Historial, detalle y avisos.** En el detalle de una caja (`/panel/cajas/:id`) no hay "Reabrir"; si la caja está
    abierta y es de otra persona, el `ADMIN` ve "Cerrar caja" (aprobado por Bryan, P1) con el mismo diálogo de cierre.
    Los movimientos de ajuste se muestran como "Ajuste", con el motivo y "Corrige la caja del {fecha} de {persona}". El
    inicio de recepción y los diálogos de cobro, aprobación, renovación y pago desde caja dicen "tu caja" en sus avisos
    ("Abre tu caja antes de cobrar"). _(prueba obligatoria, de componentes)_
33. **E2E.** S1 abre su caja y cobra una inscripción en efectivo; S2, sin caja, ve "Abre tu caja antes de cobrar" al
    cobrar, abre la suya y registra un egreso; S1 cierra la suya y el cierre no incluye el egreso de S2; AD abre su caja y
    registra un ajuste `INGRESO` que corrige la caja de S1; ninguna pantalla ofrece "Reabrir". _(prueba obligatoria, E2E)_

### I. Resumen del día [030b]

34. **`GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD`** (permiso `VER_REPORTES_FINANCIEROS`, declarada antes de
    `GET /api/cajas/{id}`). Responde 200 con `{ fecha, cajas, totales }`:
    - `fecha`: la pedida, o hoy en Lima si no viene; una fecha que no es real o posterior a hoy responde 400 en `fecha`;
      los demás parámetros (también `academiaId`) se ignoran;
    - `cajas`: las cajas con esa `fecha` (la de su apertura en Lima), dentro del alcance del criterio 30, ordenadas por
      `abiertaEn`, cada una con `id`, `estado`, `deOtroDia`, `abiertaPor`, `abiertaEn`, `montoInicial`, `ingresos`
      (efectivo, Yape, transferencia), `egresos` (efectivo), `esperado` (por método) y `cierre` (el vigente: número,
      declarado, diferencia, resultado, `tardio`, quién y cuándo) o `null`;
    - `totales`: la suma de `montoInicial`, `ingresos`, `egresos` y `esperado` de esas cajas; `declarado` y `diferencia`
      sumados solo de las cerradas; y `cajasAbiertas` y `cajasCerradas`.

    Lectura sin bloqueos, sin escritura y sin auditoría. Una caja abierta el 30/11 y cerrada (tardía) el 1/12 cuenta en
    el 30/11. _(crítico el alcance y el aislamiento: criterio 35)_ (D-39 punto 4, R3)
35. **Alcance y aislamiento del resumen.** El `ADMIN` de A ve todas las cajas de A del día; S1 ve solo las suyas, y sus
    totales son solo de las suyas; nunca aparece una caja de B, aunque tenga la misma fecha; `ENTRENADOR` y `ALUMNO`
    reciben 403 `SIN_PERMISO`; `HEAD` responde 404 (criterio 50 de 006). _(crítico)_ (sección 2.1, D-23, D-29)
36. **Cálculo del resumen.** Con tres cajas del día (una abierta y dos cerradas, una con faltante), los totales son la
    suma exacta en `Decimal` de las tres, y el declarado y la diferencia, solo de las dos cerradas; nunca `number`.
    _(prueba obligatoria, de integración)_
37. **Web de la 030b.** "Cajas del día" (`/panel/cajas/dia`, en el menú con `VER_REPORTES_FINANCIEROS`): elegir la fecha,
    una fila por caja (persona, horario de apertura y cierre, estado, esperado por método, declarado, diferencia) con
    enlace a su detalle, y la fila de totales. En "Historial de caja", la columna "Abierta por" y un filtro por persona
    que filtra en la web la lista ya cargada (R3 "secretaria"). _(prueba obligatoria, de componentes)_

### J. Semilla y documentación

38. La semilla de `delfines` deja la caja cerrada de la secretaria (como hoy, ninguna abierta) y una caja cerrada de hoy del
    administrador con un ajuste de ejemplo (030a). La guía de uso explica la caja por persona, el ajuste y "Cajas del
    día"; la guía local, cómo probar dos cajas a la vez; `docs/arquitectura.md` actualiza «Ningún cobro sin la caja
    abierta» y «Orden de bloqueos con la caja» (el bloqueo del ticket). _(revisor)_

## Casos límite

- **Turno que cruza la medianoche:** la caja abierta un día no admite movimientos desde las 00:00 de Lima del día
  siguiente (criterio 16); se cierra (tardía) y se abre otra (**aprobado por Bryan, P2**).
- **Secretaria desactivada con su caja abierta:** su caja queda abierta; el administrador la cierra (criterio 23, P1).
  Sus cobros pendientes no existen: cada cobro ya entró al confirmarse.
- **Caja abierta al desplegar:** sigue abierta como caja de quien la abrió, con los movimientos que otras personas
  registraron antes del cambio; los cobros de los demás, desde el despliegue, exigen su propia caja. Ver "Riesgos".
- **Administrador sin caja:** no puede cobrar, aprobar Yape, pagar desde caja ni registrar ajustes hasta abrir la suya
  (puede abrirla con S/ 0.00).
- **Dos cajas del mismo usuario el mismo día:** se permiten, una después de otra; en el historial y en el resumen son dos
  filas con la misma fecha.
- **Ajuste que corrige una caja de otra persona o de otro día:** se permite; la caja corregida no cambia.
- **Ajuste en el mismo sentido dos veces con claves distintas:** son dos ajustes (no es un doble clic).
- **Un ajuste no puede corregir una caja abierta:** los errores de una caja abierta se explican en la observación de su
  cierre (DR-5 de 006).

## Reglas de negocio aplicables

- RN-17 (adaptada por D-39): cada persona abre su caja antes de cobrar y la cierra al terminar su turno; una caja
  cerrada no admite movimientos ni se reabre.
- D-04 (adaptada por D-39): el Yape o la transferencia entra a la caja abierta de quien verifica, con su método.
- Sección 4.3: el esperado no cambia de fórmula; el ajuste en efectivo suma o resta como cualquier ingreso o egreso.
- RN-22 y RNF-06: apertura, movimientos, cierre y ajuste quedan en auditoría.
- Sección 2.1: `VER_REPORTES_FINANCIEROS` de la secretaria es "su caja": las que ella abrió.

## Contrato

**Endpoints (los de 006 que no se listan, sin cambios):**

| Método y ruta | Permiso | Entrada | Salida | Cambio |
| --- | --- | --- | --- | --- |
| `GET /api/cajas/actual` | `ABRIR_CERRAR_CAJA` | — | `respuestaCajaActualSchema` | la caja de quien pide (14) |
| `POST /api/cajas` | `ABRIR_CERRAR_CAJA` | `abrirCajaSchema` | `respuestaCajaSchema` | por persona (10 a 13) |
| `POST /api/cajas/{id}/egresos` | `ABRIR_CERRAR_CAJA` | `registrarEgresoSchema` | `respuestaEgresoSchema` | solo la caja propia (17) |
| `POST /api/cajas/{id}/cierre` | `ABRIR_CERRAR_CAJA` | `cerrarCajaSchema` | `respuestaCajaSchema` | la propia; el admin, cualquiera (23) |
| `POST /api/cajas/{id}/ajustes` | `AJUSTAR_CAJA` | `registrarAjusteSchema` | `respuestaEgresoSchema` | nuevo (25 a 29) |
| `POST /api/cajas/{id}/reapertura` | — | — | 404 | se elimina (7, 24) |
| `GET /api/cajas`, `/{id}`, PDF | `VER_REPORTES_FINANCIEROS` | — | sin cambios | alcance (30) |
| `GET /api/cajas/resumen-del-dia` | `VER_REPORTES_FINANCIEROS` | `?fecha` | `respuestaResumenDelDiaSchema` | nuevo, 030b (34) |

**Esquemas (`packages/contratos/src/caja.ts`):**

- `CONCEPTOS_MOVIMIENTO` suma `AJUSTE`; `CONCEPTOS_COBRO = ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR']` (los de
  `registrarIngresoEnCaja`); `CONCEPTOS_EGRESO` no cambia.
- `registrarAjusteSchema`: `z.strictObject({ claveIdempotencia: z.uuid(), tipo: tipoMovimientoSchema, monto: montoSchema,
  motivo: textoVisibleSchema(3, 200), cajaCorregidaId: z.uuid() })`.
- `movimientoCajaSchema` suma la clave **opcional** `cajaCorregida: { id, fecha, abiertaPor: personaCajaSchema }`, que
  la API envía solo en los movimientos `AJUSTE` (DT-10).
- `reabrirCajaSchema` se quita; `reaperturaCierreSchema` se queda (cierres históricos).
- 030b: `filtroResumenDelDiaSchema`, `cajaDelDiaSchema`, `totalesDelDiaSchema` y `respuestaResumenDelDiaSchema`.

**Permisos (`packages/contratos/src/permisos.ts`):** `REABRIR_CAJA` sale; `AJUSTAR_CAJA: { ADMIN: 'TODO' }` entra.

**Errores:** nuevo `CAJA_CORREGIDA_NO_VALIDA` (409). Dejan de producirse `CAJA_DEL_DIA_CERRADA` y `HAY_OTRA_CAJA_ABIERTA`.
Cambia el mensaje de `CAJA_CERRADA` (criterio 22).

**Auditoría:** nueva acción `CAJA_AJUSTE_REGISTRADO`. `CAJA_REABIERTA` ya no se produce (las filas viejas se quedan).

**Interfaces del backend (`backend/src/modulos/caja/`):** `registrarIngresoEnCaja`, `registrarEgresoEnCaja` y
`registrarEgresoEnCajaAbierta` con la misma firma y la caja de `usuarioId`; `leerCajaAbierta(tx, usuarioId, ahora)`.

## Cambios al modelo de datos

- `cajas`: sin columnas nuevas. Índices: fuera `cajas_una_abierta_por_academia` y `cajas_academia_id_fecha_key`; dentro
  `cajas_una_abierta_por_usuario` (único parcial) y `cajas_academia_id_fecha_idx`. Trigger `cajas_cerrada_no_se_reabre`.
- `movimientos_caja`: `caja_corregida_id uuid NULL` con llave compuesta; `CHECK` del criterio 5; la función del trigger
  `movimientos_caja_solo_caja_abierta` amplía sus reglas (criterio 3).
- `concepto_movimiento_caja`: valor `AJUSTE`.
- `cierres_caja`: sin cambios de columnas; la app pierde el `UPDATE` de las columnas de reapertura.
- RLS, políticas y llaves existentes: sin cambios.

## Fuera de alcance

- Exportar el R3 a Excel o PDF (Fase 3).
- Mostrar, en la caja corregida, la lista de los ajustes que recibió después (se ve en la caja del ajuste y en la
  auditoría).
- Ajustes en Yape o transferencia, y ajustes sobre una caja abierta (P3).
- Traspasos de efectivo entre cajas (por ejemplo, el monto inicial de un turno sacado del cierre del anterior): cada
  persona declara su monto inicial.
- Cambiar los cierres ya reabiertos o su PDF.

## Impacto en especificaciones anteriores

- **006:** DR-1 (una caja por academia y por día) queda reemplazada por D-39. Cambian los criterios 5 (índices), 7
  (`REABRIR_CAJA`), 13 a 16 (apertura), 19 (sin "si el administrador la reabre"), 28 (`actual` es la caja propia), 29
  ("cualquier secretaria o administrador puede cerrar" → criterio 23), 34 (sin el reintento después de una reapertura),
  35 y 36 (se eliminan), 38 d y 44 (sin "Reabrir"), y el alcance de DR-9 y DR-13 (criterio 30). Las precisiones PQ2 y
  "la caja abierta de la academia" de los criterios 24 y 33 c pasan a "la caja abierta de quien opera".
- **007:** DT-13 (ticket seguro por la caja bloqueada) se reemplaza por el bloqueo del criterio 20; la verificación exige
  la caja propia (criterio 15).
- **019:** "la caja abierta del día" del criterio 12 y "si A no tiene caja abierta" del 13 a pasan a ser la caja del
  administrador que paga (criterio 18).
- **`docs/arquitectura.md`:** «Ningún cobro sin la caja abierta» y «Orden de bloqueos con la caja» (el bloqueo consultivo
  de la apertura pasa a ser por persona; después de la caja, el del ticket en las confirmaciones).
- **`CLAUDE.md`:** el punto "Caja" de la ruta crítica dice "reapertura solo por el administrador": lo actualiza el
  orquestador.

### Pruebas protegidas existentes que cambian

Se cambian en un commit "Pruebas protegidas (030): …", antes de implementar, sin debilitar lo que sigue vigente. Donde la
regla desaparece por D-39, la prueba se reemplaza por la contraria (la ruta responde 404, la base rechaza reabrir).

| Archivos | Por qué cambian |
| --- | --- |
| `caja/tablas`, `caja/indices-unicos`, `caja/checks`, `caja/privilegios`, `caja/trigger-caja-cerrada`, `caja/rls-llaves`; `backend/src/infraestructura/prisma/privilegios-app.test.ts`; `scripts/test/rol-app-ronda3.test.mjs` | índices, columna y `CHECK` nuevos; trigger ampliado; sin `UPDATE` de reapertura |
| `caja/reapertura`, `caja/reapertura-carreras` | la reapertura se elimina: pasan a probar el 404 y que la base no reabre (criterios 4, 7 y 24) |
| `caja/permisos`, `caja/aislamiento-api`, `caja/actor-vigente-carrera`; `packages/contratos/src/permisos.test.ts`; `planes-clases/permisos`, `panel-alumno/inventario-de-escrituras`, `panel-entrenador/inventario-de-escrituras` | `REABRIR_CAJA` → `AJUSTAR_CAJA`; la ruta de reapertura → la de ajustes |
| `caja/apertura`, `caja/apertura-carreras`, `caja/caja-actual`, `caja/cierre`, `caja/cierre-carreras`, `caja/egresos`, `caja/egresos-carreras`, `caja/orden-bloqueos`, `caja/ingreso-interfaz`, `caja/interfaces-validacion` | una caja por persona; `actual` propia; egreso y cierre de la caja propia; `leerCajaAbierta` con `usuarioId` |
| `caja/historial-alcance` y la utilidad `caja-historial.ts` | alcance de la secretaria (criterio 30); los movimientos sembrados van con `registrado_por` igual a quien abrió (criterio 3); el cierre reabierto se siembra insertando el cierre 1 ya con su reapertura, sin pasar la caja de `CERRADA` a `ABIERTA` (criterio 4) |
| `caja/detalle`, `caja/historial-*`, `caja/pdf-*` | solo por las utilidades anteriores; lo que comprueban no cambia |
| `pagos-entrenadores/*` (sobre todo `caja-rechazos`, `interfaces-caja`, `registrar-desde-caja`, `aislamiento`, `idempotencia`) | el pago desde caja usa la caja del administrador que paga |
| `pagos/*`, `pagos-recepcion/*`, `carnet/*`, `clases-particulares/*`, `mensualidades/*`, `asistencia/*` y las utilidades `escenario-pagos.ts`, `escenario-asistencia.ts`, `escenario-clases-particulares.ts`, `escenario-carnet.ts` | la caja sembrada debe ser de quien cobra o verifica en cada prueba (hoy se siembra de la secretaria y a veces cobra o aprueba el administrador) |
| `frontend/src/modulos/caja/DescargaPdfCambioDeCaja.test.tsx` | su caso 5 usa "Reabrir" en el detalle |

## Riesgos aceptados

- **Despliegue con una caja abierta.** Mezcla movimientos de varias personas en esa caja hasta su cierre. Mitigación: la
  guía pide cerrar todas las cajas antes de actualizar; si no, esa caja se cierra normal.
- **Efectivo físico compartido.** Si dos turnos superpuestos comparten un mismo cajón, el sistema no puede saber qué
  billete es de quién y los cierres pueden descuadrar entre sí (P4).
- **"Ahora" se lee antes de bloquear la caja** (R1-2 de 019): un movimiento que espera el bloqueo justo a la medianoche
  puede entrar a la caja de ayer. Se mantiene.
- **Más pruebas protegidas tocadas que en otras historias** (tabla anterior): el revisor compara cada cambio con esta
  spec.

## Decisiones

Decisiones técnicas propuestas al orquestador (DT); el detalle y la alternativa descartada están en `plan.md`.

- **DT-1.** Índice único parcial por `(academia_id, abierta_por)` y bloqueo consultivo de la apertura por persona
  (`'caja:' || academia_id || ':' || usuario_id`).
- **DT-2.** La base exige que el movimiento sea de quien abrió la caja (criterio 3 b), en la misma función del trigger.
- **DT-3.** Trigger `cajas_cerrada_no_se_reabre` y sin `UPDATE` de reapertura para la app; las columnas se quedan.
- **DT-4.** Bloqueo consultivo `'ticket:' || academia_id` en `confirmarPagoEnTransaccion`, después de la caja.
- **DT-5.** `REABRIR_CAJA` se reemplaza por `AJUSTAR_CAJA`.
- **DT-6.** Una caja que no es de quien pide responde 404 en egresos, ajustes y cierre (salvo el cierre del admin, P1).
- **DT-7.** Los mensajes de `SIN_CAJA_ABIERTA` y `CAJA_DE_OTRO_DIA` no cambian.
- **DT-8.** `leerCajaAbierta(tx, usuarioId, ahora)`.
- **DT-9.** Alcance de la secretaria: las que abrió o cerró alguna vez.
- **DT-10.** `cajaCorregida` opcional en `movimientoCajaSchema`; columna `caja_corregida_id`.
- **DT-11.** Filtro por persona del historial en la web, sin cambiar `GET /api/cajas` (PQ3 de 006 sigue).
- **DT-12.** Ruta nueva para el resumen del día, por fecha de apertura.
- **DT-13.** `AJUSTE` en `concepto_movimiento_caja`, en su propia migración.
- **DT-14.** `GET /api/cajas/actual` devuelve la caja propia.

## Preguntas abiertas

**Resueltas el 18/12/2026:** Bryan aprobó todas las propuestas de esta sección (registradas en D-39). La P0 de la 031 solo confirmaba el síntoma y queda sin respuesta.

- **P1. ¿Quién puede cerrar la caja de otra persona?** Propuesta: solo el administrador (por ejemplo, si la secretaria
  se fue sin cerrar o fue desactivada), contando el efectivo; la secretaria solo cierra la suya. Valor provisional: esa
  propuesta (criterios 23 y 32).
- **P2. Turno que cruza la medianoche.** Propuesta: se mantiene la regla actual por caja: desde las 00:00 de Lima la
  caja del día anterior no admite movimientos; quien sigue trabajando la cierra y abre otra. Valor provisional: esa
  propuesta (criterio 16).
- **P3. El ajuste.** Propuesta: lo registra solo el administrador, en su propia caja abierta de hoy; solo en efectivo
  (lo único que se cuenta al cerrar); como ingreso (aparece dinero) o egreso (falta dinero), con motivo obligatorio y la
  caja cerrada que corrige; el egreso no puede dejar su efectivo en negativo. Valor provisional: esa propuesta
  (criterios 25 a 29).
- **P4. Efectivo de cada turno.** Con turnos superpuestos, ¿cada caja tiene su propio cajón, sobre o bolsa de efectivo?
  Propuesta: sí, es la condición para que cada cierre cuadre; si comparten un cajón, el segundo turno abre después de que
  cierra el primero, con monto inicial igual a lo que queda. No cambia el sistema: va en la guía de uso.
