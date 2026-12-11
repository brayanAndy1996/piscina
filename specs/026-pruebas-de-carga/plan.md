# 026 · Plan técnico

Supone k6 (DR-1). Nada de este plan toca `backend/src/`, el esquema, las migraciones, los contratos ni la web
(criterio 8).

## Lo que el plan encontró en el código (y por qué importa)

- **Límite de peticiones.** `@nestjs/throttler` no es global: solo se usa su almacén en memoria desde los middlewares de
  `backend/src/modulos/academias/proteccion-de-prefijos.ts`. Cuenta el ingreso (`POST /api/a/{x}/sesion` y el de la
  plataforma: 10 por minuto por IP, sumando todas las academias, `LIMITE_INICIO_SESION`) y las rutas públicas
  (`LIMITES_PUBLICOS`: lecturas 60/min, cotización 30/min, envío 10/hora, consulta 10/min, foto 10/hora, comprobante
  10/hora, por clave de conexión). Las rutas con sesión (QR, cobros, paneles) **no tienen límite**. La recepción con su
  cookie no cuenta en el formulario público (007). La API **no configura `trust proxy`** (advertencia ya escrita en
  `docs/arquitectura.md`): detrás de un proxy, todos los clientes serían una sola IP y los límites serían de toda la
  instalación. `X-Forwarded-For` se ignora. Los contadores son por instancia.
- **Pool y transacciones.** `BaseDatos` crea un `PrismaClient` con `PrismaPg({ max: DATABASE_POOL_MAX })` (por defecto
  10, de 1 a 100); no hay `connection_limit` en la URL. Cada transacción espera conexión hasta 10 s
  (`ESPERA_CONEXION_MS`) y dura como mucho 15 s (`DURACION_MAXIMA_MS`). Cada una agrega unas 5 idas y vueltas fijas
  (`BEGIN`, el `set_config` del contexto, `CLOSE ALL`, la comprobación de la academia, `comprobarTransaccionViva` y
  `COMMIT`), y toda petición con sesión abre al menos dos (la sesión y la operación). argon2 corre fuera de la
  transacción (bien).
- **Tareas programadas** (`faltas.tarea.ts` cada 5 min, `cierre-de-mes.tarea.ts` y `limpieza.tarea.ts` cada 15 min, y
  las tres al arrancar): una transacción `conAcademia` por academia, una tras otra, cada una con el límite de 15 s. El
  cierre de mes de una academia grande va entero en una transacción: si pasa de 15 s se revierte y se reintenta cada 15
  minutos. Los servicios aceptan un `ahora` explícito.
- **Imágenes.** `recodificarImagen` (`backend/src/comun/http/recodificar-imagen.ts`) decodifica hasta 40 MP, sin caché
  de `sharp`; la llaman la foto de la inscripción, los tres comprobantes y la multimedia. Las subidas son **cuerpos
  binarios**, no multipart. `sharp` y `@node-rs/argon2` usan el mismo pool de hilos de libuv (4 por defecto), igual que el
  almacén en disco: se pueden frenar entre sí.
- **Cookie `Secure`.** Con `NODE_ENV=production`, `aq_sesion` lleva `Secure`, y el almacén de cookies de k6 no la manda
  por `http://127.0.0.1` (DT-6).
- **QR y renovación dependen del reloj.** El escaneo solo vale durante la clase (RN-15); la renovación del mes siguiente
  solo en los últimos N días (`ventanaDeRenovacion`), y la del mes en curso (tardía) siempre que el alumno no la tenga.
- **Siembra existente.** `backend/prisma/seed.ts` y los sembradores de `e2e/utilidades/` escriben por SQL como dueño, con
  `set_config` de la academia; `backend/src/cli/conexion.ts` ofrece `crearClienteDelDueno`, `enAcademia` y `enPlataforma`.
  `scripts/crear-bases.mjs` exporta `asegurarRolApp`, `revocarTemporales`, `problemasDeLaBase` y
  `problemasDeConfiguracionDelRol`; `scripts/lib/entorno.mjs`, `analizarUrlPostgres`, `parametrosDeConexionProhibidos` y
  `urlAppSobre`.

