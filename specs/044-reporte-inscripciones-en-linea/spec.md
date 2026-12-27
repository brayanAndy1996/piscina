# 044 · Reporte de inscripciones en línea

- **Historias y requerimientos:** HU-01, HU-08, HU-29; RN-04, RN-22; RNF-05, RNF-06, RNF-11, RNF-12; secciones 2.1 y 10; D-04, D-23, D-24, D-29, D-31,
  D-34, D-35, D-39, D-42 (puntos 2 y 7) y **D-43, punto 21, P10 y P12**.
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md) (D-43). Va después de la [039](../039-cobro/spec.md) (criterio 27: un pago, una fila, con su
  solicitud y sus meses) y reutiliza la base de la [033](../033-reportes-dinero/spec.md).
- **Ruta crítica:** en parte. Datos y fotos de menores que salen del sistema en un archivo, permisos, aislamiento entre academias y dinero que cuadra con la caja.
- **Estado:** aprobada por Bryan el 26/12/2026, con las propuestas de P-1 a P-3.

## Objetivo

El administrador necesita revisar quiénes se inscribieron por la página web y pagaron por Yape o transferencia, con sus datos, el voucher y la foto, y llevárselo en
un Excel. Es un reporte más de la pantalla «Reportes»: «Inscripciones en línea» (R17).

Una sola entrega. No cambia la base de datos ni ningún reporte existente.

## Clasificación de ruta crítica

- **Quién lo ve y de qué academia (1 a 4):** es el único reporte con DNI, celulares y fotos, muchas veces de menores (Ley 29733).
- **Qué entra y cuánto suma (5 a 8):** un pago de más, de menos o repetido hace desconfiar de la caja.
- **Qué lleva el archivo y cómo se arma (10 a 14):** el archivo sale del sistema; no puede llevar de más, mezclar fotos ni dejar sin servicio a otra academia.

Los demás llevan _(prueba obligatoria)_ o los verifica el revisor.

## Definiciones

Se reutilizan de la 033: hoy, rango, fecha de una caja, alcance `TODO` y tope de 5 000 filas. A y B son academias; AD, un administrador de A; S, una secretaria.

- **Inscripción en línea:** la solicitud que la persona envió sola desde el formulario público, sin sesión de recepción (`registrada_por` nulo).
- **Inscripción en línea pagada:** una inscripción en línea cuyo cobro tiene un pago **`CONFIRMADO`** por `YAPE` o `TRANSFERENCIA`. Es una fila por pago, tenga uno o
  doce meses. Un cobro tiene como mucho un pago confirmado (039), así que también es una fila por inscripción.
- **Quién envió el comprobante (P-1):** la persona, desde su enlace (`pagos.registrado_por` nulo), o recepción, porque llegó por WhatsApp o en el mostrador (D-34).
- **Fecha:** la de la caja en que entró el pago al aprobarse, la misma de R1, R2 y R9 (D-04, D-39).
- **Tope del archivo:** 200 inscripciones, porque lleva dos imágenes por fila (DT-4).

## Criterios de aceptación

### Acceso y aislamiento

1. **Quién lo ve.** `GET /api/reportes/inscripciones-en-linea` y `…/xlsx` piden `VER_REPORTES_FINANCIEROS` con alcance `TODO`, como R9 y R14: AD, 200;
   `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`, también para verlo en pantalla; sin sesión o con la del Superadmin, 401. Con la academia suspendida o el
   cambio de contraseña pendiente, los 403 de siempre. El 403 va antes que el 400 y ningún error lee la base ni archivos. La matriz sigue en 29 filas. `/pdf`, `HEAD` y
   otros métodos, 404. `no-store` en todas. _(crítico)_ (D-43 punto 21, 2.1, D-29)
2. **La sesión se vuelve a comprobar.** Si la descarga espera su turno y mientras tanto AD pasa a secretaria, lo desactivan o su academia se suspende, recibe el error
   de una petición nueva, sin archivo. _(crítico)_ (033 criterio 38)
3. **Dos academias.** Con inscripciones en línea pagadas en A y en B, algunas con el mismo DNI y el mismo número de operación, AD recibe solo filas, imágenes y totales
   de A. `?academiaId=` o cualquier parámetro que no sea `desde` o `hasta`, o uno repetido, es 400. Cada tabla de la lectura filtra por academia además de la RLS: con una
   transacción de A cuyo `academiaId` se cambió a B, no sale nada de B. Las imágenes se piden al almacén con la academia de la sesión; una clave guardada que apunte a la
   carpeta de B no se lee y sale «No disponible». _(crítico)_ (D-23)
