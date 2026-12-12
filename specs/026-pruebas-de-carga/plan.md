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
- `scripts/carga/k6/` (JavaScript de k6): `lib/sesion.js`, `lib/manifiesto.js`, `lib/metas.js` y `lib/aislamiento.js`.
  Las llegadas, que el plan preveía en un `lib/llegadas.js`, quedaron en `lib/comun.js`. Hay un archivo por escenario
  (`qr.js`, `salud.js`, `cobros.js`, `inscripciones.js`, `subidas.js`, `paneles.js`, `ingreso.js`, `misma-ip.js`,
  `mixto.js`; `resistencia` y `estres` son `mixto.js` con otro perfil).
- `scripts/test/carga/`: pruebas unitarias del arnés (criterio 54).
- `backend/carga/` (TypeScript, con `tsx`; fuera de `src/`, no entra en `dist/`): `generador.ts` (puro: PRNG, nombres,
  DNIs, reparto y horario), `sembrar.ts`, `verificar-aislamiento.ts`, `medir-tareas.ts`, `imagenes.ts`, y sus pruebas
  `*.test.ts`.
- `backend/tsconfig.json` (incluir `carga`), `vitest.config.mts` (las pruebas de `backend/carga` en `backend-unit` y las
  de `scripts/test/carga` en `scripts`), `eslint.config.*` (bloque para `scripts/carga/k6/**`), `package.json` de la raíz
  (cuatro comandos), `scripts/package.json` (librerías de descompresión, DT-12), `.gitignore` (`resultados-carga/` y
  `.herramientas/`), `.env.example` (dos variables comentadas).
- `.github/workflows/carga.yml` (026b, DR-6).
- Archivos que esta lista no preveía y quedaron al cerrar la 026b: `scripts/carga/dimensionar.mjs` (`carga:dimensionar`),
  `lib/corte.mjs` (DT-32) y `lib/hora.mjs`; en k6, `lib/comun.js` (con las llegadas), `lib/reparto.js`,
  `lib/escalones.js`, `lib/resumen.js`, `lib/escaneo.js`, `lib/cobros.js`, `lib/inscripciones.js`, `lib/paneles.js`,
  `lib/subidas.js`, `lib/imagenes.js` y `lib/ruta.js`; en `backend/carga/`, `verificar-corrida.ts` (criterio 41) y
  `entorno-carga.ts` (guarda de entorno compartida). La 026c (T30) agregó `scripts/carga/lib/recursos-pg.mjs` (DT-53).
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
  - `subidas`: `constant-vus` de 1, 4, 8 y 16 en escalones de 2 minutos por tipo de imagen, más un goteo de ingresos (1
    cada 2 s) y uno de QR que reparte los alumnos de la franja pico entre los 13 tramos, sin repetir ninguno (DT-38); sin
    clase en curso, sin QR (DT-43).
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
  (capacidad / D ≥ 5 en el perfil recomendado: como D es la demanda ×3 y la capacidad se da en veces el perfil ×1, hace
  falta ×15 del perfil; `cumpleElMargenDeCapacidad`, DT-48).
- **RAM de la API:** RSS máxima de `subidas` con 8 a la vez × 1,3.
- **PostgreSQL:** conexiones = pool + 5; RAM = 256 MB + 25 % del tamaño de la base tras 12 meses (para `shared_buffers`);
  disco = tamaño tras 12 meses × años previstos × 2 (índices, WAL y holgura). vCPU: `carga:dimensionar` sigue usando el
  supuesto `ceil(vCPU de la API ÷ 2)`, al menos 1, que no está medido.
