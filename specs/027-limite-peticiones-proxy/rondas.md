# Rondas adversariales: 027 · Límite de peticiones detrás del proxy

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Ronda 1 (13/12/2026)

**Qué se atacó.** La entrega completa de la ruta crítica (criterios 1 a 21): la validación de `PROXIES_DE_CONFIANZA`
(formas raras de IPv4 e IPv6, rangos mapeados, listas que suman todo), la IP del cliente con `X-Forwarded-For`
(falsificación, cabeceras repetidas o con elementos vacíos, cliente directo, Docker, Cloudflare), los dos límites del
ingreso con reloj falso (fin del bloqueo, rechazos durante el bloqueo, ráfagas), IPv6 por /64, el aislamiento entre
conexiones y academias y el registro técnico.

**Scripts del adversarial** (fuera del repositorio, en el espacio temporal de la sesión; pueden no sobrevivir a un
reinicio): `/tmp/claude-0/s/588556157819/scratchpad/adv027/`, con `vitest.adv.mts` (configuración),
`unit.adv.test.ts`, `unit2.adv.test.ts`, `unit3.adv.test.ts` y `unit4.adv.test.ts` (validación de la lista, formas
mapeadas y la `trust proxy fn`) e `integ1.adv.test.ts` a `integ6.adv.test.ts` (límites del ingreso, IP del cliente y
arranque con la lista; `integ4` reproduce F-2 al crear la aplicación).

### Hallazgos

| Id | Gravedad | Qué pasa | Decisión |
| --- | --- | --- | --- |
| F-1 | Alta | Los 429 del límite de fallos suman en el límite de 60 y alargan el bloqueo más allá de los 60 s | Criterio 31; abre la ronda 2 |
| F-2 | Media; se corrige en esta ronda | `validarEntorno` acepta IPv6 con IPv4 incrustada que `configurarApp` no acepta; la API cae con un `TypeError` que repite el valor | Criterio 32 |
| F-3 | Baja | Un elemento vacío en `X-Forwarded-For`, o la cabecera vacía, hace que se tome lo que escribió el cliente o el socket del proxy | Deuda; se ajusta el criterio 8 |
| F-4 | Baja | Una lista que sumada confía en todo IPv4 (256 rangos /8) se acepta | Deuda |
| S-1 | Baja | Docker con el puerto publicado y `uniquelocal`: un cliente directo llega con la IP del gateway y elige su IP | Deuda; guía de despliegue |
| S-2 | Baja | Workers de Cloudflare de otra cuenta (sin verificar) | Deuda; guía de despliegue |
| O-1 | Baja | `pino-http` guarda `X-Forwarded-For` cruda y la URL con el nombre corto | Deuda; existía antes de la 027 |

### F-1 (alta): los rechazos del límite de fallos alargan el bloqueo

- **Reproducción.** 10 fallos. A los 45 s, 51 ingresos con la clave correcta (alumnos que reintentan): todos responden
  429. A los 63 s del 10.º fallo, sin fallos nuevos, un ingreso con la clave correcta responde 429; debería responder
  200 (criterio 14). Recién a los 107 s responde 200.
- **Causa.** `backend/src/modulos/academias/limitador-de-ingreso.ts`, líneas 36 a 46: cada petición cuenta en
  `ingreso:<clave>` antes de evaluar el límite de fallos. Los 10 fallos y los 51 rechazos suman 61, el límite de 60
  bloquea la conexión 60 s desde el 51.º rechazo.
- **Por qué alta.** Incumple al pie de la letra el criterio 14 (ruta crítica) y ataca justo el caso que la historia
  quiere resolver: el wifi compartido de una academia, donde los alumnos reintentan mientras dura el bloqueo.
- **Decisión del orquestador.** Se trata como alta y abre la ronda 2. Criterio 31 nuevo; se ajustan los criterios 11
  (cuenta toda petición salvo las que rechaza el límite de fallos) y 14. El especificador agrega al criterio 31 que los
  rechazos no acumulan estado sin tope (31 e): con el nuevo orden, cada reintento de una conexión bloqueada sumaría un
  intento en el almacén y una marca local, y el costo por petición crecería con la ráfaga. Diseño en `plan.md`
  (DT-13).

### F-2 (media, se corrige en esta ronda): IPv6 con IPv4 incrustada

- **Reproducción.** `PROXIES_DE_CONFIANZA` igual a `::1.2.3.4`, `64:ff9b::192.0.2.1/96` o `::1.2.3.4/104`:
  `validarEntorno` la acepta y `configurarApp` cae con «TypeError: invalid IP address: ::1.2.3.4», que repite el valor.
- **Causa.** `ipaddr.js` 1.9.1 (vía `proxy-addr`) no entiende una IPv4 con puntos que sigue directamente a `::`; la
  validación propia usa `net.isIPv6`, que sí.
- **Decisión del orquestador.** Se corrige en la misma ronda porque es barata y hoy filtra el valor en un error.
  Criterio 32: se rechaza en `validarEntorno` con `ErrorEntorno` y sin repetir el valor; solo se acepta la forma
  `::ffff:a.b.c.d` (DT-14), y toda lista aceptada se aplica en Express sin error.

### F-3, F-4, S-1, S-2 y O-1 (bajas): deuda

Detalle en `plan.md`, «Deuda». El criterio 8 deja de prometer el caso del «texto vacío» y dice que lo cubre el proxy.
S-1 y S-2 se agregan al texto de la guía de despliegue (`plan.md`, «Despliegue»).

### Resultado

- Criterios nuevos: 31 y 32. Criterios ajustados: 1, 8, 11 y 14.
- Pruebas protegidas de la ronda: `backend/test/integracion/limites-proxy/ronda2.test.ts` (31 a, b y c; 32 c) y
  `backend/src/infraestructura/entorno/proxies-de-confianza-027-ronda2.test.ts` (32 a y b). Faltan 31 d y 31 e
  (tareas T15 y T16).
- Sigue la ronda 2 sobre la corrección.