## Módulos afectados

- `scripts/carga/` (Node, `.mjs`): `lib/guardas.mjs` (criterios 1 a 5), `lib/k6.mjs` (encontrar k6, versión, archivo por
  sistema, SHA-256), `preparar.mjs`, `correr.mjs`, `informe.mjs`, `instalar-k6.mjs`, `lib/muestreo-pg.mjs`,
  `lib/perfiles.mjs` (perfil y multiplicador → variables de k6), `lib/dimensionamiento.mjs` (criterio 49),
  `medidor-api.cjs` (precargado en la API).
- `scripts/carga/k6/` (JavaScript de k6): `lib/sesion.js`, `lib/manifiesto.js`, `lib/metas.js`, `lib/aislamiento.js`,
  `lib/llegadas.js` y un archivo por escenario (`qr.js`, `cobros.js`, `inscripciones.js`, `subidas.js`, `paneles.js`,
  `ingreso.js`, `misma-ip.js`, `mixto.js`; `resistencia` y `estres` son `mixto.js` con otro perfil).
- `scripts/test/carga/`: pruebas unitarias del arnés (criterio 54).
- `backend/carga/` (TypeScript, con `tsx`; fuera de `src/`, no entra en `dist/`): `generador.ts` (puro: PRNG, nombres,
  DNIs, reparto y horario), `sembrar.ts`, `verificar-aislamiento.ts`, `medir-tareas.ts`, `imagenes.ts`, y sus pruebas
  `*.test.ts`.
- `backend/tsconfig.json` (incluir `carga`), `vitest.config.mts` (las pruebas de `backend/carga` en `backend-unit` y las
  de `scripts/test/carga` en `scripts`), `eslint.config.*` (bloque para `scripts/carga/k6/**`), `package.json` de la raíz
  (cuatro comandos), `scripts/package.json` (librerías de descompresión, DT-12), `.gitignore` (`resultados-carga/` y
  `.herramientas/`), `.env.example` (dos variables comentadas).
- `.github/workflows/carga.yml` (026b, DR-6).
- `docs/guia-carga.md` y `specs/026-pruebas-de-carga/informes/` (documentador).

## Diseño

### `carga:preparar`

1. Carga el `.env` con `cargarEnv` (no pisa variables ya definidas) y aplica las guardas 1 a 4 sin conectarse.
2. Se conecta a `postgres` con el dueño de `DATABASE_URL_CARGA`; si la base existe, aplica la guarda 5 conectado a ella
   (en contexto de plataforma para `academias` y `superadmins`; `count(*)` de las tablas con `academia_id` contra las
   academias `carga-`).
3. `DROP DATABASE` y `CREATE DATABASE` solo de ese nombre (vuelve a comprobar que termina en `_carga` justo antes);
   `asegurarRolApp`, `revocarTemporales`, `problemasDeConfiguracionDelRol` y `problemasDeLaBase`.
4. `node scripts/prisma.mjs migrate deploy` con `DATABASE_URL` = la de carga en el entorno del hijo.
5. `tsx backend/carga/sembrar.ts` con los parámetros; al terminar, `tsx backend/carga/verificar-aislamiento.ts`.

### Siembra (`backend/carga/sembrar.ts`)

- `generador.ts` arma en memoria, con un PRNG con semilla (por ejemplo `mulberry32`), todo lo determinista: academias,
  personas, horario (franjas de 08:00 a 19:00, lunes a sábado, 3 niveles, entrenador distinto por franja), asignación de
  alumnos a clases sin pasar el aforo, franja pico (criterio 15) e historia. Es puro y se prueba sin base.
