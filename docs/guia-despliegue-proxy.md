# Guía de despliegue detrás de un proxy

Esta guía es para quien publica la API en un servidor (por ejemplo, un VPS) con un proxy delante, como Nginx, Caddy o
Cloudflare. Explica qué poner en `PROXIES_DE_CONFIANZA` y qué debe hacer el proxy para que la API vea la IP real de cada
visitante. El hosting todavía no está decidido (D-21). Lo que sigue vale para cualquier servidor con un proxy delante de la
API.

Por qué importa: los límites de peticiones cuentan por la IP del cliente. Si la API ve la IP del proxy, todos los visitantes
comparten un solo contador. Si la API confía en una cabecera que el visitante puede escribir, el visitante elige su IP y se
salta los límites. Por eso la lista y el proxy tienen que quedar bien. La prueba de humo de la sección 7 lo comprueba.

## 1. La variable `PROXIES_DE_CONFIANZA`

Va en el `.env` del servidor. En el repositorio, `.env.example` la trae comentada.

- **Vacía o ausente** (el valor por defecto): no hay proxies de confianza. La IP del cliente es la de la conexión, y
  `X-Forwarded-For` no cambia nada. Es lo correcto en desarrollo y en Windows.
- **Una lista separada por comas.** Cada elemento es una IP exacta (IPv4 o IPv6), un rango CIDR (IPv4 de /8 a /32, IPv6 de
  /16 a /128) o uno de estos nombres, en minúsculas:
  - `loopback`: 127.0.0.0/8 y ::1/128.
  - `linklocal`: 169.254.0.0/16 y fe80::/10.
  - `uniquelocal`: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 y fc00::/7.
- **Nunca** `true`, `*`, `all`, un número (cantidad de saltos), `0.0.0.0/0`, `::/0` ni un rango más amplio que los mínimos
  (/8 en IPv4, /16 en IPv6). La API no arranca con ellos. Una IPv6 que termina en una IPv4 con puntos solo se acepta en la
  forma `::ffff:a.b.c.d`.
- Si el valor no es válido, el error al arrancar nombra la variable y no repite el valor.
- Cambiarla exige reiniciar la API. No se relee en caliente.

## 2. Qué debe hacer el proxy

| Cómo llega el visitante | `PROXIES_DE_CONFIANZA` | Qué escribe el proxy en `X-Forwarded-For` |
| --- | --- | --- |
| Nginx o Caddy en el mismo servidor que la API | `loopback` | Nginx: la IP que ve, reemplazando lo que trajo el visitante. Caddy: `reverse_proxy` agrega la IP del cliente. |
| Cloudflare delante del proxy | `loopback` más los rangos de Cloudflare | Nginx: agrega la IP que ve a la cadena que llegó, sin borrarla. Caddy: igual, con `trusted_proxies` con los rangos de Cloudflare. |

**Nginx en el mismo servidor.** Dos directivas dentro del bloque que atiende la API:

```nginx
proxy_pass http://127.0.0.1:3000;               # la API, por loopback (PUERTO_API)
proxy_set_header X-Forwarded-For $remote_addr;  # reemplaza lo que trajo el visitante
```

La API tiene que recibir la conexión desde loopback, porque `loopback` solo reconoce a quien llega desde la propia máquina.
Por eso el `proxy_pass` apunta a `127.0.0.1`.

**Cloudflare delante.** La API ve la IP del nodo de Cloudflare, y la IP del visitante viaja en `X-Forwarded-For`. Por eso la
lista incluye los rangos de Cloudflare:

- En `PROXIES_DE_CONFIANZA`, `loopback` y los rangos de Cloudflare. La línea de ejemplo está en la sección «Historia 027» de
  `.env.example`, con el aviso de consultar la lista vigente en https://www.cloudflare.com/ips/. Compárala con esa lista antes
  de usarla, porque los rangos cambian.
- En Nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. No uses además el módulo `real_ip` de Nginx: cambia
  `$remote_addr` y la cadena queda mal.
- Si Cloudflare publica un rango nuevo y no lo agregas, las peticiones de ese rango cuentan con la IP de un nodo de
  Cloudflare. El límite queda más estricto, no más laxo. Revísalo con tu hosting.

**Caddy.** `reverse_proxy` agrega la IP del cliente a `X-Forwarded-For`. No la pongas a mano. Con Cloudflare delante, usa la
opción `trusted_proxies` de Caddy con los rangos de Cloudflare, y los mismos rangos en `PROXIES_DE_CONFIANZA`.

**Lo que el proxy no debe hacer**

- Reenviar el `X-Forwarded-For` del visitante tal cual. Si lo hace, el visitante elige su IP y la API no lo puede detectar.
  La prueba de la sección 7 sirve para comprobarlo.
- Escribir un elemento vacío en `X-Forwarded-For` (`ip, ` o `ip,,`). La API no lo comprueba (deuda F-3). Nginx, Caddy y
  Cloudflare no lo hacen.

