# 026 · Pruebas de carga y dimensionamiento del servidor

- **Historias y requerimientos:** RNF-02 (la lectura del QR y el check verde, en menos de 2 segundos), RNF-07
  (disponibilidad del 99 % de 08:00 a 20:00, como contexto del dimensionamiento), RNF-08 y RNF-09 (respaldos y
  almacenamiento, solo para estimar el disco). D-21 (hosting por decidir), D-23 (varias academias y RLS), D-26 (nube y
  Windows), D-28 (el mismo DNI en dos academias), D-31 (economía y tope de la spec). Deudas F-2 y F-4 de la 014a (nota de
  la 014b en `specs/backlog.md`).
- **Ruta crítica:** no. La historia solo mide: no cambia reglas de negocio, ni la API, ni el esquema. Se salta los pasos 4
  y 6 del flujo (sin pruebas protegidas ni ataque adversarial). Sí tiene criterios que **protegen** la ruta crítica (no
  relajar límites, no tocar una base real, no sembrar saltándose la RLS), marcados _(guarda)_; los verifica el revisor.
- **Estado:** aprobada por Bryan el 11/12/2026, con todas las preguntas abiertas resueltas según la propuesta (DR-1 a
  DR-11).
- **Entregas:** 026a (base de carga, siembra, lanzador, escenario de QR e informe), 026b (resto de escenarios, riesgos y
  recomendación de hosting) y 026c (repetir la medición cuando la 021, la 022 y la 023 estén en `main`). Ver `tasks.md`.

## Objetivo

Saber, con cifras y no con intuición, si una sola instalación de AquaGestión aguanta unos 2 000 alumnos repartidos en 3 a
5 academias en sus horas pico, y sacar de la medición el tamaño del hosting (vCPU, RAM, PostgreSQL y disco) que Bryan
necesita para elegirlo (D-21) y para especificar la 014b. Las fallas que aparezcan se reportan como hallazgos y abren
historias aparte; la 026 no las corrige.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica: nada de esta historia corre en producción ni cambia lo que hace la API. Pero un
arnés de carga mal hecho puede **debilitar** la ruta crítica (un interruptor que apague el límite de peticiones y llegue a
producción) o **dañar datos** (sembrar sobre la base de desarrollo o, peor, una real). Por eso los criterios 1 a 11 son
_(guarda)_: llevan pruebas unitarias en la integración continua normal y el revisor los comprueba con `git diff`.

Si una medición encuentra un dato de una academia en la respuesta de otra (criterio 40), ese hallazgo **sí** es de ruta
crítica: se detiene la entrega y el orquestador lo lleva a Bryan antes de seguir.

## Definiciones

- **Base de carga:** la base dedicada a estas pruebas, por defecto `aquagestion_carga`, en `DATABASE_URL_CARGA` (dueño).
  La API de carga se conecta a ella con el rol `aquagestion_app` (la URL sale de `urlAppSobre`, como la de pruebas).
- **API de carga:** el proceso `node backend/dist/main.js` (compilado), con `NODE_ENV=production`, que lanza el arnés.
- **Arnés:** los comandos `npm run carga:*`, la siembra, el medidor, el muestreo de PostgreSQL, los escenarios de k6 y el
  informe.
- **Corrida:** una ejecución de un escenario, con su carpeta de resultados `resultados-carga/<AAAAMMDD-HHmmssZ>-<escenario>/`
  (el instante de inicio en UTC, con segundos, por ejemplo `20261211-154716Z-tareas`; DT-42), ignorada por git.
- **Franja pico:** la franja (bloque de una hora) del día de hoy en Lima en la que la siembra concentra a los alumnos
  para el escenario de QR (criterio 15).
- **Carga nominal (×1):** el perfil de la sección «Perfil de carga supuesto», con la hora pico de cada flujo **comprimida
  en 10 minutos** (DT-23): el mismo número de eventos que la hora real, a 6 veces su ritmo. **Pico (×3)** y **estrés**
  (rampa hasta romper) son múltiplos de esa hora comprimida, igual que la capacidad.
- **Meta:** un umbral de la sección «Metas»; en k6 es un `threshold`. **Hallazgo (H-n):** una meta incumplida, un error
  inesperado o un comportamiento que limita el uso real (criterio 52).

## Criterios de aceptación

### Seguridad del entorno de carga _(guarda)_

1. **Base dedicada.** Dado un comando `carga:*` que usa la base (`carga:informe` y `carga:instalar-k6` solo aplican la
   guarda 4, DT-16), cuando arranca, entonces lee la base solo de `DATABASE_URL_CARGA`
   y termina con código 2, sin abrir ninguna conexión, si falta, si no es una URL de PostgreSQL, si lleva parámetros de
   conexión prohibidos (`PARAMETROS_DE_CONEXION_PROHIBIDOS`), si el nombre de la base no termina en `_carga`, o si
   apunta al mismo servidor, puerto y base que `DATABASE_URL` o que `DATABASE_URL_PRUEBAS`. El mensaje nombra la variable
   y el problema, nunca la URL ni la contraseña.
2. **Servidor permitido.** Dado `DATABASE_URL_CARGA`, cuando su servidor no es `127.0.0.1`, `localhost` ni `::1`, ni está
   en `CARGA_HOSTS_PERMITIDOS` (lista separada por comas, comparación exacta sin distinguir mayúsculas), entonces el
   comando termina con código 2 sin conectarse.
3. **Confirmación explícita.** Dado un comando que escribe (`carga:preparar` y `carga:correr`), cuando no recibe
   `--confirmar <nombre>` con el nombre exacto de la base de carga, entonces termina con código 2 sin conectarse y dice
   cómo confirmar. `carga:informe` no escribe en la base y no la pide.
4. **Nunca en producción.** Dado `NODE_ENV=production` en el entorno de quien llama (variable del proceso o `.env`),
   cuando se ejecuta cualquier comando `carga:*`, entonces termina con código 2. La API de carga recibe
   `NODE_ENV=production` del arnés, solo en su proceso hijo y solo apuntando a la base de carga.
5. **Datos ajenos.** Dada una base de carga que ya existe, cuando tiene alguna academia cuyo nombre corto no empieza con
   `carga-`, algún superadmin, o filas en tablas del negocio sin ninguna academia `carga-`, entonces `carga:preparar` y
   `carga:correr` terminan con código 2 sin modificar nada y dicen qué encontraron (cantidades, nunca datos). Una base que
   no existe o vacía sigue.
6. **Recrear solo la base de carga.** Dadas las comprobaciones 1 a 5 en verde, cuando `carga:preparar` recrea la base,
   entonces borra y crea solo la base de `DATABASE_URL_CARGA`, la migra con `prisma migrate deploy`, le revoca
   `TEMPORARY` y comprueba el rol `aquagestion_app` con las mismas funciones que `db:crear` (`revocarTemporales`,
   `problemasDeLaBase`, `problemasDeConfiguracionDelRol`). Si el rol no es seguro, termina con código 2.
