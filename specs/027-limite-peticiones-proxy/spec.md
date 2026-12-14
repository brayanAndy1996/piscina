# 027 · Límite de peticiones detrás del proxy

- **Historias y requerimientos:** RN-02 y HU-05 (usuario y contraseña inicial igual al DNI), RNF-03 (seguridad), RNF-04
  (el DNI como contraseña es débil), sección 11.4 de los requerimientos (riesgo «Contraseña igual al DNI»: bloqueo tras
  varios intentos fallidos), HU-01 y HU-08 (formulario de inscripción y subida del comprobante, entradas públicas), D-05
  (enlace y consulta de seguimiento), D-07 (`intentos_fallidos`, `bloqueado_hasta`; IP de los consentimientos como
  evidencia), D-10 y D-25 (`@nestjs/throttler`, `helmet`), D-21 (hosting por decidir: todo por variables de entorno),
  D-23 (varias academias), D-26 (nube y Windows), D-29 (Superadmin) y D-31 (economía de la entrega).
- **Decisiones anteriores que se respetan:** criterios 41 y 75 de 001 (límite del ingreso del Superadmin, contado antes de
  leer el cuerpo) y 152 de 001 (IP de la auditoría); criterios 9 y 12 de 002 (bloqueo de la cuenta y límite del ingreso),
  DT-1 y PO-6 de 002, y la decisión «el límite del ingreso cuenta todas las academias juntas»; criterios 13 a 15 de 003
  (bloqueo con los valores de cada academia); criterios 25, 33, 49, 59 y 60 de 005 (límites por conexión, `HEAD`, clave
  de conexión con IPv6 por /64, 5 reservas sin pagar por conexión), DR-8, DR-15 y DT-7 de 005; criterios 33 a 35 de 007
  (la recepción no cuenta en los límites públicos); criterios 9, 10, 36 y 44 de 026 y su DT-50.
- **Preguntas anteriores que esta historia resuelve o lleva al responsable:** DT-9 de 005 (`trust proxy` antes de publicar
  el formulario), R6 de 005 (IPv6 por /64 en el ingreso), riesgo «Límite por IP en memoria, detrás de un proxy y con el
  WiFi de la piscina» de 002, riesgo «Límite por IP detrás de un proxy» de 001, hallazgo H-5 de la 026b (alta).
- **Ruta crítica:** sí. Autenticación (fuerza bruta contra el ingreso y contraseñas iniciales iguales al DNI), entradas
  públicas (formulario, comprobante y seguimiento) y aislamiento entre academias (hoy, detrás del proxy, un visitante de
  una academia puede agotar el límite de todas). Detalle en «Clasificación de ruta crítica».
- **Estado:** aprobada por Bryan el 13/12/2026, con las propuestas de P-1 a P-8. El orquestador acepta DT-1 a DT-12.
  Ronda 1 del adversarial (13/12/2026): agrega los criterios 31 (F-1, alta) y 32 (F-2) y ajusta los criterios 1, 8, 11
  y 14; DT-13 y DT-14 quedan propuestas al orquestador. Ronda 2 (sobre 635d0b8): sin fallas críticas, altas ni medias;
  F-5 (baja) queda como deuda y precisa el texto del criterio 31 y del riesgo «Ráfaga de ingresos a la vez». Detalle en
  `rondas.md`.

## Objetivo

Hoy la API cuenta los límites de peticiones con la dirección del socket que le llega (`req.ip` sin `trust proxy`).
Detrás del proxy inverso del hosting, todos los visitantes de todas las academias llegarían con la IP del proxy y
compartirían un solo contador: once intentos de ingreso en un minuto, de quien sea, dejarían a toda la instalación sin
poder entrar. Además, el límite de 10 ingresos por minuto por IP no deja entrar a una academia con muchos alumnos tras
un mismo wifi (la 026b midió 10 de 30, H-5).

Esta historia hace que la API conozca la IP real del cliente **solo** a través de los proxies que el servidor declara
de confianza, sin que un cliente pueda elegirla con una cabecera; separa en el ingreso el límite de peticiones del
límite de fallos, para que un wifi lleno de alumnos que entran bien no se bloquee y la fuerza bruta siga frenada como
hoy; y deja la configuración en el `.env`, vacía por defecto, de modo que en desarrollo y en Windows nada cambia.

## Definiciones

- **Socket:** la dirección de la conexión TCP que llega a Node (`req.socket.remoteAddress`).
- **Proxy de confianza:** una dirección o un rango de `PROXIES_DE_CONFIANZA` (criterio 1). Vacía, no hay ninguno.
- **IP del cliente:** la que la API usa como `req.ip` (criterios 3 a 8). Es la misma para los límites, la auditoría,
  los consentimientos, `ip_origen` de las solicitudes y el límite de 5 reservas por conexión.
- **Clave de conexión:** `claveDeConexion(IP del cliente)` (criterio 59 de 005): una IPv4 por dirección (también escrita
  como IPv6 mapeada) y cualquier otra IPv6 por su bloque /64.
- **Ingreso:** `POST /api/a/{nombreCorto}/sesion`, de cualquier academia, con o sin barra final y sin distinguir
  mayúsculas (criterio 12 de 002). **Ingreso de la plataforma:** `POST /api/plataforma/sesion` (criterio 41 de 001).
- **Ingreso con éxito:** un ingreso que termina en 200. **Fallo de ingreso:** un ingreso que pasó los límites de esta
  historia y no terminó en 200 (401, 403, 404, 400, 413, 423 o cualquier otro).

## Clasificación de ruta crítica

Llevan pruebas protegidas, escritas antes de implementar, y ataque adversarial:

- **Criterios 1 a 10 y 32 (IP del cliente).** Si un cliente puede elegir su IP, se salta todos los límites de fuerza bruta y
  de las entradas públicas, deja en la auditoría y en los consentimientos (evidencia de la Ley 29733, D-07) una IP falsa
  y puede agotar el contador de otra persona o de otra academia.
- **Criterios 11 a 19 y 31 (límites del ingreso y de la plataforma).** Autenticación: contraseñas iniciales iguales al
  DNI (RN-02) y bloqueo tras intentos fallidos (sección 11.4). Un límite mal hecho abre la fuerza bruta o deja sin
  ingreso a una academia entera (aislamiento: el contador de una conexión no puede afectar a otra). El 31 protege el
  caso que motiva la historia: el wifi de una academia con alumnos que reintentan.