- La escritura usa `crearClienteDelDueno` y, por academia, transacciones `enAcademia` de hasta 1 500 filas (DT-20) con
  inserciones por lotes (`INSERT … SELECT … FROM unnest(…)` de 500 a 1 000 filas), en el orden que piden las llaves y los disparadores
  (usuarios → planes → clases → alumnos → matrículas → clases de la matrícula → cajas → pagos y movimientos → cierre de
  caja → asistencias y faltas → auditoría). Los montos con `Decimal` y las funciones puras del backend (`montoProporcional`,
  `calcularResumen`, `finDelMesEnLima`, `hoyEnLima`), como `seed.ts`.
- Una sola clave de carga aleatoria por siembra y **un solo hash argon2** para todas las cuentas (DT-3). El 10 % con
  `debe_cambiar_clave`.
- El QR: 32 bytes del PRNG en base64url con el prefijo `AQ1:` (el formato de `contenidoQr` de los contratos).
- Escribe el manifiesto (criterio 19) y un resumen con las cantidades por tabla y academia, que usa la verificación.
- `verificar-aislamiento.ts`: lee de `information_schema.columns` las tablas con `academia_id`; para cada academia abre una
  transacción con el rol `aquagestion_app` (la URL de `urlAppSobre`) y fija el contexto como `BaseDatos`; compara con el
  resumen (criterio 20); y comprueba el aforo con la misma regla de ocupación de la 005a.

### `carga:correr`

1. Guardas 1 a 4; comprobación de k6 (`PATH` o `.herramientas/k6/`, versión mínima); hora válida para el escenario
   (criterio 30 y casos límite de medianoche y fin de mes, en Lima con `@date-fns/tz` o `Intl`).
2. Si no hay `--sin-sembrar`, los pasos de `carga:preparar`. Si no hay `--sin-compilar` y hace falta, `npm run build` de
   contratos y backend.
3. Imágenes de prueba si faltan (`tsx backend/carga/imagenes.ts`).
4. Carpeta de la corrida. API: `spawn(process.execPath, ['--require', medidor, 'backend/dist/main.js'])` sin shell, con
   el entorno del criterio 23 construido desde cero (sin heredar `DATABASE_URL`, `DATABASE_URL_PRUEBAS` ni el
   `JWT_SECRETO` del `.env`; las tres URL van definidas vacías, DT-19); la salida de pino a `api.log` en la carpeta. Espera `GET /api/salud`.
5. Muestreo de PostgreSQL cada 2 s (`lib/muestreo-pg.mjs`, a `postgres.jsonl`).
6. k6: `spawn(k6, ['run', '--summary-export', …, escenario])` con `__ENV` (URL base, ruta del manifiesto, perfil,
   multiplicador, rango de IPs) y, si se pide, `K6_WEB_DASHBOARD=true` con exportación a HTML.
7. Para el muestreo y la API (`SIGTERM`, y `kill` tras 10 s; la API tiene `enableShutdownHooks`). Manejadores de
   `SIGINT` y `exit` para no dejar procesos.
8. Verificación posterior (criterio 41) con el dueño, por academia, comparando con los contadores de k6.
9. `informe.mjs` → `informe.md` e `informe.json`; código de salida (criterio 28).

### Escenarios de k6

- **Sesión (`lib/sesion.js`).** Ingreso con `POST /api/a/{x}/sesion`; se lee `aq_sesion` de `Set-Cookie` y se manda a
  mano en la cabecera `Cookie` (DT-6). Cada usuario virtual guarda sus sesiones; las secretarias entran una vez por
  dispositivo en `setup()` repartidas en sus IPs.
- **IPs.** `K6_LOCAL_IPS` (DT-5) con un rango de loopback (por defecto `127.0.1.1-127.0.8.254`, unas 2 000 direcciones); en
  `misma-ip`, una sola.
- **Etiquetas.** Toda petición lleva `tipo` (`qr`, `lectura`, `escritura`, `subida`, `ingreso`), `escenario` y
  `academia`. Los `thresholds` salen de `lib/metas.js`, la misma tabla que usa `informe.mjs` (un JSON compartido en
  `scripts/carga/metas.json`).
