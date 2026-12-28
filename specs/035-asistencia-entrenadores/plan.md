# 035 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, una migración (035a) y la semilla.
- `backend/src/modulos/asistencia-entrenadores/` (nuevo): controlador, `marcado.service.ts` (QR y a mano), `anulacion.service.ts`, `pendientes.service.ts` (seguidas y faltas), `dia.service.ts`, `qr.service.ts`, `lectura.ts`, `errores.ts` y
  `dominio/` (`bloque.ts`, `decision.ts`, `estado.ts`), puro y sin base de datos.
- `backend/src/modulos/`:
  - `asistencia/faltas.tarea.ts`: la vuelta llama también a los pendientes de entrenadores;
  - `usuarios/usuarios.service.ts`: QR al crear un entrenador; pendientes antes de desactivar;
  - `clases/clases.service.ts`: pendientes antes de un `PATCH` con `entrenadorId`, `activo` o vigencia (su `actualizado_en` es desde cuándo valen, DT-21);
  - `panel-entrenador/`: `GET /mi-horario/qr` (035a) y `/mi-asistencia` (035b);
  - `reportes/`: R6 en `acceso-asistencia.ts`, su servicio, su controlador y sus documentos (035b);
  - `caja/head-sin-ruta.ts`: suma `/asistencias-entrenadores` (el patrón de `/asistencias` no lo cubre).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.
- `packages/contratos/src/`: `asistencia-entrenadores.ts` (nuevo) y `reportes-asistencia.ts`. `carnet.ts` y `asistencia.ts` no cambian.
- `frontend/src/modulos/`: `asistencia` (el escáner elige la ruta; pestaña «Entrenadores»), `panel-entrenador` (tarjeta «Mi QR», «Mi asistencia») y `reportes`.
- `e2e/`: una prueba y su siembra (035b). `backend/carga/verificar-aislamiento.ts`: las tablas nuevas.

## Diseño

### 1. Sesiones, bloque y estado: una sola definición

`leerSesionesDeEntrenadores(tx, { desde, hasta, entrenadorId?, claseId? })` da las sesiones de un rango corto, con su titular, sus asistencias válidas, si a ese entrenador se le anuló una, su falta, si está cerrada, si el titular
no estaba cuando empezó (18, f y g; DT-25) y si tiene alumnos. Usa `claseVigenteElDiaSql`, `recuperaciones_cierre` y los cierres vigentes. Para una fecha pasada suma las guardadas en `asistencias_entrenador` y `faltas_entrenador`, aunque la clase ya no sea de ese entrenador.

`dominio/bloque.ts` arma los bloques (sesiones y particulares no canceladas que encajan exactas) y marca las **seguidas**. `dominio/estado.ts` da el estado de cada sesión en un instante. Las usan el marcado, la tarea, el día y «Mi asistencia»:
no hay otra cuenta. La ventana y puntual o tarde salen de `asistencia/dominio/ventana.ts` y `llegada.ts`.

### 2. Marcar

Una transacción de la academia de la sesión:

1. Por QR, el entrenador se busca sin bloquear por `(academia_id, token)`; a mano, llega en el cuerpo.
2. `bloquearActorVigente(actor, { objetivoId: entrenador })`: las dos filas de `usuarios`, en una sentencia. Ordena las marcas del mismo entrenador y su desactivación. El 401 gana a todo.
3. Por QR, se relee el token: si cambió, 404. El objetivo debe ser `ENTRENADOR`.
4. `bloquearCierresCompartido` → la clave → «ahora» → sesiones, tolerancia y particulares → decisión pura → `INSERT` (y auditoría si es a mano).

La regeneración también toma la fila del entrenador, así que el paso 3 ve el token confirmado. Dos entrenadores sobre la misma sesión se ordenan con el único parcial: el que choca se revierte, vuelve a decidir una vez y responde 409, como en
`marcado.service.ts` de la 009.

`continuaHasta` es el fin de la última seguida del bloque. Es informativo: lo que vale se resuelve al terminar cada clase.

### 3. Pendientes: seguidas y faltas

`registrarPendientes(academiaId, ahora)`, una transacción por academia: consultivo `faltas-entrenadores:{academia}` → `bloquearCierresCompartido` → sesiones de ayer y hoy ya terminadas, por entrenador y hora. Para cada una sin asistencia válida del titular:

