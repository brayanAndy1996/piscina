# 033 · Reportes de dinero y exportación a Excel y PDF

- **Historias y requerimientos:** HU-28 (ingresos de cada día); HU-29 (reportes de ingresos filtrables por fechas, método,
  concepto, plan, secretaria y código de descuento, exportables a Excel y PDF); RNF-11 (exportación a `.xlsx` y PDF);
  sección 10 (R1, R2, R3, R8, R9 y R14, «todos los reportes son exportables a Excel y PDF y tienen filtros por rango de
  fechas»); sección 2.1 (matriz: «Ver reportes financieros», administrador sí y secretaria «Parcial (su caja)»; «Registrar
  pagos a entrenadores», solo el administrador; «Ver sus pagos recibidos», solo el entrenador); HU-10 y HU-34 (descuentos);
  HU-27 (cierre); HU-39 y RN-31 (pagos a entrenadores); RNF-05 y Ley 29733. D-03, D-04, D-23, D-29, D-35, D-39 y **D-42**
  (puntos 1, 2 y 7). P1 de la [032](../032-dashboard/spec.md#preguntas-resueltas) (los egresos y el neto van en la 033).
- **Reutiliza, sin cambiar su comportamiento:** [006b](../006-caja/spec.md) (historial y PDF del cierre, `textoParaPdf`, la
  cola del PDF), [030b](../030-caja-por-turnos/spec.md) (resumen del día, `condicionDeAlcance`), [032](../032-dashboard/spec.md)
  (`alcanceDeCajas`, lectura `REPEATABLE READ`), [007](../007-pagos/spec.md) (bandeja y estados del pago),
  [015](../015-codigos-descuento/spec.md) (`totalACobrar`, `montoDescontado`), [019](../019-pagos-entrenadores/spec.md) (pagos a
  entrenadores).
- **Ruta crítica:** en parte. Son críticos los permisos (la secretaria solo ve su caja; el Superadmin nada, D-29), el
  aislamiento entre academias (D-23), los datos personales en las respuestas y en los archivos, el cuadre de los montos con
  la caja (con `Decimal`) y que los archivos no se guarden ni se mezclen entre academias. Los reportes como tales están
  fuera de la ruta crítica según `CLAUDE.md` («reportes y exportaciones»).
- **Entregas (D-31):** **033a**, la base común (acceso, rango, exportación a Excel y PDF, opciones de filtro) con R1, R2 y
  R3 (criterios 1 a 7, 9 a 26, 32 a 40 y 41 a 45 para esos tres); **033b**, R8, R9 y R14 (criterios 8, 27 a 31 y 41 a 45
  para esos tres). Cada entrega tiene su PR y hasta 3 rondas de ataque.
- **Estado:** aprobada (20/12/2026). Bryan aprobó las dos entregas (033a y 033b) y las propuestas de P1 a P6.

## Objetivo

El administrador necesita analizar el dinero de la academia por periodos y llevárselo en un archivo: cuánto entró por día,
semana y mes, por método y por concepto, cuánto se descontó con códigos, cómo cerró cada caja, qué Yape o transferencias
siguen sin verificar o se rechazaron y cuánto se pagó a los entrenadores. La secretaria necesita lo mismo, pero solo de su
propia caja. Esta historia agrega una pantalla «Reportes» con seis reportes de dinero (R1, R2, R3, R8, R9 y R14), cada uno
con su filtro de fechas, y la base de exportación a Excel y PDF que reutilizarán la 034 y la 036. Las cifras cuadran con
Cajas del día, el historial de caja, la bandeja de pagos, los códigos de descuento y los pagos a entrenadores.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Permisos y alcance (1 a 4, 7, 8 y 40):** los reportes muestran dinero de todas las cajas; la secretaria solo puede ver
  el de su caja (2.1, D-42 punto 2), el entrenador y el alumno nada, y el Superadmin nada (D-29).
- **Aislamiento entre academias (5 y 6):** son lecturas de rangos largos y agregados; un filtro olvidado mezclaría dinero
  de otra academia sin que nadie lo note. Se exige en la API y en la RLS (D-23).
- **Datos personales (9 y 35):** las respuestas y los archivos salen de la academia (se envían, se imprimen); no pueden
  llevar DNI, datos médicos, del apoderado ni de contacto (RNF-05, Ley 29733).
- **Montos que cuadran con la caja (21, 23, 25 y 34):** un reporte de dinero que no cuadra con la caja hace desconfiar de
  la caja. Se calcula con `Decimal` y se compara con el resumen del día y el historial.
- **Archivos exportados (36 a 38):** se arman en memoria, nunca se guardan, no se sirven a otra persona ni a otra academia, y
  una academia no puede dejar sin exportar a las demás.

Llevan _(prueba obligatoria)_, sin ser críticos: 10 a 20, 22, 24, 26 a 33 y 39 (cálculos, rangos y formatos) y 41 a 44
(web). El 45 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [032](../032-dashboard/spec.md#definiciones) («ahora», hoy, ingresos de una caja) y
las de la [030](../030-caja-por-turnos/spec.md) (la caja de una persona, el ajuste). Además:

- **Hoy:** `hoyEnLima(RELOJ.ahora())`, `AAAA-MM-DD`. Nada depende de la zona del servidor ni de la de la base.
- **Fecha de una caja:** la de Lima de su apertura (`cajas.fecha`, 030). Todo movimiento pertenece a la fecha de su caja.
- **Rango:** `desde` y `hasta`, `AAAA-MM-DD`, los dos incluidos. En R14, meses `AAAA-MM` (el periodo que se paga, 019).
- **Alcance de quien lee:** `alcanceDeCajas(rol)` (032, DT-1): `TODO` (el administrador), `SU_CAJA` (la secretaria) o
  `NADA` (cualquier otro: falla cerrada).
- **Cajas visibles:** con `TODO`, todas las de la academia; con `SU_CAJA`, las que la persona abrió o cerró
  (`condicionDeAlcance`, la misma del historial y del resumen del día).
- **Persona de una caja:** quien la abrió (`cajas.abierta_por`). Desde la 030 cada cobro entra a la caja de quien cobra o
  verifica (D-39), así que es «la secretaria que cobró» de HU-29. Puede ser un administrador.
- **Ingreso:** un movimiento `INGRESO` de una caja: un cobro de inscripción, mensualidad o clase particular (en efectivo, o
  Yape o transferencia ya verificados, D-04) o un ajuste de ingreso del administrador (030).
- **Egreso:** un movimiento `EGRESO` (siempre en efectivo): egreso menor, pago a entrenador desde caja o ajuste de egreso.
- **Concepto:** `INSCRIPCION`, `MENSUALIDAD`, `CLASE_PARTICULAR`, `AJUSTE` (ingresos) y `EGRESO_MENOR`, `PAGO_ENTRENADOR`,
  `AJUSTE` (egresos), los de `movimientos_caja`.
- **Plan y código de un ingreso:** los de la matrícula de su pago (`pagos.matricula_id` → `matriculas.plan_id` y
  `matriculas.descuento_id`). Un cobro de clase particular y un ajuste no tienen plan ni código.
- **Monto descontado de un ingreso:** `montoDescontado` de la 015 con los datos guardados en la matrícula: total sin
  descuento menos total cobrado, en soles enteros (D-03). Sin código, cero.
- **Semana:** de lunes a domingo, recortada al rango. **Mes:** el mes calendario, recortado al rango.
- **Filas de detalle:** las filas de la lista principal de un reporte: los cobros de R2, las cajas de R3, los pagos de R8,
  los usos de R9 y los pagos de R14. R1 no tiene lista: sus filas son días, semanas y meses.
- **Tope de filas:** 5 000 filas de detalle por consulta (P4).

## Criterios de aceptación

Vocabulario: A y B son dos academias activas; AD es un administrador de A; S y S2 son secretarias de A; E un entrenador de
A; AL un alumno de A; ADB un administrador de B. «Un reporte» es cualquiera de las rutas de la tabla del criterio 1, en JSON
o en sus exportaciones (`/xlsx` y `/pdf`), salvo que el criterio diga otra cosa. Los montos viajan como texto con dos
decimales (`montoDeLecturaSchema`) y se suman con `Decimal`, nunca con `number`.

### A. Acceso, alcance y aislamiento

1. **Quién ve cada reporte.** Con `GET`:

   | Reporte | Ruta (`/api/reportes/…`) | AD (`TODO`) | S (`SU_CAJA`) | E, AL |
   | --- | --- | --- | --- | --- |
   | R1 Ingresos y finanzas | `ingresos` | todo | sus cajas | 403 |
   | R2 Ingresos diarios | `ingresos-diarios` | todo | sus cajas | 403 |
   | R3 Cierres de caja | `cierres-caja` | todo | sus cajas | 403 |
   | R8 Pagos por Yape y transferencia | `pagos-yape-transferencia` | todo | criterio 8 | 403 |
   | R9 Uso de descuentos | `descuentos` | todo | 403 (P2) | 403 |
   | R14 Pagos a entrenadores | `pagos-entrenadores` | todo | 403 | 403 |
   | Opciones de filtro | `opciones` | criterio 40 | criterio 40 | 403 |

   Cada reporte tiene además `/{reporte}/xlsx` y `/{reporte}/pdf`, con las mismas reglas. Sin sesión, o solo con la cookie
   del Superadmin (`aq_plataforma`), 401 `NO_AUTENTICADO`; con la academia suspendida, 403 `ACADEMIA_SUSPENDIDA`; con el
   cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`. El entrenador sigue viendo sus pagos en «Mis pagos»
   (019), sin cambios. _(crítico)_ (2.1, D-42 punto 2, D-29)
2. **Orden de las comprobaciones.** Sesión → academia activa → cambio obligatorio → permiso `VER_REPORTES_FINANCIEROS` →
   alcance (R9 y R14 exigen `TODO`; los demás, `TODO` o `SU_CAJA`) → parámetros → persona propia (criterio 7) → lectura.
   Un 403 va antes que un 400 aunque la dirección traiga parámetros inválidos, y ninguna respuesta de error lee cajas,
   pagos ni matrículas. `HEAD` responde 404, y `POST`, `PUT`, `PATCH` y `DELETE` en estas rutas, 404, como una ruta que no
   existe (`/reportes` en `PREFIJOS_SIN_HEAD`). Todas las respuestas, también las de error y las de archivo, llevan
   `Cache-Control: no-store`. Ningún reporte escribe, audita ni toma bloqueos de filas (P5). _(crítico)_
3. **El alcance sale de la matriz.** Las rutas deciden con `alcanceDeCajas(rol)`, no con el nombre del rol: una celda
   distinta de `TODO` y `SU_CAJA` responde 403 `SIN_PERMISO`. `MATRIZ_PERMISOS` no cambia. Si algún día la secretaria
   tuviera `TODO`, vería lo mismo que el administrador. _(crítico)_ (DT-2)
4. **La academia sale de la sesión.** Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`,
   un parámetro inventado, uno repetido (`?desde=…&desde=…`) o uno con forma inválida responden 400 `SOLICITUD_INVALIDA`
   con el campo, sin leer nada. _(crítico)_ (D-23)
5. **Cada academia ve solo lo suyo.** Con A y B sembradas de modo que cada cifra de B sea distinta de cero y de la de A
   (cajas abiertas y cerradas con ingresos por los tres métodos, egresos, ajustes, pagos pendientes y rechazados, usos de
   códigos con el mismo texto de código en A y en B, pagos a entrenadores), AD recibe solo cifras y filas de A y ADB solo
   las de B, en JSON y en los archivos. Un `planId`, `personaId`, `entrenadorId` o `codigo` de B usado por AD da el
   reporte de A con ese filtro: sin filas y en cero, igual que un id que no existe (no es un 404 ni un 400 que delate que
   existe en otra academia). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD. _(crítico)_ (D-23)
6. **Dos capas: filtro y RLS.** Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con
   el rol de la API (RLS forzada); cada tabla de cada consulta (también en `JOIN` y subconsultas) lleva `academia_id =
   tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una transacción abierta para A cuyo
   `academiaId` se cambió a B, no devuelven ninguna fila de B (cifras en cero, listas vacías). Ninguna lectura usa el
   cliente del dueño de la base ni `$queryRawUnsafe`. _(crítico)_ (D-23)
7. **La secretaria solo ve su caja (R1, R2 y R3).** Con cajas de S, S2 y AD en el rango, cada una con ingresos, egresos y
   cierre:
   - a) S solo recibe cifras y filas de sus cajas visibles: las que abrió o cerró, igual que en el historial y en el resumen
     del día (`condicionDeAlcance`). Nada de las cajas de S2 o de AD en las que S no intervino (tampoco un ajuste de AD que
     corrige una caja de S: está en la caja de AD). Una caja que abrió S2 (o AD) y cerró S sí es visible para S, completa:
     con la persona de la caja, sus cobros y sus montos, como ya la ve en el historial (por ejemplo, las cajas compartidas de
     antes de la 030). Limitarlo a las que abrió rompería el cuadre del criterio 21 a. (Aclarado en el ataque ronda 1 de 033a,
     sin cambiar el comportamiento);
   - b) sin `personaId`, el resultado es el de sus cajas; con `personaId` igual a su propio id, el mismo (detalle en e);
   - c) con `personaId` de S2, de AD, de B o inventado (con forma de UUID), 403 `SIN_PERMISO` antes de leer, el mismo para
     todos;
   - d) lo mismo vale para `/xlsx` y `/pdf`: el archivo de S no tiene datos de otra persona;
   - e) con `personaId` igual a su propio id, escrito en minúsculas, en MAYÚSCULAS o mezclado, S obtiene exactamente lo mismo
     que sin el filtro en R1, R2 y R3, en JSON, Excel y PDF (salvo `filtros.personaId`, que se devuelve): incluidas las cajas
     que solo cerró. Ejemplo: una caja de S2 del 05/11 con 77.70 en efectivo, cerrada por S, y una caja de S del 06/11 con
     10.00 por Yape; R1 de S da 87.70 con y sin `personaId=S`, R3 lista las 2 cajas en los dos casos, y R1 del 05/11 con
     `personaId=S` da 77.70, igual que `totales.ingresos` de su resumen del día de esa fecha (21 a). Con `SU_CAJA`, el alcance
     ya limita a sus cajas visibles: el filtro por persona no se aplica además a las lecturas. Ningún id propio da 403.
     _(crítico)_ (Ataque ronda 1 (033a), F1 y F2)

   _(crítico)_ (2.1 «Parcial (su caja)», D-39 punto 6, D-42 punto 2)
8. **R8 para la secretaria (P1).** S ve todos los pagos `PENDIENTE_VERIFICACION` de la academia (los mismos que ya ve en su
   bandeja, criterio 45 de 007) y solo los `RECHAZADO` que rechazó ella (`verificado_por` = S). Los rechazados por S2 o por
   AD no aparecen ni suman, en JSON ni en los archivos. AD ve todos. _(crítico)_ (2.1, D-42 punto 2; P1) (entrega 033b)
9. **Sin datos personales sensibles.** Las respuestas cumplen su esquema estricto (sección «Contrato»). De un alumno o
   cliente solo llevan nombres y apellidos (D-35); de una persona del personal, nombres y apellidos. No llevan DNI (P3),
   fecha de nacimiento, edad, sexo, correo, teléfono, dirección, datos médicos, datos del apoderado, contacto de emergencia,
   IP, clave o imagen del comprobante, token de seguimiento ni el número de operación normalizado. Los archivos llevan solo
   lo que lleva el JSON, sin ids internos (criterio 35). _(crítico)_ (RNF-05, Ley 29733, D-35)

### B. Rango, fechas y reglas comunes

10. **Rango de fechas.** R1, R2, R3, R8 y R9 reciben `desde` y `hasta` opcionales (`AAAA-MM-DD`):
    - a) sin `hasta`, es hoy; sin `desde`, es el día 1 del mes de `hasta` (en R2, `desde` es igual a `hasta`);
    - b) `desde` posterior a `hasta`: 400 en `desde` («La fecha inicial no puede ser posterior a la final.»); `hasta`
      posterior a hoy: 400 en `hasta`; una fecha anterior a `2000-01-01` o que no existe (`2026-02-30`): 400 en su campo;
    - c) **tope de 12 meses** (D-42 punto 7): `hasta` puede ser como mucho `desde` + 12 meses − 1 día (sumar meses con
      `date-fns`, que ajusta al último día del mes). Del `2026-01-01` vale hasta el `2026-12-31` y el `2027-01-01` es 400 en
      `desde` («El periodo no puede pasar de 12 meses. Consulta o exporta en partes.»); del `2026-01-31` vale hasta el
      `2027-01-30`;
    - d) R14 recibe `desde` y `hasta` como meses (`AAAA-MM`): sin `hasta`, el mes de hoy; sin `desde`, igual a `hasta`; como
      mucho 12 meses contando los dos (`2026-01` a `2026-12` vale; `2026-01` a `2027-01`, 400); `hasta` posterior al mes de
      hoy, 400; anterior a `2000-01`, 400.

    La respuesta trae siempre el rango aplicado. _(prueba obligatoria)_ (D-42 punto 7, sección 10)
11. **Fechas en Lima.** Todo «hoy», el día de cada movimiento, la semana y el mes se calculan en America/Lima, también con
    el proceso en `TZ=Asia/Tokyo` y en `TZ=UTC`. Casos: con «ahora» el 01/01/2027 a las 00:00 de Lima (05:00 UTC), hoy es
    `2027-01-01` y `hasta=2027-01-01` vale; con «ahora» el 31/12/2026 a las 21:00 de Lima (02:00 UTC del 01/01), `hasta=
    2027-01-01` es 400 (futuro). Las horas que se muestran (`hora`, `enviadoEn`, `abiertaEn`, `cerradoEn`) son de Lima.
    _(prueba obligatoria)_
12. **Tope de filas.** Si un reporte tendría más de 5 000 filas de detalle, responde 422 `REPORTE_DEMASIADO_GRANDE` («El
    reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.») con `detalles: { tope: 5000 }`,
    en JSON y en las exportaciones, sin armar ningún archivo. Con 5 000 exactas, responde 200. Nunca se corta en silencio.
    _(prueba obligatoria)_ (P4)
13. **Rango sin datos.** Un rango sin movimientos (o una academia recién creada) responde 200 con los montos en `"0.00"`,
    las cantidades en 0 y las listas vacías (R1 conserva sus días, semanas y meses en cero). El Excel y el PDF se generan
    igual, con el encabezado y la línea «Sin datos en el periodo». Nunca un 404 ni un 500. _(prueba obligatoria)_
14. **Una foto de la base, sin bloqueos.** Cada reporte lee en una sola transacción `REPEATABLE READ`, sin `FOR UPDATE` ni
    `FOR SHARE`: con otra transacción que tiene bloqueada una caja abierta de A, el reporte responde sin esperar. Un pago
    que se aprueba mientras se arma R8 aparece como pendiente o no aparece, nunca a medias. _(prueba obligatoria)_
15. **Respuesta común.** Todo reporte trae `reporte` (su nombre), `desde`, `hasta`, `generadoEn` (el «ahora» de la lectura,
    ISO 8601), `alcance` (`TODO` o `SU_CAJA`) y `filtros`: los filtros aplicados, ya validados y normalizados (el código como en la
    015, en mayúsculas y sin espacios ni guiones; el `personaId` en minúsculas). Un plan, una persona o un código que no
    existe en la academia no se devuelve, igual que en el criterio 5; `filtros` es `null` si no queda ninguno. El encabezado
    de los archivos muestra los filtros ya resueltos y validados, con nombres en lugar de ids (criterio 33).
    _(prueba obligatoria)_

### C. R1 · Ingresos y finanzas (033a)

16. **Qué entra.** Los ingresos de las cajas visibles cuya fecha está en el rango, abiertas o cerradas, que cumplen todos
    los filtros a la vez:
    - `metodo` (`EFECTIVO`, `YAPE` o `TRANSFERENCIA`);
    - `concepto` (uno de los de «Definiciones»);
    - `planId`: solo los ingresos cuya matrícula es de ese plan (un cobro de clase particular o un ajuste no entra);
    - `personaId`: solo los de las cajas de esa persona (criterio 7 para la secretaria);
    - `codigo` (texto del código, se normaliza como en la 015: mayúsculas, sin espacios): solo los ingresos cuya matrícula
      usó ese código.

    Un pago `PENDIENTE_VERIFICACION` o `RECHAZADO` no tiene ingreso y no entra; un Yape enviado el 30 y verificado el 1
    entra el 1, en la caja de quien lo verificó (D-04, D-39). _(prueba obligatoria)_ (HU-29, sección 10)
17. **Totales por día, semana y mes.** `porDia` tiene una fila por cada día del rango (también los días en cero), con
    `efectivo`, `yape`, `transferencia`, `total` y `cantidad` de ingresos. `porSemana` agrupa de lunes a domingo, recortado al
    rango (`desde` y `hasta` de cada semana): del 01/12/2026 (martes) al 31/12/2026 son 01–06, 07–13, 14–20, 21–27 y 28–31.
    `porMes` agrupa por mes calendario recortado (del 15/01 al 10/03: 15–31 de enero, febrero completo y 01–10 de marzo). La
    suma de los días, la de las semanas y la de los meses son iguales al total, por método y en total. _(prueba
    obligatoria)_ (sección 10)
18. **Desglose por método y concepto.** `ingresos.total` trae los tres métodos, `total` y `cantidad`; `ingresos.porConcepto`
    trae una fila por concepto de ingreso (`INSCRIPCION`, `MENSUALIDAD`, `CLASE_PARTICULAR`, `AJUSTE`, siempre los cuatro y
    en ese orden) con los tres métodos, `total` y `cantidad`. La suma de los conceptos es el total. _(prueba obligatoria)_
19. **Descuentos otorgados.** `descuentos` trae, de los ingresos que entraron y tienen código: `cantidad`, `totalSinDescuento`,
    `montoDescontado` y `totalCobrado` (la suma de sus montos), con `montoDescontado` = `totalSinDescuento` −
    `totalCobrado` y cada uno calculado con `totalACobrar` y `montoDescontado` de la 015 (un ajuste del administrador cuenta
    como base, D-03). Con un plan de S/ 100 de 12 clases, 5 clases y 10 %: total sin descuento 42, cobrado 38, descontado 4.
    _(prueba obligatoria)_ (HU-34, sección 10)
20. **Egresos y neto.** `egresos` trae `total` y `porConcepto` (`EGRESO_MENOR`, `PAGO_ENTRENADOR`, `AJUSTE`) de los egresos de
    las cajas visibles del rango que cumplen `personaId` y `concepto`; `neto` es `ingresos.total.total − egresos.total`, con
    signo. Si el filtro hace que los egresos no apliquen (`planId`, `codigo`, `metodo` distinto de `EFECTIVO`, o un `concepto`
    que solo es de ingreso), `egresos` y `neto` son `null`. Un `concepto=AJUSTE` cuenta los ajustes de ingreso y los de
    egreso. _(prueba obligatoria)_ (P1 de la 032)
21. **Cuadra con la caja.** En el mismo instante y sin filtros (o solo con `personaId`):
    - a) para cada día, la fila de `porDia` es igual a `totales.ingresos` de `GET /api/cajas/resumen-del-dia?fecha=` de la
      misma persona que lee (AD o S), por método;
    - b) el total del rango es igual a la suma de `totalIngresos` de las cajas de `GET /api/cajas?desde=&hasta=` (historial)
      de quien lee, y a los ingresos de R3 con el mismo rango;
    - c) céntimos exactos: ingresos de `0.10` y `0.20` suman `"0.30"`; 5 000 ingresos de `0.01` suman `"50.00"`;
    - d) `egresos.total` es igual a la suma de `egresos.efectivo` del resumen del día de cada día del rango.

    _(crítico)_ (HU-27, HU-28, D-39)
22. **Filtros combinados.** `metodo=YAPE&concepto=MENSUALIDAD&planId=P` cuenta solo los ingresos que cumplen los tres; un
    `codigo` con minúsculas o espacios (`" verano26 "`) filtra igual que `VERANO26`; un `codigo` con caracteres fuera de
    `A`–`Z` y `0`–`9` o de largo fuera de 4 a 20 es 400. _(prueba obligatoria)_

### D. R2 · Ingresos diarios (033a)

23. **Los cobros con sus totales.** `cobros` lista cada ingreso del rango de las cajas visibles (con el filtro opcional
    `personaId`, criterio 7), ordenado por fecha de la caja, hora y número de movimiento, cada uno con `fecha` (la de su
    caja), `hora` (`HH:MM` de Lima), `persona` (la de la caja), `concepto`, `metodo`, `monto`, `alumno` (nombres y
    apellidos, o `null` en un ajuste), `plan` (nombre, o `null`), `mes` (`AAAA-MM` de la matrícula, o de la fecha de la clase
    particular, o `null`), `numeroOperacion` (el que escribió la persona en un Yape o una transferencia; si no, `null`) y
    `detalle` (el motivo de un ajuste; si no, `null`). `porDia` tiene una fila por día del rango con los tres métodos, `total`
    y `cantidad`; `totales`, lo mismo del rango. Cada fila de `porDia` es igual a `totales.ingresos` del resumen del día de
    quien lee, y `totales` es igual al total de R1 con el mismo rango y persona. _(crítico)_ (HU-28, sección 10)
24. **Por omisión, hoy.** Sin parámetros, R2 es el día de hoy: lo mismo que «Cajas del día» en ingresos. Un cobro de una
    caja abierta ayer que sigue abierta hoy es de ayer. _(prueba obligatoria)_ (HU-28)

### E. R3 · Cierres de caja (033a)

25. **Una fila por caja.** `cajas` lista las cajas visibles con fecha en el rango (filtro opcional `personaId`, criterio 7),
    ordenadas por fecha, hora de apertura e id, con `id`, `fecha`, `persona`, `estado`, `abiertaEn`, `montoInicial`,
    `ingresos` (tres métodos), `egresos`, `esperado` (tres métodos) y `cierre`: el cierre vigente (el que no se reabrió) con
    `montoDeclarado`, `diferencia` (con signo), `resultado` (`CUADRA`, `SOBRANTE` o `FALTANTE`), `tardio`, `cerradoPor`,
    `cerradoEn` y `observacion`, o `null` si la caja sigue abierta (sale marcada «Abierta», para que los ingresos cuadren con
    R1). `totales` trae la cantidad de cajas, abiertas y cerradas, y la suma de cada monto (el declarado y la diferencia,
    solo de las cerradas). Para cada caja, los montos son los mismos que da `GET /api/cajas/resumen-del-dia` para su fecha y
    `GET /api/cajas/{id}`; para cada día, la suma de sus filas es igual a los `totales` del resumen del día de quien lee.
    _(crítico)_ (HU-27, sección 10, D-39)
26. **Filtro por persona y cajas de varios turnos.** Con tres cajas de S el mismo día (turnos, D-39), R3 lista las tres;
    `personaId=S` (para AD) lista solo las de S. Una caja cerrada por AD (que cerró la de S, D-39 punto 4) sale con
    `persona` S y `cerradoPor` AD. _(prueba obligatoria)_

### F. R8 · Pagos por Yape y transferencia (033b)

27. **Qué entra.** `pagos` lista los pagos por `YAPE` o `TRANSFERENCIA` de la academia (de matrícula o de clase particular)
    en estado `PENDIENTE_VERIFICACION` o `RECHAZADO` (filtro `estado` opcional: uno de los dos; sin él, los dos) cuyo envío
    (`registrado_en`) cae en el rango en hora de Lima (un envío del 31/12 a las 23:59:59.999 de Lima es del 31; uno del
    01/01 a las 00:00, del 1), con el alcance del criterio 8. Los pagos en efectivo y los `CONFIRMADO` no entran (están en
    R1 y R2). Orden: envío y id. Cada uno con `enviadoEn`, `metodo`, `estado`, `monto`, `persona` (nombres y apellidos del
    alumno o cliente), `concepto`, `mes` (como en R2), `numeroOperacion`, `fechaOperacion`, y, si está rechazado,
    `verificadoPor`, `verificadoEn` y `motivoRechazo` (si no, `null`). _(prueba obligatoria)_ (sección 10)
28. **Totales y cuadre con la bandeja.** `totales` trae `pendientes` y `rechazados`, cada uno con `cantidad` y `monto`. Para
    AD, con un rango que cubre todos los envíos, los pendientes son los mismos pagos de `GET /api/pagos/pendientes` (sin su
    tope de 200: con 201 pendientes, R8 lista 201) y su monto es `pagosPorVerificar.monto` del dashboard. _(prueba
    obligatoria)_ (HU-08, 032)

### G. R9 · Uso de descuentos (033b)

29. **Usos y monto descontado.** Un **uso** es un ingreso con código cuyo pago está confirmado; su fecha es la de la caja en
    que entró (P6). `usos` lista los usos del rango (filtro opcional `codigo`), ordenados por fecha, hora y número, con
    `fecha`, `codigo`, `alumno`, `plan`, `mes`, `metodo`, `totalSinDescuento`, `montoDescontado` y `totalCobrado`; `codigos`
    trae una fila por código con al menos un uso en el rango (ordenada por código), con `codigo`, `tipo`, `valor`, `usos` y
    las tres sumas; `totales`, las tres sumas y la cantidad de usos. Una matrícula reservada o con el pago en verificación
    no es un uso. _(prueba obligatoria)_ (HU-10, sección 10)
30. **Cuadra con R1 y con los códigos.** En el mismo instante, `totales` de R9 es igual a `descuentos` de R1 con el mismo
    rango (sin otros filtros), y, con un rango que cubre todos los cobros, `montoDescontado` y `usos` de cada código son
    `montoDescontado` y `usosConfirmados` de `GET /api/descuentos` (015). _(prueba obligatoria)_ (015)

### H. R14 · Pagos a entrenadores (033b)

31. **Pagos cancelados por periodo.** `pagos` lista los pagos a entrenadores en estado `CANCELADO` con periodo en el rango
    de meses (filtro opcional `entrenadorId`), en el orden del listado de la 019, cada uno con `periodo`, `fechaPago`,
    `entrenador`, `concepto`, `origen` (`DESDE_CAJA` o `EXTERNO`), `monto`, `cajaFecha` (la fecha de la caja si salió de
    caja; si no, `null`) y `registradoPor`. Los `ANULADO` no entran (siguen en la pantalla de la 019). `porEntrenador` trae,
    por entrenador (por apellidos), `cantidad` y `monto`; `totales`, `cantidad`, `monto`, `desdeCaja` y `externo`. Para el
    mismo rango y entrenador, las filas son las `CANCELADO` de `GET /api/pagos-entrenadores`. _(prueba obligatoria)_
    (HU-39, RN-31, sección 10)

### I. Exportación a Excel y PDF (base común, 033a)

32. **Rutas de archivo.** `GET /api/reportes/{reporte}/xlsx` y `/pdf` reciben los mismos parámetros que el JSON, con la
    misma validación, el mismo permiso, el mismo alcance y el mismo tope. Responden 200 con:
    - `Content-Type`: `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` o `application/pdf`;
    - `Content-Disposition: attachment; filename="{nombreCorto}-{reporte}-{desde}-al-{hasta}.{xlsx|pdf}"`, solo ASCII
      (por ejemplo, `delfines-ingresos-2026-01-01-al-2026-03-31.xlsx`; R14 con meses: `delfines-pagos-entrenadores-2026-01-
      al-2026-03.pdf`);
    - `Cache-Control: no-store` y `Content-Length`.

    Un error (400, 403, 422, 429) responde el JSON de error de siempre, sin archivo. _(prueba obligatoria)_ (RNF-11)
33. **Formato del Excel.** Un libro por reporte, con las hojas de la tabla del criterio 34. Cada hoja empieza con el
    encabezado: nombre de la academia, título del reporte, «Del DD/MM/AAAA al DD/MM/AAAA» (o «De enero de 2026 a marzo de
    2026» en R14), los filtros aplicados en palabras (por ejemplo, «Método: Yape»; con `SU_CAJA`, la secretaria viendo su propia caja, no va
    la línea «Persona», porque la persona es siempre ella), «Solo las cajas de {nombres} {apellidos}» si el alcance es `SU_CAJA` en R1, R2 y R3 (en R8 con `SU_CAJA`, la línea es
    «Pendientes de toda la academia y solo los rechazados por {nombres} {apellidos}», porque R8 no es de cajas; R9 y R14 solo
    los ven con `TODO` y no llevan línea de alcance), y «Generado el DD/MM/AAAA a las HH:MM (hora de Lima) por {nombres}
    {apellidos}». Debajo, la
    fila de títulos de columna en negrita, fija al desplazar, y las filas. Además:
    - a) **montos:** celdas numéricas (no texto) con formato `"S/ "#,##0.00`, con el mismo valor que el texto del JSON; las
      diferencias y el neto, con signo;
    - b) **fechas:** celdas de fecha de Excel con formato `dd/mm/yyyy` que muestran el día de Lima (también si el servidor
      está en `TZ=Asia/Tokyo`); fecha y hora con `dd/mm/yyyy hh:mm` en hora de Lima; los meses, como texto («Enero de
      2026»);
    - c) **totales:** escritos como valores calculados con `Decimal` (no fórmulas), en una fila «Total» en negrita;
    - d) **textos:** siempre celdas de texto, nunca fórmulas: un nombre o un motivo que empieza con `=`, `+`, `-` o `@` (por
      ejemplo, `=HYPERLINK("http://x","y")`) se ve tal cual;
    - e) los conceptos, métodos, estados y resultados, en palabras («Mensualidad», «Transferencia», «Faltante»).

    _(prueba obligatoria)_ (RNF-11)