7. **Sin credenciales en git.** Dada una corrida, entonces el secreto JWT de la API de carga se genera al azar en cada
   corrida (32 bytes de `node:crypto`), solo vive en el entorno del proceso hijo y no se escribe en disco; la clave de los
   usuarios sembrados se genera al azar en cada siembra y solo se guarda en el manifiesto (criterio 19), dentro de
   `resultados-carga/`, que git ignora. Ningún archivo versionado nuevo lleva contraseñas, tokens ni URLs con clave, salvo
   los valores inventados de desarrollo que ya usa el repositorio: las líneas comentadas de `.env.example` y, en
   `.github/workflows/carga.yml`, las URLs de PostgreSQL del servicio de la integración y el `JWT_SECRETO` de desarrollo,
   idénticos a los de `ci.yml` (la base de carga sigue el mismo patrón; revisión B3). Nunca un valor real.

### No debilitar la ruta crítica _(guarda)_

8. **La API no cambia.** Dada la entrega, cuando el revisor compara con `main`, entonces no hay cambios en
   `backend/src/`, `backend/prisma/schema.prisma`, `backend/prisma/migrations/`, `packages/contratos/src/` ni `frontend/`.
   Si una medición parece necesitar un cambio en la API, se detiene y se reporta como hallazgo (criterio 52); no se hace
   dentro de la 026.
9. **Sin relajar límites.** Dada una corrida, entonces la API de carga usa la configuración por defecto de producción:
   `NODE_ENV=production`, los límites por IP de `@nestjs/throttler` (`LIMITE_INICIO_SESION` y `LIMITES_PUBLICOS`),
   `helmet`, la RLS, el rol `aquagestion_app` sin privilegios y `TAREAS_PROGRAMADAS=activas` (salvo la medición aislada de
   tareas, criterio 37, que llama a los servicios con `inactivas`, como las pruebas). El arnés no agrega ninguna variable
   que cambie el comportamiento de la API.
10. **Clientes distintos por su dirección, no por cabeceras.** Dado un escenario que necesita muchos clientes distintos,
    cuando k6 los simula, entonces cada usuario virtual sale de su propia dirección de origen (`localIPs` de k6, por la variable
    `K6_LOCAL_IPS` que pasa el lanzador, DT-5, sobre el rango de loopback `127.0.0.0/8`) y nunca manda `X-Forwarded-For` para elegir su IP. El escenario `misma-ip` (criterio
    36) confirma que, hoy, una cabecera `X-Forwarded-For` no cambia el contador.
11. **Siembra sin atajos.** Dada la siembra, entonces cada escritura de una academia corre con `app.academia_id` de esa
    academia (y la creación de academias con `app.plataforma`), como `enAcademia` y `enPlataforma` de
    `backend/src/cli/conexion.ts`, sin desactivar la RLS, las restricciones ni los disparadores (nada de
    `session_replication_role`, `DISABLE TRIGGER` ni `NO FORCE ROW LEVEL SECURITY`). Toda fila sembrada cumple los `CHECK`
    y las llaves de la base.

### Siembra de datos inventados

12. **Volumen.** Dado `carga:preparar` sin parámetros, entonces quedan 5 academias (`carga-1` a `carga-5`) con 700, 500,
    400, 250 y 150 alumnos activos (2 000 en total). `--academias N` (de 3 a 5) y `--alumnos T` (de 100 a 10 000) cambian el
    reparto, proporcional al por defecto y redondeado sin perder el total.
13. **Contenido por academia.** Dada una academia sembrada, entonces tiene: 1 administrador, 2 secretarias, 1 entrenador
    por cada 50 alumnos (al menos 3); 3 planes (2, 3 y 5 veces por semana, con precios inventados que ya incluyen IGV,
    D-03); clases de lunes a sábado en todas las franjas de 08:00 a 19:00, con los 3 niveles y aforos de 20 a 50 que
    cumplen los índices únicos de entrenador y de nivel; y, del mes en curso de Lima: el 85 % de los alumnos con matrícula
    `VIGENTE`, el 10 % sin matrícula del mes (con la del mes anterior `FINALIZADA`, para la renovación tardía) y el 5 % con
    el pago del mes en verificación (Yape pendiente). Cada alumno tiene su cuenta `ALUMNO` (el 10 % con cambio de clave
    pendiente) y su QR. Ninguna clase tiene, en ningún mes, más inscritos que su aforo (RN-11).
14. **Historia.** Dado `--meses-historia M` (por defecto 12, de 0 a 24), entonces cada academia tiene M meses anteriores
    con matrículas `FINALIZADA`, asistencias (alrededor del 80 % de las clases), faltas, pagos (efectivo y Yape o
    transferencia en la proporción del perfil), una caja por día hábil abierta y cerrada con sus movimientos, y una fila de
    auditoría por pago y por operación de caja, para que las tablas tengan el tamaño de un año de uso.
15. **Franja pico.** Dado `--ahora` (por defecto, el instante actual), cuando la siembra arma el horario, entonces la franja
    en curso de hoy en Lima (o la siguiente, si a la en curso le quedan menos de 20 minutos) tiene en cada academia sus 3
    clases con el 15 % de los alumnos de la academia, sin pasar el aforo, y sus matrículas incluyen esa clase. Fuera de
    08:00 a 19:40 de Lima no hay franja pico, la siembra lo dice y el escenario de QR no corre (criterio 30).
16. **Determinista.** Dada la misma `--semilla` (por defecto `2026`), el mismo `--ahora` truncado a la franja y los mismos
    parámetros, cuando se siembra dos veces, entonces los DNIs, los nombres, los repartos, las clases elegidas y las
    asistencias son los mismos. Los UUID y los tokens pueden cambiar: el manifiesto los registra.
17. **Inventados.** Dada la siembra, entonces los DNIs son de 8 dígitos generados por la semilla, los nombres salen de
    listas fijas de nombres y apellidos comunes inventadas en el código, los teléfonos son `9XX XXX XXX` generados y los
    correos terminan en `@carga.test`. Cada academia usa una lista de apellidos maternos propia y disjunta de las demás,
    para que el criterio 40 reconozca de qué academia es una persona por su nombre.
18. **El mismo DNI en dos academias.** Dada la siembra, entonces el 5 % de los alumnos de `carga-2` tiene un DNI que
    también existe en `carga-1` (D-28: dos cuentas distintas), para probar que el ingreso y las búsquedas no se cruzan.
19. **Manifiesto.** Dada una siembra correcta, entonces escribe `resultados-carga/estado/manifiesto.json` con lo que k6
    necesita: las academias (nombre corto), las cuentas (DNI y rol), la clave de carga, y por alumno su id, su academia,
    el contenido de su QR, sus clases, si está en la franja pico y el estado de su mensualidad. No lo versiona nadie.
20. **Aislamiento verificado al sembrar.** Dada una siembra terminada, cuando el arnés la verifica, entonces, para cada
    tabla con `academia_id` (leídas de `information_schema`) y cada academia: (a) con el rol `aquagestion_app` en el
    contexto de esa academia, la cantidad de filas es la que la siembra dice haber escrito; (b) en ese contexto, ninguna
    fila tiene otro `academia_id`; (c) la suma de las academias es el total de la tabla (ninguna fila huérfana); y (d)
    ninguna clase pasa su aforo en ningún mes. Si algo falla, termina con código 2, «la siembra no es válida», y no corre
    ningún escenario.
