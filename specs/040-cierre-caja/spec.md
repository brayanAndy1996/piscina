# 040 · Cierre de caja por método y por denominación

- **Historias y requerimientos:** HU-27 (cierre), HU-25 (apertura), HU-26 (egresos), RN-17, RN-22, RNF-05, RNF-06, sección 4.3,
  sección 2.1 y R3; D-04, D-23, D-29, D-31, **D-39** (cambian sus puntos 4 y 6; los demás siguen) y **D-43, punto 17 y P8**.
- **Fuente:** [`decision-d43.md`](../037-ajustes-inscripcion-y-panel/decision-d43.md).
- **Specs que cambia:** [006](../006-caja/spec.md), [030](../030-caja-por-turnos/spec.md), [019](../019-pagos-entrenadores/spec.md)
  y [033](../033-reportes-dinero/spec.md) (R3). Detalle en «Impacto en especificaciones anteriores».
- **Ruta crítica:** sí. Es el punto «Caja» de `CLAUDE.md`, más aislamiento, permisos y auditoría.
- **Estado:** borrador, pendiente de aprobación. Quedan tres preguntas (P-1 a P-3), con valor provisional.

## Objetivo

Hoy el cierre solo compara el efectivo, escrito como un total. Con esta historia, quien cierra declara también el Yape y la
transferencia, cuenta el efectivo por monedas y billetes, y registra el nombre de quien recibió el dinero. La caja cuadra solo si
cuadran los tres métodos, y cada cierre deja un reporte de lo que entró por cada uno.

## Entregas (D-31)

Una sola, con su PR. No depende de la 038 ni de la 039.

## Clasificación de ruta crítica

- **Modelo (1 a 3):** la base impide un cierre cuyo efectivo no sea la suma de lo contado o cuyas diferencias no cuadren.
- **Cálculo (4 y 5):** es dinero; un sobrante no puede tapar un faltante.
- **Cierre (6 a 14):** qué se guarda, quién puede cerrar, carreras, doble clic y auditoría.
- **Montos en efectivo (15 y 16):** cambia lo que aceptan la apertura, los egresos, los ajustes y el pago desde caja.
- **Lecturas (17 a 21):** datos financieros y el nombre de una persona, con el alcance de siempre.

La web y la semilla no son críticas: 22 a 27 llevan _(prueba obligatoria)_ y el 28 lo verifica el revisor.

## Definiciones

Se reutilizan las de la 030: A y B son academias; S1 y S2, secretarias de A; AD, administrador de A. Además:

- **Denominaciones:** monedas de S/ 0.10, 0.20, 0.50, 1, 2 y 5; billetes de S/ 10, 20, 50, 100 y 200. Ninguna otra.
- **Desglose:** cuántas monedas y billetes hay de cada denominación. **Efectivo contado:** su suma.
- **Esperado por método:** no cambia (006, criterio 27). Efectivo = inicial + ingresos en efectivo − egresos; Yape y transferencia
  = lo que entró a **esta** caja por ese método.
- **Diferencia de un método** = declarado − esperado. **Diferencia total** = la suma, con signo, de las tres.
- **Resultado del cierre:** `CUADRA` si las tres son cero; `SOBRANTE` si hay sobrante y ningún faltante; `FALTANTE` si hay
  faltante y ningún sobrante; `MIXTO` («Sobra y falta») si hay de los dos, aunque la total sea cero.

## Criterios de aceptación

### A. Modelo y base de datos

1. **Migración.** `<marca>_cierre_por_metodo` agrega a `cierres_caja` las columnas de «Cambios al modelo de datos», sin valor por
   defecto al terminar. Se aplica sobre una base con cierres de ejemplo (cuadrados, con diferencia, con céntimos sueltos y
   reabiertos) y los deja cumpliendo todos los `CHECK`, según «Cierres que ya existen». Los nombres y el sentido de
   `monto_declarado` y `diferencia` (los del efectivo) no cambian. _(crítico)_ (D-17)