34. **El archivo dice lo mismo que el JSON.** Para cada reporte, el Excel y el PDF salen de la misma respuesta validada
    del JSON (una sola lectura), con estas hojas y tablas:

    | Reporte | Hojas del Excel y tablas del PDF |
    | --- | --- |
    | R1 | «Resumen» (por método, por concepto, descuentos, egresos y neto), «Por día», «Por semana», «Por mes» |
    | R2 | «Cobros» (las filas y la fila «Total»), «Por día» |
    | R3 | «Cajas» (las filas y la fila «Total») |
    | R8 | «Pagos» (las filas), «Totales» |
    | R9 | «Códigos», «Usos» |
    | R14 | «Pagos», «Por entrenador» |

    Prueba: leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de la misma consulta en el mismo
    instante (montos como número igual al texto, fechas, nombres, conceptos), sin filas de más ni de menos; el PDF recibe el
    mismo documento (criterio 37). _(crítico)_ (RNF-11; montos que cuadran)
35. **Nada sensible en los archivos.** Además del criterio 9, el Excel y el PDF no llevan ids internos (de cajas, pagos,
    alumnos, usuarios ni planes), ni el DNI de nadie, ni la academia por id. Las propiedades del libro (`creator`,
    `lastModifiedBy`, `company`) dicen «AquaGestión» y nada más; el `Title` del PDF es «{título del reporte} {desde} {hasta}»,
    sin textos escritos por usuarios. Los textos del PDF pasan por `textoParaPdf` (006b): un nombre con emojis o saltos de
    línea no rompe el documento. _(crítico)_ (RNF-05, Ley 29733)