4. **En `opciones`.** Para AD, `reportes` suma `INSCRIPCIONES_EN_LINEA` al final; para S no cambia. _(crítico)_

### Qué entra y cuánto suma

5. **Qué entra y qué no.** Con `RELOJ` fijo se siembran estos casos y solo salen a, b y c:

   | | Caso | ¿Sale? |
   | --- | --- | --- |
   | a | En línea; la persona subió su Yape y se aprobó | Sí, «La persona» |
   | b | En línea; el voucher llegó por WhatsApp, recepción lo registró y se aprobó | Sí, «Recepción» (P-1) |
   | c | En línea; primer comprobante rechazado, segundo aprobado | Sí, una vez, con el voucher del segundo |
   | d | En línea, con el pago en verificación o rechazado | No: está en R8 |
   | e | En línea, vencida o cancelada sin pagar | No |
   | f | En línea, pagada en efectivo en recepción | No |
   | g | Inscrita por recepción, pagada por Yape | No |
   | h | Renovación o clase particular por Yape | No |

   Al aprobar d, aparece en la lectura siguiente. _(crítico)_ (D-43 punto 21, RN-04; P-1)
6. **Fecha y rango.** Entra por la fecha de la caja, que es el día de Lima en que se aprobó (una caja de otro día no recibe cobros). Un Yape enviado el 31/12 a las 20:00 y aprobado
   ese día a las 23:50 es de diciembre; aprobado el 01/01 a las 00:10, con la caja abierta ese día, es de enero. `desde` y `hasta` siguen el criterio 10 de la 033: sin ellas, del día 1 a hoy; como mucho 12 meses; nada
   futuro. Con `TZ=UTC` y `TZ=Asia/Tokyo`, igual. _(crítico)_ (D-04, D-39, D-42 punto 7, RNF-12)
7. **Varios meses.** Una inscripción de enero a marzo por S/ 300 es una fila, con S/ 300, el periodo «enero a marzo de 2027» y su día de caja; no se reparte entre
   meses. El monto es el pagado, con el ajuste si lo hubo. Liberar meses después (039) no la cambia ni la quita: el dinero entró. _(crítico)_ (D-43 punto 6)
8. **Cuadre.** `totales` trae `cantidad`, `yape`, `transferencia` y `monto`, con `Decimal`. En el mismo instante y rango: a) cada fila es un ingreso de R2 con la misma fecha,
   método, monto y número de operación, sin repetirse; b) `yape` es el Yape de R1 con `concepto=INSCRIPCION` menos el de las solicitudes que registró recepción (caso g), y
   lo mismo con la transferencia: si todas fueron en línea, son iguales; c) ninguna fila está también en R8. _(crítico)_ (033 criterios 21 y 23)
9. **Reglas comunes.** Orden: fecha, hora del ingreso y número de movimiento. Un rango sin datos: 200, listas vacías y ceros. Más de 5 000 filas: 422
   `REPORTE_DEMASIADO_GRANDE`. Una sola lectura `REPEATABLE READ`, sin bloquear filas. _(prueba obligatoria)_

### Datos

10. **Qué datos salen, y ninguno más (P-2).** Los esquemas son estrictos y el Excel lleva las mismas columnas que la respuesta, más las dos imágenes:

    | Columna | Por qué hace falta |
    | --- | --- |
    | Fecha, enviado | Ubicar el pago en la caja y saber cuánto esperó |
    | Alumno (apellidos y nombres) | Quién se inscribió |
    | DNI del alumno | Distinguir homónimos y encontrar su ficha |
    | Apoderado (nombre), si tiene | Con un menor, es quien inscribe y paga; suele ser el nombre del voucher |
    | Celular: el del apoderado o, sin él, el del alumno | Llamar si algo del voucher no cuadra |
    | Plan, periodo | Qué compró |
    | Método, número y fecha de la operación, monto | Comparar con el Yape o el banco |
    | Quién envió el comprobante, quién lo verificó | Saber quién responde por el pago |
    | Voucher, foto del alumno | Los pide D-43 |

    No salen la ficha médica ni el contacto de emergencia, la fecha de nacimiento, la edad, el correo, la dirección, el colegio, el DNI y el parentesco del
    apoderado, la IP, el código y el token de la solicitud, los ids ni las claves de los archivos, en la respuesta, en las celdas ni dentro del `.xlsx` (nombres de las
    imágenes, propiedades, comentarios). Un dato corregido (042) sale como está hoy. _(crítico)_ (RNF-05, Ley 29733; P-2)