- si es seguida, `INSERT` de la asistencia con la llegada, el método, el motivo y quién registró la marca de origen, `continua_de` y sin clave;
- si no, y cumple el criterio 17, `INSERT` de la falta.

Antes de un cambio, `registrarAntesDeUnCambio` recibe la clase que cambia o el entrenador que se desactiva y, para sus sesiones **en curso**, resuelve lo del titular de antes (18, b y c): la seguida, o la falta si ya la cubre un reemplazo.
Sin nadie todavía, no escribe nada. Una sesión empezada antes del último cambio de su clase (`cambiadaYaEmpezada`, DT-21) no es seguida ni da falta al titular leído de la clase (18, a). Tampoco la que empezó con el titular desactivado o
antes de reactivarlo (`titularAusente`, DT-25 y DT-26). Al final de la vuelta se descartan las faltas de quien a esa hora asistió en otra sesión (18, h; DT-28).

Los dos con `ON CONFLICT DO NOTHING`. Se recorre en orden de hora: la de las 18:00 se resuelve antes que la de las 19:00. Un registro a mano simultáneo puede dejar falta y asistencia: es correcto, porque la falta se lee como cubierta.

La tarea usa `pg_try_advisory_xact_lock` (si otra instancia lo tiene, se salta la academia). El `PATCH` de una clase y la desactivación lo **esperan**, en una transacción previa a la suya: así no mezclan sus bloqueos con los de `clases` y
`usuarios`. Si esa vuelta falla, se registra el error y el cambio sigue.

### 4. Anular

Consultivo de los pendientes → las filas de `usuarios`, por `id` (DT-19 y DT-22) → `bloquearActorVigente` con el entrenador de la asistencia como objetivo (leído antes, sin bloquear) → cierres → la asistencia `FOR UPDATE` → fecha → `UPDATE`
de la anulación → si la sesión terminó, su falta (o seguida) con las reglas del 17 → auditoría.

### 5. R6 y «Mi asistencia»

`leerRegistrosDeEntrenadores(tx, rango, entrenadorId?)` lee las dos tablas, no la definición de sesión: por eso reasignar una clase no cambia el pasado. Excluye anuladas, faltas cubiertas, sesiones sin terminar y las que cruzan un cierre
vigente. Las particulares salen de `leerClasesDelRango` (016), la misma de R10. «Mi asistencia» usa la misma lectura con el id de la sesión y quita quién reemplazó.

R6 es una entrada más del catálogo de la 034: `REQUISITOS_DE_REPORTE` con `soloConTodo: true` y sin permiso del dato.

### 6. Web

El escáner no cambia de aspecto ni de foco. `leerQr` mira el prefijo y elige la llamada; el antirrebote de 5 segundos y el reintento con la misma clave son los de hoy. El contenido del QR no se guarda en ningún lado. «Mi QR» se dibuja con `qrcode`
y `OPCIONES_QR`, como el carnet.

### 7. Orden de bloqueos

Consultivo de pendientes (solo la tarea, lo pendiente antes de un cambio y la anulación) → `usuarios`, por `id`, incluidos los que solo nombrarán las llaves foráneas → consultivo de cierres → `asistencias_entrenador`. No se toma `alumnos`,
`matriculas`, `cupos_por_hora` ni `clases`, salvo el `KEY SHARE` de las llaves foráneas. Los que insertan varias filas lo hacen en orden de fecha, hora y clase.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tabla `qr_entrenadores` | Columnas en `usuarios` | `usuarios` se lee en todo el sistema: una lectura de más filtraría el token. Tampoco cambian sus privilegios ni sus pruebas |
| **DT-2.** Prefijo `AQE1:` y ruta propia | Que `/asistencias/qr` reconozca a los dos | Su respuesta estricta lleva alumno y mensualidad; cambiarla toca decenas de pruebas protegidas y el camino más usado de recepción |
| DT-2 | `AQ2:` | La prueba protegida de la 009 lo usa como ejemplo de QR inválido |
| **DT-3.** Seguidas al terminar cada clase | Guardar todo el bloque al leer | Un cierre, un reemplazo o un cambio de entrenador dejaría asistencias futuras falsas que alguien tendría que anular |
| DT-3 | Calcularlas siempre al leer | Si después cambia la clase, cambiaría el pasado |
| **DT-4.** Falta que solo se inserta | `cubierta_en` y `reemplazada_por` en la fila | Al anular habría que deshacerlos; calcularlo no se desincroniza |
| **DT-5.** Permisos que ya existen | `VER_MI_QR` o `MARCAR_ENTRENADORES` | Son las mismas celdas; obligaría a cambiar las pruebas que cuentan 29 filas |
| **DT-6.** Dentro de la tarea `faltas` | Otra tarea programada | La prueba protegida de la 009 fija las tres tareas; el horario es el mismo |
| **DT-7.** Pendientes en una transacción previa | Dentro del `PATCH` o de la desactivación | Las llaves foráneas tomarían `usuarios` después de `clases`, al revés de la desactivación: `40P01` |
| DT-7 | Una columna «entrenador desde» en `clases` | No guarda quién era el anterior, que es de quien es la falta |
| **DT-8.** R6 lee lo registrado | Recalcular las sesiones del periodo | No hay historial de entrenadores por clase (012, DR-4) |

