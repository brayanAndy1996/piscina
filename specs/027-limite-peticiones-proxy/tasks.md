# 027 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Una sola entrega (027).

- [ ] T1 · test-writer · Pruebas protegidas unitarias: la lista de `PROXIES_DE_CONFIANZA` (aceptadas, rechazadas, mensaje
  sin el valor) y las formas del socket con la `trust proxy fn` de Express; el limitador de ingreso con el almacén real de
  `@nestjs/throttler` y reloj falso, y con el almacén que nunca bloquea. (criterios 1, 2, 7, 13, 14, 25)
- [ ] T2 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/limites-proxy/`: sin proxies,
  con proxies, cliente directo, proxy sin cabecera, dirección no válida, una sola IP en toda la API (inscripción,
  consentimientos, auditoría, caja), configuración aplicada por `configurarApp`. (criterios 3, 4, 5, 6, 8, 9, 10)
- [ ] T3 · test-writer · Pruebas protegidas de integración de los límites: 60 peticiones, 10 fallos, simultáneas,
  conexiones y academias separadas, IPv6 por /64, bloqueo de la cuenta intacto, cookie de recepción, plataforma y
  rutas públicas con la IP real. (criterios 11, 12, 13, 15, 16, 17, 18, 19, 20)
- [ ] T4 · tester · Confirmar que T1 a T3 fallan por la razón esperada y que las pruebas protegidas existentes de 001,
  002, 003, 005 y 007 sobre límites siguen en verde antes de tocar código. Commit «Pruebas protegidas (027): … (en
  rojo)». (criterios 12 c, 21)
- [ ] T5 · backend · `proxies-de-confianza.ts` y el campo `PROXIES_DE_CONFIANZA` en `validarEntorno`; actualizar
  `entorno.test.ts` (no protegida) con el campo nuevo. (criterios 1, 2)
- [ ] T6 · backend · `configurarApp`: aplicar la lista con `trust proxy` antes de los límites, sin cambiar la firma;
  línea de arranque. (criterios 3 a 7, 9, 10, 24)
- [ ] T7 · backend · `ip-del-cliente.ts` (`claveDeLimite`, `sin-ip-valida` y su aviso) y su uso en los tres
  middlewares de `proteccion-de-prefijos.ts`. (criterios 8, 16, 19, 20, 23)
- [ ] T8 · backend · `LimitadorDeIngreso` y los valores nuevos en `limite-inicio-sesion.ts`; aviso por bloqueo.
  (criterios 11 a 15, 17, 18, 22, 25)
- [ ] T9 · backend · Sección de la 027 en `.env.example` y su prueba unitaria. (criterio 26)
- [ ] T10 · backend · `misma-ip`: bandera `--detras-de-proxy` en `correr.mjs` (`PROXIES_DE_CONFIANZA` vacía o
  `loopback`), fases D1 a D4 y P1 a P5 en `misma-ip.js`, lo esperado y H-5 en `informe.mjs`; `docs/guia-carga.md`.
  (criterios 27, 28, 29)
- [ ] T11 · tester · Correr `misma-ip` directa y con `--detras-de-proxy` en la nube y versionar el informe en
  `specs/027-limite-peticiones-proxy/informes/`. (criterios 27 a 30)
- [ ] T12 · adversarial · Ronda 1 sobre la entrega (falsificar la IP, rangos de confianza, ráfagas, IPv6, aislamiento
  entre academias por contadores compartidos, registro). Anotar en `rondas.md`. (criterios 1 a 21)
- [ ] T13 · revisor y tester (a la vez) · Revisión contra la spec; suite completa, lint y tipos; `git diff` sin cambios
  en pruebas protegidas desde el commit en rojo. (todos)
- [ ] T14 · documentador · `docs/arquitectura.md` (reemplazar el aviso «Antes de publicar el formulario: `trust proxy`»
  por la descripción de la 027, con permiso del orquestador), guía de despliegue detrás de un proxy (plan, «Despliegue»),
  marcar tareas y último commit. (criterios 24, 26)

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
