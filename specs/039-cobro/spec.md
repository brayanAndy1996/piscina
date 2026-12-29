# 039 · Cobro: precio fijo, varios meses, sin códigos y descuento manual

- **Historias y requerimientos:** HU-01 a HU-03 (formulario, horario y su cambio), HU-04, HU-07 a HU-09 (pagos y
  verificación), HU-10 (se elimina), HU-11 y HU-12 (mensualidades y renovación), HU-25 a HU-28 (caja y reportes), HU-34 (se
  reemplaza), HU-41; RN-01, RN-08, RN-11, RN-12 (se elimina), RN-15, RN-17, RN-22, RN-23, RN-25, RN-27, RN-28, RN-33;
  sección 10 (R1, R2, R8, R9, R13); D-03, D-04, D-06, D-23, D-29, D-31, D-39, D-40, D-42 y **D-43** (puntos 6, 7, 10, 11 y
  13; P5, P9 y P11).
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43). Va después de la
  [038](../038-cupo-por-hora/spec.md) completa y antes de la 043 y la 044.
- **Ruta crítica:** sí. Cobro, pagos, caja, aforo y reservas, permisos, aislamiento entre academias y entrada pública.
- **Estado:** aprobada por Bryan el 23/12/2026, con las propuestas de P-1 a P-6 (anotadas en D-43). Los criterios que salen de cada
  una llevan su marca (P-n).

## Objetivo

El precio del plan es el mismo para todos, aunque falten dos días para terminar el mes, y quien se inscribe recibe todas las
clases del plan. Una persona puede inscribirse en cualquier mes futuro y pagar de uno a doce meses seguidos con un solo pago,
con su lugar asegurado en todos. No hay códigos de descuento: si corresponde una rebaja, la secretaria o el administrador
ajustan el monto con un motivo, también al renovar, y el administrador los ve en un reporte.

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **039a · Precio fijo y descuento manual** | Sin cobro proporcional ni códigos de descuento; ajuste por secretaria y administrador, también al renovar; R9 lista ajustes; R13 con su propio permiso. **Se sigue inscribiendo un solo mes, con los meses y las aperturas de hoy** | 1 a 14 | Sí |
| **039b · Un pago para varios meses (modelo)** | Tabla `cobros`: un cobro es de 1 a 12 matrículas y un pago es de un cobro. Confirmar, rechazar, vencer, cancelar, ticket, caja, reportes, asistencia y cierre de mes funcionan con varios meses. **La API todavía crea cobros de un mes; los de varios los siembran las pruebas** | 15 a 27 | Sí |
| **039c · Varios meses y meses futuros** | Elegir desde qué mes y cuántos; cupo y prioridad en todos; día 15; sin aperturas; renovar, cambiar horario y nivel con meses pagados por delante; liberar meses; formulario | 28 a 53 | Sí |

Cada una con su PR y hasta 3 rondas. Se unen en ese orden y `main` queda usable después de cada una. Por qué tres (DT-1): la
039a quita reglas y achica lo que después se mueve; la 039b cambia el modelo sin cambiar qué se puede comprar, así que las
pruebas de hoy la vigilan; la 039c cambia el cupo sobre un modelo ya probado.

## Definiciones

Se reutilizan «ahora», hoy, M (mes en curso de Lima), M+1, reserva de 24 horas, «matrícula que ocupa», horario, cupo y
ocupación de (d, h) y extras (005, 010, 038). Además:

- **Precio fijo:** el precio del plan por un mes, sin importar el día en que se empieza.
- **Racha de meses:** `meses` (de 1 a 12) meses seguidos que empiezan en `mes`. De `2026-12` y 3: diciembre, enero y febrero.
- **Cobro:** lo que se paga de una vez: un alumno, un plan, un horario y una racha. Tiene una matrícula por mes. Viene de una
  solicitud (inscripción) o de una renovación.
- **Monto calculado:** precio del plan × meses, redondeado hacia arriba al sol entero, una sola vez y al final.
- **Total a cobrar:** el monto ajustado si hay ajuste; si no, el calculado.
- **Ajuste:** el monto que la secretaria o el administrador ponen en lugar del calculado, con motivo. Es del cobro entero,
  no de cada mes. **Rebaja** si es menor que el calculado; **recargo** si es mayor.
- **Mes elegible para un plan:** de M a M+12 (P-3), con el plan activo y vigente ese mes: hoy, para M; el día 1, para los demás.
- **Base de la prioridad de un alumno para el mes X** (X > M): su última matrícula `VIGENTE` anterior a X, si además tiene M
  `VIGENTE` (P-2). Sin M pagado no hay prioridad en ningún mes.
  Tampoco la hay en X si un mes posterior a esa base, y no después de X, se liberó (criterio 45) después de crearse la base: quien
  se retira suelta su hora (P-4). Una renovación posterior a la liberación vuelve a dar prioridad. Un rechazo no la quita.
- **Titular de (d, h) en X:** un alumno (no `CLIENTE`) cuya base para X tiene (d, h) en su horario y el plan de esa base es
  elegible en X. Para X = M+1 el plan no se mira (P-1).
- **Reservas de (d, h) en X:** los titulares de (d, h) en X que no tienen una matrícula de X que ocupe. Reemplaza a «reservas
  para M+1» de la 038 en toda vía y lectura.
- **Cupo libre de (d, h) en X:** cupo − ocupación en X; si X > M y quien pide no es titular, también − reservas en X.
- **Pagado hasta:** el último día del último mes pagado de la racha seguida que incluye M; si M no está pagado, el del último
  mes pagado antes de M. **Próximo inicio:** el día 1 del primer mes pagado posterior que no está en esa racha.

## Criterios de aceptación

### 039a · Precio fijo y descuento manual

1. **[a] Precio fijo.** La función pura `totalDelCobro({ precioPlan, meses, montoAjustado })` (con `Decimal`) da el precio por
   los meses, redondeado hacia arriba al sol entero una vez, o el ajuste si lo hay. Tabla de casos:

   | Precio | Meses | Ajuste | Total |
   | --- | --- | --- | --- |
   | 100.00 | 1 | — | 100 |
   | 120.50 | 1 | — | 121 |
   | 120.50 | 3 | — | 362 (361.50; no 363) |
   | 100.00 | 12 | — | 1200 |
   | 0.10 | 1 | — | 1 |
   | 210.00 | 1 | 150 | 150 |
   | 100.00 | 1 | 130 | 130 |

   Un precio con más de dos decimales, `meses` fuera de 1 a 12 o un ajuste que no es un entero de 1 a 99999 lanzan error.
   Desaparecen `clasesRestantes ÷ clasesPorMes`, `baseProporcional`, `montoProporcional` y `calcularTotal` con descuento. En la
   039a siempre se llama con `meses: 1`. _(crítico)_ (D-43 punto 10, D-03)