36. **En memoria, nunca en disco.** El archivo se arma en memoria (`Buffer`) después de terminar la transacción de lectura
    y se envía en la misma respuesta: no se escribe en el disco, no pasa por `AlmacenArchivos`, no queda en caché del
    servidor ni detrás de un enlace que otra persona pueda pedir. Dos descargas iguales vuelven a leer la base. Prueba: una
    descarga no crea archivos en el directorio temporal ni llama al almacén. _(crítico)_ (D-23, Ley 29733)
37. **Cola de generación.** Las descargas pasan por una cola propia de la exportación (no la del PDF del cierre), con los
    mismos límites por proceso que la 006b: 2 generaciones a la vez, 8 en espera, 2 por persona y 4 por academia; pasado un
    límite, 429 `DEMASIADAS_SOLICITUDES` sin leer nada. El turno se pide antes de abrir la transacción y se libera siempre
    (200, 4xx, 500 o descarga abandonada). Una academia con 4 descargas en curso no impide que otra academia descargue.
    Los generadores son inyectables (`GENERADOR_EXCEL_REPORTE` y `GENERADOR_PDF_REPORTE`) para que las pruebas reciban el
    documento. _(crítico)_ (006b criterios 49 y 52)
38. **La sesión se vuelve a comprobar con el turno.** Cuando a una descarga le toca el turno, la sesión se comprueba otra
    vez (token, usuario activo, versión del token, academia activa, cambio obligatorio, permiso y alcance) antes de leer:
    si mientras esperaba la persona fue desactivada, pasó de administrador a secretaria o su academia se suspendió, responde
    el mismo error que una petición nueva (401 o 403) o, si sigue con permiso pero con otro alcance, el archivo sale con el
    alcance vigente. _(crítico)_ (006b criterio 53)
