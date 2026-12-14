# 027 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Una sola entrega (027).

- [x] T1 · test-writer · Pruebas protegidas unitarias: la lista de `PROXIES_DE_CONFIANZA` (aceptadas, rechazadas, mensaje
  sin el valor) y las formas del socket con la `trust proxy fn` de Express; el limitador de ingreso con el almacén real de
  `@nestjs/throttler` y reloj falso, y con el almacén que nunca bloquea. (criterios 1, 2, 7, 13, 14, 25)
- [x] T2 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/limites-proxy/`: sin proxies,
  con proxies, cliente directo, proxy sin cabecera, dirección no válida, una sola IP en toda la API (inscripción,
  consentimientos, auditoría, caja), configuración aplicada por `configurarApp`. (criterios 3, 4, 5, 6, 8, 9, 10)
- [x] T3 · test-writer · Pruebas protegidas de integración de los límites: 60 peticiones, 10 fallos, simultáneas,
  conexiones y academias separadas, IPv6 por /64, bloqueo de la cuenta intacto, cookie de recepción, plataforma y
  rutas públicas con la IP real. (criterios 11, 12, 13, 15, 16, 17, 18, 19, 20)
- [x] T4 · tester · Confirmar que T1 a T3 fallan por la razón esperada y que las pruebas protegidas existentes de 001,
  002, 003, 005 y 007 sobre límites siguen en verde antes de tocar código. Commit «Pruebas protegidas (027): … (en
  rojo)». (criterios 12 c, 21)
- [x] T5 · backend · `proxies-de-confianza.ts` y el campo `PROXIES_DE_CONFIANZA` en `validarEntorno`; actualizar
  `entorno.test.ts` (no protegida) con el campo nuevo. (criterios 1, 2)
- [x] T6 · backend · `configurarApp`: aplicar la lista con `trust proxy` antes de los límites, sin cambiar la firma;
  línea de arranque. (criterios 3 a 7, 9, 10, 24)
- [x] T7 · backend · `ip-del-cliente.ts` (`claveDeLimite`, `sin-ip-valida` y su aviso) y su uso en los tres
  middlewares de `proteccion-de-prefijos.ts`. (criterios 8, 16, 19, 20, 23)
- [x] T8 · backend · `LimitadorDeIngreso` y los valores nuevos en `limite-inicio-sesion.ts`; aviso por bloqueo.
  (criterios 11 a 15, 17, 18, 22, 25)
- [x] T9 · backend · Sección de la 027 en `.env.example` y su prueba unitaria. (criterio 26)
- [x] T10 · backend · `misma-ip`: bandera `--detras-de-proxy` en `correr.mjs` (`PROXIES_DE_CONFIANZA` vacía o
  `loopback`), fases D1 a D4 y P1 a P5 en `misma-ip.js`, lo esperado y H-5 en `informe.mjs`; `docs/guia-carga.md`.
  (criterios 27, 28, 29)
- [x] T11 · tester · Correr `misma-ip` directa y con `--detras-de-proxy` en la nube y versionar el informe en
  `specs/027-limite-peticiones-proxy/informes/`. (criterios 27 a 30) Hecha en `7e929a8`: [`informes/2026-12-13-027-nube.md`](informes/2026-12-13-027-nube.md).
- [x] T12 · adversarial · Ronda 1 sobre la entrega (falsificar la IP, rangos de confianza, ráfagas, IPv6, aislamiento
  entre academias por contadores compartidos, registro). Anotada en `rondas.md`: F-1 (alta) y F-2 abren la ronda 2.
  (criterios 1 a 21)
- [x] T13 · revisor y tester (a la vez) · Revisión contra la spec; suite completa, lint y tipos; `git diff` sin cambios
  en pruebas protegidas desde el commit en rojo. (todos)
- [x] T14 · documentador · `docs/arquitectura.md` (reemplazar el aviso «Antes de publicar el formulario: `trust proxy`»
  por la descripción de la 027, con permiso del orquestador), guía de despliegue detrás de un proxy (plan, «Despliegue»),
  marcar tareas y último commit. (criterios 24, 26)

## Ronda 2 (ataque ronda 1: F-1 y F-2)

Antes de que se toque el código de la corrección. Detalle en `rondas.md`.

- [x] T15 · test-writer · Completar las pruebas protegidas del criterio 31. Ya están 31 a, b y c en
  `backend/test/integracion/limites-proxy/ronda2.test.ts`; faltan 31 d (los rechazos del límite de 60 no cuentan como
  fallos, mismo archivo, reloj falso de `Date`) y 31 e (unitaria del limitador con el `ThrottlerStorageService` real
  envuelto en un espía: 1 000 peticiones de una conexión bloqueada con el reloj detenido, como mucho 2 llamadas a
  `increment` y no más de 1 marca local). (criterio 31)
- [x] T16 · test-writer · Completar las pruebas protegidas del criterio 32. Ya están en
  `backend/src/infraestructura/entorno/proxies-de-confianza-027-ronda2.test.ts` (32 a y b) y en `ronda2.test.ts`
  (32 c); faltan en 32 a las formas `64:ff9b::1.2.3.4/96`, `::0:1.2.3.4/120`, `1:2:3:4:5:6:1.2.3.4` y
  `::ffff:0:1.2.3.4/120` como rechazadas, y que `::ffff:1.2.3.4`, `::ffff:1.2.3.4/128`, `::FFFF:1.2.3.4/104` y
  `::ffff:255.255.255.255/104` se **aceptan** (hoy la garantía cruzada no lo exige). (criterio 32)
- [x] T17 · tester · Confirmar que T15 y T16 (y las ya escritas de la ronda 2) fallan por la razón esperada (31 a: 429
  a los 63 s; 32: `TypeError` o aceptación) y que 31 d pasa ya hoy (es una guarda del nuevo orden). Commit «Pruebas
  protegidas (027): ronda 2 … (en rojo)». (criterios 31, 32) _Lo hizo el orquestador: la unitaria, en un worktree; la
  integración, en 7cde652._
- [x] T18 · backend · `limitador-de-ingreso.ts`: nuevo orden (fallos antes que peticiones), marca neutra en los dos
  rechazos y `rechazadaHasta` de 1 s por clave, limpiado en el barrido (plan, «Ronda 1, F-1»). Sin tocar pruebas
  protegidas; correr las de `limites-proxy/` y las de límites de 001, 002, 005 y 007. (criterios 11, 13, 14, 22, 25, 31)
- [x] T19 · backend · `proxies-de-confianza.ts`: una IPv6 con `.` solo como `::ffff:` + IPv4, con o sin prefijo
  (plan, «La variable», paso 5). (criterios 1, 2, 32)
- [x] T20 · adversarial · Ronda 2 sobre la corrección: orden de los límites con ráfagas simultáneas y el borde de 1 s,
  memoria y costo por petición de una conexión bloqueada, formas IPv6 con IPv4 incrustada. Anotar en `rondas.md`.
  (criterios 11 a 14, 31, 32) _Sobre 635d0b8: sin fallas críticas, altas ni medias; F-5 (baja) queda como deuda._

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [x] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas abiertas (2 rondas; solo deuda baja, en `plan.md`, «Deuda»)