21. **Tiempo de siembra.** Dado el volumen por defecto con 12 meses de historia, entonces la siembra y su verificación
    terminan en menos de 10 minutos en el contenedor de la nube; la salida muestra el tiempo de cada paso.

### Lanzador, medición e informe

22. **Comandos.** `npm run carga:preparar -- --confirmar <base>` recrea, migra, siembra y verifica; `npm run carga:correr
    -- <escenario> --confirmar <base>` siembra de nuevo (salvo `--sin-sembrar`), compila si `backend/dist/main.js` falta o
    es anterior al último cambio de `backend/src` (salvo `--sin-compilar`), lanza la API, mide y escribe el informe;
    `npm run carga:informe -- <carpeta>` rehace el informe desde los datos crudos; `npm run carga:instalar-k6` instala k6
    (criterio 29). El lanzador, la siembra, el medidor, el muestreo y el informe son scripts de Node, sin comandos de Unix,
    y funcionan igual en Windows, Mac y Linux; los escenarios son scripts de k6 en JavaScript, en `scripts/carga/k6/`, y los
    ejecuta el binario de k6 (no Node).
23. **API de carga.** Dada una corrida, entonces la API corre con `NODE_ENV=production`, `DATABASE_URL_APP` del rol de la
    API sobre la base de carga, el secreto del criterio 7, `PUERTO_API` (por defecto 3100), `ALMACEN_DIRECTORIO` dentro de
    la carpeta de la corrida, `DATABASE_POOL_MAX` (por defecto 10, parámetro `--pool`) y `UV_THREADPOOL_SIZE` (sin fijar
    por defecto, parámetro `--hilos`). El arnés espera `GET /api/salud` en 200 (hasta 60 s) y, al terminar, al fallar o
    con Ctrl+C, detiene la API y el muestreo: no quedan procesos sueltos, tampoco en Windows.
24. **Medidor del proceso.** Dada una corrida, entonces un módulo precargado en la API (`node --require`) escribe cada
    segundo, en `proceso.jsonl`, el CPU del proceso (usuario y sistema, en % de un núcleo), la memoria (`rss`, `heapUsed`,
    `external`, `arrayBuffers`) y el retraso del event loop (p50, p99 y máximo). No registra peticiones, cuerpos, IPs ni
    datos de personas.
25. **Muestreo de PostgreSQL.** Dada una corrida, entonces cada 2 s el arnés guarda, con el dueño, las conexiones a la base
    de carga por usuario y estado (`active`, `idle`, `idle in transaction`), los bloqueos en espera, los `deadlocks`,
    `xact_commit` y `xact_rollback`; al inicio y al final, el tamaño de la base; y, si `pg_stat_statements` está
    disponible, las 10 consultas con más tiempo total (sin parámetros). Si no está, el informe lo dice. Además, cada 2 s,
    la CPU (en % de un núcleo) y la memoria PSS de los procesos de PostgreSQL, leídas de `/proc` sin herramientas externas:
    solo en Linux, con un servidor local y si el postmaster se identifica por su nombre y su hora de arranque; en otro caso
    (Windows, Mac, Docker u otro equipo), el informe dice «no disponible» y el motivo. Sin permiso para leer la PSS, la CPU
    se mide igual (DT-53).
26. **Resultados de k6.** Dada una corrida, entonces k6 deja un resumen JSON con, por tipo de petición (etiqueta `tipo`) y
    por escenario: peticiones, peticiones por segundo, p50, p90, p95, p99 y máximo, la tasa de errores por código y los
    `checks`. En `mixto-pico`, `resistencia` y `estres`, por cada flujo con tope y cada tramo o escalón, las iteraciones
    `pedidas` por el multiplicador y las `lanzadas` que el tope deja hacer (DT-52). El detalle petición por petición (`--out
    json`) solo se guarda con `--detalle`.
27. **Informe.** Dada una corrida, entonces quedan `informe.md` e `informe.json` en su carpeta con: el entorno (sistema,
    modelo y número de núcleos, RAM, versiones de Node, PostgreSQL y k6, commit de git, pool, hilos, semilla, volumen y
    meses de historia); una tabla por tipo con las cifras del criterio 26, la meta y el veredicto (cumple o no cumple),
    rotulada como «medidas por k6 desde el cliente», y, si la carpeta tiene `api.log`, debajo, las mismas latencias en el
    servidor, sacadas de `api.log` solo en la ventana de k6 y con la clasificación de rutas del arnés, con cuánto mayor es
    la de k6 (DT-49); CPU media y máxima, RSS máxima, retraso del event loop p99, conexiones máximas, bloqueos en espera y
    deadlocks; la CPU y la PSS de PostgreSQL o «no disponible: motivo» (criterio 25, DT-53); y los hallazgos (criterio
    52). Los avisos de la corrida (QR no ejercido al multiplicador pedido, muestras insuficientes y la excepción de DT-36,
    criterio 38) salen en el informe y en la consola de `carga:correr` y de `carga:informe`. No lleva el nombre del equipo
    ni del usuario del sistema, rutas absolutas, IPs, DNIs, tokens, nombres de personas ni URLs.
28. **Código de salida.** `carga:correr` termina con 0 si todas las metas del escenario se cumplen, con 1 si alguna no se
    cumple (el informe queda igual) y con 2 si la corrida no fue válida (guardas, siembra inválida, API que no arranca, k6
    ausente, hora no válida para el escenario). Excepción: en `misma-ip`, el hallazgo de la IP compartida (H-5) no cuenta
    para el código de salida (criterio 36, DT-50).
29. **k6 ausente e instalación (DR-1).** Dado un equipo sin k6 (ni en el `PATH` ni en `.herramientas/k6/`) o con una
    versión menor que la mínima del plan, cuando se ejecuta `carga:correr`, entonces termina con código 2 y muestra cómo
    instalarlo: en Windows `winget install k6 --source winget` o `choco install k6`; en Mac `brew install k6`; en Linux el
    paquete oficial o el binario; o, en cualquiera de los tres, `npm run carga:instalar-k6`. `carga:correr` nunca instala
    nada por su cuenta. `carga:instalar-k6` descarga, desde las versiones publicadas de k6 en GitHub, la versión fijada en el
    plan para el sistema y la arquitectura del equipo, comprueba su SHA-256 con el archivo de sumas de esa versión (si no
    coincide, borra lo descargado y termina con código 2), la descomprime con Node (sin `tar`, `unzip` ni comandos de Unix)
    en `.herramientas/k6/`, que git ignora, y muestra la versión instalada.
30. **Hora del escenario de QR.** Dado un escenario de QR (`qr-nominal`, `qr-pico` o `qr-spike`), cuando la franja pico
    de la siembra no está en curso en Lima, o le quedan menos de 15 minutos, entonces termina con código 2 y dice a qué
    hora de Lima puede correr. Los escenarios con QR opcional no terminan: siguen la regla del criterio 38 (DT-43 y
    DT-45). La API de carga usa el reloj del sistema: el arnés no lo adelanta ni lo atrasa (criterio 9).