### Precisiones de la implementación (035a)

Las seis primeras son ambigüedades de la especificación resueltas por el orquestador; las demás, decisiones técnicas menores de quien implementó.

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-9.** A mano se acepta con la clase en curso o desde 30 minutos antes del bloque del titular; antes, `CLASE_NO_INICIADA` | Exigir que la clase haya empezado | Es la misma ventana del QR |
| **DT-10.** La hora de llegada igual al fin de la clase se rechaza (`HORA_FUERA_DE_LA_CLASE`) | Aceptarla | La lectura por QR tampoco la admite |
| **DT-11.** Si se anula la primera del bloque y c2 ya está guardada, c3 sigue siendo seguida de c2 | Cortar la cadena | Vale la definición de «seguida»; recepción anula también c2 si hace falta |
| **DT-12.** Una particular al principio no abre la ventana antes: se cuentan 30 minutos desde la primera clase | Contar desde la particular | P-3: la particular no se marca |
| **DT-13.** Una lectura que choca con un reemplazo vuelve a decidir: marca otra clase de su ventana o responde 409 | Responder siempre 409 | Criterio 16 |
| **DT-14.** Una lectura por QR con éxito no se audita aparte | Auditar cada lectura | La fila ya guarda quién y cuándo; a mano, reemplazo, anular y regenerar, sí |
| **DT-15.** Una clase que cubre como reemplazo es un tramo de su bloque: si sigue con la suya sin hueco, es seguida. Lo que ya terminó se guarda al registrar el reemplazo | Pedirle otra lectura | P-2: ya está en el agua; sin esto tendría una falta quien sí vino. La cuenta no pasa al titular reemplazado |
| **DT-16.** A mano, el titular de una seguida de hoy o de ayer recibe `CLASE_YA_REGISTRADA`; antes de ayer se puede registrar. En cualquier fecha anterior a hoy, y en un reemplazo de cualquier fecha, el registro guarda en el acto las seguidas ya terminadas | Dejarlas a la tarea | La tarea solo mira hoy y ayer, y la respuesta ya dice hasta cuándo vale (M-4 y M-5) |
| **DT-17.** En el día, `FALTA` sale solo de la falta guardada (hasta 5 minutos después se ve `SIN_MARCAR`), y `SIN_ALUMNOS` también antes de que empiece | Calcularla al leer | Cuadra con lo que leerá R6 (criterio 26) |
| **DT-18.** Anular un reemplazo de una fecha anterior a ayer no crea la falta del titular | Crearla a quien tenga hoy la clase | No se sabe de quién era; la tarea ya la habría registrado |
| **DT-19.** Lo pendiente se mira primero sin bloquear; si hay algo, `FOR KEY SHARE` de los usuarios afectados antes del consultivo de cierres. La anulación hace lo mismo, fila por fila y en orden de `id`, con `FOR UPDATE` para quien pide y el entrenador (M-1) | Insertar sin más | Las llaves foráneas tomarían `usuarios` después y fuera de orden: interbloqueo con una marca que los tiene `FOR UPDATE` |
| **DT-20.** `CLASE_CERRADA` si la piscina está cerrada en ese instante o si una clase suya cerrada está en su ventana | Solo lo primero | Antes de la clase cerrada diría que no tiene clase |
| **DT-21.** `clases.actualizado_en` es el instante (`RELOJ`) del último cambio de entrenador, estado o vigencia: solo lo escribe el `PATCH`, y solo si cambió alguno. Una sesión que empezó antes (o justo entonces) no recibe falta ni seguida del titular leído de la clase | Una columna nueva o un historial de cambios | No necesita migración ni privilegios, que las pruebas protegidas de la 004 y la 001 fijan columna por columna; el historial ya está en la auditoría. **Quien agregue otra escritura de `clases` debe tenerlo en cuenta** |
| **DT-22.** La anulación toma también el consultivo de los pendientes, primero | Solo el orden de `usuarios` | Sin él, la tarea y dos anulaciones podían insertar las mismas faltas en distinto orden |
| **DT-23.** Para la P-4 tampoco cuenta la hora agregada al horario (`agregada_en`) después de empezar la sesión | Solo la fecha del pago | Los alumnos son los que había al empezar (18, e), como en las faltas de alumnos |
| **DT-24.** Anular la marca de quien recibió la clase ya empezada no le pone falta; anular una hecha antes del cambio sí, a quien era el titular | Falta a quien tenga la marca | 18, a: el cambio no trae faltas hacia atrás |
| **DT-25.** Desde cuándo vale la reactivación (18, f) se lee de la auditoría (`USUARIO_REACTIVADO`), desde el primer día que se lee. **Quien agregue otra vía que active o desactive a un entrenador** debe auditar con esas dos acciones, en la misma transacción | Mover `clases.actualizado_en` de sus clases al reactivar | La reactivación escribiría `clases` después de `usuarios` (bloqueos nuevos contra el `PATCH` y las inscripciones), solo alcanzaría a las clases que tenga en ese momento y mezclaría dos motivos en el dato de DT-21 |
| DT-25 | `usuarios.actualizado_en` | Lo escriben también cada ingreso, cada clave fallida, el cambio y el restablecimiento de clave: un entrenador que entra a la app a media clase se quedaría sin falta |
| DT-25 | Una columna nueva | Las pruebas protegidas fijan las columnas y los privilegios de `usuarios` |
| **DT-26.** Sin seguidas para un inactivo (18, g), solo en las sesiones que empezaron después de su baja (`USUARIO_DESACTIVADO`) | Sin seguidas para todo inactivo | Lo que estaba en curso al darlo de baja sigue siendo suyo (18, b), también si el paso previo falló y lo guarda la tarea |
| **DT-27.** Al anular después de reactivarlo: una marca de antes de la baja deja la falta; una hecha ya reactivado, en una sesión empezada antes, no | Nunca falta en las sesiones de antes de reactivarlo | Como DT-24: entonces estaba activo y la corrección de una lectura mal hecha no lo perdona |
| **DT-28.** «A esa misma hora» (18, h) es que las horas se cruzan, como en `ENTRENADOR_OCUPADO`. La falta ya guardada no se borra: el día la deja de mostrar (`SIN_MARCAR`) mientras la otra asistencia sea válida. **La 035b debe leer igual** (`asistioALaMismaHora`) | Solo la misma hora de inicio | No se puede estar en dos clases que se cruzan |
| **DT-29.** Bloque a medias: marcó c1, lo dan de baja y vuelve a las 18:30. c2 ya había empezado y no es seguida, así que c3 (19:00) necesita otra marca | Seguir la marca de c1 | Sale de la definición de «seguida»: el tramo anterior no tiene asistencia ni es seguido |
| **DT-30.** Un registro a mano de una fecha anterior a reactivarlo no arrastra seguidas: se registra cada clase | Guardarlas | 18, f: no recibe seguidas de las sesiones que empezaron antes de reactivarlo |
| **DT-31.** El motivo con `AQE1:` lo rechaza el esquema compartido; la web, además, borra el campo | Recortar solo el código | Así no queda ningún trozo del token en la pantalla (criterio 3) |

