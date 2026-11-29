# 012 · Plan técnico

Una sola entrega, de ruta crítica en parte, sobre la 011 en `main`. Sin migración. Tres rutas de solo lectura del
entrenador, una ficha de recepción (DR-6), las pantallas del entrenador y la sección «Ficha» de recepción.

**Estado:** implementado el 29/11/2026; ronda adversarial 1 sin fallas críticas, altas ni medias; **pendiente de unir a
`main`**. Bryan aceptó la propuesta de P1 a P9 (DR-1 a DR-9 de `spec.md`), el orquestador aceptó DT-1 a DT-20 tal como
están aquí, y DT-21 a DT-24 los tomó el orquestador durante la implementación.

## Módulos afectados

- `backend/src/modulos/alumnos/` (las lecturas compartidas, sin Nest, para no formar ciclos; DT-3, DT-13):
  - `alumnos-del-entrenador.ts` (nuevo): `leerClasesDelEntrenador(tx, entrenadorId)`,
    `leerAlumnosDelEntrenador(tx, entrenadorId, mes)` y `leerAlumnoDelEntrenador(tx, entrenadorId, alumnoId, mes)`, las tres
    sobre la misma sentencia SQL de «Alumno del entrenador», con `alumnoId` opcional (criterios 1 y 2; DT-21);
  - `ficha.ts` (nuevo): `leerFichaMedica(tx, alumnoId)` y `leerApoderado(tx, alumnoId)`, filas crudas que cada servicio
    recorta a su esquema;
  - `ficha.controller.ts` y `ficha.service.ts` (nuevos, DR-6): `GET /api/alumnos/:id/ficha` con alcance `TODO`;
  - `index.ts`: exporta lo anterior.
- `backend/src/modulos/asistencia/consulta.service.ts`: `delMesDelEntrenador(academiaId, entrenadorId, alumnoId, mes)`
  y un filtro opcional de clases en `leerDelMes` (DT-9).
- `backend/src/modulos/panel-entrenador/` (nuevo; DT-13):
  - `mi-horario.controller.ts` (`@Controller('mi-horario')`) y `mis-alumnos.controller.ts`
    (`@Controller('mis-alumnos')`, `@Get(':id')` y `@Get(':id/asistencias')`), con `@Header('Cache-Control', 'no-store')`;
  - `alcance.ts`: `exigirAlcanceDelEntrenador(sesion, permiso)`, de la forma de `exigirAlcancePropio` (011);
  - `mi-horario.service.ts` y `ficha-del-entrenador.service.ts`;
  - `panel-entrenador.module.ts`, registrado en `app.module.ts`.
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/mi-horario'` y `'/mis-alumnos'` en `PREFIJOS_SIN_HEAD`.
- `packages/contratos/src/panel-entrenador.ts` (nuevo) y su exportación en `index.ts` (criterio 22), con
  `tieneAvisoMedico` (criterio 13).
- `frontend/src/modulos/panel-entrenador/` (nuevo): `PaginaMiHorario.tsx`, `ClasesDelDia.tsx`, `SemanaDelEntrenador.tsx`,
  `ListaDeLaClase.tsx`, `PaginaFichaDelEntrenador.tsx`, `api.ts`, `hooks.ts` y sus pruebas.
- `frontend/src/modulos/alumnos/`: `DatosMedicos.tsx` (compartido por las dos fichas, DT-17) y `SeccionFicha.tsx`, que
  monta `PaginaCarnetAlumno.tsx` (DR-6).
- `frontend/src/modulos/panel/PaginaPanel.tsx` (opción «Mi horario») y `frontend/src/rutas/Rutas.tsx`
  (`/panel/mi-horario` y `/panel/mis-alumnos/:id`).
- `e2e/pruebas/panel-entrenador.spec.ts` y un sembrador por SQL en `e2e/utilidades/` (criterio 27; DT-19).
- `docs/arquitectura.md`, `docs/guia-local-windows.md` y `specs/backlog.md` (criterio 28, documentador).

## Diseño

### «Sus alumnos» (criterios 1 a 3)

