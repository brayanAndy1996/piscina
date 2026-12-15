# 027 · Plan técnico

## Lo que el plan encontró en el código (y por qué importa)

- **Dónde se cuenta.** `@nestjs/throttler` no es global: `instalarProteccionDePrefijos`
  (`backend/src/modulos/academias/proteccion-de-prefijos.ts`) usa su almacén (`ThrottlerStorage.increment`) desde tres
  middlewares de Express que corren antes del lector del cuerpo:
  - ingreso a una academia: clave `inicio-sesion-academia:${req.ip}` (dirección exacta), `LIMITE_INICIO_SESION` (10 por
    60 s);
  - rutas públicas: clave `publico-${regla}:${claveDeConexion(req.ip)}`, `LIMITES_PUBLICOS`, con la excepción de la
    recepción (`esDeRecepcion`, 007);
  - ingreso de la plataforma: clave `inicio-sesion:${req.ip}`, `LIMITE_INICIO_SESION`.
- **`req.ip` está en todas partes.** Más de 60 controladores pasan `solicitud.ip ?? null` a los servicios: auditoría
  (`ipParaAuditoria`, criterio 152 de 001), `ip_origen` de la solicitud, consentimientos (D-07) y el límite de 5 reservas
  por conexión (`inscripciones.service.ts`). Configurar `trust proxy` en Express corrige todos a la vez; un analizador
  propio obligaría a tocarlos uno por uno (DT-1).
- **Sin `trust proxy`.** Ni `main.ts` ni `configurarApp` lo tocan; Express 5 lo deja en `false`. La utilidad protegida
  `crearAppConIpPorCabecera` (`backend/test/utilidades/inscripciones-ronda1.ts`) pone `app.set('trust proxy',
  'loopback')` **después** de `configurarApp` y espera que `req.ip` salga de `X-Forwarded-For`. Express lee el ajuste en
  cada petición (el getter de `req.ip` usa `app.get('trust proxy fn')`), así que eso sigue funcionando si `configurarApp`
  pone el suyo antes (criterio 10).
- **Firma de `configurarApp(app)`.** La llaman `crearApp` y la utilidad protegida `crearAppDePruebas`
  (`backend/test/utilidades/aplicacion.ts`). No puede recibir un parámetro nuevo: toma el entorno del contenedor con
  `app.get(ENTORNO, { strict: false })` (`infraestructura/entorno/entorno.module.ts`).
- **Las pruebas apagan los límites reemplazando `ThrottlerStorage`** por un objeto con solo `increment`, que siempre
  responde `{ totalHits: 1, isBlocked: false }` (`backend/test/utilidades/inscripciones.ts`, `escenario-carnet.ts`, las de
  `correo/`). El límite de fallos debe apagarse igual con ese objeto, sin tocar esas utilidades (criterio 25, DT-4).
- **Las pruebas protegidas del límite de 002** (`autenticacion/limite-ip.test.ts`) y la de 005 que lo toca
  (`inscripciones/limites-ip.test.ts`, «el ingreso agotado») hacen siempre 10 **fallos** (401, 404, 403 de academia
  suspendida y 400) y esperan el 429 en la 11.ª, en serie. El límite de fallos de 10 por minuto las deja en verde sin
  cambiarlas (criterio 12 c). Ninguna prueba hoy hace más de 10 ingresos por minuto con el almacén real (el límite actual
  lo impediría), así que subir el de peticiones a 60 no rompe ninguna.
- **`validarEntorno`** (`infraestructura/entorno/entorno.ts`) es pura y devuelve un objeto completo. `entorno.test.ts`
  (no protegida) compara el objeto entero con `toEqual`: se le agrega el campo nuevo, como hizo la 028 con
  `CORREO_PROVEEDOR`. `entorno-001.test.ts` (protegida) no compara el objeto entero.
