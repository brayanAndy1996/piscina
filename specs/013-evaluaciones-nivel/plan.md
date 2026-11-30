# 013 · Plan técnico

Una sola entrega, de ruta crítica en parte, sobre la 012 en `main`. Una migración con dos tablas, un módulo nuevo
(`evaluaciones`), ocho rutas (cuatro escrituras y cuatro lecturas), las pantallas del entrenador, del alumno y de
recepción, y dos cambios a pruebas protegidas (A1 y A2 de `spec.md`).

**Estado:** implementado el 30/11/2026; ronda adversarial 1 sin fallas críticas ni altas (tres bajas en deuda);
**pendiente de unir a `main`**. Bryan aprobó la propuesta de P1 a P10 (DR-1 a DR-10 de `spec.md`), los cambios a pruebas
protegidas A1 y A2 y la entrega única; el orquestador aceptó DT-1 a DT-21 tal como están aquí, incluida DT-6 (la carrera
con una reasignación queda como riesgo aceptado, sin bloquear clases en `leerAlumnoDelEntrenador`), y DT-22 a DT-29 las
tomó el orquestador durante la implementación.

## Módulos afectados

- `backend/prisma/schema.prisma` y `backend/prisma/migrations/<marca>_evaluaciones_nivel/migration.sql` (criterios 1 y 2).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: los privilegios de las dos tablas.
- `backend/src/modulos/evaluaciones/` (nuevo; DT-1):
  - `lectura.ts` (sin Nest): `leerEvaluacionesDelAlumno(tx, alumnoId)`, `leerRecomendaciones(tx, alumnoId)`,
    `leerPendientes(tx, limite)`;
  - `evaluacion.service.ts` (`PUT`, criterios 7 a 11), `recomendacion.service.ts` (`POST` del entrenador, 14 y 15),
    `cambio-de-nivel.service.ts` (bandeja, aprobación y rechazo, 16 a 19), `progreso.service.ts` (las tres lecturas
    del progreso, 12, 21 y 24);
  - controladores: `evaluaciones-del-entrenador.controller.ts` (`@Controller('mis-alumnos')`: `GET :id/evaluaciones`,
    `PUT :id/evaluacion`, `POST :id/recomendacion-nivel`), `cambios-de-nivel.controller.ts`
    (`@Controller('cambios-de-nivel')`), `progreso-del-alumno.controller.ts` (`@Controller('alumnos')`,
    `GET :id/progreso`) y `mi-progreso.controller.ts` (`@Controller('mi-panel')`, `GET progreso`);
  - `errores.ts` (`RECOMENDACION_PENDIENTE`, `NIVEL_IGUAL_AL_ACTUAL`, `SOLICITUD_YA_RESUELTA`, `NIVEL_DESACTUALIZADO`;
    `MES_CAMBIO` y `ALUMNO_INACTIVO` con los mismos códigos de 010d y 009);
  - `evaluaciones.module.ts`, registrado en `app.module.ts`.
- `backend/src/modulos/autenticacion/alcance.ts` (nuevo): `exigirCeldaDelPermiso(sesion, permiso, alcance)` (DT-13).
- `backend/src/modulos/alumnos/`: se reutilizan `leerAlumnoDelEntrenador` (012), `leerAlumnoDeLaSesion` (011) y
  `alumnoNoEncontrado` (008), sin cambios.
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/cambios-de-nivel'` en `PREFIJOS_SIN_HEAD`.
- `packages/contratos/src/evaluaciones.ts` (nuevo) y su exportación en `index.ts` (criterios 13 y 26).
- `frontend/src/modulos/evaluaciones/` (nuevo): `SeccionProgreso.tsx` (compartida por las tres vistas, DT-18),
  `PaginaEvaluacion.tsx`, `DialogoRecomendarNivel.tsx`, `PaginaCambiosDeNivel.tsx`, `MiProgreso.tsx`, `api.ts`,
  `hooks.ts` y sus pruebas.