2. **[a] Todas las clases del plan.** Con `RELOJ` fijo el 29/12/2026 a las 10:00, un plan de S/ 100, 12 clases y lunes,
   miércoles y viernes a las 18:00: la inscripción de diciembre cuesta S/ 100, su matrícula nace con `clases_totales` 12 y
   `fecha_inicio` 29/12, y la cotización dice `clasesRestantes: 1` (solo queda el miércoles 30; el jueves 31 no es de su
   horario). El mismo plan inscrito el día 1 cuesta y da lo mismo. Asistir descuenta de 12; no se le registran faltas de días
   anteriores a su inscripción ni a su pago. _(crítico)_ (P11, RN-14)
3. **[a] Lo no usado se recupera como hoy.** Tras el cierre de diciembre, el administrador puede habilitarle hasta 11 clases
   recuperables (018a) si usó 1. Ninguna regla de la 018 cambia: se habilitan desde el día 1 del mes siguiente. _(prueba
   obligatoria)_ (P11, HU-35)
4. **[a] Inscripción y renovación.** Cotizar, enviar, renovar en efectivo y renovar con comprobante usan `totalDelCobro` y el
   mismo resultado queda en la matrícula (`monto_calculado`). Después, el total sale siempre de lo guardado, no se vuelve a
   calcular con el precio. `montoMostrado` (o `monto`) distinto del total responde como hoy: `MONTO_CAMBIO` o
   `MONTO_DISTINTO` con el total vigente, sin escribir. `esProporcional` desaparece de la cotización, del seguimiento y de la
   auditoría; `clasesRestantes` queda solo como dato informativo. Los mensajes, los límites y el orden de los demás errores no
   cambian. _(crítico)_ (HU-34, RN-27)
5. **[a] Sin ninguna clase por delante.** Inscribir o renovar M cuando a su horario ya no le queda ninguna fecha en el mes sigue
   respondiendo 409 `SIN_CLASES_EN_EL_MES`, sin escribir. Ejemplo: el 31/12/2026 a las 18:30, con jueves a las 18:00. Con una
   sola fecha por delante, se inscribe y paga el mes entero. _(crítico)_ (P-6)
6. **[a] Modelo.** La migración borra la tabla `descuentos`, el tipo `tipo_descuento`, sus triggers y políticas, y las columnas
   `descuento_id`, `descuento_tipo`, `descuento_valor`, `es_proporcional` y `clases_por_mes_plan` de `matriculas`; agrega
   `ajustado_por` (llave compuesta a `usuarios`) y `ajustado_en`. CHECK: `clases_totales` ≥ 1 y `clases_usadas` entre 0 y
   `clases_totales`; monto ajustado, motivo, quién y cuándo, los cuatro nulos o ninguno; monto ajustado entero de 1 a 99999. La
   app gana `UPDATE` de las dos columnas nuevas y pierde lo que se borró. `PRIVILEGIOS_APP`, `rol-app.mjs` y las listas exactas
   coinciden. _(crítico)_ (D-23)
7. **[a] No quedan códigos.** `GET` y `POST /api/descuentos`, `PATCH /api/descuentos/{id}` y `PUT` y `DELETE
   /api/solicitudes/{id}/descuento` responden 404, como una ruta que no existe. Un cuerpo o una cabecera con `codigoDescuento` es
   400 en la cotización, el envío y la renovación. Ninguna respuesta (cotización, seguimiento, panel de solicitudes, bandeja,
   ticket, renovación, reportes, correo) trae `descuento`. No existe el permiso `CREAR_CODIGOS_DESCUENTO`, la pantalla ni el
   menú. Queda el comentario de la 037 sobre el descuento por hermanos. _(crítico las rutas y el contrato; prueba obligatoria la
   web)_ (D-43 punto 11)
8. **[a] Permisos.** `AJUSTAR_MONTO_COBRO` es de `ADMIN` y `SECRETARIA`. `EXCEPCIONES_ADMINISTRADOR` (nuevo), solo de `ADMIN`, es
   lo que pide R13. La matriz sigue con 29 filas. La secretaria pide R13 en JSON, Excel o PDF: 403 `SIN_PERMISO`, y no lo ve en
   el selector; ajusta un monto: 200. `ENTRENADOR` y `ALUMNO` ajustando: 403; sin sesión o solo con la del Superadmin: 401.
   `AJUSTAR_CAJA` sigue siendo solo del administrador. _(crítico)_ (D-43 punto 13, D-42 punto 2, D-29)
9. **[a] Ajustar una solicitud.** `POST /api/solicitudes/{id}/ajuste-monto` conserva las reglas de la 007 (criterios 11 y 12):
   entero de 1 a 99999, motivo de 3 a 200 caracteres, solo `PENDIENTE_PAGO` o `PAGO_RECHAZADO`, un cobro a la vez que un ajuste se
   ordenan, y el mismo ajuste repetido no escribe. Lo hacen los dos roles. Guarda quién y cuándo (el del último cambio). La
   secretaria puede cambiar un ajuste del administrador y al revés; la auditoría conserva todos. _(crítico)_ (RN-25, RN-22)
10. **[a] Ajustar al renovar.** `renovacion/efectivo` y `X-Renovacion-Datos` aceptan `ajuste: { montoAjustado, motivo }`, opcional,
    con las mismas reglas del criterio 9. El total es el ajuste y es lo que se compara con `montoMostrado` o `monto`. Con S/ 210
    y un ajuste de 180: en efectivo entran S/ 180 a la caja; con Yape, el pago pendiente es de S/ 180. Un rol sin
    `AJUSTAR_MONTO_COBRO` recibiría 403 aunque pueda cobrar. Sin motivo, 400. Toda auditoría `RENOVACION_REGISTRADA`, con ajuste o
    sin él, lleva `montoCalculado` y `total`, y además se escribe `MATRICULA_MONTO_AJUSTADO` con el motivo, el monto calculado y el ajustado.
    _(crítico)_ (D-43 punto 13)
11. **[a] Idempotencia del ajuste.** Repetir una renovación con la misma clave y los mismos datos responde 200 con
    `repetida: true`, un solo pago, un solo movimiento y una sola auditoría de ajuste. Con la misma clave y otro monto ajustado,
    otro motivo o sin el ajuste: 409 `CLAVE_YA_USADA`. _(crítico)_
12. **[a] R9 «Ajustes de monto».** `GET /api/reportes/ajustes-de-monto?desde&hasta&ajustadoPorId` (y `/xlsx`, `/pdf`) lista los
    cobros con ajuste cuyo pago está confirmado, por la fecha de la caja en que entraron, su hora y su número: `fecha`,
    `alumno`, `plan`, `mes`, `concepto`, `metodo`, `montoCalculado`, `montoCobrado`, `diferencia` (cobrado − calculado, con signo),
    `motivo` y `ajustadoPor`. La lista se llama `cobros`; `porPersona` suma lo mismo que `totales` por quien ajustó; `totales` trae `cantidad`, `montoCalculado`, `rebajas`,
    `recargos` y `montoCobrado`. Ejemplo: 210 → 180 y 100 → 130: rebajas 30, recargos 30, cobrado 310. El Excel lleva las hojas «Por persona» y «Ajustes». Un ajuste sin pago
    confirmado no sale. Reemplaza a `descuentos` (404). Solo con alcance `TODO` (administrador), como hoy. _(crítico el acceso y
    el aislamiento; prueba obligatoria lo demás)_ (D-43 punto 13; 033, criterios 1 a 14)
