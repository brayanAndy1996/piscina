# 033 · Plan técnico

## Módulos afectados

- `packages/contratos/src/reportes.ts` (nuevo), exportado en el índice del paquete: nombres de reporte, rango (días y meses)
  con sus mensajes, filtros por reporte (estrictos), respuestas por reporte, opciones y `TOPE_DE_FILAS_DE_REPORTE`.
- `backend/src/modulos/reportes/` (nuevo):
  - `reportes.controller.ts`: las rutas JSON, `opciones` y las de archivo (`/xlsx`, `/pdf`);
  - `acceso.ts`: alcance por reporte, `personaId` propio, orden de las comprobaciones;
  - `rango.ts` (o en contratos): valores por omisión con el reloj y comprobación de «no futuro»;
  - un servicio por reporte (`ingresos.service.ts`, `ingresos-diarios.service.ts`, `cierres.service.ts`,
    `pagos-yape.service.ts`, `descuentos.service.ts`, `pagos-entrenadores.service.ts`) y `opciones.service.ts`;
  - `dominio/`: agrupación por día, semana y mes; sumas con `Decimal`; armado de cada respuesta; conversión de cada
    respuesta en un `DocumentoDeReporte` (puro, sin Nest);
  - `exportacion/`: `documento.ts` (el modelo común), `excel.ts` (generador con `exceljs`), `pdf.ts` (generador con
    `pdfkit`), `cola.ts` (la instancia de la cola de exportación) y `exportacion.service.ts` (turno, re-verificación,
    lectura, generación, nombre del archivo). Es la base que reutilizan la 034 y la 036;
  - `reportes.module.ts`, registrado en el módulo de la aplicación.
- `backend/src/modulos/caja/`:
  - `lecturas-por-rango.ts` (nuevo): ingresos por día, método y concepto con filtros; egresos por concepto; cajas del rango
    con sus montos y su cierre vigente; ingresos con detalle (para R2 y R9). Todas reciben el alcance (`condicionDeAlcance`)
    y la persona;
  - `index.ts`: exporta lo anterior, `condicionDeAlcance` y `textoParaPdf`;
  - `pdf/cola-pdf.ts`: la lógica pasa a una clase genérica con límites (DT-6); `ColaPdfCierre` y `LIMITES_PDF_CIERRE` siguen
    exportados igual;
  - `head-sin-ruta.ts`: `PREFIJOS_SIN_HEAD` suma `/reportes`.
- `backend/src/modulos/descuentos/index.ts` o `pagos/index.ts`: exporta `totalACobrar`, `montoDescontado` y
  `datosDelTotalDeLaFila` si todavía no.
- `backend/src/modulos/pagos-entrenadores/index.ts`: exporta `listarPagos`.
- `backend/package.json`: `exceljs` (DT-5).
- `frontend/src/modulos/reportes/` (nuevo): `api.ts`, `hooks.ts`, `PaginaReportes.tsx`, un componente de filtros y uno de
  resultados por reporte, y `descargar.ts`.
- `frontend/src/modulos/panel/opciones.ts` y el enrutador: opción «Reportes» y ruta `/panel/reportes`.
- `docs/arquitectura.md` y la guía de uso (documentador).

## Diseño

### Acceso (criterios 1 a 4, 7, 8 y 40)

`ReportesController` en `@Controller('reportes')`, cada ruta con `@Permiso('VER_REPORTES_FINANCIEROS')` y
`@Header('Cache-Control', 'no-store')` (también en los errores: el filtro global ya lo pone en las rutas con esa cabecera,
comprobarlo como en la 032). El middleware y el guard deciden sesión, academia activa, cambio obligatorio y permiso.
Después, en este orden y antes de leer:

1. `alcance = alcanceDeCajas(rol)`; si es `NADA`, o el reporte exige `TODO` (R9, R14) y no lo es, `sinPermiso()`.
2. Validar la consulta con el esquema estricto del reporte (`consultaCruda(solicitud)`, como el listado de mensualidades y
   la 032): un parámetro repetido llega como arreglo y falla.