- `frontend/src/modulos/panel-entrenador/PaginaFichaDelEntrenador.tsx`, `frontend/src/modulos/panel-alumno/PanelDelAlumno.tsx`,
  `frontend/src/modulos/alumnos/PaginaCarnetAlumno.tsx`, `frontend/src/modulos/panel/PaginaPanel.tsx` y
  `frontend/src/rutas/Rutas.tsx` (`/panel/mis-alumnos/:id/evaluacion` y `/panel/cambios-de-nivel`).
- `e2e/pruebas/evaluaciones.spec.ts` y `e2e/utilidades/sembrar-evaluaciones.ts` (criterio 30; DT-19).
- Pruebas protegidas que cambian (A1 y A2): `backend/test/integracion/panel-entrenador/inventario-de-escrituras.test.ts`,
  `backend/src/infraestructura/prisma/privilegios-app.test.ts`, `scripts/test/rol-app-ronda3.test.mjs`,
  `backend/test/utilidades/sembradores.ts` y `scripts/test/integracion/migraciones.test.mjs`.
- `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md` y `specs/backlog.md` (criterio 31, documentador).

## Diseño

### Tablas (criterios 1 y 2)

```sql
CREATE TYPE estado_solicitud_cambio_nivel AS ENUM ('PENDIENTE', 'APROBADA', 'RECHAZADA');

CREATE TABLE evaluaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL, alumno_id uuid NOT NULL,
  entrenador_id uuid NOT NULL, anio smallint NOT NULL, mes smallint NOT NULL,
  nivel_crol nivel_natacion, nivel_espalda nivel_natacion, nivel_pecho nivel_natacion, nivel_mariposa nivel_natacion,
  resistencia nivel_natacion, respiracion nivel_natacion, tiempo_25m_cs integer, tiempo_50m_cs integer,
  observaciones text, creado_en timestamptz(3) NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT evaluaciones_alumno_mes_entrenador_key UNIQUE (academia_id, alumno_id, anio, mes, entrenador_id),
  CONSTRAINT evaluaciones_no_vacia CHECK (num_nonnulls(nivel_crol, nivel_espalda, nivel_pecho, nivel_mariposa,
    resistencia, respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones) > 0)
  -- más: mes, anio, tiempos, observaciones (criterio 1)
);

CREATE TABLE solicitudes_cambio_nivel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL, alumno_id uuid NOT NULL,
  entrenador_id uuid NOT NULL, nivel_actual nivel_natacion NOT NULL, nivel_propuesto nivel_natacion NOT NULL,
  motivo text NOT NULL, estado estado_solicitud_cambio_nivel NOT NULL DEFAULT 'PENDIENTE',
  resuelta_por uuid, resuelta_en timestamptz(3), motivo_rechazo text,
  creado_en timestamptz(3) NOT NULL, actualizado_en timestamptz(3) NOT NULL
  -- CHECK de niveles distintos y de la coherencia de la resolución (criterio 2)
);
CREATE UNIQUE INDEX solicitudes_cambio_nivel_una_pendiente_key
  ON solicitudes_cambio_nivel (academia_id, alumno_id) WHERE estado = 'PENDIENTE';
```

Las llaves foráneas son compuestas con `academia_id` (criterio 12 de 001), como en `inasistencias`. Índices de lectura:
`evaluaciones (academia_id, alumno_id, anio, mes)` (lo cubre el único) y `solicitudes_cambio_nivel (academia_id,
alumno_id, creado_en)`; la bandeja usa el único parcial más un índice parcial `(academia_id, creado_en, id) WHERE estado =
'PENDIENTE'`. Políticas `…_leer`, `…_insertar` y `…_actualizar` con `academia_id = public.app_academia_actual()`, sin
`DELETE`. El trigger de la resolución sigue al de `inasistencias_se_cubre_una_vez` (009b): compara cada columna con
`IS DISTINCT FROM`, exige `OLD.estado = 'PENDIENTE'` y `NEW.estado <> 'PENDIENTE'`, y responde 23514 con el nombre de la
restricción.