13. **[a] R1, opciones y R13.** R1 cambia el bloque `descuentos` por `ajustes`, con los `totales` del criterio 12, y pierde el
    filtro `codigo` (400 si viene). Con el mismo rango y sin otros filtros, `ajustes` de R1 es igual a los totales de R9. En
    `opciones`, `codigos` pasa a `ajustadores` (quien hizo el último ajuste de algún cobro; vacío para la secretaria). R13 sigue listando cada
    ajuste, uno por cada vez que se hizo, se haya pagado o no, con quién lo hizo, ahora también los de una renovación. _(crítico
    el cuadre; prueba obligatoria lo demás)_
14. **[a] Web, semilla y documentación.** En «Solicitudes» la secretaria ve «Ajustar monto». «Renovar» tiene «Cambiar el monto»
    con monto y motivo, y muestra «Precio S/ 210 · Rebaja S/ 30 · Total S/ 180». El formulario público dice, para el mes en
    curso, «Pagas el mes completo y recibes las 12 clases del plan. En diciembre queda 1 fecha de tu horario; consulta con la
    academia cómo recuperar las demás.». La semilla no crea códigos y trae una renovación con rebaja. `docs/arquitectura.md`,
    la guía de uso y la de Windows quedan al día. _(prueba obligatoria la web; revisor lo demás)_

### 039b · Un pago para varios meses (modelo)

#### Tabla y reglas de la base

15. **[b] Tabla `cobros`.** Una fila por cobro, con lo de «Cambios al modelo». RLS activada y forzada con la forma de 001; la app
    tiene `SELECT`, `INSERT` y `UPDATE` solo del ajuste (monto, motivo, quién, cuándo) y `actualizado_en`, sin `DELETE`. Rechaza
    con 23514 `meses` fuera de 1 a 12, un monto calculado que no es el precio por los meses hacia arriba, y un ajuste incompleto
    o fuera de 1 a 99999. Una solicitud tiene como mucho un cobro. En el contexto de A no se leen ni escriben filas de B.
    _(crítico)_ (D-23)
16. **[b] Un cobro está completo o no existe.** Al confirmar la transacción, un cobro tiene exactamente `meses` matrículas, una por
    mes, seguidas desde su primer mes, del mismo alumno, plan y academia (llave compuesta y trigger diferido): con una de menos,
    una repetida, un mes salteado, un mes de más, otro plan u otro alumno, 23514 o 23503 (23505 si se repite el mes). También al
    cambiar `cobro_id` o la reserva de una matrícula, o la solicitud de un cobro. Un cobro de noviembre a febrero cruza el
    año. Una matrícula no cambia de cobro. _(crítico)_
17. **[b] Un pago es de un cobro.** `pagos.cobro_id` reemplaza a `matricula_id`: un pago es de un cobro o de una clase particular,
    nunca de los dos ni de ninguno (23514). Como mucho un pago abierto (pendiente o confirmado) por cobro (23505). El número de
    operación, la transición única y «confirmado ⇔ su movimiento de caja» (007) no cambian. _(crítico)_
18. **[b] Nada cambia con un mes.** Con la API de hoy, inscribir, pagar, renovar, ajustar, rechazar, cancelar, asistir y reportar
    hacen lo mismo que después de la 039a. En las respuestas, `mes` pasa a `periodo: { desde, hasta, cantidad }` (`desde` y `hasta`
    son `AAAA-MM`; con un mes son iguales) en la cotización, la renovación registrada, el seguimiento, el panel de solicitudes, la
    bandeja, el ticket, R2, R8 y R9; donde la fila es de un mes concreto (listado de mensualidades, horario, R4, R5, R7) sigue
    `mes`. El correo dice el periodo. Las auditorías de solicitud
    creada y de renovación, y el detalle de R13, siguen con `mes`; el ajuste se audita sobre el `cobro`. _(crítico)_

#### Un pago de varios meses

Los criterios 19 a 26 siembran C3: un cobro de Ana, plan de S/ 100, lunes 07:00, enero a marzo de 2027, S/ 300, con cupo 20.

19. **[b] Confirmar.** Cobrar C3 en efectivo, o aprobar su Yape, en una sola transacción: un pago de S/ 300, **un** movimiento de
    caja de S/ 300 en la caja abierta de quien cobra o verifica, **un** ticket, las **tres** matrículas `VIGENTE` sin vencimiento,
    la solicitud `CONFIRMADA`, una cuenta y un QR si era cliente, y una auditoría con `cobroId` y el periodo. Sin caja, 409 y nada
    escrito en ninguno de los tres meses. Un `ALUMNO_VENCIDO` pasa a `ALUMNO_ACTIVO` si M es uno de los meses. _(crítico)_ (HU-04,
    HU-07, HU-09, RN-17, D-04, D-39)
20. **[b] Rechazar.** Rechazar el Yape de C3 deja las tres matrículas `CANCELADA` y libera el lunes 07:00 de enero, febrero y marzo
    en el mismo instante. Una solicitud se ve `PAGO_RECHAZADO` y se puede volver a pagar hasta el fin del **primer** mes; después,
    `VENCIDA`, aunque los otros meses no hayan llegado. Una renovación rechazada se registra otra vez. _(crítico)_ (RN-28, 007b)
21. **[b] Volver a pagar.** Cobrar o subir otro comprobante de C3 rechazado pide el cupo de los **tres** meses: si febrero se llenó,
    409 `SIN_CUPO` con `detalles.horas: [{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }]`, y no se reserva ninguno ni
    queda pago, archivo, caja ni auditoría. Con lugar en los tres, los tres vuelven. Si el horario de un mes se cambió mientras el
    pago estaba en verificación, cada mes pide el suyo. _(crítico)_
22. **[b] Vencer y cancelar.** Sin pagar, las tres matrículas vencen en el mismo instante: el menor entre 24 horas y el fin del
    primer mes. Desde ese instante ninguna ocupa. «Cancelar solicitud» cancela las tres; con el pago en verificación, 409, como
    hoy. No existe un estado en que solo una parte de un cobro sin pagar siga reservada. _(crítico)_ (DR-1 de 005)
23. **[b] Un pago confirmado no se deshace.** Ninguna ruta anula un pago confirmado (007) ni reabre una caja (D-39). Dos
    aprobaciones a la vez, aprobar y rechazar a la vez, dos cobros a la vez, o un cobro y una cancelación a la vez sobre C3: gana
    una, y las tres matrículas quedan con el mismo estado, sin 500 ni `40P01`. Repetir con la misma clave: 200 sin escribir.
    _(crítico)_
