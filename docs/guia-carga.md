# Pruebas de carga: cómo medir el servidor

Esta guía explica cómo medir si una sola instalación de AquaGestión aguanta unos 2 000 alumnos repartidos en 3 a 5
academias en sus horas pico, y cómo dimensionar el servidor con esas medidas (RNF-02: la lectura del QR y el check verde
en menos de 2 segundos). La elección del hosting (D-21) es de Bryan. La guía está pensada primero para Windows, con
PostgreSQL en Docker, y los comandos sirven igual en Mac y Linux. La especificación está en
[`specs/026-pruebas-de-carga/`](../specs/026-pruebas-de-carga/spec.md), y las cifras de cada entrega, en sus informes
(`specs/026-pruebas-de-carga/informes/`).

Qué mide y qué no: las latencias las mide k6 desde el cliente, en la misma máquina que la API y PostgreSQL. Incluyen el
tiempo de la API y de la base, el de la red local y el de k6. No incluyen la red de internet, la cámara ni la pantalla de
quien escanea. Por eso la meta del QR es un p95 de 300 ms y un p99 de 1 segundo: el resto de los 2 segundos de RNF-02 es
para la cámara, la red y la pantalla.

## Cómo funciona

- `npm run carga:preparar` recrea una base PostgreSQL dedicada (la de `DATABASE_URL_CARGA`), la migra y la llena con
  datos inventados: 5 academias con 700, 500, 400, 250 y 150 alumnos, y 12 meses de historia. Con la misma semilla
  (2026), las personas, los horarios y las asistencias salen iguales en cada siembra. La siembra también escribe los cupos por hora de cada academia (`cupos_por_hora`, desde la 038b), para que las inscripciones de la prueba tengan lugar en las horas abiertas.
- `npm run carga:correr` vuelve a sembrar (salvo `--sin-sembrar`), arranca una copia de la API de carga con
  `NODE_ENV=production` (los mismos límites por IP, la seguridad por academia y el rol sin privilegios que en producción),
  mide el proceso y PostgreSQL mientras k6 hace las peticiones, comprueba que lo escrito cuadra y escribe el informe.
- `npm run carga:informe` rehace el informe de una corrida a partir de sus datos crudos.
- `npm run carga:dimensionar` calcula el dimensionamiento del servidor (perfiles mínimo y recomendado) a partir de cuatro
  corridas de la 026b.
- `npm run carga:instalar-k6` instala k6, la herramienta que hace las peticiones.

## 1. Instalar k6

k6 no viene con el proyecto ni con npm. `carga:correr` nunca lo instala por su cuenta: si no lo encuentra, termina con
código 2 y dice cómo instalarlo. Lo busca primero en `.herramientas/k6/` (donde deja el binario `carga:instalar-k6`) y
después en el `PATH`.

| Sistema | Comando |
| --- | --- |
| Windows | `winget install k6 --source winget` (o `choco install k6`) |
| Mac | `brew install k6` |
| Linux | El paquete oficial de k6 o el binario, según la [página de instalación de k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) |
| Cualquiera | `npm run carga:instalar-k6` |

Después comprueba la instalación con `k6 version`. La versión mínima es la 1.0.0. Usa la 1.8.3: es la que se usó para
medir la 026a y la 026b, y la que instala `carga:instalar-k6`, así que las cifras son comparables.

`carga:instalar-k6` descarga la versión 1.8.3 desde las versiones publicadas de k6 en GitHub, elige el archivo según el
sistema y la arquitectura, comprueba su SHA-256 con el archivo de sumas de esa versión y lo descomprime con JavaScript
(sin `tar` ni `unzip`) en `.herramientas/k6/`, que git ignora. Si la suma no coincide, no deja nada y termina con código 2.

Si tu red usa un proxy y la descarga falla, activa el proxy de Node con `NODE_USE_ENV_PROXY=1` (requiere Node 22.21 o
más):

```powershell
$env:NODE_USE_ENV_PROXY = "1"; npm run carga:instalar-k6
```

```bash
NODE_USE_ENV_PROXY=1 npm run carga:instalar-k6
```

Si no quieres configurar el proxy, instala k6 con el gestor de paquetes de la tabla.

## 2. Preparar la base de carga

La base de carga es una base aparte, que se borra y se crea de nuevo en cada preparación. Ningún comando la toma de otro
sitio: solo usan `DATABASE_URL_CARGA`, y se niegan a usar la de desarrollo o la de pruebas.

En Windows, PostgreSQL corre en Docker, como en la [guía local](guia-local-windows.md) (paso 4):

```powershell
docker compose up -d
docker compose ps
```

Espera a que aparezca `(healthy)`. Después, en tu `.env` (copia de `.env.example`):

1. Descomenta `DATABASE_URL_CARGA` quitando el `#` del principio de su línea en `.env.example`. Usa el mismo usuario,
   servidor y puerto que `DATABASE_URL`, y una base cuyo nombre termina en `_carga` (por ejemplo `aquagestion_carga`).
   No hace falta crearla a mano: `carga:preparar` la crea.
2. Deja `CARGA_HOSTS_PERMITIDOS` vacía, o no la pongas. Solo hace falta si la base de carga está en otro servidor: en ese
   caso, agrega el nombre del servidor a la lista, separada por comas.
