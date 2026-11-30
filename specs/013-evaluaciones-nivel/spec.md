# 013 · Evaluaciones, nivel por estilo y cambio de nivel

- **Historias y requerimientos:** HU-21 (el entrenador registra y edita el rendimiento de sus alumnos: evaluación
  mensual con técnica por estilo, resistencia, respiración, tiempos y observaciones; puede recomendar un cambio de nivel,
  que aprueban el administrador o la secretaria; se guarda el historial para ver la evolución), RN-18 (el entrenador solo
  ve y edita el rendimiento de sus propios alumnos), sección 2.1 (matriz: «Editar el rendimiento del alumno: solo
  Entrenador»), 2 (el alumno ve «su rendimiento»), 4.6 (proceso de seguimiento: «el alumno ve su evolución desde su
  perfil»), 8.7 (pantallas: «evaluación de rendimiento» del entrenador; «mi rendimiento» del alumno), 9.1 (`EVALUACION`),
  supuesto 3 de 11.1 (un alumno pertenece a un solo nivel a la vez), RNF-05, RNF-06, RNF-12. D-07 (tabla de la solicitud
  de cambio de nivel), D-08 y D-13 (en el panel del apoderado: nivel de cada estilo y evolución mes a mes, en la Fase 2),
  D-12 (escala por estilo: Básico, Intermedio, Avanzado o «Sin evaluar»; reemplaza las columnas `tecnica_*`), D-14, D-15
  (el nivel de cada estilo es independiente del nivel general; el general decide las clases), D-23, D-28, D-29, D-31.
- **Decisiones que esta historia aplica:** «Reglas para las historias siguientes» de la
  [spec 012](../012-panel-entrenador/spec.md) («sus alumnos» con `leerAlumnoDelEntrenador`, en la misma transacción que la
  escritura; el inventario de escrituras del entrenador se amplía en la spec que crea la escritura); criterio 15 de la
  [spec 011](../011-panel-alumno/spec.md) (el alumno no escribe nada fuera de su contraseña); criterios 35 y 46 de la
  [spec 010](../010-mensualidades/spec.md) y DT-20 de 010 (el cambio de horario valida con el nivel actual); «Planes,
  clases y cupo (004)» y «Escrituras de usuarios de la academia (002)» de `docs/arquitectura.md`.
- **Ruta crítica:** en parte. Es crítico que el entrenador solo evalúe, recomiende y vea a sus alumnos y solo escriba lo
  suyo (RN-18, sección 2.1), que el cambio de nivel lo resuelva solo recepción, una sola vez y con auditoría, que el panel
  del alumno muestre solo a ese alumno en solo lectura (D-14) y el aislamiento entre academias (D-23). Los cálculos de los
  niveles por estilo, los bordes de Lima y las pantallas llevan prueba obligatoria sin ser críticos.
- **Estado:** implementada el 30/11/2026; ronda adversarial 1 sin fallas críticas ni altas (tres bajas en deuda);
  **pendiente de unir a `main`**. Aprobada por Bryan el 29/11/2026, con la propuesta de las diez preguntas (P1 a P10,
  que son DR-1 a DR-10 de esta spec, en «Resueltas») y los cambios a pruebas protegidas A1 y A2; el orquestador aceptó
  DT-1 a DT-21 del plan el mismo día, y DT-22 a DT-29 durante la implementación. La ronda está en `rondas.md`.
- **Entregas:** una sola (decidido por Bryan el 29/11/2026; cabe en el tope de la D-31). Alternativa descartada: dos
  entregas, 013a (evaluaciones, niveles por estilo y paneles) y 013b (recomendación, bandeja y aprobación).

## Objetivo

Que el entrenador registre cada mes cómo va cada uno de sus alumnos (nivel en crol, espalda, pecho y mariposa,
resistencia, respiración, tiempos y observaciones) y pueda recomendar que suba o baje de nivel; que recepción apruebe o
rechace esa recomendación, y que la familia vea en el panel del alumno el nivel de cada estilo y la evolución mes a mes.
Resuelve el problema P7 de la sección 3.3 («no hay seguimiento del rendimiento»).

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Modelo (1 y 2):** RLS, privilegios mínimos, llaves compuestas y la regla de la base de que una recomendación se
  resuelve una sola vez (D-23, RNF-06).
- **Permisos y aislamiento (3 a 6):** cada ruta para el rol que dice la matriz; el entrenador sale de la sesión; un alumno
  que no es suyo es el 404 de la 008; el inventario de escrituras del entrenador cambia solo en lo que esta spec agrega
  (A1); dos academias no se mezclan.
- **Escrituras del entrenador (8, 10 y 14):** solo la evaluación propia del mes en curso de un alumno suyo, y la
  recomendación de un alumno suyo; sin duplicados con dos pedidos a la vez.
- **Resolución del cambio de nivel (17 a 19):** solo administrador o secretaria; una sola vez, aunque lleguen dos pedidos
  a la vez; con auditoría (quién, cuándo, antes y después).
- **Panel del alumno y datos (21 a 23):** el progreso sale del alumno de la sesión, un hermano no ve al otro, las
  respuestas nuevas no llevan datos que no les tocan, y la cuenta del alumno sigue sin escribir nada.

Llevan _(prueba obligatoria)_, sin ser críticos: 7, 9, 11 a 13, 15, 16, 20 y 24 a 26 (API, dominio y contratos), 27 a 29
(web, con pruebas de componentes) y 30 (E2E). El 31 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («ahora» y hoy, **mes en
curso (M)**, M−1, M+1) y las de la [spec 012](../012-panel-entrenador/spec.md#definiciones) (**entrenador de la sesión**,
**clases del entrenador**, **alumno del entrenador**). Además:

- **Estilos:** `CROL`, `ESPALDA`, `PECHO` y `MARIPOSA` (D-08, D-12, HU-21), fijos para todas las academias (DR-1).
- **Escala:** `BASICO`, `INTERMEDIO` o `AVANZADO` (el tipo `nivel_natacion` de la 004), o `null`, que se muestra «Sin
  evaluar» (D-12). Resistencia y respiración usan la misma escala (DR-2).
- **Evaluación:** una fila de `evaluaciones` de un alumno, un mes (año y mes de Lima) y un entrenador (DR-3): los cuatro
  estilos, resistencia, respiración, `tiempo25m` y `tiempo50m` (centésimas de segundo, opcionales) y `observaciones`.
- **Evaluación propia del mes:** la evaluación del alumno con el mes M y el entrenador de la sesión. Es la única que el
  entrenador puede crear o cambiar, y solo mientras dura M en Lima (DR-4).
- **Nivel actual de un estilo:** el valor de ese estilo en la evaluación más reciente del alumno que lo evaluó (no `null`),
  ordenando por mes y, dentro del mismo mes, por `actualizado_en`; `null` si ninguna lo evaluó (DR-5). Lo calcula
  `nivelesPorEstilo` (criterio 13), al leer; no se guarda. No cambia el nivel general (D-15).