24. **[b] Asistencia y cierre de mes.** Con C3 pagado: el 04/01 Ana marca y descuenta de enero; el 01/02 marca y descuenta de
    febrero, con sus clases completas; el 28/12 el marcado responde `MENSUALIDAD_NO_VIGENTE`. Las faltas se registran en cada mes
    (la unión con el pago pasa por el cobro). El cierre del 01/02 a las 00:00 de Lima finaliza solo enero. Quien tiene pagado
    cualquier mes desde M sigue `ALUMNO_ACTIVO` (hoy solo se mira M y M+1). Con el proceso en `TZ=Asia/Tokyo`, igual. _(crítico)_
    (RN-14, RN-15, RN-23, D-16; D-43 punto 20)
25. **[b] Lecturas con varios meses.** El carnet muestra la matrícula de hoy; si no hay, la **próxima** pagada y, si tampoco, la
    última pasada (hoy elegiría la más lejana). Una solicitud sale **una** vez en el panel, el seguimiento y la bandeja. El límite
    de 5 solicitudes por conexión cuenta solicitudes, no matrículas: con 5 de 12 meses no pasa la sexta, y con 1 de 12 meses pasan
    cuatro más. Un plan con matrículas en meses futuros no se elimina (037). _(crítico)_
26. **[b] Caja, ticket y reportes.** El ticket dice «Plan … · enero a marzo de 2027 (3 meses)» y S/ 300. En R1, R2, el dashboard y
    el cierre de caja, el ingreso cuenta entero, una sola vez, el día de la caja en que entró. R2, R8 y R9 traen el periodo. R1
    sigue cuadrando con el resumen del día. R13 lista el ajuste de un cobro una vez, no una por mes. _(crítico el cuadre; prueba
    obligatoria lo demás)_ (033, criterios 21 y 23)
27. **[b] Orden de bloqueos, base para la 044 y documentación.** `cobros` va después de `solicitudes_inscripcion` y antes de
    `matriculas`. Un pago se une con su solicitud y sus meses por `cobro_id`, en una fila por pago, y se sabe si fue en línea
    (solicitud sin `registrada_por` y pago sin `registrado_por`): es lo que necesita la 044. `docs/arquitectura.md` lo explica,
    con la regla «el dinero está en el cobro; el mes, en la matrícula». _(prueba obligatoria la lectura única; revisor lo demás)_

### 039c · Varios meses y meses futuros

#### Qué meses se pueden elegir

28. **[c] Meses elegibles.** `mesesElegibles(plan, ahora)` (pura) da, en orden, los meses elegibles de un plan. Con `RELOJ` fijo el
    22/12/2026: un plan sin fechas, de `2026-12` a `2027-12`; uno del 01/03/2027 al 31/05/2027, marzo a mayo; uno que empieza el
    15/01/2027, desde febrero; uno que venció el 21/12, ninguno; uno desactivado, ninguno. `GET /api/a/{nombreCorto}/inscripcion`
    trae en `planes[].meses` esos meses (cambia el criterio 44 de 038). _(crítico)_ (D-43 punto 6, P-3)
29. **[c] La racha.** Cotización, envío y renovación reciben `mes` y `meses`. `0`, `13`, `1.5`, `"3"` o sin `meses`: 400. Un `mes`
    anterior a M o posterior a M+12: 409 `MES_CAMBIO` en la inscripción y `MES_NO_PERMITIDO` en la renovación. Si el plan no es
    elegible en **todos** los meses, 409 `PLAN_NO_DISPONIBLE` con `detalles.meses` (los que faltan), sin escribir: el plan de marzo
    a mayo, desde abril y 3 meses, falla por junio. Con 2 o más meses, un total mayor que S/ 99 999 es 409 `SELECCION_NO_VALIDA`
    en `meses`. El mismo plan y el mismo horario valen para toda la racha. _(crítico)_
30. **[c] Desde el día 15.** Con la hora de Lima, desde el día 15 a las 00:00:00.000 un envío público que empieza en M responde 409
    `MES_SOLO_EN_RECEPCION`, sin escribir, tenga uno o varios meses. El 14 a las 23:59:59.999 se acepta. Con sesión de `ADMIN` o
    `SECRETARIA` de esa academia se acepta cualquier día, al precio completo; con sesión de otra academia, de un entrenador o de un
    alumno, no. El `GET` trae `mesEnCurso: { mes, enLinea, aviso }`, con `aviso` `null` hasta el 14, `DOS_SEMANAS` del 15 al 21 y
    `UNA_SEMANA` del 22 a fin de mes, también en febrero. La cotización no lo comprueba. Una solicitud creada antes del 15, o
    rechazada después, se paga con sus reglas de siempre. Con `TZ=Asia/Tokyo`, igual. _(crítico)_ (D-43 punto 7)

#### Cupo y prioridad

31. **[c] Cupo en todos los meses o en ninguno.** Con cupo 20 el lunes a las 07:00 y febrero lleno, una inscripción de enero a marzo
    responde 409 `SIN_CUPO` con `meses: ['2027-02']` en esa hora, y no escribe alumno, solicitud, cobro ni matrícula. Con lugar en
    los tres, 201 y ocupa los tres. La ocupación de cada (d, h) y mes nunca pasa del cupo por una inscripción, una renovación, un
    nuevo intento ni un cambio. _(crítico)_ (D-43 punto 6, RN-11)
32. **[c] Prioridad en meses lejanos.** Con `RELOJ` fijo el 22/12/2026, cupo 20 a las 07:00 y 18 alumnos con diciembre pagado el
    lunes 07:00 en un plan sin fechas: para junio de 2027 entran dos personas nuevas y la tercera recibe `SIN_CUPO`. Si el plan de
    10 de ellos vence el 31/03/2027, para junio solo se apartan 8. Si 5 ya pagaron junio, cuentan como ocupados y no como
    reservas. Un pago en verificación de diciembre no aparta. _(crítico)_ (D-06, P5)
33. **[c] El plan que termina (P-1) y la hora del último mes pagado (P-2).** a) Con un plan que vence el 31/12, su lunes 07:00 sigue
    apartado para enero, y no para febrero. b) Quien pagó enero a las 07:00 y febrero a las 08:00 tiene apartado, desde marzo, el
    08:00 y no el 07:00. c) Quien solo tiene pagado de marzo en adelante no aparta nada hasta el 1 de marzo. _(crítico)_
34. **[c] El titular y el día 1.** Un titular que renueva una racha usa su lugar en cada mes en que es titular y compite como
    alguien nuevo en los demás. Con más titulares que lugares, gana el primero (010, criterio 44). El día 1 a las 00:00:00.000 de
    Lima, quien no tiene pagado el mes que empieza deja de apartar en **todos** los meses siguientes; quien lo tiene, los conserva.
    Nada se guarda ni se borra: se calcula. _(crítico)_ (P5)