3. Comprueba que `DATABASE_URL_APP` está, con el rol `aquagestion_app` de la guía local. `carga:preparar` crea el rol si
   falta.

No escribas contraseñas en ningún documento ni en capturas: los valores salen del `.env`.

En la nube (las sesiones de Claude), PostgreSQL es el del contenedor y `.env.example` funciona tal cual: los pasos son los
mismos.

Si la base de carga ya existe y tiene datos que no son de carga, el comando se niega y no toca nada (guarda 5 de la
sección 3).

## 3. Las guardas

Antes de conectarse, cada comando que usa la base comprueba lo siguiente. Si algo falla, termina con código 2, nombra la
variable y el problema, y nunca muestra la URL ni la contraseña:

1. **Base dedicada.** `DATABASE_URL_CARGA` existe y es una URL `postgresql://` sin parámetros de conexión en la cadena de
   consulta (`user`, `host`, `port`, `dbname` y similares). Su base se llama con minúsculas, dígitos o guiones bajos, y
   termina en `_carga`. No puede ser la misma base (mismo servidor, puerto y nombre) que `DATABASE_URL` ni que
   `DATABASE_URL_PRUEBAS`.
2. **Servidor permitido.** El servidor es `127.0.0.1`, `localhost` o `::1`, o está en `CARGA_HOSTS_PERMITIDOS` (la
   comparación no distingue mayúsculas).
3. **Confirmación.** `carga:preparar` y `carga:correr` solo empiezan con `--confirmar <nombre de la base>`, escrito
   exactamente igual. Por ejemplo, `--confirmar aquagestion_carga`. Sin el nombre exacto no se conectan a nada.
4. **Nunca en producción.** Si `NODE_ENV` vale `production`, en una variable del sistema o en `.env`, ningún comando
   `carga:*` corre. La API de carga recibe `NODE_ENV=production`, pero solo en su proceso.
5. **Datos ajenos.** Si la base ya existe, solo puede tener academias cuyo nombre corto empiece por `carga-`, ningún
   superadmin y ninguna fila de tablas del negocio sin una academia `carga-`. Si encuentra otra cosa, dice cuántas filas y
   no modifica nada.

`carga:informe`, `carga:dimensionar` y `carga:instalar-k6` no usan la base: solo aplican la guarda 4, y no piden
confirmación.

## 4. Comandos

Todos se corren desde la raíz del proyecto, en PowerShell, cmd, la Terminal de Mac o una de Linux. En los ejemplos, la base
es `aquagestion_carga`; usa el nombre que tengas en `DATABASE_URL_CARGA`.

```
npm run carga:preparar -- --confirmar aquagestion_carga
```

Recrea la base, la migra, la siembra y comprueba el aislamiento entre academias. Muestra el tiempo de cada paso. En la
medición de la 026a, la preparación tardó 17,8 segundos.

| Opción de `carga:preparar` | Valor | Por defecto |
| --- | --- | --- |
| `--confirmar <base>` | Nombre exacto de la base de carga (obligatoria) | Ninguno |
| `--semilla <n>` | Entero de 0 a 4 294 967 295 | 2026 |
| `--ahora <fecha>` | Instante de referencia en ISO, por ejemplo `2026-12-11T09:30:00-05:00` (hora de Lima) | La hora actual |
| `--academias <n>` | De 3 a 5 | 5 |
| `--alumnos <n>` | De 100 a 10 000 (total de alumnos) | 2 000 |
| `--meses-historia <n>` | De 0 a 24 | 12 |
| `--mes-anterior-abierto` | Deja el mes anterior abierto en la siembra, para que el cierre de mes de `tareas` tenga trabajo | No |

```
npm run carga:correr -- qr-pico --confirmar aquagestion_carga
```

Siembra (salvo `--sin-sembrar`), compila si hace falta, arranca la API de carga, corre el escenario con k6, verifica lo
escrito y escribe el informe. Al terminar, dice dónde quedó el informe. Los escenarios de cada entrega están en la
sección 5.

| Opción de `carga:correr` | Qué hace | Por defecto |
| --- | --- | --- |
| `--confirmar <base>` | Nombre exacto de la base de carga (obligatoria) | Ninguno |
| `--sin-sembrar` | No vuelve a sembrar y usa la base tal como está | Siembra |
| `--sin-compilar` | No compila el backend ni los contratos, aunque el código sea más nuevo. Exige que exista `backend/dist/main.js` | Compila si hace falta |
| `--pool <n>` | Conexiones de la API a PostgreSQL (de 1 a 100) | 10 |
| `--hilos <n>` | Hilos de libuv de la API (de 1 a 1 024) | Sin fijar (4) |
| `--multiplicador <n>` | Escala la carga (mayor que 0 y hasta 20) | El del escenario: 1, salvo `qr-pico` (3) y `resistencia` (2) |
| `--minutos <n>` | Duración de la carga en minutos (de 1 a 240). No tiene efecto en `misma-ip`, `tareas` ni `salud` | El del escenario (sección 5) |
| `--puerto <n>` | Puerto de la API de carga (de 1 024 a 65 535) | 3100 |
| `--detalle` | Guarda cada petición en `detalle.json`. Ocupa mucho espacio | No |
| `--detras-de-proxy` | Solo con `misma-ip` (con otro escenario, código 2): la API de carga arranca con `PROXIES_DE_CONFIANZA=loopback` y k6 hace de proxy en loopback con `X-Forwarded-For`. Es lo único que cambia del entorno de la API; los límites siguen siendo los de producción. Sin la bandera, la variable va vacía | No |
| `--semilla`, `--ahora`, `--academias`, `--alumnos`, `--meses-historia`, `--mes-anterior-abierto` | Los de la siembra. Con `--sin-sembrar` no tienen efecto | Los de `carga:preparar` |