11. **Las imágenes.** Cada fila lleva **su** voucher (el del pago confirmado) y **su** foto, la actual del alumno, dentro del archivo y en su fila; probado con imágenes de
    distinto color por alumno. La foto es opcional (D-24): sin ella, «Sin foto». Una imagen que falta o no se puede leer dice «No disponible», deja un aviso en el
    registro solo con la academia y el tipo del error, y no impide la descarga. El voucher se reduce a 1 200 píxeles de lado mayor y la foto a 300, sin metadatos. En la respuesta
    JSON no hay imágenes ni enlaces: solo `conFoto`. _(crítico)_ (P10)

### Archivo

12. **Por partes.** El archivo admite hasta 200 inscripciones; con 201, 422 `REPORTE_DEMASIADO_GRANDE` con `detalles.tope` 200, sin leer imágenes ni armar nada. La respuesta
    JSON trae `archivos: [{ desde, hasta, cantidad }]`: el rango pedido partido por fechas, sin huecos ni días repetidos, cada parte con la mayor cantidad que quepa en 200.
    Ejemplo, del 01/12 al 31/12 con 150 el día 1, 60 el día 5 y 140 el día 10: del 01 al 04 (150) y del 05 al 31 (200). Sin datos, una sola parte con 0. La suma de las partes
    es el total. _(crítico)_ (P10)
13. **En memoria y con su propia fila.** El archivo se arma en memoria, sin tocar el disco ni guardarse, y las imágenes se leen después de cerrar la transacción. Tiene su propia
    cola: 1 a la vez, 4 en espera, 1 por persona y 2 por academia; pasado un límite, 429 sin leer nada. Mientras se arma uno de 200, los demás reportes de cualquier
    academia se descargan sin esperar. Si el cliente corta, deja de leer imágenes y libera su lugar, aunque una lectura del
    almacén no termine. Una lectura de más de 15 s cuenta como «No disponible»; a la tercera, 500 y se libera el lugar. Un cliente que deja de recibir pierde, como mucho a los 30 s,
    la conexión. _(crítico)_ (033 criterios 36 y 37)
14. **Queda registrado (P-3).** Cada archivo entregado escribe **una** auditoría `REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO` con quién, cuándo, desde qué IP, `desde`, `hasta` y
    `cantidad`, sin nombres ni DNI. Se escribe con el archivo ya armado y antes de enviarlo: si no se puede escribir, 500 y no hay archivo. Un 4xx o una descarga
    cortada antes no la escriben. Ver el reporte en pantalla no se registra. _(crítico)_ (RNF-05, RNF-06; P-3)
15. **Formato.** `{nombreCorto}-inscripciones-en-linea-{desde}-al-{hasta}.xlsx`, solo ASCII. Una hoja, «Inscripciones», con el encabezado y los formatos del criterio 33 de la 033
    (montos y fechas como tales; un nombre que empieza con `=` es texto), la fila «Total» y la línea «Contiene datos personales y fotos, también de menores de edad. No lo
    compartas.». Los totales son los de ese archivo. _(prueba obligatoria)_ (RNF-11)

### Web y cierre

16. **Web.** «Inscripciones en línea» aparece al final del grupo «Dinero» solo para AD, con «Desde» y «Hasta». El resultado muestra cantidad y totales, y la tabla de 50 en 50 con las
    columnas del criterio 10; en lugar de las imágenes, «Con foto» o «Sin foto». No hay «Descargar PDF». Con una parte, «Descargar Excel»; con varias, un botón por parte: «Del
    01/12/2026 al 04/12/2026 (150)», y se descarga una a la vez. Junto a los botones, el aviso del criterio 15. Un 422 al descargar dice «Hay inscripciones nuevas en estas
    fechas. Vuelve a ver el reporte.». Con 401 o 403 no queda ningún dato a la vista. _(prueba obligatoria)_
17. **Rendimiento.** Un archivo de 200 inscripciones con vouchers de 2 000 píxeles se arma en menos de 60 s y sin que otra petición espere más de 1 s. Se mide y se anota; si
    no se cumple, se baja el tope. _(revisor)_
18. **Documentación.** `docs/arquitectura.md` (y su definición de «en línea», según P-1), la guía de uso y la de Windows: aprobar el Yape de ejemplo de `delfines` y verlo en el
    reporte. La semilla no cambia. _(revisor)_