- **CPU medida de PostgreSQL (026c, DT-53).** Desde T30, cada corrida en Linux con PostgreSQL local da la CPU media y
  máxima de sus procesos (y la PSS, si hay permiso), en `postgres.jsonl` y en el informe. **T28 y T29 deben usarla** para
  las vCPU de PostgreSQL de los dos perfiles, en lugar del supuesto `ceil(vCPU de la API ÷ 2)`: por ejemplo, la CPU de
  PostgreSQL en `mixto-pico` ×3 con la misma regla del uso objetivo del 60 % que la API, y el informe dice que la cifra
  es medida. En Windows y
  Mac (o con PostgreSQL en Docker) no hay medida y se queda el supuesto, dicho como tal.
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
| DT-23 (026b). La hora pico de cada flujo se comprime en minutos: el número de eventos del perfil, por el multiplicador, en 10 minutos. `--minutos` es la duración del escenario: en los escenarios sueltos coincide con la hora comprimida (10 por defecto); en `mixto-pico`, `resistencia` y `estres` la hora comprimida es siempre de 10 minutos (`MINUTOS_DE_LA_HORA`) y `--minutos` solo fija cuánto dura el tramo o cada escalón (2 por defecto en el estrés) | Correr la hora pico real de 60 minutos | Una hora por escenario y multiplicador hace la 026b impracticable. Comprimir da una cota alta (6 veces el ritmo real). La revisión pidió dejar escrita la doble acepción de `--minutos`. Recogida en la definición de «Carga nominal» y en el criterio 38 |
| DT-24 (026b). `gastaSiembra` y `siembraGastadaPor` en el manifiesto: `cobros`, `inscripciones`, `subidas`, `ingreso-masivo`, `tareas`, `mixto-pico`, `resistencia` y `estres` gastan la siembra (renuevan, inscriben, cambian claves o cierran el mes), y con `--sin-sembrar` el lanzador exige sembrar de nuevo (código 2) | Dejar que se repitan sobre la misma siembra | Una segunda corrida encontraría alumnos renovados o claves cambiadas: 409 falsos y cifras que no cuadran con el criterio 41 |
| DT-25 (026b). Los flujos que gastan alumnos (renovaciones y QR) tienen un tope igual a los alumnos disponibles; si se acaban, el flujo termina antes, con la tasa por segundo pedida, y el resto de la carga sigue. En el estrés, los alumnos se reparten en partes iguales entre los escalones. El informe de `resistencia` y `estres` anota cuándo terminó cada flujo con tope (calculado fuera de `options`, en `handleSummary`) | Reutilizar alumnos | Renovar o escanear dos veces al mismo alumno da 409 de negocio y rompe el criterio 41. Efecto aceptado: en `resistencia`, cobros y QR terminan hacia el minuto 10 |
| DT-26 (026b). `cobros` aprueba o rechaza dentro de la misma iteración, y solo sus propios pagos (los busca en `GET /api/pagos/pendientes`) | Un flujo aparte de verificación que tome cualquier pendiente | Dos usuarios virtuales no aprueban el mismo pago (409 falsos) y cada cobro se cuenta una vez para el cuadre de la caja |
| DT-27 (026b, ajustada en la corrección de la revisión). En `subidas`, cada imagen va por las rutas que la usan: de los JPEG, 1 de cada 5 es multimedia del entrenador (con el consentimiento registrado en el `setup`), 1 de cada 5 la foto de una inscripción pública y el resto la foto del panel; la captura de Yape (PNG) es un comprobante, la mitad de una renovación y la mitad de una inscripción pública, y va como foto del panel solo si no quedan alumnos por renovar ni cupo de inscripciones por IP (contador `capturas_como_foto_del_panel`). En `mixto-pico`, los comprobantes llegan por cobros e inscripciones, y las subidas alternan la foto del panel y la multimedia (1 de cada 5 JPEG) | Subir todo por una sola ruta | El criterio 34 pide comprobantes, fotos de inscripción y multimedia; la primera versión mandaba la captura de Yape solo como foto del panel |
| DT-28 (026b). El manifiesto trae `entrenadorDeClase` y `mesAnteriorAbierto` | Pedirlos a la API en el `setup` | La siembra ya los sabe; no se agregan peticiones ajenas a la carga medida |
| DT-29 (026b). `--mes-anterior-abierto` en `carga:preparar` y `carga:correr`: deja las matrículas del mes anterior sin finalizar (el índice único por alumno y mes no choca) | Adelantar el reloj | El criterio 37 pide una siembra con el mes anterior pendiente de cerrar; el reloj de la API no se toca (DR-10) |
| DT-30 (026b). `medir-tareas.ts` carga `AppModule` desde `backend/dist`, porque `tsx` no emite los metadatos de los decoradores; con `TAREAS_PROGRAMADAS=inactivas` los servicios siguen disponibles porque viven en módulos que siempre se cargan. El `ahora` por defecto es el día 1 del mes siguiente a las 00:05 de Lima, para que el cierre finalice todas las matrículas del mes | Importar `backend/src` con `tsx` | Sin metadatos, NestJS no arma el contexto; `backend/src` no cambia (criterio 8) |
| DT-31 (026b). La consola de k6 ya no repite todas las submétricas (por academia, escalón y ruta); quedan en `k6-resumen.json` (criterio 26) | La salida por defecto de k6 | Con cientos de submétricas, la consola era ilegible |
| DT-32 (026b, ajustada en la corrección de la revisión). En el estrés, la verificación del criterio 41 acepta que la base tenga de más (lo que estaba en vuelo al cortar), nunca de menos, y solo si k6 cortó por una meta de latencia o de errores (`lib/corte.mjs`, `--tolera-corte`). Un cruce entre academias corta la corrida (`abortOnFail`) y nunca activa la tolerancia. Siempre estrictos: duplicados, ingresos de caja contra pagos confirmados por caja y método, un movimiento por pago, ningún ingreso sin pago; un contador que k6 no emitió vale 0 | Igualdad exacta también al cortar; tolerar cualquier salida 99 de k6 (primera versión) | Al cortar a media iteración, lo escrito y lo contado difieren con razón; la primera versión dejaba pasar una caja descuadrada o un cruce (hallazgos 1 y 2 de la revisión) |
| DT-33 (026b). `resistencia` compara los últimos 5 minutos con los minutos 5 a 10 (criterio 38); en corridas de menos de 10 minutos, el último tercio con el segundo. Hay hallazgo si la RSS crece más de ×1,2, o si las conexiones suben 3 o más y más de ×1,2 | Solo la RSS y solo en corridas de 30 minutos | Las corridas cortas de prueba también se juzgan, y las conexiones también pueden crecer sin límite |
| DT-34 (026b). Tope de usuarios virtuales por la memoria de k6 (inscripciones 400, subidas 60, cobros 100, el resto de 100 a 400) y manifiesto por posiciones en un `SharedArray`, sin copias por usuario virtual. Las iteraciones que k6 no alcanza a lanzar (`dropped_iterations`) se leen por escalón y el informe las marca como límite del arnés, no del servidor | Sin topes | Sin ellos, el estrés llevó k6 a más de 10 GB; la revisión pidió no confundir el límite del arnés con la capacidad (hallazgo 6) |
| DT-35 (026b, ajustada en la corrección de la revisión). El workflow manual corre `qr-pico` solo si hay una clase en curso en Lima y `mixto-pico` siempre; el código 1 (metas sin cumplir) deja un aviso y cualquier otro distinto de 0 hace fallar el trabajo; las entradas llegan por `env` y se validan (`minutos` de 1 a 20); sube solo `informe.md` e `informe.json` | `continue-on-error` en los pasos (primera versión) | `continue-on-error` también tragaba el código 2 y el workflow quedaba verde con el arnés roto (hallazgo 3 de la revisión). Recogida en el criterio 55 |
| DT-36 (026b). En el estrés, un tipo con menos de 100 peticiones en un escalón no se juzga ni rompe el escalón (el informe dice «muestras insuficientes»), salvo que k6 ya haya cortado la corrida por él. El mínimo vive en `metas.json` (`estres.muestrasMinimasPorTipoEnEscalon`) | Juzgar cada percentil con las muestras que haya | Un p95 o p99 de pocas muestras es ruido: un valor alto rompería el escalón. Recogida en el criterio 38 |
| DT-37 (026b). En el estrés, el QR (con tope por la franja, DT-25) solo se observa en k6, sin corte (`estres.tiposSinCorteInmediato` en `metas.json`); el informe lo juzga en el escalón si tiene muestras suficientes (DT-36) | Corte inmediato también por el QR | El tope reparte unos 300 escaneos entre los escalones: pocas muestras por escalón y una carga que no crece con el multiplicador. Recogida en los criterios 38 y 42 |
| DT-38 (026b). En `subidas`, el goteo de QR reparte la franja entre los 13 tramos (uno sin subidas y 12 con ellas) y ningún alumno se escanea dos veces: todos los escaneos esperan 201 | Un goteo continuo sobre toda la franja | La franja se agotaba o se repetían alumnos, y la interferencia (criterio 47) no comparaba lo mismo en cada tramo |
| DT-39 (026b). En `subidas`, la renovación por comprobante usa mitades distintas de los alumnos sin mensualidad para los turnos pares e impares, así ningún alumno se renueva dos veces | Elegir al alumno sin separar los turnos | Cuando la inscripción de un turno impar fallaba y caía a renovación, renovaba al alumno del turno par de al lado: 409 `YA_RENOVADO`, correcto en la API pero contado como inesperado |
| DT-40 (026b). En el estrés, k6 deja en el resumen la latencia por tipo y los códigos de toda la corrida con umbrales de solo observación, y el informe llena con ellos sus tablas (criterios 26 y 27) | Solo los umbrales por escalón | En el estrés no hay metas globales y el resumen de k6 no traía esas cifras: las tablas salían vacías |
| DT-41 (026b). La siembra deja, por academia, multimedia vencida del mes anterior (fotos `SUBIENDO` vencidas y `ELIMINADA` con archivos sin borrar, de 5 a 100 de cada tipo), y `tareas` crea sus archivos en el almacén local de la corrida antes de medir la limpieza, fuera del tiempo medido; el informe dice cuántos archivos preparó. Efecto conocido (revisión B4): como la siembra es la misma para todos los escenarios, la limpieza que la API corre al arrancar (`TAREAS_PROGRAMADAS=activas`, criterio 9) procesa esa multimedia vencida en **todas** las corridas, no solo en `tareas`: hasta 200 filas por academia, y en los demás escenarios borra claves que no tienen archivo en el almacén, lo que el almacén trata como borrado idempotente (sin error). Queda dentro del ruido de arranque, como las faltas de H-2 | Medir la limpieza sobre una siembra sin multimedia | Sin trabajo, la limpieza no registra nada y la meta del criterio 46 se cumplía por vacuidad (hallazgo 5 de la revisión) |
| DT-42 (026b). La carpeta de cada corrida es `resultados-carga/<AAAAMMDD-HHmmssZ>-<escenario>/`, con el instante de inicio en UTC y con segundos (por ejemplo `20261211-154716Z-tareas`) | `<AAAA-MM-DD_HHmm>_<escenario>`, como decía la definición de «Corrida» | No depende de la zona del equipo, se ordenan por nombre y es improbable que dos corridas choquen (tampoco al cruzar la medianoche), pero no imposible: dos corridas del mismo escenario que empiezan en el mismo segundo compartirían carpeta (revisión B6). Se acepta, porque el arnés corre una corrida a la vez por equipo. Ajusta la definición de «Corrida» en la spec |
| DT-43 (026b, decidida por el orquestador el 12/12/2026). QR opcional: si no hay una clase en curso con tiempo (criterio 30), o la siembra ya gastó el QR de hoy, `mixto-pico`, `resistencia`, `estres` y `subidas` corren sin el QR (ni el flujo ni el goteo), y el informe dice explícitamente que la meta del QR no se verificó en esa corrida. «Con tiempo» es lo que fija DT-45: la franja debe tener la duración de la corrida más 2 minutos | Terminar con código 2 fuera del horario de clases, como los escenarios de QR | El resto de la carga mixta y de las subidas se puede medir a cualquier hora; la meta del QR en `mixto-pico` ×3 se verifica en una corrida hecha en horario de clase (criterios 38 y 42) |