```
npm run carga:informe -- resultados-carga/<carpeta-de-la-corrida>
```

Rehace `informe.md` e `informe.json` de una corrida a partir de sus datos crudos. No escribe en la base y no pide
`--confirmar`.

```
npm run carga:dimensionar -- --mixto <carpeta> --mixto-x3 <carpeta> --subidas <carpeta> --estres <carpeta> --almacen <carpeta>
```

Calcula el dimensionamiento del servidor con cuatro corridas de la 026b: la demanda de la hora pico, el CPU por petición,
la memoria de la API, el tamaño de la base tras 12 meses y el de los archivos por año, y los perfiles mínimo y
recomendado. Escribe el resultado en la salida estándar (y en `--salida`, si lo das). No escribe en la base, no pide
confirmación y no corre con `NODE_ENV=production`.

| Opción de `carga:dimensionar` | Qué hace | Obligatoria |
| --- | --- | --- |
| `--mixto <carpeta>` | Corrida de `mixto-pico` con ×1 | Sí |
| `--mixto-x3 <carpeta>` | Corrida de `mixto-pico` con ×3 | Sí |
| `--subidas <carpeta>` | Corrida de `subidas` (de ella sale la memoria de la API) | Sí |
| `--estres <carpeta>` | Corrida de `estres` (de ella sale la capacidad) | Sí |
| `--almacen <carpeta>` | La carpeta `almacen` de una corrida de `subidas`, de donde sale el tamaño de los archivos | No; sin ella, el tamaño de los archivos no sale de una medición |
| `--tamano-12-meses-mb <n>` | Tamaño de la base tras 12 meses, en MB, a mano. Hace falta si ninguna corrida se sembró con `--meses-historia 12` | No |
| `--salida <archivo>` | Escribe el resultado también en ese archivo | No |

Termina con código 2 si una carpeta no es del escenario de su opción, o si `--mixto` o `--mixto-x3` no corrieron con ×1 o
×3. Avisa, en la salida de errores y en un bloque «Avisos de las corridas», de las corridas sin QR (su meta no se
verificó) y de una capacidad del estrés que es solo «al menos».

```
npm run carga:instalar-k6
```

Instala k6 en `.herramientas/k6/` (sección 1).

## 5. Escenarios

### Escenarios de la 026a

| Escenario | Qué hace | Cuándo corre | Duración |
| --- | --- | --- | --- |
| `salud` | Pide `GET /api/salud`, `GET /api/sesion` y `GET /api/mi-academia`, para medir lo que cuesta la seguridad por academia en cada transacción. No escribe nada | Cualquier día y hora | Unos 95 segundos |
| `qr-nominal` | Escanea a los alumnos de la franja pico con `POST /api/asistencias/qr`: el 80 % en los primeros 10 minutos de la clase y el 20 % en los 20 siguientes | Solo en horario de clases (ver abajo) | 30 minutos, si al arrancar quedan 33 minutos o más de franja |
| `qr-pico` | Lo mismo que `qr-nominal`, a ×3 durante 10 minutos | Solo en horario de clases | 10 minutos |
| `qr-spike` | Escanea a todos los alumnos de la franja pico de las academias en 30 segundos, como tras un corte de red | Solo en horario de clases | Unos 30 segundos |

Cada academia escanea desde sus dispositivos de recepción, que son las sesiones de sus secretarias: uno por academia, o dos
en las de 400 alumnos o más. En la primera fase de `qr-nominal` (el 80 %), cada dispositivo escanea como mucho un alumno
cada 3 segundos (ritmo humano); `qr-pico` y `qr-spike` no tienen ese tope. Algunos escaneos (5 %) repiten la clave de
idempotencia y esperan 200 con `repetida: true` (doble lectura), y un 2 % escanea el QR de un alumno con la mensualidad
vencida y espera el rechazo 409.

### Escenarios de la 026b