- **Recomendación:** una fila de `solicitudes_cambio_nivel` (D-07): alumno, entrenador que la recomienda, nivel actual,
  nivel propuesto, motivo, estado (`PENDIENTE`, `APROBADA` o `RECHAZADA`), quién la resolvió, cuándo y el motivo del
  rechazo. Como mucho una `PENDIENTE` por alumno (DR-6).
- **Nivel general:** `alumnos.nivel` (004, 005, 011). Solo lo cambia la aprobación de una recomendación (criterio 17).

## Criterios de aceptación

### A. Modelo

1. **Tabla `evaluaciones`.** La migración `<marca>_evaluaciones_nivel` crea `evaluaciones` (`id`, `academia_id`,
   `alumno_id`, `entrenador_id`, `anio`, `mes`, `nivel_crol`, `nivel_espalda`, `nivel_pecho`, `nivel_mariposa`,
   `resistencia` y `respiracion` de tipo `nivel_natacion` nulos, `tiempo_25m_cs` y `tiempo_50m_cs` enteros nulos,
   `observaciones` texto nulo, `creado_en`, `actualizado_en`), con:
   - único `evaluaciones_alumno_mes_entrenador_key` (`academia_id`, `alumno_id`, `anio`, `mes`, `entrenador_id`);
   - llaves compuestas a `alumnos` (`academia_id`, `alumno_id`) y a `usuarios` (`academia_id`, `entrenador_id`), como
     `clases.entrenador_id` (004), sin borrado en cascada;
   - `CHECK`: `mes` de 1 a 12, `anio` de 2000 a 2100, tiempos de 100 a 59 999 centésimas, `observaciones` de 1 a 1 000
     caracteres y con al menos un carácter visible, y al menos uno de los nueve campos de la evaluación no nulo;
   - RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001, sin `DELETE`;
   - `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de los nueve campos de la evaluación y `actualizado_en`
     (`PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`).

   Prueba como app y como dueño: dos filas del mismo alumno, mes y entrenador (23505); una evaluación vacía, un mes 13,
   un tiempo de 99 o de 60 000, observaciones solo con espacios (23514); como app, `DELETE` y `UPDATE` de `alumno_id`,
   `entrenador_id`, `anio` o `mes` (42501); un alumno o un entrenador de otra academia (23503); como app con la academia
   A, ninguna fila de B se lee ni se cambia. _(crítico)_ (HU-21, D-12, D-23)
2. **Tabla `solicitudes_cambio_nivel`.** La misma migración crea el tipo `estado_solicitud_cambio_nivel` (`PENDIENTE`,
   `APROBADA`, `RECHAZADA`) y la tabla (`id`, `academia_id`, `alumno_id`, `entrenador_id`, `nivel_actual`,
   `nivel_propuesto`, `motivo`, `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo`, `creado_en`,
   `actualizado_en`), con:
   - único parcial `solicitudes_cambio_nivel_una_pendiente_key` (`academia_id`, `alumno_id`) donde `estado = 'PENDIENTE'`;
   - llaves compuestas a `alumnos` y a `usuarios` (quien recomienda y quien resuelve), sin cascada;
   - `CHECK`: `nivel_propuesto <> nivel_actual`; `motivo` de 3 a 300 caracteres con 3 visibles; `PENDIENTE` sin
     `resuelta_por`, `resuelta_en` ni `motivo_rechazo`; `APROBADA` y `RECHAZADA` con `resuelta_por` y `resuelta_en`;
     `RECHAZADA` con `motivo_rechazo` (3 a 200 caracteres) y `APROBADA` sin él;
   - trigger `solicitudes_cambio_nivel_se_resuelve_una_vez` (`BEFORE UPDATE`, por fila, `SECURITY INVOKER`,
     `search_path` fijo, `REVOKE ALL … FROM PUBLIC`), como el de `inasistencias` (009b): solo deja pasar de `PENDIENTE` a
     `APROBADA` o `RECHAZADA`, sin cambiar ninguna otra columna salvo las de la resolución y `actualizado_en`; cualquier
     otro `UPDATE` responde 23514, también al dueño;
   - RLS activada y forzada (`SELECT`, `INSERT`, `UPDATE`; sin `DELETE`); `aquagestion_app`: `SELECT`, `INSERT` y
     `UPDATE` de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`.

   Prueba como app y como dueño: dos `PENDIENTE` del mismo alumno (23505) y una `PENDIENTE` junto a varias resueltas
   (se acepta); el mismo nivel (23514); volver una resuelta a `PENDIENTE`, pasar una `APROBADA` a `RECHAZADA` o cambiar
   `nivel_propuesto` (23514); como app, `DELETE` (42501); aislamiento por academia como en el criterio 1. _(crítico)_
   (HU-21, D-07, D-23)

### B. Permisos y aislamiento

3. **Quién entra a cada ruta.** Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → alcance →
   cuerpo y parámetros → recurso (como el criterio 4 de 012). Sin sesión, o con solo la del Superadmin, 401
   `NO_AUTENTICADO`; con el cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo
   mismo que `GET /api/mi-panel`. Además (DT-2 del plan):
   - `GET /api/mis-alumnos/{id}/evaluaciones`, `PUT /api/mis-alumnos/{id}/evaluacion` y
     `POST /api/mis-alumnos/{id}/recomendacion-nivel`: `@Permiso('EDITAR_RENDIMIENTO')` con alcance `SUS_ALUMNOS`; `ADMIN`,
     `SECRETARIA` y `ALUMNO`, 403 `SIN_PERMISO`;
   - `GET /api/cambios-de-nivel`, `POST /api/cambios-de-nivel/{id}/aprobacion` y `.../rechazo`:
     `@Permiso('MODIFICAR_HORARIO_ALUMNO')` (administrador y secretaria); `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
   - `GET /api/alumnos/{id}/progreso`: `@Permiso('VER_FICHA_ALUMNO')` con alcance `TODO`; `ENTRENADOR` y `ALUMNO`, 403;
   - `GET /api/mi-panel/progreso`: `@Permiso('VER_CARNET')` con alcance `PROPIO`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`,
     403 `SIN_PERMISO`.

   Un 403 o un 401 no escribe nada ni deja auditoría. `MATRIZ_PERMISOS` no cambia. _(crítico)_ (sección 2.1, HU-21, D-29)
