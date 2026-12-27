# 045 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, dos migraciones en la 045a, `seed.ts`.
- `backend/src/modulos/`:
  - `recuperables/`: `extras.service.ts`, `extras.controller.ts`, `lectura-extras.ts`, `dominio/extras.ts` y `quitar-extras.ts` (nuevos); `agenda.service.ts`, `lectura-agenda.ts`, `dominio/agenda.ts`,
    `cancelar-por-cierre.ts`, `errores.ts`, `index.ts`; en la 045b, `dominio/meses.ts` y la lista «Clases por completar»;
  - `asistencia/`: `marcado.service.ts`, `autorizacion.service.ts`, `lectura.ts`, `faltas.service.ts`, `consulta.service.ts`, `dominio/sesiones.ts`;
  - `mensualidades/cambio-de-clases.ts` y quienes lo usan (`horario.service.ts` y el cambio de nivel con horario);
  - `matriculas/ocupacion-por-hora.ts`: solo una lectura nueva por rango de días. `extrasSql` y `ocupacion.ts` no cambian;
  - `reportes/asistencia/`: R13 deja fuera las extras; `panel-alumno/mi-panel.service.ts` y su controlador (045b); `caja/head-sin-ruta.ts` (045b: `/clases-por-completar`).
- `packages/contratos/src/`: `recuperables.ts`, `asistencia.ts`; `permisos.ts` (045b).
- `frontend/src/modulos/`: `recuperables` (sección «Clases del mes», diálogos), `asistencia`, `asistencia/fuera-de-horario`, `alumnos/PaginaCarnetAlumno.tsx`, `panel-alumno`, `panel-entrenador`; en la 045b,
  `panel/opciones.ts` y la página «Clases por completar».
- `e2e/`: dos pruebas nuevas y sus siembras.

## 045a

### 1. Una extra es una agendada con otra matrícula de origen

`recuperaciones_agendadas` ya es «este alumno, esta clase, esta fecha», con su asistencia, su cancelación y su lugar en el cupo. Hoy su unidad sale de una habilitación de M−1; en una extra sale de la matrícula de M:

| | Recuperable agendada (018b) | Clase extra (045a) |
| --- | --- | --- |
| Origen | `clase_recuperable_id` | `matricula_id` |
| Descuenta de | `clases_recuperables.usadas` | `matriculas.clases_usadas` |
| Exige la mensualidad de M | No | Sí |
| Límite | `usadas` + apartadas ≤ `cantidad` | F al asignar; Q al marcar |
| `matricula_id` de la asistencia y la falta | La de origen (M−1) | La de M |

**Toda consulta que hoy hace `JOIN clases_recuperables` perdería las extras en silencio.** Pasan a `LEFT JOIN`, con `COALESCE(ra.matricula_id, h.matricula_origen_id)` y `(h.id IS NULL OR h.estado = 'VIGENTE')`:
`leerAgendadasDelDia` y `leerSesionesDelDia` (`asistencia/lectura.ts`), `candidatosDeAgendada` (`faltas.service.ts`, que para una extra suma `clases_usadas < clases_totales`) y las dos de `consulta.service.ts`.
Siguen solo con las de la 018: `leerAgendadaDeLaAsistencia` (se separa la repetición de una extra), `apartadasDe`, el detalle de una habilitación, la cancelación de la 018b (404 para una extra) y
`leerAgendadasDelRango` (R13). No necesitan cambios: `extrasSql`, `contarExcepcionesPorFecha` y las lecturas de los dos paneles, que no miran la habilitación.

### 2. Cuántas faltan

`leerClasesDelMes(tx, { mes, ahora, alumnoId | null })` en `lectura-extras.ts` da, por matrícula `VIGENTE` de M: totales, usadas, sesiones de su horario y extras pendientes. En una sentencia: los días de hoy a
`fecha_fin` cruzados con `matricula_horarios`, más las recuperaciones de cierre (`recuperacionEsDelAlumnoSql('principal')`), más las extras `AGENDADA`; sin repetir (fecha, hora), sin las cerradas, las terminadas ni las que
ya tienen asistencia a esa hora. `clasesPorAsignar` (pura) hace la resta. La usan la ficha, la decisión, el panel y la lista: no hay otra cuenta.

