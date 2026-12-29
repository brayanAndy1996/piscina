# 034 · Plan técnico

## Módulos afectados

- `packages/contratos/src/reportes-asistencia.ts` (nuevo), exportado en el índice del paquete: nombres de los siete
  reportes, alcance (`TODO` o `SUS_CLASES`), consultas estrictas (reutilizando `fechaDeReporteSchema`, `mesDeReporteSchema`
  y las funciones de rango de `reportes.ts`), respuestas, opciones. `reportes.ts` de la 033 no cambia, salvo exportar lo que
  haga falta reutilizar (`cabeceraDe` o un equivalente, sin cambiar su comportamiento).
- `backend/src/modulos/reportes/`:
  - `reportes-asistencia.controller.ts` (nuevo): las siete rutas JSON, sus `/xlsx` y `/pdf` y `opciones-asistencia`, con
    `@Permiso('VER_REPORTES_ASISTENCIA')` y `@Header('Cache-Control', 'no-store')`;
  - `acceso-asistencia.ts` (nuevo): alcance de asistencia, permiso del dato, parámetros, entrenador propio y periodo por
    reporte (función pura, como `acceso.ts`);
  - `asistencia/` (nuevo): un servicio de lectura por reporte y `opciones-asistencia.service.ts`;
  - `dominio/`: sesiones y sumas de R4, porcentajes y promedios con `Decimal`, totales de R5, R10, R13 y R15 (puro);
  - `exportacion/`: `ExportacionService` recibe la definición del reporte (DT-5); `documentos-asistencia.ts` con las siete
    funciones de documento;
  - `reportes.module.ts`: registra lo nuevo.
- `backend/src/modulos/asistencia/index.ts`: exporta `leerAsistenciaDelMes` (hoy `leerDelMes` de `consulta.service.ts`, sin
  cambiarla) y una lectura nueva de sesiones por rango (`lectura-por-rango.ts`) para R4 y de las `FUERA_HORARIO` para R13.
- `backend/src/modulos/mensualidades/`: el armado del listado sale de `ListadoDeMensualidadesService` a una función pura
  (`armarListado`) que reciben el listado (corta en 500) y R7 (tope de 5 000) (DT-10).
- `backend/src/modulos/matriculas/index.ts` y `clases/index.ts`: R11 reutiliza `contarOcupacion`,
  `leerMatriculasQueOcupan` y la lectura de clases vigentes del dashboard (exportadas si todavía no).
- `backend/src/modulos/clases-particulares/index.ts`: exporta la lectura del listado de la 016 (con un tope configurable).
- `backend/src/modulos/recuperables/index.ts`: exporta las lecturas de habilitaciones y agendadas con sus estados calculados.
- `backend/src/modulos/cierres/index.ts`: exporta `leerCierresDelRango` y una variante de `leerClasesAfectadas` que cuenta
  alumnos sin traer nombres.
- `backend/src/modulos/auditoria/`: una lectura acotada de `auditoria` por acción y rango (solo `MATRICULA_MONTO_AJUSTADO` y
  `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA`), sin exponer la tabla completa (la consulta general es de la 036).
- `frontend/src/modulos/reportes/`: catálogo con el grupo «Asistencia y operación», filtros y resultados de los siete, la
  búsqueda del alumno de R5; `frontend/src/modulos/panel-entrenador/` (o similar): página «Asistencia de mis clases»;
  `frontend/src/modulos/panel/opciones.ts` y el enrutador.
- `docs/arquitectura.md` y la guía de uso (documentador).

## Diseño

### Acceso (criterios 1 a 4, 7 y 34)

`ReportesDeAsistenciaController` en `@Controller('reportes')`, en el mismo módulo que el de la 033 (las rutas no chocan:
`/reportes` ya está en `PREFIJOS_SIN_HEAD`). El middleware y el guard deciden sesión, academia activa, cambio obligatorio y
`VER_REPORTES_ASISTENCIA`. Después, `resolverConsultaDeAsistencia(reporte, sesion, cruda, ahora)`, en este orden y antes de
leer:

1. `alcance = celdaDelPermiso(sesion, 'VER_REPORTES_ASISTENCIA')`; si no es `TODO` ni `SUS_CLASES`, o es `SUS_CLASES` y el
   reporte no es R4 ni las opciones, `sinPermiso()`.
2. Si el reporte tiene permiso del dato y `!puede(rol, permisoDelDato)`, `sinPermiso()`.
3. Validar la consulta con el esquema estricto del reporte (`consultaCruda`).
4. Con `SUS_CLASES`: `entrenadorId` distinto del propio (comparado en minúsculas) es `sinPermiso()`; el filtro por
   entrenador se fija en el de la sesión.