35. **[c] Una sola lectura para todos los meses.** Con las horas bloqueadas en una sola llamada, la ocupación, las reservas y los
    extras de todos los meses de la racha se leen en **una** sentencia, agrupada por mes. Quien pasa de reserva a ocupación en ese
    instante no queda fuera de las dos. Bloquear una hora vale para todos los meses. _(crítico)_ (038, criterio 30 b)
36. **[c] Último cupo con rachas.** Con la técnica del criterio 32 de 038 (espera comprobada en `pg_locks`) y un solo lugar en
    febrero: entran **exactamente una** de dos rachas que se cruzan solo en febrero (diciembre a febrero y febrero a abril), y la
    otra no ocupa ningún mes. Se repite por pares entre inscripción pública, inscripción en recepción, renovación en efectivo,
    renovación con comprobante, nuevo intento tras un rechazo y cambio de horario «en adelante». Dos rachas que no comparten mes
    entran las dos. Un `PUT` que baja el cupo a la vez: gana uno de los dos. Sin 500 ni `40P01`. _(crítico)_
37. **[c] Cupo que se muestra.** `GET …/inscripcion?mes=2027-01&meses=3` y la oferta de la renovación con los mismos parámetros
    traen por cada día y hora el **menor** cupo libre de la racha, y `mesesSinCupo` con los meses en que es 0. Salen de la misma
    función que decide. Sin `mes`, M; sin `meses`, 1. Un mes fuera de rango: `horas: []`. _(crítico)_

#### Inscripción y renovación

38. **[c] Envío.** Un envío de enero a marzo crea un alumno, una solicitud, un cobro de S/ 300 y tres matrículas `RESERVADA` con el
    mismo vencimiento, el mismo horario y todas las clases del plan cada una. El menor entre 24 horas y el fin del primer mes
    manda. Repetir la clave no crea nada más. La auditoría `SOLICITUD_INSCRIPCION_CREADA` lleva el periodo. El correo y el mensaje
    de WhatsApp dicen el total. _(crítico)_ (HU-01, RN-28, P13 de D-43)
39. **[c] Renovar uno o varios meses.** La renovación recibe `mes` y `meses` y no depende de una ventana ni de una apertura: se puede
    cualquier día, desde M, también después del 15. La oferta trae `mesesPermitidos` (de M a M+12, sin los registrados), los planes
    con sus `meses`, y el `mes` propuesto: el primero sin registrar desde M. El efectivo cobra todo junto; el Yape queda en
    verificación por todo. La fecha de la operación va del día 1 de M a hoy. El ajuste del criterio 10 es sobre el total de la
    racha. _(crítico)_ (HU-12, D-43 punto 6)
40. **[c] Quien ya tiene meses pagados.** En enero de 2027, con enero a marzo pagados, la oferta propone abril. Con enero y marzo pagados y febrero no,
    propone febrero, y febrero con `meses: 2` responde 409 `MENSUALIDAD_YA_REGISTRADA` con `detalles.meses: ['2027-03']`, sin
    escribir. Los meses en verificación cuentan como registrados. Dos renovaciones a la vez de rachas que se cruzan: entra una y la
    otra recibe ese 409. Un cambio posterior de precio, días o franjas del plan, o desactivarlo, no toca los meses pagados. El plan
    nuevo puede ser otro. _(crítico)_ (HU-19)
41. **[c] Fuera las aperturas.** La migración borra `aperturas_inscripcion` y la clave `diasPrioridadRenovacion`. `GET` y `PUT
    /api/inscripciones/aperturas…` y `GET …/inscripcion/meses` responden 404; enviar `diasPrioridadRenovacion` en la configuración,
    400. La sección «Inscripción anticipada» y el campo de días de prioridad desaparecen. `diasPorVencer` sigue. La vigencia de las
    clases (D-40, puntos 4 y 5) no cambia. _(crítico las rutas; prueba obligatoria la web)_ (D-43 punto 6)

#### Meses ya pagados: horario, nivel, cierres y liberar

42. **[c] Cambiar el horario de un mes futuro.** Se puede cambiar cualquier matrícula del alumno desde M, `VIGENTE` o en
    verificación. El cuerpo suma `aplicarA`: `SOLO_ESTE_MES` (por defecto) o `DESDE_ESTE_MES` (ese mes y todos los siguientes ya
    registrados, de cualquier cobro) (P-5). Es todo o nada: si el horario no vale en el plan de uno de esos meses, `SELECCION_NO_VALIDA`; si
    falta cupo en uno, `SIN_CUPO` con sus meses. No cambia el dinero, las clases ni los pagos. Audita una vez por matrícula. La
    respuesta trae `mesesCambiados`. _(crítico)_ (HU-03, RN-08, RN-22)
43. **[c] Cambiar de nivel con meses pagados.** Al aprobar una recomendación (013) o cambiar el nivel directamente (029), las filas
    del horario de las matrículas **posteriores** a M pasan al nivel nuevo, con `nivel_desde`; las de M siguen la regla de hoy
    (038, criterio 13) (P-5). No pide cupo, porque no cambia la hora. El alumno queda en la clase del nivel nuevo de su misma hora, o «Sin entrenador
    asignado». Vale aunque el plan pagado no sea del nivel nuevo: al renovar sí se exige. No recupera dos veces un mismo cierre
    (038, criterio 13 b). _(crítico)_ (HU-21, HU-19)
44. **[c] Cierres en meses futuros.** Un cierre de cualquier mes futuro afecta a sus matrículas y a los titulares de la clase
    cerrada que aún no la tienen, con la regla del criterio 30 b de 038 extendida de M+1 a todo mes posterior a M. Asignar la
    recuperación exige lugar contando las reservas de ese mes. Un titular que renueva una racha no recibe `SIN_CUPO` por los
    afectados de un cierre en su propio (d, h). La recuperación agendada y «otro horario» usan las mismas reservas. _(crítico)_
    (RN-33, P-1 de 038)
45. **[c] Liberar meses pagados.** `POST /api/alumnos/{id}/meses-pagados/liberacion` con `{ desde, motivo }` (P-4): el administrador
    (`EXCEPCIONES_ADMINISTRADOR`) deja `CANCELADA` cada matrícula `VIGENTE` desde el mes `desde`, que debe ser posterior a M (400 si
    no). El lugar se libera en esos meses y en los siguientes: tampoco queda apartado como reserva, aunque M siga
    pagado, hasta que vuelva a renovar. El pago, el ticket, la caja y los reportes de dinero no cambian: si se devuelve dinero,
    es un egreso aparte. Los meses en verificación no se tocan. Repetirlo: 200 con `mesesLiberados: []`, sin escribir ni auditar.
    Sin ningún mes pagado que liberar, 409 `SIN_MESES_PAGADOS`. Auditoría `MESES_PAGADOS_LIBERADOS` con los meses y el motivo.
    Después, esos meses se pueden volver a renovar. La secretaria: 403. _(crítico)_