2. **La base comprueba el cierre.** Con `INSERT` como app y como dueño, y con `UPDATE` como dueño, falla con `23514`:
   - a) una cantidad negativa o mayor que 9 999, en cada una de las once columnas;
   - b) `monto_declarado` distinto de la suma del desglose: un céntimo más, una moneda de más o de menos, el desglose en cero con
     un monto y al revés;
   - c) `diferencia_yape` o `diferencia_transferencia` que no es declarado − esperado de su método;
   - d) `declarado_yape` o `declarado_transferencia` negativo o `NaN`, aunque las cuentas «cuadren»;
   - e) cualquiera de las tres diferencias distinta de cero sin `observacion`: también con −80.00 en efectivo y +80.00 en Yape;
   - f) `recibido_por` de menos de 3 o más de 120 caracteres, o solo espacios. Nulo falla con `23502`, como las demás columnas.

   Como control, un cierre que cuadra en los tres sin observación, uno con las tres diferencias y observación, y uno en cero se
   aceptan. Los `CHECK` de la 006 que no se nombran siguen igual. _(crítico)_ (sección 4.3, P8)
3. **RLS y privilegios.** Las políticas de `cierres_caja`, la llave compuesta y los índices no cambian. El rol de la app conserva
   solo `SELECT` e `INSERT`: un `UPDATE` de cualquiera de las columnas nuevas falla con `42501`. Desde B no se leen ni se crean
   cierres de A. _(crítico)_ (D-23, D-39 punto 3)

### B. Cálculo

4. **La suma del desglose.** `sumarDesglose(desglose)`, en `packages/contratos`, devuelve un texto con dos decimales, exacto, en
   céntimos enteros y sin `number` con coma flotante. Casos: todo en cero, `"0.00"`; una de cada una, `"388.80"`; tres monedas de
   0.10, `"0.30"`; 1 de 100, 1 de 20, 1 de 5, 1 de 1 y 1 de 0.50, `"126.50"`; 9 999 de cada una, `"3887611.20"`. Una cantidad
   que no es un entero de 0 a 9 999, o una clave de menos o de más, lanza `RangeError`. La API usa esta función y la convierte a
   `Decimal`; nunca lee un total del cliente. _(crítico)_ (D-43)
5. **La diferencia por método.** `calcularDiferencias(declarado, esperado)`, pura y con `Decimal`, devuelve la de cada método, la
   total y el resultado:

   | Efectivo | Yape | Transferencia | Total | Resultado |
   | --- | --- | --- | --- | --- |
   | 0 | 0 | 0 | 0.00 | `CUADRA` |
   | −4.50 | 0 | 0 | −4.50 | `FALTANTE` |
   | −4.50 | 0 | −10.00 | −14.50 | `FALTANTE` |
   | 0 | 0.01 | 0 | 0.01 | `SOBRANTE` |
   | −80.00 | 80.00 | 0 | 0.00 | `MIXTO` |
   | 100.00 | −30.00 | 0 | 70.00 | `MIXTO` |

   Nunca `"-0.00"`. `calcularResumen` y `calcularDiferencia` no cambian. Ninguna lectura calcula el resultado mirando solo el
   efectivo. _(crítico)_ (HU-27, D-43)

### C. Cerrar la caja

6. **Cierre completo.** Dada la caja de S1 con S/ 100.00 iniciales, un cobro de 42.00 en efectivo, uno de 88.00 por Yape, uno de
   120.00 por transferencia y un egreso de 15.50, cuando S1 envía `POST /api/cajas/{id}/cierre` con el desglose que suma 126.50,
   `declaradoYape: "88"`, `declaradoTransferencia: "120.00"`, `recibidoPor: "Rosa Alvarez"` y `ultimoMovimientoVisto: 4`,
   entonces, en una transacción, responde 200 con `{ caja }` `CERRADA`; el cierre lleva el desglose, los tres declarados, las
   diferencias en `"0.00"`, `CUADRA` y el nombre, y la base guarda lo mismo. Lo demás del cierre de 006 y 030 (número, foto del
   resumen, `tardio`, `movimientosHasta`) no cambia. _(crítico)_ (HU-27, D-43)
7. **La entrada.** Responde 400 `SOLICITUD_INVALIDA` en su campo, sin escribir ni auditar, y antes de mirar la caja:
   - a) `desglose` ausente, nulo, sin una de las once claves o con otra (`moneda005`, `billete500`); una cantidad negativa,
     decimal, como texto, nula o mayor que 9 999. `-0` cuenta como 0;
   - b) `declaradoYape` o `declaradoTransferencia` ausente, vacío, como número JSON, negativo, con coma, con tres decimales, con
     espacios o mayor que `9999999.99`. `"0"` y `"88.5"` valen;
   - c) cualquier campo de más: `montoDeclarado`, `diferencia`, `resultado`, `esperado`, `academiaId` o `cerradoPor`. Enviar el
     total del efectivo nunca lo cambia: es un 400.

   _(crítico)_ (D-43)
