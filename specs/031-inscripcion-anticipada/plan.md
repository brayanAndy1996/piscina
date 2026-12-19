# 031 · Plan técnico

Dos entregas (DT-1): **031a** (vigencia de las clases) y **031b** (apertura anticipada). Cada una con su migración, sus
pruebas protegidas, su ataque y su PR.

## Módulos afectados

**031a**

- `backend/prisma/schema.prisma` y la migración `<marca>_vigencia_clases`; `scripts/lib/rol-app.mjs`
  (`PRIVILEGIOS_APP`).
- `backend/src/modulos/clases/`: `dominio/vigencia.ts` (nuevo: `claseVigenteEnMes`, `mesesFueraDeVigencia`),
  `vigencia.ts` (nuevo, sin Nest: `leerVigenciaDeClases(tx, ids)` y el fragmento `claseVigenteEnMesSql(alias, mes)`),
  `clases.service.ts` (crear, lote, `PATCH`, lista), `index.ts` (exporta lo nuevo).
- `backend/src/modulos/matriculas/ocupacion.ts`: `mesesConOcupacion(tx, claseId, ahora)` (la parte «por mes» de
  `contarInscritos`, sin duplicarla: `contarInscritos` pasa a usarla).
- Filtros y comprobaciones de vigencia en `inscripciones/inscripciones.service.ts` y `inscripciones/lectura.ts`,
  `mensualidades/nucleo.ts`, `renovacion.service.ts`, `renovacion-comprobante.service.ts` y `horario.service.ts`,
  `pagos/cupo.ts`, `recuperables/lectura-agenda.ts` y `agenda.service.ts`, `asistencia/lectura-autorizacion.ts` y
  `autorizacion.service.ts`.
- `packages/contratos/src/clases.ts`.
- `frontend/src/modulos/clases/`: formulario, grilla y errores.

**031b**

- La migración `<marca>_aperturas_inscripcion`; `rol-app.mjs`; `backend/test/utilidades/sembradores.ts` (catálogo de la
  001).
- `backend/src/modulos/inscripciones/aperturas/` (nuevo): `aperturas.controller.ts`, `aperturas.service.ts` y
  `lectura.ts` (`leerAperturaDe(tx, mes)`, sin Nest).
- `backend/src/modulos/mensualidades/dominio/ventana.ts`: `mesSiguienteAbierto` e `inicioInscripcionMesSiguiente`
  (puras), y `mesesPermitidos(ahora, dias, abreElDelSiguiente?)` con el argumento nuevo opcional (DT-10).
- Llamadores de `mesesPermitidos` y `ventanaDeRenovacion` que deciden si se puede pedir M+1: `inscripciones.service.ts`
  (`leerMeses`, `leerFormulario`, `exigirMesDeInscripcion`), `mensualidades/nucleo.ts`, `renovacion.service.ts` y
  `renovacion-comprobante.service.ts` (límite inferior de `fechaOperacion`).
- `packages/contratos/src/inscripcion.ts`.
- `frontend/src/modulos/clases/` (sección «Inscripción anticipada»), `frontend/src/modulos/mensualidades/`
  (`DialogoRenovar.tsx` y `SeccionMensualidad.tsx` según la API), `frontend/src/modulos/inscripcion/` (textos) y
  `e2e/` (una E2E).

## Diseño

### 031a · Vigencia de las clases

**Modelo.** Dos columnas `date` nulas en `clases`. El `CHECK` usa solo funciones inmutables:
`extract(day FROM vigencia_inicio) = 1` y `vigencia_fin = (date_trunc('month', vigencia_fin) + interval '1 month -
1 day')::date`. La API convierte entre `AAAA-MM` y la fecha (`primerDiaDelMes`, `ultimoDiaDelMes` de `ventana.ts`).

**Regla única (DT-6).** `claseVigenteEnMes({ activo, vigenciaInicio, vigenciaFin }, { anio, mes })` en
`clases/dominio/vigencia.ts`, y `claseVigenteEnMesSql('c', mes)`, que produce `c.activo AND (c.vigencia_inicio IS NULL OR
c.vigencia_inicio <= $dia1) AND (c.vigencia_fin IS NULL OR c.vigencia_fin >= $dia1)`. La prueba del criterio 2 recorre la
misma tabla de casos con las dos.