| Escenario | Qué hace | Duración por defecto | Multiplicador por defecto |
| --- | --- | --- | --- |
| `cobros` | Hora pico de renovaciones (unas 100 entre las academias) comprimida en `--minutos`: 60 % con comprobante (Yape o transferencia), aprobado desde la bandeja; 40 % en efectivo, y unos 5 % de rechazos. La secretaria de cada academia abre su caja. Al final, la verificación comprueba que la caja cuadre y que no haya duplicados | 10 min | ×1 |
| `inscripciones` | Día pico de inscripciones públicas (unas 40 por hora) en `--minutos`: el 50 % con foto y el 60 % con comprobante, cada una desde su propia IP, más las renovaciones de recepción. Nunca más inscritos que el cupo de la hora | 10 min | ×1 |
| `subidas` | Subidas a la vez de foto de celular, de la peor imagen (unos 40 megapíxeles) y de captura de Yape: 1, 4, 8 y 16 a la vez, con un tramo sin subidas como base. En paralelo, un goteo de ingresos (uno cada 2 segundos) y, si hay clase con tiempo, de QR. Mide cuánto frenan las subidas al ingreso y al QR | Unos 24 min (13 tramos) | ×1 |
| `paneles` | Hora pico de los paneles del alumno y del apoderado (unas 150 visitas por hora, 4 peticiones cada una) y de los entrenadores de la franja pico, en `--minutos`. Comprueba que cada panel sea del alumno que entró | 10 min | ×1 |
| `ingreso-masivo` | Ingreso de los alumnos (2 000 en la hora, comprimidos en `--minutos`), cada uno desde su IP; el 10 % tiene el cambio de clave pendiente. Mide sobre todo argon2 | 10 min | ×1 |
| `misma-ip` | Un solo usuario que sale por una sola IP. Directa (la API sin proxies de confianza): 30 ingresos con éxito en un minuto, 12 ingresos con clave equivocada con `X-Forwarded-For` distinta, 14 envíos del formulario público y 70 lecturas públicas. Con `--detras-de-proxy` (la API con `PROXIES_DE_CONFIANZA=loopback`, k6 hace de proxy): 30 ingresos con éxito desde una IP, 30 desde IP distintas, 12 con clave equivocada con una cabecera falsificada, 12 con clave equivocada desde IP distintas y 15 envíos del formulario. Compara cada fase con lo esperado (la tabla de «misma-ip: las fases y lo esperado», más abajo en esta sección) | Unos 1,5 min (fijo) | ×1 |
| `tareas` | Las tareas programadas con todas las academias (faltas, cierre de mes y limpieza de multimedia), medidas con la aplicación. No usa k6. Por defecto, el cierre de mes se mide con el día 1 del mes siguiente a las 00:05 de Lima | Corta | No aplica |
| `mixto-pico` | Todo lo de la hora pico a la vez, en un tramo: el QR (si hay clase con tiempo), los cobros y su verificación, las inscripciones, los paneles y las subidas | 10 min | ×1; con `--multiplicador 3`, ×3 |
| `resistencia` | Lo mismo que `mixto-pico`, a ×2 durante 30 minutos. Mide si la memoria y las conexiones crecen sin límite | 30 min | ×2 |
| `estres` | Lo mismo que `mixto-pico`, en escalones de 2 minutos a ×1, ×3, ×5, ×10, ×20, ×40, ×80 y ×160. Cada escalón corta en cuanto rompe una meta; la capacidad es el último escalón que cumplió todas | 16 min (8 escalones de 2 min) | ×1 (la escalera va de ×1 a ×160) |

**Qué usa cada escenario:**

- **Caja.** `cobros`, `inscripciones`, `subidas`, `mixto-pico`, `resistencia` y `estres` abren la caja de la secretaria de cada academia (desde la 030a, cada persona tiene su propia caja).
  Por eso tienen la regla de medianoche de la sección «Medianoche y fin de mes» más abajo.
- **IP propia.** `inscripciones`, `subidas`, `paneles`, `ingreso-masivo`, `mixto-pico`, `resistencia` y `estres` hacen que
  cada usuario virtual salga desde su propia dirección del rango de loopback `127.0.0.0/8` (con `K6_LOCAL_IPS`). El comando
  comprueba que el equipo acepte ese rango.
- **Gastan la siembra.** `cobros`, `inscripciones`, `subidas`, `ingreso-masivo`, `tareas`, `mixto-pico`, `resistencia` y
  `estres` cambian renovaciones, inscripciones o claves. Con `--sin-sembrar`, uno de estos escenarios no corre si otro de la
  lista ya usó la siembra: el comando lo dice («Esta siembra ya la usó…») y pide sembrar de nuevo.
- **QR.** `qr-nominal`, `qr-pico` y `qr-spike` siempre llevan QR. `subidas`, `mixto-pico`, `resistencia` y `estres` lo llevan
  solo si hay una clase en curso con tiempo (siguiente sección).

### misma-ip: las fases y lo esperado (027)

`misma-ip` corre con una sola siembra en dos variantes. Sin `--detras-de-proxy`, la API arranca sin `PROXIES_DE_CONFIANZA`,
como en la PC, y corren las fases D1 a D4. Con `--detras-de-proxy`, la API arranca con `PROXIES_DE_CONFIANZA=loopback`, k6
hace de proxy en loopback con `X-Forwarded-For`, y corren las fases P1 a P5. Los ingresos con clave equivocada usan DNI de 8
dígitos que empiezan por 0700 (no están en la siembra), así que no bloquean a ningún alumno sembrado.