- **Criterio 32.** Una configuración que pasa la validación y luego tumba la API al arrancar, repitiendo el valor en el
  error, es un fallo del arranque de la ruta crítica de la IP del cliente.
- **Criterios 20 y 21 (rutas públicas).** Formulario, foto, comprobante y seguimiento (HU-01, HU-08, D-05).

Con prueba obligatoria, escrita por quien implementa: 22 a 26 (registro, arranque, almacén y `.env.example`). Los
criterios 27 a 30 (escenario `misma-ip` de la 026) son el **cierre de la entrega**: los ejecuta el tester con k6 y los
revisa el orquestador; no son pruebas de Vitest.

## Criterios de aceptación

### A. Configuración de los proxies de confianza

1. **La variable `PROXIES_DE_CONFIANZA`.** `validarEntorno` lee `PROXIES_DE_CONFIANZA` y la deja en el campo
   `PROXIES_DE_CONFIANZA` del entorno validado como una lista de textos. Ausente, vacía o solo con espacios, la lista es
   vacía. Si no, es una lista separada por comas, y a cada elemento se le quitan los espacios de los lados. Cada elemento
   es uno de estos:
   - una IPv4 o una IPv6 (sin zona `%`; con una IPv4 escrita con puntos al final, solo como dice el criterio 32), que
     vale como esa sola dirección;
   - un rango CIDR IPv4 (`a.b.c.d/n`, con `n` de 8 a 32) o IPv6 (`x::/n`, con `n` de 16 a 128);
   - uno de los nombres `loopback` (127.0.0.0/8 y ::1/128), `linklocal` (169.254.0.0/16 y fe80::/10) o `uniquelocal`
     (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 y fc00::/7), en minúsculas.

   Un elemento vacío entre dos comas o cualquier otro texto impide arrancar con un `ErrorEntorno` cuyo
   problema nombra la variable y no repite el valor: «La variable PROXIES_DE_CONFIANZA debe ser una lista de direcciones
   IP, rangos CIDR o los nombres loopback, linklocal o uniquelocal, separados por comas.». _(crítico)_ (D-21)
2. **Nunca se confía en todo.** Dados `true`, `false`, `*`, `all`, un número (`1`, `2`: cantidad de saltos),
   `0.0.0.0/0`, `::/0`, un rango IPv4 más amplio que /8 (`0.0.0.0/7`), uno IPv6 más amplio que /16 (`2000::/3`) o un
   rango IPv6 mapeado a IPv4 más amplio que `::ffff:0:0/104` (que equivale a un /8 de IPv4), entonces la API no arranca:
   `ErrorEntorno` con el problema del criterio 1. Nunca se llama a `app.set('trust proxy', true)` ni con un número. La
   prueba unitaria recorre cada valor. _(crítico)_ (DT-3)
3. **Sin proxies de confianza, todo como hoy.** Dada la lista vacía (el valor por defecto, en desarrollo y en Windows),
   cuando llega cualquier petición, entonces la IP del cliente es el socket, y las cabeceras `X-Forwarded-For`,
   `X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP` y `Forwarded` no cambian nada: ni los límites, ni la IP de la
   auditoría, ni la de los consentimientos, ni `ip_origen`. Prueba de integración: 11 ingresos con clave equivocada
   desde el socket de la prueba, cada uno con valores distintos de esas cinco cabeceras: los 10 primeros responden 401 y
   el 11.º, 429 (criterio 12); una
   inscripción con `X-Forwarded-For: 203.0.113.9` guarda `ip_origen` y la IP de los consentimientos y de la auditoría
   iguales a la del socket. _(crítico)_
4. **Con proxies de confianza, la IP sale de `X-Forwarded-For` de derecha a izquierda.** Dada una lista con
   `loopback` y una petición cuyo socket es de confianza, entonces la IP del cliente es la primera dirección de
   `X-Forwarded-For` que **no** es de confianza, recorriendo la lista de derecha a izquierda. Pruebas (socket
   127.0.0.1; lista `loopback, 10.0.0.0/8`):
   - a) `203.0.113.5` da `203.0.113.5`;
   - b) `198.51.100.9, 203.0.113.5` da `203.0.113.5`: lo que el cliente escribió a la izquierda no cuenta;
   - c) `203.0.113.5, 10.1.2.3` da `203.0.113.5` (10.1.2.3 es un salto de confianza);
   - d) `203.0.113.5, 127.0.0.1` da `203.0.113.5`;
   - e) dos cabeceras `X-Forwarded-For` separadas (`198.51.100.9` y `203.0.113.5`) se leen como una sola lista, en
     orden, y dan `203.0.113.5`;
   - f) `2001:db8:1:2::7` da esa IPv6, y su clave de conexión es `2001:db8:1:2::/64`;
   - g) `X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP` y `Forwarded` se ignoran también aquí: con
     `X-Forwarded-For: 203.0.113.5` y `CF-Connecting-IP: 198.51.100.1`, la IP es `203.0.113.5`.

   _(crítico)_ (DT-1, DT-2)
5. **Un cliente que llega directo no elige su IP.** Dada una lista que no incluye el socket (la lista
   `192.0.2.10`, con el socket 127.0.0.1 de la prueba), cuando la petición trae `X-Forwarded-For: 203.0.113.5`, entonces
   la IP del cliente es el socket: de 11 ingresos con clave equivocada y valores distintos de la cabecera, el 11.º
   responde 429. Es el
   caso de alguien que llega al puerto de la API sin pasar por el proxy. _(crítico)_
6. **Un proxy de confianza sin cabecera.** Dado un socket de confianza sin `X-Forwarded-For` (por ejemplo, una
   comprobación de salud del proxy), entonces la IP del cliente es el socket. _(crítico)_
7. **Formas del socket.** `127.0.0.1`, `::ffff:127.0.0.1` y `::1` son de confianza con `loopback`; `::ffff:10.1.2.3`
   lo es con `10.0.0.0/8`. Así se comporta igual en Linux y en Windows, donde el socket local puede llegar en cualquiera
   de esas formas. Prueba unitaria de la función que decide si una dirección es de confianza. _(crítico)_ (D-26)