**Lecturas de oferta.** `leerClasesActivas(tx)` pasa a `leerClasesVigentes(tx, mes)` (con el fragmento). Lo usan el
formulario de la inscripción y, con el mismo fragmento, la oferta de la renovación, `clasesDelPlan` del cambio de
horario, la agenda y la lista de clases de la autorización. El orden y la forma de cada respuesta no cambian.

**Escrituras (DT-3).** Quien ya llama a `bloquearClasesParaCupo` (envío, renovación, cambio de horario, nuevo
comprobante y efectivo tras un rechazo, agenda, autorización) llama después a `leerVigenciaDeClases(tx, ids)`. Es un
`SELECT` sin bloqueo de las filas ya bloqueadas por la transacción, así que la vigencia no cambia mientras se decide. Con
eso marca las no vigentes como no disponibles:

- en `validarSeleccion` (inscripción, renovación, horario), la clase no vigente se pasa como `activo: false`, y sale
  `MENSAJE_CLASE_NO_DISPONIBLE` sin cambiar la función pura (DT-7);
- en `exigirCupoDeLaMatricula` (`pagos/cupo.ts`), la clase no vigente entra en `clasesSinCupo`;
- en la agenda y la autorización, el mismo camino que una clase inactiva (`CLASE_INACTIVA`, DT-8).

**`PATCH` de la vigencia.** Después de `bloquearActorVigente` y `bloquearClasesParaCupo([id])` (el orden del criterio 22
de 004), lee «ahora» y la fila, calcula la vigencia resultante y, si cambia, llama a `mesesConOcupacion(tx, id, ahora)`.
`mesesFueraDeVigencia(meses, vigencia)` (pura) decide el 409. La auditoría se escribe con los campos que cambiaron, como
hoy. La vigencia se puede combinar con `aforo`, `entrenadorId` o `activo` en el mismo `PATCH`. El orden de las
comprobaciones es: 400 de la forma → 404 → choque de entrenador o bloque (como hoy) → `AFORO_MENOR_QUE_INSCRITOS` o
`CLASE_CON_INSCRITOS` → `VIGENCIA_CON_INSCRITOS`.

**Trigger (DT-4).** `matricula_clases_clase_vigente()` `BEFORE INSERT ON matricula_clases`, por fila, `SECURITY
INVOKER` y `SET search_path = pg_catalog, public`: lee la matrícula (`anio`, `mes`) y la clase de la misma academia con la
RLS del que inserta. Si no ve alguna de las dos, o la clase no está vigente en ese mes, lanza `23514`. No toma bloqueos:
la API ya tiene la clase bloqueada.

### 031b · Apertura anticipada

**Tabla.** `aperturas_inscripcion`. El `CHECK` del mes anterior es `abre_el IS NULL OR (abre_el >= (make_date(anio, mes,
1) - interval '1 month')::date AND abre_el < make_date(anio, mes, 1))`. RLS con las cuatro políticas de 001 menos
`DELETE`.

**Dominio puro** (`ventana.ts`):

- `inicioInscripcionMesSiguiente(ahora, dias, abreEl | null)`: el menor entre `abreEl` y `ventana.desde`.
- `mesSiguienteAbierto(ahora, dias, abreEl | null)`: `hoy >= inicioInscripcionMesSiguiente(...)`, con hoy de Lima.
- `mesesPermitidos(ahora, dias, abreEl?)`: sin el tercer argumento, igual que hoy (las pruebas de `ventana.test.ts` no
  cambian); con él, M+1 si `mesSiguienteAbierto`.

**Lectura de la apertura.** `leerAperturaDe(tx, mes)` devuelve `abre_el` de M+1 (o `null`), sin bloqueo y en la misma
transacción que lee la configuración (DT-11). La usan:

- `leerMeses`: M+1 si está abierto; `aperturaMesSiguiente` es `inicioInscripcionMesSiguiente` cuando no lo está;
- `leerFormulario` y `exigirMesDeInscripcion` (cotización y envío);
- `nucleo.ts`, para los meses permitidos de la renovación y `ventana.desde` (DT-12);
- `renovacion-comprobante.service.ts`, para el límite inferior de `fechaOperacion`.