### Escrituras del entrenador (criterios 7 a 11 y 14)

`PUT /api/mis-alumnos/:id/evaluacion` (`EvaluacionService.guardar`), en un `conAcademia` (`READ COMMITTED`):

1. `exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'SUS_ALUMNOS')` y el cuerpo con `guardarEvaluacionSchema` (400),
   en el controlador.
2. `bloquearActorVigente` (sin `exclusivo`).
3. Si `{id}` es UUID: `SELECT 1 FROM alumnos WHERE academia_id = … AND id = … FOR SHARE` (DT-6). Si no lo es, 404 sin
   consultar.
4. «Ahora» (`RELOJ`) y M con `anioYMesEnLima`.
5. `leerAlumnoDelEntrenador(tx, entrenadorId, alumnoId, M)`: 404 si no es suyo.
6. `mes` del cuerpo distinto de M: 409 `MES_CAMBIO` con `detalles.mes`.
7. `INSERT … ON CONFLICT ON CONSTRAINT evaluaciones_alumno_mes_entrenador_key DO UPDATE SET … , actualizado_en = ahora
   WHERE (evaluaciones.nivel_crol, …) IS DISTINCT FROM (EXCLUDED.nivel_crol, …) RETURNING …`; si no vuelve fila (mismo
   contenido), se relee la fila y se responde 200 igual (DT-5).

`POST /api/mis-alumnos/:id/recomendacion-nivel` (`RecomendacionService.recomendar`): los mismos pasos 1 a 5, con la fila
del alumno en `FOR UPDATE` y su `nivel` leído en esa misma sentencia; después, la pendiente del alumno (si hay), las
reglas del criterio 14 y el `INSERT`. Un 23505 de `solicitudes_cambio_nivel_una_pendiente_key` (no debería pasar con el
`FOR UPDATE`) se traduce, después del `ROLLBACK`, a 409 `RECOMENDACION_PENDIENTE` con `restriccionDeUnicidadViolada`.

### Resolución (criterios 16 a 19)

`CambioDeNivelService.aprobar` y `.rechazar`, en un `conAcademia`:

1. `bloquearActorVigente`.
2. La recomendación por id, sin bloqueo (404 si no es UUID, no existe o es de otra academia), para conocer su alumno.
3. El alumno con `FOR UPDATE`; después, la recomendación con `FOR UPDATE` (orden `usuarios` → `alumnos` →
   `solicitudes_cambio_nivel`, el mismo de la recomendación; DT-6).
4. «Ahora».
5. `estado <> 'PENDIENTE'`: 409 `SOLICITUD_YA_RESUELTA`. Al aprobar, además: alumno `INACTIVO` → 409 `ALUMNO_INACTIVO`;
   `alumnos.nivel <> nivel_actual` → 409 `NIVEL_DESACTUALIZADO`.
6. Aprobar: `UPDATE alumnos SET nivel, actualizado_en`, `UPDATE solicitudes_cambio_nivel SET estado = 'APROBADA',
   resuelta_por, resuelta_en, actualizado_en` y `insertarEnAuditoriaDeAcademia` con `NIVEL_CAMBIADO`. Rechazar: el
   `UPDATE` con `RECHAZADA` y `motivo_rechazo`, y `CAMBIO_NIVEL_RECHAZADO`.

No toca matrículas ni clases (DT-20). La bandeja es una lectura `REPEATABLE READ` de las pendientes, con `LIMIT 201` para
calcular `hayMas` (DT-21).

### Lecturas del progreso (criterios 12, 21 y 24)

Las tres en un `conAcademia(…, { aislamiento: 'RepeatableRead' })` (como DT-7 de 012), sin bloqueos ni escrituras:

- **Entrenador:** «ahora» y M antes de abrir la transacción; `leerAlumnoDelEntrenador`; `leerEvaluacionesDelAlumno`
  (con nombres y apellidos del entrenador por `JOIN usuarios`); la recomendación más reciente.