### Decisiones de la segunda corrección de la revisión (DT-44 en adelante)

Propuestas por el backend en los commits 1edb7c2 y ab25c93 y aceptadas por el orquestador el 12/12/2026.

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-44. El `delayAbortEval` de los umbrales con corte de cada escalón del estrés es el inicio del escalón más 30 s de calentamiento (`esperaDelEscalon` y `CALENTAMIENTO_DEL_ESCALON_SEGUNDOS` en `scripts/carga/k6/lib/escalones.js`; `mixto.js` lo aplica a cada tramo). Con los 8 escalones de 2 minutos, `k6 inspect --include-system-env-vars` da 30s, 2m30s, …, 14m30s. El calentamiento es de unos 30 s, no exactos: k6 cuenta desde el inicio de la prueba, incluido el `setup` (unos 2 s) | Los mismos 30 s fijos en todos los escalones (versión anterior) | k6 cuenta `delayAbortEval` desde el inicio de la prueba, no del escenario: con 30 s fijos, desde ×3 el corte se evaluaba desde el primer segundo del escalón, con pocas muestras (H-6). Recogida en el criterio 38 |
| DT-45. Los escenarios con QR opcional (`subidas`, `mixto-pico`, `resistencia` y `estres`) activan el QR solo si a la franja le quedan al menos la duración de la corrida de k6 más 2 minutos (`qrCabeEnLaFranja` y `MARGEN_DEL_QR_MINUTOS` en `scripts/carga/lib/hora.mjs`; `duracionDeLaCorridaMinutos` en `lib/perfiles.mjs`, que cuenta los 8 escalones del estrés y los 13 tramos de `subidas` de al menos 20 s). Con los valores por defecto: `mixto-pico` 12 minutos, `resistencia` 32, `estres` 18 y `subidas` 26 (23 min 50 s de corrida más 2). La regla es conservadora a propósito: usa la duración de toda la corrida y no la del flujo de QR, que puede terminar antes; por eso, con los valores por defecto, `resistencia` lleva QR solo si arranca hasta las hh:28 y `estres` solo hasta las hh:42. Si no alcanza, corren sin QR (DT-43) y el lanzador lo dice. En `subidas`, cada escaneo del goteo solo da por válido el 201 | Activar el QR con cualquier franja en curso, como la primera versión de DT-43; aceptar el 409 en el goteo | Pasada la hora de la clase, cada escaneo es un 409 `CLASE_NO_EN_CURSO` barato que no mide el QR y falsea la comparación del criterio 47. Recogida en los criterios 30, 34 y 38 |
| DT-46. `carga:dimensionar` termina con código 2 si una carpeta no es del escenario de su opción, o si `--mixto` o `--mixto-x3` no se corrieron con ×1 o ×3 (`problemasDeLasCorridas`), y avisa, por la salida de errores y en un bloque «Avisos de las corridas» al final de la sección, de las corridas sin QR (su meta no se verificó) y de una capacidad del estrés que es solo «al menos» (limitada por los topes de k6, DT-34, o sin ningún escalón roto) (`avisosDeLasCorridas` en `lib/dimensionamiento.mjs`) | Confiar en que se pasan las carpetas correctas y no avisar | Pasar la corrida de ×3 como la de ×1 (o la de otro escenario) daba un dimensionamiento con cifras de otra corrida sin ningún error; y un hosting dimensionado sobre corridas sin QR o con una capacidad que no es medida debe decirlo. Recogida en el criterio 49 |
| DT-47. `medir-tareas.ts` crea en el almacén archivos solo para la multimedia vencida que la limpieza procesa en una vuelta: 200 filas por academia (`LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA`, copia de `LIMITE_DE_LA_VUELTA` de `limpieza.service.ts`; una prueba de `medir-tareas.test.ts` exige que valgan lo mismo) | Crear archivos para toda la multimedia vencida sembrada; importar la constante del servicio | Crear archivos para más filas no mide nada más: el resto queda para la vuelta siguiente, y el informe contaría archivos que la limpieza no tocó. Importar el servicio cargaría Nest y Prisma en el script; la prueba avisa si la constante de la API cambia. Complementa DT-41 |

