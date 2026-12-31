# Levantar Mybra Tech en tu PC con Windows

Esta guía es para la PC con Windows del responsable. Está escrita para alguien que no es experto: cada paso dice qué
escribir, qué debe aparecer y qué hacer si no aparece.

Al final tendrás la web abierta en `http://localhost:5173` con el mensaje **Sistema en línea**. PostgreSQL corre en
Docker, en tu PC, y solo es accesible desde tu PC.

## Antes de empezar

- Usa **PowerShell**: escribe `PowerShell` en el buscador de Windows y ábrelo. No necesitas ser administrador.
- Copia cada bloque de código, pégalo en PowerShell y pulsa Enter.
- Los comandos se ejecutan dentro de la carpeta del proyecto (`C:\proyectos\piscina`), salvo que se diga otra cosa.

## Requisitos (una sola vez)

| Programa         | Para qué sirve                              | Dónde conseguirlo                                           |
| ---------------- | ------------------------------------------- | ----------------------------------------------------------- |
| Git para Windows | Descargar el proyecto y traer sus cambios   | https://git-scm.com/download/win (opciones por defecto)     |
| Node.js 22       | Ejecutar la API y la web                    | Ver "Node.js 22, no la última" más abajo                    |
| Docker Desktop   | Ejecutar PostgreSQL                         | https://www.docker.com/products/docker-desktop/             |

### Node.js 22, no la última

El proyecto usa la rama 22 de Node.js, en la versión **22.22.3 o una más reciente de la 22**. La portada de
nodejs.org ofrece otra versión (por ejemplo, la 24 o la 26), y con esa `npm ci` se detiene.

1. Abre https://nodejs.org/dist/latest-v22.x/
2. Descarga el instalador de Windows de 64 bits de la versión 22 más alta: su nombre empieza por `node-v22.` y
   termina en `-x64.msi`.
3. Instálalo con las opciones por defecto.

Si ya tienes Node.js instalado con otra versión, desinstálalo primero desde *Configuración > Aplicaciones* y luego
instala la 22.

### Docker Desktop

Instálalo con las opciones por defecto. Si pide instalar WSL 2 o reiniciar la PC, acepta. Ábrelo y espera a que diga
que el motor está en ejecución (*Engine running*) antes de seguir. Si no arranca porque la virtualización está
desactivada, actívala en la BIOS (suele llamarse Intel VT-x o AMD-V).

Docker Desktop tiene que estar abierto cada vez que trabajes con la base de datos.

### Comprobar la instalación

Cierra PowerShell y ábrela otra vez (así lee las versiones nuevas) y ejecuta:

```powershell
git --version
node -v
docker --version
```

`node -v` debe mostrar una versión 22 igual o posterior a 22.22.3, por ejemplo `v22.22.3`. Si muestra otra cosa, revisa
"Node.js equivocado" en los problemas frecuentes.

## Primera vez

### Paso 1: descargar el proyecto

```powershell
New-Item -ItemType Directory -Force -Path C:\proyectos | Out-Null
cd C:\proyectos
git clone https://github.com/brayanAndy1996/piscina.git
cd piscina
```

`git clone` crea la carpeta `C:\proyectos\piscina` con todo el proyecto. La ruta es corta y sin espacios ni tildes, para
evitar problemas con las herramientas.

Si el proyecto ya está descargado, no lo vuelvas a clonar: entra a la carpeta y sigue con "Día a día".

Si `C:\proyectos\piscina` es una **unión de Windows** (un acceso creado con `mklink /J` que apunta a otra carpeta), los
comandos del proyecto funcionan igual, también los que se lanzan desde la unión. No hace falta cambiar nada.

### Paso 2: crear tu archivo de configuración

```powershell
Copy-Item .env.example .env
Test-Path .env
```

`Test-Path .env` debe responder `True`.

`.env` es tu configuración local. Los valores de `.env.example` ya funcionan con Docker, así que por ahora no cambies
nada. Git ignora `.env` a propósito: nunca lo subas a GitHub.

Si `.env` ya existe, no lo vuelvas a copiar: `Copy-Item` reemplaza el archivo y perderías tus cambios. Si tenías el
proyecto antes de la historia 001, ve a "Después de traer la historia 001" en lugar de copiarlo otra vez.

También puedes hacerlo con el Explorador de archivos: copia `.env.example`, pega la copia en la misma carpeta y cámbiale
el nombre a exactamente `.env`. Windows puede añadir "Copia de" al nombre; bórralo.

#### Cómo debe estar tu `.env`

- **Guárdalo en UTF-8**, con o sin BOM: se lee igual. Si lo editas con el Bloc de notas, guárdalo con codificación
  UTF-8. Si PowerShell lo guardó en UTF-16 (con `>` o con `Out-File` sin `-Encoding`), `env:completar` se niega y no
  escribe nada: ve a "`env:completar` dice que tu `.env` no está en UTF-8" en los problemas frecuentes.
- **Una variable por línea, con el formato `NOMBRE=valor`.** Escribe el nombre igual que en `.env.example`, en
  mayúsculas. En Windows, los nombres de las variables no distinguen mayúsculas (`PgPassword` y `PGPASSWORD` son la
  misma variable), así que una variable escrita de otra forma puede hacer que `env:completar` agregue de nuevo una que
  ya tenías.
- **No definas variables que empiecen con `DOTENV_`.**
- Los valores de `.env.example` son de ejemplo e inventados, para desarrollo. La contraseña de ejemplo del rol
  `aquagestion_app` nunca se usa en producción.

### Paso 3: instalar las dependencias

```powershell
npm ci
```

La primera vez tarda varios minutos y muestra muchas líneas: es normal. Ha terminado cuando vuelve a aparecer el
indicador `PS C:\proyectos\piscina>`. Si aparece un error, revisa "Problemas frecuentes".

Haz este paso antes de cualquier comando que lea tu `.env` (por ejemplo, `env:completar` o `db:preparar`): los scripts
leen el `.env` con el paquete `dotenv`, que se instala con `npm ci`.

### Paso 4: encender PostgreSQL

Comprueba que Docker Desktop está abierto y dice *Engine running*. Luego:

```powershell
docker compose up -d
docker compose ps
```

La primera vez Docker descarga la imagen de PostgreSQL 16, que puede tardar unos minutos. En la columna de estado de
`docker compose ps` debe aparecer `(healthy)`. Si aparece `starting`, espera unos segundos y repite
`docker compose ps`.

PostgreSQL tiene que usar un locale UTF-8 en sus bases. `docker-compose.yml` no lo fija: usa la imagen `postgres:16` sin
cambios, así que si una prueba de nombres con acentos falla, revisa "La base no está en UTF-8" en los problemas
frecuentes. No crees ni cambies una base a mano con locale `C` o `POSIX`: `npm run db:crear` no fija el locale y las bases
toman el del servidor.

### Paso 5: crear el rol y las bases de datos

```powershell
npm run db:preparar
```

Hace cuatro cosas, en este orden:

1. Crea el rol `aquagestion_app`, con el que la API se conecta a la base (ver `DATABASE_URL_APP` en tu `.env`), si no
   existe.
2. Crea las bases que falten: `aquagestion` (desarrollo) y `aquagestion_pruebas` (pruebas).
3. Aplica las migraciones a las dos bases.
4. Ejecuta la semilla. Crea, si no existen, las academias de ejemplo `delfines` ("Academia de Natación Los Delfines") y
   `tiburones` ("Club de Natación Tiburones"), el superadmin de desarrollo, con los datos `SUPERADMIN_*` de tu `.env`, los
   usuarios de ejemplo de cada academia (ver "Entrar como usuario de una academia") y el teléfono de ejemplo de `delfines`
   (ver "Probar la configuración de la academia"), y los planes y clases de ejemplo (ver "Probar planes y clases"), y el ajuste de monto de ejemplo de la solicitud `AQ-SM0001` (ver "Probar el cobro en efectivo, el ajuste y el ticket").

Es seguro repetir este comando: no borra nada.

### Paso 6: encender el sistema

```powershell
npm run dev
```

Se abren tres procesos, con los nombres `contratos`, `api` y `web`. Deja esta ventana abierta mientras trabajas. Para
detener todo, pulsa Ctrl+C en esa ventana. Si Windows pregunta `Terminar el trabajo por lotes (S/N)?`, responde `S`.

### Paso 7: ver el sistema

Abre el navegador y ve a **http://localhost:5173**. Debes ver el título **Mybra Tech** y, debajo, el estado
**Sistema en línea**, con un punto verde.

Si la página no abre con `localhost`, prueba con **http://127.0.0.1:5173**.

La página muestra uno de cuatro estados:

| Lo que muestra la web               | Qué significa                                    | Qué hacer                                                                 |
| ----------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| Comprobando el sistema…             | Todavía consulta a la API.                       | Espera unos segundos y recarga la página.                                 |
| Sistema en línea                    | La API y la base de datos responden.             | Nada: todo está bien.                                                     |
| Sin conexión con la base de datos   | La API responde, pero PostgreSQL no.             | Abre Docker Desktop y ejecuta `docker compose up -d`.                     |
| No se pudo contactar al servidor    | La web no alcanza la API.                        | Revisa la ventana de `npm run dev`; si se cerró, ejecútalo otra vez.      |

## Después de traer la historia 001

Si ya tenías el proyecto antes de la historia 001, no repitas "Primera vez". Haz estos pasos una vez, en la carpeta del
proyecto:

```powershell
git pull
npm ci
npm run env:completar
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` va antes de `env:completar`: el comando lee el `.env` con el paquete `dotenv`, que se instala con `npm ci`.
- `npm run env:completar` agrega a tu `.env` las variables nuevas que falten, desde `.env.example` (por ejemplo,
  `DATABASE_URL_APP`, `JWT_SECRETO` y `SUPERADMIN_CORREO`), sin tocar las que ya tienes. Dice cuáles agregó. Si no falta
  ninguna, lo dice y no cambia nada.
- `npm run db:preparar` crea el rol `aquagestion_app` que falte y aplica las migraciones nuevas a las dos bases.

Después, entra a la plataforma como se explica en la sección siguiente.

## Después de traer la historia 002

Si ya tenías el proyecto con la historia 001, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica las migraciones nuevas (la tabla de usuarios) a las dos bases, la de desarrollo y la de
  pruebas, y ejecuta la semilla. La semilla agrega los usuarios de ejemplo de la sección "Entrar como usuario de una
  academia". Si ya existen, no los duplica ni les cambia la contraseña. Sin este paso, esos usuarios no existen y el
  ingreso responde «DNI o contraseña incorrectos».
- La historia 002 no agrega variables a `.env`, así que `npm run env:completar` no hace falta.

## Después de traer la historia 003

Si ya tenías el proyecto con la historia 002, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La historia 003 no tiene migraciones ni variables nuevas en `.env`, así que `npm run env:completar` no hace falta.
- `npm run db:preparar` ejecuta la semilla, que agrega a `delfines` un teléfono de ejemplo (`+51 999 000 111`). Si la fila
  del teléfono ya existe, no la toca, aunque la hayas cambiado o quitado. Sin este paso, `delfines` no tiene teléfono.

## Después de traer la historia 004

Si ya tenías el proyecto con la historia 003, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` instala las dos librerías de fechas que agrega la 004 (`date-fns` y `@date-fns/tz`).
- `npm run db:preparar` crea las tablas de planes y clases, aplicando sus migraciones a las dos bases, la de desarrollo y la
  de pruebas, y ejecuta la semilla. Sin este paso no existen las tablas y las pantallas **Planes** y **Clases y horarios**
  dan error.
- La semilla agrega a `delfines` un segundo entrenador (Paula Fuentes Ibarra, DNI `10000005`, con la contraseña inicial
  igual a su DNI), dos planes y cinco clases de ejemplo. Repetirla no duplica nada (ver "Probar planes y clases").
- La historia 004 no agrega variables a `.env`, así que `npm run env:completar` no hace falta.

## Después de traer la historia 005a

Si ya tenías el proyecto con la historia 004, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica a las dos bases las migraciones de la 005a (las tablas de la inscripción y la regla del fin de
  mes) y ejecuta la semilla. La semilla agrega a `delfines` tres clases de Básico (martes, miércoles y jueves a las 18:00,
  con Paula Fuentes) y tres clientes con una solicitud de ejemplo (ver "Probar la inscripción pública"). Repetirla no
  duplica nada.
- Si `npm run db:preparar` se detiene en «Migrando la base de desarrollo» con el código 23514, tu base es de una versión
  anterior de esta rama. Mira "La migración `20261120190000_reserva_dentro_del_mes` falla con 23514", en "Problemas
  frecuentes": la solución es empezar de cero.
- La historia 005a no agrega variables a `.env`, así que `npm run env:completar` no hace falta.

## Después de traer la historia 005b

Si ya tenías el proyecto con la historia 005a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run dev
```

- `npm ci` instala `sharp`, la librería que recodifica las fotos. Sus binarios de Windows los instala como dependencias
  opcionales, así que no hay que compilar nada. Si la API no arranca con un error de sharp, mira "`npm ci` falla con sharp, o la
  API no arranca con «Could not load the "sharp" module»" en "Problemas frecuentes".
- La 005b no tiene migraciones ni cambia la semilla, así que `npm run db:preparar` no hace falta. Si ejecutas
  `npm run db:migrar`, dirá que no hay nada que aplicar.
- La 005b agrega `ALMACEN_DIRECTORIO` a `.env.example`, pero comentada. Por eso `npm run env:completar` no la agrega a tu `.env`,
  y no hace falta: si no está, las fotos se guardan en `backend\almacenamiento`, dentro de la carpeta del proyecto, que Git no
  sube. Si quieres otra carpeta, mira "Dónde se guardan las fotos".

## Después de traer la historia 006a

Si ya tenías el proyecto con la historia 005b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica la migración de la caja (`20261122120000_caja`), que crea sus tres tablas, y ejecuta la
  semilla, que agrega a `delfines` una caja cerrada de ejemplo (la de la secretaria; desde la 030a, también la del administrador,
  ver «Después de traer la historia 030a»). Si esa caja ya existe, no agrega nada, así que puedes
  repetirlo.
- La 006a no trae paquetes ni variables nuevas: `npm ci` y `npm run env:completar` no hacen falta.
- Si `npm run db:preparar` se detiene, lee el mensaje que muestra y vuelve a ejecutarlo.

## Después de traer la historia 006b

Si ya tenías el proyecto con la historia 006a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run dev
```

- `npm ci` instala `pdfkit`, la dependencia nueva que arma el PDF del cierre (y `@types/pdfkit`, para desarrollo).
- La 006b no trae migraciones ni variables nuevas: `npm run db:preparar`, `npm run db:migrar` y `npm run env:completar` no
  hacen falta, y la semilla no cambia.
- Si `npm ci` se detiene, lee el mensaje que muestra y vuelve a ejecutarlo.

## Después de traer la historia 007a

Si ya tenías el proyecto con la historia 006b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica a las dos bases las tres migraciones de la 007a: `20261124180000_estado_solicitud_confirmada` (el estado «Pago confirmado»), `20261124180100_pagos` (la tabla de pagos, con sus reglas y sus permisos) y `20261124190000_pagos_movimiento_confirmado` (la regla que liga cada pago confirmado con su ingreso de caja). Después ejecuta la semilla, que agrega el ajuste de monto de ejemplo de la solicitud `AQ-SM0001` (ver "Probar el cobro en efectivo, el ajuste y el ticket"). Repetirlo no duplica ni cambia nada.
- La 007a no trae paquetes ni variables nuevas: `npm ci` y `npm run env:completar` no hacen falta.
- Si `npm run db:preparar` se detiene con el código `23503`, tu base de desarrollo tiene un ingreso de caja de una prueba manual. Mira "La migración `20261124180100_pagos` falla con 23503", en "Problemas frecuentes".

## Después de traer la historia 007b

Si ya tenías el proyecto con la historia 007a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- La 007b no tiene migraciones, paquetes ni variables nuevas: `npm ci`, `npm run db:migrar` y `npm run env:completar` no hacen falta.
- `npm run db:preparar` ejecuta la semilla, que agrega a `delfines` un Yape pendiente de verificación para la solicitud `AQ-SM0003` (DNI `20000003`), su comprobante de ejemplo y los datos de pago de ejemplo (ver "Probar el pago con Yape o transferencia"). El comprobante es una imagen generada, y se guarda en la carpeta de `ALMACEN_DIRECTORIO`, por defecto `backend\almacenamiento`. Repetirlo no duplica nada, no vuelve a poner un dato de pago que hayas quitado y no cambia lo que hayas aprobado o rechazado.

## Después de traer la historia 008a

Si ya tenías el proyecto con la historia 007b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 008a tiene una migración nueva, `20261125180000_carnet_qr`, que agrega a los alumnos el token de su QR (`qr_token`, `qr_generado_en` y `qr_clave_idempotencia`). `npm run db:preparar` la aplica a las dos bases. A los alumnos que ya existían, la migración les da su QR en ese momento; los clientes no tienen QR hasta que pagan.
- `npm ci` instala la dependencia `qrcode` (y sus tipos) en el backend y en la web. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- La semilla no cambia: repetir `npm run db:preparar` no duplica nada ni cambia los QR que ya existen (ver "Probar el carnet y el QR").

## Después de traer la historia 008b

Si ya tenías el proyecto con la historia 008a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- La 008b no tiene migraciones, paquetes ni variables nuevos: `npm ci`, `npm run db:preparar` y `npm run env:completar` no hacen falta, y la semilla no cambia.
- `npm run dev` necesita PostgreSQL encendido. Si Docker Desktop estaba apagado, enciéndelo y ejecuta `docker compose up -d` antes (ver "Día a día").
- La cámara solo funciona en `localhost` o con HTTPS. En tu PC, abre la web con `http://localhost:5173` para usarla. Desde otro equipo o desde el celular, con la IP de la PC (por ejemplo, `http://192.168.x.x:5173`), el navegador no deja usarla: en ese caso, usa **Elegir un archivo**.

## Después de traer la historia 009a

Si ya tenías el proyecto con la historia 008b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 009a tiene una migración nueva, `20261125190000_asistencias`, que crea la tabla `asistencias` (cada marcado de entrada) y permite a la API descontar una clase de la matrícula. `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas.
- `npm ci` instala la dependencia `html5-qrcode` (2.3.8) en la web. La biblioteca solo se carga cuando enciendes la cámara.
- No hay variables nuevas, así que `npm run env:completar` no hace falta. La semilla no cambia: repetir `npm run db:preparar` no duplica nada (ver "Probar la asistencia").

## Después de traer la historia 009b

Si ya tenías el proyecto con la historia 009a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 009b tiene dos migraciones nuevas. `20261126120000_inasistencias` crea la tabla `inasistencias`, donde se guardan las faltas, y la regla de que una falta se cubre una sola vez. `20261126130000_inasistencias_unico_id` agrega un único que las demás tablas ya tienen. `npm run db:preparar` las aplica a las dos bases, la de desarrollo y la de pruebas.
- `npm ci` instala `@nestjs/schedule` en la API: es el planificador que registra las faltas cada 5 minutos. Sin ese paso, la API no encuentra el paquete y no arranca.
- **`TAREAS_PROGRAMADAS` en tu `.env`.** Decide si la API corre las tareas programadas: la de faltas y, desde la 010b, la del cierre de mes. Si no está en tu `.env`, vale `activas`, que es el valor por defecto: la API registra las faltas de las clases de ayer y de hoy cada 5 minutos, cierra el mes cada 15 minutos (los alumnos activos sin matrícula vigente de este mes pasan a vencidos, y las matrículas de meses anteriores se cierran), y hace las dos cosas una vez al encender `npm run dev`. No hace falta agregarla. La línea está comentada en `.env.example`, así que `npm run env:completar` no la agrega sola. Si no quieres que aparezcan faltas ni cambios de estado mientras pruebas, abre `.env` con `notepad .env` y agrega la línea `TAREAS_PROGRAMADAS=inactivas`: con ese valor, la API no registra faltas ni cierra el mes por su cuenta, y el registro posterior sigue funcionando. Otro valor impide arrancar la API, que dice que la variable debe ser `activas` o `inactivas`. No copies `.env.example` encima: borrarías tus cambios.

## Después de traer la historia 010a

Si ya tenías el proyecto con la historia 009b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- La 010a tiene una migración nueva, `20261126140000_renovaciones`, que agrega una regla a las matrículas: una renovación (una matrícula sin solicitud) no puede llevar vencimiento de reserva. `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas. Si se detiene con el código 23514 en esa migración, tu base tiene una matrícula sin solicitud con vencimiento de reserva, algo que solo puede venir de un cambio hecho a mano; la solución es empezar de cero (mira "Borrar la base de desarrollo y empezar de cero", en "Problemas frecuentes").
- No hay paquetes ni variables nuevas: `npm ci` y `npm run env:completar` no hacen falta. La semilla no cambia: repetir `npm run db:preparar` no duplica nada (ver "Probar la renovación de la mensualidad").

## Después de traer la historia 010c

Si ya tenías el proyecto con la historia 010b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- La 010c tiene dos migraciones nuevas. `20261127190000_cambio_horario` agrega a `matricula_clases` la columna `agregada_en`, con el momento en que entró cada clase, y da a la API permiso para borrar las clases que salen en un cambio de horario. `20261127200000_trigger_matricula_clases_bloqueo` ajusta el trigger que impide cambiar las clases de una matrícula cerrada. `npm run db:preparar` las aplica a las dos bases, la de desarrollo y la de pruebas.
- No hay paquetes ni variables nuevas: `npm ci` y `npm run env:completar` no hacen falta. La semilla no cambia: repetir `npm run db:preparar` no duplica nada (ver "Probar el cambio de horario").

## Después de traer la historia 010d

Si ya tenías el proyecto con la historia 010c, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 010d no tiene migraciones, así que `npm run db:preparar` no hace falta. La semilla no cambia.
- No hay paquetes ni variables nuevas: `npm ci` y `npm run env:completar` no hacen falta.
- Lo que cambia en la pantalla es el formulario de inscripción: ver "Probar la inscripción de uno o varios meses" (desde la 039c; antes, «Probar la inscripción al mes siguiente»).

## Después de traer la historia 011

Si ya tenías el proyecto con la historia 010d, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 011 tiene una migración nueva, `20261128100000_panel_alumno`, que agrega un índice único a `alumnos` (una cuenta, un alumno por academia). `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas.
- Hace falta `npm ci`: el paquete `e2e` declara ahora `pg`, `@node-rs/argon2` y `@types/pg`, y `package-lock.json` cambió. `npm ci` instala exactamente lo que dice el lock.
- No hay variables nuevas, así que `npm run env:completar` no hace falta. La semilla no cambia, y repetir `npm run db:preparar` no duplica nada.
- Lo que cambia en la pantalla es `/panel` para el alumno: ver "Probar el panel del alumno".

## Después de traer la historia 012

Si ya tenías el proyecto con la historia 011, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 012 no tiene migraciones, así que `npm run db:preparar` no hace falta. `package-lock.json` no cambió y no hay paquetes nuevos, así que `npm ci` tampoco. No hay variables nuevas, y la semilla no cambia.
- Lo que cambia en la pantalla: el entrenador ve **Mi horario** en el menú de **/panel**, y el administrador y la secretaria ven la sección **Ficha** en la página de cada alumno. Ver "Ver el panel del entrenador".

## Después de traer la historia 013

Si ya tenías el proyecto con la historia 012, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 013 tiene una migración nueva, `20261129120000_evaluaciones_nivel`, que crea las tablas `evaluaciones` y `solicitudes_cambio_nivel`. `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas, y corre la semilla, que no cambia.
- Hace falta `npm ci` aunque no haya paquetes nuevos: `schema.prisma` cambió, y el cliente de Prisma se genera al instalar (el `postinstall` del backend corre `prisma generate`). `package-lock.json` no cambió. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Lo que cambia en la pantalla: el entrenador ve la sección **Progreso** en la ficha de cada alumno, con **Evaluar {mes}** y **Recomendar cambio de nivel**; la secretaria y el administrador ven **Aprobaciones** en **/panel** (hasta la 041a se llamaba **Cambios de nivel**), y el alumno ve **Mi progreso** en su panel. Ver "Probar las evaluaciones".

## Después de traer la historia 014a

Si ya tenías el proyecto con la historia 013, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm ci
npm run db:preparar
npm run dev
```

- La 014a tiene una migración nueva, `20261130120000_multimedia`, que crea la tabla `multimedia` (las fotos) con sus tipos, y cambia `consentimientos` para que recepción pueda registrar la autorización de uso de imagen sin solicitud de inscripción. `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas, y corre la semilla, que no cambia: los alumnos de ejemplo no tienen autorización de uso de imagen (ver "Probar las fotos").
- Hace falta `npm ci` porque el paquete `e2e/` suma `sharp`, que genera la imagen de prueba de la E2E, y porque `schema.prisma` cambió (el cliente de Prisma se genera al instalar). No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Lo que cambió en la pantalla con la 014a: el entrenador ve **Fotos** en la ficha de sus alumnos; el alumno ve **Mis fotos** en **/panel**; la secretaria y el administrador ven **Uso de imagen** en la ficha de recepción, y el administrador ve además **Fotos**. La 041b cambia lo que ve cada uno: ver «Después de traer la historia 041b» y "Probar las fotos".

## Después de traer la historia 023b

Si ya tenías el proyecto con la historia 023a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- La 023b no tiene migraciones, paquetes ni variables nuevas: `npm ci`, `npm run db:migrar` y `npm run env:completar` no hacen falta.
- `npm run db:preparar` ejecuta la semilla, que agrega a `delfines` un WhatsApp de ejemplo para enviar comprobantes (`987000444`, inventado). **Solo lo agrega si la academia no tiene ninguno de los datos de pago de ejemplo.** Si tu base ya tenía los de la 007b, el WhatsApp no aparece al repetir la semilla: escríbelo tú en **Configuración** (ver "Probar el pago con Yape o transferencia") o empieza de cero (ver "Borrar la base de desarrollo y empezar de cero").
- Repetirlo no duplica nada ni cambia el WhatsApp que tengas o que hayas quitado, mientras quede algún dato de pago de la academia.

## Después de traer la historia 024

Si ya tenías el proyecto con la historia 023b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 024 no tiene migraciones, paquetes ni variables nuevas: `npm ci`, `npm run db:migrar`, `npm run db:preparar` y `npm run env:completar` no hacen falta.
- Los datos de ejemplo no cambian. Los pasos siguientes usan la academia `delfines`, con la semana de ejemplo que describe «Probar planes y clases».

Para probarlo, con `npm run dev` encendido:

1. Entra como administrador de `delfines` en http://localhost:5173/a/delfines/ingresar, con el DNI `10000001`, y pulsa **Clases y horarios**.
2. Pulsa **Nueva clase**. Elige **Nivel** Intermedio y marca en **Días** **Martes**, **Jueves** y **Sábado**. En **Bloque**, 09:00 a 10:00; en **Entrenador**, «Fuentes Ibarra, Paula», y en **Aforo (alumnos)**, `25` (hasta la 038b; desde ella, el formulario ya no pide aforo). El botón dice **Crear 3 clases**: púlsalo. Aparece «Se crearon 3 clases: Intermedio, martes, jueves y sábado de 09:00 a 10:00.» y la grilla muestra las tres a las 09:00, cada una en su día.
3. Prueba el todo o nada. Pulsa **Nueva clase** y elige **Nivel** Básico, marca **Martes** y después **Lunes**. En **Bloque**, 18:00 a 19:00; en **Entrenador**, «Fuentes Ibarra, Paula», y en **Aforo (alumnos)**, `25` (hasta la 038b). Pulsa **Crear 2 clases**: junto a **Días** aparece «El lunes ya hay una clase activa de ese nivel a esa hora. No se creó ninguna clase: quita ese día o cambia el nivel o la hora.». El martes también choca, pero se nombra el lunes, que es el primer día de la semana que choca. La grilla no muestra ninguna clase nueva, y el formulario conserva lo que escribiste.
4. Pulsa **Marcar todo** en **Días**: se marcan los siete días y el botón dice **Crear 7 clases**. Pulsa **Quitar todo** y después **Cancelar**: no se crea nada.
5. Pulsa en la grilla la clase Intermedio del **jueves** a las 09:00 y después **Editar clase**. Verás «Intermedio · Jueves de 09:00 a 10:00» y no hay casillas de **Días**. Quita la marca de **Clase activa** y pulsa **Guardar cambios**: esa clase aparece con la insignia **Inactiva**, y las del martes y del sábado siguen activas.

Si ya hiciste el paso 2 antes, sus clases existen y el sistema lo dice con un choque. Elige otro bloque, por ejemplo 10:00 a 11:00, o desactiva las clases de prueba y repite el paso.

## Después de traer la historia 025a

Si ya tenías el proyecto con la historia 024, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 025a no tiene migraciones, paquetes ni variables nuevas: `npm ci`, `npm run db:migrar`, `npm run db:preparar` y `npm run env:completar` no hacen falta.
- Los datos de ejemplo no cambian. Los pasos siguientes usan la academia `delfines`.
- La pantalla **Alumnos y carnets** del menú ahora se titula **Alumnos** y muestra la lista de todos los alumnos; antes solo buscaba. El menú sigue diciendo **Alumnos y carnets**.
- Lo que todavía no trae: el filtro por clase, **Ver alumnos (N)** en **Clases** y la asistencia de hoy del entrenador. Llegan con la 025b.

Para probarlo, con `npm run dev` encendido:

1. Entra como la secretaria de `delfines` en http://localhost:5173/a/delfines/ingresar, con el DNI `10000002`, y pulsa **Alumnos y carnets**. Arriba dice cuántos alumnos hay, y abajo ves la lista por apellidos, de 50 en 50. Ninguna fila muestra el DNI.
2. Busca sin tilde y en minúsculas: escribe `huaman` en **Buscar por DNI o nombre** y pulsa **Buscar**. Sale **Huamán Torres, Camila Sofía**, con «Nivel Básico» y la insignia **Vencido**. Escribe `camila huaman` y sale la misma alumna. Escribe `a` y pulsa **Buscar**: el campo dice «Escribe al menos 2 letras o los 8 dígitos del DNI.».
3. Busca por DNI: escribe `20000004` y pulsa **Buscar**. Sale solo Camila. Con `2000000` (sin el último dígito) no busca por DNI, así que no sale nadie. Pulsa **Quitar búsqueda** para volver a la lista completa.
4. Los clientes no salen. Escribe `20000001` (Valeria Andrea Mendoza Salas, que todavía es cliente) y pulsa **Buscar**: la lista dice «No hay alumnos que coincidan con la búsqueda y los filtros.». Confirma su pago de `AQ-SM0001` como en «Probar el carnet y el QR» (pasos 1 y 2), vuelve a pulsar **Buscar** y ya sale, con **Activo** y **Foto pendiente**.
5. Filtros: en **Estado**, elige **Vencido**: salen Camila, Andrea Flores Díaz y Bruno García León (las dos últimas son cuentas de ejemplo de la 043a; ver «Probar los avisos y el bloqueo de la cuenta»). En **Nivel**, elige **Básico**: Camila sigue. En **Mensualidad**, prueba los cinco valores (**Al día**, **Por vencer**, **Vencido**, **Pendiente de verificación** y **Sin mensualidad**) y mira quién queda en cada uno; sus significados están en «Los estados de la mensualidad», en la guía de uso. En **Foto**, elige **Con foto** o **Sin foto**. Con dos filtros a la vez, solo sale quien cumple los dos. **Quitar filtros** vuelve a **Todos** y deja la búsqueda.
6. Menú **Acciones**: en la fila de Camila, pulsa **Acciones**. Como administrador ves **Ver carnet**, **Agregar foto** o **Cambiar foto**, **Renovar** (no sale para un alumno inactivo), **Cambiar horario** y **Regenerar QR**, y debajo los enlaces a **Ficha**, **Progreso**, **Mensualidad**, **Uso de imagen**, **Fotos**, **Clases recuperables** y **Asistencia**. Como secretaria, no ves **Fotos**.
7. Elige **Ver carnet**: se abre el carnet con su QR, como en «Probar el carnet y el QR». Ciérralo.
8. Elige **Ficha** en el menú: se abre la página de Camila en su sección **Ficha**. Pulsa **← Volver a la lista de alumnos**: vuelves con los filtros, la búsqueda y la página que tenías.
9. Entra como el entrenador (`10000003`): no ves **Alumnos y carnets** en su menú. La lista es solo para la secretaria y el administrador (ver «Qué puede hacer cada rol» en la guía de uso).

## Después de traer la historia 028

Si ya tenías el proyecto con la historia 025a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 028 no tiene migraciones ni paquetes nuevos: `npm ci`, `npm run db:migrar` y `npm run db:preparar` no hacen falta.
- Tiene una variable nueva, `CORREO_PROVEEDOR`, que no hace falta poner: sin ella vale `ninguno` y tu `.env` sigue igual. `npm run env:completar` no la agrega, porque en `.env.example` está comentada (ver «El correo (CORREO_PROVEEDOR)»).
- Lo que cambia en la web: ya no se dice que llega un correo. El campo **Correo (opcional)** del formulario sigue, pero sin la ayuda «Si lo escribes, ahí te llega el enlace para seguir tu solicitud.». Al rechazar una renovación, el diálogo pide avisarle el motivo al alumno.

Para probarlo, con `npm run dev` encendido:

1. Abre http://localhost:5173/api/salud/correo en el navegador. Debe responder `{"activo":false}`: con el valor por defecto, la instalación no manda correos.
2. Abre la inscripción pública de `delfines` (ver «Probar la inscripción pública») y, en el paso de datos, mira el campo **Correo (opcional)**: no tiene la ayuda que decía que ahí llega el enlace.
3. Si tienes una renovación por verificar (ver «Probar la renovación de la mensualidad»), pulsa **Rechazar** en **Pagos por verificar**: el diálogo dice «La renovación queda cancelada y se libera el cupo. Avísale al alumno el motivo. Se puede registrar otra renovación del mismo mes.».
4. Si quieres ver el envío simulado, sigue «El correo (CORREO_PROVEEDOR)». Al terminar, quita la línea que agregaste o déjala en `ninguno`.

## Después de traer la historia 025b

Si ya tenías el proyecto (con la historia 025a o la 028), haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 025b no tiene migraciones, paquetes ni variables nuevas: `npm ci`, `npm run db:migrar`, `npm run db:preparar` y `npm run env:completar` no hacen falta. La semilla no cambia.
- Los datos de ejemplo no cambian. Los pasos siguientes usan la academia `delfines`.
- Lo que cambia en la web: en **Clases y horarios**, cada clase tiene **Ver alumnos (N)**. En **Alumnos**, el filtro **Clase** muestra la lista de una clase, con **Mes en curso** y **Mes siguiente**. En **Mi horario**, el entrenador ve **Asistencia de hoy**, solo en los días con clase.
- Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) corre `e2e/pruebas/lista-por-clase.spec.ts`, que siembra su propia academia por SQL y no usa los datos de la semilla.

Para probarlo, con `npm run dev` encendido. Los datos de ejemplo son del mes en que se corrió la semilla; si ese mes ya pasó, inscribe a alguien este mes (ver «Probar la inscripción pública») y pruébalo con esa persona.

1. Entra como el administrador (`10000001`) en http://localhost:5173/a/delfines/ingresar y pulsa **Clases y horarios**. Busca la clase de Básico de los lunes de 18:00 a 19:00 (la de Mario Castro Vega) y pulsa **Ver alumnos (N)**. Con la semilla recién hecha, N es 2: **Mendoza Salas, Valeria Andrea** (`AQ-SM0001`) y **Quispe Rojas, Mateo** (`AQ-SM0003`, con su Yape pendiente). Las dos salen con **Inscripción nueva** y **Pago pendiente**, y sin el menú **Acciones**.
2. Pulsa **Mes siguiente**. Con los datos de ejemplo, esa clase no tiene a nadie el mes que viene: dice «Esta clase no tiene alumnos en este mes.».
3. Entra como la secretaria (`10000002`) y pulsa **Alumnos y carnets** (la pantalla se titula **Alumnos**). En **Clase**, elige «Lunes 18:00 a 19:00 · Básico»: sale la misma lista, con el título de la clase arriba. **Quitar filtros** no quita la clase; para volver a la lista de todos, elige **Todas**.
4. Una inscripción nueva no tiene menú ni enlace a su ficha. **Ver en Solicitudes** lleva a **Solicitudes de inscripción**, donde está el Yape de `AQ-SM0003` (ver «Probar el pago con Yape o transferencia»). Si lo apruebas con tu caja abierta, Mateo pasa a ser alumno: su fila gana el menú **Acciones** y deja de tener **Inscripción nueva** y **Pago pendiente**.
5. Entra como Mario (`10000003`) y pulsa **Mi horario**. Si hoy es lunes, miércoles o viernes, verás **Asistencia de hoy** encima de la lista de tus clases. Con la semilla tal como viene, los clientes todavía no son alumnos para su horario, así que la clase dice «Esta clase no tiene alumnos este mes.».
6. Para ver una marca, hace falta un alumno vigente de la clase que haya marcado durante la clase: cobra en efectivo `AQ-SM0001` (ver «Probar el carnet y el QR», pasos 1 y 2) o aprueba el Yape del paso 4, y la secretaria registra su asistencia dentro del horario de la clase (ver «Probar la asistencia»). Después, como Mario, pulsa **Actualizar** en **Asistencia de hoy**: verás **Puntual · HH:MM** o **Tarde · HH:MM**, con la hora de llegada. Un alumno sin marca dice **Sin registro**; si la clase ya terminó y no marcó, la falta aparece cuando el sistema la registra.
7. Cambia de pestaña y vuelve a **Mi horario**: la asistencia se vuelve a pedir sola. Si no llega, verás el aviso «No pudimos cargar la asistencia de hoy.» y las listas se ven como siempre.

## Después de traer la historia 027

Si ya tenías el proyecto (con la historia 025b o la 028), haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run dev
```

- La 027 no tiene migraciones ni paquetes nuevos: `npm ci`, `npm run db:migrar` y `npm run db:preparar` no hacen falta. La semilla no cambia.
- Tiene una variable nueva, `PROXIES_DE_CONFIANZA`, que no hace falta poner: sin ella vale vacía, que es lo correcto en tu PC. La API usa la dirección de la conexión (127.0.0.1, porque la web pasa por Vite) y las cabeceras `X-Forwarded-For` no cambian nada. `npm run env:completar` no la agrega, porque en `.env.example` está comentada. Solo hace falta en el servidor, detrás de un proxy: ver [`docs/guia-despliegue-proxy.md`](guia-despliegue-proxy.md).
- Lo que cambia en la API: el límite del ingreso a una academia. Ahora son 60 peticiones por minuto y 10 fallos por minuto desde cada conexión, y un rechazo no alarga el bloqueo. En la web no cambia nada que se vea.

## Después de traer la historia 029

Si ya tenías el proyecto (con la historia 027 o la 028), haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 029 tiene dos migraciones nuevas. `20261218120000_grados_superiores` agrega a `grado_colegio` los valores «Superior técnico» y «Universidad». `20261218120100_contacto_emergencia_opcional` deja opcional el contacto de emergencia de la ficha médica: el nombre y el celular van juntos, o ninguno. Las fichas que ya existen tienen los dos datos, así que no cambia ninguna. `npm run db:preparar` las aplica a la base de desarrollo y a la de pruebas.
- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se regenera con la instalación.
- No hay variables ni paquetes nuevos: el `.env` sigue igual. La semilla no cambia, así que repetir `npm run db:preparar` no duplica nada.

Para probarlo, con `npm run dev` encendido:

1. El grado nuevo, el contacto opcional y el borrador de la inscripción: sigue «Probar la inscripción pública», pasos 2 y 8 a 11.
2. El cambio de nivel desde la ficha y desde la lista: sigue «Probar el cambio de nivel».
3. La recomendación que ya no se puede aprobar: sigue «Probar las evaluaciones», en «Otros casos».
4. «No registrado»: inscribe a una persona mayor de edad sin llenar el contacto de emergencia (paso 2 de «Probar la inscripción pública»), cóbrale la inscripción en efectivo (ver «Probar el cobro en efectivo, el ajuste y el ticket») y abre su ficha desde **Alumnos y carnets**. En **Datos médicos**, el contacto de emergencia dice «No registrado».

## Después de traer la historia 030a

La 030a cambia la caja de la 006a: cada persona abre su propia caja, la reapertura desaparece y el administrador corrige con
un ajuste. Tiene dos migraciones nuevas: `20261219120000_concepto_ajuste` (el concepto `AJUSTE`) y
`20261219120100_caja_por_turnos` (la caja de cada persona y sin reapertura).

- Antes de actualizar, cierra la caja abierta que haya, si la hay. Después de la 030a, cada persona cobra con su propia caja,
  y una caja abierta de antes mezclaría los movimientos de varias personas hasta su cierre.
- Con la base de desarrollo encendida, ejecuta `npm run db:preparar`. Aplica las dos migraciones a las dos bases y después
  corre la semilla.
- `npm ci` no hace falta: no hay paquetes nuevos ni variables nuevas en el `.env`.
- La semilla agrega a `delfines` una caja cerrada de hoy del administrador, con un ajuste de S/ 20.00 que corrige la caja de
  la secretaria del 2 de noviembre de 2026. Repetir la semilla no duplica nada, y no deja ninguna caja abierta.
- Para probar la caja nueva, sigue "Probar la caja del día" y "Probar dos cajas a la vez".

## Después de traer la historia 031a

La 031a agrega la vigencia a las clases. Tiene dos migraciones nuevas: `20261219130000_vigencia_clases` (las columnas, la
regla de los meses y el trigger de las matrículas) y `20261219140000_vigencia_clases_sin_zona` (la regla de los meses sin
depender de la zona horaria).

Si ya tenías el proyecto con la historia 030b, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se regenera con la instalación.
- `npm run db:preparar` aplica las dos migraciones a la base de desarrollo y a la de pruebas, y después corre la semilla.
  Repetirla no duplica nada.
- No hay variables ni paquetes nuevos: el `.env` sigue igual. La semilla no cambia: las clases de ejemplo no tienen
  vigencia y se dictan todo el año, como antes.

Para probarlo, sigue «Probar la vigencia de las clases».

## Después de traer la historia 031b

La 031b agrega la apertura anticipada del mes siguiente. Tiene una migración nueva, `20261220120000_aperturas_inscripcion`,
que crea la tabla `aperturas_inscripcion`: una fila por academia y mes, con la fecha desde la que se abre la inscripción de
ese mes.

Si ya tenías el proyecto con la historia 031a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se regenera con la instalación.
- `npm run db:preparar` aplica la migración a la base de desarrollo y a la de pruebas, y vuelve a revisar los permisos del rol
  de la API, que ahora incluyen la tabla nueva. Después corre la semilla. Repetirla no duplica nada.
- No hay variables ni paquetes nuevos: el `.env` sigue igual. La semilla no cambia, y las academias de ejemplo empiezan sin
  apertura: todo se ve como antes hasta que abras un mes.

Para probarlo, sigue «Probar la inscripción anticipada», que la 039c quita: desde la 039c no hay apertura que probar (ver «Después de traer la historia 039c»).

## Después de traer la historia 037a

La 037a es la primera entrega del lote de ajustes del 21 y 22/12/2026 (037, D-43). Cambia el botón de inscripción del ingreso,
la ficha médica (opcional, salvo el contacto de un menor), la eliminación de planes y la descarga de «Mis fotos». Tiene dos
migraciones nuevas: `20261222120000_ficha_medica_opcional` (el tipo de sangre puede quedar vacío) y
`20261222120100_eliminar_planes` (la API puede borrar planes de su academia).

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:migrar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y porque `frontend/` suma un paquete nuevo, `fflate`, que arma el ZIP de
  las fotos en el navegador.
- `npm run db:migrar` aplica las dos migraciones a la base de desarrollo. Las pruebas de integración aplican las migraciones a
  su propia base al correrse, así que no hace falta más.
- No hay variables nuevas en el `.env`, y la semilla no cambia.

Para probarlo, con `npm run dev` encendido:

1. **Botón de inscripción.** Abre **http://localhost:5173/a/delfines/ingresar**. Debajo de los dos textos de ayuda hay una
   línea, «¿Todavía no eres alumno?» y el botón **Inscripción**, que lleva a **http://localhost:5173/a/delfines/inscripcion**.
   En la dirección de una academia que no existe, la página no muestra el botón.
2. **Título del paso.** El primer paso de la inscripción se llama **Datos personales del alumno**, en el título y en el
   indicador de pasos de arriba.
3. **Comentario de hermanos.** En **Resumen y confirmación**, debajo de **Monto a pagar**, dice «¿Inscribes a hermanos? Para el
   descuento por hermanos, comunícate con la academia al …» con el teléfono de la academia, o «… acércate a la academia.» si no
   tiene teléfono. El sistema no calcula ese descuento.
4. **Ficha médica opcional.** En **Ficha médica**, **Tipo de sangre (opcional)** empieza en **Sin indicar**, y puedes avanzar sin
   elegirlo; **No sé** es otra respuesta. Para una persona mayor de edad, el contacto de emergencia es opcional. Para un menor
   (una fecha de nacimiento de menos de 18 años y un DNI que no esté en `delfines`, por ejemplo `30000003`), el orden es
   **Datos personales del alumno**, **Apoderado** y **Ficha médica**, y el contacto es obligatorio: marca **Es el apoderado**
   para usar los datos del apoderado, o escribe otro contacto. Sin contacto no avanza, y dice «Para un menor de edad, el contacto
   de emergencia es obligatorio. Puedes usar los datos del apoderado.». Prueba también **Saltar este paso**, junto a
   **Siguiente**: si escribiste algo en la ficha, pide confirmar con «Se borrará lo que escribiste en la ficha médica.», y
   después pasa al paso siguiente con la ficha vacía (a un menor le marca **Es el apoderado**). Con la inscripción cobrada (ver
   «Probar el cobro en efectivo, el ajuste y el ticket»), su ficha en **Alumnos y carnets** dice «No registrado» en
   **Tipo de sangre** si no lo indicó, y «No sé» si eligió esa opción.
5. **Eliminar un plan.** En **Planes**, el plan que creaste en «Probar planes y clases» (**Plan de prueba**, sin alumnos) tiene el
   botón **Eliminar**. Pide confirmar con «¿Eliminar el plan Plan de prueba? Solo se elimina un plan que nunca tuvo alumnos. No se
   puede deshacer.», y al confirmar la página dice «Plan «Plan de prueba» eliminado.». Un plan que ya tuvo alumnos responde
   «Este plan tiene o tuvo alumnos: no se puede eliminar. Desactívalo para que no se ofrezca más.», y ofrece **Desactivar** si
   está activo.
6. **Descargar mis fotos.** Entra como Valeria (DNI `20000001`) y abre **Mis fotos**, después de «Probar las fotos». Abre una foto
   y pulsa **Descargar**: el navegador la guarda como `foto-AAAA-MM-DD-HHMM.jpg`, con la fecha y la hora de Lima. Con al menos una
   foto, **Descargar todas (n)** arma `mis-fotos.zip` en el navegador: muestra «Preparando 1 de n…», puedes pulsar **Cancelar**, y
   el ZIP tiene una carpeta por mes (`AAAA-MM`). Si una foto se borró después de cargar la lista, el ZIP la deja fuera y avisa
   «No se pudo incluir 1 foto(s): puede que las hayan borrado.». Sin fotos no hay botón.

## Después de traer la historia 037b

La 037b es la segunda entrega del lote de ajustes del 21 y 22/12/2026 (037, D-43). Cambia el orden de la confirmación y del
seguimiento (el WhatsApp va arriba), el WhatsApp de respaldo (si la academia no tiene uno para comprobantes, el botón usa su
teléfono cuando es un celular) y agrega el QR de Yape: la academia lo sube en **Configuración**, y lo ven quien paga y recepción.
Tiene una migración nueva, `20261222120200_qr_yape` (la tabla del QR). Con la 037a, el lote suma tres migraciones.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica la migración a la base de desarrollo y a la de pruebas, y después corre la semilla, que agrega el
  QR de ejemplo de `delfines`. Úsalo en lugar de `npm run db:migrar`, que no corre la semilla.
- Si no hiciste los pasos de la 037a, haz también `npm ci`. La 037b no trae paquetes ni variables nuevas.
- El QR de ejemplo se agrega solo si la academia nunca tuvo una fila de QR: si lo quitaste o lo cambiaste, repetir el comando no
  lo vuelve a poner.

Para probarlo, con `npm run dev` encendido:

1. **QR de ejemplo.** Entra como administrador de `delfines` en **http://localhost:5173/a/delfines/ingresar**, con el DNI
   `10000001`, y abre **Configuración**. Debajo del formulario, la sección **QR de Yape** dice «QR actual: 600 × 600 píxeles.» y
   muestra el código de ejemplo, que dice que no es un QR de pago.
2. **Subir uno.** En **QR de Yape**, pulsa **Elegir imagen** y elige un QR en JPG o PNG, de hasta 5 MB y de al menos 100 × 100
   píxeles. El sistema no lee el QR: revisa la vista previa («Comprueba que sea el QR correcto») y pulsa **Guardar QR**. Aparece
   «QR guardado.».
3. **Quitarlo.** Pulsa **Quitar QR** y confirma con **Quitar** en «¿Quitar el QR de Yape?». Aparece «QR quitado.», y quienes paguen
   verán solo el número de Yape. Sube otro QR para seguir con los pasos siguientes.
4. **Recepción.** Entra como la secretaria (`10000002`) y abre **Solicitudes de inscripción**. En una tarjeta **Pendiente de
   pago**, pulsa **Registrar el Yape o la transferencia** y elige **Yape** en **Método de pago**: aparece **Mostrar QR de Yape**,
   que abre el QR a pantalla completa; **Cerrar el QR** vuelve al diálogo. Con efectivo o transferencia no aparece. El mismo botón
   está en **Renovar la mensualidad** y en **Cobrar la clase particular**, con Yape elegido.
5. **Confirmación.** Inscribe a una persona nueva desde el formulario público (ver "Probar la inscripción pública"). En la
   confirmación, el orden es: el WhatsApp, **Paga con Yape o transferencia** (con el QR, el número y la transferencia), el monto, la
   reserva, el código y el enlace. **Guardar imagen del QR** baja el PNG, para pagar desde la galería del mismo celular.
6. **Seguimiento.** Pulsa **Ver el seguimiento de mi solicitud**. Arriba está el bloque de WhatsApp, después el Yape con su QR, y el
   formulario **Pagar con Yape o transferencia** va al final. Si quitas el QR (paso 3) y vuelves a abrirlo, queda solo el número de
   Yape.
7. **WhatsApp de respaldo.** En **Configuración**, deja vacío el **WhatsApp de la academia para enviar comprobantes**, pon como
   **Teléfono de la academia** un celular (por ejemplo `+51 987 654 321`) y guarda. En el seguimiento, el botón dice **Escribir por
   WhatsApp al 987654321**. Con un fijo (por ejemplo `(01) 234 5678`), no hay botón y la página dice «¿Dudas o ya pagaste? Llama a
   la academia al (01) 234 5678.». Al terminar, vuelve a poner los datos que quieras.

## Después de traer la historia 040

La 040 cambia el cierre de caja (D-43, punto 17): quien cierra cuenta el efectivo por monedas y billetes, declara el Yape y la
transferencia que entraron a su caja, y escribe quién recibe el efectivo. La caja cuadra solo si cuadran los tres métodos.
Tiene una migración nueva, `20261223051812_cierre_por_metodo`, que agrega a los cierres las columnas del desglose y de los
tres métodos.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- **Antes de actualizar, cierra la caja abierta que haya, si la hay.** Desde la 040, el efectivo va de diez en diez céntimos. Una
  caja abierta antes con céntimos sueltos (por ejemplo, un monto inicial de 12.35) sale con una diferencia de céntimos al
  cerrarla, que hay que explicar en la observación. Cerrarla antes evita ese caso.
- `npm run db:preparar` aplica la migración a la base de desarrollo y a la de pruebas, y después corre la semilla, que solo agrega
  lo que falta. Los cierres de ejemplo que ya tenías se completan: su desglose usa los billetes más grandes posibles y «Efectivo
  recibido por» dice «Sin registro». Si alguno tenía céntimos sueltos, se baja al múltiplo de 0.10 y se le anota «Ajustado al
  actualizar el sistema».
- Hace falta `npm ci` aunque no haya paquetes nuevos: `schema.prisma` cambió, y el cliente de Prisma se genera al instalar. No hay
  variables nuevas en el `.env`, así que `npm run env:completar` no hace falta.
- Para probarlo, sigue "Probar la caja del día" y "Probar los pagos a entrenadores".

## Después de traer la historia 042

La 042 permite que la secretaria y el administrador corrijan los datos personales, la ficha médica y el apoderado de un alumno, y que cambien su DNI, que es su usuario de ingreso. Tiene una migración nueva, `20261223054940_edicion_datos_alumno`. Da a la API el permiso de cambiar el DNI y los nombres de la cuenta de un alumno, con dos reglas que lo limitan, y crea la tabla donde se guardan los valores anteriores y nuevos de cada edición: la aplicación los escribe, pero no puede leerlos.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se regenera con la instalación. La 042 no trae paquetes nuevos.
- `npm run db:preparar` aplica la migración `20261223054940_edicion_datos_alumno` a la base de desarrollo y a la de pruebas, y después corre la semilla, que no cambia en esta historia. Si todavía no aplicaste las migraciones de la 037a y la 037b, también se aplican, en orden. Repetirlo no duplica nada.
- No hay variables nuevas en el `.env`.

Para probarlo, con `npm run dev` encendido. Si todavía no cobraste en efectivo a **AQ-SM0001** (ver «Probar el cobro en efectivo, el ajuste y el ticket»), hazlo primero: así Valeria Andrea Mendoza Salas (DNI `20000001`) es alumna y tiene su usuario. Para entrar como Valeria, usa una **ventana privada** del navegador, para que tu sesión de secretaria no se cierre.

1. **Abrir la ficha.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. Abre **Alumnos y carnets**, busca `20000001` y abre a Valeria. En la sección **Ficha**, pulsa **Editar datos**, arriba a la derecha. Hay dos bloques, **Datos personales** y **Ficha médica**. No hay apoderado, porque es mayor de edad.
2. **Su contraseña.** En la ventana privada, entra con `20000001` como usuario y como contraseña. El sistema le pide cambiarla: en **Contraseña actual** escribe `20000001` y en la nueva, `valeria2026`. Déjala en su panel.
3. **Un dato médico.** Como secretaria, en **Editar datos**, escribe `Polvo` en **Alergias (opcional)** y pulsa **Guardar cambios**. Aparece **Se guardaron los cambios.** y, en **Datos médicos** de la ficha, «Alergias: Polvo».
4. **Cambiar el DNI.** Vuelve a **Editar datos**, cambia **DNI** a `40000001` (no existe en `delfines`) y pulsa **Guardar cambios**. Aparece la ventana **Cambiar el DNI**: «Su usuario de ingreso pasará a ser 40000001. Se cerrarán sus sesiones y su contraseña no cambia.». Pulsa **Cambiar el DNI**. La ficha dice «Avísale que ahora entra con 40000001.» y «Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.».
5. **La sesión de Valeria.** En su ventana privada, pulsa cualquier opción de su panel: la pantalla la lleva al ingreso, porque su sesión se cerró. Entra con `20000001` y `valeria2026`: aparece «DNI o contraseña incorrectos.». Entra con `40000001` y `valeria2026`: entra a su panel.
6. **El carnet.** Como secretaria, abre a Valeria en **Alumnos y carnets** y pulsa **Ver carnet**: el DNI del carnet es `40000001`, y el QR es el mismo que tenía.
7. **Restablecer.** Como secretaria, elige **Restablecer contraseña** en el menú. Busca `20000001`: aparece «No encontramos una cuenta con ese DNI que puedas restablecer. Revisa el número». Busca `40000001`, pulsa **Restablecer contraseña** y confirma: la contraseña vuelve a ser `40000001` y tendrá que cambiarla al entrar.
8. **Menores.** Abre **Editar datos** de Camila Sofía Huamán Torres (`20000004`) y cambia **Fecha de nacimiento** a `14/03/2015`, que la hace menor de edad. Aparecen el bloque **Apoderado** y **Consentimientos del apoderado**. Pulsa **Guardar cambios** sin llenar el apoderado: la página dice «Revisa los campos marcados.», aparece «Este dato es obligatorio.» en los campos del apoderado y «Para guardar, el apoderado tiene que leer y aceptar los textos.» debajo de la casilla. Escribe el apoderado: **Nombres del apoderado** `Rosa`, **Apellidos del apoderado** `Rojas Vega`, **DNI del apoderado** `20000013`, **Celular del apoderado** `987000555` y **Parentesco** `Madre`. Marca **El apoderado los leyó y los aceptó** y pulsa **Guardar cambios**: aparece «Se guardaron los cambios.». Camila ya tiene un contacto de emergencia de ejemplo, así que no se pide otro.
9. **Dos pestañas.** Abre **Editar datos** de Camila en dos pestañas. En la primera, escribe `Ninguno` en **Medicamentos (opcional)** y guarda. En la segunda, que todavía muestra los datos de antes, escribe `Seguro de prueba` en **Seguro de salud (opcional)** y pulsa **Guardar cambios**: aparece «Otra persona cambió estos datos mientras los editabas.». Pulsa **Ver los datos de ahora**: la página muestra lo que guardó la primera pestaña, y lo que escribiste en la segunda se pierde.
10. **Ese DNI ya es de…** En **Editar datos** de Valeria (`40000001`), cambia **DNI** a cada uno de estos números, pulsa **Guardar cambios** y **Cambiar el DNI**, y lee el mensaje debajo del campo. Ninguno se guarda:
    - `20000004` (Camila, alumna): «Ese DNI ya es de otro alumno.»
    - `20000002` (Rodrigo Paredes Linares, que todavía no pagó): «Ese DNI ya es de una inscripción que no se pagó.» Si ya cobraste a Rodrigo, usa `20000003` (Mateo Quispe Rojas), que también espera su pago.
    - `10000002` (Lucia Benites Rojas, del personal): «Ese DNI ya es de una persona del personal.»

    Al terminar, pulsa **Cancelar** y después **Salir sin guardar**.
11. **Pantalla de celular.** Abre la página desde el celular, o en una ventana angosta: los bloques quedan en una columna, y **Guardar cambios** y **Cancelar** siempre a la vista. Si sales con cambios sin guardar (**← Volver a la ficha**, **Cancelar** o el botón **Atrás** del navegador), la página pregunta «¿Salir sin guardar?».

Quien todavía no pagó no tiene ficha: busca `20000002` en **Solicitudes de inscripción** y verás que no hay **Editar datos** (ver «Si la persona todavía no pagó» en la guía de uso).

## Después de traer la historia 041a

La 041a cambia lo que ve el entrenador y cómo se aprueba lo que envía (D-43, criterios 1 a 35 de la 041). El entrenador ve la ficha de cualquier alumno de la academia, con menos datos, y lo encuentra por nombre. Lo que evalúa, recomienda o comenta queda pendiente hasta que recepción lo confirma, y la familia no ve nada antes. Tiene una migración nueva, `20261223161512_propuestas_del_entrenador`, que crea las tablas `propuestas_evaluacion` y `comentarios_alumno`: `evaluaciones` guarda solo lo confirmado. Recepción ve **Aprobaciones** en lugar de **Cambios de nivel**.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se regenera con la instalación. También trae un paquete nuevo de desarrollo, `cross-env`: lo usa `npm run lint`, que ahora puede usar hasta 6 GB de memoria.
- `npm run db:preparar` aplica la migración `20261223161512_propuestas_del_entrenador` a la base de desarrollo y a la de pruebas, y después corre la semilla, que no cambia en esta historia. Si te faltan migraciones de historias anteriores (por ejemplo, las de la 042), también se aplican, en orden. Repetirlo no duplica nada.
- No hay variables nuevas en el `.env`.
- Lo que cambia en la pantalla: el entrenador tiene **Alumnos** en el menú, con el buscador y **Mis propuestas**; su ficha muestra solo las alergias, enfermedades y medicamentos, el apoderado (solo su nombre) y sus clases, si son suyas. Recepción tiene **Aprobaciones** en el menú, con los filtros por tipo, y la ficha del alumno suma **Comentarios**, con **Anular**. La familia ve **Comentarios de los entrenadores** en **Mi progreso**, solo los confirmados.

Para probarlo, con `npm run dev` encendido, usa a **Mateo Quispe Rojas** (DNI `20000003`), que tiene un Yape pendiente de ejemplo, y a **Camila Sofía Huamán Torres** (DNI `20000004`), que es alumna de la academia pero no tiene clases con Mario. Las matrículas de ejemplo son del mes en que se corrió la semilla: si ese mes ya pasó, inscribe a un alumno nuevo este mes (ver "Probar la inscripción pública"). Si antes hiciste los pasos de la 042, Camila ya tiene apoderado y otros datos: los textos cambian, pero las reglas son las mismas.

**Preparar a Mateo**

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y abre tu caja (ver "Probar la caja del día").
2. En **Pagos por verificar**, aprueba el Yape de **AQ-SM0003** como en "Probar el pago con Yape o transferencia", pasos 3 a 5. Mateo queda como alumno del mes en curso, con sus clases de los lunes, miércoles y viernes a las 18:00 (nivel Básico, plan «3 veces por semana»): los lunes y viernes con Mario, y los miércoles con Paula. Su apoderada es **Rosa Rojas Vega** (madre, DNI `20000013`).

**Lo que ve el entrenador**

3. Entra como Mario (`10000003`). En el menú, toca **Alumnos** y, en **Buscar por nombre**, escribe `Camila`. Pulsa **Buscar**: aparece **Camila Sofía Huamán Torres**, con su edad y «Básico». Si escribes solo `ca`, la ayuda dice «Escribe al menos 3 letras del nombre.». Busca `Rodrigo`: no aparece, porque todavía no pagó y no es alumno (si ya lo cobraste, sí aparece).
4. Toca el nombre de Camila. Se abre su ficha, con el enlace «← Volver a Alumnos». **Datos médicos** dice «Sin datos registrados» en alergias, enfermedades y medicamentos, y debajo, «En una emergencia, avisa a recepción: allí están los teléfonos.». No aparecen el tipo de sangre ni el contacto de emergencia, ni **Tus clases con este alumno** ni **Asistencia**, porque no es de sus clases. La ficha se abre igual, y el sistema deja constancia de la consulta. En **Progreso** dice «Todavía no hay evaluaciones de este alumno.».
5. Vuelve a **Alumnos** y busca `Mateo`. Su ficha muestra **Tus clases con este alumno** («Lunes 18:00 a 19:00 · Básico» y «Viernes 18:00 a 19:00 · Básico»), la **Asistencia** del mes y el **Apoderado**, solo con su nombre, sin teléfono.
6. En **Progreso**, toca **Evaluar** seguido del mes en curso (por ejemplo, «Evaluar diciembre de 2026»), llena un dato y toca **Guardar**: aparece «Se guardó la evaluación de diciembre de 2026.» y debajo «Quedó pendiente de que recepción la confirme.». Al volver a la ficha, aparece **Tu evaluación de diciembre de 2026**, con la insignia **Pendiente**.
7. En **Comentarios**, toca **Escribir un comentario**, escribe un texto de 3 a 1 000 caracteres (por ejemplo, «Mejoró mucho la patada.») y toca **Enviar comentario**: aparece «Enviamos tu comentario a recepción. La familia lo verá cuando lo confirmen.». El comentario sale con **Tuyo** y **Pendiente**.
8. Toca **Recomendar cambio de nivel**, elige **Intermedio**, escribe un motivo y envía la recomendación. Después, en **Alumnos**, la sección **Mis propuestas** muestra la evaluación, el comentario y la recomendación, todos con **Pendiente**.
9. Entra como Paula (`10000005`) y busca `Mateo`. En **Progreso** aparece «Otro entrenador propuso pasar a Intermedio y está pendiente. Cuando recepción lo resuelva podrás recomendar otro cambio.». No ve la evaluación ni el comentario de Mario, ni el motivo de su recomendación, y no tiene el botón **Recomendar cambio de nivel**.

**Aprobar (secretaria)**

10. Entra como la secretaria (`10000002`) y toca **Aprobaciones**. Con el filtro **Todas** aparecen tres tarjetas: la evaluación de Mateo, su comentario y la recomendación de cambio de nivel.
11. En la evaluación, toca **Aprobar**: aparece «Aprobaste la evaluación de diciembre de 2026 de Mateo Quispe Rojas. La familia ya la ve.». En el comentario, toca **Aprobar**: aparece «Aprobaste el comentario sobre Mateo Quispe Rojas. La familia ya lo ve.». En la recomendación, toca **Rechazar**, escribe un motivo (de 3 a 200 caracteres) y pulsa **Rechazar la recomendación**: aparece «Rechazaste la recomendación de cambio de nivel de Mateo Quispe Rojas. Su nivel sigue siendo Básico.».

**Lo que ve la familia**

12. Antes del paso 11, **Mi progreso** de Mateo no muestra nada de lo de Mario. Después, entra como Mateo (`20000003`) en una ventana privada (la primera vez, cambia la contraseña). En **Mi progreso** aparecen la evaluación de diciembre confirmada, con el mes y quién la hizo, y **Comentarios de los entrenadores**, con el texto, el nombre de Mario y la fecha. El nivel sigue en Básico, y la recomendación rechazada no aparece.
13. Vuelve a la ventana de Mario. Su recomendación aparece como «Rechazada: …», con el motivo, y, como es de este mes, puede tocar **Corregir y enviar de nuevo**.
14. En **Alumnos y carnets**, abre a Mateo y baja a **Comentarios**: el comentario confirmado tiene **Anular**. Toca **Anular**, escribe el motivo (de 3 a 200 caracteres) y pulsa **Anular el comentario**: aparece «Se anuló el comentario. La familia ya no lo ve.». Mateo deja de verlo, y Mario lo ve como «Anulado: …», con el motivo.

**Otros casos**

- Con la cuenta de Mario, **Aprobaciones** no aparece en el menú, y la API responde 403 si intenta aprobar, rechazar o anular.
- Un alumno inactivo no se puede aprobar: solo se puede rechazar lo que tenga pendiente. La web lo dice al intentarlo.
- Si hay más de 200 pendientes, la bandeja muestra las 200 más antiguas y dice «Se muestran las 200 más antiguas.»; al resolverlas, aparecen las siguientes.
- Con 10 comentarios pendientes tuyos sobre el mismo alumno, la API no acepta otro (409 `LIMITE_DE_COMENTARIOS`).
- Un rechazado de este mes se puede corregir y enviar de nuevo; uno de otro mes ya no.
- Las pruebas automáticas de la 041a corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) crea sus propios datos con `e2e/utilidades/sembrar-evaluaciones.ts`; no usa los de la semilla.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Después de traer la historia 041b

La 041b cambia las fotos que sube el entrenador (D-43, criterios 36 a 49 de la 041). Lo que sube queda **pendiente** hasta que recepción lo aprueba o lo rechaza, y la familia no lo ve antes. La secretaria ve las fotos de todos los alumnos, sin subirlas ni borrarlas, y aprueba o rechaza las pendientes en **Aprobaciones**. Un rechazo borra la foto del disco y deja el motivo. Las fotos que ya estaban visibles siguen visibles, con quien las subió como quien las aprobó.

Tiene dos migraciones nuevas, en este orden: `20261224000030_estados_de_foto` (los dos estados nuevos) y `20261224000031_fotos_con_aprobacion` (las columnas, el trigger y los índices). PostgreSQL no deja usar un valor nuevo de un enumerado en la misma transacción que lo crea, por eso van en dos archivos.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- `npm ci` hace falta porque `schema.prisma` cambió y el cliente de Prisma se genera al instalar. No hay paquetes ni variables nuevas en el `.env`.
- `npm run db:preparar` aplica las dos migraciones a la base de desarrollo y a la de pruebas, y después corre la semilla, que no cambia en esta historia. Repetirlo no duplica nada.
- La semilla no registra ninguna autorización de uso de imagen: ningún alumno de ejemplo la tiene. Recepción la registra en la ficha del alumno, en **Uso de imagen** (paso 1 de abajo). Mateo es menor de edad: el diálogo pide confirmar que su apoderada, Rosa Rojas Vega (DNI `20000013`), firmó en recepción.
- Lo que cambia en la pantalla: el entrenador ve **Fotos** en la ficha de cualquier alumno visible, con **Subir fotos** (quedan pendientes); la secretaria ve **Fotos** en la ficha, solo para mirar; y recepción tiene el filtro **Fotos** en **Aprobaciones**, con **Aprobar** y **Rechazar** en cada foto.

Para probarlo, con `npm run dev` encendido, usa a **Mateo Quispe Rojas** (DNI `20000003`) y a **Camila Sofía Huamán Torres** (DNI `20000004`), de la semilla. Mateo tiene que ser alumno con cuenta: si todavía no aprobaste su Yape, haz los pasos 1 y 2 de «Preparar a Mateo» en «Después de traer la historia 041a». Camila es alumna con la mensualidad vencida: el entrenador la ve aunque no tenga clases con él.

**Autorizar a Mateo (secretaria)**

1. Entra como la secretaria (`10000002`) y abre a **Mateo Quispe Rojas** en **Alumnos y carnets**. En **Uso de imagen** dice «Uso de imagen: no autorizado». Toca **Registrar autorización**, confirma en el diálogo que su apoderada firmó en recepción y vuelve a tocar **Registrar autorización**. Aparece «Se registró la autorización de uso de imagen de Mateo Quispe Rojas.».

**Lo que sube el entrenador queda pendiente**

2. Entra como Mario (`10000003`). En **Alumnos**, busca `Mateo` y abre su ficha. En **Fotos**, toca **Elegir fotos** y elige dos imágenes de prueba. Aparece «Se subieron 2 fotos. Quedan pendientes hasta que recepción las apruebe.» y «2 de 20 este mes», y las fotos salen con **Pendiente**.
3. Entra como Mateo (`20000003`) en una ventana privada (la primera vez, cambia la contraseña). En **/panel**, **Mis fotos** dice «Todavía no hay fotos.»: las pendientes no se ven.
4. Entra como Paula (`10000005`) y abre a Mateo desde **Alumnos**. En **Fotos** no aparecen las pendientes de Mario.

**Aprobar y rechazar (secretaria)**

5. Entra como la secretaria (`10000002`) y toca **Aprobaciones**, con el filtro **Fotos**. Las dos fotos de Mateo salen en una sola tarjeta, «2 fotos · Nivel Básico», con «Enviado por Mario Castro Vega», y los botones **Aprobar las 2**, **Aprobar** y **Rechazar** en cada una. Toca una miniatura para verla grande.
6. Toca **Aprobar** en la primera: aparece «Aprobaste la foto de Mateo Quispe Rojas. La familia ya la ve.». Toca **Rechazar** en la otra, escribe un motivo (de 3 a 200 caracteres) y confirma con **Rechazar la foto**: aparece «Rechazaste la foto de Mateo Quispe Rojas. El entrenador verá el motivo.». La foto rechazada se borra del disco y queda su fila, con el motivo.

**Lo que ve cada uno**

7. Entra como Mateo (ventana privada): **Mis fotos** muestra la foto aprobada, con «Subida por Mario Castro Vega». La rechazada no aparece.
8. Vuelve a la cuenta de Mario. En la ficha de Mateo, **Fotos** muestra la rechazada como «La foto se borró.», con **Rechazada: …** y tu motivo, y sin botón **Borrar**. La ves solo durante el mes en que la subiste. En **Alumnos**, **Mis propuestas** la lista como «Foto», con su motivo, durante 30 días.

**Borrar y retirar**

9. Como Mario, sube otra foto a Mateo (queda pendiente) y toca **Borrar** bajo ella; confirma con **Borrar la foto**. Aparece «Se borró la foto.».
10. Entra como el administrador (`10000001`), abre a Mateo y toca **Subir fotos** con una foto: aparece «Se subió 1 foto.», sin «Pendiente», porque la del administrador queda aprobada al instante.
11. Entra como la secretaria (`10000002`), abre a Mateo y toca **Registrar revocación** en **Uso de imagen**. El diálogo dice cuántas fotos se borran, también las pendientes: «Se borrarán las N fotos de Mateo Quispe Rojas. No se puede deshacer.». Confirma con **Registrar revocación**: aparece «Se registró la revocación del uso de imagen de Mateo Quispe Rojas. Sus fotos se borraron.». Mateo, en **Mis fotos**, ve «Todavía no hay fotos.» y, debajo, «Para que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.».
12. Como Mario, abre a Camila: en **Fotos** aparece «Camila Sofía Huamán Torres no tiene autorización de uso de imagen. Pide a recepción que la registre.» y no hay **Subir fotos**.

**Otros casos**

- Con la cuenta de Mario, **Aprobaciones** no aparece en el menú, y la API responde 403 si intenta aprobar o rechazar una foto.
- Si la foto que quieres borrar ya no está, el administrador ve «Esa foto ya no estaba. Actualizamos la lista.» y el entrenador, «No se pudo borrar: la foto ya no está o la subió otra persona. Actualizamos la lista.».
- Si el entrenador borró una foto, o la revocación la eliminó, mientras recepción la tenía abierta, al aprobarla aparece «Ya la habían borrado.».
- Un alumno inactivo no admite fotos nuevas. Sus fotos pendientes solo se pueden rechazar: aprobar una da «El alumno está inactivo, así que no se puede aprobar la foto. Puedes rechazarla.».
- Con 20 fotos este mes, contando las pendientes, el entrenador no puede subir otra; las rechazadas no cuentan.
- Las pruebas automáticas de la 041b corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/fotos-aprobacion.spec.ts`, que crea sus propios datos con `sembrarMultimedia`; no usa los de la semilla.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Después de traer la historia 038a

La 038a es la primera entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Cambia cómo se guarda el
horario del alumno: ya no guarda la clase, sino el día, la hora y el nivel, y la clase con entrenador se busca al leer. Trae las
horas de 06:00 a 21:00 y quita los domingos de los planes, las clases, las recuperaciones y las clases particulares.
Tiene una migración nueva, `20261223120000_horario_de_matricula`. En esta entrega todavía no cambiaba el cupo (seguía por clase) ni el
formulario de inscripción: eso llegó con la 038b («Después de traer la historia 038b», más abajo) y con la 038c.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica la migración a la base de desarrollo y a la de pruebas, y después corre la semilla. Úsalo en lugar
  de `npm run db:migrar`, que no corre la semilla.
- `npm ci` es el paso de siempre después de un `git pull`; la 038a no trae paquetes nuevos. No hay variables nuevas en tu `.env`.
- Si la migración se detiene con el mensaje «Recrea la base de desarrollo: hay clases, planes o particulares en domingo», la base
  de desarrollo tiene algo en domingo. Recrea la base con los comandos de **Borrar la base de desarrollo y empezar de cero**
  (`docker compose down -v`, `docker compose up -d` y `npm run db:preparar`). Se pierden los datos de desarrollo, no el código.
  Más detalles en «La migración `20261223120000_horario_de_matricula` se detiene», en «Problemas frecuentes».

Para probarla, con `npm run dev` encendido:

1. **Horas y días.** Entra como administrador de `delfines` en **http://localhost:5173/a/delfines/ingresar** (DNI `10000001`) y
   pulsa **Clases y horarios**. La grilla tiene seis días, de lunes a sábado, y bloques de 1 hora de 06:00 a 21:00. No hay domingo.
2. **Una clase a las 06:00.** Pulsa **Nueva clase**, elige **Nivel** Básico, marca **Lunes**, elige el **Bloque** de 06:00 a 07:00,
   un **Entrenador** (por ejemplo, «Fuentes Ibarra, Paula») y pulsa **Crear clase** (en esta entrega el formulario todavía pedía **Aforo (alumnos)** `25`; desde la 038b ya no lo pide). Debe aparecer
   «Clase creada: Básico, lunes de 06:00 a 07:00.», y la clase queda en su bloque de la grilla.
3. **Veces por semana.** En **Planes**, el campo **Veces por semana** acepta de 1 a 6. Con 7, la web dice que debe ser de 1 a 6
   veces, y no guarda el plan.
4. **Cierres por horas.** En **Días de cierre**, la **Hora de inicio** va de 06:00 a 20:00 y la **Hora de fin** de 07:00 a 21:00
   (ver «Probar los días de cierre»).
5. **«Sin entrenador asignado».** En esta entrega todavía no se podía crear desde la web un horario sin clase. Desde la 038b sí:
   ver «Después de traer la historia 038b».

## Después de traer la historia 038b

La 038b es la segunda entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Cambia cómo se cuentan
los lugares: el cupo ya no es de cada clase, sino de cada hora, de lunes a sábado, igual para todos los niveles y planes. El
administrador lo escribe en **Configuración**, en la sección **Cupos por hora**. Las clases ya no tienen aforo, y el alumno
elige un día y una hora al inscribirse, aunque la clase todavía no exista. Tiene una migración nueva,
`20261223123500_cupos_por_hora`. El formulario nuevo, con «¿A quién inscribes?», llega en otra entrega (la 038c).

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm run db:preparar` aplica la migración a la base de desarrollo y a la de pruebas, y después corre la semilla. Úsalo en
  lugar de `npm run db:migrar`, que no corre la semilla.
- `npm ci` es el paso de siempre después de un `git pull`. La 038b no trae paquetes nuevos ni variables nuevas en tu `.env`.
- La migración borra la columna de aforo de las clases.
- **Todas las horas nacen cerradas.** Una academia que no escribe sus cupos no recibe inscripciones, y la web lo avisa con
  «Falta escribir los cupos por hora: nadie puede inscribirse.». `delfines` ya trae sus cupos, porque la semilla los escribe.
  Una academia nueva, o la tuya de prueba, no: escribe sus cupos antes de probar la inscripción.

Para probarla, con `npm run dev` encendido:

1. **Escribir los cupos.** Entra como administrador de `delfines` en **http://localhost:5173/a/delfines/ingresar** (DNI
   `10000001`) y abre **Configuración**. Baja hasta **Cupos por hora**: hay una fila por hora, de 06:00 a 21:00, con su
   **Cupo** y sus **Inscritos**. Las horas de 08:00 a 19:00 tienen cupo `30`; las demás están vacías, y eso quiere decir
   **Cerrada**. Escribe `40` en la hora de 07:00 a 08:00, pulsa **Guardar cupos** y debe aparecer «Cupos guardados.».
2. **Cerrar una hora con inscritos.** Vacía la casilla de la hora de 08:00 a 09:00 (ahí tiene su lugar Camila, la alumna de
   ejemplo) y pulsa **Guardar cupos**. Aparece el aviso **El cupo es menor que los inscritos**, con la hora, cuántos hay
   inscritos y «la quieres cerrar», y el texto «Nadie pierde su lugar; no entrarán nuevos hasta que se libere cupo.». Pulsa
   **Volver** para no cerrarla. Si confirmas con **Confirmar**, la hora se cierra, y quienes ya estaban inscritos siguen con su
   lugar: solo se impide que entre alguien nuevo.
3. **Sin cupos escritos.** Entra como administrador de `tiburones` (DNI `10000001`). Sus horas están cerradas, así que
   **Configuración**, **Planes** y **Clases y horarios** muestran «Falta escribir los cupos por hora: nadie puede inscribirse.»,
   con el enlace **Escribir los cupos**. La secretaria no ve la sección **Cupos por hora**: solo la ve el administrador.
4. **La grilla.** En `delfines`, abre **Clases y horarios**. Cada bloque muestra cuántos de sus lugares están ocupados, como
   «N de 30», y las horas cerradas dicen **Cerrada**. Los lunes, miércoles y viernes a las 08:00 aparece un grupo «Básico ·
   Sin entrenador asignado», con el botón **Crear clase**: es el horario de Camila Huaman Torres (DNI `20000005`; no es la alumna de la recuperación de la 018, Camila Sofía Huamán Torres), una alumna de
   ejemplo que ya está inscrita y no tiene entrenador.
5. **Crear la clase que falta.** Pulsa **Crear clase** en ese grupo. El formulario sale con el nivel, el día y la hora ya
   puestos, y ya no pide aforo. Elige el entrenador «Fuentes Ibarra, Paula» y pulsa **Crear clase**. El bloque ya muestra a la
   entrenadora, y Camila se une sola a su clase, sin que se toque su matrícula.
6. **El formulario público.** Abre **http://localhost:5173/a/delfines/inscripcion** y llena los datos como en «Probar la
   inscripción pública». En **Plan y horario**, elige el **Nivel** y el plan **3 veces por semana**. Primero aparecen los días
   del plan: hasta que eliges los tres, las horas dicen «Elige primero tus 3 días.». Después aparecen las horas, una sola para
   todos los días, con sus cupos («30 cupos»). Una hora llena sale como **Llena**. En el formulario público no aparece
   **Horas distintas por día**: esa casilla solo la ve la recepción.
7. **Recepción.** Entra como secretaria (`10000002`) y abre **Nueva inscripción**. En **Plan y horario** aparece la casilla
   **Horas distintas por día**, con la ayuda «Solo recepción: una hora para cada día.». Si la marcas, cada día tiene su hora.
8. **Un plan sin horas abiertas (opcional).** Entra como administrador de `delfines`, vacía todas las casillas de **Cupos por
   hora** y confirma el aviso. Abre el formulario público: cada plan dice «Este plan no tiene horarios abiertos por ahora.», con
   el teléfono de la academia. Al terminar, vuelve a escribir `30` de 08:00 a 19:00, para dejar la semilla como estaba.

Las pruebas automáticas de la 038b corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Después de traer la historia 038c

La 038c es la tercera entrega de la 038 (cupo por hora de la piscina y planes en la inscripción, D-43). Cambia el formulario público y el de recepción: el primer paso es **¿A quién inscribes?**, ya no existe **¿Desde cuándo?**, el mes se elige dentro del paso **Plan y horario** y se ven todos los planes vigentes o programados, cada uno con la fecha desde la que se puede elegir. No tiene migraciones, paquetes ni variables nuevas: tu base de la 038b sirve tal cual.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- No hace falta `npm ci` ni `npm run db:preparar`: la 038c no trae paquetes ni migraciones. `npm run dev` compila los contratos solo, antes de arrancar.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`:

1. **El primer paso.** Abre **http://localhost:5173/a/delfines/inscripcion**. El primer paso es **¿A quién inscribes?**, con **A un menor de edad** y **A mí (soy mayor de edad)**, y arriba dice «Paso 1 de 6». Elige **A mí (soy mayor de edad)** y pulsa **Siguiente**: aparece **Datos personales del alumno**, como «Paso 2 de 6». **¿Desde cuándo?** ya no aparece.
2. **La fecha manda.** En **Datos personales del alumno**, escribe la fecha de nacimiento `14/03/2015` (de un menor) y pulsa **Siguiente**. No avanza: dice «Según la fecha de nacimiento, es menor de edad: se inscribe con su apoderado.» y ofrece **Agregar al apoderado**. Pulsa **Agregar al apoderado**: pasas a **Apoderado** y lo que escribiste sigue ahí.
3. **El orden con un menor.** Vuelve con **Atrás** hasta **¿A quién inscribes?**, elige **A un menor de edad** y pulsa **Siguiente**. Ahora el paso **Apoderado** va antes de **Datos personales del alumno**. Pon una fecha de un adulto, por ejemplo `01/01/1990`, y pulsa **Siguiente**: no avanza y dice «Según la fecha de nacimiento, es mayor de edad.», con **Corregir la fecha** e **Inscribir como mayor de edad**. Pulsa **Inscribir como mayor de edad**: el formulario sigue como mayor de edad y el paso **Apoderado** ya no aparece.
4. **El mes.** Con dos meses abiertos (hasta la 039c; desde ella, ver «Probar la inscripción de uno o varios meses»), en **Plan y horario** aparece **Mes** con **Diciembre, desde hoy** y **Enero completo**, y ninguna viene marcada. Si el plan tiene un solo mes, ese mes aparece sin preguntar. Si pulsas **Siguiente** sin elegir mes, dice «Elige el mes.».
5. **Planes que no se pueden elegir.** Crea un plan con **Vigente desde** `01/03/2027` (en **Planes**, como en «Probar planes y clases»). Elige un nivel que el plan incluya: sale desactivado con «Desde marzo de 2027». Si tienes activo el **Plan de prueba** de «Probar planes y clases» (solo Básico), con **Intermedio** sale desactivado con «Para Básico».
6. **Cambiar de mes.** Elige **Diciembre, desde hoy**, el plan **2 veces por semana** (martes y jueves) y una hora con cupo. Cambia el **Mes** a **Enero completo**: el plan y los días siguen, y la hora también si tiene lugar en enero. Si no lo tiene, se quita y la página lo dice.
7. **El borrador versión 3.** Escribe la respuesta de **¿A quién inscribes?**, el plan, el mes, los días y la hora. Recarga la página (F5): vuelves al mismo paso y con lo elegido, si todavía vale. Si el plan ya no existe, se quita sin error.
8. **Una oferta que cambia.** Llega a **Resumen y confirmación** con enero elegido. Hasta la 039c, otra pestaña quitaba la apertura de enero (ver «Probar la inscripción anticipada», paso 12), y la página volvía a **Plan y horario** con «Cambió el mes desde que empezaste la inscripción. Elige otra vez el plan y el horario.». Desde la 039c no hay apertura que quitar: si el día 15 llega con el formulario abierto, la página también vuelve al paso del plan sin perder lo escrito (ver «Probar la inscripción de uno o varios meses»).
9. **Recepción.** Entra como secretaria (`10000002`) y abre **Nueva inscripción**. La segunda opción dice **A una persona mayor de edad**.
10. **La API.** Abre http://localhost:5173/api/a/delfines/inscripcion en el navegador: cada plan trae `vigenciaInicio` y `meses` (los meses en que se puede elegir hoy). Con `?mes=2027-01`, la lista de planes es la misma, y `horas` sale vacío si ese mes no es de inscripción.

Las pruebas automáticas de la 038c corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Después de traer la historia 039a

La 039a es la primera entrega de la 039 (cobro: precio fijo, varios meses y meses futuros, D-43). Cambia el cobro: el precio del plan es el mismo todo el mes, aunque la inscripción sea a mitad de mes. Quien se inscribe paga el mes completo y recibe todas las clases del plan. No hay códigos de descuento: la secretaria o el administrador ajustan el monto a mano, con un motivo, también al renovar. Tiene una migración nueva, `20261224060000_precio_fijo`, que **borra** la tabla de códigos de descuento y sus columnas en las matrículas. Las entregas 039b y 039c traen sus propias migraciones.

Esa migración **se detiene si la base de desarrollo o la de pruebas tiene matrículas**, porque no convierte ningún dato. Por eso hay que recrear las dos bases. **Se pierden los datos de desarrollo y de pruebas**: las academias, los usuarios, las inscripciones y los cobros que hayas creado. El código del proyecto no cambia.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose down -v
docker compose up -d
docker compose ps
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió (el esquema de Prisma cambió; no hay paquetes nuevos). No hay variables nuevas en tu `.env`.
- `docker compose down -v` borra el volumen donde PostgreSQL guarda las dos bases, la de desarrollo y la de pruebas, porque el contenedor es uno solo. `docker compose up -d` lo vuelve a encender vacío. Antes de seguir, `docker compose ps` debe decir `(healthy)`; si dice `starting`, espera unos segundos y repite el comando.
- `npm run db:preparar` crea el rol y las dos bases, aplica las migraciones (también `20261224060000_precio_fijo`) y corre la semilla. Úsalo en lugar de `npm run db:migrar`, que no corre la semilla.

**Si ya lo intentaste y falló**, repetir solo `npm run db:preparar` no basta. El mensaje dice «Falló el paso: Migrando la base de desarrollo» (o «Migrando la base de pruebas») y, en el error de PostgreSQL, «Recrea la base de desarrollo: hay matrículas en «aquagestion» y la migración del precio fijo no las convierte» (o el nombre de la base de pruebas). Prisma ya anotó la migración como fallida en la base. Recrear las dos bases lo arregla, porque borra esa anotación: usa los tres comandos de `docker compose` de arriba y después `npm run db:preparar`. Más detalles en «La migración `20261224060000_precio_fijo` se detiene», en «Problemas frecuentes».

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`:

1. **El precio es el del plan, sin importar el día.** Abre **http://localhost:5173/a/delfines/inscripcion**, responde **A mí (soy mayor de edad)**, llena los datos y elige un plan y su horario. En **Resumen y confirmación**, el cuadro **Monto a pagar** muestra el precio completo del plan y dice «El precio ya incluye IGV.». Si en ese mes quedan menos fechas de tu horario que clases del plan, el texto dice «Pagas el mes completo y recibes las N clases del plan.», cuántas fechas quedan y «consulta con la academia cómo recuperar las demás».
2. **Sin códigos de descuento.** En el resumen no hay campo **Código de descuento**. En el menú del panel no aparece **Códigos de descuento**, y la dirección **/panel/descuentos** responde «Página no encontrada».
3. **Ajustar el monto.** Entra como la secretaria (`10000002`) y haz el ajuste de la sección anterior, «Ajustar el monto (la secretaria y el administrador)». Debe aparecer el botón, el monto nuevo y el motivo.
4. **Renovar con otro monto.** Entra como el administrador (`10000001`) o la secretaria, abre en **Alumnos y carnets** un alumno que tenga un mes por renovar (ver «Probar la renovación de la mensualidad») y pulsa **Renovar**. Elige **Mes a renovar**, el plan y el horario. Debajo de la cotización, pulsa **Cambiar el monto**, escribe el **Monto a cobrar (S/)** y el **Motivo del cambio**, de 3 a 200 caracteres. El cuadro dice «Precio S/ … · Rebaja S/ … · Total S/ …» y el botón **Cobrar** muestra el total nuevo. Con **No cambiar el monto** vuelve el precio del plan. En efectivo, el ingreso entra a tu caja de hoy; con Yape o transferencia, el pago queda por verificar con el monto ajustado.
5. **Un doble clic no cobra dos veces.** Si la misma renovación llega dos veces con la misma clave, el diálogo dice «Esta renovación ya estaba registrada con la misma clave: no se cobró otra vez.».
6. **El reporte de ajustes.** Entra como el administrador, abre **Reportes**, en el grupo **Dinero** elige **Ajustes de monto** y pulsa **Ver reporte** con un rango que incluya hoy. Debe aparecer el cobro de ejemplo de `delfines` con la renovación de «Rebaja de ejemplo por hermanos» (S/ 100.00) y los ajustes que hiciste y cobraste. Arriba salen los cobros con ajuste, el monto calculado, las rebajas, los recargos y el monto cobrado. El filtro **Quién ajustó** deja solo a una persona. Con **Descargar Excel**, el archivo trae las hojas «Por persona» y «Ajustes».
7. **La secretaria no ve ese reporte.** Entra como la secretaria: en **Reportes** no aparecen **Ajustes de monto** ni **Excepciones del administrador**, y la API responde 403 si pide directamente R9 o R13.
8. **Las excepciones.** Como administrador, en **Reportes**, grupo **Asistencia y operación**, elige **Excepciones del administrador**. Cada ajuste hecho aparece como «Ajustes de monto», con la fecha, quién lo hizo y el motivo, también si es de una renovación y aunque no se haya cobrado.
9. **El ticket.** Imprime el ticket de un cobro ajustado (ver "Probar el cobro en efectivo, el ajuste y el ticket"): muestra el total cobrado y no tiene líneas de descuento.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Después de traer la historia 039b

La 039b es la segunda entrega de la 039 (un pago para varios meses, modelo). Cambia dónde se guarda el dinero: el precio, el monto y el ajuste pasan a un **cobro**, y cada mes sigue en su matrícula. **Con la API de hoy, todo sigue vendiendo un solo mes.** Vender varios meses llega con la 039c. Tiene una migración nueva, `20261224120000_cobros`, que crea la tabla de cobros y cambia las matrículas y los pagos.

Esa migración **se detiene si la base de desarrollo o la de pruebas tiene matrículas**, porque no convierte ningún dato. El mensaje dice «Recrea la base de desarrollo: hay matrículas en…» (o lo mismo con la base de pruebas) y cita esta sección. Para arreglarlo, haz los mismos pasos que en «Después de traer la historia 039a» para recrear las bases: `git pull`, `npm ci`, `docker compose down -v`, `docker compose up -d`, `docker compose ps` y `npm run db:preparar`. **Se pierden los datos de desarrollo y de pruebas**: las academias, los usuarios, las inscripciones y los cobros que hayas creado.

Si traes la 039a y la 039b juntas, por ejemplo porque no tenías la 039a, recrea las dos bases **una sola vez**: el mismo paso sirve para las dos migraciones.

**Si ya lo intentaste y falló**, repetir solo `npm run db:preparar` no basta: Prisma ya anotó la migración `20261224120000_cobros` como fallida. Recrea las dos bases con los tres comandos de `docker compose` y después `npm run db:preparar`, como en la sección de la 039a.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`. Con un mes, todo se ve igual que antes:

1. **Inscribirse.** Abre **http://localhost:5173/a/delfines/inscripcion**, llena los datos y elige un plan y su horario. El monto, el horario y el resumen son los de siempre.
2. **La solicitud.** Entra como la secretaria (`10000002`) y abre **Solicitudes** en el panel: la solicitud aparece con su mes, su monto y su estado de siempre.
3. **Cobrar o aprobar.** Cobra en efectivo o aprueba un Yape (ver «Probar el cobro en efectivo, el ajuste y el ticket» y «Probar el pago con Yape o transferencia»). El ticket, la caja y el estado del alumno se ven igual que antes.
4. **Renovar.** Renueva un mes (ver «Probar la renovación de la mensualidad»). La pantalla dice lo mismo que antes, con el monto del plan o el ajustado.
5. **Asistencia.** Marca la asistencia de un alumno con su pago confirmado (ver «Probar la asistencia»). Descuenta de su mes, como antes.
6. **Reportes.** Como administrador, abre **Reportes** (R1, R2 y R9) con un rango que incluya hoy. Los totales son los de antes, y el ingreso de cada cobro aparece una sola vez.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Después de traer la historia 039c

La 039c es la tercera y última entrega de la 039 (cobro: varios meses y meses futuros, D-43). Cambia cuántos meses se compran y cómo se aparta el lugar. Ahora se puede inscribir o renovar de 1 a 12 meses, desde el mes en curso hasta doce meses después, con un solo pago. Desde el día 15, el mes en curso solo se inscribe en recepción. Quita «Inscripción anticipada» de Clases y el campo «Días de prioridad para renovar» de Configuración. Agrega «Pagado hasta», «Liberar meses» (solo administrador, sin devolver dinero) y el cambio de horario «Este mes y los siguientes ya pagados».

Tiene una migración nueva, `20261225120000_sin_aperturas`. Borra la tabla de aperturas y la clave de días de prioridad, y agrega a las matrículas la marca de las liberadas. **No convierte datos y no exige recrear la base**: no hace falta `docker compose down -v`, y no se pierde nada. Si traes la 039b y la 039c juntas, sigue primero «Después de traer la historia 039b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió (el esquema de Prisma cambió; no hay paquetes nuevos). No hay variables nuevas en tu `.env`.
- `npm run db:preparar` aplica la migración nueva a las dos bases, la de desarrollo y la de pruebas, y corre la semilla. La semilla solo agrega a `delfines` dos alumnos de ejemplo con meses pagados por delante, Lucía Ramos Ortiz (DNI `20000006`) y Joaquín Salazar Nieto (DNI `20000007`); si ya existen, no los vuelve a crear.
- Si `npm run db:preparar` se detiene, lee el mensaje que muestra y vuelve a ejecutarlo.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`:

1. **Inscribirse de varios meses:** sigue «Probar la inscripción de uno o varios meses».
2. **Renovar de varios meses:** sigue «Probar la renovación de la mensualidad», paso 9, y «Probar liberar meses y «Pagado hasta»» para ver la fecha **Pagado hasta**.
3. **Cambiar el horario en adelante:** sigue «Probar el cambio de horario», paso 6.
4. **Liberar meses:** sigue «Probar liberar meses y «Pagado hasta»», solo con el administrador.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. **La corrida de carga con ofertas de 12 meses todavía no se ha hecho**: esta guía no trae sus cifras; ver `docs/guia-carga.md`.

## Después de traer la historia 043a

La 043a es la primera entrega de la 043 (pagos pendientes y bloqueo de la cuenta, D-43, punto 20). Avisa al alumno en su panel cuando su mensualidad terminó. Si pasan 15 días sin renovar, bloquea su cuenta: solo ve el mensaje para pagar y puede cambiar su contraseña. Después del pago, la secretaria o el administrador pulsan **Reactivar cuenta** en la ficha del alumno. También agrega a **Mensualidades** las listas **Por empezar** y **Por reactivar**. Tiene una migración nueva, `20261226120000_bloqueos_cuenta`, que crea la tabla de bloqueos. **No convierte datos y no hace falta recrear las bases**: no hace falta `docker compose down -v`, y no se pierde nada. Si traes también la 039c, sigue primero «Después de traer la historia 039c».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió (el esquema de Prisma cambió; no hay paquetes nuevos). No hay variables nuevas en tu `.env`.
- `npm run db:preparar` aplica la migración nueva a las dos bases, la de desarrollo y la de pruebas, y corre la semilla. La semilla agrega a `delfines` tres alumnos con cuenta, inventados: Andrea Flores Díaz (DNI `20000008`), Bruno García León (DNI `20000009`) y Carla Herrera Poma (DNI `20000010`). Si ya existen, no los vuelve a crear.
- **En una base antigua**, los alumnos que solo tienen meses viejos pagados quedan bloqueados al subir esta entrega. Es lo previsto (D-43): los días se cuentan desde el último día de su último mes pagado. Para reactivar a uno, cóbrale el mes en curso desde su ficha (**Renovar**) y, cuando termine, pulsa **Reactivar cuenta**. Pagar no la reactiva sola: el botón aparece después del pago, y alguien lo tiene que pulsar.
- Si la secretaria de `delfines` tiene una caja abierta cuando corres la semilla, la semilla no crea a Carla y lo dice: «No se agregó la cuenta de ejemplo por reactivar a delfines: la secretaria de ejemplo tiene una caja abierta (ciérrala y repite la semilla)». Cierra esa caja en **Caja** y repite `npm run db:preparar`.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar los avisos y el bloqueo de la cuenta».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`e2e/pruebas/pagos-pendientes.spec.ts`) crea su propia academia por SQL; su caso a) depende del día en que corra.

## Después de traer la historia 043b

La 043b es la segunda y última entrega de la 043 (asistencia sin pago, D-43, punto 19). La secretaria puede dar a un alumno un permiso para asistir sin haber pagado el mes en curso, con un tope de clases. La asistencia se cuenta, queda pendiente de avisar a sus padres y se descuenta de la mensualidad si después paga ese mes. Tiene dos migraciones nuevas, `20261227120000_tipo_asistencia_sin_pago` y `20261227120100_permisos_sin_pago`. **No convierten datos y no hace falta recrear las bases**: no hace falta `docker compose down -v`, y no se pierde nada. Si todavía no tienes la 043a, sigue primero «Después de traer la historia 043a».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió: el esquema de Prisma cambió y el cliente de Prisma se vuelve a generar. No hay paquetes ni variables nuevas en tu `.env`.
- `npm run db:preparar` aplica las dos migraciones a las dos bases, la de desarrollo y la de pruebas, y corre la semilla. Las migraciones dan al rol `aquagestion_app` los permisos que necesita sobre las tablas nuevas; no hay que hacer nada más.
- La semilla agrega a `delfines` un permiso de ejemplo para Camila Sofía Huamán Torres (DNI `20000004`): 4 clases en el mes en que la siembras. Si ella ya tiene un permiso o una mensualidad de ese mes, no lo agrega y lo dice en la consola. Si todavía no pasó ningún lunes, miércoles o viernes del mes, no hay asistencias de ejemplo y el permiso sale con 0 de 4 usadas.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar la asistencia sin pago».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`e2e/pruebas/asistencia-sin-pago.spec.ts`) siembra su propia academia por SQL.

## Después de traer la historia 044

La 044 agrega el reporte de inscripciones en línea (D-43, punto 21): el administrador ve y descarga en Excel quiénes se inscribieron por la página y pagaron por Yape o transferencia, con su voucher y su foto. **No tiene migraciones y no cambia la semilla**: no hace falta `docker compose down -v`, ni recrear las bases, y no se pierde nada. Si todavía no tienes la 043b, sigue primero «Después de traer la historia 043b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- No hace falta `npm ci`: no hay paquetes nuevos y el esquema de Prisma no cambió. No hace falta `npm run db:preparar`: no hay migraciones ni datos de ejemplo nuevos. No hay variables nuevas en tu `.env`.
- `npm run dev` vuelve a compilar el paquete de contratos (`packages/contratos`), que sí cambió. No hace falta nada más.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar el reporte de inscripciones en línea».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. No hay E2E nuevo.

## Después de traer la historia 045a

La 045a trae las clases extra (D-43, punto 15): la secretaria o el administrador asigna a un alumno clases de su mes en otros días u horas, una o varias a la vez, y puede cambiarlas o quitarlas. Además, la asistencia ya es por hora y no por día. Tiene dos migraciones nuevas, `20261228120000_asistencia_una_por_hora` y `20261228120100_clases_extra`. **No convierten datos y no hace falta recrear las bases**: no hace falta `docker compose down -v`, y no se pierde nada. Si todavía no tienes la 044, sigue primero «Después de traer la historia 044».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió: el esquema de Prisma cambió y el cliente de Prisma se vuelve a generar. No hay paquetes nuevos ni variables nuevas en tu `.env`.
- `npm run db:preparar` aplica las dos migraciones a las dos bases, la de desarrollo y la de pruebas, y corre la semilla. La semilla agrega a `delfines` hasta dos clases extra de ejemplo para Lucía Ramos Ortiz (ver «Probar las clases extra»).

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar las clases extra».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`e2e/pruebas/clases-extra.spec.ts`) siembra su propia academia por SQL.


## Después de traer la historia 045b

La 045b es la segunda y última entrega de la 045 (D-43, punto 15). La secretaria también puede pasar a un alumno las clases que no usó el mes anterior, igual que el administrador, y esas clases valen hasta el último día del mes en curso. Hay una lista nueva, **Clases por completar**, en el menú de recepción, y el alumno ve en su panel cuántas clases le faltan programar. **No tiene migraciones, paquetes ni variables nuevas**: no hace falta `npm ci`, ni `docker compose down -v`, y no se pierde nada. Si todavía no tienes la 045a, sigue primero «Después de traer la historia 045a».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run db:preparar
npm run dev
```

- `npm run db:preparar` corre la semilla, que agrega a `delfines` a Ximena Torres Campos (DNI `20000011`), la alumna de ejemplo de «Clases por completar» (ver «Probar el pase de clases y los avisos»). Si ya existe, no la vuelve a crear. Si solo quieres correr la semilla, usa `npm run db:semilla`.
- La semilla crea a Ximena con las matrículas del mes en que se siembra. Si la sembraste en otro mes, ya no sale en las listas, porque la semilla no la vuelve a crear. Para verla otra vez, empieza de cero (ver «Borrar la base de desarrollo y empezar de cero»).

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar el pase de clases y los avisos».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`e2e/pruebas/pase-de-clases.spec.ts`) crea su propia academia por SQL en cada corrida.

## Después de traer la historia 035a

La 035a trae la asistencia de los entrenadores (D-42, puntos 4 y 5). Cada entrenador tiene su QR: recepción lo lee en el mismo escáner de **Asistencia**, y la secretaria o el administrador registran a mano una llegada, un reemplazo o una anulación. Tiene **una migración nueva**, `20261229120000_asistencia_entrenadores`: crea tres tablas y da un QR a cada entrenador que ya existe. **No convierte datos y no hace falta recrear las bases**: no hace falta `docker compose down -v`, y no se pierde nada. Si todavía no tienes la 045b, sigue primero «Después de traer la historia 045b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` instala lo que cambió: el esquema de Prisma cambió y el cliente de Prisma se vuelve a generar. No hay paquetes nuevos ni variables nuevas en tu `.env`.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas, y corre la semilla. La semilla da un QR a los entrenadores de `delfines` que no lo tengan (Mario Castro Vega y Paula Fuentes Ibarra, por ejemplo). Si la academia todavía no tiene asistencias de entrenadores, también agrega un lunes de ejemplo (ver «Probar la asistencia de los entrenadores»).

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar la asistencia de los entrenadores».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. No hay E2E en esta entrega: llega con la 035b.

## Después de traer la historia 035b

La 035b trae el reporte **Asistencia de entrenadores** (R6), con su Excel y su PDF, y **«Mi asistencia»**, que el entrenador abre desde «Mi QR». **No tiene migraciones, paquetes ni variables nuevas** respecto de la 035a: no hace falta `npm ci` ni `npm run db:preparar`, no hace falta `docker compose down -v`, y no se pierde nada. La semilla no cambia: el lunes de ejemplo de la 035a sirve también para este reporte. Si todavía no tienes la 035a, sigue primero «Después de traer la historia 035a».

Si ya tenías el proyecto con la 035a, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- `npm run dev` vuelve a compilar el paquete de contratos antes de arrancar, así que el reporte nuevo ya está disponible. Si algo no aparece, cierra `npm run dev` con Ctrl+C y vuelve a ejecutarlo.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar el reporte de asistencia de entrenadores y «Mi asistencia»».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/asistencia-entrenadores.spec.ts`: siembra su propia academia por SQL y levanta su propia API con el reloj movido, así que no depende del día ni de la hora en que corre.

## Después de traer la historia 036a

La 036a trae la pantalla **Auditoría**, solo para el administrador: quién hizo cada operación importante, cuándo y qué cambió, con filtros y el detalle del antes y el después. Solo consulta: nadie puede cambiar ni borrar lo que aparece. Tiene **una migración nueva**, `20261230120000_auditoria_inalterable`: agrega los disparadores que impiden cambiar o borrar la auditoría, y los índices de la consulta. **No cambia ninguna fila ni convierte datos**: no hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 035b, sigue primero «Después de traer la historia 035b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma: el esquema cambió, porque hay índices nuevos en `auditoria`, `clases_particulares` y `multimedia`.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas. También corre la semilla, que no cambió en esta historia: repetirla no duplica ni modifica nada. Si prefieres solo la migración, `npm run db:migrar` (la de desarrollo) y `npm run db:migrar:pruebas` (la de pruebas) hacen lo mismo sin la semilla.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar la auditoría».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/auditoria.spec.ts`: la secretaria cambia un horario y el administrador lo encuentra en «Auditoría». No depende del día ni de la hora.

## Después de traer la historia 036b

La 036b trae la descarga de **Auditoría** a Excel, y **Ver datos anteriores** en el detalle de «Editó los datos de un alumno»: los valores de antes y de después de una edición de alumno, sin los datos de salud. Solo lo ve el administrador, y quedan anotadas las descargas y las consultas de datos anteriores (estas, una por persona, edición y día). Tiene **una migración nueva**, `20261231120000_datos_anteriores_visibles`: agrega dos columnas calculadas a `cambios_datos_alumno` (sin los datos de salud), un CHECK con los 21 campos que conoce la edición de datos y los permisos de lectura de esas dos columnas para la aplicación. **No cambia ni borra ninguna fila**: las ediciones ya guardadas quedan con sus columnas. No hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 036a, sigue primero «Después de traer la historia 036a».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma: `schema.prisma` cambió, porque las dos columnas calculadas están en el esquema.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas. También corre la semilla: sus datos de ejemplo no cambian en esta historia, y repetirla no duplica ni modifica nada. Si cambiaste el DNI de la alumna de ejemplo de la clase recuperable (lo permite la 042), repetirla ya no falla por eso. Si prefieres solo la migración, `npm run db:migrar` (la de desarrollo) y `npm run db:migrar:pruebas` (la de pruebas) hacen lo mismo sin la semilla.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar la auditoría» y después «Probar el Excel y los datos anteriores de la auditoría».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/diseno.spec.ts`, que revisa el detalle de una edición y «Ver datos anteriores» con respuestas simuladas en el navegador.

## Después de traer la historia 047a

La 047a trae el carnet del entrenador: su foto y su carnet con el QR, en **Mi carnet** (desde su inicio, con **Ver mi carnet**), y la lista **Carnets de entrenadores**, para recepción. También cambia el carnet impreso de todos: ahora es una tarjeta vertical de 54 × 86 mm, con su frente y, si la academia tiene logo, su dorso, y ya no lleva «Datos al». Tiene **una migración nueva**, `20261231130000_fotos_entrenadores`, que crea la tabla `fotos_entrenadores` (una foto por entrenador). **No cambia ni borra ninguna fila**: los entrenadores que ya existían empiezan con «Foto pendiente». No hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 036b, sigue primero «Después de traer la historia 036b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma, porque `schema.prisma` tiene la tabla nueva.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas, y revisa los privilegios del rol de la aplicación con la lista de `scripts/lib/rol-app.mjs`, que ya incluye la tabla nueva. También corre la semilla, que no trae fotos de entrenadores: repetirla no duplica ni modifica nada. Si prefieres solo las migraciones, `npm run db:migrar` y `npm run db:migrar:pruebas` las aplican, sin la semilla.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar el carnet del entrenador y el carnet impreso».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/carnet-entrenador.spec.ts`, que siembra su propia academia.

## Después de traer la historia 047b

La 047b trae **Descargar carnets**, en **Alumnos y carnets** (solo para el administrador y la secretaria). Baja un PDF con los carnets de todos los alumnos activos del mes y de los entrenadores con carnet, por partes de 180 carnets, con hojas a doble cara si la academia tiene logo. Antes de descargar, la ventana dice cuántos carnets hay, cuántos salen sin foto o sin QR y si lleva dorso. La descarga queda en la auditoría como «Descargó los carnets» (quién, cuándo y qué parte; sin nombres ni DNI). **No tiene migraciones, paquetes ni variables nuevas**: no hace falta recrear la base ni tocar tu `.env`.

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- Si todavía no aplicaste la 048a (la migración `20261231140000_apariencias_academia`), sigue primero «Después de traer la historia 048a», que tiene los pasos con `npm ci` y `npm run db:preparar`.
- La 047b no cambia la base de datos: no hace falta `docker compose down -v`, y no se pierde nada.

Para probarla, con `npm run dev` encendido y los datos de ejemplo de `delfines`, sigue «Probar la descarga de todos los carnets».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/descargar-carnets.spec.ts`, que siembra su propia academia.

## Después de traer la historia 048a

La 048a trae los colores de cada academia. Los elige solo el Superadmin, en la lista de academias, con el botón **Apariencia** (ver «Probar los colores de cada academia»). Sin colores elegidos, la academia se ve como antes, salvo dos cosas que cambian en todas: la franja de 8 px de arriba del panel y de las páginas de la academia, que sale en aqua profundo (`#0b7a7e`), y la marca de la opción activa del menú, que pasa del aqua más claro (`#2ec4c6`) a aqua profundo. Tiene **una migración nueva**, `20261231140000_apariencias_academia`, que crea la tabla `apariencias_academia` (una fila por academia que eligió colores). **No cambia ni borra ninguna fila**: ninguna academia tiene colores al migrar. No hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 047a, sigue primero «Después de traer la historia 047a».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma, porque `schema.prisma` tiene la tabla nueva.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas, y revisa los privilegios del rol de la aplicación con la lista de `scripts/lib/rol-app.mjs`, que ya incluye la tabla nueva. Si prefieres solo las migraciones, `npm run db:migrar` y `npm run db:migrar:pruebas` las aplican, sin la semilla.
- Si la migración dice «Falta el rol aquagestion_app», ejecuta `npm run db:crear` (o `npm run db:preparar`) y vuelve a intentarlo. Está explicado en «Problemas frecuentes».

Para probarla, con `npm run dev` encendido, sigue «Probar los colores de cada academia».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/apariencia.spec.ts`, que siembra sus propias academias y deja la academia A sin colores al terminar.

## Después de traer la historia 048b

La 048b trae las imágenes de fondo de cada academia: una para escritorio y otra para celular. Las elige solo el Superadmin, en el diálogo **Apariencia** (ver «Probar las imágenes de fondo de cada academia»). Sin imágenes, la academia se ve como antes. Tiene **una migración nueva**, `20261231150000_fondos_academia`, que crea la tabla `fondos_academia` (una fila por academia y forma). **No cambia ni borra ninguna fila**: ninguna academia tiene imágenes al migrar. No hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 048a, sigue primero «Después de traer la historia 048a».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:preparar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma, porque `schema.prisma` tiene la tabla nueva.
- `npm run db:preparar` aplica la migración a las dos bases, la de desarrollo y la de pruebas, y revisa los privilegios del rol de la aplicación con la lista de `scripts/lib/rol-app.mjs`, que ya incluye la tabla nueva. Si prefieres solo las migraciones, `npm run db:migrar` y `npm run db:migrar:pruebas` las aplican, sin la semilla.
- Si la migración dice «Falta el rol aquagestion_app», ejecuta `npm run db:crear` (o `npm run db:preparar`) y vuelve a intentarlo. Está explicado en «Problemas frecuentes».

Para probarla, con `npm run dev` encendido, sigue «Probar las imágenes de fondo de cada academia».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/apariencia.spec.ts`, que también prueba las imágenes; siembra sus propias academias y deja la academia A sin colores ni imágenes al terminar.

## Después de traer la historia 049

La 049 trae el límite de alumnos por academia. Lo pone solo el Superadmin, en la lista de academias, con el botón **Límite de alumnos** (ver «Probar el límite de alumnos de cada academia»). Sin límite, la academia se ve y se inscribe como antes. Tiene **una migración nueva**, `20261231160000_limite_alumnos`, que crea la tabla `limites_alumnos` (una fila por academia, como mucho). **No cambia ni borra ninguna fila**: ninguna academia tiene límite al migrar. No hace falta `docker compose down -v`, y no se pierde nada. No hay paquetes ni variables nuevas en tu `.env`. Si todavía no tienes la 048b, sigue primero «Después de traer la historia 048b».

Si ya tenías el proyecto, haz estos pasos una vez, en la carpeta del proyecto:

```powershell
git pull
npm ci
npm run db:migrar
npm run dev
```

- `npm ci` vuelve a generar el cliente de Prisma, porque `schema.prisma` tiene la tabla nueva.
- `npm run db:migrar` aplica la migración a la base de desarrollo, la que usa `npm run dev`. No vuelve a cargar los datos de ejemplo.
- La base de pruebas la migra sola `npm test` antes de correr. Si quieres migrarla ahora, `npm run db:migrar:pruebas`.
- Si la migración dice «Falta el rol aquagestion_app», ejecuta `npm run db:crear` (o `npm run db:preparar`) y vuelve a intentarlo. Está explicado en «Problemas frecuentes».

Para probarla, con `npm run dev` encendido, sigue «Probar el límite de alumnos de cada academia».

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) incluye `e2e/pruebas/limite-alumnos.spec.ts`, que siembra su propia academia.

## Entrar a la plataforma y crear una academia de prueba

Con la historia 001, la plataforma de academias está en **http://localhost:5173/plataforma/ingresar**. La usa el
superadmin, que administra las academias y crea a los administradores de cada una (historia 002). Los demás usuarios de
cada academia entran por su propio enlace: ver "Entrar como usuario de una academia", más abajo.

1. Abre http://localhost:5173/plataforma/ingresar.
2. Escribe el correo y la clave del superadmin de desarrollo: son `SUPERADMIN_CORREO` y `SUPERADMIN_CLAVE` de tu `.env`.
   Debes llegar a la lista de academias (`/plataforma/academias`). Al principio aparecen `delfines` y `tiburones`, las
   academias de ejemplo.
3. Pulsa **Nueva academia** y escribe un nombre y un nombre corto. Por ejemplo: "Academia de prueba Norte" y
   `prueba-norte`. El nombre corto:
   - tiene de 3 a 30 caracteres: letras minúsculas sin tildes ni ñ, números y guiones;
   - no puede empezar ni terminar con guion, ni tener guiones seguidos;
   - empieza con una letra y no puede ser una palabra reservada;
   - se guarda en minúsculas aunque lo escribas con mayúsculas, y **no se puede cambiar** después de crear la academia,
     porque los enlaces que ya se hayan enviado dependen de él.
   Si el nombre corto ya está en uso, el formulario lo dice junto a ese campo.
   Al crear la academia se abre sola la ventana «Enlaces de Academia de prueba Norte», con sus dos enlaces (ver «Enlaces de la academia», más abajo).
4. Pulsa **Suspender** en la academia de prueba, escribe el motivo (es obligatorio) y confirma. Su estado pasa a
   suspendida. Sus datos se conservan.
5. Pulsa **Reactivar** y confirma. La academia vuelve a estar activa.
6. Pulsa **Cerrar sesión**. Vuelves a la pantalla de ingreso.

Cada alta, suspensión y reactivación queda registrada en la auditoría de la plataforma. Todavía no hay pantalla para
verla.

### Crear el administrador de una academia

Cada academia necesita al menos un administrador, y lo crea el superadmin (historia 002):

1. Entra como superadmin (los pasos de arriba) y, en la lista de academias, pulsa **Administradores** en la fila de la
   academia.
2. Pulsa **Crear administrador** y escribe el DNI (8 números), los nombres y los apellidos.
3. Si esa academia ya tiene una cuenta con ese DNI, el formulario lo dice junto al campo del DNI y no crea nada.
4. El administrador entra en `http://localhost:5173/a/{nombre corto}/ingresar` con su DNI. Su contraseña inicial es su
   DNI, y tiene que cambiarla al entrar.

En la misma lista, **Restablecer contraseña** devuelve la contraseña del administrador a su DNI, y lo desbloquea si
estaba bloqueado. La lista muestra también a los administradores inactivos.

Mientras la pregunta N11 de `specs/002-autenticacion-roles/spec.md` siga abierta, quien crea o restablece un
administrador conoce su contraseña inicial, que es su DNI. Por eso conviene que el administrador la cambie en su primer
ingreso.

### Enlaces de la academia

Cada academia tiene dos enlaces públicos: el de **ingreso** (`/a/{nombre corto}/ingresar`), para su personal y sus alumnos, y el de **inscripción** (`/a/{nombre corto}/inscripcion`), para quien quiere inscribirse. Se abren solos al crear la academia y, después, con el botón **Enlaces** de su fila en la lista de academias.

1. Pulsa **Enlaces** en la fila de la academia. Se abre «Enlaces de Academia de prueba Norte», con los dos enlaces completos y con la dirección que estás usando (en tu PC, `http://localhost:5173`).
2. En cada enlace, pulsa **Copiar** para llevarlo al portapapeles, o **Enviar por WhatsApp**. WhatsApp se abre con el mensaje ya escrito y sin número de destino: tú eliges a quién se lo mandas. El sistema no envía nada por su cuenta.
3. El mensaje del enlace de ingreso dice que el usuario y la primera contraseña del administrador son su DNI, y que se le pedirá cambiarla al entrar. No escribe ningún DNI. El de inscripción no habla de contraseñas.

Antes de enviar el enlace de ingreso, la ventana recuerda que la academia debe tener administrador: si no lo tiene, créalo en **Administradores** (ver «Crear el administrador de una academia»). Si la academia está suspendida, la ventana lo avisa: sus páginas no están disponibles hasta que la reactives.

### Crear o restablecer el superadmin

Solo quien administra el servidor puede crear o restablecer un superadmin: no hay registro desde la web. El comando lee
`SUPERADMIN_CORREO`, `SUPERADMIN_NOMBRE` y `SUPERADMIN_CLAVE`, además de `DATABASE_URL` de tu `.env`. Necesita Docker
encendido.

En PowerShell, dentro de la carpeta del proyecto:

```powershell
$env:SUPERADMIN_CORREO = "ana@ejemplo.test"
$env:SUPERADMIN_NOMBRE = "Ana Pérez"
$env:SUPERADMIN_CLAVE = "cambia-esta-clave-larga"
npm run plataforma:superadmin
```

- Si el correo no existe, el comando crea el superadmin y responde `Superadmin creado: ana@ejemplo.test`.
- Si el correo ya existe, cambia su nombre y su clave, y responde `Contraseña del superadmin restablecida:
  ana@ejemplo.test`. Las sesiones abiertas de ese superadmin dejan de valer.
- La clave tiene entre 12 y 128 caracteres. El comando nunca la muestra. Si algo falla, el mensaje dice qué variable
  revisar y no cambia nada.
- Las variables que escribes en PowerShell mandan sobre las de `.env`, así que la clave no tiene que quedar escrita en
  ningún archivo. Cierra la ventana cuando termines.
- Si olvidas la clave del superadmin, usa este mismo comando.
- Si te equivocas cinco veces seguidas al entrar, la cuenta queda bloqueada 15 minutos.

## Entrar como usuario de una academia

Cada academia tiene su enlace de ingreso, con su nombre corto en la dirección. Con los usuarios de ejemplo que crea
`npm run db:semilla`, puedes probarlo así:

1. Abre **http://localhost:5173/a/delfines/ingresar**. Debe aparecer el nombre de la academia, "Academia de Natación Los
   Delfines".
2. Escribe tu DNI (8 números) y tu contraseña, y pulsa **Ingresar**.
3. La primera vez, el sistema te lleva a **Cambiar contraseña**. Escribe la contraseña actual (tu DNI), la nueva y su
   confirmación, y pulsa **Guardar contraseña nueva**. La nueva debe tener de 8 a 128 caracteres y ser distinta de tu DNI
   y de la actual; no hacen falta números ni símbolos. Hasta que la cambies, el sistema no te deja ir a otra página, salvo
   para cerrar sesión.
4. Llegas a **/panel**, con tu nombre, tu rol y tu academia.
5. Para salir, pulsa **Cerrar sesión**. La cuenta se cierra en todos los dispositivos donde esté abierta.

Usuarios de ejemplo (los DNI y los nombres son inventados):

| Academia    | Usuario (DNI) | Rol           | Nombre               | Contraseña inicial |
| ----------- | ------------- | ------------- | -------------------- | ------------------ |
| `delfines`  | 10000001      | Administrador | Rosa Alvarez Prado   | 10000001           |
| `delfines`  | 10000002      | Secretaria    | Lucia Benites Rojas  | 10000002           |
| `delfines`  | 10000003      | Entrenador    | Mario Castro Vega    | 10000003           |
| `delfines`  | 10000004      | Alumno        | Diego Delgado Soto   | 10000004           |
| `delfines`  | 20000008      | Alumno        | Andrea Flores Díaz   | 20000008           |
| `delfines`  | 20000009      | Alumno        | Bruno García León    | 20000009           |
| `delfines`  | 20000010      | Alumno        | Carla Herrera Poma   | 20000010           |
| `delfines`  | 10000005      | Entrenador    | Paula Fuentes Ibarra | 10000005           |
| `tiburones` | 10000001      | Administrador | Elena Espinoza Luna  | 10000001           |

La contraseña inicial de cada uno es su DNI, y debe cambiarla al entrar. El DNI `10000001` aparece en `delfines` y en
`tiburones`: son dos cuentas distintas, una por academia (D-28).

`delfines` también tiene un teléfono de ejemplo, `+51 999 000 111`, que se ve en **Configuración** (ver "Probar la
configuración de la academia"). Además tiene un segundo entrenador (Paula Fuentes Ibarra), dos planes y ocho clases de
ejemplo (ver "Probar planes y clases"), y tres clientes con una solicitud de inscripción (ver "Probar la inscripción pública"). Además tiene una caja cerrada de
ejemplo del 2 de noviembre de 2026, de la secretaria, y una caja cerrada de hoy del administrador con un ajuste de S/ 20.00
que la corrige (ver "Probar la caja del día"). Desde la 043a, también una caja cerrada de hoy de la secretaria, con el cobro en efectivo de Carla Herrera Poma (ver «Probar los avisos y el bloqueo de la cuenta»). Además, la solicitud `AQ-SM0001` tiene un ajuste de monto de ejemplo (ver "Probar el cobro en efectivo, el ajuste y el ticket"). Desde la 045b, `delfines` tiene también a Ximena Torres Campos (DNI `20000011`), una alumna de ejemplo sin cuenta de acceso que sale en «Clases por completar» (ver «Probar el pase de clases y los avisos»).

Lo que ves en `/panel` depende del rol:

- **Administrador:** **Solicitudes de inscripción** (cobro, registro del Yape o la transferencia y ajuste de monto, ver "Probar el cobro en efectivo, el ajuste y el ticket" y "Probar el pago con Yape o transferencia") y **Nueva inscripción** (ver "Probar la foto y el panel de
  solicitudes"), **Caja** (ver "Probar la caja del día"), **Usuarios** (el personal), **Restablecer contraseña**,
  **Pagos por verificar** (ver "Probar el pago con Yape o transferencia"), **Alumnos y carnets** (ver "Probar el carnet y el QR" y "Probar el carnet del entrenador y el carnet impreso"), **Configuración** (la configuración de la academia, más abajo) y **Planes** y **Clases y horarios** (ver "Probar planes y
  clases"). **Pagos a entrenadores** (ver "Probar los pagos a entrenadores") y **Días de cierre** (ver "Probar los días de cierre"). En **Usuarios** puedes crear, desactivar,
  reactivar y restablecer al personal. No puedes desactivar ni restablecer tu propia cuenta.
- **Secretaria:** **Solicitudes de inscripción** (donde cobra en efectivo y registra el Yape o la transferencia), **Pagos por verificar** (ver "Probar el pago con Yape o transferencia"), **Alumnos y carnets** (ver "Probar el carnet y el QR" y "Probar el carnet del entrenador y el carnet impreso"), **Nueva inscripción** y **Caja** (ver "Probar la caja del día"), y
  **Restablecer contraseña**, solo para alumnos.
- **Entrenador:** en el inicio, **Tus clases de hoy**, **Mi QR** con **Ver mi carnet** (ver "Probar el carnet del entrenador y el carnet impreso") y **Cambiar contraseña** (ver "Ver el panel del entrenador"); en el menú, **Mi horario**, con sus clases, sus alumnos y la ficha de cada uno, y **Mis pagos** (ver "Probar los pagos a entrenadores"). Las demás pantallas llegan con sus historias.
- **Alumno:** en el inicio, su panel (el **Carnet digital**, **Mis datos**, **Mi mensualidad**, **Mi asistencia** y **Mi progreso**, ver "Probar el panel del alumno") y **Cambiar contraseña**; en el menú, **Mi carnet** (ver "Probar el carnet y el QR"), **Mi asistencia** y **Mi nivel**. Las demás pantallas llegan con sus historias.

Quién restablece a quién: el administrador, a cualquier usuario de su academia menos a sí mismo; la secretaria, solo a
alumnos; el superadmin, a los administradores de cada academia. Restablecer deja la contraseña igual al DNI, y la persona
la cambia al entrar. Si olvidas tu contraseña, pide en recepción que la restablezcan.

Lo que se hace aquí queda en la auditoría: el administrador lo ve en **Auditoría** (ver «Probar la auditoría»).

## Probar la configuración de la academia

La pantalla **Configuración** (historia 003) la ve solo el administrador de la academia, desde el menú del panel. Para
probarla con los datos de ejemplo:

1. Entra como administrador de `delfines` en http://localhost:5173/a/delfines/ingresar, con el DNI `10000001`. Si nunca
   cambiaste la contraseña, la inicial es `10000001` y el sistema te pide cambiarla.
2. En el menú del panel, pulsa **Configuración**. Verás el nombre de la academia, que no se cambia desde ahí,
   y el **Teléfono de la academia**, que en `delfines` es `+51 999 000 111`. La cabecera del panel lo muestra como «Contáctanos: +51 999 000 111».
3. Cambia **Intentos fallidos antes del bloqueo (intentos)** de 5 a 3 y pulsa **Guardar cambios**. Debe aparecer
   **Configuración guardada.** Cada campo tiene el botón **Usar el valor por defecto**, que vuelve a su valor inicial.
4. Pulsa **Cerrar sesión**.
5. Entra en http://localhost:5173/a/delfines/ingresar con el DNI `10000004` (el alumno de ejemplo) y una contraseña
   equivocada, por ejemplo `equivocada`. Los dos primeros intentos muestran **DNI o contraseña incorrectos.** El tercero
   muestra: «La cuenta está bloqueada por varios intentos fallidos. Intenta de nuevo en 15 minutos. Si no puedes esperar,
   pide en recepción que restablezcan tu contraseña.»
6. Prueba con la contraseña correcta (`10000004`): la cuenta sigue bloqueada hasta que pasen los 15 minutos.
7. Para desbloquearla antes, entra como administrador, pulsa **Restablecer contraseña** en el menú del panel, busca el
   DNI `10000004`, pulsa **Restablecer contraseña** y confírmalo. La contraseña vuelve a ser el DNI y la cuenta queda
   desbloqueada.
8. Vuelve a **Configuración**, pulsa **Usar el valor por defecto** en "Intentos fallidos antes del bloqueo" (vuelve a 5)
   y después **Guardar cambios**.

Estos son los campos de la pantalla, con su valor por defecto y su rango. Cada campo lo usa la historia que indica la última
columna.

| Campo                                                | Por defecto  | Rango             | Qué hace hoy                                                                      |
| ---------------------------------------------------- | ------------ | ----------------- | --------------------------------------------------------------------------------- |
| Tolerancia de tardanza (minutos)                     | 10           | de 0 a 30         | La asistencia la usa desde la 009a para marcar puntual o tarde.                                  |
| Días para marcar una mensualidad "por vencer" (días) | 5            | de 1 a 15         | La 010b la usa para el estado «Por vencer» de la mensualidad.                             |
| Intentos fallidos antes del bloqueo (intentos)       | 5            | de 3 a 10         | Ya se aplica al ingreso y al cambio de contraseña.                                 |
| Duración del bloqueo (minutos)                       | 15           | de 5 a 60         | Ya se aplica al ingreso y al cambio de contraseña.                                 |
| Teléfono de la academia                              | Sin teléfono | 6 a 20 caracteres | Ya se ve, como «Contáctanos: …», en la cabecera del panel y en las páginas públicas (ingreso, inscripción y seguimiento). |

Otras comprobaciones:

- Con una cuenta de secretaria, entrenador o alumno, **Configuración** no aparece en el menú del panel. Si entran a
  `/panel/configuracion`, la página dice «No tienes permiso para ver esta página».
- Si borras el teléfono y guardas, la academia deja de tener teléfono: desaparece de la cabecera del panel.

## Probar planes y clases

Los **planes** y las **clases** (historia 004) los configura solo el administrador, desde el menú del panel. Para
probarlos con los datos de ejemplo de `delfines`:

1. Entra como administrador de `delfines` en http://localhost:5173/a/delfines/ingresar, con el DNI `10000001`. Si nunca
   cambiaste la contraseña, la inicial es `10000001` y el sistema te pide cambiarla.
2. En el menú del panel, pulsa **Planes**. Verás dos planes de ejemplo, los dos **Vigente**: **3 veces por
   semana** (12 clases al mes, S/ 120.00, lunes, miércoles y viernes) y **2 veces por semana** (8 clases al mes, S/ 90.00,
   martes y jueves). Cada precio dice «IGV incluido».
3. Pulsa **Nuevo plan** y crea un plan de prueba: en **Nombre del plan**, `Plan de prueba`; en **Veces por semana**, `2`;
   en **Clases por mes**, `8`; **Duración (minutos)** ya trae `60`; en **Precio (S/)**, `90.00`; en **Días permitidos**,
   martes y jueves; en **Franjas permitidas**, `08:00 a 09:00`, y en **Niveles**, Básico. Pulsa **Crear plan**: debe
   aparecer **Plan «Plan de prueba» creado.** El precio se escribe con punto: con una coma (`90,00`) aparece un error junto
   a **Precio (S/)**.
4. Provoca un nombre repetido: pulsa **Nuevo plan**, escribe `plan de PRUEBA` y completa lo demás igual. Pulsa **Crear
   plan**: junto a **Nombre del plan** aparece «Ya hay un plan con ese nombre en tu academia (se comparan sin distinguir
   mayúsculas).». Pulsa **Cancelar**.
5. Pulsa **Editar** en **Plan de prueba**, quita la marca de **Plan activo** y pulsa **Guardar cambios**. El plan aparece
   como **Inactivo**: no se borra, y puedes volver a activarlo.
6. Pulsa **← Volver al inicio** y después **Clases y horarios**. Verás la semana: seis días, de lunes a sábado, por bloques de 1 hora, de
   06:00 a 21:00, y cada clase en su bloque, con su entrenador. (Hasta la 038b, cada clase mostraba su aforo; desde ella, cada bloque muestra «ocupados de cupo» o «Cerrada», ver «Después de traer la historia 038b».) En `delfines` hay ocho clases de ejemplo: el **lunes a las 18:00**, una Básico con Mario Castro y una Intermedio con Paula
   Fuentes (dos entrenadores distintos en el mismo bloque); el lunes a las 19:00, una Intermedio con Mario; el miércoles a las
   18:00, una Avanzado con Mario; el viernes a las 18:00, una Básico con Mario; y Básico a las 18:00 con Paula los
   **martes, miércoles y jueves** (estas tres las añadió la historia 005a).
7. Pulsa **Nueva clase** y crea una clase que choca: **Nivel** Avanzado, **Días** Lunes, **Bloque** 18:00 a 19:00,
   **Entrenador** «Castro Vega, Mario». (Hasta la 038b, el formulario pedía **Aforo (alumnos)** `25`.) Pulsa **Crear clase**: junto a **Días** aparece «El lunes ese
   entrenador ya tiene otra clase activa a esa hora. No se creó ninguna clase: quita ese día o elige otro entrenador.», porque
   Mario ya tiene la Básico del lunes a las 18:00. Ahora cambia **Nivel** a Básico y **Entrenador** a «Fuentes Ibarra, Paula»,
   y pulsa **Crear clase** otra vez: junto a **Días** aparece «El lunes ya hay una clase activa de ese nivel a esa hora. No se
   creó ninguna clase: quita ese día o cambia el nivel o la hora.».
8. Crea una clase que sí cabe: **Nivel** Avanzado, **Días** Viernes, **Bloque** 18:00 a 19:00, **Entrenador** «Fuentes
   Ibarra, Paula». Pulsa **Crear clase**: aparece «Clase creada: Avanzado, viernes de 18:00 a
   19:00.».
9. Crea varias clases a la vez: en **Nueva clase**, marca varios días en **Días** y pulsa el botón **Crear N clases** (N es el
   número de días marcados). Se crea una clase por día, con el mismo nivel, bloque y entrenador, o ninguna si un día
   choca. Los pasos con datos de ejemplo están en «Después de traer la historia 024».
10. Desactiva una clase: en **Editar clase**, quita la marca de **Clase activa** y pulsa **Guardar cambios**. En la grilla,
    la clase aparece con la insignia **Inactiva**, y su bloque queda libre para otra clase del mismo nivel.
11. Ver la grilla en el celular: en Chrome o Edge, pulsa **F12**, luego el icono del celular (o **Ctrl+Mayús+M**) y elige
    un modelo. También sirve reducir la ventana a menos de 768 píxeles de ancho. Verás los días como botones (**Lunes**,
    **Martes**, **Miércoles**, **Jueves**, **Viernes** y **Sábado**) y la grilla muestra un solo día; los bloques sin clases dicen
    «Sin clases». Al abrir la página aparece el día de hoy según la hora de Lima. Pulsa **Viernes** para ver las clases del
    viernes.

Otras comprobaciones:

- Con una cuenta de secretaria, entrenador o alumno, **Planes** y **Clases y horarios** no aparecen en el menú del
  panel. Si entran a `/panel/planes` o `/panel/clases`, la página dice «No tienes permiso para ver esta página».
- Las clases no tienen botón para borrarlas: se desactivan. Un plan se desactiva; uno que nunca tuvo alumnos se puede eliminar desde la 037a (ver «Después de traer la historia 037a»).
- Crea o edita un plan con **Vigente desde** en una fecha futura: aparece como **Programado**. Con **Vigente hasta** en una
  fecha pasada, aparece como **Vencido**.
- Repetir `npm run db:semilla` no duplica nada ni cambia lo que hayas editado. Los planes de ejemplo se reconocen por su
  nombre: si cambias el nombre de **3 veces por semana** o de **2 veces por semana**, la siguiente ejecución lo vuelve a
  crear. Las clases de ejemplo se reconocen por su nivel, día y bloque: si las desactivas o cambias su entrenador, no se
  vuelven a crear.

## Probar la vigencia de las clases

La vigencia de una clase (historia 031a) dice desde qué mes se dicta y hasta qué mes. Así, una clase de enero no aparece en
diciembre. Con `npm run dev` encendido y los datos de ejemplo de `delfines`:

1. Entra como administrador de `delfines` en http://localhost:5173/a/delfines/ingresar, con el DNI `10000001`, y abre
   **Clases y horarios**.
2. Pulsa **Nueva clase** y crea una clase que empieza en enero: **Nivel** Intermedio, **Días** Martes, **Bloque** 19:00 a
   20:00, **Entrenador** «Fuentes Ibarra, Paula». En **Vigencia de la clase**, en **Se dicta
   desde**, elige enero de 2027: en Chrome o Edge el campo se escribe `mm/aaaa`, así que escribe `01/2027`. Deja **Hasta**
   vacío y pulsa **Crear clase**. Debe aparecer «Clase creada: Intermedio, martes de 19:00 a 20:00.». Si ya creaste esta
   clase antes, usa el jueves a la misma hora.
3. En la grilla, el bloque del **martes de 19:00 a 20:00** muestra la clase con **Desde ene. 2027**.
4. Compara la oferta de diciembre con la de enero. Desde la 039c, la inscripción pública ofrece los meses del plan sin esperar
   a los últimos días del mes y sin subir ningún valor en **Configuración** (ver «Probar la inscripción de uno o varios
   meses»). Luego abre http://localhost:5173/a/delfines/inscripcion:
   - En **Plan y horario**, elige el **Nivel** Intermedio y el plan **2 veces por semana** (martes y jueves). En **¿Desde qué mes?**, elige **diciembre de 2026**: el martes de 19:00 aparece con los cupos de esa hora, tenga clase o no (desde la 038b; ver «Después de traer la historia 038b»).
   - Cambia **¿Desde qué mes?** a **enero de 2027**. Con el mismo nivel y plan, el martes de 19:00 sigue apareciendo, con los cupos de esa hora en enero.
   - No envíes la inscripción: esta prueba es solo de la oferta.
5. Acorta la vigencia de una clase con alumnos. En la grilla, busca una clase con **Ver alumnos (N)** y N mayor que 0: son
   los alumnos de este mes. En los datos de ejemplo es la **Básico** del **lunes a las 18:00**, con Castro Vega, Mario, si
   `npm run db:preparar` se corrió este mes. Ábrela con **Editar clase**, escribe `01/2027` en **Se dicta desde** y pulsa
   **Guardar cambios**. No se guarda nada: junto a **Se dicta desde** aparece «Tiene alumnos en diciembre de 2026: muévelos
   antes de cambiar la vigencia.». Pulsa **Cerrar** y comprueba que la clase no muestra **Desde ene. 2027**.
6. Deja la academia como estaba. Si no vas a usar la clase de prueba, desactívala con **Editar clase**: quita **Clase activa**
   y pulsa **Guardar cambios**. No tiene alumnos, así que se puede.

Otras comprobaciones:

- Las clases de ejemplo no tienen vigencia: la grilla no les pone ninguna marca, y se dictan todos los meses.
- Dos clases del mismo nivel, o del mismo entrenador, en el mismo bloque chocan aunque sus meses no se crucen. Si el horario
  sigue igual en enero, usa la misma clase y súbele el aforo (hasta la 038b; desde ella, el cupo de cada hora se escribe en **Configuración**, en **Cupos por hora**); sus alumnos de diciembre conservan la prioridad. Para cambiar
  de entrenador desde enero, edita la clase el 01/01.
- Las pruebas automáticas de la 031a corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar la inscripción pública

La inscripción (historia 005a) no pide sesión: cualquier persona la llena desde su celular o desde la PC de recepción. Con
`npm run dev` encendido, prueba el flujo completo con `delfines`:

1. Abre **http://localhost:5173/a/delfines/inscripcion**. Verás el nombre de la academia, su teléfono y el formulario
   **Inscripción**, en pasos: **¿A quién inscribes?**, **Datos personales del alumno**, **Apoderado** (solo si la persona es menor de 18 años, y va antes
   de la ficha), **Ficha médica**, **Plan y horario**, **Foto (opcional)** y **Resumen y confirmación**.
2. En **¿A quién inscribes?**, elige **A mí (soy mayor de edad)** y pulsa **Siguiente**. Después, en **Datos personales del alumno**, escribe un DNI que no esté en `delfines`, por ejemplo `30000001`, y los nombres, los
   apellidos, la fecha de nacimiento y el celular. El **Grado de estudios** es opcional, y ahora tiene también **Superior
   técnico** y **Universidad**, entre «5.° de secundaria» y «No estudia». En **Ficha médica**, el tipo de sangre es opcional:
   deja **Sin indicar** si no quieres ponerlo («No sé» es otra respuesta). El **contacto de emergencia** también es opcional
   para una persona mayor de edad: si escribes el nombre, escribe también el celular (y al revés); si no tienes a nadie,
   deja los dos vacíos. Un menor de edad sí debe tener contacto (ver «Después de traer la historia 037a»). Lo demás es
   opcional. Pulsa **Siguiente** en cada paso.
3. En **Plan y horario**, elige el **Nivel** (Básico, Intermedio o Avanzado). Verás todos los planes: los que no son de ese nivel, o que no se pueden elegir ahora, salen desactivados con su motivo. Elige un plan. Si el plan permite varios meses, elige desde qué mes y cuántos (ver «Probar la inscripción de uno o varios meses»). Después, los días del plan (tantos como indique el plan: en el de 3 veces por semana, tres) y una sola hora para todos los días. Pulsa **Siguiente**: la página calcula el monto.
4. En **Resumen y confirmación** revisa el monto, que dice «El precio ya incluye IGV.». Marca **Acepto el tratamiento de
   datos personales** y **Acepto el deslinde de responsabilidad**, y pulsa **Enviar inscripción**.
5. La página **Tu solicitud quedó registrada** muestra tu código (`AQ-` y seis caracteres), el enlace de seguimiento y hasta
   qué hora está reservado tu lugar (hora de Lima). Copia el código y el enlace: son la única forma de seguir tu solicitud.
   Si la academia tiene datos de pago (en `delfines`, sí), también verás, arriba, **¿Dudas o ya pagaste? Escríbenos por WhatsApp** con el WhatsApp de la academia para comprobantes (`987000444`) y el botón **Escribir por WhatsApp al 987000444**, que abre WhatsApp en otra pestaña con un mensaje ya escrito. Después vienen **Paga con Yape o transferencia** (con el QR de Yape, desde la 037b, el número y la transferencia) y el monto. La frase «Paga S/ … en recepción o por Yape o transferencia» dice cuánto pagar y hasta cuándo.
   Hoy no sale ningún correo: con el valor por defecto de `CORREO_PROVEEDOR`, el sistema no envía ni registra ninguno, y el enlace solo se ve en esta pantalla (ver «El correo (CORREO_PROVEEDOR)»).
6. Pulsa **Ver el seguimiento de mi solicitud**. Verás el estado **Pendiente de pago**, el plan, los días y las horas, el
   monto y la fecha límite de la reserva.
7. Para consultar con el código, abre **http://localhost:5173/a/delfines/solicitud**, escribe el código y tu DNI, y pulsa
   **Consultar**.
8. **El borrador.** Lo que escribes se guarda en esta pestaña, así que recargar la página no lo borra. Abre **http://localhost:5173/a/delfines/inscripcion**, escribe un DNI que no esté en `delfines`, por ejemplo `30000002`, los nombres, los apellidos, la fecha de nacimiento y el celular, y pasa a **Ficha médica**.
9. Recarga la página (F5). Aparece «Recuperamos los datos que habías escrito. Si elegiste una foto, vuelve a elegirla.», el formulario vuelve al paso en el que estabas (si ibas más adelante, al de **Plan y horario**, para cotizar de nuevo) y los datos están escritos. Las fotos y los consentimientos no se guardan: vuelve a elegir la foto y a marcar las casillas.
10. Pulsa **Borrar datos y empezar de nuevo**, que aparece justo antes de la barra de **Atrás** y **Siguiente** mientras hay algo escrito. El formulario queda vacío y vuelve al primer paso.
11. Abre una pestaña nueva y escribe la misma dirección a mano: el formulario sale vacío, porque el borrador es de cada pestaña y vence a las 2 horas del último cambio.

Solicitudes de ejemplo (los DNI y los nombres son inventados). Se consultan con el código y el DNI, porque sus enlaces de
seguimiento no se guardan en claro:

| Código      | DNI      | Qué verás                                                                 |
| ----------- | -------- | ------------------------------------------------------------------------- |
| `AQ-SM0001` | 20000001 | **Pendiente de pago**, con la fecha límite de su reserva y el monto de S/ 60.00 (ajuste de ejemplo de la 007a).                 |
| `AQ-SM0002` | 20000002 | **Vencida**: sin nombre ni fecha límite.                                  |
| `AQ-SM0003` | 20000003 | **Comprobante en revisión**, con un Yape pendiente de verificación de ejemplo (007b). Es la solicitud de un menor de edad con apoderado. |

Las reservas de ejemplo vigentes vencen el último día del mes en Lima, salvo la de `AQ-SM0003`, que no vence mientras su comprobante está en revisión. Después de ese día, aparecen como **Vencida**.

Otras comprobaciones:

- Con el DNI `20000001`, que ya tiene una solicitud en `delfines`, el formulario responde «Este DNI ya tiene una inscripción
  o solicitud en esta academia», y ofrece consultar con el código y el DNI.
- Si una hora se llena antes de que envíes, la página la quita de tu selección y dice «Se llenó: …». Elige otra opción.
- Con un código y un DNI que no corresponden, la consulta responde «No encontramos una solicitud con ese código y ese DNI.
  Revísalos e inténtalo de nuevo.». Es el mismo mensaje que si el código no existe.
- **Límites.** Hay límites por conexión: 60 lecturas por minuto, 30 cotizaciones por minuto, 10 envíos por hora y 10
  consultas por minuto. Cada intento cuenta, también los que fallan. En tu PC, la web pasa por Vite y la API ve todas las
  peticiones desde la misma dirección (127.0.0.1): **todas tus pruebas comparten esa conexión**. Si el formulario responde
  «Hiciste demasiados envíos desde esta conexión.», espera un rato o vuelve a ejecutar `npm run dev`: los contadores de
  minutos y de horas viven en memoria y se ponen a cero al reiniciar.
- **Reservas sin pagar.** Una conexión puede tener como mucho cinco solicitudes sin pagar. A la sexta, el formulario responde
  «Ya tienes varias reservas sin pagar desde esta conexión.». Estas reservas están en la base, así que reiniciar
  `npm run dev` no las quita: vencen solas, a las 24 horas o al fin del mes en Lima, lo que ocurra primero. Para empezar de
  cero, mira «Borrar la base de desarrollo y empezar de cero».
- **Recepción.** Las peticiones que haces con tu sesión de administrador o de secretaria (por ejemplo, desde **Nueva inscripción**) no cuentan en los límites de esta sección ni en el de reservas sin pagar. Si cierras la sesión, vuelven a contar.

## Probar la inscripción de uno o varios meses

Desde la 039c, quien se inscribe elige **desde qué mes** y **cuántos meses** seguidos (de 1 a 12), y paga todo junto con un solo pago. Sirve en la inscripción pública y en **Nueva inscripción** de recepción. Se puede elegir cualquier mes desde el mes en curso hasta doce meses después, siempre que el plan esté vigente en esos meses. No hay ventana de renovación ni apertura: «Inscripción anticipada» y «Días de prioridad para renovar» ya no existen.

Este recorrido supone que hoy es diciembre de 2026. Si ya estás en otro mes, cambia los meses de los pasos. Con `npm run dev` encendido y los datos de ejemplo de `delfines`:

**Elegir el mes y la cantidad**

1. Abre **http://localhost:5173/a/delfines/inscripcion** en una ventana privada, responde **A mí (soy mayor de edad)**, completa los datos como en «Probar la inscripción pública» y llega a **Plan y horario**.
2. Elige el **Nivel** Intermedio y el plan **2 veces por semana**. Aparecen **¿Desde qué mes?** y **¿Cuántos meses?**, con los que permite el plan. Si el plan permite un solo mes, no pregunta.
3. Elige el mes y la cantidad, por ejemplo **enero de 2027** y **3**. Debajo aparece el total con el periodo, como «3 meses · enero a marzo de 2027 · S/ …». Si cambias el mes o la cantidad, la web vuelve a pedir las horas, pero conserva los días y la hora si siguen libres.
4. Elige los días y una hora. Solo salen las horas con lugar en **todos** los meses elegidos: una hora llena en algún mes sale desactivada con «Llena en febrero», con el nombre del mes.
5. Pulsa **Siguiente**. En **Resumen y confirmación** aparecen el periodo y el total. Es un solo pago por todos los meses.

**El día 15**

6. Desde el día 15 de cada mes, quien se inscribe en línea no puede elegir el mes en curso. Ese mes sale desactivado con «Diciembre ya no se puede elegir en línea: faltan dos semanas para que termine.» (desde el día 22 dice «falta una semana») y el teléfono de la secretaria. En recepción sí se elige, y dice «Precio completo del mes». Si el día 15 llega con el formulario abierto, la web vuelve al paso del plan sin perder lo que escribiste. Estas fechas dependen del día en que pruebes; las pruebas automáticas las cubren cualquier día.

**Inscribir y cobrar**

7. Como la secretaria (`10000002`), abre **Solicitudes de inscripción** y cobra la solicitud en efectivo, como en «Probar el cobro en efectivo, el ajuste y el ticket». Hace falta tu caja abierta (ver «Probar la caja del día»). Al cobrar, la persona queda como alumna con todos los meses que compró.
8. En **Alumnos y carnets**, abre su ficha. En **Mensualidad**, la línea **Pagado hasta** dice el último día del último mes pagado de esa racha, por ejemplo «Pagado hasta el 31/03/2027».

**Renovar varios meses**

9. Como la secretaria o el administrador, abre la ficha de un alumno y pulsa **Renovar**. Elige **¿Desde qué mes?** y la cantidad de meses. El total cobra todo junto. Si uno de esos meses ya está registrado, aunque su pago esté por verificar, la web avisa y no cobra nada.

Otras comprobaciones:

- La ruta que lista los meses por separado (`/inscripcion/meses`) ya no existe: responde 404.
- Las pruebas automáticas de la 039c corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar la foto y el panel de solicitudes

La foto de la inscripción (historia 005b) es opcional, y la sube la propia persona en el mismo formulario. Con `npm run dev`
encendido:

1. Abre **http://localhost:5173/a/delfines/inscripcion** y completa el formulario como en "Probar la inscripción pública".
   En el paso **Foto (opcional)**, que es la foto del alumno para su carnet y no el comprobante de pago, pulsa **Elegir imagen** (debajo de **Elegir una foto**) y elige un JPG o un PNG de tu PC. Verás una vista previa. Si el
   archivo pesa más de 5 MB o no es JPG ni PNG, la página lo avisa antes de subirlo. También puedes seguir sin foto.
2. Pulsa **Enviar inscripción**. Al terminar, la página muestra tu código y el enlace de seguimiento, y la foto se sube sola.
   Si la subida falla, la solicitud ya está creada: la página lo dice, y puedes subir la foto desde el enlace de seguimiento.
3. Abre el enlace de seguimiento. Mientras la solicitud esté pendiente de pago, verás **Foto cargada** y la opción de cambiarla
   (**Elegir otra foto**, con el botón **Elegir imagen** debajo). Si la solicitud ya venció o se canceló, esa opción no aparece.

La foto de la inscripción se ve en el carnet del alumno, en **Alumnos y carnets**, cuando la inscripción está confirmada (ver "Probar el carnet y el QR"). Mientras tanto, para comprobar que se guardó, mira la
carpeta de "Dónde se guardan las fotos" más abajo.

Hay un límite de 10 subidas de foto por hora desde cada conexión. En tu PC, todas las pruebas comparten esa conexión (ver los
límites en "Probar la inscripción pública"), así que si te pasas, espera un rato o vuelve a ejecutar `npm run dev`.

Panel de solicitudes. Entra en **http://localhost:5173/a/delfines/ingresar** con el DNI de la administradora (`10000001`) o de
la secretaria (`10000002`), de la tabla de "Entrar como usuario de una academia". Si te pide cambiar la contraseña, cámbiala.

4. En el menú del panel, pulsa **Solicitudes de inscripción** (`/panel/solicitudes`). Verás las solicitudes **Activas**, con su
   código, nombre, DNI, teléfono, plan, días y horas, monto y fecha límite de la reserva. Cambia el filtro a **Vencidas**,
   **Canceladas** o **Todas** para ver las demás.
5. Pulsa **Cancelar** en una solicitud. El botón solo aparece en las activas y en las vencidas. Escribe el motivo (de 3 a 200
   caracteres) y confirma. La solicitud pasa a **Cancelada** y libera su lugar. La persona no recibe ningún correo,
   y en su enlace de seguimiento verá "Cancelada". Su foto no se borra.
6. En el menú del panel, **Nueva inscripción** abre en otra pestaña el formulario público de la academia, para inscribir a
   alguien en recepción.
7. En **Clases y horarios**, cada bloque muestra «ocupados de cupo» o «Cerrada» (hasta la 038b, cada clase mostraba "inscritos / aforo"). Esa grilla solo la ve el administrador.
8. Busca una solicitud: escribe en **Buscar por código, DNI o nombre** el código (`AQ-…`, con o sin el guion), el DNI completo o parte del nombre o de los apellidos, y pulsa **Buscar** (o Enter). No distingue mayúsculas ni tildes, y solo cuentan las cinco primeras palabras. La búsqueda se hace dentro del filtro que elijas: con **Activas** no aparecen las vencidas. **Quitar búsqueda** vuelve a mostrar la lista.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. Ninguna escribe en
tu carpeta `backend\almacenamiento`: usan una carpeta temporal, que se borra al terminar.

## Dónde se guardan las fotos (ALMACEN_DIRECTORIO)

La variable `ALMACEN_DIRECTORIO` de tu `.env` indica en qué carpeta se guardan las fotos, el logo de la academia y los comprobantes de pago. La semilla de la 007b escribe ahí el comprobante de ejemplo.

- **Por defecto**, si no está en tu `.env`, la carpeta es `backend\almacenamiento` dentro de tu proyecto (por ejemplo,
  `C:\proyectos\piscina\backend\almacenamiento`). Git la ignora, así que no se sube a GitHub.
- Una ruta **relativa** se cuenta desde la carpeta del proyecto. Una ruta **absoluta** también vale, con `\` o con `/`, por
  ejemplo `ALMACEN_DIRECTORIO=C:/datos/aquagestion`.
- Para cambiarla, abre `.env` con `notepad .env` y agrega una línea `ALMACEN_DIRECTORIO=...`. No copies `.env.example` encima.
  `npm run env:completar` no la agrega sola, porque en `.env.example` está comentada.

La API **no arranca** si la ruta tiene alguna de estas formas. El mensaje de error nombra la variable, pero no muestra la ruta:

- un carácter de control, como un tabulador dentro de la ruta;
- un prefijo de Windows como `\\?\C:\…` o `\\.\C:\…`, o una ruta de red como `\\servidor\recurso`;
- los caracteres `< > " | ? *`, o un `:` que no esté al principio, como en `carpeta\x:datos` o `D:carpeta`;
- un nombre que termina en punto o en espacio, como `frontend.\public`, que Windows lee como `frontend\public`;
- una carpeta dentro de `frontend\`, `packages\` o `node_modules\` del proyecto (también `frontend\public`), da igual si está en
  mayúsculas o en minúsculas. Un nombre corto de Windows, como `NODE_M~1`, que apunte allí también se rechaza.

Un nombre corto justo debajo del proyecto, como `ALMAC~1`, también se rechaza: escribe el nombre largo. Después de cambiar el
valor, guarda `.env` como UTF-8 y vuelve a ejecutar `npm run dev`.

## El correo (CORREO_PROVEEDOR)

La variable `CORREO_PROVEEDOR` de tu `.env` dice si la instalación manda correos. Hoy no hay proveedor de correo, así que su valor normal es `ninguno`.

- **Por defecto**, si no está en tu `.env`, vale `ninguno`: el sistema no envía correos, no intenta enviarlos y no los registra. La web no dice que vaya a llegar ninguno.
- **`simulado`** solo sirve en desarrollo y pruebas. Registra una línea por envío en la consola de `npm run dev`, con la academia y el tipo de correo, pero nunca el destinatario, el enlace ni el token. Con `simulado`, la web muestra los textos que hablan del correo, aunque no salga ninguno.
- **Con `NODE_ENV=production`**, `simulado` no se permite: la API no arranca y dice que la variable no puede ser `simulado` en producción.
- Para cambiarla, abre `.env` con `notepad .env` y agrega una línea `CORREO_PROVEEDOR=simulado`. No copies `.env.example` encima. Detén `npm run dev` con Ctrl+C y vuelve a ejecutarlo: la API lee la variable solo al arrancar. `npm run env:completar` no la agrega sola, porque en `.env.example` está comentada.
- Si pones otro valor (por ejemplo `Simulado` o `si`), la API no arranca. El mensaje dice que la variable debe ser `ninguno` o `simulado`, sin repetir lo que escribiste.
- En las pruebas automáticas (`npm test`), si la variable no está, vale `simulado`; no hace falta tocar nada.
- Cuando exista el proveedor real (con el hosting), tendrá su propio valor. Hasta entonces, no hay correo que probar.

## Probar la caja del día

Cada persona con permiso de caja (la secretaria y el administrador) abre y cierra **su propia caja** (historia 006a, cambiada
por la 030a). Con `npm run dev` encendido:

1. Abre **http://localhost:5173/a/delfines/ingresar** y entra como la secretaria (`10000002`) o como el administrador
   (`10000001`), de la tabla de "Entrar como usuario de una academia".
2. En el menú del panel, pulsa **Caja** (`/panel/caja`). La página se titula **Tu caja** y muestra la caja de quien entra.
   Lo que ves depende de su estado:
   - **Sin caja abierta:** el formulario **Abrir tu caja**. Escribe el **Monto inicial (S/)**, el efectivo con el que
     empiezas el día, de diez en diez céntimos. Puede ser 0.
   - **Tu caja de hoy abierta:** el resumen, la lista de movimientos y los botones **Registrar egreso** y **Cerrar caja**.
     El administrador ve además **Registrar ajuste**.
   - **Tu caja de hoy cerrada:** el resultado del cierre (esperado, contado, diferencia y observación) y el botón **Abrir
     otra caja**. Una caja cerrada no se vuelve a abrir: para seguir cobrando, abre otra.
   - **Tu caja de un día anterior abierta:** un aviso para cerrarla. Mientras siga abierta no admite egresos ni cobros, y
     solo aparece **Cerrar caja**. Antes de abrir la de hoy, hay que cerrarla.
3. Para registrar un **egreso**, pulsa **Registrar egreso** y completa la **Descripción** (de 3 a 200 caracteres), el
   **Monto (S/)** y, si quieres, el **Comprobante (opcional)**, por ejemplo `Boleta B001-123`. Un egreso sale siempre del
   efectivo: el diálogo muestra el **Efectivo disponible**, y si el monto es mayor, el sistema lo rechaza. Un egreso no se
   edita ni se borra. Si te equivocas, explícalo en la observación del cierre.
4. Para **cerrar la caja**, pulsa **Cerrar caja**. Antes de contar, el diálogo muestra el **Efectivo esperado en el cajón**
   y el esperado de Yape y de transferencia, que no suman al efectivo. Cuenta las **Monedas** y los **Billetes** (cuántas hay
   de cada valor): el **Efectivo contado** se suma solo. Escribe el **Yape declarado** y la **Transferencia declarada** que
   entraron a tu caja (si no hubo, `0`) y el **Nombre de quien recibe el efectivo**. Las diferencias aparecen mientras
   escribes. Si alguna no cuadra, la **Observación (obligatoria)** es obligatoria (de 3 a 500 caracteres). Pulsa **Cerrar caja**
   para confirmar. Si entró un movimiento mientras el diálogo estaba abierto (también la aprobación de un Yape o una
   transferencia), la página lo avisa ("Entró un movimiento nuevo: revisa el conteo.") y te muestra el esperado nuevo: revisa
   tu conteo y pulsa **Cerrar caja** otra vez.
5. Para **corregir un error de una caja ya cerrada** (solo el administrador): una caja cerrada no se reabre. Con tu caja de
   hoy abierta, pulsa **Registrar ajuste** y elige **Entra dinero** (apareció efectivo que no se había registrado) o **Sale
   dinero** (faltó efectivo o se registró de más). Escribe el **Monto (S/)**, elige la **Caja que corriges** (una caja
   cerrada de los últimos 31 días, con su fecha y su persona) y escribe el motivo (de 3 a 200 caracteres). El ajuste aparece
   en tu caja como «Ajuste», con su motivo y la caja que corrige; la caja corregida no cambia. Un egreso que dejaría el
   efectivo en negativo se rechaza, y el sistema dice cuánto hay disponible.
6. Para **cerrar la caja de otra persona** (solo el administrador), abre el detalle de su caja abierta desde **Historial de
   caja** (`/panel/cajas`) y pulsa **Cerrar caja**. Cuenta el efectivo como en el paso 4.

Un ejemplo para probar un faltante: abre la caja con **S/ 100.00**, registra un egreso de **S/ 15.50** (por ejemplo,
"Compra de útiles de limpieza") y cierra contando **S/ 80.00** (por ejemplo, 4 billetes de S/ 20), con `0` de Yape y de
transferencia. El esperado en efectivo es S/ 84.50, así que faltan **S/ 4.50**. Escribe quién recibe el efectivo y una
observación, y confirma: el resultado del cierre queda como **Faltante**, con la diferencia de **S/ 4.50** en efectivo.

Cada apertura, egreso, cierre y ajuste queda en la auditoría de la academia, que el administrador ve en **Auditoría** (ver «Probar la auditoría»).

La caja de ejemplo de `delfines` (2 de noviembre de 2026) es de la secretaria: no aparece en **Caja**, que solo muestra tu
caja de hoy o la que tengas abierta. Su historial y su PDF están en «Probar el historial y el PDF del cierre». La semilla
también deja una caja cerrada de hoy del administrador, con un ajuste de S/ 20.00 que corrige la de la secretaria. Desde la
007a, los cobros en efectivo entran a **tu caja** como ingresos y suman al efectivo esperado (ver "Probar el cobro en
efectivo, el ajuste y el ticket"). Los de Yape y transferencia entran a la caja de quien los aprueba, al aprobarlos desde
«Pagos por verificar» (ver "Probar el pago con Yape o transferencia").

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. La prueba
de navegador de la caja corre con `npm run e2e`.

## Probar dos cajas a la vez

Varias personas pueden tener su caja abierta al mismo tiempo, por ejemplo en dos turnos que se superponen. Para verlo a mano
necesitas dos sesiones: dos navegadores (por ejemplo, Chrome y Edge), o una ventana de incógnito además de la normal. Con
`npm run dev` encendido:

1. En la primera sesión, entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y abre
   **Caja**. Como la semilla no deja su caja abierta, pulsa **Abrir tu caja** con S/ 100.00.
2. En la segunda sesión, entra como el administrador (`10000001`) y abre **Caja**. La semilla deja su caja de hoy cerrada:
   pulsa **Abrir otra caja** y ábrela con S/ 50.00 (si no tienes ninguna caja de hoy, pulsa **Abrir tu caja**). Las dos cajas
   están abiertas a la vez, y cada sesión ve solo la suya.
3. Desde la sesión de la secretaria, cobra en efectivo la inscripción de **AQ-SM0001** (ver "Probar el cobro en efectivo, el
   ajuste y el ticket"). El ingreso entra a su caja: en la sesión del administrador, **Caja** no cambia.
4. Desde la sesión de la secretaria, pulsa **Cerrar caja** y cuenta el efectivo. Su cierre incluye solo lo que cobró ella.
5. Desde la sesión del administrador, abre **Caja** y pulsa **Registrar ajuste**: elige **Entra dinero**, escribe S/ 20.00 y
   un motivo (por ejemplo, «Sobre de efectivo no registrado»), y elige como **Caja que corriges** la caja de hoy de la
   secretaria, ya cerrada. El ajuste aparece en la caja del administrador como «Ajuste», y la de la secretaria no cambia.
6. En la sesión de la secretaria, **Caja** dice que su caja de hoy ya está cerrada y no se reabre. Para seguir cobrando,
   pulsa **Abrir otra caja**.
7. Para ver las dos cajas juntas, entra como el administrador (`10000001`) y abre **Cajas del día** (`/panel/cajas/dia`). La
   fecha que muestra es la de hoy, y verás una fila por cada caja de hoy, en el orden en que se abrieron:
   - la de la secretaria, **Caja de Lucia Benites Rojas**, **Cerrada**, con el **Efectivo contado** y la **Diferencia** del paso 4;
   - tu caja del paso 2, **Abierta**, sin efectivo contado ni diferencia: dice **Sin cerrar** y **—**;
   - si sembraste la semilla hoy, la caja cerrada de la administradora de ejemplo, **Caja de Rosa Alvarez Prado** (el mismo
     nombre que el tuyo), **Cerrada** y **Cuadra**, con el ajuste de S/ 20.00.

   La fila **Totales del día** dice, por ejemplo, **1 abierta y 2 cerradas**. El efectivo esperado suma todas las cajas, pero el
   **Efectivo contado** y la **Diferencia** suman solo las cerradas. Si cambias la **Fecha** al 02/11/2026, y acabas de sembrar
   la semilla, solo aparece la caja de la secretaria de ejemplo, con un sobrante de S/ 0.50. En la sesión de la secretaria,
   **Cajas del día** muestra solo las cajas que ella abrió o cerró: su caja de hoy, y no la del administrador.

Si una persona sin caja abierta intenta cobrar, la web le pide abrirla («Abre tu caja antes de cobrar.») y no confirma nada.
La prueba de navegador de dos cajas corre con `npm run e2e`.

## Probar el historial y el PDF del cierre

El historial de caja (historia 006b) lo usan el administrador y la secretaria. Con `npm run dev` encendido:

1. Abre **http://localhost:5173/a/delfines/ingresar** y entra como el administrador (`10000001`) o como la secretaria
   (`10000002`), de la tabla de "Entrar como usuario de una academia".
2. En el menú del panel, pulsa **Historial de caja** (`/panel/cajas`). Si dejas las fechas vacías, la lista muestra los
   últimos 31 días hasta hoy.
3. Para ver la **caja de ejemplo**, en **Desde** escribe **01/11/2026** y pulsa **Filtrar**. Los campos son de fecha: en
   Chrome o en Edge, escribe el día, el mes y el año. Con el rango por defecto, la caja del 2 de noviembre queda fuera a
   partir del 3 de diciembre de 2026, por eso hay que filtrar.
4. La lista muestra **Caja del 02/11/2026**, con la etiqueta **Cerrada**, el **Monto inicial** de S/ 100.00, los
   **Egresos** de S/ 15.50, el **Efectivo contado** de S/ 85.00 y la **Diferencia**, que es un sobrante de S/ 0.50. La
   abrió la secretaria de ejemplo.
5. Pulsa **Caja del 02/11/2026** para ver el detalle, de solo lectura. Muestra el resumen, los movimientos (el egreso
   "Egreso: Compra de útiles de limpieza", con el comprobante "Boleta B001-123") y el **Cierre 1**, con la observación
   "Sobró medio sol del vuelto de la compra".
6. En el **Cierre 1**, pulsa **Descargar PDF**. El botón dice "Preparando el PDF…" mientras se arma, y el navegador baja
   `cierre-caja-2026-11-02-1.pdf`. Ábrelo y revisa:
   - el nombre de la academia, "Cierre de caja", "Caja del 02/11/2026" y "Cierre 1";
   - la apertura, a las 09:00, con el monto inicial de S/ 100.00;
   - el egreso de las 10:30, y los totales: el esperado en efectivo de **S/ 84.50**, lo declarado de **S/ 85.00** y la
     diferencia de **S/ 0.50 (Sobrante)**;
   - la observación, y quién cerró la caja, el 02/11/2026 a las 18:00.
7. Si entras como la **secretaria**, solo ves las cajas que abriste o cerraste. La caja de ejemplo sí la ves, porque la
   abrió y la cerró ella; la caja de hoy del administrador no aparece. Un enlace a una caja que no te corresponde muestra "No se encontró la caja".
8. Como **administrador**, en el detalle de la caja abierta de otra persona puedes pulsar **Cerrar caja** y contar el
   efectivo (por ejemplo, la de una secretaria que se fue sin cerrarla). Una caja cerrada no se reabre: para corregirla,
   registra un ajuste (ver "Probar la caja del día").
9. Si al descargar aparece "Hay muchas descargas de PDF en curso. Espera un momento e inténtalo de nuevo.", espera unos segundos
   y vuelve a pulsar **Descargar PDF**. La API arma pocos PDF a la vez.

La prueba de navegador del historial (`e2e/pruebas/caja-historial.spec.ts`) corre con `npm run e2e`.

## Probar el cobro en efectivo, el ajuste y el ticket

El cobro en efectivo (historia 007a) lo hacen el administrador y la secretaria desde el panel de solicitudes, con **su propia caja** abierta. Con `npm run dev` encendido:

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. En **Caja** (`/panel/caja`), abre **tu caja** con el monto inicial que quieras (ver "Probar la caja del día"). Sin tu caja abierta no se cobra.
2. En el menú del panel, pulsa **Solicitudes de inscripción**. Con el filtro **Activas**, busca la tarjeta **AQ-SM0001**, de Valeria Andrea Mendoza Salas. Verás **Pendiente de pago** y el total de **S/ 60.00**. La misma tarjeta dice que el monto lo ajustó el administrador (calculado: S/ 80.00) y muestra el motivo: es el ajuste de ejemplo de la semilla.
3. Pulsa **Cobrar en efectivo**. El diálogo muestra el **Total a cobrar** y «En efectivo. El precio ya incluye IGV.». Pulsa **Cobrar S/ 60.00**. Debe aparecer **Cobro registrado: AQ-SM0001**, con «Ticket N.º» y su número.
4. Pulsa **Imprimir ticket**. Se abre la página del ticket, con la academia y su teléfono, el número, la fecha y la hora de Lima, el alumno, el plan, el mes, el método (Efectivo), el total, quién atendió y la leyenda «Comprobante interno de pago. No es un comprobante electrónico SUNAT». El DNI no aparece. Pulsa **Imprimir**: los botones no salen en el papel.
5. Vuelve a **Solicitudes de inscripción**. La tarjeta ya no está en **Activas**. Con el filtro **Confirmadas**, aparece como **Pago confirmado**, con el botón **Imprimir el ticket**.
6. El cobro también crea la cuenta de la alumna: entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `20000001` como usuario y como contraseña inicial. El sistema te pide cambiarla antes de seguir.

Si ya pasó el último día del mes en Lima, la reserva de ejemplo está vencida: la tarjeta dice **Vencida** y no se puede cobrar. Para probar el cobro, inscribe a otra persona (ver "Inscribir desde recepción", más abajo) o empieza de cero.

### Ajustar el monto (la secretaria y el administrador)

Desde la 039a, la secretaria y el administrador ajustan el monto de una solicitud pendiente de pago. El ajuste no toca la caja, así que no hace falta tener la tuya abierta. Con `npm run dev` encendido, entra como la secretaria (`10000002`) o como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**.

1. En **Solicitudes de inscripción**, busca una tarjeta **Pendiente de pago** que no sea la de `AQ-SM0001`, por ejemplo una que hayas inscrito desde recepción (ver "Inscribir desde recepción", más abajo). La de **AQ-SM0003** tiene un comprobante en revisión y no se ajusta. Pulsa **Ajustar el monto**.
2. En el diálogo **Ajustar el monto de la solicitud**, escribe el **Nuevo monto (S/)**, un número entero de soles de 1 a 99999, y el **Motivo del ajuste**, de 3 a 200 caracteres. Pulsa **Guardar ajuste**. Aparece «Monto de la solicitud AQ-… ajustado a S/ 35.00.», y la tarjeta muestra el total nuevo y la línea **Ajuste**, con «Monto ajustado (calculado: S/ …). Motivo: …».

Otras comprobaciones:

- El entrenador y el alumno no ven **Ajustar el monto**, y la API responde 403 si lo piden directamente.
- Un monto con céntimos (por ejemplo, `35.50`), cero o más de 99999 no se acepta: el diálogo lo dice junto al campo.
- Solo se ajusta una solicitud **Pendiente de pago**. Con un comprobante en revisión, ya cobrada, vencida o cancelada, el botón no aparece y la API responde 409 `SOLICITUD_NO_AJUSTABLE`. Con un pago rechazado, la web tampoco muestra el botón.
- Si la secretaria tiene abierto el diálogo **Cobrar en efectivo** cuando cambias el monto, al cobrar aparece «El monto cambió desde que lo viste: ahora es S/ …». Debe revisarlo y volver a cobrar: nunca se cobra un monto que no vio.

### Inscribir desde recepción

1. Con tu sesión abierta como administrador o secretaria, en el menú del panel pulsa **Nueva inscripción**. Se abre en otra pestaña el formulario público de la academia.
2. Llena el formulario como en "Probar la inscripción pública" y pulsa **Enviar inscripción**. La solicitud queda **Pendiente de pago**, y ya puedes cobrarla en efectivo desde **Solicitudes de inscripción**.
3. Las peticiones que haces con tu sesión no cuentan en los límites por conexión del formulario (lecturas, cotizaciones, envíos, consultas y fotos) ni en el de cinco reservas sin pagar, así que puedes inscribir a varias personas seguidas desde la PC de recepción. Cada solicitud queda registrada con el usuario que la inscribió. Si tu cuenta se desactiva mientras inscribes, el envío responde 401 y no guarda nada.

### Lo que ve la persona al confirmarse

1. Con su código y su DNI, en **http://localhost:5173/a/delfines/solicitud** (o con su enlace de seguimiento), la solicitud pasa a **Pago confirmado**. Aparecen el método, la fecha de confirmación y el número de ticket, el texto «Tu pago está confirmado y tu inscripción quedó lista. Para ingresar usa tu DNI como usuario y como contraseña inicial…» y el enlace **Ingresar con mi DNI**.
2. El correo de pago confirmado iría al alumno y, si es menor de edad, también a su apoderado, pero hoy no sale ninguno: con el valor por defecto de `CORREO_PROVEEDOR`, el sistema no envía ni registra correos (ver «El correo (CORREO_PROVEEDOR)»).

### Datos de ejemplo de esta historia

- `delfines` tiene un ajuste de monto de ejemplo en la solicitud **AQ-SM0001**: S/ 60.00, con el motivo «Descuento de ejemplo autorizado por la dirección». La semilla lo escribe directamente en la base, sin pasar por la API, así que **no queda en la auditoría** de la academia: la auditoría registra solo lo que se hace por la API. Repetir `npm run db:preparar` no lo duplica ni cambia un ajuste que hayas editado.
- La semilla de la 007a no crea pagos. El único pago de ejemplo de la 007b es un Yape pendiente de **AQ-SM0003** (ver "Probar el pago con Yape o transferencia"). Tampoco crea la cuenta de la alumna de **AQ-SM0001** (DNI `20000001`): aparece al cobrarle, con su DNI como usuario y como contraseña inicial, y debe cambiarla al entrar, como los usuarios de la tabla de "Entrar como usuario de una academia".
- Los nombres y los DNI de estas solicitudes son inventados.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar el pago con Yape o transferencia

El pago por Yape o transferencia (historia 007b) tiene dos partes: la persona sube el comprobante desde su enlace de seguimiento, o recepción lo registra desde **Solicitudes de inscripción** (historia 023a), y la secretaria o el administrador lo aprueba o lo rechaza en **Pagos por verificar**. Con `npm run dev` encendido:

**Ver el comprobante de ejemplo**

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. En el menú del panel, pulsa **Pagos por verificar**. Verás la tarjeta de **AQ-SM0003**, con el número de operación `00123456`, el monto de la solicitud y la fecha de la operación.
2. Pulsa **Ver el comprobante**. Se abre **Comprobante de AQ-SM0003** con la imagen de ejemplo, que es una imagen generada, sin datos reales.

**Aprobar** (necesita tu caja abierta)

3. Abre tu caja en **Caja** (ver "Probar la caja del día"). Sin ella, el diálogo dice «Abre tu caja antes de aprobar el pago» y no deja confirmar.
4. En la tarjeta de **AQ-SM0003**, pulsa **Aprobar**. En el diálogo **Aprobar el pago: AQ-SM0003**, revisa el monto y pulsa el botón de aprobar, que lleva el monto (**Aprobar S/ …**).
5. Aparece **Pago aprobado: AQ-SM0003**, con el monto, el número de ticket y los botones **Cerrar** e **Imprimir ticket**. El ingreso queda en tu caja de hoy como Yape, así que no suma al efectivo esperado del cierre.
6. El alumno de **AQ-SM0003** (DNI `20000003`) ya tiene cuenta: entra con su DNI como usuario y como contraseña inicial, y el sistema le pide cambiarla.

**Rechazar** (no necesita caja)

7. Para probar el rechazo, primero envía otro comprobante (ver «Enviar un comprobante», más abajo). En su tarjeta, pulsa **Rechazar**, escribe el motivo (de 3 a 200 caracteres, por ejemplo «La imagen no se lee») y pulsa **Rechazar el pago**. Aparece «Pago de … (código) rechazado. El cliente verá el motivo en su seguimiento.»

**Enviar un comprobante** (desde el enlace de seguimiento)

8. Inscribe a una persona nueva desde el formulario público (ver "Probar la inscripción pública"). En la pantalla de confirmación, pulsa **Ver el seguimiento de mi solicitud**. Verás **Pendiente de pago**. Arriba aparece **¿Dudas o ya pagaste? Escríbenos por WhatsApp**, con el número `987000444` y el botón **Escribir por WhatsApp al 987000444**: abre WhatsApp en otra pestaña con el código, tu primer nombre y el monto ya escritos. Después están los datos de pago de la academia (**Yape**, con su QR si lo tiene, y **Transferencia**) y, al final, el formulario **Pagar con Yape o transferencia**. La consulta con código y DNI no muestra los datos de pago ni el formulario: solo el enlace de seguimiento los tiene. El sistema no envía nada, y el mensaje no lleva la foto: la adjuntas tú en WhatsApp.
9. Elige el método (**Yape** o **Transferencia bancaria**) y escribe el número de operación, que está en tu comprobante. Deja el monto con el total, pon la fecha de la operación (entre el día de tu solicitud y hoy) y elige una imagen JPG o PNG de hasta 5 MB, de entre 100 y 8000 píxeles por lado. Pulsa **Enviar comprobante**: la solicitud pasa a **Comprobante en revisión** y el cupo sigue reservado.
10. Si envías un número de operación que ya se usó, la web dice «Ese número de operación ya se registró». Si el monto no es el total, dice «El monto debe ser igual al total a pagar» y lo corrige.

**Registrar el Yape o la transferencia desde recepción** (sin el enlace de seguimiento; historia 023a)

11. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y pulsa **Solicitudes de inscripción**. Busca una tarjeta **Pendiente de pago** o **Pago rechazado**, por ejemplo la que inscribiste desde recepción (ver "Inscribir desde recepción"), y pulsa **Registrar el Yape o la transferencia**. La tarjeta de **AQ-SM0003** ya tiene un comprobante en revisión y no sirve para esto.
12. En el diálogo **Registrar Yape o transferencia: AQ-…**, elige el **Método de pago**, escribe el **Número de operación**, deja el **Monto pagado (S/)** con el total, pon la **Fecha de la operación** (entre el día de la solicitud y hoy) y elige una imagen JPG o PNG de hasta 5 MB. Pulsa **Registrar comprobante**. Aparece **Comprobante registrado. Queda en Pagos por verificar.**
13. Ese comprobante aparece en **Pagos por verificar**. Registrarlo no pide caja: funciona aunque tu caja esté cerrada. Para inscribir a la persona, apruébalo allí con tu caja abierta, como en los pasos 3 a 5.

**Datos de pago**

14. En **Configuración** (`/panel/configuracion`), el grupo **Datos de pago** tiene **Número de Yape**, **Titular del Yape**, **Banco de la transferencia**, **Número de cuenta**, **CCI**, **Titular de la cuenta** y **WhatsApp de la academia para enviar comprobantes** (un celular de 9 dígitos que empieza con 9; los espacios y guiones se ignoran). Los que dejes vacíos no se muestran al cliente. El WhatsApp puede ir solo, pero si solo lo pones, la página de seguimiento sigue diciendo que la academia no publicó sus datos de pago, y muestra el WhatsApp arriba. Si lo dejas vacío, el botón usa el teléfono de la academia cuando es un celular; con un fijo, la página dice «¿Dudas o ya pagaste? Llama a la academia al …». Sin Yape ni transferencia, el seguimiento dice «La academia todavía no publicó sus datos de pago en esta página».

**Otras comprobaciones**

- La secretaria y el administrador ven **Pagos por verificar**. El entrenador y el alumno no, y la API responde 403 si la piden directamente.
- Un comprobante de un mes que ya terminó aparece con la marca **Mes terminado**. Se puede aprobar o rechazar; si lo rechazas, el cliente ya no podrá volver a pagar.
- Un comprobante ya rechazado no se puede aprobar: la web dice «Este comprobante ya se había rechazado, así que no se puede aprobar. Actualizamos la lista».
- Con tu caja cerrada, el botón **Aprobar** no se activa, y el rechazo sigue funcionando.
- El bloque de WhatsApp solo aparece en **Pendiente de pago** y en **Pago rechazado**, en la confirmación y en el seguimiento. Usa el WhatsApp de la academia para comprobantes o, si lo dejas vacío, su teléfono cuando es un celular. Lo que envías por WhatsApp no cambia el estado: la solicitud sigue como está hasta que subas el comprobante en el seguimiento o recepción lo registre desde **Solicitudes de inscripción**.

**Datos de ejemplo**

- `delfines` trae el Yape pendiente de **AQ-SM0003** (paso 1), con su comprobante de ejemplo y los datos de pago de ejemplo, que incluyen el WhatsApp `987000444` en una base nueva (ver "Después de traer la historia 023b"). Repetir `npm run db:preparar` no lo duplica, no vuelve a poner un dato de pago que hayas quitado y no cambia lo que hayas aprobado o rechazado.
- Los nombres y los DNI de estas solicitudes son inventados.
- Desde la 037b, `delfines` trae también un QR de Yape de ejemplo, que no sirve para pagar (ver «Después de traer la historia 037b»).

## Probar el carnet y el QR

El carnet (historia 008a) tiene dos vistas: **Mi carnet**, para el alumno, y **Alumnos y carnets**, para el administrador y la secretaria. Un cliente que todavía no ha pagado no tiene carnet: el carnet y el QR aparecen cuando su pago se confirma. Con `npm run dev` encendido:

**Confirmar el pago de AQ-SM0001**

1. Si todavía no cobraste a **AQ-SM0001** (ver "Probar el cobro en efectivo, el ajuste y el ticket"), entra como la secretaria (`10000002`), abre tu caja en **Caja** (ver "Probar la caja del día") y cóbrala en efectivo. Así la cuenta de **Valeria Andrea Mendoza Salas** (DNI `20000001`) pasa a ser de alumna, con su QR. Si la reserva de ejemplo ya venció, usa otra inscripción (ver "Inscribir desde recepción").
2. También sirve aprobar el Yape de **AQ-SM0003** (DNI `20000003`, Mateo Quispe Rojas) en **Pagos por verificar** (ver "Probar el pago con Yape o transferencia"). Los pasos de abajo son los mismos, con su DNI.

**Buscar al alumno y ver su carnet**

3. En el menú del panel, pulsa **Alumnos y carnets**: se abre la pantalla **Alumnos**. En el campo **Buscar por DNI o nombre** escribe `20000001`, o parte del nombre (por ejemplo, `Mendoza`), y pulsa **Buscar**. Escribe los 8 dígitos del DNI o al menos 2 letras: con menos, la web lo dice junto al campo.
4. La fila muestra **Mendoza Salas, Valeria Andrea**, el nivel, la insignia **Activo**, la de su mensualidad (o «Sin mensualidad») y **Foto pendiente**, porque la semilla no trae foto. La lista no muestra el DNI. Pulsa el nombre.
5. Se abre **Carnet del alumno**, con el carnet: la academia, la foto o «Foto pendiente», el nombre, el DNI, el nivel, el plan, el horario, la vigencia (con «vigente hoy» o «no vigente hoy») y el QR, con la fecha y la hora en que se generó.
6. Pulsa **Descargar PDF**. Se descarga `carnet.pdf`: una hoja A4 vertical con la tarjeta de 54 × 86 mm para recortar, con su línea punteada alrededor. Como la academia de ejemplo no tiene logo, la hoja trae solo el frente, con el símbolo de Mybra Tech en el encabezado, y no hay dorso (para imprimirla, ver "Probar el carnet del entrenador y el carnet impreso"). No dice «Datos al» ni otra fecha. El nombre del archivo no lleva nombres ni DNI.

**Regenerar el QR**

7. En el carnet, pulsa **Regenerar QR**. En el diálogo **Regenerar el QR**, escribe un motivo de 3 a 200 caracteres (por ejemplo, «Perdió el carnet») y pulsa **Regenerar el QR**. El carnet muestra un QR nuevo, y la web dice: «Se generó un QR nuevo. El anterior ya no sirve: imprime el carnet nuevo y entrégaselo al alumno.»
8. Un doble clic en **Regenerar el QR** no genera dos QR nuevos. El motivo queda en la auditoría de la academia, que el administrador ve en **Auditoría** (ver «Probar la auditoría»).

**Entrar como alumno a Mi carnet**

9. Cierra la sesión y entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `20000001` como usuario y como contraseña inicial. Cambia la contraseña, como en "Entrar como usuario de una academia".
10. En el menú, pulsa **Mi carnet**: en el celular, **Carnet** en la barra de abajo; en la tablet, su ícono en el riel; en la PC, **Mi carnet** en el menú de la izquierda. Verás tu carnet con el QR nuevo, en grande, y el botón **Descargar PDF**. La tarjeta **Carnet digital** del inicio muestra el mismo QR. No hay botón para regenerar el QR: el alumno solo ve su carnet.

**Otras comprobaciones**

- El entrenador no ve **Alumnos y carnets** ni **Mi carnet** en el menú, y la API responde 403 si pide el carnet de un alumno o la búsqueda. Su propio carnet está en su inicio, con **Ver mi carnet** (ver "Probar el carnet del entrenador y el carnet impreso"). Un alumno no ve **Alumnos y carnets**, y si pide por la API el carnet de otro alumno, recibe 403.
- Un cliente con la solicitud pendiente de pago no aparece en la búsqueda, aunque escribas su DNI completo, y no tiene carnet.
- La cuenta de ejemplo `10000004` (Diego Delgado Soto, rol Alumno) no tiene carnet: la semilla no la registra como alumna, y **Mi carnet** le muestra «No encontramos este carnet. Puede que el alumno ya no esté en tu academia.»

**Datos de ejemplo**

- La semilla no crea ningún alumno con carnet: los clientes de ejemplo son `CLIENTE` hasta que pagan, y el carnet aparece cuando se confirma su solicitud (**AQ-SM0001** o **AQ-SM0003**). Repetir `npm run db:preparar` no cambia los QR que ya existen.

Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar el carnet del entrenador y el carnet impreso

Desde la 047a, cada entrenador tiene su carnet, con su foto y su QR, y recepción tiene la lista **Carnets de entrenadores**. El carnet impreso también cambia para todos: una tarjeta vertical de 54 × 86 mm, con su frente y, si la academia tiene logo, su dorso. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, pulsa **Cerrar sesión** entre un paso y otro cuando cambies de cuenta.

**Mi carnet, como entrenador**

1. Entra como Mario (`10000003`) en **http://localhost:5173/a/delfines/ingresar**. Cambia la contraseña la primera vez, como en "Entrar como usuario de una academia".
2. En tu inicio, en la sección **Mi QR**, pulsa **Ver mi carnet**. Se abre **Mi carnet**, con la tarjeta: «Carnet de entrenador», el nombre de la academia, **Foto pendiente** (la semilla no trae fotos), **Mario Castro Vega**, el DNI `10000003`, «Entrenador» y el QR grande, con «Muestra este QR en la entrada de la piscina.».
3. Pulsa **Descargar PDF**. Se descarga `carnet.pdf`: una hoja A4 vertical con la tarjeta de 54 × 86 mm, su línea punteada y la instrucción «Recorta por la línea punteada y plastifica.». Como la academia de ejemplo no tiene logo, no hay dorso. Para comprobar el tamaño:
   - imprime en papel normal; en el diálogo de impresión elige **Tamaño real** o **100 %**, y no **Ajustar a la página** (el nombre de la opción cambia según el programa);
   - mide la tarjeta impresa con una regla: debe medir 54 × 86 mm, y su línea punteada, 58 × 90 mm.
4. Pulsa **Agregar foto**. En el cuadro, la línea dice **Entrenador: Mario Castro Vega**. Elige **Elegir un archivo** y luego **Elegir imagen**, con un JPG o un PNG que no sea de nadie real (un dibujo o un paisaje), y pulsa **Guardar foto**. Aparece «Se guardó tu foto.» y el botón dice **Cambiar foto**. Esa foto no pasa por **Aprobaciones**.
5. Pulsa **Cerrar sesión**.

**Carnets de entrenadores, para recepción**

6. Entra como la secretaria (`10000002`) y pulsa **Alumnos y carnets**. Debajo del texto de la pantalla, pulsa **Carnets de entrenadores**. La lista sale por apellidos: **Mario Castro Vega**, con la foto que puso él, y **Paula Fuentes Ibarra**, con **Foto pendiente**. Cada uno tiene su DNI. Si un entrenador no tiene QR, sale **QR sin generar**.
7. Pulsa **Ver carnet** en la fila de Paula. Se abre su carnet, con **Descargar PDF**, **Agregar foto**, **Cambiar su QR** y **Cerrar**.
8. Pulsa **Agregar foto**: el cuadro dice **Entrenador: Paula Fuentes Ibarra**. Sube una imagen de prueba y pulsa **Guardar foto**. Aparece «Se guardó la foto de Paula Fuentes Ibarra.», y la lista se actualiza: Paula ya tiene su miniatura.
9. Pulsa **Cambiar su QR**, escribe un motivo (por ejemplo, «Prueba del carnet») y pulsa **Cambiar QR**. Aparece «Se cambió el QR de Paula Fuentes Ibarra. Si tiene un carnet impreso, imprime uno nuevo.». El QR anterior deja de servir: si después pruebas la asistencia de los entrenadores, usa el QR nuevo (ver "Probar la asistencia de los entrenadores").
10. Pulsa **Cerrar sesión**.

**Lo que no ve cada uno**

11. Entra como Paula (`10000005`). **Ver mi carnet** le muestra su carnet, no el de Mario, y en su menú no aparece **Alumnos y carnets**. Si abres `http://localhost:5173/api/carnets/entrenadores` con su sesión, la API responde 403.

**Con logo: el frente y el dorso**

12. Entra como el administrador (`10000001`) y sube un logo como en "Probar el logo de la academia" (pasos 1 y 2). Después, entra como Mario, abre **Mi carnet** y pulsa **Descargar PDF**: la hoja trae el frente y el dorso, uno al lado del otro, con la instrucción «Recorta por la línea punteada, pega el frente y el dorso, y plastifica.». El dorso tiene el logo en un cuadro blanco y el nombre de la academia, y no lleva datos de la persona. Recorta, pega el frente y el dorso, y plastifica.
13. Para quitar el logo, sigue el paso 5 de "Probar el logo de la academia". La hoja vuelve a salir con solo el frente.

Esta sección no está probada en la PC del responsable (Windows con Docker). Los textos son los que muestra el código de la pantalla y del PDF, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la descarga de todos los carnets

Con `npm run dev` encendido y los datos de ejemplo de `delfines`. La academia de ejemplo no tiene logo, así que el archivo sale solo con frentes. Para probar el dorso, sube antes un logo (paso 6).

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y pulsa **Alumnos y carnets**. Debajo del texto de la pantalla, pulsa **Descargar carnets**.
2. La ventana **Descargar carnets** dice cuántos alumnos activos hay de este mes y cuántos entrenadores (en los datos de ejemplo, Mario y Paula), cuántos carnets salen sin foto y sin QR, y que salen sin dorso porque la academia no tiene logo. Para la secretaria, «Sube el logo en Configuración» aparece solo como texto: lo puede hacer únicamente el administrador.
3. Pulsa **Descargar**. Se descarga `carnets.pdf`. Ábrelo y comprueba:
   - cada hoja trae hasta nueve tarjetas de 54 × 86 mm, con su línea punteada alrededor;
   - cada tarjeta tiene el frente: el nombre, el DNI, la foto o «Foto pendiente», y el QR;
   - la instrucción de arriba dice «Imprime a una sola cara, en tamaño real (100 %)», y no hay hojas de dorsos.
4. Imprime la primera hoja en papel normal, con **Tamaño real** o **100 %** (no **Ajustar a la página**), y mide una tarjeta con una regla: debe medir 54 × 86 mm.
5. Pulsa **Cerrar sesión** y entra como el administrador (`10000001`). Pulsa **Auditoría** y busca la fila **Descargó los carnets**, del tipo «Consultas y descargas»: aparece con el nombre de la secretaria.
6. Para probar el dorso, entra como el administrador, sube un logo como en «Probar el logo de la academia» (pasos 1 y 2) y vuelve a descargar como la secretaria. Ahora la ventana ya no dice que los carnets salen sin dorso, y pide imprimir a doble cara por el borde largo: cada hoja de frentes va seguida de la de sus dorsos, con las columnas en espejo, para que cada dorso caiga detrás de su frente.

Notas:

- La búsqueda y los filtros de la lista no cambian el archivo: siempre trae a todos.
- Si pulsas **Descargar** otra vez mientras se arma, puede aparecer «Ya se está preparando una descarga de carnets. Espera a que termine y vuelve a intentarlo.».
- Si tu impresora no imprime a doble cara, imprime primero las páginas impares (1, 3, 5…), que son los frentes, y después, con las hojas dadas vuelta como indique la impresora, las pares (2, 4, 6…), que son los dorsos. Como alternativa, imprime solo los frentes y pega cada dorso detrás a mano.

Esta sección no está probada en la PC del responsable (Windows con Docker). Los pasos y los textos salen del código de la pantalla y del E2E. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar los colores de cada academia

Desde la 048a, el Superadmin elige dos colores para cada academia: el de los botones y el de los encabezados. El de los botones se ve en los botones principales, los enlaces y la opción activa del menú; el de los encabezados, en la franja de arriba y en el encabezado del carnet, en pantalla y en el PDF. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, pulsa **Cerrar sesión** entre un paso y otro cuando cambies de cuenta.

**Elegir los colores, como Superadmin**

1. Entra a **http://localhost:5173/plataforma/ingresar** con tu superadmin (ver «Entrar a la plataforma y crear una academia de prueba»). Llegas a **Academias**.
2. En la fila de **Delfines**, pulsa **Apariencia**. Se abre «Apariencia de Academia de Natación Los Delfines». Cada color dice **Por defecto** mientras no tenga uno elegido.
3. En **Color de los encabezados**, escribe `#dc2626`. Se acepta, porque se lee con texto blanco.
4. En **Color de los botones**, escribe también `#dc2626`. No se acepta: aparece «Con este color el texto no se lee. Elige uno más oscuro.» y **Guardar colores** queda desactivado. Pulsa **Usar un tono más oscuro**: el campo pasa al tono más parecido que sí se lee.
5. Mira la **Vista previa**: el encabezado de un carnet de alumno con el nombre de la academia, un **Botón**, el mismo botón con el cursor encima, un **Enlace de ejemplo** y la **Opción activa del menú**. Muestra el nombre de la academia y el símbolo de Mybra Tech, pero no su logo ni sus datos internos.
6. Pulsa **Guardar colores**. Aparece «Colores guardados.».
7. Pulsa **Cerrar** y mira la fila de **Tiburones**: su **Apariencia** sigue con **Por defecto**. Lo que guardas en una academia no cambia la otra.

**Ver los colores en la academia**

8. Entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**. La primera vez, cambia la contraseña, como en «Entrar como usuario de una academia». Verás la franja de arriba en rojo (`#dc2626`), y los botones principales, los enlaces y la opción activa del menú con el color de los botones que guardaste, con el tono que te puso la página.
9. Abre **http://localhost:5173/a/delfines/inscripcion** (no hace falta sesión): lleva los mismos colores.
10. Cierra sesión y entra como Mario (`10000003`). En su inicio, pulsa **Ver mi carnet**: el encabezado de la tarjeta sale en rojo, con el texto blanco. Pulsa **Descargar PDF**: el encabezado del frente sale en el mismo color. Como la academia de ejemplo no tiene logo, la hoja sale solo con el frente.
11. Cierra sesión y entra como la alumna Andrea (`20000008`), con el cambio de contraseña la primera vez. En su inicio, el **Carnet digital** tiene el encabezado en rojo. (Diego, `10000004`, no tiene ficha de alumno en los datos de ejemplo, así que no sirve para esta prueba.)

**Restablecer**

12. Como Superadmin, pulsa **Apariencia** en la fila de **Delfines**, pulsa **Restablecer** y luego **Guardar colores**. Aparece «Colores guardados.». **Restablecer** solo cambia lo que ves en el diálogo: no se aplica hasta que guardas. Al volver a entrar, Delfines se ve como antes.

**Lo que no cambia**

- Una academia **suspendida** no muestra el botón **Apariencia**: reactívala para cambiar sus colores.
- El administrador y el resto del personal no eligen colores ni los ven en **Configuración**: solo los elige el Superadmin.
- Los colores no cambian el PDF del cierre de caja, los reportes, los Excel, los correos ni el ticket impreso, que siguen como antes. Las imágenes de fondo se eligen aparte, en el mismo diálogo (ver «Probar las imágenes de fondo de cada academia»).

Esta sección no se ha probado todavía en la PC del responsable (Windows con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática cubre estos pasos (`e2e/pruebas/apariencia.spec.ts`). Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las imágenes de fondo de cada academia

Desde la 048b, el Superadmin pone a cada academia dos imágenes de fondo: una para escritorio (horizontal) y otra para celular (vertical). Se ven detrás de las páginas públicas de la academia (el ingreso, la inscripción y el seguimiento de una solicitud), con un velo que deja leer el texto. El panel y las pantallas de la plataforma no las usan. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, pulsa **Cerrar sesión** entre un paso y otro cuando cambies de cuenta.

Necesitas dos imágenes de prueba en JPG o PNG, de hasta 5 MB: una horizontal (por ejemplo, de 1920 × 1080) y una vertical (de 1080 × 1920). Usa imágenes inventadas, sin datos reales.

**Elegir las imágenes, como Superadmin**

1. Entra a **http://localhost:5173/plataforma/ingresar** con tu superadmin (ver «Entrar a la plataforma y crear una academia de prueba»). Llegas a **Academias**.
2. En la fila de **Delfines**, pulsa **Apariencia**. Debajo de los colores aparecen dos secciones: **Fondo para escritorio** y **Fondo para celular**. Cada una dice **Sin imagen** mientras no tenga una.
3. En **Fondo para escritorio**, pulsa **Elegir imagen** y elige la horizontal. Aparece una vista previa con el velo y una tarjeta de ejemplo. Pulsa **Guardar imagen**: aparece «Imagen guardada.».
4. En **Fondo para celular**, elige la vertical y pulsa **Guardar imagen**. Con las dos guardadas ya no aparece «Se usará también en el celular.», porque ese aviso solo sale cuando hay una.
5. Prueba los avisos. Si eliges un archivo que no es JPG ni PNG (un GIF o un PDF), aparece «Elige una imagen JPG o PNG.» y no se puede guardar. Si eliges una imagen vertical para escritorio, aparece «Esta imagen puede verse borrosa o muy recortada.»: es solo un aviso, y puedes guardarla igual. Pulsa **Descartar** para dejarla sin guardar.

**Ver las imágenes en la academia**

6. Abre **http://localhost:5173/a/delfines/ingresar** sin sesión: detrás de la tarjeta del ingreso se ve la imagen. Si la ventana es más ancha que alta, sale la de escritorio; si no, la de celular.
7. Cambia la forma de la ventana del navegador (por ejemplo, con las herramientas de desarrollo y el modo de dispositivo móvil, en vertical): la imagen cambia sin recargar la página.
8. Abre **http://localhost:5173/a/delfines/inscripcion** (no hace falta sesión): lleva la misma imagen, y el formulario va sobre un panel opaco del color de la página, así que el texto se lee.
9. Entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**. Su panel no lleva imagen de fondo: solo se ven los colores de la 048a.
10. Abre **http://localhost:5173/a/tiburones/ingresar**: Tiburones no tiene imágenes, así que se ve el fondo liso de siempre.

**Quitar**

11. Como Superadmin, pulsa **Apariencia** en la fila de **Delfines**, pulsa **Quitar** en la sección de escritorio y luego **Sí, quitar**. Aparece «Imagen quitada.». Si pulsas **No, dejarla**, no se quita nada.
12. En la sección de celular aparece ahora «Se usará también en el escritorio.». Abre otra vez **http://localhost:5173/a/delfines/ingresar** en la ventana horizontal: se ve la de celular.
13. En la sección de celular pulsa **Quitar** y luego **Sí, quitar**. Abre **http://localhost:5173/a/delfines/ingresar** de nuevo: Delfines vuelve a verse con el fondo liso.

**Lo que no cambia**

- Una academia **suspendida** no muestra el botón **Apariencia**, y su página pública no muestra la imagen: reactívala para cambiarla.
- El administrador y el resto del personal no suben imágenes ni las ven en **Configuración**: solo las elige el Superadmin.
- Las imágenes no salen en el PDF del cierre de caja, los reportes, los Excel, los correos ni el ticket impreso.
- Las imágenes se guardan aparte de los colores: **Restablecer** y **Guardar colores** no las tocan.

Esta sección no se ha probado todavía en la PC del responsable (Windows con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática cubre lo principal de estos pasos (`e2e/pruebas/apariencia.spec.ts`). Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el límite de alumnos de cada academia

Desde la 049, el Superadmin pone a cada academia un límite de alumnos activos. Cuando la academia está llena, no entran personas nuevas, ni en línea ni desde recepción, y se les dice antes de pagar. Quien ya es alumno, quien tiene un pago en verificación y la renovación siguen igual. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, que empieza sin límite, pulsa **Cerrar sesión** entre un paso y otro cuando cambies de cuenta.

**Poner el límite, como Superadmin**

1. Entra a **http://localhost:5173/plataforma/ingresar** con tu superadmin (ver «Entrar a la plataforma y crear una academia de prueba»). Llegas a **Academias**.
2. En la fila de **Delfines** lee el texto debajo del nombre: **N alumnos activos · sin límite**. Anota N, que es el número de alumnos activos.
3. Pulsa **Límite de alumnos**. Se abre «Límite de alumnos de Academia de Natación Los Delfines», con «Ahora: N alumnos activos.» y el campo **Límite de alumnos activos**. Escribe un número menor que N, por ejemplo N − 1, y pulsa **Guardar**.
4. Antes de guardar aparece «Hay N alumnos activos. Nadie pierde su lugar, pero no entrarán personas nuevas.». Es solo un aviso: el límite se guarda igual. La fila dice ahora **N de N − 1 alumnos activos**.

**Ver el consumo y el aviso, como secretaria o administrador**

5. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. En su inicio aparece **N de N − 1 alumnos activos**, con «Con este mes o el siguiente pagado» y el aviso «No se aceptan inscripciones nuevas: los alumnos activos y las inscripciones en curso llegaron al límite. Pide la ampliación a Mybra Tech. Tus alumnos pueden renovar con normalidad.». El administrador (`10000001`) lo ve igual, arriba de sus indicadores.
6. Pulsa **Alumnos y carnets**: el mismo consumo aparece debajo del texto de la pantalla, con el mismo aviso.
7. Para ver el aviso de «cerca del límite» (el 90 %), vuelve como superadmin y pon un límite de N + 1, si N es 9 o más. Con solicitudes pendientes de pago, la academia puede quedar completa en vez de cerca. Entonces el inicio dice «Tu academia está cerca de su límite de alumnos. Pide la ampliación a Mybra Tech.».

**Ver cómo se cierran las inscripciones**

8. Abre **http://localhost:5173/a/delfines/inscripcion** (no hace falta sesión). No ves los pasos del formulario. Dice **Por ahora no recibimos inscripciones nuevas.**, con «Contáctanos:» y el teléfono de la academia (o «Acércate a recepción.» si no tiene teléfono), y los enlaces **Consulta tu solicitud** e **Ingresar**.
9. Entra como la secretaria (`10000002`) y pulsa **Nueva inscripción**. Se ve el mismo aviso, con el texto de recepción: «La academia llegó a su límite de alumnos. Pide la ampliación a Mybra Tech.», y el enlace **Ir al panel**. Tampoco recepción puede inscribir a una persona nueva con la academia llena.
10. Quien ya es alumno sigue igual. En **Alumnos y carnets**, renueva la mensualidad de un alumno activo (ver «Probar la renovación de la mensualidad»): la renovación funciona con la academia llena.

**Quitar el límite**

11. Como Superadmin, pulsa **Límite de alumnos** en la fila de **Delfines**, deja el campo vacío y pulsa **Guardar**. La fila vuelve a decir «N alumnos activos · sin límite», y el formulario público vuelve a mostrar los pasos.
12. Como administrador (`10000001`), abre **Auditoría** y busca «Cambió el límite de alumnos». Cada cambio aparece con el límite anterior y el nuevo («Sin límite» si no había).

**Lo que no cambia**

- Una academia **suspendida** no muestra el botón **Límite de alumnos** ni su consumo en la lista de academias: reactívala para cambiarlo.
- Solo el Superadmin pone el límite. El administrador y la secretaria ven el consumo, pero no lo cambian en **Configuración**.
- El número que se ve cuenta solo a los alumnos activos. Las inscripciones en curso no entran en ese número, pero sí ocupan lugar para decidir si la academia está completa.
- Un límite menor que el consumo no quita nada: nadie pierde su lugar ni sus pagos.

Esta sección no se ha probado todavía en la PC del responsable (Windows con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática cubre estos pasos (`e2e/pruebas/limite-alumnos.spec.ts`). Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la foto desde el panel

La foto de un alumno se pone o se cambia en su carnet, y la de una solicitud, en su tarjeta (historia 008b). Para la foto del carnet necesitas un alumno con carnet: si todavía no lo tienes, sigue los pasos de "Probar el carnet y el QR" hasta que aparezca **Mendoza Salas, Valeria Andrea**. Con `npm run dev` encendido, entra como el administrador (`10000001`) o la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**.

**La foto desde el carnet**

1. En el menú del panel, pulsa **Alumnos y carnets**, busca `20000001` y pulsa la tarjeta. Como la semilla no trae foto, el botón del carnet dice **Agregar foto**.
2. Pulsa **Agregar foto**. En el diálogo, la opción **Elegir un archivo** ya está marcada: pulsa **Elegir imagen** (debajo de **Elegir una foto**) y elige un JPG o un PNG de tu PC. Verás una vista previa; si pesa más de 5 MB o no es JPG ni PNG, la página lo avisa antes de subirlo. Pulsa **Guardar foto**. Al terminar, el carnet muestra la foto y el botón dice **Cambiar foto**.
3. Pulsa **Cambiar foto** y luego **Usar la cámara**. Acepta el permiso que pide el navegador y pulsa **Tomar foto**: la imagen se congela. **Volver a tomar** la descarta, y **Usar esta foto** la guarda. Para cerrar el diálogo sin cambiar nada, pulsa **Volver**; la cámara se apaga al cerrar.
4. Si niegas el permiso, o la PC no tiene cámara, la web dice «No se pudo usar la cámara. Revisa el permiso del navegador o elige un archivo.» Usa **Elegir un archivo** en su lugar.

**La foto desde una solicitud**

5. Entra en **Solicitudes de inscripción** (`/panel/solicitudes`). En una tarjeta del filtro **Activas** (por ejemplo, la de **AQ-SM0003**, si su Yape sigue en revisión) o del filtro **Confirmadas**, pulsa **Agregar la foto**. Se abre el mismo diálogo que en el paso 2.
6. Las solicitudes **Vencidas** y **Canceladas** no tienen el botón. Si una cambia mientras tienes el diálogo abierto, la web lo dice y actualiza la lista.
7. El botón dice **Agregar la foto** aunque la solicitud ya tenga foto: por ahora, la lista no trae ese dato (deuda de la 008b en `specs/backlog.md`).
8. Cada cambio queda en la auditoría de la academia, con quién lo hizo, cuándo y si fue desde el carnet o desde la solicitud. La foto se guarda en la carpeta de `ALMACEN_DIRECTORIO` (ver "Dónde se guardan las fotos" más arriba).

## Probar la asistencia

La asistencia (historia 009a) la marcan el administrador y la secretaria, en **Asistencia** del menú del panel (`/panel/asistencia`). El entrenador no marca ni ve esa pantalla. El alumno solo ve la suya, en su panel (ver "Probar el panel del alumno"), y la API responde 403 si el entrenador o el alumno piden las rutas del personal. La consulta del mes de un alumno (historia 009b) es del administrador y la secretaria; el entrenador ve la de sus alumnos en sus clases, en su panel (ver "Ver el panel del entrenador"). Marcar solo funciona mientras dura la clase del alumno: para probarla hace falta una clase en curso a la hora actual, y el alumno tiene que estar inscrito y cobrado **antes** de que empiece esa clase. Si se inscribe cuando la clase ya empezó, esa clase no se cobra y la asistencia responde en amarillo «La clase de hoy no está incluida en su mensualidad.»: es lo esperado.

Con `npm run dev` encendido:

**Preparar la clase y el alumno**

1. Mira la hora de Lima. En `delfines`, de lunes a viernes hay una clase de Básico a las 18:00 (ver "Probar planes y clases"). Si todavía no son las 18:00, esa es la clase de prueba: inscribe y cobra al alumno antes de las 18:00, y marca desde las 18:00 hasta las 19:00. Si es sábado o domingo, o ya no hay tiempo, pide al administrador (`10000001`) una clase nueva con **Nueva clase**, en un bloque que empiece después de la inscripción.
2. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y abre tu caja en **Caja** (ver "Probar la caja del día"). Sin tu caja abierta no se cobra.
3. En el menú del panel, pulsa **Nueva inscripción**, que abre el formulario público en otra pestaña. Llénalo como en "Probar la inscripción pública", con el plan que incluya el día de la clase: en `delfines`, **2 veces por semana** para martes y jueves, o **3 veces por semana** para lunes, miércoles y viernes. Elige la clase de 18:00 y pulsa **Enviar inscripción**.
4. Cobra la inscripción en efectivo desde **Solicitudes de inscripción** (ver "Probar el cobro en efectivo, el ajuste y el ticket"). Con el cobro, la matrícula queda vigente.

**Marcar con la lectora USB**

5. Antes de la primera prueba, revisa la lectora (ver "La lectora USB" más abajo).
6. En el menú del panel, pulsa **Asistencia**. Queda seleccionado **Escanear**, con el campo **Lectora de QR** listo para leer. Para tener el QR del alumno, abre **Alumnos y carnets**, busca su DNI y pulsa su tarjeta: el carnet muestra el QR (el alumno también puede mostrarlo desde **Mi carnet** en su celular). Acerca el QR a la lectora: escribe su contenido y lo envía con Enter, y la web marca la asistencia.
7. Con la tolerancia por defecto (10 minutos), una marca hasta las 18:10 es **Puntual**, y después de las 18:10 es **Tarde**. El resultado es verde, con **Asistencia registrada**, la foto o «Foto pendiente», el nombre, el nivel, la clase, «Llegó a las …» y «Le quedan X de Y», que ya descuenta esta clase.
8. Vuelve a acercar el mismo QR en seguida. Dentro de los 5 segundos, la web lo ignora y, con la lectora, avisa «Ese QR se acaba de leer. Espera unos segundos para leerlo otra vez.». Después, el mismo alumno responde en amarillo, **Atención**: «Ya registró su asistencia.» y «Marcó a las HH:MM (Puntual, con el QR).».

**Marcar con la cámara**

9. Pulsa **Usar la cámara** y acepta el permiso del navegador. Muestra el QR a la cámara. **Apagar la cámara** la apaga, y al salir de la página o cambiar de modo también se apaga. La cámara solo funciona desde `localhost` o con HTTPS: en tu PC, usa `http://localhost:5173`. Desde otro equipo, con la IP de la PC, la web dice «La cámara solo funciona desde localhost o con HTTPS. Usa la lectora o busca al alumno.».

**Buscar al alumno**

10. Pulsa **Buscar alumno**, escribe en **Buscar por DNI o nombre** los 8 dígitos del DNI o al menos 3 letras, y pulsa **Buscar**. En la tarjeta del alumno, pulsa **Registrar asistencia**. Una segunda marca del mismo día muestra el método de la primera: «con el QR» o «de forma manual».

**Los demás resultados**

11. Busca o escanea a un alumno antes de las 18:00, cuando la clase todavía no empezó: en amarillo, **Atención**, «Está fuera del horario de su clase.» y «Su clase empieza a las 18:00.».
12. Busca un alumno que no tiene clase hoy (por ejemplo, uno de lunes, miércoles y viernes, un martes): en amarillo, «Está fuera del horario de su clase.» y «Hoy no tiene clase.».
13. Un QR regenerado (ver "Probar el carnet y el QR", paso 7) o inventado no marca a nadie: la web dice «El QR no corresponde a ningún alumno de esta academia.».

**La lectora USB**

La lectora escribe como un teclado: el campo **Lectora de QR** recibe el texto que escribe y lo envía con Enter. Por eso la lectora tiene que usar **la misma distribución de teclado que la PC**, la que tienes en la configuración de idioma de Windows. El contenido del QR tiene letras, números, guion (`-`) y guion bajo (`_`), y empieza por `AQ1:`. Si la lectora escribe otros símbolos, el QR no se reconoce, y la web dice «El QR no corresponde a ningún alumno de esta academia.», aunque el alumno sea de la academia.

Para comprobarlo, abre el Bloc de notas, lee el QR de un carnet y revisa que aparezca `AQ1:` seguido de 43 caracteres, sin espacios ni símbolos extraños. Si no es así, cambia la distribución de la lectora (su manual explica cómo; muchas se configuran leyendo unos códigos de configuración) o la de Windows. La lectora también tiene que enviar Enter al final de cada lectura. Si la lectora falla, **Buscar alumno** sirve de respaldo.

**Ver la asistencia del mes de un alumno (historia 009b)**

14. Entra como la secretaria y busca al alumno en **Alumnos y carnets**, como en "Probar el carnet y el QR". En su carnet, baja hasta la sección **Asistencia**: muestra el mes en curso. Con **Mes** cambias al mes anterior.
15. Cada día de clase aparece con **Puntual**, **Tarde** o **Falta**, la clase («Clase de 18:00 a 19:00») y la hora de llegada («Llegó a las 18:05»). Si se marcó buscando al alumno, dice «· Manual»; si lo registraste después, «· Posterior». Arriba están los totales: **Puntual**, **Tarde**, **Faltas** y **Clases restantes**. Si el mes no tuvo mensualidad, dice «No tuvo una mensualidad en …».

**Registrar una asistencia posterior (historia 009b)**

Sirve para una clase de este mes que ya terminó, a la que el alumno vino y no se marcó (por ejemplo, porque no se leyó su QR). Solo lo ven el administrador y la secretaria, y solo en el mes en curso.

16. Para probarlo, hace falta una clase del alumno que ya terminó este mes y en la que no tenga asistencia, por ejemplo la clase de prueba de hoy, de 18:00 a 19:00, después de las 19:00. El sistema registra la falta cuando termina la clase, cada 5 minutos y también al encender `npm run dev`. Si el alumno se inscribió después de que empezó esa clase, no tiene falta por ella. Si la falta no aparece, espera unos minutos y recarga la página, o detén `npm run dev` con Ctrl+C y vuelve a encenderlo.
17. Pulsa **Registrar asistencia posterior**; el botón aparece en el mes en curso. En **Día de la clase** elige la falta, por ejemplo «Vie 27/11 · 18:00 a 19:00 (falta)». Si la clase no aparece, elige **Otro día de este mes** y escribe la **Fecha de la clase**, que puede ser cualquier día de este mes hasta hoy. Si el alumno no tiene faltas, la fecha se escribe siempre.
18. En **Hora de llegada**, escribe la hora de Lima a la que llegó el alumno, dentro de su clase (por ejemplo, 18:05 para la clase de 18:00 a 19:00). En **Motivo**, escribe de 3 a 200 caracteres, por ejemplo «No se leyó su QR en la puerta». Queda en la auditoría.
19. Pulsa **Registrar asistencia**. La sección dice «Se registró la asistencia del 27/11/2026 a las 18:05 (Puntual).», el día pasa de **Falta** a **Puntual**, con «Llegó a las 18:05 · Posterior», y hay una falta menos y una clase menos en **Clases restantes**. Un doble clic no registra dos veces.
20. Si la API no acepta el registro, el diálogo dice por qué, debajo de la fecha o de la hora, o arriba de los botones si no es de un campo: «La fecha debe ser de este mes y no puede ser posterior a hoy.», «La clase todavía no terminó: durante la clase se marca con el QR o de forma manual.», «La hora de llegada debe estar dentro de la clase.» o «El alumno ya tiene su asistencia registrada ese día.».

Las pruebas automáticas de la asistencia corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar la renovación de la mensualidad

La renovación (historia 010a) la registran la secretaria o el administrador desde la ficha del alumno, en **Alumnos y carnets** (`/panel/alumnos/{id}`, sección **Mensualidad**). El entrenador y el alumno no la ven, y la API responde 403 si la piden. En efectivo hace falta tu caja abierta (ver "Probar la caja del día"); sin ella, la web dice «Abre tu caja antes de cobrar.». Con Yape o transferencia, la renovación llega a **Pagos por verificar**, como cualquier otro pago (ver "Probar el pago con Yape o transferencia").

Con `npm run dev` encendido:

**Preparar el alumno**

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**, abre tu caja en **Caja** y cobra en efectivo la inscripción de `AQ-SM0001` (ver "Probar el cobro en efectivo, el ajuste y el ticket"). Así, Valeria Andrea Mendoza Salas (DNI `20000001`) queda como alumna, con la mensualidad del mes en curso. La mensualidad de la semilla es del mes en que la semilla se hizo: si ese mes ya pasó, inscribe a un alumno nuevo este mes (ver "Probar la inscripción pública").
2. Desde la 039c, la renovación se puede hacer cualquier día, sin ventana ni apertura: el **Mes a renovar** puede ser el mes en curso o cualquiera de los doce siguientes, y la cantidad de meses se elige en la misma pantalla (ver «Probar la inscripción de uno o varios meses», paso 9). No hay ningún valor que cambiar en **Configuración**. Hasta la 039c, la renovación del mes siguiente se ofrecía solo en los últimos días del mes, o desde la fecha que abría el administrador en **Clases y horarios**.
3. Si ya están registrados todos los meses que se pueden renovar, la sección **Mensualidad** dice «No hay meses por renovar: el alumno ya tiene sus mensualidades registradas, pagadas o por verificar.». Si falta algún mes, **Renovar** queda activo.

**Renovar en efectivo**

4. En la sección **Mensualidad**, pulsa **Renovar**. El **Mes a renovar** es diciembre de 2026. Las horas en las que Valeria ya tiene su lugar aparecen con **Su horario**: ese lugar queda apartado para ella. Una hora con **Llena** no tiene lugar.
5. Elige el plan, los días y una hora. Con **Método de pago** en **Efectivo**, pulsa **Cobrar** con el monto que muestra el diálogo. Aparece «Renovación registrada», con el botón **Imprimir ticket**, y el ingreso entra a tu caja de hoy.
6. Vuelve a abrir la sección: ya muestra la mensualidad de diciembre y, como no quedan meses por renovar, **Renovar** queda desactivado. Un doble clic no cobra dos veces: si la misma clave vuelve a llegar, el diálogo dice «Esta renovación ya estaba registrada con la misma clave: no se cobró otra vez.».

**Renovar con Yape o transferencia**

7. Para probarlo, usa otro alumno con su mensualidad del mes en curso y sin renovar, por ejemplo `AQ-SM0003` (Mateo Quispe Rojas, DNI `20000003`), después de aprobar su Yape de ejemplo (ver "Probar el pago con Yape o transferencia").
8. Pulsa **Renovar** en su ficha y elige **Método de pago**: **Yape** o **Transferencia bancaria**. Sube la foto o la captura del comprobante (JPG o PNG, de hasta 5 MB) y escribe el **Número de operación**, la **Fecha de la operación** y el **Monto pagado (S/)**. La fecha no puede ser posterior a hoy ni anterior al inicio de la renovación. Pulsa **Enviar a verificación**: aparece «Renovación enviada a verificación».
9. Un número de operación que ya está en un pago abierto con el mismo método no se acepta otra vez, aunque lo escribas con espacios, con ceros al inicio o en minúsculas: la web dice «Ese número de operación ya se registró. Revisa el número del comprobante.».

**Ver la renovación en la bandeja**

10. Entra a **Pagos por verificar** como la secretaria o el administrador. La renovación aparece como «Renovación de diciembre de 2026», con el nombre del alumno, y sin código de solicitud. Antes de **Aprobar**, comprueba en tu Yape que el dinero llegó: al aprobar, la renovación queda vigente y el ingreso entra a tu caja de hoy. Con **Rechazar** (y su motivo), la renovación queda cancelada, se libera su cupo y se puede registrar otra del mismo mes.
11. Al aprobar o rechazar, hoy no sale ningún correo, ni al alumno ni a su apoderado (ver «El correo (CORREO_PROVEEDOR)»). Si rechazas, avísale tú al alumno el motivo: el diálogo te lo recuerda.

Las pruebas automáticas de la renovación corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar el cambio de horario

La secretaria o el administrador cambian el horario de una mensualidad desde la ficha del alumno, en **Alumnos y carnets** (`/panel/alumnos/{id}`, sección **Mensualidad**). El entrenador y el alumno no lo ven, y la API responde 403 si lo piden. El cambio no cobra nada ni cambia el monto ni las clases ya usadas: solo cambian las clases de la mensualidad. Desde ese momento, la asistencia y las faltas siguen el horario nuevo: una clase agregada cuenta solo desde la hora del cambio, y una clase quitada ya no se marca.

Con `npm run dev` encendido:

1. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. Si Valeria Andrea Mendoza Salas (DNI `20000001`) aún no es alumna con su mensualidad del mes en curso, sigue el paso 1 de "Probar la renovación de la mensualidad".
2. Abre su ficha y, en la sección **Mensualidad**, pulsa **Cambiar horario** en la mensualidad del mes en curso. Si ya tiene la renovación del mes siguiente (vigente o en verificación), aparece otra fila para ese mes, con su propio botón.
3. En el diálogo **Cambiar horario** elige los días nuevos (tantos como indique el plan) y una hora. Cada hora muestra sus cupos («N cupos»), o **Llena**. La hora que ya tiene aparece con **Su horario**. Si su horario actual tiene días u horas que el plan ya no permite, el diálogo lo dice y hay que elegir otros. (Hasta la 038b, el diálogo listaba las clases del plan con **Ya no disponibles**.)
4. Escribe el **motivo** (de 3 a 200 caracteres; queda en la auditoría) y pulsa **Cambiar horario**. Aparece **Horario cambiado**, con el horario nuevo. Si con ese horario quedan menos clases de las que le faltan por usar en el mes, la pantalla lo avisa.
5. Si una hora se llena mientras eliges, la página la quita de la selección y dice «Quitamos la hora porque ya no hay lugar: …. Elige otra.». Si la mensualidad ya no se puede cambiar (por ejemplo, porque está cerrada o es de otro mes), el diálogo dice que «Esta mensualidad ya no se puede cambiar».
6. **Desde la 039c, en adelante.** Si Valeria ya tiene meses registrados después del mes en curso, el diálogo ofrece **Solo este mes** (por defecto) o **Este mes y los siguientes ya pagados**. Elige la segunda: el horario nuevo se aplica a ese mes y a todos los siguientes que ya están registrados, todo o nada. Si una hora no tiene lugar en alguno de esos meses, la pantalla avisa y no cambia nada. El monto, las clases y los pagos no cambian.

Las pruebas automáticas del cambio corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar liberar meses y «Pagado hasta»

Desde la 039c, la ficha del alumno dice hasta qué día tiene pagado (**Pagado hasta**). El administrador puede **Liberar meses**: deja libre el lugar de los meses que el alumno ya no va a usar, para que otra persona los tome. **No devuelve dinero ni cambia la caja.** La secretaria no ve el botón, y la API responde 403 si lo pide. Con `npm run dev` encendido y los datos de ejemplo de `delfines`:

1. Entra como administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar** y abre **Alumnos y carnets**. Busca `ramos` y abre a **Ramos Ortiz, Lucía** (DNI `20000006`), la alumna de ejemplo con tres meses pagados por delante: el mes en curso y los dos siguientes.
2. En **Mensualidad**, la línea **Pagado hasta** dice el último día pagado, por ejemplo «Pagado hasta el 31/03/2027».
3. Pulsa **Liberar meses**. En el diálogo, elige en **Liberar desde** un mes pagado posterior al mes en curso (por ejemplo, el segundo de los tres) y escribe el **Motivo**, de 3 a 200 caracteres. El diálogo dice «No devuelve dinero ni cambia la caja», y el botón **Liberar meses** confirma.
4. La ficha se actualiza: **Pagado hasta** baja al último día del mes que sigue pagado sin interrupción. Los meses liberados ya no cuentan.
5. Repite la liberación con el mismo mes: no cambia nada y no se guarda otra vez.
6. Entra como la secretaria (`10000002`) y abre la misma ficha: no aparece **Liberar meses**. Si pide la liberación directamente a la API, responde 403.
7. Si devuelves dinero a esa persona, regístralo aparte, como egreso en tu caja (ver «Probar la caja del día»). La liberación no lo hace por ti.

**Pagado hasta** también aparece en el listado de mensualidades (`/panel/mensualidades`) para quien ya sale en él. Quien solo tiene meses futuros pagados no sale en la tabla de ese listado: aparece en la lista **Por empezar**, debajo de los totales (desde la 043a; ver «Probar los avisos y el bloqueo de la cuenta»).

Las pruebas automáticas de la liberación corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

## Probar los avisos y el bloqueo de la cuenta

Desde la 043a, quien no renueva ve un aviso en su panel. A los 15 días sin pagar, su cuenta queda bloqueada, y la secretaria la reactiva después del pago. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, la semilla deja tres alumnos con cuenta. Su contraseña inicial es su DNI, y deben cambiarla al entrar, como en «Entrar como usuario de una academia»:

| Alumno (DNI) | Qué tiene | Qué se ve |
| --- | --- | --- |
| Andrea Flores Díaz (`20000008`) | Pagó el mes siguiente y ese mes se liberó el día anterior a la siembra | El aviso «Renueva tu plan o tu cuenta será bloqueada», después la cuenta regresiva y, al final, el bloqueo |
| Bruno García León (`20000009`) | Pagó por última vez hace dos meses | Bloqueada. No aparece **Reactivar cuenta**, porque no hay ningún pago desde que se bloqueó |
| Carla Herrera Poma (`20000010`) | Estuvo bloqueada y ya pagó el mes en curso en efectivo, en la caja de la secretaria | Bloqueada, con **Reactivar cuenta** en su ficha, y sale en **Por reactivar**. Tiene clase los martes y los jueves a las 18:00 (Básico, con Paula Fuentes) |

Los días de Andrea se cuentan desde el día de la siembra, que es el día 1: del 1 al 12 ve el aviso «Renueva tu plan o tu cuenta será bloqueada»; del 13 al 15, la cuenta regresiva («Tu cuenta se bloqueará en 3 días…», luego «en 2 días» y «mañana»); desde el 16, la cuenta está bloqueada. Si ya pasaron 15 días desde la siembra, Andrea está bloqueada, y es lo esperado. Repetir la semilla no mueve estas fechas.

1. **Andrea, el aviso.** Entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `20000008` y cambia la contraseña. En el inicio, arriba de tu panel, aparece el aviso que corresponda al día (ver la tabla).
2. **Andrea, en recepción.** Entra como la secretaria (`10000002`), pulsa **Alumnos y carnets**, escribe `20000008` en **Buscar por DNI o nombre** y abre su ficha. En **Mensualidad**, la sección **Estado de la cuenta** dice «Con aviso de renovación» (o «Se bloquea en N días» o «Se bloquea mañana», según el día), y debajo «La cuenta está abierta. Se bloqueará el dd/mm/aaaa si no paga.». Pasados 15 días dice «Bloqueada por falta de pago». En ningún caso aparece **Reactivar cuenta**, porque no hay un pago desde el bloqueo.
3. **Bruno, bloqueado.** Entra como Bruno (`20000009`) y cambia la contraseña. Solo ves la pantalla de la cuenta: «Tu cuenta está bloqueada por falta de pago», «Pagado hasta el dd/mm/aaaa.», «Para volver a entrar, paga tu mensualidad en la academia», el teléfono de la academia (`+51 999 000 111`) y **Cambiar contraseña**. No hay menú, ni carnet, ni asistencia. Para salir, usa **Cerrar sesión**, que está en la cabecera. Si escribes en la dirección una página que no existe bajo `/panel`, verás «Página no encontrada» en lugar de la pantalla de la cuenta: es una deuda de la 043a (ver `specs/backlog.md`).
4. **Bruno, en recepción.** Como la secretaria, abre su ficha (`20000009`). En **Estado de la cuenta** dice «Bloqueada por falta de pago», «Bloqueada desde el dd/mm/aaaa.» y «Se podrá reactivar cuando tenga un pago confirmado.». No hay botón **Reactivar cuenta**. Si le cobras el mes en curso con **Renovar** (en efectivo, con tu caja abierta), al terminar el diálogo dice «Su cuenta sigue bloqueada: pagar no la reactiva sola.» y aparece **Reactivar cuenta**: es el mismo camino que el de Carla.
5. **Carla, por reactivar.** Como la secretaria, abre **Mensualidades** en el mes en curso. Debajo de los totales, pulsa **Por reactivar (1)** (si ya probaste otros casos, el número puede ser mayor). Aparece «Herrera Poma, Carla», con «Nivel Básico · Bloqueada desde el dd/mm/aaaa · Pagado hasta el dd/mm/aaaa». Pulsa su nombre para abrir su ficha.
6. **Carla, reactivar.** En **Estado de la cuenta** dice «Bloqueada por falta de pago» y «Ya pagó: puedes reactivar su cuenta.», con el botón **Reactivar cuenta**. Púlsalo: aparece «Se reactivó la cuenta. Ya puede entrar sin volver a ingresar.». Pagar no la reactiva sola: alguien tiene que pulsar el botón.
7. **Carla, de vuelta.** Entra como Carla (`20000010`) y cambia la contraseña, que hoy es su DNI. Ves su panel con su mensualidad del mes en curso. Si tenías abierta la pantalla de la cuenta bloqueada, el panel aparece al volver a la pestaña, sin volver a entrar.
8. **Carla, fuera de la lista.** Vuelve a **Mensualidades**: Carla ya no sale en **Por reactivar**.
9. **Joaquín, por empezar.** Joaquín Salazar Nieto (`20000007`) tiene pagado solo el mes que viene. Debajo de los totales, la lista **Por empezar (1)** lo muestra, con su plan y la fecha en que empieza (si no has creado otros casos). En su ficha, la mensualidad dice «Por empezar» en lugar de «Sin mensualidad pagada».
10. **Lo que no cambia.** Bloquear la cuenta afecta solo a la cuenta: el QR, el carnet, el nivel y las fotos siguen igual, y el escáner responde como hoy. Sin una mensualidad pagada, responde «No tiene una mensualidad vigente.».

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la asistencia sin pago

Desde la 043b, la secretaria puede dejar que un alumno asista sin haber pagado el mes en curso, con un tope de clases. La asistencia se cuenta, queda pendiente de avisar a sus padres y se descuenta de su mensualidad si después paga ese mes. **El sistema no envía ningún mensaje**: la secretaria avisa a los padres por su cuenta y marca **Ya avisé**.

Con `npm run dev` encendido y los datos de ejemplo de `delfines`, la alumna de ejemplo es **Camila Sofía Huamán Torres** (DNI `20000004`). Pagó el mes anterior y no el mes en curso, y la semilla le da un permiso de 4 clases. Su horario es los **lunes, miércoles y viernes de 08:00 a 09:00** (hora de Lima), una hora sin clase con entrenador. Por eso, para marcarla hay que estar en esa franja: si hoy no es uno de esos días o es otra hora, el escáner responde «Está fuera del horario de su clase.».

Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y abre tu caja en **Caja**. Sin caja abierta no se cobra.

1. **Marcar con el permiso.** En **Asistencia**, pulsa **Buscar alumno**, escribe `20000004` en **Buscar por DNI o nombre** y pulsa **Buscar**. En su tarjeta, pulsa **Registrar asistencia**. Aparece la tarjeta verde «Asistencia registrada» con «Sin pago: 1 de 4. Avisa a los padres.». Si la semilla ya le anotó asistencias de días pasados, el número las incluye.
2. **Ver a quién avisar.** En el menú del panel, pulsa **Asistencias sin pago**. Camila aparece con la fecha y la hora de cada asistencia sin avisar, y «Permiso de este mes: usó 1 de 4.». Avisa a sus padres por tu cuenta y pulsa **Ya avisé**: la asistencia sale de la lista.
3. **Ver la ficha.** Pulsa **Ver ficha** (o busca a Camila en **Alumnos y carnets**). En **Mensualidad**, la sección **Asistir sin pago** dice «Usó 1 de 4. Permiso vigente hasta el dd/mm/aaaa.», con los botones **Cambiar** y **Quitar**.
4. **Permiso agotado o quitado (antes de cobrar).** En la ficha, **Cambiar** sube o baja el tope, pero no por debajo de lo ya usado. Si lo bajas a lo que ya usó, la ficha dice «Ya usó todas: súbelo con «Cambiar» si puede seguir viniendo.». En su siguiente día de clase, el escáner responde en rojo «No puede ingresar», con «No tiene una mensualidad vigente.» y debajo «Ya usó las N clases de su permiso.», donde N es el tope que tengas puesto (con 1, dice «Ya usó la clase de su permiso.»). **Quitar** pide confirmación y deja el permiso sin efecto al instante; lo ya asistido se conserva, y en su siguiente día de clase el rojo dice «Se le quitó el permiso para asistir sin pago (había usado 1 de 4).». Una alumna solo marca una vez por día, así que estas lecturas hay que hacerlas en otro día de su horario. Con el mes ya pagado, el permiso no tiene efecto.
5. **Cobrar el mes.** Pulsa **Renovar** en la ficha y elige el plan de 3 veces por semana, con su mismo horario (lunes, miércoles y viernes a las 08:00). El cuadro dice «Ya asistió a 1 clase sin pagar: se descuenta de este mes.». Cobra en efectivo. Al terminar, la ficha dice «Le quedan 11 de 12»: con una sola asistencia sin pago, se descuenta 1 de las 12 clases del plan. Si la semilla dejó más asistencias, el aviso y el «Le quedan» cambian con ellas. El monto no cambia.
6. **Clase que ya empezó.** Si cobras después de las 08:00 y la clase ya empezó, marca primero la asistencia y cobra después. La mensualidad solo incluye las clases que empiezan después de que se creó. Si cobras (o renuevas) antes de marcar, el QR responde en amarillo, «Atención», con «La clase de hoy no está incluida en su mensualidad.»: es la regla de siempre para quien paga a mitad de clase.

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el reporte de inscripciones en línea

Desde la 044, el administrador ve **Inscripciones en línea** en **Reportes** y lo descarga en Excel: quiénes se inscribieron por la página web y pagaron por Yape o transferencia, con su voucher y su foto. Con `npm run dev` encendido, `delfines` trae un Yape pendiente de **AQ-SM0003** (Mateo Quispe Rojas, DNI `20000003`, con su apoderada Rosa Rojas Vega). Mateo se inscribió solo, desde su enlace: al aprobar ese Yape, sale en el reporte.

1. Entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar** y cambia la contraseña la primera vez.
2. Abre tu caja en **Caja**. Si la de hoy ya está cerrada, pulsa **Abrir otra caja** (ver «Probar la caja del día»). Sin caja abierta no se aprueba.
3. En **Pagos por verificar**, pulsa **Aprobar** en la tarjeta de **AQ-SM0003** y, en el diálogo, **Aprobar S/ 120.00**. Aparece «Pago aprobado: AQ-SM0003», como en «Probar el pago con Yape o transferencia», pasos 3 a 5.
4. Entra a **Reportes**, en el grupo **Dinero**, elige **Inscripciones en línea** (es la última) y pulsa **Ver reporte** con un rango que incluya hoy. Arriba salen **Inscripciones: 1**, **Por Yape: S/ 120.00**, **Por transferencia: S/ 0.00** y **Monto total: S/ 120.00**. En la tabla, la fila de Mateo: **Quispe Rojas, Mateo**, DNI `20000003`, apoderado **Rojas Vega, Rosa**, celular `955123456`, plan **3 veces por semana**, periodo **el mes en curso**, método **Yape**, operación `00123456`, monto **S/ 120.00**, **Comprobante enviado por: La persona**, verificado por **Rosa Alvarez Prado** y **Sin foto**. La semilla no trae fotos.
5. Pulsa **Descargar Excel**. El archivo se llama `delfines-inscripciones-en-linea-` seguido de las fechas, por ejemplo `delfines-inscripciones-en-linea-2026-12-01-al-2026-12-27.xlsx`. Arriba trae el aviso «Contiene datos personales y fotos, también de menores de edad. No lo compartas.». En la hoja **Inscripciones**, la fila de Mateo tiene en **Voucher** el comprobante de ejemplo (una imagen generada, sin datos reales) y en **Foto del alumno**, «Sin foto». La fila **Total** dice «1 inscripción» y S/ 120.00.

Con una sola inscripción sale un solo botón, **Descargar Excel**. Las partes (cuando el periodo tiene más de 200 inscripciones) no se pueden probar con los datos de ejemplo.

- **La descarga queda registrada.** Cada Excel entregado escribe en la tabla `auditoria` de la base de desarrollo la acción `REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO`, con quién, cuándo, desde qué IP, las fechas y la cantidad, sin nombres ni DNI. Ver el reporte en pantalla no se registra. Esa descarga se ve en **Auditoría**, con el tipo «Consultas y descargas» (ver «Probar la auditoría»).
- **La secretaria no lo ve.** Entra como la secretaria (`10000002`): en **Reportes** no aparece **Inscripciones en línea**, y la API responde 403 si la pide directamente.
- **Repetir la prueba.** Si ya aprobaste el Yape, repetir `npm run db:preparar` no lo vuelve a dejar pendiente. Para empezar de nuevo, recrea la base de desarrollo (ver «Borrar la base de desarrollo y empezar de cero»).

Esta sección no se ha probado en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el panel del alumno

El alumno entra en **/panel** con su DNI y ve su panel (historia 011): el **Carnet digital**, **Mis datos**, **Mi mensualidad** y **Mi asistencia**, entre otras secciones. Su apoderado usa la misma cuenta: entra con el DNI del alumno (RN-29), no tiene una cuenta propia. El panel es solo de lectura; lo único que el alumno cambia es su contraseña, desde el inicio. El personal no ve el panel en **/panel**, y la API responde 403 si pide sus rutas.

Con `npm run dev` encendido:

**Preparar una cuenta de alumno**

1. Las únicas cuentas de ejemplo con ficha de alumno son las tres de la 043a: Andrea, Bruno y Carla (ver «Probar los avisos y el bloqueo de la cuenta»). Para tener otra, cobra en efectivo **AQ-SM0001**, como en "Probar el carnet y el QR" (paso 1), con tu caja abierta. Así la cuenta de **Valeria Andrea Mendoza Salas** (DNI `20000001`) pasa a ser de alumna.
2. Para ver el caso de un menor con apoderado, aprueba el Yape de **AQ-SM0003**, como en "Probar el pago con Yape o transferencia" (pasos 1 a 6). El alumno es Mateo Quispe Rojas (DNI `20000003`). Su apoderada entra con el DNI de Mateo y su contraseña, porque la cuenta es la del alumno.

**Entrar como el alumno**

3. Entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `20000001` y, como contraseña inicial, el mismo DNI. El sistema te pide cambiarla: sigue el paso 3 de "Entrar como usuario de una academia".
4. Llegas a **/panel**. Arriba están tu nombre, tu rol (**Alumno**), tu academia y el botón **Cambiar contraseña**. Debajo está tu panel.

**Qué se ve**

5. **Carnet digital:** debajo de tu cuenta, una tarjeta con tu QR, tu plan, tu horario y la vigencia («vigente hoy» o «no vigente hoy»), y el enlace **Ver el carnet en grande**, que lleva a **Mi carnet**. Sin matrícula, dice «Sin matrícula registrada.»; sin QR, «QR sin generar: pide en recepción que lo generen». No muestra tu nombre ni tu DNI: eso ya está arriba y en **Mis datos**.
6. **Mis datos:** tu nombre y tus apellidos, «DNI: 20000001», tu edad («30 años») y «Nivel: Básico». No aparecen la fecha de nacimiento, la ficha médica, el teléfono ni los datos del apoderado.
7. **Mi mensualidad:** la insignia del estado (**Al día**, **Por vencer**, **Vencido** o **Pendiente de verificación**); el plan («3 veces por semana», con los datos de ejemplo); una línea por cada clase, como «Lunes 18:00 a 19:00»; «Clases: 0 de 8 usadas · te quedan 8»; y «Vence el» con la fecha del último día de la mensualidad, en formato DD/MM/AAAA. Si ya pasó, dice «Venció el». Si ya renovaste el mes siguiente, aparece «Diciembre: pagada» o «Diciembre: pago en verificación». Desde la 039c, también aparece **Pagado hasta el** con el último día pagado, por ejemplo «Pagado hasta el 31/03/2027» (ver «Probar liberar meses y «Pagado hasta»»). Con **Por vencer** o **Vencido**, dice «Para renovar, acércate a recepción.». Si tienes una mensualidad del mes en curso, un anillo muestra las clases que llevas usadas (por ejemplo, «0/8»).
8. **Mi asistencia:** un selector **Mes** con los meses en que tuviste mensualidad, con el mes en curso por defecto (por ejemplo, «noviembre de 2026»); los totales **Puntual**, **Tarde**, **Faltas** y **Clases restantes**; y cada día de clase, con **Puntual**, **Tarde** o **Falta», la clase («Clase de 18:00 a 19:00») y «Llegó a las» la hora de llegada. Si no hay registros, dice «No hay asistencias ni faltas en noviembre de 2026.». Para ver registros, marca la asistencia durante la clase (ver "Probar la asistencia"). En el calendario del mes, cada día con registros lleva un ícono (check para puntual, reloj para tarde y aspa para falta); si una clase se autorizó fuera de horario, su día tiene una marca ámbar, y la leyenda la explica.
9. **Mi progreso** (en el menú, **Mi nivel**): tu nivel general, con una barra «Nivel general» y el texto «Básico · 1 de 3», y tu nivel por estilo y tus evaluaciones mes a mes (ver "Probar las evaluaciones").
10. Más abajo, si hay datos, las secciones **Cierres y recuperaciones**, **Clases recuperables**, **Mis recuperaciones** y **Mis fotos**.
11. **El menú:** en el celular, la barra de abajo tiene **Inicio**, **Carnet**, **Asistencia** y **Nivel**; en la tablet, un riel de íconos; en la PC, el menú de la izquierda, con **Mi carnet**, **Mi asistencia** y **Mi nivel**. **Mi asistencia** y **Mi nivel** llevan a su sección dentro de **/panel**, con el foco en ella.
12. Al pie del panel dice «Para corregir tus datos o cambiar tu horario, acércate a recepción.».

**Otros casos**

- La cuenta de ejemplo `10000004` (Diego Delgado Soto) entra, pero no tiene ficha de alumno: su panel dice «No encontramos tu ficha de alumno. Acércate a recepción.».
- Sin mensualidad vigente, **Mi mensualidad** dice «No tienes una mensualidad vigente. Acércate a recepción.»; si la del mes siguiente todavía no empieza, dice «Tu mensualidad empieza el» y la fecha.
- Si tu matrícula no está vigente hoy o no hay QR, la tarjeta **Carnet digital** lo dice con texto y sin alerta; el enlace **Ver el carnet en grande** sigue ahí.
- Con el DNI de otro alumno no se ve su panel: la web no envía ningún id, y la API ignora cualquier id o parámetro que se le pase.
- Las pruebas automáticas del panel corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) crea sus propios alumnos de prueba (`e2e/utilidades/sembrar-panel.ts`); no usa los de la semilla.

Esta sección no está probada en la PC del responsable (Windows con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Ver el panel del entrenador

El entrenador entra en **/panel** con su DNI. El inicio muestra **Tus clases de hoy**, y el menú tiene **Mi horario** (historia 012): sus clases de hoy o de la semana, los alumnos de cada clase y, al tocar un alumno, su ficha. El entrenador no marca asistencia, no cobra y no ve los carnets de los alumnos ni los de otros entrenadores: el suyo sí (ver "Probar el carnet del entrenador y el carnet impreso"). Desde la 041a ve la ficha de cualquier alumno de la academia, con menos datos (ver «Qué se ve»), y lo que escribe (evaluaciones, cambios de nivel y comentarios) queda pendiente hasta que recepción lo apruebe (ver «Probar las evaluaciones»).

Con `npm run dev` encendido:

**Preparar el entrenador**

1. La semilla (`backend/prisma/seed.ts`) tiene dos entrenadores en `delfines`: **Mario Castro Vega** (DNI `10000003`) y **Paula Fuentes Ibarra** (DNI `10000005`). Sus clases de ejemplo son estas: Mario, los lunes a las 18:00 (Básico) y a las 19:00 (Intermedio), los miércoles a las 18:00 (Avanzado) y los viernes a las 18:00 (Básico); Paula, los lunes a las 18:00 (Intermedio) y los martes, miércoles y jueves a las 18:00 (Básico). No hace falta asignarlas. Si quieres cambiar el entrenador de una clase, el administrador lo hace en **Clases y horarios** (ver "Probar planes y clases").
2. Los alumnos de la semilla todavía no cuentan para el horario: sus matrículas están reservadas hasta que se cobran. La excepción es Carla Herrera Poma (de la 043a): su mes en curso está pagado y aparece en la clase de Paula de los martes y los jueves a las 18:00 (ver «Probar los avisos y el bloqueo de la cuenta»). Para ver alumnos en el horario de Mario, entra como la secretaria (`10000002`), abre tu caja y cobra en efectivo **AQ-SM0001** (ver "Probar el carnet y el QR", paso 1). Así **Valeria Andrea Mendoza Salas** (DNI `20000001`) queda como alumna del mes en curso, en la clase de Mario de los lunes y los viernes a las 18:00, y en la de Paula de los miércoles a las 18:00 (son las clases del plan «3 veces por semana»). Las matrículas de ejemplo son del mes en que se corrió la semilla: si ese mes ya pasó, inscribe a un alumno nuevo este mes (ver "Probar la inscripción pública").
3. Entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `10000003` y, como contraseña inicial, el mismo DNI. Sigue el paso 3 de "Entrar como usuario de una academia" para cambiarla.

**Qué se ve**

4. El inicio de **/panel** muestra **Tus clases de hoy**: la fecha de hoy (por ejemplo, «Lunes 30 de noviembre de 2026») y una tarjeta por cada clase del día, con su hora, su nivel y su número de alumnos («1 alumno»), sin nombres ni avisos médicos. Si hoy no tienes clases, dice «Hoy no tienes clases»; si no tienes ninguna asignada, «Todavía no tienes clases asignadas». El enlace **Ver el horario completo** lleva a **Mi horario**, que está también en el menú: en el celular, **Horario** en la barra de abajo; en la tablet, en el riel de íconos; en la PC, en el menú de la izquierda. **Cambiar contraseña** sigue arriba, en tu cuenta.
5. **Mi horario** dice, por ejemplo, «Hoy es lunes 30/11/2026. Alumnos de noviembre de 2026.». Tiene dos pestañas: **Hoy**, que se abre primero, y **Semana**. En **Hoy** salen las clases del día; si hoy no hay ninguna, dice «Hoy no tienes clases». En **Semana** están los siete días, con **Hoy** junto al día de hoy, y los días sin clases dicen «Sin clases».
6. Cada clase es un botón con su hora («18:00 a 19:00»), el nivel y «0 alumnos» o «1 alumno». Al tocarlo se despliega la lista de sus alumnos: el nombre (con un enlace a su ficha), la edad («30 años»), el nivel y, cuando la ficha tiene alergias, enfermedades o medicamentos, la marca **Aviso médico**. Si la clase no tiene alumnos este mes, dice «Esta clase no tiene alumnos este mes.». Después de cobrar a Valeria, la clase de los lunes a las 18:00 dice «1 alumno» y su nombre sale **sin** la marca: las fichas de ejemplo de la semilla dejan las alergias vacías (D-32), y solo un texto escrito en alergias, enfermedades o medicamentos cuenta como aviso. Para ver la marca, inscribe a un alumno nuevo desde el formulario público y escribe una alergia (por ejemplo «Alergia a la penicilina»). El sistema no interpreta textos como «ninguna»: cualquier texto visible es un aviso.
7. Justo después de las clases dice «Para corregir un dato del alumno, avisa a recepción.». Más abajo está **Mis clases particulares** (016b, ver "Probar las clases particulares").
8. Al tocar el nombre de Valeria se abre su ficha, en **/panel/mis-alumnos/{id}**, con el enlace «← Volver a mi horario». Arriba están los **Datos médicos** (con fondo ámbar): alergias, enfermedades y medicamentos, o «Sin datos registrados» si no hay, y debajo, «En una emergencia, avisa a recepción: allí están los teléfonos.». Desde la 041a no ve el tipo de sangre, el seguro, el contacto de emergencia ni ningún teléfono: eso lo tiene recepción. Después, sus datos (la edad, «Nivel: Básico» y la foto, o «Foto pendiente»), el apoderado, solo con su nombre si lo tiene, y sus clases con este entrenador («Lunes 18:00 a 19:00 · Básico», y el viernes) y **Asistencia en tus clases**, con el selector **Mes** y la lista de los días. Las **clases restantes** cuentan toda la matrícula del mes, y los registros solo los de sus clases (ver la deuda de la 012 en `specs/backlog.md`). Como Valeria es adulta, no sale la sección **Apoderado**.
9. Si abres a mano `/panel/mis-alumnos/{id}` con el id de un alumno que no existe, que es de otra academia, que todavía es cliente (sin pago confirmado) o que está inactivo, la página dice «No encontramos a este alumno.». Un alumno de tu academia que no es de tus clases sí se abre, sin sus clases ni su asistencia.

**Otros casos**

- **Paula Fuentes Ibarra** (DNI `10000005`) entra igual y ve sus propias clases, no las de Mario. Paula también ve a Valeria en su clase de los miércoles, y en la ficha de Valeria solo aparece esa clase.
- Con la cuenta de la secretaria, del administrador o de un alumno, **Mi horario** no aparece, y la API responde 403 si piden `/api/mi-horario` o `/api/mis-alumnos/{id}`.
- **Ficha para recepción.** El administrador y la secretaria abren **Alumnos y carnets**, pulsan la tarjeta de un alumno (ver "Probar el carnet y el QR") y, debajo del carnet, ven la sección **Ficha**: los **Datos médicos** (con el tipo de sangre, el seguro y el contacto de emergencia, que el entrenador no ve), los **Datos personales** (DNI, fecha de nacimiento, edad, teléfono, correo, dirección, grado del colegio, nivel y estado) y el **Apoderado** (nombre, parentesco, DNI, teléfono y correo). Es solo de lectura.
- **Buscar un alumno.** En el menú, **Alumnos** abre la pantalla del mismo nombre, con **Buscar por nombre**: escribe al menos 3 letras del nombre y pulsa **Buscar**. Salen hasta 20 alumnos de tu academia, con su edad y su nivel. Si hay más, dice «Hay más resultados: escribe el nombre completo». No busca por DNI ni por teléfono, y no hay una lista de todos los alumnos: hay que escribir un nombre. Si haces más de 30 búsquedas por minuto, la API las frena: espera un minuto.
- **Mis propuestas.** Debajo del buscador, la sección **Mis propuestas** lista lo que enviaste y sigue pendiente, y lo rechazado en los últimos 30 días, cada uno con «Pendiente» o «Rechazada: {motivo}». Si no hay nada, dice «No tienes propuestas pendientes ni rechazadas en los últimos 30 días.».
- Las pruebas automáticas del panel corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) crea sus propios datos con `e2e/utilidades/sembrar-entrenador.ts`; no usa los de la semilla.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las evaluaciones

El entrenador evalúa a cualquier alumno de la academia una vez al mes (historia 013; desde la 041a, no solo a los de sus clases) y puede recomendar que suba o baje de nivel. Lo que envía queda **pendiente**: la secretaria o el administrador lo aprueban o lo rechazan en **Aprobaciones**, y solo entonces el alumno lo ve en **Mi progreso**. Una evaluación se corrige solo en el mes en curso y hasta su último día. El entrenador no ve lo que envió otro entrenador mientras está pendiente, y el alumno no ve las recomendaciones ni lo que sigue pendiente.

Con `npm run dev` encendido:

**Preparar el alumno**

1. Haz los pasos 1 y 2 de "Ver el panel del entrenador": con tu caja abierta, cobra en efectivo **AQ-SM0001**, para que **Valeria Andrea Mendoza Salas** (DNI `20000001`) sea alumna de Mario en el mes en curso. Desde la 041a también puedes evaluar a un alumno que no es tuyo, como **Camila Sofía Huamán Torres** (DNI `20000004`): su evaluación queda pendiente igual.

**Evaluar y recomendar (entrenador)**

2. Entra en **http://localhost:5173/a/delfines/ingresar** con el DNI `10000003` (Mario Castro Vega), como en "Ver el panel del entrenador".
3. En **Mi horario**, toca la clase de los lunes a las 18:00 y, en la lista, el nombre de Valeria. Se abre su ficha, en **/panel/mis-alumnos/{id}**.
4. En la ficha aparece la sección **Progreso**: el nivel general, el nivel de cada estilo, las recomendaciones y las evaluaciones por mes. Toca **Evaluar noviembre de 2026** (el mes en curso). Si ya la guardaste, el botón dice **Corregir la evaluación de noviembre de 2026**.
5. Se abre la página **Evaluación del mes**, con «Alumno: Valeria Andrea Mendoza Salas» y «Puedes corregirla hasta el 30/11/2026.» (el último día del mes en curso).
6. Llena lo que tomaste. En **Nivel de cada estilo** hay un selector para **Crol**, **Espalda**, **Pecho** y **Mariposa**, y otro para **Resistencia** y otro para **Respiración**; cada uno tiene los niveles y «Sin evaluar» para dejarlo vacío. En **Tiempos** escribes **Tiempo en 25 m** y **Tiempo en 50 m** («Por ejemplo 18,45 o 1:05,30. Déjalo vacío si no lo tomaste.»). **Observaciones** admite hasta 1 000 caracteres, y las verán el alumno y su apoderado solo cuando recepción la confirme. Toca **Guardar**: aparece «Se guardó la evaluación de noviembre de 2026.» y debajo «Quedó pendiente de que recepción la confirme.».
7. Toca **Volver a la ficha**. En **Progreso**, aparece **Tu evaluación de noviembre de 2026**, con la insignia **Pendiente** y «La familia no la ve hasta que recepción la confirme.».
8. Toca **Recomendar cambio de nivel**. Se abre el diálogo con **Nivel propuesto** («Elige un nivel») y **Motivo** (de 3 a 300 caracteres). Elige **Intermedio**, escribe un motivo y toca **Enviar recomendación**: aparece «Enviamos tu recomendación a recepción. El nivel de este alumno cambia solo si la aprueban.». Después, en la sección **Comentarios**, toca **Escribir un comentario**, escribe un texto de 3 a 1 000 caracteres y toca **Enviar comentario**: aparece «Enviamos tu comentario a recepción. La familia lo verá cuando lo confirmen.».

**Aprobar o rechazar (secretaria)**

9. Entra como la secretaria (DNI `10000002`) y, en **/panel**, toca **Aprobaciones**. Es la bandeja de lo que envían los entrenadores: cambios de nivel, evaluaciones, comentarios y fotos. Arriba están los filtros **Todas**, **Niveles**, **Evaluaciones**, **Comentarios** y **Fotos**, con la cantidad de cada uno entre paréntesis. La dirección anterior, `/panel/cambios-de-nivel`, lleva a esta página.
10. La tarjeta muestra **Valeria Andrea Mendoza Salas**, «Cambio de nivel · Nivel Básico», la insignia **Pendiente**, «Básico → Intermedio», el motivo, quién la recomendó y la fecha, y los botones **Ver la ficha**, **Rechazar** y **Aprobar**. Toca **Aprobar**: aparece «El nivel de Valeria Andrea Mendoza Salas ahora es Intermedio. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.». La tarjeta sale de la lista.
11. Para probar el rechazo, toca **Rechazar** en otra recomendación. Se abre el diálogo con **Motivo del rechazo** (de 3 a 200 caracteres) y el botón **Rechazar la recomendación**. Aparece «Rechazaste la recomendación de cambio de nivel de … Su nivel sigue siendo ….».

**Ver el progreso (alumno)**

12. Aprueba la evaluación de Valeria, si el entrenador la envió: en la tarjeta **Evaluación de noviembre de 2026**, que dice «Todavía no hay una evaluación confirmada de ese mes: la familia la verá al aprobarla.», toca **Aprobar**. Aparece «Aprobaste la evaluación de noviembre de 2026 de Valeria Andrea Mendoza Salas. La familia ya la ve.».
13. Rechaza un comentario: en la tarjeta **Comentario sobre …**, toca **Rechazar**, escribe el motivo (de 3 a 200 caracteres) y pulsa **Rechazar el comentario**. Aparece «Rechazaste el comentario sobre … El entrenador verá el motivo.».
14. Entra como Valeria (DNI `20000001`), como en "Probar el panel del alumno". En **/panel**, la sección **Mi progreso** muestra «Nivel: Intermedio», el nivel de cada estilo y las evaluaciones por mes, con el mes y quién la hizo. No aparecen las recomendaciones ni lo que sigue pendiente. Si hay comentarios confirmados de los entrenadores, la sección **Comentarios de los entrenadores** los muestra con el texto, el nombre del entrenador y la fecha; si no hay ninguno, no aparece.

**Otros casos**

- Si el entrenador manda otra recomendación mientras hay una pendiente, la web dice «Este alumno ya tiene una recomendación pendiente. Recepción la resolverá antes de que puedas hacer otra.». Si elige el nivel que el alumno ya tiene, dice «El alumno ya está en ese nivel. Elige otro.». Si repite la misma recomendación, recibe la que ya existe, sin duplicarla.
- Si recepción intenta aprobar o rechazar algo que otra persona ya resolvió, la web dice «Otra persona ya la resolvió.» y recarga la lista. Si el entrenador envió otra versión de una evaluación mientras recepción la leía, dice «El entrenador envió otra versión: revísala.» y no confirma la anterior.
- Si el nivel del alumno ya cambió después de la recomendación (por ejemplo, con **Cambiar nivel**, ver «Probar el cambio de nivel»), la tarjeta dice «El nivel ya cambió a Intermedio: esta recomendación quedó desactualizada. Ya no se puede aprobar; recházala para quitarla de la bandeja.». No tiene el botón **Aprobar**, solo **Rechazar**. Si la aprobación llega igual (por ejemplo, desde otra pestaña), la web dice «El nivel del alumno cambió desde que el entrenador hizo la recomendación. Recházala y pídele que haga otra.». Cambiar el nivel no resuelve la recomendación: sigue en la bandeja hasta que la rechaces.
- Con la cuenta de la secretaria o del alumno, **Mi horario** no aparece, y la API responde 403 si piden las rutas del entrenador. Si el entrenador abre la ficha de un alumno que no es de sus clases, el progreso y los comentarios se ven igual, pero no aparecen sus clases ni su asistencia.
- Las observaciones y los motivos son de una sola línea: los saltos de línea se guardan como espacios.
- Las pruebas automáticas de las evaluaciones corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) crea sus propios datos con `e2e/utilidades/sembrar-evaluaciones.ts`; no usa los de la semilla.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el cambio de nivel

Recepción (la secretaria o el administrador) cambia el nivel general de un alumno sin esperar una recomendación del entrenador. Está en la ficha del alumno, junto a **Nivel**, con el enlace **Cambiar nivel**, y en el menú **Acciones** de su fila en **Alumnos y carnets**. El entrenador no lo ve, y la API responde 403 si lo pide. El motivo queda en la auditoría.

Con `npm run dev` encendido:

**Preparar el alumno**

1. Haz el paso 1 de «Probar las evaluaciones»: con tu caja abierta, cobra en efectivo **AQ-SM0001**, para que **Valeria Andrea Mendoza Salas** (DNI `20000001`) tenga su mensualidad del mes en curso.

**Cambiar el nivel**

2. Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**.
3. En **Alumnos y carnets**, en la fila de Valeria, abre **Acciones** y elige **Cambiar nivel**. Se abre el diálogo **Cambiar nivel**, con «Alumno: Valeria Andrea Mendoza Salas · Nivel actual: Básico».
4. Elige **Nivel nuevo**: **Intermedio**. Escribe el **Motivo** (de 3 a 200 caracteres), por ejemplo «Aprobó la evaluación de nivel».
5. Si su mensualidad es de un plan para Intermedio, aparece la casilla **Cambiar también sus clases de {mes}**, con los días y las horas del nivel nuevo y sus cupos. Déjala desmarcada para cambiar solo el nivel, o márcala y elige los días y una hora. Si el plan es de otro nivel, el diálogo dice que sus clases se cambian al renovar. Si tiene otra mensualidad, dice que su horario se cambia después con **Cambiar horario**.
6. Pulsa **Cambiar nivel**. Aparece **Nivel cambiado**: «Se cambió el nivel de Valeria Andrea Mendoza Salas: de Básico a Intermedio.». Si cambiaste clases, muestra el horario nuevo; si no, dice que sus clases no cambiaron y que sigue marcando asistencia en ellas hasta que cambies su horario o renueve con clases del nivel nuevo.
7. Cierra el diálogo. En la ficha de Valeria, **Nivel** dice **Intermedio**.

**Otros casos**

- Con la cuenta del entrenador (`10000003`) no aparece **Cambiar nivel**, y la API responde 403 `SIN_PERMISO` si lo pide.
- Un alumno inactivo no cambia de nivel: el diálogo dice «El alumno está inactivo: no se le puede cambiar el nivel.».
- Si otra persona cambió el nivel mientras tienes el diálogo abierto, dice «El nivel del alumno cambió mientras tanto. Actualizamos su ficha: cierra esta ventana y vuelve a elegir con el nivel de ahora.». Lo que elegiste no se guarda.
- Si una hora que elegiste se llena antes de guardar, la página la quita y dice «Quitamos la hora porque ya no hay lugar: …. Elige otra.»: elige otra y vuelve a guardar.
- Si el alumno no tiene una mensualidad cuyo horario se pueda cambiar, el diálogo dice «No tiene una mensualidad cuyo horario se pueda cambiar: solo cambia el nivel.».
- Si el alumno tiene una recomendación pendiente de un entrenador, el diálogo lo avisa. Cambiar el nivel no la resuelve: si la apruebas después, la web dice que el nivel ya cambió (ver «Probar las evaluaciones»).

Las pruebas automáticas del cambio corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las fotos

Desde la 041b, lo que sube el entrenador queda **pendiente** hasta que recepción lo aprueba. El entrenador sube fotos de cualquier alumno visible de la academia, con un máximo de 20 por alumno y mes entre todos los que suben (las pendientes cuentan; las rechazadas, no). Solo puede hacerlo si el alumno tiene **autorización de uso de imagen**, que registra recepción. El alumno ve sus fotos aprobadas en **Mis fotos**, con el nombre de quien las subió. Quitar la autorización borra todas las fotos del alumno, también las pendientes. El entrenador ve las aprobadas de cualquier autor y las suyas pendientes, y borra solo las que subió él; el administrador ve y borra todas, y la secretaria las ve todas, pero no sube ni borra ninguna.

Con `npm run dev` encendido, usa para la prueba una imagen que no sea de nadie real (un dibujo o un paisaje), en JPG o PNG y de menos de 5 MB.

**Preparar el alumno**

1. Haz los pasos 1 y 2 de "Ver el panel del entrenador": con tu caja abierta, cobra en efectivo **AQ-SM0001**, para que **Valeria Andrea Mendoza Salas** (DNI `20000001`) sea alumna de Mario en el mes en curso.
2. Entra como la secretaria (DNI `10000002`). En **Alumnos y carnets** busca a Valeria por su DNI y abre su tarjeta. En la página del alumno, la sección **Uso de imagen** dice «Uso de imagen: no autorizado»; toca **Registrar autorización** y confirma en el diálogo. Aparece «Se registró la autorización de uso de imagen de Valeria Andrea Mendoza Salas.».

**Subir y aprobar**

3. Entra como Mario (DNI `10000003`), abre **Mi horario**, la clase de los lunes a las 18:00 y el nombre de Valeria. En su ficha, la sección **Fotos** tiene **Subir fotos**: pulsa **Elegir fotos** y elige una o varias imágenes (en el celular puedes usar también **Abrir la cámara**). Aparece «Se subió 1 foto. Queda pendiente hasta que recepción la apruebe.» y «1 de 20 este mes». La foto sale con **Pendiente**.
4. Toca la miniatura para verla en grande.
5. Entra como la secretaria (DNI `10000002`) y toca **Aprobaciones**, con el filtro **Fotos**. Toca **Aprobar** en la foto de Valeria: aparece «Aprobaste la foto de Valeria Andrea Mendoza Salas. La familia ya la ve.».
6. Entra como Valeria (DNI `20000001`), como en "Entrar como usuario de una academia" (la primera vez, cambia la contraseña). En **/panel**, **Mis fotos** muestra la foto con «Subida por Mario Castro Vega». Antes de la aprobación decía «Todavía no hay fotos.». No hay botones de subir ni de borrar; desde la 037a también puede descargarla (ver «Después de traer la historia 037a»).
7. Entra como Paula (DNI `10000005`) y abre la ficha de Valeria desde su clase de los miércoles a las 18:00 (ver "Ver el panel del entrenador"). En **Fotos** aparece la foto aprobada de Mario, con «Subida por Mario Castro Vega». Si Mario tuviera una foto pendiente, Paula no la vería: ve las aprobadas de cualquiera y solo sus propias pendientes.

**Otros casos y retirar**

8. Entra como el administrador (DNI `10000001`). En **Alumnos y carnets**, abre la tarjeta de Valeria: **Fotos** muestra todas sus fotos, con quién las subió y «1 de 20 este mes». Toca **Borrar** en la foto y confirma en el diálogo **Borrar la foto**. Aparece «Se borró la foto.» y Valeria ya no la ve en **Mis fotos**. Lo que sube el administrador queda aprobado al instante: aparece «Se subió 1 foto.», sin «Pendiente».
9. Entra como la secretaria (DNI `10000002`) y, en la página de Valeria, toca **Registrar revocación** en **Uso de imagen**. El diálogo dice cuántas fotos se borran, también las pendientes, porque la secretaria las ve todas: «Se borrarán las N fotos de Valeria Andrea Mendoza Salas. No se puede deshacer.». Si no tiene ninguna, dice «… todavía no tiene fotos. Se retirará la autorización.». Confirma con **Registrar revocación**; aparece «Se registró la revocación del uso de imagen de Valeria Andrea Mendoza Salas. Sus fotos se borraron.». Valeria, en **Mis fotos**, ve «Todavía no hay fotos.» y, debajo, «Para que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.».

**Otros casos**

- Si el alumno no tiene autorización, el entrenador ve en **Fotos** «{Nombre} no tiene autorización de uso de imagen. Pide a recepción que la registre.» y no hay botón de subir.
- La web achica en el navegador las imágenes de más de 5 MB o de más de 4 000 píxeles de lado antes de subirlas. La API acepta JPG y PNG de hasta 5 MB y de 100 a 8 000 píxeles por lado; otro tipo de archivo, como GIF, HEIC o un video, se rechaza.

## Probar el logo de la academia

El administrador sube el logo de su academia en **Configuración**, en la sección **Logo** (historias 022a y 022b). Con `npm run dev` encendido, usa para la prueba una imagen que no sea de nadie real (un dibujo o un paisaje), en JPG o PNG, de al menos 100 × 100 píxeles y de menos de 5 MB.

1. Entra como el administrador (DNI `10000001`) y elige **Configuración** en el menú. Baja hasta la sección **Logo**, debajo del formulario.
2. Pulsa **Elegir imagen** y elige la imagen. Revisa la vista previa y pulsa **Guardar logo**. Aparece «Logo guardado.» y la cabecera del panel ya muestra el logo.
3. Abre http://localhost:5173/a/delfines/inscripcion: el logo aparece junto al nombre de la academia, igual que en las páginas de consulta y seguimiento, y al pie de la página sale «Mybra Tech». En http://localhost:5173/a/delfines/ingresar también se ve el logo, con «Mybra Tech» debajo del nombre de la academia y al pie de la página.
4. Para ver el logo en el carnet y en el ticket, sigue «Probar el carnet y el QR» hasta el paso 6, con el carnet de Valeria (DNI `20000001`), y «Probar el cobro en efectivo, el ajuste y el ticket» hasta el paso 4. En el carnet, el logo sale a la izquierda del nombre de la academia, en la pantalla y en el encabezado del frente del PDF que descargas. Con logo, el PDF trae también el dorso, con el logo en un cuadro blanco (ver "Probar el carnet del entrenador y el carnet impreso", paso 12). En el ticket, sale encima del nombre de la academia, también al imprimir.
5. Para quitarlo, pulsa **Quitar logo** y confirma con **Quitar**. Aparece «Logo quitado.» y las páginas vuelven al símbolo de Mybra Tech, también en el encabezado del carnet de la pantalla; «Mybra Tech» deja de salir al pie de las páginas. El ticket sale sin logo, como antes. El PDF del carnet sale con el símbolo de Mybra Tech en el encabezado del frente, y sin dorso.
6. Para ver la dirección pública, abre http://localhost:5173/api/a/delfines/logo: muestra la imagen, o un error 404 si la academia no tiene logo.

- Lo que se guarda no es el archivo original: la API lo convierte en un PNG de hasta 512 píxeles de lado, sin metadatos (la ubicación de la foto del celular no sale). Se guarda en la carpeta de la academia dentro de `ALMACEN_DIRECTORIO` (ver «Dónde se guardan las fotos»).
- Un archivo que no es JPG ni PNG se rechaza antes de enviarlo («Elige una imagen JPG o PNG.»). Una imagen de menos de 100 × 100 píxeles, o un archivo con extensión JPG o PNG que no es una imagen real, responde «La imagen no es válida…».
- El logo es público: cualquiera que conozca el nombre corto de la academia lo puede ver. La semilla no trae logos.
- Las pruebas automáticas del logo corren con `npm test` (necesita PostgreSQL). El E2E (`npm run e2e`) crea sus propios datos.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las clases particulares

La historia 016 agrega las clases particulares (HU-23 y HU-24) en dos entregas. En la 016a, el administrador programa una clase para una persona, con un entrenador, una fecha, una hora, una duración y un precio, y la autoriza en **/panel/clases-particulares**. Recepción cobra solo las autorizadas, por su precio: en efectivo, o con Yape o transferencia, que pasan por **Pagos por verificar**. En la 016b, recepción registra que la sesión se dio en la pestaña **Por registrar**, y el entrenador ve sus clases particulares en **Mi horario**. Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 016a tiene una migración nueva, `20261201120000_clases_particulares`, que crea la tabla `clases_particulares`, el estado de la clase y los cambios de `pagos` (un pago puede ser de una clase particular en lugar de una matrícula). La 016b tiene dos migraciones nuevas: `20261203120000_asistencia_particular`, que guarda la asistencia de la sesión en `asistencias`, y `20261204120000_triggers_clase_particular_sin_contexto`, que hace que los triggers de coherencia rechacen una clase que no ven al confirmar. `npm run db:preparar` aplica estas migraciones a las dos bases, la de desarrollo y la de pruebas, y después corre la semilla.
- Hace falta `npm ci` porque `schema.prisma` cambió (el cliente de Prisma se genera al instalar). No hay variables nuevas, así que `npm run env:completar` no hace falta.
- `npm run db:semilla` corre solo la semilla, si la necesitas. Las dos clases de ejemplo se agregan solo si faltan: no se duplican ni se pisa lo que hayas editado.
- Si las pruebas de integración fallan justo después del `git pull`, reconstruye los contratos con `npm run build -w @aquagestion/contratos`. `npm test` lo hace antes de correr; `npx vitest` no.

**Las clases de ejemplo** de la academia `delfines` son inventadas (`backend/prisma/seed.ts`):

- **Valeria** (DNI `20000001`, alumna), con el entrenador de ejemplo (DNI `10000003`): **Autorizada** para el 15/01/2027 a las 10:00, de 60 minutos, por **S/ 50.00**. Ya aparece en **Por cobrar**.
- **Rodrigo** (DNI `20000002`, cliente): **Creada** para el 16/01/2027 a las 11:00, de 45 minutos, por **S/ 40.00**. Hay que autorizarla antes de cobrarla.

La academia `tiburones` no tiene clases particulares.

**1. El administrador crea y autoriza una clase.** Entra como el administrador (DNI `10000001`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia", y pulsa **Clases particulares** en el menú del panel. En la pestaña **Nueva clase**, escribe el DNI o el nombre en **Buscar a la persona por DNI o nombre** (por ejemplo, `20000001` o `Valeria`), pulsa **Buscar** y elige a la persona con **Elegir a …**. Después elige el **Entrenador**, la **Fecha** (la clase tiene que empezar después de ahora y no más de 366 días adelante), la **Hora de inicio** (de 06:00 a 20:30, en pasos de 15 minutos) y el **Precio (S/)** (de 1 a 99 999, con IGV incluido). La **Duración** va de 30 a 120 minutos, en pasos de 15, y sale en 60; la página dice a qué hora termina la clase.

Pulsa **Guardar y autorizar**: aparece «Clase de … guardada y autorizada: ya aparece en «Por cobrar»». Con **Guardar**, la clase queda **Creada** y se autoriza después desde la pestaña **Todas**, con el botón **Autorizar**. Pulsa **Autorizar** en la tarjeta de Rodrigo para que aparezca en **Por cobrar**.

En **Todas**, una **Autorizada** dice **Autorizada**, con su horario, su entrenador y su precio. Una **Creada** se edita, se autoriza o se cancela; una **Autorizada**, se reprograma o se cancela; una **Pagada**, solo se reprograma. Una clase autorizada no se edita: su persona y su precio ya no cambian.

**2. La secretaria cobra en efectivo.** Entra como la secretaria (DNI `10000002`) y pulsa **Clases particulares**. Solo ve **Por cobrar** y **Por registrar**, sin pestañas de gestión.

- Sin tu caja abierta, pulsa **Cobrar** en la clase de Valeria: el diálogo **Cobrar la clase particular** muestra el **Total a cobrar** y «Abre tu caja antes de cobrar.», y el botón **Cobrar S/ 50.00** no se activa.
- Abre tu caja (ver "Probar la caja del día") y vuelve a **Por cobrar**. Pulsa **Cobrar** otra vez, deja **Método de pago** en **Efectivo** y pulsa **Cobrar S/ 50.00**.
- Aparece «Cobro registrado», con «Se cobró S/ 50.00 en efectivo a …» y «La clase del … quedó pagada y el ingreso quedó en tu caja de hoy.». Pulsa **Imprimir ticket**: el ticket dice en **Concepto** «Clase particular · 15/01/2027, 10:00 a 11:00 · Entrenador …» y muestra el total.
- La clase sale de **Por cobrar**. En **Caja**, el movimiento dice «Clase particular: …», con el ingreso en efectivo, y el esperado sube.

**3. Con Yape o transferencia, el comprobante pasa por la bandeja.** En el mismo diálogo, elige **Método de pago** «Yape» o «Transferencia bancaria», escribe el **Número de operación**, pon la **Fecha de la operación** y elige la imagen del comprobante (JPG o PNG de hasta 5 MB). Pulsa **Enviar a verificación**: aparece «Cobro enviado a verificación», y la clase sigue en **Por cobrar**, con **Pago en verificación**, hasta que se apruebe el comprobante.

- El comprobante aparece en **Pagos por verificar** (en el menú del panel, como en "Probar el pago con Yape o transferencia"), con el rótulo «Clase particular · fecha y hora». **Aprobar** necesita tu caja abierta: al aprobarlo, la clase pasa a **Pagada** y el ingreso entra a tu caja de hoy como Yape, que no suma al efectivo esperado del cierre.
- **Rechazar**, con un motivo, devuelve la clase a **Por cobrar** con ese motivo. Se puede cobrar otra vez, en efectivo o con otro comprobante.

**4. Recepción registra que la sesión se dio (016b).** Para probarlo necesitas una clase de hoy, porque la API no programa clases en el pasado. Como administrador, en **Nueva clase**, programa una clase de hoy para dentro de unos minutos, con **Valeria** (DNI `20000001`) como persona, **Mario Castro Vega** como entrenador y una **Duración** de 30 minutos, la mínima. Si el entrenador ya tiene otra clase a esa hora, la web lo dice y puedes elegir otra hora. Pulsa **Guardar y autorizar** y cóbrala en efectivo, como en el paso 2. Si ya pasaron las 19:30 hora de Lima, no queda horario para una clase de hoy: prueba otro día.

En **Por registrar** (la ven el administrador y la secretaria), la clase tiene una nota según la hora. La lista va de la clase más antigua a la más nueva y muestra hasta 200 clases.

- **Antes de la hora de inicio:** «Todavía no empieza: empieza a las HH:MM.». Si pulsas **Registrar asistencia**, la API responde que la clase todavía no empieza.
- **Durante la clase:** «En curso ahora: se registra con un clic.». Pulsa **Registrar la asistencia** en la tarjeta y otra vez en el diálogo. Aparece «Asistencia registrada: … llegó a las HH:MM (puntual). La clase quedó realizada.», y la clase sale de **Por registrar**. La llegada es la hora de ahora: sale **Puntual** hasta la tolerancia de la academia (10 minutos por omisión) y **Tarde** después.
- **Después de la clase:** «Ya terminó (…): se registra con la hora de llegada y el motivo.». El diálogo dice «La clase ya terminó…» y pide la **Hora de llegada**, dentro del horario de la clase, y el **Motivo del registro posterior**, de 3 a 200 caracteres. Si la hora no cae dentro de la clase, el campo lo dice. Queda anotado en la auditoría.

El campo **Hora de llegada** puede mostrar «a. m.» y «p. m.», según el idioma del navegador: elige la hora y el AM o PM que corresponden (7:05 p. m. es 19:05). La web envía la hora en formato de 24 horas.

**5. El entrenador ve sus clases particulares (016b).** Entra como **Mario Castro Vega** (DNI `10000003`) y pulsa **Mi horario**. Debajo de su horario semanal está la sección **Mis clases particulares**, con sus clases particulares autorizadas, pagadas o realizadas desde hoy: el día y la hora, el nombre, la edad y el nivel de la persona, y la marca **Aviso médico** si la ficha la tiene. Ahí sale la clase de ejemplo de Valeria del 15/01/2027 a las 10:00, con su estado: **Autorizada**, o **Pagada** si ya la cobraste en el paso 2. También sale la clase del paso 4, con la marca **Hoy** y su estado: **Pagada** y, después de registrarla, **Realizada**. No salen el precio, los pagos, el DNI, el teléfono ni un enlace a la ficha. Paula Fuentes Ibarra (DNI `10000005`) no tiene clases particulares en la semilla, así que ve «No tienes clases particulares programadas.».

**Otras comprobaciones**

- Una **Autorizada** cuya fecha ya pasó sigue en **Por cobrar**, con el aviso «Fecha pasada». El administrador la reprograma o la cancela.
- Una clase con un comprobante en verificación no se cancela: la API responde `PAGO_EN_VERIFICACION` y la web dice que primero hay que aprobar o rechazar el comprobante en «Pagos por verificar».
- Un cliente que paga una clase particular sigue siendo **Cliente**: no recibe cuenta ni carnet (DR-2). Pasa a alumno con su primera mensualidad, como siempre.
- La secretaria no ve la lista de gestión ni puede crear, editar o autorizar clases, y la API también lo rechaza si la pide directamente.
- El entrenador no tiene **Clases particulares** en su panel ni puede registrar la asistencia: la API responde 403 si la pide.
- **Mis clases particulares** muestra las clases desde hoy: una de ayer no aparece, y una de hoy que ya terminó sí.
- Registrar otra vez una clase que ya tiene su asistencia dice que la asistencia ya está registrada, y no se guarda otra.
- Registrar la asistencia no descuenta clases de ninguna mensualidad ni cuenta como la asistencia del día: la persona puede marcar su clase del plan el mismo día, con el QR o a mano.
- Una persona dada de baja (estado `INACTIVO`) con una clase ya pagada: la asistencia se registra igual, porque la clase está pagada y la sesión ocurrió. Crear una clase nueva para ella sigue sin permitirse.
- Las pruebas automáticas corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) corre `e2e/pruebas/clases-particulares.spec.ts`, que siembra su propia academia por SQL y no usa las clases de la semilla. Tarda más que los demás: espera unos 60 s para que se libere el límite de ingresos por minuto (DT-42).

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar los días de cierre

La historia 017 agrega los días de cierre (HU-41) en dos entregas. En la 017a, el administrador registra cuándo cierra la piscina, un día completo o unas horas, con su motivo (feriado, mantenimiento u otro), en **/panel/cierres**. Ve qué clases y qué alumnos afecta, y puede anular el cierre antes de que empiece. Mientras la piscina está cerrada no se marca asistencia (la pantalla dice «La piscina está cerrada a esta hora.») ni se registran faltas, y la clase cerrada no descuenta ninguna clase de la mensualidad. Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 017a tiene una migración nueva, `20261205120000_cierres`, que crea la tabla `cierres`, sus restricciones, la seguridad a nivel de fila y los triggers que impiden marcar, registrar faltas o registrar un cierre encima de otro. `npm run db:preparar` la aplica a las dos bases, la de desarrollo y la de pruebas, y después corre la semilla, que agrega el cierre de ejemplo.
- Hace falta `npm ci` porque `schema.prisma` cambió. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Repetir la semilla no duplica el cierre de ejemplo ni pisa lo que hayas hecho con él, por ejemplo anularlo.
- Las recuperaciones (017b) están en la sección «Probar las recuperaciones», más abajo.

**El cierre de ejemplo** de `delfines` es inventado (`backend/prisma/seed.ts`): un **feriado de todo el día, el lunes 18/01/2027**. Afecta a las tres clases de los lunes:

- **Básico**, de 18:00 a 19:00, con el entrenador Mario Castro Vega (DNI `10000003`).
- **Intermedio**, de 18:00 a 19:00, con Paula Fuentes Ibarra (DNI `10000005`).
- **Intermedio**, de 19:00 a 20:00, con Mario Castro Vega.

La academia `tiburones` no tiene cierres.

**1. Ver el cierre de ejemplo y sus clases.** Entra como el administrador (DNI `10000001`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia", y pulsa **Días de cierre** en el menú del panel. Aparece **Cierre del 18/01/2027**, con **Vigente**, «Todo el día · Feriado», el detalle «Feriado de ejemplo» y «3 clases afectadas». La lista muestra por omisión desde el primer día del mes en curso hasta 92 días después de hoy; si no lo ves, cambia **Desde** y **Hasta** para incluir el 18/01/2027.

Pulsa **Ver las clases afectadas**. Cada clase muestra su hora, su nivel, su día y su entrenador, y debajo, sus alumnos: los que tienen la clase en su mensualidad de enero de 2027. Los alumnos de ejemplo tienen matrícula del mes en que se sembró la base por primera vez, así que si la sembraste antes de enero de 2027, las tres clases dicen **Sin alumnos inscritos.**, y es lo esperado. Para ver alumnos en la lista, registra un cierre de todo el día para un lunes, miércoles o viernes del mes de esa matrícula que todavía no haya pasado (paso 2): los de ejemplo están en Básico esos días a las 18:00. La sección **Particulares que se cruzan** dice que ninguna se cruza con este cierre, porque las particulares de ejemplo son del 15 y el 16 de enero.

**2. Registrar un cierre.** Desde el menú del panel, pulsa **Días de cierre** y después **Registrar cierre**. En **Fecha**, elige un día futuro, por ejemplo el miércoles 20/01/2027. Con **Todo el día** marcado, el cierre afecta a las dos clases de los miércoles: Avanzado, de 18:00 a 19:00, y Básico, de 18:00 a 19:00. Elige el **Motivo** «Mantenimiento» y pulsa **Guardar cierre**: aparece «Cierre del 20/01/2027 registrado.», y el cierre sale en la lista con «2 clases afectadas».

Para un cierre por horas, quita la marca de **Todo el día** y elige la **Hora de inicio** y la **Hora de fin**, en punto (la de inicio entre las 06:00 y las 20:00, y la de fin entre las 07:00 y las 21:00). Por ejemplo, de 08:00 a 12:00 no toca ninguna clase de 18:00, y la lista dice «0 clases afectadas».

Dos errores que puedes provocar a propósito:

- Un cierre del 18/01/2027 de 10:00 a 12:00 se cruza con el de ejemplo: debajo de **Fecha**, la web dice «Ya hay un cierre vigente que se cruza con ese horario (el del 18/01/2027, todo el día). Anúlalo o elige otro horario.».
- Un cierre de hoy de todo el día ya empezó, así que no se registra: la web dice «El cierre debe empezar después de este momento. Elige una fecha u hora posterior.».

**3. Anular el cierre.** En la lista, pulsa **Ver las clases afectadas** del cierre del 20/01/2027 (en uno anulado, el botón dice **Ver el detalle**) y después **Anular cierre**. Escribe el **Motivo de la anulación**, de 3 a 200 caracteres, por ejemplo «Se canceló el mantenimiento», y pulsa **Confirmar anulación**. Aparece «Cierre anulado. Sus clases vuelven a ser normales.», el cierre pasa a **Anulado** con la fecha y el motivo, y su detalle dice que no afecta a ninguna clase. Un cierre que ya empezó no se anula: el diálogo dice «El cierre ya empezó y no se puede anular. Actualizamos la página.».

**4. Ver el cierre al marcar.** Esta prueba necesita una clase de hoy, de lunes a viernes, antes de las 18:00 (hora de Lima). Sigue los pasos 1 a 4 de «Preparar la clase y el alumno» en "Probar la asistencia", para tener un alumno inscrito y cobrado en la clase de 18:00 de hoy. Después:

- Como administrador, antes de las 18:00, pulsa **Días de cierre** y después **Registrar cierre**. Pon la fecha de hoy, deja **Todo el día** sin marcar, **Hora de inicio** 18:00 y **Hora de fin** 19:00, y elige el motivo. El cierre tiene que empezar después de este momento: a partir de las 18:00 ya no se puede registrar.
- Entre las 18:00 y las 19:00, como secretaria, abre **Asistencia** y marca al alumno con el QR o con **Buscar alumno**. En amarillo aparece **Atención**: «La piscina está cerrada a esta hora.». No se registra nada y la clase no descuenta ninguna.
- El registro posterior de esa clase también lo rechaza, con «La piscina estuvo cerrada a la hora de la clase de ese día.».
- Si anulas el cierre antes de las 18:00, la clase vuelve a marcarse con normalidad. Una vez que empieza, ya no se anula.

**5. Lo que ve el personal sin permiso.** Entra como la secretaria (DNI `10000002`): el menú del panel no tiene **Días de cierre**, y si abres `/panel/cierres` en la dirección, la web dice «No tienes permiso para ver esta página».

**Otras comprobaciones**

- Un cierre anulado no afecta a ninguna clase, y su detalle lo dice. El filtro **Estado** tiene **Vigentes** y **Anulados**, y **Quitar los filtros** vuelve a la lista completa.
- Una clase particular no se crea, ni se autoriza, ni se reprograma en una franja cerrada: la web dice «La piscina está cerrada en ese horario (el del 18/01/2027, todo el día). Elige otra fecha u hora.». Una que ya existía aparece en **Particulares que se cruzan**, con el aviso de reprogramarla desde «Clases particulares».
- Las pruebas automáticas corren con `npm test` (necesita PostgreSQL) y con `npm run test:unit`. El E2E (`npm run e2e`) corre `e2e/pruebas/cierres.spec.ts`, que siembra su propia academia por SQL y no usa el cierre de ejemplo.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código de la pantalla, y la suite automática corre en la nube y en la integración continua. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las recuperaciones

La historia 017b completa los días de cierre (HU-41) con las recuperaciones: cuando la piscina cierra, el administrador asigna cuándo se recupera cada clase afectada, y el alumno y el entrenador lo ven en su panel. Una recuperación es del mismo mes que el cierre, de otro día de la semana que la clase, empieza en punto entre las 06:00 y las 20:00, nunca en domingo, dura una hora y tiene el mismo entrenador. Si la cambias, la web pide un motivo. Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 017b tiene cuatro migraciones nuevas, de `20261206120000_recuperaciones_cierre` a `20261207130000_recuperaciones_cierre_vigente`. `npm run db:preparar` las aplica a las dos bases y después corre la semilla.
- Hace falta `npm ci` porque `schema.prisma` cambió. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Repetir la semilla no duplica la recuperación de ejemplo ni pisa lo que hayas hecho con ella, por ejemplo cambiarla.

**La recuperación de ejemplo** de `delfines` es inventada (`backend/prisma/seed.ts`): la clase **Intermedio de los lunes a las 19:00**, con el entrenador Mario Castro Vega (DNI `10000003`), se recupera el **sábado 23/01/2027, de 10:00 a 11:00**. La asigna la administradora de ejemplo. Las otras dos clases del feriado del 18/01/2027 quedan sin recuperar, para que las asignes tú en los pasos siguientes.

**1. Ver el cierre y sus recuperaciones.** Entra como el administrador (DNI `10000001`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia", pulsa **Días de cierre** y después **Ver las clases afectadas** del cierre del 18/01/2027. La tarjeta de la lista dice **3 clases afectadas · 2 sin recuperación**. En el detalle, la clase de Intermedio de 19:00 a 20:00 dice **Recuperación: sábado 23/1 de 10:00 a 11:00** y tiene el botón **Cambiar recuperación**. Las de Básico y de Intermedio de 18:00 dicen **Recuperación por definir** y tienen el botón **Asignar recuperación**. Como en la sección anterior, las clases pueden decir **Sin alumnos inscritos.** si sembraste la base antes de enero de 2027.

**2. Asignar una recuperación.** En **Asignar recuperación** de la clase de Básico (lunes de 18:00 a 19:00, con Mario), elige **Fecha de la recuperación** el martes 19/01/2027 (la web dice «Del mismo mes que la clase cerrada y otro día de la semana.») y **Hora de inicio** 10:00, y pulsa **Guardar recuperación**. La página dice «Recuperación asignada para la clase del lunes de 18:00 a 19:00.», y la tarjeta pasa a **3 clases afectadas · 1 sin recuperación**.

**3. Cambiar una recuperación.** En **Cambiar recuperación** de la clase de Intermedio de 19:00 a 20:00, cambia la **Fecha de la recuperación** al jueves 21/01/2027, elige la **Hora de inicio** 10:00, escribe un **Motivo del cambio** de 3 a 200 caracteres, por ejemplo «Prueba del cambio de recuperación», y pulsa **Guardar recuperación**. La página dice «Recuperación cambiada para la clase del lunes de 19:00 a 20:00.». El motivo queda en la auditoría.

**4. Los errores que puedes provocar.** Salvo el del cierre, la web los muestra junto al campo que falla:

- Asignar la recuperación de Intermedio de 18:00 (Paula) para el lunes 25/01/2027: debajo de **Fecha de la recuperación**, la web dice «La clase ya se dicta los lunes: la recuperación debe ser otro día de la semana.».
- Cambiar la de Básico (Mario) al jueves 21/01/2027 a las 10:00, con un motivo: debajo de **Hora de inicio**, la web dice «El entrenador ya tiene otra recuperación el 21/1 de 10:00 a 11:00. Elige otra hora.», porque Mario ya tiene la de Intermedio en ese horario (paso 3).
- Registrar un cierre de mantenimiento el jueves 21/01/2027 de 10:00 a 12:00, con **Todo el día** sin marcar: debajo de **Fecha**, la web dice «El cierre se cruza con una recuperación ya asignada (jueves 21/1 de 10:00 a 11:00). Cámbiala desde el cierre de esa clase o elige otro horario.».

**5. Lo que ve el alumno.** En su panel, el alumno ve **Cierres y recuperaciones** solo si tiene una matrícula **VIGENTE** (cobrada) de enero de 2027 con una clase de los lunes. Con la semilla tal como viene no la ve: ninguna cuenta de ejemplo tiene una matrícula **VIGENTE** de enero de 2027 con clase de los lunes (ver "Probar el panel del alumno") y las matrículas de ejemplo no están VIGENTES. Si la armas a mano, la sección dice, por ejemplo, **Cerrado el 18/1 (feriado) · se recupera el sábado 23/1 de 10:00 a 11:00**, o **Recuperación por definir** si la clase todavía no tiene fecha. Desde la 039c, la inscripción de varios meses no depende de la fecha ni de una ventana (ver "Probar la inscripción de uno o varios meses"). La prueba E2E `e2e/pruebas/recuperaciones.spec.ts` prepara ese caso en su propia academia y comprueba lo que ve la alumna.

**6. Lo que ve el entrenador.** Entra como Mario (DNI `10000003`) en la misma dirección. En **Mi horario** aparece la sección **Cierres y recuperaciones**: el cierre del 18/1 (feriado) · Todo el día, con su detalle «Feriado de ejemplo», y la clase **Lunes de 19:00 a 20:00 · Intermedio**, con **0 alumnos afectados** y **Recuperación: jueves 21/1 de 10:00 a 11:00** (o el sábado 23/1 si no seguiste el paso 3). La clase de los lunes de 18:00 (Básico) aparece solo cuando tiene recuperación, como después del paso 2. Paula (DNI `10000005`) no ve la sección: su clase de Intermedio de 18:00 no tiene alumnos ni recuperación, y la API no la lista. Si le asignas la recuperación, la ve.

**7. Otras comprobaciones**

- La secretaria (DNI `10000002`) no ve **Días de cierre** y, por tanto, no puede asignar recuperaciones, como en el paso 5 de la sección anterior. Si la API la rechaza, la web dice «No tienes permiso para asignar recuperaciones.».
- Anular el cierre del 18/01/2027 libera sus recuperaciones, y la fecha queda libre para otra. La semilla no lo vuelve a crear, así que hazlo solo si quieres empezar de nuevo.
- Marcar la asistencia de una recuperación se hace el día de la recuperación. Eso lo cubren las pruebas automáticas: `npm test` (necesita PostgreSQL) y `npm run e2e`, que corre `e2e/pruebas/recuperaciones.spec.ts`.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código; si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las clases recuperables

La historia 018a (HU-35) deja al administrador pasar, para un alumno, las clases que no usó el mes anterior: cuántas, hasta cuándo y por qué. Desde la 045b, también la secretaria las pasa (ver «Probar el pase de clases y los avisos»). Esas clases se ven en la ficha del alumno, en el escaneo (**Recuperables: 2, vencen el 31/1**) y en su panel, si tiene cuenta. Desde la 018b también se agendan en otra clase (ver «Probar la agenda de recuperación», más abajo). Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 018a tiene una migración nueva, `20261208120000_clases_recuperables`. `npm run db:preparar` la aplica a las dos bases y después corre la semilla.
- Hace falta `npm ci` porque `schema.prisma` cambió. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Repetir la semilla no vuelve a crear a la alumna de ejemplo ni pisa lo que hayas hecho con ella, por ejemplo anular su habilitación. Si la creaste con una versión anterior de esta rama, puede aparecer como alumna activa, porque la semilla no la cambia después de crearla. Para empezar de cero, ver «Borrar la base de desarrollo y empezar de cero».

**La alumna de ejemplo** de `delfines` es inventada (`backend/prisma/seed.ts`): **Camila Sofía Huamán Torres**, DNI `20000004`, con la mensualidad vencida (`ALUMNO_VENCIDO`) y el plan de 3 veces por semana. Su matrícula del mes anterior está cerrada: usó 8 de 12 clases y no usó 4. Ya tiene una habilitación de **2 clases**, con el motivo «Clases perdidas por enfermedad (ejemplo)» y fecha límite el último día del mes siguiente al de la siembra. La semilla no deja auditoría. Los ejemplos de esta sección suponen que sembraste en diciembre de 2026: noviembre es el mes anterior y el vencimiento es el 31/01/2027. Si la sembraste con una versión anterior de esta rama, la fecha es la que se puso entonces (el último día del mes de la siembra), y repetir la semilla no la cambia.

**1. Ver la ficha de Camila.** Entra como el administrador (DNI `10000001`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia". En el menú del panel, pulsa **Alumnos y carnets**, escribe `20000004` en **Buscar por DNI o nombre**, pulsa **Buscar** y pulsa su tarjeta. Se abre su ficha con la sección **Clases recuperables**: «Mes anterior (noviembre de 2026): usó 8 de 12 clases · no usó 4.» y, debajo, «2 clases de noviembre de 2026» con la insignia **Vigente**, «Usadas: 0 · Disponibles: 2», «Vence el 31/01/2027.», el motivo, quién la autorizó y cuándo, y el botón **Anular**.

**No aparece «Pasar clases de noviembre».** Como noviembre ya tiene un pase vigente, la web no ofrece el botón, y no explica por qué no está. Para probar pasar de nuevo, primero anula el pase (paso 2).

**2. Anular.** Pulsa **Anular** en la habilitación. En **Anular clases recuperables**, escribe un **Motivo de la anulación** de 3 a 200 caracteres, por ejemplo «Prueba de anular», y pulsa **Confirmar anulación**. La sección dice «Se anularon las 2 clases recuperables de noviembre de 2026.», el pase pasa a **Anulada** con la fecha y el motivo de la anulación, y aparece **Pasar clases de noviembre**. La anulación queda en la auditoría. Como en esta entrega nada suma clases usadas (eso lo hace la agenda, 018b), anular siempre se puede desde la web.

**3. Pasar de nuevo.** Pulsa **Pasar clases de noviembre**. En el diálogo del mismo nombre, el texto dice «Alumno: Camila Sofía Huamán Torres. De noviembre de 2026 no usó 4 clases de 12.» y que las clases que pases no descuentan de su plan de este mes. **Cantidad de clases** ya dice 4 y **Fecha límite** ya dice el último día del mes en curso (en diciembre de 2026, 31/12/2026); puedes cambiarla, pero no puede ser posterior a ese día. Escribe el **Motivo** de 3 a 200 caracteres, por ejemplo «Estuvo enfermo todo el mes», y pulsa **Pasar clases**. La sección dice «Se habilitaron 4 clases recuperables, hasta el 31/12/2026. El alumno y su apoderado ya las ven en su panel.», y el alumno y su apoderado verán ese motivo.

**4. Los errores que puedes provocar.** La web los muestra junto al campo que falla:

- **Cantidad de clases** mayor que 4: «Solo puedes pasar hasta 4 clases: son las que el alumno no usó el mes anterior.»
- **Cantidad de clases** vacía: «Escribe cuántas clases pasas.»
- **Fecha límite** vacía: «Elige la fecha límite.»
- **Fecha límite** fuera de lo permitido, por ejemplo el 01/01/2027: «La fecha límite debe estar entre el DD/MM/AAAA y el 31/12/2026.», donde la primera fecha es hoy (el último día es el de este mes).
- **Motivo** vacío: «Escribe el motivo (de 3 a 200 caracteres).»
- **Dos pestañas:** si abres **Pasar clases de noviembre** en dos pestañas y confirmas en las dos, la segunda muestra en el diálogo «Las clases no usadas del mes anterior ya están habilitadas. Si necesitas cambiarlas, anúlalas y pásalas otra vez. Actualizamos la página.», y ya no deja enviar: hay que cerrarlo.

**Lo que ve la secretaria.** Entra como la secretaria (DNI `10000002`) y busca a Camila como en el paso 1. Desde la 045b, la sección **Clases recuperables** le muestra lo mismo que al administrador: si Camila tiene un pase vigente de noviembre, el pase con el botón **Anular**; si no lo tiene y le sobran clases de noviembre, el botón **Pasar clases de noviembre**.

**5. El escaneo.** Camila no tiene carnet ni QR: el QR solo existe con el pago confirmado (ver «Probar el carnet y el QR»), así que la lectora no tiene qué leer. Para ver la línea del escaneo, usa el registro manual: entra como el administrador o la secretaria, pulsa **Asistencia** en el menú del panel, después **Buscar alumno**, escribe `20000004` en **Buscar por DNI o nombre**, pulsa **Buscar** y, en su tarjeta, pulsa **Registrar asistencia**. La API rechaza la marca (por ejemplo, con «No tiene una mensualidad vigente.») y, en la tarjeta del rechazo, aparece **Recuperables: 2, vencen el 31/1**. Esa línea muestra lo que hay en ese momento: si cambiaste la habilitación en los pasos 2 y 3, muestra los valores nuevos. Un rechazo no registra nada. Si no aparece la línea, avísalo.

**6. Lo que ve el alumno.** El panel del alumno muestra **Clases recuperables** a quien tenga cuenta, con cuántas le quedan y hasta cuándo, en solo lectura. Con la semilla tal como viene no lo puedes ver a mano: Camila no tiene cuenta de acceso, y las de ejemplo de la 043a (Andrea, Bruno y Carla) sí están ligadas a un alumno, pero no tienen clases recuperables (ver "Probar el panel del alumno"). La prueba E2E `e2e/pruebas/clases-recuperables.spec.ts` prepara su propia academia y comprueba que el administrador pasa y anula, que la secretaria también ve «Pasar clases» y «Anular», que el escaneo lo dice y que el alumno lo ve en su panel. No depende de la semilla.

**7. Otras comprobaciones**

- Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run e2e`.
- Las reglas de la base (la cantidad, una sola habilitación vigente por matrícula y el límite de las clases usadas) las cubren las pruebas de integración, no la web.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código; si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la agenda de recuperación

La historia 018b (HU-36) deja a recepción agendar una clase recuperable en otra clase del mismo nivel con cupo, y cancelarla. Una recuperación agendada ocupa un lugar en esa clase solo ese día, se marca como cualquier clase (dentro de su hora) y descuenta de las clases recuperables, no del plan. El alumno la ve en su panel, y el entrenador de la clase, en su horario. Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 018b tiene dos migraciones nuevas: `20261209120000_recuperaciones_agendadas` y `20261209130000_asistencia_de_agendada`. `npm run db:preparar` las aplica a las dos bases y después corre la semilla.
- Hace falta `npm ci` porque `schema.prisma` cambió. No hay variables nuevas, así que `npm run env:completar` no hace falta.
- Si ya sembraste con la 018a, la habilitación de Camila conserva la fecha límite que se le puso entonces: repetir la semilla no la cambia. Para empezar de cero, ver «Borrar la base de desarrollo y empezar de cero».

**La recuperación de ejemplo.** La semilla (`backend/prisma/seed.ts`) pone a Camila Sofía Huamán Torres (DNI `20000004`), la alumna de la sección anterior, una recuperación agendada en una clase de **Básico** de 18:00 a 19:00: en la primera fecha, distinta de hoy, en que hay cupo y la clase no está cerrada. Los lunes y los viernes la clase es de Mario Castro Vega (DNI `10000003`); de martes a jueves, de Paula Fuentes Ibarra (DNI `10000005`). Por eso la fecha depende del día en que sembraste la base. Esa recuperación aparta una de las dos clases de su habilitación, así que queda 1 disponible. La semilla no deja auditoría, y repetirla no la duplica ni pisa lo que hayas hecho con ella.

**1. Ver la ficha de Camila como la secretaria.** Entra como la secretaria (DNI `10000002`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia". En el menú del panel, pulsa **Alumnos y carnets**, escribe `20000004` en **Buscar por DNI o nombre**, pulsa **Buscar** y pulsa su tarjeta. En la sección **Clases recuperables** verás la habilitación con la insignia **Vigente** y «Usadas: 0 · Disponibles: 1». Debajo está **Recuperaciones agendadas**, con una fila como «lunes 14/12 de 18:00 a 19:00» y la insignia **Pendiente**. La fecha de esa fila es la que eligió la semilla.

**2. Agendar otra recuperación.** En la habilitación, pulsa **Agendar**; solo aparece si está **Vigente** y tiene disponibles. En **Agendar recuperación**, elige la **Fecha de la recuperación**. Si la fecha está fuera de entre hoy y la fecha límite, la lista **Clase** dice «Elige una fecha dentro del rango». Para una fecha dentro del rango, la lista muestra las clases de ese día del nivel de Camila, con su hora, sus cupos y su entrenador, por ejemplo «18:00 a 19:00 · 12 cupos · con Mario Castro Vega», o «sin cupos» si ya no queda ninguno. Elige una clase y pulsa **Confirmar recuperación**. La fila nueva aparece con **Pendiente** y la habilitación pasa a «Disponibles: 0», así que **Agendar** deja de verse.

**3. Cancelar.** Pulsa **Cancelar** en la fila **Pendiente** que quieres quitar; el botón solo aparece en las pendientes. En **Cancelar recuperación**, escribe el **Motivo de la cancelación** (de 3 a 200 caracteres, por ejemplo «El alumno pidió otro día») y pulsa **Confirmar cancelación**. La fila pasa a **Cancelada**, la habilitación vuelve a tener disponible esa clase y el lugar queda libre ese día. El motivo queda en la auditoría. Para no tocar la recuperación de ejemplo, cancela la que agendaste en el paso 2.

**4. Marcar la asistencia.** Se marca como cualquier clase. Entra como el administrador (DNI `10000001`) o como la secretaria, pulsa **Asistencia** en el menú del panel, después **Buscar alumno**, escribe `20000004` en **Buscar por DNI o nombre**, pulsa **Buscar** y, en su tarjeta, pulsa **Registrar asistencia**. La marca solo entra el día de la recuperación y dentro de la hora de su clase (de 18:00 a 19:00, hora de Lima): llegar hasta 10 minutos después de la hora de inicio cuenta como puntual, y después, como tarde. Fuera de ese horario, la API rechaza la marca y no registra nada. Si entra, el resultado muestra el check verde con la etiqueta **Recuperación**, la frase «Recupera una clase no usada de noviembre de 2026, que vence el 31/1» y **Le quedan X de Y recuperables**, con los números de la habilitación. Para probarlo el mismo día, en el paso 2 agenda la fecha de hoy, si hoy es lunes a viernes y la clase todavía no empezó, y márcala entre las 18:00 y las 19:00.

**5. Lo que ve el alumno.** Con la semilla tal como viene, no lo puedes ver a mano: Camila no tiene cuenta de acceso (ver «Probar el panel del alumno»). Cuando un alumno con cuenta tiene recuperaciones agendadas, en **/panel** ve la sección **Mis recuperaciones**. Cada fila tiene la fecha y la hora, por ejemplo «lunes 14/12 de 18:00 a 19:00», «Entrenador: Mario Castro Vega · Nivel Básico» y la insignia **Pendiente**, **Asistida**, **Falta** o **Cancelada**. No aparecen ids ni el motivo de la cancelación. La prueba E2E `e2e/pruebas/recuperaciones-agendadas.spec.ts` agenda con la oferta en su propia academia y comprueba que el alumno la ve en su panel; no depende de la semilla.

**6. Mi horario del entrenador.** Entra en **http://localhost:5173/a/delfines/ingresar** como el entrenador de la clase: Mario Castro Vega (DNI `10000003`) si la recuperación cae en lunes o viernes, o Paula Fuentes Ibarra (DNI `10000005`) si cae de martes a jueves. La contraseña inicial es el mismo DNI; sigue el paso 3 de «Entrar como usuario de una academia» para cambiarla. En **/panel**, pulsa **Mi horario** y mira la sección **Recuperaciones en mis clases**: cada fila dice el día, la hora de la clase y el nombre de quien recupera, y, si es hoy, la insignia **Hoy**. No hay enlace a su ficha, y no se ven su DNI ni su ficha médica. La sección solo aparece si hay recuperaciones de sus clases desde hoy; las canceladas no salen.

**7. Errores que puedes provocar.** La web los muestra junto al campo que falla:

- **Hora** sin cupo, si envías la clase de la lista aunque diga «sin cupos»: «La hora de esa clase ya no tiene cupo ese día. Elige otra hora.» La web no bloquea el envío: la API decide, y la lista se vuelve a pedir.
- **Fecha** en la que Camila ya tiene otra recuperación: «El alumno ya tiene otra recuperación agendada ese día, de 18:00 a 19:00. Elige otro día.» Para verlo, intenta agendar en la fecha de la recuperación de ejemplo.
- **Fecha** de hoy, con una clase que ya empezó: «Esa clase ya empezó o ya pasó. Elige otra fecha u otra clase.»
- **Cancelar** una recuperación cuya clase ya empezó: «La clase de esta recuperación ya empezó y no se puede cancelar. Actualizamos la página.» Si ya asistió, el mensaje es «El alumno ya asistió a esta recuperación y no se puede cancelar. Actualizamos la página.»

**8. Un cierre cancela la recuperación.** Si registras un cierre en **/panel/cierres** que cubre la hora de una recuperación agendada (ver «Probar los días de cierre»), esa recuperación pasa a **Cancelada** y su clase vuelve a estar disponible. La auditoría guarda el motivo, «Cierre del DD/MM/AAAA: …». La ficha muestra «Cancelada», sin ese motivo (deuda M1 de `specs/backlog.md`). Anular el cierre no la revive: si queda una clase disponible, agenda otra.

**Otras comprobaciones**

- Las pruebas automáticas de la agenda corren con `npm test` (necesita PostgreSQL) y con `npm run e2e`. El E2E siembra su propia academia por SQL (`e2e/utilidades/sembrar-recuperaciones-agendadas.ts`) y no usa los datos de la semilla.
- Las reglas de la base (una sola recuperación agendada por alumno y día, y que `usadas` nunca pase de la cantidad) las cubren las pruebas de integración, no la web.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código; si un paso o un texto no coincide con lo que ves, avísalo.

## Probar los pagos a entrenadores

La historia 019 (HU-39) deja al administrador registrar, en **Pagos a entrenadores**, lo que se pagó en efectivo a un entrenador. Un pago sale de la caja del día (**Desde caja**: resta del efectivo y queda en el cierre) o se registra por fuera de ella (**Externo**: no toca la caja). Un pago no se edita ni se borra: se anula con un motivo. El entrenador lo ve en **Mis pagos** como «Cancelado» (ya se le pagó) o «Anulado». El sistema no calcula sueldos: el monto lo escribes tú. Para traer los cambios y preparar la base, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm ci
docker compose up -d
npm run db:preparar
npm run dev
```

- La 019 tiene dos migraciones nuevas: `20261210120000_concepto_pago_entrenador` (agrega el egreso `PAGO_ENTRENADOR` a la caja) y `20261210120100_pagos_entrenadores` (la tabla de pagos y sus reglas). Sí hace falta volver a correrlas: `npm run db:preparar` las aplica a las dos bases, la de desarrollo y la de pruebas, y después corre la semilla. Si solo quieres la de desarrollo, `npm run db:migrar` aplica las migraciones y `npm run db:semilla` corre la semilla. Para `npm test`, que usa la base de pruebas, hace falta `npm run db:preparar`.
- Hace falta `npm ci` porque `schema.prisma` cambió. Esta historia no añade variables a `.env.example`, así que `npm run env:completar` no cambia nada.
- La semilla agrega a `delfines` tres pagos de ejemplo de Mario Castro Vega (DNI `10000003`). «Sueldo de octubre» y «Sueldo de noviembre», de octubre y noviembre de 2026, están **Cancelados** y tienen origen **Externo**; «Adelanto de noviembre» está **Anulado**, con el motivo «Monto equivocado». La semilla no abre ninguna caja: la de hoy la abres tú. Repetir la semilla no los duplica ni cambia los que ya existen.

**1. Entrar como administrador.** Abre **http://localhost:5173/a/delfines/ingresar** y entra como el administrador (DNI `10000001`), como en «Entrar como usuario de una academia». En el menú del panel, pulsa **Pagos a entrenadores**. Por omisión, la lista va desde 11 meses atrás hasta el mes siguiente, así que aparecen los tres pagos de ejemplo. Los de octubre y noviembre de 2026 dicen **Cancelado**, con origen **Externo**. El de noviembre dice **Anulado**, con la línea «Anulado por Rosa Alvarez Prado el …» y el motivo «Monto equivocado».

**2. Sin caja abierta, un pago desde caja no se registra.** Antes de abrir tu caja, pulsa **Registrar pago**. Elige a **Mario Castro Vega** y, en **Origen del pago**, **Desde caja**. El diálogo dice **No hay caja abierta.**, pero no te bloquea. Pulsa **Revisar el pago** y luego **Confirmar y registrar**. El sistema lo rechaza: vuelves al formulario con tus datos y, al pie, aparece «No hay caja abierta. Abre la caja del día para pagar desde caja o registra el pago como «Externo».». No aparece ningún pago nuevo. Pulsa **Volver** para cerrar el diálogo.

**3. Registrar un pago externo.** Pulsa **Registrar pago** y completa **Entrenador** (Mario Castro Vega), **Periodo (mes y año)** (ya viene el mes actual, diciembre de 2026), **Monto (S/)** `1200.00`, **Concepto** `Sueldo de diciembre` y **Origen del pago** **Externo**. Con «Externo» aparece **Fecha del pago**, que ya trae hoy y no admite fechas futuras. Pulsa **Revisar el pago**: el resumen dice que el pago no toca la caja. Pulsa **Confirmar y registrar**. El aviso dice «Pago registrado: S/ 1,200.00 a Mario Castro Vega (periodo diciembre 2026).», y el pago aparece como **Cancelado**, con origen **Externo**.

**4. Abrir la caja y pagar desde caja.** En el menú del panel, pulsa **Caja**. En **Abrir caja**, escribe `500.00` en **Monto inicial (S/)** y pulsa **Abrir caja**. Vuelve a **Pagos a entrenadores**, pulsa **Registrar pago** y elige a Mario Castro Vega, el periodo **enero de 2027** (el mes siguiente se admite, para un adelanto), **Monto (S/)** `300.00`, **Concepto** `Adelanto de enero` y **Origen del pago** **Desde caja**. El diálogo muestra «Caja del 07/12 abierta · efectivo disponible S/ 500.00», con la fecha de hoy. Pulsa **Revisar el pago**: en el resumen, **Fecha** dice «La de la caja (hoy)». Pulsa **Confirmar y registrar**: el aviso dice «Pago registrado: S/ 300.00 a Mario Castro Vega (periodo enero 2027).».

Ahora mira **Caja**: el **Efectivo esperado** baja a S/ 200.00, y la lista de movimientos muestra **Pago a entrenador: Mario Castro Vega (01/2027)** y, en rojo, S/ 300.00.

**5. Cerrar la caja y ver el egreso en el cierre.** En **Caja**, pulsa **Cerrar caja**, cuenta `200.00` en billetes (por ejemplo, 10 de **S/ 20**), escribe `0` en **Yape declarado** y en **Transferencia declarada**, escribe quién recibe el efectivo y confirma. Como no hay diferencia, no hace falta observación. Luego, en **Historial de caja** (`/panel/cajas`), abre la **Caja del 07/12/2026** y pulsa **Descargar PDF** en el **Cierre 1**. El detalle y el PDF muestran el egreso **Pago a entrenador: Mario Castro Vega (01/2027)**, y en el PDF la columna de comprobante dice «Sin comprobante».

**6. Anular un pago con motivo.** En **Pagos a entrenadores**, en la tarjeta de **Adelanto de enero**, pulsa **Anular**. En **Anular pago**, escribe el **Motivo de la anulación** (de 3 a 200 caracteres), por ejemplo `Monto equivocado de prueba`, y pulsa **Confirmar anulación**. El aviso dice «Pago anulado: S/ 300.00 a Mario Castro Vega (periodo enero 2027).». La tarjeta pasa a **Anulado**, con el monto tachado y la línea «Anulado por …» con el motivo. El diálogo avisa que, como salió de la caja, su egreso se queda en ella. En el historial de caja, el egreso sigue en el cierre. Si el dinero vuelve al cajón, el cierre mostrará un sobrante que se explica en la observación.

**7. Entrar como el entrenador: Mis pagos.** Entra en **http://localhost:5173/a/delfines/ingresar** como Mario Castro Vega (DNI `10000003`). La contraseña inicial es el mismo DNI; sigue el paso 3 de «Entrar como usuario de una academia» para cambiarla. En el menú, pulsa **Mis pagos** (en el celular, **Pagos** en la barra de abajo); el entrenador no tiene **Pagos a entrenadores**. Ves sus cinco pagos: «Sueldo de diciembre», «Sueldo de noviembre» y «Sueldo de octubre», como **Cancelado**; y «Adelanto de enero» y «Adelanto de noviembre», como **Anulado**, con el monto tachado. Cada uno muestra el concepto, el periodo, la fecha de pago y el monto. No dice de dónde salió el dinero (caja o externo), quién lo registró ni el motivo de la anulación.

**8. Avisos y errores que puedes provocar.** La web los muestra en el formulario o junto al campo:

- **Tu caja de hoy cerrada:** el formulario dice «Tu caja del 07/12 está cerrada. Para pagar desde caja, abre una caja nueva; o registra el pago como «Externo».». Al confirmar, el sistema responde como en el paso 2.
- **Monto mayor que el efectivo disponible**, con la caja abierta: el aviso dice «El monto es mayor que el efectivo disponible: el sistema lo rechazará.», pero no bloquea el envío. Al confirmar, aparece «No hay tanto efectivo en la caja: solo hay S/ 500.00. Baja el monto o registra el pago como «Externo».».
- **Otro pago del mismo periodo:** si eliges noviembre de 2026 para Mario, aparece «Mario Castro Vega ya tiene 1 pago del periodo noviembre 2026 (S/ 1,200.00). Puedes registrar otro si corresponde, por ejemplo una segunda quincena o un adelanto.». No impide registrarlo.
- **Motivo vacío o de menos de 3 caracteres** al anular: la web no envía la anulación y marca el campo.

**Otras comprobaciones**

- Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL) y con `npm run e2e`. La prueba de navegador es `e2e/pruebas/pagos-entrenadores.spec.ts`; siembra su propia academia por SQL (`e2e/utilidades/sembrar-pagos-entrenadores.ts`) y no usa los datos de la semilla.
- Las reglas de la base (que un pago desde caja tenga su egreso y uno externo no, que un pago anulado no vuelva a cambiar y que la clave de cada envío no se repita) las cubren las pruebas de integración, no la web.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código; si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la asistencia autorizada en otro horario

La historia 020 (HU-38) deja a la secretaria y al administrador dejar entrar a un alumno a una clase que está en curso y no es la suya, si esa clase tiene un lugar libre ese día. Si el alumno llega fuera de su horario, la tarjeta amarilla de la asistencia dice «Está fuera del horario de su clase.» y aparece el botón **Autorizar**. La asistencia queda como **Autorizada fuera de horario**, con quién la autorizó. Descuenta una clase del plan del mes y cuenta como su asistencia de esa hora. Desde la 045a, no le impide marcar otra clase suya de ese día, a otra hora: cada una descuenta una clase. Solo la secretaria y el administrador ven el botón. Para traer los cambios, en PowerShell, dentro de la carpeta del proyecto:

```powershell
git pull
npm run dev
```

- La 020 no tiene migraciones, dependencias ni variables nuevas: no hace falta `npm ci` ni `npm run db:preparar`. Si `npm run dev` estaba encendido, deténlo con Ctrl+C antes del `git pull` y vuelve a encenderlo después.
- **La hora importa.** El botón solo sale si hay una clase en curso ahora, en hora de Lima. Con la semilla de `delfines`, las clases de lunes a viernes empiezan a las 18:00, y los lunes también hay una a las 19:00. Fuera de esas horas, o los sábados y domingos, la lista dice «No hay clases en curso en este momento.», y no hay nada que autorizar.

**Los datos de prueba.** Son inventados y vienen de la semilla de `delfines`. Para tener una alumna con su mensualidad del mes en curso, cobra en efectivo la inscripción de **AQ-SM0001** a **Valeria Andrea Mendoza Salas** (DNI `20000001`), como en "Probar el carnet y el QR" (paso 1), con tu caja abierta. Su plan es de 3 veces por semana: los lunes y los viernes con Mario Castro Vega, y los miércoles con Paula Fuentes Ibarra, todas de Básico y a las 18:00. Por eso no tiene clase los martes ni los jueves. Si ya marcaste a Valeria hoy, no aparece el botón: usa a Mateo Quispe Rojas (DNI `20000003`), que tiene el mismo plan, después de aprobar su Yape de ejemplo (ver "Probar el pago con Yape o transferencia"), o inscribe a un alumno nuevo.

**1. Escanear o buscar a la alumna.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**, como en "Entrar como usuario de una academia", y en el menú del panel pulsa **Asistencia**. Escanea el QR de Valeria con la lectora, o pulsa **Buscar alumno**, escribe `20000001`, pulsa **Buscar** y después **Registrar asistencia**. Si es martes o jueves entre las 18:00 y las 18:59 (hora de Lima), Valeria no tiene clase hoy: la tarjeta amarilla dice «Atención», «Está fuera del horario de su clase.» y «Hoy no tiene clase.», y debajo aparece el botón **Autorizar**. Un lunes, miércoles o viernes a esa hora, la clase es la suya: se marca como siempre y no hay botón.

**2. Abrir la autorización.** Pulsa **Autorizar**. El diálogo **Autorizar asistencia fuera de horario** muestra «Valeria Andrea Mendoza Salas · Nivel Básico» y, mientras carga, «Cargando las clases en curso…». Después aparece la leyenda **Clases en curso**, con una opción por clase, por ejemplo «18:00 a 19:00 · Nivel Básico · Paula Fuentes Ibarra», con sus cupos libres: «N cupos libres», o «1 cupo libre». Una clase sin lugares sale desactivada, con la insignia **Sin cupo**.

**3. Elegir la clase y escribir el motivo.** Elige la clase, escribe el **Motivo** (de 3 a 200 caracteres, por ejemplo «Pidió venir hoy a la clase de martes (de prueba)») y pulsa **Autorizar y registrar**. Mientras se envía, el botón dice **Registrando…**. El motivo queda en la auditoría y no se ve en la ficha. Un doble clic no registra dos veces.

**4. Ver el resultado.** El diálogo se cierra y la tarjeta verde **Asistencia registrada** muestra «Clase de Martes de 18:00 a 19:00», la insignia **Autorizada fuera de horario** y «Autorizada por Lucia Benites Rojas.», con el nombre de quien autorizó. Si la clase es de otro nivel, aparece también «Clase de otro nivel.». Debajo están «Llegó a las HH:MM» y «Le quedan X de Y», que ya descuenta esa clase.

**5. Verla en la ficha.** Como secretaria, en **Alumnos y carnets**, busca `20000001` y pulsa su tarjeta. En la sección **Asistencia**, del mes en curso, la fila de hoy dice «Clase de 18:00 a 19:00», lleva la etiqueta **Autorizada fuera de horario** antes del estado, y dice **Puntual** o **Tarde**, según la hora de llegada. La ficha no dice quién la autorizó ni el motivo.

**6. Verla en el panel de la alumna.** Entra como Valeria (DNI `20000001`), como en "Probar el panel del alumno" (la primera vez te pide cambiar la contraseña). En **Mi asistencia**, con el mes en curso, el día de hoy lleva la misma etiqueta. La alumna no ve quién la autorizó ni el motivo, y no hay nada que autorizar desde su panel.

**7. Una segunda vez no entra.** Vuelve a escanear o a buscar a Valeria. La tarjeta amarilla dice «Atención», «Ya registró su asistencia.» y «Marcó a las HH:MM (Puntual, con el QR).», o «de forma manual», según cómo la autorizaste, y aparece el botón **Autorizar otra clase**. Autorizarla a la misma hora no registra otra asistencia: esa opción solo sirve para otra clase.

**Avisos y errores que puedes provocar.** La web los muestra en el diálogo:

- **Otro nivel:** un lunes entre las 19:00 y las 19:59, la clase de **Intermedio** de Mario Castro Vega sale con la insignia **Otro nivel**. Al elegirla aparece el aviso «Esta clase es de nivel Intermedio y el alumno es de nivel Básico. Se recomienda que asista a una clase de su mismo nivel.». No bloquea: la autorización se registra igual, y la tarjeta verde dice «Clase de otro nivel.».
- **Clase normal pendiente:** si el alumno tiene hoy una clase que todavía no empezó, el diálogo avisa «Hoy también tiene su clase de 18:00 a 19:00: puede ir a las dos, y cada una descuenta una clase.». Desde la 045a, autorizar no le quita esa clase. El aviso sale también si le queda una sola clase en el plan (deuda, ver `specs/backlog.md`).
- **Sin cupo:** una clase sin lugares ese día sale desactivada, con **Sin cupo**. Si se llena mientras escribes, aparece «La piscina ya no tiene cupo a esta hora.» y la lista se vuelve a pedir.
- **Sin clases en curso:** «No hay clases en curso en este momento.», con solo el botón **Cerrar**.
- **Falta la clase o el motivo:** «Elige una clase.» o «Escribe el motivo (de 3 a 200 caracteres).». No se envía nada.
- **La clase ya no está en curso:** «Esa clase ya no está en curso. Elige otra.», y la lista se vuelve a pedir.
- **El alumno está en su horario:** «El alumno está en el horario de su clase: márcalo con el escaneo normal.»
- **Día de cierre:** «La piscina está cerrada en ese horario.» (ver "Probar los días de cierre").
- **Otro error, como un corte de red:** «No se pudo autorizar. Inténtalo de nuevo.». Al reintentar, la web manda la misma clave, así que no registra dos veces.

**Otras comprobaciones**

- Las pruebas automáticas de esta historia corren con `npm test` (necesita PostgreSQL), con las de integración en `backend/test/integracion/fuera-de-horario/`, y con `npm run test:unit`, que incluye el dominio y las pruebas de componentes.
- La prueba de navegador es `e2e/pruebas/asistencia-otro-horario.spec.ts` y corre con `npm run e2e`. Siembra su propia academia por SQL, con una asistencia autorizada del mes anterior, y comprueba la etiqueta en la ficha de la secretaria y en «Mi asistencia» de la alumna. No usa los datos de la semilla y no depende de la hora, así que el flujo en vivo lo cubren las pruebas de integración y las de componentes.

Esta sección no está probada en la PC de Windows de Bryan (con Docker). Los textos son los que muestra el código; si un paso o un texto no coincide con lo que ves, avísalo.

## Probar las clases extra

Desde la 045a, recepción puede dar a un alumno clases extra de su mes: clases en otros días u horas, de su nivel, con entrenador y con lugar, que completan las de su plan. Cada asistencia descuenta una clase, y nunca hay más clases extra que las que le faltan programar. Lo que no use se pierde al terminar el mes. Puede tener dos clases el mismo día, si son a horas distintas.

Con `npm run dev` encendido y los datos de ejemplo de `delfines`, la alumna de ejemplo es **Lucía Ramos Ortiz** (DNI `20000006`), con sus meses pagados por delante. La semilla le agrega hasta dos clases extra del mes en curso, en días distintos. Si a fin de mes ya no quedan clases de su nivel con lugar, la semilla no crea ninguna: por eso, antes de probar, crea una clase de Básico en una hora libre.

1. **Crear una clase de prueba (si hace falta).** Entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**. En **Clases**, pulsa **Nueva clase**, elige **Nivel** Básico, marca un día y un **Bloque** libres, y en **Entrenador** elige a uno de Básico, por ejemplo «Castro Vega, Mario». La grilla muestra qué horas están libres. Pulsa el botón de crear; dice cuántas clases vas a crear.
2. **Ver lo que le falta.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. En **Alumnos y carnets**, busca `20000006` y abre su tarjeta. Baja hasta **Clases del mes**: ahí dice, por ejemplo, «Le quedan 12 · 5 en su horario · faltan programar 7». Si ya no falta programar ninguna, el resumen lo dice y el botón **Asignar clases extra** no sale.
3. **Asignar clases extra.** Pulsa **Asignar clases extra**. El diálogo muestra las clases de hoy a fin de mes, por semana y día, con sus lugares libres («3 lugares» o «Sin lugar»). Elige una o varias, sin pasar de lo que falta programar: el contador dice «2 de 7 clases elegidas». Pulsa **Asignar 2 clases** (o **Asignar 1 clase**). Aparece «Se asignaron 2 clases extra.» y cada una sale con **Cambiar** y **Quitar**. Si una de las elegidas ya no se puede, no se asigna ninguna, y el diálogo dice el motivo.
4. **Cambiar o quitar una.** **Cambiar** la mueve a otra clase; si la nueva no se puede, la anterior queda como estaba. **Quitar** pide confirmación con el botón **Quitar clase extra** y deja «Se quitó la clase extra.». Una clase que ya empezó, o a la que el alumno ya asistió, no se puede cambiar ni quitar.
5. **Marcar las clases.** La asistencia solo se marca durante la clase, en hora de Lima. Si una clase extra es de hoy y su hora está en curso, entra a **Asistencia**, busca `20000006` y pulsa **Registrar asistencia**. La tarjeta dice **Clase extra**. Si tiene otra clase enseguida, dice «También tiene clase de 19:00 a 20:00: vuelve a marcarla a esa hora». Si ya registró su asistencia a esa hora, aparece «Ya registró su asistencia.» y el botón **Autorizar otra clase**, que no registra dos veces la misma hora. Si no hay ninguna clase en curso hoy, este paso no se puede ver en vivo: lo cubren las pruebas automáticas.
6. **Verla en la ficha y en los reportes.** En la ficha de Lucía, la sección **Asistencia** del mes marca cada clase extra con la etiqueta **Clase extra**. En **Reportes**, **Asistencia por alumno** (R5) también la marca, en pantalla, en el Excel y en el PDF. R13 no las lista: están dentro de su plan.
7. **El panel del alumno.** Muestra las clases extra con la etiqueta **Clase extra**, también dos o más en un mismo día. Con la semilla tal como viene, Lucía no tiene cuenta de alumno, así que ese panel no se puede ver con ella; lo cubren las pruebas automáticas.
8. **Completar el plan.** Cuando una asistencia usa la última clase del plan, las clases extra que todavía no empiezan se quitan solas. Queda registrado en la auditoría (`CLASES_EXTRA_QUITADAS`), que se ve en **Auditoría** (ver «Probar la auditoría»).

**Deudas que verás** (en `specs/backlog.md`):

- Mover una clase extra cuyas fechas ya superan lo que le queda se rechaza; quitarla sí se puede.
- El aviso «puede ir a las dos» sale también si le queda una sola clase.
- El entrenador ve las clases extra con la etiqueta «Recuperación».

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el pase de clases y los avisos

Desde la 045b, recepción pasa a un alumno las clases que no usó el mes anterior, para usarlas hasta el último día del mes en curso. La lista **Clases por completar** muestra a quién le faltan clases por programar este mes y a quién le sobran clases del mes anterior sin pasar, y el alumno ve su aviso en el panel. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, la alumna de ejemplo es **Ximena Torres Campos** (DNI `20000011`). Es inventada y **no tiene cuenta de acceso**. Su plan es de 12 clases con horario solo de lunes y miércoles, así que siempre le faltan clases por programar este mes; del mes anterior tiene 3 clases sin usar. Las fechas dependen del día en que sembraste la base.

1. **Ver las listas.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. En el menú del panel, pulsa **Clases por completar**. Hay dos pestañas, **Este mes** y **Del mes pasado**, y cada una dice cuántos alumnos tiene entre paréntesis. En **Este mes** aparece Ximena con **Faltan programar** y un número, y debajo «Le quedan 12 · N en su horario · 0 clases extra» (N cambia según el día). En **Del mes pasado** aparece con **3 clases sin usar**. Con el administrador (`10000001`) se ve igual.
2. **Pasar las clases.** Pulsa la fila de Ximena en **Del mes pasado**. Se abre su ficha en la sección **Clases recuperables**. Pulsa **Pasar clases de noviembre** (si estás en diciembre de 2026, es el mes anterior). En el diálogo del mismo nombre, **Cantidad de clases** ya dice 3 y **Fecha límite** ya dice el último día del mes en curso. Deja la cantidad en **2**, para que el paso 3 deje una clase libre; escribe un **Motivo** de 3 a 200 caracteres (la familia lo verá) y pulsa **Pasar clases**. Verás «Se habilitaron 2 clases recuperables, hasta el 31/12/2026. El alumno y su apoderado ya las ven en su panel.», y Ximena sale de **Del mes pasado**, porque ya tiene un pase.
3. **Agendar y marcar.** En la misma sección, pulsa **Agendar** en el pase, elige una fecha entre hoy y el 31/12/2026 y una clase de Básico con cupo ese día, y pulsa **Confirmar recuperación**. Para marcarla el mismo día, agenda hoy una clase que todavía no haya empezado; luego entra a **Asistencia**, busca `20000011` en **Buscar por DNI o nombre** y pulsa **Registrar asistencia** dentro de la hora de esa clase. El resultado dice **Le queda 1 de 2 recuperables**. Si no hay ninguna clase de Básico con cupo ese día, elige otra fecha.
4. **Ver el aviso del alumno.** Con la semilla tal como viene, Ximena no puede entrar, así que su aviso no se ve a mano. Un alumno con clases por programar ve, arriba de su panel, «Te faltan programar 3 clases de marzo. Pídelas en recepción antes del 31 de marzo.» (si le falta una sola, «Te falta programar 1 clase de…», en singular). Con 0 clases por programar, no sale nada. La prueba E2E `e2e/pruebas/pase-de-clases.spec.ts` crea su propia alumna con cuenta y comprueba este aviso.
5. **Lo que no ve nadie más.** **Clases por completar** no aparece en el menú del entrenador ni en el del alumno. El aviso solo lo ve el alumno o su apoderado en su panel; recepción ve la misma cuenta en la lista **Este mes**.

**Deudas que verás** (en `specs/backlog.md`):

- El último día del mes, después de la última clase, el aviso del alumno sigue diciendo «Pídelas en recepción antes del 31», aunque ya no quede ninguna clase por delante.

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la asistencia de los entrenadores

Desde la 035a, recepción marca la llegada de los entrenadores con su QR, la registra a mano cuando hace falta, anota quién cubre una clase y anula lo que se leyó mal. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, el lunes de ejemplo (el último lunes antes del día en que se sembraron los datos que no tenga cierre) tiene esto: Mario llegó puntual a su clase de 18:00, Paula llegó tarde a la suya, Paula cubrió la clase de 19:00 de Mario y Mario quedó con su falta, anotada como reemplazada. Los entrenadores de ejemplo son Mario Castro Vega (`10000003`) y Paula Fuentes Ibarra (`10000005`), con la contraseña inicial igual a su DNI.

1. **Ver el día de ejemplo.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. Abre **Asistencia**, pestaña **Entrenadores**, y en **Día** elige el lunes de ejemplo. **Día** solo llega hasta el mes anterior: si sembraste los datos hace más tiempo y ese lunes no es del mes actual ni del anterior, ya no se puede ver. Cada clase muestra su estado, por ejemplo **Registrada**, **Con reemplazo** o **Falta**.
2. **Mostrar el QR de un entrenador.** Entra como Mario (`10000003`) y cambia la contraseña la primera vez. En su inicio, arriba, está **«Mi QR»**, con su código y su nombre. Pulsa **Imprimir** para tenerlo en papel. Si dice «Todavía no tienes un QR. Pídelo en recepción.», la secretaria lo genera con **Cambiar su QR**, en la sección **QR de los entrenadores** de la pestaña **Entrenadores**.
3. **Marcar con el QR.** Vuelve a entrar como la secretaria y abre **Asistencia**, luego **Escanear**. Pasa el QR impreso de Mario por la lectora USB o por la cámara (**Usar la cámara**). Si la lectora no escribe, haz clic en **Lectora de QR**. Sale en verde su nombre grande, «Entrenador», la clase, la hora y «Puntual» o «Tarde». Solo marca en la hora de la clase, desde 30 minutos antes de que empiece hasta que termine. Fuera de esa hora, la pantalla dice «No tiene una clase a esta hora.» o, si tiene otra clase más tarde, «Su clase es a las … Puede marcar desde las …».
4. **Registrar a mano.** En la pestaña **Entrenadores**, busca una clase del día sin asistencia y pulsa **Registrar llegada** (si es su titular) o **Registrar reemplazo** (si la cubre otro). Elige la clase y, si hace falta, quién cubre. Escribe el motivo, de 3 a 200 caracteres, y la hora de llegada. Si la dejas en blanco, es la hora de ahora. Si la clase ya terminó, la hora es obligatoria y no puede ser posterior a ahora.
5. **Anular.** Si una asistencia se leyó mal (por ejemplo, otra persona pasó el QR), pulsa **Anular** en esa clase, escribe el motivo y pulsa **Anular asistencia**. No se borra: queda en la auditoría. Si la clase ya terminó, vuelve a contar como falta.
6. **Cambiar el QR.** En **QR de los entrenadores**, pulsa **Cambiar su QR** junto a un entrenador, escribe el motivo (por ejemplo, «Compartió una foto de su QR») y pulsa **Cambiar QR**. El QR anterior deja de servir enseguida: si lo lees, sale «El QR no corresponde a ningún entrenador de esta academia.».
7. **Varias clases seguidas.** Mario da la clase de 18:00 y la de 19:00 los lunes, una detrás de otra. Una sola marca vale para las dos, y la respuesta dice «Vale hasta las 20:00». Para verlo en vivo hace falta un lunes entre las 17:30 y las 18:59 (hora de Lima), mientras dura su clase de 18:00. Si no es lunes o no es esa hora, usa el paso 4 con la hora de llegada.
8. **El reporte y «Mi asistencia».** Llegan con la 035b: sigue «Probar el reporte de asistencia de entrenadores y «Mi asistencia»».

**Deudas que verás** (en `specs/backlog.md`, con el resto de la 035a):

- Anular la asistencia de un entrenador que ya está inactivo deja la clase «Sin marcar», sin falta.
- Una marca hecha antes de que empiece una clase que después se desactiva se queda como «Registrada».

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el reporte de asistencia de entrenadores y «Mi asistencia»

Desde la 035b, el reporte **Asistencia de entrenadores** cuenta lo que recepción registró, y cada entrenador ve la suya en **«Mi asistencia»**. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, el lunes de ejemplo de la 035a (el último lunes antes del día en que se sembraron los datos que no tenga cierre) tiene esto: Mario Castro Vega (`10000003`) llegó puntual a su clase de 18:00; Paula Fuentes Ibarra (`10000005`) llegó tarde a la suya, también de 18:00; Paula cubrió la clase de 19:00 de Mario, y Mario quedó con su falta, anotada como reemplazada.

1. **Ver el reporte.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**. Abre **Reportes**, elige **Asistencia de entrenadores** en el grupo **Asistencia y operación** y pulsa **Ver reporte**. Si no pones fechas, el periodo es del día 1 del mes de hoy a hoy: si el lunes de ejemplo es del mes pasado, pon en **Desde** el día 1 de ese mes.
2. **Leer «Por entrenador».** Si no hay más clases sin marcar en esas fechas, Mario sale con 1 dictada, 1 falta y 1 falta reemplazada, y Paula, con 1 dictada, 1 tardanza y 1 reemplazo. Si ves faltas de otros días, son de la tarea de faltas: una clase de ayer o de hoy que terminó sin marca, y que tenía alumnos, sale con falta.
3. **Leer «Registros».** El lunes de ejemplo tiene cuatro filas: la de Mario a las 18:00, **Dictada**, con llegada 17:50, **Puntual** y método **Código QR**; la de Paula a las 18:00, **Dictada**, con llegada 18:17 y **Tarde**; la de Paula a las 19:00, **Reemplazo**, con llegada 19:05 y método **Manual**; y la de Mario a las 19:00, **Falta**, con **Reemplazado por** Paula.
4. **Descargar.** Pulsa **Descargar Excel**. El archivo tiene las hojas **Por entrenador**, con una fila **Total**, y **Registros**. El encabezado dice «Control de puntualidad. No calcula pagos.». El nombre del archivo lleva la academia, el reporte y las fechas, pero no el nombre de nadie.
5. **«Mi asistencia» de Mario.** Entra como Mario (`10000003`) y cambia la contraseña la primera vez. En su inicio, pulsa **Ver mi asistencia**, debajo de **Mi QR**. Ve su clase de 18:00 con «Llegaste a las 17:50» y **Puntual**, y la de 19:00 como **Falta**, con «Otra persona te reemplazó.».
6. **«Mi asistencia» de Paula.** Entra como Paula (`10000005`). Ve su clase de 18:00 con «Llegaste a las 18:17» y **Tarde**, y la de 19:00 como **Reemplazo**, con «Llegaste a las 19:05» y sin tardanza.
7. **Lo mismo que el día.** Entra como la secretaria, abre **Asistencia**, la pestaña **Entrenadores** y elige el lunes de ejemplo en **Día**. Las dos clases de las 18:00 salen **Registrada** y la de las 19:00 sale **Con reemplazo**: el día, el reporte y «Mi asistencia» cuentan lo mismo.

**Deudas que verás** (en `specs/backlog.md`, en la nota de la 035b):

- Si dos entrenadores se cambian la clase a la misma hora, salen con falta. Regístralos cada uno en su propia clase (R1-2).
- Dos entrenadores con el mismo nombre y apellidos salen iguales en la tabla. Usa el filtro **Entrenador** (R1-3).
- «Reemplazos» puede ser mayor que «Faltas reemplazadas». No es un error: la guía de uso lo explica (R1-4).

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar la auditoría

Desde la 036a, el administrador ve en **Auditoría** quién hizo cada operación importante: cobros, cajas, cambios de horario, cuentas y más. La prueba de esta sección es cambiar el horario de un alumno como la secretaria, y encontrarlo como administrador. Con `npm run dev` encendido y los datos de ejemplo de `delfines`, la lista empieza vacía: la auditoría solo guarda lo que se hace con el sistema, no lo que trae la semilla.

1. **Cambiar un horario.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar** y sigue «Probar el cambio de horario», pasos 1 a 4, con Valeria Andrea Mendoza Salas (DNI `20000001`). En el motivo escribe «Cambio de prueba para la auditoría».
2. **Entrar como administrador.** Cierra la sesión y entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**. Si te pide cambiar la contraseña la primera vez, hazlo (ver «Entrar como usuario de una academia»). Abre **Auditoría**, en el menú, después de **Usuarios**.
3. **Buscar la operación.** En **Alumno**, busca a Valeria con el buscador de alumnos y pulsa **Ver operaciones**. Si no pones fechas, la lista va del día 1 del mes a hoy. Debe aparecer **Cambió el horario de un alumno**, con la fecha y la hora del cambio, **Quién** (la secretaria, con su rol «Secretaria»), el tipo **Horarios y clases del alumno** y, en **Sobre qué**, la mensualidad que cambió («Mensualidad de …»).
4. **Ver el detalle.** Toca la fila. En **Antes** y **Después** están los días y horas de antes y de después, en palabras (por ejemplo, «Lunes 18:00»). Debajo sale el **Motivo** que escribió la secretaria, y en **Alumno** hay un enlace a **Ver la ficha**: al volver, los filtros siguen puestos.
5. **Filtrar por tipo.** Pulsa **Limpiar**, elige en **Tipo** «Horarios y clases del alumno» y pulsa **Ver operaciones**. La misma operación aparece entre las de ese tipo.
6. **Comprobar que no se cambia.** En la pantalla no hay ningún botón para editar, anular o borrar una operación. Si entras como la secretaria, el menú no tiene **Auditoría**.

**Lo que no sale a propósito:** contraseñas, DNI (en la lista y el detalle; solo «Ver datos anteriores», de la 036b, lo muestra), QR, códigos de solicitudes y datos de salud (en «Alergias», por ejemplo, solo dice que cambió). Está explicado en «Auditoría» de la guía de uso.

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Probar el Excel y los datos anteriores de la auditoría

Desde la 036b, el administrador baja la auditoría a Excel y ve los datos anteriores de una edición de alumno. Esta prueba hace una edición como la secretaria, la encuentra como administrador y baja el Excel. Con `npm run dev` encendido:

1. **Editar a Valeria.** Entra como la secretaria (`10000002`) en **http://localhost:5173/a/delfines/ingresar**, abre **Alumnos y carnets**, busca `20000001` y abre a Valeria. Pulsa **Editar datos**, cambia **Celular** a `987000222`, escribe `Polvo` en **Alergias (opcional)** y pulsa **Guardar cambios**. Si todavía no es alumna, cobra antes en efectivo a `AQ-SM0001` (ver «Después de traer la historia 042»).
2. **Verla como administrador.** Cierra la sesión y entra como el administrador (`10000001`) en **http://localhost:5173/a/delfines/ingresar**. Abre **Auditoría**. En **Alumno**, busca a Valeria; en **Tipo**, elige «Datos del alumno», y pulsa **Ver operaciones**. Debe aparecer **Editó los datos de un alumno**, con la fecha y la hora, y quién la hizo (la secretaria).
3. **Ver los datos anteriores.** Toca la fila. En el detalle, **Campos que cambiaron** nombra lo que cambió, por ejemplo «Alergias» y «Celular», sin valores. Pulsa **Ver datos anteriores**: aparece la tabla con **Antes** y **Después** de **Celular** (lo que tenía y `987000222`; si ya era ese número, no sale), y debajo, «Alergias: cambió. El valor no se muestra». Sobre el botón está el aviso **Queda registrado que los viste.**
4. **Ver que quedó anotado.** Pulsa **Ver datos anteriores** otra vez: no se anota una segunda vez el mismo día. Después, con **Alumno** a Valeria, elige en **Tipo** «Consultas y descargas» y pulsa **Ver operaciones**: aparece **Vio los datos anteriores de un alumno**, con quién lo vio (el administrador) y la fecha de la edición.
5. **Bajar el Excel.** Pulsa **Limpiar** para quitar los filtros (el periodo va del día 1 del mes a hoy) y pulsa **Descargar Excel**, arriba de la lista. Se baja un archivo como `delfines-auditoria-2027-03-01-al-2027-03-08.xlsx`. Ábrelo: tiene una hoja, **Auditoría**, con diez columnas. La fila de la edición dice «Campos que cambiaron: …» en **Después**, con los nombres y sin valores. Arriba están el periodo, los filtros, quién lo bajó y el aviso «Contiene datos del personal y de los alumnos. No lo compartas.».
6. **Quién la bajó.** En **Auditoría**, con **Tipo** «Consultas y descargas», pulsa **Ver operaciones**: aparece **Descargó la auditoría**, con las fechas, los filtros y cuántas operaciones trae. Esa descarga no sale en el archivo que la generó, pero sí en esta lista.
7. **El tope.** Con los datos de ejemplo no se llega a 5 000 operaciones, así que el aviso «Son más de 5 000 operaciones. Elige menos días o un tipo.» no se ve a mano. Lo cubren las pruebas automáticas (`npm test`).

**Lo que no sale a propósito:** ni el Excel ni la lista llevan datos de salud (en «Alergias», solo dice que cambió). El Excel tampoco lleva la dirección de internet de quien lo hizo ni los valores de las ediciones.

Esta sección no está probada en la PC del responsable (Windows con Docker): los textos son los que muestra el código y la especificación. Si un paso o un texto no coincide con lo que ves, avísalo.

## Día a día

Cada vez que vuelvas a trabajar, abre PowerShell y ejecuta, en este orden:

```powershell
cd C:\proyectos\piscina
git pull
npm ci
npm run env:completar
docker compose up -d
npm run db:migrar
npm run dev
```

- `git pull` trae los cambios que se hicieron en el repositorio.
- `npm ci` instala exactamente las dependencias de `package-lock.json`. Hazlo cuando `git pull` haya traído cambios; si
  no hubo cambios, también es seguro, solo tarda más.
- `npm run env:completar` agrega a tu `.env` las variables nuevas de `.env.example`, si las hay. Si no falta ninguna, no
  cambia nada.
- `docker compose up -d` enciende PostgreSQL. Si ya estaba encendido, no pasa nada.
- `npm run db:migrar` aplica las migraciones nuevas a la base de desarrollo. Si no hay ninguna pendiente, lo dice y no
  cambia nada.
- `npm run dev` enciende la API y la web.

Al terminar, pulsa Ctrl+C en la ventana de `npm run dev`. Puedes dejar PostgreSQL encendido o apagarlo con
`docker compose stop`; para encenderlo otra vez, usa `docker compose up -d`.

Para configurar el sistema, cambia `.env`. No edites los archivos del proyecto.

## Pruebas

| Comando            | Qué prueba                                             | Qué necesita                                        |
| ------------------ | ------------------------------------------------------ | --------------------------------------------------- |
| `npm run test:unit`| Las pruebas que no usan la base de datos.              | Nada más.                                           |
| `npm test`         | Todas las pruebas, incluidas las de la base de datos.  | Docker encendido y `npm run db:preparar` hecho.     |
| `npm run e2e`      | El sistema dentro de un navegador real (Chromium).     | Instalar el navegador una vez (ver abajo).          |

Para `npm run e2e`, instala el navegador una sola vez:

```powershell
npx playwright install chromium
```

Después ejecuta:

```powershell
npm run e2e
```

Las pruebas E2E levantan la API y la web en otros puertos (3100 y 5180), así que puedes dejar `npm run dev` abierto.

## Comandos útiles

| Comando                                | Qué hace                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run dev`                          | Enciende la API (puerto 3000) y la web (puerto 5173).                                                    |
| `npm run db:preparar`                  | Crea el rol y las bases que falten, aplica las migraciones y la semilla. Seguro de repetir.              |
| `npm run db:crear`                     | Crea solo el rol `aquagestion_app` y las bases que falten. Lo usa `db:preparar`.                         |
| `npm run db:migrar`                    | Aplica a la base de desarrollo las migraciones pendientes.                                               |
| `npm run db:migrar:pruebas`            | Aplica las migraciones pendientes a la base de pruebas.                                                  |
| `npm run db:semilla`                   | Crea las academias de ejemplo, el superadmin de desarrollo, los usuarios de ejemplo y el teléfono de ejemplo de `delfines`, sus planes y clases de ejemplo y sus clientes con solicitud (con un ajuste de monto de ejemplo), si no existen. Repetirla no duplica nada ni cambia las contraseñas, el teléfono ni lo que hayas editado.   |
| `npm run db:migracion`                 | Crea una migración nueva a partir de un cambio del esquema. Pide un nombre.                              |
| `npm run env:completar`                | Agrega a `.env` las variables de `.env.example` que falten. No cambia las que ya tienes.                 |
| `npm run plataforma:superadmin`        | Crea el superadmin de la plataforma o le restablece la clave (usa `SUPERADMIN_*`; ver arriba).           |
| `npm run lint`                         | Revisa el código con ESLint.                                                                             |
| `npm run typecheck`                    | Revisa los tipos de TypeScript.                                                                          |
| `npm run format:check`                 | Revisa el formato con Prettier. `npm run format` lo corrige.                                             |
| `npm run build`                        | Compila contratos, API y web.                                                                            |
| `npm run capturas`                     | Capturas del panel con `-w @aquagestion/e2e -- antes` o `-- despues`. Quedan en `e2e/capturas/salida/`, sin versionar. |
| `npm run verificar:sin-secretos`       | Comprueba que el repositorio no versiona `.env` ni claves.                                               |
| `npm run verificar:pruebas-protegidas` | Comprueba que las pruebas protegidas solo cambiaron en sus propios commits.                              |

## Si Git rechaza un commit

Antes de guardar un commit, el proyecto revisa los archivos. Si lo rechaza, el mensaje dice qué archivo y qué regla
falló:

- **Formato:** Prettier lo corrige solo y el commit sigue. Vuelve a confirmar.
- **Lint:** corrige el error que indica el mensaje y vuelve a confirmar.
- **Pruebas protegidas:** no edites esos archivos ni quites la marca `spec: ...` de sus primeras líneas. Pide ayuda antes
  de seguir.

No uses `--no-verify` para saltarte la revisión.

## Problemas frecuentes

Puertos que usa el sistema: 5432 (PostgreSQL), 3000 (API), 5173 (web) y, solo para las pruebas E2E, 3100 y 5180.

### Docker Desktop está apagado

Síntomas: `docker compose up -d` dice `error during connect`; la web muestra **Sin conexión con la base de datos**; o
`npm run db:preparar` dice `No se pudo conectar a PostgreSQL`.

Solución: abre Docker Desktop, espera a que diga *Engine running* y ejecuta `docker compose up -d`. Luego comprueba con
`docker compose ps` que aparece `(healthy)` y recarga la web.

### El puerto 5432 está ocupado

Síntoma: `docker compose up -d` dice que el puerto 5432 ya está en uso. Suele pasar si hay un PostgreSQL instalado en
Windows. Para ver quién lo usa, ejecuta `Get-NetTCPConnection -LocalPort 5432`: si devuelve algo, el puerto está ocupado.

Solución: usa otro puerto, por ejemplo el 5433:

1. Abre `.env` con `notepad .env`.
2. Cambia `POSTGRES_PUERTO=5432` por `POSTGRES_PUERTO=5433`.
3. En `DATABASE_URL`, en `DATABASE_URL_PRUEBAS` y en `DATABASE_URL_APP`, cambia `:5432/` por `:5433/`.
4. Guarda el archivo, ejecuta `docker compose up -d` y luego `npm run db:preparar`.

Si cambias el puerto de Docker, cámbialo también en `DATABASE_URL_APP`. Si no lo haces, `npm run db:crear` (y
`npm run db:preparar`, que lo usa) termina con error antes de tocar nada y dice que `DATABASE_URL_APP` debe apuntar al
mismo servidor, puerto y base que `DATABASE_URL`.

### El puerto 5173 o el 3000 está ocupado

Síntoma: `npm run dev` dice que un puerto ya está en uso. Suele ser otra ventana de `npm run dev` que quedó abierta:
ciérrala con Ctrl+C. Si no es eso, cambia `PUERTO_WEB` (y `PUERTO_API`) en `.env` y usa el nuevo puerto en el navegador.

### La web dice "No se pudo contactar al servidor"

La API no está encendida o se cayó. Revisa la ventana de `npm run dev`: el error aparece ahí. Ciérrala con Ctrl+C y
vuelve a ejecutar `npm run dev`.

### El carnet impreso no mide 54 × 86 mm

Lo más común es que el visor de PDF haya ajustado la hoja a la página. Imprime otra vez con **Tamaño real** o **100 %**, sin **Ajustar a la página** ni **Ajustar**, en papel A4 vertical. La tarjeta debe medir 54 × 86 mm, y su línea punteada, 58 × 90 mm.

### Node.js equivocado

Síntomas: `npm ci` se detiene con un error que menciona `EBADENGINE`, `Unsupported engine` o `>=22.12.0 <23`.

Solución:

1. Comprueba `node -v`. Si no muestra v22.22.3 o más, instala Node.js 22 (ver "Requisitos").
2. Cierra PowerShell y ábrela otra vez. Comprueba de nuevo `node -v`.
3. Borra las dependencias a medias (si existe la carpeta `node_modules`) y vuelve a instalarlas:

```powershell
Remove-Item -Recurse -Force node_modules
npm ci
```

### PowerShell no deja ejecutar npm

Síntoma: un error que menciona `npm.ps1` y dice que la ejecución de scripts está deshabilitada en este sistema.

Solución (una sola vez; no necesitas ser administrador):

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force
```

Luego cierra PowerShell, ábrela otra vez y repite el comando que falló.

### `env:completar` dice que tu `.env` no está en UTF-8

Síntoma: `npm run env:completar` responde que tu `.env` no está guardado como UTF-8 y que parece UTF-16. No cambia nada.
Pasa cuando PowerShell 5.1 guarda el archivo con `>` o con `Out-File` sin `-Encoding`.

Solución, una de estas dos:

- En VS Code, abre `.env`, haz clic en la codificación que aparece abajo a la derecha, elige **Guardar con
  codificación** y luego **UTF-8**.
- En PowerShell, dentro de la carpeta del proyecto:

```powershell
Set-Content -Path .env -Encoding UTF8 -Value (Get-Content -Path .env)
```

Después vuelve a ejecutar `npm run env:completar`. Con o sin BOM, el archivo se lee igual.

### `env:completar` avisa de "una línea que parece definir" una variable

Síntoma: el comando termina con 0 y dice que la variable `NOMBRE` tiene en tu `.env` una línea que parece definirla pero
nadie la lee.

Esa línea no la lee nadie (ni la API ni los scripts): por ejemplo, `NOMBRE:valor` sin un espacio después de los dos
puntos, o una línea que quedó dentro de un valor entre comillas que no se cerró. El comando ya agregó la variable al
final desde `.env.example`. Revisa la línea, deja una sola definición como `NOMBRE=valor` y borra la otra.

### `env:completar` dice que agregar cambiaría cómo se lee tu `.env`

Síntoma: el comando dice que no modificó el `.env` porque agregar las variables que faltan cambiaría cómo se lee alguna
variable. No escribió nada.

Causa: la última línea tiene una comilla (`"`, `'` o `` ` ``) sin cerrar. Ciérrala o quítala y vuelve a ejecutar
`npm run env:completar`.

### Una variable aparece dos veces en el `.env`

Vale la **última** definición, tanto para la API como para los scripts. Deja una sola.

### "Falta el paquete dotenv"

Síntoma: un comando que lee el `.env` dice `Falta el paquete dotenv, con el que se lee el .env`.

Solución: ejecuta `npm ci` y vuelve a intentarlo. Hazlo antes de los comandos `db:*` y de `env:completar`.

### El mensaje nombra una variable de `.env`

Ejemplos: `Falta la variable DATABASE_URL.`, `Falta la variable DATABASE_URL_APP.` o un aviso de que el nombre de la base
de pruebas debe terminar en `_pruebas`.

Solución: ejecuta `npm run env:completar`, que agrega las variables que falten desde `.env.example`. Si la variable ya
está y el mensaje sigue, abre `.env` con `notepad .env`, compara sus líneas con `.env.example` y corrige la que esté mal
escrita. Si no sabes qué valor poner, pide ayuda. No vuelvas a copiar `.env.example` encima: borrarías tus cambios.

### "Falta el rol aquagestion_app"

Síntoma: `npm run db:preparar` o `npm run db:migrar` dicen `Falta el rol aquagestion_app: ejecuta npm run db:crear (o
npm run db:preparar).`

Solución: asegúrate de que Docker Desktop está encendido y de que `docker compose ps` muestra `(healthy)`, y ejecuta
`npm run db:preparar`. Si `db:crear` dice que el usuario de `DATABASE_URL` no puede crear roles, revisa que `DATABASE_URL`
sea el usuario de Docker (`aquagestion`) y pide ayuda si sigue igual.

### "El rol aquagestion_app no es seguro"

Síntoma: `npm run db:crear` dice que el rol ya existe pero no es seguro y enumera lo que le sobra (por ejemplo,
`SUPERUSER` o `BYPASSRLS`). Si intentas entrar a la plataforma, la página muestra un error del servidor, y la ventana de
`npm run dev` dice que el rol de `DATABASE_URL_APP` no es seguro. Mientras siga así, la API no atiende datos: es lo
esperado.

Solución: en tu PC, lo más simple es empezar de cero con la sección "Borrar la base de desarrollo y empezar de cero". El
rol se vuelve a crear con los atributos correctos, pero se borran los datos de desarrollo. Si quieres conservarlos, pide
ayuda antes de cambiar el rol a mano: el mensaje de `db:crear` dice qué quitar.

Ten en cuenta que `db:crear` no cambia la contraseña de un rol que ya existe. Si cambiaste la de `DATABASE_URL_APP`
después de crear el rol, la API no podrá entrar a la base; la forma más simple de corregirlo en tu PC también es empezar
de cero.

### La base no está en UTF-8 (falla la prueba de nombres con acentos)

Síntoma: `npm test` falla en `planes-nombre-letras-acentuadas.test.ts`, porque «Plan Natación» y «PLAN NATACIÓN» se aceptan
como dos nombres distintos. Esa prueba exige que PostgreSQL ponga en minúsculas las letras acentuadas, y con los locales `C` o
`POSIX` no lo hace.

Para ver el locale de las bases, con Docker encendido y dentro de la carpeta del proyecto:

```powershell
docker compose exec postgres psql -U aquagestion -d aquagestion -c "SELECT datname, datctype FROM pg_database WHERE datname LIKE 'aquagestion%';"
```

Las dos bases, `aquagestion` y `aquagestion_pruebas`, deben salir con un valor UTF-8, como `en_US.utf8` o `C.UTF-8`. Si
`aquagestion_pruebas` no aparece, ejecuta `npm run db:preparar`. Si alguna sale con `C` o `POSIX`, la forma más simple de
corregirlo es empezar de cero, como se explica en "Borrar la base de desarrollo y empezar de cero" (se pierden los datos de
desarrollo). No cambies el locale de una base a mano. Si después de eso sigue igual, pide ayuda.

### Playwright no encuentra el navegador

Síntoma: `npm run e2e` dice que no existe el ejecutable de Chromium. Solución: ejecuta `npx playwright install chromium` y
repite `npm run e2e`.

### No puedo entrar a la academia

Según el mensaje que muestre la página de ingreso:

- **«DNI o contraseña incorrectos.»** Revisa el DNI (8 números) y la contraseña. Si nunca la cambiaste, es tu DNI. Si ni
  los usuarios de ejemplo entran, ejecuta `npm run db:semilla` (es seguro repetirlo): puede faltar la semilla de la 002. Si la persona todavía no pagó su inscripción, no tiene cuenta: la cuenta se crea al confirmar su pago (007a).
- **«Hiciste demasiados intentos. Espera un minuto.»** Hay límites de ingreso por conexión (027): 60 peticiones por minuto, y 10 intentos que no entran (con una contraseña equivocada, por ejemplo) por minuto. En tu PC, todas las pruebas comparten la conexión 127.0.0.1, así que cuentan juntas. Espera un minuto.
- **«La cuenta está bloqueada por varios intentos fallidos…»** Por defecto, cinco intentos fallidos seguidos bloquean la
  cuenta 15 minutos; el administrador de la academia puede cambiar esos valores en **Configuración**. Espera, o pide en
  recepción que restablezcan la contraseña: eso la desbloquea. Si el bloqueado es el único administrador, lo restablece el
  superadmin, en **Administradores** de la academia.
- **«Tu cuenta está desactivada. Consulta en recepción.»** Un administrador de la academia la reactiva.
- **«Academia no disponible por el momento.»** El superadmin suspendió la academia. Sus datos se conservan; se reactiva
  desde la lista de academias.
- **«No encontramos esa academia. Revisa el enlace.»** Revisa el nombre corto de la dirección, por ejemplo
  `/a/delfines/ingresar`.

### Claude Code muestra un error de un hook al abrir una sesión

Si usas Claude Code en tu PC y aparece un error de un hook de inicio (`SessionStart`) que menciona
`preparar-sesion.mjs`, no tienes que hacer nada. Ese hook solo prepara las sesiones de la nube: en tu PC no cambia nada y
no afecta a `npm run dev` ni a las pruebas.

### La migración `20261120190000_reserva_dentro_del_mes` falla con 23514

Síntoma: `npm run db:preparar` se detiene con el mensaje «Falló el paso: Migrando la base de desarrollo», y el error de
PostgreSQL incluye el código `23514` y el nombre `matriculas_reserva_dentro_del_mes`. Volver a ejecutar `npm run db:preparar`
no lo arregla: falla igual.

Causa: la historia 005a agrega la regla de que una reserva sin pago no puede vencer después del fin de su mes. Una base de
desarrollo sembrada con una versión anterior de esta rama tiene reservas de ejemplo que vencen a 365 días, y la migración no
puede aceptarlas. `npm run db:preparar` migra la base que ya existe, sin borrarla, así que repetirlo no basta.

Solución: borra la base de desarrollo y créala de cero. Los pasos son los de [Borrar la base de desarrollo y empezar de
cero](#borrar-la-base-de-desarrollo-y-empezar-de-cero), en PowerShell, dentro de la carpeta del proyecto:

```powershell
docker compose down -v
docker compose up -d
npm run db:preparar
```

**Se pierden los datos de desarrollo**: las academias, los usuarios y las solicitudes que hayas creado en tu PC. El código del
proyecto no cambia. La base de pruebas no tiene reservas de ejemplo, porque la semilla solo va a la de desarrollo; si el paso
«Migrando la base de pruebas» también falla, aplica la misma solución.

### La migración `20261124180100_pagos` falla con 23503

Síntoma: `npm run db:preparar` se detiene con el mensaje «Falló el paso: Migrando la base de desarrollo», y el error de PostgreSQL incluye el código `23503` y el nombre `movimientos_caja_academia_id_pago_id_fkey`. Volver a ejecutar `npm run db:preparar` no lo arregla: falla igual.

Causa: la 007a agrega a `movimientos_caja.pago_id` la llave hacia la tabla de pagos. Si la base tiene un ingreso de caja cuyo `pago_id` no existe, la llave no se puede agregar. La 006 no tenía ninguna pantalla ni ruta para crear ingresos, así que solo pasa si insertaste uno a mano para probar. La semilla no crea ingresos.

Solución: borra la base de desarrollo y créala de cero, con los pasos de [Borrar la base de desarrollo y empezar de cero](#borrar-la-base-de-desarrollo-y-empezar-de-cero), en PowerShell, dentro de la carpeta del proyecto:

```powershell
docker compose down -v
docker compose up -d
npm run db:preparar
```

**Se pierden los datos de desarrollo**: las academias, los usuarios, las solicitudes y las cajas que hayas creado en tu PC. El código del proyecto no cambia. Si también falla el paso «Migrando la base de pruebas», aplica la misma solución.

### La migración `20261223120000_horario_de_matricula` se detiene

Síntoma: `npm run db:preparar` se detiene en el paso «Migrando la base de desarrollo». Si hay algo en domingo, el mensaje es «Recrea la base de desarrollo: hay clases, planes o particulares en domingo». Si hay dos faltas del mismo alumno a la misma fecha y hora, el mensaje es «Recrea la base de desarrollo: hay dos faltas del mismo alumno en la misma fecha y hora».

Causa: desde la 038a los planes, las clases, las clases particulares y las recuperaciones de cierre no aceptan domingo, y cada falta es única por alumno, fecha y hora. La migración no convierte ni borra esos datos en silencio, para no perderlos sin avisar. Volver a ejecutar `npm run db:preparar` no lo arregla.

Solución: recrea la base de desarrollo con los pasos de [Borrar la base de desarrollo y empezar de cero](#borrar-la-base-de-desarrollo-y-empezar-de-cero) (`docker compose down -v`, `docker compose up -d` y `npm run db:preparar`), en PowerShell, dentro de la carpeta del proyecto. **Se pierden los datos de desarrollo**; el código del proyecto no cambia.

### La migración `20261224060000_precio_fijo` se detiene

Síntoma: `npm run db:preparar` se detiene en «Migrando la base de desarrollo» (o en «Migrando la base de pruebas») y el mensaje dice «Recrea la base de desarrollo: hay matrículas en «aquagestion» y la migración del precio fijo no las convierte» (o el nombre de la base de pruebas).

Causa: desde la 039a el precio del plan es fijo y los códigos de descuento se quitan. La migración borra la tabla `descuentos` y sus columnas en `matriculas`, y no convierte ningún dato, para no perderlos sin avisar. Volver a ejecutar `npm run db:preparar` no lo arregla, porque Prisma ya anotó la migración como fallida.

Solución: recrea las dos bases con los pasos de [Borrar la base de desarrollo y empezar de cero](#borrar-la-base-de-desarrollo-y-empezar-de-cero), en PowerShell, dentro de la carpeta del proyecto:

```powershell
docker compose down -v
docker compose up -d
npm run db:preparar
```

**Se pierden los datos de desarrollo y de pruebas**; el código del proyecto no cambia.

### `npm ci` falla con sharp, o la API no arranca con «Could not load the "sharp" module»

Síntoma: `npm run dev` se detiene al encender la API y muestra «Could not load the "sharp" module using the win32-x64 runtime».
(`npm ci` casi nunca falla por sharp: sharp no compila nada al instalarse, así que el problema aparece al arrancar la API).

Causa: los binarios de sharp vienen en dependencias opcionales de npm. En Windows, el binario nativo es `@img/sharp-win32-x64`, que
está en `package-lock.json`. Si `npm ci` no instala las dependencias opcionales (por ejemplo, con `--omit=optional`), sharp no
encuentra ningún binario que cargar, y como la foto lo usa desde el arranque, la API no arranca. El propio mensaje de sharp (en
`node_modules\sharp\dist\sharp.cjs`) pide, como primera comprobación, que las dependencias opcionales se puedan instalar.

Solución:

1. Vuelve a ejecutar `npm ci` en la carpeta del proyecto, sin ninguna opción que omita las dependencias opcionales
   (`--omit=optional` o `--no-optional`), y revisa que termine sin errores.
2. Revisa que `node -v` muestre una versión 22 (ver "Node.js equivocado"). Con `engine-strict=true` en `.npmrc`, `npm ci` se
   detiene si la versión de Node no es la del proyecto.
3. No uses `npm install sharp`. En este proyecto todo se instala desde `package-lock.json` con `npm ci`, y ese otro comando puede
   cambiar el archivo.
4. Si sigue fallando, copia el mensaje completo (sin datos personales) y pídele ayuda a quien mantiene el proyecto. La guía de
   instalación de sharp, a la que remite su propio paquete, está en https://sharp.pixelplumbing.com/install.

### La API no arranca por `ALMACEN_DIRECTORIO`

Síntoma: al encender la API aparece «La variable ALMACEN_DIRECTORIO no es una ruta válida.» o «La variable ALMACEN_DIRECTORIO no
puede estar dentro de las carpetas que sirve la web.»

Causa: el valor de `ALMACEN_DIRECTORIO` en tu `.env` tiene una de las formas de la lista de "Dónde se guardan las fotos", o cae
dentro de `frontend`, `packages` o `node_modules` del proyecto.

Solución: abre `.env` con `notepad .env`, corrige la línea `ALMACEN_DIRECTORIO` o bórrala, guarda el archivo como UTF-8 y vuelve a
ejecutar `npm run dev`. Si la borras, la carpeta vuelve a ser `backend\almacenamiento`. El mensaje no muestra la ruta, así que
compara con la línea de tu `.env`.

### Borrar la base de desarrollo y empezar de cero

Esto **borra todos los datos** de la base de desarrollo y de la de pruebas. No borra el código del proyecto. Hazlo solo
si quieres empezar desde cero:

```powershell
docker compose down -v
docker compose up -d
npm run db:preparar
```

`docker compose down` sin `-v` apaga y quita el contenedor, pero conserva los datos. Con `-v` también se borra el volumen
donde están guardados, por eso se pierde todo. `npm run db:preparar` vuelve a crear el rol `aquagestion_app` y la semilla.

Es también la solución del error 23514 de la historia 005a (ver «La migración `20261120190000_reserva_dentro_del_mes` falla
con 23514», en «Problemas frecuentes»).