Otras diferencias con lo planeado: las lecturas son una consulta por tabla y el cruce se hace en memoria (`lectura.ts`), sin filtro por entrenador ni por clase; hay además `dominio/sesiones.ts`, `dominio/pendientes.ts` y `bloqueos.ts`; y
`backend/carga/verificar-aislamiento.ts` no cambia, porque ya recorre toda tabla con `academia_id`.

### Medición del marcado, el día y la tarea (035a, T12, 27/12/2026, en la nube)

Base de carga de la 026 (5 academias, 450 427 filas, `--ahora` lunes 28/12/2026) más un año de asistencia de entrenadores en cada una (10 063 asistencias en la medida, la de 700 alumnos y 216 clases; 90 % de titular y
10 % de faltas) y su QR. La API compilada en un proceso, rol de la app, 10 conexiones y reloj fijo, sin HTTP ni red. «Una academia» es una copia sin las otras cuatro. «Academia desconocida»: las estadísticas se
tomaron antes de cambiarle el id a la medida. La máquina (4 núcleos) se compartía con otra sesión.

| p50 / p95 en ms | 5, con `ANALYZE` | 5, sin estadísticas | 5, desconocida | 1, con `ANALYZE` | 1, sin estadísticas | 1, desconocida |
| --- | --- | --- | --- | --- | --- | --- |
| Marcado por QR (201), c=1 (n = 30) | 13 / 25 | 14 / 22 | 18 / 27 | 12 / 21 | 12 / 21 | 16 / 28 |
| Marcado por QR (201), c=3 (n = 30) | 22 / 38 | 24 / 38 | 32 / 63 | 19 / 33 | 20 / 34 | 28 / 58 |
| Marcado por QR (409), c=1 (n = 30) | 9 / 12 | 9 / 12 | 13 / 17 | 7 / 10 | 8 / 11 | 10 / 15 |
| El día de hoy, c=1 (n = 30) | 14 / 19 | 15 / 18 | 91 / 107 | 13 / 19 | 16 / 21 | 89 / 99 |
| El día de hoy, c=5 (n = 30) | 33 / 45 | 35 / 46 | 134 / 160 | 34 / 51 | 35 / 49 | 154 / 226 |
| Tarea con todo un lunes y un martes por registrar (todas las academias; 314 faltas, 70 con una) | 358 | 355 | 474 | 76 | 71 | 229 |
| Tarea sin nada nuevo (p50, n = 5) | 94 | 89 | 160 | 20 | 20 | 94 |