### 3. Asignar, cambiar y quitar

`ExtrasService.cambiar`, una transacción:

1. `bloquearActorVigente` → `bloquearCierresCompartido` → alumno `FOR UPDATE` (404).
2. Las claves: todas usadas con el mismo pedido, 200; si no, alguna usada, 409.
3. La matrícula `VIGENTE` de M `FOR UPDATE` → las extras de `quitar` `FOR UPDATE`, por id (404).
4. `bloquearHorasParaCupo` con las horas de `asignar`, en una sola llamada → sus clases `FOR UPDATE`, en una sentencia por id.
5. «Ahora» → decidir y aplicar `quitar` → leer cierres, sesiones, F y ocupación de cada fecha (ya sin las quitadas) → `decidirExtras` (pura, orden del criterio 6) → `INSERT` → auditoría.

La ocupación sale de `leerOcupacionDeDias(tx, horas, desde, hasta, ahora)`, sobre `leerLugares`: una sola sentencia para todas las fechas (regla 30 b de 038). La oferta usa la misma. Dentro del pedido no hace falta
sumar: el mismo alumno no puede repetir fecha y hora.

### 4. Orden de bloqueos

El de la 038 (criterio 33) y la 043b, sin cambios de lugar: `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `pagos` → `clases_recuperables` → `recuperaciones_agendadas` →
`permisos_sin_pago` → `cupos_por_hora` → `clases` → `inasistencias` → caja.

- **Marcado:** con extras ese día ya entra por la rama de agendadas; `bloquearHabilitacionesDeLasAgendadas` recibe solo las que tienen habilitación, y nada si no hay ninguna.
- **«Autorizar»:** no gana bloqueos. Las extras que quita al completar el plan no esperan a nadie: quien las escribe (asignar, cierre) necesita al alumno `FOR UPDATE`, y el marcado y la autorización lo tienen
  `FOR SHARE` y se ordenan entre sí por la matrícula. Lo mismo vale en el marcado, después de «ahora».
- **Cambio de horario:** tiene al alumno y la matrícula `FOR UPDATE`; quita las extras coincidentes antes de contar el cupo. Liberar un lugar no necesita la hora bloqueada (como cancelar en 018b).

### 5. El marcado

- `elegirSesion`: la que contiene el instante; si no, la primera que empieza después; si no, la última.
- `esAsistenciaDeLaSesion`: la de la misma `hora_inicio`. `asistenciaDeGrupoEn` queda como respaldo cuando la sesión ya no está en su horario. Sin ninguna sesión ese día, cualquier asistencia de grupo, como hoy. Ya sin clase en curso ni próxima, también
  cuenta una autorizada hoy en otro horario (criterio 12): se relee la de las 19:00 a las 19:35 y sale `ASISTENCIA_YA_REGISTRADA`.
- Una extra entra a `decidirMarcado` por el camino de la mensualidad (`sesionAgendada: false`), con `incluida`; registra `RECUPERACION`, llena `asistencia_id` y suma en `matriculas`.
- `quitarExtrasAlCompletar(tx, matriculaId, ahora, actor)` se llama en el marcado, el posterior y la autorización cuando el `UPDATE` devuelve `usadas = totales`.
- Las constantes `RESTRICCION_UN_DIA` pasan al nombre nuevo en `marcado.service.ts` y `autorizacion.service.ts`.
- La falta de la clase normal **no** cambia su condición: una `NORMAL`, `FUERA_HORARIO` o `SIN_PAGO` de ese día la evita, y una `RECUPERACION`, no. Por eso ir a la extra no la evita y «otro horario» sí.

### 6. Web

La API decide todo: la web no calcula F, y el contador del diálogo parte de `porAsignar`. Si cambia mientras se elige, el 409 trae el número nuevo y la oferta se vuelve a pedir, sin perder lo elegido que siga libre.

### 7. Medición de la 045a (T13, 26/12/2026, en la nube)

Base de carga de la 026 (`carga:preparar`: 5 academias, 2 000 alumnos, 12 meses, 450 427 filas; `--ahora` lunes 28/12/2026 09:05 de Lima) más 661 clases extra sembradas. Los escenarios de QR de `carga:correr` comparan con la
hora real y no corren fuera de clase (era sábado por la noche), así que no se usó k6: la API completa en un proceso, con el rol sin privilegios, 10 conexiones y el reloj fijo en las 09:05, en una máquina de 4 núcleos
con PostgreSQL 16 local. Los tiempos incluyen API y base, sin red. «Sin estadísticas» es una copia restaurada con el autoanálisis apagado (`pg_stats` vacío).

| Petición (p95 en ms; c = peticiones a la vez) | n | Sin estadísticas | Con `ANALYZE` |
| --- | --- | --- | --- |
| `POST /api/asistencias/qr`, sin extras, c=1 / c=5 | 63 / 63 | 21 / 45 | 25 / 49 |
| `POST …/qr`, con extra a la hora siguiente, c=1 / c=5 | 90 / 90 | 23 / 43 | 24 / 49 |
| `POST …/qr`, la extra es la clase que se marca, c=1 / c=5 | 241 / 240 | 23 / 43 | 26 / 56 |
| `GET …/clases-extra`, c=1 | 180 | 14 | 15 |
| `GET …/clases-extra/oferta`, c=1 / c=5 | 180 / 180 | 30 / 64 | 37 / 77 |
| `POST …/clases-extra` (una clase, todas a la misma hora), c=5 | 80 | 161 | 204 |

El máximo de todas las peticiones fue 213 ms (la primera lectura de la ficha, 174 ms). El marcado queda muy por debajo de la meta del QR de la 026 (p95 de 300 ms). En el `POST`, 59 respondieron 201 y 21 `SIN_CUPO`:
se pidió a propósito la misma primera hora libre, y por eso se ordenan en la fila de su cupo. No se midió con k6 ni a la vez que el resto de la hora pico; `leerClasesDelMes` de toda la academia es de la 045b.

## 045b

- `permisos.ts`: `HABILITAR_CLASES_RECUPERABLES` suma `SECRETARIA: 'TODO'`. `SeccionRecuperables` ya mira el permiso: solo cambian los textos y los valores iniciales.
- `mesesDeLaHabilitacion`: `hasta` pasa a `ultimoDiaDelMes(enCurso)`. La semilla de la 018b conserva su fecha de M+1, escrita directo en la base, para funcionar el último día del mes.
- «Clases por completar»: `leerClasesDelMes` con `alumnoId` nulo, y una consulta de matrículas `FINALIZADA` de M−1 con no usadas y sin habilitación `VIGENTE`. Lectura `RepeatableRead`, sin bloqueos.
- El aviso del alumno es la misma función con su id; con el alumno `INACTIVO`, a quien no se le asigna ninguna extra, responde 0.

### Medición de «Clases por completar» (T23, 27/12/2026, en la nube)

Base de carga de la 026 (5 academias, 2 000 alumnos, 450 427 filas; `--ahora` lunes 28/12/2026 09:05) en `aq038_carga`, más 455 pases vigentes, 1 130 clases extra y un cierre con recuperaciones por academia. Se mide la mayor
(700 alumnos y 7 110 matrículas, 595 de ellas de diciembre): la API compilada en un proceso, rol sin privilegios, 10 conexiones y reloj fijo, sin k6 ni red. Tres copias: con `ANALYZE`; sin `pg_stats`; y
con las estadísticas tomadas **sin** la academia medida (PostgreSQL estima una fila en todo).

| `GET /api/clases-por-completar`, p50 / p95 en ms (n = 100) | Reloj | Con `ANALYZE` | Sin estadísticas | Academia desconocida |
| --- | --- | --- | --- | --- |
| c=1 | 01/12 09:05 (`mesPasado` 200 y `hayMas`) | 60 / 66 | 84 / 87 | 166 / 185 |
| c=5 | 01/12 09:05 | 91 / 124 | 116 / 172 | 246 / 372 |
| c=1 | 28/12 09:05 (las dos listas en 200 y `hayMas`, 61 KB) | 35 / 40 | 60 / 65 | 144 / 167 |
| c=5 | 28/12 09:05 | 62 / 85 | 89 / 123 | 244 / 325 |

El máximo fue 461 ms. La ficha (`GET …/clases-extra`, c=1) queda en p95 de 14 a 25 ms en las tres.

**La primera versión no servía:** `leerClasesDelMes` de toda la academia tardaba 60 s incluso con `ANALYZE` (un anti-join contra `asistencias` descartaba 575 millones de filas) y más de 2 min con la academia desconocida.
La definición sigue siendo una, con la consulta reescrita: asistencias, cierres, horarios y recuperaciones de cierre en pasos `MATERIALIZED` por lista de ids, `NOT IN` con hash para las ya asistidas, y la clase de una
recuperación de cierre unida con la condición de la vista `horarios_con_clase` (la vista, dentro, cruzaba toda la academia). Se comparó con la versión anterior sobre 8 505 filas de la carga: ninguna distinta.

**Con un cierre recuperado seguía sin servir (F5 del ataque, 27/12).** Con una sola academia, `ANALYZE` y un cierre de día completo con sus 36 clases recuperadas, cada pedido tardaba de 5 a 10 s y con 12 a la vez todos
respondían 500: la rama de las recuperaciones de cierre formaba recuperaciones × matrículas y evaluaba «es del alumno» 2,4 millones de veces antes de filtrar por la clase. El mismo día de la recuperación, con los
alumnos ya marcados y la academia desconocida, 52 s: la subconsulta del ayudante calculaba la vista `horarios_con_clase` de toda la academia. Ahora cada recuperación se cruza primero con los horarios de su clase
(`por_clase`), y `recuperacionEsDelAlumnoSql` recibe de dónde leer «la clase es de su horario» (`con_clase`, los horarios del mes con su clase; los demás lectores siguen con la vista). La consulta sola pasa de 7,3 s a
50 ms con `ANALYZE` (290 ms con la academia desconocida). Comparada con la versión anterior y con una referencia escrita desde el criterio 4 en 31 182 filas al azar: ninguna distinta. La prueba
`pase-de-clases/h-cuenta-de-la-academia` mira el plan, no el tiempo.

| Cierre de día completo, 36 clases recuperadas; `GET /api/clases-por-completar`, p50 / p95 en ms | Con `ANALYZE` | Sin estadísticas | Academia desconocida |
| --- | --- | --- | --- |
| Una academia, c=1 (n = 30) | 68 / 78 | 133 / 150 | 210 / 221 |
| Una academia, c=5 (n = 30) | 100 / 154 | 212 / 310 | 381 / 610 |
| Una academia, c=12 (n = 36) | 239 / 363 | 519 / 757 | 1 073 / 2 065 |
| Cinco academias, c=1 (n = 30) | 81 / 97 | 112 / 152 | 224 / 265 |
| Cinco academias, c=5 (n = 30) | 149 / 224 | 170 / 209 | 465 / 621 |
| Cinco academias, c=12 (n = 36) | 251 / 404 | 537 / 681 | 1 033 / 1 367 |

Todas respondieron 200. La ficha pedida mientras entraban 12 listas a la vez: máximo de 247 a 957 ms (pocas muestras, de 4 a 9 por variante). La máquina (4 núcleos) se compartía con otra sesión.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Reutilizar `recuperaciones_agendadas` | Tabla `clases_extra` | Habría que sumar una cuarta fuente a la ocupación, el marcado, las faltas, los cierres, la asistencia del mes y dos paneles, y repetir sus pruebas |
| DT-1 | Una habilitación automática por cada mes en curso | Duplicaría las clases: la misma estaría en el plan y en la bolsa |
| **DT-2.** Tipo `RECUPERACION` | Tipo `EXTRA` | La base ya trata esa fila como sesión aparte (D-33). Un tipo nuevo cambia el enum, un CHECK y las consultas por tipo, sin dar un dato que no esté en la fila agendada |
| **DT-3.** Único por hora | Conservar «una por día» entre `NORMAL` y `FUERA_HORARIO` | Una extra asignada a las 18:55 valdría y quedarse a las 19:02, no; D-43 dice «más de una clase por día» sin excepciones |
| DT-3 | Incluir `RECUPERACION` en el único | Cambia pruebas de la 017 que siembran la misma hora; el servicio ya lo impide con la matrícula bloqueada |
| **DT-4.** F se calcula | Guardar las extras que faltan | Cambia con cada falta, cierre, recuperación y cambio de horario; basta olvidar uno para regalar o quitar clases |
| **DT-5.** Quitar las que sobran | Ignorarlas al leer | Seguirían tomando lugar o habría que excluirlas en cada consulta de cupo, y después se verían como falta |
| **DT-6.** Un `POST` con `asignar` y `quitar` | Una ruta por acción | Mover con dos llamadas puede dejar al alumno sin el lugar que tenía |
| DT-6 | Una clave por pedido | La tabla tiene la clave única por fila; una por clase evita otra tabla |
| **DT-7.** El pase es la habilitación de la 018a | Una operación «pasar» propia | Mismos datos, topes, agenda y auditoría |
| **DT-8.** Permiso existente | `ASIGNAR_CLASES_EXTRA` | Las mismas celdas; obligaría a cambiar las pruebas que cuentan 29 filas |
| **DT-9.** «Otro horario» suma y no deja falta | Que siga reemplazando la clase del día | Contradice D-43. Poner falta a quien vino en la mañana en vez de la tarde contradice D-08 |

## Migraciones

1. `<marca>_asistencia_una_por_hora` (045a): quita `asistencias_un_dia_key` y crea `asistencias_una_por_hora_key`. No puede chocar: hoy hay como mucho una fila por día.
2. `<marca>_clases_extra` (045a): la columna, su llave, su índice y el CHECK; el único por alumno, clase y fecha; y las dos funciones con `CREATE OR REPLACE`, la misma firma, `SECURITY INVOKER`, `search_path` fijo y sin
   `EXECUTE` para `PUBLIC`.

Ninguna convierte datos ni exige recrear la base. La fecha del nombre va después de la última migración en `main`.

## Riesgos

- **Un `JOIN clases_recuperables` olvidado** hace que una extra no se marque o no tenga falta. El revisor busca `clases_recuperables` y `recuperaciones_agendadas` en `backend/src` y compara con la sección 1.
- **Contar a alguien dos veces en su hora.** Se evita con el rechazo a la misma hora (6), el quitar al cambiar de horario (22) y el `DISTINCT` por alumno de los extras frente a una recuperación de cierre.
- **`elegirSesion` también decide el registro posterior.** Con dos sesiones y una hora fuera de ambas, el código puede cambiar de `HORA_FUERA_DE_LA_CLASE` a `CLASE_NO_TERMINADA`. Es un rechazo en los dos casos.
- **`leerClasesDelMes` de toda la academia sin estadísticas** (como F4 de 039c). Se mide con la carga de la 026 recién restaurada, junto con el marcado de quien tiene extras.
- **Cruce con la 044:** comparte solo la documentación. La 045 empieza con la 044 en `main`.