Una sola definición en `alumnos/alumnos-del-entrenador.ts`. La sentencia común (DT-21), con `M` calculado una vez con
`anioYMesEnLima(RELOJ.ahora())` antes de abrir la transacción y el entrenador de `sesion.usuario.id`:

```sql
-- Clases del entrenador
SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
       to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin
  FROM clases c
 WHERE c.academia_id = ${tx.academiaId}::uuid AND c.entrenador_id = ${entrenadorId}::uuid AND c.activo
 ORDER BY c.dia_semana, c.hora_inicio, c.id;

-- Alumnos del entrenador (por clase); con alumnoId (la ficha), solo ese alumno (DT-21)
SELECT a.id::text AS alumno_id, mc.clase_id::text AS clase_id, a.nombres, a.apellidos, a.nivel::text AS nivel,
       to_char(a.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento
  FROM clases c
  JOIN matricula_clases mc ON mc.academia_id = c.academia_id AND mc.clase_id = c.id
  JOIN matriculas m        ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
  JOIN alumnos a           ON a.academia_id = m.academia_id AND a.id = m.alumno_id
 WHERE c.academia_id = ${tx.academiaId}::uuid AND c.entrenador_id = ${entrenadorId}::uuid AND c.activo
   AND m.anio = ${anio}::smallint AND m.mes = ${mes}::smallint AND m.estado = 'VIGENTE'::estado_matricula
   AND a.estado NOT IN ('CLIENTE'::estado_alumno, 'INACTIVO'::estado_alumno)
 ORDER BY a.apellidos, a.nombres, a.id;
```

Dos capas, como pide la D-23: el `WHERE` filtra por la academia de la transacción y por el entrenador de la sesión, y la
RLS de `clases`, `matricula_clases`, `matriculas` y `alumnos` vuelve a filtrar la academia (`app_academia_actual()`). La
restricción por entrenador vive solo en la API (DT-5): por eso pasa por una única función y la cubren las pruebas
protegidas de los criterios 1, 2, 5 y 7.

`leerAlumnoDelEntrenador` comprueba el UUID antes de consultar (si no, 404 sin tocar la base) y, con cero filas, lanza
`alumnoNoEncontrado()` de la 008 (DT-8). Devuelve el alumno, las clases del entrenador que tiene en M y los ids de todas
las clases del entrenador (para filtrar la asistencia, DT-9).

### Lecturas (criterios 8, 10, 14 a 17, 19 y 21)

Cada ruta es una sola `conAcademia(academiaId, trabajo, { aislamiento: 'RepeatableRead' })` (DT-7), sin bloqueos y sin
escribir:

- **`MiHorarioService.leer`:** clases del entrenador; alumnos del entrenador; `leerAlumnosConAvisoMedico(tx, alumnoIds)`
  (`alumnos/ficha.ts`; una sentencia con `alergias`, `enfermedades` y `medicamentos` de `fichas_medicas` para esos ids,
  que solo sale de la transacción como el conjunto de ids para los que `tieneAvisoMedico` es verdadero). Fuera de la base: `hoy`, `diaSemanaHoy` (de `hoyEnLima`, con
  `@date-fns/tz`), `edadEnFecha`, el armado por clase y `miHorarioSchema.parse`.
- **`FichaDelEntrenadorService.leer`:** `leerAlumnoDelEntrenador` (404 si no); `leerFichaMedica`; `leerApoderado`; la
  `foto_clave` del alumno. Cierra la transacción y después `leerFotoComoData` (DT-12). Recorta a
  `fichaDelEntrenadorSchema` y lo valida con `parse`: una clave de más falla en lugar de filtrarse.
- **`ConsultaDeAsistenciaService.delMesDelEntrenador`:** `leerAlumnoDelEntrenador` y `leerDelMes(tx, alumno.id, pedido,
  { claseIds })`. El controlador valida la forma de `mes` con el valor crudo (`parametroCrudo`), y el servicio exige
  `mes ∈ {M, M−1}`, con un solo «ahora», antes de buscar al alumno (400 con el campo `mes`; DT-22).
- **`FichaService.leer` (recepción, DR-6):** el alumno por id (`estado <> 'CLIENTE'`, 404 si no), la ficha médica y el
  apoderado; `fichaDelPersonalSchema.parse`.

### Permisos (criterios 4 y 6)

`exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO' | 'VER_REPORTES_ASISTENCIA')` lee la celda del rol en
`MATRIZ_PERMISOS` y exige `SUS_ALUMNOS` o `SUS_CLASES`, respectivamente; si no, 403 `sinPermiso()`. Va como primera línea
de cada manejador, antes de leer `mes` o el `{id}`. La ficha de recepción exige `TODO` con la misma forma
(`exigirAlcanceDelCarnet` de la 008 es el precedente). Las rutas del personal no cambian: el entrenador ya recibe 403 en
todas (criterio 6 lo fija con pruebas).

### Inventario de escrituras (criterio 9)

Una prueba nueva, protegida por la 012, con la misma técnica del criterio 15 de 011 (`DiscoveryService`,
`MetadataScanner`, la regla del guard y el contraste con las rutas registradas en Express), con
`puede('ENTRENADOR', permiso)` y `PERMITIDAS_AL_ENTRENADOR = ['POST /api/sesion/clave']`. El archivo de la 011 no se
toca: si el test-writer quiere compartir `inventariar`, lo copia a `backend/test/utilidades/inventario.ts` y solo la
prueba nueva lo usa (DT-18).

### Web (criterios 23 a 26)

`PaginaPanel` suma la opción «Mi horario» con `permiso: 'VER_FICHA_ALUMNO'` y `alcance: 'SUS_ALUMNOS'`. `useMiHorario()`,
`useFichaDelEntrenador(id)` y `useAsistenciaDelEntrenador(id, mes)` usan claves con la identidad de la sesión (regla de
003). `PaginaMiHorario` tiene dos pestañas, «Hoy» (por defecto, con `diaSemanaHoy`) y «Semana», y la lista de la clase
elegida sale del mismo `miHorario` (DT-6), sin otra petición. No usa `GrillaSemanal` de la 004, que lee el día del reloj del
navegador y muestra aforo y entrenador (DT-15). `PaginaFichaDelEntrenador` usa `DatosMedicos` arriba y
`ListaDeAsistencia` (011) para el mes elegido entre `mesesDeAsistencia`. `SeccionFicha` aparece en `PaginaCarnetAlumno`
solo con `alcanceDe(rol, 'VER_FICHA_ALUMNO') === 'TODO'`.

## Decisiones

Cada DT la acepta el orquestador (decisiones técnicas menores, D-31).