### Escenarios

Cada escenario tiene su perfil en la tabla «Escenarios y perfiles» y usa un modelo de llegadas (`ramping-arrival-rate` o
`constant-arrival-rate` de k6), para que una API lenta no frene la carga. Cada respuesta pasa por un `check` del código
esperado; un 5xx siempre es error y un 4xx que el escenario no espera cuenta como error inesperado.

31. **QR (026a).** `qr-nominal`, `qr-pico` y `qr-spike`: los alumnos de la franja pico se escanean con `POST
    /api/asistencias/qr` desde las sesiones de las secretarias de su academia (los dispositivos de recepción), con una
    clave de idempotencia nueva por escaneo; se espera 201. El 5 % de los escaneos repite la clave del anterior (doble
    lectura) y espera 200 con `repetida: true`. El 2 % usa el QR de un alumno vencido y espera el rechazo del contrato
    de la 009.
32. **Cobros y verificación (026b).** Con la caja abierta por la secretaria al empezar (`POST /api/cajas`, o la que ya
    esté abierta hoy): renovación en efectivo, renovación con comprobante y su aprobación desde `GET /api/pagos/pendientes`
    y `POST /api/pagos/{id}/aprobacion`, y algunos rechazos; números de operación únicos por corrida. Al final, el
    esperado de la caja de cada academia coincide con lo cobrado en efectivo y en Yape aprobado por el escenario.
33. **Inscripciones y renovaciones de fin de mes (026b).** Inscripciones públicas completas (formulario, cotización,
    envío, foto opcional y comprobante con `X-Token-Solicitud`) y renovaciones del mes en curso para el 10 % sin
    mensualidad; si la ventana de renovación está abierta ese día, también del mes siguiente. Cada solicitud sale de su
    propia IP de origen (criterio 10).
34. **Subidas (026b).** Comprobantes, fotos de inscripción y multimedia del entrenador con las imágenes de prueba
    (criterio 39), con 1, 4, 8 y 16 subidas a la vez; en paralelo, un goteo de inicios de sesión y, si hay QR (criterio
    38), uno de escaneos de QR, para medir la interferencia. Cada escaneo del goteo es de un alumno distinto y solo vale
    el 201: cualquier otra respuesta es un fallo (DT-38 y DT-45).
35. **Paneles (026b).** Visitas del alumno (`GET /api/mi-panel`, sus asistencias, cierres y recuperables, `GET
    /api/mi-carnet`) y del entrenador (`GET /api/mi-horario`, `GET /api/mis-alumnos/{id}` y sus asistencias), como las pide
    la web; cada usuario virtual con su propia sesión.
36. **Ingreso masivo y misma IP (026b).** `ingreso-masivo`: el primer ingreso de los alumnos con cambio de clave
    pendiente (ingreso más cambio de clave) y el ingreso del resto, cada uno desde su IP. `misma-ip`: 30 alumnos de una
    academia entran en un minuto desde una sola IP (el wifi de la academia, o todos detrás del proxy del hosting mientras
    no haya `trust proxy`); se espera que pasen 10 y el resto reciba 429 `DEMASIADAS_SOLICITUDES`, y el informe lo muestra
    como hallazgo de uso, no como error de la API. Repite la prueba con `X-Forwarded-For` distintos y el resultado no cambia.
    El hallazgo va siempre en el informe con gravedad alta (H-5), pero no cuenta para el código de salida de `misma-ip`
    (criterio 28): es un límite conocido, a cargo de la 027 (DT-50).
37. **Tareas programadas (026b).** Un script aparte arma el contexto de la aplicación con `TAREAS_PROGRAMADAS=inactivas`
    y llama a `FaltasService.registrarFaltas`, `CierreDeMesService.cerrar` y `LimpiezaMultimediaService.limpiar` con un
    `ahora` elegido (por ejemplo, el día 1 a las 00:05 de Lima para el cierre, sobre una siembra con el mes anterior
    pendiente de cerrar), y mide la duración total y la de cada academia, leída de sus registros. Además, `mixto-pico`
    corre una vez con la API recién arrancada sobre esa siembra, para ver las tareas de arranque bajo carga.
38. **Mixto, resistencia y estrés (026b).** `mixto-pico`: QR, cobros, verificación, inscripciones, paneles y subidas a la
    vez, ×1 y luego ×3 de la hora comprimida (DT-23). `resistencia`: `mixto-pico` ×2 durante 30 minutos; la RSS y las
    conexiones no crecen sin límite (la RSS de los últimos 5 minutos no supera en más del 20 % a la de los minutos 5 a 10;
    detalle en DT-33). `estres`: `mixto-pico` en escalones de 2 minutos (×1, ×3, ×5, ×10, ×20, ×40…) hasta que una meta
    que se juzga se rompe; la **capacidad** es el último escalón que cumple todas las que se juzgan. En un escalón:
    - un tipo con menos de 100 peticiones (mínimo en `metas.json`) no se juzga ni rompe el escalón, y el informe y la
      consola dicen «muestras insuficientes», salvo que k6 ya haya cortado la corrida por ese tipo (DT-36): entonces el
      escalón se da por roto y el informe y la consola dicen que es esa excepción y que el valor es indicativo;
    - el QR solo se observa: no tiene `threshold` con corte en k6, y el informe lo juzga si el escalón tiene muestras
      suficientes (DT-37), porque su carga está topada por los alumnos de la franja y no crece con el escalón.

    **QR limitado por su tope (DT-52).** Cuando el tope del QR (un escaneo por alumno de la franja, DT-25) impide
    ejercerlo al multiplicador pedido, el informe muestra, por tramo o escalón, los escaneos pedidos, los hechos y su
    porcentaje, y la consola lo avisa: una meta del QR cumplida a ×3 o más no se lee como medida a ese multiplicador.

    Los umbrales con corte de cada escalón empiezan a evaluarse unos 30 s después del inicio de ese escalón (su
    calentamiento; «unos» porque k6 cuenta también el `setup`, de unos 2 s), no del inicio de la corrida (DT-44).

    **QR opcional (DT-43 y DT-45).** `mixto-pico`, `resistencia`, `estres` y `subidas` usan el QR solo si la franja pico
    está en curso, la siembra no gastó ya el QR de hoy y a la franja le quedan al menos la duración de la corrida más 2
    minutos (con los valores por defecto: 12 minutos para `mixto-pico`, 32 para `resistencia`, 18 para `estres`, que
    cuenta sus 8 escalones aunque corte antes, y 26 para `subidas`). Si no, corren sin el QR, y el informe dice
    explícitamente que la meta del QR no se verificó en esa corrida y por cuál de tres motivos: sin clase en curso, clase
    sin tiempo suficiente (con los minutos que quedaban y los que hacían falta) o QR de hoy ya gastado por la siembra. El
    lanzador anota el motivo (`motivoSinQr`) en `parametros.json`; una carpeta anterior sin él lo dice (DT-51).