8. **Dirección elegida que no es una IP.** Dado un proxy de confianza que entrega en `X-Forwarded-For` algo que no es una
   IPv4 ni una IPv6 en la posición que se elige (`unknown`, `203.0.113.5:4711`, `[2001:db8::1]`), entonces:
   - los límites de esta historia y los de `LIMITES_PUBLICOS` cuentan esa petición con una sola clave compartida,
     `sin-ip-valida`, igual para todas las peticiones en ese caso (nunca con el texto recibido: así no se pueden crear
     contadores nuevos a voluntad);
   - la auditoría sigue el criterio 152 de 001 (la operación que audita falla sin escribir nada);
   - se registra un aviso (criterio 23).

   Un elemento vacío (`203.0.113.5, `, `203.0.113.5,,`) o una cabecera vacía no están cubiertos: el mecanismo de Express
   salta esa posición y toma la siguiente hacia la izquierda, o el socket. Lo cubre el proxy, que nunca escribe un
   elemento vacío (Nginx, Caddy y Cloudflare no lo hacen); queda como deuda F-3 de la ronda 1. _(crítico)_ (DT-8)
9. **Una sola IP del cliente en toda la API.** Dada la lista `loopback` y una petición con
   `X-Forwarded-For: 198.51.100.1, 203.0.113.44`, entonces la IP del cliente es `203.0.113.44` en todo lo que hoy usa
   `req.ip`: una inscripción pública guarda `ip_origen = 203.0.113.44`, la IP de sus consentimientos y de su auditoría es
   `203.0.113.44`, y el límite de 5 reservas sin pagar (criterios 25 y 60 de 005) cuenta por esa clave de conexión. Con
   sesión (por ejemplo, la apertura de caja), la auditoría guarda `203.0.113.44`. Ningún módulo lee
   `X-Forwarded-For` por su cuenta: el revisor busca la cabecera en `backend/src/` y solo aparece en el código de esta
   historia. _(crítico)_ (D-07, RN-22)
10. **La configuración se aplica a la aplicación real.** `configurarApp` (la que usan `crearApp` y las pruebas) toma la
    lista del entorno validado y la aplica antes de instalar los límites, sin cambiar su firma: `configurarApp(app)`.
    Una prueba que después pone `app.set('trust proxy', 'loopback')` (como `crearAppConIpPorCabecera` de las pruebas
    protegidas de 005) sigue funcionando igual que hoy. _(crítico)_ (DT-1)

Agregado tras la ronda 1 del adversarial:

32. **Solo se acepta lo que el mecanismo de Express acepta** _(ataque ronda 1, F-2)_. Toda lista que `validarEntorno`
    acepta se aplica después en `configurarApp` sin error. Una IPv6 escrita con una IPv4 con puntos al final, sola o
    como base de un rango, solo se acepta en la forma mapeada `::ffff:a.b.c.d` (con `ffff` en mayúsculas o minúsculas; el
    rango, con prefijo de 104 a 128, DT-11). Cualquier otra forma (`::1.2.3.4`, `::1.2.3.4/104`,
    `64:ff9b::192.0.2.1/96`, `64:ff9b::1.2.3.4/96`, `::0:1.2.3.4/120`, `1:2:3:4:5:6:1.2.3.4`, `::ffff:0:1.2.3.4/120`)
    impide arrancar en `validarEntorno`, con el `ErrorEntorno` y el problema del criterio 1, que no repite el valor,
    también dentro de una lista con elementos válidos. Nunca llega a `configurarApp`, y la API nunca cae con un
    `TypeError` ni con un mensaje que repita el valor. Las mismas direcciones escritas solo en hexadecimal (`::102:304`,
    `64:ff9b::c000:201/96`) siguen los criterios 1 y 2. Pruebas:
    - a) unitaria: cada forma rechazada da el problema del criterio 1, sin el valor en el mensaje;
    - b) unitaria, garantía cruzada: cada elemento que aceptan las pruebas de los criterios 1, 2, 26 y 32 (entre ellos
      `::ffff:1.2.3.4`, `::ffff:1.2.3.4/128`, `::FFFF:1.2.3.4/104` y `::ffff:255.255.255.255/104`) se aplica con
      `app.set('trust proxy', lista)` en una aplicación de Express de prueba sin lanzar;
    - c) integración: crear la aplicación con `PROXIES_DE_CONFIANZA` igual a `::1.2.3.4`, `loopback, 64:ff9b::192.0.2.1/96`
      o `::1.2.3.4/104` falla con `ErrorEntorno`, no con `TypeError`.

    _(crítico)_ (D-21; DT-14)

### B. Límites del ingreso a una academia

11. **Límite de peticiones de ingreso: 60 por minuto por conexión.** Dadas más de 60 peticiones de ingreso en 60
    segundos desde la misma clave de conexión, sumando todas las academias, entonces de la 61.ª en adelante responden
    429 `DEMASIADAS_SOLICITUDES`, con `Cache-Control: no-store`, sin cookie, sin contar un intento fallido en la cuenta y
    sin cambiar `intentos_fallidos` ni `bloqueado_hasta`. Como hoy, cuenta toda petición, sea cual sea su resultado, antes
    de leer el cuerpo y antes de buscar la academia (también el JSON roto, el 413, el tipo que no es JSON y el nombre
    corto inexistente), **salvo las que rechaza el límite de fallos** (criterio 31). Prueba: 60 ingresos con éxito
    seguidos desde una conexión responden 200, y el 61.º, 429. _(crítico)_ (criterio 12 de 002; P-3, valor provisional)