39. **Formato del PDF.** A4 horizontal, Helvetica, con el mismo encabezado del Excel; cada tabla con sus títulos de columna,
    que se repiten al empezar cada página; montos con `formatearSoles` (sin pasar por `number`); la fila «Total» en negrita;
    pie «Página N de M». Arma el documento por tramos, cediendo el bucle de eventos como el PDF del cierre (006b, criterio
    49 a): con un reporte de 5 000 filas en curso, otra petición de la API responde en menos de 1 s. _(prueba obligatoria)_
    (RNF-11)

### J. Opciones de filtro

40. **Opciones según el alcance.** `GET /api/reportes/opciones` (sin parámetros; cualquiera es 400) responde a quien tiene
    `TODO` o `SU_CAJA`:
    - `reportes`: los que puede ver, en el orden de la tabla del criterio 1 (AD, los seis; S, R1, R2, R3 y R8);
    - `personas`: para AD, los administradores y secretarias de A (activos o no), por apellidos y nombres; para S, solo ella;
    - `planes`: los planes de A (id, nombre y si está activo), por nombre;
    - `entrenadores` y `codigos`: para AD, los entrenadores de A (por apellidos) y los textos de los códigos de A (por
      código); para S, listas vacías.

    Nada de B ni del Superadmin; sin DNI. _(crítico)_ (2.1, D-23)