## Casos límite

- **Aprobación que cruza la medianoche mientras espera:** vale la fecha de la caja en que quedó el ingreso, como en R1 y R2.
- **Caja cerrada después o corregida con un ajuste:** no cambia ninguna fila; el ajuste no es una inscripción.
- **La misma persona se inscribe en línea dos veces y paga las dos:** dos filas.
- **Recepción cambió la foto después:** sale la actual. El voucher nunca cambia.
- **Se aprueba un pago entre ver y descargar:** el archivo lo trae y dice a qué hora se generó; si la parte pasa de 200, 422 (criterio 16).
- **Más de 200 en un solo día:** esa parte sale con su cantidad y sin botón, con «Son más de 200 en un día: no caben en un archivo». Se ven en pantalla.
- **Celdas de imágenes:** se pueden agrandar en Excel; el número de operación va además como texto.

## Reglas de negocio aplicables

- **D-43 punto 21 y P10:** solo en línea, solo Yape o transferencia, con datos, voucher y foto, en Excel, solo el administrador, partido por fechas y sin la ficha médica.
- **D-04, D-39:** el dinero entra al aprobar, en la caja de quien aprueba. **D-34:** recepción puede registrar el comprobante que la persona le muestra.
- **D-42 puntos 2 y 7:** qué ve cada rol; hasta 12 meses por consulta. **D-24:** la foto es opcional.
- La sección 10 pide Excel y PDF para todos los reportes; D-43 pide este solo en Excel, y manda (DT-3).

## Contrato

| Método y ruta | Permiso | Respuestas |
| --- | --- | --- |
| `GET /api/reportes/inscripciones-en-linea?desde&hasta` | `VER_REPORTES_FINANCIEROS` (`TODO`) | 200; 400, 401, 403, 422 |
| `GET /api/reportes/inscripciones-en-linea/xlsx?desde&hasta` | igual | 200 con el archivo; 400, 401, 403, 422, 429 |
| `GET /api/reportes/opciones` | sin cambios | `reportes` suma `INSCRIPCIONES_EN_LINEA` para `TODO` |

```text
{ …cabecera de la 033 (filtros: null),
  inscripciones: [{ fecha, enviadoEn, alumno: Persona, dni, apoderado: Persona | null, celular, plan, periodo, metodo,
                    numeroOperacion, fechaOperacion, monto, comprobantePor: 'PERSONA' | 'RECEPCION', verificadoPor: Persona, conFoto }],
  totales: { cantidad, yape, transferencia, monto },
  archivos: [{ desde, hasta, cantidad }] }
```

- **Esquemas:** en `packages/contratos/src/reportes.ts`, estrictos; `TOPE_DE_INSCRIPCIONES_POR_ARCHIVO = 200`.
- **Eventos y correos:** ninguno. **Permisos:** la matriz no cambia. **Códigos de error:** ninguno nuevo.

## Cambios al modelo de datos

Ninguno: sin migraciones, privilegios ni políticas nuevas. Lee `cajas`, `movimientos_caja`, `pagos`, `cobros`, `solicitudes_inscripcion`, `alumnos`, `apoderados`, `planes` y
`usuarios`, y escribe solo en `auditoria`.

## Fuera de alcance

- Las inscripciones en línea pagadas en efectivo, pendientes, rechazadas o vencidas (R1, R2, R8 y «Solicitudes»), y las renovaciones.
- PDF, un `.zip` con las imágenes, enviar el archivo por correo o programarlo.
- Ver el voucher o la foto dentro del reporte en pantalla: están en la bandeja de pagos y en la ficha.
- Filtros por plan, método o persona. La exportación de otros reportes con imágenes.
- Una pantalla para consultar quién descargó: es de la 036.

## Impacto en especificaciones anteriores

- **033:** `opciones` lista un reporte más para el administrador. La base de exportación gana imágenes en las celdas y dos pasos opcionales; los demás reportes no cambian. Sus P3
  (sin DNI) y P5 (sin auditoría) siguen para los demás: aquí manda D-43, según P-2 y P-3.
- **039:** su criterio 27 llama «en línea» a la que además subió la persona sola. Con P-1, este reporte incluye las dos y dice cuál es cuál.
- **035 y 036:** sin cambios; la 036 encontrará la acción de auditoría nueva.

### Pruebas protegidas existentes que cambian