- **El 429** sale de `responderError(filtro, new HttpException('Too Many Requests', 429), …)` y el filtro lo convierte en
  `DEMASIADAS_SOLICITUDES`. No cambia.
- **El lanzador de carga** (`scripts/carga/correr.mjs`, `lanzarApi`) arma el entorno de la API desde cero y deja vacías,
  no ausentes, las variables que no deben llegar del `.env` de la raíz (la API carga ese `.env` sin pisar lo definido).
  `PROXIES_DE_CONFIANZA` debe ir igual: vacía, salvo con `--detras-de-proxy`.

## Módulos afectados

- `backend/src/infraestructura/entorno/entorno.ts` y un módulo nuevo `proxies-de-confianza.ts` (lectura y validación).
- `backend/src/crear-app.ts` (`configurarApp`: aplica la lista y la línea de arranque).
- `backend/src/comun/http/ip-del-cliente.ts` (nuevo): la clave de límite de una petición y el aviso de IP no válida.
- `backend/src/modulos/academias/limite-inicio-sesion.ts` (valores) y un módulo nuevo `limitador-de-ingreso.ts`.
- `backend/src/modulos/academias/proteccion-de-prefijos.ts` (los tres middlewares usan la clave nueva y el limitador).
- `.env.example`.
- `scripts/carga/correr.mjs`, `scripts/carga/k6/misma-ip.js`, `scripts/carga/lib/informe.mjs` (y `perfiles.mjs` si
  hace falta para la bandera), `docs/guia-carga.md`.
- Sin cambios: `backend/prisma/`, `packages/contratos/`, `frontend/`, `comun/http/conexion.ts` (`claveDeConexion` sigue
  igual; su prueba es protegida), `auditoria/ip.ts`.

## Diseño

### 1. La variable `PROXIES_DE_CONFIANZA` (criterios 1, 2 y 26)

`leerProxiesDeConfianza(texto: string | undefined): { lista: readonly string[] } | { problema: string }`, pura, en
`infraestructura/entorno/proxies-de-confianza.ts`:

1. Ausente o en blanco: lista vacía.
2. Separar por comas, recortar cada elemento. Un elemento vacío es un problema.
3. Cada elemento debe ser: `loopback`, `linklocal` o `uniquelocal` (exacto, en minúsculas); una IP con `net.isIP` (sin
   `%`); o `ip/n` con `n` entero sin signo ni ceros a la izquierda, IPv4 de 8 a 32, IPv6 de 16 a 128 y, si la dirección
   IPv6 es mapeada a IPv4 (`::ffff:…`), de 104 a 128 (DT-11).
4. Todo lo demás (`true`, `*`, números sueltos, `/0`, prefijos cortos, zonas, puertos) es el problema del criterio 1. Un
   solo mensaje, que no repite el valor, como `CORREO_PROVEEDOR` y `TAREAS_PROGRAMADAS`.
5. **Ronda 1, F-2 (criterio 32, DT-14).** Si la dirección (sin el prefijo) es IPv6 y contiene un `.`, solo se acepta si
   empieza por `::ffff:` (sin distinguir mayúsculas) y lo que sigue es una IPv4 (`net.isIPv4`). Motivo: `ipaddr.js`
   1.9.1, que usa `proxy-addr`, no entiende una IPv4 con puntos que sigue directamente a `::` (`::1.2.3.4`,
   `64:ff9b::192.0.2.1`) y `configurarApp` caía con `TypeError: invalid IP address: <valor>`. La regla es más estricta
   que `ipaddr.js` (también rechaza `1:2:3:4:5:6:1.2.3.4`, que sí entiende): nadie necesita esas formas y así no se
   depende de una particularidad de la librería.

`validarEntorno` la llama y deja `PROXIES_DE_CONFIANZA: readonly string[]` en `Entorno`.

Garantía cruzada: una prueba unitaria aplica cada lista aceptada a una aplicación de Express de prueba con
`app.set('trust proxy', lista)` y comprueba que no lanza; así lo que acepta la validación propia lo acepta `proxy-addr`.