12. **Límite de fallos de ingreso: 10 por minuto por conexión.** Dados 10 fallos de ingreso desde la misma clave de
    conexión en 60 segundos, sumando todas las academias, entonces la siguiente petición de ingreso desde esa conexión
    responde 429 `DEMASIADAS_SOLICITUDES`, **también con la clave correcta**, igual que en el criterio 11 (sin leer el
    cuerpo, sin buscar la academia, sin contar un intento en la cuenta). Los ingresos con éxito no cuentan como fallos.
    Pruebas:
    - a) 30 ingresos con éxito, 9 fallos y otro ingreso con éxito, en ese orden: ninguno responde 429;
    - b) 10 fallos (repartidos entre credenciales inválidas, una academia inexistente, una suspendida y cuerpos
      inválidos) y después un ingreso con la clave correcta: 429;
    - c) las pruebas protegidas del criterio 12 de 002 (`autenticacion/limite-ip.test.ts`) y del 33 de 005
      (`inscripciones/limites-ip.test.ts`) pasan sin cambios: cada una hace 10 fallos y espera el 429 en la 11.ª.

    _(crítico)_ (RN-02, sección 11.4; P-3 y P-4, valores provisionales)
13. **Fallos simultáneos.** Dadas 30 peticiones de ingreso simultáneas con clave equivocada desde una misma conexión sin
    fallos previos, entonces como mucho 10 llegan a verificar una clave (responden 401 o 423) y el resto responde 429;
    ninguna responde 500. Se comprueba contando las respuestas que no son 429 y, con un DNI con cuenta, que
    `intentos_fallidos` no pasó de lo que permiten esas respuestas. Una ráfaga de más de 10 ingresos **en curso a la
    vez** desde una misma conexión puede recibir 429 en los que pasan de 10, aunque tengan la clave correcta (riesgo
    aceptado «Ráfaga de ingresos a la vez»). _(crítico)_
14. **Fin del bloqueo por fallos.** Dado el 429 del criterio 12, cuando pasan 60 segundos sin nuevos fallos desde el
    10.º, entonces la conexión vuelve a ingresar, y una petición rechazada por este límite no alarga el bloqueo ni cuenta
    como fallo, ni cuenta en el límite de peticiones (criterio 31). Se prueba con una prueba unitaria del limitador con un
    reloj falso (el almacén en memoria usa el reloj del proceso). _(crítico)_
15. **Conexiones separadas, academias separadas.** Dada una conexión bloqueada por el criterio 11 o el 12, entonces otra
    clave de conexión ingresa con normalidad a cualquier academia: con la lista `loopback`, 10 fallos con
    `X-Forwarded-For: 203.0.113.20` no impiden el ingreso con éxito de `203.0.113.21` ni el de `198.51.100.7`. Así, quien
    ataca el ingreso de una academia desde su conexión no deja sin ingreso a las demás academias ni a otros visitantes.
    _(crítico)_ (D-23)
16. **IPv6 por /64 en el ingreso.** La clave de los criterios 11 y 12 es la clave de conexión: 10 fallos desde
    direcciones distintas de `2001:db8:1:2::/64` bloquean una 11.ª desde otra dirección del mismo bloque, y no a
    `2001:db8:1:3::1`; `203.0.113.1` y `::ffff:203.0.113.1` comparten contador. _(crítico)_ (R6 de 005; P-5)
17. **El bloqueo de la cuenta no cambia.** El bloqueo por usuario (criterio 9 de 002 y criterios 13 a 15 de 003: 5
    intentos y 15 minutos por defecto, configurables por academia) sigue en la base y vale para todas las conexiones.
    Los límites de esta historia no leen ni escriben `intentos_fallidos` ni `bloqueado_hasta`, no usan el DNI ni el
    nombre corto en sus claves y no cambian las respuestas 401, 403 ni 423. Las pruebas protegidas de 002 y 003 sobre el
    bloqueo pasan sin cambios. _(crítico)_ (D-07, DR-3 de 002; P-4)
18. **Los límites no se apagan con una cookie.** Los criterios 11 y 12 valen con cualquier cookie, también la de una
    secretaria o un administrador de la academia: la excepción de la recepción (criterios 33 a 35 de 007) es solo de las
    rutas de `LIMITES_PUBLICOS`. _(crítico)_

Agregado tras la ronda 1 del adversarial:

31. **Un rechazo de un límite del ingreso no cuenta en el otro** _(ataque ronda 1, F-1)_. Dada una conexión bloqueada por
    el criterio 12, cuando llegan más peticiones de ingreso desde ella, entonces cada una responde 429 sin contar en el
    límite de peticiones del criterio 11 ni como fallo: no puede bloquear la conexión por el criterio 11 ni alargar
    ningún bloqueo. Del mismo modo, una petición rechazada por el criterio 11 no cuenta como fallo. Así, por más que
    los alumnos de un wifi reintenten, la conexión vuelve a ingresar cuando terminan los 60 s del criterio 14.
    Además, los rechazos no acumulan estado sin tope: después de cualquier 429 del ingreso (conexión bloqueada por el
    criterio 11 o el 12, o una ráfaga que llega al tope de 10 ingresos en curso del criterio 13, aunque ninguno falle),
    las peticiones de esa conexión en el segundo siguiente responden 429 sin llamar al almacén ni guardar marcas. Por
    eso el fin de un bloqueo puede llegar hasta 1 s después de lo que dicen los criterios 11 y 14 (DT-13). Pruebas,
    con el almacén real y un reloj falso que solo cambia `Date` (los 10 fallos, en el mismo instante T0):
    - a) el caso de F-1: 10 fallos; a T0 + 45 s, 51 ingresos con la clave correcta (alumnos que reintentan) responden
      429; a T0 + 63 s, sin fallos nuevos, un ingreso con la clave correcta responde **200** (hoy responde 429 hasta los
      107 s);
    - b) 10 fallos; a T0 + 30 s, 51 ingresos con la clave correcta responden 429; a T0 + 61 s, 60 ingresos con éxito
      seguidos responden 200 y el 61.º, 429 `DEMASIADAS_SOLICITUDES`: los rechazos no le restaron peticiones;
    - c) 10 fallos; a T0 + 30 s, 20 ingresos con clave equivocada (429); a T0 + 61 s, 10 fallos nuevos responden 401
      y el siguiente ingreso, con la clave correcta, 429: los rechazos no contaron como fallos;
    - d) en una conexión nueva, 60 ingresos con éxito y un 61.º (429) en el mismo instante T1; a T1 + 30 s, 10 ingresos
      más (429); a T1 + 61 s, un ingreso con la clave correcta responde 200: los rechazos del criterio 11 no contaron
      como fallos;
    - e) unitaria del limitador: con el reloj detenido, una conexión bloqueada por fallos recibe 1 000 peticiones; todas
      responden 429 y el almacén (el real, envuelto en un espía) recibe como mucho 2 llamadas a `increment` de esa
      conexión, y las marcas locales de esa conexión no crecen más de 1.

    _(crítico)_ (RN-02, sección 11.4, D-23; DT-13)