4. **El entrenador sale de la sesión y solo ve a los suyos.** En las tres rutas del entrenador, un `{id}` que no es UUID,
   que no existe, de otra academia, de un `CLIENTE`, de un alumno de otro entrenador, de uno que fue suyo en M−1 y ya no
   lo es o de uno que será suyo en M+1 responde 404 `NO_ENCONTRADO` con el cuerpo de la 008 (`alumnoNoEncontrado`),
   idéntico byte a byte en los siete casos, y no escribe nada. La decisión la toma `leerAlumnoDelEntrenador` (012), en la
   misma transacción que la lectura o la escritura, sin otra consulta de «suyo». Agregar `?entrenadorId=`,
   `?usuarioId=`, `?academiaId=`, `?mes=` o las cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con datos
   de otro entrenador o de otra academia no cambia la respuesta ni lo que se escribe. Un alumno con clases de E1 y de E2
   es de los dos. _(crítico)_ (RN-18, D-23, DR-2 de 012)
5. **Inventario de escrituras (A1).** En la prueba protegida del criterio 9 de 012
   (`backend/test/integracion/panel-entrenador/inventario-de-escrituras.test.ts`), `PERMITIDAS_AL_ENTRENADOR` pasa a
   `['POST /api/mis-alumnos/:p/recomendacion-nivel', 'POST /api/sesion/clave', 'PUT /api/mis-alumnos/:p/evaluacion']`,
   con la nota en la cabecera; nada más de ese archivo cambia. Las escrituras nuevas de recepción no dejan pasar al
   entrenador, así que esa misma prueba las pide con su sesión y exige 4xx sin cambios. La prueba del criterio 15 de 011
   no cambia: ninguna ruta nueva deja pasar al `ALUMNO`, y con su sesión todas responden 4xx sin cambios. _(crítico)_
   (sección 2.1, D-14, criterio 9 de 012)
6. **Dos academias.** La persona P (mismo DNI, D-28) es entrenadora en A y en B, con alumnos, evaluaciones y
   recomendaciones en las dos; la persona Q es alumna en A y en B. Con la sesión de A: ninguna ruta nueva trae nada de B;
   los ids de alumnos y de recomendaciones de B responden 404; el `PUT` y el `POST` con un alumno de B no escriben en B;
   la bandeja de A no trae recomendaciones de B; el progreso de Q en A no trae evaluaciones de B. Con la transacción de A,
   las lecturas de evaluaciones y recomendaciones con ids de B no devuelven filas (RLS). Suspender B no cambia las
   respuestas de A. _(crítico)_ (D-23, D-28)

### C. Evaluación del mes

7. **Registrar y corregir.** `PUT /api/mis-alumnos/{id}/evaluacion` con `guardarEvaluacionSchema` (estricto: `mes`,
   `crol`, `espalda`, `pecho`, `mariposa`, `resistencia`, `respiracion`, `tiempo25m`, `tiempo50m`, `observaciones`; cada
   campo de la evaluación puede ser `null`) crea la evaluación propia del mes si no existe, o reemplaza todos sus campos
   si existe, y responde 200 con `{ evaluacion }` (`evaluacionSchema`: `mes`, los nueve campos y `actualizadaEn`). Si el
   contenido es igual al guardado, responde 200 sin escribir (`actualizado_en` no cambia). No cambia `alumnos.nivel`, ni
   recomendaciones, matrículas, clases, asistencias o pagos. No deja auditoría (DR-10). _(prueba obligatoria)_ (HU-21)
8. **Solo la suya y solo del mes en curso.** Con la sesión de E1:
   - el `PUT` nunca crea ni cambia una evaluación de otro entrenador (aunque sea del mismo alumno y del mismo mes) ni de
     otro mes: la fila es siempre (alumno, M, E1), y no hay ruta con el id de una evaluación;
   - `mes` distinto de M (M−1, M+1, otro año) responde 409 `MES_CAMBIO` con `detalles.mes` igual a M, sin escribir;
   - un cuerpo con una clave de más (`entrenadorId`, `alumnoId`, `academiaId`, `anio`, `id`) responde 400
     `SOLICITUD_INVALIDA`;
   - un alumno que dejó de ser suyo (reasignación de la clase, 004; cambio de horario, 010c; no renovó) responde 404 desde
     la siguiente petición, y su evaluación anterior no cambia.

   Comprobación: contenido de `evaluaciones` antes y después, como dueño. _(crítico)_ (RN-18, DR-3, DR-4)
9. **Validaciones del cuerpo.** 400 `SOLICITUD_INVALIDA` con el campo en `detalles`: un estilo, la resistencia o la
   respiración fuera de la escala; un tiempo que no es entero o está fuera de 100 a 59 999 centésimas; `observaciones` de
   más de 1 000 caracteres, sin caracteres visibles o con controles (las de `texto.ts`); un `mes` mal formado; y una
   evaluación con los nueve campos en `null` (campo `evaluacion`). Las observaciones se guardan recortadas (`trim`). El
   400 va antes de buscar al alumno, después del alcance. _(prueba obligatoria)_ (HU-21)
10. **Concurrencia y orden de bloqueos.** El `PUT` sigue el orden de DT-6 del plan: `bloquearActorVigente` → la fila del
    alumno con `FOR SHARE` → «ahora» y M → `leerAlumnoDelEntrenador` → escritura (`INSERT … ON CONFLICT … DO UPDATE`).
    Pruebas deterministas, sin `40P01` ni 500:
    - dos `PUT` del mismo entrenador para el mismo alumno a la vez: queda una sola fila, con el contenido de uno de los
      dos;
    - un `PUT` a la vez que un cambio de horario (010c) que saca al alumno de la única clase de E1: si el cambio se
      confirma primero, el `PUT` responde 404 y no escribe; si no, el `PUT` se guarda y el cambio sigue;
    - un `PUT` a la vez que el marcado de asistencia del mismo alumno (009) y que el cierre de mes (010b): los dos
      terminan.

    _(crítico)_ (RN-18, «Escrituras de usuarios de la academia» de 002)