### Decisiones de la deuda del arnés de la 026c (DT-48 en adelante)

Propuestas por el backend en T30 (commits 1d7e582, 93c5a95, 3cffb87, 8b04673 y 37fe3e7) y aceptadas por el orquestador
el 12/12/2026. Comprobadas contra el código por el especificador.

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-48. El margen de capacidad es capacidad ÷ demanda ×3 ≥ 5, o sea ×15 del perfil (`cumpleElMargenDeCapacidad`, `MARGEN_MINIMO_DE_CAPACIDAD` y `CAPACIDAD_MINIMA_DEL_ESTRES` en `scripts/carga/lib/dimensionamiento.mjs`); lo usan `dimensionar`, la capacidad del estrés y el hallazgo de capacidad del informe | Capacidad ≥ ×5 del perfil (la lectura del código en la 026b, `cumpleX5`) | Es la fórmula del plan: la capacidad se da en veces el perfil ×1 y la demanda con que se dimensiona es ×3, así que ×5 del perfil era solo 1,7 veces esa demanda. Con las cifras del 12/12, 4 núcleos (×40) cumple y 2 núcleos (×10) no. Resuelve el pendiente de «Dimensionamiento medido». Recogida en los criterios 49, «Metas» y DR-2 |
| DT-49. Las latencias por tipo del informe se rotulan «medidas por k6 desde el cliente», y debajo van las del servidor, calculadas de `api.log` solo en la ventana de k6 y con la clasificación de rutas del arnés, con cuánto mayor es la de k6. Los veredictos siguen con las de k6 | Cambiar el medidor de la API para que registre latencias por tipo | Cambiar la API está prohibido (criterio 8); `api.log` ya trae el tiempo de cada petición. Juzgar con la cifra del cliente, que es mayor, deja la meta del lado seguro. Recogida en los criterios 27, 42 y 45 y en «Metas» |
| DT-50. H-5 (una misma IP) va en el informe de `misma-ip` con gravedad alta, pero no cuenta para su código de salida | Que cuente, lo que dejaría `misma-ip` en código 1 hasta que se una la 027 | Es un límite conocido, a cargo de la 027 (`trust proxy`), que el escenario mide a propósito: el criterio 36 lo pide como hallazgo de uso y el 52 prohíbe corregirlo aquí. Un 1 permanente taparía un cambio real de las metas. Recogida en los criterios 28 y 36 |
| DT-51. El informe distingue tres motivos de una corrida sin QR: sin clase en curso, clase sin tiempo suficiente (con los minutos de la franja y los necesarios, DT-45) y QR de hoy ya gastado. El lanzador anota `motivoSinQr` (y los minutos) en `parametros.json`; una carpeta anterior sin el motivo lo dice | Un solo aviso de «sin QR» | Cada motivo se corrige de otra forma (esperar a la clase, empezar antes o sembrar de nuevo). Recogida en el criterio 38 |
| DT-52. En `mixto.js` (`mixto-pico`, `resistencia` y `estres`), k6 anota en el resumen, por flujo con tope y tramo, las iteraciones `pedidas` por el multiplicador y las `lanzadas` que el tope deja hacer; cuando el QR no se ejerce al multiplicador pedido, el informe muestra por tramo lo pedido, lo hecho y el porcentaje, y la consola lo avisa | Hacer crecer el goteo de QR con el multiplicador | El QR admite un escaneo por alumno de la franja al día (DT-25): con 2 000 alumnos son 301 escaneos, sea cual sea el multiplicador. Repetir alumnos daría 409 y rompería el criterio 41. Recogida en los criterios 26 y 38 |
| DT-53. La CPU y la PSS de PostgreSQL se leen de `/proc` (`scripts/carga/lib/recursos-pg.mjs`, desde `lib/muestreo-pg.mjs`): solo en Linux, solo con un servidor local (loopback) y solo si el postmaster, el padre del backend del muestreo, se llama `postgres` y arrancó cuando dice `pg_postmaster_start_time()` (tolerancia de 3 s); en otro caso, «no disponible: motivo». Sin permiso para `smaps_rollup`, la CPU se mide y la PSS no | `ps` o `pidusage` | Rompen en Windows o Mac, o agregan dependencias; la comprobación del nombre y la hora evita medir otro proceso con el mismo PID (un contenedor). Recogida en los criterios 25, 27, 45 y 49 |
| DT-54. `medir-tareas.ts` crea archivos solo para las filas cuyos archivos borra de verdad una vuelta de la limpieza (`leerLasFotosQueLaLimpiezaProcesa`): con `archivos_borrados_en` nulo, las `ELIMINADA`, las `DESCARTADA` pasado el margen de borrado y las `SUBIENDO` vencidas que la vuelta descarta y que también pasan ese margen, ordenadas por `id` y con `LIMIT 200` por academia | Crear archivos para las `SUBIENDO` y las `ELIMINADA` sembradas (versión de DT-47) | La versión anterior dejaba fuera las `DESCARTADA` ya existentes y contaba `SUBIENDO` que la vuelta no borra. Ajusta DT-41 (qué multimedia prepara `tareas`) y DT-47 (el tope de 200 ahora se aplica en la consulta) |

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