El máximo del marcado fue 194 ms (el primer pedido del proceso). Antes de cambiar una clase o desactivar a un entrenador corre lo de la tarea de una academia.

**Tras la ronda 1** (mismo método, base de carga nueva de 450 427 filas; «con `ANALYZE` / sin estadísticas / desconocida»), porque cambió la consulta de «con alumnos»: día c=1 p50/p95 con 5 academias 17/21, 18/21 y 86/90 ms, y con 1, 15/20, 17/23 y
87/91 ms; día c=5 con 5, 36/47, 39/45 y 112/148 ms; un día del mes anterior (todos los pagos confirmados desde entonces), 17/21, 21/25 y 108/111 ms; tarea llena con 5, 262 a 297, 276 a 291 y 396 a 439 ms, y con 1, 61 a 76, 65 a 72 y 200 a 208 ms;
tarea sin nada nuevo, 77, 86 y 146 ms (1 academia: 19, 22 y 94). Nada empeora respecto de la tabla.

### Precisiones de la implementación (035b)

- R6 y «Mi asistencia» son la misma lectura (`asistencia-entrenadores/registros.ts` y `dominio/registros.ts`); «Mi asistencia» es R6 filtrado por el entrenador de la sesión, del 1 del mes a hoy (o el mes anterior entero).
- «Cubierta» es la regla del día (`cubreAlTitular`, ahora compartida con `dominio/estado.ts`) y 18, h usa `asistioALaMismaHora`. También vale para una falta ya reemplazada: quien asistió a esa hora en otra sesión no la tiene, aunque el día muestre la sesión `REEMPLAZADA`.
- R6 dice `Dictada` o `Reemplazo` según el tipo **guardado** (DT-8). Un reemplazo de quien después pasó a ser el titular de una sesión sin falta se ve `REGISTRADA` en el día y `Reemplazo` en R6.
- Entre el fin de una clase y la siguiente vuelta de la tarea, el día ya dice `SEGUIDA` y R6 todavía no la cuenta: no está registrada.
- Las particulares salen de `leerClasesDelRango` con el tope de R10: con más de 5 000 realizadas en el periodo, R6 responde 422.
- La web elige al entrenador en `opciones-asistencia`, que ya trae a todos, también a los inactivos (el rol de una cuenta no cambia).
- En la pantalla, la hora de llegada y «Puntual» o «Tarde» van en una sola columna «Llegada» (el Excel y el PDF las llevan separadas): así la tabla entra entera a 1280 px.
- «Mi asistencia» es `/panel/mi-asistencia`. El enlace de «Mi QR» dice «Ver mi asistencia»: el nombre exacto «Mi asistencia» es el acceso del alumno (021c, criterio 94).
- La E2E del criterio 30 levanta una segunda API (la compilada en `backend/dist`) con el reloj movido a un lunes futuro (`e2e/utilidades/api-con-reloj.ts` y `reloj-desplazado.mjs`), y el navegador le manda sus `/api`. La API no
  gana ninguna opción para fijar la hora.

