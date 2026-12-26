# 043 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, una migración en la 043a y dos en la 043b, `seed.ts`.
- `backend/src/modulos/`:
  - `cuentas/` (nuevo): `dominio/cuenta.ts` (puro), `lectura.ts` y `bloqueo.ts` (sin Nest), servicio y controladores;
  - `autenticacion/`: `sesion-academia.service.ts`, `proteccion-academia.ts`, `dominio/rutas-de-academia.ts`, `errores-de-acceso.ts`, `tipos.ts`;
  - `pagos/confirmacion.ts`; `mensualidades/nucleo.ts`, `dominio/cotizacion.ts`, `listado.controller.ts` y un servicio para las listas aparte;
  - 043b: `asistencia/` (`marcado.service.ts`, `lectura.ts`, `dominio/validaciones.ts`, `dominio/sesiones.ts`, `consulta.service.ts`),
    `matriculas/ocupacion-por-hora.ts` y `ocupacion.ts`, `panel-entrenador/asistencia-de-hoy.service.ts`, `reportes`;
  - `caja/head-sin-ruta.ts`: suma `/mi-cuenta`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.
- `packages/contratos/src/`: `cuenta.ts` (nuevo), `sesion.ts`, `mensualidades.ts`, `asistencia.ts`.
- `frontend/src/modulos/`: `cuenta/` (nuevo), `sesion`, `panel`, `panel-alumno`, `mensualidades`, `pagos`, `asistencia`, `alumnos`.
- `e2e/`: dos pruebas nuevas y las siembras que nombra `spec.md`.

## 043a

### 1. Una sola función

`estadoDeLaCuenta({ hoy, ultimoDiaCubierto, pagoEnRevision, permisoVigente, bloqueoGuardado, inactivo })` devuelve el estado, `diasParaBloqueo`, `bloqueaEl` y
`bloqueadaDesde`. `ultimoDiaCubierto` es el fin del último de los meses de `leerMesesPagados` (los mismos que recibe `coberturaPagada`), o la fecha de Lima de la última
`liberada_en` si no hay meses pagados. No basta `pagadoHasta`: con enero y marzo pagados vale el 31/01 durante febrero, y ese alumno no debe. La usan la sesión, `mi-cuenta`, la ficha, las listas aparte, el pago y la reactivación. En la 043a `permisoVigente` es siempre `false`.

`cuentas/` no importa a `autenticacion` en su dominio ni en sus lecturas; la sesión importa esas funciones sueltas, como ya hace con `leerConfiguracion`. Así no hay
ciclo de módulos.

### 2. La sesión

`verificarSesion` conserva la sentencia de hoy. Solo si el rol es `ALUMNO`, una segunda sentencia en la misma transacción lee el último mes pagado, la última
liberación, el pago en revisión y el bloqueo guardado del alumno unido a la cuenta. Con una sola sentencia, el texto de la sesión del personal nombraba `alumnos`,
`matriculas` y `pagos`, y chocaba con las pruebas de solo lectura de la 025. Cuesta un viaje más a la base, solo al alumno, y necesita el índice
`pagos_pendientes_por_alumno_idx`. También nombra `usuarios`, para que las pruebas de `HEAD` la reconozcan como de la sesión. El SQL vive en `cuentas/lectura.ts`.

El middleware decide después del cambio de clave con `esRutaPermitidaConCuentaBloqueada(metodo, ruta)`, junto a la función de la 002. `volverAVerificar` hace la misma
comprobación. `iniciarSesion` lee la cuenta solo después de aceptar la contraseña, dentro de `aceptarIntento`: la secuencia de sentencias de un ingreso fallido no
cambia (002, criterio 53).

### 3. Guardar el bloqueo

`guardarBloqueoSiCorresponde(tx, alumnoId, ahora)` calcula el estado antes de escribir y, si es `BLOQUEADA` sin bloqueo guardado, inserta la fila con `ON CONFLICT DO
NOTHING`. Se llama en dos lugares, siempre con el alumno en `FOR UPDATE` y con el «ahora» de la operación:

| Lugar | Por qué basta |
| --- | --- |
| `confirmarPagoEnTransaccion`, antes de activar las matrículas (solo con `cobroId`) | Todo pago confirmado pasa por ahí |
| `registrarRenovacion`, vía comprobante, antes de insertar el cobro | Es la única operación que crea un pago en revisión de un alumno con cuenta |

Liberar meses y rechazar solo acercan el bloqueo: no necesitan guardarlo. Reactivar toma actor → alumno `FOR UPDATE` → bloqueo `FOR UPDATE` → «ahora».

### 4. Web

- `RutaConSesion`: con `cuentaBloqueada`, dibuja `PaginaCuentaBloqueada` en cualquier dirección menos `/cambiar-clave`, sin menú (como el cambio obligatorio), y quita de la
  memoria todo menos la sesión, `mi-cuenta` y `mi-academia`.
- `esErrorDeSesion` suma `CUENTA_BLOQUEADA_POR_PAGO`: cualquier pantalla que lo reciba vuelve a pedir la sesión. `mi-cuenta` se vuelve a pedir al recuperar el foco.
- Los textos de D-43 van literales en `cuenta/etiquetas.ts`. La web no calcula días: usa `diasParaBloqueo`.

## 043b

### 5. El marcado

Orden de bloqueos: actor → consultivo de cierres → alumno `FOR SHARE` → matrícula del día → … → **permiso `FOR UPDATE`** → **`bloquearHorasParaCupo`** → clases `FOR KEY SHARE` →
«ahora». El permiso y la hora se toman **solo** si no hay matrícula del día y existe un permiso de M: el marcado normal hace las mismas sentencias de hoy. Después
del permiso se vuelve a mirar la clave de idempotencia.