### 2. `configurarApp` (criterios 10 y 24)

Al principio, antes de `instalarProteccionDePrefijos`:

```ts
const entorno = express.get<Entorno>(ENTORNO, { strict: false });
express.set('trust proxy', entorno.PROXIES_DE_CONFIANZA.length > 0 ? [...entorno.PROXIES_DE_CONFIANZA] : false);
```

Nunca `true` ni un número (criterio 2). Luego, una línea de arranque con un `PinoLogger` resuelto con `app.resolve`, con
contexto `LimiteDePeticiones`: `info` con la cantidad de proxies y «contadores en memoria de esta instancia»; con
`NODE_ENV=production` y lista vacía, `warn` (DT-10). La firma no cambia.

### 3. La clave de límite de una petición (criterios 3 a 8 y 16)

`claveDeLimite(solicitud: Request): string`, en `comun/http/ip-del-cliente.ts`:

- toma `solicitud.ip` (ya resuelta por Express con la lista);
- si falta o, sin la zona `%…`, no es una IPv4 ni una IPv6 (`net.isIP`), devuelve `sin-ip-valida` y pide el aviso del
  criterio 23 (un temporizador simple: como mucho una línea por minuto por instancia, sin el valor);
- si no, devuelve `claveDeConexion(solicitud.ip)`.

Los tres middlewares la usan. No se lee `X-Forwarded-For` en ningún otro lugar del código (criterio 9).

### 4. Límites del ingreso a una academia (criterios 11 a 18 y 22)

Valores en `limite-inicio-sesion.ts` (DT-6):

```ts
export const LIMITE_INGRESO = { name: 'ingreso', ttl: 60_000, limit: 60 };          // peticiones por conexión
export const LIMITE_FALLOS_INGRESO = { name: 'ingreso-fallos', ttl: 60_000, limit: 10 }; // fallos por conexión
export const LIMITE_INICIO_SESION = { name: 'sesion', ttl: 60_000, limit: 10 };      // plataforma, sin cambios
```

`LimitadorDeIngreso` (`modulos/academias/limitador-de-ingreso.ts`), creado en `instalarProteccionDePrefijos` con el
almacén y el registro. Por cada `POST /api/a/{x}/sesion`, antes de leer el cuerpo:

1. **Peticiones.** `increment('ingreso:' + clave, 60 s, 60, 60 s, 'ingreso')`. Si `isBlocked`: 429 y fin (no toca el
   límite de fallos).
2. **Intentos.** `const llegada = Date.now()` y `increment('ingreso-intentos:' + clave, 60 s, Number.MAX_SAFE_INTEGER, 0,
   'ingreso-intentos')`, que con bloqueo 0 nunca bloquea y devuelve `totalHits` = intentos de la conexión en los últimos
   60 s, contando este.
3. **Fallos supuestos.** `previos = totalHits − 1 − neutros(clave, ahora)`, donde `neutros` cuenta, en un registro local
   de la instancia, las marcas de los últimos 60 s (por su hora de llegada). Si `previos ≥ 10`: se agrega una marca
   neutra con `llegada` (el rechazo no cuenta como fallo ni alarga el bloqueo, criterio 14), 429, y el aviso del
   criterio 22 si esta clave no tenía un bloqueo avisado vigente.
4. **Resultado.** Si sigue: se envuelve `respuesta.writeHead` para que, cuando el estado sea 200, se agregue una marca
   neutra con `llegada` **antes** de que salga la respuesta (así una prueba en serie ve el éxito descontado en la
   petición siguiente). Cualquier otro estado, o una conexión cortada sin respuesta, queda como fallo.

Por qué así (DT-4):