La API no lee `X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP` ni `Forwarded`. Que el proxy los escriba o no, no cambia nada.

## 3. La API no debe quedar expuesta

La API escucha en todas las interfaces (`app.listen(PUERTO_API)` en `backend/src/main.ts`). La 027 no agrega una variable
para escuchar solo en loopback, así que eso queda fuera de alcance. Cierra el puerto de la API (`PUERTO_API`, 3000 por
defecto) en el cortafuegos del servidor, de modo que solo el proxy lo alcance. Quien llega directo a ese puerto no está en
la lista: su `X-Forwarded-For` se ignora y su IP es la de la conexión (criterio 5).

## 4. Docker (deuda S-1)

Si la API corre en un contenedor que publica su puerto con `-p`, y la lista incluye `uniquelocal`, quien llega directo al
puerto publicado aparece con la IP de la puerta de enlace de Docker. Esa IP cae dentro de `uniquelocal`: por ejemplo, el
bridge por defecto de Docker (172.17.0.0/16) está dentro de 172.16.0.0/12. La API la toma por un proxy de confianza y deja
que ese cliente elija su IP con `X-Forwarded-For`. Hay dos salidas:

- No publicar el puerto de la API: que solo lo alcance el proxy por la red interna de Docker.
- O poner en `PROXIES_DE_CONFIANZA` solo la IP exacta del proxy, sin `uniquelocal`.

## 5. Cloudflare Workers (deuda S-2)

Los Workers de otras cuentas de Cloudflare salen por los mismos rangos que el tráfico de Cloudflare y podrían escribir su
propio `X-Forwarded-For`. **Esto no está verificado**: no hay ninguna prueba que lo descarte. Si pones Cloudflare delante,
revisa en la documentación vigente de Cloudflare si hace falta Authenticated Origin Pulls o reglas que solo acepten tu zona.

## 6. Al arrancar

- La API registra una línea `info` con cuántos proxies de confianza hay. No registra la lista.
- Con `NODE_ENV=production` y la lista vacía, la línea es `warn`. Dice que la API usa la dirección de la conexión y que,
  detrás de un proxy, hay que configurar `PROXIES_DE_CONFIANZA`. Si ves ese aviso en un servidor con proxy, revisa el `.env`
  y reinicia la API.

## 7. Prueba de humo tras desplegar

Hazla desde una red externa (por ejemplo, datos móviles), con el dominio público.

1. **Falsificación.** Haz 11 ingresos seguidos con la clave equivocada, un DNI que no existe (por ejemplo, `07000001`) y un
   `X-Forwarded-For` falso distinto en cada uno:

   ```bash
   for i in $(seq 1 11); do
     curl -s -o /dev/null -w "%{http_code}\n" -X POST "https://TU-DOMINIO/api/a/NOMBRE-CORTO/sesion" \
       -H "Content-Type: application/json" -H "X-Forwarded-For: 203.0.113.$i" \
       -d '{"usuario":"07000001","clave":"clave-equivocada"}'
   done
   ```

   Los 10 primeros responden 401 (o 404, si el nombre corto no existe) y el 11.º responde **429**. Si el 11.º responde 401,
   el proxy está pasando el `X-Forwarded-For` del visitante tal cual: revisa la sección 2 antes de seguir.

2. **Otra red.** Espera un minuto y entra con una cuenta de prueba desde otra red (por ejemplo, el wifi de la academia). Debe
   entrar.

3. **Auditoría.** Si haces una acción auditada con sesión en una academia de prueba (por ejemplo, un cambio de horario de
   prueba), la IP guardada debe ser la de tu red y no la del proxy (criterio 9 de la especificación).

4. **Puerto publicado.** Solo si el puerto de la API está publicado (sección 4): repite el paso 1 directo a ese puerto, sin
   el proxy. El 11.º debe responder 429. Si no bloquea, el puerto es un camino para elegir la IP (criterio 5 y deuda S-1).

## 8. Lo que queda fuera de la 027

- **Contadores en memoria.** Cada instancia de la API tiene los suyos (criterio 25, P-2). Con un solo servidor no hay
  efecto. Con varias instancias, cada una cuenta por su lado, y los límites efectivos se multiplican por ese número.
- **Valores de los límites.** No se configuran con variables. Están en el código, en
  `backend/src/modulos/academias/limite-inicio-sesion.ts` (DT-6).

## Referencias

- Especificación: [`spec.md`](../specs/027-limite-peticiones-proxy/spec.md) (criterios 1 a 10, 22 a 24, 26 y 32),
  [`plan.md`](../specs/027-limite-peticiones-proxy/plan.md) (sección «Despliegue») y
  [`rondas.md`](../specs/027-limite-peticiones-proxy/rondas.md) (F-3, S-1 y S-2).
- `.env.example`, sección «Historia 027», con los valores de ejemplo.
- [`arquitectura.md`](arquitectura.md), sección «Proxies de confianza y límites de peticiones (027)».