8. **Quién recibió.** `recibidoPor` es obligatorio siempre: también si cierra el administrador, si cuadra, si el efectivo contado
   es 0.00 y si el cierre es tardío. Usa `textoVisibleSchema` de 3 a 120 caracteres y se guarda recortado; sin él, vacío, de solo
   espacios, de solo caracteres invisibles, con saltos de línea o de 121 caracteres, 400 en `recibidoPor` sin escribir. Puede ser
   quien cierra: el sistema no lo compara con ningún usuario. _(crítico)_ (P8)
9. **La observación.** Si cualquiera de las tres diferencias no es cero y no hay observación, 400 en `observacion` con el mensaje de
   hoy («Explica la diferencia (sobrante o faltante)»), sin escribir: con diferencia solo en Yape, solo en transferencia y en un
   `MIXTO` con total 0.00. Con observación, 200 y se guardan las diferencias. Si las tres son cero, la observación es opcional.
   _(crítico)_ (D-43, sección 4.3)
10. **Contra lo que se vio.** `ultimoMovimientoVisto` se compara con la caja ya bloqueada, como hoy, y vale para los tres métodos. Si
    mientras S1 cuenta se registra un egreso, un cobro en efectivo o **la aprobación de un Yape** en su caja, el cierre responde
    409 `CAJA_CAMBIO` con `{ ultimoMovimiento }`, sin escribir, aunque lo declarado coincida con el esperado nuevo. Al revés, si el
    cierre entra primero, la operación responde 409 y no queda nada en la caja cerrada. En 10 rondas de cierre, egreso y aprobación
    simultáneos nunca hay 500 ni `40P01`, y cada esperado guardado es la suma de los movimientos hasta `movimientosHasta`.
    El orden de los errores no cambia: 400 del esquema, 401, 404, clave, `CAJA_CERRADA`, `CAJA_CAMBIO`, 400 en `observacion`.
    _(crítico)_ (RN-17, 006 criterio 33)
11. **Doble clic.** Un reintento con la misma clave y los mismos datos responde 200 con la caja, sin otro cierre ni auditoría,
    también a la vez. «Los mismos datos» son las once cantidades, los dos declarados (`"88"` y `"88.00"` son iguales) y el nombre
    recortado. Con la misma clave y otra cantidad (aunque sume igual: dos de 50 en vez de uno de 100), otro declarado u otro
    nombre, 409 `CLAVE_YA_USADA`, sin cambiar lo guardado. La observación y `ultimoMovimientoVisto` siguen sin compararse (006,
    criterio 34). _(crítico)_ (regla de idempotencia de `CLAUDE.md`)
12. **Quién cierra.** Como el criterio 23 de 030: S1, la suya; S2 sobre la de S1, 404; AD, la de cualquiera de A, con las mismas
    reglas (desglose, tres métodos y quién recibió); un `ADMIN` de B, 404; `ENTRENADOR` y `ALUMNO`, 403; el Superadmin no tiene
    esta ruta. Una caja cerrada no se reabre y nada de su cierre se puede corregir. _(crítico)_ (sección 2.1, D-23, D-29, D-39)
13. **Un cobro anotado con otro método.** Dada una caja con S/ 100.00 iniciales donde S1 registró en **efectivo** un cobro de S/ 80.00
    que le pagaron por **Yape**, cuando cuenta S/ 100.00 y declara S/ 80.00 de Yape, entonces el cierre queda con efectivo
    −80.00, Yape +80.00, total 0.00, `MIXTO` y su observación. Ni el cierre ni otra ruta cambian el método del movimiento, y R1 y
    R2 siguen mostrando el método registrado (P-2). _(crítico)_ (D-39, 006 DR-5)
14. **Auditoría y registro técnico.** `CAJA_CERRADA` conserva sus datos y suma `desglose`, `declaradoYape`, `declaradoTransferencia`,
    `diferenciaYape`, `diferenciaTransferencia`, `diferenciaTotal` y `recibidoPor`, con los montos como texto; una sola fila por
    cierre, con quien cerró como actor. Ninguna línea del registro técnico lleva el nombre de quien recibió, tampoco en un 400 o un
    500. _(crítico)_ (RN-22, RNF-05, RNF-06)

### D. Montos en efectivo que se pueden pagar con monedas (P-1)