## Observaciones de la 026b

Medidas en la nube el 11/12/2026, con 2 000 alumnos en 5 academias. La numeración sigue la de la 026a.

- **H-4 (media). Las subidas simultáneas de fotos y comprobantes frenan el ingreso y el QR** (criterios 47 y 48). `sharp`
  y argon2 comparten los 4 hilos de libuv.
  - Con 4 núcleos: p99 del ingreso de 244 ms frente a 46 ms sin subidas (5,4×, la meta del criterio 47 es ≤ 2×); QR con
    p95 de 261 ms y p99 de 406 ms (meta p95 de 300 ms).
  - Con 2 núcleos: QR con p95 de 611 ms, que no cumple la meta de 300 ms; p99 del ingreso de 492 ms frente a 71 ms.
  - Relacionado con la deuda F-2 de la 014a.
  - **Decisión de Bryan (12/12/2026):** no se abre historia para limitar cuántas imágenes se procesan en paralelo. El
    hallazgo queda como dato conocido y se revisa al repetir las pruebas con 3 000 alumnos reales (ver «Repetición con
    más alumnos»).
- **H-5 (alta, propuesta). Una misma IP no deja ingresar a toda una academia** (criterios 36 y 44). Desde una sola IP
  pasan 10 de 30 ingresos y el resto recibe 429 `DEMASIADAS_SOLICITUDES`; con `X-Forwarded-For` distintos, igual. El
  límite es de 10 ingresos por minuto por IP: alcanza para los 30 por hora del perfil (DR-3) si llegan repartidos, pero no
  para un grupo que entra a la vez, y detrás del proxy del hosting sería el de toda la instalación. Confirma la historia **027** (límite de peticiones detrás del proxy), ya abierta: no abre
  otra.