46. **[c] Pagado hasta.** `coberturaPagada(mesesPagados, hoy)` (pura) da `pagadoHasta` y `proximoInicio`. Con hoy 10/01/2027:
    enero a marzo pagados, `2027-03-31` y nulo; enero y marzo, `2027-01-31` y `2027-03-01`; solo marzo, nulo y `2027-03-01`; solo
    diciembre, `2026-12-31` y nulo. Un mes liberado o en verificación no cuenta. Lo muestran la oferta de la renovación, el
    listado de mensualidades (de quien ya sale en él: la 010b no lista a quien solo tiene meses futuros) y el panel del alumno («Pagado
    hasta el 31/03/2027»). Es lo que la 043 usará para contar los días
    desde `pagadoHasta` y no bloquear a quien espera su `proximoInicio`. _(prueba obligatoria)_ (D-43 punto 20)

#### Seguridad, web y cierre

47. **[c] Aislamiento.** Con A y B, el mismo DNI, las mismas horas y los mismos meses: el cupo, las reservas, los titulares, los
    meses elegibles, `pagadoHasta` y la liberación de A solo miran y escriben filas de A; un `planId`, un alumno, una matrícula o un
    cobro de B se comportan como uno que no existe; B no espera los bloqueos de A; `?academiaId=` no cambia nada. _(crítico)_ (D-23)
48. **[c] Permisos.** Renovar varios meses y cambiar el horario «en adelante», `ADMIN` y `SECRETARIA`; liberar, solo `ADMIN`. Un
    alumno o su apoderado no renueva, no cambia ni libera (D-14); el entrenador, tampoco. El Superadmin no entra (D-29). Las
    escrituras públicas siguen con sus límites por conexión. _(crítico)_ (sección 2.1)
49. **[c] Formulario.** En el paso del plan, después del plan: «¿Desde qué mes?» y «¿Cuántos meses?», con los que permite el plan, y
    el total: «3 meses · enero a marzo de 2027 · S/ 300». Con un solo mes posible, se muestra sin preguntar. Cambiar el mes o la
    cantidad vuelve a pedir las horas y conserva los días y la hora si siguen libres. Una hora sin cupo en algún mes sale desactivada
    con «Llena en febrero». El resumen repite el periodo y el total. El borrador pasa a la versión 4; las anteriores se descartan.
    _(prueba obligatoria)_ (HU-02)
50. **[c] Mensaje del día 15.** Sin sesión de recepción, M sale desactivado: «Diciembre ya no se puede elegir en línea: faltan dos
    semanas para que termine. Si quieres empezar en diciembre, comunícate con la secretaria al 987 654 321.»; del 22 en adelante,
    «falta una semana». Sin teléfono configurado, «comunícate con la academia». Con sesión de recepción se elige y dice «Precio
    completo del mes». Si el día 15 llega con el formulario abierto, el 409 vuelve al paso del plan sin perder lo escrito.
    _(prueba obligatoria)_ (D-43 punto 7)
51. **[c] Recepción.** «Renovar» pide mes, cantidad y ajuste, y muestra el total. La ficha y el listado dicen «Pagado hasta…».
    «Cambiar horario» lista todos los meses registrados y ofrece «Solo este mes» o «Este mes y los siguientes ya pagados».
    «Liberar meses» está solo para el administrador, avisa «No devuelve dinero ni cambia la caja» y pide el motivo. `SIN_CUPO` dice
    el día, la hora y los meses. _(prueba obligatoria)_
52. **[c] E2E.** a) Una persona se inscribe en línea de enero a marzo, sube su Yape, la secretaria aprueba, se ve un solo ticket y el
    panel dice «Pagado hasta el 31/03/2027». b) La secretaria renueva dos meses con una rebaja y el administrador la ve en R9.
    c) Un rechazo de varios meses deja el lugar para otra persona. Fechas relativas a hoy. _(prueba obligatoria)_
53. **[c] Semilla, carga y documentación.** `delfines` tiene un alumno con tres meses pagados y otro con un mes futuro. La corrida de
    la 026 se repite con la oferta de 12 meses y cumple sus metas. `docs/arquitectura.md`, la guía de uso y la de Windows.
    _(revisor)_

## Casos límite

- **Precio con céntimos y varios meses:** se redondea el total, no cada mes (criterio 1).
- **31 de enero y febrero:** una racha se cuenta por meses de calendario, no por 30 días.
- **Reserva hecha el último día del mes para M y siguientes:** vence a las 23:59:59.999 de ese día en todos los meses.
- **Aprobar un Yape cuando el primer mes ya terminó:** se aprueba como hoy (`mesTerminado`); los meses siguientes quedan vigentes y
  el cierre finaliza el pasado.
- **Prioridad que aparece tarde:** si un titular nace cuando el mes futuro ya está vendido (pagó diciembre el 28, o su plan
  termina y llega M+1), compite por lo que quede; nadie pierde lo ya comprado y nunca se pasa del cupo.
- **Horas cerradas o cupo rebajado con meses pagados:** nadie pierde su lugar; no entra nadie nuevo (038, criterio 19).
- **Clase con vigencia que termina dentro de la racha:** el alumno queda «Sin entrenador asignado» en los meses sin clase. Acortar
  la vigencia o desactivar una clase con inscritos en meses futuros sigue bloqueado (031a, 038).
- **Dos cobros seguidos del mismo alumno:** se ven como una sola cobertura (criterio 46) y cada uno conserva su ticket.
- **Un alumno `INACTIVO`:** no renueva (`ALUMNO_INACTIVO`), como hoy.
- **Rechazo de una racha que empieza en M+3:** se puede volver a pagar hasta el fin de ese mes, con cupo.

## Reglas de negocio aplicables

- **D-43:** precio fijo (10), sin códigos (11), ajuste por los dos roles y al renovar (13), meses futuros y hasta 12 con un solo
  pago, todo o nada (6), día 15 (7). **P5:** prioridad de quien tiene el mes en curso pagado. **P11:** todas las clases del plan.
  **P9** (043): lo asistido sin pagar se descontará de las clases del mes; por eso cada matrícula nace con las clases completas.
- **D-03:** el precio incluye IGV; el ajuste reemplaza al calculado; se redondea hacia arriba una vez, al final. Los pasos 2 y 4
  dejan de existir. Ejemplos vigentes: criterio 1.
- **D-04, D-39, RN-17:** ningún cobro sin la caja propia abierta; el Yape entra a la caja de quien lo verifica; una caja cerrada no
  se reabre. **RN-28:** en verificación, el lugar queda reservado sin límite de tiempo.
- **HU-19:** un cambio del plan no toca lo ya comprado. **RN-23:** lo no usado de cada mes se pierde al cerrar **ese** mes.
- **D-42 punto 2 y P2 de la 033:** R9 y R13 son solo del administrador.

## Contrato