- **Solo `increment`.** Con el almacén falso de las pruebas, `totalHits` es siempre 1 y `previos` nunca llega a 10: el
  límite de fallos se apaga solo, sin tocar las utilidades. Con el almacén real, los intentos se cuentan al llegar y de
  forma síncrona (`ThrottlerStorageService.increment` no espera nada antes de mutar), así que 30 peticiones simultáneas
  ven 1, 2, …, 30 intentos previos y solo 10 pasan (criterio 13).
- **Marcas por hora de llegada.** Los intentos del almacén vencen 60 s después de su llegada; las marcas neutras usan la
  misma hora, así que vencen a la par y `previos` es exactamente «fallos en los últimos 60 s + intentos en curso».
- **Bloqueo de la cuenta intacto.** El limitador no ve el DNI ni la academia (criterio 17).

El registro local es un `Map<clave, number[]>` con limpieza al consultar una clave y un barrido perezoso: como mucho una vez
por ventana de 60 s, en la primera petición de ingreso que consulta el registro (`limpiar`, en `limitador-de-ingreso.ts`).
No hay temporizador (ni `setInterval`), así que no hay nada que detener al cerrar la aplicación, y sin tráfico el registro
no crece. El aviso de bloqueo guarda, por regla y clave, hasta cuándo ya se avisó: 60 s desde el aviso, y mientras tanto no
se repite. `AvisosDeLimites` barre igual, como mucho una vez por minuto, al llegar un aviso.

Con un almacén compartido futuro (P-2), las marcas locales serían de una sola instancia: esa historia mueve las marcas
neutras al mismo almacén.

#### Ronda 1, F-1: orden de los dos límites y rechazos sin estado (criterio 31, DT-13)

Hoy el paso 1 cuenta en `ingreso:<clave>` antes del límite de fallos (`limitador-de-ingreso.ts`, líneas 36 a 46), así
que cada 429 del límite de fallos suma en el de 60 y, con 51 reintentos, bloquea la conexión otros 60 s. Nuevo orden por
cada `POST /api/a/{x}/sesion`, antes de leer el cuerpo:

0. **Rechazo reciente.** Si la clave tiene un `rechazadaHasta` local mayor que `ahora`: 429 directo, sin llamar al
   almacén, sin marcas y sin aviso (el aviso ya salió con el primer rechazo del bloqueo).
1. **Intentos y fallos** (los pasos 2 y 3 de arriba). Si `previos ≥ 10`: marca neutra con `llegada`, aviso,
   `rechazadaHasta = ahora + 1 s`, 429. **No se toca `ingreso:<clave>`.**
2. **Peticiones.** `increment('ingreso:' + clave, …)`. Si `isBlocked`: marca neutra con `llegada` (el intento ya contado
   en el paso 1 no es un fallo), aviso, `rechazadaHasta = ahora + 1 s`, 429.
3. **Resultado** (el paso 4 de arriba).

- El criterio 13 sigue igual: los intentos se cuentan al llegar y de forma síncrona en el paso 1.
- Con el almacén falso de las pruebas nunca hay 429, así que nunca hay `rechazadaHasta` (criterio 25).
- El paso 0 acota el estado de una conexión bloqueada a una llamada por segundo (sin él, con el nuevo orden, cada
  reintento agregaría un intento al almacén y una marca local, y `pruneExpiredHits` y `contarNeutros` recorren esos
  arreglos en cada petición: costo cuadrático bajo una ráfaga). Los `rechazadaHasta` vencidos se limpian en el mismo
  barrido de las marcas.
- El aviso del criterio 22 no cambia: una línea por bloqueo.

### 5. Plataforma y rutas públicas (criterios 19 a 21)

- Plataforma: misma lógica que hoy con la clave `plataforma:${claveDeLimite(req)}`. Sin límite de fallos.
- Públicas: `publico-${regla}:${claveDeLimite(req)}`. La excepción de la recepción no cambia.

### 6. Registro (criterios 22 y 23)