39. **Imágenes de prueba.** Dado el arnés, entonces genera con `sharp`, de forma determinista y en una carpeta ignorada,
    las imágenes del perfil (P-8): una foto de celular, una peor-caso de casi 40 megapíxeles y una captura de Yape,
    todas JPEG o PNG de menos de 5 MB, que la API acepta. No se versionan.

### Aislamiento durante la carga

40. **Ningún dato cruzado.** Dada cualquier corrida, cuando una respuesta trae personas (el escaneo, el panel, las listas
    de pagos pendientes, de alumnos o de la clase), entonces k6 comprueba que todas son de la academia de la sesión (por
    su lista de apellidos, criterio 17) y, en el panel, que es el alumno de la sesión. La métrica `cruce_academia` cuenta
    las que no; su meta es 0 en todo escenario, y una sola es un hallazgo crítico (ver «Clasificación»).
41. **Escrituras sin duplicar.** Dada una corrida con escrituras, cuando termina, entonces, por academia, las asistencias,
    pagos y movimientos de caja creados en la corrida son exactamente los que k6 contó como creados (201), ningún alumno
    tiene dos asistencias el mismo día y ningún número de operación se repite. Una diferencia es un hallazgo.

### Metas

42. **Metas por tipo.** Las de la tabla «Metas» (propuesta en P-2) son `thresholds` de k6 en cada escenario donde ese
    tipo aparece, y el informe muestra su veredicto, con dos excepciones: en `estres` rigen las reglas del criterio 38
    (DT-36 y DT-37); y en `subidas` solo la meta de `subida` es `threshold` de k6: el QR y el ingreso los juzga el informe
    con la regla relativa del criterio 47 (contra el tramo sin subidas), y la lectura y la escritura que acompañan a los
    comprobantes solo se observan (revisión B1). Los veredictos se dan con las latencias de k6, medidas desde el cliente
    en el mismo equipo, que son algo mayores que las del servidor (DT-49): la meta queda del lado seguro. La del QR (p99 ≤
    1 000 ms medido por k6) se cumple en `qr-nominal`, `qr-pico`, `qr-spike` y `mixto-pico` ×3, para dejar al menos 1 s
    de los 2 de RNF-02 a la cámara, la red y la pantalla. En `mixto-pico` ×3 solo cuenta una corrida hecha con una clase en curso: una corrida sin QR (DT-43) no la
    verifica.
43. **Errores.** En toda corrida que no sea `estres` ni `misma-ip`: 0 respuestas 5xx, errores inesperados ≤ 0,1 %,
    `cruce_academia` = 0 y 0 deadlocks.

### Riesgos que se miden (026b, salvo el pool, que ya se ve en la 026a)

44. **Límite de peticiones e IP compartida.** Se mide con `misma-ip` y con `ingreso-masivo`. Bueno: con IPs distintas no
    hay ningún 429; con una sola IP, el informe dice cuántos ingresos por minuto y cuántos envíos del formulario por hora
    admite la instalación entera y lo compara con el perfil (P-3). Malo: el perfil supuesto supera esos límites; se
    reporta como hallazgo (no se arregla aquí).
45. **Pool de conexiones y costo de la RLS.** Se mide `mixto-pico` con `--pool` 5, 10 y 20, y una corrida corta que
    compara `GET /api/salud` (sin transacción), `GET /api/sesion` (una transacción con contexto) y `GET /api/mi-academia`.
    Bueno: las conexiones nunca pasan del pool, no hay errores de espera de conexión ni 500 por tiempo, y el costo por
    transacción (diferencia de p50, con las latencias de k6; el informe da también las del servidor, DT-49) es ≤ 10 ms.
    Malo: errores de espera (más de 10 s, `ESPERA_CONEXION_MS`), conexiones `idle in transaction` sostenidas o capacidad
    que no sube con el pool. Donde se pueda medir (criterio 25, DT-53), el informe da también la CPU de PostgreSQL con
    cada pool.
46. **Tareas programadas.** Se mide con el criterio 37 sobre 12 meses de historia. Bueno: cada transacción por academia
    dura menos de 7,5 s (la mitad del límite de 15 s de `DURACION_MAXIMA_MS`) en la academia de 700 alumnos, y con
    `mixto-pico` en paralelo la meta del QR se sigue cumpliendo. Malo: alguna se acerca al límite, se revierte o deja
    bloqueos que suben el p99 del QR por encima de la meta.
47. **`sharp` con subidas en paralelo (F-2).** Se mide con `subidas`. Bueno: con 8 subidas a la vez la RSS máxima no pasa
    de 1 GB, la meta de las subidas se cumple y el p99 del QR y del ingreso no sube más de 2 veces sobre su valor sin
    subidas. Malo: lo contrario; el informe da la cifra que sirve para el semáforo que propone F-2, que decide la 014b.
48. **argon2 y el pool de hilos de libuv.** Se mide con `ingreso-masivo` y con `subidas`, con `--hilos` 4 y 8. Bueno: la
    meta del ingreso se cumple a ×3 y el retraso del event loop p99 ≤ 100 ms. Malo: los ingresos y las subidas se frenan
    entre sí (comparten los 4 hilos por defecto); el informe dice si conviene fijar `UV_THREADPOOL_SIZE` en el hosting.

### Recomendación de hosting, hallazgos y repetición

49. **Recomendación.** Dado el informe final de la 026b, entonces incluye una sección «Dimensionamiento» con el método del
    plan: la demanda del perfil, la capacidad medida, el CPU por petición, la memoria máxima, el tamaño de la base tras 12
    meses y su crecimiento por año, y dos perfiles de servidor (mínimo y recomendado) en vCPU, RAM, PostgreSQL (vCPU, RAM
    y disco) y disco de archivos, con el margen que da cada uno. El perfil recomendado queda validado por la medición solo
    si la capacidad del estrés es al menos 5 veces la demanda ×3, es decir ×15 del perfil (`cumpleElMargenDeCapacidad`,
    DT-48); si no, el informe y la sección lo dicen. Desde la 026c, la recomendación toma las vCPU de PostgreSQL de su CPU
    medida (criterio 25, DT-53) y no del supuesto del plan; si la medida no está disponible, lo dice. No elige proveedor (D-21 es de Bryan). `carga:dimensionar`
    termina con código 2 si una carpeta no es del escenario de su opción (o, en `--mixto` y `--mixto-x3`, del
    multiplicador ×1 o ×3), y avisa, en la salida de errores y en un bloque «Avisos de las corridas» de la sección, de las
    corridas sin QR y de una capacidad del estrés que es solo «al menos» (DT-46).
50. **Informe versionado.** Dada cada entrega, entonces el documentador copia el `informe.md` consolidado a
    `specs/026-pruebas-de-carga/informes/<AAAA-MM-DD>-<entrega>-<entorno>.md` (P-5), sin datos crudos.
51. **Medición en Windows.** Dada la 026a y la 026b, entonces Bryan (o el tester con sus instrucciones) corre `qr-pico` y
    `mixto-pico` en su PC con PostgreSQL en Docker, y el informe se versiona con el entorno `windows` (P-9).