### K. Web

41. **Pantalla «Reportes».** El menú suma «Reportes» (`/panel/reportes`) para quien tiene `VER_REPORTES_FINANCIEROS` con
    alcance `TODO` o `SU_CAJA`; E, AL y los demás no lo ven y la ruta les muestra el aviso de siempre de «sin permiso» sin
    pedir nada a la API. La pantalla pide `opciones` y muestra un selector con los reportes que llegan; al elegir uno, su
    formulario de filtros (fechas con los valores por omisión del criterio 10 y los filtros del reporte con las opciones
    recibidas: el código como lista para AD y como texto para S en R1) y el botón «Ver reporte». _(prueba obligatoria)_
42. **Resultados en pantalla.** Cada reporte muestra sus totales arriba y sus tablas debajo, con los montos con
    `formatearSoles` (sin coma flotante), los conceptos y estados en palabras y las fechas `DD/MM/AAAA`. Las tablas largas se
    paginan de 50 en 50 en la pantalla. R1 muestra los totales por día, semana y mes (pestañas o selector), el desglose, los
    descuentos, y los egresos y el neto (o «No aplica con este filtro»). Cada caja de R3 enlaza a su detalle
    (`/panel/cajas/{id}`). Mientras carga, «Cargando el reporte…»; sin datos, «Sin datos en el periodo». _(prueba
    obligatoria)_