| Fase | Qué hace | Esperado |
| --- | --- | --- |
| D1 | 30 ingresos con éxito en 60 s desde una IP, sin cabeceras | 30 × 200 |
| D2 | 12 ingresos con clave equivocada, cada uno con una `X-Forwarded-For` distinta (la cabecera se ignora) | 10 × 401 y 2 × 429 |
| D3 | 14 envíos del formulario público con cuerpo vacío | 10 × 400 y 4 × 429 |
| D4 | 70 lecturas públicas en 30 s | 60 × 200 y 10 × 429 |
| P1 | 30 ingresos con éxito en 60 s, todos con la misma `X-Forwarded-For` | 30 × 200 |
| P2 | 30 ingresos con éxito, cada uno con una `X-Forwarded-For` distinta | 30 × 200 |
| P3 | 12 ingresos con clave equivocada, con `X-Forwarded-For: <IP distinta falsificada>, <la misma IP real>` (lo de la izquierda lo pone el cliente) | 10 × 401 y 2 × 429 |
| P4 | 12 ingresos con clave equivocada, cada uno con una sola `X-Forwarded-For` distinta | 12 × 401 |
| P5 | 14 envíos del formulario desde una IP (límite 10 por hora) y uno desde otra | 11 × 400 y 4 × 429 |

El informe compara cada fase: por código, cuántas respuestas hubo y si coinciden con lo esperado. Si todas las fases de las
dos corridas coinciden, H-5 (la 026b: un wifi de academia que deja pasar 10 de 30 ingresos) queda resuelto por la 027. Si
alguna no coincide, es un hallazgo de gravedad alta que cuenta para el código de salida (1). Ninguna corrida puede tener
respuestas 5xx. La corrida en la nube de la 027 cumple las dos variantes, con código de salida 0, todas las fases coincidentes
y 0 respuestas 5xx: H-5 queda resuelto por la 027. Informe: [`specs/027-limite-peticiones-proxy/informes/2026-12-13-027-nube.md`](../specs/027-limite-peticiones-proxy/informes/2026-12-13-027-nube.md).

### QR opcional (DT-43 y DT-45)

`subidas`, `mixto-pico`, `resistencia` y `estres` llevan el QR solo si a la franja pico en curso le queda al menos la
duración de la corrida más 2 minutos. Si no, corren sin QR, y el informe dice que la meta del QR no se verificó en esa
corrida. La regla es conservadora a propósito: usa la duración de toda la corrida, no la del flujo de QR, que puede
terminar antes. Con la duración por defecto, la hora límite para arrancar con QR es esta (minuto de la hora de clase, en
hora de Lima):

| Escenario | Duración de la corrida | Franja necesaria con QR | Arrancar a más tardar a las |
| --- | --- | --- | --- |
| `mixto-pico` | 10 min | 12 min | hh:48 |
| `resistencia` | 30 min | 32 min | hh:28 |
| `estres` | 16 min (8 escalones de 2 min) | 18 min | hh:42 |
| `subidas` | 23 min 50 s | 26 min | hh:34 |

Con `--minutos` distinto, la cuenta cambia: siempre es la duración de la corrida más 2 minutos. Por ejemplo, una
`resistencia` que arranca a las 10:30 de Lima corre sin QR.

### Horario del QR

El QR solo se escanea durante la clase (RN-15). Las franjas van de las 08:00 a las 20:00 de Lima, de lunes a sábado, y el
domingo no hay clases. Por eso:

- Para sembrar, el comando debe empezar entre hh:00 y hh:40 de una hora de clase, porque la siembra necesita 20 minutos de
  franja por delante. Por ejemplo, entre las 09:00 y las 09:40.
- Para correr un escenario de QR, la franja pico sembrada tiene que ser la que está en curso y quedarle al menos 15
  minutos. Con `--sin-sembrar` se aplica la misma regla.
- Fuera de ese horario, el comando termina con código 2 y dice a qué hora de Lima puede correr.
- El arnés no adelanta ni atrasa el reloj de la API: usa la hora real.
- Una siembra ya usada por un escenario de QR no sirve para otro escenario de QR el mismo día, porque los alumnos ya tienen
  su asistencia. El comando lo dice («Esta siembra ya corrió un escenario de QR hoy») y pide sembrar de nuevo.
- `--ahora` cambia la franja que se siembra, pero los escenarios de QR comparan con la hora real. Para QR no lo uses.

**Llegada de `qr-nominal`.** Si al arrancar quedan menos de 33 minutos de franja, la llegada se comprime para caber en lo
que queda, y el informe lo marca en la tabla del entorno (compresión de la franja). Por eso conviene arrancar al principio
de la hora.

### Medianoche y fin de mes

Cuando después de hoy quedan menos de 7 días del mes, las renovaciones de la prueba piden el mes siguiente: con menos días,
parte de los horarios elegidos al azar ya no tiene clases y la API responde 409 `SIN_CLASES_EN_EL_MES`.

Los escenarios que abren la caja (`cobros`, `inscripciones`, `subidas`, `mixto-pico`, `resistencia` y `estres`) no arrancan,
con código 2, si:

- faltan menos de 45 minutos para la medianoche de Lima, porque la caja abierta sería de otro día («Faltan menos de 45
  minutos para la medianoche de Lima: la caja abierta sería de otro día. Corre más temprano.»);
- faltan menos de 2 horas para el fin de mes de Lima, porque cambiaría el mes en curso durante la corrida («Faltan menos de 2
  horas para el fin de mes de Lima: cambiaría el mes en curso. Corre otro día.»). Desde la 039c ya no hay ventana de
  renovación: lo que cambia al cerrar el mes es solo el mes en curso.