- **H-6 (baja). Limitaciones del arnés**, deuda para la 026c (T30). **Todos los puntos quedan corregidos** en T30
  (026c) o antes:
  - El informe dice «medidas en el servidor», pero las latencias por tipo salen de k6, del lado del cliente: son de 10 a
    25 % mayores que las de `api.log`. **Corregido en T30 (DT-49):** rótulo «medidas por k6 desde el cliente» y tabla
    del servidor sacada de `api.log`.
  - El QR tiene 301 escaneos fijos por franja con 2 000 alumnos, sea cual sea el multiplicador: no se ejerce a ×3.
    **Corregido en T30 (DT-52):** el informe muestra lo pedido y lo hecho por tramo, y la consola lo avisa; el goteo no
    crece (el tope es de negocio: un escaneo por alumno al día).
  - La excepción de DT-36 cuando k6 corta el escalón por un tipo con menos de 100 muestras. **Corregido en T30:** el
    informe y la consola la dicen (`avisosDeLaCorrida`).
  - **Los escalones del estrés no tenían calentamiento desde ×3** (encontrado por la revisión el 12/12/2026; **corregido**
    por el backend en la 026b, commit ab25c93, DT-44; no queda para la 026c). El `delayAbortEval` de k6 cuenta desde el
    inicio de la prueba, no del escalón: a partir del segundo escalón, el corte se evaluaba desde el primer segundo, con
    pocas muestras. Esa es la causa real de que el estrés con 2 núcleos se rompiera en ×20 con solo 10 muestras de
    lectura, que antes se atribuyó a la excepción de DT-36.
  - El aviso de menos de 100 muestras solo sale en el informe, no en la consola. **Corregido en T30:** sale también en
    la consola de `carga:correr` y de `carga:informe`.
  - El arnés no mide la memoria ni la CPU de PostgreSQL. **Corregido en T30 (DT-53):** se miden en Linux con PostgreSQL
    local; en otro caso el informe dice «no disponible» y el motivo.
  - T30 resolvió además el pendiente del margen de capacidad (DT-48), dejó H-5 fuera del código de salida de `misma-ip`
    (DT-50), separó los motivos de una corrida sin QR (DT-51) y ajustó los archivos que prepara `tareas` (DT-54).