En un commit «Pruebas protegidas (044): …», antes del código. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa.

| Archivo | Qué cambia y por qué |
| --- | --- |
| `backend/test/integracion/reportes/opciones.test.ts` | La lista de nombres válidos pasa de seis a siete. La de la secretaria no cambia y suma que nunca recibe el nuevo |
| `backend/test/integracion/reportes/permisos-033b.test.ts` | «Al administrador le salen los seis reportes, en orden»: son siete, el nuevo al final. La de la secretaria no cambia |

**No cambian:** las que recorren `REPORTES_033A` y `REPORTES_033B` (rutas, archivos, datos sensibles, RLS, cola), las que cuentan 29 permisos, las listas de tablas y
privilegios, los inventarios de escrituras de 011 y 012 y `cobro-039b/lectura-unica`, que lleva su propia consulta.

**No protegidas que se ajustan:** `packages/contratos/src/reportes-asistencia.test.ts` (cuenta seis nombres) y las de componentes de «Reportes».

## Riesgos aceptados

- **El archivo sale del sistema con DNI, celulares y fotos de menores.** Lo decidió D-43. Lo limitan un solo rol, solo los datos necesarios, el aviso dentro del archivo y, según
  P-3, saber quién lo descargó. Una vez descargado, el sistema no puede protegerlo ni borrarlo.
- **La foto se subió para el carnet, no para un reporte.** Se usa solo dentro de la academia y la ve quien ya la ve en la ficha. Conviene que el texto de protección de datos de la
  inscripción lo cubra; es un texto de la academia, no de esta historia.
- **Más de 200 inscripciones aprobadas en un solo día no caben en un archivo.** Es muy poco probable: se aprueban una por una.
- **Excel pesados:** unos 20 MB con 200 filas; puede no pasar como adjunto de correo, lo que tampoco se recomienda.
- **La cola es por proceso,** como en la 033.

## Decisiones

Técnicas; la alternativa descartada está en `plan.md`.

- **DT-1.** La fecha que manda es la de la caja, como en R1, R2 y R9 (033 P6): es la única con la que el reporte cuadra. La de envío y la de operación van como columnas.
- **DT-2.** Permiso existente con alcance `TODO`; la secretaria tampoco lo ve en pantalla, como R9 y R14.
- **DT-3.** Solo Excel: el PDF no se construye.
- **DT-4.** 200 por archivo y partes por fecha que calcula la API; nunca se corta en silencio.
- **DT-5.** Imágenes reducidas al armar el archivo; no se guardan copias.
- **DT-6.** Cola propia: leer 400 imágenes tarda más que cualquier otro reporte.
- **DT-7.** La respuesta en pantalla no lleva imágenes ni enlaces.
- **DT-8.** Sin cambios en la semilla ni E2E nuevo, como la 033 y la 034: `delfines` ya trae un Yape en línea por aprobar.
- **DT-9.** Servicio propio dentro de `reportes`, sin tocar los seis reportes de dinero.

## Preguntas respondidas

Bryan aprobó las tres propuestas el 26/12/2026. No quedan preguntas abiertas.

- **P-1. Alguien se inscribe solo por la página, pero manda su voucher por WhatsApp y la secretaria lo registra. ¿Sale en este reporte?** A) Sí, con una columna que dice quién envió
  el voucher. B) No: solo si la persona subió el voucher ella misma. **Propuesta: A.** La inscripción sí fue en línea, y desde la 037 el botón de WhatsApp es lo primero que ve la
  persona: con B faltarían muchas. (Criterios 5 y 10.)
- **P-2. D-43 dice «con sus datos» y «sin la ficha médica». ¿Qué datos exactamente?** A) Los necesarios para revisar el pago y llamar a la familia: nombre y DNI del alumno, nombre del
  apoderado, un celular, plan, meses y los datos del pago. B) Todo lo que llenó en el formulario menos la ficha médica: además fecha de nacimiento, dirección, correo, colegio y DNI
  del apoderado. **Propuesta: A.** El archivo sale del sistema y la ley pide llevar solo lo necesario; lo demás está en la ficha. (Criterio 10.)
- **P-3. ¿Guardamos quién descargó este Excel y cuándo?** En los demás reportes dijiste que no, pero esos solo llevan nombres. **Propuesta: sí, solo en este.** Si un día aparece
  fuera de la academia un archivo con fotos de niños, se sabrá quién lo bajó. Nadie tiene que hacer nada: se guarda solo. (Criterio 14.)