### C. Ingreso de la plataforma

19. **El ingreso del Superadmin, con la IP real.** El límite de `POST /api/plataforma/sesion` sigue en 10 peticiones por
    minuto, contando toda petición antes de leer el cuerpo (criterios 41 y 75 de 001), pero su clave pasa a ser la clave
    de conexión de la IP del cliente (criterios 3 a 8 y 16). No tiene límite de fallos aparte. Sus contadores no se
    mezclan con los del ingreso a las academias. Las pruebas protegidas de 001 sobre ese límite pasan sin cambios.
    _(crítico)_ (D-29; P-5)

### D. Rutas públicas

20. **Mismos límites, con la IP real.** Las reglas de `LIMITES_PUBLICOS` (lecturas 60 por minuto, cotización 30 por
    minuto, envío 10 por hora, consulta 10 por minuto, foto 10 por hora y comprobante 10 por hora) no cambian sus valores,
    sus contadores ni la excepción de la recepción, y cuentan con la clave de conexión de la IP del cliente. Prueba con la
    lista `loopback`: 10 envíos del formulario con `X-Forwarded-For: 203.0.113.50` responden 400 (cuerpo inválido) y el
    11.º, 429; un envío con `X-Forwarded-For: 198.51.100.3, 203.0.113.50` también responde 429; uno con
    `X-Forwarded-For: 203.0.113.51` responde 400. _(crítico)_ (HU-01, HU-08, D-05; criterio 33 de 005)
21. **Las pruebas protegidas de 005 y 007 sobre los límites pasan sin cambios.** En particular las que usan
    `crearAppConIpPorCabecera` (criterios 49, 59 y 60 de 005) y las de la recepción (criterios 33 a 35 de 007).
    _(crítico)_ **Excepción aprobada por Bryan (P-5, 13/12/2026):** el caso R6 del criterio 59 de 005, en
    `backend/test/integracion/inscripciones/limites-conexion-respuestas-ronda1.test.ts`, cambió en `c8d4ab8` para que el
    ingreso cuente IPv6 por /64 (criterio 16). Es la única excepción aprobada a este criterio. Ese mismo commit quitó dos
    `as readonly string[]` de las pruebas protegidas de esta historia (`env-example-027.test.ts` y
    `proxies-de-confianza-027.test.ts`) y la regla de ESLint que los toleraba: no cambió ninguna aserción.

### E. Registro, arranque y almacén

22. **Un aviso por bloqueo, sin datos sensibles.** Cuando una clave de conexión pasa a estar bloqueada por una regla (la
    primera petición rechazada de ese bloqueo, no cada 429), la API escribe **una** línea `warn` en el registro técnico
    con: `evento: 'limite_de_peticiones'`, la regla (`ingreso`, `ingreso-fallos`, `plataforma` o el nombre de la regla
    pública), la clave de conexión (o `sin-ip-valida`) y la ventana en segundos. Nunca lleva el DNI, el usuario, la
    clave, el cuerpo, el token de seguimiento, cookies, el nombre corto ni el texto crudo de `X-Forwarded-For`. No se
    escribe nada en la tabla de auditoría: los ingresos solo van al registro técnico (DR-9 de 002). Prueba con un destino
    de registro de prueba: 15 ingresos seguidos con clave equivocada (10 fallos y 5 rechazos) dejan exactamente una línea
    con esos campos, y ninguna línea del registro contiene el DNI ni la clave usados. _(prueba obligatoria)_ (Ley 29733; P-7)
23. **Aviso de dirección no válida.** En el caso del criterio 8, la API escribe una línea `warn` con
    `evento: 'ip_de_cliente_no_valida'`, sin el valor recibido, como mucho una vez por minuto por instancia.
    _(prueba obligatoria)_
24. **Línea de arranque.** Al arrancar, la API registra una línea `info` con cuántos proxies de confianza hay (no la
    lista) y que los contadores de los límites están en la memoria de la instancia. Con `NODE_ENV=production` y la lista
    vacía, la línea es `warn` y dice que la API usa la dirección de la conexión y que, detrás de un proxy, hay que
    configurar `PROXIES_DE_CONFIANZA`. _(prueba obligatoria)_ (D-21)
25. **Contadores en memoria por instancia, con el mismo almacén de hoy.** Los criterios 11, 12 y 19 usan el almacén
    `ThrottlerStorage` y solo su método `increment`, como los límites de hoy. Una prueba que reemplaza ese proveedor por
    uno que nunca bloquea (`overrideProvider(ThrottlerStorage)`, como hacen las utilidades de 005, 008 y 028) apaga
    también los criterios 11 y 12, sin cambiar esas utilidades. Con varias instancias, cada una cuenta por su lado
    (riesgo aceptado; P-2). _(prueba obligatoria)_ (PO-6 de 002)
26. **Configuración documentada en `.env.example`.** `.env.example` trae, en una sección «Historia 027», la variable
    comentada (`# PROXIES_DE_CONFIANZA=`) con: qué hace; que vacía es lo correcto en desarrollo y en Windows; que nunca
    se pone `true` ni un número; dos ejemplos (proxy en el mismo servidor: `loopback`; Cloudflare delante de ese proxy:
    `loopback` más los rangos publicados por Cloudflare, con el aviso de consultar la lista vigente en su sitio); y que
    cambiarla exige reiniciar la API. Una prueba unitaria lee los valores de ejemplo de esa sección y comprueba que
    `validarEntorno` acepta cada uno. _(prueba obligatoria)_ (D-26)

### F. Cierre: el escenario `misma-ip` de la 026

Se ejecuta con `npm run carga:correr -- misma-ip …` como en la 026b (misma siembra y parámetros), dos veces. Los
ingresos con clave equivocada usan DNI sin cuenta en la academia, para no bloquear alumnos sembrados.