| Método y ruta | Entrega | Cambio |
| --- | --- | --- |
| `GET /api/a/{nombreCorto}/inscripcion` | c | `?mes=&meses=`; `mesEnCurso`; `horas[].mesesSinCupo`; `planes[].meses` hasta M+12 |
| `POST …/inscripcion/cotizacion`, `POST …/inscripcion` | a, b, c | Sin `codigoDescuento` ni `esProporcional`; `periodo`; entra `meses` |
| `GET …/inscripcion/meses`, `…/inscripciones/aperturas` | c | Se eliminan |
| `/api/descuentos`, `/api/solicitudes/{id}/descuento` | a | Se eliminan |
| `POST /api/solicitudes/{id}/ajuste-monto` | a | También la secretaria |
| `…/alumnos/{id}/renovacion` (oferta, cotización, efectivo, comprobante) | a, b, c | `ajuste`; `periodo`; `mes` y `meses`; sin `ventana` |
| `GET /api/alumnos/{id}/horario`, `POST /api/matriculas/{id}/horario` | c | Todos los meses desde M; `aplicarA`; `mesesCambiados` |
| `POST /api/alumnos/{id}/meses-pagados/liberacion` | c | Nueva |
| `GET /api/pagos/pendientes`, `GET /api/pagos/{id}/ticket`, seguimiento, panel de solicitudes | a, b | Sin `descuento`; `periodo` |
| `GET /api/reportes/ajustes-de-monto` (y `/xlsx`, `/pdf`) | a | Reemplaza a `reportes/descuentos` |
| R1, R2, R8, `reportes/opciones` | a, b | `ajustes`, sin `codigo`; `periodo`; `ajustadores` |
| `GET /api/mensualidades`, panel del alumno | c | `pagadoHasta`, `proximoInicio` |

- **Códigos nuevos:** `MES_SOLO_EN_RECEPCION`, `SIN_MESES_PAGADOS` (409). **Desaparecen:** `DESCUENTO_NO_APLICABLE` y los de
  aperturas. `SIN_CUPO` suma `meses` en cada hora de una racha; `PLAN_NO_DISPONIBLE` y `MENSUALIDAD_YA_REGISTRADA`,
  `detalles.meses`.
- **Permisos:** `CREAR_CODIGOS_DESCUENTO` sale; `EXCEPCIONES_ADMINISTRADOR` entra (`ADMIN`); `AJUSTAR_MONTO_COBRO` suma `SECRETARIA`.
- **Correos:** los de hoy, con el periodo. **Eventos:** ninguno.

## Cambios al modelo de datos

- **039a:** se borra `descuentos` y `tipo_descuento`; `matriculas` pierde las tres columnas del descuento, `es_proporcional` y
  `clases_por_mes_plan`, y gana `ajustado_por` y `ajustado_en`.
- **039b:** tabla `cobros`: `id`, `academia_id`, `alumno_id`, `plan_id`, `solicitud_id` (nula en una renovación), `anio`, `mes` (el
  primero), `meses`, `precio_plan`, `monto_calculado`, `monto_ajustado`, `motivo_ajuste`, `ajustado_por`, `ajustado_en`, `creado_en`,
  `actualizado_en`. `matriculas` gana `cobro_id` (obligatorio) y pierde `solicitud_id`, `precio_plan`, `monto_calculado` y las del
  ajuste. `pagos.cobro_id` reemplaza a `matricula_id`.
- **039c:** se borra `aperturas_inscripcion` y la clave `diasPrioridadRenovacion` de `configuraciones`. `matriculas` gana `liberada_en`
  (nula; solo en una `CANCELADA` por «Liberar meses»).
- El sistema no está lanzado: las migraciones a y b no convierten datos y se detienen si hay matrículas, con «Recrea la base de
  desarrollo» (DT-9).

## Fuera de alcance

- Los avisos, el bloqueo de la cuenta y la asistencia sin pago (043); el reporte de inscripciones en línea (044).
- Clases extra, varias asistencias por día y pasar clases al mes siguiente (D-43 punto 15).
- Rebaja automática por pagar varios meses o por hermanos: es un ajuste a mano.
- Pagar en partes, pagar un cobro con dos métodos o devolver dinero desde el sistema.
- Un plan o un horario distinto por mes dentro de una misma racha: se cambia después o se registran dos renovaciones.
- Repartir en los reportes un ingreso de varios meses entre sus meses.
- Que el alumno renueve o pague desde su panel (D-14). Renovar en línea.
- Una vista de la ocupación de meses futuros: el cupo se ve al inscribir y al renovar.
- Un tope para las rebajas de la secretaria: D-43 no lo pide; el control es R9.

## Impacto en especificaciones anteriores

- **005, 010, 010d:** se retira el cobro proporcional (8 a 10 de 005; 5 y 21 de 010) y la ventana (3 de 010; 1, 2, 4 y 17 de 010d).
  **007, 023:** pago por cobro; ajuste de los dos roles (criterio 8 de 007). **008:** qué matrícula muestra el carnet.
- **009, 010b:** la falta y el cierre pasan por el cobro; activo con cualquier mes pagado desde M. **010c, 013, 029:** meses futuros;
  una recomendación aprobada ya cambia filas de meses futuros (20 de 013).
- **011:** `pagadoHasta`. **015:** se retira entera. **016, 020, 026:** solo siembras y listas.
- **017b, 018b, 038 (22 y 30 b):** reservas de todo mes futuro. Se cierra el riesgo F3 de la ronda 3 de la 038 (cierres de M+2 en
  adelante). **038 (44, 48 a 50):** meses del formulario y borrador.
- **031b:** se retira entera. **031a:** sigue. **032:** sin cambios de forma.
- **033 (16, 19, 20, 22, 23, 27, 29, 30, 40), 034b (1 y 27):** R1, R9, periodo y permiso de R13.
- **037:** el comentario de hermanos queda; se cierra la deuda F1 y F2. **040:** el efectivo de un cobro sigue siendo de soles
  enteros y un pago de varios meses es un solo movimiento.

## Pruebas protegidas que cambian

D-43 autoriza retirarlas o reescribirlas, en commits propios «Pruebas protegidas (039a|039b|039c): …», antes del código y con su
motivo. Unos 147 archivos de `backend/test` nombran `matricula_id`, `solicitud_id` o `monto_calculado`, pero solo 13 (9 de ellos
utilidades) y 12 de `e2e` insertan pagos o matrículas a mano. La lista exacta la confirma el test-writer; si falla otra regla,
para y avisa.