Los cobros ya son siempre soles enteros (el total se redondea, D-03; el precio de una particular es entero, 016). Los céntimos
sueltos solo pueden entrar a la caja por cuatro lados: el monto inicial, un egreso, un ajuste y un pago a entrenador desde caja.

15. **De diez en diez céntimos.** La apertura, el egreso menor, el ajuste de caja y el pago a entrenador `DESDE_CAJA` aceptan solo
    montos múltiplos de S/ 0.10: `"12.3"`, `"12.30"` y `"99999.90"` valen; `"12.35"`, `"0.01"` y `"99999.99"` responden 400 en
    `montoInicial` o `monto`, sin escribir, con «En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.».
    `registrarEgresoEnCaja`, `registrarEgresoEnCajaAbierta` y `registrarAjusteEnCaja` lanzan `RangeError` con uno de esos montos,
    antes de tocar la base. El pago `EXTERNO`, el precio de los planes, el ajuste del monto de un cobro y `montoSchema` no cambian.
    _(crítico)_ (D-43)
16. **Una caja que ya tenía céntimos.** Si el esperado no se puede formar (por ejemplo, 99.95 en una caja abierta antes de
    actualizar), el cierre funciona igual: contando 99.90 queda un faltante de 0.05 con su observación. No hay tolerancia: un
    céntimo es una diferencia. _(crítico)_

### E. Lecturas

17. **Detalle y «Tu caja».** `GET /api/cajas/{id}`, `/actual` y las respuestas de cierre, egreso y ajuste devuelven en cada cierre el
    desglose, los tres declarados, las cuatro diferencias, el resultado por los tres métodos y `recibidoPor`. Los cierres reabiertos
    antes de la 030 también los llevan. El alcance no cambia: S2 no ve la caja de S1 (404) y nada cruza academias. _(crítico)_
18. **Historial y resumen del día.** El cierre de `GET /api/cajas` y de `/resumen-del-dia` suma los declarados y diferencias de Yape y
    transferencia, la total y `recibidoPor`; el desglose, no (está en el detalle). Los totales del día suman
    `declaradoYape`, `declaradoTransferencia`, `diferenciaYape`, `diferenciaTransferencia`, `diferenciaTotal` y
    `cajasConDiferencia` (las cerradas cuyo resultado no es `CUADRA`), solo de las cerradas: con una caja de +10.00 y otra de −10.00
    la total es `"0.00"` y `cajasConDiferencia` es 2. `declarado` y `diferencia` siguen siendo los del efectivo. S1 suma solo sus
    cajas. _(crítico)_ (sección 2.1, 030 criterios 34 y 35)
19. **PDF del cierre.** Suma, con los datos guardados: la tabla «Lo que entró por método» (método, número de cobros, entró, esperado,
    declarado, diferencia), la diferencia total con el resultado, la tabla «Efectivo contado» (denominación, cantidad, subtotal y
    total) y «Efectivo recibido por {nombre}». La lista de movimientos no cambia. Cada diferencia dice «Faltante», «Sobrante» o
    «Cuadra» por su propio signo. El nombre pasa por `textoParaPdf`; dos descargas dan los mismos bytes; ningún DNI. Alcance,
    cola y límites, como 006b. _(crítico el alcance y la privacidad; el contenido, prueba obligatoria)_ (HU-27, D-43)
20. **Reporte R3.** Cada `cierre` suma los declarados y diferencias de Yape y transferencia, la total y `recibidoPor`, y los totales,
    los mismos de 18; todo igual a lo que responden el resumen del día y el detalle de esa caja. El Excel y el PDF conservan la hoja
    «Cajas», con «Efectivo contado» y «Diferencia en efectivo» como títulos, y suman la hoja «Cierres»: fecha, persona, los tres
    declarados, las cuatro diferencias, resultado y recibido por, con su fila «Total». S1 ve solo sus cajas y B no aparece en
    ninguna celda. _(crítico)_ (sección 10, 033 criterios 7, 25 y 34)
21. **Lo que no cambia.** R1, R2, R8, R14 y el dashboard dan los mismos cuerpos antes y después de cerrar con diferencias: suman lo
    registrado, no lo declarado. El esperado de cada caja tampoco cambia. _(crítico)_ (033, sección C)

### F. Web