52. **Hallazgos.** Dada una meta incumplida, un error inesperado o un límite que el perfil supera, entonces el informe lo
    anota como `H-n` con: escenario, cifra medida y meta, gravedad propuesta (crítica, alta, media o baja), cómo
    reproducirlo (comando, semilla y parámetros) y la sospecha de la causa si la hay. El orquestador abre por cada hallazgo
    crítico o alto una historia aparte en `specs/backlog.md` (con el número libre que toque) y deja los medios y bajos
    como deuda en la nota de la 026. Nada se corrige dentro de la 026.
53. **Repetición (026c).** Dadas la 021, la 022 y la 023 unidas a `main`, cuando se repite la medición (`qr-pico`,
    `mixto-pico`, `subidas` y `estres`, con la misma semilla y parámetros), entonces el informe compara cada cifra con la
    de la 026b, marca las que empeoran más de un 20 % y, si cambia, actualiza la recomendación.

### Pruebas y documentación

54. **Pruebas del arnés en la integración continua.** Las partes puras llevan pruebas unitarias que corren en la
    integración continua normal (Linux y Windows): las guardas 1 a 5 y 7, el reparto y el generador determinista (12, 16
    a 18), el respeto del aforo en el horario generado, el cálculo de metas y veredictos y el código de salida (28), el
    formato del informe sin datos prohibidos (27), la elección del archivo de k6 por sistema y arquitectura y la
    comprobación de su SHA-256 (29) y el método de dimensionamiento (49). Los escenarios de k6 pasan el
    lint, pero ni k6 ni ninguna corrida se ejecutan en `npm test` ni en la integración continua de cada push o PR.
55. **Workflow manual (026b, DR-6).** `.github/workflows/carga.yml` solo se dispara con `workflow_dispatch`, con
    PostgreSQL 16 de servicio, instala k6, corre `mixto-pico` con un perfil corto y, solo si hay una clase en curso en
    Lima (criterio 30), también `qr-pico`; sube `informe.md` e `informe.json` como artefacto. Un código 1 (metas sin
    cumplir) deja un aviso; cualquier otro código distinto de 0 hace fallar el trabajo (DT-35). No corre en push ni en PR.
56. **Guía.** `docs/guia-carga.md` (pensada primero para Windows) explica instalar k6, preparar la base de carga en Docker o
    en la nube, correr cada escenario, leer el informe y qué hacer con un hallazgo.

## Perfil de carga supuesto (P-3)

Supuestos, no reglas: ninguno está en los documentos de negocio. Bryan los confirma o los corrige en P-3.

| Supuesto | Valor propuesto |
| --- | --- |
| Academias y alumnos | 5 academias: 700, 500, 400, 250 y 150 alumnos activos (2 000) |
| Horario | Lunes a sábado, franjas de 08:00 a 19:00, 3 niveles; la tarde (16:00 a 19:00) concentra el 60 % |
| Alumnos en la franja pico | 15 % de los alumnos de la academia (105 en la de 700; unos 300 entre todas) |
| Llegadas a la franja | 80 % en los primeros 10 minutos de la clase; 20 % del minuto 10 al 30 (tarde) |
| Dispositivos de escaneo | 1 por academia; 2 en las de 400 o más alumnos; uno cada 3 s como mucho (ritmo humano) |
| Recepción | 1 PC por academia (2 en las de 400 o más), cada una con su sesión de secretaria |
| Renovaciones | El 100 % de los alumnos renueva cada mes; el 60 % en los últimos 3 días y los 2 primeros del mes; el día pico, el 20 % del mes; la hora pico, el 25 % del día |
| Medio de pago | 60 % Yape o transferencia (con comprobante y verificación), 40 % efectivo |
| Inscripciones nuevas | 10 % de los alumnos por mes (200), el 50 % con foto; el día pico, el 20 % |
| Panel del alumno o apoderado | El 30 % lo abre cada día; la hora pico (18:00 a 21:00) tiene el 25 %; 4 peticiones por visita |
| Entrenadores | Abren su horario, una clase y 2 fichas antes de cada clase |
| Multimedia | 1 foto por alumno por mes, subida por su entrenador en tandas al terminar la clase |
| Primer ingreso | La semana del lanzamiento entra el 100 % de los alumnos; hasta 30 por hora desde el wifi de una academia |

Con este perfil, la carga nominal total es baja (del orden de 1 a 5 peticiones por segundo en la hora pico). Por eso la
medición importa más por los **percentiles con carga mezclada** (QR mientras hay subidas, renovaciones y tareas), por los
**límites** (IP compartida, pool, tiempo de las tareas) y por la **capacidad** que da el estrés, que por la carga
nominal en sí.

## Escenarios y perfiles

| Escenario | Entrega | Perfil (resumen; el detalle de etapas va en el plan) |
| --- | --- | --- |
| `qr-nominal` | 026a | La franja pico: 80 % de sus alumnos en 10 min y 20 % en los 20 min siguientes, por los dispositivos del perfil |
| `qr-pico` | 026a | `qr-nominal` ×3 durante 10 min |
| `qr-spike` | 026a | Todos los alumnos de la franja pico de las 5 academias en 30 s (por ejemplo, tras un corte de red) |
| `salud` | 026a | `GET /api/salud`, `GET /api/sesion` y `GET /api/mi-academia`: costo de la RLS (criterio 45); corre fuera del horario de clases (DT-17) |
| `cobros` | 026b | La hora pico del día pico de renovaciones, ×1 y ×3 |
| `inscripciones` | 026b | El día pico de inscripciones concentrado en 1 hora, ×1 y ×3 |
| `subidas` | 026b | 1, 4, 8 y 16 subidas a la vez de cada tipo de imagen, con goteo de QR e ingresos |
| `paneles` | 026b | La hora pico del panel ×1 y ×3, más los entrenadores antes de la franja pico |
| `ingreso-masivo` | 026b | El primer ingreso de 2 000 alumnos en 1 hora, cada uno desde su IP |
| `misma-ip` | 026b | 30 ingresos en 1 minuto desde una IP; repetido con `X-Forwarded-For` distintos |
| `tareas` | 026b | Criterio 37 |
| `mixto-pico` | 026b | Todo lo anterior a la vez, ×1 y ×3 |
| `resistencia` | 026b | `mixto-pico` ×2 durante 30 minutos |
| `estres` | 026b | `mixto-pico` en escalones de 2 minutos hasta romper una meta |

## Metas (P-2)

Latencias medidas por k6 desde el cliente, contra la API en el mismo equipo (DT-49): no incluyen internet, la cámara ni
la pantalla, y son algo mayores que las que registra el servidor (el informe da las dos).