`cuposParaInscripcionNueva` no cambia: ya resta las reservas de prioridad para M+1, sea o no la ventana. Eso es justo lo
que pide P4.

**Escritura de la apertura.** `PUT /api/inscripciones/aperturas/{mes}`, en una transacción:

1. `bloquearActorVigente`.
2. «Ahora» y la validación del mes (M+1 o M+2) y de `abreEl` (un día del mes anterior). Los 400 de la forma se deciden
   antes, en el controlador.
3. `SELECT … FOR UPDATE` de la fila del mes.
4. Si no existe, `INSERT`. Si choca con `23505` porque otro `PUT` la creó, la transacción se revierte y el servicio
   reintenta una vez entera; la segunda vez la fila existe y se bloquea. No se usa `ON CONFLICT DO NOTHING` (lección de la
   004).
5. Si el valor es el mismo, nada. Si no, `UPDATE` y la auditoría.
6. La respuesta es la del `GET`, leída en la misma transacción.

**Web.**

- `/panel/clases` suma la sección «Inscripción anticipada» con `GET` y `PUT` (claves con la identidad de la sesión, como
  la 004). El campo de fecha limita sus valores con `min` y `max` (del mes anterior) que vienen de la API, no del reloj
  del navegador.
- El formulario público ya maneja dos meses (010d): solo cambian el texto del aviso y las pruebas de componentes.
- `DialogoRenovar` y `SeccionMensualidad` deciden con `mesesPermitidos` y `ventana.desde` de la API. Esto salda, para M+1,
  la deuda «reloj del navegador» de la 010a.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Dos entregas (031a vigencia, 031b apertura) en una carpeta, con la marca `031-inscripcion-anticipada` | Una sola entrega | Dos frentes de ataque distintos (todas las ofertas de clases; la entrada pública con fechas); D-31 |