43. **Descargas.** «Descargar Excel» y «Descargar PDF» piden el archivo con los filtros del reporte que se está viendo, lo
    descargan con el nombre que manda la API y muestran «Preparando el archivo…» mientras tanto (sin dos descargas a la
    vez desde el mismo botón). Errores: 400, los mensajes junto a cada campo; 422, el mensaje del tope; 429, «Hay muchas
    descargas en curso. Intenta en unos segundos.»; otro, «No se pudo descargar el archivo». Ante un 401 o un 403 no queda
    ninguna cifra a la vista. _(prueba obligatoria)_ (RNF-11)
44. **La secretaria y el celular.** S ve el aviso «Ves solo tus cajas.» en R1, R2 y R3, sin el filtro de persona; en R8, el aviso
    «Ves todos los pagos pendientes de verificar y solo los rechazados por ti.»; y no ve R9 ni R14 en el selector. En 360 px
    de ancho los filtros van uno debajo de otro y las tablas se desplazan dentro de su
    recuadro, sin desplazar la página; cada tabla tiene su título y sus encabezados de columna. _(prueba obligatoria)_ (021)

### L. Documentación

45. **Documentación.** `docs/arquitectura.md` suma la sección de la 033 (rutas, permisos y alcance, de dónde sale cada cifra,
    la base de exportación y cómo la reutilizan la 034 y la 036); la guía de uso explica cada reporte y sus filtros;
    `specs/backlog.md` marca la historia al unirla. (D-42)