| Tipo (`tipo`) | Qué incluye | p95 | p99 |
| --- | --- | --- | --- |
| `qr` | `POST /api/asistencias/qr` | ≤ 300 ms | ≤ 1 000 ms |
| `lectura` | Paneles, listados, búsquedas, cotizaciones, caja actual | ≤ 500 ms | ≤ 1 500 ms |
| `escritura` | Cobro, renovación, aprobación, rechazo, envío del formulario, apertura de caja | ≤ 800 ms | ≤ 2 000 ms |
| `subida` | Comprobantes, fotos y multimedia (con `sharp`) | ≤ 3 000 ms | ≤ 6 000 ms |
| `ingreso` | Inicio de sesión y cambio de clave (argon2) | ≤ 1 000 ms | ≤ 2 000 ms |

Además: errores según el criterio 43; recursos orientativos a ×1 (retraso del event loop p99 ≤ 100 ms, RSS ≤ 512 MB, y
≤ 1 GB con subidas); y, para el dimensionamiento, una capacidad de al menos 5 veces la demanda ×3 (×15 del perfil) en el
servidor recomendado (DT-48).

## Casos límite

- La corrida cruza la medianoche de Lima: la caja abierta es de otro día y los cobros responden como manda la 006. El
  arnés no empieza un escenario con cobros si faltan menos de 45 minutos para las 00:00 de Lima (código 2).
- La corrida cruza el fin de mes de Lima: cambian el mes en curso y la ventana de renovación. El arnés no empieza si
  faltan menos de 2 horas para el fin de mes de Lima, salvo `tareas`, que no usa el reloj del sistema.
- Domingo: no hay clases sembradas; el escenario de QR no corre (criterio 30). Los demás sí.
- El servidor de la nube está en UTC: la franja, el día y el mes se calculan siempre en America/Lima.
- `--sin-sembrar` sobre una base ya usada: los alumnos escaneados hoy ya tienen asistencia y el escenario de QR daría
  repetidos. El arnés guarda en el manifiesto la fecha de la última corrida con QR y, si es hoy, exige sembrar de nuevo.
- En Mac, el rango de loopback no responde sin alias: los escenarios con muchas IPs terminan con código 2 y la guía dice
  cómo agregar los alias (los que no los necesitan sí corren).
- Una base de carga con datos de una versión anterior del esquema: `carga:preparar` la recrea siempre.
- Equipo con poca RAM: la siembra y las subidas pueden fallar por memoria; el informe registra la RAM del equipo y el
  error, y la corrida termina con código 2.

## Reglas de negocio aplicables

No se crean reglas. La siembra y los escenarios respetan las ya construidas: aforo (RN-11), una asistencia por día y el
marcado solo durante la clase (RN-14 a RN-16, D-11), la caja abierta para cobrar y el Yape que entra a la caja al
aprobarlo (RN-17, D-04), números de operación sin duplicados (RN-28), precios con IGV (D-03), el mismo DNI en dos
academias (D-28) y la matriz de permisos (sección 2.1): cada escenario usa el rol que corresponde a cada ruta.

## Contrato

- **Endpoints:** ninguno nuevo. Los escenarios usan los contratos de `packages/contratos/` tal como están.
- **Comandos nuevos:** `carga:preparar`, `carga:correr`, `carga:informe` y `carga:instalar-k6` (criterios 22 y 29), con
  los parámetros `--confirmar`,
  `--semilla`, `--ahora`, `--academias`, `--alumnos`, `--meses-historia`, `--pool`, `--hilos`, `--multiplicador`,
  `--sin-sembrar`, `--sin-compilar` y `--detalle`. La 026b agregó `--minutos` (DT-23), `--mes-anterior-abierto` (DT-29) y
  `--puerto` (DT-14), y el comando `carga:dimensionar`, que arma la sección «Dimensionamiento» (criterio 49) desde los
  `informe.json` de `mixto-pico` ×1 y ×3, `subidas` y `estres`, sin conectarse a ninguna base.
- **Variables nuevas de `.env` (solo del arnés, comentadas en `.env.example`):** `DATABASE_URL_CARGA` y
  `CARGA_HOSTS_PERMITIDOS`. La API no lee ninguna variable nueva.
- **Carpetas nuevas ignoradas por git:** `resultados-carga/` (corridas, manifiesto, imágenes de prueba y almacén de la API
  de carga) y `.herramientas/` (k6 descargado por `carga:instalar-k6`).
- **Permisos:** sin cambios.

## Cambios al modelo de datos

Ninguno.

## Fuera de alcance

- Corregir lo que se encuentre (criterio 52): cada arreglo es otra historia.
- Configurar `trust proxy`, elegir el hosting, el proveedor de archivos o el de correo (D-19, D-21).
- Alta disponibilidad, varias instancias de la API y balanceo (RNF-07): el informe solo anota que los contadores del
  límite y la cola de PDF son por instancia (PO-6).
- La web: el tiempo de carga de las pantallas y los archivos estáticos los sirve el hosting.
- La latencia de internet y de la cámara en RNF-02: se mide solo la parte del servidor.
- PDFs (carnet, ticket, cierre de caja) y videos: los PDFs tienen su propia cola con límite (006b); los videos llegan con la
  014b, que reutilizará este arnés.
- Pruebas de seguridad o de denegación de servicio: el estrés busca la capacidad, no ataca.

## Impacto en especificaciones anteriores

- Ninguna cambia. La 014b usará las cifras de `subidas` (F-2) y del disco para su diseño; F-4 (tiempo límite de escritura
  en el almacén) no se mide aquí porque el almacén de disco local no tiene red.
- `docs/arquitectura.md` (estructura de carpetas) y `CLAUDE.md` (si se quiere nombrar el arnés) los actualiza el
  orquestador o el documentador al cerrar, no el especificador.
- Hallazgo del código al especificar: la API no configura `trust proxy`, así que detrás del proxy del hosting toda la
  instalación comparte los límites de ingreso y de rutas públicas. Se abrió como historia aparte, la **027 · Límite de
  peticiones detrás del proxy** (decidido por Bryan el 11/12/2026); la 026 no lo resuelve, solo lo mide (criterios 36 y 44).

## Riesgos aceptados

- **Todo en un equipo.** k6, la API y PostgreSQL comparten CPU y memoria: las cifras absolutas son pesimistas y algo
  ruidosas. Se acepta porque el objetivo es el orden de magnitud y la capacidad relativa; el informe anota el CPU que usó
  k6 y el margen de capacidad (5 veces la demanda ×3, DT-48) cubre el error.
- **El contenedor de la nube no es el hosting.** Su CPU puede ser distinta o compartida. Se mitiga repitiendo en Windows
  (criterio 51) y en el runner de GitHub (criterio 55, DR-6), y anotando el modelo de CPU.
- **Docker Desktop en Windows** hace más lento el disco de PostgreSQL. Se anota en el informe de Windows y no se mezcla
  con el de la nube.
- **El perfil es una suposición** (P-3). Si Bryan lo cambia, el informe se rehace con `--multiplicador` sin volver a
  programar.

## Decisiones