- **Alumno:** `leerAlumnoDeLaSesion` (011); `leerEvaluacionesDelAlumno`; recorte a `miProgresoSchema` sin ids.
- **Recepción:** el alumno por id (`estado <> 'CLIENTE'`, 404 si no, como la ficha de la 012); evaluaciones y
  recomendaciones con quién recomendó y quién resolvió.

`nivelesPorEstilo` (contratos, pura) calcula `estilos` en las tres. Cada respuesta pasa por su esquema estricto con
`parse`: una clave de más falla en lugar de filtrarse.

### Permisos (criterio 3)

`exigirCeldaDelPermiso(sesion, permiso, alcance)` lee la celda del rol en `MATRIZ_PERMISOS` y responde 403 `sinPermiso()`
si no es el alcance pedido. Es la primera línea de cada manejador, antes de leer el `{id}` o el cuerpo. El guard sigue
decidiendo si el rol pasa (`@Permiso`).

### Web (criterios 27 a 29)

`SeccionProgreso` recibe estilos, evaluaciones y, opcionalmente, recomendaciones, y la usan la ficha del entrenador, el
panel del alumno y la ficha de recepción. `PaginaEvaluacion` usa React Hook Form con `guardarEvaluacionSchema`; los
tiempos se escriben como texto y se convierten a centésimas con una función de contratos (sin `parseFloat` sobre el
texto: se separan minutos, segundos y centésimas). La fecha límite sale de `mesEnCurso` (último día de ese mes, calculado
con el texto `AAAA-MM`, no con el reloj del navegador). Las claves de TanStack Query llevan la academia y el usuario de la
sesión (regla de 003). Al guardar, aprobar o rechazar, se invalidan las claves del progreso y de la bandeja.

## Decisiones

Cada DT la acepta el orquestador (decisiones técnicas menores, D-31).