5. Periodo por reporte con `hoyEnLima(reloj.ahora())` (criterio 11): días como la 033; meses (R5) con
   `rangoDeMesesDeReporte`; mes único (R7); M (R11); con futuro acotado (R10 y R15).

Las rutas de archivo comparten los pasos 1 a 5 antes de pedir el turno.

### Lectura (criterios 5, 6, 11 a 30)

Cada servicio corre una sola `conAcademia(academiaId, …, { aislamiento: 'RepeatableRead' })`, sin bloqueos ni auditoría,
con «ahora» dentro de la transacción y el conteo previo del tope (`count(*)` con las mismas condiciones). Cada respuesta se
valida con su esquema antes de salir.

- **R4:** una consulta agrupada por (`clase_id`, `fecha`) sobre la unión de `asistencias` (con `clase_id` no nulo) y
  `inasistencias` sin cubrir, filtrada por fecha y por las clases que cumplen los filtros (`clases` con `academia_id`, y con
  `SUS_CLASES`, `entrenador_id` de la sesión y `activo`), con `LEFT JOIN recuperaciones_cierre r ON … AND r.vigente` para el
  tipo y las horas de la sesión (como `leerDelMes` de la 009b), y `count(*) FILTER (WHERE …)` para puntuales, tardes,
  `FUERA_HORARIO`, `RECUPERACION` y faltas. `JOIN usuarios` para el entrenador. El dominio arma `porClase`, `totales`,
  promedios y porcentajes con `Decimal` (DT-7).
- **R5:** primero el alumno (`id`, no `CLIENTE`) con la misma condición de `ConsultaDeAsistenciaService.delMes`; sin fila,
  `alumnoNoEncontrado()`. Después, `leerAsistenciaDelMes(tx, alumnoId, mes)` por cada mes del periodo (como mucho 12), en la
  misma transacción (DT-8). El dominio suma los totales.
- **R7:** `leerMensualidadesParaEstado` y `armarListado` con el `mes`, los filtros, `hoy` y `diasPorVencer` (DT-10), sin el
  corte de 500; `mesPagado` sale de la mensualidad elegida (pagada frente a en verificación). El tope de 5 000 se aplica sobre
  las filas armadas, antes de responder.
- **R10:** la lectura del listado de la 016 con su último pago, con el rango y los filtros, sin su tope de 500 (DT-14).
- **R11:** las clases vigentes en M (la lectura del dashboard), `contarOcupacion(tx, claseIds, M, ahora)`,
  `leerMatriculasQueOcupan` para separar `pagados` (`VIGENTE`) y `reservados`, y `extras` = ocupados − pagados − reservados.
- **R13:** cuatro lecturas en la misma transacción: habilitaciones de la 018a (`autorizado_en` en el rango, instantes de Lima
  con `@date-fns/tz`), agendadas de la 018b (`agendada_en`), asistencias `FUERA_HORARIO` (`fecha`) con su motivo de la
  auditoría `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA` (`entidad_id` = la asistencia), y auditorías `MATRICULA_MONTO_AJUSTADO`
  (`fecha_hora`) con la matrícula (`entidad_id`), su plan y su alumno. Los montos de `datos_antes` y `datos_despues` se leen
  como texto y se validan con `montoDeLecturaSchema`. El dominio ordena y cuenta.
- **R15:** `leerCierresDelRango` sin su tope propio (con el del reporte) y, de los vigentes, las clases afectadas con
  `alumnosAfectados` contado con la condición de `leerAlumnosAfectados` (sin nombres) y la recuperación de ese cierre.
- **Opciones:** clases de la academia (con `SUS_CLASES`, las del entrenador), entrenadores y planes.

### Exportación (criterios 31 a 33)

`ExportacionService.exportar` pasa a recibir una `DefinicionDeReporte` en lugar del nombre de un reporte de dinero:
`{ permiso, resolver(sesion, cruda, ahora), leer(academiaId, consulta), documento(lectura, contexto), nombreEnArchivo,
nombreDelArchivo(respuesta) }`. Los seis de dinero se registran con `VER_REPORTES_FINANCIEROS` y su código de hoy; los siete
nuevos, con `VER_REPORTES_ASISTENCIA`. `volverAVerificar` recibe el permiso de la definición. La cola (`ColaDeExportacion`),
el orden de arranque y `atenderDescarga` no cambian: los reportes de asistencia y los de dinero comparten los límites por
persona y por academia. Las funciones de documento reutilizan `DocumentoDeReporte`; el tipo de celda suma `porcentaje`
(número con `numFmt '0.0"%"'`).