Una línea `warn` por bloqueo: `{ evento: 'limite_de_peticiones', regla, clave, ventanaSegundos }`. Para el límite de
peticiones y los públicos, la primera respuesta `isBlocked` de un bloqueo se reconoce porque el almacén real devuelve
`totalHits === limit + 1` en esa petición; para no depender de eso, cada middleware guarda localmente, por regla y clave,
hasta cuándo ya avisó. Nada del cuerpo, cabeceras, cookies, nombre corto ni DNI. Las rutas redactadas de pino no cambian.

### 7. `.env.example` (criterio 26)

Sección «Historia 027 (límite de peticiones detrás del proxy)» con la variable comentada y los ejemplos en líneas que
empiezan con `#   Ejemplo:`; la prueba unitaria toma esos ejemplos con una expresión regular y los pasa por
`validarEntorno`. Los rangos de Cloudflare del ejemplo son públicos; el texto pide consultar la lista vigente.

### 8. El escenario `misma-ip` (criterios 27 a 30)

- `correr.mjs`: bandera `--detras-de-proxy`, aceptada solo con `misma-ip` (con otro escenario, error de uso y código 2).
  `lanzarApi` pasa siempre `PROXIES_DE_CONFIANZA`: `'loopback'` con la bandera, `''` sin ella (vacía, no ausente, para
  que no llegue del `.env` de la raíz).
- `misma-ip.js`: lee `__ENV.DETRAS_DE_PROXY` y hace las fases D1 a D4 o P1 a P5 del spec. Los ingresos con clave
  equivocada usan DNI de 8 dígitos que no están en el manifiesto. Cuenta por fase y código como hoy
  (`misma_ip_respuestas`).
- `informe.mjs`: una tabla de lo esperado por fase; si todo coincide, H-5 «resuelto por la 027»; si no, hallazgo alto
  que cuenta para el código de salida (deja de aplicar DT-50).
- `docs/guia-carga.md`: cómo correr las dos variantes y qué se espera.

### 9. Despliegue (texto para la guía; lo escribe el documentador al cierre)

- **Nginx solo, en el mismo VPS:** `proxy_set_header X-Forwarded-For $remote_addr;` (reemplaza la cabecera del cliente)
  y `PROXIES_DE_CONFIANZA=loopback`.
- **Cloudflare delante de Nginx:** `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` y
  `PROXIES_DE_CONFIANZA=loopback,` + los rangos de Cloudflare. No usar `real_ip` de Nginx a la vez (cambiaría
  `$remote_addr`).
- **Caddy:** `reverse_proxy` ya agrega la cabecera; con Cloudflare, `trusted_proxies` con sus rangos.
- La API no debe quedar expuesta en su puerto: cortafuegos o que escuche solo en loopback (hoy `app.listen(puerto)`
  escucha en todas las interfaces; cambiarlo queda fuera de alcance).
- **Docker (deuda S-1 de la ronda 1):** si la API corre en un contenedor que publica su puerto (`-p`) y la lista tiene
  `uniquelocal`, quien llega directo al puerto publicado aparece con la IP del gateway de Docker (de confianza) y elige
  su IP. En ese caso: no publicar el puerto de la API (que solo lo alcance el proxy por la red interna) o poner en la
  lista solo la IP exacta del proxy, no `uniquelocal`.
- **Cloudflare (deuda S-2 de la ronda 1, sin verificar):** los Workers de otra cuenta de Cloudflare salen por los mismos
  rangos de Cloudflare y podrían escribir su propio `X-Forwarded-For`. Si se pone Cloudflare delante, revisar con su
  documentación vigente si hace falta Authenticated Origin Pulls o reglas que solo acepten la zona propia.
- **Prueba de humo tras desplegar:** desde una red externa, 11 ingresos con clave equivocada y un DNI inexistente, cada
  uno con un `X-Forwarded-For` falso distinto: el 11.º debe responder 429; desde otra red, el ingreso sigue funcionando.

## Pruebas protegidas (para el test-writer)