22. **El diálogo «Cerrar caja».** En «Tu caja» y en el detalle de la caja de otra persona (AD):
    - muestra el esperado de los tres métodos antes de contar, como hoy (006, DR-7);
    - «Monedas» y «Billetes»: por denominación, la cantidad y su subtotal; vacío cuenta como cero. Abajo, «Efectivo contado», que se
      llena solo y no se puede escribir;
    - «Yape declarado» y «Transferencia declarada» empiezan vacíos y son obligatorios («Si no hubo, escribe 0»), con la ayuda «Suma
      solo los pagos que entraron a esta caja, comprobados en la aplicación; los que siguen por verificar no cuentan» y, si hay, la
      lista plegada de esos cobros (hora, alumno y monto) (P-3);
    - la diferencia de cada método en palabras mientras se escribe, y si la caja cuadra. Con `MIXTO` y total 0.00: «Lo que sobra es
      igual a lo que falta: puede ser un cobro anotado con otro método. Explícalo en la observación.»;
    - la observación pasa a obligatoria si alguna no cuadra; «Nombre de quien recibe el efectivo» empieza vacío;
    - envía las once cantidades, nunca el total del efectivo.

    _(prueba obligatoria, de componentes)_
23. **Celular y teclado.** A 360 px se cuenta sin desplazamiento horizontal, con campos de al menos 44 px de alto y teclado numérico.
    Cada campo tiene su nombre accesible («Cantidad de billetes de S/ 20»). Con el teclado, el orden es monedas, billetes, Yape,
    transferencia, quién recibe y observación; Enter en una cantidad pasa a la siguiente y no envía el cierre. Al fallar la
    validación, el foco va al primer campo con error. Los totales se anuncian sin interrumpir y la diferencia no depende solo del
    color. _(prueba obligatoria, de componentes y E2E)_
24. **No se pierde el conteo.** Con algo escrito, Escape y tocar fuera no cierran el diálogo; «Volver», sí. Tras un `CAJA_CAMBIO`, las
    cantidades siguen escritas, se muestra el esperado nuevo y se pide revisar; se reintenta con la misma clave. Si la recarga falla,
    como hoy, no se envía otro cierre. Mientras guarda, todo queda desactivado. _(prueba obligatoria, de componentes)_
25. **Los resultados.** «Tu caja» cerrada y el detalle muestran los tres métodos (esperado, declarado, diferencia), el desglose sin las
    denominaciones en cero, la insignia del resultado y «Recibido por». El historial, «Cajas del día» y R3 muestran los tres
    declarados y, si no cuadra, qué método sobra y cuál falta; «Cajas del día» y R3, además, cuántas cajas no cuadran. Ninguna
    pantalla dice «Cuadra» mirando solo el efectivo. _(prueba obligatoria, de componentes)_
26. **Apertura y montos.** La ayuda del monto inicial dice que es lo que entregan el dueño o el administrador; no propone ningún
    monto. La apertura, el egreso, el ajuste y el pago desde caja explican el 0.10 junto al campo (15). _(prueba obligatoria)_
27. **E2E.** S1 abre con S/ 100, registra un egreso de 15.50, cuenta 80.00 por denominación, declara 0 en Yape y transferencia, ve
    el faltante de S/ 4.50, lo explica, escribe quién recibió y cierra; AD ve el cierre en el historial con el desglose y descarga
    el PDF. Otra caja se cierra solo con el teclado en un ancho de 360 px. _(prueba obligatoria, E2E)_

### G. Semilla y documentación

28. La semilla y la carga de la 026 crean cierres con desglose, tres declarados y quién recibió (nombres inventados); la de
    `delfines` conserva su sobrante de S/ 0.50. La guía explica cómo contar, qué Yapes se suman, que se entrega todo el efectivo y
    que un método equivocado se explica en la observación y no con un ajuste. `docs/arquitectura.md` y `README.md` se actualizan
    cuando la 034b esté en `main`. _(revisor)_

## Casos límite

- **Caja sin movimientos ni efectivo:** todo en cero cuadra; igual pide declarar los tres y quién recibió.
- **Yape de ayer aprobado hoy:** cuenta en la caja que lo aprobó (D-04). Uno por verificar no está en ninguna.
- **Varias cajas abiertas y una sola cuenta de Yape:** cada quien declara los de su caja; no se compara con el total del día.
- **Cierre después de medianoche o por el administrador:** las mismas reglas; `tardio` como hoy.
- **Esperado de Yape mayor que `9999999.99`:** no se puede declarar entero; queda como diferencia. No es un caso real.
- **Billete dañado o moneda extranjera:** no se cuenta; se explica en la observación.