27. **Corrida directa (sin proxies, como en la PC).** La API de carga arranca sin `PROXIES_DE_CONFIANZA`. Fases:
    - D1, el wifi de una academia: 30 ingresos con éxito en 60 s desde una IP, sin cabeceras: **30 de 30 responden 200**;
    - D2: 12 ingresos con clave equivocada, cada uno con una `X-Forwarded-For` distinta: 10 responden 401 y 2 responden
      429 (la cabecera se ignora y cuentan como una sola conexión);
    - D3 y D4, como en la 026b: 14 envíos del formulario (10 × 400 y 4 × 429) y 70 lecturas públicas (60 × 200 y
      10 × 429).
28. **Corrida detrás del proxy (k6 hace de proxy en loopback).** El lanzador acepta `--detras-de-proxy` solo en
    `misma-ip` y entonces pasa `PROXIES_DE_CONFIANZA=loopback` a la API de carga; ninguna otra variable cambia. Fases:
    - P1, el wifi de una academia detrás del proxy: 30 ingresos con éxito en 60 s, todos con
      `X-Forwarded-For: 203.0.113.10`: **30 de 30 responden 200**;
    - P2, muchos clientes detrás del proxy: 30 ingresos con éxito, cada uno con una `X-Forwarded-For` distinta: 30 de 30
      responden 200;
    - P3, falsificación: 12 ingresos con clave equivocada con `X-Forwarded-For: <IP distinta cada vez>, 203.0.113.20`: 10
      responden 401 y 2 responden 429;
    - P4, clientes distintos con fallos: 12 ingresos con clave equivocada, cada uno con una sola `X-Forwarded-For`
      distinta: 12 responden 401;
    - P5, formulario: 14 envíos con `X-Forwarded-For: 203.0.113.50` (10 × 400 y 4 × 429) y uno más con
      `203.0.113.51` (400).
29. **El informe.** En las dos corridas, el informe de `misma-ip` muestra por fase cuántas respuestas hubo de cada código
    y si coincide con lo esperado. Si todo coincide, H-5 aparece como **resuelto por la 027**; si algo no coincide, es un
    hallazgo de gravedad alta que **sí cuenta** para el código de salida (1). Deja de aplicar DT-50 de la 026.
    Ninguna corrida tiene respuestas 5xx.
30. **Criterio de cierre de la entrega.** La entrega se cierra con las dos corridas de los criterios 27 y 28 en la nube,
    con código de salida 0, y su informe versionado en `specs/027-limite-peticiones-proxy/informes/`. La corrida en
    Windows con Docker no bloquea el cierre (como DR-9 de la 026); si se hace, se agrega al mismo informe.

## Casos límite

- **El wifi de la academia.** Todos los alumnos de una academia salen por una IP: comparten los criterios 11 y 12 entre
  ellos (y con cualquier otra academia que use esa red), pero no con el resto de internet. Un alumno que se equivoca a
  propósito 10 veces deja a ese wifi un minuto sin ingresar (riesgo aceptado).
- **El formulario desde el wifi.** El envío sigue en 10 por hora por conexión y las reservas sin pagar en 5 por conexión
  (DR-8 de 005). Si varias familias se inscriben desde el wifi de la academia sin pasar por recepción, la sexta reserva
  sin pagar responde 409 `LIMITE_DE_RESERVAS_PENDIENTES`; la recepción no cuenta en los límites por minuto u hora (007).
- **Proxy mal configurado que pasa `X-Forwarded-For` sin agregar la suya.** Si el proxy de confianza reenvía la cabecera
  del cliente tal cual, el cliente elige su IP. La API no lo puede detectar: la guía de despliegue indica cómo debe
  quedar el proxy (plan, «Despliegue»).
- **Cloudflare delante de Nginx.** La cadena llega como `cliente, IP de Cloudflare` desde Nginx en loopback; con
  `loopback` y los rangos de Cloudflare en la lista, la IP es la del cliente. Sin los rangos, la IP sería la de un nodo
  de Cloudflare: muchos visitantes compartirían contador (más estricto, no más laxo).
- **Rangos de Cloudflare que cambian.** Si Cloudflare publica un rango nuevo y no se agrega, las peticiones por ese rango
  cuentan con la IP del nodo de Cloudflare (más estricto). Se revisa con el hosting.
- **Puerto de la API expuesto.** Quien llega directo al puerto de Node no está en la lista y su cabecera se ignora
  (criterio 5). Igual conviene que la API escuche solo en loopback (plan, «Despliegue»).
- **`X-Forwarded-For` enorme.** El límite de tamaño de las cabeceras de Node (16 KB por defecto) responde 431 antes de
  llegar a la API; no se agrega otro.
- **Ingreso con éxito que tarda.** Un ingreso cuenta como fallo o como éxito cuando termina; mientras está en curso,
  ocupa un lugar en el criterio 13.
- **Reinicio de la API.** Los contadores se pierden al reiniciar, como hoy (PO-6 de 002). El bloqueo de la cuenta, que
  está en la base, no.
- **Cambiar la lista.** Exige reiniciar la API; no se relee en caliente.

## Reglas de negocio aplicables

- RN-02 y RNF-04: la contraseña inicial es el DNI, débil; se cambia al primer ingreso.
- Sección 11.4: el riesgo «Contraseña igual al DNI» se mitiga con el cambio obligatorio y el bloqueo tras varios intentos
  fallidos. Esta historia no cambia ese bloqueo; frena los intentos por conexión.
- D-07 y criterios 13 a 15 de 003: el máximo de intentos y el tiempo de bloqueo son por academia y viven en la base.
- D-23: ningún visitante de una academia puede afectar a otra; aquí, agotando un contador compartido.
- D-07 y RNF-05: la IP de los consentimientos es evidencia para la Ley 29733; debe ser la del cliente.
- Los valores de los límites no están en los documentos de negocio: son propuestas técnicas (P-3).

## Contrato

- **Endpoints:** ninguno nuevo. Cambia el comportamiento de `POST /api/a/{nombreCorto}/sesion` (criterios 11 a 18 y 31) y la
  clave de `POST /api/plataforma/sesion` (criterio 19) y de las rutas de `LIMITES_PUBLICOS` (criterio 20). La respuesta
  429 es la de siempre: `{ codigo: 'DEMASIADAS_SOLICITUDES', mensaje: 'Hiciste demasiadas solicitudes. Espera un momento
  e intenta de nuevo.' }`, sin decir qué límite se alcanzó y sin `Retry-After` (DT-12).