- Unitarias (`backend/src/…`, sin base): criterios 1, 2 y 7 (la lista; el 7 con una aplicación de Express de prueba y
  `app.get('trust proxy fn')(direccion, 0)`), 13 y 14 (el limitador con el `ThrottlerStorageService` real de
  `@nestjs/throttler` y `vi.useFakeTimers()`, más un almacén falso que siempre responde `totalHits: 1` para el
  criterio 25).
- Integración (`backend/test/integracion/limites-proxy/`), con `crearAppDePruebas({ variables: { PROXIES_DE_CONFIANZA:
  … } })` o las utilidades de 002 y 005 con esa variable: criterios 3 a 6, 8 a 12, 15 a 21. Para el criterio 8, la
  lista `loopback` y `X-Forwarded-For: unknown`.
- Las pruebas protegidas existentes de 001, 002, 003, 005 y 007 no se tocan; el tester confirma que siguen en verde.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. `trust proxy` de Express con la lista | Middleware propio que lee `X-Forwarded-For` y redefine `req.ip` | `req.ip` ya llega a más de 60 controladores; la utilidad protegida `crearAppConIpPorCabecera` depende de `trust proxy`; `proxy-addr` ya resuelve formas IPv4 mapeadas y cabeceras repetidas |
| DT-2. Solo `X-Forwarded-For` | Cabecera configurable (`CF-Connecting-IP`, `X-Real-IP`) | Si el proxy no la reescribe, la elige el cliente; con `X-Forwarded-For` y la lista, lo que agrega el cliente a la izquierda nunca cuenta |
| DT-3. Lista de direcciones y rangos; nada de `true` ni saltos; mínimo /8 y /16 | Cantidad de saltos (`trust proxy = 1`) | Con saltos, quien llega directo al puerto de la API elige su IP; con la lista, su socket no es de confianza |
| DT-4. Fallos con `increment` del almacén + marcas neutras locales | Almacén propio con `descontar` | Las pruebas reemplazan `ThrottlerStorage` por un objeto con solo `increment`; un método nuevo las rompería o dejaría el límite de fallos encendido en ellas |
| DT-4 b. Intentos contados al llegar | Contar el fallo al terminar | Contando al terminar, 60 peticiones simultáneas pasarían todas (seis veces el límite); contando al llegar, pasan 10 |
| DT-5. Fallo = todo lo que no es 200 | Solo 401 y 423 | No acopla el middleware al servicio, cubre 400, 404 y 403 baratos y deja en verde las pruebas protegidas de 002 |
| DT-6. Valores en el código | Variables `LIMITE_*` en el `.env` | Un valor mal puesto en el servidor apaga la protección sin que se note; cambiarlos con código pasa por pruebas y revisión |
| DT-7. Una línea por bloqueo | Una línea por cada 429 | Bajo ataque, una línea por petición llena el disco y es otro vector de abuso |
| DT-8. `sin-ip-valida` compartida | Usar el texto recibido como clave | Con el texto, cada valor distinto sería un contador nuevo: se saltaría el límite |
| DT-9. Dos corridas de `misma-ip`; H-5 cuenta para la salida | Mantener DT-50 | Tras la 027 el resultado esperado es conocido; un fallo es una regresión |
| DT-10. Línea de arranque con la cantidad | Imprimir la lista | La cantidad basta para diagnosticar y no expone la topología en los registros |
| DT-11. Rango IPv6 mapeado medido como IPv4 | Tratarlo como IPv6 (/16 mínimo) | `::ffff:0:0/96` confiaría en todo IPv4 |
| DT-12. El 429 no cambia | `Retry-After` o un código por límite | Sin cambios en contratos ni en la web; no da pistas de qué límite se tocó |
| DT-13. Fallos antes que peticiones; rechazo marcado neutro y 1 s de 429 directo (ronda 1, F-1) | Mantener el orden y descontar del contador `ingreso:` | `ThrottlerStorage` solo tiene `increment` (DT-4): no se puede descontar. Sin el segundo de 429 directo, el nuevo orden haría crecer sin tope los intentos y las marcas de una conexión bloqueada |
| DT-14. IPv4 con puntos dentro de una IPv6 solo como `::ffff:a.b.c.d` (ronda 1, F-2) | Copiar exactamente lo que entiende `ipaddr.js` 1.9.1, o validar llamando a `proxy-addr` | La regla exacta ata la validación a una particularidad de una versión; llamar a `proxy-addr` lo vuelve dependencia directa (riesgo del plan). La garantía cruzada del criterio 32 b detecta cualquier diferencia |