`leerSesionesDelDia` suma, sin matrícula y con permiso, las filas de `matricula_horarios` de la matrícula de referencia (la de M en verificación o la última pagada)
que caen ese día, con el nivel actual del alumno y la clase vigente **en M**, no en el mes de la matrícula: por eso no se usa la vista `horarios_con_clase`.
`decidirMarcado` recibe `permiso: { quedan }` y `horaLlena`; las dos ausentes dan la decisión de hoy.

El pago toma el alumno con `FOR UPDATE` y el marcado con `FOR SHARE`: nunca corren a la vez para el mismo alumno. Con eso, tomar el permiso antes o después de la hora no
puede cruzarse entre ellos.

### 6. Cupo

`extrasSql` suma las asistencias `SIN_PAGO` junto a las `FUERA_HORARIO`, sin las de un alumno que ya ocupa esa fecha y hora con su matrícula (el mismo `anti-join` de los
afectados de un cierre). `ocupacion.ts` (por clase) recibe el mismo cambio. Al marcar se usa `contarOcupacionDeLaHoraElDia`, como la 020.

### 7. Descuento

En `confirmarPagoEnTransaccion`, después de activar las matrículas: toma las asistencias sin pago del alumno sin descontar, de los meses del cobro, y en una sentencia por tabla
suma `least(clases_totales, n)` a `clases_usadas` y marca las filas con su matrícula. Una matrícula recién confirmada siempre llega con `clases_usadas = 0`.

`SIN_CLASES_EN_EL_MES` se decide en `registrarRenovacion`: antes de lanzarlo, si la racha empieza en M, mira si hay asistencias sin pago de M sin descontar. La cotización hace lo
mismo.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Calcular en cada petición y guardar solo al pagar | Una tarea que bloquea cada noche | D-43 pide las 00:00 exactas; una tarea atrasada o caída dejaría cuentas abiertas o cerradas de más |
| DT-1 | Una columna `usuarios.bloquea_en` que escribe cada operación | No tocaría la prueba de la 011, pero basta olvidar una operación (pagar, rechazar, liberar, permiso) para que alguien quede mal sin que nadie lo note |
| **DT-2.** Una función pura sobre los meses de `leerMesesPagados` | Repetir la regla en SQL para las listas | El aviso y el 403 no pueden decir cosas distintas |
| **DT-3.** 403 `CUENTA_BLOQUEADA_POR_PAGO` | Reutilizar 423 `CUENTA_BLOQUEADA` | La web ya muestra el 423 con minutos y «pide que restablezcan tu contraseña» |
| DT-3 | Negar el ingreso | D-43 pide ver el mensaje y poder cambiar la contraseña |
| **DT-4.** Permiso existente | `GESTIONAR_PAGOS_PENDIENTES` | Las mismas celdas; obligaría a reescribir las pruebas que cuentan 29 filas |
| **DT-5.** Ruta `mi-cuenta` | Campos en `mi-panel` | `mi-panel` está bloqueado cuando más se necesita, y sus claves exactas están protegidas |
| **DT-6.** Listas aparte | Un quinto estado | Los cuatro estados viajan en 010b, 025, R7 y el dashboard, con totales exactos |
| **DT-7.** Tipo `SIN_PAGO` y tabla `asistencias_sin_pago` | `NORMAL` sin matrícula y con una columna de permiso | Los CHECK y las llaves exactas de 009 y 016 seguirían vigilando que toda `NORMAL` tenga matrícula |
| **DT-8.** Descontar al confirmar | Al registrar el comprobante | Un pago rechazado obligaría a devolver clases, y faltarían las asistidas durante la revisión |
| **DT-11.** `PUT` con el tope y una fila por mes | `POST` con clave de idempotencia | Repetir el mismo `PUT` no cambia nada; no hacen falta claves |
| **DT-12.** «Ya avisé» con los ids que se vieron | Marcar todo lo del alumno | No da por avisada una asistencia que llegó después de abrir la pantalla |

## Migraciones

1. `<marca>_bloqueos_cuenta` (043a): comprueba el rol; tabla, llaves compuestas, único parcial, CHECK de cierre completo, trigger «se cierra una vez», RLS y privilegios.
2. `<marca>_tipo_asistencia_sin_pago` (043b): solo `ALTER TYPE … ADD VALUE`. PostgreSQL no deja usar el valor en la misma transacción que lo crea.
3. `<marca>_permisos_sin_pago` (043b): las dos tablas, sus triggers (uno diferido, asistencia y fila de detalle) y el CHECK `asistencias_particular_coherente` con la tercera forma.

Ninguna convierte datos ni exige recrear la base. La fecha del nombre va después de la última migración en `main`.

## Riesgos

- **Una prueba con sesión de alumno y reloj muy adelantado** recibe 403 y falla por algo que no prueba. Se corrige la siembra (un mes futuro pagado), no la regla.
- **Las pruebas E2E usan la fecha real:** una siembra con solo el mes anterior pagado pasa hasta el día 15 y falla desde el 16. T10 las corrige y corre el E2E con los dos casos.
- **La sentencia de la sesión se vuelve lenta con estadísticas viejas** (F4 de 039c). Filtra por academia y alumno con `matriculas_academia_id_alumno_id_idx`; se mide recién
  restaurada la base.
- **Una consulta que cuente asistencias por matrícula** no verá las `SIN_PAGO`. El revisor busca `JOIN asistencias` y `s.matricula_id`.
- **Cruce con la 041b y la 044:** no tocan estos archivos, salvo las listas de privilegios; la segunda en unirse actualiza su rama.