### Dimensionamiento medido (11/12 y 12/12/2026, 2 000 alumnos)

- **Estrés, confirmado el 12/12 (T24c, DT-44; sin QR por DT-43):**
  - **4 núcleos:** capacidad ×40, rompe en ×80. En ×80, p95 de escritura 3 625 ms, de ingreso 5 081, de lectura 3 534 y de
    subida 5 446. La capacidad del 11/12 (×20) estaba subestimada por el error de calentamiento (H-6).
  - **2 núcleos** (`taskset` 0,1 para la API, k6 y PostgreSQL a la vez: pesimista): capacidad ×10, rompe en ×20 (p95 de
    escritura 1 175 ms con 65 muestras, de ingreso 1 070 con 184 y de lectura 694 con 982). Confirma la del 11/12.
  - Frente a la demanda ×3, la capacidad es 13,3 veces esa demanda con 4 núcleos (40 ÷ 3) y 3,3 veces con 2 (10 ÷ 3). Con
    la fórmula del plan (capacidad ÷ demanda ×3 ≥ 5, en el perfil recomendado) cumple 4 núcleos y no 2; con la lectura del
    código (`cumpleX5`, capacidad de al menos 5 veces la carga ×1) cumplen los dos. Queda por decidir cuál aplica (informe
    de la 026b, «Pendientes»). **Resuelto en la 026c (DT-48):** aplica la fórmula del plan, ×15 del perfil; con las
    cifras del 12/12 cumple 4 núcleos y no 2.
  - Con 4 núcleos la capacidad cambió de ×20 a ×40: `carga:dimensionar` se rehace con la carpeta de estrés del 12/12.