3. Con `SU_CAJA` y `personaId` distinto de `sesion.usuario.id`: `sinPermiso()`.
4. Aplicar los valores por omisión del rango con `hoyEnLima(reloj.ahora())` y comprobar que `hasta` no es futuro.

Las rutas de archivo comparten los pasos 1 a 4 con las JSON: el controlador llama a una función común antes de pedir el
turno, así un 403 o un 400 no ocupa la cola.

### Lectura (criterios 5, 6, 10 a 31)

Cada servicio corre una sola `conAcademia(academiaId, …, { aislamiento: 'RepeatableRead' })`, sin `bloquearActorVigente`,
sin `FOR UPDATE` y sin auditoría. «Ahora» se toma **dentro** de la transacción (corrige la observación de la ronda 1 de
la 032). Antes de leer el detalle, cuenta las filas (`count(*)` con las mismas condiciones) y lanza 422 si pasan del tope:
así no se trae nada de más.

- **R1:** dos consultas agregadas sobre `cajas c JOIN movimientos_caja m` (con `c.fecha BETWEEN desde AND hasta`,
  `condicionDeAlcance`, `c.abierta_por = personaId` opcional), `LEFT JOIN pagos p` y `LEFT JOIN matriculas mt` para `planId` y
  `codigo` (`LEFT JOIN descuentos d`, comparando con el código normalizado). La de ingresos agrupa por `c.fecha`,
  `m.concepto` y `m.metodo` (como mucho 366 × 4 × 3 filas); la de egresos, por `m.concepto`. El dominio arma `porDia`
  (rellenando los días sin filas), `porSemana`, `porMes`, `ingresos.total` y `porConcepto` con `Decimal`. Los descuentos: una
  tercera consulta trae, de los ingresos con `mt.descuento_id` no nulo, las columnas de `FilaDeMatriculaConDescuento` y el
  dominio suma `totalSinDescuento`, `montoDescontado` y el monto del ingreso. Prueba de que `montoDescontado` = `totalSinDescuento`
  − `totalCobrado` en cada fila (el total cobrado es `totalACobrar`, que es el monto del pago).
- **R2:** la misma base que R1 sin agrupar, con `JOIN usuarios` (persona de la caja), `LEFT JOIN alumnos`, `LEFT JOIN planes`,
  `LEFT JOIN clases_particulares` (mes de la clase) y `p.numero_operacion`. `porDia` y `totales` con el dominio de R1.
- **R3:** una consulta como la del resumen del día pero por rango (`c.fecha BETWEEN`), con el `LATERAL` del cierre vigente
  (`reabierto_en IS NULL`). Los montos de cada caja (esperado, diferencia, resultado) con `esperadoDeCaja` y
  `calcularDiferencia` del dominio de caja, y los totales con `sumarTotalesDelDia` (que suma un conjunto de cajas). No se
  cambia `ResumenDelDiaService`: la consulta nueva vive en `caja/lecturas-por-rango.ts`.
- **R8:** `pagos p` con `p.metodo <> 'EFECTIVO'`, `p.estado IN (…)`, `p.registrado_en >= inicio(desde) AND p.registrado_en <
  inicio(hasta + 1)` (instantes calculados con `@date-fns/tz` en Lima), `JOIN alumnos`, `LEFT JOIN matriculas`, `LEFT JOIN
  clases_particulares`, `LEFT JOIN usuarios v` (quien rechazó). Con `SU_CAJA`: `AND (p.estado = 'PENDIENTE_VERIFICACION' OR
  p.verificado_por = sesion.usuario.id)`.
- **R9:** la base de R2 restringida a ingresos con `mt.descuento_id` no nulo y `p.estado = 'CONFIRMADO'` (un ingreso con
  pago siempre es de un pago confirmado: lo garantiza el trigger de la 007), con `d.codigo`, `d.tipo` y `d.valor` actuales
  (el tipo y el valor aplicados están en la matrícula y son los que se usan para el cálculo). El dominio agrupa por código.