- **Métricas propias.** `cruce_academia` (contador), `creados` por academia y tipo (contador), `rechazos_429`.
- **Perfiles (×1; `--multiplicador` escala las tasas).**
  - `qr-nominal`: por academia, `ramping-arrival-rate`: 80 % de su franja pico repartido en 10 min y 20 % en los 20 min
    siguientes, con el tope de los dispositivos (1 escaneo cada 3 s por dispositivo) solo en ×1. `qr-pico`: ×3 durante 10
    min, sin el tope. `qr-spike`: `per-vu-iterations` con un usuario virtual por alumno de la franja y arranque en 30 s.
    En la 026a, los tiempos de `qr-nominal` y `qr-pico` se escalan a la franja en curso (DT-18). `salud`: DT-17.
  - `cobros`: la hora pico del día pico (unas 100 renovaciones entre las academias), 60 % con comprobante y aprobación,
    40 % en efectivo, 5 % de rechazos.
  - `inscripciones`: unas 40 inscripciones en 1 hora, el 50 % con foto y el 60 % con comprobante.
  - `subidas`: `constant-vus` de 1, 4, 8 y 16 en escalones de 2 minutos por tipo de imagen, más un goteo fijo de QR (1/s)
    e ingresos (1 cada 2 s).
  - `paneles`: unas 150 visitas por hora (4 peticiones cada una) y los entrenadores de la franja pico.
  - `ingreso-masivo`: 2 000 ingresos en 1 hora, el 10 % con cambio de clave.
  - `misma-ip`: 30 ingresos en 60 s desde una IP; luego otros 30 con `X-Forwarded-For` distintos.
  - `mixto-pico`: todos a la vez con sus tasas; `resistencia` ×2 durante 30 min; `estres` en escalones de 2 min.
- **Aislamiento (`lib/aislamiento.js`).** Por cada persona de una respuesta, su apellido materno debe estar en la lista de
  la academia de la sesión; en el panel, el nombre debe ser el del alumno de la sesión.

### Medición de tareas (`backend/carga/medir-tareas.ts`)

`NestFactory.createApplicationContext(AppModule.registrar(entorno, { destinoRegistro }))` con
`TAREAS_PROGRAMADAS=inactivas` y el rol de la API sobre la base de carga; toma los tres servicios y llama a cada uno con el
`ahora` elegido. El destino de registros captura los mensajes de cada academia (`Faltas registradas`, `Cierre de mes`) con
su hora, para la duración por academia; la total se mide alrededor de la llamada. La siembra admite
`--mes-anterior-abierto` para dejar el mes anterior sin cerrar.

### Dimensionamiento (`lib/dimensionamiento.mjs`)

- **Demanda (D):** peticiones por segundo por tipo en la hora pico del perfil, ×3 (ráfagas y crecimiento).
- **CPU por petición (c):** CPU del proceso de la API en `mixto-pico` ×3 dividido entre las peticiones atendidas.
- **vCPU de la API:** `ceil(D × c / 0,6)` (uso objetivo del 60 %), al menos 1; con la capacidad del estrés como control
  (capacidad / D ≥ 5 en el perfil recomendado).
- **RAM de la API:** RSS máxima de `subidas` con 8 a la vez × 1,3.
- **PostgreSQL:** conexiones = pool + 5; RAM = 256 MB + 25 % del tamaño de la base tras 12 meses (para `shared_buffers`);
  disco = tamaño tras 12 meses × años previstos × 2 (índices, WAL y holgura).
- **Archivos:** tamaño medio guardado por foto, comprobante y multimedia (medido en el almacén de la corrida) × cantidad por
  mes del perfil × 12.