### Medición de R6 y «Mi asistencia» (035b, T23, 27/12/2026, en la nube)

Método de la medición de la 035a (arriba), con la base de carga de la 026 recién preparada, un año de asistencia de entrenadores y, además, un año de clases particulares realizadas con su pago (la carga no las trae): la
academia medida tiene 10 079 asistencias, 1 045 faltas y 3 042 particulares. Reloj fijo el 28/12/2026. p50 / p95 en ms, c=1 salvo donde dice.

| p50 / p95 en ms | 5, con `ANALYZE` | 5, sin estadísticas | 5, desconocida | 1, con `ANALYZE` | 1, sin estadísticas | 1, desconocida |
| --- | --- | --- | --- | --- | --- | --- |
| R6 12 meses sin filtro (422: unos 11 000 registros) | 191 / 230 | 190 / 231 | 479 / 518 | 188 / 208 | 272 / 344 | 486 / 511 |
| El mismo, c=5 | 781 / 861 | 611 / 834 | 1083 / 1262 | 624 / 821 | 784 / 927 | 1155 / 1336 |
| R6 12 meses de un entrenador (927 registros) | 77 / 97 | 72 / 87 | 105 / 110 | 73 / 80 | 85 / 95 | 118 / 130 |
| R6 5 meses sin filtro (4 572 registros) | 91 / 97 | 92 / 105 | 199 / 210 | 90 / 109 | 119 / 140 | 208 / 223 |
| R6 del mes (828 registros) | 24 / 27 | 24 / 25 | 47 / 49 | 23 / 24 | 31 / 35 | 47 / 51 |
| «Mi asistencia», mes en curso | 11 / 14 | 11 / 15 | 14 / 18 | 12 / 16 | 11 / 14 | 13 / 18 |
| «Mi asistencia», mes anterior | 11 / 15 | 11 / 15 | 14 / 17 | 12 / 16 | 11 / 14 | 15 / 19 |
| «Mi asistencia», c=5 | 37 / 41 | 35 / 41 | 41 / 67 | 50 / 58 | 38 / 45 | 41 / 74 |

Aparte de la lectura, con los 4 572 registros de 5 meses, el Excel se arma en unos 200 ms (138 KB) y el PDF en unos 550 ms (292 KB). La primera versión tardaba 530 ms en los 12 meses y 40 ms en «Mi asistencia»: convertía
la zona horaria dos veces por registro; ahora solo en las sesiones de hoy y en las fechas con cierre. Ninguna variante mostró un plan lento, así que no hubo que cambiar consultas.

### R6 pasado el tope (035b, ronda 1, R1-1; 28/12/2026, en la nube)

**DT-32.** Para el 422, primero se cuenta en la base un piso de los registros (asistencias válidas de días pasados sin cierre, hasta 5 001, sin traer filas) y, si no basta, se lee por tramos de 31 días y se corta al pasar de 5 000. Cada tramo
pasa por el mismo dominio (todo se decide dentro de una fecha), así que un resultado válido es el de antes y lo descartado no cuenta. No se llevó el descarte a SQL: cruzaría dos tablas de toda la academia (ver `lectura.ts`) y repetiría
las reglas del dominio. «Mi asistencia» no tiene tope. Prueba propia, no protegida: `r6-tope.test.ts`.