| # | Decisión | Alternativa descartada | Motivo |
| --- | --- | --- | --- |
| DT-1 | Rutas propias del entrenador: `GET /api/mi-horario`, `GET /api/mis-alumnos/{id}` y `.../asistencias`. El entrenador sale de la sesión. | `GET /api/alumnos/{id}/…` con una rama por alcance. | Las rutas del personal y sus pruebas protegidas (008, 009b, 010c) no cambian, el entrenador sigue en 403 allí, y no hay una respuesta distinta por rol en la misma ruta, que es donde se filtra un dato de más. |
| DT-2 | Se reutilizan `VER_FICHA_ALUMNO` (`SUS_ALUMNOS`) para el horario y la ficha, y `VER_REPORTES_ASISTENCIA` (`SUS_CLASES`) para la asistencia. | Un permiso nuevo `VER_HORARIO_PROPIO`. | La matriz no tiene una fila «ver su horario», y el horario trae la lista de sus alumnos, que es la celda «ver la ficha de sus alumnos». Un permiso nuevo cambia la prueba protegida de la matriz (criterio 26 de 002) y pediría la aprobación de Bryan. |
| DT-3 | Una sola fuente de «sus alumnos» (`alumnos/alumnos-del-entrenador.ts`), con un fragmento SQL común. | Repetir el predicado en cada consulta. | El horario, la ficha y la asistencia no pueden decidir distinto, y la 013 y la 014 usarán la misma función para escribir. |
| DT-4 | Vale la asignación de ahora (`clases.entrenador_id`), sin historial. | Una tabla de asignaciones por fecha. | Es lo que guarda la 004; Bryan lo decidió así (DR-4): el historial sería otra historia. |
| DT-5 | El filtro por entrenador va en la API; la RLS sigue siendo por academia. | Una política de RLS por usuario (`app.usuario_id`). | Cambiar las políticas de 001 a 009 para un solo rol es mucho riesgo para una sola historia. La función única (DT-3) y las pruebas protegidas cubren la capa de la API. |
| DT-6 | La lista de alumnos de cada clase va dentro de `GET /api/mi-horario`. | `GET /api/mi-horario/clases/{id}/alumnos`. | Una ruta menos que atacar y una sola lectura coherente: `inscritos` y la lista no pueden divergir. Como mucho, unas decenas de clases de hasta 50 alumnos. |
| DT-7 | Cada lectura en `REPEATABLE READ`. | `READ COMMITTED`, el nivel por defecto. | Con varias sentencias por ruta, una reasignación confirmada entre la comprobación de «suyo» y la lectura de la ficha mostraría datos a quien ya no debe; con una sola instantánea no pasa. Es una lectura sin bloqueos: no hay errores de serialización. |
| DT-8 | «No es suyo» es el mismo 404 de la 008 (`alumnoNoEncontrado`). | 403 para un alumno que existe pero no es suyo. | Un 403 diría que el id existe en la academia. |
| DT-9 | `leerDelMes(tx, alumnoId, pedido, { claseIds? })`: con `claseIds`, las asistencias y faltas se filtran por `clase_id = ANY(...)`; sin él, igual que hoy. | Una consulta propia del entrenador. | El criterio 19 exige el mismo cuerpo que recepción sin los registros de otras clases; con una sola lectura no pueden separarse. La 009b y la 011 llaman sin filtro y no cambian. |
| DT-10 | La ficha de recepción en una ruta aparte (`/api/alumnos/{id}/ficha`), con su propio esquema. | Un esquema con campos opcionales según el rol. | Cada esquema estricto se prueba con sus claves exactas; un campo opcional mal llenado no se filtra en silencio. |
| DT-11 | `avisoMedico` se calcula en la API; la lista no lleva los textos médicos. | Mandar las alergias en la lista. | La lista se carga cada vez que el entrenador abre su horario; los textos médicos se leen solo al abrir una ficha (RNF-05). |
| DT-12 | La foto en la ficha del entrenador, con `leerFotoComoData` después de cerrar la transacción; no en la lista. | Sin foto, o la foto en cada alumno de la lista. | Ayuda a reconocer al alumno (DR-1) con una lectura del almacén por ficha, no por cada alumno de cada clase. |
| DT-13 | Las lecturas compartidas («sus alumnos», ficha médica y apoderado) en `alumnos/`, sin Nest; el módulo `panel-entrenador` importa de `alumnos`, `asistencia` y `configuracion`, y nadie lo importa. | Ponerlas en `panel-entrenador`. | `asistencia` necesita «sus alumnos» y ya importa de `alumnos`; ponerlas en `panel-entrenador` formaría un ciclo. |
| DT-14 | `Cache-Control: no-store` en las cuatro rutas. | Sin cabecera. | Datos de salud y de menores en el celular del entrenador y en la PC de recepción. |
| DT-15 | `hoy`, `diaSemanaHoy` y `mes` salen de la API; la web arma su propia vista semanal. | `GrillaSemanal` de la 004 y `diaDeLaSemanaEnLima()` del navegador. | Es la deuda de la 010a y la 010b (el reloj del navegador elige el día); la grilla de la 004 muestra aforo y entrenador, que aquí no van. |
| DT-16 | Sin límite de peticiones propio. | Un límite por usuario. | Es el pendiente general de la API con sesión (DT-14 de 006). |
| DT-17 | `DatosMedicos.tsx` se comparte entre la ficha del entrenador y la de recepción. | Dos componentes. | La misma presentación destacada de RN-21 en las dos pantallas. |
| DT-18 | Inventario de escrituras del entrenador en un archivo nuevo; si se comparte código, se copia a `test/utilidades/inventario.ts` sin tocar el de la 011. | Ampliar la prueba protegida de la 011. | La prueba de la 011 es protegida y prueba otra cosa (el alumno). |
| DT-19 | La E2E siembra por SQL (como DT-21 de 011): dos entrenadores, sus clases, dos alumnos con matrícula `VIGENTE` del mes de hoy en Lima, uno con alergia. | Crear todo por la interfaz. | No depende de la hora ni de la caja. |
| DT-20 | Marca de las pruebas protegidas: `// spec: 012-panel-entrenador (pruebas protegidas)`; commits «Pruebas protegidas (012): …». | — | Tres dígitos sin letra: el verificador la reconoce (deuda (a) de la 010d). |
| DT-21 | Una sola sentencia para «alumno del entrenador», con `alumnoId` opcional: `(${alumnoId}::uuid IS NULL OR a.id = ${alumnoId}::uuid)`. Sin `alumnoId` salen todos sus alumnos (el horario); con él, solo ese (la ficha y la asistencia). | Un fragmento `Prisma.sql` común que cada lectura compone. | ESLint no deja que los módulos importen Prisma (`eslint/regla-prisma.mjs`), y `Prisma.sql` sale de ese cliente. Con una sola sentencia el predicado sigue siendo uno solo (DT-3). |
| DT-22 | La ventana de `mes` (M o M−1) se comprueba en `ConsultaDeAsistenciaService.delMesDelEntrenador`, con un solo «ahora» de Lima. El controlador solo valida la forma de `mes`. | Comprobarla en el controlador, como hace la 011 con `mesEnCurso()`. | Con dos lecturas del reloj, una en el controlador y otra en el servicio, el borde de las 00:00 del día 1 en Lima podía dar dos meses distintos. Con una sola lectura, la ventana y la consulta coinciden. |
| DT-23 | La ficha de recepción (`GET /api/alumnos/{id}/ficha`) vive en `alumnos/` (`ficha.controller.ts` y `ficha.service.ts`, en `AlumnosModule`), con el alcance `TODO` de `alumnos/alcance.ts`, y comparte `alumnos/errores.ts` con el carnet. | Ponerla en `panel-entrenador/`, junto a la ficha del entrenador. | Es una pantalla de recepción (DR-6), no del entrenador. El carnet de la 008 ya usa `alumnos/alcance.ts` y `alumnos/errores.ts`, y la ficha va con ellos. |
| DT-24 | `leerAlumnoDelEntrenador` devuelve también `claseIdsDelEntrenador` (los ids de todas las clases activas del entrenador), que es el filtro de la asistencia. La foto se lee aparte, en una sentencia solo para ese alumno. | Devolver solo las clases del alumno en M, y filtrar la asistencia por ellas. | DR-3 dice «las clases del entrenador». Con la lista completa, una clase suya que el alumno dejó en M sigue en su asistencia de M−1. |