- **Salida:** perfiles mínimo (margen ×2) y recomendado (margen ×5), con la RAM del sistema (512 MB) sumada.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Arnés en `scripts/carga/` (Node), escenarios en `scripts/carga/k6/` (k6) y siembra en `backend/carga/` (TS con `tsx`) | Una carpeta nueva en la raíz | No cambia la estructura del monorepo; la siembra necesita importar funciones del backend, como `seed.ts` |
| DT-2. Siembra por SQL del dueño, por lotes y con el contexto de cada academia | Sembrar por la API (inscripción, pago y alta) | Por la API tardaría mucho, chocaría con los límites, la hora de clase y la ventana del mes; el SQL con RLS, `CHECK` y disparadores activos igual valida la coherencia |
| DT-3. Una clave aleatoria y un solo hash argon2 por siembra | Un hash por cuenta (con el DNI) | 2 000 hashes de 19 MiB tardan minutos; las cuentas son inventadas y la base es desechable |
| DT-4. Recrear la base en cada corrida | Vaciar las tablas | Estado limpio y migraciones al día; el borrado solo de una base `_carga` con las guardas |
| DT-5. Clientes distintos con IPs de origen de loopback. Actualizada en la 026a: el lanzador pasa a k6 la variable de entorno `K6_LOCAL_IPS` (en Linux, `127.0.1.1-127.0.8.254`), porque `localIPs` no funciona como opción dentro del script | Variable que relaje el límite; `localIPs` en las `options` del script | No cambia la API (criterio 9) y mide el límite como en la realidad |
| DT-6. Cookie de sesión `aq_sesion` a mano en la cabecera `Cookie` (confirmada en la 026a) | El almacén de cookies de k6 | La cookie es `Secure` en producción y k6 no la manda por `http` |
| DT-7. Medidor precargado con `--require` | `pidusage` o herramientas del sistema | Igual en los tres sistemas, sin dependencias, y da el event loop y el heap |
| DT-8. Muestreo de PostgreSQL con `pg_stat_activity`, `pg_locks` y `pg_stat_database` | Exportadores de métricas | No hay que instalar nada; `pg_stat_statements` solo si ya está |
| DT-9. Datos crudos en `resultados-carga/`; informe consolidado versionado | Versionar todo | Los crudos son grandes y tienen DNIs inventados y tokens |
| DT-10. QR solo en horario de clase de Lima, con la franja pico en la franja en curso | Desfase del reloj por variable | No toca el reloj de la API (ruta crítica) |
| DT-11. Tareas medidas llamando a los servicios con `ahora` | Esperar al cron | Repetible, sin esperar horas, y con la duración por academia |
| DT-12. k6 fijado en **1.8.3**, la última 1.x al hacer T1 (ya existe la 2.4.0; se queda en 1.x). `carga:instalar-k6` la descarga de las versiones de `grafana/k6` en GitHub (Linux: `.tar.gz`; Windows y Mac: `.zip`; `amd64` o `arm64`) y comprueba el SHA-256 con el archivo de sumas de la versión. Descompresión (actualizada en la 026a): el `.tar.gz` con `zlib` de Node y un lector ustar propio; el `.zip` con `fflate` (dependencia de `scripts/package.json`). En la nube el proxy responde 403 a GitHub: allí k6 se instaló a mano desde `dl.k6.io`, y la elección del archivo, la suma y la extracción se prueban con archivos armados en las pruebas | Llamar a `tar` o `unzip` del sistema, o un paquete npm que envuelva k6; pasar a k6 2.x | Sin comandos de Unix y sin confiar en un paquete de terceros; Windows 10 trae `tar.exe`, pero no se puede suponer en todos los equipos |
| DT-13. Bloque de ESLint para `scripts/carga/k6/**` con los globales de k6 (`__ENV`, `__VU`, `__ITER`, `open`) y sin los de Node; los módulos `k6/*` no se resuelven | Excluirlos del lint | Se revisan igual, sin errores falsos |
| DT-14. `PUERTO_API` 3100 por defecto para la API de carga | El 3000 de desarrollo | Se puede tener `npm run dev` abierto a la vez |
| DT-15. Metas en un solo JSON (`scripts/carga/metas.json`) que leen k6 y el informe | Repetirlas en cada escenario | Una sola fuente, y P-2 se cambia en un lugar |
| DT-16 (026a). `carga:informe` y `carga:instalar-k6` aplican solo la guarda de `NODE_ENV` (criterio 4); las guardas 1, 2, 3 y 5 son de `carga:preparar` y `carga:correr` | Exigir `DATABASE_URL_CARGA` a todos los comandos | Esos dos no se conectan a ninguna base |
| DT-17 (026a). Escenario extra `salud`: `GET /api/salud`, `GET /api/sesion` y `GET /api/mi-academia` | Medir el costo de la RLS solo dentro de `mixto-pico` (026b) | Da la comparación del criterio 45 y permite probar toda la cadena fuera del horario de clases |
| DT-18 (026a). Los tiempos de `qr-nominal` y `qr-pico` se escalan a los minutos que quedan de la franja en curso; las fases son `constant-arrival-rate` con exactamente el número de alumnos de la franja | `ramping-arrival-rate` con los 10 + 20 minutos fijos del perfil | Con el criterio 30 se puede correr con solo 15 minutos de franja; cada alumno se escanea una vez y la verificación del criterio 41 cuadra |
| DT-19 (026a). La API de carga arranca con `DATABASE_URL`, `DATABASE_URL_PRUEBAS` y `DATABASE_URL_CARGA` definidas vacías y la URL de carga inyectada | Quitarlas del entorno del hijo | `main.ts` carga el `.env` de la raíz sin pisar lo ya definido: si faltan, las tomaría del `.env` |
| DT-20 (026a). La siembra escribe en transacciones de hasta 1 500 filas | Una o pocas transacciones por academia | Las transacciones interactivas de Prisma cortan a los 5 s. Con 2 000 alumnos y 12 meses (~407 000 filas), `carga:preparar` tardó 17,8 s |
| DT-21 (026a). Las matrículas se siembran con `creado_en` el primer día de su mes, a las 00:05 de Lima | `creado_en` = ahora | Con "ahora", el marcado respondía `CLASE_NO_INCLUIDA` |
| DT-22 (026a). Pesos de reparto (criterio 12) fijos en `generador.ts`: 3 academias 1 000/600/400, 4 academias 800/600/350/250, 5 academias 700/500/400/250/150 | Derivar 3 y 4 recortando los de 5 | Los de 3 y 5 son los de DR-4; el de 4 queda entre ambos |