Base de carga de la 026 (450 427 filas) más un año de asistencia de entrenadores y particulares: la academia medida tiene 10 080 asistencias, 1 152 faltas y 3 029 particulares. API compilada en un proceso, por HTTP local, reloj fijo; los 4
núcleos se compartían con otras sesiones. R6 de 12 meses sin filtro (422), antes → después:

| A la vez | Hasta la última respuesta | Las demás peticiones, p95 más alto (salud, día y R4 de otra academia, «Mi asistencia») |
| --- | --- | --- |
| 1 | 0,3 → 0,1 s | 0,2 → 0,1 s |
| 10 | 2,4 → 0,2 s | 2,0 → 0,2 s |
| 30 | 6,8 → 0,3 s | 5,1 → 0,2 s |
| 60 | 11,3 s (51 de 422 y 9 de 500) → 0,5 s (60 de 422) | 9,5 → 0,4 s |

De a una (n = 20), p50 / p95: 239 / 272 → 9 / 18 ms. R4 de 12 meses, de referencia y sin cambios: 100 / 129 y 83 / 95 ms; con 60 a la vez, 2,6 y 2,7 s.

El peor caso, una academia donde nadie marca (0 asistencias y 11 232 faltas: el piso no sirve y lee por tramos): de a una, 90 / 100 → 44 / 62 ms; 10, 30 y 60 a la vez, 0,8 / 3,0 / 4,3 → 0,3 / 0,9 / 1,6 s.

Las respuestas válidas, p50 / p95 en ms: 4,5 meses (4 140 registros) 140 / 171 → 119 / 150; el mes 31 / 56 → 33 / 53; «Mi asistencia» 17 / 24 → 19 / 25; 12 meses de un entrenador 90 / 130 → 101 / 141 (13 tramos: 26 consultas en lugar de 2).
La API anterior y la nueva respondieron igual a 130 peticiones contra cada una de tres bases (la de carga; con cierres, anuladas, cubiertas y reemplazos; y solo faltas), incluidos los dos lados del borde de 5 000.

## Migraciones

1. `<marca>_asistencia_entrenadores` (035a), con fecha posterior a la última de `main` (`20261228120100_clases_extra`):
   - tipo `tipo_asistencia_entrenador`; las tres tablas, sus llaves compuestas y CHECK;
   - únicos `asistencias_entrenador_una_por_sesion_key` y `asistencias_entrenador_una_por_hora_key`, parciales (`WHERE anulada_en IS NULL`); `asistencias_entrenador_clave_key`; `faltas_entrenador_una_por_sesion_key`; índices por
     `(academia_id, fecha)` y `(academia_id, entrenador_id, fecha)`;
   - trigger `asistencias_entrenador_se_anula_una_vez` (`SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`);
   - RLS, políticas y privilegios;
   - un QR para cada entrenador que ya existe, academia por academia con su contexto, como en `carnet_qr` (sin él, la RLS forzada no dejaría ver ninguna fila y no habría error).

La 035b no trae migraciones. No hay paquetes ni variables nuevas.

## Riesgos

- **Pruebas protegidas que comparan todas las tablas.** Un `PATCH` de clase o una desactivación rechazados ahora pueden dejar una falta de entrenador si había una sesión terminada con alumnos. No se vio ninguna que lo compare así, pero no se ejecutaron.
  Si aparece, se avisa antes de tocarla.
- **Cuentas creadas sin pasar por el servicio** (semilla y sembradores): sin QR hasta regenerarlo. «Mi QR» lo dice; la semilla lo crea.
- **«Con alumnos» se calcula en cada vuelta para toda la academia.** Se mide con la carga de la 026, también sin estadísticas (como F5 de la 045b), junto con el día y R6 de 12 meses.
- **12 meses de R6 sin filtro** pueden pasar de 5 000 registros en una academia grande: 422 con el mensaje de siempre, y se descarga por partes.
- **Cruce con la 045b y la 036.** La 035 empieza con la 045b en `main`. La 036 leerá las tres acciones nuevas de auditoría.