## Reglas de negocio aplicables

- D-43, punto 17 y P8: tres métodos, denominaciones, todo el efectivo se entrega, el nombre es obligatorio y se puede cerrar con
  diferencia y observación.
- D-39: caja propia, varias a la vez, sin reapertura, el administrador puede cerrar la de otro y corte a las 00:00 de Lima.
- D-04: el Yape o la transferencia es de la caja de quien lo verifica. Sección 4.3: el esperado no cambia de fórmula.
- RN-22: el cierre queda en auditoría.

## Contrato

**Endpoints:** ninguno nuevo; permisos sin cambios (`ABRIR_CERRAR_CAJA`, `AJUSTAR_CAJA`, `VER_REPORTES_FINANCIEROS`).

| Ruta | Qué cambia |
| --- | --- |
| `POST /api/cajas/{id}/cierre` | La entrada (6 a 11) y el cierre de la respuesta |
| `POST /api/cajas`, `/{id}/egresos`, `/{id}/ajustes`; `POST /api/pagos-entrenadores` | Montos múltiplos de 0.10 (15) |
| `GET /api/cajas`, `/actual`, `/{id}`, `/resumen-del-dia`, PDF; `GET /api/reportes/cierres-caja` y su exportación | 17 a 20 |

**Esquemas (`packages/contratos/src/`):**

- `DENOMINACIONES`: la lista de las once con `clave`, `centimos` y `tipo`. Claves: `moneda010`, `moneda020`, `moneda050`, `moneda1`,
  `moneda2`, `moneda5`, `billete10`, `billete20`, `billete50`, `billete100`, `billete200`. `desgloseSchema`: objeto estricto con
  las once, enteros de 0 a 9 999. `sumarDesglose`.
- `cerrarCajaSchema`: `{ claveIdempotencia, desglose, declaradoYape, declaradoTransferencia, recibidoPor, ultimoMovimientoVisto,
  observacion? }`, estricto. Sale `montoDeclarado`. `montoDeclaradoSchema`: texto de `"0"` a `"9999999.99"`.
- `RESULTADOS_CIERRE` suma `MIXTO`.
- `cierreCajaSchema` suma `desglose`, `declaradoYape`, `declaradoTransferencia`, `diferenciaYape`, `diferenciaTransferencia`,
  `diferenciaTotal` y `recibidoPor`; el cierre del historial, del resumen y de R3, lo mismo sin `desglose`. `montoDeclarado` y
  `diferencia` siguen siendo el efectivo; `resultado` pasa a ser el de los tres.
- `totalesDelDiaSchema` y los totales de R3: los seis campos del criterio 18.
- `montoEnEfectivoSchema` y `montoInicialSchema`: `montoSchema` y `montoNoNegativoSchema` más el múltiplo de 0.10.

**Errores:** ningún código nuevo. **Eventos:** ninguno.

## Cambios al modelo de datos

`cierres_caja`, todas `NOT NULL`:

| Columnas | Tipo |
| --- | --- |
| `moneda_010`, `moneda_020`, `moneda_050`, `moneda_1`, `moneda_2`, `moneda_5`, `billete_10`, `billete_20`, `billete_50`, `billete_100`, `billete_200` | `smallint` |
| `declarado_yape`, `declarado_transferencia`, `diferencia_yape`, `diferencia_transferencia` | `numeric(12,2)` |
| `recibido_por` | `text` |

- `CHECK` nuevos: `cierres_caja_desglose_valido`, `cierres_caja_desglose_cuadra`, `cierres_caja_diferencia_yape_cuadra`,
  `cierres_caja_diferencia_transferencia_cuadra` y `cierres_caja_recibido_por_valido`. Se amplían, con el mismo nombre,
  `cierres_caja_montos_finitos`, `cierres_caja_montos_no_negativos` y `cierres_caja_diferencia_con_observacion`.
- La diferencia total y el resultado no se guardan: se calculan de las tres.
- RLS, índices, llaves, triggers y `PRIVILEGIOS_APP`: sin cambios (el `INSERT` y el `SELECT` son de tabla). `cajas` y
  `movimientos_caja` no cambian: el 0.10 lo exige la API (DT-7).
- **Cierres que ya existen** (solo datos de ejemplo): Yape y transferencia declarados igual a lo que entró; el desglose, con los
  billetes más grandes posibles; quien recibió, «Sin registro». Si lo contado tenía céntimos sueltos, se baja al múltiplo de 0.10
  y se recalcula la diferencia, con observación.