La regla vale para todos los escenarios de la lista, no solo para `estres`. Como `estres` dura más (16 minutos de escalones,
sin contar el arranque), es el que más se nota: conviene lanzarlo lejos de la medianoche.

### Cómo se simulan 2 núcleos

Para medir con 2 núcleos, la 026b usó `taskset` sobre los núcleos 0 y 1 para la API, k6 y PostgreSQL a la vez. Es
pesimista: k6 comparte esos núcleos con la API y con PostgreSQL. Las medidas con 4 núcleos son de la máquina completa, sin
`taskset`.

**En Linux.** `taskset` limita los núcleos de un proceso y de los que crea después:

```
taskset -c 0,1 npm run carga:correr -- mixto-pico --confirmar aquagestion_carga --multiplicador 3
```

La API y k6 son hijos del comando, así que heredan la limitación. PostgreSQL ya está corriendo y no hereda nada: hay que
fijar su proceso principal y sus procesos hijos (con `-a`, todos sus hilos):

```
taskset -a -p -c 0,1 <PID del proceso principal de PostgreSQL>
```

Comprueba con `taskset -p <PID>` que el proceso tiene `0,1` antes de medir.

**En Windows** no hay `taskset`. Docker puede limitar la CPU del contenedor de PostgreSQL (en Docker Desktop, en Settings >
Resources), pero el `docker-compose.yml` del proyecto no pone ningún límite, y ese límite solo afectaría a PostgreSQL: la
API y k6 corren fuera de Docker y seguirían con todos los núcleos. Por eso no es una simulación de 2 núcleos, y no se ha
probado en Windows.

### Flujo manual en GitHub

`.github/workflows/carga.yml` corre a mano (solo con `workflow_dispatch`, nunca en un `push` ni en un `pull_request`).
Corre `mixto-pico` con un perfil corto (de 100 a 2 000 alumnos y de 1 a 20 minutos; por defecto, 500 alumnos y 3 minutos)
y, si la hora lo permite, también `qr-pico`. Sube `informe.md` e `informe.json` como artefacto. Un código 1 deja un aviso;
cualquier otro código distinto de 0 hace fallar el trabajo.

## 6. Códigos de salida

| Comando | 0 | 1 | 2 |
| --- | --- | --- | --- |
| `carga:correr` | Todas las metas del escenario se cumplen | Hay un hallazgo que cuenta para el código (una meta incumplida o un error; ver la sección 7). El informe se escribe igual | La corrida no es válida: falla una guarda, la siembra no es válida, la API no arranca, falta k6 o es menor que 1.0.0, la hora o la caja no sirven para el escenario, o se interrumpió con Ctrl+C |
| `carga:preparar` | La base está lista | Un fallo inesperado, por ejemplo la migración | Una guarda o la siembra no son válidas |
| `carga:informe` | Todas las metas se cumplen | Alguna meta no se cumple | Faltan datos de la corrida o el informe llevaría datos que no puede llevar |
| `carga:dimensionar` | El dimensionamiento se calcula | No se usa: los errores generales salen con 2 | Una carpeta no es del escenario de su opción, falta una obligatoria, o una opción no sirve; también con `NODE_ENV=production` |
| `carga:instalar-k6` | k6 instalado y comprobado | Un fallo inesperado | Una guarda, o una descarga o una suma SHA-256 que no sirve (no se instala nada) |

En `estres`, romper una meta es lo esperado y no cuenta para el código: lo que se juzga es la capacidad. En `misma-ip` se
compara cada fase con lo esperado (historia 027): si todo coincide, H-5 queda como resuelto por la 027; si alguna fase
no coincide, es un hallazgo de gravedad alta que sí cuenta para el código (1). Se corre dos veces, directa y con
`--detras-de-proxy`, y ninguna corrida debe tener respuestas 5xx.

## 7. Cómo leer el informe

Cada corrida escribe `informe.md` (para leer) e `informe.json` (para procesar) en su carpeta. Sus secciones son:

- **Cabecera:** la fecha de inicio (en UTC) y el resultado, `cumple` o `no cumple`, con el número de hallazgos y el código
  de salida.
- **Entorno:** sistema, procesador, RAM, versiones de Node, PostgreSQL y k6, commit de git, pool, hilos, semilla, volumen,
  multiplicador, minutos de franja (y si se comprimió) y duración de k6. Compara siempre el entorno antes de comparar cifras.
- **Latencias por tipo:** para cada tipo de petición (`qr`, `lectura`, `ingreso`...), las peticiones, las peticiones por
  segundo, p50, p90, p95, p99 y máximo en milisegundos, medidos por k6 en el cliente. El porcentaje de respuestas que el
  escenario no esperaba, la meta y el veredicto. Debajo está el detalle por ruta.
- **Respuestas por código:** cuántas respuestas hubo de cada código, y las de 5xx, las de 429, los cruces entre academias y
  las comprobaciones de k6.
- **Recursos de la API:** CPU media y máxima (en % de un núcleo), memoria (RSS y heap) y retraso del event loop.
- **PostgreSQL:** conexiones máximas, bloqueos en espera, deadlocks, transacciones confirmadas y revertidas, y el tamaño de
  la base al inicio y al final. Si el usuario de la base no puede ver el estado de las conexiones, el informe lo dice. Si
  `pg_stat_statements` no está disponible, también lo dice.