- **R14:** `listarPagos(tx, { desde, hasta, entrenadorId })` de la 019, filtrando `estado = 'CANCELADO'`. El tope de 12
  meses lo pone el esquema de la 033 (la 019 permite 36).
- **Opciones:** tres consultas cortas (`usuarios` con rol `ADMIN` o `SECRETARIA`, `planes`, y con `TODO`, `usuarios` con
  rol `ENTRENADOR` y `descuentos.codigo`).

Cada respuesta se valida con su esquema (`parse`) antes de salir, como en la 032.

### Exportación (criterios 32 a 39)

Flujo de `ExportacionService.exportar(sesion, reporte, consulta, formato, opciones)`, calcado de `HistorialService.pdf`:

1. Comprobaciones de acceso y parámetros (ya hechas por el controlador).
2. `liberar = await cola.turno({ usuarioId, academiaId }, senal)`; 429 si no hay lugar.
3. `vigente = await opciones.volverAVerificar()` (`SesionAcademiaService.volverAVerificar(solicitud,
   'VER_REPORTES_FINANCIEROS')`), y vuelve a aplicar el paso 1 del acceso con el rol vigente (R9 y R14 piden `TODO`; con
   `SU_CAJA`, el `personaId` propio).
4. `respuesta = await servicioDelReporte.leer(vigente, consulta)`: la misma función y la misma validación del JSON.
5. Fuera de la transacción: `documento = documentoDe{Reporte}(respuesta, contexto)` (puro) y `buffer = await
   generador.generar(documento, senal)`.
6. `finally { liberar() }`. El controlador escribe las cabeceras con el `Buffer` completo (como el PDF del cierre); si el
   cliente cortó, no escribe nada y no registra un 500.

`DocumentoDeReporte` (en `exportacion/documento.ts`):

```text
{ titulo, academia, periodo: texto, filtros: [{ etiqueta, valor }], alcance: texto | null, generado: texto,
  hojas: [{ nombre, columnas: [{ titulo, tipo: 'texto' | 'monto' | 'montoConSigno' | 'entero' | 'fecha' | 'fechaHora'
  | 'mes', ancho }], filas: [[celda…]], total: [celda…] | null, vacia: texto }] }
```

Las celdas de monto viajan como texto de dos decimales (nunca `number`) hasta el generador. El generador de Excel las
convierte a número una sola vez al escribir la celda (`Number(texto)`, exacto para dos decimales) con `numFmt
'"S/ "#,##0.00'`; las fechas, con `new Date(Date.UTC(a, m − 1, d))` y `numFmt 'dd/mm/yyyy'` (el día de Lima ya viene en el
texto); las de fecha y hora, con la hora de Lima armada igual. Los textos con `cell.value = texto` (cadena: `exceljs` nunca
la convierte en fórmula). `workbook.creator = 'AquaGestión'`, `views: [{ state: 'frozen', ySplit: filaDeTitulos }]`,
`workbook.xlsx.writeBuffer()`.

El generador de PDF es una generalización del PDF del cierre: A4 horizontal, `bufferPages: true` para el pie «Página N de
M», tabla con columnas proporcionales al ancho, encabezado repetido, tramos de 5 ms con `setImmediate` y la señal de aborto,
`textoParaPdf` en cada texto, `info.Title` sin textos de usuarios y `CreationDate` = `generadoEn`.

Las pruebas de integración reemplazan los generadores (`overrideProvider`) para recibir el documento (criterio 34) y, por
separado, leen el Excel real con `exceljs` (`workbook.xlsx.load(buffer)`) y el PDF real con `compress: false` en una prueba
unitaria del generador.

### Web (criterios 41 a 44)

- `useOpcionesDeReportes()` y `useReporte(nombre, filtros, habilitado)` con TanStack Query (clave con el nombre y los
  filtros, `staleTime: 0`); el reporte se pide al pulsar «Ver reporte», no al escribir.