## Fuera de alcance

- Cambiar el método de un cobro ya registrado y ajustes en Yape o transferencia (P-2).
- Subir la captura de Yape o conectarse con Yape o el banco para comprobar lo declarado.
- Que quien recibe confirme con su usuario o firme; registrar quién entrega el monto inicial.
- Conteo a ciegas (006, DR-7) y conteos parciales durante el turno.
- El número de operación en la caja: ya está en R2.
- Una tolerancia para diferencias pequeñas.

## Impacto en especificaciones anteriores

- **006:** cambian los criterios 11 y 18 (múltiplo de 0.10), 27 (suma la diferencia por método), 29 y 30 (entrada, resultado y
  observación), 34 (qué son «los mismos datos»), 38 (diálogo), 40 a 42 (contenido) y 48 (interfaces). DR-7 sigue.
- **030:** el punto 6 de D-39 («solo cuadra el efectivo») y los criterios 23, 26, 28, 34 y 37 en lo que muestran y aceptan.
- **019:** el monto de un pago desde caja, múltiplo de 0.10; el externo no cambia.
- **033:** los criterios 25 (forma del cierre y totales), 34 (hojas del Excel) y 42 (pantalla), en lo que toca a R3.
- **038:** ninguno. **039:** no debe permitir cobros en efectivo con céntimos sueltos (hoy el redondeo al sol lo asegura); un pago de
  varios meses sigue siendo un solo movimiento con su método; `AJUSTAR_MONTO_COBRO` no es `AJUSTAR_CAJA`, que sigue siendo solo del
  administrador; y las dos tocan `lecturas-por-rango.ts` y `exportacion/documentos.ts`: la segunda en unirse actualiza su rama.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (040): …», antes de implementar. Las utilidades absorben casi todo: `cuerpoCierre({ montoDeclarado })`
pasa a armar el desglose de ese monto (y falla si no se puede formar), y `filaCierreValida` y `cerrarCajaDePrueba` llenan las
columnas nuevas. Una prueba que solo usa esas utilidades no se edita.

| Archivos | Motivo |
| --- | --- |
| `backend/test/utilidades/`: `caja.ts`, `caja-historial.ts`, `caja-resumen-del-dia.ts`, `caja-turnos.ts`, `reportes.ts`, `reportes-comprobaciones.ts`, `sembradores.ts` | Cuerpo del cierre, columnas, formas de respuesta y modelo de R3. El declarado por defecto es el esperado bajado al 0.10; si sobra algo, con observación |
| `caja/cierre.test.ts` | 29 y 30: el total escrito a mano ya no existe, así que sus 400 pasan al desglose y a los declarados; «Yape no cuenta para el efectivo» se conserva y suma su diferencia; el caso de un céntimo pasa a una caja con céntimos (16); 34: «otro monto» pasa a otro desglose |
| `caja/checks.test.ts` | 4 c: 126.49, 126.51 y 99999.99 no se pueden formar; pasan a 126.40, 126.60 y 99999.90 para fallar por su propio `CHECK`; los `NaN` suman las columnas nuevas |
| `caja/tablas.test.ts`, `caja/privilegios.test.ts` | Lista exacta de columnas obligatorias; el `UPDATE` prohibido suma las nuevas |
| `caja/caja-actual`, `caja/detalle`, `caja/historial-lista`, `caja-turnos/resumen-del-dia-fecha-y-totales`, `caja-turnos/resumen-del-dia-alcance`; `packages/contratos/src/caja-historial-protegido.test.ts` y `caja-resumen-del-dia-protegido.test.ts` | Claves exactas del cierre y de los totales. En la de fecha y totales, los declarados 13.25 y 0.23 pasan a montos que se pueden contar, sin tocar los esperados con céntimos |
| `caja/apertura`, `caja/apertura-carreras`, `caja/egresos`, `caja/ingreso-interfaz` (solo sus egresos), `caja-turnos/apertura-por-persona`, `caja-turnos/ajuste-registrar`, `caja-turnos/ajuste-idempotencia`; `pagos-entrenadores/caja-rechazos`, `idempotencia` (solo desde caja), `interfaces-caja` | P-1: «un céntimo más» pasa a «diez céntimos más» (100.01 → 100.10; 99999.99 → 99999.90) y cada borde sigue probándose. **Si P-1 se responde que no, no cambian** |
| `pagos-entrenadores/cierre-con-pago`, y toda prueba que cierre por la API una caja con Yape o transferencia | Declaran esos métodos para que el cierre siga cuadrando |
| `reportes/cuadre.test.ts` y las que comparan las claves o las hojas de R3 | Claves nuevas y la hoja «Cierres» |
| `backend/src/modulos/caja/pdf/cierre-pdf-senal-protegido.test.ts`; `frontend/src/modulos/caja/DescargaPdf*.test.tsx` | Solo el cierre de ejemplo, con los campos nuevos |
| `e2e/pruebas/caja-por-turnos.spec.ts` | «Efectivo contado» deja de ser un campo: cuenta por denominación y escribe quién recibió |