### Web (criterios 35 a 39)

- `useOpcionesDeReportesDeAsistencia()`; el selector de `PaginaReportes` agrupa los dos catálogos. Si `opciones` (033)
  responde 403 y `opciones-asistencia` 200, solo se muestra el segundo grupo (no ocurre hoy con ningún rol, pero no rompe).
- R5 usa el buscador existente de alumnos (`POST /api/alumnos/buscar`); el `alumnoId` elegido viaja en la consulta.
- La página del entrenador reutiliza los componentes de filtros y resultados de R4 con las opciones recibidas.
- Porcentajes y promedios se muestran tal como vienen (texto), sin `number`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Siete rutas nuevas bajo `/api/reportes/` con un enum propio (`NOMBRES_DE_REPORTE_DE_ASISTENCIA`); `NOMBRES_DE_REPORTE` de la 033 no cambia. | Sumar los nombres al enum de la 033. | Las pruebas protegidas de la 033 exigen que `reportes` de `opciones` sean solo los seis de dinero; cambiarlas no hace falta. |
| DT-2. Permiso `VER_REPORTES_ASISTENCIA` con su celda (`TODO`, `SUS_CLASES`) más el «permiso del dato» de la pantalla de origen (`puede`). | Filas nuevas en la matriz, o decidir por el nombre del rol. | La matriz ya tiene la fila de 2.1; el permiso del dato separa a la secretaria de lo que hoy solo ve el administrador sin tocar `MATRIZ_PERMISOS` ni sus pruebas (P1). |
| DT-3. El entrenador usa la misma ruta de R4 con el alcance `SUS_CLASES`; su vista está en su panel. | Una ruta aparte en `/api/mi-horario`. | Un solo código de lectura y de archivo para todos; el alcance lo decide la matriz y el entrenador sale de la sesión. |
| DT-4. Opciones propias (`opciones-asistencia`). | Ampliar `GET /api/reportes/opciones`. | Sus pruebas protegidas fijan las claves y los nombres; además, el entrenador no tiene `VER_REPORTES_FINANCIEROS`. |
| DT-5. `ExportacionService` recibe una definición de reporte con su permiso para volver a verificar. | Un segundo servicio de exportación copiado. | Sin copia de una lógica ya atacada (cola, orden de arranque, aborto); la cola y sus límites son los mismos. Si una prueba protegida de la 033 dejara de pasar, se vuelve atrás sin tocarla. |
| DT-6. Una sesión es un par (clase, fecha) con registros (asistencias o faltas). | Calcular las sesiones del calendario (día de la semana, vigencia, cierres). | Cuadra por construcción con la asistencia; no hay historial de activación ni de horario para reconstruir el calendario. Riesgo aceptado en la spec. |
| DT-7. Porcentajes y promedios con `Decimal`, un decimal, mitad hacia arriba, como texto; en Excel, número con `0.0"%"`. | `number` con `toFixed`. | La regla del proyecto: nada de coma flotante en cifras que se comparan. |
| DT-8. R5 reutiliza la lectura del mes de la 009b, una vez por mes, en la misma transacción. | Una consulta nueva de todo el periodo. | Cuadra con la ficha y el panel por construcción (criterio 20); como mucho 12 llamadas. |
| DT-9. R5 con rango de meses (como R14), hasta 12. | Un solo mes. | La sección 10 pide rango; la asistencia se lleva por mes (matrícula y clases restantes). |
| DT-10. El armado del listado de la 010b pasa a una función pura que usan el listado (500) y R7 (5 000). | Copiar la lógica en R7, o llamar al servicio del listado. | Mismos estados y filtros por construcción; el servicio corta en 500 y R7 no debe cortar en silencio. |
| DT-11. R7 es de un solo mes. | Rango de meses. | El estado de la mensualidad es de un mes (010b); es el filtro «mes» de HU-31. |
| DT-12. R10 y R15 admiten `hasta` futuro, como mucho hoy + 12 meses − 1 día, y sin `hasta` el fin del mes de hoy. | Prohibir el futuro como en la 033. | Las clases particulares y los cierres se programan por adelantado; el tope de 12 meses sigue (D-42 punto 7). |
| DT-13. La fecha de una excepción es la del acto, y los ajustes de monto y el motivo del otro horario se leen de la auditoría. | `matriculas.actualizado_en`, o la fecha del cobro. | La auditoría es el único registro de cuándo y quién ajustó (cada ajuste es un evento), y la asistencia en otro horario guarda su motivo solo ahí. La lectura se limita a dos acciones. |
| DT-14. R10 reutiliza la lectura del listado de la 016 sin su tope de 500. | Una consulta nueva. | Mismas filas y mismo último pago que la pantalla (criterio 24). |
| DT-15. R11 reutiliza `contarOcupacion`, `leerMatriculasQueOcupan` y las clases vigentes del dashboard. | Recalcular la ocupación. | Cuadra con el dashboard y con la oferta por construcción (criterio 26). |
| DT-16. «Horario» es `horaInicio` en R4 y R11 (todas las clases de esa hora) y `claseId` en R7 (como el listado). | Un mismo filtro para todos. | En R4 y R11 ya hay filtro por clase; en R7 se respeta el filtro existente del listado. |
| DT-17. Con `SUS_CLASES`: `entrenadorId` propio equivale a sin filtro, otro es 403; un `claseId` que no es suyo da 200 vacío. | 403 también con un `claseId` ajeno. | Igual que la 033 (persona propia y DT-13): ninguna respuesta delata si la clase existe. |
| DT-18. R5 con un alumno que no se puede mostrar responde el 404 `NO_ENCONTRADO` de la 009b. | 200 vacío como un filtro sin coincidencias. | El alumno es el sujeto del reporte, no un filtro; es la respuesta de la ficha y no distingue inexistente de otra academia. |
| DT-19. Una sola pantalla «Reportes» con dos grupos y una página propia para el entrenador. | Una pantalla por reporte. | Mantiene la DT-18 de la 033; el entrenador no tiene el menú «Reportes». |
| DT-20. Sin E2E de Playwright. | Un flujo de descarga. | Como la 033: integración contra PostgreSQL, unitarias del dominio y de los documentos, y componentes. |
| DT-21. Lecturas nuevas en el módulo dueño de cada tabla (asistencia, cierres, recuperables, clases particulares, auditoría), exportadas por su `index.ts`. | Consultas dentro de `reportes/`. | Como DT-3 y DT-24 de la 033: cada tabla con su `academia_id` vive con su módulo. |
| DT-22. R4 pone el tope en la misma consulta: `LIMIT` 5 001 sobre las sesiones (`asistencia/lectura-por-rango.ts`); si llegan más de 5 000, 422. | Un `count(*)` previo con las mismas condiciones (sección «Lectura»). | Una sola consulta decide el tope y nunca trae más de 5 001 filas; un conteo aparte repetiría la misma consulta con sus uniones. |
| DT-23. R5 cuenta el tope mientras lee los meses (corta en cuanto pasa de 5 000, sin leer los que faltan); R7 cuenta las filas que devuelve después de `armarListado`. | Un `count(*)` previo también en R5 y R7. | En R5 lo que se cuenta son los registros que la respuesta trae, así que no hay una segunda cuenta que pueda diferir. En R7 los estados y los filtros solo existen después de armar la lista (DT-10); contar antes obligaría a repetir esa lógica solo para el tope. |
| DT-24. R5 devuelve `filtros: null`: el alumno es el sujeto del reporte y no un filtro (DT-18). | Repetir el `alumnoId` en `filtros`, como un filtro más. | La cabecera admite `null` cuando no hay filtros (criterio 15 de la 033) y el alumno ya viaja en `alumno`. En el archivo, R5 no tiene línea de filtros. |
| DT-25. R7 da `mensualidad.plan` solo con `nombre` y `mensualidad.clases` solo con día y horas, sin `id`. | Las clases con su `id` (`ClaseDeReporte`), como en R4. | El criterio 21 pide las clases «con día y horas», y la lista es de alumnos: el id de la clase no hace falta para leer el horario de cada uno. |
| DT-26. `DefinicionDeReporte` lleva `periodoEnElNombre(lectura)` en lugar de `nombreDelArchivo(respuesta)`: R5 escribe `{desde}-al-{hasta}` y R7 solo `{mes}` (`mensualidades-2026-10`). | Que cada reporte arme el nombre completo con `nombreDelArchivo(respuesta)`, como en la sección «Exportación». | El servicio compone `{nombreCorto}-{ruta}-{periodo}` para todos y no conoce los meses; cada reporte solo dice cómo se escribe su periodo (criterio 31). |
| DT-27. En el archivo de R5, el periodo va como `MM/AAAA`: «De 10/2026 a 11/2026». | «De octubre de 2026 a noviembre de 2026», como R14 (criterio 33 de la 033). | La columna «Mes» del resumen ya lleva el nombre del mes, y el encabezado no lo repite (`documentos-asistencia.ts`). |
| DT-28. En el archivo de R5, la columna «Método» dice «Código QR» o «Manual». El JSON conserva `QR` o `MANUAL` (criterio 19). | «QR» y «Manual», como el JSON. | El archivo se lee sin la pantalla, y «Código QR» dice qué es el valor. En la pantalla la columna dice «QR»: la diferencia de texto queda aceptada. |
| DT-29. En la web, los totales por estado de R7 son filtros rápidos: piden el reporte de nuevo con ese estado (o sin él). Los nombres de reporte que no están en el catálogo (los de la 034b, hasta que existan) no se ofrecen. | Filtrar en la web lo ya cargado; mostrar los nombres sin definición. | Lo que se ve y lo que se descarga salen de la misma consulta (criterio 32). Ignorar los nombres que no están en `CATALOGO` deja la pantalla igual hasta que la 034b los agregue. |
| DT-30. R10 cuenta `autorizadas` las clases `AUTORIZADA`, `PAGADA` y `REALIZADA`, y `cobradas` las `PAGADA` y `REALIZADA`: el embudo de lo que llegó a autorizarse, lo que se cobró y lo que se realizó. | Contar `autorizadas` solo las `AUTORIZADA` que quedan en ese estado. | Una clase cobrada o realizada también pasó por la autorización. Sin esto, `cobradas` podría superar a `autorizadas` y el embudo se leería al revés. |
| DT-31. Con el filtro `tipo`, R13 lee solo ese tipo, pero `totales` trae siempre las cuatro claves: los demás tipos salen en 0. | Quitar de `totales` los tipos que no se leyeron. | Así la forma de `totales` no cambia con el filtro (criterio 27: `totales` trae la cantidad por tipo), y la pantalla no tiene que decidir qué tipos mostrar. |
| DT-32. En R13, `motivo` es `null` en las recuperaciones agendadas: la 018b no guarda motivo al agendar, solo `motivo_cancelacion` al cancelar. | Mostrar el motivo de la cancelación, o un texto fijo. | El motivo de cancelar no es el de la excepción, y un texto fijo sería un dato sin origen en el registro. |
| DT-33. R15 responde `filtros: null` siempre: el reporte no tiene filtros (criterio 29). | Repetir el rango en `filtros`, como en R1. | La cabecera admite `null` (como en R5, DT-24) y el rango ya viaja en `desde` y `hasta`. |
| DT-34. R11 declara `mes`, `desde` y `hasta` como `z.never()` con el mensaje «La ocupación de aforo no tiene periodo: siempre es la del mes de hoy.»: si llegan, responde 400 que los nombra. | Ignorarlos en silencio, o dejar que el esquema estricto los rechace con su mensaje genérico de campo desconocido. | R11 siempre es el mes de hoy (criterio 25). Una fecha pedida no se puede cumplir, y responder 400 que la nombra evita ignorarla sin aviso. |
| DT-35. Las lecturas nuevas viven en el módulo dueño de cada tabla y se exportan por su `index.ts` (como DT-21): `clases-particulares/lectura.ts` (el listado de la 016 sin su tope), `recuperables/lectura.ts` y `recuperables/lectura-agenda.ts`, `auditoria/lectura-reportes.ts`, `matriculas/lectura-reportes.ts`, `clases/lectura-vigentes.ts` y `cierres/lectura.ts`. El dashboard (032) usa `leerClasesVigentesDelMes`, la misma lectura que R11. | Copiar en R11 la consulta del dashboard, o dejar cada reporte con su consulta. | Dashboard y R11 cuadran por construcción (criterio 26): si la lista de clases vigentes cambia, cambia en los dos. |

## Migraciones

- Ninguna. Si R4 con 12 meses (unas 20 000 asistencias) tarda más de 2 s, un índice en `asistencias (academia_id, clase_id,
  fecha)` en una migración aparte, anotado como DT.

## Riesgos

- **Pruebas protegidas de la 033 y de la 010b.** DT-5 y DT-10 tocan código que esas pruebas cubren. Mitigación: correrlas
  después de cada cambio; si alguna falla, se descarta la generalización y se copia, sin tocar la prueba.
- **R13 depende de la forma de `datos_antes` y `datos_despues` de la auditoría.** Mitigación: se validan con un esquema; una
  fila que no lo cumple se registra en el log y el reporte responde 500 (nunca una cifra inventada). Una prueba fija la forma.
- **Costo de R5 y R7.** R5 hace hasta 12 lecturas del mes; R7 lee las matrículas de tres meses. Están acotados por el tope.
- **Pruebas de la web que fijan el menú del entrenador.** Si alguna no protegida cuenta sus opciones, se ajusta en el commit
  de la web.