- `descargar(ruta, filtros)`: `fetch` con credenciales, `blob()`, nombre desde `Content-Disposition`, `URL.createObjectURL`
  y un `<a download>` temporal, y `revokeObjectURL` al terminar. Errores leídos del JSON.
- Montos con `formatearSoles` y fechas con las utilidades de `lib/`; componentes de `componentes/ui.tsx`. Paginación de 50
  filas en el cliente.
- La opción del menú usa `permiso: 'VER_REPORTES_FINANCIEROS'` (sin alcance: la ven `TODO` y `SU_CAJA`).

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Un módulo `reportes` con rutas `/api/reportes/{reporte}`, `/{reporte}/xlsx` y `/{reporte}/pdf`. | Un parámetro `?formato=`. | Cada ruta tiene un solo tipo de respuesta, el contrato JSON queda limpio y el formato no se mezcla con los filtros estrictos. |
| DT-2. Permiso `VER_REPORTES_FINANCIEROS` con `alcanceDeCajas`; R9 y R14 exigen `TODO`. | Filas nuevas en la matriz (`VER_REPORTE_DESCUENTOS`…). | Es la fila 2.1 que corresponde; filas nuevas cambiarían pruebas protegidas que fijan la matriz completa (DT-1 de la 032). |
| DT-3. Lecturas nuevas por rango en el módulo de caja (`lecturas-por-rango.ts`), reutilizando `condicionDeAlcance`, `esperadoDeCaja`, `calcularDiferencia` y `sumarTotalesDelDia`. | Llamar a `ResumenDelDiaService` día por día, o cambiarlo. | Hasta 366 llamadas no es razonable; cambiarlo tocaría código con pruebas protegidas. Las pruebas comparan las cifras con el resumen del día y el historial. |
| DT-4. Un modelo común `DocumentoDeReporte` y dos generadores genéricos; cada reporte solo arma su documento (función pura). | Un generador de Excel y uno de PDF por reporte. | El Excel y el PDF dicen lo mismo por construcción, se prueba el documento sin abrir archivos, y la 034 y la 036 solo escriben su función de documento. |
| DT-5. `exceljs` (licencia MIT, JavaScript puro, sin binarios por sistema) en `backend/`, con versión fija en `package-lock.json`; `writeBuffer` en memoria. | Generar CSV, o `xlsx` (SheetJS). | RNF-11 pide `.xlsx`; `exceljs` ya está en el stack de D-25, escribe formatos de número y fecha, y funciona igual en Windows (la integración continua de Windows lo confirma). |
| DT-5 b. Se acepta `exceljs` 4.4.0 (la última) con los avisos de `npm audit` de sus dependencias (`unzipper`, Zip Slip al **extraer** un zip; `uuid`, `archiver`, `glob`; todos moderados o altos, ninguno crítico propio). El sistema solo **escribe** archivos en memoria y nunca lee ni extrae un `.xlsx` recibido; las pruebas leen solo los que genera el propio sistema, en memoria. Regla: ningún código de producción usa `workbook.xlsx.read`/`load` sobre datos de afuera. Revisar al salir una versión que actualice esas dependencias. | Forzar `overrides` de npm sobre dependencias internas de `exceljs`. | Las rutas vulnerables no se usan; los `overrides` podrían romper `exceljs` sin aviso. |
| DT-6. La cola del PDF del cierre pasa a una clase genérica `ColaDeGeneracion(limites)`; `ColaPdfCierre` la extiende con sus límites, y la exportación tiene su propia instancia (`ColaDeExportacion`, mismos límites). | Copiar la cola, o compartir la del cierre. | Sin copia de una lógica ya atacada; colas separadas para que los reportes no frenen el PDF del cierre. Si una prueba protegida de la 006b dejara de pasar, se vuelve a la copia (sin tocar la prueba). |
| DT-7. La sesión se vuelve a comprobar con el turno y el alcance se recalcula con el rol vigente. | Usar la sesión del inicio de la petición. | Una descarga puede esperar en la cola; es la regla del PDF del cierre (006b, criterio 53). |
| DT-8. Montos en Excel como número con formato de soles; totales como valores calculados con `Decimal`, no fórmulas. | Montos como texto, o totales con `SUM`. | Pedido de la historia (números, no texto); los totales con `Decimal` son los mismos del JSON y no dependen de cómo Excel suma. |
| DT-9. Fechas como fecha de Excel armada desde el día de Lima en UTC; meses como texto. | Fechas como texto. | Se pueden ordenar y filtrar en Excel, y no dependen de la zona del servidor. |
| DT-10. Tope de 5 000 filas de detalle con 422 (P4), contando antes de leer. | Cortar en silencio, o paginar la API. | Un reporte de dinero cortado engaña; D-42 punto 7 ya prevé exportar en partes. |
| DT-11. `GET /api/reportes/opciones` con lo que cada alcance puede filtrar. | Que la web use `/api/usuarios`, `/api/descuentos` y `/api/planes`. | Esas rutas son solo del administrador o traen más datos de los necesarios; las opciones dependen del alcance y deben decidirse en la API. |
| DT-12. Semana de lunes a domingo, recortada al rango. | Semanas de 7 días desde `desde`, o semanas ISO sin recortar. | Es la semana de uso común en Perú y cada semana suma solo días del rango (las sumas cuadran con el total). |
| DT-13. Un filtro (`planId`, `personaId` del administrador, `entrenadorId`, `codigo`) que no existe en la academia da 200 en cero. | 400 o 404. | No delata si el id existe en otra academia y es lo esperado de un filtro sin coincidencias. |
| DT-14. La persona de un ingreso es la dueña de la caja (`cajas.abierta_por`). | `movimientos_caja.registrado_por`. | Desde la 030 son la misma; con la dueña de la caja el filtro coincide con el alcance, R3 y el historial. |
| DT-15. R8 filtra por la fecha de envío del pago, en Lima. | Por la fecha de verificación. | Un pendiente no tiene fecha de verificación; una sola fecha para los dos estados. La de verificación se muestra. |
| DT-16. Nombre del archivo `{nombreCorto}-{reporte}-{desde}-al-{hasta}.{ext}`, solo ASCII. | Con el nombre de la academia. | El nombre corto ya es ASCII (D-27) y no necesita codificación en `Content-Disposition`. |
| DT-17. `textoParaPdf` se importa del `index.ts` de caja. | Moverlo a `comun/`. | Moverlo tocaría las importaciones de pruebas existentes de la 006b; basta con exportarlo. |
| DT-18. Una sola pantalla `/panel/reportes` con selector de reporte. | Una página por reporte en el menú. | Seis opciones más en el menú lo saturan; el selector deja espacio para los de la 034. |
| DT-19. Sin E2E de Playwright. | Un flujo E2E de descarga. | No es un flujo crítico de punta a punta; bastan integración contra PostgreSQL real, unitarias de los generadores y componentes. |
| DT-20. «Ahora» se calcula dentro de la transacción de lectura. | Antes de abrirla, como la 032. | Cierra la observación de la ronda 1 de la 032 sin costo. |
| DT-21. Los generadores arrancan en el orden de los turnos. `ExportacionService.exportar` guarda en `ultimoArranque` la promesa de la última descarga que recibió turno: cada una espera a que la anterior llame a su generador (o termine sin llamarlo) antes de llamar al suyo (`exportacion/exportacion.service.ts`). | Llamar al generador en cuanto termina su lectura. | La cola es justa de punta a punta: una lectura más rápida no adelanta a una descarga que recibió su turno antes. |
| DT-22. Con `SU_CAJA` no va la línea «Persona» de los filtros en palabras, ni en el Excel ni en el PDF (`filtrosEnPalabras`, en `exportacion/documentos.ts`): la persona es quien pide el archivo, y la línea «Solo las cajas de …» ya lo dice. Un plan, una persona o un código que no existe en la academia aparece como «No se encontró» (la respuesta JSON no lo devuelve, criterio 15). | Mostrar «Persona: {quien pide}» también a la secretaria. | Repetir su nombre no aporta nada, y el archivo queda igual con o sin el filtro propio (criterio 7 e). |
| DT-23. El esquema de la respuesta de R9 se llama `respuestaUsoDeDescuentosSchema` (`packages/contratos/src/reportes.ts`). | `respuestaDescuentosSchema`, el nombre natural. | Ese nombre ya lo usa la 015 para `GET /api/descuentos` (`packages/contratos/src/descuentos.ts`), y el índice del paquete exporta los dos: uno no puede tapar al otro. |
| DT-24. La lectura de R9 vive en `caja/lecturas-por-rango.ts` (`contarUsosDeDescuentoPorRango` y `leerUsosDeDescuentoPorRango`: la base de R2 restringida a los ingresos con código de pagos confirmados), y la de R8 en `pagos/lectura-por-rango.ts` (`contarPagosPorVerificarPorRango` y `leerPagosPorVerificarPorRango`). | Una consulta propia dentro de `reportes/`. | Como en DT-3, cada lectura vive con el módulo dueño de sus tablas y de su `academia_id`; el reporte solo la llama dentro de su transacción y arma el documento. |
| DT-25. `listarPagos` de la 019 (`pagos-entrenadores/lectura.ts`) gana un `estado` opcional en su filtro, y se exporta `contarPagos` con el mismo filtro. Sin `estado`, la consulta de la pantalla de la 019 no cambia. | Una consulta nueva para R14, o un parámetro que cambie el resultado de la 019. | Las filas de R14 son las `CANCELADO` de `GET /api/pagos-entrenadores` (criterio 31): con la misma función no pueden divergir, y el tope de 5 000 filas cuenta con la misma condición. |
| DT-26. En el Excel de R9, el valor de un código va como texto («15 %», «S/ 20.00 fijo»), no como número con formato. | Un número con formato de porcentaje o de soles. | En una misma columna conviven porcentajes y montos fijos, y un solo formato no sirve. El texto dice qué tipo de valor es y no se suma (los montos de la hoja sí son números, DT-8). |
| DT-27. En R14, `desdeCaja` y `externo` son montos del reporte completo: en el Excel van en la fila «Total» de la hoja «Por entrenador», y las filas de cada entrenador los dejan vacíos. | Repartirlos por entrenador, con un campo nuevo en `porEntrenador`. | El contrato de `porEntrenador` (criterio 31) trae `entrenador`, `cantidad` y `monto`, y la spec no pide separarlos por entrenador. Queda como deuda (a) de la 033b en `specs/backlog.md` (B2 de la ronda 1). |

## Migraciones

- Ninguna. Si la prueba de rendimiento de 12 meses (unos 20 000 movimientos) tarda más de 2 s, se agrega un índice en
  `movimientos_caja (academia_id, caja_id, tipo)` en una migración aparte, anotada como DT.

## Riesgos

- **Que las cifras dejen de cuadrar con la caja.** Mitigación: las funciones de dominio de caja se reutilizan, y las pruebas
  de los criterios 21, 23 y 25 comparan contra el resumen del día y el historial en el mismo instante.
- **Las pruebas protegidas de la cola de la 006b.** Si la generalización de DT-6 cambia su comportamiento, se descarta y se
  copia la clase. Ninguna prueba protegida se toca.
- **Tamaño de `exceljs`.** Suma dependencias al backend (no al frontend). Se revisa `npm audit` y que `npm ci` pase en
  Windows en la integración continua.
- **Memoria.** Un Excel de 5 000 filas ocupa unos pocos MB en memoria; con 2 generaciones a la vez y 8 en espera, está
  acotado.
- **Pruebas de la web que fijan el menú.** Si alguna prueba no protegida cuenta las opciones del menú del administrador o
  de la secretaria, se ajusta en el commit de la web.