## Migraciones

Ninguna.

## Riesgos

- **`localIPs` en Windows.** El rango de loopback debería aceptar conexiones desde cualquier `127.x.y.z`, pero hay que
  comprobarlo (T1). Si no funciona, los escenarios con muchas IPs se marcan como no disponibles en Windows y se corren en
  la nube.
- **k6 en la nube.** La descarga pasa por el proxy de la sesión; si falla, el orquestador lo instala a mano (T1). Ocurrió
  en la 026a (403 a GitHub): ver DT-12.
- **Ruido de medición:** k6, la API y PostgreSQL en el mismo equipo; el informe registra el CPU de k6 (se lee del
  resumen) y del sistema (`os.loadavg` donde exista).
- **La siembra choca con disparadores** de historias recientes (cajas por día, movimientos con caja abierta, matrículas
  cerradas): se siembra en el orden de la vida real y, si un disparador lo impide, se ajusta la siembra, nunca el
  disparador.
- **Disco:** 12 meses de historia más las imágenes pueden ocupar unos cientos de MB; el informe da el tamaño.
- **Las ramas 021, 022 y 023** pueden cambiar rutas o respuestas que usan los escenarios: la 026c ajusta los escenarios,
  no las metas.

## Observaciones de la 026a

Anotadas al implementar; no abren historias.

- **H-1 (baja).** Sin `pg_read_all_stats`, el dueño de la base no ve el `state` de las conexiones de `aquagestion_app`: el
  informe da solo el total de conexiones, no las `idle in transaction` (criterios 25 y 45).
- **H-2 (informativa).** Con `TAREAS_PROGRAMADAS=activas`, la tarea de faltas corre al arrancar la API de carga.
- **H-3 (informativa).** La guarda de datos ajenos (criterio 5) cuenta las filas por cada academia que no es `carga-`, con
  el contexto de esa academia, porque con el contexto de plataforma el dueño no ve las tablas del negocio.