| Grupo (archivos) | Entrega | Qué se hace |
| --- | --- | --- |
| `descuentos` (11), `descuentos-extra` (1), `semilla-descuentos`, `utilidades/escenario-descuentos`; en contratos `descuentos-protegido` y `descuentos`; en web `Descuentos`, `InscripcionCodigo`, `RenovarConCodigo`, `CodigoDeDescuento`, `DescuentoEnPagos`, `SeguimientoDescuento`; `e2e/pruebas/descuentos` | a | Se retiran. Quedan cubiertas por el criterio 7 |
| `matriculas/dominio/cobro-protegido` y `monto-cotizado-protegido`, `pagos/dominio/total-descuento-protegido`, `utilidades/total-de-referencia` | a | Se reemplazan por la tabla del criterio 1 |
| `inscripciones` (`cotizacion`, `envio-monto`, `envio-correcto`, `monto-cotizado-ronda1`, `mes-siguiente-cotizacion`, `seguimiento*`, `orden-409`), `mensualidades/renovacion-cotizacion`, `-efectivo`, `-comprobante`, `-orden-errores` | a | Montos y clases de precio fijo; sin `esProporcional` |
| `permisos` de contratos, `pagos/permisos`, `reportes*/permisos-033b` y `-034b`, `reportes-034b` (utilidad) | a | La secretaria ajusta; R13 con su permiso. Las que cuentan 29 filas no cambian |
| `reportes` (`descuentos-obligatoria-033b`, `filtros-obligatoria`, `opciones`, `aislamiento*`, `rls*`, `archivos-033b`, `datos-sensibles-033b`), `reportes-asistencia/excepciones-obligatoria` | a, b | R9 y R1 con ajustes; después, periodo |
| `inscripciones/tablas`, `checks`, `rls-llaves`, `privilegios`; `pagos/tablas`, `checks-indices`, `rls-llaves`, `privilegios`; `mensualidades/renovacion-modelo`; `clases-particulares/modelo-pagos`; `privilegios-app`; `scripts/test/rol-app-ronda3` y `migraciones` | a, b, c | Listas exactas de tablas, columnas, llaves y privilegios |
| Utilidades que siembran matrículas o pagos en `backend/test` (9) y `e2e` (12), y `backend/carga` | a, b | Siembran cobro y matrículas; la firma no cambia, así que las pruebas que las usan no se tocan |
| `pagos` (43) y `pagos-recepcion` (10) que leen `matricula_id`; `ticket`, `verificacion-bandeja*`, `panel-pagos`; `asistencia/faltas-*` | b | Solo la lectura de la base y `periodo` |
| `aperturas-inscripcion` (10), contratos `inscripcion-031b-protegido`, web `Aperturas`, `utilidades/aperturas-inscripcion` | c | Se retiran. `prioridad-d06`, `ultimo-cupo` y `renovacion-anticipada` renacen como criterios 32, 36 y 39 |
| `inscripciones/mes-siguiente-*` (14), `planes-publicos-038c`, contratos `inscripcion-010d-protegido`, `mensualidades/renovacion-mes-ventana`, `configuracion/*` | c | Meses elegibles y `meses`; sin ventana ni días de prioridad |
| `mensualidades/horario-*`, `renovacion-prioridad*`, `cupos-por-hora/ocupacion`, `ronda1-` y `ronda2-…` (titulares), `cambio-nivel`, `dia-y-hora/escrituras` | c | Meses futuros; las reglas de M y M+1 deben seguir pasando sin cambios |

## Riesgos aceptados

- **Un anónimo puede retener más:** una solicitud sin pagar puede ocupar 12 meses por 24 horas. Lo limitan 5 solicitudes por
  conexión, los límites públicos y que recepción puede cancelarlas. Se acepta: pedir pago antes de reservar rompería D-05.
- **Meses lejanos casi sin cupo para nuevos:** con planes sin fecha de fin, cada alumno al día aparta todos los meses (P5). Es lo
  decidido; recepción lo ve como «Llena».
- **La secretaria rebaja sin tope:** queda en la auditoría, en R9 y en R13, que solo ve el administrador.
- **Mucho código y muchas pruebas a la vez:** lo limitan las tres entregas, las utilidades que conservan su firma y la revisión del
  orquestador con `git diff`.
- **Recuperaciones de un cierre y cupo:** quien se inscribe después en la clase cerrada sigue pudiendo pasar del cupo en esa sola
  fecha (038).
- **Quien se inscribe a fin de mes no puede recuperar antes del día 1:** es la regla de la 018 hasta el punto 15 de D-43.

## Decisiones

Técnicas, con su alternativa, en `plan.md` (DT-1 a DT-14). Las que afectan lo que se ve:

- El ingreso de varios meses cuenta entero el día en que se cobra: la caja tiene que cuadrar con lo que entró.
- R9 sigue siendo solo del administrador, como decidió Bryan en la P2 de la 033; ahora sirve para ver las rebajas de la secretaria.
- El plazo para volver a pagar un rechazo y para la reserva sale del primer mes de la racha.
- La opción de días de prioridad desaparece de Configuración: con P5 el lugar está apartado siempre, no solo los últimos días.

## Preguntas resueltas

Bryan aprobó las seis propuestas el 23/12/2026. No quedan preguntas abiertas.

- **P-1. Un alumno tiene el mes pagado y su plan termina este mes (por ejemplo, el de verano). ¿Le guardamos su hora el mes
  siguiente para que renueve con otro plan?** Propuesta: sí, solo el mes siguiente; más adelante, solo si su plan sigue vigente.
  Porque hoy ya es así, y sin esto un alumno al día perdería su hora solo porque terminó la promoción. (Criterio 33 a.)
- **P-2. Si un alumno ya pagó meses con otra hora (enero a las 7 y febrero a las 8), ¿qué hora le guardamos después?** Propuesta: la
  del último mes que pagó (las 8), porque es la que va a seguir usando. (Criterio 33 b.)
- **P-3. ¿Hasta qué mes se puede inscribir o pagar por adelantado?** Propuesta: hasta 12 meses después del mes en curso. Alcanza para
  pagar el año completo y evita que alguien reserve por error un mes de dentro de varios años. (Criterio 28.)
- **P-4. Si alguien pagó varios meses y se retira, ¿qué hacemos con los que faltan?** Propuesta: el administrador puede «Liberar
  meses», con motivo, y su lugar queda para otra persona. El sistema no devuelve dinero: si tú lo devuelves, se registra como un
  egreso. Porque el pago y la caja ya cerrada no se pueden cambiar, pero el lugar no debería quedar vacío meses. (Criterio 45.)
- **P-5. Si un alumno con varios meses pagados cambia de hora o de nivel, ¿vale también para los meses siguientes?** Propuesta: en el
  horario, la secretaria elige «Solo este mes» o «Este mes y los siguientes»; en el nivel, los meses siguientes pasan solos al
  nivel nuevo. Así no hay que cambiarlos uno por uno ni queda en la clase del nivel anterior. (Criterios 42 y 43.)
- **P-6. Si a fin de mes ya no queda ni una clase de su horario, ¿se puede inscribir igual en ese mes?** Propuesta: no; el sistema
  pide elegir el mes siguiente, porque pagaría un mes entero sin poder venir ni una vez. Con una sola clase por delante, sí se
  puede, al precio completo. (Criterio 5.)

## Cambios de la 045a (impacto)

- **Riesgo «quien se inscribe a fin de mes no puede recuperar antes del día 1»:** la 045a lo cierra. La secretaria le asigna clases extra del mes en las fechas que faltan (045a, criterio 5). Ver la [045](../045-clases-extra/spec.md).