- **Escrituras de la corrida:** por academia, las asistencias que creó la base frente a las que k6 contó como 201. Deben
  coincidir y no puede haber duplicados.
- **Secciones de la 026b:** la capacidad del estrés (el último escalón que cumple y el que rompe), las subidas en paralelo
  (el ingreso y el QR con 0, 1, 4, 8 y 16 subidas a la vez, frente al tramo base), los flujos que terminaron antes (los
  flujos con tope, como renovaciones o escaneos de la franja, que se agotaron antes del final), la IP compartida
  (`misma-ip`), el crecimiento en el tiempo (`resistencia`) y, en `tareas`, la duración por tarea y por academia.
- **Hallazgos:** cada meta incumplida, error inesperado o límite, numerado como H-1, H-2 y así. Cada uno trae el escenario,
  lo medido, la meta, la gravedad propuesta, la causa probable y el comando para reproducirlo.

**Metas.** Están en [`scripts/carga/metas.json`](../scripts/carga/metas.json). Son la única fuente: k6 las usa como umbrales
y el informe las usa para el veredicto. En milisegundos:

| Tipo (`tipo`) | Qué incluye | p95 | p99 |
| --- | --- | --- | --- |
| `qr` | `POST /api/asistencias/qr` | 300 | 1 000 |
| `lectura` | Paneles, listados, búsquedas, cotizaciones y la caja propia | 500 | 1 500 |
| `escritura` | Cobros, renovaciones, aprobaciones, rechazos, envío del formulario y apertura de caja | 800 | 2 000 |
| `subida` | Comprobantes, fotos y multimedia | 3 000 | 6 000 |
| `ingreso` | Inicio de sesión y cambio de clave | 1 000 | 2 000 |

Además, en todas las corridas: respuestas inesperadas de como mucho el 0,1 %, ninguna respuesta 5xx, ningún cruce entre
academias y ningún deadlock. Como referencia, sin cambiar el código de salida: retraso del event loop p99 de como mucho
100 ms y memoria RSS de como mucho 512 MB (1 024 MB con subidas).

**Qué cambia el veredicto:** las metas de latencia, las respuestas 5xx, las respuestas inesperadas por encima del 0,1 %, los
cruces entre academias, los deadlocks y las escrituras que no cuadran. El retraso del event loop, la memoria y los 429 se
anotan como hallazgos de gravedad media, pero no cambian el código de salida.

**Gravedad propuesta:** crítica para datos de otra academia en una respuesta; alta para las 5xx, los deadlocks, las
escrituras que no cuadran, los errores inesperados de 1 % o más y las latencias de más del doble de la meta; media para el
resto. El orquestador confirma la gravedad.

## 8. Dónde quedan los resultados

Todo queda en `resultados-carga/`, en la raíz del proyecto. Git la ignora.

- `resultados-carga/estado/`: la última siembra. `manifiesto.json` tiene las cuentas inventadas, sus claves de carga y el
  contenido de los QR de la franja: no lo subas ni lo compartas. `resumen.json` tiene solo cantidades.
- `resultados-carga/AAAAMMDD-HHmmssZ-<escenario>/`: una carpeta por corrida. El nombre usa la hora en UTC (la `Z`, con
  segundos); en Lima son cinco horas menos. Dentro están:
  - `informe.md` e `informe.json`: el informe. No lleva datos de personas, IPs, rutas, tokens ni URLs. El arnés no lo escribe
    si encuentra una URL, una IP, una ruta absoluta, un DNI, un token o el nombre del equipo o del usuario.
  - `parametros.json`, `k6-resumen.json`, `proceso.jsonl` (CPU, memoria y event loop de la API, cada segundo),
    `postgres.jsonl` (cada 2 segundos) y `api.log` (los registros de la API de carga).
  - `creados-k6.json` y `verificacion.json` (escenarios que escriben), `tareas.json` (solo `tareas`), `detalle.json` (solo
    con `--detalle`) y `almacen/` (el almacén de archivos de la API de carga).

Solo se versiona el `informe.md` consolidado de cada entrega, en `specs/026-pruebas-de-carga/informes/`, con el nombre del
criterio 50, `AAAA-MM-DD-<entrega>-<entorno>.md`, por ejemplo `2026-12-11-026a-nube.md`. Los datos crudos no se suben.

## 9. Correr en Windows

Esta es la medición que se hace en la PC con PostgreSQL en Docker. Tiene las mismas reglas de horario que en la nube: de
lunes a sábado, con el comando empezado entre hh:00 y hh:40 de una hora de clase (de 08:00 a 19:40, hora de Lima).

1. Abre Docker Desktop y espera a que diga *Engine running*. En la carpeta del proyecto, ejecuta `docker compose up -d` y
   `docker compose ps` hasta que aparezca `(healthy)`.
2. En `.env`, descomenta `DATABASE_URL_CARGA` (sección 2). Deja `CARGA_HOSTS_PERMITIDOS` vacía.
3. Instala k6 con `winget install k6 --source winget` (o con `npm run carga:instalar-k6`), abre una terminal nueva para que
   vea el `PATH` y comprueba con `k6 version`.