## Casos límite

- **Medianoche y cambio de mes:** criterio 11. Un ingreso pertenece al día de su caja: la caja abierta ayer que sigue
  abierta hoy suma a ayer (24).
- **Yape de fin de mes verificado el día 1:** suma al día 1 (y al mes nuevo), en la caja de quien lo verificó. Cuadra con la
  caja; en R8 ya no aparece porque dejó de estar pendiente.
- **Ajuste que corrige la caja de una secretaria:** está en la caja del administrador; S no lo ve (7 a) y en R3 la caja de S
  conserva sus montos y su diferencia originales.
- **Cajas de antes de la 030 con un cierre reabierto:** R3 usa el cierre vigente, como el resumen del día; una caja de esas
  que cerró S aparece para S (`condicionDeAlcance`), también con `personaId` igual a su propio id (7 e).
- **Varias cajas de una persona en un día (turnos):** salen todas en R3 y suman en R1 y R2 (26).
- **Rango de un solo día y rango de 12 meses exactos:** válidos (10 c).
- **Filtros sin resultados** (plan sin cobros, código que no existe, persona de otra academia): 200 en cero (5, 13).
- **5 000 y 5 001 filas:** 200 y 422 (12).
- **Montos negativos:** solo la diferencia de un cierre y el neto de R1; nunca un ingreso ni un egreso.
- **Pago rechazado de una clase particular:** entra en R8 con `concepto` `CLASE_PARTICULAR` y el mes de la fecha de la clase.
- **Código desactivado o vencido:** sus usos del rango siguen en R9 y en los descuentos de R1.
- **Pago a entrenador anulado después de un egreso desde caja:** no entra en R14, pero su egreso sigue en R1 (egresos) y en la
  caja: el movimiento de caja no se borra (019).
- **Persona desactivada:** sus cajas siguen en los reportes con su nombre y en las opciones de persona.
- **Dos descargas a la vez de la misma persona:** las dos se atienden; la tercera, 429 (37).

## Reglas de negocio aplicables

- HU-28, HU-29 y la sección 10: R1, R2, R3, R8, R9 y R14 con sus filtros y su contenido, exportables a Excel y PDF.
- D-42, punto 2 y matriz 2.1: el administrador ve todos; la secretaria, de dinero, solo su caja; el entrenador ve sus pagos
  en la 019; el Superadmin, nada (D-29).
- D-42, punto 7: hasta 12 meses por consulta; un periodo mayor se exporta en partes.
- D-04 y D-39: un ingreso es de la caja de quien cobra o verifica, con la fecha de esa caja; cada persona tiene su caja.
- D-03 y HU-34: los montos ya incluyen IGV; el descuento se calcula como en la 015. Los reportes no calculan impuestos.
- RN-31: el sistema registra los pagos a entrenadores, no los calcula (D-02).
- P1 de la 032: los egresos y el neto se ven en los reportes de dinero.
- RNF-05, Ley 29733 y D-35: del alumno, solo nombres y apellidos.

## Contrato

Esquemas nuevos en `packages/contratos/src/reportes.ts`, todos estrictos. Montos con `montoDeLecturaSchema` (y
`montoConSignoSchema` para la diferencia y el neto); fechas con `fechaSchema`, meses con `mesSchema`. `Montos` es
`{ efectivo, yape, transferencia, total, cantidad }`; `Persona` es `{ nombres, apellidos }`.

- **Comunes:** `nombreDeReporteSchema` (`INGRESOS`, `INGRESOS_DIARIOS`, `CIERRES_CAJA`, `PAGOS_YAPE_TRANSFERENCIA`,
  `DESCUENTOS`, `PAGOS_ENTRENADORES`); `rangoDeReporteSchema` (`desde`, `hasta` con las reglas del criterio 10);
  `TOPE_DE_FILAS_DE_REPORTE = 5000`; la cabecera de toda respuesta: `{ reporte, desde, hasta, generadoEn, alcance, filtros }`.
- **R1** `GET /api/reportes/ingresos?desde&hasta&metodo&concepto&planId&personaId&codigo`:

  ```text
  { …cabecera,
    ingresos: { total: Montos, porConcepto: [{ concepto, …Montos }] },
    porDia: [{ fecha, …Montos }], porSemana: [{ desde, hasta, …Montos }], porMes: [{ mes, desde, hasta, …Montos }],
    descuentos: { cantidad, totalSinDescuento, montoDescontado, totalCobrado },
    egresos: { total, porConcepto: [{ concepto, monto, cantidad }] } | null,
    neto: monto con signo | null }
  ```

- **R2** `GET /api/reportes/ingresos-diarios?desde&hasta&personaId`:
  `{ …cabecera, cobros: [{ fecha, hora, persona, concepto, metodo, monto, alumno: Persona | null, plan, mes,
  numeroOperacion, detalle }], porDia: [{ fecha, …Montos }], totales: Montos }`.
- **R3** `GET /api/reportes/cierres-caja?desde&hasta&personaId`:
  `{ …cabecera, cajas: [{ id, fecha, persona, estado, abiertaEn, montoInicial, ingresos: { efectivo, yape, transferencia },
  egresos, esperado: { efectivo, yape, transferencia }, cierre: { montoDeclarado, diferencia, resultado, tardio,
  cerradoPor, cerradoEn, observacion } | null }], totales: { cajas, abiertas, cerradas, montoInicial, ingresos, egresos,
  esperado, declarado, diferencia } }`.
- **R8** `GET /api/reportes/pagos-yape-transferencia?desde&hasta&estado`:
  `{ …cabecera, pagos: [{ enviadoEn, metodo, estado, monto, persona, concepto, mes, numeroOperacion, fechaOperacion,
  verificadoPor: Persona | null, verificadoEn, motivoRechazo }], totales: { pendientes: { cantidad, monto }, rechazados:
  { cantidad, monto } } }`.
- **R9** `GET /api/reportes/descuentos?desde&hasta&codigo`:
  `{ …cabecera, codigos: [{ codigo, tipo, valor, usos, totalSinDescuento, montoDescontado, totalCobrado }], usos: [{ fecha,
  codigo, alumno, plan, mes, metodo, totalSinDescuento, montoDescontado, totalCobrado }], totales: { usos,
  totalSinDescuento, montoDescontado, totalCobrado } }`.
- **R14** `GET /api/reportes/pagos-entrenadores?desde&hasta&entrenadorId` (meses):
  `{ …cabecera, pagos: [{ periodo, fechaPago, entrenador, concepto, origen, monto, cajaFecha, registradoPor }],
  porEntrenador: [{ entrenador, cantidad, monto }], totales: { cantidad, monto, desdeCaja, externo } }`.
- **Opciones** `GET /api/reportes/opciones`: `{ reportes, personas: [{ id, nombres, apellidos }], planes: [{ id, nombre,
  activo }], entrenadores: [{ id, nombres, apellidos }], codigos: [texto] }`.