## Migraciones

- Ninguna.

## Riesgos

- **Depender de `proxy-addr` a través de Express.** Si una versión de Express cambia cómo resuelve `req.ip`, lo detectan
  las pruebas protegidas de los criterios 4 a 7. No se agrega `proxy-addr` como dependencia directa.
- **Mutación síncrona del almacén en memoria.** El criterio 13 depende de que `ThrottlerStorageService.increment` cuente
  antes de su primer `await` (hoy no tiene ninguno). Si una versión de `@nestjs/throttler` lo cambia, falla la prueba del
  criterio 13.
- **`writeHead` envuelto.** Se envuelve solo en las peticiones de ingreso, una vez por petición, y llama al original con
  los mismos argumentos. `helmet` y el filtro de errores escriben cabeceras antes; no hay otro envoltorio.
- **Memoria del registro local.** Un atacante con muchos /64 crea muchas claves, igual que en el almacén de hoy. El
  barrido perezoso (como mucho una vez por minuto, al llegar un ingreso) las limpia; no se agrega un tope.
- **Marcas locales con varias instancias.** Ver P-2: la historia del almacén compartido las mueve al almacén. Lo mismo
  `rechazadaHasta` (DT-13), que es de la instancia.

## Deuda (ronda 1, gravedad baja; el orquestador la pasa a las notas de la 027 en `specs/backlog.md`)

- **F-3.** Un elemento vacío en `X-Forwarded-For` (`ip, `, `ip,,`) o la cabecera vacía hacen que `proxy-addr` salte esa
  posición y tome lo que escribió el cliente, o el socket del proxy. Solo es explotable si el proxy de confianza escribe
  un elemento vacío (Nginx, Caddy y Cloudflare no lo hacen). El criterio 8 ya no lo promete; lo cubre el proxy.
- **F-4.** Una lista que, sumada, confía en todo IPv4 (por ejemplo, 256 rangos /8) se acepta. Depende solo de quien
  configura; el mínimo por elemento (DT-3) no lo impide.
- **S-1.** Docker publicando el puerto (`-p`) con `uniquelocal`: un cliente directo aparece con la IP del gateway y puede
  elegir su IP. Va a la guía de despliegue («Despliegue», arriba).
- **S-2.** Workers de Cloudflare de otra cuenta, sin verificar. Va a la guía de despliegue.
- **O-1.** Las líneas de `pino-http` guardan `X-Forwarded-For` cruda y la URL con el nombre corto. Existía antes de la
  027 (el criterio 22 habla solo de la línea del bloqueo).
- **F-5 (ronda 2).** Una ráfaga de 15 ingresos correctos simultáneos (10 × 200 y 5 × 429 por el criterio 13) deja la
  conexión 1 s en 429 sin ningún fallo: el ingreso siguiente, 1 ms después, responde 429; a los 1,1 s, 200. Causa: en
  `limitador-de-ingreso.ts` los ingresos en curso cuentan como fallos supuestos y el 429 por ese tope arma igual la
  pausa de DT-13. Misma familia que el riesgo «Ráfaga de ingresos a la vez»; el criterio 31 y ese riesgo ya lo dicen.
  Si molestara, la mejora sería armar la pausa solo cuando los fallos ya terminados llegan a 10.