| DT-2. Vigencia en dos columnas `date` de `clases`, por mes, con `CHECK` | Columnas `anio`/`mes` enteras; tabla aparte | Mismo tipo y nombre que la vigencia de `planes`; la tabla aparte suma un `JOIN` en cada oferta. Cambia A1 y A2 |
| DT-3. La vigencia se lee con `leerVigenciaDeClases` después de `bloquearClasesParaCupo`, sin cambiar lo que esta devuelve | Sumar las columnas al resultado de `bloquearClasesParaCupo` | Su prueba protegida (criterio 23 de 004) fija las claves exactas, y tiene muchos llamadores; con la fila bloqueada, leer aparte es igual de seguro |
| DT-4. Trigger `matricula_clases_clase_vigente`, solo en `INSERT` | Solo la API; o además un trigger en `clases` que impida acortar la vigencia con ocupación | Defensa en la base para «ninguna matrícula en una clase que no se dicta ese mes», como los invariantes de la 010c. El segundo trigger dependería de «ahora» (reservas que vencen) y no es estable en la base |
| DT-5. Código nuevo `VIGENCIA_CON_INSCRITOS` con `detalles.meses` | Reutilizar `CLASE_CON_INSCRITOS` | Otro motivo y otros detalles; la web necesita los meses |
| DT-6. Una regla de vigencia, pura y SQL, probadas con la misma tabla de casos | Repetir la condición en cada consulta | Lo que se muestra y lo que se decide no pueden divergir (lección de la 010d, DT-8) |
| DT-7. En la entrada pública, una clase no vigente da el mismo `SELECCION_NO_VALIDA` que una inactiva | Un código nuevo `CLASE_NO_VIGENTE` | No da pistas nuevas y no cambia el contrato de la 005 |
| DT-8. En 018b y 020, no vigente = `CLASE_INACTIVA` | Un motivo nuevo | `MOTIVOS_CLASE_NO_EN_CURSO` lo fija una prueba protegida de la 020; para la persona, el resultado es el mismo |
| DT-9. Tabla `aperturas_inscripcion` con `abre_el` nula para quitar la apertura, sin `DELETE` | Una clave en la configuración de la 003; una columna en `academias` | La 003 solo tiene enteros y textos, y sus pruebas protegidas fijan las claves; una tabla por mes permite programar el mes que sigue y guarda quién lo cambió. Sin `DELETE`, como el resto del negocio |
| DT-10. `mesesPermitidos(ahora, dias, abreEl?)`, con un argumento opcional | Una función nueva con otro nombre en todos los llamadores | Las pruebas de `ventana.test.ts` no cambian y la regla queda en un lugar |
| DT-11. La apertura se lee en la transacción de la operación, sin bloqueo | Bloquear la fila de la apertura en cada envío | Como la configuración en la 010d (DT-6 de 010d): un cambio vale para la petición siguiente; bloquear serializaría todos los envíos de M+1 |
| DT-12. `ventana.desde` de la oferta de la renovación pasa a ser el inicio de la inscripción de M+1 | Un campo nuevo `inscripcionDesde` | La oferta es un esquema estricto y sus pruebas protegidas fijan las claves; sin apertura, el valor no cambia |
| DT-13. La pantalla de la apertura va en `/panel/clases` | En Configuración | Es donde el administrador arma la temporada; mismo permiso (`CONFIGURAR_PLANES_HORARIOS_AFORO`) |
| DT-14. Una E2E en la 031b (abrir enero, inscribir, cobrar) | Sin E2E, como la 010d | Es el flujo que Bryan probó; la deuda de la 010d pedía probar el flujo completo |
| DT-15. El trigger `matricula_clases_clase_vigente` comprueba solo las fechas de vigencia, no `activo` (orquestador, 19/12/2026) | Que también rechace las clases inactivas | `activo` ya lo cubre la regla única (criterio 2); rechazarlo en el trigger cambiaría pruebas protegidas de 005 y de la lista de alumnos que matriculan en clases inactivas |
| DT-16. El año de la vigencia de las clases va de 2000 a 2100, solo en los esquemas de clases (orquestador, 19/12/2026; ataque ronda 1, F2) | Cambiar `mesSchema` o solo rellenar el año con ceros | `mesSchema` lo comparten unos quince contratos de otras historias; rellenar con ceros dejaría guardar una clase «desde el año 99» |

## Migraciones

- **031a · `<marca>_vigencia_clases`:** `ALTER TABLE clases ADD COLUMN vigencia_inicio date, ADD COLUMN vigencia_fin
  date`, el `CHECK clases_vigencia_por_mes`, `GRANT UPDATE (vigencia_inicio, vigencia_fin) ON clases TO aquagestion_app`,
  la función y el trigger `matricula_clases_clase_vigente` con `REVOKE ALL ON FUNCTION … FROM PUBLIC`. Sin cambio de
  datos: las filas existentes quedan nulas. Es reversible.
- **031b · `<marca>_aperturas_inscripcion`:** la tabla, sus `CHECK`, el `UNIQUE`, las llaves foráneas compuestas, la RLS
  activada y forzada con sus políticas, y los privilegios. Sin datos iniciales.
- Las dos se escriben a mano en SQL, como las anteriores. `schema.prisma` refleja las columnas y la tabla.

## Riesgos

- **Muchos llamadores de clases.** Si se olvida un lugar que ofrece clases, se ofrecería una clase no vigente. Lo
  mitiga el trigger para las matrículas, y para la agenda y la autorización, las pruebas del criterio 9. T1 lista con
  `grep` todos los `FROM clases` del backend, y el revisor comprueba que cada uno filtra o no lo necesita (la lista de
  clases del administrador, las particulares y la ocupación no filtran).
- **Pruebas protegidas de la 004.** A1 y A2 cambian con aprobación. Si T1 encuentra más, se paran y se piden.
- **Reintento del `PUT` de la apertura.** El reintento tras `23505` debe repetir la transacción entera, no solo el
  `INSERT`.
- **`date_trunc` y la zona.** `date_trunc('month', date)` convierte a `timestamp` sin zona; el `CHECK` no depende de
  `TimeZone` porque trabaja con `date`. La prueba del criterio 1 corre con `SET TimeZone = 'Asia/Tokyo'`.