- **4 núcleos:** `mixto-pico` ×3 cumple todas las metas. Capacidad del estrés: ×40 (ver arriba).
- **2 núcleos** (`taskset` 0,1 para la API, k6 y PostgreSQL a la vez: pesimista): `mixto-pico` ×3 cumple todas las metas
  (QR p95/p99 152/346 ms; ingreso 106/153 ms). Capacidad del estrés: ×10 (ver arriba). En `subidas`, el QR p95 es 611 ms
  (H-4).
- Las cifras de `mixto-pico` y `subidas` no dependen del error de calentamiento. Si la capacidad cambia, se rehace
  `carga:dimensionar`, que la usa como control del perfil recomendado.
- **RAM:** la API llegó a 906 MB de RSS como máximo; PostgreSQL, unos 400 MB de PSS (medido fuera del arnés, H-6).
- **`carga:dimensionar`:** demanda ×3 de 10,15 peticiones por segundo (hora pico comprimida en 10 minutos, DT-23: cota
  alta), 26,9 ms de CPU por petición, base de 206 MB por año y archivos de 3 GB por año.
  - Mínimo: API de 1 vCPU y 2 GB, más PostgreSQL de 1 vCPU y 1 GB.
  - Recomendado: API de 3 vCPU y 2 GB, más PostgreSQL de 2 vCPU y 1 GB.
  - El supuesto de las vCPU de PostgreSQL no está medido; con 2 núcleos, PostgreSQL usó hasta 1,7 núcleos. Desde T30 el
    arnés lo mide en Linux (DT-53): T28 y T29 lo reemplazan por la cifra medida (ver «Dimensionamiento»).
- En todas las corridas: cero 5xx, cero 429 inesperados, cero cruces entre academias, cero deadlocks y cero duplicados;
  las cajas cuadran.

### Repetición con más alumnos (decisión de Bryan, 11/12/2026)

Repetir las pruebas con 5 000 y 10 000 alumnos cuando el sistema llegue a unos 3 000 alumnos reales. No es parte de la
026c (que repite con 2 000 tras la 021, la 022 y la 023): el orquestador lo deja anotado en el backlog.