| # | Decisión | Alternativa descartada | Motivo |
| --- | --- | --- | --- |
| DT-1 | Módulo nuevo `evaluaciones`, con sus propios controladores en los prefijos `mis-alumnos`, `alumnos`, `mi-panel` y `cambios-de-nivel`. Importa de `alumnos`, `autenticacion`, `auditoria` y `comun`; solo lo importa `app.module.ts`. | Repartir las rutas entre `panel-entrenador`, `panel-alumno` y `alumnos`. | Una sola superficie para atacar y revisar; `panel-entrenador` sigue sin escribir y nadie lo importa (DT-13 de 012). |
| DT-2 | Permisos reutilizados: `EDITAR_RENDIMIENTO` (`SUS_ALUMNOS`) para las tres rutas del entrenador, también la lectura; `MODIFICAR_HORARIO_ALUMNO` para la bandeja y la resolución; `VER_FICHA_ALUMNO` (`TODO`) para el progreso de recepción; `VER_CARNET` (`PROPIO`) para el del alumno. | Un permiso nuevo `RESOLVER_CAMBIO_NIVEL` para administrador y secretaria. | La celda de `MODIFICAR_HORARIO_ALUMNO` es exactamente la de HU-21 (administrador y secretaria), y aprobar un nivel va de la mano del cambio de horario (DR-7). Un permiso nuevo cambia la prueba protegida de la matriz (criterio 26 de 002) y pediría otra aprobación. RN-18 dice «ve y edita»: la lectura va con la misma celda. |
| DT-3 | Las rutas del entrenador no llevan el id de la evaluación: la fila es siempre (alumno de la dirección, M, entrenador de la sesión). | `PUT /api/evaluaciones/{id}`. | Sin un id que cambiar, no hay forma de apuntar a la evaluación de otro entrenador o de otro mes. |
| DT-4 | `mes` va en el cuerpo y tiene que ser M; si no, 409 `MES_CAMBIO` (el código de 010d). | Tomar siempre M sin que la web lo mande. | Un formulario abierto el 30/11 y enviado el 1/12 guardaría en diciembre lo que se escribió para noviembre. |
| DT-5 | `INSERT … ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM …`: el mismo contenido no escribe. | `SELECT` y después `INSERT` o `UPDATE`. | Una sola sentencia sin carrera entre dos `PUT`; el doble clic no toca `actualizado_en`. |
| DT-6 | Orden de bloqueos: `usuarios` (actor) → `alumnos` (`FOR SHARE` en la evaluación; `FOR UPDATE` en la recomendación y en la resolución) → `solicitudes_cambio_nivel` → escrituras. «Ahora» después de los bloqueos. El cambio de horario (010c) y el cierre de mes también empiezan por el alumno, así que no hay ciclos. La reasignación de una clase (004) no se ordena con la escritura: es un riesgo aceptado. | Bloquear también las clases del entrenador con `FOR SHARE` dentro de `leerAlumnoDelEntrenador`. | Con el alumno bloqueado, el cambio de horario y la escritura se ordenan (criterio 10). Bloquear clases cambiaría la función de la 012, que hoy no bloquea (criterio 8 de 012), por una carrera de milisegundos con quien era el entrenador un instante antes. |
| DT-7 | Los niveles por estilo se calculan al leer (`nivelesPorEstilo`), no se guardan. | Columnas `nivel_crol`… en `alumnos`. | Una sola fuente (las evaluaciones); nada que mantener sincronizado ni otro `UPDATE` para la app. |
| DT-8 | La recomendación vive en `solicitudes_cambio_nivel` (D-07); `evaluaciones` no tiene `nivel_recomendado` (9.1). | La columna de 9.1 en la evaluación. | D-07 manda sobre 9.1; una recomendación tiene estado y resolución, y una evaluación no. |
| DT-9 | Trigger que deja resolver una sola vez (como `inasistencias`), también para el dueño. | Solo la comprobación de la API. | Aprobar dos veces o aprobar una rechazada es un ataque de la lista de CLAUDE.md; la base lo impide aunque la API fallara. |
| DT-10 | Único parcial: una `PENDIENTE` por alumno. | Una por alumno y entrenador. | Recepción resuelve una sola propuesta a la vez; dos propuestas distintas a la vez no tienen respuesta clara (DR-6). |
| DT-11 | Tiempos en centésimas enteras (`integer`) en la base, la API y los esquemas. | `numeric(6,2)` en segundos, o texto. | Sin coma flotante ni formatos; la web convierte para mostrar y escribir. |
| DT-12 | El progreso del alumno y el del entrenador van en rutas aparte (`/api/mi-panel/progreso`, `/api/mis-alumnos/{id}/evaluaciones`). | Sumar el progreso a `miPanelSchema` o a `fichaDelEntrenadorSchema`. | Esos esquemas estrictos tienen pruebas protegidas de claves exactas (criterio 6 de 011 y 14 de 012); con rutas aparte no cambian. |
| DT-13 | `exigirCeldaDelPermiso(sesion, permiso, alcance)` en `autenticacion/alcance.ts`, usada por las rutas nuevas. Las cinco funciones de alcance anteriores no se tocan. | Copiar una sexta función de alcance. | Es la propuesta de la deuda de la 012; la unificación de las anteriores queda para una historia de limpieza, sin tocar sus pruebas. |
| DT-14 | Lecturas en `REPEATABLE READ` y sin bloqueos; `no-store` en todas las respuestas; `/cambios-de-nivel` en `PREFIJOS_SIN_HEAD`. | `READ COMMITTED`. | Como DT-7 y DT-14 de 012: una sola instantánea para «suyo» y para lo que se muestra. |
| DT-15 | Resolver una ya resuelta responde 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`. | 200 con `repetido: true`, como el ingreso de caja. | No hay dinero ni clave de idempotencia; un 409 con el estado basta para que la web diga «otra persona ya la resolvió». |
| DT-16 | La regla «solo el mes en curso» vive en la API (con `RELOJ`), no en un trigger. | Un trigger con `now() AT TIME ZONE 'America/Lima'`. | Las pruebas fijan la hora con `RELOJ`; un trigger con `now()` de la base no seguiría esa hora. Los privilegios ya impiden cambiar `anio`, `mes`, `alumno_id` y `entrenador_id`. |
| DT-17 | Marca de las pruebas protegidas: `// spec: 013-evaluaciones-nivel (pruebas protegidas)`; commits «Pruebas protegidas (013): …». | — | Tres dígitos sin letra: el verificador la reconoce (deuda (a) de la 010d). |
| DT-18 | La evaluación se escribe en una página propia (`/panel/mis-alumnos/{id}/evaluacion`); la ficha del entrenador solo suma la sección «Progreso» y dos acciones. `SeccionProgreso` se comparte entre las tres vistas. | El formulario dentro de la ficha. | La ficha de la 012 queda casi igual (datos médicos arriba); el formulario se prueba aparte. |
| DT-19 | La E2E siembra por SQL (como DT-19 de 012): un entrenador, una clase, un alumno con matrícula `VIGENTE` del mes de Lima, una secretaria. | Crear todo por la interfaz. | No depende de la hora ni de la caja. |
| DT-20 | Aprobar no toca matrículas ni clases y no llama a `bloquearClasesParaCupo`. | Mover las clases en el mismo paso. | Lo decidió Bryan en DR-7; el aforo no cambia, así que la resolución no entra en la regla «Cupo de una clase». |
| DT-21 | La bandeja trae como mucho 200 pendientes, de la más antigua a la más nueva, con `hayMas`. | Paginación. | Una academia no tiene cientos de recomendaciones pendientes; es el mismo criterio que el listado de mensualidades (DT-37 de 010). |
| DT-22 | El cuerpo de las cuatro escrituras se valida a mano (`ValidarCon`) después de `exigirCeldaDelPermiso`, dentro del manejador. | Un pipe de validación en `@Body()`. | El criterio 3 fija el orden alcance → cuerpo → recurso. Un pipe de Nest corre antes del manejador, así que un cuerpo inválido respondería 400 antes que el 403 del alcance. |
| DT-23 | `detalles.nivelPropuesto` del 409 `RECOMENDACION_PENDIENTE` es el nivel de la pendiente que existe, también cuando la carrera se resuelve con un 23505 (se lee después del `ROLLBACK`). | El `nivelPropuesto` que pidió el entrenador. | Ese nivel no se guardó: el mensaje tiene que decir qué propuesta espera a recepción. |
| DT-24 | Con una `PENDIENTE` del alumno, se responde antes que `NIVEL_IGUAL_AL_ACTUAL`: 200 con la pendiente si es del mismo entrenador y del mismo nivel, y 409 `RECOMENDACION_PENDIENTE` en cualquier otro caso. | Comprobar primero que el nivel pedido no sea el actual. | Es el orden que lista el criterio 14. Un reintento de la misma recomendación recibe 200 con la que ya existe, aunque el nivel del alumno ya coincida con la propuesta. |
| DT-25 | No se unificaron las cinco funciones de alcance anteriores (008, 009b, 011 y 012); solo se agregó `exigirCeldaDelPermiso`. | Unificarlas ahora en `exigirCeldaDelPermiso`. | Tocarlas cambia pruebas de otras historias. La unificación queda para una historia de limpieza, sin tocar sus pruebas (DT-13). |
| DT-26 | La migración no pone valor por defecto a `creado_en` ni a `actualizado_en`: los pone la API con `RELOJ`. Lleva el índice `evaluaciones_academia_id_entrenador_id_idx`, los `CHECK` de texto visible con `[^[:space:]]` y `UNIQUE (academia_id, id)` en las dos tablas. | Valor por defecto `now()` en las marcas de tiempo. | Las pruebas fijan la hora con `RELOJ` (DT-16). `UNIQUE (academia_id, id)` es lo que exige el criterio 12 de la 001 para las llaves compuestas con la academia; el índice cubre la llave del entrenador. |
| DT-27 | Forma de las respuestas: `recomendacionSchema` lleva `id` (la del `POST` y las de recepción); la recomendación del progreso del entrenador lleva `esMia` y no `id`; `evaluacionSchema` lleva `actualizadaEn`. | Una misma forma de recomendación en todas las respuestas, con `id` también en el progreso del entrenador. | El entrenador no tiene ninguna acción sobre una recomendación (DR-6, DT-3): sin `id` no tiene una referencia que usar, y `esMia` le dice si es suya. `actualizadaEn` desempata `nivelesPorEstilo` y ordena la lista (criterios 12 y 13). |
| DT-28 | El `PUT` ejecuta `INSERT … ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM …` sin `RETURNING` y, después, lee la fila con `leerEvaluacionDelEntrenador`. | `DO UPDATE` sin `WHERE`, con `RETURNING`. | Con el `WHERE`, el mismo contenido no escribe (DT-5); sin él, cada guardado tocaría `actualizado_en`. Como `RETURNING` no trae fila cuando no hay cambio, la respuesta sale de una lectura en los dos casos. |
| DT-29 | El criterio 20 se prueba con `AVANZADO` → `INTERMEDIO`, con la misma regla que `BASICO` → `INTERMEDIO`. El escenario de la 012 solo tiene clases de `AVANZADO`, y las de `INTERMEDIO` salen de otros escenarios (el lunes de las 18:00 de pagos) y de E3 (miércoles y viernes a las 18:00). El texto del criterio dice «de `BASICO`»: la prueba se aparta de ese dato con esta decisión. | `BASICO` → `INTERMEDIO`, con clases de `BASICO` nuevas (b1 y b2), como dice el texto. | Los bloques horarios que ya ocupan otros escenarios no se tocan ni se duplican. |