No cambian: `esperado-protegido`, `caja-dinero-protegido`, `cierre-carreras`, `cierre-por-persona`, `trigger-caja-cerrada`, `modelo-*`
de la 030, `rls-llaves`, `indices-unicos` ni las de permisos, alcance y cola del PDF.

## Riesgos aceptados

- **Se puede copiar el esperado.** Se ve antes de contar (DR-7), y con el Yape basta escribir el mismo número. Lo mitigan el desglose, la
  auditoría y la comparación del administrador con su cuenta.
- **El nombre de quien recibe no se comprueba.** Es texto libre porque el dueño puede no tener usuario. Queda en el PDF, que se puede
  imprimir y firmar.
- **El nombre es un dato personal** de alguien que quizá no es usuario. Solo lo ve quien ya ve esa caja.
- **Más pasos al cerrar.** Es lo que se pidió; la suma automática y Enter lo aligeran.

## Decisiones

Técnicas, propuestas al orquestador; la alternativa descartada está en `plan.md`.

- **DT-1.** El desglose va en once columnas de `cierres_caja`: la misma fila comprueba que suma el efectivo contado.
- **DT-2.** `montoDeclarado` y `diferencia` conservan su nombre y su sentido (efectivo); lo nuevo se agrega al lado.
- **DT-3.** La API suma con `sumarDesglose`, la misma función de la web, y la base lo vuelve a comprobar.
- **DT-4.** `MIXTO` como cuarto resultado; la diferencia total se muestra, pero nunca decide si cuadra.
- **DT-5.** El desglose, solo en el detalle, «Tu caja» y el PDF; las listas y R3 llevan los totales por método y quién recibió.
- **DT-6.** R3 se exporta en dos hojas: con 26 columnas, una sola no se lee en el PDF.
- **DT-7.** El 0.10 se exige en los contratos y las interfaces, no con un `CHECK` en `cajas` ni en `movimientos_caja`.
- **DT-8.** `recibidoPor` cuenta para la idempotencia; la observación sigue sin contar.
- **DT-9.** La migración completa los cierres de ejemplo en vez de borrarlos.

## Preguntas abiertas

- **P-1. Céntimos que no se pueden contar.** Si alguien abre con S/ 50.05 o registra un egreso de S/ 12.35, la caja nunca puede
  cuadrar, porque la moneda más pequeña es de 0.10. **Propuesta:** el monto inicial, los egresos, los ajustes y los pagos a
  entrenador desde caja solo aceptan montos de diez en diez céntimos: se escribe lo que de verdad salió del cajón (12.30, aunque
  la boleta diga 12.35). Alternativa: aceptarlos y que ese cierre siempre pida explicar la diferencia. **Provisional:** la
  propuesta (criterios 15 y 26).
- **P-2. Cobro anotado con el método equivocado.** Se ve al cerrar: falta en uno lo mismo que sobra en el otro. El ajuste de D-39
  no sirve, porque mueve efectivo en la caja del administrador y aquí no falta dinero: descuadraría esa caja. **Propuesta:** en esta
  entrega se explica en la observación y el cobro queda como se registró, también en los reportes de ingresos. Si pasa seguido, una
  historia aparte para que el administrador corrija el método, con motivo y auditoría. **Provisional:** la propuesta (criterio 13).
- **P-3. ¿Contra qué se declara el Yape?** La cuenta de Yape es una sola y puede haber varias cajas a la vez; además, un Yape de
  anoche entra a la caja de quien lo aprueba hoy. **Propuesta:** cada persona declara la suma de los Yape y transferencias que
  entraron a **su** caja, comprobados uno por uno en la aplicación, y no el total del día; el diálogo le muestra la lista.
  **Provisional:** la propuesta (criterio 22).