- **DR-1 (decisión de Bryan, 11/12/2026): la herramienta es k6.** Es un binario de Go para Windows, Mac y Linux; no viene
  por npm ni se agrega a `package.json`: se instala aparte (criterio 29). Tiene escenarios con etapas y modelo de llegadas,
  una sesión por usuario virtual, cuerpos binarios (nuestras subidas no son multipart: van como cuerpo `image/jpeg` o
  `image/png`), `thresholds` p95 y p99 por etiqueta, resumen JSON, panel web exportable a HTML y `localIPs` para simular
  clientes distintos sin tocar el límite de peticiones. Alternativa descartada: autocannon (npm), que mide bien una sola
  ruta pero no tiene escenarios por etapas, sesiones por usuario ni umbrales por tipo de petición. Los escenarios van en
  JavaScript de k6 dentro del proyecto (`scripts/carga/k6/`); el lanzador, la siembra y el informe, en Node.

Decisiones de Bryan del 11/12/2026, que aprueban la propuesta de cada pregunta abierta tal como estaba escrita. Cada
DR-n resuelve la P-n del mismo número; las referencias a P-n que quedan en el texto remiten a su DR-n.

- **DR-2 (P-2): metas.** Valen la tabla «Metas», los errores del criterio 43 y la capacidad de al menos ×5 en el servidor
  recomendado. La meta dura es la del QR: p99 ≤ 1 s en el servidor, para dejar 1 s a la cámara y la red dentro de los 2 s
  de RNF-02. (En la 026c, DT-48 fija la lectura de «×5»: 5 veces la demanda ×3, o sea ×15 del perfil; y DT-49, que el
  p99 se juzga con la latencia de k6 desde el cliente, que es mayor que la del servidor.)
- **DR-3 (P-3): perfil de carga.** Valen los supuestos de la tabla «Perfil de carga supuesto» (15 % de alumnos en la
  franja pico, 1 o 2 dispositivos de escaneo y PCs de recepción por academia, 60 % Yape o transferencia y 40 % efectivo,
  hasta 30 primeros ingresos por hora desde el wifi de una academia).
- **DR-4 (P-4): tamaño y años de datos.** 5 academias de 700, 500, 400, 250 y 150 alumnos con 12 meses de historia, más
  una corrida extra con 3 academias (1 000, 600 y 400).
- **DR-5 (P-5): informe versionado.** Los datos crudos no se versionan (`resultados-carga/`, ignorada); el `informe.md`
  consolidado de cada entrega sí, en `specs/026-pruebas-de-carga/informes/`, sin datos de personas ni del equipo.
- **DR-6 (P-6): workflow manual.** Sí, en la 026b, solo con `workflow_dispatch`, con un perfil corto (unos 15 minutos) y
  el informe como artefacto; nunca en push ni en PR (criterio 55).
- **DR-7 (P-7): no se relaja el límite de peticiones.** La API de carga corre con la configuración de producción y sin
  variables nuevas (criterios 8 a 10); los clientes distintos se simulan con IPs de origen del rango de loopback
  (`localIPs` de k6). Relajarlo algún día sería otra historia, con una variable que la API solo acepte sobre una base
  terminada en `_carga`.
- **DR-8 (P-8): imágenes de prueba.** Tres, generadas por el arnés: foto de celular de 4000 × 3000 (12 MP) en JPEG de unos
  3,5 MB; peor caso de 7900 × 5000 (unos 39,5 MP) en JPEG de menos de 5 MB; y captura de Yape de 1080 × 2400 en PNG de
  alrededor de 1 MB.
- **DR-9 (P-9): medición en Windows.** Sí, `qr-pico` y `mixto-pico` en la PC de Bryan con PostgreSQL en Docker, una vez
  en la 026a y otra en la 026b; lo principal se mide en la nube. No bloquea el cierre de la 026a si la PC no está
  disponible ese día.
- **DR-10 (P-10): horario del escenario de QR.** Solo en horario de clases de Lima (08:00 a 19:40, de lunes a sábado), con
  la franja pico sembrada en la franja en curso (criterios 15 y 30), sin tocar el reloj de la API. Se descarta un desfase
  de reloj por variable, que cambiaría código de la ruta crítica.
- **DR-11 (P-11): resistencia y pico.** Resistencia de 30 minutos a ×2 y pico súbito de todos los alumnos de la franja en
  30 s. Una resistencia larga (por ejemplo, 4 horas) se correría una vez en la 026c si Bryan la pide.
- Las decisiones técnicas menores (DT-1 a DT-15) están en el plan, propuestas para que el orquestador las acepte. Las
  desviaciones de la 026a, aprobadas por el orquestador, actualizan DT-5, DT-6 y DT-12 y agregan DT-16 a DT-22; las
  observaciones H-1 a H-3 de la 026a están al final del plan.
- La 026b agrega DT-23 a DT-47 (en la tabla del plan): DT-23 a DT-35, propuestas en los commits de la implementación y
  ajustadas por las correcciones de la revisión; DT-36 a DT-41, de la primera corrección; DT-42, el nombre de las
  carpetas de resultados; DT-43, el QR opcional de los escenarios mixtos y de `subidas`; y DT-44 a DT-47, de la segunda
  corrección de la revisión: el calentamiento de cada escalón del estrés, cuándo cabe el QR opcional, las comprobaciones
  de `carga:dimensionar` y el tope de la multimedia que prepara `tareas`. Sus observaciones (H-4 a H-6), el
  dimensionamiento medido y las decisiones de Bryan sobre repetir con más alumnos y sobre H-4 están al final del plan.
- **Criterios ajustados al cerrar la 026b** (aprobado por el orquestador el 12/12/2026): la definición de «Carga
  nominal» (DT-23), el criterio 38 (DT-36, DT-37, DT-43, DT-44 y DT-45), el criterio 42 (DT-36, DT-37, DT-43 y la
  excepción de `subidas`, revisión B1), el criterio 55 (DT-35), la definición de «Corrida» (DT-42), el criterio 7 (los
  valores inventados de desarrollo de `carga.yml`, revisión B3), los criterios 30 y 34 (DT-45) y el criterio 49
  (DT-46).
- La 026c agrega DT-48 a DT-54 (en la tabla del plan), de la deuda del arnés de la 026b (T30, H-6): el margen de
  capacidad (DT-48), las latencias de k6 rotuladas como del cliente junto a las del servidor (DT-49), H-5 fuera del
  código de salida de `misma-ip` (DT-50), los tres motivos de una corrida sin QR (DT-51), lo pedido y lo hecho del QR con
  tope (DT-52), la CPU y la PSS de PostgreSQL (DT-53) y los archivos que prepara `tareas` (DT-54, ajusta DT-41 y DT-47).
- **Criterios ajustados en la 026c** (aceptado por el orquestador el 12/12/2026): 25 (DT-53), 26 (DT-52), 27 (DT-49,
  DT-53 y los avisos en la consola), 28 y 36 (DT-50), 38 (DT-51, DT-52 y los avisos de DT-36 en la consola), 42 (DT-49),
  45 (DT-49 y DT-53), 49 (DT-48 y DT-53), la tabla «Metas» (DT-48 y DT-49), los riesgos aceptados («Todo en un equipo»,
  DT-48) y la nota de DR-2.

## Preguntas abiertas

Ninguna pendiente. P-1 a P-11 las resolvió Bryan el 11/12/2026 (DR-1 a DR-11).