- **Configuración:** `PROXIES_DE_CONFIANZA` (criterios 1, 2, 26 y 32). Opcional; por defecto, vacía.
- **Contratos compartidos (`packages/contratos/`):** sin cambios.
- **Web:** sin cambios. Ya muestra el mensaje de `DEMASIADAS_SOLICITUDES`.
- **Eventos:** ninguno.
- **Permisos:** sin cambios en la matriz.

## Cambios al modelo de datos

Ninguno. Sin migraciones. Los contadores siguen en memoria (P-2).

## Fuera de alcance

- Contadores compartidos entre instancias (PostgreSQL o Redis): se especifican cuando el hosting use más de una
  instancia (P-2).
- Un segundo límite por bloque IPv6 mayor que /64 (R7 de 005; P-6).
- Un límite general de peticiones por usuario o por academia en las rutas con sesión (DT-14 de 006; P-8).
- Valores de los límites configurables por `.env` (DT-6).
- `Retry-After` en el 429 y cambios en la web.
- Elegir el hosting, el proxy, el certificado o el CDN (D-21). Escuchar solo en loopback (`HOST` de la API): queda como
  recomendación en la guía, sin variable nueva.
- Cambiar el límite de 5 reservas sin pagar por conexión (DR-8 de 005) o los valores de `LIMITES_PUBLICOS`.
- `req.protocol`, `req.secure` y `req.hostname` a partir de `X-Forwarded-Proto` o `X-Forwarded-Host`: la API no los usa
  (la cookie `Secure` depende de `NODE_ENV`). No se garantiza su valor.

## Impacto en especificaciones anteriores

- **002, criterio 12:** «más de 10 peticiones de ingreso por minuto por IP» pasa a dos límites por clave de conexión: 60
  peticiones por minuto (criterio 11) y 10 fallos por minuto (criterio 12). Sus pruebas protegidas
  (`backend/test/integracion/autenticacion/limite-ip.test.ts`) no cambian y siguen en verde: cada caso hace 10 fallos y
  espera el 429 en la 11.ª. Se cierran DT-1 de 002 y su riesgo «Límite por IP en memoria, detrás de un proxy y con el
  WiFi de la piscina» (queda solo la parte de «en memoria», P-2), y el riesgo «Límite por IP con IPv6» (criterio 16).
- **001, criterios 41 y 75:** mismos valores; la clave pasa a la clave de conexión de la IP del cliente (criterio 19).
  Se cierra el riesgo «Límite por IP detrás de un proxy»; la nota O3 queda solo en «en memoria».
- **001, criterio 152 y riesgo «IP vacía o ausente»:** sin cambios en `ipParaAuditoria`. Con proxies de confianza, la IP
  viene de la cabecera que escribe el proxy; un texto que no es IP hace fallar la operación auditada (criterio 8).
- **005, DT-9 y riesgo «IP detrás de un proxy»:** resueltos por configuración (criterios 1 a 10). R6 se lleva a Bryan
  como P-5. Los criterios 25, 33, 49 y 60 no cambian. El 59 cambia solo en su caso R6, la excepción aprobada por Bryan
  (P-5; criterio 21). La utilidad `crearAppConIpPorCabecera` sigue valiendo (criterio 10).
- **007, criterios 33 a 35:** sin cambios (la recepción sigue fuera de los límites públicos, no del ingreso).
- **026:** el escenario `misma-ip` cambia (criterios 27 a 29); excepción al criterio 9 de la 026 solo para `misma-ip`
  con `--detras-de-proxy`, que pasa `PROXIES_DE_CONFIANZA=loopback` (simula el proxy del hosting; los límites siguen
  siendo los de producción); el criterio 10 de la 026 sigue valiendo en los demás escenarios. Deja de aplicar DT-50:
  H-5 cuenta para el código de salida. Las cifras de la 026b no se rehacen.
- **`docs/arquitectura.md`:** el aviso «Antes de publicar el formulario: `trust proxy`» se reemplaza por la descripción
  de esta historia (lo hace el documentador al cierre, con permiso del orquestador).
- **`specs/backlog.md`:** las notas de hosting de 002 y 005 sobre `trust proxy` y R6 quedan resueltas (las edita el
  orquestador).

## Riesgos aceptados

- **El wifi de una academia comparte contador.** Un alumno puede dejar ese wifi un minuto sin ingresar con 10 fallos
  seguidos. Es corto, no da acceso a nadie y las sesiones de los alumnos duran 30 días (DR-8 de 002).
- **Ráfaga de ingresos a la vez.** Más de 10 ingresos en curso al mismo tiempo desde una conexión pueden recibir 429 en
  los que pasan de 10 (criterio 13). Con argon2 un ingreso dura décimas de segundo: hace falta que once personas pulsen
  «Ingresar» casi en el mismo instante desde la misma red. Basta con volver a intentar, pasado 1 s: el primer 429 de la
  ráfaga arma la pausa de 1 s del criterio 31 aunque no haya ningún fallo (deuda F-5 de la ronda 2).
- **Contadores en memoria por instancia** (PO-6 de 002). Con una sola instancia, la que propone la 026b (un VPS), no
  hay efecto. Con N instancias, los límites efectivos se multiplican por N (P-2).
- **Fuerza bruta distribuida.** Quien tiene muchas IP no lo frena un límite por conexión; lo siguen frenando el bloqueo
  de cada cuenta (en la base) y el costo de argon2, como hoy.
- **Un proxy de confianza mal configurado** deja elegir la IP (caso límite). Lo cubren la guía y la prueba de humo del
  despliegue (plan). Lo mismo un proxy que escriba elementos vacíos en `X-Forwarded-For` (criterio 8, deuda F-3).
- **El fin de un bloqueo del ingreso puede llegar hasta 1 s tarde** (criterio 31, DT-13): es el precio de que los
  reintentos durante un bloqueo no acumulen estado.
- **Deuda baja de las rondas 1 y 2** (F-3, F-4, S-1, S-2, O-1 y F-5): ver `plan.md`, «Deuda».

## Decisiones