4. En la hora que toca, corre `qr-pico` y, después, `mixto-pico` con ×3:

   ```powershell
   npm run carga:correr -- qr-pico --confirmar aquagestion_carga
   npm run carga:correr -- mixto-pico --confirmar aquagestion_carga --multiplicador 3
   ```

   `mixto-pico` ×3 solo cuenta para la meta del QR si corre con una clase en curso y con 12 minutos de franja (sección 5).
   Los escenarios con IP propia necesitan el rango de loopback `127.0.0.0/8`. En Windows esto todavía no está comprobado
   (T12): si el comando dice que el equipo no lo acepta, anótalo y pásalo a la sesión de trabajo.

5. Mientras corre, no uses la PC para otra cosa pesada: k6, la API y PostgreSQL comparten CPU y memoria. Al terminar, mira
   la última línea: «Todas las metas del escenario se cumplen» o «Alguna meta del escenario no se cumple». El informe está
   en `resultados-carga/<carpeta>/informe.md`.
6. Pásale a la sesión de trabajo el `informe.md` de esa corrida. Se versiona en `specs/026-pruebas-de-carga/informes/` con
   el entorno `windows`, con el nombre del criterio 50 (`AAAA-MM-DD-<entrega>-windows.md`). Al versionarlo se anota que
   Docker Desktop hace más lento el disco de PostgreSQL, así que no se mezcla con el de la nube.

## 10. Si algo sale mal

| Mensaje (resumido) | Qué hacer |
| --- | --- |
| Falta `DATABASE_URL_CARGA` o no cumple las guardas | Revisa la línea de `.env` (sección 2) y la sección 3. |
| `NODE_ENV` es `production` | Quítalo del entorno, de la variable del sistema o de `.env`. |
| No se encontró k6, o es menor que 1.0.0 | Instala k6 (sección 1) y abre una terminal nueva. |
| El puerto 3100 está ocupado | Cierra lo que lo usa, o usa `--puerto` con otro número. |
| La hora no es válida para el escenario de QR | Espera a la franja siguiente. El mensaje dice a qué hora de Lima puede correr. |
| Faltan menos de 45 minutos para la medianoche de Lima | Corre más temprano (sección 5). |
| Faltan menos de 2 horas para el fin de mes de Lima | Corre otro día. |
| «Esta siembra ya la usó…» o «Esta siembra ya corrió un escenario de QR hoy» | Quita `--sin-sembrar` para sembrar de nuevo. |
| Falta `backend/dist/main.js` y se pidió `--sin-compilar` | Quita `--sin-compilar`, o compila el backend antes. |
| Este equipo no acepta direcciones del rango `127.0.0.0/8` | Ver «Qué usa cada escenario». En Mac, el mensaje sugiere un alias de loopback; no está probado en la 026b. En Windows está por comprobar (T12). |
| La base ya existe y tiene datos que no son de carga | Apunta `DATABASE_URL_CARGA` a la base de carga, o bórrala a mano si de verdad es desechable. El comando no borra nada. |
| La siembra no es válida | Mira la salida: dice qué paso falló. No se corre ningún escenario. |
| La API de carga no respondió `GET /api/salud` en 60 segundos | Mira `api.log` en la carpeta de la corrida. |
| `carga:dimensionar` termina con código 2 | La salida dice qué carpeta u opción no sirve. Cada carpeta tiene que ser de su escenario (sección 4). |
| La descarga de k6 falla | Tu red puede usar un proxy (sección 1). Si no, instala k6 con el gestor de paquetes. |
| La corrida se interrumpió con Ctrl+C | El arnés detiene la API, el muestreo y k6 antes de salir. Si ves algún `node` o `k6` sin cerrar, ciérralo. |

## 11. Qué hacer con un hallazgo

Un hallazgo es una meta incumplida, un error inesperado o un límite que el perfil supera. El informe lo numera (H-1, H-2) y
trae lo necesario para reproducirlo.

1. **Repítelo con el comando del informe**, que incluye la semilla y los parámetros, para confirmar que no fue ruido.
2. **Pásalo a la sesión que lleva la historia (el orquestador).** Ella confirma la gravedad.
3. **Cruce entre academias (`cruce_academia` mayor que 0):** avisa al responsable del producto antes de seguir. Es de ruta
   crítica (aislamiento entre academias, D-23).
4. **Crítico o alto:** se abre una historia nueva en [`specs/backlog.md`](../specs/backlog.md), con el número libre que
   toque.
5. **Medio o bajo:** se anota como deuda en la nota de la 026 del backlog.

**Nada se corrige dentro de la 026.** La 026 solo mide: no se cambian la API, el esquema, los contratos ni la web, y no se
tocan las metas para que una corrida pase. Las metas las fija la especificación.

## 12. Pruebas del arnés

Las partes puras del arnés tienen pruebas unitarias: las guardas, el generador de datos, las metas y los veredictos, el
informe, la elección y la comprobación de k6, la hora de Lima y el método de dimensionamiento. Corren con `npm run test:unit`
y, como el resto de las pruebas, en la integración continua. Los escenarios de k6 pasan el lint, pero no corren en `npm test`:
correr uno lleva minutos y necesita k6 y la base de carga.