- **Archivos:** `GET /api/reportes/{ruta}/xlsx` y `/pdf` para las seis rutas (criterio 32).
- **Errores:** 401 `NO_AUTENTICADO`; 403 `ACADEMIA_SUSPENDIDA`, `CAMBIO_DE_CLAVE_OBLIGATORIO` o `SIN_PERMISO`; 400
  `SOLICITUD_INVALIDA` con los campos; 422 `REPORTE_DEMASIADO_GRANDE`; 429 `DEMASIADAS_SOLICITUDES`; 404 con `HEAD` y con
  otros métodos.
- **Permisos:** `VER_REPORTES_FINANCIEROS` con el alcance de `alcanceDeCajas` (criterio 1). `MATRIZ_PERMISOS` no cambia.
- **Eventos:** ninguno. No escribe, no audita y no envía nada.

## Cambios al modelo de datos

- Ninguno: sin migraciones, tablas, columnas ni políticas nuevas. Lee `cajas`, `movimientos_caja`, `cierres_caja`, `pagos`,
  `matriculas`, `planes`, `descuentos`, `clases_particulares`, `pagos_entrenadores`, `alumnos` y `usuarios`, todas con
  `academia_id` y RLS. Si la prueba de rendimiento lo pide, un índice en `movimientos_caja (academia_id, caja_id, tipo)` va
  en una migración aparte, anotada como DT.

## Fuera de alcance

- R4 a R7, R10, R11, R13 y R15 (034 y 035), R12 (SUNAT, D-09) y R16 (eliminado, D-08).
- El desglose del IGV (D-03: solo en el módulo de facturación).
- Gráficos, comparación con periodos anteriores, envío programado de reportes por correo y exportación a CSV.
- Una exportación de «Mis pagos» para el entrenador: sigue la pantalla de la 019.
- Los pagos a entrenadores anulados en R14 (siguen en la pantalla de la 019) y los pagos confirmados en R8 (están en R1 y R2).
- En R3, los ajustes que corrigen cada caja (están en el detalle de la caja del administrador).
- Registrar en auditoría las consultas o descargas (P5).
- Reportes de la plataforma para el Superadmin.

## Impacto en especificaciones anteriores

- **006b (caja):** la cola del PDF del cierre se generaliza en una clase con límites configurables; `ColaPdfCierre` conserva
  su comportamiento y sus límites, y sus pruebas protegidas no cambian (DT-6). `textoParaPdf` se exporta desde el
  `index.ts` de caja.
- **030b (resumen del día):** no cambia; las pruebas de la 033 comparan con él.
- **Caja:** su `index.ts` exporta, sin cambiarlas, `condicionDeAlcance` y las lecturas nuevas de ingresos, egresos y cajas por
  rango (DT-3).
- **015 (descuentos) y 019 (pagos a entrenadores):** no cambian; se reutilizan `totalACobrar`, `montoDescontado` y la
  lectura de pagos, exportadas desde su `index.ts`.
- **Menú (021):** suma «Reportes». Si alguna prueba no protegida fija la lista exacta de opciones del menú, se ajusta en el
  commit de la web.
- **`PREFIJOS_SIN_HEAD`:** suma `/reportes`.
- **Dependencias:** `exceljs` nueva en `backend/` (DT-5).
- Ninguna prueba protegida existente cambia.

## Riesgos aceptados

- **Un ingreso cuenta el día de su caja, no el de la operación del cliente** (un Yape del 31 verificado el 1 es del 1). Es la
  regla de la caja (D-04, D-39) y hace que los reportes cuadren con la caja y el dashboard.
- **R14 va por periodo y R1 por fecha de caja:** un pago a entrenador de diciembre pagado desde caja el 5 de enero está en R14
  de diciembre y en los egresos de R1 de enero. Son dos preguntas distintas (cuánto se pagó por cada mes de trabajo y cuánto
  salió de la caja ese día).
- **El archivo y la pantalla son dos lecturas:** si alguien cobra entre «Ver reporte» y «Descargar», el archivo trae el
  cobro nuevo. El archivo dice a qué hora se generó.
- **Cola por proceso:** con varias instancias de la API, cada una tiene sus límites (como la 006b).
- **Cajas de antes de la 030:** una caja compartida de un día se atribuye a quien la abrió.
- **Excel guarda los números en binario:** cada celda vale exactamente el monto con dos decimales que se ve; si alguien suma
  miles de celdas en Excel podría ver un céntimo de diferencia en decimales ocultos. Los totales del archivo vienen
  calculados con `Decimal`.

## Decisiones

Las decisiones técnicas están en `plan.md` (DT-1 a DT-27). Las de negocio son las respuestas a P1 a P6.

## Preguntas resueltas

Bryan aprobó las seis propuestas el 20/12/2026. Los «valores provisionales» quedan como definitivos.

- **P1. ¿Qué ve la secretaria en el reporte de Yape y transferencias pendientes y rechazados (R8)?** Propuesta: todos los
  pendientes de la academia (ya los ve en su bandeja para verificarlos) y solo los rechazados que rechazó ella.
  Alternativa: R8 solo para el administrador. Valor provisional: la propuesta.
- **P2. ¿La secretaria ve el reporte de uso de descuentos (R9)?** Propuesta: no; los códigos los maneja solo el
  administrador (2.1), y la secretaria ya ve en sus cobros (R1 y R2) cuáles llevaron código. Alternativa: que vea los usos
  cobrados en su caja. Valor provisional: solo el administrador.
- **P3. ¿Los reportes y los archivos llevan el DNI?** Propuesta: no; solo nombres y apellidos, porque los archivos salen de la
  academia (se envían, se imprimen) y el DNI es un dato personal (Ley 29733). Alternativa: el DNI del alumno en R2 y R8,
  para distinguir homónimos. Valor provisional: sin DNI.
- **P4. ¿Qué pasa con un reporte muy grande?** Propuesta: hasta 5 000 filas por consulta; si se pasa, el sistema pide un
  periodo más corto (por ejemplo, de 12 meses a 6). Una academia mediana tiene unos pocos cientos de cobros al mes, así que
  casi nunca pasará. Alternativa: un tope mayor, o cortar el archivo en 5 000 avisándolo. Valor provisional: la propuesta.
- **P5. ¿Se registra en la auditoría quién consulta o descarga un reporte?** Propuesta: no por ahora (ninguna lectura se
  audita hoy, tampoco el PDF del cierre); la 036 (auditoría avanzada) puede sumarlo si hace falta. Alternativa: registrar
  cada descarga con quién, cuándo, qué reporte y qué filtros. Valor provisional: no.
- **P6. ¿Qué cuenta como «uso» de un código en R9?** Propuesta: un cobro confirmado que llevó el código, en la fecha de la
  caja en que entró; las reservas y los pagos en verificación no (en la pantalla de códigos sí se cuentan como «usos», y
  aparte los «confirmados»). Así el monto descontado cuadra con la caja. Alternativa: contar también los pendientes.
  Valor provisional: la propuesta.