## Migraciones

- `<marca>_evaluaciones_nivel` (una sola): comprobación del rol `aquagestion_app`; tipo `estado_solicitud_cambio_nivel`;
  tablas, llaves compuestas, únicos, índices, `CHECK`, la función y el trigger de la resolución (`REVOKE ALL … FROM
  PUBLIC`, `SECURITY INVOKER`, `search_path` fijo), RLS activada y forzada con sus políticas, y los `GRANT` mínimos.
  Reversible a mano: quitar las dos tablas, la función y el tipo.
- `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` suman, con un comentario «Historia 013»:
  - `evaluaciones`: `SELECT`, `INSERT` y `UPDATE` de `nivel_crol`, `nivel_espalda`, `nivel_pecho`, `nivel_mariposa`,
    `resistencia`, `respiracion`, `tiempo_25m_cs`, `tiempo_50m_cs`, `observaciones` y `actualizado_en`;
  - `solicitudes_cambio_nivel`: `SELECT`, `INSERT` y `UPDATE` de `estado`, `resuelta_por`, `resuelta_en`,
    `motivo_rechazo` y `actualizado_en`.
- `FUNCIONES_APP` no cambia: la función del trigger no tiene `EXECUTE` para `PUBLIC`.
- `alumnos` no cambia: `UPDATE (nivel)` ya existe (005).

## Riesgos

- **Cambios a pruebas protegidas (A1 y A2):** el test-writer los hace en un commit propio «Pruebas protegidas (013): …»,
  con la nota en la cabecera de cada archivo y sin quitar nada. El orquestador revisa con `git diff` que la
  implementación no los toque después.
- **El filtro por entrenador está solo en la API** (DT-5 de 012): toda ruta nueva del entrenador pasa por
  `leerAlumnoDelEntrenador`; lo cubren los criterios 4, 8 y 10.
- **Reasignación concurrente** (DT-6): aceptada en «Riesgos aceptados» de `spec.md`.
- **Inventario frágil:** si la metadata de Nest cambia, la prueba del criterio 9 de 012 sigue exigiendo su mínimo de
  escrituras; las tres permitidas tienen que aparecer.
- **Rutas con el mismo prefijo en dos módulos** (`mis-alumnos`, `alumnos`, `mi-panel`): Nest las admite; el inventario
  compara con las rutas de Express y detecta un manejador que no se registró.