11. **Bordes de Lima.** Con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo`: el 30/11/2026 a las 19:30 de Lima (ya es 1/12
    en UTC), `mes: '2026-11'` se acepta y `'2026-12'` responde `MES_CAMBIO` con `2026-11`; el 30/11 a las
    23:59:59.999 se acepta noviembre; el 1/12 a las 00:00:00.000, noviembre responde `MES_CAMBIO` con `2026-12`, y
    diciembre se acepta solo si el alumno renovó en una clase de E1 (si no, 404). `mesEnCurso` de las lecturas sigue la
    misma regla. _(prueba obligatoria)_ (RNF-12, DR-4)

### D. Progreso para el entrenador

12. **Lo que ve el entrenador.** `GET /api/mis-alumnos/{id}/evaluaciones` responde 200 con
    `progresoDelEntrenadorSchema` (estricto): `mesEnCurso`, `alumno` (`id`, `nombres`, `apellidos`, `nivel`), `estilos`
    (`crol`, `espalda`, `pecho`, `mariposa`: el nivel actual de cada estilo o `null`), `miEvaluacionDelMes` (la evaluación
    propia del mes o `null`), `evaluaciones` (todas las del alumno, de cualquier entrenador y mes, ordenadas por mes
    descendente, `actualizadaEn` descendente e id; cada una con `mes`, `entrenador` (`nombres`, `apellidos`), `esMia`,
    los nueve campos y `actualizadaEn`) y `recomendacion` (la más reciente del alumno, de cualquier entrenador: `estado`,
    `nivelActual`, `nivelPropuesto`, `motivo`, `motivoRechazo`, `creadaEn`, `resueltaEn`, `esMia`; o `null`). Una
    lectura `REPEATABLE READ`, sin bloqueos ni escrituras. _(prueba obligatoria)_ (HU-21, RN-18, DR-3)
13. **Niveles por estilo.** `nivelesPorEstilo(evaluaciones)` (pura, en `packages/contratos/src/evaluaciones.ts`) aplica
    la definición «Nivel actual de un estilo». Unitarias: sin evaluaciones, los cuatro `null`; un estilo evaluado en
    octubre y «Sin evaluar» en noviembre conserva el de octubre; dos evaluaciones del mismo mes de dos entrenadores, gana
    la de `actualizadaEn` mayor; el mes manda sobre `actualizadaEn` (una de octubre corregida después no gana a una de
    noviembre); el nivel general no interviene (D-15). La usan las tres lecturas del progreso. _(prueba obligatoria)_
    (D-12, D-15, DR-5)

### E. Recomendación de cambio de nivel

14. **Recomendar.** `POST /api/mis-alumnos/{id}/recomendacion-nivel` con `recomendarNivelSchema` (estricto:
    `nivelPropuesto`, `motivo` de 3 a 300 caracteres con 3 visibles), para un alumno del entrenador, sigue el orden de
    DT-6 con la fila del alumno en `FOR UPDATE` (así dos recomendaciones del mismo alumno se ordenan) y:
    - sin recomendación pendiente y con `nivelPropuesto` distinto de `alumnos.nivel`: crea la `PENDIENTE` con
      `nivel_actual` igual al nivel de ese momento y responde 201 con `{ recomendacion }`;
    - si ya hay una pendiente del mismo entrenador con el mismo `nivelPropuesto`: 200 con esa, sin escribir (un doble
      clic no duplica);
    - si hay otra pendiente (de otro entrenador o con otro nivel): 409 `RECOMENDACION_PENDIENTE` con
      `detalles.nivelPropuesto`;
    - `nivelPropuesto` igual al nivel actual: 409 `NIVEL_IGUAL_AL_ACTUAL`;
    - dos `POST` a la vez para el mismo alumno (del mismo o de dos entrenadores): una sola fila `PENDIENTE`; el segundo
      responde 200 o 409 según las reglas anteriores, nunca 500. Si aun así el único parcial choca (23505), responde
      `RECOMENDACION_PENDIENTE` por el nombre del índice (regla de 004).

    No cambia `alumnos.nivel` ni deja auditoría (DR-10). Se puede subir o bajar, también de a dos niveles (DR-6).
    _(crítico)_ (HU-21, D-07, RN-18)
15. **Lo que no hace la recomendación.** El entrenador no tiene ruta para retirar, cambiar ni resolver una recomendación
    (DR-6), ni para cambiar el nivel. Después de un rechazo puede recomendar otra vez. Si el alumno deja de ser suyo, su
    recomendación pendiente sigue en la bandeja. _(prueba obligatoria)_ (HU-21)

### F. Resolución por recepción

16. **Bandeja.** `GET /api/cambios-de-nivel` responde 200 con `bandejaCambiosDeNivelSchema` (estricto): `pendientes`,
    las `PENDIENTE` de la academia de la más antigua a la más nueva (por `creado_en` e id), como mucho 200, y `hayMas`.
    Cada una: `id`, `alumno` (`id`, `nombres`, `apellidos`, `nivel`), `nivelActual`, `nivelPropuesto`, `motivo`,
    `entrenador` (`nombres`, `apellidos`) y `creadaEn`. Los parámetros de consulta se ignoran. Sin DNI ni datos médicos.
    _(prueba obligatoria)_ (HU-21)
17. **Aprobar.** `POST /api/cambios-de-nivel/{id}/aprobacion` (sin cuerpo o `{}`; otra clave, 400), en una transacción:
    `bloquearActorVigente` → la recomendación sin bloqueo (404 si no) → la fila del alumno con `FOR UPDATE` → la
    recomendación con `FOR UPDATE` → «ahora» → comprobaciones → escrituras. Si está `PENDIENTE` y `alumnos.nivel` es su
    `nivel_actual`: pasa `alumnos.nivel` a `nivel_propuesto`, la recomendación a `APROBADA` con `resuelta_por` (el actor)
    y `resuelta_en` («ahora»), y escribe una sola entrada `NIVEL_CAMBIADO` (entidad `alumno`, `entidadId`, actor
    `USUARIO`, IP, `datosAntes: { nivel }`, `datosDespues: { nivel, solicitudId }`, sin DNI ni nombres). Responde 200 con
    `{ recomendacion, alumno: { id, nivel } }`. Si el nivel del alumno ya no es el `nivel_actual`: 409
    `NIVEL_DESACTUALIZADO`, sin escribir. Un alumno `INACTIVO`: 409 `ALUMNO_INACTIVO`. No toca matrículas,
    `matricula_clases`, clases, cupos, asistencias, pagos ni la caja, y no llama a `bloquearClasesParaCupo` (DR-7, DT-20).
    _(crítico)_ (HU-21, RNF-06, DR-10)
18. **Rechazar.** `POST /api/cambios-de-nivel/{id}/rechazo` con `rechazarCambioNivelSchema` (estricto: `motivo` de 3 a 200
    caracteres con 3 visibles), con el mismo orden de bloqueos: si está `PENDIENTE`, pasa a `RECHAZADA` con
    `resuelta_por`, `resuelta_en` y `motivo_rechazo`, y escribe una sola entrada `CAMBIO_NIVEL_RECHAZADO` (entidad
    `solicitud_cambio_nivel`, `motivo`, `datosAntes: { estado: 'PENDIENTE' }`, `datosDespues: { estado: 'RECHAZADA' }`).
    `alumnos.nivel` no cambia. Responde 200 con `{ recomendacion }`. _(crítico)_ (HU-21, RNF-06)
19. **Una sola vez.** Una recomendación que no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con
    `detalles.estado`, sin escribir ni auditar: aprobar dos veces, aprobar una rechazada, rechazar una aprobada. Un `{id}`
    que no es UUID, que no existe o de otra academia: 404 `NO_ENCONTRADO`. Pruebas deterministas, sin `40P01` ni 500: dos
    aprobaciones a la vez, una aprobación y un rechazo a la vez, y una aprobación a la vez que un `PUT` de evaluación o un
    cambio de horario (010c) del mismo alumno. En cada carrera de resoluciones, exactamente una responde 200, queda una
    sola entrada de auditoría y `alumnos.nivel` cambia como mucho una vez. _(crítico)_ (RNF-06, D-07)
20. **Después del cambio de nivel.** Con `RELOJ` fijo, un alumno de `BASICO` con noviembre `VIGENTE` en las clases b1 y b2
    (de `BASICO`), aprobado a `INTERMEDIO`:
    - su matrícula no cambia y sigue marcando asistencia en b1 y b2 (009), y el entrenador de b1 lo sigue viendo (012);
    - `GET /api/alumnos/{id}/horario` (010c) trae `clasesDelPlan` de `INTERMEDIO`, y b1 y b2 ya no aparecen en ellas;
    - `POST /api/matriculas/{id}/horario` que deja b1 responde 409 `SELECCION_NO_VALIDA`; el que pasa todas sus clases a
      clases de `INTERMEDIO` con cupo responde 200;
    - la renovación de diciembre (010a) solo acepta un plan que aplique a `INTERMEDIO` y clases de `INTERMEDIO`;
    - el panel (011), el carnet (008) y la lista del entrenador (012) muestran `INTERMEDIO`;
    - los niveles por estilo no cambian (D-15).

    Sin cambios de código en 008 a 012: el criterio fija el comportamiento que ya tienen. _(prueba obligatoria)_ (D-15,
    DR-7, DT-20 de 010)

### G. Panel del alumno y del apoderado

21. **Mi progreso.** `GET /api/mi-panel/progreso` responde 200 con `miProgresoSchema` (estricto): `mesEnCurso`, `nivel`
    (el nivel general), `estilos` (criterio 13) y `evaluaciones` (todas las del alumno de la sesión, ordenadas como en el
    criterio 12; cada una con `mes`, `entrenador` (`nombres`, `apellidos`) y los nueve campos), incluida la del mes en
    curso (DR-8). El alumno sale de la sesión con `leerAlumnoDeLaSesion` (011): la respuesta es idéntica con `?alumnoId=`,
    `?usuarioId=`, `?academiaId=`, un cuerpo JSON con esos campos o las cabeceras `X-Alumno-Id`, `X-Usuario-Id` y
    `X-Academia-Id` de otro alumno. Hermanos H1 y H2 (criterio 4 de 011) con evaluaciones únicas: con la sesión de H1 no
    aparece nada de H2. Sin alumno de la sesión, 404 (011). Un alumno `INACTIVO` ve su progreso (DR-4 de 011).
    _(crítico)_ (D-08, D-13, D-14, RN-29)
22. **Lo que no llevan las respuestas nuevas.** Con textos únicos sembrados (DNI, fecha de nacimiento, teléfono, correo,
    dirección y grado del alumno; apoderado; ficha médica; QR; foto; un pago con número de operación; el DNI y el correo
    del entrenador; el motivo de un rechazo de pago):
    - `GET /api/mi-panel/progreso` no lleva ningún id (de alumno, evaluación, recomendación o entrenador), ni
      recomendaciones (DR-8), ni `actualizadaEn`, ni ninguno de esos textos;
    - las rutas del entrenador, la bandeja y el progreso de recepción no llevan ninguno de esos textos, ni el DNI del
      alumno o del entrenador, ni quién resolvió una recomendación (salvo `resueltaPor` en el progreso de recepción).

    _(crítico)_ (RNF-05, Ley 29733, DR-1 de 011, DR-1 de 012)
23. **El panel sigue siendo de solo lectura.** Después de 20 lecturas de `GET /api/mi-panel/progreso`, ninguna tabla
    cambia (la comparación de todas las tablas de 012) y no hay auditoría; `POST`, `PUT`, `PATCH` y `DELETE` sobre
    `/api/mi-panel/progreso` responden 404 como una ruta inexistente. Con la sesión del alumno, las cuatro escrituras
    nuevas responden 403 y no cambian nada (criterio 5). _(crítico)_ (D-14)

### H. Recepción

24. **Progreso en la ficha.** `GET /api/alumnos/{id}/progreso` responde 200 con `progresoDelPersonalSchema` (estricto):
    `mesEnCurso`, `alumno` (`id`, `nombres`, `apellidos`, `nivel`), `estilos`, `evaluaciones` (como el criterio 12, sin
    `esMia`) y `recomendaciones` (todas las del alumno, de la más nueva a la más vieja: `id`, `estado`, `nivelActual`,
    `nivelPropuesto`, `motivo`, `motivoRechazo`, `entrenador`, `resueltaPor` (`nombres`, `apellidos`) o `null`,
    `creadaEn`, `resueltaEn`). Un `{id}` que no es UUID, inexistente, de otra academia o de un `CLIENTE`: 404. Solo
    lectura (DR-9). _(prueba obligatoria)_ (HU-21, RN-21)

### I. Detalles de la API y contratos

25. **Cabeceras, `HEAD` y registro técnico.** Las respuestas 200 y 201 de las rutas nuevas llevan
    `Cache-Control: no-store`. `HEAD` sobre `/api/cambios-de-nivel` y lo que cuelga responde 404 sin leer la base
    (`/cambios-de-nivel` se suma a `PREFIJOS_SIN_HEAD`; `/mis-alumnos`, `/alumnos` y `/mi-panel` ya están). Con el
    registro técnico en `debug`, ninguna línea lleva nombres, observaciones, motivos ni el cuerpo. _(prueba
    obligatoria)_ (Ley 29733, criterio 43 de 002)
26. **Contratos compartidos.** En `packages/contratos/src/evaluaciones.ts`: `ESTILOS`, `guardarEvaluacionSchema`,
    `evaluacionSchema`, `progresoDelEntrenadorSchema`, `recomendarNivelSchema`, `recomendacionSchema`,
    `bandejaCambiosDeNivelSchema`, `rechazarCambioNivelSchema`, `progresoDelPersonalSchema`, `miProgresoSchema` y
    `nivelesPorEstilo`, con `tiempoEnCentesimasSchema` y `formatearTiempo` (`1845` → `18,45 s`; `6530` → `1:05,30`).
    Unitarias: rechazan una clave de más (por ejemplo `id` en una evaluación de `miProgresoSchema`, `entrenadorId` en
    `guardarEvaluacionSchema`); la evaluación vacía; los bordes de los tiempos. _(prueba obligatoria)_

### J. Web

27. **Entrenador.** En `/panel/mis-alumnos/{id}` (012) se suman la sección «Progreso» (nivel general, los cuatro estilos
    con «Sin evaluar» cuando son `null`, la recomendación más reciente con su estado y la lista de evaluaciones por mes) y
    dos acciones: «Evaluar {mes}» (o «Corregir la evaluación de {mes}»), que lleva a `/panel/mis-alumnos/{id}/evaluacion`,
    y «Recomendar cambio de nivel», que abre un diálogo con el nivel propuesto y el motivo (no aparece con una
    recomendación pendiente). La página de la evaluación tiene un selector por estilo, resistencia y respiración (con
    «Sin evaluar»), los dos tiempos («segundos,centésimas» o «minutos:segundos,centésimas»), las observaciones y
    «Guardar»; dice «Puedes corregirla hasta el {último día de mesEnCurso}» y, con `MES_CAMBIO`, «El mes terminó: esta
    evaluación ya no se puede guardar» y vuelve a pedir la lectura. El mes y la fecha salen de la API (`mesEnCurso`), nunca
    del reloj del navegador; las claves de TanStack Query llevan la identidad de la sesión. Un 404 muestra «No encontramos
    a este alumno entre los tuyos.». _(prueba obligatoria, componentes)_ (HU-21, RNF-01)
28. **Alumno y apoderado.** En `/panel`, la cuenta `ALUMNO` suma la sección «Mi progreso»: «Nivel: Intermedio», los cuatro
    estilos («Mariposa: Básico», «Espalda: Sin evaluar») y la evolución mes a mes (cada evaluación con su mes, el nombre
    del entrenador, los niveles, los tiempos y las observaciones). Sin evaluaciones: «Tu entrenador todavía no registró
    evaluaciones.». Sin campos de texto ni botones nuevos; el texto «Para corregir tus datos…» de 011 sigue. _(prueba
    obligatoria, componentes)_ (D-08, D-13, D-14)
29. **Recepción.** El inicio de `/panel` suma «Cambios de nivel» (para `MODIFICAR_HORARIO_ALUMNO`), que lleva a
    `/panel/cambios-de-nivel`: la bandeja con «Aprobar» y «Rechazar» (motivo obligatorio). Al aprobar, avisa «El nivel de
    {nombre} ahora es {nivel}. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.» con un enlace a
    `/panel/alumnos/{id}`; un 409 `SOLICITUD_YA_RESUELTA` dice «Otra persona ya la resolvió» y recarga la bandeja. En
    `/panel/alumnos/{id}`, quien tiene `VER_FICHA_ALUMNO` con alcance `TODO` ve la sección «Progreso», en solo lectura.
    _(prueba obligatoria, componentes)_ (HU-21, DR-7, DR-9)
30. **Flujo completo.** Una prueba E2E con Playwright: el entrenador ingresa, abre a su alumno, guarda la evaluación del
    mes con «Crol: Intermedio» y recomienda pasar a `INTERMEDIO`; la secretaria la ve en «Cambios de nivel» y la aprueba;
    el alumno ingresa y ve «Nivel: Intermedio», «Crol: Intermedio» y la evaluación del mes; el entrenador no ve la ficha
    del alumno de otro entrenador. Sembrado por SQL (DT-19). _(prueba obligatoria, E2E)_ (HU-21, D-08)
31. **Documentación.** `docs/arquitectura.md` («Lo que construye la historia 013»: tablas, rutas, permisos reutilizados,
    orden de bloqueos, el inventario de escrituras del entrenador con sus tres entradas y la regla del cambio de nivel y
    las clases), la guía de Windows («Evaluar a un alumno y cambiar su nivel»), las líneas «Lo que todavía no trae» de la
    011 y la 012 en `docs/arquitectura.md` y `README.md`, y la nota de la 013 en `specs/backlog.md`. _(revisor)_

## Casos límite

- **Alumno con clases de dos entrenadores:** cada uno guarda su evaluación del mes; el progreso muestra las dos; el nivel
  de cada estilo sale de la más reciente (DR-3, DR-5).
- **El mes termina con el formulario abierto:** 409 `MES_CAMBIO`; la evaluación de ese mes queda como estaba (DR-4).
- **Día 1 del mes:** quien no renovó deja de ser alumno del entrenador (012): no puede evaluarlo ni recomendarlo; sus
  evaluaciones anteriores siguen en el panel del alumno.
- **Recomendación pendiente y el alumno deja de ser suyo:** sigue en la bandeja; recepción la resuelve.
- **Aprobación con la matrícula del mes siguiente ya pagada** en clases del nivel anterior: no cambia; recepción la mueve
  con «Cambiar horario» (010c permite M+1) o la deja.
- **Prioridad de renovación (D-06):** la reserva de su clase vieja sigue contando hasta que renueve o hasta el día 1
  (DT-26 de 010), pero no puede renovar en ella, porque la clase no es de su nuevo nivel (DR-7).
- **Plan que no aplica al nuevo nivel:** el cambio de horario del mes en curso lo deja (010c no mira `niveles_aplicables`);
  la renovación exige otro plan.
- **Sin clases del nuevo nivel con cupo:** el alumno termina el mes en sus clases; la aprobación no depende del cupo.
- **Evaluación de un estilo que el alumno no practica:** queda «Sin evaluar» (`null`).
- **Alumno `INACTIVO`:** no es alumno de ningún entrenador (012); su recomendación pendiente se rechaza; aprobarla
  responde `ALUMNO_INACTIVO`.

## Reglas de negocio aplicables

- HU-21: evaluación mensual (técnica por estilo, resistencia, respiración, tiempos y observaciones); recomendación de
  cambio de nivel que aprueba el administrador o la secretaria; historial para la evolución.
- RN-18 y sección 2.1: solo el entrenador edita el rendimiento, y solo de sus alumnos.
- D-07: la solicitud de cambio de nivel guarda alumno, entrenador, niveles, estado y quién la resolvió.
- D-08, D-12, D-13 y D-15: nivel por estilo con la escala Básico, Intermedio, Avanzado o «Sin evaluar»; independiente del
  general; el general decide las clases; el panel del apoderado muestra estilos y evolución.
- D-14: el panel del alumno es de solo lectura.
- Supuesto 3 de 11.1: un solo nivel general a la vez.
- D-23 y D-28: cada academia aparte.

## Reglas para las historias siguientes

Para documentar en `docs/arquitectura.md` (criterio 31):

- **Inventario de escrituras del entrenador:** hoy son tres (`POST /api/sesion/clave`, `PUT …/evaluacion` y
  `POST …/recomendacion-nivel`). La 014 suma las suyas en su spec, con el mismo cambio a la prueba protegida de 012.
- **El nivel general solo cambia por la aprobación** (criterio 17), con auditoría `NIVEL_CAMBIADO`. Una historia que
  agregue otro camino (por ejemplo, un cambio directo de recepción) lo decide con Bryan y audita igual.
- **Quien elija clases para un alumno** (renovación, cambio de horario, recuperación de la 018, otro horario de la 020)
  valida con `alumnos.nivel` leído en su transacción, como hoy.

## Contrato

- **Endpoints** (todos con `Cache-Control: no-store`):
  - `GET /api/mis-alumnos/{id}/evaluaciones` → 200 `progresoDelEntrenadorSchema` (criterio 12). Errores: 401, 403, 404.
  - `PUT /api/mis-alumnos/{id}/evaluacion` ← `guardarEvaluacionSchema`
    `{ mes: 'AAAA-MM', crol, espalda, pecho, mariposa, resistencia, respiracion: Nivel | null, tiempo25m, tiempo50m:
    number | null, observaciones: string | null }` → 200 `{ evaluacion }`. Errores: 400, 401, 403, 404, 409 `MES_CAMBIO`.
  - `POST /api/mis-alumnos/{id}/recomendacion-nivel` ← `{ nivelPropuesto, motivo }` → 201 o 200 `{ recomendacion }`.
    Errores: 400, 401, 403, 404, 409 `RECOMENDACION_PENDIENTE` y `NIVEL_IGUAL_AL_ACTUAL`.
  - `GET /api/cambios-de-nivel` → 200 `bandejaCambiosDeNivelSchema`. Errores: 401, 403.
  - `POST /api/cambios-de-nivel/{id}/aprobacion` ← sin cuerpo o `{}` → 200 `{ recomendacion, alumno: { id, nivel } }`.
    Errores: 400, 401, 403, 404, 409 `SOLICITUD_YA_RESUELTA`, `NIVEL_DESACTUALIZADO` y `ALUMNO_INACTIVO`.
  - `POST /api/cambios-de-nivel/{id}/rechazo` ← `{ motivo }` → 200 `{ recomendacion }`. Errores: 400, 401, 403, 404, 409
    `SOLICITUD_YA_RESUELTA`.
  - `GET /api/alumnos/{id}/progreso` → 200 `progresoDelPersonalSchema`. Errores: 401, 403, 404.
  - `GET /api/mi-panel/progreso` → 200 `miProgresoSchema`. Errores: 401, 403, 404.
- **Eventos:** ninguno. Sin correos.
- **Permisos:** `EDITAR_RENDIMIENTO` (`SUS_ALUMNOS`), `MODIFICAR_HORARIO_ALUMNO`, `VER_FICHA_ALUMNO` (`TODO`) y
  `VER_CARNET` (`PROPIO`). Sin cambios en `MATRIZ_PERMISOS` (DT-2).
- **Auditoría:** `NIVEL_CAMBIADO` y `CAMBIO_NIVEL_RECHAZADO` (criterios 17 y 18).

## Cambios al modelo de datos

- Migración `<marca>_evaluaciones_nivel`: tipo `estado_solicitud_cambio_nivel`; tablas `evaluaciones` y
  `solicitudes_cambio_nivel` con sus llaves, únicos, `CHECK`, trigger, índices, RLS y privilegios (criterios 1 y 2);
  modelos en `schema.prisma`. `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` suman los privilegios de las dos tablas.
- Sin cambios en tablas existentes: `alumnos.nivel` ya tiene `UPDATE` para la app (005). Sin datos que migrar.

## Fuera de alcance

- Fotos y videos (014, HU-22); certificados por «nivel aprobado» (HU-40, Fase 4).
- Cambiar el nivel sin una recomendación, o que el entrenador lo cambie sin aprobación (DR-6).
- Mover las clases del alumno al aprobar (DR-7): se usa el cambio de horario de la 010c.
- Corregir evaluaciones de meses cerrados, o que recepción las corrija (DR-4, matriz).
- Historial de las correcciones de una evaluación (DR-10).
- Estilos, escalas o campos configurables por academia (DR-1, DR-2).
- Avisos o correos de la evaluación o del cambio de nivel; gráficos; exportar el progreso (Fase 3).
- Un límite de peticiones propio (DT-14 de 006).

## Impacto en especificaciones anteriores

- **012 (criterio 9, prueba protegida, A1):** `PERMITIDAS_AL_ENTRENADOR` suma las dos escrituras (criterio 5).
- **012 (criterios 24 y 25, web, sin pruebas protegidas):** la ficha del entrenador deja de tener solo «el selector de mes
  y Volver»: suma «Progreso», «Evaluar {mes}» y «Recomendar cambio de nivel» (criterio 27). «/panel/mi-horario» no
  cambia. Las pruebas de componentes de 012 se ajustan.
- **011 (criterios 18 y 19, web, sin pruebas protegidas):** el panel suma «Mi progreso», sin acciones nuevas. El criterio
  15 de 011 (protegido) no cambia.
- **001, 005 y 009 (listas exactas de tablas, privilegios y sembradores, A2):** las pruebas que fijan las tablas de
  `public`, los privilegios de `aquagestion_app` y un sembrador por tabla con `academia_id` suman las dos tablas, con la
  nota en la cabecera y sin quitar nada: `backend/src/infraestructura/prisma/privilegios-app.test.ts`,
  `scripts/test/rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts` y
  `scripts/test/integracion/migraciones.test.mjs`. El test-writer comprueba antes si alguna otra prueba protegida fija la
  lista de `PREFIJOS_SIN_HEAD` o de tipos; si la fija, para y avisa al orquestador.
- **010c (DT-20 de 010):** sin cambios de código; el criterio 20 fija lo que pasa después de un cambio de nivel.
- **`docs/arquitectura.md` y `README.md`:** «Lo que todavía no trae» de la 011 y la 012 deja de nombrar a la 013.

## Riesgos aceptados

- **Reasignación de la clase a la vez que una escritura del entrenador:** si el administrador reasigna la clase (004)
  mientras el entrenador guarda, la evaluación o la recomendación puede quedar guardada por quien era el entrenador un
  instante antes. El cambio de horario sí se ordena con la escritura (criterio 10). Alternativa descartada en DT-6.
- **Las correcciones no dejan historial** (DR-10): la evaluación guarda solo su último contenido y `actualizado_en`.
- **El nivel nuevo y las clases viejas conviven** hasta que recepción las cambie o termine el mes (DR-7).
- **Sin límite de peticiones propio:** como el resto de la API con sesión (DT-14 de 006).

## Decisiones

- Las decisiones técnicas (DT-1 a DT-21) están en «Decisiones» de [`plan.md`](plan.md), cada una con su alternativa; el
  orquestador las aceptó el 29/11/2026, incluida DT-6 (la carrera con una reasignación queda como riesgo aceptado, sin
  bloquear clases en `leerAlumnoDelEntrenador`). Las decisiones del responsable (DR-1 a DR-10) y los cambios a pruebas
  protegidas (A1 y A2) están en «Resueltas».
- Resuelto por los documentos, sin pregunta: solo el entrenador edita el rendimiento y solo de sus alumnos (matriz,
  RN-18); el administrador o la secretaria aprueban el cambio de nivel (HU-21); la solicitud es una tabla aparte con los
  campos de D-07; la escala por estilo es la de D-12; el nivel por estilo no cambia el general ni las clases (D-15); el
  panel del apoderado muestra estilos y evolución en solo lectura (D-08, D-13, D-14).

## Preguntas abiertas

Ninguna. Las diez preguntas de negocio (P1 a P10) quedaron resueltas: ver «Resueltas».

## Resueltas

Decisiones del responsable. Bryan aprobó la propuesta de cada pregunta el 29/11/2026, junto con la entrega única.

- **DR-1 (pregunta P1). Estilos.** **Decidido por Bryan el 29/11/2026 (la propuesta):** los cuatro que nombran los
  documentos (crol, espalda, pecho y mariposa), iguales para todas las academias. Alternativa descartada: que cada
  academia configure sus estilos. _(Definición «Estilos»; criterios 1, 13 y 26.)_
- **DR-2 (pregunta P2). Resistencia, respiración, tiempos y observaciones.** Los documentos solo fijan la escala de los
  estilos (D-12). **Decidido por Bryan el 29/11/2026 (la propuesta):** resistencia y respiración con la misma escala
  (Básico, Intermedio, Avanzado o «Sin evaluar»); tiempos de 25 m y de 50 m opcionales, en segundos con centésimas, sin
  decir el estilo (como el modelo 9.1); observaciones opcionales de hasta 1 000 caracteres; la evaluación necesita al
  menos un dato. Alternativa descartada: puntaje del 1 al 5 para resistencia y respiración, o un tiempo por estilo.
  _(Definiciones «Escala» y «Evaluación»; criterios 1, 7, 9 y 26.)_
- **DR-3 (pregunta P3). Una evaluación por entrenador.** Un alumno puede tener clases con dos entrenadores (una clase por
  día). **Decidido por Bryan el 29/11/2026 (la propuesta):** cada entrenador hace su propia evaluación del mes; cada uno
  ve todo el historial de su alumno, también lo que evaluó el otro, pero solo edita la suya. Alternativa descartada: una
  sola evaluación por alumno y mes, que cualquiera de sus entrenadores completa o corrige. _(Definición «Evaluación»;
  criterios 1, 8 y 12.)_
- **DR-4 (pregunta P4). Hasta cuándo se corrige.** **Decidido por Bryan el 29/11/2026 (la propuesta):** la evaluación del
  mes en curso se registra y se corrige hasta el último día del mes (hora de Lima); después queda cerrada y nadie la
  cambia (recepción tampoco, por la matriz). Alternativa descartada: dejar corregir la del mes anterior durante los
  primeros días del mes siguiente (por ejemplo, 5). _(Definición «Evaluación propia del mes»; criterios 8 y 11.)_
- **DR-5 (pregunta P5). Nivel actual de cada estilo.** **Decidido por Bryan el 29/11/2026 (la propuesta):** el último
  nivel que se le puso en ese estilo; si una evaluación deja un estilo «Sin evaluar», se conserva el anterior.
  Alternativa descartada: lo que diga la última evaluación, aunque sea «Sin evaluar». _(Definición «Nivel actual de un
  estilo»; criterio 13.)_
- **DR-6 (pregunta P6). Quién decide el cambio de nivel.** **Decidido por Bryan el 29/11/2026 (la propuesta):** el
  entrenador recomienda subir o bajar a otro nivel, con un motivo; el administrador o la secretaria la aprueban o la
  rechazan con un motivo; solo una recomendación pendiente por alumno; el entrenador no la retira (si se equivocó, avisa
  a recepción, que la rechaza), y recepción no cambia el nivel sin una recomendación. Alternativa descartada: que
  recepción también pueda cambiar el nivel directamente, con motivo y auditoría. _(Definición «Recomendación»; criterios
  2, 14, 15, 17 y 18.)_
- **DR-7 (pregunta P7). Qué pasa con su clase.** Las clases son por nivel y el cambio de horario (010c) exige que todas
  las clases sean del nivel del alumno. **Decidido por Bryan el 29/11/2026 (la propuesta):** aprobar solo cambia el
  nivel; sus clases pagadas de este mes (y del siguiente, si ya renovó) siguen igual; si hace falta, recepción las cambia
  con «Cambiar horario», que ya solo ofrece clases del nivel nuevo y tiene que pasarlas todas; al renovar, elige clases
  (y un plan) del nivel nuevo, sin prioridad en su clase vieja. Alternativas descartadas: (a) aprobar obliga a elegir las
  clases nuevas en el mismo paso (si no hay cupo, no se puede aprobar); (b) el nivel nuevo vale desde el mes siguiente.
  _(Criterios 17, 20 y 29; DT-20.)_
- **DR-8 (pregunta P8). Qué ve el apoderado.** **Decidido por Bryan el 29/11/2026 (la propuesta):** el nivel general, el
  de cada estilo y la evolución mes a mes con cada evaluación completa (niveles, tiempos, observaciones y el nombre del
  entrenador), incluida la del mes en curso aunque todavía pueda corregirse; no ve las recomendaciones en trámite, solo el
  nivel cuando cambia. Alternativas descartadas: solo los niveles, sin tiempos ni observaciones; solo los meses cerrados;
  sin el nombre del entrenador. _(Criterios 21, 22 y 28.)_
- **DR-9 (pregunta P9). Qué ve recepción.** **Decidido por Bryan el 29/11/2026 (la propuesta):** el administrador y la
  secretaria ven el progreso del alumno en su ficha, en solo lectura, además de la bandeja de recomendaciones.
  Alternativa descartada: solo la bandeja, con la recomendación y su motivo. _(Criterios 24 y 29.)_
- **DR-10 (pregunta P10). Auditoría.** RN-22 y RNF-06 no nombran el nivel. **Decidido por Bryan el 29/11/2026 (la
  propuesta):** aprobar y rechazar quedan en auditoría (quién, cuándo, nivel antes y después), porque el nivel decide en
  qué clases puede estar; las evaluaciones y las recomendaciones no, porque su fila ya guarda quién y cuándo.
  Alternativa descartada: auditar también cada evaluación guardada (con el contenido anterior), o no auditar nada.
  _(Criterios 7, 14, 17 y 18; «Riesgos aceptados».)_

**Cambios a pruebas protegidas.** A1 y A2, aprobados por Bryan el 29/11/2026.

- **A1 (criterio 5). Aprobado por Bryan el 29/11/2026.** La prueba protegida del inventario de escrituras del entrenador
  (criterio 9 de 012) pasa de `['POST /api/sesion/clave']` a las tres escrituras del criterio 5, con la nota en la
  cabecera. Es inevitable: HU-21 y la matriz le dan al entrenador una escritura, y esa prueba existe para fallar cuando
  aparece una; la 012 ya lo anticipaba («Reglas para las historias siguientes»). Alternativa descartada: ninguna cumple
  HU-21; dejar la prueba como está obligaría a que la evaluación la registre recepción, en contra de la matriz.
- **A2 (criterios 1 y 2). Aprobado por Bryan el 29/11/2026.** Las cuatro pruebas de listas exactas de «Impacto en
  especificaciones anteriores» suman las dos tablas nuevas, sin quitar nada, como hizo la 009 con `asistencias` e
  `inasistencias`.