Propuestas técnicas del especificador para el orquestador (DT). Detalle y alternativas en `plan.md`.

- **DT-1.** Se usa el mecanismo de Express (`app.set('trust proxy', lista)`, con `proxy-addr`) y no un analizador
  propio: `req.ip` ya es la entrada de toda la API y de la utilidad protegida `crearAppConIpPorCabecera`.
- **DT-2.** Solo `X-Forwarded-For`. `CF-Connecting-IP`, `X-Real-IP`, `True-Client-IP` y `Forwarded` se ignoran siempre.
- **DT-3.** Solo lista de direcciones y rangos; nunca `true` ni cantidad de saltos; rango mínimo /8 (IPv4) y /16 (IPv6).
- **DT-4.** El límite de fallos usa solo `ThrottlerStorage.increment` (más un registro local de los ingresos con éxito),
  para que las pruebas que reemplazan el almacén sigan apagando todos los límites.
- **DT-5.** Fallo es todo ingreso que pasó los límites y no terminó en 200 (no solo 401 y 423).
- **DT-6.** Los valores de los límites son constantes en el código (`limite-inicio-sesion.ts`), no variables del `.env`.
- **DT-7.** Una línea de registro por bloqueo, no por cada 429.
- **DT-8.** Una dirección elegida que no es IP cuenta con la clave compartida `sin-ip-valida`.
- **DT-9.** `misma-ip` corre dos veces (directa y con `--detras-de-proxy`); H-5 cuenta para el código de salida.
- **DT-10.** Línea de arranque con la cantidad de proxies; aviso en producción con la lista vacía.
- **DT-11.** Rango IPv6 mapeado a IPv4: se mide como IPv4 (mínimo `::ffff:0:0/104`).
- **DT-12.** El 429 no cambia: sin `Retry-After` y sin decir qué límite se alcanzó.
- **DT-13** (ronda 1, propuesta). En el ingreso se evalúa primero el límite de fallos y después el de peticiones; un
  rechazo de cualquiera de los dos se marca neutro y deja la conexión en 429 directo durante 1 s, sin tocar el almacén.
- **DT-14** (ronda 1, propuesta). Una IPv6 con una IPv4 con puntos al final solo se acepta como `::ffff:a.b.c.d`: más
  estricto que el mecanismo de Express, para no depender de sus particularidades.

## Preguntas abiertas

Para Bryan, en una sola tanda (D-31). Ninguna bloquea la especificación: cada una tiene una propuesta y, si hace falta, un
valor provisional que ya usan los criterios.

- **P-1. ¿Qué intermediario se asume?** El hosting no está decidido (D-21). _Propuesta:_ no atarse a uno. La API confía
  solo en la lista de `PROXIES_DE_CONFIANZA` y lee solo `X-Forwarded-For`. La guía documenta dos casos: un proxy inverso
  (Nginx o Caddy) en el mismo VPS que la API, que es lo que propone la 026b (`loopback`), y Cloudflare delante de ese
  proxy (`loopback` más los rangos de Cloudflare). Sin contar saltos ni usar `CF-Connecting-IP`. _Mientras tanto:_ lista
  vacía, como hoy.
- **P-2. ¿Contadores compartidos entre instancias ya o más adelante?** _Propuesta:_ más adelante. La 026b propone un
  solo VPS para 2 000 alumnos, y con una instancia no hace falta. La 027 deja todo detrás de `ThrottlerStorage` (un
  almacén compartido se enchufa sin tocar los límites) y avisa al arrancar que los contadores son de la instancia.
  Cuando el hosting use más de una instancia, una historia propia agrega el almacén compartido en PostgreSQL (sin
  infraestructura nueva y con el mismo Docker de Windows), no en Redis.
- **P-3. ¿Qué límites exactos?** _Propuesta:_ en el ingreso a una academia, 60 peticiones por minuto y 10 fallos por
  minuto por conexión; el Superadmin, igual que hoy (10 por minuto); las rutas públicas, igual que hoy. Con eso, 30
  alumnos que entran en un minuto desde el wifi pasan con el doble de margen, y quien prueba contraseñas sigue limitado a
  10 por minuto por conexión, como hoy. Alternativa más simple, descartada: un solo límite de 30 peticiones por minuto,
  sin contar fallos (deja probar 30 contraseñas por minuto, el triple que hoy, y el wifi queda justo en el borde).
- **P-4. ¿La clave del ingreso combina la IP con el DNI o con la academia?** _Propuesta:_ no. La clave es solo la
  conexión. Por DNI ya existe el bloqueo de la cuenta, en la base y para todas las conexiones (5 intentos y 15 minutos,
  configurables por academia). Combinar IP y DNI no frena a quien prueba un DNI distinto en cada intento (el ataque
  típico contra contraseñas iguales al DNI) y obliga a guardar DNI en memoria. Por academia, la 002 ya lo descartó: un
  atacante multiplicaría sus intentos por la cantidad de academias.
- **P-5. ¿Las IPv6 se agrupan por /64 también en el ingreso y en el del Superadmin? (R6 de 005)** _Propuesta:_ sí, con
  la misma clave de conexión que las rutas públicas (criterios 16 y 19). Una conexión doméstica IPv6 recibe un /64
  entero; contar por dirección exacta deja saltarse el límite.
- **P-6. ¿Un segundo límite por bloques IPv6 mayores (/56 o /48)? (R7 de 005)** _Propuesta:_ no en la 027; sigue como
  riesgo aceptado de la 005 y se revisa con datos reales del hosting.
- **P-7. ¿El registro técnico guarda la IP de quien fue bloqueado?** Una IP es un dato personal (Ley 29733), pero sin ella
  no se puede bloquear a un atacante en el proxy. _Propuesta:_ sí, la clave de conexión (la IP o su bloque /64) en la
  línea del bloqueo, sin DNI ni nada más (criterio 22). Cuánto tiempo se guardan los registros se define con el hosting,
  junto con la política de retención.
- **P-8. ¿Se agrega ahora el límite general por usuario en las rutas con sesión? (DT-14 de 006)** Estaba anotado «junto
  con `trust proxy`». _Propuesta:_ no; es otra historia, porque toca todas las rutas con sesión y su clave natural es el
  usuario, no la IP.