## Migraciones

- Ninguna. Sin cambios de privilegios (`PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` no cambian) ni de políticas. La app
  ya tiene `SELECT` en las tablas que lee (001, 004, 005, 009). El índice parcial `clases_entrenador_bloque_activo_key`
  (004) sirve para buscar las clases activas de un entrenador; `matricula_clases (academia_id, clase_id)` (005), para
  sus alumnos.

## Riesgos

- **Reorganizar código con pruebas protegidas (DT-9):** `consulta.service.ts` tiene pruebas protegidas de la 009b y la
  011. El backend corre por archivo `backend/test/integracion/asistencia/consulta-mes*.test.ts` y
  `backend/test/integracion/panel-alumno/asistencia-*.test.ts` después del cambio; no se tocan.
- **El filtro por entrenador está solo en la API (DT-5):** un error en una consulta nueva que no use la función única
  mostraría alumnos de otro entrenador de la misma academia. Lo mitigan la función única, las pruebas protegidas de los
  criterios 1, 2 y 5 y la regla para las historias siguientes.
- **Inventario frágil:** como en la 011, la prueba exige un mínimo de escrituras encontradas (las que existen hoy) para no
  pasar vacía si cambia la metadata de Nest.
- **R1-1 de la 008a (deuda):** un cuerpo mal formado puede responder 400 antes del 403; el criterio 9 acepta cualquier
  4xx y exige que no haya 2xx ni cambios.
- **Semilla:** si `delfines` no tiene alumnos confirmados en las clases de los entrenadores, la guía de Windows explica
  cómo cobrar una solicitud de la semilla en una clase del entrenador `10000003`; la semilla no cambia.
